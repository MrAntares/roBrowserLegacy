/**
 * Renderer/Effects/Skill/SkillActionSkyEmperor.js
 *
 * The Sky Emperor's skill actions (the client's Contents/Skills/SkillActionSkyEmperor.cpp):
 * - All in the Sky: its effect on the target as the cast begins;
 * - the kicks and blasts with an attack motion of their own (52, 53): Dawn Break and Midnight Kick on the caster,
 *   Noon Blast on the target, Rising Sun and Rising Moon only the motion;
 * - Sky Sun and Sunset Blast: the blast, then six small ones at random within 15 of the target, 32 ms apart;
 * - Sky Moon: the moon and its floor on the target when the caster's attack lands, a hit on each damage;
 * - Star Light Kick: the caster's forced animation 27, the kick and its floor on the target, a hit on each damage;
 * - Star Burst, Star Cannon and Twinkling Galaxy: they keep the attack motion (and the last two its speed).
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSkyEmperorDiff.test.js).
 */

import { CSkillAction, ClampedRandom } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3, vset } from '../RagEffect/CppRuntime.js';
import { attackHitDelay, ez2str, launchEffect, spawnOn } from './SkillActionHelpers.js';

/** the actor's animations for the skills' attacks */
const ATTACK_MOTION_SWING = 2;
const ATTACK_MOTION_SUN = 52;
const ATTACK_MOTION_MOON = 53;

/** the small blasts of Sky Sun and Sunset Blast: how many, how far from the target at most, how far apart (ms) */
const SMALL_BLASTS = 6;
const SMALL_BLAST_SPREAD = 15;
const SMALL_BLAST_INTERVAL = 32;

/**
 * the small blasts: each on the map at the target, moved to a random cell offset (z drawn first, then x); the
 * first one the effect list cannot make ends them
 */
function scatterSmallBlasts(target, smallEffectId) {
	const position = target.render.position;
	for (let index = 0; index < SMALL_BLASTS; ++index) {
		const effect = rt.g_effectMgr.Spawn(0, smallEffectId, position, 0, -1, 0, 0);
		if (!effect) {
			return;
		}
		const offsetZ = SMALL_BLAST_SPREAD - ClampedRandom(2 * SMALL_BLAST_SPREAD);
		const offsetX = SMALL_BLAST_SPREAD - ClampedRandom(2 * SMALL_BLAST_SPREAD);
		vset(
			effect.positionVector,
			vec3(Math.fround(position.x + offsetX), Math.fround(position.y + 0.0), Math.fround(position.z + offsetZ))
		);
		effect.SetDelay(index * SMALL_BLAST_INTERVAL);
	}
}

/** only its cast (SkillActionSkyEmperor.cpp:202: OnSkillCast, SkillActions.js's CLASS_SKILL_CAST) */
class CSkillAction_SKE_ENCHANTING_SKY extends CSkillAction {}

class CSkillAction_SKE_ALL_IN_THE_SKY extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_MOON;
	}

	OnTargetSkillCast(source, target, delay) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ske_all_in_the_sky'));
		}
	}
}

class CSkillAction_SKE_SKY_SUN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		spawnOn(source, ez2str.EffectId('sky_sun'));
		scatterSmallBlasts(target, ez2str.EffectId('sky_sun_small'));
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('sky_sun_hit'));
		}
	}
}

class CSkillAction_SKE_SKY_MOON extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	/** when the caster's attack lands (the client reads the caster without checking it) */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		const delay = attackHitDelay(source);
		const moon = spawnOn(target, ez2str.EffectId('sky_moon'));
		if (moon) {
			moon.SetDelay(delay);
		}
		const floor = spawnOn(target, ez2str.EffectId('sky_moon_bottom'));
		if (floor) {
			floor.SetDelay(delay);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('sky_moon_hit'));
		}
	}
}

class CSkillAction_SKE_STAR_LIGHT_KICK extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		launchEffect(source, EF.EF_FORCE_ANIM_27);
		spawnOn(target, ez2str.EffectId('star_light_kick'));
		spawnOn(target, ez2str.EffectId('star_light_kick_bottom'));
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('star_light_kick_hit'));
		}
	}
}

class CSkillAction_SKE_RISING_SUN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SUN;
	}
}

class CSkillAction_SKE_NOON_BLAST extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SUN;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ske_noon_blast'));
		}
	}
}

class CSkillAction_SKE_SUNSET_BLAST extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SUN;
	}

	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		spawnOn(target, ez2str.EffectId('sunset_blast'));
		scatterSmallBlasts(target, ez2str.EffectId('sunset_blast_small'));
	}
}

class CSkillAction_SKE_RISING_MOON extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_MOON;
	}
}

class CSkillAction_SKE_MIDNIGHT_KICK extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_MOON;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ske_midnight_kick'));
		}
	}
}

class CSkillAction_SKE_DAWN_BREAK extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_MOON;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ske_dawn_break'));
		}
	}
}

class CSkillAction_SKE_TWINKLING_GALAXY extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	KeepSkillAttackSpeed() {
		return true;
	}
}

class CSkillAction_SKE_STAR_BURST extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}
}

class CSkillAction_SKE_STAR_CANNON extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	KeepSkillAttackSpeed() {
		return true;
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_SKE_ALL_IN_THE_SKY,
	CSkillAction_SKE_DAWN_BREAK,
	CSkillAction_SKE_ENCHANTING_SKY,
	CSkillAction_SKE_MIDNIGHT_KICK,
	CSkillAction_SKE_NOON_BLAST,
	CSkillAction_SKE_RISING_MOON,
	CSkillAction_SKE_RISING_SUN,
	CSkillAction_SKE_SKY_MOON,
	CSkillAction_SKE_SKY_SUN,
	CSkillAction_SKE_STAR_BURST,
	CSkillAction_SKE_STAR_CANNON,
	CSkillAction_SKE_STAR_LIGHT_KICK,
	CSkillAction_SKE_SUNSET_BLAST,
	CSkillAction_SKE_TWINKLING_GALAXY
};

/** SkillActionRegistrar (SkillActionSkyEmperor.cpp's end): skill id -> class */
export const registry = {
	5475: 'CSkillAction_SKE_ENCHANTING_SKY', // SKE_ENCHANTING_SKY
	5465: 'CSkillAction_SKE_RISING_SUN', // SKE_RISING_SUN
	5466: 'CSkillAction_SKE_NOON_BLAST', // SKE_NOON_BLAST
	5467: 'CSkillAction_SKE_SUNSET_BLAST', // SKE_SUNSET_BLAST
	5468: 'CSkillAction_SKE_RISING_MOON', // SKE_RISING_MOON
	5469: 'CSkillAction_SKE_MIDNIGHT_KICK', // SKE_MIDNIGHT_KICK
	5470: 'CSkillAction_SKE_DAWN_BREAK', // SKE_DAWN_BREAK
	5471: 'CSkillAction_SKE_TWINKLING_GALAXY', // SKE_TWINKLING_GALAXY
	5472: 'CSkillAction_SKE_STAR_BURST', // SKE_STAR_BURST
	5473: 'CSkillAction_SKE_STAR_CANNON', // SKE_STAR_CANNON
	5474: 'CSkillAction_SKE_ALL_IN_THE_SKY', // SKE_ALL_IN_THE_SKY
	5502: 'CSkillAction_SKE_SKY_SUN', // SKE_SKY_SUN
	5503: 'CSkillAction_SKE_SKY_MOON', // SKE_SKY_MOON
	5504: 'CSkillAction_SKE_STAR_LIGHT_KICK' // SKE_STAR_LIGHT_KICK
};
