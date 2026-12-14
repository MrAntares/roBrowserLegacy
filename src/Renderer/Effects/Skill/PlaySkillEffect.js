/**
 * Renderer/Effects/Skill/PlaySkillEffect.js
 *
 * CSession::PlaySkillEffect (JobInheritance.cpp): a skill's effects on its caster and target as its damage is
 * processed (ProcessSkillMessage): Pierce's spear, Jupitel's ball, Judex's lights, the throws, the sounds. The
 * effects skilleffectinfo lists (PlaySkillTargetEffect) come first and stop it.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port
 * (tests/reference/gen/PlaySkillEffect.gen.js) in tests/renderer/PlaySkillEffectDiff.test.js. Most skills are a list of steps
 * (launch this on the caster, aim that at the target, play a sound), the rest a function of their own.
 */

import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vcopy, vec3 } from '../RagEffect/CppRuntime.js';
import SK from 'DB/Skills/SkillConst.js';
import { SHOWER_OFFSETS, cellPoint, pointAroundY, sectorEffect } from './GroundSkillEffect.js';

const f32 = Math.fround;

/** ActorEnums.h: the messages an effect takes */
const AM_SETPOS = 14;
const AM_SETCOUNT = 44;
/** ModeMessage.h, Camera.h: the game mode's camera shake */
const MM_QUAKE = 122;
const CAMERA_SHAKE_DEFAULT = 0;
/** TalkType.h: the "minimize effects" option (/mineffect) */
const TT_MIN_EFFECT_ON_OFF = 229;
/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** the arrows' speed (SpawnArrowEffectToPosition) */
const ARROW_SPEED = 18.0;

/** the actors a step acts on: the skill's caster, its target, the player */
const SOURCE = 'source';
const TARGET = 'target';
const PLAYER = 'player';
/** a count that is the skill's level */
const LEVEL = 'level';

// the effects' Korean sound names, as the client's bytes
/** mon_아수라 패황권 */
const ASURA_SOUND = 'effect\\mon_\xbe\xc6\xbc\xf6\xb6\xf3 \xc6\xd0\xc8\xb2\xb1\xc7.wav';
/** mon_맹룡과강 */
const DRAGON_SOUND = 'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav';
/** 기공포 */
const KIGONGPO_SOUND = 'effect\\\xb1\xe2\xb0\xf8\xc6\xf7.wav';
/** 맹호경파산 */
const TIGER_SOUND = 'effect\\\xb8\xcd\xc8\xa3\xb0\xe6\xc6\xc4\xbb\xea.wav';

/** the client's sound call for an effect sound: at the listener, volume 250, 40, 1.0 */
function playWave(name) {
	rt.g_soundMgr.PlayWave(name, 0.0, 0.0, 0.0, 250, 40, 1.0, 0);
}

/** g_effectMgr->Spawn on an actor (its id), at its place */
function spawnOn(actor, effectId) {
	return rt.g_effectMgr.Spawn(actor.render.accountId, effectId, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
}

/** ... and given a delay when it spawns */
function spawnDelayed(actor, effectId, delay) {
	const spawned = spawnOn(actor, effectId);
	if (spawned) {
		spawned.SetDelay(delay);
	}
	return spawned;
}

/** spawnOn with the minimized effect or the other, chosen after the actor's id is read (the client's order) */
function spawnChosen(actor, minimizedId, effectId) {
	const aid = actor.render.accountId;
	const chosen = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF) ? minimizedId : effectId;
	return rt.g_effectMgr.Spawn(aid, chosen, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
}

/** an effect's delay that follows the caster's motion: its speed * 100 + extra, in ms */
function motionDelay(source, extra) {
	return toInt(f32(f32(source.render.speed * 100.0) + extra));
}

/** the caster's heading on the screen: the camera's yaw plus its angle, below 360 */
function screenAngle(source) {
	let angle = f32(rt.g_modeMgr.GetGameMode().CameraDesiredYaw() + source.render.angle);
	if (angle >= 360.0) {
		angle = f32(angle - 360.0);
	}
	return angle;
}

/** the heading's quarter: 0-90 (0 excluded), 90-180, 180-270, else */
function quarterEffect(angle, effects) {
	if (angle > 0.0 && angle < 90.0) {
		return effects[0];
	}
	if (angle >= 90.0 && angle < 180.0) {
		return effects[1];
	}
	return angle >= 180.0 && angle < 270.0 ? effects[2] : effects[3];
}

// ---------------------------------------------------------------- the steps

/** LaunchEffect on an actor, at its own place */
const on = (who, effectId) => context => context[who].LaunchEffect(effectId, vec3(0.0, 0.0, 0.0), 0.0);

/** ... only if it has none such already */
const onceOn = (who, effectId) => context => {
	if (!context[who].HasId(effectId)) {
		on(who, effectId)(context);
	}
};

/** an effect launched on an actor, then, if it launched, the steps given it (toward, count, or any step) */
const aimed =
	(who, effectId, ...then) =>
	context => {
		const effect = on(who, effectId)(context);
		if (effect) {
			for (const step of then) {
				step(context, effect);
			}
		}
	};

/** AM_SETPOS: where the effect goes, an actor's place */
const toward = whose => (context, effect) =>
	effect.SendMsg(null, AM_SETPOS, 0, vcopy(context[whose].render.position), 0, 0, 0, 0);

/** AM_SETPOS with the target's id as its y (as a float), for an effect that follows the target */
const towardTargetId = (context, effect) =>
	effect.SendMsg(null, AM_SETPOS, 0, vec3(0.0, f32(context.target.render.accountId), 0.0), 0, 0, 0, 0);

/** AM_SETCOUNT: a number, or the skill's level */
const count = value => (context, effect) =>
	effect.SendMsg(null, AM_SETCOUNT, 0, value === LEVEL ? context.level : value, 0, 0, 0, 0);

/** an effect sound */
const sound = name => () => playWave(name);

/** the camera's shake */
const quake = () => rt.g_modeMgr.GetGameMode().SendMsg(MM_QUAKE, CAMERA_SHAKE_DEFAULT, 0, 0, 0);

/** a thrown item from the caster to the target */
const throwItem = effectId => context => {
	if (rt.g_modeMgr.GetGameMode() !== null) {
		rt.g_modeMgr.GetGameMode().LaunchTargetEffect(effectId, context.source, context.target, -1);
	}
};

/** an effect spawned on an actor */
const spawned = (who, effectId) => context => spawnOn(context[who], effectId);

/** the effects with effects minimized, else the others */
const minimized = (minimizedSteps, steps) => context => {
	for (const step of rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF) ? minimizedSteps : steps) {
		step(context);
	}
};

/** a spin round the caster, once at a time (Moon Slasher, Sky Net Blow) */
const spin = name => context => {
	if (!context.source.HasId(EF.EF_SPINMOVE)) {
		on(SOURCE, EF.EF_GUMGANG5)(context);
		on(SOURCE, EF.EF_SPINMOVE)(context);
		playWave(name);
	}
};

