/**
 * Renderer/Effects/Skill/SkillActionDruid.js
 *
 * The Druid's skill actions (the client's Contents/Skills/SkillActionDruid.cpp), on the Alitea's bases
 * (SkillActionAlitea.js: the werewolf and wereraptor forms, Earthing, Icing):
 * - the forms: Werewolf and Wereraptor (the shift, unless already in the form), the enrages, Blood Howling,
 *   Nomercy Claw, Preening (on the caster in its form), Cruel Bite (the bite line and bite), Hunger (the mark on
 *   the target, the feast on the caster when it hits);
 * - the raptor's attacks: Shooting Feather (turned toward the target, attack_00 on its hit), Low Flight (the
 *   swoop on the target, mirrored and turned by the screen direction, after the attack motion), Flicking Tonado;
 * - the elements: Cutting Wind, Wind Bomb (the arc thrown at the target, its blast 300 ms later), the flowers,
 *   the ice cloud and totem, the Truths, Nature Shield.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsDruidDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { classes as Alitea } from './SkillActionAlitea.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { toInt } from '../RagEffect/CppRuntime.js';
import { attackHitDelay, ez2str, launchLine, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

const {
	CSkillAction_DamageWereRaptorForm,
	CSkillAction_DamageWereWolfForm,
	CSkillAction_Earthing,
	CSkillAction_Icing
} = Alitea;

/** the motions: the forms' howls and the spells */
const CAST_MOTION_HOWL = 66;
const ATTACK_MOTION_HOWL = 68;
const CAST_MOTION_SPELL = 61;
const ATTACK_MOTION_SPELL = 64;
const ATTACK_MOTION_TRUTH = 65;

/** Wind Bomb's blast after the arc (ms) */
const WIND_BOMB_DELAY = 300;

/** an effect and its floor on the actor */
function spawnWithFloor(actor, effectId, floorId) {
	spawnOn(actor, effectId);
	spawnOn(actor, floorId);
}

class CSkillAction_DR_WERERAPTOR extends CSkillAction_DamageWereRaptorForm {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the shift, unless the caster is a wereraptor already */
	OnSkillEffect(level, source, target) {
		if (!source || this.IsInForm(source) === true) {
			return;
		}
		spawnOn(source, ez2str.EffectId('wereraptor'));
	}
}

class CSkillAction_DR_WEREWOLF extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the shift, unless the caster is a werewolf already */
	OnSkillEffect(level, source, target) {
		if (!source || this.IsInForm(source) === true) {
			return;
		}
		spawnOn(source, ez2str.EffectId('werewolf'));
	}
}

class CSkillAction_DR_ENRAGE_WOLF extends CSkillAction_DamageWereWolfForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('enrage_wolf'));
		}
	}
}

class CSkillAction_DR_BLOOD_HOWLING extends CSkillAction_DamageWereWolfForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('blood_howling'));
		}
	}
}

class CSkillAction_DR_NOMERCY_CLAW extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 69;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('nomercy_claw'));
		}
	}
}

class CSkillAction_DR_HUNGER extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 70;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hunger_target'));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (source) {
			spawnOn(source, ez2str.EffectId('hunger'));
		}
	}
}

class CSkillAction_DR_CRUEL_BITE extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 73;
	}

	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		launchLine(source, EF.EF_CRUEL_BITE_LINE, target);
		spawnOn(target, ez2str.EffectId('cruel_bite'));
	}
}

class CSkillAction_DR_ENRAGE_RAPTOR extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('enrage_raptor'));
		}
	}
}

class CSkillAction_DR_PREENING extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_HOWL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_HOWL;
	}

	OnSkillEffect(level, source, target) {
		if (this.CanUse(source)) {
			spawnOn(source, ez2str.EffectId('preening'));
		}
	}
}

class CSkillAction_DR_SHOOTING_FEATHER extends CSkillAction_DamageWereRaptorForm {
	GetSkillAttackMotion() {
		return 72;
	}

	/** the feathers on the caster, turned toward the target */
	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		const effect = spawnOn(source, ez2str.EffectId('shooting_feather'));
		if (effect) {
			effect.SetAngle(screenAngle(source, target));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		this.SpawnAttack00Effect(source, target);
	}
}

