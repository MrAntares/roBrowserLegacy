import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

function createMockWebGL2() {
	let nextTex = 1;
	return {
		TEXTURE_2D: 0x0de1,
		TEXTURE_2D_ARRAY: 0x8c1a,
		TEXTURE0: 0x84c0,
		TEXTURE_MIN_FILTER: 0x2801,
		TEXTURE_MAG_FILTER: 0x2800,
		TEXTURE_WRAP_S: 0x2802,
		TEXTURE_WRAP_T: 0x2803,
		CLAMP_TO_EDGE: 0x812f,
		NEAREST: 0x2600,
		LINEAR: 0x2601,
		RGBA: 0x1908,
		RGBA8: 0x8058,
		RED: 0x1903,
		R8: 0x8229,
		UNSIGNED_BYTE: 0x1401,
		UNPACK_ALIGNMENT: 0x0cf5,
		MAX_TEXTURE_SIZE: 0x0d33,
		MAX_ARRAY_TEXTURE_LAYERS: 0x88ff,
		NO_ERROR: 0,
		getError: vi.fn(() => 0),
		getParameter: vi.fn(param => {
			if (param === 0x0d33) return 4096;
			if (param === 0x88ff) return 256;
			return 0;
		}),
		createTexture: vi.fn(() => ({ id: nextTex++ })),
		deleteTexture: vi.fn(),
		isTexture: vi.fn(() => true),
		activeTexture: vi.fn(),
		bindTexture: vi.fn(),
		texParameteri: vi.fn(),
		pixelStorei: vi.fn(),
		texStorage2D: vi.fn(),
		texSubImage2D: vi.fn(),
		texStorage3D: vi.fn(),
		texSubImage3D: vi.fn()
	};
}

describe('SpriteAtlas on-demand per-frame packing & 2048 RGBA atlas', () => {
	let SpriteAtlas;
	let gl;

	beforeEach(async () => {
		vi.resetModules();
		gl = createMockWebGL2();
		SpriteAtlas = (await import('Renderer/SpriteAtlas.js')).default;
		SpriteAtlas.init(gl);
	});

	afterEach(() => {
		SpriteAtlas.contextRestored();
	});

	it('packs only the requested frame on demand and uses 2048x2048 for RGBA atlas', () => {
		const frames = [
			{ type: 1, width: 32, height: 32, data: new Uint8Array(32 * 32 * 4) },
			{ type: 1, width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) },
			{ type: 1, width: 48, height: 48, data: new Uint8Array(48 * 48 * 4) }
		];
		const spr = { rgba_index: 0, frames };

		// Only request frame 0
		const slot0 = SpriteAtlas.frame(spr, frames[0]);
		expect(slot0).not.toBeNull();
		expect(slot0.rgba).toBe(true);
		expect(gl.texSubImage3D).toHaveBeenCalledTimes(1);

		// Verify RGBA atlas was allocated at 2048x2048
		const rgbaStorageCall = gl.texStorage3D.mock.calls.find(c => c[2] === gl.RGBA8);
		expect(rgbaStorageCall).toBeDefined();
		expect(rgbaStorageCall[3]).toBe(2048);
		expect(rgbaStorageCall[4]).toBe(2048);

		// Requesting frame 0 again is a pure cache hit (no extra upload)
		const slot0Again = SpriteAtlas.frame(spr, frames[0]);
		expect(slot0Again).toBe(slot0);
		expect(gl.texSubImage3D).toHaveBeenCalledTimes(1);

		// Frames 1 and 2 were never packed yet
		expect(frames[1]._atlas).toBeUndefined();
		expect(frames[2]._atlas).toBeUndefined();

		// Requesting frame 2 packs only frame 2
		const slot2 = SpriteAtlas.frame(spr, frames[2]);
		expect(slot2).not.toBeNull();
		expect(gl.texSubImage3D).toHaveBeenCalledTimes(2);
		expect(frames[1]._atlas).toBeUndefined();

		// Releasing the sprite clears atlas slots cleanly
		expect(typeof spr._atlasRelease).toBe('function');
		spr._atlasRelease();
		expect(frames[0]._atlas).toBeNull();
		expect(frames[2]._atlas).toBeNull();
	});
});

