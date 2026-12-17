import { describe, it, expect } from 'vitest';

const { LABELS, WORN_LOCATIONS, compare, direction, parseParams, parseSlots, tokens } = await import(
	'UI/Components/ItemParamChange/ItemParamChangeLogic.js'
);

// Shaped like the client's data/itemparamtable.txt and itemslottable.txt
const PARAMS =
	'// id#ATK#DEF#\r\n' +
	'1201#17#0#\r\n' +
	'2101#0#2#\r\n' +
	'2103#0#4#\r\n' +
	'2401#0#1#\r\n' +
	'2627#0#1#\r\n' +
	'1151#185#0#\r\n' +
	'1154#115#0#\r\n' +
	'2201#0#1#\r\n' +
	'2205#0#3#\r\n' +
	'2207#0#2#\r\n' +
	'2228#0#6#\r\n' +
	'2230#0#5#\r\n';
const SLOTS =
	'1201#2#\r\n' +
	'2101#32#\r\n' +
	'2103#32#\r\n' +
	'2401#64#\r\n' +
	'2627#136#\r\n' +
	'1151#34#\r\n' +
	'1154#34#\r\n' +
	'2201#512#\r\n' +
	'2205#256#\r\n' +
	'2207#1#\r\n' +
	'2228#768#\r\n' +
	'2230#513#\r\n';

const tables = () => ({ params: parseParams(PARAMS), slots: parseSlots(SLOTS) });

describe('ItemParamChange', () => {
	it('shows MSI_ATK and MSI_DEF', () => {
		expect(LABELS).toEqual({ ATK: 269, DEF: 270 });
	});

	it('reads the tables as LoadTokens does: # separated, comments and blanks dropped', () => {
		expect(tokens('// note#1#\n1#2#\n\n3#4#')).toEqual(['1', '2', '3', '4']);
		expect(tables().params.get(1201)).toEqual([17, 0]);
		expect(tables().params.get(2103)).toEqual([0, 4]);
		expect(tables().slots.get(2627)).toEqual(136);
	});

	it('sums what is worn, each item once, and leaves costumes and ammo out', () => {
		const knife = { ITID: 1201, equipped: 2 };
		const guard = { ITID: 2101, equipped: 32 };
		const costume = { ITID: 2401, equipped: 0x2000 };
		const { before, after } = compare([knife, guard, knife, costume], 0, tables());
		expect(before).toEqual([17, 2]);
		expect(after).toEqual([17, 2]);
		expect(WORN_LOCATIONS & 0x2000).toBe(0);
	});

	it('puts the item looked at in place of the one worn in its slot', () => {
		const worn = [
			{ ITID: 1201, equipped: 2 },
			{ ITID: 2101, equipped: 32 }
		];
		// Buckler for the Guard
		expect(compare(worn, 2103, tables())).toEqual({ before: [17, 2], after: [17, 4] });
		// Sandals where nothing is worn
		expect(compare(worn, 2401, tables())).toEqual({ before: [17, 2], after: [17, 3] });
		// A two-handed sword displaces both the dagger and the shield
		expect(compare(worn, 1151, tables())).toEqual({ before: [17, 2], after: [185, 0] });
	});

	it('replaces an existing multi-slot item once across overlapping previews', () => {
		const twoHanded = { ITID: 1151, equipped: 34 };
		// Replacing a worn two-handed sword with a dagger, shield, or another two-handed sword
		expect(compare([twoHanded], 1201, tables())).toEqual({ before: [185, 0], after: [17, 0] });
		expect(compare([twoHanded], 2101, tables())).toEqual({ before: [185, 0], after: [0, 2] });
		expect(compare([twoHanded, twoHanded], 1154, tables())).toEqual({ before: [185, 0], after: [115, 0] });
	});

	it('displaces every distinct worn headgear in multi-slot headgear masks', () => {
		const top = { ITID: 2205, equipped: 256 };
		const mid = { ITID: 2201, equipped: 512 };
		const bottom = { ITID: 2207, equipped: 1 };
		// Top+Mid helm displaces both Top and Mid, keeping Bottom
		expect(compare([top, mid, bottom], 2228, tables())).toEqual({ before: [0, 6], after: [0, 8] });

		const topMid = { ITID: 2228, equipped: 768 };
		// Top-only headgear displaces the worn Top+Mid helm, keeping Bottom
		expect(compare([topMid, bottom], 2205, tables())).toEqual({ before: [0, 8], after: [0, 5] });
		// Mid+Bottom mask displaces both the worn Top+Mid helm and Bottom headgear once each
		expect(compare([topMid, bottom], 2230, tables())).toEqual({ before: [0, 8], after: [0, 5] });
	});

	it('swaps the first worn accessory for an accessory', () => {
		const worn = [
			{ ITID: 2627, equipped: 8 },
			{ ITID: 2627, equipped: 128 }
		];
		expect(compare(worn, 2627, tables())).toEqual({ before: [0, 2], after: [0, 2] });
	});

	it('counts an item missing from the table as 0, not as the last one', () => {
		const worn = [{ ITID: 2101, equipped: 32 }];
		expect(compare(worn, 2103, tables()).after).toEqual([0, 4]);
		expect(compare(worn, 99999, tables())).toEqual({ before: [0, 2], after: [0, 2] });
	});

	it('takes the location from WearState as well', () => {
		expect(compare([{ ITID: 2101, WearState: 32 }], 0, tables()).before).toEqual([0, 2]);
	});

	it('picks the arrow as DrawParamChangeArrow does', () => {
		expect(direction(2, 4)).toBe('up');
		expect(direction(2, 2)).toBe('same');
		expect(direction(4, 2)).toBe('down');
	});
});
