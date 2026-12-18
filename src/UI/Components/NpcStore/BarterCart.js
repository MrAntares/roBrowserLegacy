/**
 * UI/Components/NpcStore/BarterCart.js
 *
 * The barter shop's list and cart, as Ragexe 2026-02-19 keeps them
 * (CBarterMarketItemMgr), and the checks of its windows:
 * UIBarterItemPurchaseWnd::SendMsg UM_DROP and ::Purchase, and the item
 * count window's ITEM_DROP_COUNT_BARTER_* states.
 *
 * No DOM here, so the rules can be tested on their own.
 */

import { MAX_EXCHANGE_COUNT, isSingleItem } from './ExpandedBarterCart.js';

export const MSI = {
	OVER_WEIGHT: 56,
	EQUIPITEM_OLNY_ONE: 119,
	SHOPITEMS: 186,
	LIMIT_BUY_ITEM: 807,
	LIMIT_BUY_ITEM2: 1704,
	BARTERITEM_NAME_COUNT: 3553,
	EXCHANGED_FAILED: 3554,
	NO_ITEM_FOR_EXCHANGE: 3556,
	LIMIT_BUY_ITEM3: 3567,
	EXCEED_LIMITED_ITEMNUM: 3568,
	BUY_ONE_AT_A_TIME: 3569,
	CANNOT_EXCHANGE_ITEMS: 3665,
	BARTER_ITEMLIST: 3689
};

/**
 * One shop entry from ZC_NPC_BARTER_MARKET_ITEMINFO. A stock of -1 is
 * unlimited (flag_38): the list draws the icon without a count, and the
 * stock never goes down.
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
		weight: Math.trunc(item.weight / 10),
		currency: item.currencyITID,
		currencyAmount: item.currencyamount,
		viewSprite: item.viewSprite,
		location: item.location
	};
}

/**
 * CBarterMarketItemMgr: `items` is the shop list, `entries` the cart.
 */
export class BarterCart {
	constructor(items = []) {
		this.items = items.map(toEntry);
		this.entries = [];
	}

	/** FindItem: in the list */
	findItem(id) {
		return this.items.find(item => item.id === id) || null;
	}

	/** FindAllItem: in the cart */
	findEntry(id) {
		return this.entries.find(entry => entry.id === id) || null;
	}

	/** GetAllItemValueById: how many of it the cart holds */
	inCart(id) {
		const entry = this.findEntry(id);
		return entry ? entry.value : 0;
	}

	/** GetAllItemValueByName: the cart's count of an item id, over every entry */
	inCartById(ITID) {
		return this.entries.reduce((sum, entry) => sum + (entry.ITID === ITID ? entry.value : 0), 0);
	}

	/** The cart's weight (GetTotalAmount) */
	weight() {
		return this.entries.reduce((sum, entry) => sum + entry.weight * entry.value, 0);
	}

	/**
	 * GetTotals: what the cart costs, per currency item, in the order first met
	 *
	 * @return {Array<{ITID: number, amount: number}>}
	 */
	totals() {
		const totals = new Map();
		this.entries.forEach(entry => {
			totals.set(entry.currency, (totals.get(entry.currency) || 0) + entry.currencyAmount * entry.value);
		});
		return [...totals].sort((a, b) => a[0] - b[0]).map(([ITID, amount]) => ({ ITID, amount }));
	}

	/**
	 * AddItem: the cart grows (AddPurchaseQuantity) and the list loses the
	 * stock (TakeStockQuantity), dropping an item it has no more of
	 *
	 * @param {object} item - a list entry
	 * @param {number} count
	 */
	add(item, count) {
		const entry = this.findEntry(item.id);
		if (entry) {
			entry.value += count;
		} else {
			this.entries.push({ ...item, value: count });
		}

		const listed = this.findItem(item.id);
		if (listed && !listed.unlimited) {
			listed.value -= count;
			if (listed.value <= 0) {
				this.items.splice(this.items.indexOf(listed), 1);
			}
		}
	}

