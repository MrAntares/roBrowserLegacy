import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import Client from 'Core/Client.js';

/**
 * The client's hat effects and costume footprints are its Lua: hateffectinfo/ (HatEFID,
 * hatEffectTable, FootPrintEffectTable) and HatEffect_F's functions over them. The effect runtime asks
 * HatEffect_F through CLuaScript::Call (callHatScript) and draws them as the client does
 * (StatusChange.js equipmentEffect, CEZ2STRScreenEffect, CFootprintEffect, CFootprintStrEffect).
 */

/** HatEffect_F's functions the effect runtime calls */
const HAT_SCRIPT_FUNCTIONS = new Set([
	'GetEffectType',
	'GetHatEffectID',
	'GetHatEfResName',
	'GetHatEfPos',
	'GetHatEfPosX',
	'IsRenderBeforeCharacter',
	'IsAttachedToHead',
	'IsIgnoredRidingState_Include_AttachedToHead',
	'IsAdjustSizeWhenShrinkState',
	'IsAdjustPositionWhenShrinkState',
	'GetFootprintPngFile',
	'GetFootprintPngScale',
	'GetFootprintPngAplha',
	'GetFootprintPngDuration',
	'GetFootprintStride',
	'GetFootprintStrFileBottom',
	'GetFootprintStrFileTop',
	'GetFootprintStrScale',
	'GetFootprintStrTopHeight',
	'GetFootprintStrGap',
	'IsFootprintStrAdjustAngle'
]);

/** in the order they read each other: HatEFID, then the tables, then HatEffect_F */
const HAT_EFFECT_FILES = ['hateffectids.lub', 'hateffectinfo.lub', 'footprinteffectinfo.lub', 'hateffect_f.lub'];

let hatScriptLoaded = false;
/** CLuaScript::TableKeys("hatEffectTable") */
const hatEffectKeys = new Set();
/**
 * HatEffect_F's functions are lookups in tables that never change once loaded, and the hat effects ask
 * some of them every frame (CEZ2STRScreenEffect's head offset): each answer is worked out in Lua once
 */
const answers = new Map();
/** whenHatScriptLoaded's callbacks waiting for the load */
let waiting = [];

/**
 * CLuaScript::TableKeys("hatEffectTable") has the id: EffectLists::RegisterAllocators gives each of
 * them CEZ2STRScreenEffect (id + EF_HAT_EFFECT_BASE)
 *
 * @param {number} id the hat effect id
 * @return {boolean}
 */
export function isHatEffect(id) {
	return hatEffectKeys.has(Number(id));
}

/**
 * Runs the callback once HatEffect_F is loaded (or has failed to): now if it is, else when the load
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

/**
 * CLuaScript::Call(name, "inputs>outputs", inputs...) on HatEffect_F
 *
 * @param {string} name
 * @param {string} format the inputs' and outputs' types: d integer, l number, s string, b boolean
 * @param {Array<number|string>} inputs
 * @return {Array|null} the results in the outputs' types (undefined where Lua gave nil); null where the
 *   function is none of these, or is not loaded. The same array for the same call: do not change it.
 */
export function callHatScript(name, format, inputs) {
	if (!hatScriptLoaded || !HAT_SCRIPT_FUNCTIONS.has(name)) {
		return null;
	}
	const key = name + '|' + format + '|' + inputs.join(',');
	if (answers.has(key)) {
		return answers.get(key);
	}
	const answer = askHatScript(name, format, inputs);
	answers.set(key, answer);
	return answer;
}

function askHatScript(name, format, inputs) {
	const args = inputs.map(value => (typeof value === 'number' ? String(value) : JSON.stringify(String(value))));
	const called = lua.doStringSync(`
		if type(${name}) ~= 'function' then
			__hatScriptResults = nil
			return false
		end
		__hatScriptResults = { ${name}(${args.join(', ')}) }
		return true
	`);
	if (!called) {
		return null;
	}
	const types = format.slice(format.indexOf('>') + 1);
	const results = [];
	for (let index = 0; index < types.length; index++) {
		const value = lua.doStringSync(`return __hatScriptResults[${index + 1}]`);
		results.push(value === undefined || value === null ? undefined : hatScriptValue(types[index], value));
	}
	return results;
}

function hatScriptValue(type, value) {
	switch (type) {
		case 'd':
			return Math.trunc(Number(value)) | 0;
		case 'l':
			return Number(value);
		case 'b':
			return !!value;
		case 's':
			return luaString(value);
		default:
			return value;
	}
}

/** wasmoon gives Lua strings as bytes in the client's codepage */
function luaString(value) {
	return typeof value === 'string' ? value : TextEncoding.decode(value);
}

function loadFile(path) {
	return new Promise((resolve, reject) => Client.loadFile(path, resolve, reject));
}

async function runBuffer(name, buffer) {
	lua.mountFile(name, buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer);
	try {
		await lua.doFile(name);
	} finally {
		try {
			lua.unmountFile(name);
		} catch (_err) {
			// Ignore cleanup errors so original Lua error is never masked
		}
	}
}

/**
 * Loads hateffectinfo/ into the DB Lua VM, as the client's CSession::InitHatEffect does
 *
 * @param {string} luaPath the client's lua files folder
 * @param {function} onEnd called once loaded, or once it has failed
 */
export async function loadHatEffectInfo(luaPath, onEnd) {
	const path = luaPath + 'hateffectinfo/';
	try {
		const loadedFiles = [];
		for (const name of HAT_EFFECT_FILES) {
			// an older client may lack one (footprinteffectinfo, hateffect_f): Call then answers nothing
			try {
				const buffer = await loadFile(path + name);
				loadedFiles.push({ name, buffer });
			} catch (error) {
				console.warn('[HatEffect] ' + name, error);
			}
		}

		await ParsedTableCache.runSerializedForLuaVm(lua, async () => {
			lua.ctx.MessageBox = message => {
				console.warn('[HatEffect] ' + luaString(message));
				return 1;
			};
			for (const { name, buffer } of loadedFiles) {
				await runBuffer(name, buffer).catch(error => console.warn('[HatEffect] ' + name, error));
			}
			const keys = lua.doStringSync(`
				local keys = {}
				for id in pairs(hatEffectTable or {}) do
					keys[#keys + 1] = id
				end
				return table.concat(keys, ',')
			`);
			for (const id of luaString(keys || '').split(',')) {
				if (id !== '') {
					hatEffectKeys.add(Number(id));
				}
			}
		});
		hatScriptLoaded = true;
	} catch (error) {
		console.error('[HatEffect] load error', error);
	} finally {
		const callbacks = waiting;
		waiting = null;
		for (const callback of callbacks) {
			callback();
		}
		if (typeof onEnd === 'function') {
			onEnd();
		}
	}
}
