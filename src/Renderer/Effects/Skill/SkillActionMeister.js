/**
 * Renderer/Effects/Skill/SkillActionMeister.js
 *
 * The Meister's skill actions (the client's Contents/Skills/SkillActionMeister.cpp), all swung with attack
 * motion 2:
 * - Spark Blaster: the blast and its floor on the target;
 * - Triple Laser: nothing on use, the laser on the target on the hit;
 * - Mighty Smash: its effect on the caster, at the caster's own attack speed;
 * - Energy Cannonade: the cannonade on the map at the caster, turned toward the target; a big hit on the hit, a
 *   hit on each damage;
 * - Rush Strike: the cross impact line from the caster to the target, the strike and its floor on the target
 *   (mirrored by the caster's facing), a hit on each damage;
 * - Powerful Swing: unless effects are minimised, a floor on the caster turned toward the target; the swing on the
 *   target (mirrored by the caster's facing), a hit on each damage.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsMeisterDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import {
	ez2str,
	facesOtherSide,
	launchLine,
	minimizedEffects,
	screenAngle,
	spawnOn,
	spawnShot
} from './SkillActionHelpers.js';

/** the actor's animation for the Meister's attacks */
const ATTACK_MOTION_SWING = 2;

class CSkillAction_MT_SPARK_BLASTER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('spark_blaster'));
			spawnOn(target, ez2str.EffectId('spark_blaster_bottom'));
		}
	}
}

class CSkillAction_MT_TRIPLE_LASER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	/** nothing on use (the client overrides it with an empty handler, so no default effect either) */
	OnSkillEffect(level, source, target) {}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('triple_laser'));
		}
	}
}

class CSkillAction_MT_MIGHTY_SMASH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('mighty_smash'));
		}
	}

	KeepSkillAttackSpeed() {
		return true;
	}
}

class CSkillAction_MT_ENERGY_CANNONADE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	/** the cannonade stays where the caster stood (owned by no actor), the angle taken before it is spawned */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const effect = rt.g_effectMgr.Spawn(
			0,
			ez2str.EffectId('energy_cannonade'),
			source.render.position,
			0,
			-1,
			0,
			0
		);
		if (effect) {
			effect.SetAngle(Math.fround(angle + 180.0));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('energy_cannonade_hit_big'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('energy_cannonade_hit'));
		}
	}
}

class CSkillAction_MT_RUSH_STRIKE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		launchLine(source, EF.EF_NEW_CROSSIMPACT_HIT, target);
		spawnOn(target, ez2str.EffectId('rush_strike_bottom'));
		const effect = spawnOn(target, ez2str.EffectId('rush_strike'));
		if (effect) {
			effect.SetFlipX(facesOtherSide(source));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('rush_strike_hit'));
		}
	}
}

class CSkillAction_MT_POWERFUL_SWING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		if (!minimizedEffects()) {
			spawnShot(source, target, ez2str.EffectId('powerful_swing_bottom'));
		}
		const effect = spawnOn(target, ez2str.EffectId('powerful_swing'));
		if (effect) {
			effect.SetFlipX(facesOtherSide(source));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('powerful_swing_hit'));
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_MT_ENERGY_CANNONADE,
	CSkillAction_MT_MIGHTY_SMASH,
	CSkillAction_MT_POWERFUL_SWING,
	CSkillAction_MT_RUSH_STRIKE,
	CSkillAction_MT_SPARK_BLASTER,
	CSkillAction_MT_TRIPLE_LASER
};

/** SkillActionRegistrar (SkillActionMeister.cpp's end): skill id -> class */
export const registry = {
	6002: 'CSkillAction_MT_SPARK_BLASTER', // MT_SPARK_BLASTER
	6003: 'CSkillAction_MT_TRIPLE_LASER', // MT_TRIPLE_LASER
	6004: 'CSkillAction_MT_MIGHTY_SMASH', // MT_MIGHTY_SMASH
	6506: 'CSkillAction_MT_RUSH_STRIKE', // MT_RUSH_STRIKE
	6507: 'CSkillAction_MT_POWERFUL_SWING', // MT_POWERFUL_SWING
	6508: 'CSkillAction_MT_ENERGY_CANNONADE' // MT_ENERGY_CANNONADE
};
