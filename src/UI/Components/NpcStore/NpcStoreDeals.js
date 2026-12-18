/**
 * UI/Components/NpcStore/NpcStoreDeals.js
 *
 * Deal rules of the client's NPC buy and sell windows (UIItemPurchaseWnd,
 * UIItemSellWnd, CGameMode's purchase and sell results), kept free of the DOM
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** Most of one item the purchase cart takes (MSI_LIMIT_BUY_ITEM2) */
export const MAX_PURCHASE_COUNT = 30000;

/**
 * Packet item types the client adds one at a time, without asking a quantity:
 * TYPE_ARMOR, WEAPON, BOW, BOTHHAND, ARMORTM, ARMORTB, ARMORMB, ARMORTMB, GUN
 * (rAthena sends pet eggs as 4 and shadow gear as 4 or 5)
 */
const ONE_EACH_TYPES = new Set([4, 5, 8, 9, 11, 12, 13, 14, 15]);

/**
 * @param {number} type - item type from the shop packet
 * @return {boolean} true for equipment, which goes in the cart one at a time
 */
export function isOneEach(type) {
	return ONE_EACH_TYPES.has(type);
}

/**
 * What UIItemPurchaseWnd's UM_DROP does with an item put in the purchase cart
 *
 * @param {object} deal
 * @param {number} deal.type - item type
 * @param {number} deal.requested - quantity asked for
 * @param {number} deal.inCart - quantity of the same item already in the cart
 * @param {number} deal.price - unit price
 * @param {number} deal.cartTotal - price of the cart before this item
 * @param {number} deal.budget - zeny the player has
 * @return {{count: number, messages: Array<{id: number, value?: number}>}} quantity to add
 *   and the red chat lines to print
 */
export function purchaseDrop({ type, requested, inCart, price, cartTotal, budget }) {
	if (isOneEach(type) && inCart > 0) {
		return { count: 0, messages: [{ id: 119 }] }; // MSI_EQUIPITEM_OLNY_ONE
	}

	const messages = [];
	// The zeny test uses the quantity asked for, before the 30000 cap
	const total = cartTotal + requested * price;
	let count = requested;

	if (inCart + count > MAX_PURCHASE_COUNT) {
		count = MAX_PURCHASE_COUNT - inCart;
		messages.push({ id: 1704, value: MAX_PURCHASE_COUNT }); // MSI_LIMIT_BUY_ITEM2
	}

	if (count <= 0) {
		return { count: 0, messages };
	}

	if (budget < total) {
		messages.push({ id: 55 }); // MSI_INSUFFICIENT_MONEY
		return { count: 0, messages };
	}

	return { count, messages };
}

/**
 * Chat line for ZC_PC_PURCHASE_RESULT (CGameMode::ReceiveItem1718Result)
 *
 * @param {number} result
 * @return {{id: number, success: boolean}|null} message id, and whether it is the cyan
 *   success colour; null for codes the client doesn't print
 */
export function purchaseResultMessage(result) {
	switch (result) {
		case 0:
			return { id: 54, success: true }; // MSI_DEAL_SUCCESS
		case 1:
			return { id: 55, success: false }; // MSI_INSUFFICIENT_MONEY
		case 2:
			return { id: 56, success: false }; // MSI_INSUFFICIENT_OVER_WEIGHT
		case 3:
			return { id: 221, success: false }; // MSI_INSUFFICIENT_OVER_COUNT
		case 9:
			return { id: 1940, success: false };
		case 10:
			return { id: 2917, success: true }; // sent by RODEX
		case 11:
			return { id: 3554, success: false };
		case 12:
			return { id: 3555, success: true };
		case 13:
			return { id: 3557, success: false };
		case 14:
			return { id: 3556, success: false };
		default:
			return null;
	}
}

/**
 * Chat line for ZC_PC_SELL_RESULT
 *
 * @param {number} result
 * @return {{id: number, success: boolean}|null}
 */
export function sellResultMessage(result) {
	switch (result) {
		case 0:
			return { id: 54, success: true }; // MSI_DEAL_SUCCESS
		case 1:
			return { id: 57, success: false }; // MSI_DEAL_FAIL
		default:
			return null;
	}
}

