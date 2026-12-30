/**
 * Renderer/Entity/EntityAura.js
 *
 * The max level aura of an entity, as the official client picks and plays it
 * (the AM_MAKE_LEVEL*_EFFECT messages):
 * the job's group and its max base level give the
 * aura; the aura is two effects of the client's effect family (the main one
 * and its _sub), played by ClientEffectRenderer.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Gulfaraz Rahman
 *
 * @typedef {Object} TMapPreferencesAura
 * @prop {number} aura - 0: no aura, 1: only the sub effect, 2: both (the client's full aura option)
 */

import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';
import ClientEffectRenderer from 'Renderer/Effects/RagEffect/ClientEffectRenderer.js';
import { bindRagEffects } from 'Renderer/Effects/RagEffect/RagEffectEngine.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';
import /** @type {TMapPreferencesAura} */ MapPreferences from 'Preferences/Map.js';
import Configs from 'Core/Configs.js';
import ExternalSettings from 'DB/System/ExternalSettings.js';

/**
 * The client's ExternalSettings tables (data/luafiles514/lua files/service_korea/ExternalSettings_kr.lub of
 * the client the auras were compared with). A server config may override any key: { aura: { BaseLevel: 99 } }.
 * An aura id of 0 keeps the client's default for it.
 */
const DEFAULT_SETTINGS = {
	// MaxLevelTable
	BaseLevel: 99,
	BaseLevel3rd: 200,
	BaseLevel4th: 275,
	BaseLevelExtend2: 200,
	BaseLevelUpperJob: 200,
	BaseLevelHomun: 275,
	BaseLevelDoram: 200,
	// Level99AuraTable
	Default99LvAura: EF.EF_LEVEL99,
	Default99LvAura_sub: EF.EF_LEVEL99_ORB1,
	Baby99LvAura: EF.EF_LEVEL99,
	Baby99LvAura_sub: EF.EF_LEVEL99_ORB2,
	SecondHigh99LvAura: 0,
	SecondHigh99LvAura_sub: 0,
	Homun99LvAura: 0,
	Homun99LvAura_sub: 0,
	// MaxLevelAuraTable
	Default150LvAura: EF.EF_LEVEL150,
	Default150LvAura_sub: EF.EF_LEVEL150_SUB,
	Default160LvAura: EF.EF_LEVEL185,
	Default160LvAura_sub: EF.EF_LEVEL185_SUB,
	Default185LvAura: EF.EF_LEVEL185,
	Default185LvAura_sub: EF.EF_LEVEL185_SUB,
	MaxLevelEffect4th: EF.EF_LEVEL4TH,
	MaxLevelEffect4th_sub: EF.EF_LEVEL4TH_SUB,
	HomunMaxLvAura: EF.EF_LEVEL4TH,
	HomunMaxLvAura_sub: EF.EF_LEVEL4TH_SUB
};

/**
 * The tables of the client's own ExternalSettings_kr.lub, once DBLoadPlan has read it (the defaults above
 * stand for a client without the file)
 *
 * @returns {object} the keys of DEFAULT_SETTINGS the lua sets
 */
export function luaSettings() {
	const out = {};
	if (!ExternalSettings.isLoaded()) {
		return out;
	}
	for (const key of Object.keys(DEFAULT_SETTINGS)) {
		const value = key.startsWith('BaseLevel')
			? ExternalSettings.getMaxLevel(key)
			: key.includes('99LvAura')
				? ExternalSettings.getLevel99Aura(key)
				: ExternalSettings.getMaxLevelAura(key);
		if (value >= 0) {
			out[key] = value;
		}
	}
	return out;
}

/** the client's job ids the groups below use */
const JT = {
	SUPERNOVICE: 23,
	MON_BEGIN: 1000,
	TREASURE_BOX1: 1324,
	TREASURE_BOX40: 1363,
	SHECIL: 1638,
	G_TREASURE_BOX: 1732,
	TREASURE_BOX41: 1938,
	TREASURE_BOX_I: 1955,
	MONSTER_LAST: 3999,
	JOB_2004_BEGIN: 4000,
	NOVICE_B: 4023,
	THIEF_B: 4029,
	KNIGHT_B: 4030,
	CHICKEN2_B: 4044,
	SUPERNOVICE_B: 4045,
	RUNE_KNIGHT: 4054,
	RUNE_KNIGHT_B: 4096,
	MADOGEAR_B: 4112,
	PORING_SNOVICE: 4128,
	PORING_NOVICE_B: 4158,
	PORING_SNOVICE_B: 4172,
	DOG_CHASER_B: 4182,
	SUPERNOVICE2: 4190,
	SUPERNOVICE2_B: 4191,
	PORING_SNOVICE2: 4192,
	PORING_SNOVICE2_B: 4193,
	SHEEP_PRIEST_B: 4194,
	PIG_BLACKSMITH_B: 4196,
	PIG_MECHANIC_B: 4205,
	LION_CRUSADER_B: 4210,
	DO_SUMMONER_B: 4220,
	NINJA_B: 4222,
	STAR2_B: 4238,
	DRAGON_KNIGHT: 4252,
	FOURTH_JOB_END: 4299,
	SKY_EMPEROR: 4302,
	UPPER_EXTENDED_JOB2_END: 4330,
	ALITEA: 4355,
	ALITEA_RIDING: 4360,
	MER_LIF: 6001,
	MER_VANILMIRTH_H2: 6016,
	MER_EIRA: 6048,
	MER_ELEANOR: 6052,
	EXTENDED_JOB_NAME_START: 20021,
	EXTENDED_JOB_NAME_END: 32000
};

