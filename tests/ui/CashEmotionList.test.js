import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const addText = vi.fn();
const sendPacket = vi.fn();
const skills = new Map();
const entities = new Map();

vi.mock('DB/DBManager.js', () => ({
	default: {
		getMessage: (id, fallback) => fallback,
		getClientMessage: () => null,
		getMessageEmotionCSV: () => null,
		isDoram: job => job >= 4217 && job <= 4220
	}
}));
vi.mock('Network/NetworkManager.js', () => ({ default: { hookPacket: vi.fn(), sendPacket } }));
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({
	default: { addText, TYPE: { ERROR: 64 }, FILTER: { PUBLIC_LOG: 0 } }
}));
vi.mock('UI/Components/SkillList/SkillList.js', () => ({
	default: { getSkillById: id => (skills.has(id) ? { level: skills.get(id) } : null) }
}));
vi.mock('Renderer/EntityManager.js', () => ({ default: { get: id => entities.get(id) || null } }));
vi.mock('Engine/SessionStorage.js', () => ({ default: { Entity: { _job: 0 } } }));

const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
const Client = (await import('Core/Client.js')).default;
const Session = (await import('Engine/SessionStorage.js')).default;
const {
	default: CashEmotionManager,
	CASH_EMOTION_FILES,
	formatMessage,
	unescapeSimpleString,
	isPackAvailable
} = await import('DB/CashEmotion/CashEmotionManager.js');
const Engine = await import('Engine/MapEngine/CashEmotion.js');
const PACKET = (await import('Network/PacketStructure.js')).default;
const PacketRegister = (await import('Network/PacketRegister.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const Layout = await import('UI/Components/CashEmotionList/CashEmotionLayout.js');

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

/** msg_emotion.csv and msgstringtable, by key */
const MESSAGES = {
	MSI_EMOTION_SURPRISE: '/!',
	MSI_EMOTION_QUESTION: '/?',
	MSI_EMOTION_OK: '/ok',
	MSI_EMOTION_DICE1: '/dice1',
	EMSG_EPT_PACK_A: 'Anniversary',
	EMSG_EPT_PACK_B: 'Chuseok',
	EMSG_EPT_PACK_C: 'Bad pack',
	EMSG_EPT_A_1: '/a_cake',
	EMSG_PURCHASE_PRICE: 'x{}',
	EMSG_PURCHASE_FREE_PRICE: 'Free',
	EMSG_EMOTION_USE_FAIL_SKILL_LEVEL: 'skill too low',
	EMSG_EMOTION_EXPANTION_USE_FAIL_UNPURCHASED: 'not bought',
	EMSG_EMOTION_EXPANTION_USE_FAIL_DATE: 'expired',
	EMSG_EMOTION_EXPANTION_BUY_SUCCESS: 'bought',
	EMSG_EMOTION_EXPANTION_FAIL_ALREADY_BUY: 'already',
	EMSG_EMOTION_EXPANTION_FAIL_UNKNOWN: 'unknown',
	EMSG_PERIOD_OF_LAST_TIME: 'last minute',
	EMSG_ERR_SALE_TYPE: 'sale type {}'
};

/** The shape of the client's CashEmotion*.lub: Common's enum(), the settings and main_emotion() */
const LUA = {
	'Common.lub': `
		function enum(t)
			local r, i = {}, 0
			for _, v in ipairs(t) do r[v] = i; i = i + 1 end
			return r
		end`,
	'CashEmotion/CashEmotionClientSetting.lub': `
		local setting = { IntendedDelay = 3 }
		function getEmotionClientSetting(key) return setting[key] end`,
	'CashEmotion/CashEmotionListDefine_F.lub': `
		ET = enum({ "ET_SURPRISE", "ET_QUESTION", "ET_OK", "ET_DICE1" })`,
	'CashEmotion/CashEmotionListDefine.lub': `
		Packs = {
			{ 1, "EMSG_EPT_PACK_A", 1, 10, 0, 0, 0, 1, 720, 1 },
			{ 2, "EMSG_EPT_PACK_B", 0, 0, 1, 20230829, 20991231, 0, 0, 2 },
			{ 3, "EMSG_EPT_PACK_C", 1, 0, 0, 0, 0, 0, 0, 0 },
		}`,
	'CashEmotion/CashEmotionList_F.lub': `
		function main_emotion()
			for k, v in pairs(ET) do c_InsertEmotionEnum(k, v) end
			for _, p in ipairs(Packs) do c_InsertPackInfo(unpack(p)) end
			local base = {
				{ ET.ET_SURPRISE, "MSI_EMOTION_SURPRISE", 0, 0 },
				{ ET.ET_QUESTION, "MSI_EMOTION_QUESTION", 0, 1 },
				{ ET.ET_OK, "MSI_EMOTION_OK", 0, 2 },
				{ ET.ET_DICE1, "MSI_EMOTION_DICE1", 0, 3 },
			}
			for _, e in ipairs(base) do
				local name = c_InsertEmotionListTable(0, e[1], e[2], e[3], e[4], "emotion\\\\basic.act", "emotion\\\\basic.spr")
				if name then c_InsertEmotionMsgListTable(0, e[1], 1, 1, name) end
			end
			c_InsertOrderList(0, ET.ET_OK)
			c_InsertOrderList(0, ET.ET_SURPRISE)
			c_InsertOrderList(0, ET.ET_QUESTION)
			c_InsertOrderList(0, ET.ET_DICE1)
			local name = c_InsertEmotionListTable(1, 93, "EMSG_EPT_A_1", 5, 16, "emotion\\\\emt_21.act", "emotion\\\\emt_21.spr")
			if name then c_InsertEmotionMsgListTable(1, 93, 1, 1, name) end
			c_InsertEmotionMsgListTableForCustom(1, 93, 46)
			c_InsertEmotionVarientListTable(1, ET.ET_OK, 0, 11, "emotion\\\\emt_21.act", "emotion\\\\emt_21.spr")
			c_InsertEmotionVarientListTable(2, ET.ET_OK, 1, 2, "emotion\\\\emt_b.act", "emotion\\\\emt_b.spr")
			c_InsertEmotionVarientListTable(2, ET.ET_QUESTION, 1, 3, "emotion\\\\emt_b.act", "emotion\\\\emt_b.spr")
			c_InsertOrderList(1, ET.ET_OK)
			c_InsertOrderList(1, 93)
			c_InsertOrderList(2, ET.ET_QUESTION)
			c_InsertOrderList(2, ET.ET_OK)
		end`,
	'CashEmotion/CashEmotionList.lub': `-- the tables main_emotion() reads`
};

function serve(files) {
	Client.loadFile = (file, onLoad, onError) => {
		const name = file.replace('data/luafiles514/lua files/', '');
		if (name in files) {
			onLoad(new TextEncoder().encode(files[name]));
		} else if (onError) {
			onError();
		}
	};
}

async function loadSample(files = LUA) {
	serve(files);
	const vm = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
	const ok = await CashEmotionManager.load({ vm });
	return { ok, vm };
}

const originalLoadFile = Client.loadFile;
let _vm = null;

beforeEach(async () => {
	CashEmotionManager.reset();
	CashEmotionManager.lookupMessage = key => MESSAGES[key] ?? null;
	Engine.resetRequest();
	addText.mockClear();
	sendPacket.mockClear();
	skills.clear();
	entities.clear();
	Session.Entity._job = 0;
	vi.spyOn(console, 'error').mockImplementation(() => {});
	_vm = (await loadSample()).vm;
});

afterEach(() => {
	Client.loadFile = originalLoadFile;
	vi.restoreAllMocks();
	try {
		_vm.global.close();
	} catch (_error) {
		// closed
	}
});

describe('CashEmotionManager (CCashEmotionMgr)', () => {
	it('runs the files in the client order, Common first', () => {
		expect(CASH_EMOTION_FILES[0]).toBe('Common.lub');
		expect(CASH_EMOTION_FILES.at(-1)).toBe('CashEmotion/CashEmotionList.lub');
		expect(CashEmotionManager.loaded).toBe(true);
		expect(CashEmotionManager.intendedDelay).toBe(3);
		expect(CashEmotionManager.tables.emotionIds.get('ET_DICE1')).toBe(3);
	});

	it('keeps the packs whose sale, date and use types agree', () => {
		const pack = CashEmotionManager.getPack(1);
		expect(pack).toMatchObject({ name: 'Anniversary', price: 10, startTime: 0, endTime: 0, period: 720, saleBadge: 1 });
		const timed = CashEmotionManager.getPack(2);
		expect(new Date(timed.startTime * 1000).getDate()).toBe(29);
		expect(new Date(timed.endTime * 1000).getFullYear()).toBe(2099);
		// sale type 1 with no price: EMSG_ERR_SALE_TYPE, not kept
		expect(CashEmotionManager.getPack(3)).toBe(null);
		expect(console.error).toHaveBeenCalledWith('[CashEmotion] sale type 3');
		expect(CashEmotionManager.tables.packOrder).toEqual([1, 2]);
	});

	it('names the emotions from msg_emotion.csv or msgstringtable, a variant after its pack', () => {
		expect(CashEmotionManager.getEmotion(0, 2)).toEqual({
			packId: 0,
			emotionId: 2,
			name: '/ok',
			actionIndex: 0,
			frameIndex: 2,
			act: 'emotion\\basic.act',
			spr: 'emotion\\basic.spr'
		});
		expect(CashEmotionManager.getEmotion(1, 93).name).toBe('/a_cake');
		expect(CashEmotionManager.getEmotion(1, 2)).toMatchObject({ name: '/ok_Anniversary', frameIndex: 11 });
		expect(CashEmotionManager.getEmotion(2, 1).name).toBe('/?_Chuseok');
		expect(CashEmotionManager.getEmotion(5, 1)).toBe(null);
	});

	it('keeps the order lists', () => {
		expect(CashEmotionManager.getPackEmotions(0)).toEqual([2, 0, 1, 3]);
		expect(CashEmotionManager.getPackEmotions(2)).toEqual([1, 2]);
	});

	it('finds basic emotions holding the filter first (FindBaseEmotions)', () => {
		expect(CashEmotionManager.findBaseEmotions(null)).toEqual([2, 0, 1, 3]);
		expect(CashEmotionManager.findBaseEmotions('?')).toEqual([1, 2, 0, 3]);
	});

	it('splits a search into basic, owned and other packs', () => {
		expect(CashEmotionManager.search('/ok')).toEqual({ basic: [[0, 2]], owned: [], others: [[1, 2], [2, 2]] });
		CashEmotionManager.setOwnedPack(2, 0);
		expect(CashEmotionManager.search('/ok')).toEqual({ basic: [[0, 2]], owned: [[2, 2]], others: [[1, 2]] });
		expect(CashEmotionManager.search('')).toEqual({ basic: [], owned: [], others: [] });
		expect(CashEmotionManager.search('nothing')).toEqual({ basic: [], owned: [], others: [] });
	});

	it('sorts packs by title, the ones holding the filter first (SortPacks)', () => {
		expect(CashEmotionManager.sortPacks([2, 1], null)).toEqual([1, 2]);
		expect(CashEmotionManager.sortPacks([1, 2], 'Chu')).toEqual([2, 1]);
	});

	it('lists the packs on sale only after ZC_CASH_EMOTION_LIST', () => {
		expect(CashEmotionManager.unownedPacks).toEqual([]);
		const now = Math.trunc(new Date(2024, 0, 1).getTime() / 1000);
		expect(CashEmotionManager.refreshUnownedPacks(now)).toMatchObject({ changed: true });
		expect(CashEmotionManager.unownedPacks).toEqual([1, 2]);
		const before = Math.trunc(new Date(2023, 0, 1).getTime() / 1000);
		CashEmotionManager.refreshUnownedPacks(before);
		expect(CashEmotionManager.unownedPacks).toEqual([1]);
	});

	it('owns, expires and gives back packs', () => {
		CashEmotionManager.refreshUnownedPacks(2e9);
		CashEmotionManager.setOwnedPack(1, 1000);
		expect(CashEmotionManager.isOwnedPack(1)).toBe(true);
		expect(CashEmotionManager.unownedPacks).not.toContain(1);
		expect(CashEmotionManager.removeExpiredPacks(500)).toBe(false);
		expect(CashEmotionManager.removeExpiredPacks(1000)).toBe(true);
		expect(CashEmotionManager.isOwnedPack(1)).toBe(false);
		expect(CashEmotionManager.unownedPacks).toContain(1);
		expect(CashEmotionManager.expiry.size).toBe(0);
	});

	it("puts a sale date at midnight in the server's zone, whatever the browser's offset on that date", () => {
		CashEmotionManager.setServerTimeZone(540);
		const pack = CashEmotionManager.getPack(2);
		expect(pack.startTime).toBe(Date.UTC(2023, 7, 29) / 1000 - 540 * 60);
		expect(pack.endTime).toBe(Date.UTC(2099, 11, 31) / 1000 - 540 * 60);
		CashEmotionManager.setServerTimeZone(-300);
		expect(pack.startTime).toBe(Date.UTC(2023, 7, 29) / 1000 + 300 * 60);
	});

	it('uses the browser offset of each sale date, not of today, across daylight saving', () => {
		// a browser at UTC+1 in winter and UTC+2 in summer, logged in on a winter day
		vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 15) });
		vi.spyOn(Date.prototype, 'getTimezoneOffset').mockImplementation(function () {
			const month = this.getUTCMonth();
			return month >= 3 && month <= 9 ? -120 : -60;
		});
		try {
			const pack = CashEmotionManager.getPack(2);
			// InsertPackInfo's local midnight of 2023-08-29 in that browser
			pack.originalStartTime = Date.UTC(2023, 7, 29) / 1000 - 120 * 60;
			CashEmotionManager.setServerTimeZone(540);
			expect(pack.startTime).toBe(Date.UTC(2023, 7, 29) / 1000 - 540 * 60);
		} finally {
			vi.useRealTimers();
		}
	});

	it('reads the sale window as the client does (IsAvailable)', () => {
		expect(isPackAvailable({ startTime: 0, endTime: 0 }, 5)).toBe(true);
		expect(isPackAvailable({ startTime: 10, endTime: 0 }, 5)).toBe(false);
		expect(isPackAvailable({ startTime: 10, endTime: 0 }, 10)).toBe(true);
		expect(isPackAvailable({ startTime: 0, endTime: 10 }, 9)).toBe(true);
		expect(isPackAvailable({ startTime: 0, endTime: 10 }, 10)).toBe(false);
		expect(isPackAvailable({ startTime: 5, endTime: 10 }, 7)).toBe(true);
	});

	it('loads nothing without the CashEmotion files (the old window opens)', async () => {
		CashEmotionManager.reset();
		const { ok, vm } = await loadSample({ 'Common.lub': LUA['Common.lub'] });
		expect(ok).toBe(false);
		expect(CashEmotionManager.loaded).toBe(false);
		vm.global.close();
	});

	it('defines enum() itself when Common.lub is missing', async () => {
		CashEmotionManager.reset();
		const files = { ...LUA };
		delete files['Common.lub'];
		const { ok, vm } = await loadSample(files);
		expect(ok).toBe(true);
		expect(CashEmotionManager.getEmotion(0, 3).name).toBe('/dice1');
		vm.global.close();
	});
});

