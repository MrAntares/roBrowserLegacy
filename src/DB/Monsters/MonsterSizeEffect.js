/**
 * DB/Monsters/MonsterSizeEffect.js
 *
 * The client's champion monsters (CChampionMonsterMgr, rodecomp Contents/Monster/ChampionMonsterMgr.cpp):
 * `System\monster_size_effect_new.lub` registers, through AddItem(job, size) and AddEffect(job, effect), a
 * sprite size and effects for some jobs (763 in the 2026-02-19 client: every MVP with the green aura
 * 678-680, many monsters drawn 1.2 times their size).
 *
 * - The size multiplies the sprite's distance scale (CRenderObject::DrawSprite), not its shadow.
 * - The effects play on the actor while it is visible and not cloaked, and are deleted otherwise
 *   (ApplyEffects, on every entry packet and on CGameActor::SetStatusStates).
 *
 * Older clients read `System\monster_size_effect.lub` (sizes only). Without either file nothing changes.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import Client from 'Core/Client.js';
import { getSystemFileCandidates } from 'DB/Loaders/LuaAliases.js';

/**
 * The client's file first, then the one older clients read; with the English
 * Translation Project, each SystemEN copy before its System one
 */
export function getFiles(usingEnglishProject = false) {
	return [
		...getSystemFileCandidates('System/monster_size_effect_new.lub', usingEnglishProject),
		...getSystemFileCandidates('System/monster_size_effect.lub', usingEnglishProject)
	];
}

export const FILES = getFiles(false);

/** @type {Map<number, {size: number, effects: number[]}>} */
const items = new Map();
let loaded = false;

function fetchFile(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		);
	});
}

async function createVm() {
	const wasmUrl = (await import('Vendors/liblua5.1.wasm?url')).default;
	const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
	return CLua.Lua.create({ customWasmUri: wasmUrl });
}

/**
 * CChampionMonsterMgr::AddItem: a job's size (the first one kept, as std::map::insert does)
 *
 * @param {number} job
 * @param {number} size
 */
export function addItem(job, size) {
	if (!items.has(job)) {
		items.set(job, { size: Math.fround(size), effects: [] });
	}
}

/**
 * CChampionMonsterMgr::AddEffect: an effect for a job that has a size (ignored otherwise)
 *
 * @param {number} job
 * @param {number} effect
 */
export function addEffect(job, effect) {
	const item = items.get(job);
	if (item) {
		item.effects.push(effect);
	}
}

/**
 * Forget the last server's table
 */
export function reset() {
	items.clear();
	loaded = false;
}

/**
 * Run the client's file: AddItem and AddEffect as the client registers them, then main()
 *
 * @param {object} [vm] - lua engine, a new one by default
 * @returns {Promise<boolean>} whether a file was read
 */
export async function load(vm, files = FILES) {
	reset();
	let file = null;
	let path = null;
	for (const name of files) {
		file = await fetchFile(name);
		if (file) {
			path = '/' + name;
			break;
		}
	}
	if (!file) {
		return false;
	}
	vm = vm || (await createVm());
	// LuaAddItem / LuaAddEffect: two numbers, answered (ok, message)
	vm.global.set('AddItem', (job, size) => {
		if (typeof job !== 'number' || typeof size !== 'number') {
			return [false, 'argument is must number'];
		}
		addItem(job | 0, size);
		return [true, 'good'];
	});
	vm.global.set('AddEffect', (job, effect) => {
		if (typeof job !== 'number' || typeof effect !== 'number') {
			return [false, 'argument is must number'];
		}
		addEffect(job | 0, effect | 0);
		return [true, 'good'];
	});
	vm.mountFile(path, file);
	try {
		await vm.doFile(path);
		// main() answers (ok, message): a false ok fails the load, as CChampionMonsterMgr::Load
		await vm.doString(
			"local ok, msg = main() if type(msg) ~= 'string' then error('second return value is not string...') end " +
				"if not ok then error('error found :' .. msg) end"
		);
		loaded = true;
	} catch (error) {
		console.warn('[MonsterSizeEffect] ' + path, error);
		reset();
	} finally {
		vm.unmountFile(path);
	}
	return loaded;
}

/**
 * CChampionMonsterMgr::IsChampion
 *
 * @param {number} job
 * @returns {boolean}
 */
export function isChampion(job) {
	return items.has(job);
}

/**
 * CChampionMonsterMgr::GetValue: the job's size, 0 when it has none
 *
 * @param {number} job
 * @returns {number}
 */
export function getSize(job) {
	const item = items.get(job);
	return item ? item.size : 0;
}

/**
 * The job's effects (-1 entries included: they spawn nothing)
 *
 * @param {number} job
 * @returns {number[]}
 */
export function getEffects(job) {
	const item = items.get(job);
	return item ? item.effects : [];
}

/**
 * CChampionMonsterMgr::ApplyEffects: start the job's effects the actor lacks while it is shown and not
 * cloaked, delete them otherwise
 *
 * @param {number} job
 * @param {object} entity - Renderer/Entity
 * @param {object} effectManager - Renderer/EffectManager
 * @param {boolean} shown - render.visible && render.enabled && !IsCloaking(stateFlags)
 */
export function applyEffects(job, entity, effectManager, shown) {
	const effects = getEffects(job);
	if (!entity || !effects.length) {
		return;
	}
	for (const effectId of effects) {
		if (effectId < 0) {
			continue;
		}
		if (!shown) {
			effectManager.remove(null, entity.GID, effectId);
		} else if (!effectManager.has(entity.GID, effectId)) {
			effectManager.spam({ effectId, ownerAID: entity.GID, position: entity.position });
		}
	}
}

/**
 * Takes a champion's effects off with it (the client's effects die with their
 * actor): a dead monster's are not left at the spot where it fell
 */
export function removeEffects(job, gid, effectManager) {
	for (const effectId of getEffects(job)) {
		if (effectId >= 0) {
			effectManager.remove(null, gid, effectId);
		}
	}
}

export function isLoaded() {
	return loaded;
}

export default {
	FILES,
	getFiles,
	load,
	reset,
	addItem,
	addEffect,
	isChampion,
	getSize,
	getEffects,
	applyEffects,
	removeEffects,
	isLoaded
};
