import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const PACKET = (await import('Network/PacketStructure.js')).default;
const PACKETVER = (await import('Network/PacketVerManager.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const { searchItemIds, parsePrices, formatPrice, priceStyle, atoi } = await import(
	'UI/Components/SearchStoreInfo/SearchStoreQuery.js'
);

PACKETVER.addSupport(20100601, [
	[PACKET.CZ.SEARCH_STORE_INFO, 0x0835, -1],
	[PACKET.CZ.SSILIST_ITEM_CLICK, 0x083c, 14]
]);

/**
 * @param {number} version
 */
function usePacketVersion(version) {
	window.ROConfig = { packetver: version };
}

/**
 * @param {object} packet - a CZ packet instance
 * @return {Array<number>}
 */
function bytes(packet) {
	const writer = packet.build();
	return Array.from(new Uint8Array(writer.buffer || writer.view.buffer));
}

/**
 * Parse a ZC packet from its bytes, as NetworkManager does (from after its
 * length)
 */
function parse(Struct, buffer) {
	const fp = new BinaryReader(buffer);
	fp.seek(4, 0);
	return new Struct(fp, buffer.byteLength);
}

/**
 * One result, as rAthena's PACKET_ZC_SEARCH_STORE_INFO_ACK_sub lays it out
 */
function writeResult(view, offset, { second, wide, options }) {
	const id = (value, at) => (wide ? view.setUint32(at, value, true) : view.setUint16(at, value, true));
	const idSize = wide ? 4 : 2;
	view.setUint32(offset, 77, true); // storeId
	view.setUint32(offset + 4, 2000004, true); // AID
	new TextEncoder().encode('Knife Corner').forEach((c, i) => view.setUint8(offset + 8 + i, c));
	let at = offset + 88;
	id(1201, at);
	at += idSize;
	view.setUint8(at, 5); // type
	view.setUint32(at + 1, 1234567, true); // price
	view.setUint16(at + 5, 3, true); // amount
	at += 7;
	if (!second) {
		view.setUint8(at++, 4); // refine
	}
	[4001, 0, 0, 0].forEach((card, i) => id(card, at + i * idSize));
	at += idSize * 4;
	if (options) {
		view.setUint16(at, 1, true); // option 1: id 1, value 20, param 0
		view.setUint16(at + 2, 20, true);
		at += 25;
	}
	if (second) {
		view.setUint8(at, 4); // refine
		view.setUint8(at + 1, 2); // grade
		at += 2;
	}
	return at;
}

function results(Struct, header, size, flags) {
	const buffer = new ArrayBuffer(7 + size);
	const view = new DataView(buffer);
	view.setUint16(0, header, true);
	view.setUint16(2, buffer.byteLength, true);
	view.setUint8(4, 1); // first page
	view.setUint8(5, 0); // no next page
	view.setUint8(6, 9); // searches left
	expect(writeResult(view, 7, flags)).toBe(buffer.byteLength);
	return parse(Struct, buffer);
}

describe('store search packets', () => {
	afterEach(() => {
		delete window.ROConfig;
	});

	it('sends item and card ids as 4 bytes from 2018-11-21 (PACKET_CZ_SEARCH_STORE_INFO)', () => {
		usePacketVersion(20211103);
		const pkt = new PACKET.CZ.SEARCH_STORE_INFO();
		pkt.StoreType = 1;
		pkt.maxPrice = 0x01020304;
		pkt.minPrice = 5;
		pkt.ItemIDList = [1201, 1202];
		pkt.CardIDList = [4001];

		expect(bytes(pkt)).toEqual([
			0x35, 0x08, 27, 0, 1, 4, 3, 2, 1, 5, 0, 0, 0, 2, 1, 0xb1, 0x04, 0, 0, 0xb2, 0x04, 0, 0, 0xa1, 0x0f, 0, 0
		]);
	});

	it('sends 2-byte ids before 2018-11-21', () => {
		usePacketVersion(20151104);
		const pkt = new PACKET.CZ.SEARCH_STORE_INFO();
		pkt.ItemIDList = [1201];
		pkt.CardIDList = [];

		expect(bytes(pkt)).toEqual([0x35, 0x08, 17, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0xb1, 0x04]);
	});

	it('asks for a shop with its account, store and 4-byte item id (PACKET_CZ_SSILIST_ITEM_CLICK)', () => {
		usePacketVersion(20211103);
		const pkt = new PACKET.CZ.SSILIST_ITEM_CLICK();
		pkt.AID = 2000004;
		pkt.SSI_ID = 101;
		pkt.ITID = 501;

		expect(bytes(pkt)).toEqual([0x3c, 0x08, 0x84, 0x84, 0x1e, 0, 101, 0, 0, 0, 0xf5, 0x01, 0, 0]);
	});

	it('reads ZC_SEARCH_STORE_INFO_ACK2: cards, options, then refine and grade (0x8E a result)', () => {
		usePacketVersion(20211103);
		const pkt = results(PACKET.ZC.SEARCH_STORE_INFO_ACK2, 0xb64, 0x8e, { second: true, wide: true, options: true });

		expect(pkt.IsFirstPage).toBe(1);
		expect(pkt.IsNexPage).toBe(0);
		expect(pkt.RemainedSearchCnt).toBe(9);
		expect(pkt.SSI_List).toHaveLength(1);
		expect(pkt.SSI_List[0]).toMatchObject({
			SSI_ID: 77,
			AID: 2000004,
			StoreName: 'Knife Corner',
			ITID: 1201,
			ItemType: 5,
			price: 1234567,
			count: 3,
			RefiningLevel: 4,
			enchantgrade: 2,
			slot: { card1: 4001, card2: 0, card3: 0, card4: 0 }
		});
		expect(pkt.SSI_List[0].Options[1]).toMatchObject({ index: 1, value: 20, param: 0 });
	});

	it('reads ZC_SEARCH_STORE_INFO_ACK: the refine before the cards, options from 2015-02-26 (0x8D a result)', () => {
		usePacketVersion(20200101);
		const pkt = results(PACKET.ZC.SEARCH_STORE_INFO_ACK, 0x836, 0x8d, { second: false, wide: true, options: true });

		expect(pkt.SSI_List).toHaveLength(1);
		expect(pkt.SSI_List[0]).toMatchObject({ ITID: 1201, price: 1234567, count: 3, RefiningLevel: 4 });
		expect(pkt.SSI_List[0].slot.card1).toBe(4001);
		expect(pkt.SSI_List[0].Options[1]).toMatchObject({ index: 1, value: 20 });
	});

	it('reads the old 2-byte layout without options (106 bytes a result)', () => {
		usePacketVersion(20140101);
		const pkt = results(PACKET.ZC.SEARCH_STORE_INFO_ACK, 0x836, 106, { second: false, wide: false, options: false });

		expect(pkt.SSI_List).toHaveLength(1);
		expect(pkt.SSI_List[0]).toMatchObject({ ITID: 1201, price: 1234567, count: 3, RefiningLevel: 4 });
		expect(pkt.SSI_List[0].slot.card1).toBe(4001);
		expect(pkt.SSI_List[0].Options).toBeUndefined();
	});
});

describe('SearchItemIds', () => {
	const table = {
		501: { identifiedDisplayName: 'Red Potion' },
		502: { identifiedDisplayName: 'Orange Potion' },
		1201: { identifiedDisplayName: 'Knife' },
		1202: { identifiedDisplayName: 'Knife' },
		4001: { identifiedDisplayName: 'Poring Card', prefixName: 'Lucky' },
		4002: { identifiedDisplayName: 'Fabre Card', prefixName: 'of Vitality' },
		9999: { ClassNum: 0 }
	};

	it('finds every item containing the text, by ascending id', () => {
		expect(searchItemIds('Potion', false, true, table)).toEqual([501, 502]);
	});

	it('takes only the exact name without "Include similar items?"', () => {
		expect(searchItemIds('Potion', false, false, table)).toEqual([]);
		expect(searchItemIds('Knife', false, false, table)).toEqual([1201, 1202]);
	});

	it('is case sensitive, as std::string::find', () => {
		expect(searchItemIds('knife', false, true, table)).toEqual([]);
	});

	it('finds cards by their prefix or suffix too, and only cards for the card box', () => {
		expect(searchItemIds('Lucky', false, true, table)).toEqual([4001]);
		expect(searchItemIds('Vitality', true, true, table)).toEqual([4002]);
		expect(searchItemIds('Card', true, true, table)).toEqual([4001, 4002]);
		expect(searchItemIds('Knife', true, true, table)).toEqual([]);
	});
});

describe('the price range of ID_FIND', () => {
	it('takes empty boxes as 0', () => {
		expect(parsePrices('', '')).toEqual({ valid: true, minPrice: 0, maxPrice: 0 });
	});

	it('takes prices that read back the same as %d', () => {
		expect(parsePrices('100', '2000')).toEqual({ valid: true, minPrice: 100, maxPrice: 2000 });
		expect(parsePrices('500', '')).toMatchObject({ valid: true, minPrice: 500 });
	});

	it('refuses a negative price, which the packet would send as billions', () => {
		expect(parsePrices('-1', '1000').valid).toBe(false);
		expect(parsePrices('', '-5').valid).toBe(false);
	});

	it('refuses leading zeros, signs, spaces and other text', () => {
		expect(parsePrices('007', '').valid).toBe(false);
		expect(parsePrices('+5', '').valid).toBe(false);
		expect(parsePrices('', ' 5').valid).toBe(false);
		expect(parsePrices('5z', '').valid).toBe(false);
	});

	it('refuses a lowest price over the highest', () => {
		expect(parsePrices('2000', '100').valid).toBe(false);
	});

	it('reads the leading integer as atoi', () => {
		expect(atoi('12abc')).toBe(12);
		expect(atoi('abc')).toBe(0);
		expect(atoi('-3')).toBe(-3);
	});
});

describe('UIWindow::DrawAmount', () => {
	it('groups the digits', () => {
		expect(formatPrice(5)).toBe('5 Z');
		expect(formatPrice(1500)).toBe('1,500 Z');
		expect(formatPrice(1234567890)).toBe('1,234,567,890 Z');
	});

	it('draws 1,000 to 9,999 red over yellow', () => {
		expect(priceStyle(1500)).toEqual({ color: '#ff0000', shadow: '1px 0 0 #ffff00' });
	});

	it('draws 10,000,000 to 99,999,999 plain red, and 100,000 to 999,999 plain blue', () => {
		expect(priceStyle(15000000)).toEqual({ color: '#ff0000', shadow: 'none' });
		expect(priceStyle(150000)).toEqual({ color: '#0000ff', shadow: 'none' });
	});

	it('draws a billion red over pink, and under 10 black over cyan', () => {
		expect(priceStyle(1000000000)).toEqual({ color: '#ff0000', shadow: '1px 0 0 #ff007f' });
		expect(priceStyle(9)).toEqual({ color: '#000000', shadow: '1px 0 0 #00ffff' });
	});
});

describe('Engine/MapEngine/SearchStore', () => {
	const hooks = {};
	const window_ = {
		state: { results: [], hasNext: false, count: 0, effect: 0, x: -1, y: -1, ownerAID: -1 },
		__active: false,
		open: vi.fn(),
		refresh: vi.fn(),
		remove: vi.fn(),
		clearState: vi.fn(),
		setTarget: vi.fn(function (x, y, owner) {
			this.state.x = x;
			this.state.y = y;
			if (owner !== undefined) {
				this.state.ownerAID = owner;
			}
			this.onTargetChange();
		}),
		onTargetChange() {}
	};
	const miniMap = { setSearchStoreMark: vi.fn() };
	const rooms = [{ updateHighlight: vi.fn() }, { updateHighlight: vi.fn() }];
	const Room = { highlightedAID: -1 };
	let engine;

	beforeEach(async () => {
		vi.resetModules();
		vi.doMock('Network/NetworkManager.js', () => ({
			default: { hookPacket: (packet, callback) => (hooks[packet.name] = callback), sendPacket: vi.fn() }
		}));
		vi.doMock('Renderer/EntityManager.js', () => ({
			default: { forEach: callback => rooms.forEach(room => callback({ room })) }
		}));
		vi.doMock('Renderer/Entity/EntityRoom.js', () => ({ Room }));
		vi.doMock('UI/Components/MiniMap/MiniMap.js', () => ({ default: miniMap }));
		vi.doMock('UI/Components/SearchStoreInfo/SearchStoreInfo.js', () => ({
			default: window_,
			SSI_REFRESH: { NOTHING_SEARCH_ITEM: 0, RESULTS: 184, FIRST_PAGE: 387 }
		}));
		window_.state.results = [];
		vi.clearAllMocks();
		engine = (await import('Engine/MapEngine/SearchStore.js')).default;
		engine.init();
	});

	afterEach(() => {
		vi.doUnmock('Network/NetworkManager.js');
		vi.doUnmock('Renderer/EntityManager.js');
		vi.doUnmock('Renderer/Entity/EntityRoom.js');
		vi.doUnmock('UI/Components/MiniMap/MiniMap.js');
		vi.doUnmock('UI/Components/SearchStoreInfo/SearchStoreInfo.js');
	});

	it('opens the window with the searches left and the catalog kind', () => {
		hooks.PACKET_ZC_OPEN_SEARCH_STORE_INFO({ openType: 1, SearchCntMax: 10 });
		expect(window_.state.count).toBe(10);
		expect(window_.state.effect).toBe(1);
		expect(window_.open).toHaveBeenCalled();
	});

	it('starts the results again on a first page and adds the next pages', () => {
		window_.state.results = [{ SSI_ID: 1 }];
		hooks.PACKET_ZC_SEARCH_STORE_INFO_ACK2({ IsFirstPage: 1, IsNexPage: 1, RemainedSearchCnt: 8, SSI_List: [{ SSI_ID: 2 }] });
		expect(window_.state.results).toEqual([{ SSI_ID: 2 }]);
		expect(window_.state.hasNext).toBe(true);
		expect(window_.state.count).toBe(8);
		expect(window_.refresh.mock.calls).toEqual([
			[1, 387],
			[1, 184]
		]);

		hooks.PACKET_ZC_SEARCH_STORE_INFO_ACK({ IsFirstPage: 0, IsNexPage: 0, RemainedSearchCnt: 8, SSI_List: [{ SSI_ID: 3 }] });
		expect(window_.state.results).toEqual([{ SSI_ID: 2 }, { SSI_ID: 3 }]);
		expect(window_.state.hasNext).toBe(false);
	});

	it('passes a failure on to the window', () => {
		hooks.PACKET_ZC_SEARCH_STORE_INFO_FAILED({ Reason: 0 });
		expect(window_.refresh).toHaveBeenCalledWith(1, 0);
	});

	it('marks the shop on the minimap and draws its vendor title yellow', () => {
		window_.setTarget(-1, -1, 2000004);
		hooks.PACKET_ZC_SSILIST_ITEM_CLICK_ACK({ x: 153, y: 100 });
		expect(miniMap.setSearchStoreMark).toHaveBeenLastCalledWith(153, 100);
		expect(Room.highlightedAID).toBe(2000004);
		expect(rooms[0].updateHighlight).toHaveBeenCalled();
	});

	it('closes the window and forgets the search on a map change', () => {
		window_.__active = true;
		engine.close();
		expect(window_.remove).toHaveBeenCalled();
		expect(window_.clearState).toHaveBeenCalled();
		window_.__active = false;
	});
});
