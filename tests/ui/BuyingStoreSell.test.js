import { describe, it, expect } from 'vitest';

// Packet sizes are fixed when PacketStructure.js loads: give it the 2026-02-19 client's date first
window.ROConfig = { ...window.ROConfig, packetver: 20260219 };
const PACKETVER = (await import('Network/PacketVerManager.js')).default;
const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const DB = (await import('DB/DBManager.js')).default;
const { sellToBuyingStoreMessage } = await import('Engine/MapEngine/Store.js');

describe('selling to a buying store', () => {
	it('runs on a packet version with 4-byte item ids', () => {
		expect(PACKETVER.value).toBeGreaterThanOrEqual(20181121);
	});

	it('sends 8 bytes per item (CZ_REQ_TRADE_BUYING_STORE)', () => {
		const pkt = new PACKET.CZ.REQ_TRADE_BUYING_STORE();
		pkt.AID = 2000004;
		pkt.UniqueID = 77;
		pkt.itemList = [
			{ index: 13, ITID: 501, count: 3 },
			{ index: 20, ITID: 1000103, count: 1 }
		];
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(12 + 2 * 8);
		expect(view.getUint16(2, true)).toBe(28);
		expect(view.getUint32(4, true)).toBe(2000004);
		expect(view.getUint32(8, true)).toBe(77);
		expect(view.getUint16(12, true)).toBe(13);
		expect(view.getUint32(14, true)).toBe(501);
		expect(view.getUint16(18, true)).toBe(3);
		expect(view.getUint16(20, true)).toBe(20);
		expect(view.getUint32(22, true)).toBe(1000103);
		expect(view.getUint16(26, true)).toBe(1);
	});

	it('keeps 6 bytes per item before 2018-11-21', () => {
		const saved = window.ROConfig.packetver;
		window.ROConfig.packetver = 20180620;
		try {
			const pkt = new PACKET.CZ.REQ_TRADE_BUYING_STORE();
			pkt.itemList = [{ index: 13, ITID: 501, count: 3 }];
			const view = new DataView(pkt.build().buffer);
			expect(view.byteLength).toBe(12 + 6);
			expect(view.getUint16(14, true)).toBe(501);
			expect(view.getUint16(16, true)).toBe(3);
		} finally {
			window.ROConfig.packetver = saved;
		}
	});

	it('reads a 4-byte item id from the failure (ZC_FAILED_TRADE_BUYING_STORE_TO_SELLER)', () => {
		const buffer = new ArrayBuffer(6);
		const view = new DataView(buffer);
		view.setUint16(0, 6, true);
		view.setUint32(2, 1000103, true);
		const pkt = new PACKET.ZC.FAILED_TRADE_BUYING_STORE_TO_SELLER(new BinaryReader(buffer), 6);
		expect(pkt.Result).toBe(6);
		expect(pkt.ITID).toBe(1000103);
		expect(PACKET.ZC.FAILED_TRADE_BUYING_STORE_TO_SELLER.size).toBe(8);
	});

	it('prints what the client prints for each result', () => {
		const original = DB.getMessage;
		DB.getMessage = id => `msg${id}:%s`;
		try {
			const name = () => 'Red Potion';
			expect(sellToBuyingStoreMessage(5, name)).toBe('msg57:%s');
			expect(sellToBuyingStoreMessage(6, name)).toBe('msg1747:Red Potion');
			expect(sellToBuyingStoreMessage(7, name)).toBe('msg1745:%s');
			expect(sellToBuyingStoreMessage(3, name)).toBeNull();
		} finally {
			DB.getMessage = original;
		}
	});
});
