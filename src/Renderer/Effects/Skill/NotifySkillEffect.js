/**
 * Renderer/Effects/Skill/NotifySkillEffect.js
 *
 * The effect switches of the client's CGameMode::ReceiveNotifySkill (ZC_NOTIFY_SKILL, GameModePackets.cpp): the hits
 * a few skills draw on their target as the packet arrives (Ray of Genesis's burst after the caster's motion, Dragon
 * Breath's fire, the traps' explosions...). A first switch for the skills that need the caster and the target in
 * sight, Frost Misty's cast state, then a switch for those that need the target.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port of
 * the switches (tests/renderer/NotifySkillEffectDiff.test.js).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, vcopy, vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import SK from 'DB/Skills/SkillConst.js';

const f32 = Math.fround;

/** CGameActor::SetState's states (ActorEnums.h) */
const ST_ATTACK = 2;
const ST_SKILL = 7;
/** ServiceOptions' TT_MIN_EFFECT_ON_OFF ("minimise effects") */
const TT_MIN_EFFECT_ON_OFF = 229;
/** the client's pi (3.141592f) */
const PI = f32(3.141592);
/** the explosion sound of the fire traps and cannons: effect\폭염룡.wav */
const EXPLOSION_SOUND = 'effect\\\xc6\xf8\xbf\xb0\xb7\xe6.wav';

/** g_effectMgr->Spawn on an actor's id (its own place, given as x, y, z), delayed by delay ms when given */
function spawnOn(aid, effectId, delay) {
	const effect = rt.g_effectMgr.Spawn(aid, effectId, 0, 0, 0, 0, -1, 0, 0);
	if (effect && delay !== undefined) {
		effect.SetDelay(delay);
	}
	return effect;
}

/** CGameActor::LaunchEffect at the actor (no offset) */
function launch(actor, effectId) {
	return actor.LaunchEffect(effectId, vec3(0, 0, 0), 0);
}

/** g_soundMgr->PlayWave at the listener */
function playSound(name) {
	rt.g_soundMgr.PlayWave(name, 0, 0, 0, 250, 40, 1, 0);
}

function minimised() {
	return rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
}

/** the effects spawned on the target, the minimised list or the other as effects are minimised */
function spawnOnTarget(target, ifMinimised, otherwise) {
	for (const effectId of minimised() ? ifMinimised : otherwise) {
		spawnOn(target.render.accountId, effectId);
	}
}

// ---------------------------------------------------------------- caster and target in sight

/** the hit after the caster's motion: 100 ms past its speed (its motion's frame time) x 100 */
function hitAfterMotion(effectId) {
	return (source, target) => {
		const delay = toInt(f32(f32(source.render.speed * 100) + 100));
		spawnOn(target.render.accountId, effectId, delay);
	};
}

/** Cart Cannon: the fire on the caster 200 ms on, the explosion on the target 400 ms on */
function cartCannon(source, target) {
	if (minimised()) {
		spawnOn(source.render.accountId, EF.EF_MINEFFECT_CART_CANNON_FIRE_BOTTOM, 200);
		spawnOn(target.render.accountId, EF.EF_MINEFFECT_CART_CANNON_EXPLOSION, 400);
		spawnOn(target.render.accountId, EF.EF_MINEFFECT_CART_CANNON_EXPLOSION_BOTTOM, 400);
	} else {
		spawnOn(source.render.accountId, EF.EF_NEW_CART_CANNON_FIRE, 200);
		spawnOn(source.render.accountId, EF.EF_NEW_CART_CANNON_FIRE_BOTTOM, 200);
		spawnOn(target.render.accountId, EF.EF_NEW_CART_CANNON_EXPLOSION, 400);
		spawnOn(target.render.accountId, EF.EF_NEW_CART_CANNON_EXPLOSION_BOTTOM, 400);
	}
}

