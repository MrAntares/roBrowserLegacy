/**
 * DB/RuneSystem/RuneSystemManager.js
 *
 * The rune tablet's tables and state (the client's CRuneSystemMgr): the
 * System\Rune files run in a Lua state of their own with the client's Add*
 * functions registered, then main_rune() and main_runeset_reward(). Tags
 * (episodes) hold runes and rune sets; the server tells which are active,
 * their upgrade grade and the collection rewards claimed.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { getSystemFileCandidates } from 'DB/Loaders/LuaAliases.js';

/** CRuneSystemMgr::LoadScripts, in its order */
export const RUNE_FILES = [
	'runeSystem_table',
	'itemDecom',
	'runesystemid',
	'rune_info',
	'rune_desc',
	'runeset_info',
	'runeset_desc',
	'runesystem_f'
];

/** The collection rewards (clients from 2024-10-16): the tablet works without them */
export const REWARD_FILE = 'runeset_reward';

/** LoadDefaultTag reads GetDefultTag() from this one */
export const INFO_FILE = 'runesystemInfo';

/** RuneData::m_kind, and the index of CTagData::m_runes */
export const RUNE_TYPE = Object.freeze({ SET: 0, RUNE: 1 });

/** RuneGradeUpdateResult */
export const GRADE_UPDATE = Object.freeze({
	NOT_FOUND: -1,
	NO_INCREASE: 0,
	LEVEL_INCREASED: 1,
	GRADE_INCREASED: 2
});

/** Grades kept per set (m_gradeList[15]) */
export const MAX_GRADE = 15;

/**
 * wasmoon gives Lua strings as bytes in the client's codepage
 *
 * @param {*} value
 * @return {string}
 */
function luaString(value) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value);
}

/**
 * Text players read (tag and rune names, set effects): bytes in the language's
 * codepage (DB.userCharpage), not the archive's, which stays for file names
 *
 * @param {*} value
 * @return {string}
 */
function luaText(value) {
	if (value === undefined || value === null) {
		return '';
	}
	if (typeof value === 'string') {
		return value;
	}
	return TextEncoding.decode(value, RuneSystemManager.getDisplayCharset() || null);
}

/** static_cast<int>(lua_tonumber) */
function luaInt(value) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.trunc(number) : 0;
}

/**
 * RuneData: a rune (kind 1) or, with the RuneSetData members, a set (kind 0)
 *
 * @param {number} type - RUNE_TYPE
 * @param {number} tagId
 * @param {number} id
 * @param {string} resName
 * @param {number} activeType - the item list activation costs
 * @return {object}
 */
export function createRune(type, tagId, id, resName, activeType) {
	const rune = {
		kind: type,
		active: 0,
		id,
		name: 'NoName',
		resName,
		tagId,
		activeType
	};
	if (type === RUNE_TYPE.SET) {
		Object.assign(rune, {
			slots: [],
			descriptions: [[], [], [], [], [], []],
			gradeList: new Array(MAX_GRADE).fill(0),
			grade: 0,
			gradeLevel: 0,
			gradeType: 0,
			gradeFailType: 0,
			rewardStep: 0,
			// RuneSetReward: values[0] says the set has rewards, 1..7 the items
			reward: new Array(8).fill(0)
		});
	}
	return rune;
}

/** RuneData::IsSame */
export function isSameRune(a, b) {
	return !!a && !!b && a.id === b.id && a.tagId === b.tagId;
}

/** RuneSetData::CountSlots */
export function countSlots(set) {
	return set.slots.filter(Boolean).length;
}

/** RuneSetData::CountActiveSlots */
export function countActiveSlots(set) {
	return set.slots.reduce((count, rune) => count + (rune && rune.active ? 1 : 0), 0);
}

/** RuneSetData::GetGradeValue: the item list of the next upgrade */
export function getSetGradeList(set) {
	return set.grade < MAX_GRADE ? set.gradeList[set.grade] : 0;
}

/**
 * RuneSetData::FindLastReward: the last slot below count with a reward
 * (slot 0 never counts, as in the client)
 *
 * @param {object} set
 * @param {number} count
 * @return {number} -1 for none
 */
export function findLastReward(set, count) {
	if (count > 7) {
		return -1;
	}
	for (let step = count - 1; step > 0; --step) {
		if (set.reward[step]) {
			return step;
		}
	}
	return -1;
}

