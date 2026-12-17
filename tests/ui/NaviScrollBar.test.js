import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));
vi.mock('DB/DBManager.js', () => ({ default: { INTERFACE_PATH: 'data/texture/' } }));

const {
	NAVI_SCROLL_PART,
	naviScrollPart,
	naviScrollRange,
	naviScrollTop,
	naviThumbLength,
	naviThumbOffset
} = await import('../../src/UI/Components/Navigation/NaviScrollBar.js');

describe('UIScrollBar_Navi', () => {
	it('takes its range from the rows that fit (UIListBox_NaviSearch::Refresh)', () => {
		// the search list: 80px, 5 rows
		expect(naviScrollRange(80, 6)).toEqual({ maximum: 1, visible: 5, total: 6 });
		expect(naviScrollRange(80, 3)).toEqual({ maximum: 0, visible: 5, total: 3 });
		// the group list: 244px, 15 rows
		expect(naviScrollRange(244, 40)).toEqual({ maximum: 25, visible: 15, total: 40 });
	});

	it('sizes and moves the thumb as UIScrollBar does, with 7px arrows', () => {
		const range = naviScrollRange(80, 6);
		expect(naviThumbLength(80, range)).toBe(Math.trunc((66 * 5) / 6));
		expect(naviThumbOffset(80, range, 0)).toBe(0);
		expect(naviThumbOffset(80, range, 1)).toBe(66 - 55);
		expect(naviThumbLength(80, naviScrollRange(80, 1000))).toBe(2);
	});

	it('hit-tests the arrows, the track and the thumb (UIScrollBar::Part)', () => {
		const range = naviScrollRange(80, 6);
		expect(naviScrollPart(80, range, 0, 3)).toBe(NAVI_SCROLL_PART.UP);
		expect(naviScrollPart(80, range, 0, 10)).toBe(NAVI_SCROLL_PART.THUMB);
		expect(naviScrollPart(80, range, 0, 70)).toBe(NAVI_SCROLL_PART.DOWN_PAGE);
		expect(naviScrollPart(80, range, 0, 75)).toBe(NAVI_SCROLL_PART.DOWN);
		expect(naviScrollPart(80, range, 1, 10)).toBe(NAVI_SCROLL_PART.UP_PAGE);
		expect(naviScrollPart(80, naviScrollRange(80, 3), 0, 10)).toBe(-1);
	});

	it('scrolls by rows and pages within the list (UM_SCROLLVERT)', () => {
		expect(naviScrollTop(0, 'line', 6, 244, 40)).toBe(6);
		expect(naviScrollTop(20, 'line', 6, 244, 40)).toBe(25);
		expect(naviScrollTop(3, 'line', -6, 244, 40)).toBe(0);
		expect(naviScrollTop(0, 'pageDown', 0, 244, 40)).toBe(14);
		expect(naviScrollTop(14, 'pageUp', 0, 244, 40)).toBe(0);
		expect(naviScrollTop(0, 'line', 1, 80, 3)).toBe(0);
	});
});