/** Glanzen Spies: on the caster, turned toward the target as the screen shows it */
function glanzenSpies(source, target) {
	const from = vcopy(source.render.position);
	const to = vcopy(target.render.position);
	const yaw = rt.g_modeMgr.GetGameMode().CameraDesiredYaw();
	const heading = f32(Math.atan2(f32(to.z - from.z), f32(to.x - from.x)));
	const angle = f32(360 - f32(f32(f32(heading / PI) * 180) + yaw));
	const effect = spawnOn(source.render.accountId, EF.EF_GLANZEN_SPIES);
	if (effect) {
		effect.SetAngle(angle);
	}
}

/** the first switch: (source, target, context) for a skill when both are in sight */
const WITH_CASTER = new Map([
	[SK.NPC_RAYOFGENESIS, hitAfterMotion(EF.EF_NEW_RAYOFGENESIS_HIT)],
	[SK.LG_RAYOFGENESIS, hitAfterMotion(EF.EF_NEW_RAYOFGENESIS_HIT)],
	[SK.WM_METALICSOUND, hitAfterMotion(EF.EF_NEW_METALLICSOUND_HIT)],
	[
		SK.NPC_COMET,
		(source, target) => {
			launch(target, EF.EF_METEORSTORM);
			source.SetState(ST_SKILL, 1);
		}
	],
	[
		SK.NPC_WIDECRITICALWOUND,
		(source, target, { mode }) => {
			// only on the player's own character
			for (const actor of [source, target]) {
				if (actor === mode.scene.player) {
					launch(actor, EF.EF_WIDE_CRITICAL_WOUND);
				}
			}
		}
	],
	[SK.NPC_HELLJUDGEMENT, (source, target) => source !== target && launch(target, EF.EF_DEVIL)],
	[SK.NPC_HELLJUDGEMENT2, (source, target) => source !== target && launch(target, EF.EF_DEVIL)],
	[
		SK.RK_DEATHBOUND,
		(source, target) => {
			source.SetState(ST_ATTACK, 1);
			launch(target, EF.EF_SUI_EXPLOSION);
		}
	],
	[
		SK.WL_COMET,
		(source, target) => {
			spawnOnTarget(
				target,
				[EF.EF_MINEFFECT_COMET, EF.EF_MINEFFECT_COMET_BOTTOM],
				[EF.EF_NEW_COMET, EF.EF_NEW_COMET_BOTTOM]
			);
			source.SetState(ST_SKILL, 1);
		}
	],
	[
		SK.SO_VARETYR_SPEAR,
		(source, target) => {
			spawnOn(target.render.accountId, EF.EF_NEW_VARETYRSPEAR);
			spawnOn(target.render.accountId, EF.EF_NEW_VARETYRSPEAR_BOTTOM);
		}
	],
	[SK.GN_CARTCANNON, cartCannon],
	[
		SK.ABC_UNLUCKY_RUSH,
		// on the caster, from its position itself, to the target
		(source, target) =>
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_UNLUCKY_RUSH,
				source.render.position,
				target.render.accountId,
				-1,
				0,
				0
			)
	],
	[SK.MH_GLANZEN_SPIES, glanzenSpies]
]);

// ---------------------------------------------------------------- target in sight

/** Dragon Breath's first effect on the caster by its facing on screen, per quarter, and its MINEFFECT offset */
const DRAGON_BREATHS = {
	fire: {
		quarters: [
			EF.EF_NEW_DRAGONBREATH_05,
			EF.EF_NEW_DRAGONBREATH_01,
			EF.EF_NEW_DRAGONBREATH_11,
			EF.EF_NEW_DRAGONBREATH_07
		],
		minimisedOffset: EF.EF_MINEFFECT_DRAGONBREATH_05 - EF.EF_NEW_DRAGONBREATH_05,
		minimisedBombs: [EF.EF_MINEFFECT_DRAGONBREATH_BOMB],
		bombs: [EF.EF_NEW_DRAGONBREATH_BOMB, EF.EF_NEW_DRAGONBREATH_BOMB_BOTTOM]
	},
	water: {
		quarters: [
			EF.EF_NEW_DRAGONBREATH_WATER_05,
			EF.EF_NEW_DRAGONBREATH_WATER_01,
			EF.EF_NEW_DRAGONBREATH_WATER_11,
			EF.EF_NEW_DRAGONBREATH_WATER_07
		],
		minimisedOffset: EF.EF_MINEFFECT_DRAGONBREATH_WATER_05 - EF.EF_NEW_DRAGONBREATH_WATER_05,
		minimisedBombs: [EF.EF_MINEFFECT_DRAGONBREATH_WATER_BOMB],
		bombs: [EF.EF_NEW_DRAGONBREATH_WATER_BOMB, EF.EF_NEW_DRAGONBREATH_WATER_BOMB_BOTTOM]
	}
};

