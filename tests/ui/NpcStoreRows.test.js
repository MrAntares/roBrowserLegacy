import { describe, it, expect } from 'vitest';

const { itemNameLines, itemNameWidth, vendingNameWidth } = await import('UI/Components/NpcStore/NpcStoreRows.js');

// Every character 7px wide, so the widths below read as character counts
const measure = text => [...text].length * 7;

describe('NpcStore row names (UIWindow::DrawItemNameSegments)', () => {
	it('keeps a name narrower than the width on one line', () => {
		expect(itemNameLines('Magnifier', 100, measure)).toEqual(['Magnifier']);
	});

	it('breaks inside a word once the line has gone past the width', () => {
		// 15 characters reach 105 > 100: the 15th stays on the first line
		expect(itemNameLines('Compressed Fly Wing', 100, measure)).toEqual(['Compressed Fly ', 'Wing']);
	});

	it('wraps a name exactly as wide as the width', () => {
		expect(itemNameLines('x'.repeat(20), 140, measure)).toEqual(['x'.repeat(20)]);
		expect(itemNameLines('x'.repeat(21), 140, measure)).toEqual(['x'.repeat(21)]);
		expect(itemNameLines('x'.repeat(22), 140, measure)).toEqual(['x'.repeat(21), 'x']);
	});

	it('ends the second line in "..." where the rest does not fit', () => {
		const lines = itemNameLines('Concentration Potion of the Ancient Kings', 100, measure);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe('Concentration P');
		// the 13th character reaches 91 >= 100 - 15 with more to come: "..." instead
		expect(lines[1]).toBe('otion of the...');
	});

	it('draws the whole second line when it fits', () => {
		expect(itemNameLines('Concentration Potion', 100, measure)).toEqual(['Concentration P', 'otion']);
	});
});

describe('NpcStore row name widths', () => {
	it('gives the shop and sell lists 100 and the purchase list 110', () => {
		expect(itemNameWidth(100, 1000, false)).toBe(100);
		expect(itemNameWidth(110, 1000, false)).toBe(110);
	});

	it('narrows the name by the size of the price a discount crosses out', () => {
		expect(itemNameWidth(100, 25000, true)).toBe(45);
		expect(itemNameWidth(100, 1000, true)).toBe(55);
		expect(itemNameWidth(100, 250, true)).toBe(70);
		expect(itemNameWidth(110, 40, true)).toBe(80);
		expect(itemNameWidth(110, 5, true)).toBe(110);
	});

	it("gives a vendor's rows what the price leaves, at most 130", () => {
		// 280 - Z (7) - " 1,000 " (49) - row left (40) - 66 = 118
		expect(vendingNameWidth(280, '1,000', measure)).toBe(118);
		// 280 - 7 - " 1,000,000 " (77) - 40 - 66 = 90
		expect(vendingNameWidth(280, '1,000,000', measure)).toBe(90);
		expect(vendingNameWidth(280, '5', measure)).toBe(130);
	});
});
