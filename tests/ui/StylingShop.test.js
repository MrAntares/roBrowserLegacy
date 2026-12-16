import { describe, expect, it, afterEach } from 'vitest';

const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const Logic = await import('UI/Components/StylingShop/StylingShopLogic.js');
const { STYLE, MSI } = Logic;

function usePacketVersion(version) {
	window.ROConfig = { packetver: version };
}

function bytes(packet) {
	const writer = packet.build();
	return Array.from(new Uint8Array(writer.buffer || writer.view.buffer));
}

/**
 * A stand-in for stylingshopinfo.lub, shaped like the 2026 client's: goods by sequence, costs by goods
 */
const TABLES = {
	HeadPalette: { goods: [1, 2, 3, 4, 5, 6, 7, 8], pay: () => [100000] },
	HeadStyle: { goods: Array.from({ length: 45 }, (_, i) => i + 1), pay: goods => [goods >= 44 ? 3000000 : 100000] },
	BodyPalette: {
		goods: [0, 2, 3, 4, 5, 6, 7],
		pay: goods => (goods === 0 ? [null, 6047, 16855] : [null, 6046, 16854])
	},
	TopAccessory: { goods: [2220, 2208, 2211], pay: () => [800] },
	MidAccessory: { goods: [2239, 2201], pay: () => [10000] },
	BottomAccessory: { goods: [2241], pay: () => [10000] },
	DoramHeadStyle: { goods: [1, 2, 3], pay: () => [100000] }
};
const COSTUMES = { 4258: [4258, 19, 4073, 20, 4338, 21] };

function call(name, ...args) {
	const [a, b] = args;
	const table = TABLES[a];
	switch (name) {
		case 'StylingShop_GetSizeInTable':
			return [table ? table.goods.length : 0];
		case 'StylingShop_GetGoods':
			return [table ? (table.goods[b - 1] ?? null) : null];
		case 'StylingShop_GetSeqnumber_by_goods': {
			const index = table ? table.goods.indexOf(b) : -1;
			return [index < 0 ? null : index + 1];
		}
		case 'StylingShop_GetPayment_by_goods':
			return table && table.goods.includes(b) ? table.pay(b) : [null];
		case 'StylingShop_GetCostumeSize':
			return [(COSTUMES[a] || []).length / 2];
		case 'StylingShop_GetChangeCostume': {
			const list = COSTUMES[a] || [];
			// the entry after the one with this body style (0: the first)
			const at = b === 0 ? 0 : list.indexOf(b) + 1;
			return [list[at], list[at + 1]];
		}
		case 'StylingShop_GetPaymentChangeCostume':
			return [0];
		case 'StylingShop_GetIsColoring_by_goods':
			return [a !== 3];
		case 'StylingShop_GetIsDoram_by_goods':
			return [b === 2220];
	}
	return [];
}

function session(overrides = {}) {
	return Object.assign(
		{
			name: 'FxTest',
			job: 4258,
			displayJob: 4258,
			head: 22,
			headPalette: 8,
			bodyPalette: 0,
			bodyCostume: 4258,
			buysBodyStyle: true,
			top: 0,
			mid: 0,
			bottom: 0,
			robe: 0,
			zeny: 26271,
			bank: 0,
			hasItem: () => false
		},
		overrides
	);
}

