/**
 * DB/AdventureGuide/AdventureGuideManager.js
 *
 * The adventure guide's tables (the client's CAdventureGuideMgr): the eight
 * files of luafiles514\Lua Files\AdventureGuide run in a Lua state of their
 * own with the Insert* functions registered, then their main(). The window
 * (UI/Components/AdventureGuide) shows what is kept here.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { isJobAllowed } from './JobCodeForItem.js';

/** AdventureGuideCategory */
export const GUIDE = Object.freeze({
	INTRO: 0,
	EPISODE: 1,
	MONSTER: 2,
	QUEST: 3,
	DUNGEON: 4,
	ITEM: 5,
	EQUIPMENT: 6
});

/** CAdventureGuideMgr::Load, in its order */
export const GUIDE_FILES = [
	'AdventureGuide_F.lub',
	'Guide_Intro.lub',
	'Guide_Episode.lub',
	'Guide_Monster.lub',
	'Guide_Quest.lub',
	'Guide_Dungeon.lub',
	'Guide_Weapon.lub',
	'Guide_Armor.lub'
];

const GUIDE_FOLDER = 'data/luafiles514/lua files/AdventureGuide/';

/**
 * GetEquipJob(itemId), loaded into the client's main Lua state
 * (CSession::InitLuaState). Clients from before 2024-05 lack them: their
 * items are then not checked against the job.
 */
export const JOB_LIST_FILES = ['AvailableJobList_F.lub', 'AvailableJobList.lub'];

/**
 * wasmoon gives Lua strings as bytes in the client's codepage
 *
 * @param {*} value
 * @param {?string} [charset] - null for the GRF's (file names)
 * @return {string}
 */
function luaString(value, charset = null) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value, charset);
}

/** lua_tonumber, truncated as the client casts it */
function luaInt(value) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.trunc(number) : 0;
}

/** lua_tonumber(...) != 0 */
function luaFlag(value) {
	return luaInt(value) !== 0;
}

/** std::map<int, T>::try_emplace on a JS Map: the first one stays */
function tryEmplace(map, key, value) {
	if (!map.has(key)) {
		map.set(key, value);
	}
}

/** map[key], made when missing */
function mapped(map, key) {
	let inner = map.get(key);
	if (!inner) {
		inner = new Map();
		map.set(key, inner);
	}
	return inner;
}

/** A Map walked in key order, as std::map is */
function sortedEntries(map) {
	return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
}

/** The map (sub menu) holding an id, as the Insert*Reward functions look for it */
function findHolder(menus, id) {
	for (const [, inner] of sortedEntries(menus)) {
		if (inner.has(id)) {
			return inner;
		}
	}
	return null;
}

function newTables() {
	return {
		/** m_intros: the tabs, by type */
		intros: new Map(),
		/** introPage: NewsImage and the intro's rows */
		introPage: { title: '', texts: new Map() },
		/** m_episodes: the monster page's rows */
		episodes: [],
		episodeContents: new Map(),
		questContents: new Map(),
		dungeonContents: new Map(),
		itemEntries: new Map(),
		equipmentEntries: new Map(),
		/** GetEquipJob's code of each item row, null without AvailableJobList */
		jobCodes: null
	};
}

const AdventureGuideManager = {
	tables: newTables(),

	/** The text's codepage, while loading */
	textCharset: null,

	loaded: false,

	/** @type {Promise<boolean>|null} */
	_loading: null
};

const text = value => luaString(value, AdventureGuideManager.textCharset);

/** The client's functions push true and "good", or false and what went wrong: main() reads the first */
const GOOD = true;

function failed(message) {
	console.warn('[AdventureGuide] ' + message);
	return false;
}

/** InsertGuideMenu: a tab, its type being its id */
function insertGuideMenu(type, id, name, label) {
	if (type !== id) {
		return failed('GuideType Error');
	}
	tryEmplace(AdventureGuideManager.tables.intros, id, { type, title: name, text: label, details: new Map() });
	return GOOD;
}

/** Insert*SubMenu: a sub tab of the first tab of that type */
function insertSubMenu(type, id, minLevel, maxLevel, questId, label) {
	for (const [, intro] of sortedEntries(AdventureGuideManager.tables.intros)) {
		if (intro.type === type) {
			tryEmplace(intro.details, id, { minLevel, maxLevel, questId, text: label });
			break;
		}
	}
	return GOOD;
}

function newContents(minLevel, maxLevel, questId, flag, first, second) {
	return { flag, minLevel, maxLevel, questId, first, second, values: [] };
}

function insertReward(menus, id, value) {
	const holder = findHolder(menus, id);
	if (!holder) {
		return failed(`[${id}] cannot be find`);
	}
	holder.get(id).values.push(value);
	return GOOD;
}

