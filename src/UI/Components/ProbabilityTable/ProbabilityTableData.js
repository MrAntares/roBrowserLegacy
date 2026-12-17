/**
 * UI/Components/ProbabilityTable/ProbabilityTableData.js
 *
 * The probability table's rules, apart from the DOM: the package boxes of
 * ProbabilityInfo/PackageItem.lub (CNeoPackageItemMgr), the boxes the help
 * button is shown for (CPaidPackageItemMgr), the rows and odds the window
 * lists (CUIProbabilityTable::SetItem) and its search.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The first clients with the probability table and the help button of the
 * item description (kRO patch of 2018-10-24)
 */
export const PROBABILITY_TABLE_PACKETVER = 20181024;

/** The rows' colours, by group: the first group white (BindItem, 0xFFFFFFFF / 0xFFFFEFE7) */
export const ROW_COLORS = ['#ffffff', '#e7efff'];

/**
 * CNeoPackageItemMgr::InsertPackage, for each call main() made
 *
 * @param {Array<{packageId: number, group: number, itemId: number, name: string, probability: number}>} calls
 * @return {Map<number, Map<number, {total: number, items: Array<{itemId: number, name: string, probability: number}>}>>}
 */
export function buildPackages(calls) {
	const packages = new Map();
	for (const call of calls) {
		if (!packages.has(call.packageId)) {
			packages.set(call.packageId, new Map());
		}
		const groups = packages.get(call.packageId);
		if (!groups.has(call.group)) {
			groups.set(call.group, { total: 0, items: [] });
		}
		const group = groups.get(call.group);
		group.total += call.probability;
		group.items.push({ itemId: call.itemId, name: call.name, probability: call.probability });
	}
	return packages;
}

/**
 * ResolvePackageId: an item may name another item's package (iteminfo's PackageID)
 *
 * @param {number} itemId
 * @param {function(number): number} packageIdOf - the item's PackageID, or 0
 * @return {number}
 */
export function resolvePackageId(itemId, packageIdOf) {
	const packageId = packageIdOf ? packageIdOf(itemId) : 0;
	return packageId || itemId;
}

/**
 * CPaidPackageItemMgr: every item SimpleCashShopScript.lub sells (C_AddItemSold)
 * that opens a package, and, through AddItem, what those packages and the
 * selectable boxes among them hold
 *
 * @param {Array<number>} sold
 * @param {function(number): ?Map} findPackage - FindPackage
 * @param {function(number): ?Array<Array<number>>} selectPackageItems - a select box's items, per tab, or null
 * @return {Set<number>}
 */
export function paidItems(sold, findPackage, selectPackageItems) {
	const items = new Set();
	const add = itemId => {
		if (items.has(itemId)) {
			return;
		}
		const groups = findPackage(itemId);
		if (groups) {
			items.add(itemId);
			for (const group of groups.values()) {
				group.items.forEach(entry => add(entry.itemId));
			}
		}
		const tabs = selectPackageItems(itemId);
		if (!tabs) {
			return;
		}
		items.add(itemId);
		tabs.forEach(tab => tab.forEach(add));
	};
	sold.forEach(add);
	return items;
}

/**
 * SetItem: the package's groups in order, each sorted by its weight (a
 * stable sort, from the lightest), the group colours alternating. Group 0 is
 * always given; the others hold weight / total, rounded to four decimals.
 *
 * @param {?Map} groups - FindPackage's
 * @return {Array<{name: string, value: number, color: string}>} value: the odds in 1/10000 of a percent
 */
export function packageRows(groups) {
	const rows = [];
	if (!groups) {
		return rows;
	}
	let color = 1;
	[...groups.entries()]
		.sort((a, b) => a[0] - b[0])
		.forEach(([groupId, group]) => {
			color ^= 1;
			[...group.items]
				.sort((a, b) => a.probability - b.probability)
				.forEach(entry => {
					let value = 1000000;
					if (groupId !== 0) {
						value = Math.trunc((Math.trunc((1e7 * entry.probability) / group.total) + 5) / 10);
					}
					rows.push({ name: entry.name, value, color: ROW_COLORS[color] });
				});
		});
	return rows;
}

/**
 * "%.4lf%%"
 *
 * @param {number} value - in 1/10000 of a percent
 * @return {string}
 */
export function formatProbability(value) {
	const whole = Math.floor(value / 10000);
	return `${whole}.${String(value - whole * 10000).padStart(4, '0')}%`;
}

/**
 * Search: the next row whose name has the word (case ignored). The same word
 * again goes on from the row after the selected one, round to the top.
 *
 * @param {Array<string>} names
 * @param {string} keyword
 * @param {number} selected - -1 for none
 * @param {string} lastSearch
 * @return {number} -1 when no row has it
 */
export function findRow(names, keyword, selected, lastSearch) {
	if (!names.length || !keyword) {
		return -1;
	}
	const word = keyword.toLowerCase();
	const matches = index => names[index].toLowerCase().includes(word);
	const again = keyword === lastSearch;
	const start = again && selected !== names.length - 1 ? selected + 1 : 0;
	for (let i = Math.max(0, start); i < names.length; ++i) {
		if (matches(i)) {
			return i;
		}
	}
	if (again) {
		for (let i = 0; i < names.length; ++i) {
			if (matches(i)) {
				return i;
			}
		}
	}
	return -1;
}

function escapeHtml(text) {
	return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

/**
 * HighlightKeyword: every place the word is, in bold red (^FF0000<B> ... ^000000</B>)
 *
 * @param {string} name
 * @param {string} keyword - empty for none
 * @return {string} html
 */
export function highlightHtml(name, keyword) {
	if (!keyword) {
		return escapeHtml(name);
	}
	const lower = name.toLowerCase();
	const word = keyword.toLowerCase();
	let html = '';
	let from = 0;
	let at = lower.indexOf(word);
	while (at !== -1) {
		html += escapeHtml(name.slice(from, at));
		html += `<b class="found">${escapeHtml(name.slice(at, at + word.length))}</b>`;
		from = at + word.length;
		at = lower.indexOf(word, from);
	}
	return html + escapeHtml(name.slice(from));
}
