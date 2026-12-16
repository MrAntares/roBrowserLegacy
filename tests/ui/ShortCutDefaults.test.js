import { describe, expect, it } from 'vitest';

const { addMissingShortCuts } = await import('Preferences/ShortCutControls.js');

const sc = (key, alt = true) => ({ init: { key, alt, ctrl: false, shift: false }, cust: false, component: 'X', cmd: 'TOGGLE' });

describe('addMissingShortCuts', () => {
	it('adds shortcuts a saved table does not have, keeping the saved keys', () => {
		const saved = { Inventory: { ...sc(69), cust: { key: 70, alt: true, ctrl: false, shift: false } } };
		addMissingShortCuts(saved, { Inventory: sc(69), MemorialDungeon: sc(66) });
		expect(saved.Inventory.cust.key).toBe(70);
		expect(saved.MemorialDungeon.init.key).toBe(66);
		expect(saved.MemorialDungeon.cust).toBe(false);
	});

	it('adds a new shortcut unbound when the player already uses its key', () => {
		const saved = { Inventory: { ...sc(69), cust: { key: 66, alt: true, ctrl: false, shift: false } } };
		addMissingShortCuts(saved, { Inventory: sc(69), MemorialDungeon: sc(66) });
		expect(saved.Inventory.cust.key).toBe(66);
		expect(saved.MemorialDungeon.cust.key).toBe(0);
	});
});
