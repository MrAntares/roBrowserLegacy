/**
 * UI/Components/NpcStore/ExpandedBarterCart.js
 *
 * The expanded barter shop's list and cart, as Ragexe 2026-02-19 keeps them
 * (CExpandedBarterMarketItemMgr), and the checks of its windows:
 * UIExpandedBarterItemPurchaseWnd::SendMsg UM_DROP and ::Purchase, and the
 * item count window's ITEM_DROP_COUNT_EXPANDED_BARTER_* states.
 *
 * No DOM here, so the rules can be tested on their own.
 */

import { isOneEach } from './NpcStoreDeals.js';

export const MAX_EXCHANGE_COUNT = 30000;

export const MSI = {
	INSUFFICIENT_MONEY: 55,
	OVER_WEIGHT: 56,
	EQUIPITEM_OLNY_ONE: 119,
	LIMIT_BUY_ITEM: 807,
	BARTERITEM_NAME_COUNT: 3553,
	EXCHANGED_FAILED: 3554,
	NO_ITEM_FOR_EXCHANGE: 3556,
	ITEM_OUT_OF_STOCK: 3557,
	EXCEED_LIMITED_ITEMNUM: 3568,
	CANNOT_EXCHANGE_ITEMS: 3665,
	BUY_ONE_AT_A_TIME: 3569,
	BARTER_ITEMLIST: 3689,
	LIMIT_HAVE_ITEM_CNT: 3691,
	EXCHANGE_ITEM_CNT: 3692,
	TOTAL_NEED_MONEY: 3699
};

/** TYPE_CASH_POINT_ITEM, the client's "shadow" type for this check (CSession::IsShadowItemType) */
const CASH_POINT_ITEM = 18;

/**
 * Items the window takes one at a time: equipment (IsEquipItemType) or a cash item
 *
 * @param {number} type
 * @return {boolean}
 */
export function isSingleItem(type) {
	return isOneEach(type) || type === CASH_POINT_ITEM;
}

/**
 * One shop entry from ZC_NPC_EXPANDED_BARTER_MARKET_ITEMINFO.
 * A stock of -1 is unlimited: the list draws the icon without a count.
 *
 * @param {object} item - packet item
 * @return {object}
 */
export function toEntry(item) {
	const stock = item.amount > 0x7fffffff ? item.amount - 0x100000000 : item.amount;
	return {
		id: item.index,
		ITID: item.ITID,
		type: item.type,
		value: stock,
		unlimited: stock === -1,
		// The client keeps weights in whole units: the packet's tenths / 10, truncated
		factor: Math.trunc(item.weight / 10),
		price: item.price,
		refine: item.RefiningLevel || 0,
		viewSprite: item.viewSprite,
		location: item.location,
		chunks: (item.currencyList || []).map(currency => ({
			ITID: currency.ITID,
			refine: currency.refine_level || 0,
			amount: currency.amount,
			type: currency.type
		}))
	};
}

/**
 * CExpandedBarterMarketItemMgr: `items` is the shop list, `entries` the cart,
 * `chunks` the items the cart costs, and `total` its zeny.
 */
export class ExpandedBarterCart {
	constructor(items = []) {
		this.items = items.map(toEntry);
		this.entries = [];
		this.chunks = [];
		this.total = 0;
	}

	findItem(id) {
		return this.items.find(item => item.id === id) || null;
	}

	findEntry(id) {
		return this.entries.find(entry => entry.id === id) || null;
	}

	/** GetValueById: how many of it the cart holds */
	inCart(id) {
		const entry = this.findEntry(id);
		return entry ? entry.value : 0;
	}

	/** GetWeightedTotal */
	weight() {
		return this.entries.reduce((sum, entry) => sum + entry.value * entry.factor, 0);
	}

	recalculateTotal() {
		this.total = this.entries.reduce((sum, entry) => sum + entry.price * entry.value, 0);
	}