function entriesOf(type) {
	const tables = AdventureGuideManager.tables;
	return type === GUIDE.ITEM ? tables.itemEntries : type === GUIDE.EQUIPMENT ? tables.equipmentEntries : null;
}

/**
 * The Lua functions the guide's files call. Each reads its arguments from the
 * top of the stack, as the client's do.
 */
export const luaFunctions = {
	InsertIntro(...args) {
		const [id, name, image, label] = args.slice(-4);
		// SetIntroTitle: the intro page's picture, a file name
		AdventureGuideManager.tables.introPage.title = luaString(image);
		return insertGuideMenu(GUIDE.INTRO, luaInt(id), text(name), text(label));
	},
	InsertIntroContents(...args) {
		const [id, title, desc] = args.slice(-3);
		tryEmplace(AdventureGuideManager.tables.introPage.texts, luaInt(id), {
			first: text(title),
			second: text(desc)
		});
		return GOOD;
	},

	InsertEpisode(...args) {
		const [id, name, label] = args.slice(-3);
		return insertGuideMenu(GUIDE.EPISODE, luaInt(id), text(name), text(label));
	},
	InsertEpisodeSubMenu(...args) {
		const [id, minLevel, maxLevel, questId, label] = args.slice(-5);
		return insertSubMenu(
			GUIDE.EPISODE,
			luaInt(id),
			luaInt(minLevel),
			luaInt(maxLevel),
			luaInt(questId),
			text(label)
		);
	},
	InsertEpisodeContents(...args) {
		const [id, menu, minLevel, maxLevel, questId, flag, first, second] = args.slice(-8);
		tryEmplace(
			mapped(AdventureGuideManager.tables.episodeContents, luaInt(menu)),
			luaInt(id),
			newContents(luaInt(minLevel), luaInt(maxLevel), luaInt(questId), luaFlag(flag), text(first), text(second))
		);
		return GOOD;
	},
	InsertEpisodeReward(...args) {
		const [id, value] = args.slice(-2);
		return insertReward(AdventureGuideManager.tables.episodeContents, luaInt(id), text(value));
	},

	InsertMonster(...args) {
		const [id, name, label] = args.slice(-3);
		return insertGuideMenu(GUIDE.MONSTER, luaInt(id), text(name), text(label));
	},
	InsertMonsterContents(...args) {
		const [name, minLevel, maxLevel] = args.slice(-3);
		AdventureGuideManager.tables.episodes.push({
			name: luaString(name),
			minLevel: luaInt(minLevel),
			maxLevel: luaInt(maxLevel),
			values: []
		});
		return GOOD;
	},
	InsertMonsterReward(...args) {
		const [name, value] = args.slice(-2);
		const episodes = AdventureGuideManager.tables.episodes;
		if (!episodes.length) {
			return failed('Contents Empty');
		}
		const last = episodes[episodes.length - 1];
		if (luaString(name) !== last.name) {
			return failed(`[${luaString(name)}] cannot be find`);
		}
		last.values.push(text(value));
		return GOOD;
	},

	InsertQuest(...args) {
		const [id, name, label] = args.slice(-3);
		return insertGuideMenu(GUIDE.QUEST, luaInt(id), text(name), text(label));
	},
	InsertQuestSubMenu(...args) {
		const [id, minLevel, maxLevel, label] = args.slice(-4);
		return insertSubMenu(GUIDE.QUEST, luaInt(id), luaInt(minLevel), luaInt(maxLevel), 0, text(label));
	},
	InsertQuestContents(...args) {
		const [id, menu, minLevel, maxLevel, flag, first, second] = args.slice(-7);
		tryEmplace(
			mapped(AdventureGuideManager.tables.questContents, luaInt(menu)),
			luaInt(id),
			newContents(luaInt(minLevel), luaInt(maxLevel), 0, luaFlag(flag), text(first), text(second))
		);
		return GOOD;
	},
	InsertQuestReward(...args) {
		const [id, value] = args.slice(-2);
		return insertReward(AdventureGuideManager.tables.questContents, luaInt(id), text(value));
	},

	InsertDungeon(...args) {
		const [id, name, label] = args.slice(-3);
		return insertGuideMenu(GUIDE.DUNGEON, luaInt(id), text(name), text(label));
	},
	InsertDungeonSubMenu(...args) {
		const [id, minLevel, maxLevel, label] = args.slice(-4);
		return insertSubMenu(GUIDE.DUNGEON, luaInt(id), luaInt(minLevel), luaInt(maxLevel), 0, text(label));
	},
	InsertDungeonContents(...args) {
		const [id, menu, minLevel, maxLevel, flag, first, second] = args.slice(-7);
		tryEmplace(
			mapped(AdventureGuideManager.tables.dungeonContents, luaInt(menu)),
			luaInt(id),
			newContents(luaInt(minLevel), luaInt(maxLevel), 0, luaFlag(flag), text(first), text(second))
		);
		return GOOD;
	},
	InsertDungeonReward(...args) {
		const [id, value] = args.slice(-2);
		return insertReward(AdventureGuideManager.tables.dungeonContents, luaInt(id), text(value));
	}
};

