import { describe, expect, it, vi } from 'vitest';

vi.mock('Renderer/SpriteRenderer.js', () => ({ default: {} }));
vi.mock('Utils/WebGL.js', () => ({ default: {} }));

import GND from 'Loaders/Ground.js';
import Water from 'Renderer/Map/Water.js';

/**
 * A 4x2 GND, flat at height 0, one texture, one lightmap and one tile, with its water
 *
 * @param {number} minor - 8 or 9
 * @param {object} water - default record, then zones (levels for 1.8, records for 1.9), split 2x1
 */
function buildGnd(minor, water) {
	const bytes = [];
	const view = new DataView(new ArrayBuffer(4));
	const u8 = value => bytes.push(value & 0xff);
	const i32 = value => {
		view.setInt32(0, value, true);
		bytes.push(...new Uint8Array(view.buffer));
	};
	const f32 = value => {
		view.setFloat32(0, value, true);
		bytes.push(...new Uint8Array(view.buffer));
	};
	const record = r => {
		f32(r.level);
		i32(r.type);
		f32(r.waveHeight);
		f32(r.waveSpeed);
		f32(r.wavePitch);
		i32(r.animSpeed);
	};

	[...'GRGN'].forEach(c => u8(c.charCodeAt(0)));
	u8(1);
	u8(minor);
	i32(4); // width
	i32(2); // height
	f32(10); // zoom

	// textures
	i32(1);
	i32(80);
	for (let i = 0; i < 80; ++i) {
		u8(i < 5 ? 'a.bmp'.charCodeAt(i) : 0);
	}

	// lightmaps: one 8x8
	i32(1);
	i32(8);
	i32(8);
	i32(1);
	for (let i = 0; i < 256; ++i) {
		u8(0);
	}

	// tiles
	i32(1);
	[0, 1, 0, 1, 0, 0, 1, 1].forEach(f32);
	u8(0);
	u8(0); // texture
	u8(0);
	u8(0); // light
	[255, 255, 255, 255].forEach(u8);

	// surfaces
	for (let i = 0; i < 8; ++i) {
		[0, 0, 0, 0].forEach(f32);
		i32(0);
		i32(-1);
		i32(-1);
	}

	// water
	record(water.defaults);
	i32(2);
	i32(1);
	water.zones.forEach(zone => (minor === 8 ? f32(zone) : record(zone)));

	const buffer = new ArrayBuffer(bytes.length);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

const defaults = { level: 1, type: 4, waveHeight: 0, waveSpeed: 2, wavePitch: 50, animSpeed: 3 };

describe('GND water zones', () => {
	it('reads 1.8 as the default record with a level for each zone', () => {
		const gnd = new GND(buildGnd(8, { defaults, zones: [-5, 10] }));

		expect(gnd.water.splitWidth).toBe(2);
		expect(gnd.water.splitHeight).toBe(1);
		expect(gnd.water.ambientLit).toBe(true);
		expect(gnd.water.zones).toEqual([
			{ ...defaults, level: -1 },
			{ ...defaults, level: 2 }
		]);
	});

	it('reads 1.9 as a record for each zone, never ambient lit', () => {
		const zone = { level: -10, type: 4, waveHeight: 5, waveSpeed: 3, wavePitch: 40, animSpeed: 2 };
		const gnd = new GND(buildGnd(9, { defaults, zones: [zone, { ...zone, type: 1 }] }));

		expect(gnd.water.ambientLit).toBe(false);
		expect(gnd.water.zones[0]).toEqual({ ...zone, level: -2, waveHeight: 1 });
		expect(gnd.water.zones[1].type).toBe(1);
	});

	it('puts each cell in its zone, with water only where the ground is below the level', () => {
		const gnd = new GND(buildGnd(8, { defaults, zones: [-5, 10] }));
		const compiled = gnd.compile(gnd.water);

		// zone 0 holds columns 0-1 (water above the ground), zone 1 columns 2-3 (under it)
		expect(compiled.waterRanges).toEqual([
			[0, 24],
			[24, 0]
		]);
		expect(compiled.waterVertCount).toBe(24);

		// the cell at column 1, row 1 (the fourth of zone 0): 4x4 cells to a texture, its lowest corner and x + y
		const cell = Array.from(compiled.waterMesh.slice(3 * 6 * 7, 3 * 6 * 7 + 7));
		expect(cell).toEqual([2, -1, 2, 0.25, 0.25, 0, 2]);
	});

	it('keeps a single zone for older maps', () => {
		const gnd = new GND(buildGnd(8, { defaults, zones: [-5, 10] }));
		const compiled = gnd.compile({ level: -1, waveHeight: 0, zones: [{ level: -1, waveHeight: 0 }] });

		expect(compiled.waterRanges).toEqual([[0, 48]]);
	});
});

describe('Water zone state', () => {
	it('adds the speed each update and goes back by 360 above 180', () => {
		const zone = { waveSpeed: 100, animSpeed: 3 };
		expect(Water.zoneState(zone, 1).phase).toBe(100);
		expect(Water.zoneState(zone, 2).phase).toBe(-160);
		expect(Water.zoneState(zone, 0).image).toBe(0);
		expect(Water.zoneState(zone, 5).image).toBe(1);
		expect(Water.zoneState(zone, 3 * 32).image).toBe(0);
	});
});

describe('GND actor lighting', () => {
	/**
	 * The 4x2 test map with one lightmap: shadow 128 and colour (64, 0, 255) at the four sampled
	 * texels, white elsewhere
	 */
	function litGround() {
		const gnd = new GND(buildGnd(8, { defaults, zones: [-5, 10] }));
		const data = new Uint8Array(256).fill(255);
		for (const pixel of [9, 13, 41, 45]) {
			data[pixel] = 128;
			data[64 + pixel * 3] = 64;
			data[65 + pixel * 3] = 0;
			data[66 + pixel * 3] = 255;
		}
		gnd.lightmap = { per_cell: 64, count: 1, data };
		gnd.surfaces.forEach(surface => (surface.tile_up = 0));
		return gnd;
	}

	it('gives each walkable cell RGB / 128 plus the shadow, at most 1', () => {
		const gnd = litGround();
		const gat = new Float32Array(8 * 4 * 5);
		const light = gnd.createLightingData(gat, 8, 4);

		expect(light.length).toBe(8 * 4 * 3);
		// a cell inside the map: the five samples are the same texels
		const o = (3 + 1 * 8) * 3;
		const shadow = 128 / 255;
		const red = 64 / 128 + shadow;
		const blue = 255 / 128 + shadow;
		expect(light[o]).toBeCloseTo(red / blue, 5);
		expect(light[o + 1]).toBeCloseTo(shadow / blue, 5);
		expect(light[o + 2]).toBeCloseTo(1, 5);
	});

	it('leaves a walkable cell above the ground white', () => {
		const gnd = litGround();
		// heights grow downwards: -1 is 1 above the flat ground at 0
		const gat = new Float32Array(8 * 4 * 5);
		const cell = (3 + 1 * 8) * 5;
		gat.fill(-1, cell, cell + 4);
		const light = gnd.createLightingData(gat, 8, 4);

		expect(Array.from(light.slice((3 + 8) * 3, (3 + 8) * 3 + 3))).toEqual([1, 1, 1]);
		expect(light[(2 + 8) * 3 + 1]).toBeLessThan(1);
	});
});

describe('GND top tiles', () => {
	it('splits a cell on its 1-2 diagonal, as the client draws the 0 1 2 3 strip', () => {
		const gnd = new GND(buildGnd(8, { defaults, zones: [-5, 10] }));
		gnd.surfaces.forEach(surface => (surface.tile_up = -1));
		// one raised corner: the 0-3 and 1-2 splits disagree inside the cell
		gnd.surfaces[0].tile_up = 0;
		gnd.surfaces[0].height = [0, 0, 0, -10];
		const { mesh, meshVertCount } = gnd.compile(gnd.water);

		expect(meshVertCount).toBe(6);
		const corners = [];
		for (let i = 0; i < 6; ++i) {
			corners.push([mesh[i * 12], mesh[i * 12 + 1], mesh[i * 12 + 2]]);
		}
		// corners 0 (0,0), 1 (2,0), 2 (0,2) then 1, 3 (2,2), 2
		expect(corners).toEqual([
			[0, 0, 0],
			[2, 0, 0],
			[0, 0, 2],
			[2, 0, 0],
			[2, -10, 2],
			[0, 0, 2]
		]);
	});
});
