/**
 * DB/Effects/EffectToolLoader.js
 *
 * Per-map EffectTool tables from `data/luafiles514/lua files/effecttool/<map>.lub` (with `.lua`
 * fallback when `.lub` is missing) and pure JS translations of `effectmsgid.lua`, `effectfunc.lua`,
 * and `EffectToolUtil_ver_2.lua`.
 *
 * Each map's script is loaded once on demand (independently of `Configs.get('loadLua')`, matching
 * `DBBootstrap` and default Web/PWA builds), cached in memory (both in-flight promises and completed
 * results) and persisted via `ParsedTableCache`, with Lua globals cleaned up immediately after
 * extraction. At runtime, pure JS readers and fail-safe getters supply values without touching the
 * Lua VM.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

const EFFECT_TOOL_PARSER_VERSION = 1;
const DEFAULT_LUA_PATH = 'data/luafiles514/lua files/';

/** Effect message IDs from effectmsgid.lua */
export const EFFECT_MSG_ID = Object.freeze({
	MSG_SET_INIT: 0,
	MSG_SET_SPAWNDIR1: 1,
	MSG_SET_SPAWNDIR2: 2,
	MSG_SET_GRAVITY: 3,
	MSG_SET_POS: 4,
	MSG_SET_EMITRADIUS: 5,
	MSG_SET_COLOR: 6,
	MSG_SET_EMITRATE: 7,
	MSG_SET_SIZE: 8,
	MSG_SET_LIFETIME: 9,
	MSG_SET_TEXTURE: 10,
	MSG_SET_SPEED: 11,
	MSG_SET_SRCMODE: 12,
	MSG_SET_DESTMODE: 13,
	MSG_SET_MAXPARTICLE: 14,
	MSG_SET_TYPE: 15,
	MSG_SET_AREA: 16,
	MSG_SET_ANGLE: 17,
	MSG_SET_RISEANGLE: 18,
	MSG_SET_ALPHA: 19,
	MSG_SET_FDA: 20,
	MSG_SET_HEIGHT0: 21,
	MSG_SET_HEIGHT1: 22,
	MSG_SET_HEIGHT2: 23,
	MSG_SET_HEIGHT3: 24,
	MSG_SET_HEIGHT4: 25,
	MSG_SET_HEIGHT5: 26,
	MSG_SET_HEIGHT6: 27,
	MSG_SET_HEIGHT7: 28,
	MSG_SET_HEIGHT8: 29,
	MSG_SET_HEIGHT9: 30,
	MSG_SET_HEIGHT10: 31,
	MSG_SET_HEIGHT11: 32,
	MSG_SET_HEIGHT12: 33,
	MSG_SET_HEIGHT13: 34,
	MSG_SET_HEIGHT14: 35,
	MSG_SET_HEIGHT15: 36,
	MSG_SET_HEIGHT16: 37,
	MSG_SET_HEIGHT17: 38,
	MSG_SET_HEIGHT18: 39,
	MSG_SET_HEIGHT19: 40,
	MSG_SET_HEIGHT20: 41,
	MSG_SET_SIZE2: 42,
	MSG_SET_ZENABLE: 43,
	MSG_SET_OFFSET_POS: 44,
	MSG_SET_BILLBOARD_OFF: 45,
	MSG_SET_ROTATE_ANGLE: 46,
	MSG_SET_STR_FILENAME: 47,
	MSG_SET_RENDER_FLAG: 48,
	MSG_SET_SCALE_RATIO: 49,
	MSG_SET_ALPHA_RATIO: 50,
	MSG_SET_ETERNITY: 51,
	MSG_SET_SCALE: 52,
	MSG_SET_NUMBER: 53
});

const TABLE_SLOTS = Object.freeze([
	['effectVersion', 'effect_version'],
	['emitterInfoVersion', 'emitterInfo_version'],
	['emitterInfo', 'emitterInfo'],
	['magicfloorInfo', 'magicfloorInfo'],
	['evilsPawInfo', 'evilsPawInfo'],
	['animatedEmitterInfo', 'animatedEmitterInfo'],
	['ez2strInfo', 'ez2strInfo'],
	['windEffectInfo', 'windEffectInfo'],
	['Effect', 'Effect']
]);

