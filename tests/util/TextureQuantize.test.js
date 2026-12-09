import { describe, expect, it } from 'vitest';
import Texture from 'Utils/Texture.js';

// TextureCache::Create / CTextureDX12::UploadCopy: world textures in A1R5G5B5 (BMP, JPG) or A4R4G4B4 (TGA, PNG)

const px = (...values) => new Uint8ClampedArray(values);

describe('Texture.quantize16', () => {
	it('keeps 5 bits a channel and 1 of alpha for a texture without alpha', () => {
		const data = px(0x87, 0x44, 0xff, 0x80, 0x12, 0x07, 0x00, 0x7f);
		Texture.quantize16(data, false);
		// 0x87 >> 3 = 16 -> 0x84; 0x44 >> 3 = 8 -> 0x42; 0xff -> 0xff; alpha 0x80 -> 255
		expect([...data.slice(0, 4)]).toEqual([0x84, 0x42, 0xff, 255]);
		// alpha under 0x80 -> 0
		expect([...data.slice(4)]).toEqual([0x10, 0x00, 0x00, 0]);
	});

	it('keeps 4 bits a channel and of alpha for a texture with alpha', () => {
		const data = px(0x87, 0x44, 0xff, 0x9a);
		Texture.quantize16(data, true);
		expect([...data]).toEqual([0x88, 0x44, 0xff, 0x99]);
	});

	it('clears the pixels whose packed colour is magenta', () => {
		const five = px(250, 6, 249, 255, 247, 0, 255, 255);
		Texture.quantize16(five, false);
		expect([...five.slice(0, 4)]).toEqual([0, 0, 0, 0]);
		// 247 packs to 30: not magenta
		expect(five[7]).toBe(255);

		const four = px(240, 15, 255, 255, 239, 0, 255, 255);
		Texture.quantize16(four, true);
		expect([...four.slice(0, 4)]).toEqual([0, 0, 0, 0]);
		expect(four[7]).toBe(255);
	});
});
