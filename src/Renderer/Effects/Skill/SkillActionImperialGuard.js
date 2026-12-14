/**
 * Renderer/Effects/Skill/SkillActionImperialGuard.js
 *
 * The Imperial Guard's skill actions (the client's Contents/Skills/SkillActionImperialGuard.cpp):
 * - the stances and shields on the caster (Attack and Guard Stance, Guardian, Holy and Rebound Shield, Ultimate
 *   Sacrifice), each its effect and floor;
 * - Judgement Cross: the shot from the caster's position at the target, on the hit the cross and its floor on the
 *   map at the target, a hit on each damage;
 * - Overslash, Imperial Cross and Imperial Pressure: their effects on the target, a hit on each damage;
 * - Radiant Spear: the spear falling on the target from the side of the screen the caster is on;
 * - Shield Shooting: EF_SHIELD_SHOOTING from the caster's position to the target, its sound where the target is;
 * - Cross Rain: ground scope 9; Grand Judgement: its effect and floor on the target, then 8 small ones on the map
 *   140 ms apart, at random within 8 of the target in three of four quarters (the first and fifth on it).
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsImperialGuardDiff.test.js).
 */

import { CSkillAction, RandomInRange, SpawnAt } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vcopy, vec3 } from '../RagEffect/CppRuntime.js';
import { ez2str, playWaveAt, screenAngle, spawnOn } from './SkillActionHelpers.js';

/** the actor's animations for the skills' attacks */
const ATTACK_MOTION_SWING = 2;
const ATTACK_MOTION_STANCE = 7;

/** GetSkillScopeType's answer for Cross Rain */
const SCOPE_CROSS_RAIN = 9;

/** Grand Judgement's small judgements: how many, how far apart (ms), how far from the target at most */
const GRAND_JUDGEMENT_SUBS = 8;
const GRAND_JUDGEMENT_SUB_INTERVAL = 140;
const GRAND_JUDGEMENT_SUB_SPREAD = 8;
/** by index & 3: the signs of the x and z offsets (none for the quarter 0, on the target) */
const GRAND_JUDGEMENT_QUARTERS = [null, [1, 1], [1, -1], [-1, 1]];

/** the effect, then its floor, on the actor */
function spawnWithFloor(actor, effectId, floorEffectId) {
	spawnOn(actor, effectId);
	spawnOn(actor, floorEffectId);
}

class CSkillAction_IG_GUARDIAN_SHIELD extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('new_guardianshield'), ez2str.EffectId('new_guardianshield_bottom'));
		}
	}
}

class CSkillAction_IG_HOLY_SHIELD extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('new_holy_shield'), ez2str.EffectId('new_holy_shield_bottom'));
		}
	}
}

class CSkillAction_IG_JUDGEMENT_CROSS extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	/** the shot from where the caster stands (a copy), aimed at the target */
	OnSkillEffect(level, source, target) {
		if (source && target) {
			const position = vcopy(source.render.position);
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				ez2str.EffectId('new_judgement_cross_shot'),
				position,
				target.render.accountId,
				-1,
				0,
				0
			);
		}
	}

	/** the floor and the cross on the map, at the target's position */
	OnSkillHit(source, target, targetSkill) {
		if (target) {
			rt.g_effectMgr.Spawn(0, ez2str.EffectId('new_judgement_cross_bottom'), target.render.position, 0, -1, 0, 0);
			rt.g_effectMgr.Spawn(0, ez2str.EffectId('new_judgement_cross'), target.render.position, 0, -1, 0, 0);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('new_judgement_cross_hit'));
		}
	}
}

class CSkillAction_IG_OVERSLASH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('new_overslash'), ez2str.EffectId('new_overslash_bottom'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('new_overslash_hit'));
		}
	}
}

class CSkillAction_IG_REBOUND_SHIELD extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('new_rebound_shield'), ez2str.EffectId('new_rebound_shield_bottom'));
		}
	}
}

class CSkillAction_IG_ULTIMATE_SACRIFICE extends CSkillAction {
	/** the floor first here */
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ultimatesacrifice_bottom'));
			spawnOn(source, ez2str.EffectId('ultimatesacrifice'));
		}
	}
}

class CSkillAction_IG_IMPERIAL_CROSS extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('imperial_cross'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('imperial_cross_hit'));
		}
	}
}

class CSkillAction_IG_RADIANT_SPEAR extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	/** the spear from the right when the target is to the caster's left on the screen (90° to 270°), else the left */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const side = angle > 90.0 && angle < 270.0 ? 'right' : 'left';
		rt.g_effectMgr.Spawn(
			0,
			ez2str.EffectId(`radiant_spear_${side}down_bottom`),
			target.render.position,
			0,
			-1,
			0,
			0
		);
		rt.g_effectMgr.Spawn(0, ez2str.EffectId(`radiant_spear_${side}down`), target.render.position, 0, -1, 0, 0);
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('radiant_spear_hit'));
		}
	}
}

