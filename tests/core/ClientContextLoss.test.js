import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockRenderer = {
	contextLost: false,
	gl: null,
	getContext() {
		return this.gl;
	}
};

vi.mock('Renderer/Renderer.js', () => ({
	default: mockRenderer
}));

function createMockGL(lost = false) {
	let nextTexId = 1;
	return {
		NEAREST: 0x2600,
		LINEAR: 0x2601,
		RGBA: 0x1908,
		LUMINANCE: 0x1909,
		UNSIGNED_BYTE: 0x1401,
		UNPACK_ALIGNMENT: 0x0cf5,
		TEXTURE_2D: 0x0de1,
		TEXTURE_MAG_FILTER: 0x2800,
		TEXTURE_MIN_FILTER: 0x2801,
		TEXTURE_WRAP_S: 0x2802,
		TEXTURE_WRAP_T: 0x2803,
		CLAMP_TO_EDGE: 0x812f,
		isContextLost: () => lost,
		createTexture: vi.fn(() => (lost ? null : { id: nextTexId++ })),
		pixelStorei: vi.fn(),
		bindTexture: vi.fn(),
		texImage2D: vi.fn(),
		texParameteri: vi.fn(),
		generateMipmap: vi.fn()
	};
}

describe('Client GPU upload deferral during WebGL context loss', () => {
	let Client;
	let MemoryManager;
	let Thread;
	let workerCallbacks;

	beforeEach(async () => {
		vi.resetModules();
		workerCallbacks = {};
		mockRenderer.contextLost = false;
		mockRenderer.gl = createMockGL(false);

		Client = (await import('Core/Client.js')).default;
		MemoryManager = (await import('Core/MemoryManager.js')).default;
		Thread = (await import('Core/Thread.js')).default;

		globalThis.Worker = class MockWorker {
			postMessage(msg) {
				if (msg.uid) {
					workerCallbacks[msg.uid] = msg;
				}
			}
			addEventListener() {}
		};

		Thread.init();
		// Ensure clean state
		Thread.setBudgeted(false);
	});

	it('defers queued sprite upload on context loss and completes with valid textures on restore', async () => {
		Thread.setBudgeted(true);

		const loaded = [];
		Client.loadFile('sprite/monster.spr', data => loaded.push(data));

		// Simulate worker replying while budgeted mode is active (reply sits in Thread._queue)
		const sentMsg = Object.values(workerCallbacks)[0];
		const spriteData = {
			rgba_index: 0,
			frames: [{ type: 1, width: 2, height: 2, data: new Uint8Array(16) }]
		};
		Thread.receive({
			data: {
				uid: sentMsg.uid,
				arguments: [spriteData, null, { filename: 'sprite/monster.spr' }]
			}
		});

		// Context is lost before the next frame drains Thread._queue; Renderer.stop() disables budgeting
		mockRenderer.contextLost = true;
		mockRenderer.gl = createMockGL(true);
		Thread.setBudgeted(false);

		// Allow async onFileLoaded microtasks to settle
		await new Promise(r => setTimeout(r, 10));

		// Must not have poisoned the cache or called subscriber with null texture
		expect(loaded).toHaveLength(0);
		expect(mockRenderer.gl.createTexture).not.toHaveBeenCalled();

		// A second subscriber arriving during outage attaches to the same pending entry
		Client.loadFile('sprite/monster.spr', data => loaded.push(data));

		// Context is restored
		mockRenderer.contextLost = false;
		const restoredGL = createMockGL(false);
		mockRenderer.gl = restoredGL;

		Client.resumePendingGpuUploads();
		await new Promise(r => setTimeout(r, 10));

		// Frame textures are uploaded lazily on first `.texture` access (SpriteAtlas handles batched frames)
		expect(loaded).toHaveLength(2);
		expect(restoredGL.createTexture).toHaveBeenCalledTimes(0);
		expect(loaded[0].frames[0].texture).toEqual({ id: 1 });
		expect(MemoryManager.get('sprite/monster.spr').frames[0].texture).toEqual({ id: 1 });
		expect(restoredGL.createTexture).toHaveBeenCalledTimes(1);
	});

	it('defers palette uploads delivered during context loss until restored', async () => {
		mockRenderer.contextLost = true;
		mockRenderer.gl = createMockGL(true);

		const loaded = [];
		Client.loadFile('palette/test.pal', data => loaded.push(data));

		const sentMsg = Object.values(workerCallbacks)[0];
		Thread.receive({
			data: {
				uid: sentMsg.uid,
				arguments: [new ArrayBuffer(1024), null, { filename: 'palette/test.pal' }]
			}
		});

		await new Promise(r => setTimeout(r, 10));
		expect(loaded).toHaveLength(0);

		mockRenderer.contextLost = false;
		const restoredGL = createMockGL(false);
		mockRenderer.gl = restoredGL;

		Client.resumePendingGpuUploads();
		await new Promise(r => setTimeout(r, 10));

		expect(restoredGL.createTexture).toHaveBeenCalledTimes(1);
		expect(loaded).toHaveLength(1);
		expect(loaded[0].texture).toEqual({ id: 1 });
	});
});
