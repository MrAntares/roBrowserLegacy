/**
 * DB/EquipmentProperties/EquipmentPropertiesManager.js
 *
 * Ragexe's EquipmentProperties::CEquipmentPropertiesMgr (ClientMessenger.cpp):
 * runs the OnStartEquip scripts of luafiles514\Lua Files\EquipmentProperties
 * for every equipped item, its cards and enchants, its random options and every
 * complete item combo, and adds up what they give into the lines of the
 * equipment attributes window (UIEquipmentPropertiesWnd).
 *
 * The client loads the Lua at start up. Here it loads the first time the window
 * opens (EquipmentProperties.lub is 8.5 MB), then replays the equipped items.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import TextEncoding from 'Utils/CodepageManager.js';
import {
	NO_VALUE,
	addProperty,
	addRandomOption,
	buildDefinitions,
	createStore,
	describeStore,
	luaArray,
	mergeStore,
	removeDuplicateNames
} from './PropertyModel.js';
import { CLASS_LINE_JOB, FIRST_JOB, JOB_GROUP, NORMAL_JOB, NORMAL_THIRD_JOB } from './JobTables.js';

const LUA_FOLDER = 'data/luafiles514/lua files/';

/** InitializeLua, in the client's order */
export const LUA_FILES = [
	'EquipmentProperties/EquipmentProperties.lub',
	'DataInfo/EnumVar.lub',
	'DataInfo/AddRandomOptionNameTable.lub',
	'EquipmentProperties/EquipmentPropertiesOrder.lub'
];

/**
 * The property functions (CM:6666-6772): [name, count, value, index, key]
 * positions among the last `count` arguments; -1 for none
 */
export const PROPERTY_FUNCTIONS = [
	['AddAttrTolerace', 2, 2, -1, -1],
	['addattrtolerace', 3, 2, -1, -1],
	['AddBowAttackDamage', 2, 2, -1, -1],
	['AddCRIPercent_Race', 2, 2, -1, -1],
	['AddDamage_CRI', 2, 2, -1, -1],
	['AddDamage_HIT', 2, 2, -1, -1],
	['AddDamage_Property', 3, 3, -1, -1],
	['AddDamage_Size', 3, 3, -1, -1],
	['AddDamage_SKID', 3, 3, 2, -1],
	['AddEXPPercent_KillRace', 2, 2, -1, -1],
	['AddExtParam', 3, 3, -1, -1],
	['AddGuideAttack', 1, 1, -1, -1],
	['AddHealModifyPercent', 1, 1, -1, -1],
	['AddHealValue', 1, 1, -1, -1],
	['AddHPdrain', 2, 1, 2, -1],
	['AddIgnore_MRES_RacePercent', 2, 2, -1, -1],
	['AddIgnore_RES_RacePercent', 2, 2, -1, -1],
	['AddMdamage_Class', 2, 2, -1, -1],
	['AddMDamage_Property', 3, 3, -1, -1],
	['AddMdamage_Race', 2, 2, -1, -1],
	['AddMDamage_Size', 3, 3, -1, -1],
	['AddMeleeAttackDamage', 2, 2, -1, -1],
	['AddMeleeAttackReflect', 1, 1, -1, -1],
	['AddNeverknockback', 1, 1, -1, -1],
	['AddRaceTolerace', 2, 2, -1, -1],
	['AddRangeAttackDamage', 2, 2, -1, -1],
	['AddReceiveItem_Equip', 1, 1, -1, -1],
	['AddReflectMagic', 1, 1, -1, -1],
	['AddReflectTolerace', 1, 1, -1, -1],
	['AddSFCTEquipAmount', 3, 2, 3, 1],
	['AddSFCTEquipPermill', 3, 3, 3, 1],
	['AddSkillDelay', 2, 2, 1, -1],
	['AddSkillMDamage', 2, 2, -1, -1],
	['AddSkillSP', 2, 2, 1, -1],
	['AddSPconsumption', 1, 1, -1, -1],
	['addspconsumption', 2, 1, 2, -1],
	['AddSPdrain', 2, 1, 2, -1],
	['AddSpecificSpellCastTime', 2, 2, 1, -1],
	['AddSpellCastTime', 1, 1, -1, -1],
	['AddSpellDelay', 1, 1, -1, -1],
	['BodyAttribute', 1, -1, -1, -1],
	['Clairvoyance', 1, 1, -1, -1],
	['ClassAddDamage', 3, 3, -1, -1],
	['ClassSubDamage', 3, 3, -1, -1],
	['Condition', 3, -1, -1, -1],
	['DisableSkill', 2, 2, 1, -1],
	['EnableSkill', 2, 2, 1, -1],
	['IndestructibleArmor', 1, 1, -1, -1],
	['IndestructibleWeapon', 1, 1, -1, -1],
	['Magicimmune', 1, 1, -1, -1],
	['NoDispell', 1, 1, -1, -1],
	['NoJamstone', 1, 1, -1, -1],
	['NoMadogearfuel', 1, 1, -1, -1],
	['PerfectDamage', 1, 1, -1, -1],
	['RaceAddDamage', 2, 2, -1, -1],
	['RaceAddDamageSelf', 2, 2, -1, -1],
	['RaceSubDamage', 2, 2, -1, -1],
	['RaceSubDamageSelf', 2, 2, -1, -1],
	['Reincarnation', 1, 1, -1, -1],
	['SetIgnoreDEFClass', 1, -1, -1, -1],
	['SetIgnoreDefClass_Percent', 2, 2, -1, -1],
	['SetIgnoreDEFRace', 1, -1, -1, -1],
	['SetIgnoreDefRace_Percent', 2, 2, -1, -1],
	['SetIgnoreMdefClass', 2, 2, -1, -1],
	['SetIgnoreMdefRace', 2, 2, -1, -1],
	['SetInvestigate', 0, -1, -1, -1],
	['SplashAttack', 1, 1, -1, -1],
	['SubAttrTolerace', 2, 2, -1, -1],
	['subattrtolerace', 3, 2, -1, -1],
	['SubBowAttackDamage', 2, 2, -1, -1],
	['SubCRIPercent_Race', 2, 2, -1, -1],
	['SubDamage_CRI', 2, 2, -1, -1],
	['SubDamage_HIT', 2, 2, -1, -1],
	['SubDamage_Property', 3, 3, -1, -1],
	['SubDamage_Size', 3, 3, -1, -1],
	['SubDamage_SKID', 3, 3, 2, -1],
	['SubEXPPercent_KillRace', 2, 2, -1, -1],
	['SubExtParam', 3, 3, -1, -1],
	['SubGuideAttack', 1, 1, -1, -1],
	['SubHealModifyPercent', 1, 1, -1, -1],
	['SubHealValue', 1, 1, -1, -1],
	['SubHPdrain', 2, 1, 2, -1],
	['SubIgnore_MRES_RacePercent', 2, 2, -1, -1],
	['SubIgnore_RES_RacePercent', 2, 2, -1, -1],
	['SubMdamage_Class', 2, 2, -1, -1],
	['SubMDamage_Property', 3, 3, -1, -1],
	['SubMdamage_Race', 2, 2, -1, -1],
	['SubMDamage_Size', 3, 3, -1, -1],
	['SubMeleeAttackDamage', 2, 2, -1, -1],
	['SubMeleeAttackReflect', 1, 1, -1, -1],
	['SubNeverknockback', 0, -1, -1, -1],
	['SubRaceTolerace', 2, 2, -1, -1],
	['SubRangeAttackDamage', 2, 2, -1, -1],
	['SubReceiveItem_Equip', 1, 1, -1, -1],
	['SubReflectMagic', 1, 1, -1, -1],
	['SubReflectTolerace', 1, 1, -1, -1],
	['SubSFCTEquipAmount', 3, 2, 3, 1],
	['SubSFCTEquipPermill', 3, 2, 3, 1],
	['SubSkillDelay', 2, 2, 1, -1],
	['SubSkillMDamage', 2, 2, -1, -1],
	['SubSkillSP', 2, 2, 1, -1],
	['subspconsumption', 2, 1, 2, -1],
	['SubSPconsumption', 1, 1, -1, -1],
	['SubSPdrain', 2, 1, 2, -1],
	['SubSpecificSpellCastTime', 2, 2, 1, -1],
	['SubSpellCastTime', 1, 1, -1, -1],
	['SubSpellDelay', 1, 1, -1, -1]
];