/**
 * Dragon Breath: the breath on the caster (unless it has it) 200 ms on, by the quarter it faces on screen (0..90
 * exclusive, then [90, 180), [180, 270), the rest), the bombs on the target 350 ms on, and the explosion's sound
 */
function dragonBreath({ quarters, minimisedOffset, minimisedBombs, bombs }) {
	return (target, { source }) => {
		const mode = rt.g_modeMgr.GetGameMode();
		if (mode === null || source === null) {
			return;
		}
		let angle = f32(mode.CameraDesiredYaw() + source.render.angle);
		if (angle >= 360) {
			angle = f32(angle - 360);
		}
		let breath = quarters[3];
		if (angle > 0 && angle < 90) {
			breath = quarters[0];
		} else if (angle >= 90 && angle < 180) {
			breath = quarters[1];
		} else if (angle >= 180 && angle < 270) {
			breath = quarters[2];
		}
		const isMinimised = minimised();
		if (isMinimised) {
			breath += minimisedOffset;
		}
		if (!rt.g_effectMgr.Find(source.render.accountId, breath)) {
			spawnOn(source.render.accountId, breath, 200);
		}
		for (const bomb of isMinimised ? minimisedBombs : bombs) {
			spawnOn(target.render.accountId, bomb, 350);
		}
		playSound(EXPLOSION_SOUND);
	};
}

/** a point by a matrix (the client's vector3d * matrix: rows 0..2 turn, row 3 moves) */
function transform(point, matrix) {
	const m = matrix.values;
	const row = (a, b, c, d) => f32(f32(f32(f32(point.x * m[a]) + f32(point.y * m[b])) + f32(point.z * m[c])) + m[d]);
	return vec3(row(0, 3, 6, 9), row(1, 4, 7, 10), row(2, 5, 8, 11));
}

/** Jack Frost: three ice blocks around the target, at random radii on rays a random step (80..120 degrees) apart */
function jackFrost(target) {
	const step = f32(((rt.rand() % 5) + 8) * 10);
	for (let index = 0; index < 3; ++index) {
		const radius = f32((rt.rand() % 10) + 5);
		const rotation = new Matrix();
		rotation.MakeYRotation(f32(f32(f32(index * step) / 180) * PI));
		const position = transform(vec3(radius, 0, 0), rotation);
		const at = target.render.position;
		position.x = f32(position.x + at.x);
		position.y = f32(position.y + at.y);
		position.z = f32(position.z + at.z);
		// one of the three blocks, EF_NEW_JACKFROST_00 to _02
		const kind = rt.rand() % 3;
		const first = minimised() ? EF.EF_MINEFFECT_JACKFROST_00 : EF.EF_NEW_JACKFROST_00;
		rt.g_effectMgr.Spawn(0, first + kind, position, 0, -1, 0, 0);
	}
}

/**
 * Arms Cannon: four explosions 90 ms apart around the target, each up to two cells (5 units) off on each axis
 * (never two on both), in one of four quarters; then one on the target, and the sound
 */