describe('lookupMessage', () => {
	it("names an untranslated basic emotion from its own command, through the sprite index", () => {
		// ET_SWEAT is 4 and its sprite 5; sprite 4 would be another emotion's
		expect(Engine.lookupMessage('ET_SWEAT', { packId: 0, emotionId: 4 })).toBe('/swt');
		expect(Engine.lookupMessage('ET_THROB', { packId: 0, emotionId: 3 })).toBe('/lv');
		expect(Engine.lookupMessage('X', { packId: 5, emotionId: 4 })).toBe(null);
	});
});

describe('msg_emotion.csv', () => {
	it('reads an unpadded base64 file, by line and by key without the byte order mark', async () => {
		const { createTableLoaders } = await import('DB/Loaders/TableLoader.js');
		const b64 = text => Buffer.from(text, 'utf8').toString('base64');
		// the first key starts with a UTF-8 byte order mark read as Latin-1, as in the client's file
		const csv = [
			[b64('\u00EF\u00BB\u00BFEMSG_TAB_TOOLTIP_BASIC'), b64('nan'), b64('Basic Emotion')].join(','),
			[b64('EMSG_PURCHASE_PRICE'), b64('nan'), b64('x{}')].join(','),
			[b64('EMSG_LAST'), b64('nan'), 'VXNh'].join(',')
		].join('\n');
		Client.loadFile = (file, onLoad) => onLoad(new TextEncoder().encode(csv));
		const table = {};
		const names = {};
		await new Promise(resolve => createTableLoaders(null).loadCSV('msg_emotion.csv', table, 0, 2, resolve, names));
		// by line in one table, by key in its own (MsgEmotionCSV, MsgEmotionNames)
		expect(Object.keys(table)).toEqual(['0', '1', '2']);
		expect(table[0]).toBe('Basic Emotion');
		expect(names.EMSG_TAB_TOOLTIP_BASIC).toBe('Basic Emotion');
		expect(names.EMSG_PURCHASE_PRICE).toBe('x{}');
		expect(names.EMSG_LAST).toBe('Usa');
	});
});

