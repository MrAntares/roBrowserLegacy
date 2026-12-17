import { describe, it, expect } from 'vitest';

const { LABELS, WORN_LOCATIONS, compare, direction, parseParams, parseSlots, tokens } = await import(
	'UI/Components/ItemParamChange/ItemParamChangeLogic.js'
);

// Shaped like the client's data/itemparamtable.txt and itemslottable.txt
const PARAMS = '// id#ATK#DEF#\r\n1201#17#0#\r\n2101#0#2#\r\n2103#0#4#\r\n2401#0#1#\r\n2627#0#1#\r\n1151#185#0#\r\n';
const SLOTS = '1201#2#\r\n2101#32#\r\n2103#32#\r\n2401#64#\r\n2627#136#\r\n1151#34#\r\n';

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
		// A two-handed sword takes the dagger's place
		expect(compare(worn, 1151, tables())).toEqual({ before: [17, 2], after: [185, 2] });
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