/** InsertWeapon* and InsertArmor*: the same, for types 5 and 6 */
for (const [prefix, type] of [
	['Weapon', GUIDE.ITEM],
	['Armor', GUIDE.EQUIPMENT]
]) {
	luaFunctions['Insert' + prefix] = (...args) => {
		const [id, name, label] = args.slice(-3);
		return insertGuideMenu(type, luaInt(id), text(name), text(label));
	};
	luaFunctions['Insert' + prefix + 'SubMenu'] = (...args) => {
		const [id, minLevel, maxLevel, label] = args.slice(-4);
		return insertSubMenu(type, luaInt(id), luaInt(minLevel), luaInt(maxLevel), 0, text(label));
	};
	luaFunctions['Insert' + prefix + 'Contents'] = (...args) => {
		const [id, menu, minLevel, maxLevel, refine, enchant, grade, mapInfo] = args.slice(-8);
		tryEmplace(mapped(entriesOf(type), luaInt(menu)), luaInt(id), {
			firstFlag: luaFlag(refine),
			secondFlag: luaFlag(enchant),
			thirdFlag: luaFlag(grade),
			minLevel: luaInt(minLevel),
			maxLevel: luaInt(maxLevel),
			text: text(mapInfo),
			values: []
		});
		return GOOD;
	};
	luaFunctions['Insert' + prefix + 'ObtainGuide'] = (...args) => {
		const [id, value] = args.slice(-2);
		return insertReward(entriesOf(type), luaInt(id), text(value));
	};
}

function loadFile(path) {
	return new Promise(resolve =>
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		)
	);
}

async function createVm() {
	const wasmUrl = (await import('Vendors/liblua5.1.wasm?url')).default;
	const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
	return CLua.Lua.create({ customWasmUri: wasmUrl });
}

/**
 * CAdventureGuideMgr::Create: once per client data
 *
 * @param {{charset?: ?string, vm?: object, jobVm?: object}} [options] - the player's codepage for
 *  the text; the Lua states, for tests
 * @return {Promise<boolean>} whether there is a guide
 */
AdventureGuideManager.load = function load({ charset = null, vm = null, jobVm = null } = {}) {
	if (!this._loading) {
		this.textCharset = charset;
		this._loading = this._run(vm, jobVm).then(
			ok => (this.loaded = ok),
			error => {
				console.error('[AdventureGuide] load error', error);
				return (this.loaded = false);
			}
		);
	}
	return this._loading;
};

AdventureGuideManager._run = async function run(vm, jobVm) {
	const names = GUIDE_FILES.concat(JOB_LIST_FILES);
	const loaded = await Promise.all(names.map(name => loadFile(GUIDE_FOLDER + name)));
	const files = loaded.slice(0, GUIDE_FILES.length);
	const jobFiles = loaded.slice(GUIDE_FILES.length);
	// Load: any file missing and there is no guide
	if (files.some(file => !file)) {
		return false;
	}
	vm = vm || (await createVm());
	this.tables = newTables();
	for (const name in luaFunctions) {
		vm.global.set(name, luaFunctions[name]);
	}
	const mounted = [];
	try {
		for (let i = 0; i < GUIDE_FILES.length; i++) {
			const path = GUIDE_FILES[i];
			vm.mountFile(path, files[i]);
			mounted.push(path);
			await vm.doFile(path);
		}
		// CallGuideFunction("main"): true and a message, or false and what went wrong
		const message = await vm.doString(`
			local ok, message = main()
			if not ok then
				return tostring(message)
			end
			return nil
		`);
		if (message) {
			console.error('[AdventureGuide] ' + luaString(message));
			this.tables = newTables();
			return false;
		}
	} finally {
		mounted.forEach(path => vm.unmountFile(path));
	}
	// the monsters by their lowest level (std::list::sort keeps ties in order)
	this.tables.episodes.sort((a, b) => a.minLevel - b.minLevel);
	if (jobFiles.every(Boolean)) {
		// a Lua state of their own: the guide's files have globals of the same name (tbl)
		this.tables.jobCodes = await readJobCodes(jobVm || (await createVm()), jobFiles, this.tables);
	}
	return true;
};

/**
 * GetEquipJob for every item of the Weapon and Armor tabs, once: the code is
 * read as an int, nil (an item it does not list) being 0
 *
 * @return {Promise<Map<number, number>>} item id -> job code
 */