/**
 * RuneSetData::IsRewardStep: whether the reward at this step (0..6) is the next to claim
 *
 * @param {object} set
 * @param {number} step
 * @return {boolean}
 */
export function isRewardStep(set, step) {
	if (step === 0) {
		return set.rewardStep === 0;
	}
	return set.rewardStep === findLastReward(set, step + 1);
}

/** UIRuneSetReWard m_state */
export const REWARD_STATE = Object.freeze({
	EMPTY: 0,
	LOCKED: 1,
	CLAIMABLE: 2,
	CLAIMED: 3
});

/**
 * UIRuneSet_Info::UpdateRewards: each of the seven reward buttons' item and state
 *
 * @param {?object} set
 * @return {Array<{itemId: number, state: number}>}
 */
export function rewardStates(set) {
	const states = [];
	for (let i = 0; i < 7; i++) {
		states.push({ itemId: 0, state: REWARD_STATE.EMPTY });
	}
	if (!set || !set.reward[0]) {
		return states;
	}
	const active = countActiveSlots(set);
	for (let index = 0; index < 7; ++index) {
		const itemId = set.reward[index + 1];
		if (!itemId) {
			continue;
		}
		let state;
		if (index < set.rewardStep) {
			state = REWARD_STATE.CLAIMED;
		} else if (index === 0) {
			state = set.active ? REWARD_STATE.CLAIMABLE : REWARD_STATE.LOCKED;
		} else if (index !== 6 && active <= index) {
			state = REWARD_STATE.LOCKED;
		} else if (findLastReward(set, index + 1) > set.rewardStep) {
			state = REWARD_STATE.LOCKED;
		} else {
			state = REWARD_STATE.CLAIMABLE;
		}
		states[index] = { itemId, state };
	}
	return states;
}

/**
 * The decomposition chance as UIRune_Decom::Paint writes it: per 100000,
 * with up to three decimals ("100%", "2.5%", "0.025%")
 *
 * @param {number} percent
 * @return {string}
 */
export function formatDecomPercent(percent) {
	const fraction = percent % 1000;
	const whole = Math.trunc(Math.fround(percent) * Math.fround(0.001));
	if (fraction <= 0) {
		return whole + '%';
	}
	let decimals = 3;
	if (fraction % 10 === 0) {
		decimals = percent % 100 === 0 ? 1 : 2;
	}
	const value = Math.fround(fraction) * Math.fround(0.001) + whole;
	return value.toFixed(decimals) + '%';
}

function newState() {
	return {
		tags: [],
		gradeTypes: new Map(),
		gradeFailTypes: new Map(),
		itemLists: new Map(),
		decomItems: [],
		decomTypes: new Map(),
		itemDecoms: new Map()
	};
}

const RuneSystemManager = {
	tables: newState(),
	loaded: false,
	_loading: null,
	selectTag: 0,
	curRuneSet: null,
	curSlotCount: 0,
	requestPending: false,
	ownedDecomItems: [],

	/**
	 * LookupClientItem(itemId).quantity, set by the map engine
	 *
	 * @param {number} itemId
	 * @return {number}
	 */
	countItem: () => 0,

	/**
	 * The inventory's stacks (GetInventoryItemAt), set by the map engine
	 *
	 * @return {Array<{itemId: number, index: number, count: number}>}
	 */
	inventoryStacks: () => [],

	/**
	 * The language's codepage for display text, set by DBServices (getUserCharpage)
	 *
	 * @return {?string}
	 */
	getDisplayCharset: () => null
};

/** AddRune */
RuneSystemManager.addRune = function addRune(tagId, type, id, resName, activeType) {
	const tag = this.getTag(tagId);
	if (tag) {
		tag.runes[type].push(createRune(type, tagId, id, resName, activeType));
	}
};

/** InsertTag */
RuneSystemManager.insertTag = function insertTag(tagId, name) {
	this.tables.tags.push({ id: tagId, name, locked: false, activeCount: [0, 0], runes: [[], []] });
};

function insertGrade(map, gradeId, index, value) {
	if (!map.has(gradeId)) {
		map.set(gradeId, new Array(MAX_GRADE).fill(0));
	}
	if (index < MAX_GRADE && index >= 0) {
		map.get(gradeId)[index] = value;
	}
}

/**
 * The Lua functions LoadScripts registers (AddTag, AddRune...), each
 * answering (true, "good") as the client's do
 *
 * @return {object}
 */