	/**
	 * RemoveItem: the cart shrinks (RemovePurchaseQuantity) and the list gets the
	 * stock back (RestoreStockQuantity); an item it had dropped comes back at the end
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

		const listed = this.findItem(id);
		if (listed) {
			if (!listed.unlimited) {
				listed.value += count;
			}
		} else {
			this.items.push({ ...entry, value: count });
		}
	}

	/**
	 * ITEM_DROP_COUNT_BARTER_PURCHASE: more than 30000 adds nothing (MSI 807);
	 * otherwise the count is cut to the stock, with an unlimited one counting as
	 * 30000 and an empty one not cutting
	 *
	 * @param {number} id
	 * @param {number} requested
	 * @return {{count: number, message: object|null}}
	 */
	purchaseCount(id, requested) {
		if (requested <= 0) {
			return { count: 0, message: null };
		}
		if (requested > MAX_EXCHANGE_COUNT) {
			return { count: 0, message: { id: MSI.LIMIT_BUY_ITEM } };
		}
		const item = this.findItem(id);
		let limit = item ? item.value : 0;
		if (limit === -1) {
			limit = MAX_EXCHANGE_COUNT;
		}
		return { count: limit !== 0 ? Math.min(requested, limit) : requested, message: null };
	}

	/**
	 * ITEM_DROP_COUNT_BARTER_MARKET: at most what the cart holds
	 *
	 * @param {number} id
	 * @param {number} requested
	 * @return {number}
	 */
	returnCount(id, requested) {
		const inCart = this.inCart(id);
		if (requested <= 0 || inCart <= 0) {
			return 0;
		}
		return Math.min(requested, inCart);
	}

	/**
	 * UIBarterItemPurchaseWnd UM_DROP, in the client's order
	 *
	 * @param {number} id
	 * @param {number} count
	 * @param {object} player
	 * @param {function(number): boolean} player.isEquipped - CSession::HasItemId
	 * @param {number} player.weight
	 * @param {number} player.maxWeight
	 * @return {{ok: boolean, message?: object}}
	 */
	checkDrop(id, count, { isEquipped, weight, maxWeight }) {
		const item = this.findItem(id);
		if (!item) {
			return { ok: false, message: { id: MSI.EXCHANGED_FAILED } };
		}

		// The currency is worn (the equipped arrows, or a worn or costume item)
		if (isEquipped(item.currency)) {
			return { ok: false, message: { id: MSI.CANNOT_EXCHANGE_ITEMS } };
		}

		if (this.inCartById(item.ITID) > 0 && isSingleItem(item.type)) {
			return {
				ok: false,
				message: { id: item.type === 18 ? MSI.BUY_ONE_AT_A_TIME : MSI.EQUIPITEM_OLNY_ONE }
			};
		}

		if (count + this.inCartById(item.ITID) > MAX_EXCHANGE_COUNT) {
			return { ok: false, message: { id: MSI.LIMIT_BUY_ITEM2, value: MAX_EXCHANGE_COUNT } };
		}

		// How many more the player can carry, after what the cart already weighs. In whole units,
		// as the client keeps them (SP_WEIGHT / 10): an item under 1 weighs 0 and skips the check
		if (item.weight > 0) {
			const remaining = Math.trunc(maxWeight / 10) - Math.trunc(weight / 10) - this.weight();
			if (Math.trunc(Math.trunc(remaining) / item.weight) < count) {
				return { ok: false, message: { id: MSI.OVER_WEIGHT } };
			}
		}

		return { ok: true };
	}

	/**
	 * ::Purchase: inventory room, the currency items, and 30000 of an item
	 *
	 * @param {object} player
	 * @param {number} player.slots - inventory items, plus the worn ones
	 * @param {number} player.maxSlots
	 * @param {Array<{ITID: number, count: number}>} player.inventory
	 * @return {object|null} the message of the first check that fails
	 */
	checkPurchase({ slots, maxSlots, inventory }) {
		// GetInventoryItemCount: the first stack of that item
		const owned = ITID => {
			const item = inventory.find(it => it.ITID === ITID);
			return item ? item.count : 0;
		};

		let count = slots;
		this.entries.forEach(entry => {
			if (isSingleItem(entry.type) || owned(entry.ITID) === 0) {
				count++;
			}
		});
		if (count > maxSlots) {
			return { id: MSI.EXCEED_LIMITED_ITEMNUM };
		}

		if (this.totals().some(total => total.amount > owned(total.ITID))) {
			return { id: MSI.NO_ITEM_FOR_EXCHANGE };
		}

		const counts = new Map();
		this.entries.forEach(entry => counts.set(entry.ITID, (counts.get(entry.ITID) || 0) + entry.value));
		for (const [ITID, total] of counts) {
			if (total + owned(ITID) > MAX_EXCHANGE_COUNT) {
				return { id: MSI.LIMIT_BUY_ITEM3, value: MAX_EXCHANGE_COUNT };
			}
		}

		return null;
	}
}