	/**
	 * AddEntry: the list loses the stock, the cart and its costs grow
	 *
	 * @param {object} item - a shop entry
	 * @param {number} count
	 */
	add(item, count) {
		const entry = this.findEntry(item.id);
		if (entry) {
			entry.value += count;
		} else {
			this.entries.push({ ...item, chunks: item.chunks.map(c => ({ ...c })), value: count });
		}
		if (!item.unlimited) {
			item.value = Math.max(0, item.value - count);
		}
		item.chunks.forEach(chunk => {
			const cost = this.chunks.find(c => c.ITID === chunk.ITID && c.refine === chunk.refine);
			if (cost) {
				cost.amount += chunk.amount * count;
			} else {
				this.chunks.push({ ...chunk, amount: chunk.amount * count });
			}
		});
		this.recalculateTotal();
	}

	/**
	 * RemoveEntry: back from the cart to the list
	 *
	 * @param {number} id
	 * @param {number} count
	 */
	remove(id, count) {
		const entry = this.findEntry(id);
		if (!entry) {
			return;
		}
		entry.value -= count;
		if (entry.value <= 0) {
			this.entries.splice(this.entries.indexOf(entry), 1);
		}
		const item = this.findItem(id);
		if (item && !item.unlimited) {
			item.value += count;
		}
		entry.chunks.forEach(chunk => {
			const cost = this.chunks.find(c => c.ITID === chunk.ITID && c.refine === chunk.refine);
			if (cost) {
				cost.amount -= chunk.amount * count;
				if (cost.amount <= 0) {
					this.chunks.splice(this.chunks.indexOf(cost), 1);
				}
			}
		});
		this.recalculateTotal();
	}

	/**
	 * What the count window does with a quantity for the cart
	 * (ITEM_DROP_COUNT_EXPANDED_BARTER_PURCHASE): over 30000 is refused,
	 * otherwise it is clamped to the stock.
	 *
	 * @param {number} id
	 * @param {number} requested
	 * @return {{count: number, message?: {id: number}}}
	 */
	purchaseCount(id, requested) {
		if (requested <= 0) {
			return { count: 0 };
		}
		if (requested > MAX_EXCHANGE_COUNT) {
			return { count: 0, message: { id: MSI.LIMIT_BUY_ITEM } };
		}
		// GetItemValueById: the stock, 30000 when unlimited; a stock of 0 doesn't clamp
		const item = this.findItem(id);
		const limit = item ? (item.unlimited ? MAX_EXCHANGE_COUNT : item.value) : 0;
		return { count: limit !== 0 ? Math.min(requested, limit) : requested };
	}

	/**
	 * ITEM_DROP_COUNT_EXPANDED_BARTER_MARKET: back to the list, at most what the cart holds
	 *
	 * @param {number} id
	 * @param {number} requested
	 * @return {number}
	 */
	returnCount(id, requested) {
		const owned = this.inCart(id);
		if (requested <= 0 || owned <= 0) {
			return 0;
		}
		return Math.min(requested, owned);
	}

