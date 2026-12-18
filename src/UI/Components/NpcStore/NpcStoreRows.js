/**
 * UI/Components/NpcStore/NpcStoreRows.js
 *
 * Item names in the shop windows' rows, as Ragexe 2026-02-19 draws them:
 * UIFrameWnd::DrawWrappedItemName at (76, row + 29) with the width each
 * window passes (UIItemShopWnd, UIItemSellWnd, UIItemPurchaseWnd,
 * UIMerchantItemShopWnd, UIMerchantItemPurchaseWnd).
 */

import { textWidth } from 'UI/GUI/TextWrap.js';

/**
 * Width a name gets in a list. A discounted (or overcharged) price
 * "40 -> 30" leaves less room, by the size of the old price.
 *
 * @param {number} width - the window's name width (100 shop/sell lists, 110 purchase list)
 * @param {number} price - the price before the discount
 * @param {boolean} discounted - whether a second price is shown
 * @return {number}
 */
export function itemNameWidth(width, price, discounted) {
	if (!discounted) {
		return width;
	}
	if (price >= 10000) {
		return 45;
	}
	if (price >= 1000) {
		return 55;
	}
	if (price >= 100) {
		return 70;
	}
	if (price >= 10) {
		return 80;
	}
	return width;
}

/**
 * UIMerchantItemShopWnd::Paint: a vendor's list gives the name what the
 * price " 1,000 " and "Z" leave of the window, at most 130.
 *
 * @param {number} windowWidth
 * @param {string} priceText - the price as drawn, without the "Z"
 * @param {function(string): number} [measure]
 * @return {number}
 */
export function vendingNameWidth(windowWidth, priceText, measure = textWidth) {
	const used = measure('Z') + measure(` ${priceText} `);
	return Math.min(windowWidth - used - 40 - 66, 130);
}

/**
 * UIWindow::DrawItemNameSegments: a name narrower than `width` stays on one
 * line. A longer one breaks character by character once the line has gone
 * past `width`, and the second line ends in "..." where the rest would
 * not fit.
 *
 * @param {string} name
 * @param {number} width
 * @param {function(string): number} [measure]
 * @return {string[]} one or two lines
 */
export function itemNameLines(name, width, measure = textWidth) {
	const chars = [...String(name)];
	if (measure(chars.join('')) < width) {
		return [chars.join('')];
	}

	const lines = [''];
	let offset = 0;
	for (let i = 0; i < chars.length; i++) {
		const char = chars[i];
		const reach = offset + measure(char);
		if (lines.length === 2 && reach >= width - 15 && reach + measure(chars.slice(i + 1).join('')) > width) {
			lines[1] += '...';
			break;
		}
		lines[lines.length - 1] += char;
		offset = reach;
		if (offset > width && i < chars.length - 1) {
			if (lines.length === 2) {
				break;
			}
			lines.push('');
			offset = 0;
		}
	}
	return lines;
}
