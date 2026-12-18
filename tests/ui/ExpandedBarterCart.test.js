import { describe, it, expect } from 'vitest';
import { ExpandedBarterCart, MSI, toEntry, isSingleItem } from 'UI/Components/NpcStore/ExpandedBarterCart.js';

// ZC_NPC_EXPANDED_BARTER_MARKET_ITEMINFO items as PacketStructure reads them
const juice = {
	ITID: 12436,
	type: 0,
	amount: 0xffffffff,
	weight: 10,
	index: 0,
	price: 0,
	currencyList: [
		{ ITID: 518, refine_level: 0, amount: 2, type: 0 },
		{ ITID: 501, refine_level: 0, amount: 1, type: 0 }
	]
};
const sword = {
	ITID: 1101,
	type: 5,
	amount: 3,
	weight: 500,
	index: 1,
	price: 100,
	RefiningLevel: 4,
	currencyList: [{ ITID: 1102, refine_level: 7, amount: 1, type: 5 }]
};
const box = { ITID: 12900, type: 18, amount: 2, weight: 0, index: 2, price: 50, currencyList: [] };

const player = over => ({ zeny: 1000, weight: 0, maxWeight: 10000, findItem: () => null, ...over });

describe('Expanded barter cart (CExpandedBarterMarketItemMgr)', () => {
	it('reads a stock of -1 as unlimited', () => {
		expect(toEntry(juice)).toMatchObject({ id: 0, value: -1, unlimited: true, factor: 1, refine: 0 });
		// weights in whole units, truncated: 0.5 counts as 0, 1.9 as 1
		expect(toEntry({ ...juice, weight: 5 }).factor).toBe(0);
		expect(toEntry({ ...juice, weight: 19 }).factor).toBe(1);
		expect(toEntry(sword)).toMatchObject({ value: 3, unlimited: false, refine: 4 });
		expect(toEntry(sword).chunks).toEqual([{ ITID: 1102, refine: 7, amount: 1, type: 5 }]);
	});

	it('takes equipment and cash items one at a time', () => {
		expect(isSingleItem(5)).toBe(true);
		expect(isSingleItem(18)).toBe(true);
		expect(isSingleItem(0)).toBe(false);
	});

	it('moves stock to the cart and adds up the costs and zeny', () => {
		const cart = new ExpandedBarterCart([juice, sword]);
		cart.add(cart.findItem(0), 3);
		cart.add(cart.findItem(0), 2);
		cart.add(cart.findItem(1), 1);
		expect(cart.inCart(0)).toBe(5);
		expect(cart.findItem(0).value).toBe(-1);
		expect(cart.findItem(1).value).toBe(2);
		expect(cart.chunks).toEqual([
			{ ITID: 518, refine: 0, amount: 10, type: 0 },
			{ ITID: 501, refine: 0, amount: 5, type: 0 },
			{ ITID: 1102, refine: 7, amount: 1, type: 5 }
		]);
		expect(cart.total).toBe(100);
		expect(cart.weight()).toBe(5 * 1 + 50);

		cart.remove(0, 4);
		cart.remove(1, 1);
		expect(cart.inCart(0)).toBe(1);
		expect(cart.findEntry(1)).toBe(null);
		expect(cart.findItem(1).value).toBe(3);
		expect(cart.chunks).toEqual([
			{ ITID: 518, refine: 0, amount: 2, type: 0 },
			{ ITID: 501, refine: 0, amount: 1, type: 0 }
		]);
		expect(cart.total).toBe(0);
	});

	it('clamps a quantity to the stock and refuses more than 30000', () => {
		const cart = new ExpandedBarterCart([juice, sword]);
		expect(cart.purchaseCount(0, 40000)).toEqual({ count: 0, message: { id: MSI.LIMIT_BUY_ITEM } });
		expect(cart.purchaseCount(0, 30000)).toEqual({ count: 30000 });
		expect(cart.purchaseCount(1, 5)).toEqual({ count: 3 });
		expect(cart.purchaseCount(1, 0)).toEqual({ count: 0 });
	});

	it('gives back at most what the cart holds', () => {
		const cart = new ExpandedBarterCart([juice]);
		cart.add(cart.findItem(0), 4);
		expect(cart.returnCount(0, 9)).toBe(4);
		expect(cart.returnCount(1, 9)).toBe(0);
	});

	it('checks a drop in the client order', () => {
		const cart = new ExpandedBarterCart([juice, sword, box]);
		expect(cart.checkDrop(9, 1, player())).toEqual({ ok: false, message: { id: MSI.EXCHANGED_FAILED } });
		expect(cart.checkDrop(0, 1, player({ findItem: () => ({ count: 0 }) }))).toEqual({
			ok: false,
			message: { id: MSI.CANNOT_EXCHANGE_ITEMS }
		});

		cart.add(cart.findItem(1), 1);
		cart.add(cart.findItem(2), 1);
		expect(cart.checkDrop(1, 1, player()).message).toEqual({ id: MSI.EQUIPITEM_OLNY_ONE });
		expect(cart.checkDrop(2, 1, player()).message).toEqual({ id: MSI.BUY_ONE_AT_A_TIME });

		cart.add(cart.findItem(0), 29999);
		expect(cart.checkDrop(0, 2, player({ maxWeight: 1e9 })).message).toEqual({
			id: MSI.EXCHANGE_ITEM_CNT,
			value: 30000
		});
	});

	it('counts the cart in the weight and zeny checks', () => {
		const cart = new ExpandedBarterCart([juice, sword]);
		cart.add(cart.findItem(0), 10); // 10 weight
		// a max of 1000 tenths is 100 free - 10 in the cart = 90, 90 more fit
		expect(cart.checkDrop(0, 90, player({ maxWeight: 1000 })).ok).toBe(true);
		expect(cart.checkDrop(0, 91, player({ maxWeight: 1000 })).message).toEqual({ id: MSI.OVER_WEIGHT });
		// the player's weight is truncated too: 1009 - 9 tenths is still 100 - 0 free
		expect(cart.checkDrop(0, 90, player({ maxWeight: 1009, weight: 9 })).ok).toBe(true);
		// an item under 1 weight skips the check, as in the client
		const light = new ExpandedBarterCart([{ ...juice, weight: 5 }]);
		expect(light.checkDrop(0, 500, player({ maxWeight: 10 })).ok).toBe(true);
		expect(cart.checkDrop(1, 1, player({ zeny: 99 })).message).toEqual({ id: MSI.INSUFFICIENT_MONEY });
		expect(cart.checkDrop(1, 1, player({ zeny: 100 })).ok).toBe(true);
	});

	it('checks the purchase: slots, the costs, then 30000 per item', () => {
		const cart = new ExpandedBarterCart([juice, sword]);
		cart.add(cart.findItem(0), 2);
		cart.add(cart.findItem(1), 1);
		const bag = [
			{ ITID: 518, refine: 0, count: 3 },
			{ ITID: 518, refine: 0, count: 1 },
			{ ITID: 501, refine: 0, count: 2 },
			{ ITID: 1102, refine: 7, count: 1 }
		];
		expect(cart.checkPurchase({ slots: 100, maxSlots: 100, inventory: bag })).toEqual({
			id: MSI.EXCEED_LIMITED_ITEMNUM
		});
		expect(cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: bag })).toBe(null);

		const lowRefine = bag.map(item => (item.ITID === 1102 ? { ...item, refine: 6 } : item));
		expect(cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: lowRefine })).toEqual({
			id: MSI.NO_ITEM_FOR_EXCHANGE
		});
		const unidentified = bag.map(item => (item.ITID === 501 ? { ...item, identified: false } : item));
		expect(cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: unidentified })).toEqual({
			id: MSI.NO_ITEM_FOR_EXCHANGE
		});

		const full = [...bag, { ITID: 12436, refine: 0, count: 29999 }];
		expect(cart.checkPurchase({ slots: 10, maxSlots: 100, inventory: full })).toEqual({
			id: MSI.LIMIT_HAVE_ITEM_CNT,
			value: 30000
		});
	});

	it('pays from the lowest refine first, whatever the inventory order', () => {
		const mixed = {
			...sword,
			currencyList: [
				{ ITID: 1102, refine_level: 0, amount: 1, type: 5 },
				{ ITID: 1102, refine_level: 7, amount: 1, type: 5 }
			]
		};
		const cart = new ExpandedBarterCart([mixed]);
		cart.add(cart.findItem(1), 1);
		const high = { ITID: 1102, refine: 7, count: 1 };
		const plain = { ITID: 1102, refine: 0, count: 1 };
		expect(cart.hasRequiredItems([high, plain])).toBe(true);
		expect(cart.hasRequiredItems([plain, high])).toBe(true);
		expect(cart.hasRequiredItems([high])).toBe(false);
	});
});
