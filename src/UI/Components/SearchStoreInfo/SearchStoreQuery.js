/**
 * UI/Components/SearchStoreInfo/SearchStoreQuery.js
 *
 * What the vendor search window does with what is typed and what comes
 * back: item names to ids (SearchItemIds), the price checks of its ID_FIND,
 * and the price as UIWindow::DrawAmount draws it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import ItemTable from 'DB/Items/ItemTable.js';

/**
 * atoi: the leading integer, 0 without one
 *
 * @param {string} text
 * @return {number}
 */
export function atoi(text) {
	const match = /^\s*[+-]?\d+/.exec(text);
	return match ? parseInt(match[0], 10) | 0 : 0;
}

/**
 * SearchItemIds: the items, by ascending id, whose name contains the query
 * (or is the query, without "Include similar items?"), and also those whose
 * card name (cardprefixnametable) does; with cardsOnly, only items that
 * have a card name
 *
 * @param {string} query
 * @param {boolean} cardsOnly
 * @param {boolean} partial
 * @param {object} [table] - ItemTable
 * @return {Array<number>}
 */
export function searchItemIds(query, cardsOnly, partial, table = ItemTable) {
	const result = [];
	const match = name => (partial && name.indexOf(query) !== -1) || name === query;

	for (const key of Object.keys(table)) {
		const item = table[key];
		const cardName = item.prefixName || '';

		if (cardsOnly && !cardName) {
			continue;
		}
		if (!item.identifiedDisplayName) {
			continue;
		}
		if (match(item.identifiedDisplayName) || (cardName && match(cardName))) {
			result.push(parseInt(key, 10));
		}
	}

	return result;
}

/**
 * The price range as ID_FIND takes it: each price typed must read back the
 * same as "%d", and the lowest must not be over the highest
 *
 * @param {string} minText
 * @param {string} maxText
 * @return {{valid: boolean, minPrice: number, maxPrice: number}}
 */
export function parsePrices(minText, maxText) {
	const minPrice = atoi(minText);
	const maxPrice = atoi(maxText);
	// the packet carries the prices unsigned: a negative one would be read as billions
	const valid = !(
		minPrice < 0 ||
		maxPrice < 0 ||
		(maxText.length && minPrice > maxPrice) ||
		(minText.length && String(minPrice) !== minText) ||
		(maxText.length && String(maxPrice) !== maxText)
	);
	return { valid, minPrice, maxPrice };
}

/**
 * FormatGroupedInteger + " Z"
 *
 * @param {number} price
 * @return {string}
 */
export function formatPrice(price) {
	return `${String(price).replace(/\B(?=(\d{3})+(?!\d))/g, ',')} Z`;
}

/**
 * UIWindow::DrawAmount: the colour by amount. An outlined amount is drawn
 * at x in its first colour, then at x - 1 in its second: here the second
 * colour with a shadow 1px right in the first.
 *
 * @param {number} price
 * @return {{color: string, shadow: string}}
 */
export function priceStyle(price) {
	const tiers = [
		[1000000000, '#ff007f', '#ff0000'],
		[100000000, '#c8c864', '#000000'],
		[10000000, '#ff0000', null],
		[1000000, '#00ff00', '#000000'],
		[100000, '#0000ff', null],
		[10000, '#ff1eff', null],
		[1000, '#ffff00', '#ff0000'],
		[100, '#00ffff', '#0000ff'],
		[10, '#c800c8', '#0000ff'],
		[-Infinity, '#00ffff', '#000000']
	];
	const [, first, second] = tiers.find(([min]) => price >= min);
	return second ? { color: second, shadow: `1px 0 0 ${first}` } : { color: first, shadow: 'none' };
}
