import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({
	default: {
		loadFile: vi.fn(),
		getFile: vi.fn(),
		loadFiles: vi.fn()
	}
}));

import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Network from 'Network/NetworkManager.js';
import BinaryReader from 'Utils/BinaryReader.js';
import DB from 'DB/DBManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import NpcStore from 'UI/Components/NpcStore/NpcStore.js';
import StoreEngine from 'Engine/MapEngine/Store.js';

// ZC_NPC_MARKET_OPEN2 record, 4-byte item ids: id, type, price, qty, weight, location
function marketOpen2(items) {
	const buf = new ArrayBuffer(items.length * 19);
	const view = new DataView(buf);
	items.forEach((it, i) => {
		const o = i * 19;
		view.setUint32(o, it.ITID, true);
		view.setUint8(o + 4, it.type);
		view.setUint32(o + 5, it.price, true);
		view.setInt32(o + 9, it.qty, true);
		view.setUint16(o + 13, it.weight, true);
		view.setUint32(o + 15, 0, true);
	});
	return new PACKET.ZC.NPC_MARKET_OPEN2(new BinaryReader(buf), buf.byteLength);
}

// ZC_NPC_MARKET_PURCHASE_RESULT (0xb4e): uint16 result, then id, qty, price
function purchaseResult2(result, items) {
	const buf = new ArrayBuffer(2 + items.length * 10);
	const view = new DataView(buf);
	view.setUint16(0, result & 0xffff, true);
	items.forEach((it, i) => {
		const o = 2 + i * 10;
		view.setUint32(o, it.ITID, true);
		view.setUint16(o + 4, it.qty, true);
		view.setUint32(o + 6, it.price, true);
	});
	return new PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2(new BinaryReader(buf), buf.byteLength);
}

describe('Market shop (UIParaItemShopWnd / UIParaResultWnd)', () => {
	let origPacketVer;
	const handlers = new Map();

	beforeEach(() => {
		origPacketVer = PACKETVER.value;
		PACKETVER.value = 20260219;
		handlers.clear();
		vi.spyOn(Network, 'hookPacket').mockImplementation((packet, callback) => {
			handlers.set(packet, callback);
		});
		StoreEngine();
		vi.spyOn(DB, 'getMessage').mockImplementation(id => `msg${id}`);
		vi.spyOn(ChatBox, 'addText').mockImplementation(() => {});
		vi.spyOn(NpcStore, 'append').mockImplementation(() => {});
		vi.spyOn(NpcStore, 'setType').mockImplementation(() => {});
		vi.spyOn(NpcStore, 'setList').mockImplementation(() => {});
		vi.spyOn(NpcStore, 'closeStore').mockImplementation(() => {});
		vi.spyOn(NpcStore, 'onMarketShopResultUI').mockImplementation(() => {});
	});

	afterEach(() => {
		PACKETVER.value = origPacketVer;
		vi.restoreAllMocks();
	});

	it('hooks both market open packets', () => {
		expect(handlers.has(PACKET.ZC.NPC_MARKET_OPEN)).toBe(true);
		expect(handlers.has(PACKET.ZC.NPC_MARKET_OPEN2)).toBe(true);
		expect(handlers.get(PACKET.ZC.NPC_MARKET_OPEN)).toBe(handlers.get(PACKET.ZC.NPC_MARKET_OPEN2));
	});

	it('reads the stock as signed and keeps a sold-out item', () => {
		const pkt = marketOpen2([
			{ ITID: 6080, type: 3, price: 100000, qty: -1, weight: 1 },
			{ ITID: 501, type: 0, price: 50, qty: 7, weight: 70 },
			{ ITID: 1201, type: 5, price: 500, qty: 0, weight: 400 }
		]);
		expect(pkt.itemList.map(i => i.qty)).toEqual([-1, 7, 0]);

		handlers.get(PACKET.ZC.NPC_MARKET_OPEN2)(pkt);

		expect(NpcStore.setType).toHaveBeenCalledWith(NpcStore.Type.MARKETSHOP);
		const list = NpcStore.setList.mock.calls[0][0];
		expect(list.map(i => i.count)).toEqual([Infinity, 7, 0]);
		expect(list.map(i => i.soldOut)).toEqual([false, false, true]);
		expect(list[1].weight).toBe(70);
	});

	it('shows the bought items and the success message', () => {
		const items = [{ ITID: 6080, qty: 2, price: 100000 }];
		handlers.get(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2)(purchaseResult2(0, items));

		expect(ChatBox.addText).toHaveBeenCalledWith('msg54', ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG);
		expect(NpcStore.onMarketShopResultUI).toHaveBeenCalledWith([{ ITID: 6080, qty: 2, price: 100000 }]);
		expect(NpcStore.closeStore).not.toHaveBeenCalled();
	});

	it.each([
		[1, 55],
		[2, 56],
		[3, 221],
		[9, 1940],
		[-1, 3043]
	])('result %i prints message %i and closes the market', (result, msg) => {
		handlers.get(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2)(purchaseResult2(result, []));

		expect(ChatBox.addText).toHaveBeenCalledWith(`msg${msg}`, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		expect(NpcStore.closeStore).toHaveBeenCalled();
		expect(NpcStore.onMarketShopResultUI).not.toHaveBeenCalled();
	});

	it('reads 0x9d7 results as 1 success, 0 failure', () => {
		const onResult = handlers.get(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT);
		expect(onResult).toBe(handlers.get(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2));

		const ok = Object.assign(Object.create(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT.prototype), {
			result: 1,
			itemList: [{ ITID: 501, qty: 1, price: 50 }]
		});
		onResult(ok);
		expect(ChatBox.addText).toHaveBeenLastCalledWith('msg54', ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG);

		const fail = Object.assign(Object.create(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT.prototype), {
			result: 0,
			itemList: []
		});
		onResult(fail);
		expect(ChatBox.addText).toHaveBeenLastCalledWith('msg3043', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		expect(NpcStore.closeStore).toHaveBeenCalledTimes(1);
	});
});