describe('message formats', () => {
	it('fills fmt fields', () => {
		expect(formatMessage('x{}', 10)).toBe('x10');
		expect(formatMessage("'{0}' for {1}?", 'Pack', 5)).toBe("'Pack' for 5?");
		expect(formatMessage('{0}.{1:02}.{2:02} {3:02}:{4:02}', 2026, 1, 5, 7, 3)).toBe('2026.01.05 07:03');
	});

	it('undoes the escapes of msg_emotion.csv', () => {
		expect(unescapeSimpleString('a\\nb\\tc\\\'d\\"e\\\\f')).toBe('a\nb\tc\'d"e\\f');
	});
});

describe('playing an emotion (MM_REQ_EMOTION)', () => {
	const sent = () => sendPacket.mock.calls.map(([pkt]) => [pkt.packId, pkt.emotionId]);

	it('needs NV_BASIC 2, or the Doram basic skill', () => {
		skills.set(1, 1);
		expect(Engine.requestEmotion(0, 2, 10000)).toBe(false);
		expect(addText).toHaveBeenCalledWith('skill too low', 64, 0, '#FF0000');
		skills.set(1, 2);
		expect(Engine.requestEmotion(0, 2, 10000)).toBe(true);
		Engine.resetRequest();
		skills.clear();
		Session.Entity._job = 4218;
		skills.set(5018, 1);
		expect(Engine.requestEmotion(0, 2, 10000)).toBe(true);
	});

	it('sends CZ_REQ_EMOTION_EXPANSION, one at a time and 2.5 s apart', () => {
		skills.set(1, 9);
		expect(Engine.requestEmotion(0, 2, 10000)).toBe(true);
		expect(Engine.requestEmotion(0, 1, 10100)).toBe(false);
		Engine.onEmotionShown();
		expect(Engine.requestEmotion(0, 1, 12500)).toBe(false);
		expect(Engine.requestEmotion(0, 1, 12501)).toBe(true);
		expect(sent()).toEqual([
			[0, 2],
			[0, 1]
		]);
	});

	it('refuses packs not owned and emotions not known', () => {
		skills.set(1, 9);
		expect(Engine.requestEmotion(1, 2, 10000)).toBe(false);
		expect(addText).toHaveBeenCalledWith('not bought', 64, 0, '#FF0000');
		expect(Engine.requestEmotion(0, 77, 10000)).toBe(false);
		CashEmotionManager.setOwnedPack(1, 0);
		expect(Engine.requestEmotion(1, 2, 10000)).toBe(true);
	});

	it("plays a pack emotion typed by its name (ProcessEmotionShortcut)", async () => {
		const PACKETVER = (await import('Network/PacketVerManager.js')).default;
		const version = PACKETVER.value;
		PACKETVER.value = 20250101;
		try {
			skills.set(1, 9);
			CashEmotionManager.setOwnedPack(1, 0);
			// the first word, any case; the rest of the line goes nowhere
			expect(Engine.playSearchedEmotion('/OK_anniversary hello', 10000)).toBe(true);
			expect(sent()).toEqual([[1, 2]]);
			Engine.onEmotionShown();
			// a basic emotion's name too (InsertEmotionMsgListTable), through the same request
			expect(Engine.playSearchedEmotion('/ok', 20000)).toBe(true);
			expect(sent()).toEqual([
				[1, 2],
				[0, 2]
			]);
			Engine.onEmotionShown();
			// a pack title with a space, as the English ones ("/ok_2023 Chuseok"): the longest name counts
			CashEmotionManager.tables.searchIndex.set('/ok_2023 Chuseok', [1, 2]);
			expect(Engine.playSearchedEmotion('/OK_2023 chuseok', 25000)).toBe(true);
			expect(sent().at(-1)).toEqual([1, 2]);
			Engine.onEmotionShown();
			expect(Engine.playSearchedEmotion('/ok_2023', 26000)).toBe(false);
			// no emotion's name: a command as before
			expect(Engine.playSearchedEmotion('/ok_Nothing', 30000)).toBe(false);
			// a name of a pack not owned is still taken, and refused as MM_REQ_EMOTION refuses it
			expect(Engine.playSearchedEmotion('/ok_' + CashEmotionManager.getPackTitle(2), 30000)).toBe(true);
			expect(addText).toHaveBeenCalledWith('not bought', 64, 0, '#FF0000');
			Engine.onEmotionShown();
			PACKETVER.value = 20200101;
			expect(Engine.playSearchedEmotion('/ok_Anniversary', 40000)).toBe(false);
		} finally {
			PACKETVER.value = version;
		}
	});

	it('rolls a face of the dice', () => {
		skills.set(1, 9);
		vi.spyOn(Math, 'random').mockReturnValue(0.99);
		// ET_DICE1 + 5: the sample has no data for it, so nothing goes out
		expect(Engine.playEmotion(0, 3, 10000)).toBe(false);
		Math.random.mockReturnValue(0);
		expect(Engine.playEmotion(0, 3, 10000)).toBe(true);
		expect(sent()).toEqual([[0, 3]]);
	});
});

