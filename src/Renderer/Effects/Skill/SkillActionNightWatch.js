/**
 * Renderer/Effects/Skill/SkillActionNightWatch.js
 *
 * The Night Watch's skill actions (the client's Contents/Skills/SkillActionNightWatch.cpp), all fired with attack
 * motion 2 but Grenade Fragment:
 * - Intensive Aim and Hidden Card: their effect on the caster;
 * - Grenade Fragment: the fragment of the element chosen (the level) on the caster;
 * - The Vigilante at Night (gatling, shotgun): its floor on the caster, then cracks on the map round the target
 *   32 ms apart (7 within 15, or 4 within 10), each scaled at random;
 * - Only One Bullet: its effect on the target as the cast begins, each damage's hit turned as the caster sees it;
 * - Spiral Shooting, Magazine for One, Auto Firing Launcher: their effects on the target;
 * - Wild Fire, Basic Grenade (ground): the blast and its floor on the cell; Hasty Fire in the Hole: three blasts
 *   and floors 288 ms apart; Midnight Fallen: three floors 120° apart round the cell, 96 ms apart;
 * - Wild Shot: eight shots round the target 240 ms apart at random distances and angles; each damage's hit
 *   replaces the last;
 * - Grenades Dropping, Mission Bombard, Hasty Fire, Midnight Fallen: they keep the attack motion; ground scopes.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsNightWatchDiff.test.js).
 */

import { Add, CSkillAction, ClampedRandom, SpawnAt } from './SkillActionCommon.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vcopy, vec3, vset } from '../RagEffect/CppRuntime.js';
import { ez2str, screenAngle, skillElementName, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;

/** the actor's animation for the Night Watch's shots */
const ATTACK_MOTION_SHOOT = 2;

/** GetSkillScopeType's answers (the ground area the skill's cursor shows) */
const SCOPE_3 = 3;
const SCOPE_5 = 5;
const SCOPE_7 = 7;
const SCOPE_9 = 9;

/** the blast and its floor on the map at the cell */
function groundBlast(position, effectId, floorEffectId) {
	rt.g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
	rt.g_effectMgr.Spawn(0, floorEffectId, position, 0, -1, 0, 0);
}

/**
 * The Vigilante at Night's cracks: each on the map at the target, then moved to a random point of a 2×2 grid of
 * cells `spread` wide round it (x and y, the y offset drawn first), 32 ms apart, scaled at random from minScale
 * (percent, scaleRange values); the first the effect list cannot make ends them
 */
function vigilanteCracks(target, count, spread, minScale, scaleRange) {
	for (let index = 0; index < count; ++index) {
		const effect = rt.g_effectMgr.Spawn(
			0,
			ez2str.EffectId('the_vigilante_at_night_crack'),
			vcopy(target.render.position),
			0,
			-1,
			0,
			0
		);
		if (!effect) {
			return;
		}
		const offsetY = ClampedRandom(spread);
		const offsetX = ClampedRandom(spread);
		const position = target.render.position;
		vset(
			effect.positionVector,
			vec3(
				f32((index % 2) * spread - offsetX + position.x),
				f32(((index % 4) >> 1) * spread - offsetY + position.y),
				f32(position.z + 0.0)
			)
		);
		effect.SetDelay(index * 32);
		effect.SetScale(f32((ClampedRandom(scaleRange) + minScale) * f32(0.01)));
	}
}

class CSkillAction_NW_INTENSIVE_AIM extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('intensiveaim_helix'));
		}
	}
}

class CSkillAction_NW_GRENADE_FRAGMENT extends CSkillAction {
	/** the level is the element chosen; another draws nothing */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const element = skillElementName(level);
		if (element) {
			spawnOn(source, ez2str.EffectId(`grenade_fragment_${element}`));
		}
	}
}

/** only its cast (SkillActionNightWatch.cpp:286: OnSkillCast, SkillActions.js's CLASS_SKILL_CAST) */
class CSkillAction_NW_THE_VIGILANTE_AT_NIGHT extends CSkillAction {}

class CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_GATLING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('the_vigilante_at_night_bottom'));
		}
		if (target) {
			vigilanteCracks(target, 7, 15, 50, 51);
		}
	}
}

class CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_SHOTGUN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('the_vigilante_at_night_bottom'));
		}
		if (target) {
			vigilanteCracks(target, 4, 10, 70, 31);
		}
	}
}