/** EnumVAR names whose second number is the ExtParam variable of an Item.Stat slot */
const STAT_VARIABLES = {
	DEF: 'VAR_ITEMDEFPOWER',
	MDEF: 'VAR_MDEFPOWER',
	ATK: 'VAR_ATTPOWER',
	MATK: 'VAR_ATTMPOWER',
	MAXHP: 'VAR_MAXHPAMOUNT',
	MAXSP: 'VAR_MAXSPAMOUNT',
	STR: 'VAR_STRAMOUNT',
	AGI: 'VAR_AGIAMOUNT',
	VIT: 'VAR_VITAMOUNT',
	INT: 'VAR_INTAMOUNT',
	DEX: 'VAR_DEXAMOUNT',
	LUK: 'VAR_LUKAMOUNT',
	POW: 'VAR_POWAMOUNT',
	STA: 'VAR_STAAMOUNT',
	WIS: 'VAR_WISAMOUNT',
	SPL: 'VAR_SPLAMOUNT',
	CON: 'VAR_CONAMOUNT',
	CRT: 'VAR_CRTAMOUNT'
};

/**
 * LoadItems: what each Item.Stat slot holds, by item type (CM:6918-7140);
 * v0..v2 are internal values (v1 weapon class, v2 armor/weapon level)
 */
const STAT_LAYOUT = {
	armor: [
		'DEF',
		'STR',
		'DEX',
		'VIT',
		'AGI',
		'INT',
		'LUK',
		'MAXHP',
		'MAXSP',
		'MDEF',
		'v2',
		'POW',
		'SPL',
		'STA',
		'WIS',
		'CON',
		'CRT'
	],
	Mweapon: [
		'v0',
		'v1',
		'ATK',
		'MATK',
		'STR',
		'DEX',
		'VIT',
		'AGI',
		'INT',
		'LUK',
		'v2',
		'POW',
		'SPL',
		'STA',
		'WIS',
		'CON',
		'CRT'
	],
	Rweapon: ['v1', 'ATK', 'STR', 'DEX', 'VIT', 'AGI', 'INT', 'LUK', 'v2', 'POW', 'SPL', 'STA', 'WIS', 'CON', 'CRT'],
	ammo: ['v0', 'ATK'],
	special: []
};

const KIND = Object.freeze({ armor: 1, Mweapon: 2, Rweapon: 3, ammo: 4, special: 5 });

/** ExtParam variables of the refine bonus */
const VAR = Object.freeze({ ATK: 41, DEF: 45, MATK: 200, PATK: 242, SMATK: 243, RES: 244, MRES: 245 });

const GRADES = [
	'GRADE_NORMAL',
	'GRADE_MAGIC',
	'GRADE_RARE',
	'GRADE_EPIC',
	'GRADE_UNIQUE',
	'GRADE_LEGEND',
	'GRADE_ANCIENT',
	'GRADE_AWAKEN'
];

/** Costume and shadow wear masks: no refine bonus */
/** the rune set's key among the expansions (the pet egg's is 0): AddExpansion keys both by their kind */
const RUNE_EXPANSION = 'rune';

const COSTUME_OR_SHADOW = 0x2000 | 0x1000 | 0x800 | 0x400 | 0x3f0000;

/** GetEquipLocationIndex (CM:1946-2039): a wear mask to a location index */
const LOCATION_INDEX = new Map([
	[0x1, 1],
	[0x10, 2],
	[0x20, 3],
	[0x2, 4],
	[0x22, 4],
	[0x4, 5],
	[0x8, 7],
	[0x40, 6],
	[0x80, 8],
	[0x100, 10],
	[0x101, 1],
	[0x200, 11],
	[0x300, 10],
	[0x201, 1],
	[0x301, 1],
	[0x400, 20],
	[0x1000, 22],
	[0x800, 21],
	[0xc00, 20],
	[0x1400, 20],
	[0x1800, 21],
	[0x1c00, 20],
	[0x2000, 23],
	[0x8000, 0],
	[0x40000, 32],
	[0x20000, 31],
	[0x10000, 30],
	[0x80000, 33],
	[0x200000, 35],
	[0x100000, 34]
]);

