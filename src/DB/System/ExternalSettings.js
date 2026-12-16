/**
 * DB/System/ExternalSettings.js
 *
 * Loads and stores official external settings from
 * data/luafiles514/lua files/service_korea/externalsettings_kr.lub
 * (MaxLevelTable, Level99AuraTable, MaxLevelAuraTable, MakeableRace),
 * matching CSession::LoadExternalSettings in the official client.
 *
 * Falls back to official kRO defaults when the file is absent.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

const EXTERNAL_SETTINGS_PARSER_VERSION = 1;
import { lua } from 'DB/Loaders/LuaRuntime.js';

const DEFAULT_MAX_LEVEL = Object.freeze({
	BaseLevel: 99,
	BaseLevel3rd: 200,
	BaseLevel4th: 275,
	BaseLevelExtend2: 200,
	BaseLevelUpperJob: 200,
	BaseLevelHomun: 275,
	BaseLevelDoram: 200,
	JobLevelNovice: 10,
	JobLevelSuperNovice: 99,
	JobLevelBase: 50,
	JobLevel2nd: 70,
	JobLevel3rd: 70,
	JobLevel4th: 60,
	JobLevelExtend2: 70,
	JobLevelUpperJob: 70,
	JobLevelDoram: 60
});

const DEFAULT_LEVEL99_AURA = Object.freeze({
	Default99LvAura: 200, // EF_LEVEL99
	Default99LvAura_sub: 976, // EF_LEVEL99_ORB1
	Baby99LvAura: 200, // EF_LEVEL99
	Baby99LvAura_sub: 977, // EF_LEVEL99_ORB2
	SecondHigh99LvAura: 0,
	SecondHigh99LvAura_sub: 0,
	Homun99LvAura: 0,
	Homun99LvAura_sub: 0,
	Boss99LvAura_sub: 976 // EF_LEVEL99_ORB1
});

const DEFAULT_MAX_LEVEL_AURA = Object.freeze({
	Default150LvAura: 978, // EF_LEVEL150
	Default150LvAura_sub: 979, // EF_LEVEL150_SUB
	Default160LvAura: 1226, // EF_LEVEL185
	Default160LvAura_sub: 1227, // EF_LEVEL185_SUB
	Default185LvAura: 1226, // EF_LEVEL185
	Default185LvAura_sub: 1227, // EF_LEVEL185_SUB
	MaxLevelEffect4th: 2275, // EF_LEVEL4TH
	MaxLevelEffect4th_sub: 2276, // EF_LEVEL4TH_SUB
	UpperJobMaxLvAura: 1226, // EF_LEVEL185
	UpperJobMaxLvAura_sub: 1227, // EF_LEVEL185_SUB
	HomunMaxLvAura: 2275, // EF_LEVEL4TH
	HomunMaxLvAura_sub: 2276 // EF_LEVEL4TH_SUB
});

const DEFAULT_MAKEABLE_RACE = Object.freeze({
	Doram: true
});

let _maxLevelTable = { ...DEFAULT_MAX_LEVEL };
let _level99AuraTable = { ...DEFAULT_LEVEL99_AURA };
let _maxLevelAuraTable = { ...DEFAULT_MAX_LEVEL_AURA };
let _makeableRace = { ...DEFAULT_MAKEABLE_RACE };
let _loaded = false;

function mergeIntTable(target, source, allowNegative = false) {
	if (!source || typeof source !== 'object') {
		return;
	}
	for (const [key, value] of Object.entries(source)) {
		const num = Number(value);
		if (!Number.isFinite(num)) {
			continue;
		}
		if (!allowNegative && num < 0) {
			continue;
		}
		target[key] = num;
	}
}

function mergeBoolTable(target, source) {
	if (!source || typeof source !== 'object') {
		return;
	}
	for (const [key, value] of Object.entries(source)) {
		if (typeof value === 'boolean') {
			target[key] = value;
		}
	}
}

const ExternalSettings = {
	/**
	 * Reset all tables back to official kRO defaults.
	 */
	reset() {
		_maxLevelTable = { ...DEFAULT_MAX_LEVEL };
		_level99AuraTable = { ...DEFAULT_LEVEL99_AURA };
		_maxLevelAuraTable = { ...DEFAULT_MAX_LEVEL_AURA };
		_makeableRace = { ...DEFAULT_MAKEABLE_RACE };
		_loaded = false;
	},

	/**
	 * Merge parsed tables into ExternalSettings.
	 *
	 * @param {object} parsed
	 */
	apply(parsed) {
		if (!parsed || typeof parsed !== 'object') {
			return;
		}
		mergeIntTable(_maxLevelTable, parsed.MaxLevelTable, false);
		mergeIntTable(_level99AuraTable, parsed.Level99AuraTable, true);
		mergeIntTable(_maxLevelAuraTable, parsed.MaxLevelAuraTable, true);
		mergeBoolTable(_makeableRace, parsed.MakeableRace);
		_loaded = true;
	},

	/**
	 * @return {boolean}
	 */
	isLoaded() {
		return _loaded;
	},

	/**
	 * @param {string} key
	 * @return {number}
	 */
	getMaxLevel(key) {
		return key in _maxLevelTable ? _maxLevelTable[key] : -1;
	},

	/**
	 * @param {string} key
	 * @return {number}
	 */
	getLevel99Aura(key) {
		return key in _level99AuraTable ? _level99AuraTable[key] : -1;
	},

	/**
	 * @param {string} key
	 * @return {number}
	 */
	getMaxLevelAura(key) {
		return key in _maxLevelAuraTable ? _maxLevelAuraTable[key] : -1;
	},

	/**
	 * @param {string} key
	 * @return {boolean}
	 */
	getMakeableRace(key) {
		return Boolean(_makeableRace[key]);
	},

	/**
	 * Return shallow copies of all loaded tables.
	 */
	getTables() {
		return {
			MaxLevelTable: { ..._maxLevelTable },
			Level99AuraTable: { ..._level99AuraTable },
			MaxLevelAuraTable: { ..._maxLevelAuraTable },
			MakeableRace: { ..._makeableRace }
		};
	},

	/**
	 * Extract ExternalSettings tables from a Lua VM instance that has
	 * already executed externalsettings_kr.lub/.lua.
	 *
	 * @param {object} luaInstance Wasmoon Lua instance
	 * @return {object|null}
	 */
	extractFromLua(luaInstance) {
		if (!luaInstance) {
			return null;
		}
		const ctx = luaInstance.ctx;
		let extracted = null;

		ctx.__js_external_settings = jsonStr => {
			const decoded = typeof jsonStr === 'string' ? jsonStr : TextEncoding.decode(jsonStr);
			extracted = JSON.parse(decoded);
			return 1;
		};

		luaInstance.doStringSync(String.raw`
			local function escape_str(str)
				return str:gsub("\\", "\\\\"):gsub("\"", "\\\"")
			end

			local function table_to_json(tbl)
				if type(tbl) ~= "table" then
					return "null"
				end
				local parts = {}
				for k, v in pairs(tbl) do
					if type(k) == "string" then
						if type(v) == "number" then
							table.insert(parts, "\"" .. escape_str(k) .. "\":" .. tostring(v))
						elseif type(v) == "boolean" then
							table.insert(parts, "\"" .. escape_str(k) .. "\":" .. tostring(v))
						end
					end
				end
				return "{" .. table.concat(parts, ",") .. "}"
			end

			local out = "{"
				.. "\"MaxLevelTable\":" .. table_to_json(_G["MaxLevelTable"]) .. ","
				.. "\"Level99AuraTable\":" .. table_to_json(_G["Level99AuraTable"]) .. ","
				.. "\"MaxLevelAuraTable\":" .. table_to_json(_G["MaxLevelAuraTable"]) .. ","
				.. "\"MakeableRace\":" .. table_to_json(_G["MakeableRace"])
				.. "}"
			__js_external_settings(out)
		`);

		if (extracted) {
			ExternalSettings.apply(extracted);
		}
		return extracted;
	}
};

