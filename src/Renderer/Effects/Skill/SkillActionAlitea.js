/**
 * Renderer/Effects/Skill/SkillActionAlitea.js
 *
 * The Alitea's (Druid's 4th job's) skill actions (the client's Contents/Skills/SkillActionAlitea.cpp), with the
 * bases the Druid's and Karnos' classes share:
 * - CSkillAction_AnimalForm: a skill a shape-shifted form can use (CanUse), the form's own hit effect;
 *   CSkillAction_DamageWereWolfForm (form 1) and CSkillAction_DamageWereRaptorForm (form 2, with
 *   CSkillAction_Direction's screen directions: the raptor's directional attacks and its feathers);
 * - CSkillAction_Earthing, CSkillAction_Icing, CSkillAction_Thundering (ThunderingBasic, ThunderingExpand): the
 *   elemental skills' motions and hits;
 * - the AT_ skills: the claws and fangs (a werewolf's), the raptor's shots and quills, the glacier, roaring and
 *   terra skills, the phases.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsAliteaDiff.test.js; the port lost CSkillAction_Direction and g_featherOffsets).
 */

import { CSkillAction, ScreenDirection } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { ez2str, launchLine, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

/** the shape-shift forms (CGameActor::GetShapeShift) */
const FORM_WEREWOLF = 1;
const FORM_WERERAPTOR = 2;

/** the elemental bases' motions */
const CAST_MOTION_EARTH = 60;
const CAST_MOTION_ICE_THUNDER = 61;
const ATTACK_MOTION_EARTH = 62;
const ATTACK_MOTION_ICE_THUNDER = 64;

/** the raptor's feathers (SpawnAttack02Effect): along the attack, a little ahead, behind or on the row */
const FEATHER_OFFSETS = [0.0, f32(0.1), f32(-0.1)];

// ---------------------------------------------------------------- the bases

/** CSkillAction_AnimalForm: CanUse, the actor shape-shifted into the class's form (IsInForm) */
class CSkillAction_AnimalForm extends CSkillAction {
	CanUse(actor) {
		return actor && actor.HasShapeShift() && this.IsInForm(actor);
	}
}

/** CSkillAction_Direction: the screen's four directions (not a CSkillAction; CSkillAction_DamageWereRaptorForm's second base) */
class CSkillAction_Direction {
	/** SCREEN_UP 0, SCREEN_LEFT 1, SCREEN_DOWN 2, SCREEN_RIGHT 3, or -1 (SkillActionCommon's ScreenDirection) */
	GetDirection(angle) {
		return ScreenDirection(angle);
	}

	/** as an unsigned int: -1 is not one */
	IsValidDirection(direction) {
		return direction >>> 0 <= 3;
	}
}

/** the left and down directions mirror the raptor's effects */
const isFlipped = direction => direction === 1 || direction === 2;

class CSkillAction_DamageWereRaptorForm extends CSkillAction_AnimalForm {
	PlayFormAttackEffect(actor) {
		if (actor) {
			spawnOn(actor, ez2str.EffectId('dr_hit_wereraptor'));
		}
	}

	/** the named effect on the target, turned (and mirrored, then turned back 180°) by the screen direction of the attack */
	SpawnDirectionalEffect(source, target, name) {
		const angle = screenAngle(source, target);
		const direction = this.GetDirection(angle);
		if (!this.IsValidDirection(direction)) {
			return;
		}
		const flipped = isFlipped(direction);
		const effect = spawnOn(target, ez2str.EffectId(name));
		if (effect) {
			effect.SetFlipX(+flipped);
			const offset = flipped ? -180.0 : 0.0;
			effect.SetAngle((toInt(f32(angle + offset)) + 360) % 360);
		}
	}

	IsInForm(actor) {
		return actor.GetShapeShift() === FORM_WERERAPTOR;
	}

	OnSkillDamage(source, target, hitIndex) {
		this.PlayFormAttackEffect(target);
	}

	SpawnAttack00Effect(source, target) {
		if (source && target) {
			this.SpawnDirectionalEffect(source, target, 'attack_00');
		}
	}

	SpawnAttack01Effect(source, target) {
		if (source && target) {
			this.SpawnDirectionalEffect(source, target, 'attack_01');
		}
	}

	/**
	 * the feathers: three rows (1, 3, 5 feathers, 7.5 apart across the attack) a third, two and three thirds of 35
	 * along the attack from the caster, each feather there or not at random, a little ahead or behind, fading in
	 * from 150, 275 and 400 ms (+ up to 100), at 0.7 to 1.0 scale
	 */
	SpawnAttack02Effect(source, target) {
		if (!target || !source) {
			return;
		}
		const targetPosition = target.render.position;
		const sourcePosition = source.render.position;
		const angle = screenAngle(source, target);
		const direction = this.GetDirection(angle);
		if (!this.IsValidDirection(direction)) {
			return;
		}
		const effectId = ez2str.EffectId('attack_02');
		const flipped = isFlipped(direction);
		// forward: 35 along the attack; right: 7.5 across it (forward × up)
		const deltaY = f32(targetPosition.y - sourcePosition.y);
		const deltaX = f32(targetPosition.x - sourcePosition.x);
		const deltaZ = f32(targetPosition.z - sourcePosition.z);
		const inverseLength = f32(
			1.0 / f32(Math.sqrt(f32(f32(f32(deltaY * deltaY) + f32(deltaX * deltaX)) + f32(deltaZ * deltaZ))))
		);
		const forwardY = f32(f32(inverseLength * deltaY) * 35.0);
		const forwardX = f32(f32(inverseLength * deltaX) * 35.0);
		const forwardZ = f32(f32(inverseLength * deltaZ) * 35.0);
		const sideX = f32(f32(forwardY * 0.0) - forwardZ);
		const sideY = f32(f32(forwardZ * 0.0) - f32(forwardX * 0.0));
		const sideZ = f32(forwardX - f32(forwardY * 0.0));
		const inverseSide = f32(
			1.0 / f32(Math.sqrt(f32(f32(f32(sideY * sideY) + f32(sideX * sideX)) + f32(sideZ * sideZ))))
		);
		const rightX = f32(f32(inverseSide * sideX) * 7.5);
		const rightY = f32(f32(inverseSide * sideY) * 7.5);
		const rightZ = f32(f32(inverseSide * sideZ) * 7.5);
		let count = 1;
		let row = 0;
		for (let fadeIn = 150; fadeIn < 525; fadeIn += 125) {
			const advance = f32((row + 1) / 3.0);
			const baseX = f32(f32(f32(forwardX * advance) + source.render.position.x) - f32(rightX * row));
			const baseY = f32(f32(f32(forwardY * advance) + source.render.position.y) - f32(rightY * row));
			const baseZ = f32(f32(f32(forwardZ * advance) + source.render.position.z) - f32(rightZ * row));
			for (let column = 0; column < count; ++column) {
				if (Math.max(rt.rand() % 2, 0) !== 0) {
					continue;
				}
				const offset = FEATHER_OFFSETS[Math.max(rt.rand() % 3, 0)];
				const position = vec3(
					f32(f32(f32(rightX * column) + baseX) + f32(offset * forwardX)),
					f32(f32(f32(rightY * column) + baseY) + f32(offset * forwardY)),
					f32(f32(f32(rightZ * column) + baseZ) + f32(offset * forwardZ))
				);
				const fade = Math.max(rt.rand() % 101, 0) + fadeIn;
				const scale = Math.max(rt.rand() % 11, 7);
				const effect = rt.g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
				if (effect) {
					effect.SetFlipX(+flipped);
					effect.SetDelay(fade);
					effect.SetScale(f32(scale * f32(0.1)));
				}
			}
			count += 2;
			++row;
		}
	}
}

// the raptor's second base (C++ multiple inheritance): CSkillAction_Direction's methods on its prototype
for (const name of ['GetDirection', 'IsValidDirection']) {
	Object.defineProperty(CSkillAction_DamageWereRaptorForm.prototype, name, {
		value: CSkillAction_Direction.prototype[name],
		writable: true,
		configurable: true
	});
}

class CSkillAction_DamageWereWolfForm extends CSkillAction_AnimalForm {
	PlayFormAttackEffect(actor) {
		if (actor) {
			spawnOn(actor, ez2str.EffectId('dr_hit_werewolf'));
		}
	}

	IsInForm(actor) {
		return actor.GetShapeShift() === FORM_WEREWOLF;
	}

	OnSkillDamage(source, target, hitIndex) {
		this.PlayFormAttackEffect(target);
	}
}

class CSkillAction_Earthing extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_EARTH;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_EARTH;
	}

	/** EF_HIT1 launched on the target, sent to its position */
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			launchLine(target, EF.EF_HIT1, target);
		}
	}
}