describe('ThreadTransfer zero-copy transferable collection & SPR palette isolation', () => {
	it('collects compiled SPR buffers without duplicates and ignores raw buffers', async () => {
		const { collectLoadFileTransferables, collectMapDataTransferables } = await import('Core/ThreadTransfer.js');

		const f0 = new Uint8Array(16);
		const f1 = new Uint8Array(32);
		const pal = new Uint8Array(1024);
		const compiledSpr = {
			rgba_index: 2,
			frames: [{ data: f0 }, { data: f1 }],
			palette: pal
		};

		const list = collectLoadFileTransferables(compiledSpr);
		expect(list).toHaveLength(3);
		expect(list).toContain(f0.buffer);
		expect(list).toContain(f1.buffer);
		expect(list).toContain(pal.buffer);

		// Raw buffers (GET_FILE / .tga / .txt / .lua) must NOT be transferred because
		// FileManager may still share them with ResourceCache / FileSystem / in-flight waiters.
		expect(collectLoadFileTransferables(new ArrayBuffer(64))).toEqual([]);
		expect(collectLoadFileTransferables(new Uint8Array(64))).toEqual([]);
		expect(collectLoadFileTransferables(null)).toEqual([]);

		// Map ground and models transfer their freshly-compiled buffers, while MAP_ALTITUDE does not.
		const ground = {
			mesh: new Float32Array(12),
			waterMesh: new Float32Array(7),
			lightmap: new Uint8Array(16),
			tileColor: new Uint8Array(16),
			shadowMap: new Uint8Array(16),
			lighting: new Float32Array(12),
			textures: ['blob:test']
		};
		expect(collectMapDataTransferables('MAP_GROUND', ground)).toHaveLength(6);
		expect(collectMapDataTransferables('MAP_MODELS', { buffer: new Float32Array(9), infos: [] })).toHaveLength(1);
		expect(collectMapDataTransferables('MAP_ALTITUDE', { cells: new Float32Array(5) })).toEqual([]);
	});

	it('SPR.compile() slices palette into a standalone ArrayBuffer detached from raw file buffer', async () => {
		const SPR = (await import('Loaders/Sprite.js')).default;
		// Minimal SPR v2.0 with 1 indexed 1x1 frame + 1024-byte palette
		const totalSize = 2 + 2 + 2 + 2 + 4 + 1 + 1024;
		const raw = new ArrayBuffer(totalSize);
		const dv = new DataView(raw);
		const u8 = new Uint8Array(raw);
		u8[0] = 0x53; // 'S'
		u8[1] = 0x50; // 'P'
		dv.setUint8(2, 0); // minor 0
		dv.setUint8(3, 2); // major 2 -> version 2.0
		dv.setUint16(4, 1, true); // indexed_count = 1
		dv.setUint16(6, 0, true); // rgba_count = 0
		dv.setUint16(8, 1, true); // width = 1
		dv.setUint16(10, 1, true); // height = 1
		u8[12] = 1; // pixel index 1
		u8[totalSize - 1024 + 4] = 255; // palette[1].r = 255

		const compiled = new SPR(raw).compile();
		expect(compiled.palette).toBeInstanceOf(Uint8Array);
		expect(compiled.palette.byteLength).toBe(1024);
		expect(compiled.palette.buffer).not.toBe(raw);
		expect(compiled.palette[4]).toBe(255);
	});
});

describe('MemoryManager cached tick, getIfLoaded, and lazy sprite eviction', () => {
	it('reuses cached frame tick in MemoryItem.data and avoids triggering lazy frame texture on remove()', async () => {
		vi.resetModules();
		const MemoryManager = (await import('Core/MemoryManager.js')).default;

		expect(MemoryManager.getIfLoaded('missing.spr')).toBeUndefined();

		let getterCalls = 0;
		const frame = { _texture: null };
		Object.defineProperty(frame, 'texture', {
			get() {
				getterCalls++;
				return { id: 99 };
			}
		});
		const fakeSpr = { frames: [frame], _atlasRelease: vi.fn() };

		MemoryManager.setTick(555000);
		MemoryManager.set('lazy_test.spr', fakeSpr);
		expect(MemoryManager.getIfLoaded('lazy_test.spr')).toBe(fakeSpr);

		const gl = { isTexture: vi.fn(() => true), deleteTexture: vi.fn() };
		MemoryManager.remove(gl, 'lazy_test.spr');
		expect(getterCalls).toBe(0);
		expect(gl.deleteTexture).not.toHaveBeenCalled();
		expect(fakeSpr._atlasRelease).toHaveBeenCalledTimes(1);
		expect(MemoryManager.getIfLoaded('lazy_test.spr')).toBeUndefined();

		MemoryManager.setTick(0);
	});
});