/** @type {Map<string, object|null>} completed per-map EffectTool tables */
const mapTables = new Map();
/** @type {Map<string, Promise<boolean>>} in-flight loads per map */
const pendingLoads = new Map();
let loadGeneration = 0;

const f32 = Math.fround;

function normalizeDir(luaPath) {
	const base = typeof luaPath === 'string' && luaPath ? luaPath : DEFAULT_LUA_PATH;
	return base.endsWith('/') || base.endsWith('\\') ? base : base + '/';
}

/** The RSW's name, its instance number taken out, without extension */
export function mapScriptName(rswName) {
	let name = String(rswName || '').replace(/^.*[\\/]/, '');
	const at = name.lastIndexOf('@');
	if (at !== -1 && at >= 4) {
		name = name.slice(0, at - 4) + name.slice(at - 1);
	}
	const dot = name.indexOf('.');
	return dot === -1 ? name : name.slice(0, dot);
}

/** "_<map>_<table>" without its '@' */
export function emitterKey(name, table) {
	return ('_' + name + '_' + table).replace(/@/g, '');
}

function loadBuffer(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			data => {
				if (!data) {
					resolve(null);
					return;
				}
				const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
				resolve(bytes && bytes.byteLength > 0 ? bytes : null);
			},
			() => resolve(null)
		);
	});
}

function safeUnmount(name) {
	try {
		lua.unmountFile(name);
	} catch (_err) {
		// Ignore cleanup errors so original Lua error is never masked
	}
}

/** JSON payload returned from Lua uses pure ASCII (\u00xx for non-printable/high bytes) */
function decodeAsciiPayload(value) {
	if (typeof value === 'string') {
		return value;
	}
	if (value instanceof Uint8Array) {
		let out = '';
		for (let i = 0; i < value.length; ++i) {
			out += String.fromCharCode(value[i]);
		}
		return out;
	}
	return String(value ?? '');
}

function buildExtractEffectToolLua(prefix) {
	return `local prefix = ${JSON.stringify(prefix)}\n` + EXTRACT_EFFECT_TOOL_LUA;
}

const EXTRACT_EFFECT_TOOL_LUA = String.raw`
	local function escape_str(str)
		return (str:gsub(".", function(c)
			local b = c:byte()
			if b == 92 then
				return "\\\\"
			elseif b == 34 then
				return "\\\""
			elseif b < 32 or b >= 127 then
				return string.format("\\u%04x", b)
			end
			return c
		end))
	end

	local function to_json(value)
		local t = type(value)
		if t == "boolean" then
			return tostring(value)
		elseif t == "number" then
			if value ~= value or value == math.huge or value == -math.huge then
				return "null"
			end
			return tostring(value)
		elseif t == "string" then
			return "\"" .. escape_str(value) .. "\""
		elseif t == "table" then
			local is_array = true
			local count, highest = 0, 0
			for k, _ in pairs(value) do
				if type(k) ~= "number" or k < 1 or k % 1 ~= 0 then
					is_array = false
					break
				end
				count = count + 1
				if k > highest then
					highest = k
				end
			end
			is_array = is_array and count == highest and count > 0

			local parts = {}
			if is_array then
				for i = 1, highest do
					local vt = type(value[i])
					if vt == "boolean" or vt == "number" or vt == "string" or vt == "table" then
						parts[#parts + 1] = to_json(value[i])
					else
						parts[#parts + 1] = "null"
					end
				end
				return "[" .. table.concat(parts, ",") .. "]"
			else
				for k, v in pairs(value) do
					local kt = type(k)
					if kt == "string" or kt == "number" then
						local vt = type(v)
						if vt == "boolean" or vt == "number" or vt == "string" or vt == "table" then
							parts[#parts + 1] = "\"" .. escape_str(tostring(k)) .. "\":" .. to_json(v)
						end
					end
				end
				return "{" .. table.concat(parts, ",") .. "}"
			end
		else
			return "null"
		end
	end

	local function serialize_entry_map(tbl)
		if type(tbl) ~= "table" then
			return "null"
		end
		local parts = {}
		for k, v in pairs(tbl) do
			local kt = type(k)
			if (kt == "number" or kt == "string") and type(v) == "table" then
				parts[#parts + 1] = "\"" .. escape_str(tostring(k)) .. "\":" .. to_json(v)
			end
		end
		return "{" .. table.concat(parts, ",") .. "}"
	end

	local ev = _G[prefix .. "effect_version"]
	local eiv = _G[prefix .. "emitterInfo_version"]
	local payload = "{"
		.. "\"effectVersion\":" .. (type(ev) == "number" and to_json(ev) or "null") .. ","
		.. "\"emitterInfoVersion\":" .. (type(eiv) == "number" and to_json(eiv) or "null") .. ","
		.. "\"emitterInfo\":" .. serialize_entry_map(_G[prefix .. "emitterInfo"]) .. ","
		.. "\"magicfloorInfo\":" .. serialize_entry_map(_G[prefix .. "magicfloorInfo"]) .. ","
		.. "\"evilsPawInfo\":" .. serialize_entry_map(_G[prefix .. "evilsPawInfo"]) .. ","
		.. "\"animatedEmitterInfo\":" .. serialize_entry_map(_G[prefix .. "animatedEmitterInfo"]) .. ","
		.. "\"ez2strInfo\":" .. serialize_entry_map(_G[prefix .. "ez2strInfo"]) .. ","
		.. "\"windEffectInfo\":" .. serialize_entry_map(_G[prefix .. "windEffectInfo"]) .. ","
		.. "\"Effect\":" .. serialize_entry_map(_G[prefix .. "Effect"])
		.. "}"
	__extractEffectToolData(payload)
`;