class CSkillAction_Icing extends CSkillAction {
	/** the ice hit on the target, at 0.9 scale */
	SpawnIcing(target) {
		if (target) {
			const effect = spawnOn(target, ez2str.EffectId('ice_hit'));
			if (effect) {
				effect.SetScale(f32(0.9));
			}
		}
	}

	GetSkillCastMotion() {
		return CAST_MOTION_ICE_THUNDER;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_ICE_THUNDER;
	}

	OnSkillDamage(source, target, hitIndex) {
		this.SpawnIcing(target);
	}
}

class CSkillAction_Thundering extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_ICE_THUNDER;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_ICE_THUNDER;
	}

	/** PlayThunderEffect is the subclass's (green for the basic skills, yellow for the expanded) */
	OnSkillDamage(source, target, hitIndex) {
		this.PlayThunderEffect(target);
	}
}

class CSkillAction_ThunderingBasic extends CSkillAction_Thundering {
	PlayThunderEffect(source) {
		if (source) {
			spawnOn(source, ez2str.EffectId('thundering_attack_g'));
		}
	}
}

class CSkillAction_ThunderingExpand extends CSkillAction_Thundering {
	PlayThunderEffect(source) {
		if (source) {
			spawnOn(source, ez2str.EffectId('thundering_attack_y'));
		}
	}
}

