/**
 * Renderer/Effects/Skill/SkillActionKarnos.js
 *
 * The Karnos' skill actions (the client's Contents/Skills/SkillActionKarnos.cpp), on the Alitea's bases
 * (SkillActionAlitea.js: the werewolf and wereraptor forms, Earthing, Icing, ThunderingBasic and ThunderingExpand):
 * - the werewolf's: Double Slash, Nasty Slash (turned toward the target, pitched 25°), Claw Wave, Iron Howling,
 *   Chop Chop (the chop, its sub-effect at a random angle, the whirlwind);
 * - the wereraptor's: Feather Sprinkle, Sharpen Gust (turned toward the target, pitched 30°; attack_01 and the
 *   feathers on its hit), Sharpen Hail (five waves of 5 to 7 shots round the target), Typhoon Wing (5×5 or 7×7 by
 *   level), Wind Veil;
 * - the elements: Earth Drill, Earth Stamp, Ground Bloom, Ice Splash, Ice Pillar, the thundering calls (3×3 or 5×5
 *   by level), focuses and orbs (green for the basic skills, yellow for the _S ones).
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsKarnosDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { classes as Alitea } from './SkillActionAlitea.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { ez2str, launchLine, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

const {
	CSkillAction_DamageWereRaptorForm,
	CSkillAction_DamageWereWolfForm,
	CSkillAction_Earthing,
	CSkillAction_Icing,
	CSkillAction_ThunderingBasic,
	CSkillAction_ThunderingExpand
} = Alitea;

/** the motions: the forms' howls, the elements' attacks */
const CAST_MOTION_HOWL = 66;
const ATTACK_MOTION_HOWL = 68;
const CAST_MOTION_SPELL = 60;
const ATTACK_MOTION_ELEMENT = 65;

/** the slashes' and gusts' pitch (degrees) */
const NASTY_SLASH_PITCH = 25.0;
const SHARPEN_GUST_PITCH = 30.0;

/** the thundering calls: the 5×5 area from level 7; the orbs' blast after the orb (ms) */
const THUNDERING_CALL_WIDE_LEVEL = 7;
const THUNDERING_ORB_DELAY = 300;

/** Typhoon Wing: the 7×7 area from level 6 */
const TYPHOON_WING_WIDE_LEVEL = 6;

/** Sharpen Hail: five waves 200 ms apart, 5 to 7 shots each (spread over the wave), up to 5 × 4 from the target */
const SHARPEN_HAIL_WAVE = 200;
const SHARPEN_HAIL_DURATION = 1000;
const SHARPEN_HAIL_MIN_SHOTS = 5;
const SHARPEN_HAIL_STEP = 4;

/** Chop Chop's whirlwind: its life and spin (ms) */
const CHOP_CHOP_WHIRLWIND_LIFETIME = 1000;
const CHOP_CHOP_WHIRLWIND_DURATION = 500;

/** an effect and its floor on the actor */
function spawnWithFloor(actor, effectId, floorId) {
	spawnOn(actor, effectId);
	spawnOn(actor, floorId);
}

/** an effect and its floor on the map at the cell */
function spawnWithFloorAt(position, effectId, floorId) {
	rt.g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
	rt.g_effectMgr.Spawn(0, floorId, position, 0, -1, 0, 0);
}

/** an effect on the actor turned toward the target and pitched */
function spawnTurned(actor, effectId, angle, pitch) {
	const effect = spawnOn(actor, effectId);
	if (effect) {
		effect.SetAngle(angle);
		effect.SetPitch(pitch);
	}
}

/** a thundering orb: the orb thrown from the caster (the actor given) to the cell, its blast and floor there after it */
function thunderingOrb(position, caster, effectId, floorId) {
	if (!caster) {
		return;
	}
	const orb = spawnOn(caster, EF.EF_KR_THUNDERING_ORB);
	if (orb) {
		orb.SetTarget(position);
	}
	for (const id of [effectId, floorId]) {
		const effect = rt.g_effectMgr.Spawn(0, id, position, 0, -1, 0, 0);
		if (effect) {
			effect.SetDelay(THUNDERING_ORB_DELAY);
		}
	}
}