/** Low Flight's turn by the effect's mirroring: horizontal mirrored (left), vertical mirrored (right, up) or not */
const LOW_FLIGHT_TURN_LEFT = -180.0;
const LOW_FLIGHT_TURN_MIRRORED = -90.0;
const LOW_FLIGHT_TURN_UNMIRRORED = -270.0;

class CSkillAction_DR_LOW_FLIGHT extends CSkillAction_DamageWereRaptorForm {
	GetSkillAttackMotion() {
		return 70;
	}

	/**
	 * the swoop on the target after the attack motion: horizontal for the left and right directions (mirrored to
	 * the right), vertical for up and down (mirrored up), turned by the attack's angle less the effect's own; its
	 * floor with the same delay
	 */
	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		const angle = screenAngle(source, target);
		const direction = this.GetDirection(angle);
		if (!this.IsValidDirection(direction)) {
			return;
		}
		const delay = attackHitDelay(source);
		const flag = direction !== 1 && direction !== 2;
		const horizontal = (direction & 1) !== 0;
		const effect = spawnOn(target, ez2str.EffectId(horizontal ? 'low_flight_horizon' : 'low_flight_vertical'));
		if (effect) {
			effect.SetDelay(delay);
			let angleOffset = 0.0;
			if (horizontal) {
				effect.SetFlipX(+flag);
				if (!flag) {
					angleOffset = LOW_FLIGHT_TURN_LEFT;
				}
			} else {
				effect.SetFlipY(+flag);
				angleOffset = flag ? LOW_FLIGHT_TURN_MIRRORED : LOW_FLIGHT_TURN_UNMIRRORED;
			}
			effect.SetAngle((toInt(f32(angle + angleOffset)) + 360) % 360);
		}
		const floor = spawnOn(target, ez2str.EffectId('low_flight_bottom'));
		if (floor) {
			floor.SetDelay(delay);
		}
	}
}

class CSkillAction_DR_FLICKING_TONADO extends CSkillAction_DamageWereRaptorForm {
	GetSkillAttackMotion() {
		return 67;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('flicking_tonado'), ez2str.EffectId('flicking_tonado_bottom'));
		}
	}
}

class CSkillAction_DR_NATURE_SHIELD extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_TRUTH;
	}

	/** the client reads the caster without checking it */
	OnSkillEffect(level, source, target) {
		spawnOn(source, ez2str.EffectId('nature_shield'));
	}
}

class CSkillAction_DR_TRUTH_OF_EARTH extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return 63;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('truth_of_earth'), ez2str.EffectId('truth_of_earth_bottom'));
		}
	}
}

class CSkillAction_DR_TRUTH_OF_ICE extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_TRUTH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('truth_of_ice'), ez2str.EffectId('truth_of_ice_bottom'));
		}
	}
}

class CSkillAction_DR_TRUTH_OF_WIND extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_TRUTH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('truth_of_wind'), ez2str.EffectId('truth_of_wind_bottom'));
		}
	}
}

class CSkillAction_DR_CUTTING_WIND extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the wind on the caster, turned from the target toward it */
	OnSkillEffect(level, source, target) {
		if (!target || !source) {
			return;
		}
		const effect = spawnOn(source, ez2str.EffectId('cutting_wind'));
		if (effect) {
			effect.SetAngle(screenAngle(target, source));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('cutting_wind_hit'));
		}
	}
}

class CSkillAction_DR_WIND_BOMB extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the bomb thrown in an arc (CBezierArcThrowEffect) from the caster to the target, its blast there after it */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const bomb = spawnOn(source, EF.EF_DR_WIND_BOMB);
		if (bomb) {
			bomb.SetTarget(target.render.position);
		}
		const blast = spawnOn(target, ez2str.EffectId('wind_bomb_main'));
		if (blast) {
			blast.SetDelay(WIND_BOMB_DELAY);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('wind_bomb_hit'));
		}
	}
}

class CSkillAction_DR_AROUND_FLOWER extends CSkillAction_Earthing {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnWithFloor(source, ez2str.EffectId('around_flower'), ez2str.EffectId('around_flower_bottom'));
		}
	}
}

