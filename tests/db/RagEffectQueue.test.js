import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('Core/Client.js', () => ({ default: { loadFile: vi.fn() } }));
vi.mock('Utils/WebGL.js', () => ({
	default: {
		// uniform locations are their names, so a recording context can tell them apart
		createShaderProgram: vi.fn(() => ({ uniform: new Proxy({}, { get: (_, name) => name }), attribute: {} })),
		texture: vi.fn(),
		paddedTexture: vi.fn()
	}
}));

const Client = (await import('Core/Client.js')).default;
const {
	loadTexture,
	initQueue,
	freeQueue,
	registerTexture,
	submitTriangle,
	createTriangle,
	pendingTriangles,
	flush,
	submitOverUI,
	flushOverUI
} = await import('Renderer/Effects/RagEffect/PrimRenderQueue.js');
const { default: RagEffectRenderer } = await import('Renderer/Effects/RagEffect/RagEffectRenderer.js');
const { EF } = await import('Renderer/Effects/RagEffect/RagEffectData.js');

const gl = {
	createBuffer: () => ({}),
	deleteBuffer: () => {},
	deleteProgram: () => {},
	deleteTexture: () => {},
	// the white texture (WHITE_TEXTURE) uploads with the queue
	createTexture: () => ({}),
	bindTexture: () => {},
	pixelStorei: () => {},
	texImage2D: () => {},
	texParameteri: () => {}
};

afterEach(() => {
	freeQueue(gl);
	Client.loadFile.mockClear();
});

describe('PrimRenderQueue textures', () => {
	it('loads a texture asked for before the queue had a context once it gets one', () => {
		// a primitive's Init runs before EffectManager inits the queue for the first effect
		loadTexture('effect\\ring_blue.tga');
		expect(Client.loadFile).not.toHaveBeenCalled();

		initQueue(gl);
		expect(Client.loadFile).toHaveBeenCalledTimes(1);
		expect(Client.loadFile.mock.calls[0][0]).toBe('data/texture/effect/ring_blue.tga');
	});
});

describe('PrimRenderQueue engine images', () => {
	// CTextureDX9::Upload: the image in the top-left corner of a power-of-two texture, the rest 0,
	// which TextureWidth / TextureHeight and ImageWidth / TextureWidth UVs assume
	it('pads an image to a power of two, leaving it in the top-left corner', () => {
		const uploads = [];
		initQueue({ ...gl, texImage2D: (...args) => uploads.push(args) });
		const pixels = new Uint8Array(3 * 2 * 4).map((_, i) => i + 1);
		registerTexture('test\padded', { width: 3, height: 2, pixels });
		const [, , , width, height, , , , data] = uploads.at(-1);
		expect([width, height]).toEqual([4, 2]);
		expect(Array.from(data.subarray(0, 12))).toEqual(Array.from(pixels.subarray(0, 12)));
		expect(Array.from(data.subarray(12, 16))).toEqual([0, 0, 0, 0]);
		expect(Array.from(data.subarray(16, 28))).toEqual(Array.from(pixels.subarray(12, 24)));
		expect(Array.from(data.subarray(28, 32))).toEqual([0, 0, 0, 0]);
	});
});

describe('g_texMgr', () => {
	it('asks the queue again for a texture it dropped (freeQueue)', async () => {
		const { g_texMgr } = await import('Renderer/Effects/RagEffect/CppRuntime.js');
		initQueue(gl);
		g_texMgr.Load('effect\\ring_red.tga');
		expect(Client.loadFile).toHaveBeenCalledTimes(1);

		freeQueue(gl);
		initQueue(gl);
		g_texMgr.Load('effect\\ring_red.tga');
		expect(Client.loadFile).toHaveBeenCalledTimes(2);
	});

	it('keeps the textures when the last effect ends (RagEffectRenderer.free)', () => {
		initQueue(gl);
		loadTexture('effect\\ring_yellow.tga');
		RagEffectRenderer.free(gl);
		RagEffectRenderer.init(gl);
		loadTexture('effect\\ring_yellow.tga');
		// init also preloads the status texts (STATUS_TEXTS)
		const yellow = Client.loadFile.mock.calls.filter(([path]) => path.endsWith('ring_yellow.tga'));
		expect(yellow).toHaveLength(1);
	});
});