RuneSystemManager.luaFunctions = function luaFunctions() {
	const ok = () => [true, 'good'];
	const tables = this.tables;
	return {
		Add_Decom_ItemNum: itemId => {
			tables.decomItems.push(luaInt(itemId));
			return ok();
		},
		AdditemDecomType: (type, _subType, itemId, minCount, maxCount, percent) => {
			const key = luaInt(type);
			if (!tables.decomTypes.has(key)) {
				tables.decomTypes.set(key, []);
			}
			tables.decomTypes.get(key).push({
				itemId: luaInt(itemId),
				minCount: luaInt(minCount),
				maxCount: luaInt(maxCount),
				percent: luaInt(percent)
			});
			return ok();
		},
		AdditemDecom: (itemId, first, second) => {
			tables.itemDecoms.set(luaInt(itemId), { first: luaInt(first), second: luaInt(second) });
			return ok();
		},
		AddGradeType_Fail: (gradeId, index, value) => {
			insertGrade(tables.gradeFailTypes, luaInt(gradeId), luaInt(index) - 1, luaInt(value));
			return ok();
		},
		AddGradeType: (gradeId, index, value) => {
			insertGrade(tables.gradeTypes, luaInt(gradeId), luaInt(index) - 1, luaInt(value));
			return ok();
		},
		AddItemListTable_Type: (listId, _index, itemId, count) => {
			const key = luaInt(listId);
			if (!tables.itemLists.has(key)) {
				tables.itemLists.set(key, []);
			}
			tables.itemLists.get(key).push([luaInt(itemId), luaInt(count)]);
			return ok();
		},
		AddTag: (tagId, name) => {
			this.insertTag(luaInt(tagId), luaText(name));
			return ok();
		},
		SetRuneSysteminfo: tagId => {
			this.setSelectTag(luaInt(tagId));
			return ok();
		},
		AddRune: (tagId, type, id, resName, activeType) => {
			this.addRune(luaInt(tagId), luaInt(type) - 1, luaInt(id), luaString(resName), luaInt(activeType));
			return ok();
		},
		SetRune_UpGradeTable: (tagId, id, gradeType, gradeFailType) => {
			const set = this.getRuneSet(luaInt(tagId), luaInt(id));
			if (set) {
				set.gradeType = luaInt(gradeType);
				set.gradeFailType = luaInt(gradeFailType);
			}
			return ok();
		},
		AddRune_SlotCollectionList: (tagId, id, runeId) => {
			const set = this.getRuneSet(luaInt(tagId), luaInt(id));
			if (set) {
				// a slot without a rune (id 0) stays empty
				set.slots.push(this.findRune(luaInt(tagId), RUNE_TYPE.RUNE, luaInt(runeId)));
			}
			return ok();
		},
		AddRune_GradeList: (tagId, id, grade, listId) => {
			const set = this.getRuneSet(luaInt(tagId), luaInt(id));
			const index = luaInt(grade) - 1;
			if (set && index < MAX_GRADE && index >= 0) {
				set.gradeList[index] = luaInt(listId);
			}
			return ok();
		},
		SetRune_DisplayName: (tagId, type, id, name) => {
			const rune = this.findRune(luaInt(tagId), luaInt(type) - 1, luaInt(id));
			if (rune) {
				rune.name = luaText(name);
			}
			return ok();
		},
		AddRune_Description: (tagId, id, index, text) => {
			const set = this.getRuneSet(luaInt(tagId), luaInt(id));
			const line = luaInt(index) - 1;
			if (set && line >= 0 && line <= 5) {
				set.descriptions[line].push(luaText(text));
			}
			return ok();
		},
		// AddRuneSetReward(tag, set, item1..item7): nine arguments, which wasmoon
		// can't pass to JS, so a Lua wrapper hands them over as one string
		__AddRuneSetReward: packed => {
			const values = luaString(packed).split(',').map(luaInt);
			const set = this.getRuneSet(values[0], values[1]);
			if (!set) {
				return [false, 'ErrData'];
			}
			set.reward[0] = 1;
			for (let i = 0; i < 7; i++) {
				set.reward[i + 1] = values[i + 2] || 0;
			}
			return ok();
		}
	};
};

function loadFile(path) {
	return new Promise(resolve =>
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		)
	);
}

