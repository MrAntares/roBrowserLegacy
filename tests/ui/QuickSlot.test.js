import { describe, it, expect } from 'vitest';

const { FIRST_INDEX, SLOTS, WIDTH, HEIGHT, acceptsItem, setEntry, skillText, slotX } = await import(
	'UI/Components/QuickSlot/QuickSlotLogic.js'
);
const ItemType = (await import('DB/Items/ItemType.js')).default;

const empty = () => [
	{ isSkill: false, ID: 0, count: 0 },
	{ isSkill: false, ID: 0, count: 0 }
];

describe('QuickSlot', () => {
	it('holds the server hotkeys 36 and 37 in a 77x34 bar', () => {
		expect(FIRST_INDEX).toBe(36);
		expect(SLOTS).toBe(2);
		expect([WIDTH, HEIGHT]).toEqual([77, 34]);
	});

	it('places the slots as UIQuickSlotWnd::SlotX does', () => {
		expect(slotX(0)).toBe(5);
		expect(slotX(1)).toBe(34);
	});

	it('takes usable items, ammunition and wearable equipment, identified', () => {
		expect(acceptsItem({ type: ItemType.HEALING, IsIdentified: true })).toBe(true);
		expect(acceptsItem({ type: ItemType.USABLE, IsIdentified: true })).toBe(true);
		expect(acceptsItem({ type: ItemType.AMMO, IsIdentified: true })).toBe(true);
		expect(acceptsItem({ type: ItemType.WEAPON, IsIdentified: true, location: 2 })).toBe(true);
		expect(acceptsItem({ type: ItemType.ARMOR, IsIdentified: true, location: 0 })).toBe(false);
		expect(acceptsItem({ type: ItemType.WEAPON, IsIdentified: false, location: 2 })).toBe(false);
		expect(acceptsItem({ type: ItemType.ETC, IsIdentified: true })).toBe(false);
		expect(acceptsItem({ type: ItemType.CARD, IsIdentified: true })).toBe(false);
		expect(acceptsItem(null)).toBe(false);
	});

	it('puts an entry in a slot and reports it', () => {
		const entries = empty();
		expect(setEntry(entries, true, 28, 10, 0)).toEqual([0]);
		expect(entries[0]).toEqual({ isSkill: true, ID: 28, count: 10 });
	});

	it('moves an entry already on the bar instead of keeping it twice (SetHotkeyEntry)', () => {
		const entries = empty();
		setEntry(entries, false, 501, 0, 1);
		expect(setEntry(entries, false, 501, 0, 0)).toEqual([1, 0]);
		expect(entries).toEqual([
			{ isSkill: false, ID: 501, count: 0 },
			{ isSkill: false, ID: 0, count: 0 }
		]);
	});

	it('keeps the same skill at two levels, but not a skill without levels', () => {
		const entries = empty();
		setEntry(entries, true, 28, 10, 0);
		setEntry(entries, true, 28, 5, 1);
		expect(entries.map(entry => entry.ID)).toEqual([28, 28]);

		const noLevels = empty();
		const usesLevel = id => id !== 2;
		setEntry(noLevels, true, 2, 1, 0, usesLevel);
		expect(setEntry(noLevels, true, 2, 3, 1, usesLevel)).toEqual([0, 1]);
		expect(noLevels.map(entry => entry.ID)).toEqual([0, 2]);
	});

	it('clears a slot with id 0', () => {
		const entries = empty();
		setEntry(entries, true, 28, 10, 0);
		expect(setEntry(entries, false, 0, 0, 0)).toEqual([0]);
		expect(entries[0]).toEqual({ isSkill: false, ID: 0, count: 0 });
	});

	it('writes a skill as SkillUseTextFlat does', () => {
		expect(skillText('Heal', 10, 40)).toBe('Heal Use Lv 10 (Sp : 40)');
	});
});
