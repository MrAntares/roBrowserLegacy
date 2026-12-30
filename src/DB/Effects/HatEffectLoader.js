import TextEncoding from 'Utils/CodepageManager.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import Client from 'Core/Client.js';

/**
 * The client's hat effects and costume footprints come from its Lua tables:
 * hateffectinfo/ (HatEFID, hatEffectTable, FootPrintEffectTable, effectHatItemTable)
 * and the accessor rules of HatEffect_F.
 *
 * The tables are loaded and converted to plain JS objects once on startup (and cached via
 * ParsedTableCache). At runtime, pure JS getter functions and callHatScript read directly
 * from the in-memory JS tables with fail-safe defaults, without touching the Lua VM.
 */

const HAT_EFFECT_PARSER_VERSION = 1;

/** in the order they read each other: HatEFID, then the tables */
const HAT_EFFECT_FILES = ['hateffectids.lub', 'hateffectinfo.lub', 'footprinteffectinfo.lub'];

/** @type {Map<number, object>} */
const hatEffectTable = new Map();
/** @type {Map<number, object>} */
const footPrintEffectTable = new Map();
/** @type {Set<number>} */
const effectHatItemSet = new Set();
/** @type {Map<string, Array>} */
const callResultCache = new Map();

let hatScriptLoaded = false;
/** whenHatScriptLoaded's callbacks waiting for an active load; null when no load is pending */
let waiting = null;
let loadGeneration = 0;

function toInt(value, fallback) {
	if (value === undefined || value === null || value === '') {
		return fallback;
	}
	const num = Number(value);
	return Number.isFinite(num) ? Math.trunc(num) | 0 : fallback;
}

function toNumber(value, fallback) {
	if (value === undefined || value === null || value === '') {
		return fallback;
	}
	const num = Number(value);
	return Number.isFinite(num) ? num : fallback;
}

function isDefined(value) {
	return value !== undefined && value !== null;
}

function safeUnmount(name) {
	try {
		lua.unmountFile(name);
	} catch (_err) {
		// Ignore cleanup errors so original Lua error is never masked
	}
}

/** wasmoon gives Lua strings as bytes in the client's codepage */
function luaString(value) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value);
}

function loadFile(path) {
	return new Promise((resolve, reject) => Client.loadFile(path, resolve, reject));
}

async function runBuffer(name, buffer) {
	const bytes = LuaModuleLoader.normalizeBuffer(buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer);
	lua.mountFile(name, bytes);
	try {
		await lua.doFile(name);
	} finally {
		safeUnmount(name);
	}
}

const EXTRACT_HAT_TABLES_LUA = String.raw`
	local function escape_str(str)
		return str:gsub("\\", "\\\\"):gsub("\"", "\\\""):gsub("%c", function(c)
			return string.format("\\u%04x", c:byte())
		end)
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
			local parts = {}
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
		else
			return "null"
		end
	end

	local function serialize_id_map(tbl)
		if type(tbl) ~= "table" then
			return "{}"
		end
		local parts = {}
		for k, v in pairs(tbl) do
			if type(k) == "number" and type(v) == "table" then
				parts[#parts + 1] = "\"" .. tostring(k) .. "\":" .. to_json(v)
			end
		end
		return "{" .. table.concat(parts, ",") .. "}"
	end

	local function serialize_item_list(tbl)
		if type(tbl) ~= "table" then
			return "[]"
		end
		local parts = {}
		for _, v in pairs(tbl) do
			if type(v) == "number" then
				parts[#parts + 1] = tostring(v)
			end
		end
		return "[" .. table.concat(parts, ",") .. "]"
	end

	local payload = "{"
		.. "\"hatEffectTable\":" .. serialize_id_map(_G["hatEffectTable"]) .. ","
		.. "\"footPrintEffectTable\":" .. serialize_id_map(_G["FootPrintEffectTable"]) .. ","
		.. "\"effectHatItemTable\":" .. serialize_item_list(_G["effectHatItemTable"])
		.. "}"
	__extractHatEffectData(payload)
`;

