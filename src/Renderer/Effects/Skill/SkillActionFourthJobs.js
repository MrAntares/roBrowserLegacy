/**
 * Renderer/Effects/Skill/SkillActionFourthJobs.js
 *
 * The 4th jobs' skill actions the client keeps in Contents/Skills/SkillInfo.cpp (with the Ranger's Unlimit):
 * - the Abyss Chaser (ABC_): Abyss Flame, the chasing line and its rings (Chasing Break, Chasing Shot), Hit and
 *   Sliding;
 * - the Biolo (BO_): the powders, Mayhemic Thorns, Dust Explosion (three pairs of opposite blasts round the target);
 * - the Cardinal's Divinus Flos, the Arch Mage's Energy Conversion, the Elemental Master's Psychic Stream, the
 *   Inquisitor's Blazing Flame Blast;
 * - the Dragon Knight (DK_): the servant weapon's attacks and signs, Storm Slash (its sounds by level), Dragonic
 *   Breath (four hits round the target), Dragonic Pierce (turned and mirrored by the screen direction), Hack and
 *   Slasher, Charging Pierce, Madness Crusher, Vigor;
 * - the Shadow Cross (SHC_): Cross Slash, Dancing Knife, Impact Crater, Shadow Exceed, Shadow Stab.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSkillInfoDiff.test.js, with SkillActionHeroes.js and SkillActionMonsters.js).
 */

import { CSkillAction, ClampedRandom, RandomInRange, ScreenDirection } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vcopy, vec3, vset } from '../RagEffect/CppRuntime.js';
import { attackHitDelay, ez2str, launchEffect, launchLine, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;
const PI = f32(3.141592);

/** the 4th jobs' attack motion */
const ATTACK_MOTION_4TH = 2;

/** an effect and its floor on the actor (in that order) */
function spawnBoth(actor, firstId, secondId) {
	spawnOn(actor, firstId);
	spawnOn(actor, secondId);
}

/** a ring piece on the ground: its turn, the small scale of the chasing rings */
const CHASING_RING_PIECES = 8;
const CHASING_RING_STEP = 45;
const CHASING_RING_SCALE = f32(0.15);

// ---------------------------------------------------------------- the Abyss Chaser

class CSkillAction_ABC_ABYSS_FLAME extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('abyss_flame'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('abyss_flame_hit'));
		}
	}
}

class CSkillAction_ABC_ABYSS_FLAME_ATK extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('abyss_flame_target'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('abyss_flame_hit'));
		}
	}
}

class CSkillAction_ABC_CHASING_BREAK extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	SuppressAttackSkillArrow() {
		return true;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('chasing_break_hit'));
		}
	}

	/** the chasing line to the target, then its ring of eight on the ground, each shown after up to 150 ms */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		launchLine(source, EF.EF_ABC_CHASING_LINE, target);
		for (let index = 0; index < CHASING_RING_PIECES; ++index) {
			const effect = spawnOn(target, ez2str.EffectId('chasing_break'));
			if (effect) {
				effect.SetAngle(index * CHASING_RING_STEP);
				effect.SetDelay(ClampedRandom(150));
				effect.SetScale(CHASING_RING_SCALE);
				effect.EnableGroundRender();
			}
		}
	}
}

class CSkillAction_ABC_CHASING_SHOT extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	SuppressAttackSkillArrow() {
		return true;
	}

	/** the chasing line to the target, then its ring of eight on the ground (all at one shared offset) */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		launchLine(source, EF.EF_ABC_CHASING_LINE, target);
		const offset = vec3(0.0, 0.0, 0.0);
		for (let angle = 0; angle < 360; angle += CHASING_RING_STEP) {
			const effect = rt.g_effectMgr.Spawn(
				target.render.accountId,
				ez2str.EffectId('chasing_shot_single'),
				offset,
				0,
				-1,
				0,
				0
			);
			if (effect) {
				effect.SetAngle(angle);
				effect.SetScale(CHASING_RING_SCALE);
				effect.EnableGroundRender();
			}
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('chasing_shot_hitsub'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('chasing_shot_hit'));
		}
	}
}