// Third-job group two: third jobs and their mounts (besides RUNE_KNIGHT..MADOGEAR_B)
const TREE_GROUP_TWO = new Set([
	4120, 4127, 4129, 4132, 4133, 4140, 4143, 4148, 4151, 4173, 4174, 4175, 4176, 4177, 4178, 4179, 4180, 4182, 4197,
	4198, 4201, 4202, 4205, 4206, 4208, 4209
]);
// Expanded jobs
const EXPANDED = new Set([
	4211, 4212, 4213, 4214, 4215, 4216, 4223, 4224, 4229, 4231, 4232, 4237, 4239, 4240, 4241, 4242, 4243, 4244, 4245,
	4246, 4247, 4248, 4302, 4303, 4304, 4305, 4306, 4307, 4308, 4309, 4310, 4311, 4312, 4313, 4314, 4315, 4316, 4353,
	4354, 4359
]);
// Doram jobs
const DORAM = new Set([4217, 4218, 4219, 4220, 4221, 4308, 4315]);
// The baby jobs' single ids
const BABY = new Set([
	JT.SUPERNOVICE_B,
	JT.SUPERNOVICE2_B,
	JT.PORING_SNOVICE2_B,
	JT.DO_SUMMONER_B,
	4241,
	4242,
	4244,
	4247,
	4248,
	4352,
	4354
]);

const isTreeGroupTwo = job => (job >= JT.RUNE_KNIGHT && job <= JT.MADOGEAR_B) || TREE_GROUP_TWO.has(job);
const isTreeGroupThree = job =>
	(job >= JT.DRAGON_KNIGHT && job <= JT.FOURTH_JOB_END) ||
	(job >= JT.SKY_EMPEROR && job <= JT.UPPER_EXTENDED_JOB2_END - 1) ||
	job === JT.ALITEA ||
	job === JT.ALITEA_RIDING;
const isSuperNovice2 = job =>
	job === JT.SUPERNOVICE2 || job === JT.SUPERNOVICE2_B || job === JT.PORING_SNOVICE2 || job === JT.PORING_SNOVICE2_B;
const isSuperNovice = job =>
	job === JT.SUPERNOVICE || job === JT.SUPERNOVICE_B || job === JT.PORING_SNOVICE || job === JT.PORING_SNOVICE_B;
const isMercenary = job =>
	(job >= JT.MER_LIF && job <= JT.MER_VANILMIRTH_H2) || (job >= JT.MER_EIRA && job <= JT.MER_ELEANOR);
const isNewMercenary = job => job >= JT.MER_EIRA && job <= JT.MER_ELEANOR;
const isBaby = job =>
	(job >= JT.NOVICE_B && job <= JT.THIEF_B) ||
	(job >= JT.KNIGHT_B && job <= JT.CHICKEN2_B) ||
	(job >= JT.RUNE_KNIGHT_B && job <= JT.MADOGEAR_B) ||
	(job >= JT.PORING_NOVICE_B && job <= JT.DOG_CHASER_B) ||
	(job >= JT.SHEEP_PRIEST_B && job <= JT.PIG_BLACKSMITH_B) ||
	(job >= JT.PIG_MECHANIC_B && job <= JT.LION_CRUSADER_B) ||
	(job >= JT.NINJA_B && job <= JT.STAR2_B) ||
	BABY.has(job);
const isMonsterClass = job =>
	(job > JT.MON_BEGIN && job < JT.MONSTER_LAST) ||
	(job >= JT.EXTENDED_JOB_NAME_START && job <= JT.EXTENDED_JOB_NAME_END - 1);

const pick = (value, fallback) => (value > 0 ? value : fallback);

/**
 * The aura for AM_MAKE_LEVEL*_EFFECT: the aura's [main, sub] effect ids, or null
 *
 * @param {number} job
 * @param {number} level base level
 * @param {object} s settings (DEFAULT_SETTINGS)
 * @return {Array<number>|null}
 */
