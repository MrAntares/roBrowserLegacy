import { describe, expect, it } from 'vitest';
import { clientBodyPalette } from 'DB/Jobs/ClientBodyPalette.js';

// CPc::SetBodyPalette -> CSession::GetBodyStyle (Session.cpp): a LOOK_CLOTHES_COLOR of 0 or 1 is remapped
describe('the body palette the client draws (CSession::GetBodyStyle)', () => {
	it('keeps 2 and up', () => {
		expect(clientBodyPalette(4060, 2, null)).toBe(2);
		expect(clientBodyPalette(7, 5, null)).toBe(5);
	});
	it('draws 0 and 1 as the sprite palette, except High Novice to High Thief, which get palette 1', () => {
		expect(clientBodyPalette(7, 1, null)).toBe(0);
		expect(clientBodyPalette(4002, 0, null)).toBe(1);
		expect(clientBodyPalette(4007, 1, null)).toBe(1);
		expect(clientBodyPalette(4008, 1, null)).toBe(0);
	});
	it('keeps any value on a 2nd-job costume body', () => {
		expect(clientBodyPalette(7, 1, 4332)).toBe(1);
		expect(clientBodyPalette(7, 0, 4349)).toBe(0);
	});
});