/** The first of the file's names (SystemEN copies first with the English project) that loads */
async function loadRuneFile(name) {
	const english = Boolean(Configs.get('usingEnglishProject', false));
	const candidates = getSystemFileCandidates('System/Rune/' + name + '.lub', english);
	for (const path of candidates) {
		const file = await loadFile(path);
		if (file) {
			return file;
		}
	}
	return null;
}

async function createVm() {
	const wasmUrl = (await import('Vendors/liblua5.1.wasm?url')).default;
	const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
	return CLua.Lua.create({ customWasmUri: wasmUrl });
}

/**
 * CRuneSystemMgr::LoadScripts, once per client data
 *
 * @param {{vm?: object}} [options] - the Lua state, for tests
 * @return {Promise<boolean>} whether the client has the rune tablet tables
 */
RuneSystemManager.load = function load({ vm = null } = {}) {
	if (!this._loading) {
		this._loading = this._run(vm).then(
			ok => (this.loaded = ok),
			error => {
				console.error('[RuneSystem] load error', error);
				return (this.loaded = false);
			}
		);
	}
	return this._loading;
};

RuneSystemManager._run = async function run(vm) {
	const files = await Promise.all(RUNE_FILES.map(loadRuneFile));
	if (files.some(file => !file)) {
		return false;
	}
	const reward = await loadRuneFile(REWARD_FILE);
	const info = await loadRuneFile(INFO_FILE);
	vm = vm || (await createVm());
	this.tables = newState();
	const functions = this.luaFunctions();
	for (const name in functions) {
		vm.global.set(name, functions[name]);
	}
	await vm.doString(`
		function AddRuneSetReward(...)
			local n, t = select('#', ...), {}
			for i = 1, n do t[i] = tostring((select(i, ...))) end
			return __AddRuneSetReward(table.concat(t, ','))
		end
	`);
	const mounted = [];
	try {
		for (let i = 0; i < files.length; i++) {
			const path = 'rune_' + RUNE_FILES[i] + '.lub';
			vm.mountFile(path, files[i]);
			mounted.push(path);
			await vm.doFile(path);
		}
		if (reward) {
			const path = 'rune_' + REWARD_FILE + '.lub';
			vm.mountFile(path, reward);
			mounted.push(path);
			await vm.doFile(path);
		}
		const main = luaString(
			await vm.doString('local ok, msg = main_rune() return tostring(ok) .. ":" .. tostring(msg)')
		);
		if (!/^true/.test(main)) {
			console.error('[RuneSystem] main_rune', main);
		}
		if (reward) {
			const result = luaString(
				await vm.doString(
					'if not main_runeset_reward then return "true:none" end ' +
						'local ok, msg = main_runeset_reward() return tostring(ok) .. ":" .. tostring(msg)'
				)
			);
			if (!/^true/.test(result)) {
				console.error('[RuneSystem] main_runeset_reward', result);
			}
		}
		this.tables.tags.sort((a, b) => a.id - b.id);
		// LoadDefaultTag: runesystemInfo dofile()s runesystemid, already loaded here
		let defaultTag = 0;
		if (info) {
			const path = 'rune_' + INFO_FILE + '.lub';
			vm.mountFile(path, info);
			mounted.push(path);
			await vm.doString('dofile = function() end');
			await vm.doFile(path);
			defaultTag = luaInt(await vm.doString('return GetDefultTag and GetDefultTag() or 0'));
		}
		this.defaultTag = defaultTag;
		this.loadDefaultTag();
	} finally {
		mounted.forEach(path => vm.unmountFile(path));
	}
	return this.tables.tags.length > 0;
};

/**
 * Another server's client data
 */
RuneSystemManager.reset = function reset() {
	// other client data: what was read from the last archive (the tablet's bitmaps too) is stale
	this.generation = (this.generation || 0) + 1;
	this.tables = newState();
	this.loaded = false;
	this._loading = null;
	this.defaultTag = 0;
	this.selectTag = 0;
	this.curRuneSet = null;
	this.curSlotCount = 0;
	this.requestPending = false;
	this.ownedDecomItems = [];
};

/**
 * The client's check before a disassembly: weight up to 70%, and the inventory (the equipped
 * arrows are in it) with every equipped item but the arrows (CountDistinctEquippedItems and
 * CountDistinctCostumeItems, as the inventory window's count) leaving room for eight more. The
 * client compares with >=: exactly eight free slots is refused too.
 *
 * @param {object} entity - weight, max_weight
 * @param {number} inventoryCount
 * @param {number} equippedCount - equipped items, the arrows not counted
 * @param {number} limit - inventory slots
 * @return {boolean}
 */
