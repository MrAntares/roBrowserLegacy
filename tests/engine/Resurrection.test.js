import { describe, expect, it } from 'vitest';
import StatusConst from 'DB/Status/StatusConst.js';
import { RESURRECTION_ITEMS, canResurrect } from 'Engine/MapEngine/Resurrection.js';

const holding = ids => id => (ids.includes(id) ? 1 : 0);

describe('Resurrection (UIEscOptionWnd death mode)', () => {
	it('offers it for every token the client looks for', () => {
		for (const id of RESURRECTION_ITEMS) {
			expect(canResurrect(holding([id]), false, [])).toBe(true);
		}
		expect(RESURRECTION_ITEMS).toEqual([7621, 6833, 6316, 6293, 25310]);
	});

	it('not without a token or Light of Regene', () => {
		expect(canResurrect(holding([501]), false, [])).toBe(false);
	});

	it('ignores tokens on PK, siege and event PvP maps', () => {
		expect(canResurrect(holding([7621]), true, [])).toBe(false);
	});

	it('offers it under Light of Regene, on any map', () => {
		expect(canResurrect(holding([]), false, [StatusConst.LIGHT_OF_REGENE])).toBe(true);
		expect(canResurrect(holding([]), true, [StatusConst.LIGHT_OF_REGENE])).toBe(true);
	});
});