	/**
	 * UIExpandedBarterItemPurchaseWnd UM_DROP: the checks before an item goes in the cart
	 *
	 * @param {number} id - shop entry
	 * @param {number} count
	 * @param {object} player
	 * @param {number} player.zeny
	 * @param {number} player.weight
	 * @param {number} player.maxWeight
	 * @param {function(number, number): ?{count: number}} player.findItem - an inventory stack of
	 *   an item id with at least that refine
	 * @return {{ok: boolean, message?: {id: number, value?: number}}}
	 */
	checkDrop(id, count, player) {
		const item = this.findItem(id);
		if (!item) {
			return { ok: false, message: { id: MSI.EXCHANGED_FAILED } };
		}

		// HasItemCount then the stack itself: an item owned but no longer in the bag
		for (const chunk of item.chunks) {
			const owned = player.findItem(chunk.ITID, chunk.refine);
			if (owned && owned.count <= 0) {
				return { ok: false, message: { id: MSI.CANNOT_EXCHANGE_ITEMS } };
			}
		}

		if (isOneEach(item.type) && this.findEntry(id)) {
			return { ok: false, message: { id: MSI.EQUIPITEM_OLNY_ONE } };
		}
		if (item.type === CASH_POINT_ITEM && this.findEntry(id)) {
			return { ok: false, message: { id: MSI.BUY_ONE_AT_A_TIME } };
		}

		if (count + this.inCart(id) > MAX_EXCHANGE_COUNT) {
			return { ok: false, message: { id: MSI.EXCHANGE_ITEM_CNT, value: MAX_EXCHANGE_COUNT } };
		}

		// In whole units, as the client keeps them (SP_WEIGHT / 10): an item under 1 weighs 0
		// and skips the check
		if (item.factor > 0) {
			const available = Math.trunc(player.maxWeight / 10) - Math.trunc(player.weight / 10);
			const remaining = available - this.weight();
			if (Math.trunc(Math.trunc(remaining) / item.factor) < count) {
				return { ok: false, message: { id: MSI.OVER_WEIGHT } };
			}
		}

		if (count * item.price + this.total > player.zeny) {
			return { ok: false, message: { id: MSI.INSUFFICIENT_MONEY } };
		}

		return { ok: true };
	}

	/**
	 * UIExpandedBarterItemPurchaseWnd::Purchase: the checks before the cart is sent.
	 * A failed check closes the shop.
	 *
	 * @param {object} player
	 * @param {number} player.slots - items the inventory holds (equipped and costumes included)
	 * @param {number} player.maxSlots - 100 plus the extra slots
	 * @param {Array<{ITID: number, refine: number, count: number, identified?: boolean}>} player.inventory
	 * @return {?{id: number, value?: number}} the message, or null to buy
	 */
	checkPurchase(player) {
		let slots = player.slots;
		this.entries.forEach(entry => {
			if (isSingleItem(entry.type)) {
				slots += 1;
			}
		});
		if (slots > player.maxSlots) {
			return { id: MSI.EXCEED_LIMITED_ITEMNUM };
		}

		if (!this.hasRequiredItems(player.inventory)) {
			return { id: MSI.NO_ITEM_FOR_EXCHANGE };
		}

		const totals = new Map();
		this.entries.forEach(entry => {
			totals.set(entry.ITID, (totals.get(entry.ITID) || 0) + entry.value);
		});
		for (const [ITID, count] of totals) {
			const owned = player.inventory.find(item => item.ITID === ITID);
			if (count + (owned ? owned.count : 0) > MAX_EXCHANGE_COUNT) {
				return { id: MSI.LIMIT_HAVE_ITEM_CNT, value: MAX_EXCHANGE_COUNT };
			}
		}

		return null;
	}

	/**
	 * HasRequiredItems: every cost is paid from identified stacks of the item
	 * at that refine or higher, each stack used once
	 *
	 * @param {Array<{ITID: number, refine: number, count: number, identified?: boolean}>} inventory
	 * @return {boolean}
	 */
	hasRequiredItems(inventory) {
		// LoadInventoryItems keys the stacks by refine (a multimap): the lowest refine is
		// used first, so a plain cost does not take the copy a refined cost needs
		const stacks = inventory
			.filter(item => item.identified !== false)
			.map(item => ({ ...item }))
			.sort((a, b) => (a.refine || 0) - (b.refine || 0));
		return this.chunks.every(chunk => {
			let required = chunk.amount;
			for (const stack of stacks) {
				if (
					stack.ITID !== chunk.ITID ||
					stack.count <= 0 ||
					(chunk.refine > 0 && stack.refine < chunk.refine)
				) {
					continue;
				}
				const used = Math.min(stack.count, required);
				stack.count -= used;
				required -= used;
				if (!required) {
					return true;
				}
			}
			return false;
		});
	}
}