// ---------------------------------------------------------------- the skills

/** the quills and roaring piercers: spawned on the caster as x, y, z numbers (the client's other Spawn) */
function spawnOnByNumbers(actor, effectId) {
	return rt.g_effectMgr.Spawn(actor.render.accountId, effectId, 0.0, 0.0, 0.0, 0, -1, 0, 0);
}

class CSkillAction_AT_ALPHA_CLAW extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 76;
	}

	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		spawnOn(target, ez2str.EffectId('alpha_claw'));
	}
}

class CSkillAction_AT_PULSE_OF_MADNESS extends CSkillAction_DamageWereWolfForm {
	GetSkillCastMotion() {
		return 66;
	}

	GetSkillAttackMotion() {
		return 68;
	}

	/** the client asks CanUse and draws whatever it answers (and reads the caster without checking it) */
	OnSkillEffect(level, source, target) {
		this.CanUse(source);
		spawnOn(source, ez2str.EffectId('pulse_of_madness'));
	}
}

class CSkillAction_AT_FRENZY_FANG extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 70;
	}

	/** the fang on the caster, mirrored unless the target is to its left on the screen (90° to 270°) */
	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		const effect = spawnOn(source, ez2str.EffectId('frenzy_fang'));
		if (effect) {
			const angle = screenAngle(source, target);
			effect.SetFlipX(+!(angle >= 90.0 && angle <= 270.0));
		}
	}
}