// ---------------------------------------------------------------- the werewolf's

class CSkillAction_KR_DOUBLE_SLASH extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 72;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('double_slash'));
		}
	}
}

class CSkillAction_KR_NASTY_SLASH extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 77;
	}

	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		spawnTurned(target, ez2str.EffectId('nasty_slash'), angle, NASTY_SLASH_PITCH);
	}
}

class CSkillAction_KR_CLAW_WAVE extends CSkillAction_DamageWereWolfForm {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return 71;
	}

	OnGroundSkillEffect(position, level, actor) {
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('claw_wave'), position, 0, -1, 0, 0);
	}
}

class CSkillAction_KR_IRON_HOWLING extends CSkillAction_DamageWereWolfForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('iron_howling'));
		}
	}
}

class CSkillAction_SKID_KR_CHOP_CHOP extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 75;
	}

	/** the chop on the caster (one frame of life), its sub-effect at a random angle, the whirlwind */
	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source)) {
			return;
		}
		const chop = rt.g_effectMgr.Spawn(source.render.accountId, EF.EF_KR_CHOP_CHOP, 0.0, 0.0, 0.0, 0, -1, 0, 0);
		if (chop) {
			chop.effectLifetime = 1;
		}
		const sub = spawnOn(source, ez2str.EffectId('chop_chop_sub'));
		if (sub) {
			sub.SetAngle(Math.max(rt.rand() % 360, 0));
		}
		const whirlwind = source.LaunchEffect(EF.EF_KR_CHOP_CHOP_WHIRLWIND, vec3(0.0, 0.0, 0.0), 0.0);
		if (whirlwind) {
			whirlwind.SetLifetime(CHOP_CHOP_WHIRLWIND_LIFETIME);
			whirlwind.SetDuration(CHOP_CHOP_WHIRLWIND_DURATION);
		}
	}
}

// ---------------------------------------------------------------- the wereraptor's

class CSkillAction_KR_FEATHER_SPRINKLE extends CSkillAction_DamageWereRaptorForm {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillHit(source, target, targetSkill) {
		this.SpawnAttack01Effect(source, target);
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnWithFloor(source, ez2str.EffectId('feather_sprinkle'), ez2str.EffectId('feather_sprinkle_bottom'));
		}
	}
}

class CSkillAction_KR_SHARPEN_GUST extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return 78;
	}

	OnSkillHit(source, target, targetSkill) {
		this.SpawnAttack01Effect(source, target);
		this.SpawnAttack02Effect(source, target);
	}

	/** the gust and its floor on the caster, both turned toward the target and pitched */
	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		spawnTurned(source, ez2str.EffectId('sharpen_gust'), angle, SHARPEN_GUST_PITCH);
		spawnTurned(source, ez2str.EffectId('sharpen_gust_bottom'), angle, SHARPEN_GUST_PITCH);
	}
}

class CSkillAction_KR_SHARPEN_HAIL extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return 79;
	}

	/**
	 * each wave: 5 to 7 shots (with their floors) spread over its 200 ms, each 0 to 5 steps of 4 from the target
	 * on x and y (drawn: the side, then y, then x), both negated on one side at random
	 */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		const shotEffect = ez2str.EffectId('sharpen_hail_shot');
		const bottomEffect = ez2str.EffectId('sharpen_hail_shot_bottom');
		for (let delay = 0; delay < SHARPEN_HAIL_DURATION; delay += SHARPEN_HAIL_WAVE) {
			const count = Math.max(rt.rand() % 8, SHARPEN_HAIL_MIN_SHOTS);
			for (let index = 0; index < count; ++index) {
				const startTime = rt.MulDiv(index, SHARPEN_HAIL_WAVE, count) + delay;
				const flip = Math.max(rt.rand() % 2, 0);
				let offsetY = Math.max(rt.rand() % 6, 0);
				let offsetX = Math.max(rt.rand() % 6, 0);
				if (flip) {
					offsetX = -offsetX;
					offsetY = -offsetY;
				}
				const around = target.render.position;
				const position = vec3(
					f32(around.x + offsetX * SHARPEN_HAIL_STEP),
					f32(around.y + offsetY * SHARPEN_HAIL_STEP),
					f32(around.z + 0.0)
				);
				for (const id of [shotEffect, bottomEffect]) {
					const effect = rt.g_effectMgr.Spawn(0, id, position, 0, -1, 0, 0);
					if (effect) {
						effect.SetDelay(startTime);
					}
				}
			}
		}
	}

	OnSkillHit(source, target, targetSkill) {
		this.SpawnAttack01Effect(source, target);
	}
}