class CSkillAction_NW_ONLY_ONE_BULLET extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnTargetSkillCast(source, target, delay) {
		if (target) {
			spawnOn(target, ez2str.EffectId('only_one_bullet'));
		}
	}

	/** the angle taken before the hit is spawned */
	OnSkillDamage(source, target, hitIndex) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const effect = spawnOn(target, ez2str.EffectId('only_one_bullet_hit'));
		if (effect) {
			effect.SetAngle(angle);
		}
	}
}

class CSkillAction_NW_SPIRAL_SHOOTING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('spiral_shooting'));
		}
	}
}

class CSkillAction_NW_MAGAZINE_FOR_ONE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('magazine_for_one'));
		}
	}
}

class CSkillAction_NW_WILD_FIRE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnGroundSkillEffect(position, level, actor) {
		groundBlast(position, ez2str.EffectId('wild_fire'), ez2str.EffectId('wild_fire_bottom'));
	}

	GetSkillScopeType() {
		return SCOPE_5;
	}
}

class CSkillAction_NW_BASIC_GRENADE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnGroundSkillEffect(position, level, actor) {
		groundBlast(position, ez2str.EffectId('basic_grenade'), ez2str.EffectId('basic_grenade_bottom'));
	}

	GetSkillScopeType() {
		return SCOPE_3;
	}
}

class CSkillAction_NW_HASTY_FIRE_IN_THE_HOLE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	/** three blasts, each with its floor, 288 ms apart */
	OnGroundSkillEffect(position, level, actor) {
		for (let index = 0; index < 3; ++index) {
			const blast = SpawnAt(rt.g_effectMgr, ez2str.EffectId(`hasty_fire_in_the_hole_${index}`), position);
			if (blast) {
				blast.SetDelay(index * 288);
			}
			const floor = SpawnAt(rt.g_effectMgr, ez2str.EffectId(`hasty_fire_in_the_hole_bottom_${index}`), position);
			if (floor) {
				floor.SetDelay(index * 288);
			}
		}
	}

	GetSkillScopeType() {
		return SCOPE_5;
	}
}

class CSkillAction_NW_GRENADES_DROPPING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	GetSkillScopeType() {
		return SCOPE_3;
	}
}

class CSkillAction_NW_AUTO_FIRING_LAUNCHER extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('auto_firing_launcher'));
			spawnOn(target, ez2str.EffectId('auto_firing_launcher_bottom'));
		}
	}
}

class CSkillAction_NW_HIDDEN_CARD extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('hiddencard'));
		}
	}
}

class CSkillAction_NW_MISSION_BOMBARD extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	GetSkillScopeType() {
		return SCOPE_9;
	}
}

/** an angle in degrees as the client's float radians */
function radiansOf(degrees) {
	return f32(f32(degrees / 180.0) * PI);
}

class CSkillAction_NW_WILD_SHOT extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	/**
	 * eight shots on the map, one every 45° round the target, 240 ms apart: each 15 to 20 away along z and x (each
	 * distance 5 × a random 3 or 4, z's drawn first), at 0.8 scale and a random angle
	 */
	OnSkillEffect(level, source, target) {
		if (!target) {
			return;
		}
		let delay = 0;
		for (let angle = 0; angle < 360; angle += 45) {
			const radians = radiansOf(angle);
			const offsetZ = f32(f32(Math.cos(radians)) * (Math.max(rt.rand() % 5, 3) * 5));
			const offsetX = f32(f32(Math.sin(radians)) * (Math.max(rt.rand() % 5, 3) * 5));
			const spawn = Add(vec3(offsetX, 0.0, offsetZ), target.render.position);
			const effect = rt.g_effectMgr.Spawn(0, ez2str.EffectId('wild_shot'), spawn, 0, -1, 0, 0);
			if (effect) {
				effect.SetScale(f32(0.8));
				effect.SetDelay(delay);
				effect.SetAngle(Math.max(rt.rand() % 360, 0));
			}
			delay += 240;
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (!target) {
			return;
		}
		rt.g_effectMgr.Retire(target.render.accountId, ez2str.EffectId('wild_shot_hit'));
		const effect = spawnOn(target, ez2str.EffectId('wild_shot_hit'));
		if (effect) {
			effect.SetScale(f32(0.8));
		}
	}
}