describe('emotion pack packets', () => {
	it('builds CZ_REQ_EMOTION_EXPANSION (0xbe9)', () => {
		const pkt = new PACKET.CZ.REQ_EMOTION_EXPANSION();
		pkt.packId = 1;
		pkt.emotionId = 93;
		const view = new DataView(pkt.build().buffer);
		expect(view.byteLength).toBe(6);
		expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true)]).toEqual([0xbe9, 1, 93]);
	});

	it('builds CZ_REQ_BUY_EMOTION_EXPANSION (0xbec) with the Nyangvine price', () => {
		Engine.sendBuyRequest(1);
		const view = new DataView(sendPacket.mock.calls[0][0].build().buffer);
		expect(view.byteLength).toBe(7);
		expect([view.getUint16(0, true), view.getUint16(2, true), view.getUint16(4, true), view.getUint8(6)]).toEqual([
			0xbec, 1, 6909, 10
		]);
	});

	function reader(bytes) {
		return new BinaryReader(new Uint8Array(bytes).buffer);
	}

	it('reads the answers with the client sizes', () => {
		const fail = new PACKET.ZC.EMOTION_FAIL(reader([1, 0, 93, 0, 2]), 5);
		expect([fail.packID, fail.emoteID, fail.result]).toEqual([1, 93, 2]);
		expect(PACKET.ZC.EMOTION_FAIL.size).toBe(7);
		const acquire = new PACKET.ZC.EMOTION_ACQUIRE(reader([2, 0, 1, 0x10, 0, 0, 0]), 7);
		expect([acquire.packID, acquire.hasExpireTime, acquire.expireTime]).toEqual([2, 1, 16]);
		expect(PACKET.ZC.EMOTION_ACQUIRE.size).toBe(9);
		const result = new PACKET.ZC.EMOTION_PURCHASE_RESULT(reader([2, 0, 3]), 3);
		expect([result.packID, result.result]).toEqual([2, 3]);
		expect(PACKET.ZC.EMOTION_PURCHASE_RESULT.size).toBe(5);
		const list = new PACKET.ZC.EMOTION_LIST(reader([100, 0, 0, 0, 0x1c, 0x02, 1, 0, 0, 0, 0, 0, 0, 2, 0, 1, 200, 0, 0, 0]), 20);
		expect(list.serverTime).toBe(100);
		expect(list.timeZone).toBe(540);
		expect(list.packList).toEqual([
			{ packID: 1, hasExpireTime: 0, expireTime: 0 },
			{ packID: 2, hasExpireTime: 1, expireTime: 200 }
		]);
		expect(PACKET.ZC.EMOTION_LIST.size).toBe(-1);
		expect(PacketRegister[0xbed]).toBe(PACKET.ZC.EMOTION_ACQUIRE);
		expect(PacketRegister[0xbee]).toBe(PACKET.ZC.EMOTION_PURCHASE_RESULT);
		expect(PacketRegister[0xbf6]).toBe(PACKET.ZC.EMOTION_LIST);
		expect(PacketRegister[0xbeb]).toBe(PACKET.ZC.EMOTION_FAIL);
	});

	it('takes the owned packs and the server clock from ZC_CASH_EMOTION_LIST', () => {
		const window = { refreshPackLists: vi.fn(), resetLists: vi.fn() };
		Engine.setWindow(window);
		const now = Math.trunc(Date.now() / 1000);
		Engine._private.onEmotionList({
			serverTime: now - 30,
			timeZone: -new Date().getTimezoneOffset(),
			packList: [{ packID: 1, hasExpireTime: 1, expireTime: now + 86400 }]
		});
		expect(CashEmotionManager.isOwnedPack(1)).toBe(true);
		expect(CashEmotionManager.unownedPacks).toEqual([2]);
		expect(CashEmotionManager.getServerTime(now)).toBe(now - 30 - 3);
		expect(window.refreshPackLists).toHaveBeenCalled();
		Engine.setWindow(null);
	});

	it('takes each ZC_CASH_EMOTION_LIST as the whole set of owned packs', () => {
		const now = Math.trunc(Date.now() / 1000);
		const list = packList => ({ serverTime: now, timeZone: undefined, packList });
		Engine._private.onEmotionList(list([{ packID: 1, hasExpireTime: 1, expireTime: now + 86400 }]));
		expect(CashEmotionManager.isOwnedPack(1)).toBe(true);
		Engine._private.onEmotionList(list([]));
		expect(CashEmotionManager.isOwnedPack(1)).toBe(false);
		expect(CashEmotionManager.expiry.size).toBe(0);
		expect(CashEmotionManager.unownedPacks).toContain(1);
	});

	it('puts a pack on sale when its sale starts mid-session (CEmotionSaleExpireSchedule)', () => {
		vi.useFakeTimers();
		try {
			const window = { refreshPackLists: vi.fn(), resetLists: vi.fn() };
			Engine.setWindow(window);
			const now = Math.trunc(Date.now() / 1000);
			Engine._private.onEmotionList({ serverTime: now, timeZone: undefined, packList: [] });
			const start = CashEmotionManager.getServerTime() + 60;
			Object.assign(CashEmotionManager.getPack(2), { startTime: start, endTime: 0 });
			Engine.refreshSaleSchedule();
			expect(CashEmotionManager.unownedPacks).not.toContain(2);
			window.refreshPackLists.mockClear();
			vi.advanceTimersByTime(59 * 1000);
			expect(CashEmotionManager.unownedPacks).not.toContain(2);
			vi.advanceTimersByTime(2 * 1000);
			expect(CashEmotionManager.unownedPacks).toContain(2);
			expect(window.refreshPackLists).toHaveBeenCalledTimes(1);
			// a new character stops the timer
			Object.assign(CashEmotionManager.getPack(2), { startTime: CashEmotionManager.getServerTime() + 60 });
			Engine.refreshSaleSchedule();
			Engine.resetSession();
			vi.advanceTimersByTime(120 * 1000);
			expect(window.refreshPackLists).toHaveBeenCalledTimes(1);
		} finally {
			Engine.setWindow(null);
			vi.useRealTimers();
		}
	});

	it("forgets the last character's packs when another enters (resetSession)", () => {
		CashEmotionManager.setOwnedPack(1, 0);
		CashEmotionManager.selectedPackId = 2;
		Engine.resetSession();
		expect(CashEmotionManager.isOwnedPack(1)).toBe(false);
		expect(CashEmotionManager.selectedPackId).toBe(-1);
		expect(CashEmotionManager.loaded).toBe(true);
	});

	it('hooks its packets whatever the first version, and handles them only on supported clients', async () => {
		const Network = (await import('Network/NetworkManager.js')).default;
		const PACKETVER = (await import('Network/PacketVerManager.js')).default;
		const before = PACKETVER.value;
		vi.spyOn(console, 'log').mockImplementation(() => {});
		Network.hookPacket.mockClear();
		PACKETVER.value = 20200101;
		Engine.default();
		const handler = Network.hookPacket.mock.calls.find(([struct]) => struct === PACKET.ZC.EMOTION_LIST)[1];
		const pkt = { serverTime: 0, timeZone: undefined, packList: [{ packID: 1, hasExpireTime: 0, expireTime: 0 }] };
		handler(pkt);
		expect(CashEmotionManager.isOwnedPack(1)).toBe(false);
		PACKETVER.value = Engine.MIN_PACKETVER;
		handler(pkt);
		expect(CashEmotionManager.isOwnedPack(1)).toBe(true);
		PACKETVER.value = before;
	});

	it('says why a purchase failed, and owns what was bought', () => {
		Engine._private.onPurchaseResult({ packID: 1, result: 2 });
		expect(addText).toHaveBeenLastCalledWith('already', 64, 0, '#FF0000');
		Engine._private.onPurchaseResult({ packID: 1, result: 9 });
		expect(addText).toHaveBeenLastCalledWith('unknown', 64, 0, '#FF0000');
		CashEmotionManager.selectedPackId = 1;
		Engine._private.onAcquire({ packID: 1, hasExpireTime: 0, expireTime: 0 });
		expect(CashEmotionManager.isOwnedPack(1)).toBe(true);
		expect(CashEmotionManager.selectedPackId).toBe(-1);
		expect(addText).toHaveBeenLastCalledWith('bought', 64, 0, '#FFFF00');
	});

	it('gives back an expired pack (ZC_CASH_EMOTION_USE_RESULT) and lets the next emotion go', () => {
		skills.set(1, 9);
		CashEmotionManager.setOwnedPack(1, 0);
		Engine.requestEmotion(1, 2, 10000);
		Engine._private.onUseResult({ packID: 1, emoteID: 2, result: 0 });
		expect(addText).toHaveBeenLastCalledWith('expired', 64, 0, '#FF0000');
		expect(CashEmotionManager.isOwnedPack(1)).toBe(false);
		expect(Engine._private.state.requested).toBe(false);
	});

	it("draws a pack's emotion over the actor from its own .act (ZC_CASH_EMOTION)", () => {
		const add = vi.fn();
		entities.set(7, { attachments: { add } });
		Engine._private.onCashEmotion({ GID: 7, packID: 1, emoteID: 2 });
		expect(add).toHaveBeenCalledWith({
			frame: 0,
			completeFile: 'data/sprite/emotion/emt_21',
			play: true,
			worldOffset: [0, 0, 4],
			depth: 5.0
		});
		Engine._private.onCashEmotion({ GID: 7, packID: 0, emoteID: 2 });
		expect(add.mock.calls[1][0]).toMatchObject({ file: 'emotion', play: true });
	});
});

