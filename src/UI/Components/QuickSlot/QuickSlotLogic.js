/**
 * UI/Components/QuickSlot/QuickSlotLogic.js
 *
 * The quick slot bar's rules (UIQuickSlotWnd, CSession::SetHotkeyEntry),
 * kept apart from the DOM: where its two slots are, what may go in them and
 * how a new entry replaces an old one.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import ItemType from 'DB/Items/ItemType.js';

/** The two slots are hotkeys 36 and 37 of the server's list, after the 36 of the skill bar */
export const FIRST_INDEX = 36;
export const SLOTS = 2;

/** UIQuickSlotWnd's size (wndInfo.lub, UIQuikSlotWnd) */
export const WIDTH = 77;
export const HEIGHT = 34;

/** wndInfo.lub's default position */
export const DEFAULT_X = 900;
export const DEFAULT_Y = 0;

/** Space left between the skill bar and the quick slots when placed beside it */
export const DEFAULT_GAP = 4;

/** Right of this the bar is a handle that moves it (OnLBtnDown: x > 59) */
export const HANDLE_X = 60;

/**
 * SlotX: a slot's left edge
 *
 * @param {number} slot
 * @return {number}
 */
export function slotX(slot) {
	return slot * 29 + 5;
}

/**
 * LookupClientItem(id, requireIdentified): the first identified copy of an
 * item in the inventory, so an unidentified one does not hide it
 *
 * @param {Array<object>} list - inventory items
 * @param {number} id
 * @return {?object}
 */
export function identifiedItem(list, id) {
	return (list || []).find(item => item && item.ITID === id && item.IsIdentified) || null;
}

/** The skill bar's width (ShortCut.css), for a bar not laid out yet */
export const SHORTCUT_WIDTH = 280;

/**
 * The skill bar's box: its rect, or its place and CSS width while it is not
 * laid out yet (a rect of 0x0 would send the quick slots onto it)
 *
 * @param {?{left: number, right: number, top: number, bottom: number, width: number}} rect
 * @param {?{left: string, top: string}} style - the host's style
 * @return {?{left: number, right: number, top: number, bottom: number, width: number}}
 */
export function shortCutBox(rect, style) {
	if (rect && rect.width) {
		return rect;
	}
	const left = parseInt(style && style.left, 10);
	const top = parseInt(style && style.top, 10);
	if (Number.isNaN(left) || Number.isNaN(top)) {
		return null;
	}
	return { left, right: left + SHORTCUT_WIDTH, top, bottom: top + HEIGHT, width: SHORTCUT_WIDTH };
}

/**
 * Where the bar goes until it is moved: right of the skill bar, or left of
 * it when the screen is too narrow, else under it, so it never covers the
 * skill bar's buttons; wndInfo.lub's place without a skill bar
 *
 * @param {?{left: number, right: number, top: number, bottom: number, width: number}} bar - the skill bar's box
 * @param {number} screenWidth
 * @return {{x: number, y: number}}
 */
export function defaultPosition(bar, screenWidth) {
	if (!bar || !bar.width) {
		return { x: DEFAULT_X, y: DEFAULT_Y };
	}
	const right = Math.round(bar.right) + DEFAULT_GAP;
	if (right + WIDTH <= screenWidth) {
		return { x: right, y: Math.round(bar.top) };
	}
	const left = Math.round(bar.left) - DEFAULT_GAP - WIDTH;
	if (left >= 0) {
		return { x: left, y: Math.round(bar.top) };
	}
	const bottom = bar.bottom > bar.top ? bar.bottom : bar.top + HEIGHT;
	return { x: Math.max(0, Math.round(bar.left)), y: Math.round(bottom) + DEFAULT_GAP };
}

/**
 * The items DragAndDrop takes: identified, and usable, ammunition or
 * equipment that has a place to be worn
 *
 * @param {object} item - inventory item
 * @return {boolean}
 */
export function acceptsItem(item) {
	if (!item || !item.IsIdentified) {
		return false;
	}
	switch (item.type) {
		case ItemType.HEALING:
		case ItemType.USABLE:
		case ItemType.DELAYCONSUME:
		case ItemType.AMMO:
			return true;
		case ItemType.WEAPON:
		case ItemType.ARMOR:
		case ItemType.SHADOWGEAR:
			return !!item.location;
		default:
			return false;
	}
}

/**
 * CSession::SetHotkeyEntry: put an entry in a slot. An entry already on the
 * bar that is the same (same skill and level, or the same item) is cleared
 * first, so a thing is never on the bar twice; a skill without levels is
 * the same whatever level it was saved with.
 *
 * @param {Array<object>} entries - the two slots: {isSkill, ID, count}
 * @param {boolean} isSkill
 * @param {number} id - 0 to clear the slot
 * @param {number} count - the skill's level, 0 for an item
 * @param {number} slot
 * @param {function(number):boolean} [usesLevel] - whether a skill has levels
 * @return {Array<number>} the slots that changed, to send to the server
 */
export function setEntry(entries, isSkill, id, count, slot, usesLevel = () => true) {
	const changed = [];
	for (let index = 0; index < SLOTS; ++index) {
		const entry = entries[index];
		if (!entry || !entry.ID) {
			continue;
		}
		const same = entry.ID === id && entry.count === count && !!entry.isSkill === !!isSkill;
		const sameSkill = !!entry.isSkill && !!isSkill && entry.ID === id && !usesLevel(id);
		if (same || sameSkill) {
			entries[index] = { isSkill: false, ID: 0, count: 0 };
			changed.push(index);
		}
	}

	entries[slot] = id ? { isSkill: !!isSkill, ID: id, count: count || 0 } : { isSkill: false, ID: 0, count: 0 };
	if (!changed.includes(slot)) {
		changed.push(slot);
	}
	return changed;
}

/**
 * SkillUseTextFlat: "Name Use Lv 5 (Sp : 25)"
 *
 * @param {string} name
 * @param {number} level
 * @param {number} sp
 * @return {string}
 */
export function skillText(name, level, sp) {
	return `${name} Use Lv ${level} (Sp : ${sp})`;
}