class CSkillAction_AT_PINION_SHOT extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_EARTH;
	}

	GetSkillAttackMotion() {
		return 78;
	}

	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		const effect = spawnOn(source, ez2str.EffectId('pinion_shot'));
		if (effect) {
			effect.SetAngle(screenAngle(source, target));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		this.SpawnAttack01Effect(source, target);
	}
}

/** a quill shot: the quills on the caster turned toward the target, and the quill line to it */
function shootQuills(source, target, effectId) {
	const effect = spawnOnByNumbers(source, effectId);
	if (effect) {
		effect.SetAngle(screenAngle(source, target));
		launchLine(source, EF.EF_QUILL_SPEAR_LINE, target);
	}
}

class CSkillAction_AT_QUILL_SPEAR extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return CAST_MOTION_EARTH;
	}

	GetSkillAttackMotion() {
		return 79;
	}

	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		shootQuills(source, target, ez2str.EffectId('quill_spear_3x7'));
	}
}

class CSkillAction_AT_QUILL_SPEAR_S extends CSkillAction_DamageWereRaptorForm {
	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		shootQuills(source, target, ez2str.EffectId('quill_spear_5x7'));
	}
}

class CSkillAction_AT_NATURE_HARMONY extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_ICE_THUNDER;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_ICE_THUNDER;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('nature_harmony'));
		}
	}
}

class CSkillAction_AT_GRAVITY_HOLE extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_ICE_THUNDER;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_ICE_THUNDER;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			launchLine(target, EF.EF_HIT1, target);
		}
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('gravity_hole'));
			spawnOn(source, ez2str.EffectId('gravity_hole_bottom'));
		}
	}
}

class CSkillAction_AT_CHILLING_BLAST extends CSkillAction_Icing {
	GetSkillAttackMotion() {
		return 65;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('chilling_blast'));
			spawnOn(source, ez2str.EffectId('chilling_blast_bottom'));
		}
	}
}

class CSkillAction_AT_GLACIER_MONOLITH extends CSkillAction_Icing {
	GetSkillScopeType() {
		return 9;
	}

	GetSkillAttackMotion() {
		return 65;
	}
}

class CSkillAction_AT_GLACIER_NOVA extends CSkillAction_Icing {
	GetSkillAttackMotion() {
		return 65;
	}

	OnGroundSkillEffect(position, level, actor) {
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('glacier_nova'), position, 0, -1, 0, 0);
	}
}

class CSkillAction_AT_GLACIER_SHARD extends CSkillAction_Icing {
	/** the target mark on the caster while the cast lasts (the level's argument: the cast time) */
	OnGroundSkillCast(level, source, position) {
		if (source) {
			const effect = spawnOn(source, ez2str.EffectId('glacier_shard_target'));
			if (effect) {
				effect.SetLifeTime(level);
			}
		}
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('glacier_shard'));
		}
	}
}

class CSkillAction_AT_GLACIER_STOMP extends CSkillAction_Icing {
	GetSkillAttackMotion() {
		return 65;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('glacier_stomp'));
		}
	}
}

class CSkillAction_AT_ROARING_CHARGE extends CSkillAction_ThunderingBasic {
	GetSkillAttackMotion() {
		return 65;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('roaring_charge'));
			spawnOn(source, ez2str.EffectId('roaring_charge_bottom'));
		}
	}
}

class CSkillAction_AT_ROARING_CHARGE_S extends CSkillAction_ThunderingExpand {
	GetSkillAttackMotion() {
		return 65;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('roaring_charge_s'));
			spawnOn(source, ez2str.EffectId('roaring_charge_s_bottom'));
		}
	}
}

/** a roaring piercer: on the caster, turned from the target toward the caster */
function pierce(source, target, effectId) {
	const effect = spawnOnByNumbers(source, effectId);
	if (effect) {
		effect.SetAngle(screenAngle(target, source));
	}
}