function injectEffectMsgIds() {
	const lines = [];
	for (const [key, value] of Object.entries(EFFECT_MSG_ID)) {
		lines.push(`${key} = ${value}`);
	}
	lua.doStringSync(lines.join('\n'));
}

function cleanupEffectToolLuaGlobals(prefix) {
	try {
		const lines = [];
		for (const key of Object.keys(EFFECT_MSG_ID)) {
			lines.push(`${key} = nil`);
		}
		for (const [, suffix] of TABLE_SLOTS) {
			lines.push(`_G[${JSON.stringify(prefix + suffix)}] = nil`);
		}
		lines.push('__extractEffectToolData = nil');
		lines.push('collectgarbage("collect")');
		lua.doStringSync(lines.join('\n'));
	} catch (_err) {
		// Best-effort VM memory cleanup
	}
}

/* ============================================================================
 * Fail-safe property getters
 * Not every property is guaranteed to exist on every map table entry.
 * ========================================================================== */

function isDefined(value) {
	return value !== undefined && value !== null;
}

/**
 * Determine the index base once for a plain object extracted from Lua:
 * if key `'0'` is present, treat it as 0-based; otherwise treat it as 1-based.
 */
function resolveObjectIndexBase(raw) {
	return Object.prototype.hasOwnProperty.call(raw, '0') ? 0 : 1;
}

/**
 * Read index 0..n-1 from a JS array, a 1-based Lua table object ({"1": v, ...}),
 * a 0-based object ({"0": v, ...}), or a scalar at index 0.
 * Never mixes bases across indices; returns undefined for missing keys.
 */
function readSlot(raw, index = 0, indexBase = undefined) {
	if (!isDefined(raw)) {
		return undefined;
	}
	if (Array.isArray(raw)) {
		return raw[index];
	}
	if (typeof raw === 'object') {
		const base = indexBase !== undefined ? indexBase : resolveObjectIndexBase(raw);
		const key = String(index + base);
		return Object.prototype.hasOwnProperty.call(raw, key) ? raw[key] : undefined;
	}
	return index === 0 ? raw : undefined;
}

function parseFiniteNumber(value) {
	if (value === undefined || value === null || value === '' || typeof value === 'boolean') {
		return undefined;
	}
	const num = Number(value);
	return Number.isFinite(num) ? num : undefined;
}

export function getEntryInt(entry, key, fallback = undefined) {
	if (!entry || typeof entry !== 'object') {
		return fallback;
	}
	const num = parseFiniteNumber(readSlot(entry[key], 0));
	return num !== undefined ? Math.trunc(num) | 0 : fallback;
}

export function getEntryUint32(entry, key, fallback = undefined) {
	if (!entry || typeof entry !== 'object') {
		return fallback;
	}
	const num = parseFiniteNumber(readSlot(entry[key], 0));
	return num !== undefined ? Math.trunc(num) >>> 0 : fallback;
}

