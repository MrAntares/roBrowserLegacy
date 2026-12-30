import { describe, expect, it } from 'vitest';
import GND, { lightmapTexel } from 'Loaders/Ground.js';

// The client uploads the lightmaps as A4R4G4B4 (the packing keeps the top four bits) and DX9
// samples them as n / 15. Side by side on ein_fild06 the tree shadows (alpha 128) were about 5.5% darker in
// roBrowser than in Ragexe, lit ground the same; with the client's four bits the shadows come within about 2.7%.
describe('the ground lightmap', () => {
	it('keeps four bits a channel, as A4R4G4B4', () => {
		expect(lightmapTexel(255)).toBe(255);
		expect(lightmapTexel(128)).toBe(136);
		expect(lightmapTexel(127)).toBe(119);
		expect(lightmapTexel(15)).toBe(0);
		expect(lightmapTexel(16)).toBe(17);
	});

	it('builds the atlas from the four-bit shadow and colour', () => {
		const data = new Uint8Array(256);
		data.fill(128, 0, 64); // shadow
		for (let i = 0; i < 64; ++i) {
			data.set([200, 40, 15], 64 + i * 3); // colour
		}
		const pixels = GND.prototype.createLightmapImage.call({ lightmap: { count: 1, per_cell: 64, data } });
		expect(Array.from(pixels.slice(0, 4))).toEqual([204, 34, 0, 136]);

		const smoothPixels = GND.prototype.createLightmapImage.call({ lightmap: { count: 1, per_cell: 64, data } }, true);
		expect(Array.from(smoothPixels.slice(0, 4))).toEqual([200, 40, 15, 128]);
	});
});