RuneSystemManager.decomHasRoom = function decomHasRoom(entity, inventoryCount, equippedCount, limit) {
	if (entity.weight > entity.max_weight * 0.7) {
		return false;
	}
	return inventoryCount + equippedCount + 8 < limit;
};

/** LoadDefaultTag: GetDefultTag() if it names a tag, else the first */
RuneSystemManager.loadDefaultTag = function loadDefaultTag() {
	const tags = this.tables.tags;
	if (!tags.length) {
		return;
	}
	this.selectTag = this.getTag(this.defaultTag) ? this.defaultTag : tags[0].id;
};

/**
 * CRuneSystemMgr::Reset, on each connection to a map server: nothing known
 * of the character, every tag to be asked again
 */
RuneSystemManager.resetState = function resetState() {
	this.loadDefaultTag();
	this.tables.tags.forEach(tag => {
		tag.locked = false;
		tag.activeCount = [0, 0];
		tag.runes.forEach((list, type) =>
			list.forEach(rune => {
				rune.active = 0;
				if (type === RUNE_TYPE.SET) {
					rune.grade = 0;
					rune.gradeLevel = 0;
					rune.rewardStep = 0;
				}
			})
		);
	});
	this.curRuneSet = null;
	this.curSlotCount = 0;
	this.requestPending = false;
};

/** GetTag: -1 is the selected tag */
RuneSystemManager.getTag = function getTag(tagId) {
	if (tagId === -1) {
		tagId = this.selectTag;
	}
	if (tagId > 0) {
		return this.tables.tags.find(tag => tag.id === tagId) || null;
	}
	return null;
};

RuneSystemManager.getTagByIndex = function getTagByIndex(index) {
	return this.tables.tags[index] || null;
};

RuneSystemManager.getTagCount = function getTagCount() {
	return this.tables.tags.length;
};

/** SetSelectTag: an unknown tag selects the first */
RuneSystemManager.setSelectTag = function setSelectTag(tagId) {
	const tags = this.tables.tags;
	if (!tags.length) {
		return;
	}
	this.selectTag = this.getTag(tagId) ? tagId : tags[0].id;
};

/**
 * FindRune
 *
 * @param {number} tagId - -1 for the selected one
 * @param {number} type - RUNE_TYPE
 * @param {number} id
 * @return {?object} the rune, with its index in the tag as .index of the result's second form
 */
RuneSystemManager.findRune = function findRune(tagId, type, id) {
	const tag = this.getTag(tagId);
	if (!tag || (type !== 0 && type !== 1)) {
		return null;
	}
	return tag.runes[type].find(rune => rune.id === id) || null;
};

/** FindRune with its index (the client's out parameter) */
RuneSystemManager.findRuneIndex = function findRuneIndex(tagId, type, id) {
	const tag = this.getTag(tagId);
	if (!tag || (type !== 0 && type !== 1)) {
		return -1;
	}
	return tag.runes[type].findIndex(rune => rune.id === id);
};

RuneSystemManager.getRuneSet = function getRuneSet(tagId, id) {
	return this.findRune(tagId, RUNE_TYPE.SET, id);
};

/** GetCurrentRune: the selected tag's rune or set at this index */
RuneSystemManager.getCurrentRune = function getCurrentRune(type, index) {
	const tag = this.getTag(-1);
	if (!tag || index < 0) {
		return null;
	}
	return tag.runes[type][index] || null;
};

/** CTagData::GetRuneCount */
RuneSystemManager.getRuneCount = function getRuneCount(type) {
	const tag = this.getTag(-1);
	return tag ? tag.runes[type].length : 0;
};

/** CTagData::UpdateActiveCount */
RuneSystemManager.updateActiveCount = function updateActiveCount(tag, type) {
	tag.activeCount[type] = tag.runes[type].reduce((count, rune) => count + (rune.active ? 1 : 0), 0);
};

/** GetItemListEntry: [itemId, count], [0, 0] past the list */
RuneSystemManager.getItemListEntry = function getItemListEntry(listId, index) {
	const list = this.tables.itemLists.get(listId);
	return (list && list[index]) || [0, 0];
};