class CSkillAction_AT_ROARING_PIERCER extends CSkillAction_ThunderingBasic {
	OnSkillEffect(level, source, target) {
		if (source && target) {
			pierce(source, target, ez2str.EffectId('roaring_piercer_g'));
		}
	}
}

class CSkillAction_AT_ROARING_PIERCER_S extends CSkillAction_ThunderingExpand {
	OnSkillEffect(level, source, target) {
		if (source && target) {
			pierce(source, target, ez2str.EffectId('roaring_piercer_y'));
		}
	}
}

/** an effect on the actor at the given offset, shown after the delay */
function spawnDelayed(actor, effectId, offset, delay) {
	const effect = rt.g_effectMgr.Spawn(actor.render.accountId, effectId, offset, 0, -1, 0, 0);
	if (effect) {
		effect.SetDelay(delay);
	}
}

class CSkillAction_AT_FURIOS_STORM extends CSkillAction_Thundering {
	GetSkillAttackMotion() {
		return 65;
	}

	/**
	 * the muted thunder cast on the caster for 1 s, then four storms (and floors) 250 ms apart, each storm A or B
	 * at random; the storms and the floors each share one position
	 */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const cast = spawnOn(source, ez2str.EffectId('thundering_cast_mute'));
		if (cast) {
			cast.SetLifeTime(1000);
		}
		const stormA = ez2str.EffectId('furios_storm_a');
		const stormABottom = ez2str.EffectId('furios_storm_a_bottom');
		const stormB = ez2str.EffectId('furios_storm_b');
		const stormBBottom = ez2str.EffectId('furios_storm_b_bottom');
		const stormPosition = vec3(0.0, 0.0, 0.0);
		const bottomPosition = vec3(0.0, 0.0, 0.0);
		for (let delay = 0; delay < 1000; delay += 250) {
			const variantA = Math.max(rt.rand() % 2, 0) !== 0;
			spawnDelayed(source, variantA ? stormA : stormB, stormPosition, delay);
			spawnDelayed(source, variantA ? stormABottom : stormBBottom, bottomPosition, delay);
		}
	}

	/** no thunder on its hits */
	PlayThunderEffect(source) {}
}

class CSkillAction_AT_ALPHA_PHASE extends CSkillAction {
	GetSkillCastMotion() {
		return 66;
	}

	GetSkillAttackMotion() {
		return 68;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('alpha_phase'));
		}
	}
}

class CSkillAction_AT_APEX_PHASE extends CSkillAction {
	GetSkillAttackMotion() {
		return 80;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('apex_phase'));
		}
	}
}

class CSkillAction_AT_FLIP_FLAP extends CSkillAction {
	GetSkillAttackMotion() {
		return 80;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('flip_flap'));
		}
	}
}

class CSkillAction_AT_AERO_SYNC extends CSkillAction {
	IsSupport() {
		return true;
	}

	GetSkillAttackMotion() {
		return 70;
	}

	/** the sync on the caster, the main effect and its floor on the map where it stands */
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('aero_sync_sync'));
			rt.g_effectMgr.Spawn(0, ez2str.EffectId('aero_sync_main'), source.render.position, 0, -1, 0, 0);
			rt.g_effectMgr.Spawn(0, ez2str.EffectId('aero_sync_main_bottom'), source.render.position, 0, -1, 0, 0);
		}
	}
}

class CSkillAction_AT_SAVAGE_LUNGE extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 73;
	}

	/** the bite line from the caster to the target, the lunge and its floor on the map at the target */
	OnSkillEffect(level, source, target) {
		if (!target || !this.CanUse(source)) {
			return;
		}
		launchLine(source, EF.EF_CRUEL_BITE_LINE, target);
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('savage_lunge'), target.render.position, 0, -1, 0, 0);
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('savage_lunge_bottom'), target.render.position, 0, -1, 0, 0);
	}
}