function clearLuaHatGlobals() {
	try {
		lua.doStringSync(`
			hatEffectTable = nil
			FootPrintEffectTable = nil
			effectHatItemTable = nil
			HatEFID = nil
			MessageBox = nil
			__extractHatEffectData = nil
			collectgarbage("collect")
		`);
	} catch (_err) {
		// Best-effort VM memory cleanup
	}
}

/**
 * Populate the in-memory JS tables from parsed/cached plain JS objects.
 *
 * @param {object|null} data
 */
export function applyHatEffectData(data) {
	hatEffectTable.clear();
	footPrintEffectTable.clear();
	effectHatItemSet.clear();
	callResultCache.clear();

	if (data && typeof data === 'object') {
		const hats = data.hatEffectTable;
		if (hats && typeof hats === 'object') {
			for (const [key, entry] of Object.entries(hats)) {
				const id = Number(key);
				if (Number.isFinite(id) && entry && typeof entry === 'object') {
					hatEffectTable.set(id, entry);
				}
			}
		}

		const footprints = data.footPrintEffectTable;
		if (footprints && typeof footprints === 'object') {
			for (const [key, entry] of Object.entries(footprints)) {
				const id = Number(key);
				if (Number.isFinite(id) && entry && typeof entry === 'object') {
					footPrintEffectTable.set(id, entry);
				}
			}
		}

		const itemIds = data.effectHatItemTable;
		if (Array.isArray(itemIds)) {
			for (let i = 0; i < itemIds.length; ++i) {
				const itemId = Number(itemIds[i]);
				if (Number.isFinite(itemId)) {
					effectHatItemSet.add(itemId);
				}
			}
		} else if (itemIds && typeof itemIds === 'object') {
			for (const val of Object.values(itemIds)) {
				const itemId = Number(val);
				if (Number.isFinite(itemId)) {
					effectHatItemSet.add(itemId);
				}
			}
		}
	}

	hatScriptLoaded = true;
}

/**
 * Clear loaded hat effect tables and reset loader state (e.g. on server switch).
 * Keeps the callback queue closed so packets arriving when Lua loading is skipped
 * do not accumulate closures in memory.
 */
export function resetHatEffectInfo() {
	loadGeneration++;
	hatEffectTable.clear();
	footPrintEffectTable.clear();
	effectHatItemSet.clear();
	callResultCache.clear();
	hatScriptLoaded = false;
	waiting = null;
}

/**
 * "hatEffectTable" has the id: the client gives each of
 * them the hat screen effect (id + EF_HAT_EFFECT_BASE)
 *
 * @param {number} id the hat effect id
 * @return {boolean}
 */
export function isHatEffect(id) {
	return hatEffectTable.has(Number(id));
}

/**
 * Return all loaded hat effect IDs from `hatEffectTable`.
 *
 * @return {Array<number>}
 */
export function getHatEffectIds() {
	return [...hatEffectTable.keys()];
}

/**
 * Return the raw hatEffectTable JS object entry for an id, or null.
 *
 * @param {number} id
 * @return {object|null}
 */
export function getHatEffect(id) {
	return hatEffectTable.get(Number(id)) || null;
}

/**
 * Return the raw FootPrintEffectTable JS object entry for an id, or null.
 *
 * @param {number} id
 * @return {object|null}
 */
export function getFootprintEffect(id) {
	return footPrintEffectTable.get(Number(id)) || null;
}

/**
 * Runs the callback once hat effects are loaded (or have failed to): now if loaded, else when the load
 * ends. A ZC_EQUIPMENT_EFFECT can come in on login before it is.
 *
 * @param {function} callback
 */
export function whenHatScriptLoaded(callback) {
	if (waiting) {
		waiting.push(callback);
	} else {
		callback();
	}
}

/* ============================================================================
 * Pure JS translations of HatEffect_F functions (hateffect_f.lua)
 * Every getter provides fail-safe defaults for missing entries/properties.
 * ========================================================================== */

/** Function #0: GetHatEfResName(index) */
export function getHatEfResName(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry && isDefined(entry.resourceFileName) ? String(entry.resourceFileName) : '';
}

/** Function #1: GetHatEfPos(index) */
export function getHatEfPos(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? toInt(entry.hatEffectPos, 0) : 0;
}