class CSkillAction_ABC_HIT_AND_SLIDING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hit_and_sliding_hit'));
		}
	}
}

// ---------------------------------------------------------------- the Arch Mage, Cardinal, Elemental Master, Inquisitor

class CSkillAction_AG_ENERGY_CONVERSION extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			launchEffect(source, EF.EF_HEAL_BLUE_2);
			spawnOn(source, ez2str.EffectId('energy_conversion'));
		}
	}
}

class CSkillAction_CD_DIVINUS_FLOS extends CSkillAction {
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('divinus_flos_hit'));
		}
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('divinus_flos'), ez2str.EffectId('divinus_flos_bottom'));
		}
	}
}

class CSkillAction_EM_PSYCHIC_STREAM extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('psychic_stream'), ez2str.EffectId('psychic_stream_bottom'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('psychic_stream_hit'));
		}
	}
}

class CSkillAction_IQ_BLAZING_FLAME_BLAST extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('blazing_flame_blast_hit'));
		}
	}

	/** the blast on the target when the attack motion ends (the client reads the caster without checking it) */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		const delay = attackHitDelay(source);
		const effect = spawnOn(target, ez2str.EffectId('blazing_flame_blast'));
		if (effect) {
			effect.SetDelay(delay);
		}
	}
}

class CSkillAction_RA_UNLIMIT extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnBoth(source, ez2str.EffectId('unlimit_bottom'), ez2str.EffectId('unlimit'));
		}
	}
}

// ---------------------------------------------------------------- the Biolo

class CSkillAction_BO_EXPLOSIVE_POWDER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('explosive_powder'));
		}
	}

	KeepSkillAttackSpeed() {
		return true;
	}
}

class CSkillAction_BO_MAYHEMIC_THORNS extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('mayhemic_thorns'), ez2str.EffectId('mayhemic_thorns_bottom'));
		}
	}
}

class CSkillAction_BO_MYSTERY_POWDER extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('mistery_powder'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('mistery_powder_hit'));
		}
	}
}

/** Dust Explosion: 10 to 19 from the target, in a quarter of the circle */
const DUST_MIN_DISTANCE = 10;

/**
 * DustExplosionSpawner (SkillInfo.cpp:2044): a blast on the map in the quadrant (0 to 3, 90° each) round the
 * position: x from one random distance and angle (its sine), z from another (its cosine)
 */
function spawnDustExplosion(quadrant, position) {
	const start = quadrant * 90;
	const end = start + 90;
	let distance = Math.max(rt.rand() % 20, DUST_MIN_DISTANCE);
	let angle = RandomInRange(start, end);
	const offsetX = f32(f32(Math.sin(f32(f32(angle / 180.0) * PI))) * distance);
	distance = Math.max(rt.rand() % 20, DUST_MIN_DISTANCE);
	angle = RandomInRange(start, end);
	const offsetZ = f32(f32(Math.cos(f32(f32(angle / 180.0) * PI))) * distance);
	const spawnPosition = vec3(f32(offsetX + position.x), f32(position.y + 0.0), f32(offsetZ + position.z));
	return rt.g_effectMgr.Spawn(0, ez2str.EffectId('dust_explosion'), spawnPosition, 0, -1, 0, 0);
}

class CSkillAction_BO_DUST_EXPLOSION extends CSkillAction {
	/** three pairs of blasts in opposite quadrants round the target, 200 ms apart */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		const position = target.render.position;
		for (let delay = 0; delay < 600; delay += 200) {
			const quadrant = Math.max(rt.rand() % 4, 0);
			for (const side of [quadrant, (quadrant + 2) % 4]) {
				const effect = spawnDustExplosion(side, position);
				if (effect) {
					effect.SetDelay(delay);
				}
			}
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('dust_explosion_hit_bottom'), ez2str.EffectId('dust_explosion_hit'));
		}
	}
}

