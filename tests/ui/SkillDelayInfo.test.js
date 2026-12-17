import { describe, expect, it, vi } from 'vitest';

vi.mock('DB/Skills/SkillInfo.js', () => ({
	default: { 10: { MaxLv: 3 }, 20: { MaxLv: 2 }, 30: { MaxLv: 1 } }
}));

const { getSkillDelayList, setSkillDelayList, hasSkillDelayList, getElementalSize, SKILL_DELAY_FLAG } = await import(
	'DB/Skills/SkillDelayList.js'
);
const { formatDecimal } = await import('UI/GUI/Format.js');
const { besidePosition } = await import('UI/GUI/PlaceBeside.js');

describe('getSkillDelayList', () => {
	it('gives no table before the client file is read', () => {
		setSkillDelayList(null);
		expect(hasSkillDelayList()).toBe(false);
		expect(getSkillDelayList(10).rows).toEqual([{}, {}, {}]);
	});

	it('fills one row per level up to MaxLv, in the client column order', () => {
		setSkillDelayList({
			10: {
				SkillFlag: [4, 4096],
				SkillCastFixedDelay: [500, 400, 300, 200],
				SkillCastStatDelay: { 2: 1500 },
				SkillGlobalPostDelay: [1000],
				SkillSinglePostDelay: { 3: 2500.7 }
			}
		});
		const { rows, flag } = getSkillDelayList(10);
		expect(rows).toEqual([{ 0: 500, 2: 1000 }, { 0: 400, 1: 1500 }, { 0: 300, 3: 2500 }]);
		expect(flag & SKILL_DELAY_FLAG.NOREDUCT).toBeTruthy();
		expect(flag & SKILL_DELAY_FLAG.DISABLE_FIXEDCASTING_REDUCTION).toBeTruthy();
	});

	it('gives empty rows for a skill the table lacks', () => {
		expect(getSkillDelayList(20)).toEqual({ rows: [{}, {}], flag: 0 });
		expect(getSkillDelayList(99).rows).toEqual([]);
	});
});

describe('formatDecimal', () => {
	it('trims as the client FormatDecimal does', () => {
		expect(formatDecimal(1.5, 3, true)).toBe('1.5');
		expect(formatDecimal(0, 3, true)).toBe('0');
		expect(formatDecimal(10, 3, true)).toBe('10');
		expect(formatDecimal(0.0004, 3, true)).toBe('0');
		expect(formatDecimal(2.0005, 3, true)).toBe('2.001');
		expect(formatDecimal(1.5, 3)).toBe('1.500');
	});
});

describe('besidePosition', () => {
	const anchor = { x: 100, y: 50, width: 280, height: 200 };
	it('goes right of the anchor when it fits', () => {
		expect(besidePosition(345, 150, anchor, 1024, 768)).toEqual({ x: 380, y: 50 });
	});
	it('goes left when the right side has no room', () => {
		expect(besidePosition(345, 150, { ...anchor, x: 600 }, 1024, 768)).toEqual({ x: 255, y: 50 });
	});
	it('falls back to the screen edge, and stays above the bottom', () => {
		expect(besidePosition(345, 150, { ...anchor, x: 200, width: 700 }, 1024, 768)).toEqual({ x: 0, y: 50 });
		expect(besidePosition(345, 150, { ...anchor, x: 10, width: 700 }, 1024, 768)).toEqual({ x: 679, y: 50 });
		expect(besidePosition(345, 400, { ...anchor, y: 600 }, 1024, 768)).toEqual({ x: 380, y: 368 });
	});
	it('keeps a window taller or wider than the screen at its top left', () => {
		expect(besidePosition(345, 455, anchor, 844, 390)).toEqual({ x: 380, y: 0 });
		expect(besidePosition(900, 150, { ...anchor, x: 10, width: 700 }, 844, 390)).toEqual({ x: 0, y: 50 });
	});
});

describe('Elemental Action', () => {
	it('sizes elementals as CSession::GetElementalSize does', () => {
		expect([2114, 2115, 2116].map(getElementalSize)).toEqual([1, 2, 3]); // Agni S, M, L
		expect([2123, 2124, 2125].map(getElementalSize)).toEqual([1, 2, 3]); // Tera S, M, L
		expect([20816, 20820].map(getElementalSize)).toEqual([3, 3]); // Diluvio, Serpens
		expect([2113, 2126, -1].map(getElementalSize)).toEqual([0, 0, 0]);
	});

	it("gives level 1's skill cooldown as the elemental's size x 3s", () => {
		// SO_EL_ACTION 2461: not in SkillInfo here, so the row comes from nothing
		expect(getSkillDelayList(2461, { elementalSize: 2 }).rows).toEqual([{ 3: 6000 }]);
		expect(getSkillDelayList(2461).rows).toEqual([{ 3: 0 }]);
	});
});