describe('EntityLayerOrder imfPath caching', () => {
	it('returns consistent cached paths for job and sex combinations', async () => {
		const { imfPath } = await import('Renderer/Entity/EntityLayerOrder.js');
		const p1 = imfPath(0, 1);
		const p2 = imfPath(0, 1);
		const p3 = imfPath(0, 0);
		expect(p1).toBe(p2);
		expect(p1).not.toBe(p3);
		expect(p1.startsWith('data/imf/')).toBe(true);
		expect(p1.endsWith('.imf')).toBe(true);
	});
});

describe('SpriteRenderer RenderCanvas3D batched lazy-texture path', () => {
	it('records atlas-backed frames even when image.texture is null without invoking lazy frame.texture', async () => {
		vi.resetModules();
		const recordData = new Float32Array(32);
		const mockBatch = {
			active: false,
			SHADOW: 0,
			MAIN: 1,
			SOURCE_OWN: 0,
			SOURCE_INDEX: 1,
			SOURCE_RGBA: 2,
			PALETTE_NONE: -1,
			PALETTE_OWN: -2,
			offset: 0,
			atlasFor: vi.fn(() => ({ rgba: true, layer: 0, u0: 0, v0: 0, u1: 0.5, v1: 0.5 })),
			paletteRow: vi.fn(() => -1),
			record: vi.fn(() => recordData),
			setFrame: vi.fn(),
			open: vi.fn(() => true),
			flush: vi.fn(),
			close: vi.fn()
		};
		vi.doMock('Renderer/SpriteBatch.js', () => ({ default: mockBatch }));
		vi.doMock('Utils/WebGL.js', () => ({
			default: {
				createShaderProgram: vi.fn(() => ({
					uniform: {},
					attribute: { aPosition: 0, aTextureCoord: 1 }
				}))
			}
		}));
		vi.doMock('Renderer/Camera.js', () => ({
			default: { zoom: 100, getLatitude: () => 45 }
		}));

		const SpriteRenderer = (await import('Renderer/SpriteRenderer.js')).default;
		const gl = {
			ARRAY_BUFFER: 0x8892,
			STATIC_DRAW: 0x88e4,
			FLOAT: 0x1406,
			TEXTURE0: 0x84c0,
			createBuffer: vi.fn(() => ({})),
			bindBuffer: vi.fn(),
			bufferData: vi.fn(),
			useProgram: vi.fn(),
			uniformMatrix4fv: vi.fn(),
			uniform1i: vi.fn(),
			uniform1f: vi.fn(),
			uniform3fv: vi.fn(),
			activeTexture: vi.fn(),
			enableVertexAttribArray: vi.fn(),
			vertexAttribPointer: vi.fn()
		};
		SpriteRenderer.init(gl);
		SpriteRenderer.bind3DContext(gl, new Float32Array(16), new Float32Array(16), {
			use: false,
			exist: false,
			near: 0,
			far: 1,
			color: [0, 0, 0]
		});
		mockBatch.active = true;

		let lazyGetterCalls = 0;
		const frame = { _texture: null, type: 1, width: 32, height: 32, data: new Uint8Array(32 * 32 * 4) };
		Object.defineProperty(frame, 'texture', {
			get() {
				lazyGetterCalls++;
				return { id: 42 };
			}
		});
		const spr = { rgba_index: 0, frames: [frame] };

		SpriteRenderer.color.set([1, 1, 1, 1]);
		SpriteRenderer.image.texture = null;
		SpriteRenderer.image.palette = null;
		SpriteRenderer.image.spr = spr;
		SpriteRenderer.image.frame = frame;
		SpriteRenderer.render(false);

		expect(lazyGetterCalls).toBe(0);
		expect(mockBatch.atlasFor).toHaveBeenCalledTimes(1);
		expect(mockBatch.atlasFor.mock.calls[0][0]).toBe(spr);
		expect(mockBatch.atlasFor.mock.calls[0][1]).toBe(frame);
		expect(mockBatch.record).toHaveBeenCalledTimes(1);

		// When atlas returns null (fallback), lazy frame.texture IS triggered and recorded
		mockBatch.atlasFor.mockReturnValueOnce(null);
		SpriteRenderer.image.texture = null;
		SpriteRenderer.image.palette = null;
		SpriteRenderer.image.spr = spr;
		SpriteRenderer.image.frame = frame;
		SpriteRenderer.render(false);

		expect(lazyGetterCalls).toBe(1);
		expect(mockBatch.record).toHaveBeenCalledTimes(2);
		expect(mockBatch.record.mock.calls[1][1]).toEqual({ id: 42 });

		vi.doUnmock('Renderer/SpriteBatch.js');
		vi.doUnmock('Utils/WebGL.js');
		vi.doUnmock('Renderer/Camera.js');
	});
});