// ---------------------------------------------------------------- the Dragon Knight

/** the servant weapon's arrival: 100 ms plus 100 per unit of the caster's speed */
const servantDelay = actor => toInt(f32(f32(actor.render.speed * 100.0) + 100.0));

/** CServantWeaponNewEffect::Shoot's shot for the servant sign */
const SERVANT_SIGN_SHOT = 0x1453;

class CSkillAction_DK_SERVANTWEAPON_ATK extends CSkillAction {
	GetSkillAttackMotion() {
		return -1;
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('servantweapon_down'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('servantweapon_hit_bottom'), ez2str.EffectId('servantweapon_hit'));
		}
	}
}

class CSkillAction_DK_SERVANT_W_SIGN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	/** the caster's servant weapon shoots; the sign falls on the target */
	OnTargetSkillCast(source, targetActor, unused) {
		if (source) {
			const weapon = rt.g_effectMgr.Find(source.render.accountId, EF.EF_DK_SERVANTWEAPON);
			if (weapon) {
				weapon.Shoot(SERVANT_SIGN_SHOT);
			}
		}
		if (targetActor) {
			spawnBoth(targetActor, ez2str.EffectId('servant_sign_down_bottom'), ez2str.EffectId('servant_sign_down'));
		}
	}
}

/** an effect on the actor shown after the delay */
function spawnDelayed(actor, effectId, delay) {
	const effect = spawnOn(actor, effectId);
	if (effect) {
		effect.SetDelay(delay);
	}
}

class CSkillAction_DK_SERVANT_W_PHANTOM extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	/** the client looks the servant weapon up and does nothing with it */
	OnSkillEffect(level, source, target) {
		if (source) {
			rt.g_effectMgr.Find(source.render.accountId, EF.EF_DK_SERVANTWEAPON);
		}
	}

	/** on a signed target the phantom falls and hits when the weapon arrives; on another, its sub-effects */
	OnSkillHit(source, target, targetSkill) {
		if (!target) {
			return;
		}
		const delay = toInt(!source ? 500.0 : f32(f32(source.render.speed * 100.0) + 100.0));
		const sign = rt.g_effectMgr.Find(target.render.accountId, ez2str.EffectId('servant_sign'));
		if (sign) {
			spawnOn(target, ez2str.EffectId('servant_phantom_down'));
			spawnDelayed(target, ez2str.EffectId('servantweapon_hit_bottom'), delay);
			spawnDelayed(target, ez2str.EffectId('servantweapon_hit'), delay);
		} else {
			spawnDelayed(target, ez2str.EffectId('servant_phantom_sub_bottom'), delay);
			spawnDelayed(target, ez2str.EffectId('servant_phantom_sub'), delay);
		}
	}
}

class CSkillAction_DK_SERVANT_W_DEMOL extends CSkillAction {
	/** the client looks the servant weapon up and does nothing with it */
	OnSkillEffect(level, source, target) {
		if (source) {
			rt.g_effectMgr.Find(source.render.accountId, EF.EF_DK_SERVANTWEAPON);
		}
	}

	/** the weapons gather on the caster when they arrive; the demolition falls on the target from either side */
	OnSkillHit(source, target, targetSkill) {
		if (source) {
			spawnDelayed(source, ez2str.EffectId('servant_demolition_collect'), servantDelay(source));
		}
		if (target) {
			const leftDown = Math.max(rt.rand() % 2, 0) === 0;
			spawnOn(target, ez2str.EffectId(leftDown ? 'servant_demolition_leftdown' : 'servant_demolition_rightdown'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('servant_demolition_hit'));
		}
	}
}

class CSkillAction_DK_STORMSLASH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	/** the slash of the level on the caster, after 30 ms plus 50 per unit of speed, with a sound every 15 ms per level */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const delay = toInt(f32(f32(source.render.speed * 50.0) + 30.0));
		const effect = spawnOn(source, ez2str.EffectId(rt.formatBraces('stormslash_{}', level)));
		if (!effect) {
			return;
		}
		effect.SetDelay(delay);
		for (let i = 0; i < level; ++i) {
			const variant = (rt.rand() % 4) + 1;
			effect.AddEvent(0, rt.formatBraces('effect\\DK_STORMSLASH{}.wav', variant), i * 15, 0);
		}
	}
}