describe('RagEffectRenderer', () => {
	// AM_MAKE_BEGIN_SPELL / AM_MAKE_MAGIC_TARGET: AM_SET_DURATION delay / 16, past EF_LOCKON's own 200 frames
	it('lasts a long cast when given its cast time (castDuration)', () => {
		const lockOn = castDuration =>
			new RagEffectRenderer({
				Inst: { position: [10, 10, 0], effectID: EF.EF_LOCKON, startTick: 0 },
				Init: { castDuration }
			}).effect.state.duration;
		expect(lockOn(5565)).toBe(347);
		expect(lockOn(undefined)).toBe(200);
	});

	it('takes the effect id as a string too (the effect viewer gives one)', () => {
		const renderer = new RagEffectRenderer({
			Inst: { position: [10, 10, 0], effectID: String(EF.EF_BARRIER), startTick: 0 }
		});
		expect(renderer.effect.state.type).toBe(EF.EF_BARRIER);
		expect(renderer.effect.tick()).toBe(true);
	});

	it('does not start a persistent effect again once its converted code has thrown', () => {
		const renderer = new RagEffectRenderer({
			Inst: { position: [10, 10, 0], effectID: EF.EF_BOTTOM_LULLABY, startTick: 0 }
		});
		renderer._Params = { Inst: { persistent: true, repeatEnd: 0 } };
		renderer.effect.tick = () => {
			throw new Error('unported');
		};
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		renderer.render(gl, 1000);
		warn.mockRestore();
		expect(renderer.needCleanUp).toBe(true);
		expect(renderer._Params.Inst.persistent).toBe(false);
	});
});