export function getEntryFloat(entry, key, fallback = undefined) {
	if (!entry || typeof entry !== 'object') {
		return fallback;
	}
	const num = parseFiniteNumber(readSlot(entry[key], 0));
	return num !== undefined ? f32(num) : fallback;
}

export function getEntryString(entry, key, fallback = undefined) {
	if (!entry || typeof entry !== 'object') {
		return fallback;
	}
	const raw = readSlot(entry[key], 0);
	if (!isDefined(raw) || typeof raw === 'object') {
		return fallback;
	}
	return String(raw);
}

export function getEntryVector(entry, key, length, kind = 'float', fallbackComponent = 0) {
	if (!entry || typeof entry !== 'object' || !isDefined(entry[key])) {
		return null;
	}
	const raw = entry[key];
	if (typeof raw !== 'object') {
		const single = parseFiniteNumber(raw);
		if (single === undefined) {
			return null;
		}
	}
	const indexBase = typeof raw === 'object' && !Array.isArray(raw) ? resolveObjectIndexBase(raw) : 0;
	const out = new Array(length);
	let hasAny = false;
	for (let i = 0; i < length; ++i) {
		const num = parseFiniteNumber(readSlot(raw, i, indexBase));
		if (num !== undefined) {
			hasAny = true;
			out[i] = kind === 'int' ? Math.trunc(num) | 0 : f32(num);
		} else {
			out[i] = kind === 'int' ? Math.trunc(fallbackComponent) | 0 : f32(fallbackComponent);
		}
	}
	return hasAny ? out : null;
}

export function getEntryHeights(entry) {
	const heights = new Array(21);
	if (!entry || typeof entry !== 'object') {
		return heights;
	}
	for (let i = 0; i <= 20; ++i) {
		const val = getEntryInt(entry, 'Height' + i, undefined);
		if (val !== undefined) {
			heights[i] = f32(val);
		}
	}
	return heights;
}

/* ============================================================================
 * Storage management & EffectToolUtil_ver_2 pure JS translations
 * ========================================================================== */

/**
 * Populate the in-memory EffectTool table for a map directly from a plain JS object.
 *
 * @param {string} name map script name (from mapScriptName)
 * @param {object|null} data parsed EffectTool tables
 */
export function applyEffectToolData(name, data) {
	if (!name) {
		return;
	}
	if (!data || typeof data !== 'object') {
		mapTables.set(name, null);
		return;
	}
	const normalized = {
		effectVersion:
			parseFiniteNumber(data.effectVersion) !== undefined ? Math.trunc(Number(data.effectVersion)) | 0 : 0,
		emitterInfoVersion:
			parseFiniteNumber(data.emitterInfoVersion) !== undefined
				? Math.trunc(Number(data.emitterInfoVersion)) | 0
				: 0,
		emitterInfo: data.emitterInfo && typeof data.emitterInfo === 'object' ? data.emitterInfo : null,
		magicfloorInfo: data.magicfloorInfo && typeof data.magicfloorInfo === 'object' ? data.magicfloorInfo : null,
		evilsPawInfo: data.evilsPawInfo && typeof data.evilsPawInfo === 'object' ? data.evilsPawInfo : null,
		animatedEmitterInfo:
			data.animatedEmitterInfo && typeof data.animatedEmitterInfo === 'object' ? data.animatedEmitterInfo : null,
		ez2strInfo: data.ez2strInfo && typeof data.ez2strInfo === 'object' ? data.ez2strInfo : null,
		windEffectInfo: data.windEffectInfo && typeof data.windEffectInfo === 'object' ? data.windEffectInfo : null,
		Effect: data.Effect && typeof data.Effect === 'object' ? data.Effect : null
	};
	mapTables.set(name, normalized);
}

/**
 * Clear all cached EffectTool tables and invalidate in-flight loads (e.g. on server switch).
 */
export function resetEffectTool() {
	loadGeneration++;
	mapTables.clear();
	pendingLoads.clear();
}

export function isEffectToolLoaded(name) {
	return mapTables.has(name);
}

export function getEffectToolTable(name) {
	return mapTables.get(name) || null;
}