class CSkillAction_DK_MADNESS_CRUSHER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	IsSkillWithoutMotion() {
		return true;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('madness_crusher_bottom'), ez2str.EffectId('madness_crusher'));
		}
	}
}

/** Dragonic Pierce's turn by the effect's mirroring (horizontal unmirrored: left; vertical: up or down) */
const PIERCE_TURN_LEFT = -180.0;
const PIERCE_TURN_MIRRORED = -90.0;
const PIERCE_TURN_UNMIRRORED = -270.0;

class CSkillAction_DK_DRAGONIC_PIERCE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	/**
	 * the pierce on the target after the attack motion: horizontal for the left and right directions (mirrored to
	 * the right), vertical for up and down (mirrored up), turned by the attack's angle less the effect's own; its
	 * floor with the same delay
	 */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const direction = ScreenDirection(angle);
		if (direction === -1) {
			return;
		}
		const delay = attackHitDelay(source);
		const flip = !(direction === 1 || direction === 2);
		const horizontal = (direction & 1) !== 0;
		const effect = spawnOn(
			target,
			ez2str.EffectId(horizontal ? 'dragonic_pierce_horizon' : 'dragonic_pierce_vertical')
		);
		if (effect) {
			effect.SetDelay(delay);
			let offset;
			if (horizontal) {
				effect.SetFlipX(+flip);
				offset = flip ? 0.0 : PIERCE_TURN_LEFT;
			} else {
				effect.SetFlipY(+flip);
				offset = flip ? PIERCE_TURN_MIRRORED : PIERCE_TURN_UNMIRRORED;
			}
			effect.SetAngle((toInt(f32(angle + offset)) + 360) % 360);
		}
		const floor = spawnOn(target, ez2str.EffectId('dragonic_pierce_bottom'));
		if (floor) {
			floor.SetDelay(delay);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('dragonic_pierce_hit_bottom'), ez2str.EffectId('dragonic_pierce_hit'));
		}
	}
}

/** Dragonic Breath's hits: four, on the corners of a 10 × 10 square at the target, less up to 9 each way */
const BREATH_HITS = 4;
const BREATH_SPREAD = 10;

class CSkillAction_DK_DRAGONIC_BREATH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnBoth(target, ez2str.EffectId('dragonic_breath_bottom'), ez2str.EffectId('dragonic_breath'));
		}
	}

	/** the hits, spawned at the target and moved to their corners (the first that fails stops them) */
	OnSkillHit(source, target, targetSkill) {
		if (!target) {
			return;
		}
		for (let i = 0; i < BREATH_HITS; ++i) {
			const effect = rt.g_effectMgr.Spawn(
				0,
				ez2str.EffectId('dragonic_breath_hit'),
				vcopy(target.render.position),
				0,
				-1,
				0,
				0
			);
			if (!effect) {
				break;
			}
			const jitterY = Math.max(rt.rand() % 10, 0);
			const jitterX = Math.max(rt.rand() % 10, 0);
			const at = target.render.position;
			effect.positionVector = vset(
				effect.positionVector,
				vec3(
					f32((i % 2) * BREATH_SPREAD - jitterX + at.x),
					f32(toInt((i % 4) / 2) * BREATH_SPREAD - jitterY + at.y),
					f32(at.z + 0.0)
				)
			);
		}
	}
}

class CSkillAction_DK_HACKANDSLASHER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnBoth(source, ez2str.EffectId('hackandslash_bottom'), ez2str.EffectId('hackandslash'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hackandslash_hit'));
		}
	}
}