/** an effect pair on the target at its place, the target its source, at the skill's level (Adoramus, Crimson Rock) */
const targetPair = (first, second) => context => {
	const { target, level } = context;
	for (const effectId of [first, second]) {
		rt.g_effectMgr.Spawn(
			target.render.accountId,
			effectId,
			target.render.position,
			target.render.accountId,
			level,
			0,
			0
		);
	}
};

// ---------------------------------------------------------------- the skills with code of their own

/** Arrow Shower: an arrow to the target and one to each cell around it */
function arrowShower({ source, target }) {
	const mode = rt.g_modeMgr.GetGameMode();
	mode.SpawnArrowEffectToPosition(source.render.position, target.render.position, ARROW_SPEED);
	const column = { v: 0 };
	const row = { v: 0 };
	mode.WorldCell(target.render.position.x, target.render.position.z, column, row);
	for (const [dx, dy] of SHOWER_OFFSETS) {
		mode.SpawnArrowEffectToPosition(
			source.render.position,
			cellPoint(mode, dx + column.v, dy + row.v),
			ARROW_SPEED
		);
	}
}

/** Dark Piercing: two piercings on the target, both from the caster's place */
function darkPiercing({ source, target }) {
	const first = target.LaunchEffect(EF.EF_DARKPIERCING, vec3(0.0, 0.0, 0.0), 0.0);
	const second = target.LaunchEffect(EF.EF_DARKPIERCING, vec3(0.0, 0.0, 0.0), 0.0);
	for (const effect of [first, second]) {
		if (effect) {
			effect.SendMsg(null, AM_SETPOS, 0, vcopy(source.render.position), 0, 0, 0, 0);
		}
	}
	playWave('effect\\LG_CANNONSPEAR.wav');
}

/** Cross Ripper Slasher's slash by the caster's heading */
const CROSS_RIPPER_SLASHES = [
	EF.EF_NEW_CROSSRIPPERSLASHER_06,
	EF.EF_NEW_CROSSRIPPERSLASHER_05,
	EF.EF_NEW_CROSSRIPPERSLASHER_03,
	EF.EF_NEW_CROSSRIPPERSLASHER_01,
	EF.EF_NEW_CROSSRIPPERSLASHER_00,
	EF.EF_NEW_CROSSRIPPERSLASHER_11,
	EF.EF_NEW_CROSSRIPPERSLASHER_09,
	EF.EF_NEW_CROSSRIPPERSLASHER_07
];
/** from a slash to its minimized one (EF_MINEFFECT_CROSSRIPPERSLASHER_xx) */
const MINIMIZED_SLASH = 0xa3;

function crossRipperSlasher(context) {
	const { source, target } = context;
	let slash = sectorEffect(screenAngle(source), CROSS_RIPPER_SLASHES);
	if (rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
		slash += MINIMIZED_SLASH;
	}
	spawnOn(source, slash);
	spawnChosen(target, EF.EF_MINEFFECT_CROSSRIPPERSLASHER, EF.EF_NEW_CROSSRIPPERSLASHER);
	aimed(SOURCE, EF.EF_STIN6, towardTargetId)(context);
	on(TARGET, EF.EF_QUAKEBODY3)(context);
}

/** Aimed Bolt: its end on the target, its bolt by the caster's heading */
function aimedBolt({ source, target }) {
	spawnOn(target, EF.EF_NEW_AIMEDBOLT_END);
	const bolts = [EF.EF_NEW_AIMEDBOLT_05, EF.EF_NEW_AIMEDBOLT_01, EF.EF_NEW_AIMEDBOLT_11, EF.EF_NEW_AIMEDBOLT_07];
	spawnOn(source, quarterEffect(screenAngle(source), bolts));
}