class CSkillAction_AT_TEMPEST_FLAP extends CSkillAction_DamageWereRaptorForm {
	GetSkillCastMotion() {
		return 66;
	}

	GetSkillAttackMotion() {
		return 67;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('tempest_flap'));
			spawnOn(target, ez2str.EffectId('tempest_flap_bottom'));
		}
	}
}

class CSkillAction_AT_TERRA_HARVEST extends CSkillAction_Earthing {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_EARTH;
	}

	/** red or yellow at random, with its floor */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		const red = Math.max(rt.rand() % 2, 0) !== 0;
		const effectId = ez2str.EffectId(red ? 'terra_harvest_red' : 'terra_harvest_yellow');
		const floorId = ez2str.EffectId(red ? 'terra_harvest_red_bottom' : 'terra_harvest_yellow_bottom');
		spawnOn(target, effectId);
		spawnOn(target, floorId);
	}
}

class CSkillAction_AT_TERRA_WAVE extends CSkillAction_Earthing {
	OnGroundSkillEffect(position, level, actor) {
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('terra_wave'), position, 0, -1, 0, 0);
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('terra_wave_bottom'), position, 0, -1, 0, 0);
	}
}

class CSkillAction_AT_SOLID_STOMP extends CSkillAction_Earthing {
	GetSkillAttackMotion() {
		return 63;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('solid_stomp'));
			spawnOn(target, ez2str.EffectId('solid_stomp_bottom'));
		}
	}
}

class CSkillAction_AT_ZEPHYR_LINK extends CSkillAction {
	GetSkillAttackMotion() {
		return 0;
	}
}

class CSkillAction_AT_PRIMAL_CLAW extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 72;
	}

	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		spawnOn(target, ez2str.EffectId('primal_claw'));
	}
}

class CSkillAction_AT_FERAL_CLAW extends CSkillAction_DamageWereWolfForm {
	GetSkillAttackMotion() {
		return 71;
	}

	OnSkillEffect(level, source, target) {
		if (!this.CanUse(source) || !target) {
			return;
		}
		spawnOn(target, ez2str.EffectId('feral_claw'));
	}
}

/** the classes, by their client names (the bases included: the Druid's and Karnos' classes derive from them) */
export const classes = {
	CSkillAction_AT_AERO_SYNC,
	CSkillAction_AT_ALPHA_CLAW,
	CSkillAction_AT_ALPHA_PHASE,
	CSkillAction_AT_APEX_PHASE,
	CSkillAction_AT_CHILLING_BLAST,
	CSkillAction_AT_FERAL_CLAW,
	CSkillAction_AT_FLIP_FLAP,
	CSkillAction_AT_FRENZY_FANG,
	CSkillAction_AT_FURIOS_STORM,
	CSkillAction_AT_GLACIER_MONOLITH,
	CSkillAction_AT_GLACIER_NOVA,
	CSkillAction_AT_GLACIER_SHARD,
	CSkillAction_AT_GLACIER_STOMP,
	CSkillAction_AT_GRAVITY_HOLE,
	CSkillAction_AT_NATURE_HARMONY,
	CSkillAction_AT_PINION_SHOT,
	CSkillAction_AT_PRIMAL_CLAW,
	CSkillAction_AT_PULSE_OF_MADNESS,
	CSkillAction_AT_QUILL_SPEAR,
	CSkillAction_AT_QUILL_SPEAR_S,
	CSkillAction_AT_ROARING_CHARGE,
	CSkillAction_AT_ROARING_CHARGE_S,
	CSkillAction_AT_ROARING_PIERCER,
	CSkillAction_AT_ROARING_PIERCER_S,
	CSkillAction_AT_SAVAGE_LUNGE,
	CSkillAction_AT_SOLID_STOMP,
	CSkillAction_AT_TEMPEST_FLAP,
	CSkillAction_AT_TERRA_HARVEST,
	CSkillAction_AT_TERRA_WAVE,
	CSkillAction_AT_ZEPHYR_LINK,
	CSkillAction_AnimalForm,
	CSkillAction_DamageWereRaptorForm,
	CSkillAction_DamageWereWolfForm,
	CSkillAction_Earthing,
	CSkillAction_Icing,
	CSkillAction_Thundering,
	CSkillAction_ThunderingBasic,
	CSkillAction_ThunderingExpand
};

