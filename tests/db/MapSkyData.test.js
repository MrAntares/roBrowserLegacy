import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));

import MapSkyData from 'DB/Effects/MapSkyData.js';
import { backgroundColor, weatherEffect } from 'Renderer/Effects/Sky.js';

describe('Map sky data', () => {
	it('reads the dump of the client lua', () => {
		const skies = MapSkyData.parseSkyData(
			'Hero_Out1.rsw|1|153,204,255|1|0|500,10,255,255,255,3,2,0.1,30,10,0.01,30,10,0.01,-30,5,1|\n' +
				'yuno.rsw|1|153,204,255|0|0||1\n' +
				'dali.rsw|1|0,0,0|0|1||\n'
		);
		expect(skies['hero_out1.rsw'].backgroundFog).toBe(true);
		expect(skies['hero_out1.rsw'].clouds[0]).toMatchObject({ count: 500, range: 10, height: -30, renderFlag: 1 });
		expect(skies['yuno.rsw'].oldClouds).toEqual([1]);
		expect(skies['yuno.rsw'].clouds).toEqual([]);
		expect(skies['dali.rsw'].stars).toBe(true);
	});

	it('has no answer before the lua is loaded', () => {
		expect(MapSkyData.get('prontera.rsw')).toBe(null);
	});
});

describe('Sky background colour', () => {
	it('is black for a map without sky data', () => {
		expect(backgroundColor({ exists: false })).toEqual([0, 0, 0]);
	});

	it('is the sky colour, blended with the fog by its alpha when the map asks', () => {
		const sky = { exists: true, backgroundColor: [153, 204, 255], backgroundFog: true };
		expect(backgroundColor(sky, { exist: false, color: [1, 1, 1], alpha: 0.5 })).toEqual([153 / 255, 204 / 255, 1]);
		const fog = { exist: true, use: true, color: [1, 1, 1], alpha: 0.5 };
		expect(backgroundColor(sky, fog).map(v => Math.round(v * 255))).toEqual([204, 229, 255]);
		expect(backgroundColor({ ...sky, backgroundFog: false }, fog)).toEqual([153 / 255, 204 / 255, 1]);
	});
});

describe('Map weather effect', () => {
	it('launches the stars first, then the first old cloud effect, as CWeatherEffect::Play keeps one', () => {
		expect(weatherEffect({ exists: false })).toBe(0);
		expect(weatherEffect({ exists: true, stars: false, oldClouds: [] })).toBe(0);
		expect(weatherEffect({ exists: true, stars: false, oldClouds: [1] })).toBe(230);
		expect(weatherEffect({ exists: true, stars: true, oldClouds: [1] })).toBe(945);
		expect(weatherEffect({ exists: true, stars: false, oldClouds: [6, 2] })).toBe(233);
	});
});