/** Arrow Storm: its rain on the target, then three arrows 200 ms apart from 600 ms (none on oneself) */
function arrowStorm({ source, target }) {
	if (source === target) {
		return;
	}
	playWave('arrowstorm.wav');
	const storm = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? EF.EF_MINEFFECT_ARROWSTORM_00
		: EF.EF_NEW_ARROWSTORM_00;
	rt.g_effectMgr.Spawn(target.render.accountId, storm, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
	// the client's one vector for the three
	const position = vec3(0.0, 0.0, 0.0);
	for (let delay = 600; delay < 1200; delay += 200) {
		const arrow = rt.g_effectMgr.Spawn(target.render.accountId, storm + 1, position, 0, -1, 0, 0);
		if (arrow) {
			arrow.SetDelay(delay);
		}
	}
}

/** Judex: its cast on the caster and target, then twelve lights 2 to 14 units round the target */
function judex({ source, target }) {
	playWave('effect\\AB_judex.wav');
	spawnOn(source, EF.EF_NEW_JUDEX_CAST);
	spawnOn(source, EF.EF_NEW_JUDEX_CAST_BOTTOM);
	spawnOn(target, EF.EF_NEW_JUDEX_TARGET);
	spawnOn(target, EF.EF_NEW_JUDEX_TARGET_BOTTOM);
	for (let index = 0; index < 12; ++index) {
		const radius = Math.max(rt.rand() % 15, 2);
		// the client turns by a whole number of tens as radians
		const spot = pointAroundY(f32(Math.max(rt.rand() % 36, 0) * 10.0), radius, target.render.position);
		const delay = Math.imul(Math.max(0, rt.rand() % 10), 50);
		for (const effectId of [EF.EF_NEW_JUDEX_LIGHT, EF.EF_NEW_JUDEX_LIGHT_BOTTOM]) {
			const light = rt.g_effectMgr.Spawn(0, effectId, spot, 0, -1, 0, 0);
			if (light) {
				light.SetDelay(delay);
			}
		}
	}
}

/** Crimson Rock's sound, placed from the caster to the target */
function crimsonRockSound({ source, target }) {
	const from = source.render.position;
	const to = target.render.position;
	rt.g_soundMgr.PlayWave('crimson_r.wav', f32(to.x - from.x), 0.0, f32(to.z - from.z), 250, 40, 1.0, 0);
}

/** Hell Inferno: its fire on the target and four more 15 units round it, at 45° and every 90° */
function hellInferno({ target }) {
	spawnOn(target, EF.EF_NEW_HELLINFERNO);
	spawnOn(target, EF.EF_NEW_HELLINFERNO_BOTTOM);
	for (let index = 0; index < 4; ++index) {
		const radians = f32(f32(f32(f32(index * 90.0) + 45.0) / 180.0) * PI);
		const spot = pointAroundY(radians, 15.0, target.render.position);
		rt.g_effectMgr.Spawn(0, EF.EF_NEW_HELLINFERNO_SUB, spot, 0, -1, 0, 0);
		rt.g_effectMgr.Spawn(0, EF.EF_NEW_HELLINFERNO_SUB_BOTTOM, spot, 0, -1, 0, 0);
	}
}

/** Banishing Point: its thrust by the caster's heading and its target, as the caster's motion lands, then its cast */
const BANISHING_THRUSTS = [
	EF.EF_NEW_BANISHINGPOINT_05,
	EF.EF_NEW_BANISHINGPOINT_01,
	EF.EF_NEW_BANISHINGPOINT_11,
	EF.EF_NEW_BANISHINGPOINT_07
];
/** from a thrust to its minimized one */
const MINIMIZED_THRUST = 0x86;

function banishingPoint({ source, target }) {
	const thrust = quarterEffect(screenAngle(source), BANISHING_THRUSTS);
	const duration = motionDelay(source, 100.0);
	const [thrustId, targetId, bottomId] = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? [
				thrust + MINIMIZED_THRUST,
				EF.EF_MINEFFECT_BANISHINGPOINT_TARGET,
				EF.EF_MINEFFECT_BANISHINGPOINT_TARGET_BOTTOM
			]
		: [thrust, EF.EF_NEW_BANISHINGPOINT_TARGET, EF.EF_NEW_BANISHINGPOINT_TARGET_BOTTOM];
	spawnDelayed(source, thrustId, duration);
	spawnDelayed(target, targetId, duration);
	spawnDelayed(target, bottomId, duration);
	const [cast, castBottom] = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? [EF.EF_MINEFFECT_BANISHINGPOINT_CAST, EF.EF_MINEFFECT_BANISHINGPOINT_CAST_BOTTOM]
		: [EF.EF_NEW_BANISHINGPOINT_CAST, EF.EF_NEW_BANISHINGPOINT_CAST_BOTTOM];
	spawnOn(source, cast);
	spawnOn(source, castBottom);
	playWave('effect\\LG_BANISHINGPOINT.wav');
}

/** Cannon Spear's thrust by the caster's heading */
const CANNON_SPEAR_THRUSTS = [
	EF.EF_NEW_CANNON_SPEAR_06,
	EF.EF_NEW_CANNON_SPEAR_05,
	EF.EF_NEW_CANNON_SPEAR_03,
	EF.EF_NEW_CANNON_SPEAR_01,
	EF.EF_NEW_CANNON_SPEAR_12,
	EF.EF_NEW_CANNON_SPEAR_11,
	EF.EF_NEW_CANNON_SPEAR_09,
	EF.EF_NEW_CANNON_SPEAR_07
];
/** from a thrust to its minimized one */
const MINIMIZED_CANNON_SPEAR = 0x6f;

/** Cannon Spear: its base and thrust on the caster unless there already, then its line to the target */
function cannonSpear(context) {
	const { source } = context;
	const thrust = sectorEffect(screenAngle(source), CANNON_SPEAR_THRUSTS);
	const [bottom, thrustId] = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? [EF.EF_MINEFFECT_CANNON_SPEAR_BOTTOM, thrust + MINIMIZED_CANNON_SPEAR]
		: [EF.EF_NEW_CANNON_SPEAR_BOTTOM, thrust];
	if (!rt.g_effectMgr.Find(source.render.accountId, bottom)) {
		spawnOn(source, bottom);
		spawnDelayed(source, thrustId, motionDelay(source, 100.0));
	}
	aimed(SOURCE, EF.EF_NEW_TRIPLEATTACK, toward(TARGET))(context);
	playWave('effect\\LG_CANNONSPEAR.wav');
}

/** Fatal Menace: its cast on the caster, then its effect on the target as the caster's motion lands */
function fatalMenace({ source, target }) {
	spawnOn(source, EF.EF_NEW_FATAL_MENACE_CAST);
	spawnOn(source, EF.EF_NEW_FATAL_MENACE_CAST_BOTTOM);
	const duration = motionDelay(source, 150.0);
	spawnDelayed(target, EF.EF_NEW_FATAL_MENACE, duration);
	spawnDelayed(target, EF.EF_NEW_FATAL_MENACE_BOTTOM, duration);
}

/** Triangle Shot: its hit on the target and its arrows from the caster, as the caster's motion lands */
function triangleShot({ source, target }) {
	const duration = motionDelay(source, 100.0);
	const [hit, bottom] = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? [EF.EF_MINEFFECT_TRIANGLESHOT, EF.EF_MINEFFECT_TRIANGLESHOT_BOTTOM]
		: [EF.EF_NEW_TRIANGLESHOT, EF.EF_NEW_TRIANGLESHOT_BOTTOM];
	spawnDelayed(target, hit, duration);
	spawnDelayed(target, bottom, duration);
	const arrows = rt.g_effectMgr.Spawn(
		0,
		EF.EF_NEW_TRIANGLESHOT_ARROW,
		source.render.position,
		target.render.accountId,
		-1,
		0,
		0
	);
	if (arrows) {
		arrows.SetDelay(duration);
	}
}

/** Vulcan Arm: its guns on the caster, a shot hole on the target at a random angle */
function vulcanArm(context) {
	const { source, target } = context;
	spawnOn(source, EF.EF_NEW_VULCANARM);
	spawnOn(source, EF.EF_NEW_VULCANARM_BOTTOM);
	const hole = spawnOn(target, EF.EF_NEW_VULCANARM_SHOTHOLE);
	if (hole) {
		hole.SetAngle(f32(Math.max(rt.rand() % 36, 0) * 10.0));
	}
	on(SOURCE, EF.EF_VULCANWAV)(context);
}

/** Axe Tornado: its tornado on the caster unless there already */
function axeTornado({ source }) {
	const [tornado, bottom] = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? [EF.EF_MINEFFECT_AXETORNADO, EF.EF_MINEFFECT_AXETORNADO_BOTTOM]
		: [EF.EF_NEW_AXETORNADO, EF.EF_NEW_AXETORNADO_BOTTOM];
	if (rt.g_effectMgr.Find(source.render.accountId, tornado)) {
		return;
	}
	spawnOn(source, tornado);
	spawnOn(source, bottom);
}

/** Power Swing: its swing on the target by the caster's heading */
function powerSwing({ source, target }) {
	const swings = [EF.EF_NEW_POWERSWING_11, EF.EF_NEW_POWERSWING_07, EF.EF_NEW_POWERSWING_05, EF.EF_NEW_POWERSWING_01];
	spawnOn(target, quarterEffect(screenAngle(source), swings));
	spawnOn(target, EF.EF_NEW_POWERSWING_BOTTOM);
}

/** Tiger Cannon: its blast on the caster */
function tigerCannon({ source }) {
	spawnChosen(source, EF.EF_MINEFFECT_TIGERCANNON, EF.EF_NEW_TIGERCANNON);
}

/** A-Machine: the caster's machine attacks; its sound placed from the player to the target */
function aMachine({ source, target }) {
	const machine = rt.g_effectMgr.Find(source.render.accountId, EF.EF_A_MACHINE);
	if (machine) {
		machine.PlayAttack();
	}
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	const to = target.render.position;
	rt.g_soundMgr.PlayWave(
		'effect\\MT_A_MACHINE.wav',
		f32(to.x - player.x),
		0.0,
		f32(to.z - player.z),
		250,
		40,
		1.0,
		0
	);
}

/** Moonlight (homunculus Lif): the moon by level */
function moonlight(context) {
	const { level } = context;
	on(TARGET, level === 1 ? EF.EF_HFLIMOON1 : level === 2 ? EF.EF_HFLIMOON2 : EF.EF_HFLIMOON3)(context);
}

// ---------------------------------------------------------------- the table

/** Jump Kick and Dark Illusion: a jump, a dash to the target, the target shaken */
const JUMP_KICK = [
	on(SOURCE, EF.EF_JUMPKICK),
	aimed(SOURCE, EF.EF_CHEMICAL3, toward(TARGET)),
	on(TARGET, EF.EF_QUAKEBODY2)
];
/** an elemental's attack: its sound, its aura on itself, its effect on the target (and a shake between) */
const elemental = (name, aura, effectId, shake = false) =>
	[sound(name), on(SOURCE, aura), shake && quake, on(TARGET, effectId)].filter(Boolean);

/** what each skill plays: its steps in turn */
const SKILL_EFFECTS = {
	[SK.KN_PIERCE]: [aimed(SOURCE, EF.EF_PIERCESELF, count(LEVEL), toward(SOURCE))],
	[SK.WZ_JUPITEL]: [aimed(SOURCE, EF.EF_YUFITEL, toward(TARGET))],
	[SK.WZ_EARTHSPIKE]: [aimed(TARGET, EF.EF_EARTHSPIKE, toward(TARGET))],
	[SK.WZ_WATERBALL]: [aimed(SOURCE, EF.EF_WATERBALL2, toward(TARGET))],
	[SK.KN_SPEARBOOMERANG]: [
		aimed(SOURCE, EF.EF_SPEARBMR, toward(TARGET)),
		aimed(SOURCE, EF.EF_SPEARBMRSELF, toward(SOURCE))
	],
	[SK.KN_BOWLINGBASH]: [aimed(SOURCE, EF.EF_BOWLINGSELF, toward(SOURCE))],
	[SK.KN_BRANDISHSPEAR]: [aimed(TARGET, EF.EF_BRANDISHSPEAR, toward(TARGET))],
	[SK.KN_SPEARSTAB]: [aimed(SOURCE, EF.EF_SPEARSTABSELF, toward(TARGET))],
	[SK.AS_GRIMTOOTH]: [aimed(SOURCE, EF.EF_GRIMTOOTH, toward(TARGET))],
	[SK.AS_SONICBLOW]: [
		aimed(SOURCE, EF.EF_SONICBLOW, toward(TARGET)),
		aimed(SOURCE, EF.EF_SONICBLOW2, toward(SOURCE))
	],
	[SK.PR_TURNUNDEAD]: [aimed(SOURCE, EF.EF_TURNUNDEAD, toward(TARGET))],
	[SK.MG_FIREBALL]: [aimed(SOURCE, EF.EF_FIREBALL, toward(TARGET))],
	[SK.MG_FROSTDIVER]: [aimed(SOURCE, EF.EF_FROSTDIVER, toward(TARGET))],
	[SK.AC_SHOWER]: [arrowShower],
	[SK.MG_COLDBOLT]: [aimed(TARGET, EF.EF_ICEARROW, count(LEVEL))],
	[SK.MG_FIREBOLT]: [aimed(TARGET, EF.EF_FIREARROW, count(LEVEL))],
	[SK.MG_LIGHTNINGBOLT]: [aimed(TARGET, EF.EF_LIGHTBOLT, count(LEVEL))],
	[SK.MG_THUNDERSTORM]: [on(TARGET, EF.EF_THUNDERSTORM)],
	[SK.MC_CARTREVOLUTION]: [on(SOURCE, EF.EF_CARTREVOLUTION)],
	[SK.NPC_RANGEATTACK]: [aimed(SOURCE, EF.EF_SPEARBMR, toward(TARGET))],
	[SK.CR_GRANDCROSS]: [on(SOURCE, EF.EF_GRANDCROSS)],
	[SK.CR_SHIELDCHARGE]: [on(TARGET, EF.EF_SHIELDCHARGE)],
	[SK.CR_SHIELDBOOMERANG]: [aimed(SOURCE, EF.EF_SHIELDBOOMERANG, toward(TARGET))],
	[SK.RG_BACKSTAP]: [aimed(SOURCE, EF.EF_BACKSTAP, toward(TARGET))],
	[SK.AM_ACIDTERROR]: [throwItem(EF.EF_THROWITEM)],
	[SK.TF_SPRINKLESAND]: [on(TARGET, EF.EF_SPRINKLESAND)],
	[SK.TF_THROWSTONE]: [throwItem(EF.EF_THROWITEM3)],
	[SK.RG_INTIMIDATE]: [aimed(PLAYER, EF.EF_INTIMIDATE, toward(SOURCE))],
	[SK.MO_TRIPLEATTACK]: [aimed(SOURCE, EF.EF_TRIPLEATTACK, toward(TARGET))],
	[SK.MO_FINGEROFFENSIVE]: [aimed(SOURCE, EF.EF_TANJI, toward(TARGET), count(LEVEL))],
	[SK.MO_INVESTIGATE]: [aimed(SOURCE, EF.EF_TEIHIT2, toward(TARGET)), aimed(SOURCE, EF.EF_CHIMTO, toward(TARGET))],
	[SK.AL_HEAL]: [on(TARGET, EF.EF_HEAL3)],
	[SK.MO_EXTREMITYFIST]: [quake, sound(ASURA_SOUND), on(TARGET, EF.EF_TEIHIT1X)],
	[SK.NPC_DARKTHUNDER]: [aimed(SOURCE, EF.EF_YUFITEL, toward(TARGET))],
	[SK.WS_CARTTERMINATION]: [on(TARGET, EF.EF_CARTTER)],
	[SK.LK_SPIRALPIERCE]: [on(TARGET, EF.EF_MAGNUM2)],
	[SK.NPC_GRANDDARKNESS]: [on(SOURCE, EF.EF_GRANDCROSS2)],
	[SK.CR_HOLYCROSS]: [on(TARGET, EF.EF_HOLYCROSS)],
	[SK.NPC_DARKCROSS]: [on(TARGET, EF.EF_HOLYCROSS)],
	[SK.PA_SHIELDCHAIN]: [on(TARGET, EF.EF_SHIELDBOOMERANG3)],
	[SK.ITM_TOMAHAWK]: [aimed(SOURCE, EF.EF_SHIELDBOOMERANG2, toward(TARGET))],
	[SK.CR_ACIDDEMONSTRATION]: [
		({ target }) =>
			rt.g_modeMgr.GetGameMode().LaunchDummyEffect(vcopy(target.render.position), EF.EF_ACIDDEMON, 100, 0)
	],
	[SK.NJ_SYURIKEN]: [throwItem(EF.EF_THROWITEM7)],
	[SK.NJ_KUNAI]: [throwItem(EF.EF_THROWITEM8)],
	[SK.NJ_HUUMA]: [throwItem(EF.EF_THROWITEM9)],
	[SK.NJ_ZENYNAGE]: [throwItem(EF.EF_THROWITEM10)],
	[SK.NJ_KOUENKA]: [on(TARGET, EF.EF_KOUENKA)],
	[SK.NJ_HYOUSENSOU]: [aimed(TARGET, EF.EF_HYOUSENSOU, toward(TARGET))],
	[SK.NJ_HUUJIN]: [aimed(SOURCE, EF.EF_STIN4, towardTargetId, count(LEVEL))],
	[SK.NJ_KAMAITACHI]: [aimed(SOURCE, EF.EF_STIN5, toward(TARGET))],
	[SK.GS_FLING]: [on(TARGET, EF.EF_RED_HIT)],
	[SK.NJ_KIRIKAGE]: [on(TARGET, EF.EF_KIRIKAGE)],
	[SK.NJ_KASUMIKIRI]: [on(TARGET, EF.EF_KASUMIKIRI)],
	[SK.NJ_ISSEN]: [on(TARGET, EF.EF_ISSEN)],
	[SK.GS_PIERCINGSHOT]: [aimed(SOURCE, EF.EF_CHEMICAL4, toward(TARGET))],
	[SK.GS_DUST]: [on(TARGET, EF.EF_BASH3D5)],
	[SK.GS_FULLBUSTER]: [aimed(SOURCE, EF.EF_M02, toward(TARGET))],
	[SK.GS_RAPIDSHOWER]: [on(TARGET, EF.EF_RAPIDSHOWER)],
	[SK.GS_MAGICALBULLET]: [on(TARGET, EF.EF_MAGICALBULLET)],
	[SK.GS_TRACKING]: [on(TARGET, EF.EF_TRACKING)],
	[SK.GS_TRIPLEACTION]: [on(TARGET, EF.EF_TRIPLEACTION)],
	[SK.GS_BULLSEYE]: [on(TARGET, EF.EF_BULLSEYE)],
	[SK.GS_SPREADATTACK]: [aimed(SOURCE, EF.EF_SPREADATTACK, toward(TARGET))],
	[SK.PA_PRESSURE]: [on(TARGET, EF.EF_PRESSURE)],
	[SK.LK_HEADCRUSH]: [on(SOURCE, EF.EF_BASH3D3)],
	[SK.LK_JOINTBEAT]: [on(SOURCE, EF.EF_BASH3D4)],
	[SK.PA_SACRIFICE]: [on(SOURCE, EF.EF_BASH3D)],
	[SK.ASC_BREAKER]: [aimed(SOURCE, EF.EF_SOULBREAKER, toward(TARGET))],
	[SK.HW_MAGICCRASHER]: [on(TARGET, EF.EF_MAGICCRASHER)],
	[SK.HW_NAPALMVULCAN]: [on(TARGET, EF.EF_NAPALMVALCAN)],
	[SK.SN_FALCONASSAULT]: [on(TARGET, EF.EF_FALCONASSAULT)],
	[SK.SN_SHARPSHOOTING]: [aimed(SOURCE, EF.EF_TRIPLEATTACK2, toward(TARGET))],
	[SK.CG_ARROWVULCAN]: [aimed(SOURCE, EF.EF_TRIPLEATTACK3, toward(TARGET))],
	[SK.NPC_SHIELDBRAKE]: [on(TARGET, EF.EF_STRIPSHIELD)],
	[SK.NPC_ARMORBRAKE]: [on(TARGET, EF.EF_STRIPARMOR)],
	[SK.NPC_HELMBRAKE]: [on(TARGET, EF.EF_STRIPHELM)],
	[SK.TK_DOWNKICK]: [on(TARGET, EF.EF_PRESSEDBODY), on(TARGET, EF.EF_HITLINE6)],
	[SK.TK_TURNKICK]: [on(TARGET, EF.EF_SPINEDBODY2), on(TARGET, EF.EF_HITLINE4)],
	[SK.TK_JUMPKICK]: JUMP_KICK,
	[SK.SL_STIN]: [aimed(SOURCE, EF.EF_STIN, toward(TARGET)), on(TARGET, EF.EF_QUAKEBODY3)],
	[SK.SL_STUN]: [aimed(SOURCE, EF.EF_STIN3, toward(TARGET)), on(TARGET, EF.EF_HITLINE4)],
	[SK.SL_SMA]: [
		on(TARGET, EF.EF_4WAYBODY),
		aimed(SOURCE, EF.EF_STIN2, towardTargetId),
		on(TARGET, EF.EF_HITLINE6),
		on(TARGET, EF.EF_HITTEXTURE)
	],
	[SK.NPC_CRITICALWOUND]: [on(TARGET, EF.EF_CRITICALWOUND)],
	[SK.NPC_SLOWCAST]: [on(TARGET, EF.EF_NPC_SLOWCAST)],
	[SK.NPC_STONESKIN]: [on(SOURCE, EF.EF_KEEPING)],
	[SK.NPC_ANTIMAGIC]: [on(SOURCE, EF.EF_GUARD3)],
	[SK.NPC_FIREBREATH]: [sound('effect\\EF_FireWall.wav')],
	[SK.NPC_EXPULSION]: [aimed(PLAYER, EF.EF_INTIMIDATE, toward(TARGET))],
	[SK.NPC_WIDESTONE]: [sound('_stonecurse.wav')],
	[SK.NPC_WIDESTONE2]: [sound('_stonecurse.wav')],
	[SK.NPC_WIDESLEEP]: [sound('effect\\widesleep.wav')],
	[SK.NPC_WIDESLEEP2]: [sound('effect\\widesleep.wav')],
	[SK.NPC_WIDECONFUSE]: [sound('amon_ra_die01.wav'), on(SOURCE, EF.EF_WIDECONFUSE)],
	[SK.NPC_WIDECONFUSE2]: [sound('amon_ra_die01.wav'), on(SOURCE, EF.EF_WIDECONFUSE)],
	[SK.NPC_WIDESIGHT]: [on(SOURCE, EF.EF_SIGHT)],
	[SK.NPC_DRAGONFEAR]: [on(SOURCE, EF.EF_DRAGONFEAR)],
	[SK.NPC_WIDEBLEEDING]: [on(SOURCE, EF.EF_BLEEDING)],
	[SK.NPC_WIDEBLEEDING2]: [on(SOURCE, EF.EF_BLEEDING)],
	[SK.NPC_PULSESTRIKE]: [on(SOURCE, EF.EF_SOULBREAKER2)],
	[SK.NPC_PULSESTRIKE2]: [on(SOURCE, EF.EF_SOULBREAKER2)],
	[SK.NPC_EARTHQUAKE]: [on(SOURCE, EF.EF_NPC_EARTHQUAKE)],
	[SK.NPC_EARTHQUAKE_K]: [on(SOURCE, EF.EF_NPC_EARTHQUAKE)],
	[SK.NPC_DANCINGBLADE_ATK]: [on(TARGET, EF.EF_DANCE_BLADE_ATK)],
	[SK.NPC_DARKPIERCING]: [darkPiercing],
	[SK.NPC_MAXPAIN]: [on(SOURCE, EF.EF_MAXPAIN)],
	[SK.AS_VENOMKNIFE]: [throwItem(EF.EF_THROWITEM6)],
	[SK.RK_HUNDREDSPEAR]: [
		aimed(SOURCE, EF.EF_CHIMTO2, toward(TARGET)),
		aimed(SOURCE, EF.EF_CHEMICAL2DASH2, toward(TARGET))
	],
	[SK.GC_PHANTOMMENACE]: [on(SOURCE, EF.EF_PURPLEBODY), sound(DRAGON_SOUND), on(SOURCE, EF.EF_GUMGANG4)],
	[SK.GC_VENOMPRESSURE]: [on(SOURCE, EF.EF_PURPLEBODY), on(TARGET, EF.EF_M07), sound('effect\\EF_PoisonAttack.wav')],
	[SK.GC_WEAPONCRUSH]: [aimed(TARGET, EF.EF_RG_COIN4, toward(TARGET))],
	[SK.GC_CROSSRIPPERSLASHER]: [crossRipperSlasher],
	[SK.GC_DARKILLUSION]: JUMP_KICK,
	[SK.GC_CROSSIMPACT]: [
		spawned(TARGET, EF.EF_NEW_CROSSIMPACT),
		aimed(SOURCE, EF.EF_NEW_CROSSIMPACT_HIT, toward(TARGET))
	],
	[SK.RA_SENSITIVEKEEN]: [sound('were_wolf_attack.wav')],
	[SK.WL_SUMMON_ATK_FIRE]: [on(TARGET, EF.EF_FIREHIT)],
	[SK.WL_SUMMON_ATK_WIND]: [on(TARGET, EF.EF_WINDHIT)],
	[SK.WL_SUMMON_ATK_WATER]: [on(TARGET, EF.EF_COLDHIT)],
	[SK.WL_SUMMON_ATK_GROUND]: [on(TARGET, EF.EF_EARTHHIT)],
	[SK.WL_TETRAVORTEX_FIRE]: [aimed(SOURCE, EF.EF_TETRA, toward(TARGET))],
	[SK.RA_WUGBITE]: [sound('wug_bite.wav')],
	[SK.RA_WUGSTRIKE]: [sound('wug_strike.wav')],
	[SK.RA_AIMEDBOLT]: [aimedBolt],
	[SK.NPC_ARROWSTORM]: [arrowStorm],
	[SK.RA_ARROWSTORM]: [arrowStorm],
	[SK.RA_DETONATOR]: [on(SOURCE, EF.EF_CONCENTRATION2)],
	[SK.RK_CRUSHSTRIKE]: [quake, on(TARGET, EF.EF_M07), sound('_enemy_hit_wind2.wav')],
	[SK.WL_CHAINLIGHTNING]: [spawned(TARGET, EF.EF_NEW_CHAINLIGHTNING_TARGET)],
	[SK.WL_CHAINLIGHTNING_ATK]: [spawned(TARGET, EF.EF_NEW_CHAINLIGHTNING_TARGET)],
	[SK.RK_SONICWAVE]: [
		sound(KIGONGPO_SOUND),
		aimed(SOURCE, EF.EF_HEAL_N, toward(TARGET)),
		aimed(SOURCE, EF.EF_NEW_SONICWAVE, toward(TARGET))
	],
	[SK.AB_DUPLELIGHT_MELEE]: [aimed(SOURCE, EF.EF_TANJI, toward(TARGET), count(3))],
	[SK.AB_DUPLELIGHT_MAGIC]: [aimed(SOURCE, EF.EF_TANJI, toward(TARGET), count(3))],
	[SK.AB_JUDEX]: [judex],
	[SK.AB_ADORAMUS]: [
		sound('effect\\AB_adoramus.wav'),
		minimized(
			[targetPair(EF.EF_MINEFFECT_ADORAMUS, EF.EF_MINEFFECT_ADORAMUS_BOTTOM)],
			[targetPair(EF.EF_NEW_ADORAMUS, EF.EF_NEW_ADORAMUS_BOTTOM)]
		)
	],
	[SK.WL_CRIMSONROCK]: [
		crimsonRockSound,
		minimized(
			[targetPair(EF.EF_MINEFFECT_CRIMSONROCK, EF.EF_MINEFFECT_CRIMSONROCK_BOTTOM)],
			[targetPair(EF.EF_NEW_CRIMSONROCK, EF.EF_NEW_CRIMSONROCK_BOTTOM)]
		)
	],
	[SK.WL_HELLINFERNO]: [hellInferno],
	[SK.NC_BOOSTKNUCKLE]: [sound(TIGER_SOUND), aimed(SOURCE, EF.EF_FIREBALL3, toward(TARGET))],
	[SK.WM_METALICSOUND]: [aimed(SOURCE, EF.EF_NEW_METALLICSOUND_LINE, toward(TARGET), sound('effect\\metalic.wav'))],
	// S포이즌버스터
	[SK.NPC_POISON_BUSTER]: [
		sound('effect\\S\xc6\xf7\xc0\xcc\xc1\xf0\xb9\xf6\xbd\xba\xc5\xcd.wav'),
		on(TARGET, EF.EF_SPR_LIGHTPRINT2)
	],
	[SK.SO_POISON_BUSTER]: [
		sound('effect\\S\xc6\xf7\xc0\xcc\xc1\xf0\xb9\xf6\xbd\xba\xc5\xcd.wav'),
		on(TARGET, EF.EF_SPR_LIGHTPRINT2)
	],
	[SK.LG_HESPERUSLIT]: [
		on(SOURCE, EF.EF_GUMGANG5),
		on(TARGET, EF.EF_GUMGANG5),
		on(TARGET, EF.EF_BLUELINE),
		on(TARGET, EF.EF_GROUNDSHAKE),
		on(TARGET, EF.EF_PRESSURE2),
		sound('effect\\LG_HESPERUSLIT.wav')
	],
	[SK.LG_PIETY]: [on(TARGET, EF.EF_BENEDICTIO)],
	[SK.LG_MOONSLASHER]: [spin('effect\\LG_MOONSLASHER.wav'), on(SOURCE, EF.EF_BEGINSPELL6), on(SOURCE, EF.EF_BASH3D6)],
	[SK.LG_RAGEBURST]: [on(SOURCE, EF.EF_BEGINSPELL6), on(SOURCE, EF.EF_BASH3D2), sound('effect\\LG_RAGEBURST.wav')],
	[SK.LG_PINPOINTATTACK]: [aimed(SOURCE, EF.EF_RG_COIN7, toward(TARGET))],
	[SK.LG_SHIELDPRESS]: [on(SOURCE, EF.EF_PRESSURE2)],
	[SK.LG_TRAMPLE]: [quake, on(SOURCE, EF.EF_GROUNDSHAKE2), sound('effect\\LG_TRAMPLE.wav')],
	[SK.LG_BANISHINGPOINT]: [banishingPoint],
	[SK.LG_CANNONSPEAR]: [cannonSpear],
	[SK.SR_GATEOFHELL]: [
		spawned(TARGET, EF.EF_NEW_GATEOFHELL_TARGET),
		aimed(SOURCE, EF.EF_NEW_GATEOFHELL, toward(TARGET)),
		sound('effect\\SR_GATEOFHELL.wav')
	],
	// 흡기
	[SK.SR_ASSIMILATEPOWER]: [on(SOURCE, EF.EF_GUMGANG5), sound('effect\\\xc8\xed\xb1\xe2.wav')],
	[SK.SR_KNUCKLEARROW]: [
		on(SOURCE, EF.EF_JUMPKICK),
		on(SOURCE, EF.EF_GUMGANG5),
		aimed(SOURCE, EF.EF_CHEMICAL3S, toward(TARGET)),
		on(TARGET, EF.EF_QUAKEBODY2),
		sound('effect\\SR_KNUCKLEARROW.wav')
	],
	[SK.WM_GREAT_ECHO]: [
		aimed(SOURCE, EF.EF_CHEMICAL_V3, toward(TARGET), quake),
		on(TARGET, EF.EF_SPINEDBODY2),
		sound('effect\\LG_EARTHDRIVE.wav')
	],
	[SK.LG_EARTHDRIVE]: [sound('effect\\LG_EARTHDRIVE.wav')],
	[SK.WM_SOUND_OF_DESTRUCTION]: [
		aimed(TARGET, EF.EF_RG_COIN6, toward(TARGET)),
		on(TARGET, EF.EF_4WAYBODY),
		sound('effect\\metalic.wav')
	],
	[SK.WM_REVERBERATION]: [
		on(TARGET, EF.EF_NEW_REVERBERATION),
		on(TARGET, EF.EF_NEW_REVERBERATION_NOTE),
		sound('effect\\REVERBERATION.wav')
	],
	[SK.NPC_FATALMENACE]: [fatalMenace],
	[SK.SC_STARTMARK]: [fatalMenace],
	[SK.SC_TRIANGLESHOT]: [triangleShot],
	[SK.NC_ANALYZE]: [on(TARGET, EF.EF_NC_ANAL)],
	[SK.NC_MAGNETICFIELD]: [on(SOURCE, EF.EF_ELECTRIC3)],
	[SK.NC_INFRAREDSCAN]: [on(SOURCE, EF.EF_DETECT4), on(SOURCE, EF.EF_INFRAREDSCAN)],
	[SK.NC_VULCANARM]: [vulcanArm],
	[SK.NC_PILEBUNKER]: [quake, sound(TIGER_SOUND)],
	[SK.NC_AXETORNADO]: [axeTornado],
	[SK.NC_POWERSWING]: [powerSwing],
	[SK.NC_AXEBOOMERANG]: [
		({ source, target }) =>
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_NEW_AXEBOOMERANG,
				source.render.position,
				target.render.accountId,
				-1,
				0,
				0
			),
		spawned(TARGET, EF.EF_NEW_AXEBOOMERANG_HIT)
	],
	// mon_탄지신통
	[SK.SR_GENTLETOUCH_QUIET]: [
		on(SOURCE, EF.EF_BASH3D6),
		on(SOURCE, EF.EF_GUMGANG5),
		sound('effect\\mon_\xc5\xba\xc1\xf6\xbd\xc5\xc5\xeb.wav')
	],
	[SK.SR_DRAGONCOMBO]: [on(SOURCE, EF.EF_BASH3D6), on(SOURCE, EF.EF_GUMGANG5), sound('effect\\SR_DRAGONCOMBO.wav')],
	[SK.SR_TIGERCANNON]: [tigerCannon, on(TARGET, EF.EF_TEIHIT1T), sound('effect\\SR_TIGERCANNON.wav')],
	[SK.SR_SKYNETBLOW]: [spin('effect\\SR_SKYNETBLOW.wav'), on(TARGET, EF.EF_RED_HIT), on(TARGET, EF.EF_QUAKEBODY3)],
	[SK.SR_RAMPAGEBLASTER]: [
		minimized(
			[
				spawned(SOURCE, EF.EF_MINEFFECT_RAMPAGEBLASTER),
				spawned(SOURCE, EF.EF_MINEFFECT_RAMPAGEBLASTER_BOTTOM),
				on(SOURCE, EF.EF_NEW_MAGNUM_BREAK)
			],
			[
				spawned(SOURCE, EF.EF_NEW_RAMPAGEBLASTER),
				spawned(SOURCE, EF.EF_NEW_RAMPAGEBLASTER_BOTTOM),
				on(SOURCE, EF.EF_GUMGANG5)
			]
		),
		sound('effect\\SR_RAMPAGEBLASTER.wav')
	],
	[SK.TK_COUNTER]: [on(TARGET, EF.EF_KICKEDBODY), aimed(TARGET, EF.EF_HITLINE5, toward(SOURCE))],
	[SK.SJ_FLASHKICK]: [on(TARGET, EF.EF_KICKEDBODY), aimed(TARGET, EF.EF_HITLINE5, toward(SOURCE))],
	[SK.NPC_DRAGONBREATH]: [sound('dragon_breath.wav')],
	[SK.RK_DRAGONBREATH]: [sound('dragon_breath.wav')],
	[SK.RK_DRAGONBREATH_WATER]: [sound('dragon_breath.wav')],
	[SK.SP_SWHOO]: [
		on(TARGET, EF.EF_4WAYBODY),
		aimed(SOURCE, EF.EF_STIN_BLACK, towardTargetId),
		on(TARGET, EF.EF_HITLINE6),
		on(TARGET, EF.EF_HITBODY)
	],
	[SK.SJ_PROMINENCEKICK]: [on(TARGET, EF.EF_SOLAR_EXPLOSION), on(TARGET, EF.EF_HITLINE4)],
	[SK.SU_SV_STEMSPEAR]: [
		({ source }) => rt.g_effectMgr.Spawn(0, EF.EF_SU_SV_STEMSPEAR, source.render.position, 0, -1, 0, 0),
		({ source, target }) =>
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_SU_SV_STEMSPEAR_EFFECT,
				source.render.position,
				target.render.accountId,
				-1,
				0,
				0
			)
	],
	[SK.MT_A_MACHINE]: [aMachine],
	[SK.SU_SVG_SPIRIT]: [
		({ source, target }) =>
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_SU_SVG_SPIRIT_EFFECT,
				source.render.position,
				target.render.accountId,
				-1,
				0,
				0
			),
		({ target }) =>
			rt.g_effectMgr.Spawn(
				target.render.accountId,
				EF.EF_SU_SVG_SPIRIT,
				target.render.position,
				target.render.accountId,
				-1,
				0,
				0
			)
	],
	[SK.HFLI_MOON]: [moonlight],
	[SK.MH_SONIC_CRAW]: [on(TARGET, EF.EF_SONIC_CLAW)],
	[SK.MH_TINDER_BREAKER]: [on(TARGET, EF.EF_TINDER_BREAKER)],
	[SK.MH_CBC]: [on(TARGET, EF.EF_TINDER_BREAKER)],
	[SK.MH_EQC]: [on(TARGET, EF.EF_TINDER_BREAKER)],
	[SK.MH_MIDNIGHT_FRENZY]: [on(TARGET, EF.EF_MIDNIGHT_FRENZY)],
	[SK.MH_ERASER_CUTTER]: [on(TARGET, EF.EF_ERASER_CUTTER)],
	[SK.HFLI_SBR44]: [on(TARGET, EF.EF_HFLIMOON3), on(TARGET, EF.EF_4WAYBODY)],
	[SK.MER_INVINCIBLEOFF2]: [on(TARGET, EF.EF_INVINCIBLEOFF2)],
	[SK.MH_XENO_SLASHER]: [aimed(SOURCE, EF.EF_XENO_SLASHER, toward(TARGET))],
	[SK.EL_CIRCLE_OF_FIRE]: [on(TARGET, EF.EF_REFLECTSHIELD), on(TARGET, EF.EF_GUARD)],
	[SK.EL_STONE_RAIN]: [on(TARGET, EF.EF_RAIN_PARTICLE2)],
	[SK.EL_HURRICANE]: [on(TARGET, EF.EF_SPINEDBODY2), onceOn(TARGET, EF.EF_STORMKICK2)],
	[SK.EL_WIND_SLASH]: [sound(KIGONGPO_SOUND), aimed(SOURCE, EF.EF_HEAL_N2, toward(TARGET))],
	[SK.EL_TIDAL_WEAPON]: [on(TARGET, EF.EF_WATERBALL3), aimed(SOURCE, EF.EF_CHEMICAL3, toward(TARGET))],
	[SK.EL_WATER_SCREW]: [on(TARGET, EF.EF_SPR_LIGHTPRINT3)],
	[SK.EL_ICE_NEEDLE]: [aimed(TARGET, EF.EF_ICEARROW, count(1))],
	[SK.EL_FIRE_ARROW]: [aimed(TARGET, EF.EF_FIREARROW, count(1))],
	// 화염진: the target's blast only if the fireball launched
	[SK.EL_FIRE_BOMB]: [
		sound('effect\\\xc8\xad\xbf\xb0\xc1\xf8.wav'),
		aimed(SOURCE, EF.EF_FIREBALL, on(TARGET, EF.EF_MAGNUMBREAK), toward(TARGET))
	],
	// 폭염룡
	[SK.EL_FIRE_WAVE]: [
		on(TARGET, EF.EF_SPR_LIGHTPRINT),
		on(TARGET, EF.EF_MAGNUMBREAK),
		sound('effect\\\xc6\xf8\xbf\xb0\xb7\xe6.wav')
	],
	[SK.EL_SOLID_SKIN]: [on(SOURCE, EF.EF_KEEPING), on(TARGET, EF.EF_KEEPING)],
	[SK.EL_WIND_STEP]: [on(TARGET, EF.EF_PORTAL4)],
	[SK.EL_WATER_SCREEN]: [on(SOURCE, EF.EF_BLUECASTING), on(TARGET, EF.EF_BLUECASTING)],
	[SK.EL_TYPOON_MIS]: [sound(TIGER_SOUND), aimed(SOURCE, EF.EF_FIREBALL6, toward(TARGET))],
	[SK.EL_AQUAPLAY]: elemental('effect\\EF_FrostDiver2.wav', EF.EF_GUMGANG5, EF.EF_EL_AQUAPLAY),
	[SK.EL_COOLER]: elemental('effect\\EF_FrostDiver.wav', EF.EF_GUMGANG5, EF.EF_EL_COOLER),
	[SK.EL_CHILLY_AIR]: [
		sound('effect\\EF_IceArrow1.wav'),
		on(SOURCE, EF.EF_GUMGANG5),
		on(SOURCE, EF.EF_GROUNDSHAKE),
		on(TARGET, EF.EF_EL_CHILLY_AIR)
	],
	[SK.EL_PETROLOGY]: elemental('_stonecurse.wav', EF.EF_GUMGANG9, EF.EF_EL_PETROLOGY),
	[SK.EL_CURSED_SOIL]: elemental('evil_cloud_hermit_attack.wav', EF.EF_GUMGANG9, EF.EF_EL_CURSED_SOIL),
	[SK.EL_UPHEAVAL]: elemental('effect\\wizard_earthspike.wav', EF.EF_GUMGANG9, EF.EF_EL_UPHEAVAL, true),
	[SK.EL_GUST]: elemental('effect\\EF_ThunderStorm.wav', EF.EF_GUMGANG8, EF.EF_EL_GUST),
	[SK.EL_BLAST]: elemental('effect\\EF_LightBolt1.wav', EF.EF_GUMGANG8, EF.EF_EL_BLAST),
	[SK.EL_WILD_STORM]: elemental('effect\\EF_LightBolt3.wav', EF.EF_GUMGANG8, EF.EF_EL_WILD_STORM, true),
	[SK.EL_PYROTECHNIC]: elemental('effect\\EF_FireWall.wav', EF.EF_GUMGANG7, EF.EF_EL_PYROTECHNIC),
	[SK.EL_HEATER]: elemental('effect\\ef_firehit.wav', EF.EF_GUMGANG7, EF.EF_EL_HEATER),
	[SK.EL_TROPIC]: elemental('effect\\EF_FireArrow1.wav', EF.EF_GUMGANG7, EF.EF_EL_TROPIC, true)
};

export const PlaySkillEffectMethods = {
	/**
	 * CSession::PlaySkillEffect, on the session
	 *
	 * @param {number} skillId
	 * @param {number} level the skill's level, or its hit count (ProcessSkillMessage passes that)
	 * @param {object|null} source the caster
	 * @param {object|null} target
	 */
	PlaySkillEffect(skillId, level, source, target) {
		if (source === null || target === null) {
			return;
		}
		if (this.PlaySkillTargetEffect(skillId, level, source, target) == true) {
			return;
		}
		const steps = SKILL_EFFECTS[skillId];
		if (!steps) {
			return;
		}
		const context = {
			source,
			target,
			level,
			get player() {
				return rt.g_modeMgr.GetGameMode().scene.player;
			}
		};
		for (const step of steps) {
			step(context);
		}
	}
};
