/**
 * UI/Components/ItemParamChange/ItemParamChangeLogic.js
 *
 * What the item stat change popup (UIItemParamChangeDisplayWnd) counts: the
 * ATK and DEF of the equipment worn, from the client's itemParamTable.txt,
 * and what they become with another item in place of the one in its slot
 * (itemSlotTable.txt).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The equipment slots the popup counts: headgears, weapon, shield, armor,
 * garment, shoes and accessories (EQP_HEAD_LOW .. EQP_HEAD_MID); not ammo,
 * costumes or shadow gear
 */
export const WORN_LOCATIONS = 0x3ff;

/**
 * The popup's items: ATK and DEF
 */
export const LABELS = Object.freeze({ ATK: 269, DEF: 270 });

/**
 * CTableStorage::LoadTokens with '#' separators: the values of a table file,
 * without blank tokens and // comments
 *
 * @param {string} text
 * @return {Array<string>}
 */
export function tokens(text) {
	return text
		.split(/\r?\n/)
		.filter(line => !line.trim().startsWith('//'))
		.join('\n')
		.split('#')
		.map(token => token.trim())
		.filter(token => token !== '');
}

/**
 * itemParamTable.txt: id, ATK, DEF
 *
 * @param {string} text
 * @return {Map<number, Array<number>>}
 */
export function parseParams(text) {
	const list = tokens(text);
	const table = new Map();
	for (let i = 0; i + 2 < list.length; i += 3) {
		table.set(Number(list[i]), [Number(list[i + 1]) || 0, Number(list[i + 2]) || 0]);
	}
	return table;
}

/**
 * itemSlotTable.txt: id, equip location
 *
 * @param {string} text
 * @return {Map<number, number>}
 */
export function parseSlots(text) {
	const list = tokens(text);
	const table = new Map();
	for (let i = 0; i + 1 < list.length; i += 2) {
		table.set(Number(list[i]), Number(list[i + 1]) || 0);
	}
	return table;
}

/**
 * Where a worn item is, whichever field its packet gave
 *
 * @param {object} item
 * @return {number}
 */
function wornAt(item) {
	return (item.equipped || item.WearState || 0) & WORN_LOCATIONS;
}

/**
 * The ATK and DEF before and after, and which way each goes
 *
 * SumEquippedStats adds the worn items' values once each; the item chosen
 * (UM_PARAM) takes the place of what is worn where it goes (FindEquippedItem).
 *
 * @param {Array<object>} worn - equipped items: {ITID, equipped}
 * @param {number} itemId - the item looked at, or 0
 * @param {object} tables - {params, slots}
 * @return {{before: Array<number>, after: Array<number>}}
 */
export function compare(worn, itemId, { params, slots }) {
	const before = [0, 0];
	const counted = new Set();
	for (const item of worn) {
		if (!wornAt(item) || counted.has(item)) {
			continue;
		}
		counted.add(item);
		const values = params.get(item.ITID);
		if (values) {
			before[0] += values[0];
			before[1] += values[1];
		}
	}

	if (!itemId) {
		return { before, after: before.slice() };
	}

	const chosen = params.get(itemId) || [0, 0];
	const location = slots.get(itemId) || 0;
	const replaced = location ? worn.find(item => wornAt(item) & location) : null;
	const removed = (replaced && params.get(replaced.ITID)) || [0, 0];
	return {
		before,
		after: [chosen[0] + before[0] - removed[0], chosen[1] + before[1] - removed[1]]
	};
}

/**
 * DrawParamChangeArrow: up, level or down
 *
 * @param {number} before
 * @param {number} after
 * @return {string}
 */
export function direction(before, after) {
	if (before < after) {
		return 'up';
	}
	return before === after ? 'same' : 'down';
}
