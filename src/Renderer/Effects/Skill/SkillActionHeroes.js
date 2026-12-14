/**
 * Renderer/Effects/Skill/SkillActionHeroes.js
 *
 * The Hyper Novice's (HN_) skill actions, kept in the client's Contents/Skills/SkillInfo.cpp: the motions of its
 * strikes (58) and spells (59), and
 * - Hells Drive: a scatter of 3 to 9 (by level) bottoms and blasts round the caster, on a grid shuffled by row and
 *   column, 32 ms apart;
 * - Jack Frost Nova: the dummy effect where it is cast; Meteor Storm Buster: its four effects on the cell;
 *   Jupitel Thunder Storm: the begin-spell and the storm from the caster to the target;
 * - Spiral Pierce Max: its aura (and floor, unless effects are minimised) on the caster, the pierce on the map
 *   there turned toward the target;
 * - the buffs and strikes: Breaking Limit, Rule Break, Overcoming Crisis, Double Bowling Bash, Mega Sonic Blow,
 *   Shield Chain Rush, Napalm Vulcan Strike.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSkillInfoDiff.test.js, with SkillActionFourthJobs.js and SkillActionMonsters.js).
 */

import { CSkillAction, RandomInRange, SpawnAt } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vcopy } from '../RagEffect/CppRuntime.js';
import { ez2str, launchEffect, minimizedEffects, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

/** the Hyper Novice's motions: its strikes and its spells */
const ATTACK_MOTION_STRIKE = 58;
const ATTACK_MOTION_SPELL = 59;

/** Hells Drive: 32 ms between its blasts, 5 apart on its grid */
const HELLS_DRIVE_INTERVAL = 32;
const HELLS_DRIVE_STEP = 5.0;

/** Jack Frost Nova's dummy effect: its argument, the level over 24 */
const JACK_FROST_LEVEL_DIVISOR = 24;

class CSkillAction_HN_BREAKINGLIMIT extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('breakinglimit'));
		}
	}
}

class CSkillAction_HN_RULEBREAK extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('rulebreak'));
		}
	}
}

class CSkillAction_HN_OVERCOMING_CRISIS extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('overcoming_crisis'));
			spawnOn(source, ez2str.EffectId('overcoming_crisis_bottom'));
		}
	}
}

class CSkillAction_HN_DOUBLEBOWLINGBASH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('double_bowlingbash'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			launchEffect(target, EF.EF_BOWLINGBASH);
		}
	}
}

class CSkillAction_HN_MEGA_SONIC_BLOW extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			launchEffect(source, EF.EF_SONICBLOW);
			spawnOn(source, ez2str.EffectId('mega_sonic_blow'));
		}
	}
}

class CSkillAction_HN_SHIELD_CHAIN_RUSH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('shield_chain_rush'));
		}
	}
}

class CSkillAction_HN_NAPALM_VULCAN_STRIKE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('napalm_vulcan_strike'));
		}
	}
}

class CSkillAction_HN_SPIRAL_PIERCE_MAX extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	/** the aura (and its floor first, unless effects are minimised) on the caster; the pierce from where it stands */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		if (!minimizedEffects()) {
			spawnOn(source, ez2str.EffectId('spiral_pierce_max_aura_bottom'));
		}
		spawnOn(source, ez2str.EffectId('spiral_pierce_max_aura'));
		const angle = screenAngle(source, target);
		const effect = rt.g_effectMgr.Spawn(
			0,
			ez2str.EffectId('spiral_pierce_max'),
			vcopy(source.render.position),
			0,
			-1,
			0,
			0
		);
		if (effect) {
			effect.SetAngle(angle);
		}
	}
}

class CSkillAction_HN_JUPITEL_THUNDER_STORM extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the begin-spell on the caster, the storm from it to the target (its level the storm's) */
	OnSkillEffect(level, source, target) {
		if (source && target) {
			launchEffect(source, EF.EF_BEGINSPELL);
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_HN_JUPITEL_THUNDER_STORM,
				source.render.position,
				target.render.accountId,
				level,
				0,
				0
			);
		}
	}
}

class CSkillAction_HN_JACK_FROST_NOVA extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	/** the art where it is cast (the cell passed by value), while the game mode is there */
	OnGroundSkillCast(level, source, position) {
		const cell = vcopy(position);
		if (rt.g_modeMgr.GetGameMode()) {
			rt.g_modeMgr
				.GetGameMode()
				.LaunchDummyEffect(cell, EF.EF_NEW_JACKFROST_ART, toInt(level / JACK_FROST_LEVEL_DIVISOR), 0);
		}
	}

	GetSkillScopeType() {
		return -2;
	}
}

class CSkillAction_HN_GROUND_GRAVITATION extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}
}

