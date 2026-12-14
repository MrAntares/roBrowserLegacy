import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));

const { itemDirection, offset, reset, setOffsets } = await import('DB/Items/DoramItemOffset.js');

// SpriteLayerRenderer::GetItemOffset asks OffsetItemPos_GetOffsetForDoram(view, direction, sex) for a Doram's
// headgears and robe. From the client's offsetitempos.lub: view 8 moves 3 px left looking left (direction 2)
// and 3 px right looking right (6), for sex 0 only; view 2748 is 15 px up in every direction, for both sexes.
describe("a Doram's headgear and robe offsets (OffsetItemPos)", () => {
	it('turns the direction with the head and wraps it, as GetItemOffset does', () => {
		expect(itemDirection(2, 0)).toBe(2);
		expect(itemDirection(2, 1)).toBe(3);
		expect(itemDirection(2, 2)).toBe(1);
		expect(itemDirection(0, 2)).toBe(7);
		expect(itemDirection(7, 1)).toBe(0);
	});

	it('reads the offsets the lua gave, missing ones as none', () => {
		setOffsets('8,2,0,-3,0 8,6,0,3,0 8,2,1,0,0 2748,0,0,0,-15 2748,0,1,0,-15');
		expect(offset(8, 2, 0)).toEqual([-3, 0]);
		expect(offset(8, 6, 0)).toEqual([3, 0]);
		expect(offset(8, 2, 1)).toBeNull();
		expect(offset(2748, 0, 1)).toEqual([0, -15]);
		expect(offset(1, 0, 0)).toBeNull();
	});

	it('forgets the offsets on reset (a server without the lua)', () => {
		setOffsets('2748,0,1,0,-15');
		expect(offset(2748, 0, 1)).toEqual([0, -15]);
		reset();
		expect(offset(2748, 0, 1)).toBeNull();
	});
});
