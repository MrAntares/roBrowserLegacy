/**
 * DB/Items/RobeLayer.js
 *
 * Where a robe is drawn among the layers of a character, from the client's lua.
 *
 * The client loads the SprEditInfo files and asks lua each frame:
 * - `_New_DrawOnTop(robe, sex, job, action, frame)` (or the old `DrawOnTop` when the `_New_` files
 *   are missing): false draws the robe before every layer, true draws it right after the body.
 * - `IsTopLayer(robe)` (SpriteRobeName_F): a robe drawn on top goes after every layer instead.
 * - `TB_Layer_Priority.IsHelmRobe(robe)`: the robe is drawn as a headgear, never as a robe.
 *
 * - `querytransparentiteminfo(index)` (transparentItem, CSession::LoadRobeAlpha): each robe's alpha, which
 *   replaces its cells' own alpha (SpriteLayerRenderer::DrawRobe), fixed or swinging between two values.
 *
 * Until the lua is loaded (or with lua turned off) `drawOnTop` returns null and the caller keeps
 * its own guess.
 *
 * The files run in a lua engine of their own: the DB one shares `JOBID` with the skill loaders,
 * which put a table of their own there while these files still need the client's.
 */
import Client from 'Core/Client.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

const DATA_FILES = [
	'skillinfoz/jobinheritlist.lub',
	'datainfo/accessoryid.lub',
	'datainfo/spriterobeid.lub',
	'datainfo/spriterobename_f.lub',
	'datainfo/spriterobename.lub',
	'datainfo/tb_layer_priority.lub',
	'spreditinfo/2dlayerdir_f.lub',
	'spreditinfo/biglayerdir_male.lub',
	'spreditinfo/biglayerdir_female.lub',
	'spreditinfo/smalllayerdir_male.lub',
	'spreditinfo/smalllayerdir_female.lub'
];

const NEW_FILES = [
	'spreditinfo/_new_biglayerdir_male.lub',
	'spreditinfo/_new_biglayerdir_female.lub',
	'spreditinfo/_new_smalllayerdir_male.lub',
	'spreditinfo/_new_smalllayerdir_female.lub'
];

const ALPHA_FILES = ['transparentitem/transparentitem.lub', 'transparentitem/transparentitem_f.lub'];

const state = {
	/** @type {Map<number, {from: number, to: number, period: number}>} CSession::m_robeAlpha */
	robeAlpha: new Map(),
	drawOnTop: null,
	isTopLayer: null,
	isHelmRobe: null,
	onTopCache: new Map(),
	topCache: new Map(),
	helmCache: new Map()
};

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
 * Run one lua buffer in the shared VM
 *
 * @returns {Promise<boolean>} whether it ran
 */
async function runBuffer(path, data) {
	if (!data) {
		return false;
	}
	lua.mountFile(path, data);
	try {
		await lua.doFile(path);
		return true;
	} catch (error) {
		console.warn(`[RobeLayer] ${path}: `, error);
		return false;
	} finally {
		try {
			lua.unmountFile(path);
		} catch (_err) {
			// Ignore cleanup errors
		}
	}
}

function getFunction(vm, name) {
	const value = lua.global.get(name);
	return typeof value === 'function' ? value : null;
}

/**
 * Bind the lua functions the way the client reads them
 *
 * @param {object} vm - wasmoon engine with the files already run
 * @param {boolean} useNew - the `_New_` files loaded
 */
export function bind(useNew) {
	const onTop = getFunction(lua, useNew ? '_New_DrawOnTop' : 'DrawOnTop');
	const isTop = getFunction(lua, 'IsTopLayer');
	const priority = lua.global.get('TB_Layer_Priority');
	const isHelm = priority && typeof priority.IsHelmRobe === 'function' ? priority.IsHelmRobe : null;

	state.drawOnTop = onTop;
	state.isTopLayer = isTop;
	state.isHelmRobe = isHelm;
	state.onTopCache.clear();
	state.topCache.clear();
	state.helmCache.clear();
}

/**
 * Forget the last server's lua: no placement (the caller's own guess) and no robe alpha
 */
export function reset() {
	state.robeAlpha.clear();
	state.drawOnTop = null;
	state.isTopLayer = null;
	state.isHelmRobe = null;
	state.onTopCache.clear();
	state.topCache.clear();
	state.helmCache.clear();
}

/**
 * Load the robe layer lua, in the client's order
 *
 * @param {string} luaPath - DB.LUA_PATH
 * @param {function} onEnd - callback to invoke when loading is complete
 */
export async function load(luaPath, onEnd) {
	reset();

	const newIndexPath = luaPath + 'spreditinfo/_new_2dlayerdir_f.lub';
	const [dataBuffers, newIndexBuffer, alphaBuffers] = await Promise.all([
		Promise.all(DATA_FILES.map(file => fetchFile(luaPath + file))),
		fetchFile(newIndexPath),
		Promise.all(ALPHA_FILES.map(file => fetchFile(luaPath + file)))
	]);
	const newBuffers = newIndexBuffer ? await Promise.all(NEW_FILES.map(file => fetchFile(luaPath + file))) : [];

	await ParsedTableCache.runSerializedForLuaVm(lua, async () => {
		for (let i = 0; i < DATA_FILES.length; i++) {
			await runBuffer(luaPath + DATA_FILES[i], dataBuffers[i]);
		}

		const useNew = await runBuffer(newIndexPath, newIndexBuffer);
		if (useNew) {
			for (let i = 0; i < NEW_FILES.length; i++) {
				await runBuffer(luaPath + NEW_FILES[i], newBuffers[i]);
			}
		}
		bind(useNew);

		for (let i = 0; i < ALPHA_FILES.length; i++) {
			await runBuffer(luaPath + ALPHA_FILES[i], alphaBuffers[i]);
		}
		await readRobeAlpha(onEnd);
	});
	return !!state.drawOnTop;
}