const KEY_PROPERTY_MAP = Object.freeze({
	effect_version: 'effectVersion',
	emitterInfo_version: 'emitterInfoVersion',
	emitterInfo: 'emitterInfo',
	magicfloorInfo: 'magicfloorInfo',
	evilsPawInfo: 'evilsPawInfo',
	animatedEmitterInfo: 'animatedEmitterInfo',
	ez2strInfo: 'ez2strInfo',
	windEffectInfo: 'windEffectInfo',
	Effect: 'Effect'
});

/** Pure JS translation of EffectToolUtil_ver_2: GetValue */
export function getEffectToolValue(name, key) {
	const table = mapTables.get(name);
	if (!table || !key) {
		return undefined;
	}
	const prefix = ('_' + name + '_').replace(/@/g, '');
	const suffix = key.startsWith(prefix) ? key.slice(prefix.length) : key;
	const prop = KEY_PROPERTY_MAP[suffix];
	if (!prop) {
		return undefined;
	}
	const value = table[prop];
	return value === null ? undefined : value;
}

/** Pure JS translation of EffectToolUtil_ver_2: IsExistValue */
export function isExistEffectToolValue(name, key) {
	return getEffectToolValue(name, key) !== undefined;
}

export function getEffectToolVersion(name) {
	const table = mapTables.get(name);
	return table ? table.effectVersion : 0;
}

export function getEmitterInfoVersion(name) {
	const table = mapTables.get(name);
	return table ? table.emitterInfoVersion : 0;
}

/* ============================================================================
 * Pure JS translations of effectfunc.lua readers (with fail-safe getters)
 * ========================================================================== */

function readEmitterTable(source, { includeZEnable, includeV2Extras }) {
	if (!source || typeof source !== 'object') {
		return [];
	}
	const entries = [];
	for (const [key, v] of Object.entries(source)) {
		const index = parseFiniteNumber(key);
		if (index === undefined || !v || typeof v !== 'object') {
			continue;
		}
		entries.push({
			index: Math.trunc(index) | 0,
			maxcount: getEntryInt(v, 'maxcount', undefined),
			dir1: getEntryVector(v, 'dir1', 3, 'float'),
			dir2: getEntryVector(v, 'dir2', 3, 'float'),
			gravity: getEntryVector(v, 'gravity', 3, 'float'),
			radius: getEntryVector(v, 'radius', 3, 'float'),
			color: getEntryVector(v, 'color', 4, 'int', 255),
			rate: getEntryVector(v, 'rate', 2, 'float'),
			size: getEntryVector(v, 'size', 2, 'float'),
			life: getEntryVector(v, 'life', 2, 'float'),
			texture: getEntryString(v, 'texture', undefined),
			speed: getEntryFloat(v, 'speed', undefined),
			srcmode: getEntryInt(v, 'srcmode', undefined),
			destmode: getEntryInt(v, 'destmode', undefined),
			zenable: includeZEnable ? getEntryInt(v, 'zenable', undefined) : undefined,
			billboardOff: includeV2Extras ? getEntryInt(v, 'billboard_off', undefined) : undefined,
			rotateAngle: includeV2Extras ? getEntryVector(v, 'rotate_angle', 3, 'float') : null,
			eternity: includeV2Extras ? getEntryInt(v, 'eternity', undefined) : undefined,
			scale: includeV2Extras ? getEntryVector(v, 'scale', 2, 'float', 1) : null
		});
	}
	return entries;
}

/**
 * Pure JS translation of ReadEmitterInfoz (v2) and ReadEmitterInfoz_ver_1_0 (v0/v1).
 */
export function getEmitterEntries(name, { legacy = false, emitterVersion = getEmitterInfoVersion(name) } = {}) {
	const table = mapTables.get(name);
	if (!table || !table.emitterInfo) {
		return [];
	}
	if (legacy) {
		return readEmitterTable(table.emitterInfo, {
			includeZEnable: emitterVersion === 1,
			includeV2Extras: false
		});
	}
	return readEmitterTable(table.emitterInfo, {
		includeZEnable: true,
		includeV2Extras: true
	});
}

/**
 * Pure JS translation of ReadAnimatedEmitterInfoz.
 */
export function getAnimatedEmitterEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.animatedEmitterInfo) {
		return [];
	}
	return readEmitterTable(table.animatedEmitterInfo, {
		includeZEnable: true,
		includeV2Extras: true
	});
}

