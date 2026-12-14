/**
 * Renderer/Effects/Skill/SkillActionMonsters.js
 *
 * The monsters' (NPC_) skill actions the client keeps in Contents/Skills/SkillInfo.cpp: each a few reused effects
 * on the caster and the target, and its sound heard from the target. The client reads the target for the sound
 * without checking it (a skill without one throws, as in the client).
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSkillInfoDiff.test.js, with SkillActionFourthJobs.js and SkillActionHeroes.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { ez2str, launchEffect, playWaveAt, spawnOn } from './SkillActionHelpers.js';

/** the monsters' attack motion */
const ATTACK_MOTION_NPC = 2;

class CSkillAction_NPC_AIMED_SHOWER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_NPC;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, EF.EF_TETRA_VORTEX_WIND_EXP);
			playWaveAt('effect\\NPC_AIMED_SHOWER.wav', target.render.position);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, EF.EF_NEW_PRAMEN_REUSE);
		}
	}
}

class CSkillAction_NPC_BLAZING_ERUPTION extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, EF.EF_TETRA_VORTEX_FIRE_GROUND);
			spawnOn(source, EF.EF_TETRA_VORTEX_FIRE_EXP);
			launchEffect(source, EF.EF_VOLCANO);
			playWaveAt('effect\\NPC_BLAZING_ERUPTION.wav', target.render.position);
		}
	}
}

/** only its cast (SkillInfo.cpp:2949: OnSkillCast, SkillActions.js's CLASS_SKILL_CAST) */
class CSkillAction_NPC_BLOCK_SEAL extends CSkillAction {}

class CSkillAction_NPC_BLOCK_EXPLOSION extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, EF.EF_THE_W_PROTECTION_REUSE);
		}
		if (target) {
			spawnOn(target, EF.EF_ELEMENTAL_BUSTER_FIRE_REUSE);
		}
	}
}

class CSkillAction_NPC_FROST_FIELD extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, EF.EF_DESTRUCTIVE_HURRICANE_BOTTOM_REUSE);
			spawnOn(source, EF.EF_CRYSTAL_IMPACT_BOTTOM_REUSE);
			playWaveAt('effect\\NPC_FROST_FIELD.wav', target.render.position);
		}
		if (target) {
			spawnOn(target, EF.EF_NEW_DIAMONDDUST_BOTTOM);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, EF.EF_NEW_RAMPAGEBLASTER);
		}
	}
}

class CSkillAction_NPC_LIGHTNING_JUDGEMENT extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('spark_blaster_bottom'));
			playWaveAt('effect\\NPC_LIGHTNING_JUDGEMENT.wav', target.render.position);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, EF.EF_NPC_LIGHTNING_JUDGEMENT_HIT);
		}
	}
}

class CSkillAction_NPC_RESET_EFST extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, EF.EF_NEW_JUDEX_TARGET_REUSE);
			playWaveAt('effect\\NPC_RESET_EFST.wav', target.render.position);
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_NPC_AIMED_SHOWER,
	CSkillAction_NPC_BLAZING_ERUPTION,
	CSkillAction_NPC_BLOCK_EXPLOSION,
	CSkillAction_NPC_BLOCK_SEAL,
	CSkillAction_NPC_FROST_FIELD,
	CSkillAction_NPC_LIGHTNING_JUDGEMENT,
	CSkillAction_NPC_RESET_EFST
};

/** SkillActionRegistrar (SkillInfo.cpp): skill id -> class */
export const registry = {
	788: 'CSkillAction_NPC_BLOCK_SEAL', // NPC_BLOCK_SEAL
	786: 'CSkillAction_NPC_AIMED_SHOWER', // NPC_AIMED_SHOWER
	787: 'CSkillAction_NPC_BLAZING_ERUPTION', // NPC_BLAZING_ERUPTION
	789: 'CSkillAction_NPC_BLOCK_EXPLOSION', // NPC_BLOCK_EXPLOSION
	790: 'CSkillAction_NPC_FROST_FIELD', // NPC_FROST_FIELD
	791: 'CSkillAction_NPC_LIGHTNING_JUDGEMENT', // NPC_LIGHTNING_JUDGEMENT
	793: 'CSkillAction_NPC_RESET_EFST' // NPC_RESET_EFST
};
