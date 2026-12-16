/**
 * DB/Skills/SkillDelayList.js
 *
 * The client's SKILL_DELAY_LIST (skillinfoz/skilldelaylist.lub), read by
 * CSession::LoadSkillDelayList for the skill casting info window. Clients
 * from 2025-07-16 ship it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import SkillInfo from 'DB/Skills/SkillInfo.js';
import SKID from 'DB/Skills/SkillConst.js';

/**
 * The client's own column order: g_skillDelayFields.
 */
export const SKILL_DELAY_FIELDS = Object.freeze([
	'SkillCastFixedDelay',
	'SkillCastStatDelay',
	'SkillGlobalPostDelay',
	'SkillSinglePostDelay'
]);

/**
 * SkillFlag bits the window explains under the table.
 */
export const SKILL_DELAY_FLAG = Object.freeze({
	NOREDUCT: 1 << 2,
	DISABLE_FIXEDCASTING_REDUCTION: 1 << 12
});

/**
 * The globals SkillFlag lists name: the client sets them itself before
 * running its Lua (LuaScript::RegisterFunctions), the file never does.
 */
export const SKILL_DELAY_LUA_GLOBALS = Object.freeze({
	SKFLAG_NOREDUCT: SKILL_DELAY_FLAG.NOREDUCT,
	SKFLAG_DISABLE_FIXEDCASTING_REDUCTION: SKILL_DELAY_FLAG.DISABLE_FIXEDCASTING_REDUCTION
});

let _list = null;

/**
 * Keep the table loadLuaValue read from the client file.
 *
 * @param {?Object} json - SKILL_DELAY_LIST as JSON, keyed by skill id
 */
export function setSkillDelayList(json) {
	_list = json && typeof json === 'object' ? json : null;
}

/**
 * Whether the client data has a delay list at all.
 *
 * @returns {boolean}
 */
export function hasSkillDelayList() {
	return _list !== null;
}

/**
 * Lua tables keyed 1..n come back as arrays, others as objects: give
 * [level, value] pairs either way, level counted from 1.
 */
function _levelEntries(value) {
	if (Array.isArray(value)) {
		return value.map((v, i) => [i + 1, v]);
	}
	if (value && typeof value === 'object') {
		return Object.entries(value).map(([k, v]) => [Number(k), v]);
	}
	return [];
}

/**
 * CSession::LoadSkillDelayList: one row per level up to the skill's MaxLv,
 * each holding the four delays (ms) the table gives for it, and the sum of
 * the skill's SkillFlag values.
 *
 * @param {number} skillId
 * @param {{elementalSize?: number}} [options] - the summoned elemental's size
 *   (getElementalSize()), for Elemental Action
 * @returns {{ rows: Array<Object<number, number>>, flag: number }}
 */
export function getSkillDelayList(skillId, { elementalSize = 0 } = {}) {
	const maxLv = SkillInfo[skillId]?.MaxLv | 0;
	const rows = Array.from({ length: Math.max(maxLv, 0) }, () => ({}));
	let flag = 0;

	const entry = _list?.[skillId];
	if (entry && typeof entry === 'object') {
		for (const [, v] of _levelEntries(entry.SkillFlag)) {
			flag += Number(v) || 0;
		}
		SKILL_DELAY_FIELDS.forEach((name, type) => {
			for (const [level, v] of _levelEntries(entry[name])) {
				const index = level - 1;
				if (index >= 0 && index < rows.length) {
					rows[index][type] = Math.trunc(Number(v) || 0);
				}
			}
		});
	}

	// Elemental Action's cooldown is the summoned elemental's size x 3s
	if (skillId === SKID.SO_EL_ACTION) {
		if (!rows.length) {
			rows.push({});
		}
		rows[0][3] = elementalSize * 3000;
	}

	return { rows, flag };
}

/**
 * CSession::GetElementalSize: 1 small, 2 medium, 3 large (and the Elemental
 * Master's spirits), 0 for anything else
 *
 * @param {number} job - the elemental actor's job
 * @return {number}
 */
export function getElementalSize(job) {
	// JT_EL_AGNI_S 2114 .. JT_EL_TERA_L 2125: four elements x S, M, L
	if (job >= 2114 && job <= 2125) {
		return ((job - 2114) % 3) + 1;
	}
	// JT_EM_DILUVIO 20816 .. JT_EM_SERPENS 20820
	if (job >= 20816 && job <= 20820) {
		return 3;
	}
	return 0;
}