function readFloorFields(v) {
	return {
		area: getEntryFloat(v, 'Speed', undefined),
		size2: getEntryFloat(v, 'Size', undefined),
		angle: getEntryInt(v, 'Angle', undefined),
		riseAngle: getEntryInt(v, 'RiseAngle', undefined),
		alpha: getEntryInt(v, 'Alpha', undefined),
		fda: getEntryInt(v, 'FullDisplayAngle', undefined),
		heights: getEntryHeights(v)
	};
}

/**
 * Pure JS translation of ReadMagicFloorInfoz.
 */
export function getMagicFloorEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.magicfloorInfo) {
		return [];
	}
	const entries = [];
	for (const [key, v] of Object.entries(table.magicfloorInfo)) {
		const index = parseFiniteNumber(key);
		if (index === undefined || !v || typeof v !== 'object') {
			continue;
		}
		entries.push({
			index: Math.trunc(index) | 0,
			...readFloorFields(v)
		});
	}
	return entries;
}

/**
 * Pure JS translation of ReadEffectInfoz (v0/v1).
 */
export function getOtherEffectEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.Effect) {
		return [];
	}
	const entries = [];
	for (const v of Object.values(table.Effect)) {
		if (!v || typeof v !== 'object') {
			continue;
		}
		const type = getEntryInt(v, 'Type', undefined);
		const id = getEntryInt(v, 'ID', undefined);
		if (type === undefined || id === undefined) {
			continue;
		}
		entries.push({
			type,
			id,
			...readFloorFields(v)
		});
	}
	return entries;
}

/**
 * Pure JS translation of ReadEvilsPawInfoz.
 */
export function getEvilsPawEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.evilsPawInfo) {
		return [];
	}
	const entries = [];
	for (const [key, v] of Object.entries(table.evilsPawInfo)) {
		const index = parseFiniteNumber(key);
		if (index === undefined || !v || typeof v !== 'object') {
			continue;
		}
		entries.push({
			index: Math.trunc(index) | 0,
			offsetPos: getEntryVector(v, 'offsetPos', 3, 'float'),
			size: getEntryFloat(v, 'Size', undefined),
			speed: getEntryFloat(v, 'Speed', undefined)
		});
	}
	return entries;
}

/**
 * Pure JS translation of ReadEZ2STRInfoz.
 */
export function getEz2StrEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.ez2strInfo) {
		return [];
	}
	const entries = [];
	for (const [key, v] of Object.entries(table.ez2strInfo)) {
		const index = parseFiniteNumber(key);
		if (index === undefined || !v || typeof v !== 'object') {
			continue;
		}
		const renderFlag = getEntryUint32(v, 'rednerflag', undefined);
		entries.push({
			index: Math.trunc(index) | 0,
			str: getEntryString(v, 'str', undefined),
			renderFlag: renderFlag !== undefined ? renderFlag : getEntryUint32(v, 'renderflag', undefined),
			scaleRatio: getEntryFloat(v, 'scaleratio', undefined),
			alphaRatio: getEntryFloat(v, 'alpharatio', undefined)
		});
	}
	return entries;
}

/**
 * Pure JS translation of ReadWindEffectInfoz.
 */
export function getWindEffectEntries(name) {
	const table = mapTables.get(name);
	if (!table || !table.windEffectInfo) {
		return [];
	}
	const entries = [];
	for (const [key, v] of Object.entries(table.windEffectInfo)) {
		const index = parseFiniteNumber(key);
		if (index === undefined || !v || typeof v !== 'object') {
			continue;
		}
		entries.push({
			index: Math.trunc(index) | 0,
			pos: getEntryVector(v, 'pos', 3, 'float'),
			particleNum: getEntryInt(v, 'particleNum', undefined),
			color: getEntryVector(v, 'color', 4, 'int', 255),
			radius: getEntryFloat(v, 'radius', undefined),
			thickness: getEntryFloat(v, 'thickness', undefined),
			height: getEntryFloat(v, 'height', undefined),
			speed: getEntryFloat(v, 'speed', undefined),
			fullAngle: getEntryInt(v, 'fullAngle', undefined),
			rotateVector: getEntryVector(v, 'rotateVector', 2, 'float'),
			srcMode: getEntryInt(v, 'srcMode', undefined),
			destMode: getEntryInt(v, 'destMode', undefined),
			texture: getEntryString(v, 'texture', undefined)
		});
	}
	return entries;
}