/** Function #2: GetHatEfPosX(index) */
export function getHatEfPosX(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? toNumber(entry.hatEffectPosX, 0) : 0;
}

/** Function #3: GetHatEffectID(index) */
export function getHatEffectID(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? toInt(entry.hatEffectID, -1) : -1;
}

/** Function #4: IsEffectHatItem(itemID) */
export function isEffectHatItem(itemId) {
	return effectHatItemSet.has(Number(itemId));
}

/** Function #5: IsRenderBeforeCharacter(index) */
export function isRenderBeforeCharacter(id) {
	const entry = hatEffectTable.get(Number(id));
	if (entry && isDefined(entry.hatEffectPos)) {
		return Boolean(entry.isRenderBeforeCharacter);
	}
	return false;
}

/** Function #6: IsIgnoredRidingState(index) */
export function isIgnoredRidingState(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? Boolean(entry.isIgnoreRiding) : false;
}

/** Function #7: IsAdjustPositionWhenShrinkState(index) */
export function isAdjustPositionWhenShrinkState(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? Boolean(entry.isAdjustPositionWhenShrinkState) : false;
}

/** Function #8: IsAdjustSizeWhenShrinkState(index) */
export function isAdjustSizeWhenShrinkState(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? Boolean(entry.isAdjustSizeWhenShrinkState) : false;
}

/** Function #9: IsAttachedToHead(index) */
export function isAttachedToHead(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? Boolean(entry.isAttachedHead) : false;
}

/** Function #10: IsIgnoredRidingState_Include_AttachedToHead(index) */
export function isIgnoredRidingStateIncludeAttachedToHead(id) {
	const entry = hatEffectTable.get(Number(id));
	if (!entry) {
		return false;
	}
	if (entry.isAttachedHead === true) {
		return true;
	}
	return Boolean(entry.isIgnoreRiding);
}

/** Function #11: GetIsEffectPair(index) */
export function getIsEffectPair(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? Boolean(entry.isEffectPair) : false;
}

/** Function #12: GetEffectType(EffectID) */
export function getEffectType(id) {
	const numId = Number(id);
	const hat = hatEffectTable.get(numId);
	if (hat) {
		if (hat.isEffectPair === true) {
			return 2;
		}
		if (isDefined(hat.resourceFileName)) {
			return 0;
		}
		if (isDefined(hat.hatEffectID)) {
			return 1;
		}
	}
	const fp = footPrintEffectTable.get(numId);
	if (fp && isDefined(fp.Type)) {
		return toInt(fp.Type, -1);
	}
	return -1;
}

/** Function #13: GetFootprintPngFile(EffectID) */
export function getFootprintPngFile(id) {
	const fp = footPrintEffectTable.get(Number(id));
	if (fp && isDefined(fp.PngFile_Left) && isDefined(fp.PngFile_Right)) {
		return ['Effect\\' + String(fp.PngFile_Left), 'Effect\\' + String(fp.PngFile_Right)];
	}
	return ['', ''];
}

/** Function #14: GetFootprintPngScale(EffectID) */
export function getFootprintPngScale(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toNumber(fp.Scale, 5) : 5;
}

/** Function #15: GetFootprintPngAplha(EffectID) */
export function getFootprintPngAlpha(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toInt(fp.Aplha, 250) : 250;
}

/** Function #16: GetFootprintPngDuration(EffectID) */
export function getFootprintPngDuration(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toInt(fp.Duration, 10) : 10;
}

/** Function #17: GetFootprintStrFileBottom(EffectID) */
export function getFootprintStrFileBottom(id) {
	const fp = footPrintEffectTable.get(Number(id));
	if (fp && isDefined(fp.StrFile_Bottom_Left) && isDefined(fp.StrFile_Bottom_Right)) {
		return [String(fp.StrFile_Bottom_Left), String(fp.StrFile_Bottom_Right)];
	}
	return ['', ''];
}

/** Function #18: GetFootprintStrFileTop(EffectID) */
export function getFootprintStrFileTop(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return [
		isDefined(fp?.StrFile_Top_Left) ? String(fp.StrFile_Top_Left) : undefined,
		isDefined(fp?.StrFile_Top_Right) ? String(fp.StrFile_Top_Right) : undefined
	];
}