/** CSkillAction_Direction, not a CSkillAction (CSkillAction_DamageWereRaptorForm's second base) */
export { CSkillAction_Direction };

/** SkillActionRegistrar (SkillActionAlitea.cpp's end): skill id -> class */
export const registry = {
	6576: 'CSkillAction_AT_PULSE_OF_MADNESS', // AT_PULSE_OF_MADNESS
	6577: 'CSkillAction_AT_ALPHA_PHASE', // AT_ALPHA_PHASE
	6578: 'CSkillAction_AT_PRIMAL_CLAW', // AT_PRIMAL_CLAW
	6579: 'CSkillAction_AT_FERAL_CLAW', // AT_FERAL_CLAW
	6580: 'CSkillAction_AT_ALPHA_CLAW', // AT_ALPHA_CLAW
	6581: 'CSkillAction_AT_SAVAGE_LUNGE', // AT_SAVAGE_LUNGE
	6582: 'CSkillAction_AT_FRENZY_FANG', // AT_FRENZY_FANG
	6583: 'CSkillAction_AT_FLIP_FLAP', // AT_FLIP_FLAP
	6585: 'CSkillAction_AT_APEX_PHASE', // AT_APEX_PHASE
	6586: 'CSkillAction_AT_PINION_SHOT', // AT_PINION_SHOT
	6587: 'CSkillAction_AT_ZEPHYR_LINK', // AT_ZEPHYR_LINK
	6588: 'CSkillAction_AT_QUILL_SPEAR', // AT_QUILL_SPEAR
	6589: 'CSkillAction_AT_QUILL_SPEAR_S', // AT_QUILL_SPEAR_S
	6590: 'CSkillAction_AT_TEMPEST_FLAP', // AT_TEMPEST_FLAP
	6591: 'CSkillAction_AT_AERO_SYNC', // AT_AERO_SYNC
	6592: 'CSkillAction_AT_GLACIER_MONOLITH', // AT_GLACIER_MONOLITH
	6593: 'CSkillAction_AT_GLACIER_NOVA', // AT_GLACIER_NOVA
	6594: 'CSkillAction_AT_GLACIER_SHARD', // AT_GLACIER_SHARD
	6595: 'CSkillAction_AT_GLACIER_STOMP', // AT_GLACIER_STOMP
	6596: 'CSkillAction_AT_CHILLING_BLAST', // AT_CHILLING_BLAST
	6597: 'CSkillAction_AT_ROARING_PIERCER', // AT_ROARING_PIERCER
	6598: 'CSkillAction_AT_ROARING_PIERCER_S', // AT_ROARING_PIERCER_S
	6599: 'CSkillAction_AT_ROARING_CHARGE', // AT_ROARING_CHARGE
	6600: 'CSkillAction_AT_ROARING_CHARGE_S', // AT_ROARING_CHARGE_S
	6601: 'CSkillAction_AT_FURIOS_STORM', // AT_FURIOS_STORM
	6602: 'CSkillAction_AT_TERRA_WAVE', // AT_TERRA_WAVE
	6603: 'CSkillAction_AT_TERRA_HARVEST', // AT_TERRA_HARVEST
	6604: 'CSkillAction_AT_SOLID_STOMP', // AT_SOLID_STOMP
	6605: 'CSkillAction_AT_GRAVITY_HOLE', // AT_GRAVITY_HOLE
	6607: 'CSkillAction_AT_NATURE_HARMONY' // AT_NATURE_HARMONY
};
