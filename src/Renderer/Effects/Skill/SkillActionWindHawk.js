/**
 * Renderer/Effects/Skill/SkillActionWindHawk.js
 *
 * The Wind Hawk's skill actions (the client's Contents/Skills/SkillActionWindHawk.cpp):
 * - Gale Storm: the storm (EF_GALE_STORM, as long as the level says) at the target, a hit on each damage;
 * - Calamity Gale: its effect on the caster;
 * - Crescive Bolt: cast and attack motions of its own, no skill arrow; on the hit, the bolt from the caster
 *   toward the target when the caster's attack lands, a hit on each damage;
 * - Wild Walk: its effect and EF_WH_WILD_WALK on the caster, on each damage a hit turned from the caster.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsWindHawkDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { attackHitDelay, ez2str, launchEffect, screenAngle, spawnOn, spawnShot } from './SkillActionHelpers.js';

/** the actor's animations for the skills' cast and attack */
const CAST_MOTION_CRESCIVE_BOLT = 18;
const ATTACK_MOTION_SWING = 2;

class CSkillAction_WH_GALESTORM extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (source && target) {
			// at the target's position, the level as the effect's frame argument
			rt.g_effectMgr.Spawn(target.render.accountId, EF.EF_GALE_STORM, target.render.position, 0, level, 0, 0);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('galestorm_hit'));
		}
	}
}

class CSkillAction_WH_CALAMITYGALE extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('calumitygale'));
		}
	}
}

class CSkillAction_WH_CRESCIVE_BOLT extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_CRESCIVE_BOLT;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	SuppressSupportSkillArrow() {
		return true;
	}

	SuppressAttackSkillArrow() {
		return true;
	}

	OnSkillHit(source, target, targetSkill) {
		if (source && target) {
			const effect = spawnShot(source, target, ez2str.EffectId('crescivebolt'));
			if (effect) {
				effect.SetDelay(attackHitDelay(source));
			}
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('crescivebolt_hit'));
		}
	}
}

class CSkillAction_WH_WILD_WALK extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('wild_walk'));
			launchEffect(source, EF.EF_WH_WILD_WALK);
		}
	}

	/** the hit on the target, turned as the caster sees it (no 180° here) */
	OnSkillDamage(source, target, hitIndex) {
		if (source && target) {
			const effect = spawnOn(target, ez2str.EffectId('wild_walk_hit'));
			if (effect) {
				effect.SetAngle(screenAngle(source, target));
			}
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_WH_CALAMITYGALE,
	CSkillAction_WH_CRESCIVE_BOLT,
	CSkillAction_WH_GALESTORM,
	CSkillAction_WH_WILD_WALK
};

/** SkillActionRegistrar (SkillActionWindHawk.cpp's end): skill id -> class */
export const registry = {
	5328: 'CSkillAction_WH_CALAMITYGALE', // WH_CALAMITYGALE
	5330: 'CSkillAction_WH_GALESTORM', // WH_GALESTORM
	5334: 'CSkillAction_WH_CRESCIVE_BOLT', // WH_CRESCIVE_BOLT
	6520: 'CSkillAction_WH_WILD_WALK' // WH_WILD_WALK
};