class CSkillAction_KR_TYPHOON_WING extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return 67;
	}

	/** the 5×5 or (from level 6) 7×7 wing and its floor on the cell */
	OnGroundSkillEffect(position, level, actor) {
		const area = level < TYPHOON_WING_WIDE_LEVEL ? '5x5' : '7x7';
		spawnWithFloorAt(
			position,
			ez2str.EffectId(`typhoon_wing_${area}`),
			ez2str.EffectId(`typhoon_wing_${area}_bottom`)
		);
	}
}

class CSkillAction_KR_WIND_VEIL extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}
}

// ---------------------------------------------------------------- the elements

class CSkillAction_KR_EARTH_DRILL extends CSkillAction_Earthing {
	GetSkillAttackMotion() {
		return 62;
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('earth_drill'), ez2str.EffectId('earth_drill_bottom'));
		}
	}
}

class CSkillAction_KR_EARTH_STAMP extends CSkillAction_Earthing {
	GetSkillAttackMotion() {
		return 63;
	}

	OnGroundSkillEffect(position, level, actor) {
		spawnWithFloorAt(position, ez2str.EffectId('earth_stamp'), ez2str.EffectId('earth_stamp_bottom'));
	}
}

class CSkillAction_KR_GROUND_BLOOM extends CSkillAction {
	GetSkillAttackMotion() {
		return 0;
	}

	/** EF_HIT1 launched on the target, sent to its position */
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			launchLine(target, EF.EF_HIT1, target);
		}
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('ground_bloom'), ez2str.EffectId('ground_bloom_bottom'));
		}
	}
}

class CSkillAction_KR_ICE_SPLASH extends CSkillAction_Icing {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ice_splash'));
		}
	}
}

class CSkillAction_KR_ICE_PILLAR extends CSkillAction_Icing {
	GetSkillScopeType() {
		return 7;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_ELEMENT;
	}
}

/** the thundering calls: the 3×3 or (from level 7) 5×5 call and its floor on the target */
class CSkillAction_KR_THUNDERING_CALL extends CSkillAction_ThunderingBasic {
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		let effectId;
		let floorId;
		if (level < THUNDERING_CALL_WIDE_LEVEL) {
			effectId = ez2str.EffectId('thundering_call_g_3x3');
			floorId = ez2str.EffectId('thundering_call_g_3x3_bottom');
		} else {
			effectId = ez2str.EffectId('thundering_call_g_5x5');
			floorId = ez2str.EffectId('thundering_call_g_5x5_bottom');
		}
		spawnWithFloor(target, effectId, floorId);
	}
}

class CSkillAction_KR_THUNDERING_CALL_S extends CSkillAction_ThunderingExpand {
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		let effectId;
		let floorId;
		if (level < THUNDERING_CALL_WIDE_LEVEL) {
			effectId = ez2str.EffectId('thundering_call_y_3x3');
			floorId = ez2str.EffectId('thundering_call_y_3x3_bottom');
		} else {
			effectId = ez2str.EffectId('thundering_call_y_5x5');
			floorId = ez2str.EffectId('thundering_call_y_5x5_bottom');
		}
		spawnWithFloor(target, effectId, floorId);
	}
}

class CSkillAction_KR_THUNDERING_FOCUS extends CSkillAction_ThunderingBasic {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_ELEMENT;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('thundering_focus_g'));
		}
	}
}

class CSkillAction_KR_THUNDERING_FOCUS_S extends CSkillAction_ThunderingExpand {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_ELEMENT;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('thundering_focus_y'));
		}
	}
}