export function maxLevelAura(job, level, s = DEFAULT_SETTINGS) {
	const level185 = () => [pick(s.Default185LvAura, EF.EF_LEVEL185), pick(s.Default185LvAura_sub, EF.EF_LEVEL185_SUB)];
	const level160 = () => [pick(s.Default160LvAura, EF.EF_LEVEL160), pick(s.Default160LvAura_sub, EF.EF_LEVEL160_SUB)];
	if (isTreeGroupTwo(job)) {
		return level === s.BaseLevel3rd ? level185() : null;
	}
	if (isTreeGroupThree(job)) {
		return level === s.BaseLevel4th ? [s.MaxLevelEffect4th, s.MaxLevelEffect4th_sub] : null;
	}
	if (isSuperNovice2(job)) {
		return level === s.BaseLevelExtend2 ? level160() : null;
	}
	if (EXPANDED.has(job)) {
		return level === s.BaseLevelUpperJob ? level160() : null;
	}
	if (isMercenary(job)) {
		if (level === s.BaseLevelHomun) {
			return [pick(s.HomunMaxLvAura, EF.EF_LEVEL150), pick(s.HomunMaxLvAura_sub, EF.EF_LEVEL150_SUB)];
		}
		return level === s.BaseLevel && !isNewMercenary(job) ? level99(job, s) : null;
	}
	if (DORAM.has(job)) {
		return level === s.BaseLevelDoram ? level160() : null;
	}
	return level === s.BaseLevel ? level99(job, s) : null;
}

/** AM_MAKE_LEVEL99_EFFECT */
function level99(job, s) {
	if (isMonsterClass(job)) {
		return null;
	}
	if (
		(job >= JT.TREASURE_BOX1 && job <= JT.TREASURE_BOX40) ||
		(job >= JT.TREASURE_BOX41 && job <= JT.TREASURE_BOX_I) ||
		job === JT.G_TREASURE_BOX
	) {
		return null;
	}
	let first = pick(s.Default99LvAura, EF.EF_LEVEL99);
	let second = pick(s.Default99LvAura_sub, EF.EF_LEVEL99_ORB1);
	if (isBaby(job)) {
		first = pick(s.Baby99LvAura, first);
		second = pick(s.Baby99LvAura_sub, second);
	} else if (job > JT.JOB_2004_BEGIN || isSuperNovice(job)) {
		first = pick(s.SecondHigh99LvAura, first);
		second = pick(s.SecondHigh99LvAura_sub, second);
	} else if (isMercenary(job)) {
		first = pick(s.Homun99LvAura, first);
		second = pick(s.Homun99LvAura_sub, second);
	} else if (job >= JT.SHECIL) {
		return null;
	}
	return [first, second];
}

/**
 * Aura class — the entity's max level aura
 *
 * @class Aura
 * @property {Array<number>|null} effects the effect ids playing, or null
 * @property {Entity} entity Attached entity reference
 */
class Aura {
	constructor(entity) {
		this.effects = null;
		this.entity = entity;
	}

	get isLoaded() {
		return !!this.effects;
	}

	/**
	 * Show the aura the entity qualifies for now (or none)
	 */
	load(effectManager) {
		const server = Configs.getServer();
		const settings = Object.assign({}, DEFAULT_SETTINGS, luaSettings(), server && server.aura);
		const entity = this.entity;
		// the client's hide aura option, and an entity hidden, cloaked or out of sight
		const aura =
			MapPreferences.aura > 0 && entity.isVisible() ? maxLevelAura(entity._job, entity.clevel, settings) : null;
		// without the full aura option only the sub effect plays
		const wanted = aura && (MapPreferences.aura >= 2 ? aura : [aura[1]]).filter(id => id > 0);
		if (String(wanted || '') === String(this.effects || '')) {
			return;
		}
		if (this.effects) {
			this.remove(effectManager);
		}
		if (!wanted || !wanted.length) {
			return;
		}
		bindRagEffects(effectManager);
		const startTick = Date.now();
		const dispatched = [];
		for (const effectId of wanted) {
			const resolved = EffectRegistry.resolve(effectId);
			if (resolved.type === 'CEFFECT') {
				const Params = {
					effect: { type: 'CEFFECT', fallback: resolved.fallback },
					Inst: { effectID: effectId, position: entity.position, startTick },
					Init: { ownerAID: entity.GID, ownerEntity: entity, position: entity.position }
				};
				const renderer = new ClientEffectRenderer(Params);
				if (renderer.needCleanUp && !renderer.spawned) {
					if (effectManager.spamFallback(Params)) {
						dispatched.push(effectId);
					}
				} else {
					effectManager.add(renderer, Params);
					dispatched.push(effectId);
				}
			} else if (
				effectManager.spam({
					effectId,
					ownerAID: entity.GID,
					ownerEntity: entity,
					position: entity.position,
					startTick,
					persistent: true,
					ignoreEffectPref: true
				})
			) {
				dispatched.push(effectId);
			}
		}
		this.effects = dispatched.length ? dispatched : null;
		this.effectManager = dispatched.length ? effectManager : null;
	}

	/**
	 * Hide aura
	 *
	 * @param {object} [effectManager] - the one the aura was loaded with when not given (Entity.clean)
	 */
	remove(effectManager) {
		const manager = effectManager || this.effectManager;
		if (this.effects && manager) {
			manager.remove(null, this.entity.GID, this.effects);
		}
		this.free();
	}

	/**
	 * Forget the aura (its effects went with the map)
	 */
	free() {
		this.effects = null;
		this.effectManager = null;
	}
}
/**
 * Export
 */
export default function init() {
	this.aura = new Aura(this);
}