/**
 * Load externalsettings_kr.lub (with .lua fallback) into ExternalSettings.
 *
 * @param {string|string[]} filenames
 * @param {function|null} callback
 * @param {function} onEnd
 */
export function loadExternalSettings(filenames, callback, onEnd) {
	const candidates = Array.isArray(filenames)
		? filenames.slice()
		: [filenames, filenames.replace(/\.lub$/i, '.lua')].filter((v, i, a) => v && a.indexOf(v) === i);

	function tryNext(index) {
		if (index >= candidates.length) {
			if (typeof onEnd === 'function') {
				onEnd(false);
			}
			return;
		}

		const filename = candidates[index];
		Client.loadFile(
			filename,
			async function (file) {
				let success = false;
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (buffer && buffer.byteLength > 0) {
						const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
							lua,
							tableId: 'externalSettings',
							sourceKey: filename,
							buffers: [buffer],
							charpage: 'default',
							parserVersion: EXTERNAL_SETTINGS_PARSER_VERSION,
							shouldCache: data => !!data,
							parse: async () => {
								console.log('Loading file "' + filename + '"...');
								let mounted = false;
								try {
									lua.mountFile(filename, buffer);
									mounted = true;
									await lua.doFile(filename);
									return ExternalSettings.extractFromLua(lua);
								} finally {
									if (mounted) {
										lua.unmountFile(filename);
									}
								}
							}
						});

						if (fromCache) {
							console.log('Loaded "' + filename + '" from parsed cache.');
							if (parsed) {
								ExternalSettings.apply(parsed);
							}
						}

						success = !!parsed;
						if (success) {
							console.log('[ExternalSettings] Loaded MaxLevelTable:', _maxLevelTable);
						}
						if (typeof callback === 'function') {
							callback(parsed);
						}
					}
				} catch (error) {
					console.error('[ExternalSettings] Error loading "' + filename + '":', error);
				}
				if (success) {
					if (typeof onEnd === 'function') {
						onEnd(true);
					}
				} else {
					tryNext(index + 1);
				}
			},
			() => tryNext(index + 1)
		);
	}

	tryNext(0);
}

export default ExternalSettings;