RuneSystemManager.getItemListCount = function getItemListCount(listId) {
	const list = this.tables.itemLists.get(listId);
	return list ? list.length : 0;
};

/** HasRequiredItems: every item of the list in the inventory, enough of each */
RuneSystemManager.hasRequiredItems = function hasRequiredItems(listId) {
	const list = this.tables.itemLists.get(listId);
	if (!list) {
		return false;
	}
	return list.every(([itemId, count]) => count <= this.countItem(itemId));
};

/** GetGradeFailValue: what a failed upgrade adds to the chance, per 100000 */
RuneSystemManager.getGradeFailValue = function getGradeFailValue(set) {
	if (set) {
		const list = this.tables.gradeFailTypes.get(set.gradeFailType);
		if (list && list.length > set.grade) {
			return list[set.grade];
		}
	}
	return 0;
};

/** GetGradeValue: the upgrade chance, per 100000 */
RuneSystemManager.getGradeValue = function getGradeValue(set) {
	if (set) {
		const list = this.tables.gradeTypes.get(set.gradeType);
		if (list && list.length > set.grade) {
			return set.gradeLevel * this.getGradeFailValue(set) + list[set.grade];
		}
	}
	return 0;
};

/** GetDecomItem: how many of an item each decomposition mode takes (1, 30) */
RuneSystemManager.getDecomItem = function getDecomItem(index) {
	return this.tables.decomItems[index] || 0;
};

/** GetDecomList: what a mode (0, 1) of an item gives */
RuneSystemManager.getDecomList = function getDecomList(itemId, which) {
	const types = this.tables.itemDecoms.get(itemId);
	if (!types) {
		return null;
	}
	return this.tables.decomTypes.get(which === 0 ? types.first : types.second) || null;
};

/** UpdateOwnedDecomItems: the inventory's stacks that can be decomposed, one row per stack */
RuneSystemManager.updateOwnedDecomItems = function updateOwnedDecomItems() {
	this.ownedDecomItems = this.inventoryStacks().filter(stack => this.tables.itemDecoms.has(stack.itemId));
	return this.ownedDecomItems.length;
};

/** The row's item id, 0 past the end */
RuneSystemManager.getOwnedDecomItem = function getOwnedDecomItem(index) {
	const stack = this.ownedDecomItems[index];
	return stack ? stack.itemId : 0;
};

/** The row's stack { itemId, index, count }: its inventory index is what the request names */
RuneSystemManager.getOwnedDecomStack = function getOwnedDecomStack(index) {
	return this.ownedDecomItems[index] || null;
};

/**
 * SetRuneGrade: a rune or set the server says is active, with a set's grade
 *
 * @return {number} GRADE_UPDATE
 */
RuneSystemManager.setRuneGrade = function setRuneGrade(tagId, type, id, grade, gradeLevel) {
	const rune = this.findRune(tagId, type, id);
	if (!rune) {
		return GRADE_UPDATE.NOT_FOUND;
	}
	rune.active = 1;
	if (type === RUNE_TYPE.SET) {
		const oldGrade = rune.grade;
		const oldLevel = rune.gradeLevel;
		rune.grade = grade;
		rune.gradeLevel = gradeLevel;
		if (oldGrade < grade) {
			return GRADE_UPDATE.GRADE_INCREASED;
		}
		if (oldLevel < gradeLevel) {
			return GRADE_UPDATE.LEVEL_INCREASED;
		}
	}
	return GRADE_UPDATE.NO_INCREASE;
};

/** SetRewardStep */
RuneSystemManager.setRewardStep = function setRewardStep(tagId, id, step) {
	const set = this.getRuneSet(tagId, id);
	if (!set) {
		return false;
	}
	set.rewardStep = step;
	return true;
};

/**
 * SetCurRuneSet: the equipped set (id 0: none); grade and slot count -1 keep theirs
 */
RuneSystemManager.setCurRuneSet = function setCurRuneSet(tagId, id, grade = -1, slotCount = -1) {
	if (!id) {
		this.curRuneSet = null;
		return;
	}
	const set = this.getRuneSet(tagId, id);
	this.curRuneSet = set;
	if (set) {
		this.curSlotCount = countActiveSlots(set);
		if (grade !== -1) {
			set.grade = grade;
		}
		if (slotCount !== -1) {
			this.curSlotCount = slotCount;
		}
	}
};

export default RuneSystemManager;