/** GetEquipLocationMask (CM:1283-1348): a location index to its wear mask */
const LOCATION_MASK = new Map([
	[0, 0x8000],
	[1, 0x1],
	[2, 0x10],
	[3, 0x20],
	[4, 0x2],
	[5, 0x4],
	[6, 0x40],
	[7, 0x8],
	[8, 0x80],
	[10, 0x100],
	[11, 0x200],
	[20, 0x400],
	[21, 0x800],
	[22, 0x1000],
	[23, 0x2000],
	[30, 0x10000],
	[31, 0x20000],
	[32, 0x40000],
	[33, 0x80000],
	[34, 0x100000],
	[35, 0x200000]
]);

export function locationIndex(mask) {
	return LOCATION_INDEX.get(mask) ?? 0;
}

export function locationMask(index) {
	return LOCATION_MASK.get(index) ?? 0;
}

/** Pet eggs (PetStatus.cpp:124-126) */
export function isPetEgg(itemId) {
	return itemId >= 9001 && itemId <= 9499;
}

/** Helpers run in the Lua state after the four files */
const LUA_HELPERS = `
-- bytes past ASCII too: the strings are in the client's codepage, decoded in JS
local function esc(s)
	return (s:gsub('[%c"\\\\\\128-\\255]', function(c) return string.format('\\\\u%04x', c:byte()) end))
end
local function enc(v)
	local t = type(v)
	if t == 'number' then
		if v ~= v or v == math.huge or v == -math.huge then return '0' end
		return tostring(v)
	elseif t == 'string' then
		return '"' .. esc(v) .. '"'
	elseif t == 'boolean' then
		return tostring(v)
	elseif t == 'table' then
		local parts = {}
		for k, x in pairs(v) do
			if type(x) ~= 'function' and type(k) ~= 'table' then
				parts[#parts + 1] = enc(tostring(k)) .. ':' .. enc(x)
			end
		end
		return '{' .. table.concat(parts, ',') .. '}'
	end
	return 'null'
end
function __eqp_tables(names)
	local enum = {}
	for _, name in ipairs(names) do enum[name] = EnumVAR and EnumVAR[name] end
	return enc({ order = EquipmentPropertiesOrder, grade = GradeBonus, refine = RefiningBonus,
		group = SkillGroup, ad = ADSkill, enum = enum })
end
function __eqp_item(id)
	local it = Item and Item[id]
	if type(it) ~= 'table' then return nil end
	return enc({ t = it.Type, s = it.Stat, c = it.Combiitem, p = type(it.OnStartPretendEquip) == 'boolean' })
end
function __eqp_combo(id)
	local it = Combiitem and Combiitem[id]
	if type(it) ~= 'table' then return nil end
	return enc({ i = it.Item, p = type(it.OnStartPretendEquip) == 'boolean' })
end
function __eqp_run(kind, id)
	local list = kind == 1 and Item or Combiitem
	local it = list and list[id]
	if type(it) ~= 'table' or type(it.OnStartEquip) ~= 'function' then return nil end
	local ok, err = pcall(it.OnStartEquip)
	if not ok then return tostring(err) end
	return nil
end
`;

/**
 * wasmoon gives Lua strings as bytes, in the client's codepage. The helpers'
 * JSON is plain ASCII and is read without it (a UTF-16 codepage would turn
 * its punctuation into other characters); parseLua decodes its strings.
 */
function luaText(value, charpage) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value, charpage || 'utf-8');
}

/**
 * The JSON of the helpers: every byte past ASCII comes escaped (\u0080-\u00ff),
 * so its strings are decoded with the client's codepage, as AddStatusDesc does
 */
function parseLua(value, charpage) {
	return JSON.parse(luaText(value), (_key, text) => {
		if (typeof text !== 'string' || !/[\u0080-\u00ff]/.test(text)) {
			return text;
		}
		const bytes = Uint8Array.from(text, c => c.charCodeAt(0));
		return TextEncoding.decode(bytes, charpage || 'utf-8');
	});
}