function armsCannon(target) {
	for (let delay = 90; delay < 450; delay += 90) {
		const position = vcopy(target.render.position);
		let dx = (rt.rand() % 3) * 5;
		let dz = (rt.rand() % 3) * 5;
		const quarter = rt.rand() % 4;
		if (dx === 10 && dz === 10) {
			if (rt.rand() % 2 === 0) {
				dx = 5;
			} else {
				dz = 5;
			}
		}
		if (quarter === 0) {
			dx = -dx;
		} else if (quarter === 1) {
			dz = -dz;
		} else if (quarter === 2) {
			dx = -dx;
			dz = -dz;
		}
		position.x = f32(position.x + dx);
		position.z = f32(position.z + dz);
		const explosions = minimised()
			? [EF.EF_MINEFFECT_ARMSCANNON_EXPLOSION, EF.EF_MINEFFECT_ARMSCANNON_EXPLOSION_BOTTOM]
			: [EF.EF_NEW_ARMSCANNON_EXPLOSION, EF.EF_NEW_ARMSCANNON_EXPLOSION_BOTTOM];
		for (const effectId of explosions) {
			// both on the one position
			const effect = rt.g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
			if (effect) {
				effect.SetDelay(delay);
			}
		}
	}
	spawnOnTarget(
		target,
		[EF.EF_MINEFFECT_ARMSCANNON_EXPLOSION, EF.EF_MINEFFECT_ARMSCANNON_EXPLOSION_BOTTOM],
		[EF.EF_NEW_ARMSCANNON_EXPLOSION, EF.EF_NEW_ARMSCANNON_EXPLOSION_BOTTOM]
	);
	playSound(EXPLOSION_SOUND);
}

/** the effects spawned on the target */
function spawns(...effectIds) {
	return target => {
		for (const effectId of effectIds) {
			spawnOn(target.render.accountId, effectId);
		}
	};
}

/** the steps on the target: effect ids launched on it, sound names played */
function launches(...steps) {
	return target => {
		for (const step of steps) {
			if (typeof step === 'number') {
				launch(target, step);
			} else {
				playSound(step);
			}
		}
	};
}

