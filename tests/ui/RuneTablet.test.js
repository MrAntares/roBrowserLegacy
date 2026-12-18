import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const addText = vi.fn();
const sendPacket = vi.fn();
const hookPacket = vi.fn();
const showMessageBox = vi.fn();
const inventory = [];

const MESSAGES = {
	MSI_RUNESYSTEM_ALREADY_EXIST: 'already',
	MSI_RUNESYSTEM_DB_LOAD_NOT_YET: 'not loaded',
	MSI_RUNESYSTEM_TABLE_NOT_EXIT: 'no table',
	MSI_DECOM_FAIL: 'decom failed',
	MSI_DECOM_HEAVY_INVENTORY: 'too heavy',
	MSI_RUNESYSTEM_REWARD_MAX_INVENTORY: 'inventory full'
};

vi.mock('DB/DBManager.js', () => ({
	default: { getClientMessage: (name, id, fallback) => MESSAGES[name] ?? fallback }
}));
vi.mock('Core/Configs.js', () => ({ default: { get: () => false } }));
const packetVer = { value: 20260219 };
vi.mock('Network/PacketVerManager.js', () => ({ default: packetVer }));
vi.mock('Network/NetworkManager.js', () => ({ default: { hookPacket, sendPacket } }));
vi.mock('UI/UIManager.js', () => ({ default: { showMessageBox } }));
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({
	default: { addText, TYPE: { ERROR: 64 }, FILTER: { PUBLIC_LOG: 0 } }
}));
vi.mock('UI/Components/Inventory/Inventory.js', () => ({
	default: {
		get list() {
			return inventory;
		},
		getItemById: id => inventory.find(item => item.ITID === id) || null
	}
}));
const windowMock = { __active: true, refresh: vi.fn(), setPressed: vi.fn(), open: vi.fn(), close: vi.fn() };
const resultMock = { open: vi.fn(), close: vi.fn() };
vi.mock('UI/Components/RuneSystem/RuneSystem.js', () => ({ default: windowMock }));
vi.mock('UI/Components/RuneSystem/RuneDecomResult.js', () => ({ default: resultMock }));
const effects = { playDecomposeEffect: vi.fn(), playGradeEffect: vi.fn(), playRewardEffect: vi.fn() };
vi.mock('Engine/MapEngine/RuneSystemEffects.js', () => effects);
const equipmentProperties = { setRuneSet: vi.fn() };
vi.mock('DB/EquipmentProperties/EquipmentPropertiesManager.js', () => ({ default: equipmentProperties }));

