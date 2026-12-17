import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));
vi.mock('DB/Loaders/LuaRuntime.js', () => ({ lua: null }));

import TipBoxManager from 'DB/TipBox/TipBoxManager.js';
import { createTipTag, tipTagId, tipTagNumber, tipTagText, tipTagTitle } from 'DB/TipBox/TipTag.js';

function addTip(id, title) {
	const tip = TipBoxManager.entry(id);
	tip.title = title;
	TipBoxManager.maxTipId = Math.max(TipBoxManager.maxTipId, id);
}

describe('tip tags (UIItemTagCtrl::AddSkillTag, UIChatHisBox)', () => {
	beforeEach(() => {
		TipBoxManager.entries = new Map();
		TipBoxManager.maxTipId = 0;
	});

	it('writes the tip id in base 62, two digits at least (ItemLinkNumberText)', () => {
		expect(tipTagNumber(5)).toBe('05');
		expect(tipTagNumber(61)).toBe('0Z');
		expect(tipTagNumber(62)).toBe('10');
		expect(tipTagNumber(1000)).toBe('g8');
		expect(createTipTag(5)).toBe("<ITEML>00000T05%0&0'0(1)0</ITEML>");
	});

	it('reads the tip back from a tag, and nothing from an item link', () => {
		for (const id of [1, 5, 62, 1000, 11000]) {
			expect(tipTagId(createTipTag(id))).toBe(id);
		}
		expect(tipTagId('<ITEML>00000T0g8</ITEML>')).toBe(1000);
		expect(tipTagId('<ITEML>000001h%02</ITEML>')).toBeNull();
		expect(tipTagId('<ITEM>Apple<INFO>512</INFO></ITEM>')).toBeNull();
	});

	it('names a tip by its title up to #, cut after 17 characters when longer than 21', () => {
		addTip(2, 'Help: Command List#/h');
		addTip(7, 'Stats: AGI(Agility)#Stats');
		addTip(9, 'Cash Purchase and Item Mall');
		expect(tipTagTitle(2)).toEqual({ title: 'Help: Command List', label: 'Help: Command List' });
		expect(tipTagTitle(7).label).toBe('Stats: AGI(Agility)');
		expect(tipTagTitle(9)).toEqual({ title: 'Cash Purchase and Item Mall', label: 'Cash Purchase and...' });
	});

	it('shows a tag as <title> in text, and drops one for a tip it does not know', () => {
		addTip(2, 'Help: Command List#/h');
		expect(tipTagText(createTipTag(2))).toBe('<Help: Command List>');
		expect(tipTagText(createTipTag(3))).toBe('');
		expect(tipTagText(createTipTag(50))).toBe('');
		expect(tipTagText('<ITEML>000001h</ITEML>')).toBeNull();
	});
});