/** the second switch: (target, context) for a skill when the target is in sight */
const ON_TARGET = new Map([
	[SK.AS_SPLASHER, (target, { level }) => level === -1 && launch(target, EF.EF_SPLASHER)],
	[SK.NPC_DRAGONBREATH, dragonBreath(DRAGON_BREATHS.fire)],
	[SK.RK_DRAGONBREATH, dragonBreath(DRAGON_BREATHS.fire)],
	[SK.RK_DRAGONBREATH_WATER, dragonBreath(DRAGON_BREATHS.water)],
	[
		SK.RK_WINDCUTTER,
		(target, { source }) => target !== source && spawnOn(target.render.accountId, EF.EF_NEW_WINDCUTTER_TARGET)
	],
	[SK.WL_JACKFROST, jackFrost],
	[SK.RA_ELECTRICSHOCKER, launches('effect\\hunter_shockwavetrap.wav', EF.EF_SHOCKWAVEHIT)],
	[SK.NC_FLAMELAUNCHER, launches(EF.EF_M01, EF.EF_FIREHIT, EXPLOSION_SOUND)],
	[SK.NC_ARMSCANNON, armsCannon],
	[SK.RA_CLUSTERBOMB, launches(EF.EF_M03, 'effect\\hunter_landmine.wav')],
	[SK.RA_FIRINGTRAP, launches(EF.EF_M01, EXPLOSION_SOUND)],
	[SK.RA_ICEBOUNDTRAP, launches(EF.EF_ICECRASH, 'effect\\ef_frostdiver.wav')],
	[
		SK.SC_FEINTBOMB,
		target =>
			spawnOnTarget(
				target,
				[EF.EF_MINEFFECT_FEINTBOMB, EF.EF_MINEFFECT_FEINTBOMB_BOTTOM],
				[EF.EF_NEW_FEINTBOMB, EF.EF_NEW_FEINTBOMB_BOTTOM]
			)
	],
	[SK.GN_SPORE_EXPLOSION, launches(EXPLOSION_SOUND, EF.EF_SPR_LIGHTPRINT)],
	[SK.SR_FALLENEMPIRE, target => spawnOn(target.render.accountId, EF.EF_NEW_FALLENEMPIRE_HIT, 100)],
	[SK.SR_HOWLINGOFLION, spawns(EF.EF_NEW_HOWLINGOFLION_HIT)],
	[
		SK.GN_HELLS_PLANT,
		target => {
			spawnOn(target.render.accountId, EF.EF_NEW_CART_CANNON_FIRE_BOTTOM);
			playSound('spore_attack.wav');
		}
	],
	[SK.CD_ARBITRIUM, spawns(EF.EF_ARBITRIUM, EF.EF_ARBITRIUM_BOTTOM)],
	[SK.SHC_FATAL_SHADOW_CROW, spawns(EF.EF_FATAL_SHADOW_CROW, EF.EF_FATAL_SHADOW_CROW_BOTTOM)],
	[SK.MH_TWISTER_CUTTER, spawns(EF.EF_TWISTER_CUTTER)],
	[SK.MH_TOXIN_OF_MANDARA, spawns(EF.EF_TOXIN_OF_MANDARA_SHOCK)],
	[SK.MH_NEEDLE_STINGER, spawns(EF.EF_NEEDLE_STINGER, EF.EF_NEEDLE_STINGER_BOTTOM)],
	[SK.MH_ABSOLUTE_ZEPHYR, spawns(EF.EF_ABSOLUTE_ZEPHYR, EF.EF_ABSOLUTE_ZEPHYR_BOTTOM)],
	[SK.MH_BLAZING_AND_FURIOUS, spawns(EF.EF_BLAZING_AND_FURIOUS)],
	[SK.EM_EL_FLAMEROCK, spawns(EF.EF_ARDOR, EF.EF_ARDOR_BOTTOM)],
	[SK.ABR_INFINITY_BUSTER, spawns(EF.EF_ABR_INFINITY, EF.EF_ABR_INFINITY_BOTTOM, EF.EF_ABR_INFINITY_HIT)],
	[SK.ABR_BATTLE_BUSTER, spawns(EF.EF_NEW_BATTLE_W, EF.EF_NEW_BATTLE_W_HIT)],
	[SK.ABR_DUAL_CANNON_FIRE, spawns(EF.EF_NEW_D_CANNON, EF.EF_NEW_D_CANNON_HIT)],
	[SK.EM_EL_DEADLY_POISON, spawns(EF.EF_SERPENS_BOTTOM)],
	[SK.EM_EL_AGE_OF_ICE, spawns(EF.EF_DILUVIO_ICE, EF.EF_DILUVIO_ICE_BOTTOM)],
	[SK.EM_EL_STORM_WIND, spawns(EF.EF_PROCELLA, EF.EF_PROCELLA_BOTTOM)],
	[SK.EM_EL_AVALANCHE, spawns(EF.EF_TERREMOTUS)]
]);

/** the skills with a case of their own in the switches (Frost Misty's cast state apart) */
export const NOTIFY_SKILL_EFFECT_IDS = [...new Set([...WITH_CASTER.keys(), ...ON_TARGET.keys()])].sort((a, b) => a - b);

/** the game mode's method (CGameMode::NotifySkillEffect), called on it */
export const NotifySkillEffectMethods = {
	/**
	 * @param {number} skillId
	 * @param {number} level the packet's level (-1: Venom Splasher's explosion)
	 * @param {object|null} source the caster's actor, null when out of sight
	 * @param {object|null} target the target's actor, null when out of sight
	 */
	NotifySkillEffect(skillId, level, source, target) {
		const context = { mode: this, level, source };
		if (target !== null && source !== null) {
			WITH_CASTER.get(skillId)?.(source, target, context);
		}
		if (source !== null && skillId === SK.WL_FROSTMISTY) {
			source.SetState(ST_SKILL, 1);
		}
		if (target !== null) {
			ON_TARGET.get(skillId)?.(target, context);
		}
	}
};