const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
const Client = (await import('Core/Client.js')).default;
const Manager = await import('DB/RuneSystem/RuneSystemManager.js');
const RuneSystemManager = Manager.default;
const Engine = await import('Engine/MapEngine/RuneSystem.js');
const Request = await import('Engine/MapEngine/RuneSystemRequest.js');
const PACKET = (await import('Network/PacketStructure.js')).default;
const PacketRegister = (await import('Network/PacketRegister.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const List = await import('UI/Components/RuneSystem/RuneSystemList.js');

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

/** The shape of System\Rune: the client's Add* calls from main_rune() and main_runeset_reward() */
const LUA = {
	runeSystem_table: `
		ItemList = { [101] = { {1001, 2}, {1002, 1} }, [201] = { {1003, 5} }, [202] = { {1003, 9} } }
		GradeTable = { [1] = { 1000, 2000 } }
		FailTable = { [1] = { 150, 250 } }`,
	itemDecom: `
		function decom_main()
			Add_Decom_ItemNum(1)
			Add_Decom_ItemNum(30)
			AdditemDecomType(5, 1, 25001, 1, 3, 100000)
			AdditemDecomType(5, 2, 25002, 0, 1, 2500)
			AdditemDecomType(6, 1, 25001, 30, 90, 100000)
			AdditemDecom(4097, 5, 6)
		end`,
	runesystemid: `RUNETAGIDTBL = { EP17 = 17, CHAPTER01 = 22 }`,
	rune_info: `
		RuneInfo = {
			{ 17, 2, 11, "glutto", 101, "Glutto" },
			{ 17, 2, 12, "edelweiss", 101, "Edelweiss" },
			{ 22, 2, 31, "chap", 201, "Chapter Rune" }
		}`,
	rune_desc: `-- descriptions`,
	runeset_info: `
		SetInfo = { { 17, 1, 1, "junkyard", 201, "Junkyard", { 11, 0, 12, 0, 0, 0 }, { 201, 202 } } }`,
	runeset_desc: `SetDesc = { { 17, 1, 2, "For each 3 Refine Levels" }, { 17, 1, 3, "After Skill Delay -3%" } }`,
	runesystem_f: `
		function main_rune()
			AddTag(22, "Ch01")
			AddTag(17, "EP17")
			for _, r in ipairs(RuneInfo) do
				AddRune(r[1], r[2], r[3], r[4], r[5])
				SetRune_DisplayName(r[1], r[2], r[3], r[6])
			end
			for _, s in ipairs(SetInfo) do
				AddRune(s[1], s[2], s[3], s[4], s[5])
				SetRune_DisplayName(s[1], s[2], s[3], s[6])
				SetRune_UpGradeTable(s[1], s[3], 1, 1)
				for _, id in ipairs(s[7]) do AddRune_SlotCollectionList(s[1], s[3], id) end
				for grade, list in ipairs(s[8]) do AddRune_GradeList(s[1], s[3], grade, list) end
			end
			for _, d in ipairs(SetDesc) do AddRune_Description(d[1], d[2], d[3], d[4]) end
			for id, list in pairs(ItemList) do
				for i, e in ipairs(list) do AddItemListTable_Type(id, i, e[1], e[2]) end
			end
			for id, list in pairs(GradeTable) do
				for i, v in ipairs(list) do AddGradeType(id, i, v) end
			end
			for id, list in pairs(FailTable) do
				for i, v in ipairs(list) do AddGradeType_Fail(id, i, v) end
			end
			decom_main()
			return true, "good"
		end`,
	runeset_reward: `
		function main_runeset_reward()
			AddRuneSetReward(17, 1, 501, 502, 0, 0, 0, 0, 507)
			return true, "good"
		end`,
	runesystemInfo: `
		dofile("System/Rune/runesystemid.lub")
		function GetDefultTag() return RUNETAGIDTBL.CHAPTER01 end`
};

function serve(files) {
	Client.loadFile = (file, onLoad, onError) => {
		const match = /System\/Rune\/(\w+)\.lub$/.exec(file);
		if (match && match[1] in files) {
			onLoad(new TextEncoder().encode(files[match[1]]));
		} else if (onError) {
			onError();
		}
	};
}

async function load(files = LUA) {
	serve(files);
	RuneSystemManager.reset();
	const vm = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
	const ok = await RuneSystemManager.load({ vm });
	return { ok, vm };
}

function reader(bytes) {
	return new BinaryReader(new Uint8Array(bytes).buffer);
}

function le16(value) {
	return [value & 0xff, (value >> 8) & 0xff];
}

function le32(value) {
	return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
}

function bytesOf(pkt) {
	const buffer = pkt.build().buffer;
	return Array.from(new Uint8Array(buffer));
}

const originalLoadFile = Client.loadFile;
let _vm = null;

beforeEach(async () => {
	addText.mockClear();
	sendPacket.mockClear();
	showMessageBox.mockClear();
	windowMock.refresh.mockClear();
	windowMock.open.mockClear();
	windowMock.close.mockClear();
	resultMock.open.mockClear();
	Object.values(effects).forEach(fn => fn.mockClear());
	equipmentProperties.setRuneSet.mockClear();
	inventory.length = 0;
	vi.spyOn(console, 'error').mockImplementation(() => {});
	_vm = (await load()).vm;
});

afterEach(() => {
	Client.loadFile = originalLoadFile;
	vi.restoreAllMocks();
	try {
		_vm.global.close();
	} catch (_error) {
		// closed by the test
	}
});

describe('RuneSystemManager tables', () => {
	it('runs the files in the client order and sorts the tags', () => {
		expect(RuneSystemManager.loaded).toBe(true);
		expect(RuneSystemManager.tables.tags.map(tag => [tag.id, tag.name])).toEqual([
			[17, 'EP17'],
			[22, 'Ch01']
		]);
		// GetDefultTag() from runesystemInfo
		expect(RuneSystemManager.selectTag).toBe(22);
	});

	it('keeps runes and sets apart, sets with their slots, grades and effects', () => {
		const glutto = RuneSystemManager.findRune(17, Manager.RUNE_TYPE.RUNE, 11);
		expect(glutto).toMatchObject({ kind: 1, name: 'Glutto', resName: 'glutto', activeType: 101, tagId: 17 });
		const set = RuneSystemManager.getRuneSet(17, 1);
		expect(set.name).toBe('Junkyard');
		expect(set.slots.map(rune => (rune ? rune.id : 0))).toEqual([11, 0, 12, 0, 0, 0]);
		expect(set.gradeList.slice(0, 3)).toEqual([201, 202, 0]);
		expect(set.descriptions[1]).toEqual(['For each 3 Refine Levels']);
		expect(set.descriptions[2]).toEqual(['After Skill Delay -3%']);
		expect(Manager.countSlots(set)).toBe(2);
	});

	it('takes the nine arguments of AddRuneSetReward', () => {
		const set = RuneSystemManager.getRuneSet(17, 1);
		expect(set.reward).toEqual([1, 501, 502, 0, 0, 0, 0, 507]);
	});

	it('reads the item lists, upgrade chances and decomposition', () => {
		expect(RuneSystemManager.getItemListEntry(101, 1)).toEqual([1002, 1]);
		expect(RuneSystemManager.getItemListEntry(101, 5)).toEqual([0, 0]);
		const set = RuneSystemManager.getRuneSet(17, 1);
		set.gradeLevel = 2;
		set.grade = 1;
		// level x fail chance + the grade's chance
		expect(RuneSystemManager.getGradeValue(set)).toBe(2 * 250 + 2000);
		expect(RuneSystemManager.getGradeFailValue(set)).toBe(250);
		expect(RuneSystemManager.getDecomItem(0)).toBe(1);
		expect(RuneSystemManager.getDecomItem(1)).toBe(30);
		expect(RuneSystemManager.getDecomList(4097, 0).map(entry => entry.itemId)).toEqual([25001, 25002]);
		expect(RuneSystemManager.getDecomList(4097, 1)[0]).toEqual({ itemId: 25001, minCount: 30, maxCount: 90, percent: 100000 });
		expect(RuneSystemManager.getDecomList(1201, 0)).toBe(null);
	});

	it('loads the tablet without the reward script (clients before 2024-10-16)', async () => {
		_vm.global.close();
		const { runeset_reward: _reward, ...base } = LUA;
		const { ok, vm } = await load(base);
		_vm = vm;
		expect(ok).toBe(true);
		expect(RuneSystemManager.getRuneSet(17, 1).reward[0]).toBe(0);
		expect(RuneSystemManager.findRune(17, Manager.RUNE_TYPE.RUNE, 11).name).toBe('Glutto');
	});

	it('decodes names and effects in the language codepage, not the archive one', async () => {
		_vm.global.close();
		const getDisplayCharset = RuneSystemManager.getDisplayCharset;
		RuneSystemManager.getDisplayCharset = () => 'windows-949';
		const set = {};
		const functions = RuneSystemManager.luaFunctions();
		const getRuneSet = RuneSystemManager.getRuneSet;
		RuneSystemManager.getRuneSet = vi.fn(() => set);
		set.descriptions = [[], [], [], [], [], []];
		// 0xB7E9 is the Hangul syllable for rune in Windows-949
		functions.AddRune_Description(17, 1, 1, new Uint8Array([0xb7, 0xe9]));
		expect(set.descriptions[0][0]).toBe('\uB8EC');
		RuneSystemManager.getDisplayCharset = getDisplayCharset;
		RuneSystemManager.getRuneSet = getRuneSet;
		_vm = (await load()).vm;
	});

	it('fails without the files', async () => {
		_vm.global.close();
		const { ok, vm } = await load({ runesystem_f: LUA.runesystem_f });
		expect(ok).toBe(false);
		_vm = vm;
	});

	it('checks the inventory for the required items', () => {
		expect(RuneSystemManager.hasRequiredItems(101)).toBe(false);
		inventory.push({ ITID: 1001, count: 2, index: 2 }, { ITID: 1002, count: 1, index: 3 });
		expect(RuneSystemManager.hasRequiredItems(101)).toBe(true);
		expect(RuneSystemManager.hasRequiredItems(999)).toBe(false);
	});

	it('lists the inventory items that decompose, one per stack', () => {
		inventory.push({ ITID: 4097, count: 3, index: 2 }, { ITID: 1001, count: 1, index: 3 }, { ITID: 4097, count: 1, index: 4 });
		expect(RuneSystemManager.updateOwnedDecomItems()).toBe(2);
		expect(RuneSystemManager.getOwnedDecomItem(0)).toBe(4097);
		expect(RuneSystemManager.getOwnedDecomItem(5)).toBe(0);
		// each row keeps its own stack: the second names inventory index 4
		expect(RuneSystemManager.getOwnedDecomStack(1)).toEqual({ itemId: 4097, index: 4, count: 1 });
		expect(RuneSystemManager.getOwnedDecomStack(5)).toBe(null);
	});

	it('resets the character state on a new map server', () => {
		const set = RuneSystemManager.getRuneSet(17, 1);
		RuneSystemManager.setRuneGrade(17, 0, 1, 3, 1);
		RuneSystemManager.getTag(17).locked = true;
		RuneSystemManager.setCurRuneSet(17, 1);
		RuneSystemManager.selectTag = 17;
		RuneSystemManager.resetState();
		expect([set.active, set.grade, set.gradeLevel, set.rewardStep]).toEqual([0, 0, 0, 0]);
		expect(RuneSystemManager.getTag(17).locked).toBe(false);
		expect(RuneSystemManager.curRuneSet).toBe(null);
		expect(RuneSystemManager.selectTag).toBe(22);
	});
});

describe('rune set logic', () => {
	function set(reward, rewardStep, activeSlots) {
		const data = Manager.createRune(0, 17, 1, 'x', 1);
		data.reward = reward;
		data.rewardStep = rewardStep;
		data.active = 1;
		data.slots = [0, 1, 2, 3, 4, 5].map(i => ({ active: i < activeSlots ? 1 : 0 }));
		return data;
	}

	it('finds the last reward under a step (FindLastReward)', () => {
		const data = set([1, 501, 0, 503, 0, 0, 0, 507], 0, 6);
		// values[step], from count - 1 down to 1 (values[1] is the first item)
		expect(Manager.findLastReward(data, 3)).toBe(1);
		expect(Manager.findLastReward(data, 1)).toBe(-1);
		expect(Manager.findLastReward(data, 4)).toBe(3);
		expect(Manager.findLastReward(data, 7)).toBe(3);
		expect(Manager.findLastReward(data, 8)).toBe(-1);
		expect(Manager.isRewardStep(data, 0)).toBe(true);
		data.rewardStep = 3;
		expect(Manager.isRewardStep(data, 6)).toBe(true);
		expect(Manager.isRewardStep(data, 0)).toBe(false);
	});

	it('gives each reward button its state (UpdateRewards)', () => {
		const { EMPTY, LOCKED, CLAIMABLE, CLAIMED } = Manager.REWARD_STATE;
		const data = set([1, 501, 502, 503, 0, 0, 0, 507], 1, 2);
		expect(Manager.rewardStates(data).map(reward => reward.state)).toEqual([
			CLAIMED,
			CLAIMABLE,
			LOCKED,
			EMPTY,
			EMPTY,
			EMPTY,
			LOCKED
		]);
		data.active = 0;
		data.rewardStep = 0;
		expect(Manager.rewardStates(data)[0].state).toBe(LOCKED);
		expect(Manager.rewardStates(null).every(reward => reward.state === EMPTY)).toBe(true);
	});

	it('writes the decomposition chance as the client does', () => {
		expect(Manager.formatDecomPercent(100000)).toBe('100%');
		expect(Manager.formatDecomPercent(2500)).toBe('2.5%');
		expect(Manager.formatDecomPercent(2550)).toBe('2.55%');
		expect(Manager.formatDecomPercent(25)).toBe('0.025%');
	});

	it('says what an upgrade changed (SetRuneGrade)', () => {
		const { GRADE_UPDATE } = Manager;
		expect(RuneSystemManager.setRuneGrade(17, 0, 1, 0, 0)).toBe(GRADE_UPDATE.NO_INCREASE);
		expect(RuneSystemManager.setRuneGrade(17, 0, 1, 0, 1)).toBe(GRADE_UPDATE.LEVEL_INCREASED);
		expect(RuneSystemManager.setRuneGrade(17, 0, 1, 1, 0)).toBe(GRADE_UPDATE.GRADE_INCREASED);
		expect(RuneSystemManager.setRuneGrade(17, 0, 99, 1, 0)).toBe(GRADE_UPDATE.NOT_FOUND);
	});
});

describe('rune tablet packets', () => {
	it('builds the requests with the client sizes', () => {
		const tag = new PACKET.CZ.RUNE_REQ_TAG_INFO();
		tag.tagId = 22;
		expect(bytesOf(tag)).toEqual([0xcb, 0x0b, 22, 0]);
		const activate = new PACKET.CZ.RUNESET_REQ_ACTIVATE();
		activate.tagId = 17;
		activate.runeId = 1;
		expect(bytesOf(activate)).toEqual([0xd0, 0x0b, 17, 0, 1, 0, 0, 0]);
		const decompose = new PACKET.CZ.RUNE_REQ_DECOMPOSE();
		decompose.itemId = 4097;
		decompose.index = 5;
		decompose.type = 2;
		expect(bytesOf(decompose)).toEqual([0xd8, 0x0b, ...le32(4097), ...le32(5), ...le32(2)]);
		const open = new PACKET.CZ.RUNE_UI_OPEN();
		open.open = 1;
		expect(bytesOf(open)).toEqual([0xe0, 0x0b, 1]);
		const reward = new PACKET.CZ.RUNESET_REQ_REWARD();
		reward.tagId = 17;
		reward.runeId = 1;
		reward.step = 7;
		expect(bytesOf(reward)).toEqual([0x16, 0x0c, 17, 0, 1, 0, 0, 0, 7]);
		expect(PACKET.CZ.RUNESET_REQ_EQUIP.name).toBe('PACKET_CZ_RUNESET_REQ_EQUIP');
	});

	it('reads the lists, taking the count from the length when they disagree', () => {
		const activation = new PACKET.ZC.RUNE_ACTIVATION_LIST(reader([0, ...le16(17), ...le16(5), ...le32(11), ...le32(12)]), 13);
		expect([activation.tagId, activation.ids]).toEqual([17, [11, 12]]);
		const grades = new PACKET.ZC.RUNESET_GRADE_LIST(
			reader([0, ...le16(17), ...le16(1), ...le32(1), ...le16(3), ...le16(2)]),
			13
		);
		expect(grades.sets).toEqual([{ id: 1, grade: 3, gradeLevel: 2 }]);
		const steps = new PACKET.ZC.RUNESET_REWARD_STEPS(reader([0, ...le16(17), ...le16(1), ...le32(1), 4]), 10);
		expect(steps.steps).toEqual([{ id: 1, step: 4 }]);
	});

	it('reads the results', () => {
		const result = new PACKET.ZC.RUNESET_UPGRADE_RESULT(reader([0, ...le16(17), ...le32(1), ...le16(4), ...le16(0)]), 11);
		expect([result.result, result.tagId, result.runeId, result.grade, result.gradeLevel]).toEqual([0, 17, 1, 4, 0]);
		expect(PACKET.ZC.RUNE_ACTIVATE_RESULT.size).toBe(9);
		expect(PACKET.ZC.RUNESET_CURRENT_WITH_GRADE.size).toBe(13);
		const ids = [25001, 25002, 0, 0, 0, 0, 0, 0];
		const counts = [3, 1, 0, 0, 0, 0, 0, 0];
		const decom = new PACKET.ZC.RUNE_DECOMPOSE_RESULT(
			reader([...ids.flatMap(le32), ...counts.flatMap(le16), 0]),
			49
		);
		expect([decom.itemIds, decom.counts, decom.result]).toEqual([ids, counts, 0]);
		const reward = new PACKET.ZC.RUNESET_REWARD_RESULT(reader([0, ...le16(17), ...le32(1), 2]), 8);
		expect([reward.result, reward.step]).toEqual([0, 2]);
		expect(PacketRegister[0xbcc]).toBe(PACKET.ZC.RUNE_ACTIVATION_LIST);
		expect(PacketRegister[0xbdf]).toBe(PACKET.ZC.RUNE_UI_TOGGLE);
		expect(PacketRegister[0xc17]).toBe(PACKET.ZC.RUNESET_REWARD_RESULT);
	});
});

describe('rune tablet requests and handlers', () => {
	it('asks for a tag until the server has answered it (SendRequest)', () => {
		expect(Request.sendRequest(Request.REQUEST.TAG_INFO, null, -1)).toBe(1);
		expect(sendPacket.mock.calls[0][0].tagId).toBe(22);
		RuneSystemManager.getTag(22).locked = true;
		expect(Request.sendRequest(Request.REQUEST.TAG_INFO, null, -1)).toBe(0);
		expect(Request.sendRequest(Request.REQUEST.TAG_INFO, null, 99)).toBe(4);
	});

	it('activates only with the items, then waits for the answer', () => {
		const rune = RuneSystemManager.findRune(17, 1, 11);
		expect(Request.sendRequest(Request.REQUEST.RUNE_ACTIVATE, rune)).toBe(0);
		inventory.push({ ITID: 1001, count: 2, index: 2 }, { ITID: 1002, count: 1, index: 3 });
		expect(Request.sendRequest(Request.REQUEST.RUNE_ACTIVATE, rune)).toBe(1);
		expect(sendPacket.mock.calls[0][0]).toBeInstanceOf(PACKET.CZ.RUNE_REQ_ACTIVATE);
		expect(RuneSystemManager.requestPending).toBe(true);
		expect(Request.sendRequest(Request.REQUEST.RUNE_ACTIVATE, rune)).toBe(0);
	});

	it('marks the runes and sets of a tag, which is then known', async () => {
		await Engine.onActivationList({ tagId: 17, ids: [11] });
		expect(RuneSystemManager.findRune(17, 1, 11).active).toBe(1);
		expect(RuneSystemManager.getTag(17).activeCount[1]).toBe(1);
		await Engine.onGradeList({ tagId: 17, sets: [{ id: 1, grade: 2, gradeLevel: 1 }] });
		const set = RuneSystemManager.getRuneSet(17, 1);
		expect([set.active, set.grade, set.gradeLevel]).toEqual([1, 2, 1]);
		expect(RuneSystemManager.getTag(17).locked).toBe(true);
		expect(windowMock.refresh).toHaveBeenCalled();
	});

	it('says why an upgrade failed, in the chat and a box', async () => {
		RuneSystemManager.requestPending = true;
		await Engine.onRuneSetResult({ result: 1, tagId: 17, runeId: 1, grade: 1, gradeLevel: 0 });
		expect(addText.mock.calls[0][0]).toBe('already');
		expect(showMessageBox.mock.calls[0][0]).toBe('already');
		expect(RuneSystemManager.requestPending).toBe(false);
		expect(RuneSystemManager.getRuneSet(17, 1).active).toBe(0);
		addText.mockClear();
		showMessageBox.mockClear();
		// TABLE_NOT_EXIST: the chat says the data isn't loaded
		Engine.handleResult(10);
		expect(addText.mock.calls[0][0]).toBe('not loaded');
		expect(showMessageBox.mock.calls[0][0]).toBe('no table');
	});

	it('equips the set the server names, and asks for its tag', async () => {
		await Engine.onCurrentWithGrade({ result: 0, tagId: 17, runeId: 1, grade: 3, gradeLevel: 2 });
		expect(RuneSystemManager.curRuneSet).toBe(RuneSystemManager.getRuneSet(17, 1));
		expect(RuneSystemManager.getRuneSet(17, 1).grade).toBe(3);
		expect(RuneSystemManager.curSlotCount).toBe(2);
		expect(sendPacket.mock.calls[0][0].tagId).toBe(17);
		await Engine.onEquipResult({ result: 0, tagId: 17, runeId: 0 });
		expect(RuneSystemManager.curRuneSet).toBe(null);
	});

	it('shows what a decomposition gave, or why it failed', () => {
		RuneSystemManager.requestPending = true;
		Engine.onDecomposeResult({ itemIds: [25001], counts: [3], result: 0 });
		expect(resultMock.open).toHaveBeenCalledWith([25001], [3]);
		expect(RuneSystemManager.requestPending).toBe(false);
		Engine.onDecomposeResult({ itemIds: [], counts: [], result: 1 });
		expect(addText.mock.calls[0][0]).toBe('decom failed');
		expect(showMessageBox).not.toHaveBeenCalled();
		Engine.onDecomposeResult({ itemIds: [], counts: [], result: 4 });
		expect(showMessageBox.mock.calls[0][0]).toBe('too heavy');
	});

	it("plays the client's flashes over the tablet", async () => {
		Engine.onDecomposeResult({ itemIds: [25001], counts: [3], result: 0 });
		expect(effects.playDecomposeEffect).toHaveBeenCalledTimes(1);
		Engine.onDecomposeResult({ itemIds: [], counts: [], result: 1 });
		expect(effects.playDecomposeEffect).toHaveBeenCalledTimes(1);

		await Engine.onRuneActivateResult({ result: 0, tagId: 17, runeId: 11, grade: 0, gradeLevel: 0 });
		expect(effects.playGradeEffect).toHaveBeenLastCalledWith(0, 1);
		await Engine.onRuneSetResult({ result: 0, tagId: 17, runeId: 1, grade: 2, gradeLevel: 0 });
		expect(effects.playGradeEffect).toHaveBeenLastCalledWith(2, 0);
		await Engine.onRuneSetResult({ result: 0, tagId: 17, runeId: 1, grade: 2, gradeLevel: 1 });
		expect(effects.playGradeEffect).toHaveBeenLastCalledWith(1, 0);
		effects.playGradeEffect.mockClear();
		await Engine.onRuneSetResult({ result: 1, tagId: 17, runeId: 1, grade: 3, gradeLevel: 0 });
		expect(effects.playGradeEffect).not.toHaveBeenCalled();

		await Engine.onRewardResult({ result: 0, tagId: 17, runeId: 1, step: 3 });
		expect(effects.playRewardEffect).toHaveBeenCalledWith(3);
	});

	it('gives the equipment attributes window the equipped set', async () => {
		await Engine.onCurrentWithGrade({ result: 0, tagId: 17, runeId: 1, grade: 3, gradeLevel: 2 });
		expect(equipmentProperties.setRuneSet).toHaveBeenLastCalledWith(1, 2, 3, false);
		await Engine.onEquipResult({ result: 0, tagId: 17, runeId: 0 });
		expect(equipmentProperties.setRuneSet).toHaveBeenLastCalledWith(0, 0, 0, false);
	});

	it('gives it the grade the tag brings, without running the script again', async () => {
		// the short packet: no grade, no slot count, before the tag is known
		await Engine.onEquipResult({ result: 0, tagId: 17, runeId: 1 });
		expect(equipmentProperties.setRuneSet).toHaveBeenLastCalledWith(1, 0, 0, false);
		await Engine.onGradeList({ tagId: 17, sets: [{ id: 1, grade: 3, gradeLevel: 0 }] });
		expect(equipmentProperties.setRuneSet).toHaveBeenLastCalledWith(1, 0, 3, false);
		equipmentProperties.setRuneSet.mockClear();
		await Engine.onGradeList({ tagId: 18, sets: [] });
		expect(equipmentProperties.setRuneSet).not.toHaveBeenCalled();
	});

	it('opens and closes the window as the server says', () => {
		Engine.onToggle({ open: 1 });
		expect(windowMock.open).toHaveBeenCalled();
		Engine.onToggle({ open: 0 });
		expect(windowMock.close).toHaveBeenCalled();
		windowMock.__active = false;
		Engine.onOpenRequest({ open: 1 });
		expect(sendPacket.mock.calls[0][0]).toBeInstanceOf(PACKET.CZ.RUNE_UI_OPEN);
		expect(sendPacket.mock.calls[0][0].open).toBe(0);
		windowMock.__active = true;
	});

	it('records a claimed reward, or says why not in yellow', async () => {
		await Engine.onRewardSteps({ tagId: 17, steps: [{ id: 1, step: 2 }] });
		expect(RuneSystemManager.getRuneSet(17, 1).rewardStep).toBe(2);
		await Engine.onRewardResult({ result: 0, tagId: 17, runeId: 1, step: 3 });
		expect(RuneSystemManager.getRuneSet(17, 1).rewardStep).toBe(3);
		await Engine.onRewardResult({ result: 3, tagId: 17, runeId: 1, step: 0 });
		expect(addText.mock.calls[0][0]).toBe('inventory full');
		expect(addText.mock.calls[0][3]).toBe('#FFFF64');
	});

	it('hooks the packets, the rewards too on a 2024-10-16 client', () => {
		hookPacket.mockClear();
		Engine.default();
		const hooked = hookPacket.mock.calls.map(call => call[0]);
		expect(hooked).toContain(PACKET.ZC.RUNE_UI_TOGGLE);
		expect(hooked).toContain(PACKET.ZC.RUNESET_REWARD_STEPS);
		expect(Engine.isSupported()).toBe(true);
	});

	it('hooks every packet on any first server, and checks the version of the current one', () => {
		const previous = packetVer.value;
		packetVer.value = 20220101;
		hookPacket.mockClear();
		Engine.default();
		const handlers = new Map(hookPacket.mock.calls);
		expect(handlers.has(PACKET.ZC.RUNE_UI_TOGGLE)).toBe(true);
		expect(handlers.has(PACKET.ZC.RUNESET_REWARD_RESULT)).toBe(true);
		// still the old server: ignored
		handlers.get(PACKET.ZC.RUNE_UI_TOGGLE)({ open: 1 });
		expect(windowMock.open).not.toHaveBeenCalled();
		// a 2026 server after it: handled
		packetVer.value = 20260219;
		handlers.get(PACKET.ZC.RUNE_UI_TOGGLE)({ open: 1 });
		expect(windowMock.open).toHaveBeenCalled();
		// runes but not rewards: reward replies ignored
		packetVer.value = 20240101;
		handlers.get(PACKET.ZC.RUNESET_REWARD_RESULT)({ result: 3, tagId: 17, runeId: 1, step: 0 });
		expect(addText).not.toHaveBeenCalled();
		packetVer.value = previous;
	});
});

describe('rune tablet lists', () => {
	it('scrolls and sizes its thumb as UIScrollBar does', () => {
		const list = List.createList(0, 158, 283, 345, 68);
		List.setRange(list, 3, 5, 8);
		expect(List.thumbLength(list)).toBe(Math.trunc(((345 - 12) * 5) / 8));
		expect(List.scrollBy(list, 5)).toBe(true);
		expect(list.position).toBe(3);
		expect(List.thumbOffset(list)).toBe(List.travel(list));
		expect(List.part(list, 280, 2)).toBe(List.PART.UP);
		expect(List.part(list, 280, 344)).toBe(List.PART.DOWN);
		expect(List.part(list, 280, 20)).toBe(List.PART.PAGE_UP);
		// rows: the first pixel line is not a row, nor the scroll bar
		expect(List.rowAt(list, 100, 0)).toBe(-1);
		expect(List.rowAt(list, 100, 69)).toBe(4);
		expect(List.rowAt(list, 277, 69)).toBe(-1);
		List.setRange(list, 0, 5, 3);
		expect(list.position).toBe(0);
	});
});

describe('rune tablet disassembly room and bitmaps', () => {
	it('leaves room for eight items as the client counts it (exactly eight free is refused)', () => {
		const light = { weight: 10, max_weight: 100 };
		// 91 in the inventory with the equipped arrows, none other equipped: nine free
		expect(RuneSystemManager.decomHasRoom(light, 91, 0, 100)).toBe(true);
		expect(RuneSystemManager.decomHasRoom(light, 92, 0, 100)).toBe(false);
		expect(RuneSystemManager.decomHasRoom(light, 80, 11, 100)).toBe(true);
		expect(RuneSystemManager.decomHasRoom(light, 80, 12, 100)).toBe(false);
		expect(RuneSystemManager.decomHasRoom({ weight: 71, max_weight: 100 }, 0, 0, 100)).toBe(false);
	});

	it('loads the bitmaps again after another client data, and an old load fills nothing', async () => {
		const Draw = await import('UI/Components/RuneSystem/RuneSystemDraw.js');
		const loads = [];
		const spy = vi.spyOn(Client, 'loadFile').mockImplementation((file, onload, onerror) => {
			loads.push({ file, onload, onerror });
		});
		const raf = globalThis.requestAnimationFrame;
		globalThis.requestAnimationFrame = () => 0;
		try {
			RuneSystemManager.reset();
			expect(Draw.image('runesystem/btn_test.bmp')).toBe(null);
			expect(Draw.image('runesystem/btn_test.bmp')).toBe(null);
			expect(loads.length).toBe(1);
			loads[0].onerror();
			expect(Draw.isMissing('runesystem/btn_test.bmp')).toBe(true);

			RuneSystemManager.reset();
			expect(Draw.isMissing('runesystem/btn_test.bmp')).toBe(false);
			Draw.image('runesystem/btn_test.bmp');
			expect(loads.length).toBe(2);
		} finally {
			globalThis.requestAnimationFrame = raf;
			spy.mockRestore();
		}
	});
});
