/**
 * Renderer/Effects/EffectPreload.js
 *
 * The client loads an effect's .str, textures and sprites synchronously when it spawns it, so even the first
 * cast of a skill in a session starts on its first frame. roBrowser loads them asynchronously, and a skill's
 * first cast started late by its load time (Meltdown ~150 ms, Shinkiro's skills 400-900 ms). The player's
 * skills' effect files are loaded in the background when the skill list arrives, so they are ready by the
 * first cast.
 */

import Client from 'Core/Client.js';
import EffectDB from 'DB/Effects/EffectTable.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';
import SkillEffect from 'DB/Skills/SkillEffect.js';
import CAST_AURA from 'DB/Skills/CastAuraTable.js';
import Preferences from 'Preferences/Map.js';
import { PreloadResource } from 'Renderer/Effects/RagEffect/CppRuntime.js';

/** files loaded at once */
const CONCURRENCY = 4;

/** files already asked for in this page session */
const _requested = new Set();
const _queue = [];
let _active = 0;

const EFFECT_FOLDER = 'data/texture/effect/';
const SPRITE_FOLDER = 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/';

/**
 * The effect ids a skill row names: every field whose name has "effect" in it, numbers and effect names,
 * arrays and by-level arrays included
 *
 * @param {object} row - a SkillEffect row
 * @returns {Array<number|string>}
 */
export function rowEffectIds(row) {
	const ids = [];
	const collect = value => {
		if (Array.isArray(value)) {
			value.forEach(collect);
		} else if (typeof value === 'number' || typeof value === 'string') {
			ids.push(value);
		} else if (value && typeof value === 'object') {
			Object.values(value).forEach(collect);
		}
	};
	for (const key in row) {
		if (/effect/i.test(key)) {
			collect(row[key]);
		}
	}
	return ids;
}

/**
 * The files an effect id loads as EffectManager spawns it
 *
 * @param {number|string} id
 * @param {boolean} minimal - "minimise effects" is on
 * @returns {Array<{file: string, texturePath?: string}>}
 */
export function effectFiles(id, minimal) {
	const files = [];
	for (const effect of EffectRegistry.getRenderableRows(EffectDB, id)) {
		if (effect.type === 'STR' && effect.file && !effect.rand) {
			const name = minimal && effect.min ? effect.min : effect.file;
			files.push({ file: 'data/texture/effect/' + name + '.str', texturePath: effect.texturePath || '' });
		} else if (effect.type === 'SPR' && effect.file) {
			files.push({ file: SPRITE_FOLDER + effect.file + '.spr' }, { file: SPRITE_FOLDER + effect.file + '.act' });
		}
	}
	return files;
}

/**
 * The files a skill's effects load
 *
 * @param {number} skillId
 * @param {boolean} minimal
 * @returns {Array<{file: string, texturePath?: string}>}
 */
export function skillFiles(skillId, minimal) {
	const ids = SkillEffect[skillId] ? rowEffectIds(SkillEffect[skillId]) : [];
	if (CAST_AURA[skillId] > 0) {
		ids.push(CAST_AURA[skillId]);
	}
	return ids.flatMap(id => effectFiles(id, minimal));
}

function next() {
	while (_active < CONCURRENCY && _queue.length) {
		const { file, texturePath } = _queue.shift();
		_active++;
		const done = () => {
			_active--;
			next();
		};
		if (!file.endsWith('.str')) {
			Client.loadFile(file, done, done);
			continue;
		}
		// both players of a .str: roBrowser's StrEffect (Client's parse and its materials) and the converted
		// STR particle (the resource manager's parse and the texture manager's textures)
		Client.loadFile(
			file,
			() => PreloadResource(file.slice(EFFECT_FOLDER.length).replace(/\//g, '\\')).then(done, done),
			done,
			{ texturePath }
		);
	}
}

/**
 * Load the effect files of the player's skills in the background
 *
 * @param {Array<{SKID: number}>} skills - the skill list (ZC_SKILLINFO_LIST)
 */
export function preloadSkills(skills) {
	const minimal = !!Preferences.mineffect;
	for (const skill of skills || []) {
		for (const entry of skillFiles(skill.SKID, minimal)) {
			if (!_requested.has(entry.file)) {
				_requested.add(entry.file);
				_queue.push(entry);
			}
		}
	}
	next();
}

export default { preloadSkills };
