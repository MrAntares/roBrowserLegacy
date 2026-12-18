import { beforeEach, describe, expect, it } from 'vitest';
import {
	DIALOG,
	MENU,
	menuLines,
	passSendGate,
	placeWindow,
	resetSendGate
} from 'UI/Components/NpcMenu/NpcDialogLayout.js';

describe('NPC dialog and menu placement (SayDialogWndInfo, ChooseWndInfo)', () => {
	it('opens the dialog at (200, 100) and the menu at (200, 300), both 280 wide', () => {
		expect(DIALOG).toEqual({ x: 200, y: 100, width: 280, height: 180 });
		expect(MENU).toEqual({ x: 200, y: 300, width: 280, height: 120 });
		expect(placeWindow({ x: null, y: null }, DIALOG, 800, 600)).toEqual({ x: 200, y: 100 });
		expect(placeWindow({ x: null, y: null }, MENU, 800, 600)).toEqual({ x: 200, y: 300 });
	});

	it('opens where the player left it while that is on screen', () => {
		expect(placeWindow({ x: 520, y: 420 }, DIALOG, 800, 600)).toEqual({ x: 520, y: 420 });
		expect(placeWindow({ x: 520, y: 480 }, MENU, 800, 600)).toEqual({ x: 520, y: 480 });
	});

	it('goes back to its default when the saved place is off screen (IsValid)', () => {
		expect(placeWindow({ x: 521, y: 100 }, DIALOG, 800, 600)).toEqual({ x: 200, y: 100 });
		expect(placeWindow({ x: 100, y: 421 }, DIALOG, 800, 600)).toEqual({ x: 200, y: 100 });
		expect(placeWindow({ x: -1, y: 100 }, DIALOG, 800, 600)).toEqual({ x: 200, y: 100 });
		expect(placeWindow({ x: 600, y: 500 }, MENU, 1024, 768)).toEqual({ x: 600, y: 500 });
	});
});

describe('answer guard (g_session.m_itemSendTick)', () => {
	beforeEach(() => resetSendGate());

	it('drops an answer within 300ms of the last one', () => {
		expect(passSendGate(1000)).toBe(true);
		expect(passSendGate(1299)).toBe(false);
		expect(passSendGate(1300)).toBe(true);
	});

	it('counts from the last answer sent, not the last one dropped', () => {
		expect(passSendGate(1000)).toBe(true);
		expect(passSendGate(1200)).toBe(false);
		expect(passSendGate(1300)).toBe(true);
	});
});

describe('menu lines (ZC_MENU_LIST, UIChoose3Wnd UM_SETCHOOSE)', () => {
	it('splits on ":" and leaves out empty entries', () => {
		expect(menuLines('[ Main Facilities ]::Cancel:')).toEqual(['[ Main Facilities ]', 'Cancel']);
		expect(menuLines('')).toEqual([]);
	});

	it('shows the item name for a ^nItemID^ line', () => {
		const itemName = id => (id === 501 ? 'Red Potion' : `item ${id}`);
		expect(menuLines('^nItemID^501:Leave', { itemName })).toEqual(['Red Potion', 'Leave']);
		expect(menuLines('^nItemID^0:Leave', { itemName })).toEqual(['^nItemID^0', 'Leave']);
	});

	it('leaves out the refine window\'s "unequip" line, which takes no number', () => {
		const lines = menuLines('Armor:Unequip:Weapon', { unequip: 'Unequip' });
		expect(lines).toEqual(['Armor', 'Weapon']);
		// Weapon is answered as 2, as the client does
		expect(lines.indexOf('Weapon') + 1).toBe(2);
	});
});
