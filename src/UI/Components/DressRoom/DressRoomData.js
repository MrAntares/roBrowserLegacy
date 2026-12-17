/**
 * UI/Components/DressRoom/DressRoomData.js
 *
 * The dress room's four lists (UISecondCostumeWnd::LoadLists), from the
 * client's lua files/dressroom/dress_f.lub and jobdresslist.lub.
 *
 * The client asks `_get_DressHeadPaletteList(sex, index)` and its siblings,
 * but those getters take the index alone and read `_DressHeadPaletteList`,
 * `_DressHeadstyleList`, `_DressBodyPaletteList` and `_DressList`, while the
 * data defines one table per sex (`..._m`, `..._f`). Every call fails, so
 * Ragexe 2026-02-19 shows four empty lists. The tables are read here by sex,
 * as the data means them.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The lists in the combo box's order, with their tables and messages
 * (MSI_DRESSROOM_HEARCOLOR .. MSI_DRESSROOM_BODYSTYLE)
 */
export const TABS = Object.freeze([
	Object.freeze({ table: '_DressHeadPaletteList', msg: 2763, look: 'headPalette' }),
	Object.freeze({ table: '_DressHeadstyleList', msg: 2764, look: 'head' }),
	Object.freeze({ table: '_DressBodyPaletteList', msg: 2765, look: 'bodyPalette' }),
	Object.freeze({ table: '_DressList', msg: 2766, look: 'body', byJob: true })
]);

/**
 * The table of a sex: `_f` for 0 (female), `_m` for 1, as CSession::GetCurrentSex counts
 *
 * @param {string} table
 * @param {number} sex
 * @return {string}
 */
export function tableName(table, sex) {
	return table + (sex === 0 ? '_f' : '_m');
}

/**
 * A lua list of {name, value} pairs, indexed from 1, as plain entries
 *
 * @param {object|Map|Array} list - what wasmoon gives for the table
 * @return {Array<{name: string, value: number}>}
 */
export function readEntries(list) {
	const entries = [];
	if (!list || typeof list !== 'object') {
		return entries;
	}
	const at = key => (list instanceof Map ? list.get(key) : list[key]);
	for (let index = 1; ; index++) {
		const pair = at(index);
		if (!pair) {
			break;
		}
		const name = pair instanceof Map ? pair.get(1) : pair[1];
		const value = pair instanceof Map ? pair.get(2) : pair[2];
		if (name === undefined || name === null) {
			break;
		}
		entries.push({ name: String(name), value: Number(value) || 0 });
	}
	return entries;
}

/**
 * UISecondCostumeWnd::FindEntryIndex: the row holding a value, the first one when none does
 *
 * @param {Array<{value: number}>} entries
 * @param {number} value
 * @return {number}
 */
export function findEntryIndex(entries, value) {
	const index = entries.findIndex(entry => entry.value === value);
	return index < 0 ? 0 : index;
}

/**
 * UISecondCostumeWnd::SelectedEntryValue: the selected row's value, 0 without one
 * (a job missing from _DressList wears its own clothes)
 *
 * @param {Array<{value: number}>} entries
 * @param {number} selected
 * @return {number}
 */
export function selectedValue(entries, selected) {
	return selected >= 0 && selected < entries.length ? entries[selected].value : 0;
}

/**
 * EquipmentResourceMgr::GetHeadName / GetHeadPalName: Doram sprites only cover
 * hairstyles 1..10 (anything outside draws style 10).
 */
export const DORAM_HEAD_MIN = 1;
export const DORAM_HEAD_MAX = 10;

/**
 * Filter a tab's entries to values the job's sprites can render.
 * Client dressroom lua has no separate Doram hairstyle table, so the shared
 * list is filtered to supported Doram IDs before matching or displaying.
 *
 * @param {Array<{name: string, value: number}>} entries
 * @param {{look: string}} tab
 * @param {boolean} isDoram
 * @return {Array<{name: string, value: number}>}
 */
export function filterTabEntries(entries, tab, isDoram) {
	if (isDoram && tab.look === 'head') {
		return entries.filter(entry => entry.value >= DORAM_HEAD_MIN && entry.value <= DORAM_HEAD_MAX);
	}
	return entries;
}

/**
 * The ◀ and ▶ buttons (ID_LEFT, ID_RIGHT): the preview turns through the 8 directions
 *
 * @param {number} direction
 * @param {number} step - +1 for ◀, -1 for ▶
 * @return {number}
 */
export function turn(direction, step) {
	return (direction + step + 8) % 8;
}