class CSkillAction_DR_EARTH_FLOWER extends CSkillAction_Earthing {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnWithFloor(target, ez2str.EffectId('earth_flower'), ez2str.EffectId('earth_flower_bottom'));
		}
	}
}

class CSkillAction_DR_ICE_CLOUD extends CSkillAction_Icing {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ice_cloud'));
		}
	}
}

class CSkillAction_DR_ICE_TOTEM extends CSkillAction_Icing {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ice_totem'));
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_DR_AROUND_FLOWER,
	CSkillAction_DR_BLOOD_HOWLING,
	CSkillAction_DR_CRUEL_BITE,
	CSkillAction_DR_CUTTING_WIND,
	CSkillAction_DR_EARTH_FLOWER,
	CSkillAction_DR_ENRAGE_RAPTOR,
	CSkillAction_DR_ENRAGE_WOLF,
	CSkillAction_DR_FLICKING_TONADO,
	CSkillAction_DR_HUNGER,
	CSkillAction_DR_ICE_CLOUD,
	CSkillAction_DR_ICE_TOTEM,
	CSkillAction_DR_LOW_FLIGHT,
	CSkillAction_DR_NATURE_SHIELD,
	CSkillAction_DR_NOMERCY_CLAW,
	CSkillAction_DR_PREENING,
	CSkillAction_DR_SHOOTING_FEATHER,
	CSkillAction_DR_TRUTH_OF_EARTH,
	CSkillAction_DR_TRUTH_OF_ICE,
	CSkillAction_DR_TRUTH_OF_WIND,
	CSkillAction_DR_WERERAPTOR,
	CSkillAction_DR_WEREWOLF,
	CSkillAction_DR_WIND_BOMB
};

/** SkillActionRegistrar (SkillActionDruid.cpp's end): skill id -> class */
export const registry = {
	6524: 'CSkillAction_DR_WEREWOLF', // DR_WEREWOLF
	6525: 'CSkillAction_DR_ENRAGE_WOLF', // DR_ENRAGE_WOLF
	6526: 'CSkillAction_DR_NOMERCY_CLAW', // DR_NOMERCY_CLAW
	6527: 'CSkillAction_DR_CRUEL_BITE', // DR_CRUEL_BITE
	6528: 'CSkillAction_DR_HUNGER', // DR_HUNGER
	6529: 'CSkillAction_DR_BLOOD_HOWLING', // DR_BLOOD_HOWLING
	6531: 'CSkillAction_DR_WERERAPTOR', // DR_WERERAPTOR
	6532: 'CSkillAction_DR_ENRAGE_RAPTOR', // DR_ENRAGE_RAPTOR
	6533: 'CSkillAction_DR_SHOOTING_FEATHER', // DR_SHOOTING_FEATHER
	6534: 'CSkillAction_DR_FLICKING_TONADO', // DR_FLICKING_TONADO
	6535: 'CSkillAction_DR_LOW_FLIGHT', // DR_LOW_FLIGHT
	6536: 'CSkillAction_DR_PREENING', // DR_PREENING
	6538: 'CSkillAction_DR_TRUTH_OF_ICE', // DR_TRUTH_OF_ICE
	6539: 'CSkillAction_DR_ICE_TOTEM', // DR_ICE_TOTEM
	6540: 'CSkillAction_DR_ICE_CLOUD', // DR_ICE_CLOUD
	6541: 'CSkillAction_DR_TRUTH_OF_WIND', // DR_TRUTH_OF_WIND
	6542: 'CSkillAction_DR_CUTTING_WIND', // DR_CUTTING_WIND
	6543: 'CSkillAction_DR_WIND_BOMB', // DR_WIND_BOMB
	6544: 'CSkillAction_DR_TRUTH_OF_EARTH', // DR_TRUTH_OF_EARTH
	6545: 'CSkillAction_DR_EARTH_FLOWER', // DR_EARTH_FLOWER
	6546: 'CSkillAction_DR_AROUND_FLOWER', // DR_AROUND_FLOWER
	6547: 'CSkillAction_DR_NATURE_SHIELD' // DR_NATURE_SHIELD
};