class CSkillAction_HN_METEOR_STORM_BUSTER extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	OnGroundSkillEffect(position, level, actor) {
		SpawnAt(rt.g_effectMgr, ez2str.EffectId('meteor_storm_buster_meteor_bottom'), position);
		SpawnAt(rt.g_effectMgr, ez2str.EffectId('meteor_storm_buster_meteor'), position);
		SpawnAt(rt.g_effectMgr, ez2str.EffectId('meteor_storm_buster_bottom'), position);
		SpawnAt(rt.g_effectMgr, ez2str.EffectId('meteor_storm_buster'), position);
	}

	UseGroundSkillLastFrame() {
		return true;
	}

	GetSkillScopeType() {
		return 7;
	}
}

/** an effect moved to the position (CEffect::position, set member by member) and shown after the delay */
function placeAt(effect, x, y, z, delay) {
	effect.position[0] = x;
	effect.position[1] = y;
	effect.position[2] = z;
	effect.SetDelay(delay);
}

class CSkillAction_HN_HELLS_DRIVE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/**
	 * count = 3, 5, 7 or 9 by level (3 more each 3 levels); the grid's rows and columns each shuffled (the client's
	 * std::shuffle with a random_device seed: ShuffledSequence), blast i at (column i, row i) less half the grid,
	 * 5 apart, round the caster: a bottom, then one of hells_drive_00 to _02 (RandomInRange(0, 3))
	 */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const count = toInt((level - 1) / 3) * 2 + 3;
		const columns = rt.ShuffledSequence(count);
		const rows = rt.ShuffledSequence(count);
		const half = toInt(count / 2);
		for (let index = 0; index < count; ++index) {
			const offsetZ = rows.length ? f32((rows.shift() - half) * HELLS_DRIVE_STEP) : 0.0;
			const offsetX = columns.length ? f32((columns.shift() - half) * HELLS_DRIVE_STEP) : 0.0;
			const at = source.render.position;
			const bottom = rt.g_effectMgr.Spawn(0, ez2str.EffectId('hells_drive_bottom'), at, 0, -1, 0, 0);
			if (bottom) {
				placeAt(
					bottom,
					f32(offsetX + at.x),
					f32(at.y + 0.0),
					f32(offsetZ + at.z),
					index * HELLS_DRIVE_INTERVAL
				);
			}
			const name = rt.formatString('hells_drive_%02d', RandomInRange(0, 3));
			const blast = rt.g_effectMgr.Spawn(0, ez2str.EffectId(name), at, 0, -1, 0, 0);
			if (blast) {
				placeAt(blast, f32(offsetX + at.x), f32(at.y + 0.0), f32(offsetZ + at.z), index * HELLS_DRIVE_INTERVAL);
			}
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_HN_BREAKINGLIMIT,
	CSkillAction_HN_DOUBLEBOWLINGBASH,
	CSkillAction_HN_GROUND_GRAVITATION,
	CSkillAction_HN_HELLS_DRIVE,
	CSkillAction_HN_JACK_FROST_NOVA,
	CSkillAction_HN_JUPITEL_THUNDER_STORM,
	CSkillAction_HN_MEGA_SONIC_BLOW,
	CSkillAction_HN_METEOR_STORM_BUSTER,
	CSkillAction_HN_NAPALM_VULCAN_STRIKE,
	CSkillAction_HN_OVERCOMING_CRISIS,
	CSkillAction_HN_RULEBREAK,
	CSkillAction_HN_SHIELD_CHAIN_RUSH,
	CSkillAction_HN_SPIRAL_PIERCE_MAX
};

/** SkillActionRegistrar (SkillInfo.cpp): skill id -> class */
export const registry = {
	5451: 'CSkillAction_HN_DOUBLEBOWLINGBASH', // HN_DOUBLEBOWLINGBASH
	5452: 'CSkillAction_HN_MEGA_SONIC_BLOW', // HN_MEGA_SONIC_BLOW
	5453: 'CSkillAction_HN_SHIELD_CHAIN_RUSH', // HN_SHIELD_CHAIN_RUSH
	5454: 'CSkillAction_HN_SPIRAL_PIERCE_MAX', // HN_SPIRAL_PIERCE_MAX
	5455: 'CSkillAction_HN_METEOR_STORM_BUSTER', // HN_METEOR_STORM_BUSTER
	5456: 'CSkillAction_HN_JUPITEL_THUNDER_STORM', // HN_JUPITEL_THUNDER_STORM
	5457: 'CSkillAction_HN_JACK_FROST_NOVA', // HN_JACK_FROST_NOVA
	5458: 'CSkillAction_HN_HELLS_DRIVE', // HN_HELLS_DRIVE
	5459: 'CSkillAction_HN_GROUND_GRAVITATION', // HN_GROUND_GRAVITATION
	5460: 'CSkillAction_HN_NAPALM_VULCAN_STRIKE', // HN_NAPALM_VULCAN_STRIKE
	5461: 'CSkillAction_HN_BREAKINGLIMIT', // HN_BREAKINGLIMIT
	5462: 'CSkillAction_HN_RULEBREAK', // HN_RULEBREAK
	5505: 'CSkillAction_HN_OVERCOMING_CRISIS' // HN_OVERCOMING_CRISIS
};