describe('UICashEmotionListWnd layout', () => {
	it('puts the pieces five to a row, 47px apart', () => {
		expect(Layout.basicPiecePosition(0)).toEqual({ x: 15, y: 4 });
		expect(Layout.basicPiecePosition(4)).toEqual({ x: 203, y: 4 });
		expect(Layout.basicPiecePosition(5)).toEqual({ x: 15, y: 51 });
		expect(Layout.packPiecePosition(6)).toEqual({ x: 55, y: 110 });
	});

	it('sizes a search group by its rows (UICashEmotionPack_Search::SetResults)', () => {
		expect(Layout.searchPackLayout(0).height).toBe(49);
		expect(Layout.searchPackLayout(1).height).toBe(89);
		expect(Layout.searchPackLayout(5).height).toBe(89);
		const six = Layout.searchPackLayout(6);
		expect(six.height).toBe(136);
		expect(six.positions[5]).toEqual({ x: 8, y: 86 });
	});

	it('scrolls the content and places the thumb (UIScrollBar)', () => {
		const fits = Layout.scrollState(200, 50);
		expect(fits).toMatchObject({ scrollable: false, maximum: 0, position: 0 });
		const state = Layout.scrollState(606, 1000);
		expect(state).toMatchObject({ scrollable: true, maximum: 303, position: 303, thumbLength: 138 });
		expect(state.thumbOffset).toBe(277 - 138);
		expect(Layout.thumbPieces(Layout.scrollState(606, 0))).toMatchObject({ top: 11, bottom: 11 - 3 + 138 + 4 });
	});
});
