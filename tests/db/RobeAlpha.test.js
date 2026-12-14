import { describe, expect, it } from 'vitest';
import { robeAlpha, setRobeAlpha } from 'DB/Items/RobeLayer.js';

// CSession::GetRobeAlpha (Contents/Sprites/RobeOpacity.cpp) over the transparentItem lua's list

describe('Robe alpha', () => {
	it('gives a fixed robe its alpha and an unlisted one none', () => {
		setRobeAlpha('1,255,255,25500 2,255,255,2000');
		expect(robeAlpha(1, 12345)).toBe(255);
		expect(robeAlpha(3, 12345)).toBeNull();
	});

	it('swings a robe between its two values over its period', () => {
		// robe 38: 100 to 200 over 25.5 s
		setRobeAlpha('38,100,200,25500');
		expect(robeAlpha(38, 0)).toBe(100);
		expect(robeAlpha(38, 12750)).toBe(200);
		expect(robeAlpha(38, 6375)).toBe(150);
		// back down after the half
		expect(robeAlpha(38, 25500 - 6375)).toBe(150);
		expect(robeAlpha(38, 25500)).toBe(100);
	});
});