class CSkillAction_DK_HACKANDSLASHER_ATK extends CSkillAction {
	GetSkillAttackMotion() {
		return 0;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hackandslash_hit'));
		}
	}
}

class CSkillAction_DK_CHARGINGPIERCE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnBoth(source, ez2str.EffectId('chargingpierce_cast_bottom'), ez2str.EffectId('chargingpierce_cast'));
		}
	}
}

class CSkillAction_DK_VIGOR extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('vigor_cast'));
		}
	}
}

// ---------------------------------------------------------------- the Shadow Cross

class CSkillAction_SHC_CROSS_SLASH extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('cross_slash'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('cross_slash_hit'));
		}
	}
}

class CSkillAction_SHC_DANCING_KNIFE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('dancing_knife_hit'));
		}
	}
}

/** only its cast (SkillInfo.cpp:1276: OnSkillCast, SkillActions.js's CLASS_SKILL_CAST) */
class CSkillAction_SHC_ENCHANTING_SHADOW extends CSkillAction {}

class CSkillAction_SHC_IMPACT_CRATER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnBoth(source, ez2str.EffectId('impact_crater'), ez2str.EffectId('impact_crater_bottom'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('impact_crater_hit'));
		}
	}
}

class CSkillAction_SHC_SHADOW_EXCEED extends CSkillAction {
	/** the account id as an int (static_cast<int>) */
	OnSkillEffect(level, source, target) {
		if (source) {
			rt.g_effectMgr.Spawn(
				source.render.accountId | 0,
				EF.EF_SHC_SHADOW_EXCEED,
				vec3(0.0, 0.0, 0.0),
				0,
				-1,
				0,
				0
			);
		}
	}
}

class CSkillAction_SHC_SHADOW_STAB extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_4TH;
	}

	/** the stab on the caster, turned toward the target */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const effect = spawnOn(source, ez2str.EffectId('shadow_stab'));
		if (effect) {
			effect.SetAngle(angle);
		}
	}

	/** shadow_stab_hit1 (the client draws 0 or 1 and takes at least 1) */
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId(rt.formatBraces('shadow_stab_hit{}', Math.max(rt.rand() % 2, 1))));
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_ABC_ABYSS_FLAME,
	CSkillAction_ABC_ABYSS_FLAME_ATK,
	CSkillAction_ABC_CHASING_BREAK,
	CSkillAction_ABC_CHASING_SHOT,
	CSkillAction_ABC_HIT_AND_SLIDING,
	CSkillAction_AG_ENERGY_CONVERSION,
	CSkillAction_BO_DUST_EXPLOSION,
	CSkillAction_BO_EXPLOSIVE_POWDER,
	CSkillAction_BO_MAYHEMIC_THORNS,
	CSkillAction_BO_MYSTERY_POWDER,
	CSkillAction_CD_DIVINUS_FLOS,
	CSkillAction_DK_CHARGINGPIERCE,
	CSkillAction_DK_DRAGONIC_BREATH,
	CSkillAction_DK_DRAGONIC_PIERCE,
	CSkillAction_DK_HACKANDSLASHER,
	CSkillAction_DK_HACKANDSLASHER_ATK,
	CSkillAction_DK_MADNESS_CRUSHER,
	CSkillAction_DK_SERVANTWEAPON_ATK,
	CSkillAction_DK_SERVANT_W_DEMOL,
	CSkillAction_DK_SERVANT_W_PHANTOM,
	CSkillAction_DK_SERVANT_W_SIGN,
	CSkillAction_DK_STORMSLASH,
	CSkillAction_DK_VIGOR,
	CSkillAction_EM_PSYCHIC_STREAM,
	CSkillAction_IQ_BLAZING_FLAME_BLAST,
	CSkillAction_RA_UNLIMIT,
	CSkillAction_SHC_CROSS_SLASH,
	CSkillAction_SHC_DANCING_KNIFE,
	CSkillAction_SHC_ENCHANTING_SHADOW,
	CSkillAction_SHC_IMPACT_CRATER,
	CSkillAction_SHC_SHADOW_EXCEED,
	CSkillAction_SHC_SHADOW_STAB
};