describe('PrimRenderQueue queues (CRenderer::Submit, CRendererDX9::DrawQueues)', () => {
	/** a context that records each draw with the state it was drawn in */
	function recordingContext() {
		const draws = [];
		const state = { depthTest: false, depthMask: true, uniforms: {} };
		const context = {
			...gl,
			DEPTH_TEST: 'depth',
			BLEND: 'blend',
			SRC_ALPHA: 'srcAlpha',
			ONE_MINUS_SRC_ALPHA: 'invSrcAlpha',
			ONE: 'one',
			useProgram() {},
			activeTexture() {},
			bindBuffer() {},
			enableVertexAttribArray() {},
			disableVertexAttribArray() {},
			vertexAttribPointer() {},
			bufferData() {},
			uniform1i: (name, value) => (state.uniforms[name] = value),
			uniform1f: (name, value) => (state.uniforms[name] = value),
			uniform2f() {},
			uniform3fv() {},
			enable: what => what === 'depth' && (state.depthTest = true),
			disable: what => what === 'depth' && (state.depthTest = false),
			depthMask: value => (state.depthMask = value),
			blendFunc: (src, dst) => (state.blend = `${src}/${dst}`),
			drawArrays: (mode, first, count) =>
				draws.push({
					count,
					depthTest: state.depthTest,
					depthMask: state.depthMask,
					blend: state.blend,
					ref: state.uniforms.uAlphaRef,
					less: !!state.uniforms.uAlphaLess,
					fog: !!state.uniforms.uFogUse
				})
		};
		return { context, draws };
	}

	function triangle(rhw, depthFlags) {
		const t = createTriangle();
		t.texture = 'white.tga';
		t.vertices.forEach(v => (v.rhw = rhw));
		if (depthFlags !== undefined) {
			t.depthFlags = depthFlags;
		}
		return t;
	}

	const screen = { width: 800, height: 600, depthScale: 1, depthOffset: 0 };
	const fog = { use: true, exist: true, near: 0, far: 1, color: [0, 0, 0] };

	it('picks the queue the client picks for the flags', () => {
		const { context } = recordingContext();
		initQueue(context);
		submitTriangle(triangle(0.1), 0x1);
		submitTriangle(triangle(0.1), 0x1 | 0x100);
		submitTriangle(triangle(0.1), 0x1 | 0x10);
		submitTriangle(triangle(0.1), 0x1 | 0x20);
		submitTriangle(triangle(0.1, 0), 0x1);
		submitTriangle(triangle(0.1), 0x1 | 0x2 | 0x100);
		submitTriangle(triangle(0.1), 0x1 | 0x200 | 0x8);
		const counts = Object.fromEntries(Object.entries(pendingTriangles()).map(([name, list]) => [name, list.length]));
		expect(counts).toMatchObject({
			alpha: 1,
			depthSortedAlpha: 1,
			highAlphaRef: 1,
			secondary: 1,
			alphaNoDepthTest: 1,
			depthSortedAdditive: 1,
			topmostAlpha: 1
		});
	});

	it("keeps what lies over the windows out of the frame's queues", () => {
		const { context } = recordingContext();
		initQueue(context);
		submitOverUI(() => submitTriangle(triangle(0.1), 0x1 | 0x200));
		submitTriangle(triangle(0.1), 0x1 | 0x200);
		const counts = Object.fromEntries(Object.entries(pendingTriangles()).map(([name, list]) => [name, list.length]));
		expect(counts.noDepthAlpha).toBe(1);
	});

	it('draws what lies over the windows off screen, then gives the frame back its framebuffer', () => {
		const { context, draws } = recordingContext();
		const scene = { name: 'PostProcess scene' };
		const bound = [];
		Object.assign(context, {
			FRAMEBUFFER_BINDING: 'fb',
			VIEWPORT: 'viewport',
			drawingBufferWidth: 800,
			drawingBufferHeight: 600,
			getParameter: what => (what === 'fb' ? scene : [0, 0, 800, 600]),
			createFramebuffer: () => ({ name: 'overlay' }),
			framebufferTexture2D() {},
			bindFramebuffer: (target, framebuffer) => bound.push(framebuffer),
			viewport() {},
			clearColor() {},
			clear() {},
			readPixels() {},
			blendFuncSeparate() {},
			depthFunc() {},
			colorMask() {}
		});
		initQueue(context);
		registerTexture('white.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });
		submitOverUI(() => submitTriangle(triangle(0.1), 0x1 | 0x200));
		flushOverUI(context, screen);
		expect(draws).toHaveLength(1);
		expect(bound.at(-1)).toBe(scene);
	});

	it('draws the alpha queue once, fogged, far to near, without depth writes', () => {
		const { context, draws } = recordingContext();
		initQueue(context);
		registerTexture('white.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });
		submitTriangle(triangle(0.5), 0x1);
		submitTriangle(triangle(0.1), 0x1);
		submitTriangle(triangle(0.1, 0), 0x1); // depthTest 0: only on two-pass maps
		flush(context, screen, fog, false);
		expect(draws).toEqual([
			{ count: 6, depthTest: true, depthMask: false, blend: 'srcAlpha/invSrcAlpha', ref: 1, less: false, fog: true }
		]);
	});

	it('draws it in two passes on a two-pass map: alpha ref 240 with depth writes, then the rest', () => {
		const { context, draws } = recordingContext();
		initQueue(context);
		registerTexture('white.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });
		submitTriangle(triangle(0.5), 0x1);
		submitTriangle(triangle(0.1, 0), 0x1);
		flush(context, screen, fog, true);
		expect(draws.map(({ depthMask, ref, less }) => ({ depthMask, ref, less }))).toEqual([
			{ depthMask: true, ref: 240, less: false },
			{ depthMask: false, ref: 240, less: true },
			{ depthMask: false, ref: 1, less: false }
		]);
	});

	it('writes depth for what passes alpha ref 159 in the depth-sorted queue', () => {
		const { context, draws } = recordingContext();
		initQueue(context);
		registerTexture('white.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });
		submitTriangle(triangle(0.5), 0x1 | 0x100);
		flush(context, screen, fog, false);
		expect(draws.map(({ depthMask, ref, less }) => ({ depthMask, ref, less }))).toEqual([
			{ depthMask: true, ref: 159, less: false },
			{ depthMask: false, ref: 159, less: true }
		]);
	});

	it('uploads once per queue across multiple texture runs using drawArrays vertex offsets', () => {
		let bufferUploads = 0;
		const firstOffsets = [];
		const { context, draws } = recordingContext();
		const origDraw = context.drawArrays;
		context.bufferData = () => {
			bufferUploads++;
		};
		context.drawArrays = (mode, first, count) => {
			firstOffsets.push([first, count]);
			return origDraw(mode, first, count);
		};
		initQueue(context);
		registerTexture('texA.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });
		registerTexture('texB.tga', { width: 1, height: 1, pixels: new Uint8Array(4) });

		const t1 = triangle(0.1);
		t1.texture = 'texA.tga';
		const t2 = triangle(0.2);
		t2.texture = 'texB.tga';
		const t3 = triangle(0.3);
		t3.texture = 'texB.tga';

		submitTriangle(t1, 0x1);
		submitTriangle(t2, 0x1);
		submitTriangle(t3, 0x1);
		flush(context, screen, fog, false);

		expect(bufferUploads).toBe(1);
		expect(draws).toHaveLength(2);
		expect(firstOffsets).toEqual([
			[0, 3],
			[3, 6]
		]);
	});
});

describe('ClientEffectRenderer & ClientEffectGroupRenderer catch-up clock', () => {
	it('preserves every tick at steady 20 FPS (50 ms frames) without dropping the frame after a 4-tick catch-up', async () => {
		const { default: ClientEffectRenderer, ClientEffectGroupRenderer } =
			await import('Renderer/Effects/RagEffect/ClientEffectRenderer.js');

		const singleUpdates = [];
		const single = Object.create(ClientEffectRenderer.prototype);
		single.aid = 1;
		single.startTick = 0;
		single.ticks = 0;
		single.needCleanUp = false;
		single.effect = {
			retiredFromList: false,
			IsAlive: () => true,
			Update: () => {
				singleUpdates[singleUpdates.length - 1]++;
			}
		};

		const groupUpdates = [];
		const group = Object.create(ClientEffectGroupRenderer.prototype);
		group.startTick = 0;
		group.ticks = 0;
		group.needCleanUp = false;
		group.effects = [
			{
				Update: () => {
					groupUpdates[groupUpdates.length - 1]++;
				}
			}
		];

		for (let t = 0; t <= 450; t += 50) {
			singleUpdates.push(0);
			groupUpdates.push(0);
			single.render(gl, t);
			group.render(gl, t);
		}

		// t=0: 1, t=50..350: 3 each (x7), t=400: 4 (fits MAX_CATCH_UP), t=450: 3 (not 0)
		expect(singleUpdates).toEqual([1, 3, 3, 3, 3, 3, 3, 3, 4, 3]);
		expect(groupUpdates).toEqual([1, 3, 3, 3, 3, 3, 3, 3, 4, 3]);
		expect(single.startTick).toBe(0);
		expect(group.startTick).toBe(0);
	});

	it('caps catch-up after a hidden-tab stall and aligns the clock to completed ticks for the next frame', async () => {
		const { default: ClientEffectRenderer, ClientEffectGroupRenderer } =
			await import('Renderer/Effects/RagEffect/ClientEffectRenderer.js');

		const makeSingle = () => {
			let updates = 0;
			const inst = Object.create(ClientEffectRenderer.prototype);
			inst.aid = 1;
			inst.startTick = 0;
			inst.ticks = 0;
			inst.needCleanUp = false;
			inst.effect = {
				retiredFromList: false,
				IsAlive: () => true,
				Update: () => {
					updates++;
				}
			};
			return { inst, take: () => { const n = updates; updates = 0; return n; } };
		};

		const makeGroup = () => {
			let updates = 0;
			const inst = Object.create(ClientEffectGroupRenderer.prototype);
			inst.startTick = 0;
			inst.ticks = 0;
			inst.needCleanUp = false;
			inst.effects = [
				{
					Update: () => {
						updates++;
					}
				}
			];
			return { inst, take: () => { const n = updates; updates = 0; return n; } };
		};

		for (const { inst, take } of [makeSingle(), makeGroup()]) {
			inst.render(gl, 0);
			expect(take()).toBe(1);
			inst.render(gl, 16);
			expect(take()).toBe(1);

			// 5-second hidden-tab stall: capped to 4 updates and clock rebased to completed ticks
			inst.render(gl, 5016);
			expect(take()).toBe(4);
			expect(inst.ticks).toBe(6);

			// Next frame 16 ms later advances cleanly by 1 tick
			inst.render(gl, 5032);
			expect(take()).toBe(1);

			// Next frame 50 ms later advances cleanly by 3 ticks
			inst.render(gl, 5082);
			expect(take()).toBe(3);
		}
	});
});