class CSkillAction_IG_IMPERIAL_PRESSURE extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('imperial_pressure'), ez2str.EffectId('imperial_pressure_bottom'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('imperial_pressure_hit'));
		}
	}
}

class CSkillAction_IG_SHIELD_SHOOTING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const position = vcopy(source.render.position);
		rt.g_effectMgr.Spawn(
			source.render.accountId,
			EF.EF_SHIELD_SHOOTING,
			position,
			target.render.accountId,
			-1,
			0,
			0
		);
		playWaveAt('effect\\IG_SHIELD_SHOOTING.wav', target.render.position);
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('shield_shooting_hit'));
		}
	}
}

class CSkillAction_IG_ATTACK_STANCE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STANCE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('new_attack_stance'));
		}
	}
}

class CSkillAction_IG_GUARD_STANCE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STANCE;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('new_guard_stance'));
		}
	}
}

class CSkillAction_IG_GRAND_JUDGEMENT extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		spawnWithFloor(target, ez2str.EffectId('new_grand_judgement'), ez2str.EffectId('new_grand_judgement_bottom'));
		const subEffectId = ez2str.EffectId('new_grand_judgement_sub');
		for (let index = 0; index < GRAND_JUDGEMENT_SUBS; ++index) {
			const position = vec3(target.render.position.x, target.render.position.y, target.render.position.z);
			const signs = GRAND_JUDGEMENT_QUARTERS[index & 3];
			if (signs) {
				// x's offset drawn first
				position.x = Math.fround(position.x + signs[0] * RandomInRange(0, GRAND_JUDGEMENT_SUB_SPREAD));
				position.z = Math.fround(position.z + signs[1] * RandomInRange(0, GRAND_JUDGEMENT_SUB_SPREAD));
			}
			const effect = SpawnAt(rt.g_effectMgr, subEffectId, position);
			if (effect) {
				effect.SetDelay(GRAND_JUDGEMENT_SUB_INTERVAL * (index + 1));
			}
		}
	}
}

class CSkillAction_IG_CROSS_RAIN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	GetSkillScopeType() {
		return SCOPE_CROSS_RAIN;
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_IG_ATTACK_STANCE,
	CSkillAction_IG_CROSS_RAIN,
	CSkillAction_IG_GRAND_JUDGEMENT,
	CSkillAction_IG_GUARDIAN_SHIELD,
	CSkillAction_IG_GUARD_STANCE,
	CSkillAction_IG_HOLY_SHIELD,
	CSkillAction_IG_IMPERIAL_CROSS,
	CSkillAction_IG_IMPERIAL_PRESSURE,
	CSkillAction_IG_JUDGEMENT_CROSS,
	CSkillAction_IG_OVERSLASH,
	CSkillAction_IG_RADIANT_SPEAR,
	CSkillAction_IG_REBOUND_SHIELD,
	CSkillAction_IG_SHIELD_SHOOTING,
	CSkillAction_IG_ULTIMATE_SACRIFICE
};

/** SkillActionRegistrar (SkillActionImperialGuard.cpp's end): skill id -> class */
export const registry = {
	5255: 'CSkillAction_IG_GUARD_STANCE', // IG_GUARD_STANCE
	5256: 'CSkillAction_IG_GUARDIAN_SHIELD', // IG_GUARDIAN_SHIELD
	5257: 'CSkillAction_IG_REBOUND_SHIELD', // IG_REBOUND_SHIELD
	5260: 'CSkillAction_IG_ATTACK_STANCE', // IG_ATTACK_STANCE
	5261: 'CSkillAction_IG_ULTIMATE_SACRIFICE', // IG_ULTIMATE_SACRIFICE
	5262: 'CSkillAction_IG_HOLY_SHIELD', // IG_HOLY_SHIELD
	5263: 'CSkillAction_IG_GRAND_JUDGEMENT', // IG_GRAND_JUDGEMENT
	5264: 'CSkillAction_IG_JUDGEMENT_CROSS', // IG_JUDGEMENT_CROSS
	5265: 'CSkillAction_IG_SHIELD_SHOOTING', // IG_SHIELD_SHOOTING
	5266: 'CSkillAction_IG_OVERSLASH', // IG_OVERSLASH
	5267: 'CSkillAction_IG_CROSS_RAIN', // IG_CROSS_RAIN
	6503: 'CSkillAction_IG_RADIANT_SPEAR', // IG_RADIANT_SPEAR
	6504: 'CSkillAction_IG_IMPERIAL_CROSS', // IG_IMPERIAL_CROSS
	6505: 'CSkillAction_IG_IMPERIAL_PRESSURE' // IG_IMPERIAL_PRESSURE
};
