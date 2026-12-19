/**
 * UI/Components/DressRoom/DressRoomLua.js
 *
 * The dress room's lua (lua files/dressroom/dress_f.lub and jobdresslist.lub,
 * which the client runs in its hotkey script), loaded the first time the
 * window opens.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { TABS, filterTabEntries, readEntries, tableName } from './DressRoomData.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';

const FILES = ['dressroom/dress_f.lub', 'dressroom/jobdresslist.lub'];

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
 * @returns {Promise<boolean>} whether the lua is there
 */
export function load() {
	if (_loading && _generation === DB.generation) {
		return _loading;
	}

	const generation = DB.generation;
	_generation = generation;
	_loading = (async () => {
		let ran = 0;
		for (const file of FILES) {
			const path = DB.LUA_PATH + file;
			const data = await fetchFile(path);
			if (!data) {
				console.warn(`[DressRoom] ${path} not found`);
				continue;
			}
			lua.mountFile(path, data);
			try {
				await lua.doFile(path);
				ran++;
			} catch (error) {
				console.warn(`[DressRoom] ${path}: `, error);
			} finally {
				lua.unmountFile(path);
			}
		}
		if (generation !== _generation) {
			return false;
		}
		return ran > 0;
	})();
	return _loading;
}

/**
 * One table's {name, value} rows, flattened in lua so the names keep their bytes
 *
 * @param {string} name - a global table
 * @param {number} [job] - its sub-table, for the body styles
 * @return {Array<{name: string, value: number}>}
 */
function readTable(name, job) {
	if (!lua || !/^\w+$/.test(name)) {
		return [];
	}
	const target = job === undefined ? name : `(${name} or {})[${job | 0}]`;
	const code =
		`local t = ${target} local o = {} if type(t) == "table" then ` +
		'for i = 1, table.maxn(t) do local p = t[i] if type(p) ~= "table" or p[1] == nil then break end ' +
		'o[#o + 1] = tostring(p[1]) .. "\\2" .. tostring(p[2] or 0) end end return table.concat(o, "\\1")';
	try {
		const bytes = lua.doStringSync(code);
		const text = bytes instanceof Uint8Array ? TextEncoding.decode(bytes) : String(bytes || '');
		if (!text) {
			return [];
		}
		// as lua has it: rows from 1, each {name, value}
		const table = {};
		text.split('\x01').forEach((row, index) => {
			const [label, value] = row.split('\x02');
			table[index + 1] = { 1: label, 2: Number(value) };
		});
		return readEntries(table);
	} catch (error) {
		console.warn(`[DressRoom] ${name}: `, error);
		return [];
	}
}

/**
 * UISecondCostumeWnd::LoadLists for a character
 *
 * @param {number} sex - 0 female, 1 male
 * @param {number} job - the job shown (CSession::GetDisplayJob)
 * @return {Array<Array<{name: string, value: number}>>} one list per tab
 */
export function lists(sex, job) {
	const doram = DB.isDoram(job);
	return TABS.map(tab =>
		filterTabEntries(readTable(tableName(tab.table, sex), tab.byJob ? job : undefined), tab, doram)
	);
}

export default { load, lists };