/** Function #19: GetFootprintStrScale(EffectID) */
export function getFootprintStrScale(id) {
	const fp = footPrintEffectTable.get(Number(id));
	if (fp && isDefined(fp.Scale_Bottom) && isDefined(fp.Scale_Top)) {
		return [toNumber(fp.Scale_Bottom, 0.05), toNumber(fp.Scale_Top, 0.05)];
	}
	return [0.05, 0.05];
}

/** Function #20: GetFootprintStrTopHeight(EffectID) */
export function getFootprintStrTopHeight(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toNumber(fp.Height_Top, 0) : 0;
}

/** Function #21: GetFootprintStride(EffectID) */
export function getFootprintStride(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toNumber(fp.Stride, 50) : 50;
}

/** Function #22: GetFootprintStrGap(EffectID) */
export function getFootprintStrGap(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? toNumber(fp.Gap, 2) : 2;
}

/** Function #23: IsFootprintStrAdjustAngle(EffectID) */
export function isFootprintStrAdjustAngle(id) {
	const fp = footPrintEffectTable.get(Number(id));
	return fp ? Boolean(fp.IsAdjustAngle) : false;
}

/** Function #24: GetHatEffectExtraDoramY(index) */
export function getHatEffectExtraDoramY(id) {
	const entry = hatEffectTable.get(Number(id));
	return entry ? toInt(entry.hatEffectExtraDoramY, 0) : 0;
}

/** HatEffect_F functions callable via callHatScript */
const HAT_SCRIPT_GETTERS = Object.freeze({
	GetHatEfResName: id => [getHatEfResName(id)],
	GetHatEfPos: id => [getHatEfPos(id)],
	GetHatEfPosX: id => [getHatEfPosX(id)],
	GetHatEffectID: id => [getHatEffectID(id)],
	IsEffectHatItem: id => [isEffectHatItem(id)],
	IsRenderBeforeCharacter: id => [isRenderBeforeCharacter(id)],
	IsIgnoredRidingState: id => [isIgnoredRidingState(id)],
	IsAdjustPositionWhenShrinkState: id => [isAdjustPositionWhenShrinkState(id)],
	IsAdjustSizeWhenShrinkState: id => [isAdjustSizeWhenShrinkState(id)],
	IsAttachedToHead: id => [isAttachedToHead(id)],
	IsIgnoredRidingState_Include_AttachedToHead: id => [isIgnoredRidingStateIncludeAttachedToHead(id)],
	GetIsEffectPair: id => [getIsEffectPair(id)],
	GetEffectType: id => [getEffectType(id)],
	GetFootprintPngFile: id => getFootprintPngFile(id),
	GetFootprintPngScale: id => [getFootprintPngScale(id)],
	GetFootprintPngAplha: id => [getFootprintPngAlpha(id)],
	GetFootprintPngDuration: id => [getFootprintPngDuration(id)],
	GetFootprintStrFileBottom: id => getFootprintStrFileBottom(id),
	GetFootprintStrFileTop: id => getFootprintStrFileTop(id),
	GetFootprintStrScale: id => getFootprintStrScale(id),
	GetFootprintStrTopHeight: id => [getFootprintStrTopHeight(id)],
	GetFootprintStride: id => [getFootprintStride(id)],
	GetFootprintStrGap: id => [getFootprintStrGap(id)],
	IsFootprintStrAdjustAngle: id => [isFootprintStrAdjustAngle(id)],
	GetHatEffectExtraDoramY: id => [getHatEffectExtraDoramY(id)]
});

function coerceOutputType(type, value) {
	switch (type) {
		case 'd':
			return Math.trunc(Number(value)) | 0;
		case 'l':
			return Number(value);
		case 'b':
			return !!value;
		case 's':
			return String(value);
		default:
			return value;
	}
}