async function readJobCodes(vm, files, tables) {
	for (let i = 0; i < JOB_LIST_FILES.length; i++) {
		vm.mountFile(JOB_LIST_FILES[i], files[i]);
		await vm.doFile(JOB_LIST_FILES[i]);
		vm.unmountFile(JOB_LIST_FILES[i]);
	}
	const ids = new Set();
	for (const menus of [tables.itemEntries, tables.equipmentEntries]) {
		menus.forEach(rows => rows.forEach((entry, id) => ids.add(id)));
	}
	const list = Array.from(ids);
	const codes = await vm.doString(`
		local ids, out = { ${list.join(',')} }, {}
		for i, id in ipairs(ids) do
			out[i] = tonumber((GetEquipJob(id))) or 0
		end
		return table.concat(out, ",")
	`);
	const values = luaString(codes).split(',');
	return new Map(list.map((id, i) => [id, Math.trunc(Number(values[i])) || 0]));
}

/**
 * Another server's client data
 */
AdventureGuideManager.reset = function reset() {
	this.tables = newTables();
	this.loaded = false;
	this.textCharset = null;
	this._loading = null;
};

/** AdventureGuideEpisodeInfo / AdventureGuideContents::IsAvailable */
export function inLevel(entry, level) {
	return entry.minLevel <= level && level <= entry.maxLevel;
}

/**
 * The tabs, by type (m_intros)
 *
 * @return {Array<object>}
 */
AdventureGuideManager.getIntros = function getIntros() {
	return sortedEntries(this.tables.intros).map(([, intro]) => intro);
};

/**
 * The intro page's rows, in id order
 *
 * @return {Array<{first: string, second: string}>}
 */
AdventureGuideManager.getIntroTexts = function getIntroTexts() {
	return sortedEntries(this.tables.introPage.texts).map(([, contents]) => contents);
};

/**
 * GetEpisodeList: the monsters for a level
 *
 * @param {number} level
 * @return {Array<object>}
 */
AdventureGuideManager.getEpisodeList = function getEpisodeList(level) {
	return this.tables.episodes.filter(episode => inLevel(episode, level));
};

function contentsOf(tables, type) {
	switch (type) {
		case GUIDE.EPISODE:
			return tables.episodeContents;
		case GUIDE.QUEST:
			return tables.questContents;
		case GUIDE.DUNGEON:
			return tables.dungeonContents;
	}
	return null;
}

/**
 * GetContentsList: a sub tab's quests for a level, by their lowest level
 *
 * @param {number} type
 * @param {number} id - the sub tab
 * @param {number} level
 * @return {Array<{id: number, contents: object}>}
 */
AdventureGuideManager.getContentsList = function getContentsList(type, id, level) {
	const menus = contentsOf(this.tables, type);
	const contents = menus && menus.get(id);
	if (!contents) {
		return [];
	}
	return sortedEntries(contents)
		.filter(([, entry]) => inLevel(entry, level))
		.map(([key, entry]) => ({ id: key, contents: entry }))
		.sort((a, b) => a.contents.minLevel - b.contents.minLevel);
};

/**
 * GetEntryList: a sub tab's items, all of them, by their lowest level
 *
 * @param {number} type
 * @param {number} id - the sub tab
 * @return {Array<{id: number, entry: object}>}
 */
AdventureGuideManager.getEntryList = function getEntryList(type, id) {
	const menus = entriesOf(type);
	const entries = menus && menus.get(id);
	if (!entries) {
		return [];
	}
	return sortedEntries(entries)
		.map(([key, entry]) => ({ id: key, entry }))
		.sort((a, b) => a.entry.minLevel - b.entry.minLevel);
};

/**
 * IsAvailable: whether a sub tab is shown, one of its rows being for the
 * level (a sub tab without rows is shown)
 *
 * @param {number} type
 * @param {number} id - the sub tab
 * @param {number} level
 * @param {number} job - the character's job id: an item row is for the jobs
 *  its GetEquipJob code allows (AdventureGuideEntry::IsAvailable)
 * @return {boolean}
 */
AdventureGuideManager.isAvailable = function isAvailable(type, id, level, job) {
	const menus = contentsOf(this.tables, type) || entriesOf(type);
	if (!menus) {
		return true;
	}
	const rows = menus.get(id);
	if (!rows) {
		return true;
	}
	for (const [key, entry] of rows) {
		if (inLevel(entry, level) && (type < GUIDE.ITEM || this.canEquip(key, job))) {
			return true;
		}
	}
	return false;
};

/**
 * The job half of AdventureGuideEntry::IsAvailable
 *
 * @param {number} itemId
 * @param {number} job
 * @return {boolean}
 */
AdventureGuideManager.canEquip = function canEquip(itemId, job) {
	const codes = this.tables.jobCodes;
	return !codes || isJobAllowed(job, codes.get(itemId) || 0);
};

export default AdventureGuideManager;