class CSkillAction_NW_MIDNIGHT_FALLEN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	/** three floors 10 from the cell at 45°, 165° and 285°, 96 ms apart */
	OnGroundSkillEffect(position, level, actor) {
		let delay = 0;
		for (let angle = 45; angle < 405; angle += 120) {
			const radians = radiansOf(angle);
			const offsetZ = f32(f32(Math.sin(radians)) * 10.0);
			const x = f32(f32(f32(Math.cos(radians)) * 10.0) + position.x);
			const z = f32(offsetZ + position.z);
			const y = f32(position.y + 0.0);
			const effect = rt.g_effectMgr.Spawn(
				0,
				ez2str.EffectId('midnight_fallen_bottom'),
				vec3(x, y, z),
				0,
				-1,
				0,
				0
			);
			if (effect) {
				effect.SetDelay(delay);
			}
			delay += 96;
		}
	}

	/** each hit replaces the last */
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			rt.g_effectMgr.Retire(target.render.accountId, ez2str.EffectId('midnight_fallen_hit'));
			spawnOn(target, ez2str.EffectId('midnight_fallen_hit'));
		}
	}

	GetSkillScopeType() {
		return SCOPE_7;
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_NW_AUTO_FIRING_LAUNCHER,
	CSkillAction_NW_BASIC_GRENADE,
	CSkillAction_NW_GRENADES_DROPPING,
	CSkillAction_NW_GRENADE_FRAGMENT,
	CSkillAction_NW_HASTY_FIRE_IN_THE_HOLE,
	CSkillAction_NW_HIDDEN_CARD,
	CSkillAction_NW_INTENSIVE_AIM,
	CSkillAction_NW_MAGAZINE_FOR_ONE,
	CSkillAction_NW_MIDNIGHT_FALLEN,
	CSkillAction_NW_MISSION_BOMBARD,
	CSkillAction_NW_ONLY_ONE_BULLET,
	CSkillAction_NW_SPIRAL_SHOOTING,
	CSkillAction_NW_THE_VIGILANTE_AT_NIGHT,
	CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_GATLING,
	CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_SHOTGUN,
	CSkillAction_NW_WILD_FIRE,
	CSkillAction_NW_WILD_SHOT
};

/** SkillActionRegistrar (SkillActionNightWatch.cpp's end): skill id -> class */
export const registry = {
	5405: 'CSkillAction_NW_THE_VIGILANTE_AT_NIGHT', // NW_THE_VIGILANTE_AT_NIGHT
	5403: 'CSkillAction_NW_INTENSIVE_AIM', // NW_INTENSIVE_AIM
	5404: 'CSkillAction_NW_GRENADE_FRAGMENT', // NW_GRENADE_FRAGMENT
	5406: 'CSkillAction_NW_ONLY_ONE_BULLET', // NW_ONLY_ONE_BULLET
	5407: 'CSkillAction_NW_SPIRAL_SHOOTING', // NW_SPIRAL_SHOOTING
	5408: 'CSkillAction_NW_MAGAZINE_FOR_ONE', // NW_MAGAZINE_FOR_ONE
	5409: 'CSkillAction_NW_WILD_FIRE', // NW_WILD_FIRE
	5410: 'CSkillAction_NW_BASIC_GRENADE', // NW_BASIC_GRENADE
	5411: 'CSkillAction_NW_HASTY_FIRE_IN_THE_HOLE', // NW_HASTY_FIRE_IN_THE_HOLE
	5412: 'CSkillAction_NW_GRENADES_DROPPING', // NW_GRENADES_DROPPING
	5413: 'CSkillAction_NW_AUTO_FIRING_LAUNCHER', // NW_AUTO_FIRING_LAUNCHER
	5414: 'CSkillAction_NW_HIDDEN_CARD', // NW_HIDDEN_CARD
	5415: 'CSkillAction_NW_MISSION_BOMBARD', // NW_MISSION_BOMBARD
	5496: 'CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_GATLING', // NW_THE_VIGILANTE_AT_NIGHT_GUN_GATLING
	5497: 'CSkillAction_NW_THE_VIGILANTE_AT_NIGHT_GUN_SHOTGUN', // NW_THE_VIGILANTE_AT_NIGHT_GUN_SHOTGUN
	5500: 'CSkillAction_NW_WILD_SHOT', // NW_WILD_SHOT
	5501: 'CSkillAction_NW_MIDNIGHT_FALLEN' // NW_MIDNIGHT_FALLEN
};
