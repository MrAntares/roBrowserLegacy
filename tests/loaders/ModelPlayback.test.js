import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: {} }));
vi.mock('Utils/WebGL.js', () => ({ default: {} }));
vi.mock('Renderer/Map/OccluderFade.js', () => ({ default: {} }));
vi.mock('Preferences/Graphics.js', () => ({ default: {} }));

import AnimatedModels from 'Renderer/Map/AnimatedModels.js';

const { playbackFrame, sampleTextureChannels, transformUV, rsm2NodeTransform, animationElapsed } = AnimatedModels;

describe('model playback (C3dActorV1/V2::Update)', () => {
	const rsm2 = { major: 2, fps: 30, animLen: 60 }; // 2000 ms

	it('keeps every type but once (1) and loop (2) on frame 0', () => {
		expect(playbackFrame(rsm2, { type: 0, speed: 1 }, 500)).toBe(0);
		expect(playbackFrame(rsm2, { type: 3, speed: 1 }, 500)).toBe(0);
	});

	it('runs RSM2 on the clock times the speed, at the model fps', () => {
		expect(playbackFrame(rsm2, { type: 2, speed: 1 }, 500)).toBe(15);
		expect(playbackFrame(rsm2, { type: 2, speed: 0.5 }, 500)).toBe(7.5);
		// loops after 2000 ms, stops on the last ms once
		expect(playbackFrame(rsm2, { type: 2, speed: 1 }, 2500)).toBe(15);
		expect(playbackFrame(rsm2, { type: 1, speed: 1 }, 2500)).toBeCloseTo(59.97);
	});

	it('moves RSM1 on by trunc(speed / 3 * 100) frames each 16 ms game tick', () => {
		const rsm1 = { major: 1, animLen: 1000 };
		// speed 1: 33 frames an update, 31 updates (0..990) then back to 0
		// one update a 16 ms game tick (Timer.cpp)
		expect(playbackFrame(rsm1, { type: 2, speed: 1 }, 16)).toBe(33);
		expect(playbackFrame(rsm1, { type: 2, speed: 1 }, 31 * 16 + 1)).toBe(0);
		expect(playbackFrame(rsm1, { type: 1, speed: 1 }, 10000)).toBe(999);
		expect(playbackFrame(rsm1, { type: 2, speed: 0 }, 10000)).toBe(0);
	});
});

describe('texture animation (ModelTextureChannels::Sample, TransformModelUV)', () => {
	const out = [0, 0, 1, 1, 0];

	it('interpolates each channel between its keys and holds the last', () => {
		const channels = { 0: [{ frame: 0, value: 0 }, { frame: 30, value: 1 }], 3: [{ frame: 10, value: 2 }] };
		expect(sampleTextureChannels(channels, 15, out)).toEqual([0.5, 0, 1, 2, 0]);
		expect(sampleTextureChannels(channels, 40, out)).toEqual([1, 0, 1, 2, 0]);
	});

	it('rotates around the centre, scales, then offsets', () => {
		const uv = [0, 0];
		expect(transformUV(0.25, 0.75, [0.5, 0, 1, 1, 0], uv)).toEqual([0.75, 0.75]);
		transformUV(1, 0.5, [0, 0, 2, 1, Math.PI / 2], uv);
		expect(uv[0]).toBeCloseTo(0.5);
		expect(uv[1]).toBeCloseTo(1);
	});
});

describe('RSM2 node transform (C3dNodeV2::Animate)', () => {
	// hero_out1's gate_s_02 magicrune003: a 40x40 quad stood up and lifted 23.4 by its own transform
	const local = new Float32Array([0.747, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, -0.19, 23.429, -0.071, 1]);
	const node = { _rsm2Local: local, rotKeyframes: [], posKeyframes: [], scaleKeyFrames: [] };

	it('keeps the node its own transform without keys', () => {
		const out = rsm2NodeTransform(node, 0, new Float32Array(16));
		expect(Array.from(out)).toEqual(Array.from(local));
	});

	it('takes the rotation keys for the rotation and the node its translation', () => {
		const keyed = { ...node, rotKeyframes: [{ frame: 0, _quat: new Float32Array([0, 0, 0, 1]) }] };
		const out = rsm2NodeTransform(keyed, 0, new Float32Array(16));
		expect(out[0]).toBe(1);
		expect(out[5]).toBe(1);
		expect(out[13]).toBeCloseTo(23.429);
	});

	it('takes the position keys for the translation', () => {
		const keyed = { ...node, posKeyframes: [{ frame: 0, _vec: new Float32Array([1, 2, 3]) }] };
		const out = rsm2NodeTransform(keyed, 0, new Float32Array(16));
		expect([out[12], out[13], out[14]]).toEqual([1, 2, 3]);
		expect(out[9]).toBe(1);
	});

	it('starts the clock on the first render, not on the set-up call', () => {
		const model = { startTick: -1 };
		// the set-up call samples frame 0 at tick 0
		expect(animationElapsed(model, 0, true)).toBe(0);
		expect(model.startTick).toBe(-1);
		// the renderer's ticks are wall-clock ms: a one-shot starts from its first frame
		expect(animationElapsed(model, 1700000000000, false)).toBe(0);
		expect(animationElapsed(model, 1700000000500, false)).toBe(500);
		expect(playbackFrame({ major: 2, fps: 30, animLen: 60 }, { type: 1, speed: 1 }, 500)).toBe(15);
	});
});