/**
 * Pure JS HatEffect_F lookup (name, "inputs>outputs", inputs...).
 *
 * @param {string} name
 * @param {string} format the inputs' and outputs' types: d integer, l number, s string, b boolean
 * @param {Array<number|string>} inputs
 * @return {Array|null} the results in the outputs' types; null where the function is unknown or not loaded.
 *   The same array is returned for the same call: do not mutate it.
 */
export function callHatScript(name, format, inputs) {
	const getter = Object.prototype.hasOwnProperty.call(HAT_SCRIPT_GETTERS, name) ? HAT_SCRIPT_GETTERS[name] : null;
	if (!hatScriptLoaded || !getter) {
		return null;
	}
	const arg = Array.isArray(inputs) && inputs.length > 0 ? inputs[0] : 0;
	const key = name + '|' + format + '|' + String(arg);
	if (callResultCache.has(key)) {
		return callResultCache.get(key);
	}
	const raw = getter(arg);
	const sep = format.indexOf('>');
	const types = sep >= 0 ? format.slice(sep + 1) : '';
	const results = new Array(types.length);
	for (let index = 0; index < types.length; index++) {
		const value = raw[index];
		results[index] = value === undefined || value === null ? undefined : coerceOutputType(types[index], value);
	}
	Object.freeze(results);
	callResultCache.set(key, results);
	return results;
}

/**
 * Loads hateffectinfo/ Lua tables once at startup into plain JS objects (cached via ParsedTableCache)
 * and cleans up the Lua VM immediately afterward.
 *
 * @param {string} luaPath the client's lua files folder
 * @param {function} onEnd called once loaded, or once it has failed
 */
export async function loadHatEffectInfo(luaPath, onEnd) {
	resetHatEffectInfo();
	const generation = loadGeneration;
	waiting = [];
	const dir = luaPath + 'hateffectinfo/';
	try {
		const loadedFiles = [];
		for (const name of HAT_EFFECT_FILES) {
			// an older client may lack footprinteffectinfo.lub
			try {
				const raw = await loadFile(dir + name);
				if (generation !== loadGeneration) {
					return;
				}
				const buffer = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw;
				if (buffer && buffer.byteLength > 0) {
					loadedFiles.push({ name, path: dir + name, buffer });
				}
			} catch (error) {
				console.warn('[HatEffect] ' + name, error);
			}
		}

		if (generation !== loadGeneration) {
			return;
		}

		if (loadedFiles.length === 0) {
			hatScriptLoaded = true;
			return;
		}

		const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
			lua,
			tableId: 'hatEffectInfo',
			sourceKey: loadedFiles.map(f => f.path),
			buffers: loadedFiles.map(f => f.buffer),
			charpage: 'windows-1252',
			parserVersion: HAT_EFFECT_PARSER_VERSION,
			shouldCache: data => Boolean(data),
			parse: async () => {
				let extracted = null;
				const prevMessageBox = lua.ctx.MessageBox;
				lua.ctx.MessageBox = message => {
					console.warn('[HatEffect] ' + luaString(message));
					return 1;
				};
				lua.ctx.__extractHatEffectData = payload => {
					extracted = JSON.parse(luaString(payload));
					return 1;
				};
				try {
					for (const { name, buffer } of loadedFiles) {
						await runBuffer(name, buffer).catch(error => console.warn('[HatEffect] ' + name, error));
					}
					lua.doStringSync(EXTRACT_HAT_TABLES_LUA);
				} finally {
					clearLuaHatGlobals();
					if (prevMessageBox !== undefined) {
						lua.ctx.MessageBox = prevMessageBox;
					} else {
						delete lua.ctx.MessageBox;
					}
					delete lua.ctx.__extractHatEffectData;
				}
				return extracted;
			}
		});

		if (generation !== loadGeneration) {
			return;
		}

		if (fromCache) {
			console.log('Loaded "' + dir + 'hateffectinfo.lub" from parsed cache.');
		}

		applyHatEffectData(parsed);
	} catch (error) {
		console.error('[HatEffect] load error', error);
	} finally {
		if (generation === loadGeneration) {
			const callbacks = waiting;
			waiting = null;
			if (callbacks) {
				for (const callback of callbacks) {
					callback();
				}
			}
		}
		if (typeof onEnd === 'function') {
			onEnd();
		}
	}
}