/* ============================================================================
 * Per-map lazy loader (once per map, cached in-memory & via ParsedTableCache)
 * ========================================================================== */

/**
 * Lazy-load a map's EffectTool Lua tables into plain JS objects once.
 * - Loads independently of `Configs.get('loadLua')` so default Web/PWA builds configure map effects.
 * - Caches both in-flight Promises and completed results.
 * - Tries `<name>.lub` first, falling back to `<name>.lua` only when `.lub` is missing.
 * - Injects `MSG_SET_*` constants into Lua during extraction and cleans up all globals afterward.
 *
 * @param {string} name map script name (from `mapScriptName`)
 * @param {string} [luaPath] client lua root folder
 * @returns {Promise<boolean>} true if a table was loaded for this map
 */
export function loadEffectTool(name, luaPath = DEFAULT_LUA_PATH) {
	if (!name) {
		return Promise.resolve(false);
	}
	if (mapTables.has(name)) {
		return Promise.resolve(Boolean(mapTables.get(name)));
	}
	if (pendingLoads.has(name)) {
		return pendingLoads.get(name);
	}

	const generation = loadGeneration;
	const dir = normalizeDir(luaPath) + 'effecttool/';
	const prefix = ('_' + name + '_').replace(/@/g, '');

	const promise = (async () => {
		try {
			let sourcePath = dir + name + '.lub';
			let buffer = await loadBuffer(sourcePath);
			if (generation !== loadGeneration) {
				return false;
			}
			if (!buffer) {
				sourcePath = dir + name + '.lua';
				buffer = await loadBuffer(sourcePath);
				if (generation !== loadGeneration) {
					return false;
				}
			}
			if (!buffer) {
				mapTables.set(name, null);
				return false;
			}

			const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
				lua,
				tableId: 'effectTool',
				sourceKey: sourcePath,
				buffers: [buffer],
				charpage: 'binary',
				parserVersion: EFFECT_TOOL_PARSER_VERSION,
				shouldCache: data => Boolean(data),
				parse: async () => {
					let extracted = null;
					const mountName = sourcePath.replace(/[^\w.]/g, '_');
					const normalizedBuffer = LuaModuleLoader.normalizeBuffer(buffer);
					lua.ctx.__extractEffectToolData = payload => {
						extracted = JSON.parse(decodeAsciiPayload(payload));
						return 1;
					};
					try {
						injectEffectMsgIds();
						lua.mountFile(mountName, normalizedBuffer);
						await lua.doFile(mountName);
						lua.doStringSync(buildExtractEffectToolLua(prefix));
					} finally {
						safeUnmount(mountName);
						cleanupEffectToolLuaGlobals(prefix);
						delete lua.ctx.__extractEffectToolData;
					}
					return extracted;
				}
			});

			if (generation !== loadGeneration) {
				return false;
			}
			if (fromCache) {
				console.log('Loaded "' + sourcePath + '" from parsed cache.');
			}

			applyEffectToolData(name, parsed);
			return Boolean(parsed);
		} catch (error) {
			console.error('[EffectToolLoader] cannot load the script of', name, error);
			if (generation === loadGeneration) {
				mapTables.set(name, null);
			}
			return false;
		} finally {
			if (generation === loadGeneration && pendingLoads.get(name) === promise) {
				pendingLoads.delete(name);
			}
		}
	})();

	pendingLoads.set(name, promise);
	return promise;
}

export default {
	EFFECT_MSG_ID,
	mapScriptName,
	emitterKey,
	loadEffectTool,
	applyEffectToolData,
	resetEffectTool,
	isEffectToolLoaded,
	getEffectToolTable,
	getEffectToolValue,
	isExistEffectToolValue,
	getEffectToolVersion,
	getEmitterInfoVersion,
	getEntryInt,
	getEntryUint32,
	getEntryFloat,
	getEntryString,
	getEntryVector,
	getEntryHeights,
	getEmitterEntries,
	getAnimatedEmitterEntries,
	getMagicFloorEntries,
	getOtherEffectEntries,
	getEvilsPawEntries,
	getEz2StrEntries,
	getWindEffectEntries
};
