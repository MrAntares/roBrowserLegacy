import { describe, it, expect } from 'vitest';
import { BarterCart, MSI, toEntry } from 'UI/Components/NpcStore/BarterCart.js';

// ZC_NPC_BARTER_MARKET_ITEMINFO items as PacketStructure reads them
const quiver = {
	ITID: 12004,
	type: 2,
	amount: 0xffffffff,
	currencyITID: 1750,
	currencyamount: 500,
	weight: 10,
	index: 0
};
const bow = { ITID: 1701, type: 5, amount: 2, currencyITID: 7097, currencyamount: 3, weight: 500, index: 1 };
const box = { ITID: 12900, type: 18, amount: 5, currencyITID: 7097, currencyamount: 1, weight: 0, index: 2 };

const player = over => ({ isEquipped: () => false, weight: 0, maxWeight: 100000, ...over });

describe('BarterCart', () => {
	it('reads the unlimited stock and the currency', () => {
		const entry = toEntry(quiver);
		expect(entry).toMatchObject({ id: 0, value: -1, unlimited: true, currency: 1750, currencyAmount: 500 });
		expect(toEntry(bow)).toMatchObject({ value: 2, unlimited: false });
		// weights in whole units, truncated: 1 for the quiver, 0.5 counts as 0, 1.9 as 1
		expect(entry.weight).toBe(1);
		expect(toEntry({ ...quiver, weight: 5 }).weight).toBe(0);
		expect(toEntry({ ...quiver, weight: 19 }).weight).toBe(1);
	});

	it('takes the stock, drops a sold-out item and brings it back at the end', () => {
		const cart = new BarterCart([bow, quiver]);
		cart.add(cart.findItem(1), 2);
		expect(cart.items.map(item => item.id)).toEqual([0]);
		expect(cart.inCart(1)).toBe(2);

		cart.remove(1, 1);
		expect(cart.items.map(item => item.id)).toEqual([0, 1]);
		expect(cart.findItem(1).value).toBe(1);
		expect(cart.inCart(1)).toBe(1);

		// An unlimited item keeps -1
		cart.add(cart.findItem(0), 3);
		expect(cart.findItem(0).value).toBe(-1);
		cart.remove(0, 3);
		expect(cart.entries.map(entry => entry.id)).toEqual([1]);
	});

	it('adds up the currencies by item id', () => {
		const cart = new BarterCart([quiver, bow, box]);
		cart.add(cart.findItem(2), 2);
		cart.add(cart.findItem(0), 2);
		cart.add(cart.findItem(1), 1);
		expect(cart.totals()).toEqual([
			{ ITID: 1750, amount: 1000 },
			{ ITID: 7097, amount: 5 }
		]);
	});

	it('cuts the count to the stock (ITEM_DROP_COUNT_BARTER_PURCHASE)', () => {
		const cart = new BarterCart([quiver, bow]);
		expect(cart.purchaseCount(1, 5)).toEqual({ count: 2, message: null });
		expect(cart.purchaseCount(0, 30000)).toEqual({ count: 30000, message: null });
		expect(cart.purchaseCount(0, 30001)).toEqual({ count: 0, message: { id: MSI.LIMIT_BUY_ITEM } });
		expect(cart.purchaseCount(0, 0).count).toBe(0);

		cart.add(cart.findItem(0), 4);
		expect(cart.returnCount(0, 10)).toBe(4);
		expect(cart.returnCount(1, 10)).toBe(0);
	});

	it('checks a drop in the client order', () => {
		const cart = new BarterCart([quiver, bow, box]);
		expect(cart.checkDrop(9, 1, player()).message).toEqual({ id: MSI.EXCHANGED_FAILED });
		expect(cart.checkDrop(0, 1, player({ isEquipped: ITID => ITID === 1750 })).message).toEqual({
			id: MSI.CANNOT_EXCHANGE_ITEMS
		});

		cart.add(cart.findItem(1), 1);
		expect(cart.checkDrop(1, 1, player()).message).toEqual({ id: MSI.EQUIPITEM_OLNY_ONE });
		cart.add(cart.findItem(2), 1);
		expect(cart.checkDrop(2, 1, player()).message).toEqual({ id: MSI.BUY_ONE_AT_A_TIME });

		cart.add(cart.findItem(0), 29000);
		expect(cart.checkDrop(0, 1001, player()).message).toEqual({ id: MSI.LIMIT_BUY_ITEM2, value: 30000 });
	});

	it('counts the cart in the weight check', () => {
		const cart = new BarterCart([quiver, bow]);
		// in whole units, 10000 - 9900 = 100 left: 100 quivers (1 each) fit
		expect(cart.checkDrop(0, 100, player({ weight: 99000 })).ok).toBe(true);
		expect(cart.checkDrop(0, 101, player({ weight: 99000 })).message).toEqual({ id: MSI.OVER_WEIGHT });
		cart.add(cart.findItem(1), 1);
		// the bow weighs 50: 50 more quivers fit
		expect(cart.checkDrop(0, 50, player({ weight: 99000 })).ok).toBe(true);
		expect(cart.checkDrop(0, 51, player({ weight: 99000 })).message).toEqual({ id: MSI.OVER_WEIGHT });
		// an item under 1 weight skips the check, as in the client
		const light = new BarterCart([{ ...quiver, weight: 5 }]);
		expect(light.checkDrop(0, 500, player({ maxWeight: 10 })).ok).toBe(true);
	});

	it('checks the purchase: room, the currencies, 30000 of an item', () => {
		const cart = new BarterCart([quiver, bow]);
		cart.add(cart.findItem(0), 2);
		cart.add(cart.findItem(1), 1);
		const arrows = { ITID: 1750, count: 1000 };
		const coins = { ITID: 7097, count: 3 };

		// quiver not owned (+1), bow is equipment (+1)
		expect(cart.checkPurchase({ slots: 99, maxSlots: 100, inventory: [arrows, coins] })).toEqual({
			id: MSI.EXCEED_LIMITED_ITEMNUM
		});
		expect(cart.checkPurchase({ slots: 98, maxSlots: 100, inventory: [arrows, coins] })).toBeNull();
		expect(cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: [{ ITID: 1750, count: 999 }, coins] })).toEqual(
			{ id: MSI.NO_ITEM_FOR_EXCHANGE }
		);
		expect(
			cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: [arrows, coins, { ITID: 12004, count: 29999 }] })
		).toEqual({ id: MSI.LIMIT_BUY_ITEM3, value: 30000 });
	});
});