/** SkillActionRegistrar (SkillInfo.cpp): skill id -> class */
export const registry = {
	5293: 'CSkillAction_SHC_ENCHANTING_SHADOW', // SHC_ENCHANTING_SHADOW
	5202: 'CSkillAction_DK_SERVANTWEAPON_ATK', // DK_SERVANTWEAPON_ATK
	5203: 'CSkillAction_DK_SERVANT_W_SIGN', // DK_SERVANT_W_SIGN
	5204: 'CSkillAction_DK_SERVANT_W_PHANTOM', // DK_SERVANT_W_PHANTOM
	5205: 'CSkillAction_DK_SERVANT_W_DEMOL', // DK_SERVANT_W_DEMOL
	5206: 'CSkillAction_DK_CHARGINGPIERCE', // DK_CHARGINGPIERCE
	5208: 'CSkillAction_DK_HACKANDSLASHER', // DK_HACKANDSLASHER
	5209: 'CSkillAction_DK_HACKANDSLASHER_ATK', // DK_HACKANDSLASHER_ATK
	5211: 'CSkillAction_DK_MADNESS_CRUSHER', // DK_MADNESS_CRUSHER
	5212: 'CSkillAction_DK_VIGOR', // DK_VIGOR
	5213: 'CSkillAction_DK_STORMSLASH', // DK_STORMSLASH
	5285: 'CSkillAction_SHC_SHADOW_EXCEED', // SHC_SHADOW_EXCEED
	5286: 'CSkillAction_SHC_DANCING_KNIFE', // SHC_DANCING_KNIFE
	5291: 'CSkillAction_SHC_SHADOW_STAB', // SHC_SHADOW_STAB
	5292: 'CSkillAction_SHC_IMPACT_CRATER', // SHC_IMPACT_CRATER
	6001: 'CSkillAction_DK_DRAGONIC_BREATH', // DK_DRAGONIC_BREATH
	6005: 'CSkillAction_BO_EXPLOSIVE_POWDER', // BO_EXPLOSIVE_POWDER
	6006: 'CSkillAction_BO_MAYHEMIC_THORNS', // BO_MAYHEMIC_THORNS
	6502: 'CSkillAction_DK_DRAGONIC_PIERCE', // DK_DRAGONIC_PIERCE
	6509: 'CSkillAction_BO_MYSTERY_POWDER', // BO_MYSTERY_POWDER
	6510: 'CSkillAction_BO_DUST_EXPLOSION', // BO_DUST_EXPLOSION
	6511: 'CSkillAction_SHC_CROSS_SLASH', // SHC_CROSS_SLASH
	6512: 'CSkillAction_ABC_HIT_AND_SLIDING', // ABC_HIT_AND_SLIDING
	6513: 'CSkillAction_ABC_CHASING_BREAK', // ABC_CHASING_BREAK
	6514: 'CSkillAction_ABC_CHASING_SHOT', // ABC_CHASING_SHOT
	6515: 'CSkillAction_ABC_ABYSS_FLAME', // ABC_ABYSS_FLAME
	6516: 'CSkillAction_AG_ENERGY_CONVERSION', // AG_ENERGY_CONVERSION
	6517: 'CSkillAction_EM_PSYCHIC_STREAM', // EM_PSYCHIC_STREAM
	6518: 'CSkillAction_CD_DIVINUS_FLOS', // CD_DIVINUS_FLOS
	6519: 'CSkillAction_IQ_BLAZING_FLAME_BLAST', // IQ_BLAZING_FLAME_BLAST
	6522: 'CSkillAction_ABC_ABYSS_FLAME_ATK' // ABC_ABYSS_FLAME_ATK
};