/** lua_isnumber: numbers and numeric strings */
function luaNumber(value) {
	if (typeof value === 'number') {
		return value;
	}
	if (typeof value === 'boolean' || value === undefined || value === null) {
		return NaN;
	}
	const text = luaText(value).trim();
	return text === '' ? NaN : Number(text);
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

/** GetPetRelationship (PetStatus.cpp:19-33) */
export function petRelationship(intimacy) {
	if (intimacy <= 100) {
		return 0;
	}
	if (intimacy <= 250) {
		return 1;
	}
	if (intimacy <= 750) {
		return 2;
	}
	return intimacy <= 900 ? 3 : 4;
}

/** GetCategoryJob categories */
export function categoryJob(category, job) {
	switch (category) {
		case 1:
			return FIRST_JOB.get(job) ?? 0;
		case 2: {
			const line = CLASS_LINE_JOB.get(job);
			return line === undefined || line === null ? job : line;
		}
		case 3: {
			const normal = NORMAL_JOB.get(job);
			return normal === undefined || normal === null ? job : normal;
		}
		case 4: {
			const third = NORMAL_THIRD_JOB.get(job);
			return third === undefined || third === null ? job : third;
		}
		default:
			return 0;
	}
}

const EquipmentPropertiesManager = {
	/** true once the Lua and its tables are loaded */
	loaded: false,

	/** false when this client has no equipment property files */
	available: true,

	/** What the getters read that only the engine knows */
	lookups: {
		/** @type {function(number): number} learned level of a skill */
		skillLevel: () => 0,
		/** @type {function(number): string} display name of a skill */
		skillName: () => '',
		/** @type {function(): string} current map */
		mapName: () => '',
		/** @type {function(): string} codepage of the client's Lua text */
		charpage: () => ''
	},

	/** Base stats STR..LUK (get 32..37) and traits POW..CRT (get 255..260) */
	stats: [0, 0, 0, 0, 0, 0],
	traits: [0, 0, 0, 0, 0, 0],

	_lua: null,
	_loading: null,
	/** DB.generation the Lua was loaded from: a server switch may bring another archive */
	_generation: -1,
	_window: null,
	_refreshQueued: false,

	/** Equipped items by inventory index: {item, mask} */
	_equipped: new Map(),
	_petEgg: 0,
	_petRelationship: -1,
	/** the equipped rune set (CRuneSystemMgr::m_curRuneSet), its active slots and grade (get(263), get(264)) */
	_runeSet: 0,
	_runeSlotCount: 0,
	_runeGrade: 0,

	/** What the Lua gives, once loaded */
	_definitions: null,
	_randomOptions: null,
	_gradeBonus: {},
	_refiningBonus: {},
	_skillGroups: new Map(),
	_addDamageSkills: new Map(),
	_statVariables: {},
	_itemCache: new Map(),
	_comboCache: new Map(),

	/** properties1/2/3 and activeItems */
	_wearables: new Map(),
	_expansions: new Map(),
	_combos: new Map(),
	_activeItems: new Map(),
	_store: createStore(),
	_dirty: false,

	/** The equipment whose script is running (SetCurrentEquipment) */
	_current: null,
	_tempValues: new Map()
};

/**
 * InitializeLua, once: true when the equipment properties can be shown
 *
 * @param {{vm?: object}} [options] - a Lua state, for tests
 * @return {Promise<boolean>}
 */
EquipmentPropertiesManager.load = function load({ vm = null } = {}) {
	this._syncArchive();
	if (!this._loading) {
		const generation = this._generation;
		this._loading = this._load(vm, generation).then(
			ok => {
				if (generation !== this._generation) {
					return this.load(); // another archive came in meanwhile
				}
				this.loaded = ok;
				this.available = ok;
				if (ok) {
					this._replay();
				}
				return ok;
			},
			error => {
				if (generation !== this._generation) {
					return this.load();
				}
				console.error('[EquipmentProperties] load error', error);
				this.available = false;
				return false;
			}
		);
	}
	return this._loading;
};

/**
 * After a server switch (DB.lazyInit) the client data may come from another
 * archive: the Lua, its tables and what was built from them go; the equipped
 * items stay, to be replayed on the next load
 */
EquipmentPropertiesManager._syncArchive = function _syncArchive() {
	if (this._generation === DB.generation) {
		return;
	}
	this._generation = DB.generation;
	this._closeLua();
	this.loaded = false;
	this.available = true;
	this._loading = null;
	this._definitions = null;
	this._itemCache.clear();
	this._comboCache.clear();
	this._wearables.clear();
	this._expansions.clear();
	this._combos.clear();
	this._activeItems.clear();
	this._store = createStore();
	this._dirty = false;
};

EquipmentPropertiesManager._closeLua = function _closeLua() {
	if (this._lua) {
		try {
			this._lua.global.close();
		} catch (_error) {
			// already closed
		}
		this._lua = null;
	}
};

/** loaded, for the current archive */
EquipmentPropertiesManager._isLoaded = function _isLoaded() {
	this._syncArchive();
	return this.loaded;
};

/** false when this client has no equipment property files (as far as is known) */
EquipmentPropertiesManager.isAvailable = function isAvailable() {
	this._syncArchive();
	return this.available;
};

EquipmentPropertiesManager._load = async function _load(vm, generation) {
	const files = [];
	for (const path of LUA_FILES) {
		const data = await loadFile(LUA_FOLDER + path);
		if (!data) {
			return false;
		}
		files.push(data);
	}

	const lua = vm || (await createVm());
	this._registerFunctions(lua);
	for (let i = 0; i < files.length; ++i) {
		const name = `equipmentproperties_${i}.lub`;
		lua.mountFile(name, files[i]);
		try {
			await lua.doFile(name);
		} finally {
			lua.unmountFile(name);
		}
	}
	if (generation !== this._generation) {
		lua.global.close(); // the previous archive's
		return false;
	}
	lua.doStringSync(LUA_HELPERS);
	this._lua = lua;

	const names = Object.values(STAT_VARIABLES).map(name => `'${name}'`);
	const tables = this._parse(lua.doStringSync(`return __eqp_tables({${names.join(',')}})`));
	this._readTables(tables);
	return this._definitions.byName.size > 0;
};

EquipmentPropertiesManager._parse = function _parse(value) {
	return parseLua(value, this.lookups.charpage());
};

/** LoadEnumVar, LoadSkillGroup, LoadGradeBonus, LoadADSkill, LoadRefiningBonus, LoadEquipmentPropertiesOrder */
EquipmentPropertiesManager._readTables = function _readTables(tables) {
	const definitions = buildDefinitions(tables.order || {});
	this._definitions = definitions;
	this._randomOptions = definitions.byRandomOption;
	this._gradeBonus = tables.grade || {};
	this._refiningBonus = tables.refine || {};

	this._skillGroups = new Map();
	for (const key of Object.keys(tables.group || {})) {
		this._skillGroups.set(
			Number(key),
			luaArray(tables.group[key]).map(id => Math.trunc(Number(id)) || 0)
		);
	}
	this._addDamageSkills = new Map();
	for (const key of Object.keys(tables.ad || {})) {
		this._addDamageSkills.set(Number(key), Math.trunc(Number(tables.ad[key])));
	}
	this._statVariables = {};
	for (const [stat, name] of Object.entries(STAT_VARIABLES)) {
		const value = luaArray(tables.enum && tables.enum[name]);
		if (value.length >= 2) {
			this._statVariables[stat] = Math.trunc(Number(value[1]));
		}
	}
};

/** The 107 property functions and the getters */
EquipmentPropertiesManager._registerFunctions = function _registerFunctions(lua) {
	for (const [name, count, valuePosition, indexPosition, keyPosition] of PROPERTY_FUNCTIONS) {
		lua.global.set(name, (...args) => {
			this._applyProperty(name, args, count, valuePosition, indexPosition, keyPosition);
		});
	}
	for (const [name, fn] of Object.entries(this._getters())) {
		lua.global.set(name, fn);
	}
};

/** ApplyProperty (CM:3887-3917): the last `count` arguments make the text key */
EquipmentPropertiesManager._applyProperty = function _applyProperty(
	name,
	args,
	count,
	valuePosition,
	indexPosition,
	keyPosition
) {
	let value = NO_VALUE;
	let index = -1;
	let key = -1;
	let text = name;
	for (let position = 1; position <= count; ++position) {
		const number = luaNumber(args[args.length - count + position - 1]);
		if (!Number.isFinite(number)) {
			return; // a non-number drops the whole call
		}
		const n = Math.trunc(number);
		if (position === valuePosition) {
			value = n;
		} else if (position === indexPosition) {
			index = n;
		} else if (position === keyPosition) {
			key = n;
		} else {
			text += ` arg${position}:${n}`;
		}
	}
	if (this._current) {
		addProperty(this._definitions.byName, this._current.store, text, name, index, value, key);
	}
};

/** The last argument of a getter call, as an int */
function lastNumber(args) {
	const number = luaNumber(args[args.length - 1]);
	return Number.isFinite(number) ? Math.trunc(number) : NaN;
}

/** The getters item scripts call (CM:4645-6012) */
EquipmentPropertiesManager._getters = function _getters() {
	const self = this;
	const withLocation = fn =>
		function (...args) {
			const location = lastNumber(args);
			return Number.isNaN(location) ? false : fn(location);
		};

	return {
		C_Logger() {
			return 0;
		},
		get: withLocation(id => self._playerValue(id)),
		GetRefineLevel: withLocation(location => {
			const item = self._itemAt(location);
			return item ? item.RefiningLevel | 0 : 0;
		}),
		GetEquipGradeLevel: withLocation(location => {
			const item = location === 0 ? null : self._itemAt(location);
			return item ? item.enchantgrade | 0 : 0;
		}),
		GetItemIDLocation: withLocation(location => {
			const item = self._itemAt(location);
			return item ? item.ITID | 0 : 0;
		}),
		GetEquipArmorLv: withLocation(location => self._wearableValue(location, 2)),
		GetEquipWeaponLv: withLocation(location => self._wearableValue(location, 2)),
		GetWeaponClass: withLocation(location => Math.max(0, self._wearableValue(location, 1))),
		GetLocation() {
			return self._current ? self._current.location : 0;
		},
		GetMapName() {
			// the client's map name has .rsw, roBrowser's .gat: neither reaches the scripts
			return String(self.lookups.mapName() || '').replace(/\.(rsw|gat)$/i, '');
		},
		GetPetRelationship() {
			return petRelationship((Session.pet && Session.pet.friendly) | 0);
		},
		GetPureJob() {
			return FIRST_JOB.get(self._job()) ?? 0;
		},
		GetCategoryJob: withLocation(category => categoryJob(category, self._job())),
		CheckJobGroup2() {
			return JOB_GROUP.get(self._job()) ?? 99;
		},
		GetSkillLevel: withLocation(skill => self.lookups.skillLevel(skill) | 0),
		IsPremiumPcCafe() {
			return 0;
		},
		GetEquipTempValue: withLocation(key => self._tempValues.get(key) || 0),
		SetEquipTempValue(...args) {
			const key = luaNumber(args[args.length - 2]);
			const value = luaNumber(args[args.length - 1]);
			if (Number.isFinite(key) && Number.isFinite(value)) {
				self._tempValues.set(Math.trunc(key), Math.trunc(value));
			}
			return 0;
		}
	};
};

EquipmentPropertiesManager._job = function _job() {
	const entity = Session.Entity;
	return entity ? entity._job | 0 : 0;
};

/** get(id) (CM:4761-4841) */
EquipmentPropertiesManager._playerValue = function _playerValue(id) {
	const entity = Session.Entity;
	switch (id) {
		case 11:
			return entity ? entity.clevel | 0 : 0;
		case 55:
			return entity ? entity.joblevel | 0 : 0;
		case 19:
			return this._job();
		case 7:
			return entity && entity.life ? Math.max(0, entity.life.sp | 0) : 0;
		case 8:
			return entity && entity.life ? Math.max(0, entity.life.sp_max | 0) : 0;
		case 263:
			// PLAYER_VALUE_RUNE_SLOT_COUNT: CRuneSystemMgr::GetCurSlotCount
			return this._runeSlotCount;
		case 264:
			// PLAYER_VALUE_RUNE_SET_GRADE: the equipped set's grade
			return this._runeGrade;
		default:
			if (id >= 32 && id <= 37) {
				return this.stats[id - 32] | 0;
			}
			if (id >= 255 && id <= 260) {
				return this.traits[id - 255] | 0;
			}
			return 0;
	}
};

/** The equipped item at a location index (a two-slot item answers for both) */
EquipmentPropertiesManager._itemAt = function _itemAt(location) {
	const mask = locationMask(location);
	if (!mask) {
		return null;
	}
	for (const { item, mask: wearMask } of this._equipped.values()) {
		if (wearMask & mask) {
			return item;
		}
	}
	return null;
};

/** CEquipment::GetValue of the wearable at a location: -1 without info, 0 without one */
EquipmentPropertiesManager._wearableValue = function _wearableValue(location, slot) {
	const wearable = this._wearables.get(location);
	if (!wearable) {
		return 0;
	}
	return wearable.info && wearable.info.kind ? wearable.info.values[slot] | 0 : -1;
};

/** Item[id] as LoadItems keeps it, or null when it is no table */
EquipmentPropertiesManager._itemInfo = function _itemInfo(id) {
	if (!this._itemCache.has(id)) {
		const json = this._lua.doStringSync(`return __eqp_item(${id | 0})`);
		let info = null;
		if (json) {
			const raw = this._parse(json);
			const type = String(raw.t || '');
			const layout = STAT_LAYOUT[type];
			const values = [0, 0, 0];
			const statProperties = new Map();
			if (layout) {
				const stats = raw.s || {};
				layout.forEach((slot, i) => {
					const value = Math.trunc(Number(stats[i + 1]) || 0);
					if (slot[0] === 'v') {
						values[Number(slot[1])] = value;
					} else if (value !== 0 && this._statVariables[slot] !== undefined) {
						statProperties.set(this._statVariables[slot], value);
					}
				});
			}
			info = {
				kind: KIND[type] || 0,
				values,
				statProperties: new Map([...statProperties].sort((a, b) => a[0] - b[0])),
				combos: luaArray(raw.c).map(c => Math.trunc(Number(c))),
				pretend: raw.p === true
			};
		}
		this._itemCache.set(id, info);
	}
	return this._itemCache.get(id);
};

EquipmentPropertiesManager._comboInfo = function _comboInfo(id) {
	if (!this._comboCache.has(id)) {
		const json = this._lua.doStringSync(`return __eqp_combo(${id})`);
		let info = null;
		if (json) {
			const raw = this._parse(json);
			info = { items: luaArray(raw.i).map(i => Math.trunc(Number(i))), pretend: raw.p === true };
		}
		this._comboCache.set(id, info);
	}
	return this._comboCache.get(id);
};

/** SetCurrentEquipment, then the script (kind 1 Item, 2 Combiitem) */
EquipmentPropertiesManager._runScript = function _runScript(kind, id, current) {
	this._current = current;
	this._tempValues.clear();
	try {
		const error = this._lua.doStringSync(`return __eqp_run(${kind}, ${id})`);
		if (error) {
			console.warn('[EquipmentProperties]', luaText(error, this.lookups.charpage()));
		}
	} finally {
		this._current = null;
	}
};

/** GetRefiningBonus (CM:4023-4040) */
EquipmentPropertiesManager._refineBonus = function refineBonus(kind, level, refine) {
	const levels = this._refiningBonus[kind];
	const values = levels && levels[level];
	if (!values || refine === 0 || refine > Object.keys(values).length) {
		return 0;
	}
	return Math.trunc(Number(values[refine]) || 0);
};

/** GetGradeBonus (CM:5957-5969) */
EquipmentPropertiesManager._gradeMultiple = function gradeMultiple(grade, field) {
	const byGrade = this._gradeBonus.NORMAL_WEAPON;
	const fields = byGrade && byGrade[GRADES[grade]];
	return fields ? Number(fields[field]) || 0 : 0;
};

/** The ExtParam line of a stat */
EquipmentPropertiesManager._addStat = function _addStat(store, variable, value) {
	addProperty(this._definitions.byName, store, `AddExtParam arg1:0 arg2:${variable}`, 'AddExtParam', -1, value, -1);
};

/** CEquipmentWearable::Load (CM:850-940) */
EquipmentPropertiesManager._loadWearable = function _loadWearable(wearable) {
	wearable.store = createStore();
	wearable.pretend = false;
	const info = this._itemInfo(wearable.id);
	wearable.info = info;
	const current = { location: wearable.location, store: wearable.store };

	if (info) {
		for (const [variable, value] of info.statProperties) {
			this._addStat(wearable.store, variable, value);
		}

		const item = wearable.item;
		const refine = item.RefiningLevel | 0;
		if (info.kind && !(wearable.mask & COSTUME_OR_SHADOW) && refine > 0) {
			const level = info.values[2] | 0;
			if (info.kind === KIND.armor) {
				let bonus = this._refineBonus('ARMOR_DEF', level, refine);
				if (bonus) {
					this._addStat(wearable.store, VAR.DEF, bonus);
				}
				bonus = this._refineBonus('ARMOR_RES', level, refine);
				if (bonus) {
					this._addStat(wearable.store, VAR.RES, bonus);
					this._addStat(wearable.store, VAR.MRES, bonus);
				}
			} else if (info.kind === KIND.Mweapon || info.kind === KIND.Rweapon) {
				const grade = item.enchantgrade | 0;
				let bonus = this._refineBonus('WEAPON_ATK', level, refine);
				if (bonus) {
					const atk = this._gradeMultiple(grade, 'REFINING_WEAPON_ATK_MULTIPLE');
					this._addStat(wearable.store, VAR.ATK, Math.trunc((atk * bonus) / 10 + bonus));
					if (info.kind === KIND.Mweapon) {
						const matk = this._gradeMultiple(grade, 'REFINING_WEAPON_MATK_MULTIPLE');
						this._addStat(wearable.store, VAR.MATK, Math.trunc((matk * bonus) / 10 + bonus));
					}
				}
				bonus = this._refineBonus('WEAPON_ADV_ATK', level, refine);
				if (bonus) {
					this._addStat(wearable.store, VAR.PATK, bonus);
					this._addStat(wearable.store, VAR.SMATK, bonus);
				}
			}
		}

		this._runScript(1, wearable.id, current);
		wearable.pretend = info.pretend || isPetEgg(wearable.id);
	}

	for (const option of wearable.options) {
		addRandomOption(this._randomOptions, wearable.store, option);
	}

	// CEquipmentAttachable::Load: cards and enchants run with the owner's location
	for (const card of wearable.cards) {
		const store = createStore();
		this._runScript(1, card, { location: wearable.location, store });
		const cardInfo = this._itemInfo(card);
		if (cardInfo && cardInfo.pretend) {
			wearable.pretend = true;
		}
		mergeStore(wearable.store, store);
	}
	removeDuplicateNames(wearable.store);
};

/** CEquipmentCombiitem / CEquipmentExpansion::Load: location 0 */
EquipmentPropertiesManager._loadScripted = function _loadScripted(equipment, kind) {
	equipment.store = createStore();
	this._runScript(kind, equipment.id, { location: 0, store: equipment.store });
	removeDuplicateNames(equipment.store);
};

/** EquipItem (CM:3921-3952): an item in, maybe completing combos */
EquipmentPropertiesManager._equipItem = function _equipItem(id) {
	this._activeItems.set(id, (this._activeItems.get(id) || 0) + 1);
	const info = this._itemInfo(id);
	for (const combo of info ? info.combos : []) {
		if (this._combos.has(combo)) {
			continue;
		}
		const comboInfo = this._comboInfo(combo);
		if (comboInfo && comboInfo.items.every(member => this._activeItems.has(member))) {
			const equipment = { id: combo, pretend: comboInfo.pretend };
			this._loadScripted(equipment, 2);
			this._combos.set(combo, equipment);
		}
	}
};

/** UnequipItem (CM:3956-3988) */
EquipmentPropertiesManager._unequipItem = function _unequipItem(id) {
	const count = (this._activeItems.get(id) || 0) - 1;
	if (count > 0) {
		this._activeItems.set(id, count);
	} else {
		this._activeItems.delete(id);
	}
	const info = this._itemInfo(id);
	for (const combo of info ? info.combos : []) {
		const comboInfo = this._comboInfo(combo);
		if (this._combos.has(combo) && comboInfo && !comboInfo.items.every(member => this._activeItems.has(member))) {
			this._combos.delete(combo);
		}
	}
};

/** The parts of an equipped item the manager reads */
/**
 * card1 of a forged weapon (0x00ff), a made item (0x00fe) or a pet egg (0xff00):
 * the four slots then hold the maker's or the pet's data, not cards
 * (ItemDatabase reads them so)
 */
const SPECIAL_SLOT_MARKS = new Set([0x00ff, 0x00fe, 0xff00]);

function wearableOf(item, mask) {
	const cards = [];
	const slot = item.slot || {};
	// The client runs Item[card] for every non-zero slot, so a forger whose
	// character id is an item id gives that item's bonus; not copied
	const names = SPECIAL_SLOT_MARKS.has(slot.card1 | 0) ? [] : ['card1', 'card2', 'card3', 'card4'];
	for (const name of names) {
		const card = slot[name] | 0;
		if (card) {
			cards.push(card);
		}
	}
	const options = [];
	for (const option of luaArray(item.Options || {})) {
		if (option && option.index) {
			options.push({ id: option.index | 0, value: option.value | 0, parameter: option.param | 0 });
		}
	}
	return { id: item.ITID | 0, item, mask, location: locationIndex(mask), cards, options };
}

/** EquipWearable (CM:6616-6642); every item is active (no map item list on rAthena) */
EquipmentPropertiesManager._equipWearable = function _equipWearable(item, mask) {
	const wearable = wearableOf(item, mask);
	this._wearables.delete(wearable.location); // the old one goes without unequipping its combos
	this._wearables.set(wearable.location, wearable);
	this._loadWearable(wearable);
	this._equipItem(wearable.id);
	for (const card of wearable.cards) {
		this._equipItem(card);
	}
	this._dirty = true;
};

/** UnequipWearable (CM:6188-6204) */
EquipmentPropertiesManager._unequipWearable = function _unequipWearable(mask) {
	const location = locationIndex(mask);
	const wearable = this._wearables.get(location);
	if (wearable) {
		for (const card of wearable.cards) {
			this._unequipItem(card);
		}
		this._unequipItem(wearable.id);
		this._wearables.delete(location);
	}
	this._dirty = true;
};

/** Add/RemoveExpansion (CM:4044-4100), the pet egg */
EquipmentPropertiesManager._setPetExpansion = function _setPetExpansion(eggId) {
	const old = this._expansions.get(0);
	if (old) {
		this._unequipItem(old.id);
		this._expansions.delete(0);
	}
	if (eggId) {
		const expansion = { id: eggId, pretend: true };
		this._loadScripted(expansion, 1);
		this._expansions.set(0, expansion);
		this._equipItem(eggId);
	}
	this._dirty = true;
};

/** Add/RemoveExpansion(EQUIP_EXPANSION_RUNE): the equipped rune set's Item script, under its own key */
EquipmentPropertiesManager._setRuneExpansion = function _setRuneExpansion(setId) {
	const old = this._expansions.get(RUNE_EXPANSION);
	if (old) {
		this._unequipItem(old.id);
		this._expansions.delete(RUNE_EXPANSION);
	}
	if (setId) {
		const expansion = { id: setId, pretend: true };
		this._loadScripted(expansion, 1);
		this._expansions.set(RUNE_EXPANSION, expansion);
		this._equipItem(setId);
	}
	this._dirty = true;
};

/** Every equipped item again, once the Lua is in */
EquipmentPropertiesManager._replay = function _replay() {
	this._wearables.clear();
	this._expansions.clear();
	this._combos.clear();
	this._activeItems.clear();
	for (const { item, mask } of this._equipped.values()) {
		this._equipWearable(item, mask);
	}
	if (this._petEgg) {
		this._setPetExpansion(this._petEgg);
	}
	if (this._runeSet) {
		this._setRuneExpansion(this._runeSet);
	}
	// the client loads the Lua at start up and RefreshPretend runs after the
	// equip list (skill list, stats): scripts that read other slots see them all
	this._reloadPretend();
	this._dirty = true;
	this._notify();
};

/** UM_REFRESH to the window, once per burst of changes */
EquipmentPropertiesManager._notify = function _notify() {
	if (!this._window || this._refreshQueued) {
		return;
	}
	this._refreshQueued = true;
	Promise.resolve().then(() => {
		this._refreshQueued = false;
		if (this._window) {
			this._window.refresh();
		}
	});
};

/**
 * An item was equipped (the equip lists and the equip ack)
 *
 * @param {object} item - inventory item (ITID, RefiningLevel, slot, Options, enchantgrade)
 * @param {number} mask - its wear location
 */
EquipmentPropertiesManager.equip = function equip(item, mask) {
	if (!item || !mask) {
		return;
	}
	this._equipped.set(item.index, { item, mask });
	if (this._isLoaded()) {
		this._equipWearable(item, mask);
		this._notify();
	}
};

/**
 * An item was taken off
 *
 * @param {number} index - inventory index
 * @param {number} mask - the location it left
 */
EquipmentPropertiesManager.unequip = function unequip(index, mask) {
	const entry = this._equipped.get(index);
	if (!entry) {
		return;
	}
	this._equipped.delete(index);
	if (this._isLoaded()) {
		this._unequipWearable(entry.mask || mask);
		this._notify();
	}
};

/** The hatched pet egg (0 when none) */
EquipmentPropertiesManager.setPetEgg = function setPetEgg(eggId) {
	const id = isPetEgg(eggId | 0) ? eggId | 0 : 0;
	if (id === this._petEgg) {
		return;
	}
	this._petEgg = id;
	if (this._isLoaded()) {
		this._setPetExpansion(id);
		this._notify();
	}
};

/**
 * The equipped rune set (CRuneSystemMgr::SetCurRuneSet: RemoveExpansion and AddExpansion when the set changes),
 * or its active slots changing (ReceiveRuneGradeResult: RefreshExpansion, which runs its script again)
 *
 * @param {number} setId - 0: none
 * @param {number} slotCount - active slots
 * @param {number} grade - the set's grade
 * @param {boolean} [refresh] - the slots changed: run its script again
 */
EquipmentPropertiesManager.setRuneSet = function setRuneSet(setId, slotCount, grade, refresh = false) {
	const id = setId | 0;
	this._runeSlotCount = slotCount | 0;
	this._runeGrade = grade | 0;
	if (id !== this._runeSet) {
		this._runeSet = id;
		if (this._isLoaded()) {
			this._setRuneExpansion(id);
			this._notify();
		}
		return;
	}
	const expansion = this._expansions.get(RUNE_EXPANSION);
	if (refresh && expansion && this._isLoaded()) {
		this._loadScripted(expansion, 1);
		this._dirty = true;
		this._notify();
	}
};

/** RefreshPretend (CM:4191-4205): scripts that read the player run again */
EquipmentPropertiesManager.refreshPretend = function refreshPretend() {
	if (!this._isLoaded()) {
		return;
	}
	if (this._reloadPretend()) {
		this._dirty = true;
		this._notify();
	}
};

/** The scripts of RefreshPretend run again: true when there was any */
EquipmentPropertiesManager._reloadPretend = function _reloadPretend() {
	let changed = false;
	for (const wearable of this._wearables.values()) {
		if (wearable.pretend) {
			this._loadWearable(wearable);
			changed = true;
		}
	}
	for (const expansion of this._expansions.values()) {
		this._loadScripted(expansion, 1);
		changed = true;
	}
	for (const combo of this._combos.values()) {
		if (combo.pretend) {
			this._loadScripted(combo, 2);
			changed = true;
		}
	}
	return changed;
};

/** A base stat (0 STR .. 5 LUK) or trait (0 POW .. 5 CRT) changed */
EquipmentPropertiesManager.setStat = function setStat(index, value, trait = false, refresh = true) {
	const list = trait ? this.traits : this.stats;
	if (index < 0 || index >= 6) {
		return;
	}
	list[index] = value | 0;
	// ReceiveStatusBonus refreshes even when ZC_STATUS_CHANGE_ACK already set the value
	if (refresh) {
		this.refreshPretend();
	}
};

/** ZC_CHANGESTATE_PET: the pet's script runs again when its intimacy bucket changes */
EquipmentPropertiesManager.onPetIntimacy = function onPetIntimacy(intimacy) {
	const relationship = petRelationship(intimacy | 0);
	if (relationship === this._petRelationship) {
		return;
	}
	this._petRelationship = relationship;
	const expansion = this._expansions.get(0);
	if (this._isLoaded() && expansion) {
		this._loadScripted(expansion, 1);
		this._dirty = true;
		this._notify();
	}
};

/** ResetEquipment: the character left */
EquipmentPropertiesManager.clear = function clear() {
	this._equipped.clear();
	this._petEgg = 0;
	this._runeSet = 0;
	this._runeSlotCount = 0;
	this._runeGrade = 0;
	this._wearables.clear();
	this._expansions.clear();
	this._combos.clear();
	this._activeItems.clear();
	this._store = createStore();
	this._dirty = false;
	this.stats.fill(0);
	this.traits.fill(0);
	this._petRelationship = -1;
};

/** Forget the Lua too (tests) */
EquipmentPropertiesManager.reset = function reset() {
	this.clear();
	this.loaded = false;
	this.available = true;
	this._lua = null;
	this._loading = null;
	this._generation = -1;
	this._window = null;
	this._definitions = null;
	this._itemCache.clear();
	this._comboCache.clear();
};

/** Rebuild (CM:4165-4180) */
EquipmentPropertiesManager._rebuild = function _rebuild() {
	const store = createStore();
	for (const list of [this._wearables, this._expansions, this._combos]) {
		for (const equipment of list.values()) {
			mergeStore(store, equipment.store);
		}
	}
	removeDuplicateNames(store);
	this._store = store;
	this._dirty = false;
};

/**
 * GetDescriptions: the lines of a tab, "number#description"
 *
 * @param {number} tab - 0 all, 1..7 a group of EquipmentPropertiesOrder
 * @return {string[]}
 */
EquipmentPropertiesManager.getDescriptions = function getDescriptions(tab) {
	if (!this._isLoaded()) {
		return [];
	}
	if (this._dirty) {
		this._rebuild();
	}
	return describeStore(this._store, tab, {
		skillName: id => this._skillName(id),
		skillGroups: this._skillGroups,
		addDamageSkills: this._addDamageSkills
	});
};

/** CSkillInfo::DisplayName: the second meteor and carrot beat show as the first */
EquipmentPropertiesManager._skillName = function _skillName(id) {
	const same = { 5042: 5028, 5043: 5036 };
	return this.lookups.skillName(same[id] || id) || '';
};

/** SetWindow: the window refreshes on changes; opening it loads the Lua */
EquipmentPropertiesManager.setWindow = function setWindow(win) {
	this._window = win;
	if (win && !this._loading) {
		this.load().then(() => this._notify());
	}
};

export default EquipmentPropertiesManager;
