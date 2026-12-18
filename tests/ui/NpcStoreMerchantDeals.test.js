import { describe, it, expect } from 'vitest';
import {
	VENDING_FAIL_COLOR,
	formatMessage,
	merchantDrop,
	vendingResultMessage
} from 'UI/Components/NpcStore/NpcStoreDeals.js';

const vending = over => ({
	buyingStore: false,
	requested: 1,
	inCart: 0,
	limit: 100,
	price: 10,
	pending: 0,
	zeny: 1000,
	...over
});
const buying = over => vending({ buyingStore: true, ...over });

describe("a vendor's cart", () => {
	it('clamps to the stock with MSI 1706', () => {
		expect(merchantDrop(vending({ requested: 8, inCart: 95 }))).toEqual({
			count: 5,
			messages: [{ id: 1706, value: 100 }]
		});
	});

	it('caps at 30000 with MSI 1704', () => {
		expect(merchantDrop(vending({ requested: 50, inCart: 29980, limit: 40000, price: 0 }))).toEqual({
			count: 20,
			messages: [{ id: 1704, value: 30000 }]
		});
	});

	it('needs the zeny for what is added, with MSI 55', () => {
		expect(merchantDrop(vending({ requested: 3, pending: 980 }))).toEqual({ count: 0, messages: [{ id: 55 }] });
		expect(merchantDrop(vending({ requested: 2, pending: 980 }))).toEqual({ count: 2, messages: [] });
	});
});

describe("a buying store's sell cart", () => {
	it("clamps to what the buyer wants with MSI 1739, and 30000 with MSI 1705", () => {
		expect(merchantDrop(buying({ requested: 10, inCart: 0, limit: 4 }))).toEqual({
			count: 4,
			messages: [{ id: 1739, value: 4 }]
		});
		expect(merchantDrop(buying({ requested: 40000, limit: 50000, price: 0 }))).toEqual({
			count: 30000,
			messages: [{ id: 1705, value: 30000 }]
		});
	});

	it('refuses a sale that would overflow the zeny, with MSI 694', () => {
		expect(merchantDrop(buying({ requested: 1, price: 10, zeny: 0x7fffffff - 5 }))).toEqual({
			count: 0,
			messages: [{ id: 694 }]
		});
		expect(merchantDrop(buying({ requested: 1, price: 5, zeny: 0x7fffffff - 5 }))).toEqual({
			count: 1,
			messages: []
		});
	});
});

describe("a vendor's purchase result", () => {
	it('prints nothing on success or for an item it no longer knows', () => {
		expect(vendingResultMessage(0, true, 0)).toBeNull();
		expect(vendingResultMessage(1, false, 0)).toBeNull();
	});

	it('prints the client messages and colours', () => {
		expect(vendingResultMessage(6, false, 0)).toEqual({ id: 1695, args: [], color: VENDING_FAIL_COLOR });
		expect(vendingResultMessage(7, false, 0)).toEqual({ id: 1797, args: [], color: null });
		expect(vendingResultMessage(15, false, 0)).toEqual({ id: 3701, args: [], color: null });
		expect(vendingResultMessage(1, true, 0).args).toEqual(['name', { message: 55 }]);
		expect(vendingResultMessage(2, true, 0).args).toEqual(['name', { message: 56 }]);
		expect(vendingResultMessage(4, true, 3)).toEqual({ id: 240, args: ['name', 3], color: VENDING_FAIL_COLOR });
		expect(vendingResultMessage(5, true, 3).id).toBe(281);
		expect(vendingResultMessage(8, true, 0).args).toEqual(['name', { message: 1878 }]);
	});

	it('fills %s and %d in order', () => {
		expect(formatMessage('%s: only %d left', ['Red Potion', 3])).toBe('Red Potion: only 3 left');
		expect(formatMessage('Cannot buy %s (%s)', ['Jellopy', 'no zeny'])).toBe('Cannot buy Jellopy (no zeny)');
	});
});
