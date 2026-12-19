/**
 * UI/Components/StylingShop/StylingShopLua.js
 *
 * The stylist's lua (lua files/stylingshop/stylingshopinfo_f.lub and stylingshopinfo.lub, which
 * the client runs in its hotkey script), loaded the first time the window opens.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';

const FILES = ['stylingshop/stylingshopinfo_f.lub', 'stylingshop/stylingshopinfo.lub'];

let _loading = null;
let _generation = -1; // DB.generation the lua was loaded from

function fetchFile(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		);
	});
}

/**
 * Load the lua once for the client's data, again after a server switch reloads it
 *
 * @returns {Promise<boolean>} whether the functions are there
 */
export function load() {
	if (_loading && _generation === DB.generation) {
		return _loading;
	}

	const generation = DB.generation;
	_generation = generation;
	_loading = (async () => {
		for (const file of FILES) {
			const path = DB.LUA_PATH + file;
			const data = await fetchFile(path);
			if (!data) {
				console.warn(`[StylingShop] ${path} not found`);
				continue;
			}
			lua.mountFile(path, data);
			try {
				await lua.doFile(path);
			} catch (error) {
				console.warn(`[StylingShop] ${path}: `, error);
			} finally {
				lua.unmountFile(path);
			}
		}
		if (generation !== _generation) {
			return false;
		}
		return typeof lua.global.get('StylingShop_GetSizeInTable') === 'function';
	})();
	return _loading;
}

function luaValue(value) {
	if (typeof value === 'number') {
		return String(value | 0);
	}
	return '"' + String(value).replace(/[^\w]/g, '') + '"';
}

function jsValue(text) {
	if (text === 'nil') {
		return null;
	}
	if (text === 'true' || text === 'false') {
		return text === 'true';
	}
	const number = Number(text);
	return Number.isNaN(number) ? text : number;
}

/**
 * Run one of the StylingShop_* functions, as CLuaScript::Call does
 *
 * @param {string} name
 * @param {...(number|string)} args
 * @returns {Array} its results (lua's nil as null), none if the lua is not there
 */
export function call(name, ...args) {
	if (!lua || !/^StylingShop_\w+$/.test(name)) {
		return [];
	}
	const code =
		`local r = {${name}(${args.map(luaValue).join(',')})} local o = {} ` +
		'for i = 1, table.maxn(r) do o[i] = tostring(r[i]) end return table.concat(o, "\\1")';
	try {
		let text = lua.doStringSync(code);
		if (text instanceof Uint8Array) {
			text = new TextDecoder().decode(text);
		}
		return text ? String(text).split('\x01').map(jsValue) : [];
	} catch (error) {
		console.warn(`[StylingShop] ${name}: `, error);
		return [];
	}
}

export default { load, call };
