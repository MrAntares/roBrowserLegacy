import { afterEach, describe, expect, it } from 'vitest';
import { createClouds, effectLists } from 'Renderer/Effects/RagEffect/ClientEffect.js';
import { setRandSource } from 'Renderer/Effects/RagEffect/CppRuntime.js';

// CCloud / CMapSkyMgr::CreateClouds (Effects/Skills/CloudEffect.cpp, Map/MapSkyMgr.cpp): a map's new clouds

const TYPE = {
	count: 3,
	range: 200,
	red: 250,
	green: 240,
	blue: 230,
	scaleBase: 20,
	scaleRange: 20,
	scaleAmplitude: 0.05,
	fadeInBase: 2,
	fadeInRange: 0,
	fadeInStep: 100,
	fadeOutBase: 4,
	fadeOutRange: 0,
	fadeOutStep: 150,
	height: 40,
	heightRange: 10,
	renderFlag: 0
};

afterEach(() => {
	for (const effect of [...(effectLists.active.get(0) || [])]) {
		effectLists.Retire(effect);
	}
	setRandSource(null);
});

describe('Map clouds', () => {
	it('spawns each type count times inside the map, as GetCloudInfo sets them', () => {
		let n = 0;
		setRandSource(() => n++ * 7);
		const clouds = createClouds([TYPE], 100, 60);
		expect(clouds).toHaveLength(3);
		for (const cloud of clouds) {
			expect(cloud.id).toBe(1146);
			expect(cloud.range).toBe(200);
			expect(cloud.position[1]).toBe(40);
			expect(cloud.position[0]).toBeGreaterThanOrEqual(0);
			expect(cloud.position[0]).toBeLessThanOrEqual(500);
			expect(cloud.position[2]).toBeGreaterThanOrEqual(0);
			expect(cloud.position[2]).toBeLessThanOrEqual(300);
			// spans: map size / (count + 1)
			expect(cloud.offsetRangeX).toBe(125);
			expect(cloud.offsetRangeZ).toBe(75);
			expect(cloud.baseScale).toBeGreaterThanOrEqual(20);
			expect(cloud.baseScale).toBeLessThan(40);
			expect(cloud.particle.red).toBe(250);
			expect(cloud.particle.primitive.depthFlags & 0xff).toBe(0);
			expect(cloud.particle.sourceBlend).toBe(5);
			expect(cloud.particle.destinationBlend).toBe(6);
			expect(cloud.particle.texture.name).toMatch(/^effect\\cloud[1-4]\.tga$/);
		}
	});

	it('fades in by its step, holds, fades out, then starts again', () => {
		setRandSource(() => 0);
		const [cloud] = createClouds([{ ...TYPE, count: 1 }], 100, 60);
		const alphas = [];
		for (let i = 0; i < 8; ++i) {
			cloud.UpdateAlpha();
			alphas.push(cloud.particle.alpha);
			++cloud.particle.elapsedFrames;
		}
		// frames 0-1 fade in (100, 200), 2-4 hold, 5 fades to 50, 6 goes under 0: reset, frame 0 again
		expect(alphas.slice(0, 6)).toEqual([100, 200, 200, 200, 200, 50]);
		expect(alphas.slice(6)).toEqual([0, 100]);
	});

	it('swells and shrinks with the sine of its phase', () => {
		setRandSource(() => 0);
		const [cloud] = createClouds([{ ...TYPE, count: 1 }], 100, 60);
		cloud.phase = 89;
		cloud.UpdateScale();
		expect(cloud.particle.scale).toBeCloseTo(cloud.baseScale * 1.05, 4);
	});
});
