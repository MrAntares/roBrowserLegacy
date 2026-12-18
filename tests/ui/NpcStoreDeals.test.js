import { describe, it, expect } from 'vitest';
import {
	MAX_PURCHASE_COUNT,
	isOneEach,
	purchaseDrop,
	purchaseResultMessage,
	sellResultMessage
} from 'UI/Components/NpcStore/NpcStoreDeals.js';

const deal = over => ({ type: 0, requested: 1, inCart: 0, price: 10, cartTotal: 0, budget: 1000, ...over });

describe('NPC shop deal rules', () => {
	it('treats the client equipment types as one each', () => {
		[4, 5, 8, 9, 11, 12, 13, 14, 15].forEach(type => expect(isOneEach(type)).toBe(true));
		[0, 2, 3, 6, 7, 10, 16, 18].forEach(type => expect(isOneEach(type)).toBe(false));
	});

	it('refuses a second copy of an equipment with MSI 119', () => {
		expect(purchaseDrop(deal({ type: 4, inCart: 1 }))).toEqual({ count: 0, messages: [{ id: 119 }] });
		expect(purchaseDrop(deal({ type: 4, inCart: 0 }))).toEqual({ count: 1, messages: [] });
	});

	it('caps one item at 30000 counting the cart, with MSI 1704', () => {
		expect(purchaseDrop(deal({ requested: 500, inCart: 29800, price: 0 }))).toEqual({
			count: 200,
			messages: [{ id: 1704, value: MAX_PURCHASE_COUNT }]
		});
		expect(purchaseDrop(deal({ requested: 5, inCart: 30000, price: 0 }))).toEqual({
			count: 0,
			messages: [{ id: 1704, value: MAX_PURCHASE_COUNT }]
		});
	});

	it('tests zeny on the quantity asked for, before the cap', () => {
		// 30010 asked at 1 zeny: 30010 needed although only 30000 would be added
		expect(purchaseDrop(deal({ requested: 30010, price: 1, budget: 30005 }))).toEqual({
			count: 0,
			messages: [{ id: 1704, value: MAX_PURCHASE_COUNT }, { id: 55 }]
		});
		expect(purchaseDrop(deal({ requested: 3, price: 10, cartTotal: 975, budget: 1000 }))).toEqual({
			count: 0,
			messages: [{ id: 55 }]
		});
		expect(purchaseDrop(deal({ requested: 3, price: 10, cartTotal: 970, budget: 1000 }))).toEqual({
			count: 3,
			messages: []
		});
	});

	it('prints the client purchase results', () => {
		const ids = [0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13, 14, 99].map(r => {
			const m = purchaseResultMessage(r);
			return m && [m.id, m.success];
		});
		expect(ids).toEqual([
			[54, true],
			[55, false],
			[56, false],
			[221, false],
			null,
			null,
			null,
			[1940, false],
			[2917, true],
			[3554, false],
			[3555, true],
			[3557, false],
			[3556, false],
			null
		]);
	});

	it('prints the client sell results', () => {
		expect(sellResultMessage(0)).toEqual({ id: 54, success: true });
		expect(sellResultMessage(1)).toEqual({ id: 57, success: false });
		expect(sellResultMessage(2)).toBeNull();
	});
});