describe('StylingShop packets', () => {
	afterEach(() => {
		delete window.ROConfig;
	});

	it('sends CZ_REQ_STYLE_CHANGE2 with the body style from 2018-05-16', () => {
		usePacketVersion(20260219);
		const pkt = new PACKET.CZ.REQ_STYLE_CHANGE();
		Object.assign(pkt, { HeadPalette: 3, HeadStyle: 21, BodyPalette: 2, TopAccessory: 1, BodyStyle: 5 });
		expect(bytes(pkt)).toEqual([0xfc, 0x0a, 3, 0, 21, 0, 2, 0, 1, 0, 0, 0, 0, 0, 5, 0]);
	});

	it('sends CZ_REQ_STYLE_CHANGE without it before', () => {
		usePacketVersion(20170614);
		const pkt = new PACKET.CZ.REQ_STYLE_CHANGE();
		Object.assign(pkt, { HeadPalette: 3, BottomAccessory: 1, BodyStyle: 5 });
		expect(bytes(pkt)).toEqual([0x46, 0x0a, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
	});

	it('reads ZC_STYLE_CHANGE_RES and sends CZ_REQ_STYLE_CLOSE', () => {
		const fp = new BinaryReader(new Uint8Array([0x47, 0x0a, 1]).buffer);
		fp.seek(2, 0);
		expect(new PACKET.ZC.STYLE_CHANGE_RES(fp, 3).flag).toBe(1);
		expect(PACKET.ZC.STYLE_CHANGE_RES.size).toBe(3);
		expect(bytes(new PACKET.CZ.REQ_STYLE_CLOSE())).toEqual([0x48, 0x0a]);
	});
});

describe('StylingShop styles', () => {
	it('steps the hair round the table', () => {
		const s = session();
		expect(Logic.selectNextStyle(call, 'HeadStyle', 22, s)).toBe(23);
		expect(Logic.selectNextStyle(call, 'HeadStyle', 45, s)).toBe(1);
		expect(Logic.selectPreviousStyle(call, 'HeadStyle', 1, s)).toBe(45);
	});

	it('offers a 3rd class every clothes colour, the others the first three', () => {
		expect(Logic.selectNextStyle(call, 'BodyPalette', 0, session())).toBe(2);
		expect(Logic.selectPreviousStyle(call, 'BodyPalette', 0, session())).toBe(7);
		// a Lord Knight: three colours, the previous of the first is the third
		const knight = session({ job: 4008, displayJob: 4008, bodyCostume: 4008 });
		expect(Logic.selectPreviousStyle(call, 'BodyPalette', 0, knight)).toBe(3);
		// the client asks for the goods of the sequence by GetSeqnumber_by_goods: sequence 1 is no goods
		expect(Logic.selectNextStyle(call, 'BodyPalette', 3, knight)).toBe(0);
	});

	it('keeps Doram hair in its own table', () => {
		expect(Logic.styleTable(STYLE.HEAD_STYLE, 4218)).toBe('DoramHeadStyle');
		expect(Logic.styleTable(STYLE.HEAD_PALETTE, 4218)).toBe('HeadPalette');
		expect(Logic.styleTable(STYLE.BODY_PALETTE, 4258)).toBe('BodyPalette');
	});

	it('lists the 2nd-costume bodies by job and steps through them', () => {
		const display = Logic.createDisplay(session());
		Logic.loadCostumes(call, display, session());
		expect(display.jobs).toEqual([
			[4073, 20],
			[4258, 19],
			[4338, 21]
		]);
		expect(display.job).toBe(4258);
		Logic.stepCostume(display, true);
		expect(display.job).toBe(4338);
		Logic.stepCostume(display, true);
		expect(display.job).toBe(4073);
		Logic.stepCostume(display, false);
		expect(display.job).toBe(4338);
	});

	it('knows which classes have the costume tab', () => {
		expect(Logic.hasCostumeTab(4258)).toBe(true); // Imperial Guard
		expect(Logic.hasCostumeTab(4060)).toBe(true); // Rune Knight
		expect(Logic.hasCostumeTab(4008)).toBe(false); // Lord Knight
		expect(Logic.hasCostumeTab(4211)).toBe(false); // Kagerou
		expect(Logic.isThirdJobOrHigher(4211)).toBe(true);
		expect(Logic.isThirdJobOrHigher(4008)).toBe(false);
	});
});

describe('StylingShop costs', () => {
	function changed(s, change) {
		const display = Logic.createDisplay(s);
		Logic.loadCostumes(call, display, s);
		Object.assign(display, change);
		const info = Logic.createInfo();
		Logic.updateChangedStyles(call, info, display, s);
		return { display, info, rows: Logic.paymentRows(call, info, display, s) };
	}

	it('lists nothing and cannot buy before a change', () => {
		const { info, rows } = changed(session(), {});
		expect(rows).toEqual([]);
		expect(info.buyable).toBe(false);
	});

	it('adds up the zeny, row by row, in the order the styles were found', () => {
		const s = session({ zeny: 150000, bank: 100000 });
		const { info, rows } = changed(s, { headPalette: 3, head: 23 });
		expect(info.list).toEqual([STYLE.HEAD_PALETTE, STYLE.HEAD_STYLE]);
		expect(rows.map(row => [row.kind, row.zeny, row.payable])).toEqual([
			['zeny', 100000, true],
			['zeny', 100000, false]
		]);
		// 200000 is more than on hand but not more than with the bank
		expect(rows[1].tooltip).toBe(MSI.SUGGEST_TO_GO_TO_BANK);
		expect(info.checks.slice(0, 3)).toEqual([true, false, false]);
		expect(info.buyable).toBe(false);
	});

	it('counts a row that has just become payable towards the next ones', () => {
		const s = session({ zeny: 150000 });
		const { display, info } = changed(s, { head: 23 });
		// the hair alone is payable; a colour more is not
		display.headPalette = 3;
		Logic.updateChangedStyles(call, info, display, s);
		info.checks.fill(false);
		const rows = Logic.paymentRows(call, info, display, s);
		expect(rows.map(row => row.payable)).toEqual([true, false]);
		expect(info.buyable).toBe(false);
	});

	it('does not sell another body where the packet has no body style', () => {
		const { info, rows } = changed(session({ zeny: 1000000, buysBodyStyle: false }), { head: 23, job: 4338 });
		expect(info.list).toEqual([STYLE.HEAD_STYLE]);
		expect(rows.map(row => row.type)).toEqual([STYLE.HEAD_STYLE]);
	});

	it('says the zeny is not enough when the bank does not cover it either', () => {
		const { rows } = changed(session(), { head: 23 });
		expect(rows[0].tooltip).toBe(MSI.BANK_0_MINI);
	});

	it('pays clothes with a coupon, or names its box when only the box is there', () => {
		const coupon = changed(session({ hasItem: id => id === 6046 }), { bodyStyle: 2 });
		expect(coupon.rows[0]).toMatchObject({ kind: 'item', itemId: 6046, payable: true });
		expect(coupon.info.buyable).toBe(true);

		const box = changed(session({ hasItem: id => id === 16854 }), { bodyStyle: 2 });
		expect(box.rows[0]).toMatchObject({ kind: 'coupon box', costumeItemId: 16854, payable: false, tooltip: MSI.OPEN_COUPON });

		const none = changed(session(), { bodyStyle: 2 });
		expect(none.rows[0]).toMatchObject({ kind: 'item', payable: false, tooltip: MSI.NEED_COUPON });
	});

	it('lists the dye removal and a free costume body as such', () => {
		const { rows } = changed(session({ zeny: 0 }), { headPalette: 0, job: 4338 });
		expect(rows.map(row => [row.type, row.kind, row.payable])).toEqual([
			[STYLE.HEAD_PALETTE, 'reset', true],
			[STYLE.BODY_STYLE, 'costume', true]
		]);
	});

	it('lists an accessory only when the shop sells it', () => {
		const sold = changed(session({ zeny: 1000 }), { topAccessory: 15, topAccessoryItemId: 2208 });
		expect(sold.rows).toMatchObject([{ type: STYLE.TOP_ACCESSORY, zeny: 800, iconItem: 2208, payable: true }]);
		const worn = changed(session(), { topAccessory: 15, topAccessoryItemId: 0 });
		expect(worn.rows).toEqual([]);
	});

	it('starts the list again once a style is put back', () => {
		const s = session({ zeny: 1000000 });
		const { display, info } = changed(s, { headPalette: 3, head: 23 });
		display.headPalette = s.headPalette;
		Logic.updateChangedStyles(call, info, display, s);
		expect(info.list).toEqual([STYLE.HEAD_STYLE]);
	});

	it('buys the checked rows by their sequence numbers', () => {
		const s = session({ zeny: 10000000, hasItem: () => true });
		const { display, info } = changed(s, { headPalette: 3, head: 23, bodyStyle: 2, job: 4338 });
		expect(Logic.styleChange(call, info, display, s)).toEqual({
			HeadPalette: 3,
			HeadStyle: 23,
			BodyPalette: 2,
			TopAccessory: 0,
			MidAccessory: 0,
			BottomAccessory: 0,
			BodyStyle: 21
		});
		info.checks.fill(false);
		expect(Logic.styleChange(call, info, display, s)).toBeNull();
	});
});

describe('StylingShop favourites', () => {
	it('keeps two looks a character, the other characters as saved', () => {
		const other =
			'characterName:Other\nslotNum:0\nheadPaletteNum:1\nheadStyle:2\nbodyStyle:4060\nbodyPaletteNum:0\n' +
			'topAccNum:0\nmidAccNum:0\nbottomAccNum:0\nRobe:0\n*\n';
		const display = Object.assign(Logic.createDisplay(session()), { slotNumber: 1, head: 30, headPalette: 4 });
		const text = Logic.saveLikeList(other + other.replace('Other', 'FxTest'), 'FxTest', [null, display]);
		const styles = Logic.parseLikeList(text);
		expect(styles.map(style => [style.characterName, style.slotNum, style.headStyle])).toEqual([
			['Other', 0, 2],
			['FxTest', 1, 30]
		]);
		expect(styles[1]).toMatchObject({ headPaletteNum: 4, bodyStyle: 4258, bodyPaletteNum: 0, robe: 0 });
	});

	it('knows a look already kept', () => {
		const look = Logic.createDisplay(session());
		const kept = Object.assign(Logic.createDisplay(session()), { direction: 3 });
		expect(Logic.isSavedStyle([null, kept], look)).toBe(true);
		kept.head = 1;
		expect(Logic.isSavedStyle([null, kept], look)).toBe(false);
	});
});
