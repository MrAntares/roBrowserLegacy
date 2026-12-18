/**
 * UI/Components/NpcMenu/NpcDialogLayout.js
 *
 * The NPC dialog (UISayDialogWnd) and menu (UIChoose3Wnd) rules that need no
 * DOM: where they open, the 300ms guard on answers and what the menu lists.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * SayDialogWndInfo::Reset and ChooseWndInfo::Reset: the default place and size
 */
export const DIALOG = Object.freeze({ x: 200, y: 100, width: 280, height: 180 });
export const MENU = Object.freeze({ x: 200, y: 300, width: 280, height: 120 });

/**
 * Where a window opens: where the player left it if that is on screen
 * (IsValid), else its default
 *
 * @param {{x: ?number, y: ?number}} saved
 * @param {{x: number, y: number, width: number, height: number}} info
 * @param {number} screenWidth
 * @param {number} screenHeight
 * @return {{x: number, y: number}}
 */
export function placeWindow(saved, info, screenWidth, screenHeight) {
	const x = saved?.x;
	const y = saved?.y;
	if (
		Number.isInteger(x) &&
		Number.isInteger(y) &&
		x >= 0 &&
		y >= 0 &&
		x <= screenWidth - info.width &&
		y <= screenHeight - info.height
	) {
		return { x, y };
	}
	return { x: info.x, y: info.y };
}

/**
 * Next and the menu's OK share g_session.m_itemSendTick: an answer within
 * 300ms of the last one is dropped
 */
let _lastSend = -Infinity;

/**
 * @param {number} now - ms
 * @return {boolean} true when the answer may go
 */
export function passSendGate(now) {
	if (now - _lastSend < 300) {
		return false;
	}
	_lastSend = now;
	return true;
}

/**
 * For the tests
 */
export function resetSendGate() {
	_lastSend = -Infinity;
}

const ITEM_TAG = /^\^nItemID\^(\d+)/;

/**
 * The menu's lines (CGameMode's ZC_MENU_LIST handler, UIChoose3Wnd's
 * UM_SETCHOOSE): the text split on ':', empty entries left out; a line that
 * starts with ^nItemID^<id> shows the item's name; a line that is the
 * refine window's "unequip" text (MSI_REF_UNEQUIP) is left out. The answer
 * for a line is its place among the lines shown, from 1.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {function(number): string} [options.itemName] - item id to its name
 * @param {string} [options.unequip] - MSI_REF_UNEQUIP's text
 * @return {Array<string>}
 */
export function menuLines(text, { itemName = null, unequip = null } = {}) {
	const lines = [];
	for (const entry of String(text ?? '').split(':')) {
		if (!entry.length || (unequip && entry === unequip)) {
			continue;
		}
		const tag = entry.match(ITEM_TAG);
		const id = tag ? parseInt(tag[1], 10) : 0;
		lines.push(id > 0 && itemName ? itemName(id) : entry);
	}
	return lines;
}