async function readRobeAlpha(onEnd) {
	state.robeAlpha.clear();
	try {
		if (!getFunction(lua, 'querytransparentiteminfo')) {
			return;
		}
		await lua.doString(
			'local t = {} for i = 1, 999 do local r, a, b, p = querytransparentiteminfo(i) ' +
				"if not r or r == 0 then break end t[#t + 1] = r .. ',' .. a .. ',' .. b .. ',' .. p end " +
				"__ROBE_ALPHA = table.concat(t, ' ')"
		);
		let list = lua.global.get('__ROBE_ALPHA');
		if (list instanceof Uint8Array) {
			list = new TextDecoder().decode(list);
		}
		setRobeAlpha(String(list || ''));
	} catch (error) {
		console.warn('[RobeLayer] querytransparentiteminfo', error);
	} finally {
		if (typeof onEnd === 'function') {
			onEnd();
		}
	}
}

/**
 * CSession::LoadRobeAlpha: indexes 1 to 999 until one gives robe 0. Lua gives the four values at once (a JS call
 * of a lua function keeps only the first), so the list is read in lua.
 *
 * @param {function} onEnd - callback to invoke when loading is complete
 */
export async function loadRobeAlpha(onEnd) {
	return ParsedTableCache.runSerializedForLuaVm(lua, () => readRobeAlpha(onEnd));
}

/**
 * @param {string} list "robe,from,to,period" records separated by spaces
 */
export function setRobeAlpha(list) {
	state.robeAlpha.clear();
	for (const record of list.split(' ')) {
		const [robe, from, to, period] = record.split(',').map(Number);
		if (robe) {
			state.robeAlpha.set(robe, { from: from | 0, to: to | 0, period: period | 0 });
		}
	}
}

/**
 * CSession::GetRobeAlpha: the robe's alpha now, a triangle wave between `from` and `to` over `period` ms
 *
 * @param {number} robe
 * @param {number} now ms (timeGetTime)
 * @returns {number|null} 0-255, null for a robe the lua does not list
 */
export function robeAlpha(robe, now) {
	const alpha = state.robeAlpha.get(robe);
	if (!alpha) {
		return null;
	}
	const f = Math.fround;
	const range = Math.abs(alpha.to - alpha.from);
	if (range === 0 || alpha.period <= 0) {
		return alpha.to;
	}
	const base = Math.min(alpha.to, alpha.from);
	const half = Math.trunc(f(alpha.period * 0.5));
	const elapsed = Math.floor(now) % alpha.period;
	const phase = elapsed > half ? alpha.period - elapsed : elapsed;
	const value = Math.trunc(f(f(f(phase / half) * range) + base));
	return Math.min(Math.max(value, 0), 255);
}

function call(fn, cache, key, args, fallback) {
	let value = cache.get(key);
	if (value === undefined) {
		try {
			const result = fn(...args);
			value = Array.isArray(result) ? result[0] : result;
			value = value === undefined || value === null ? fallback : !!value;
		} catch (_error) {
			value = fallback;
		}
		cache.set(key, value);
	}
	return value;
}

/**
 * @returns {boolean|null} whether the robe is drawn after the body (null: no lua)
 */
export function drawOnTop(robe, sex, job, action, frame) {
	if (!state.drawOnTop) {
		return null;
	}
	const key = `${robe}:${sex}:${job}:${action}:${frame}`;
	return call(state.drawOnTop, state.onTopCache, key, [robe, sex, job, action, frame], true);
}

/**
 * @returns {boolean} a robe drawn on top goes after every layer
 */
export function isTopLayer(robe) {
	if (!state.isTopLayer) {
		return false;
	}
	return call(state.isTopLayer, state.topCache, robe, [robe], false);
}

/**
 * @returns {boolean} the robe is drawn as a headgear
 */
export function isHelmRobe(robe) {
	if (!state.isHelmRobe) {
		return false;
	}
	return call(state.isHelmRobe, state.helmCache, robe, [robe], false);
}

/**
 * Where the robe goes this frame, as the client's SpriteLayerRenderer puts it
 *
 * @returns {string|null} 'none', 'first', 'afterBody', 'last', or null without the lua
 */
export function placement(robe, sex, job, action, frame, dead) {
	if (robe <= 0) {
		return 'none';
	}
	if (!state.drawOnTop) {
		return null;
	}
	if (isHelmRobe(robe) || dead) {
		return 'none';
	}
	if (!drawOnTop(robe, sex, job, action, frame)) {
		return 'first';
	}
	return isTopLayer(robe) ? 'last' : 'afterBody';
}

export default {
	load,
	reset,
	bind,
	drawOnTop,
	isTopLayer,
	isHelmRobe,
	placement,
	loadRobeAlpha,
	setRobeAlpha,
	robeAlpha
};