/**
 * What UIMerchantItemPurchaseWnd's UM_DROP does with an item put in a vendor's cart, or,
 * for a buying store, in the cart of items to sell
 *
 * @param {object} deal
 * @param {boolean} deal.buyingStore - selling to a buying store
 * @param {number} deal.requested - quantity asked for
 * @param {number} deal.inCart - quantity of the same item already in the cart
 * @param {number} deal.limit - vendor's stock, or the quantity the buyer still wants
 * @param {number} deal.price - unit price
 * @param {number} deal.pending - price of the cart before this item
 * @param {number} deal.zeny - zeny the player has
 * @return {{count: number, messages: Array<{id: number, value?: number}>}} quantity to add
 *   and the red chat lines to print
 */
export function merchantDrop({ buyingStore, requested, inCart, limit, price, pending, zeny }) {
	const messages = [];
	let total = inCart + requested;
	let count = requested;

	if (limit < total) {
		total = limit;
		count = limit - inCart;
		// MSI_BUYINGSTORE_SELLWND_LIMITNUM or MSI_CAN_BUY_ITEM_NUM
		messages.push({ id: buyingStore ? 1739 : 1706, value: limit });
	}
	if (total > MAX_PURCHASE_COUNT) {
		count = MAX_PURCHASE_COUNT - inCart;
		messages.push({ id: buyingStore ? 1705 : 1704, value: MAX_PURCHASE_COUNT });
	}

	if (count <= 0) {
		return { count: 0, messages };
	}

	if (buyingStore) {
		// What the sale brings must still fit in the zeny counter
		if (zeny + count * price + pending > 0x7fffffff) {
			messages.push({ id: 694 }); // MSI_OVER_OR_LOW_MONEY
			return { count: 0, messages };
		}
	} else if (zeny < count * price + pending) {
		messages.push({ id: 55 }); // MSI_INSUFFICIENT_MONEY
		return { count: 0, messages };
	}

	return { count, messages };
}

/** #FF6464, the client's colour for most failed purchases from a vendor (0x6464FF) */
export const VENDING_FAIL_COLOR = '#FF6464';

/**
 * Chat line for ZC_PC_PURCHASE_RESULT_FROMMC (CGameMode::ReceiveEquipItemNotice): nothing on
 * success; the arguments fill the message's %s and %d in order, a {message} one being
 * another message's text
 *
 * @param {number} result
 * @param {boolean} known - the bought item is still in the vendor's list
 * @param {number} value - the packet's count
 * @return {{id: number, args: Array, color: string|null}|null} color null for plain red
 */
export function vendingResultMessage(result, known, value) {
	switch (result) {
		case 6:
			return { id: 1695, args: [], color: VENDING_FAIL_COLOR }; // invalid store
		case 7:
			return { id: 1797, args: [], color: null }; // store unavailable
		case 15:
			return { id: 3701, args: [], color: null }; // buying store restricted
	}

	if (!known) {
		return null;
	}

	switch (result) {
		case 1:
			return { id: 229, args: ['name', { message: 55 }], color: VENDING_FAIL_COLOR };
		case 2:
			return { id: 229, args: ['name', { message: 56 }], color: VENDING_FAIL_COLOR };
		case 4:
			return { id: 240, args: ['name', value], color: VENDING_FAIL_COLOR };
		case 5:
			return { id: 281, args: ['name', value], color: VENDING_FAIL_COLOR };
		case 8:
			return { id: 229, args: ['name', { message: 1878 }], color: VENDING_FAIL_COLOR };
		default:
			return null;
	}
}

/**
 * Fill a message's %s and %d in order
 *
 * @param {string} text
 * @param {Array<string|number>} values
 * @return {string}
 */
export function formatMessage(text, values) {
	return values.reduce((out, value) => out.replace(/%[sd]/, () => String(value)), text);
}

/**
 * UIParaItemPurchaseWnd UM_DROP: whether adding a market item overloads the player
 * (MSI_PARA_PURCHASE_ITEM_WEIGHT). The client keeps weights in whole units: the packets'
 * tenths / 10, truncated, for the player (SP_WEIGHT, SP_MAXWEIGHT) and each shop item.
 *
 * @param {object} drop
 * @param {number} drop.weight - the player's weight, in tenths as the packet sends it
 * @param {number} drop.maxWeight - in tenths
 * @param {number} drop.itemWeight - the item's weight from the shop packet, in tenths
 * @param {number} drop.count - how many are added
 * @param {Array<{weight: number, count: number}>} drop.cart - what the cart holds, weights in tenths
 * @return {boolean}
 */
export function marketOverweight({ weight, maxWeight, itemWeight, count, cart }) {
	const whole = tenths => Math.trunc((tenths || 0) / 10);
	const total = cart.reduce((sum, entry) => sum + whole(entry.weight) * entry.count, whole(itemWeight) * count);
	return total + whole(weight) > whole(maxWeight);
}