class CSkillAction_KR_THUNDERING_ORB extends CSkillAction_ThunderingBasic {
	OnGroundSkillEffect(position, level, caster) {
		thunderingOrb(
			position,
			caster,
			ez2str.EffectId('thundering_orb_g'),
			ez2str.EffectId('thundering_orb_g_bottom')
		);
	}
}

class CSkillAction_KR_THUNDERING_ORB_S extends CSkillAction_ThunderingExpand {
	OnGroundSkillEffect(position, level, caster) {
		thunderingOrb(
			position,
			caster,
			ez2str.EffectId('thundering_orb_y'),
			ez2str.EffectId('thundering_orb_y_bottom')
		);
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_KR_CLAW_WAVE,
	CSkillAction_KR_DOUBLE_SLASH,
	CSkillAction_KR_EARTH_DRILL,
	CSkillAction_KR_EARTH_STAMP,
	CSkillAction_KR_FEATHER_SPRINKLE,
	CSkillAction_KR_GROUND_BLOOM,
	CSkillAction_KR_ICE_PILLAR,
	CSkillAction_KR_ICE_SPLASH,
	CSkillAction_KR_IRON_HOWLING,
	CSkillAction_KR_NASTY_SLASH,
	CSkillAction_KR_SHARPEN_GUST,
	CSkillAction_KR_SHARPEN_HAIL,
	CSkillAction_KR_THUNDERING_CALL,
	CSkillAction_KR_THUNDERING_CALL_S,
	CSkillAction_KR_THUNDERING_FOCUS,
	CSkillAction_KR_THUNDERING_FOCUS_S,
	CSkillAction_KR_THUNDERING_ORB,
	CSkillAction_KR_THUNDERING_ORB_S,
	CSkillAction_KR_TYPHOON_WING,
	CSkillAction_KR_WIND_VEIL,
	CSkillAction_SKID_KR_CHOP_CHOP
};

/** SkillActionRegistrar (SkillActionKarnos.cpp's end): skill id -> class */
export const registry = {
	6549: 'CSkillAction_KR_NASTY_SLASH', // KR_NASTY_SLASH
	6550: 'CSkillAction_KR_DOUBLE_SLASH', // KR_DOUBLE_SLASH
	6551: 'CSkillAction_KR_CLAW_WAVE', // KR_CLAW_WAVE
	6552: 'CSkillAction_SKID_KR_CHOP_CHOP', // KR_CHOP_CHOP
	6553: 'CSkillAction_KR_IRON_HOWLING', // KR_IRON_HOWLING
	6555: 'CSkillAction_KR_SHARPEN_GUST', // KR_SHARPEN_GUST
	6556: 'CSkillAction_KR_SHARPEN_HAIL', // KR_SHARPEN_HAIL
	6557: 'CSkillAction_KR_TYPHOON_WING', // KR_TYPHOON_WING
	6558: 'CSkillAction_KR_FEATHER_SPRINKLE', // KR_FEATHER_SPRINKLE
	6559: 'CSkillAction_KR_WIND_VEIL', // KR_WIND_VEIL
	6561: 'CSkillAction_KR_ICE_PILLAR', // KR_ICE_PILLAR
	6562: 'CSkillAction_KR_ICE_SPLASH', // KR_ICE_SPLASH
	6563: 'CSkillAction_KR_THUNDERING_FOCUS', // KR_THUNDERING_FOCUS
	6564: 'CSkillAction_KR_THUNDERING_FOCUS_S', // KR_THUNDERING_FOCUS_S
	6565: 'CSkillAction_KR_THUNDERING_ORB', // KR_THUNDERING_ORB
	6566: 'CSkillAction_KR_THUNDERING_ORB_S', // KR_THUNDERING_ORB_S
	6567: 'CSkillAction_KR_THUNDERING_CALL', // KR_THUNDERING_CALL
	6568: 'CSkillAction_KR_THUNDERING_CALL_S', // KR_THUNDERING_CALL_S
	6569: 'CSkillAction_KR_EARTH_DRILL', // KR_EARTH_DRILL
	6570: 'CSkillAction_KR_EARTH_STAMP', // KR_EARTH_STAMP
	6574: 'CSkillAction_KR_GROUND_BLOOM' // KR_GROUND_BLOOM
};
