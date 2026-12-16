import { describe, it, expect } from 'vitest';

const SelectPackageItemTable = (await import('DB/Items/SelectPackageItemTable.js')).default;
const PACKET = (await import('Network/PacketStructure.js')).default;

// SelectPackageItemData as loadLuaValue hands it over: tables keyed from 0
// come out as objects with string keys
const DATA = {
	TabNameTbl: {
		101471: { 0: 'Bottle Grenade', 1: 'Acid Bottle' }
	},
	PackageTbl: {
		101471: {
			1: { 0: { item: 7136, cnt: 50, hour: 0, refine: 0, randomOption: false, grade: 0, type: 3 } },
			0: {
				1: { item: 743, cnt: 2, hour: 0, refine: 0, randomOption: false, grade: 0, type: 3 },
				0: { item: 28144, cnt: 1, hour: 24, refine: 7, randomOption: true, grade: 1, type: 9 }
			},
			2: { 0: { item: 501, cnt: 1, hour: 0, refine: 0, randomOption: false, grade: 0, type: 0 } }
		}
	}
};

describe('SelectPackageItemTable', () => {
	it('lists a box’s sets and their items in key order', () => {
		SelectPackageItemTable.fill(DATA);
		const tabs = SelectPackageItemTable.get(101471);
		expect(tabs.map(tab => [tab.id, tab.name])).toEqual([
			[0, 'Bottle Grenade'],
			[1, 'Acid Bottle'],
			[2, '']
		]);
		expect(tabs[0].items).toEqual([
			{ ITID: 28144, count: 1, hours: 24, RefiningLevel: 7, randomOption: true, enchantgrade: 1, type: 9 },
			{ ITID: 743, count: 2, hours: 0, RefiningLevel: 0, randomOption: false, enchantgrade: 0, type: 3 }
		]);
	});

	it('knows only the boxes of the table', () => {
		SelectPackageItemTable.fill(DATA);
		expect(SelectPackageItemTable.has(101471)).toBe(true);
		expect(SelectPackageItemTable.has(101060)).toBe(false);
		expect(SelectPackageItemTable.get(101060)).toEqual([]);
	});

	it('keeps names with their sets when both tables start at 1', () => {
		// loadLuaValue turns {[1]=..., [2]=...} into a JS array
		SelectPackageItemTable.fill({
			TabNameTbl: { 900: ['First', 'Second'] },
			PackageTbl: {
				900: [[{ item: 501, cnt: 1 }], [{ item: 502, cnt: 2 }]]
			}
		});
		expect(SelectPackageItemTable.get(900).map(tab => [tab.id, tab.name, tab.items[0].ITID])).toEqual([
			[1, 'First', 501],
			[2, 'Second', 502]
		]);
	});

	it('is empty without the file', () => {
		SelectPackageItemTable.fill(DATA);
		SelectPackageItemTable.fill(null);
		expect(SelectPackageItemTable.has(101471)).toBe(false);
	});
});

describe('CZ_USE_PACKAGEITEM', () => {
	it('sends the box, its owner and the set', () => {
		const pkt = new PACKET.CZ.USE_PACKAGEITEM();
		pkt.index = 102;
		pkt.AID = 2000004;
		pkt.itemID = 101471;
		pkt.BoxIndex = 1;
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(16);
		expect([
			view.getUint16(0, true),
			view.getUint16(2, true),
			view.getUint32(4, true),
			view.getUint32(8, true),
			view.getUint32(12, true)
		]).toEqual([0xbaf, 102, 2000004, 101471, 1]);
	});
});
