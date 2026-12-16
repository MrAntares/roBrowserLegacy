/**
 * DB/Items/SelectPackageItemTable.js
 *
 * The selectable package boxes of SelectPackage/SelectPackageItem_Cln.lub
 * (CSelectPackageItemMgr): for each box item, its tabs in order, each with
 * a name and the items it gives.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * @typedef {object} PackageItem
 * @property {number} ITID
 * @property {number} count
 * @property {number} hours - rental time, 0 for none
 * @property {number} RefiningLevel
 * @property {boolean} randomOption - comes with random options
 * @property {number} enchantgrade
 * @property {number} type - item type
 *
 * @typedef {object} PackageTab
 * @property {number} id - the group the server gives (BoxIndex)
 * @property {string} name
 * @property {PackageItem[]} items
 */

/** @type {Map<number, PackageTab[]>} */
const _packages = new Map();

/**
 * Lua tables keyed from 0 come out as objects: their entries in key order
 *
 * @param {object|Array} table
 * @return {Array<[number, *]>}
 */
function sortedEntries(table) {
	if (!table || typeof table !== 'object') {
		return [];
	}
	const entries = Array.isArray(table) ? table.map((value, i) => [i + 1, value]) : Object.entries(table);
	return entries
		.map(([key, value]) => [Number(key), value])
		.filter(([key, value]) => Number.isInteger(key) && value)
		.sort((a, b) => a[0] - b[0]);
}

const SelectPackageItemTable = {
	/**
	 * LoadTable: one tab per PackageTbl[box][tab], named by TabNameTbl
	 *
	 * @param {object} data - SelectPackageItemData
	 */
	fill(data) {
		_packages.clear();
		if (!data || typeof data !== 'object') {
			return;
		}
		const names = data.TabNameTbl || {};
		for (const [packageId, tabs] of sortedEntries(data.PackageTbl)) {
			// Keyed like the sets, whichever form the table came in
			const tabNames = new Map(sortedEntries(names[packageId]));
			const list = sortedEntries(tabs).map(([id, items]) => ({
				id,
				name: String(tabNames.get(id) || ''),
				items: sortedEntries(items).map(([, item]) => ({
					ITID: Number(item.item) || 0,
					count: Number(item.cnt) || 0,
					hours: Number(item.hour) || 0,
					RefiningLevel: Number(item.refine) || 0,
					randomOption: item.randomOption === true,
					enchantgrade: Number(item.grade) || 0,
					type: Number(item.type) || 0
				}))
			}));
			_packages.set(packageId, list);
		}
	},

	/**
	 * @param {number} itemId
	 * @return {boolean} the item opens a package box
	 */
	has(itemId) {
		return _packages.has(itemId);
	},

	/**
	 * @param {number} itemId
	 * @return {PackageTab[]}
	 */
	get(itemId) {
		return _packages.get(itemId) || [];
	}
};

export default SelectPackageItemTable;
