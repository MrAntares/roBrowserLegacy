/**
 * Renderer/Effects/Skill/SkillUseEffect.js
 *
 * The effect switch of the client's CGameMode::ReceiveSkillUse (ZC_USE_SKILL / ZC_USE_SKILL2, GameModePackets.cpp),
 * run after the caster and the target are found and turned: what a skill with a case of its own launches on them,
 * the sounds it plays, the effects it spawns. A skill without a case draws its SkillEffectInfoList.lub row instead
 * (SkillActions.js). Also CGameMode::LaunchTargetEffect (WorldObjects.cpp), the thrown potions' effect.
 *
 * Most cases launch a few effects on one of the two actors and play a sound: they are rows of a table (CASES), each
 * a list of blocks that run their steps on the caster or the target when it is there. The others are written out.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port of
 * the switch (tests/renderer/SkillUseEffectDiff.test.js).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vcopy, vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import SK from 'DB/Skills/SkillConst.js';

const f32 = Math.fround;

/** two skills DB/Skills/SkillConst.js does not name */
const EVT_FULL_THROTTLE = 5071;
const AG_DESTRUCTIVE_HURRICANE_CLIMAX = 5306;

/** the actor messages the cases send (ActorEnums.h) */
const AM_SETPOS = 14;
const AM_REQ_ATTACK = 29;
const AM_SETCOUNT = 44;
const AM_MAKE_SMOKE_FFECT = 63;
const AM_MAKE_SKILL_RECHARGEGAGE = 82;
const AM_DELETE_SKILL_RECHARGEGAGE = 83;
const AM_MAKE_NUMBER = 88;
const AM_DELETE_EFFECT = 109;
const AM_MAKE_GUARD = 126;
const AM_CASH_EMOTION = 160;
/** AM_SETCOUNT's first value for an effect's colour or place (ActorEnums.h) */
const SETCOUNT_EFFECT_COLOR = 0xffff;
/** CGameActor::SetState's states (ActorEnums.h) */
const ST_ATTACK = 2;
const ST_AUTOCOUNTER = 13;
/** the game mode's screen shake (ModeMessage.h) */
const MM_QUAKE = 122;
/** AM_MAKE_NUMBER's kind for a heal (GameModeEnums.h), and its colours (ARGB): green HP, blue SP */
const MET_NUMBER_HEAL = 114;
const HP_NUMBER_COLOR = 0xff00ff00;
const SP_NUMBER_COLOR = 0xff0000ff;
/** ServiceOptions' TT_MIN_EFFECT_ON_OFF ("minimise effects") */
const TT_MIN_EFFECT_ON_OFF = 229;
/** g_serviceType's ServiceKorea */
const SERVICE_KOREA = 0;
/** g_soundMgr->PlayWave's last arguments in every case: heard up to 250, full up to 40, scale 1 */
const SOUND_MAX_DISTANCE = 250;
const SOUND_MIN_DISTANCE = 40;
/** the special emotion Wink Charm shows (CCashEmotionMgr::GetSpecialEmotion) */
const WINK_EMOTION = 4;

/** CGameActor::LaunchEffect at the actor (no offset): the effect, or null */
function launch(actor, effectId) {
	return actor.LaunchEffect(effectId, vec3(0, 0, 0), 0);
}

/** g_soundMgr->PlayWave: x, y, z the sound's place from the listener */
function playSound(name, x = 0, y = 0, z = 0) {
	rt.g_soundMgr.PlayWave(name, x, y, z, SOUND_MAX_DISTANCE, SOUND_MIN_DISTANCE, 1, 0);
}

/** g_effectMgr->Spawn on an actor's id (its own place), delayed by delay ms when given: the effect, or null */
function spawnOn(aid, effectId, delay) {
	const effect = rt.g_effectMgr.Spawn(aid, effectId, vec3(0, 0, 0), 0, -1, 0, 0);
	if (effect && delay !== undefined) {
		effect.SetDelay(delay);
	}
	return effect;
}

/** whether the player minimises effects (the cases then spawn the MINEFFECT versions, or fewer) */
function minimised() {
	return rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
}

// ---------------------------------------------------------------- the table's blocks and steps
//
// A block runs with the case's context ({ mode, skillId, level, effectLevel, sourceAid, targetAid, source, target }):
// onSource(...steps) when the caster is there, onTarget(...steps) when the target is, onBoth(SOURCE | TARGET, ...steps)
// when both are (on the one named), unchecked(SOURCE | TARGET, ...steps) without asking (the client's cases that
// read a missing actor; they throw as its crash). A step is an effect id (launched on the block's actor), a sound
// name (played at the listener), or a function (context, actor, other actor). A row's bare sound or step runs
// without an actor.

const SOURCE = 0;
const TARGET = 1;

function perform(steps, context, actor, other) {
	for (const step of steps) {
		if (typeof step === 'number') {
			launch(actor, step);
		} else if (typeof step === 'string') {
			playSound(step);
		} else {
			step(context, actor, other);
		}
	}
}

/** the block's actor and the other one */
function pair(context, who) {
	return who === SOURCE ? [context.source, context.target] : [context.target, context.source];
}

function onSource(...steps) {
	return context => {
		if (context.source !== null) {
			perform(steps, context, context.source, context.target);
		}
	};
}

function onTarget(...steps) {
	return context => {
		if (context.target !== null) {
			perform(steps, context, context.target, context.source);
		}
	};
}

function onBoth(who, ...steps) {
	return context => {
		if (context.source !== null && context.target !== null) {
			perform(steps, context, ...pair(context, who));
		}
	};
}

function unchecked(who, ...steps) {
	return context => perform(steps, context, ...pair(context, who));
}

/** AM_DELETE_EFFECT: the actor's effect of that id ends */
function deleteEffect(effectId) {
	return (context, actor) => actor.SendMsg(null, AM_DELETE_EFFECT, effectId, 0, 0, 0, 0, 0);
}

/** every effect of that id the actor has ends, one message each */
function clearEffect(effectId) {
	return (context, actor) => {
		while (actor.HasId(effectId)) {
			actor.SendMsg(null, AM_DELETE_EFFECT, effectId, 0, 0, 0, 0, 0);
		}
	};
}

/** a message with no values to the actor */
function message(id) {
	return (context, actor) => actor.SendMsg(null, id, 0, 0, 0, 0, 0, 0);
}

/** CGameActor::SetState(state, 1) */
function state(id) {
	return (context, actor) => actor.SetState(id, 1);
}

/** CRenderObject::SetFrameSequence: the actor plays those frames of an action */
function frames(...sequence) {
	return (context, actor) => actor.SetFrameSequence(...sequence);
}

/** CRenderObject::SetSequenceInterval */
function interval(value) {
	return (context, actor) => actor.SetSequenceInterval(value);
}

/** the screen shakes (MM_QUAKE to the game mode) */
function QUAKE() {
	rt.g_modeMgr.GetGameMode().SendMsg(MM_QUAKE, 0, 0, 0, 0);
}

/** a sound away from the listener (TK_DODGE's and TK_MISSION's y) */
function soundOffset(name, y) {
	return () => playSound(name, 0, y, 0);
}

/** a sound at the actor, from the player (this game mode's) */
function soundAtActor(name) {
	return (context, actor) => {
		const player = context.mode.scene.player.render.position;
		const at = actor.render.position;
		playSound(name, f32(at.x - player.x), 0, f32(at.z - player.z));
	};
}

/** a sound at the actor mirrored through the player (the 4th jobs' cases subtract the other way round) */
function soundMirrored(name) {
	return (context, actor) => {
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const at = actor.render.position;
		playSound(name, f32(player.x - at.x), 0, f32(player.z - at.z));
	};
}

/** the effect launched only on the player's own character */
function playerOnly(effectId) {
	return (context, actor) => {
		if (actor === context.mode.scene.player) {
			launch(actor, effectId);
		}
	};
}

/** g_effectMgr->Spawn on the actor, delayed by delay ms when given */
function spawn(effectId, delay) {
	return (context, actor) => spawnOn(actor.render.accountId, effectId, delay);
}

/** g_effectMgr->Spawn on the actor at its place (given as x, y, z) */
function spawnAt(effectId) {
	return (context, actor) => {
		const at = actor.render.position;
		rt.g_effectMgr.Spawn(actor.render.accountId, effectId, at.x, at.y, at.z, 0, -1, 0, 0);
	};
}

/** g_effectMgr->Spawn on no actor, at the actor's place: it stays there */
function spawnGround(effectId) {
	return (context, actor) => {
		const at = actor.render.position;
		rt.g_effectMgr.Spawn(0, effectId, at.x, at.y, at.z, 0, -1, 0, 0);
	};
}

/** g_effectMgr->Spawn of a missile from the actor's place to the other actor, on the actor */
function shoot(effectId) {
	return (context, actor, other) => {
		const at = actor.render.position;
		rt.g_effectMgr.Spawn(actor.render.accountId, effectId, at.x, at.y, at.z, other.render.accountId, -1, 0, 0);
	};
}

/** a missile from the actor's place to the other actor, on no actor */
function shootFromGround(effectId) {
	return (context, actor, other) => {
		const at = actor.render.position;
		rt.g_effectMgr.Spawn(0, effectId, at.x, at.y, at.z, other.render.accountId, -1, 0, 0);
	};
}

/** the effect launched and sent a place (AM_SETPOS); then the steps, if it was launched */
function launchSetPos(effectId, place, ...whenLaunched) {
	return (context, actor, other) => {
		const effect = launch(actor, effectId);
		if (effect) {
			effect.SendMsg(null, AM_SETPOS, 0, place(actor, other), 0, 0, 0, 0);
			perform(whenLaunched, context, actor, other);
		}
	};
}

/** the effect aimed at where the other actor is now */
function aim(effectId, ...whenLaunched) {
	return launchSetPos(effectId, (actor, other) => vcopy(other.render.position), ...whenLaunched);
}

/** the effect told where its actor is now (the coins of Steal Coin, Full Strip, Disarm) */
function mark(effectId) {
	return launchSetPos(effectId, actor => vcopy(actor.render.position));
}

/** an actor id as AM_SETPOS's y: the effect links to that actor. The client's vector holds it as a float. */
function linkData(aid) {
	return vec3(0, f32(aid), 0);
}

/** the effect linked to its own actor */
function link(effectId) {
	return launchSetPos(effectId, actor => linkData(actor.render.accountId));
}

/** the effect linked to the other actor */
function linkTo(effectId) {
	return launchSetPos(effectId, (actor, other) => linkData(other.render.accountId));
}

/** one list of steps or the other as effects are minimised or not */
function whenMinimised(ifMinimised, otherwise) {
	return (context, actor, other) => perform(minimised() ? ifMinimised : otherwise, context, actor, other);
}

/** LaunchRollingCutterEffect (GameModePackets.cpp): the rolling cutter's count on the actor */
function rollingCutter(context, actor) {
	rt.LaunchRollingCutterEffect(actor);
}

/** g_effectMgr->Spawn on the target's id from the packet, whether it is in sight or not */
function spawnOnTargetId(effectId, delay) {
	return context => spawnOn(context.targetAid, effectId, delay);
}

/** CWorld::GetSkillByAID: the skill unit (a trap) of the packet's target id */
function skillUnit(context) {
	return context.mode.scene.GetSkillByAID(context.targetAid);
}

/** AM_MAKE_NUMBER: a heal's number over the actor */
function healNumber(actor, value, color) {
	actor.SendMsg(null, AM_MAKE_NUMBER, value, color, MET_NUMBER_HEAL, 0, 0, 0);
}

// ---------------------------------------------------------------- the written-out cases

/** CGameMode::LaunchTargetEffect: an effect flying from the caster to the target, false if none could start */
function LaunchTargetEffect(effectId, source, target, argument) {
	if (!source || !target) {
		return false;
	}
	if (rt.g_effectMgr.HasAllocator(effectId)) {
		// an effect class of its own: a missile from the caster's place (its position itself) to the target
		const effect = rt.g_effectMgr.Spawn(
			source.render.accountId,
			effectId,
			source.render.position,
			target.render.accountId,
			-1,
			0,
			0
		);
		if (!effect) {
			return false;
		}
		if (argument !== -1) {
			effect.effectArgument = argument;
		}
		if (effectId === EF.EF_THROWITEM4) {
			rt.g_effectMgr.Spawn(
				source.render.accountId,
				EF.EF_THROWITEM4_1,
				source.render.position,
				target.render.accountId,
				-1,
				0,
				0
			);
		}
		return true;
	}
	// a .str effect on the caster, sent where the target is (and the argument as its count)
	const effect = launch(source, effectId);
	if (!effect) {
		return false;
	}
	effect.SendMsg(null, AM_SETPOS, 0, vcopy(target.render.position), 0, 0, 0, 0);
	if (argument !== -1) {
		effect.SendMsg(null, AM_SETCOUNT, 0, argument, 0, 0, 0, 0);
	}
	return true;
}

/** the tetra vortex scatter's distance on each axis: rand() % 35, at least 10 */
export function RandomScatterOffset() {
	const offset = rt.rand() % 35;
	return offset < 10 ? 10 : offset;
}

/** the corners Tetra Vortex scatters its four sub-effects to, in turn (the signs of x and z) */
const TETRA_CORNERS = [
	[1, 1],
	[1, -1],
	[-1, -1],
	[-1, 1]
];
/** Tetra Vortex's scatter starts a cell (g_fireflyModeFive, 5) toward -z of the target */
const TETRA_SCATTER_SHIFT = 5;

/**
 * Tetra Vortex: three sounds from the caster to the target, a ground and an explosion on the target (minimised: two
 * others), four sub-effects scattered around it
 */
function tetraVortex(minimisedIds, ids, scatterId) {
	return ({ source, target }) => {
		if (target === null) {
			return;
		}
		if (source !== null) {
			const x = f32(target.render.position.x - source.render.position.x);
			const z = f32(target.render.position.z - source.render.position.z);
			playSound('effect\\wizard_meteo.wav', x, 0, z);
			playSound('effect\\hunter_blastmine.wav', x, 0, z);
			playSound('effect\\wl_tetravortex.wav', x, 0, z);
		}
		for (const effectId of minimised() ? minimisedIds : ids) {
			spawnOn(target.render.accountId, effectId);
		}
		for (const [signX, signZ] of TETRA_CORNERS) {
			const position = vcopy(target.render.position);
			position.z = f32(position.z - TETRA_SCATTER_SHIFT);
			position.x = f32(position.x + signX * RandomScatterOffset());
			position.z = f32(position.z + signZ * RandomScatterOffset());
			rt.g_effectMgr.Spawn(0, scatterId, position, 0, -1, 0, 0);
		}
	};
}

/** Jack Frost: ten frost divers from the caster to random points of a circle of 80 around it, one per 36 degrees */
function jackFrost({ source, target }) {
	if (source === null || target === null) {
		return;
	}
	for (let count = 0; count < 10; ++count) {
		const effect = launch(source, EF.EF_FROSTDIVER3);
		if (effect) {
			const position = vcopy(source.render.position);
			// the client's short: 0..359
			const degree = (rt.rand() % 36) + count * 36;
			position.x = f32(position.x + f32(rt.g_cosTable[degree] * 80));
			position.z = f32(position.z + f32(rt.g_sinTable[degree] * 80));
			effect.SendMsg(null, AM_SETPOS, 0, position, 0, 0, 0, 0);
		}
	}
	playSound('jack_frost.wav');
}

/** Wind Cutter: the cut, and its bottom turned one of two ways by the caster's facing on screen */
function windCutter({ source }) {
	if (source === null) {
		return;
	}
	let angle = f32(rt.g_modeMgr.GetGameMode().CameraDesiredYaw() + source.render.angle);
	if (angle >= 360) {
		angle = f32(angle - 360);
	}
	const quarterOneOrThree = (angle > 0 && angle < 90) || (angle >= 180 && angle < 270);
	const bottom = quarterOneOrThree ? EF.EF_NEW_WINDCUTTER_BOTTOM_05 : EF.EF_NEW_WINDCUTTER_BOTTOM_01;
	spawnOn(source.render.accountId, EF.EF_NEW_WINDCUTTER);
	spawnOn(source.render.accountId, bottom);
}

/** Tae Kwon's Sprint: its stop effect while it runs, else the run, once */
function sprint({ source }) {
	if (source === null) {
		return;
	}
	if (source.HasId(EF.EF_STOPRUN)) {
		launch(source, EF.EF_STOPEFFECT);
	} else if (!source.HasId(EF.EF_RUN)) {
		launch(source, EF.EF_RUN);
	}
}

/** Seven Wind: the storm kick renewed, and the element's body (EF_BEGINASURA1 on, by the effect level) renewed */
function sevenWind({ source, effectLevel }) {
	if (source === null) {
		return;
	}
	playSound('effect\\T_\xb9\xd9\xb6\xf7\xb9\xe6\xc3\xe2.wav'); // T_바람방출.wav
	clearEffect(EF.EF_STORMKICK3)(null, source);
	launch(source, EF.EF_STORMKICK3);
	const body = EF.EF_BEGINASURA1 - 1 + effectLevel;
	clearEffect(body)(null, source);
	launch(source, body);
}

/** Tae Kwon's High Jump: the landing renewed (one before taken off), the jump's bodies all ended */
function highJump({ source }) {
	if (source === null) {
		return;
	}
	if (source.HasId(EF.EF_LANDBODY)) {
		source.SendMsg(null, AM_DELETE_EFFECT, EF.EF_LANDBODY, 0, 0, 0, 0, 0);
	}
	launch(source, EF.EF_LANDBODY);
	clearEffect(EF.EF_JUMPBODY)(null, source);
}

/** Heal and its kin: a heal effect by the amount (the packet's level), and the green number */
function heal({ target, level }) {
	if (target === null) {
		return;
	}
	let effectId = EF.EF_EXIT;
	if (level >= 4000) {
		effectId = EF.EF_HEAL4;
	} else if (level >= 2000) {
		effectId = EF.EF_HEAL2;
	} else if (level >= 200) {
		effectId = EF.EF_HEAL;
	}
	launch(target, effectId);
	healNumber(target, level, HP_NUMBER_COLOR);
}

/** Harmonize: a link particle on each, both sent one vector whose y is the target's id, then the caster's */
function harmonize({ source, target }) {
	if (target === null || source === null) {
		return;
	}
	const data = vec3(0, 0, 0);
	data.y = f32(target.render.accountId);
	const targetLink = launch(target, EF.EF_LINKPARTICLE);
	if (targetLink) {
		targetLink.SendMsg(null, AM_SETPOS, 0, data, 0, 0, 0, 0);
	}
	data.y = f32(source.render.accountId);
	const sourceLink = launch(source, EF.EF_LINKPARTICLE);
	if (sourceLink) {
		sourceLink.SendMsg(null, AM_SETPOS, 0, data, 0, 0, 0, 0);
	}
	playSound('effect\\\xc7\xcf\xb8\xf0\xb3\xaa\xc0\xcc\xc1\xee.wav'); // 하모나이즈.wav
}

/** Shadow Form: the caster's casting, and a line from the caster to the target's id when both ids are set */
function shadowForm({ source, sourceAid, targetAid }) {
	if (source !== null) {
		playSound('effect\\shadowform.wav');
		launch(source, EF.EF_DARKCASTING2);
	}
	// the client's float vector of the two ids
	const ids = vec3(f32(sourceAid), f32(targetAid), 0);
	if (ids.y !== 0 && ids.x !== 0 && source !== null) {
		const effect = launch(source, EF.EF_LINELINK4);
		if (effect) {
			effect.SendMsg(null, AM_SETPOS, 0, ids, 0, 0, 0, 0);
		}
	}
}

/** Earth Drive: the drive and its bottom left on the ground at the caster, smaller at the low effect levels */
function earthDrive({ source, effectLevel }) {
	if (source === null) {
		return;
	}
	const position = vcopy(source.render.position);
	let scale = 1;
	if (effectLevel === 1 || effectLevel === 2) {
		scale = 0.5;
	} else if (effectLevel === 3 || effectLevel === 4) {
		scale = f32(0.7);
	} else if (effectLevel === 5) {
		scale = f32(0.9);
	}
	const at = source.render.position;
	let effect = rt.g_effectMgr.Spawn(0, EF.EF_NEW_EARTHDRIVE, at.x, at.y, at.z, 0, -1, 0, 0);
	if (effect) {
		effect.SetScale(scale);
	}
	effect = rt.g_effectMgr.Spawn(0, EF.EF_NEW_EARTHDRIVE_BOTTOM, position, 0, -1, 0, 0);
	if (effect) {
		effect.SetScale(scale);
	}
}

/** Sacrament: a sound from the target to the caster, the sacrament on the target (its frame: the effect level) */
function sacrament({ source, target, effectLevel }) {
	if (target === null) {
		return;
	}
	const at = target.render.position;
	if (source !== null) {
		const from = source.render.position;
		playSound('effect\\priest_suffragium.wav', f32(from.x - at.x), 0, f32(from.z - at.z));
	}
	const effectId = minimised() ? EF.EF_MINEFFECT_SECRAMENT : EF.EF_NEW_SECRAMENT;
	const aid = target.render.accountId;
	rt.g_effectMgr.Spawn(aid, effectId, at.x, at.y, at.z, aid, effectLevel, 0, 0);
}

/** Escape: the caster's escape effect, given (AM_SETCOUNT) where the caster stood */
function escape({ source }) {
	if (source === null || source.HasId(EF.EF_ESCAPE)) {
		return;
	}
	const position = vcopy(source.render.position);
	const effect = launch(source, EF.EF_ESCAPE);
	if (effect) {
		// the client passes the place's address in the two last values (its high half 0)
		effect.SendMsg(null, AM_SETCOUNT, 0, SETCOUNT_EFFECT_COLOR, EF.EF_SC_ESCAPE, 0, position, 0);
	}
}

/** Frigg's Song: nine songs on a 3 x 3 grid around the caster, (level + 2) cells apart, rows from +z */
function friggSong({ mode, source, level }) {
	if (source === null || !rt.g_effectMgr.HasAllocator(EF.EF_WM_FRIGG_SONG)) {
		return;
	}
	const spacing = f32(mode.scene.terrain.cellSize * (level + 2));
	for (let row = 1; row >= -1; --row) {
		for (let column = -1; column <= 1; ++column) {
			const position = vcopy(source.render.position);
			position.z = f32(position.z + f32(row * spacing));
			position.x = f32(position.x + f32(column * spacing));
			rt.g_effectMgr.Spawn(0, EF.EF_WM_FRIGG_SONG, position, 0, -1, 0, 0);
		}
	}
}

/** Axe Stomp: the stomp and its bottom, scaled by the level, and the stroke of the caster's animation */
function axeStomp({ source, level }) {
	let scale = 1;
	if (level === 1 || level === 2) {
		scale = f32(0.7);
	} else if (level === 5) {
		scale = f32(1.2);
	}
	if (source === null) {
		return;
	}
	const aid = source.render.accountId;
	let effect = spawnOn(aid, EF.EF_NEW_AXE_STOMP_BOTTOM);
	if (effect) {
		effect.SetScale(scale);
	}
	effect = spawnOn(aid, EF.EF_NEW_AXE_STOMP);
	if (effect) {
		effect.SetScale(scale);
	}
	const stroke = source.render.previousAnimation - source.render.animation + EF.EF_NEW_AXE_STOMP_12;
	rt.g_effectMgr.Spawn(aid, stroke, 0, 0, 0, 0, -1, 0, 0);
}

/** Reparatio: the cast and the heal on the caster (with its sound), the heal on the target */
function reparatio({ source, target }) {
	if (source !== null) {
		const aid = source.render.accountId;
		if (!minimised()) {
			spawnOn(aid, EF.EF_NEW_REPARATIO_CAST);
		}
		spawnOn(aid, EF.EF_NEW_REPARATIO_CAST_BOTTOM);
		spawnOn(aid, EF.EF_NEW_REPARATIO, 500);
		const bottom = spawnOn(aid, EF.EF_NEW_REPARATIO_BOTTOM, 500);
		if (bottom) {
			bottom.AddEvent(0, 'effect\\CD_REPARATIO1.wav', 31, 0);
		}
	}
	if (target !== null) {
		const effect = spawnOn(target.render.accountId, EF.EF_NEW_REPARATIO_TARGET, 800);
		if (effect) {
			effect.AddEvent(0, 'effect\\CD_REPARATIO2.wav', 50, 0);
		}
	}
}

/** Dilectio Heal: the heal on the caster; on another target its effects (once each), on the caster its sound */
function dilectioHeal({ source, target }) {
	if (source === null) {
		return;
	}
	const effect = spawnOn(source.render.accountId, EF.EF_NEW_DILECTIO_HEAL, 400);
	if (target === null) {
		return;
	}
	const aid = target.render.accountId;
	if (source.render.accountId !== aid) {
		for (const effectId of [EF.EF_NEW_DILECTIO_HEAL_TARGET, EF.EF_NEW_DILECTIO_HEAL_TARGET_BOTTOM]) {
			if (!rt.g_effectMgr.Find(aid, effectId)) {
				spawnOn(aid, effectId);
			}
		}
	} else if (effect) {
		effect.AddEvent(0, 'effect\\CD_DILECTIO_HEAL.wav', 25, 0);
	}
}

/** the ABR summons' support: an effect on the target, and the summon's aura on the caster unless it has it */
function abrSupport(effectId, aura) {
	return ({ source, target }) => {
		if (target === null) {
			return;
		}
		launch(target, effectId);
		if (source !== null && !rt.g_effectMgr.Find(source.render.accountId, aura)) {
			spawnOn(source.render.accountId, aura);
		}
	};
}

/**
 * the elementals' protections: the effect on the target and on its summoner (CGameActor::emblemVersion holds a
 * summoned elemental's master), with the summoner's sound. The client reads the target's summoner without checking
 * the target: it fails (throws) when the target is out of sight.
 */
function summonerShield(effectId, soundName) {
	return ({ mode, target }) => {
		if (target !== null) {
			spawnOn(target.render.accountId, effectId);
		}
		const summoner = mode.scene.GetGameActorByAidIncludeMe(target.emblemVersion);
		if (summoner) {
			spawnOn(summoner.render.accountId, effectId);
			soundMirrored(soundName)(null, summoner);
		}
	};
}

/** Lunatic Carrot Beat: the meteors over the target's place, their frame the packet's level */
function carrotBeat(effectId) {
	return ({ target, level }) => {
		if (target !== null) {
			const at = target.render.position;
			rt.g_effectMgr.Spawn(0, effectId, at.x, at.y, at.z, 0, level, 0, 0);
		}
	};
}

/** Wink Charm's emotion over the actor (AM_CASH_EMOTION) */
function winkEmotion(context, actor) {
	const emotion = rt.g_cashEmotionMgr.GetSpecialEmotion(WINK_EMOTION);
	actor.SendMsg(null, AM_CASH_EMOTION, 0, emotion, 0, 0, 0, 0);
}

/** the cases the switch has but that draw nothing */
const NO_EFFECT = [
	SK.MG_SAFETYWALL,
	SK.MG_FROSTDIVER,
	SK.MG_FIREWALL,
	SK.AL_RUWACH,
	SK.MO_BODYRELOCATION,
	SK.DE_INSTANT,
	SK.WL_SUMMONFB,
	SK.WL_SUMMONBL,
	SK.WL_SUMMONWB,
	SK.WL_SUMMONSTONE,
	SK.SC_FEINTBOMB
];

/**
 * The switch's cases: [skill or skills, ...blocks]. The blocks run in turn; a bare string is a sound played without
 * an actor.
 */
const CASES = [
	[SK.PR_GLORIA, onSource(EF.EF_GLORIA)],
	[SK.BS_WEAPONPERFECT, onTarget(EF.EF_PERFECTION)],
	[SK.BS_MAXIMIZE, onSource(EF.EF_MAXPOWER)],
	[[SK.AS_ENCHANTPOISON, SK.AS_SPLASHER], onTarget(EF.EF_ENCHANTPOISON)],
	[SK.AS_POISONREACT, onTarget(EF.EF_POISONREACT)],
	[[SK.KN_TWOHANDQUICKEN, SK.KN_ONEHAND], onSource(deleteEffect(EF.EF_TWOHANDQUICKEN), EF.EF_TWOHANDQUICKEN)],
	[SK.PR_IMPOSITIO, onTarget(EF.EF_IMPOSITIO)],
	[SK.PR_SUFFRAGIUM, onTarget(EF.EF_SUFFRAGIUM)],
	[SK.PR_ASPERSIO, onTarget(EF.EF_ASPERSIO)],
	[SK.AL_CURE, onTarget(EF.EF_CURE)],
	[SK.PR_STRECOVERY, onTarget(EF.EF_RECOVERY)],
	[[SK.PR_LEXAETERNA, SK.NPC_LEX_AETERNA, SK.AB_VITUPERATUM], onTarget(EF.EF_LEXAETERNA)],
	[SK.WZ_SIGHTRASHER, onSource(EF.EF_SIGHTRASHER)],
	[SK.WZ_FROSTNOVA, onTarget(EF.EF_FROSTDIVER2)],
	[SK.TF_DETOXIFY, onTarget(EF.EF_DETOXICATION)],
	[SK.TF_STEAL, onTarget(EF.EF_STEAL)],
	[SK.AL_DECAGI, onTarget(EF.EF_DECAGILITY)],
	[SK.AL_HOLYWATER, onSource(EF.EF_AQUA)],
	[SK.AL_CRUCIS, onSource(EF.EF_SIGNUM)],
	[SK.AL_ANGELUS, onSource(EF.EF_ANGELUS)],
	[SK.SM_ENDURE, onSource(EF.EF_ENDURE)],
	[SK.SM_PROVOKE, onTarget(EF.EF_PROVOKE)],
	[SK.AC_CONCENTRATION, onSource(EF.EF_CONCENTRATION)],
	[SK.MG_ENERGYCOAT, onSource(EF.EF_ENERGYCOAT)],
	[SK.NPC_CHANGEWATER, onSource(EF.EF_CHANGECOLD)],
	[SK.NPC_CHANGEGROUND, onSource(EF.EF_CHANGEEARTH)],
	[SK.NPC_CHANGEFIRE, onSource(EF.EF_CHANGEFIRE)],
	[SK.NPC_CHANGEWIND, onSource(EF.EF_CHANGEWIND)],
	[SK.NPC_CHANGEPOISON, onSource(EF.EF_CHANGEPOISON)],
	[SK.NPC_CHANGEHOLY, onSource(EF.EF_CHAINGEHOLY)],
	[SK.NPC_CHANGEDARKNESS, onSource(EF.EF_CHANGEDARK)],
	[SK.NPC_CHANGETELEKINESIS, onSource(EF.EF_CHANGEFLAME)],
	[SK.NPC_SUMMONSLAVE, onSource(EF.EF_SUMMONSLAVE)],
	[SK.NPC_KEEPING, onSource(EF.EF_KEEPING)],
	[SK.NPC_DEFENDER, onSource(EF.EF_DEFFENDER)],
	[SK.CR_REFLECTSHIELD, onSource(EF.EF_REFLECTSHIELD)],
	[SK.MC_LOUD, onSource(EF.EF_LOUD)],
	[SK.RG_RAID, onSource(EF.EF_TEIHIT3)],
	[SK.RG_STRIPSHIELD, onTarget(EF.EF_STRIPSHIELD)],
	[SK.RG_STRIPARMOR, onTarget(EF.EF_STRIPARMOR)],
	[SK.RG_STRIPHELM, onTarget(EF.EF_STRIPHELM)],
	[[SK.AM_CP_WEAPON, SK.AM_CP_SHIELD, SK.AM_CP_ARMOR, SK.AM_CP_HELM], onTarget(EF.EF_CHEMICALPROTECTION)],
	[SK.CR_DEVOTION, onSource(EF.EF_DEVOTION)],
	[SK.SA_SPELLBREAKER, onTarget(EF.EF_SPELLBREAKER)],
	[[SK.SA_DISPELL, SK.NPC_WIDEDISPEL], onTarget(EF.EF_DISPELL)],
	[SK.SA_MAGICROD, onSource(EF.EF_MAGICROD)],
	[SK.CR_PROVIDENCE, onTarget(EF.EF_PROVIDENCE)],
	[SK.CR_SPEARQUICKEN, onSource(deleteEffect(EF.EF_SPEARQUICKEN), EF.EF_SPEARQUICKEN)],
	[SK.MO_ABSORBSPIRITS, onSource(EF.EF_ABSORBSPIRITS)],
	[SK.MO_BLADESTOP, onSource(frames(0x60, 3, 3, 0x60, 3, 1, 3000, 0))],
	[
		SK.MO_EXPLOSIONSPIRITS,
		onSource(
			QUAKE,
			'effect\\mon_\xc6\xf8\xb1\xe2.wav',
			deleteEffect(EF.EF_GUMGANG),
			EF.EF_GUMGANG,
			EF.EF_GUMGANG2,
			interval(30),
			frames(0x60, 1, 2, 0x60, 2, 1, 1000, 0)
		)
	], // mon_폭기.wav
	[
		SK.MO_STEELBODY,
		onSource(
			'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav',
			QUAKE,
			EF.EF_GUMGANG2,
			frames(0x60, 0, 0, 0x60, 0, 1, 20, 0)
		)
	], // mon_맹룡과강.wav
	[[SK.BS_ADRENALINE, SK.BS_ADRENALINE2], onSource(EF.EF_HASTEUP)],
	[[SK.BS_OVERTHRUST, SK.WS_OVERTHRUSTMAX], onSource(deleteEffect(EF.EF_OVERTHRUST), EF.EF_OVERTHRUST)],
	[SK.NPC_STOP, onTarget(EF.EF_NPC_STOP)],
	[SK.WE_BABY, onTarget(EF.EF_BABY)],
	[
		SK.LK_AURABLADE,
		onSource(
			deleteEffect(EF.EF_AURABLADE),
			EF.EF_AURABLADE,
			deleteEffect(EF.EF_AURABLADE2),
			EF.EF_AURABLADE2,
			frames(0x20, 0, 5, 0x20, 5, 1, 1000, 0),
			'effect\\\xbf\xc0\xb6\xf3 \xba\xed\xb7\xb9\xc0\xcc\xb5\xe5.wav'
		)
	], // 오라 블레이드.wav
	[SK.LK_CONCENTRATION, onSource(deleteEffect(EF.EF_LKCONCENTRATION), EF.EF_LKCONCENTRATION)],
	[SK.ST_PRESERVE, onSource(EF.EF_GUARD2)],
	[SK.NPC_POWERUP, onSource('effect\\mon_\xc6\xf8\xb1\xe2.wav', EF.EF_GUMGANGNPC)], // mon_폭기.wav
	[[SK.RG_STRIPWEAPON, SK.NPC_WEAPONBRAKER], onTarget(EF.EF_STRIPWEAPON)],
	[
		SK.BA_ASSASSINCROSS,
		'effect\\\xbc\xae\xbe\xe7\xc0\xc7 \xbe\xee\xbd\xd8\xbd\xc5.wav',
		onSource(EF.EF_BEGINSPELL_N3)
	], // 석양의 어쌔신.wav
	[SK.BA_POEMBRAGI, 'effect\\\xba\xea\xb6\xf3\xb1\xe2\xc0\xc7 \xbd\xc3.wav', onSource(EF.EF_BEGINSPELL_N6)], // 브라기의 시.wav
	[SK.BA_APPLEIDUN, 'effect\\\xc0\xcc\xb5\xd0\xc0\xc7 \xbb\xe7\xb0\xfa.wav', onSource(EF.EF_BEGINSPELL_N4)], // 이둔의 사과.wav
	[SK.DC_HUMMING, 'effect\\\xc8\xef\xbe\xf3\xb0\xc5\xb8\xb2.wav', onSource(EF.EF_BEGINSPELL_N7)], // 흥얼거림.wav
	[
		SK.DC_DONTFORGETME,
		'effect\\\xb3\xaa\xb8\xa6\xc0\xd8\xc1\xf6\xb8\xbb\xbe\xc6\xbf\xe4.wav',
		onSource(EF.EF_BEGINSPELL_N7)
	], // 나를잊지말아요.wav
	[
		SK.DC_SERVICEFORYOU,
		'effect\\\xb4\xe7\xbd\xc5\xc0\xbb \xc0\xa7\xc7\xd1 \xbc\xad\xba\xf1\xbd\xba.wav',
		onSource(EF.EF_BEGINSPELL_N3)
	], // 당신을 위한 서비스.wav
	[SK.BD_LULLABY, 'effect\\\xc0\xda\xc0\xe5\xb0\xa1.wav', onSource(EF.EF_BEGINSPELL_N8)], // 자장가.wav
	[SK.CG_HERMODE, 'effect\\\xc7\xec\xb8\xa3\xb8\xf0\xb5\xe5\xc0\xc7 \xc1\xf6\xc6\xce\xc0\xcc.wav'], // 헤르모드의 지팡이.wav
	[SK.CG_TAROTCARD, onTarget('effect\\priest_slowpoison.wav', EF.EF_CHEMICALBODY)],
	[SK.BD_RICHMANKIM, 'effect\\\xb1\xe8\xbc\xad\xb9\xe6\xb5\xb7.wav', onSource(EF.EF_BEGINSPELL_N5)], // 김서방돈.wav
	[SK.BD_ETERNALCHAOS, 'effect\\\xbf\xb5\xbf\xf8\xc0\xc7 \xc8\xa5\xb5\xb7.wav', onSource(EF.EF_BEGINSPELL_N7)], // 영원의 혼돈.wav
	[SK.BD_DRUMBATTLEFIELD, 'effect\\\xc0\xfc\xc0\xe5\xc0\xc7.wav', onSource(EF.EF_BEGINSPELL_N5)], // 전장의.wav
	[
		SK.BD_RINGNIBELUNGEN,
		'effect\\\xb4\xcf\xba\xa7\xb7\xee\xb0\xd5\xc0\xc7 \xb9\xdd\xc1\xf6.wav',
		onSource(EF.EF_BEGINSPELL_N5)
	], // 니벨룽겐의 반지.wav
	[SK.BD_ROKISWEIL, 'effect\\\xb7\xce\xc5\xb0.wav', onSource(EF.EF_BEGINSPELL_N8)], // 로키.wav
	[SK.BD_INTOABYSS, 'effect\\\xbd\xc9\xbf\xac\xbc\xd3\xc0\xb8\xb7\xce.wav', onSource(EF.EF_BEGINSPELL_N5)], // 심연속으로.wav
	[SK.BD_SIEGFRIED, 'effect\\\xba\xd2\xbb\xe7\xbd\xc5.wav', onSource(EF.EF_BEGINSPELL_N5)], // 불사신.wav
	[SK.BA_WHISTLE, onSource(EF.EF_BEGINSPELL_N7)],
	[SK.DC_FORTUNEKISS, 'effect\\\xc7\xe0\xbf\xee\xc0\xc7.wav', onSource(EF.EF_BEGINSPELL_N3)], // 행운의.wav
	[[SK.NPC_AGIUP, SK.GS_INCREASING], onSource(EF.EF_AGIUP)],
	[
		SK.HW_MAGICPOWER,
		onTarget(
			deleteEffect(EF.EF_LIGHTBLADE),
			EF.EF_LIGHTBLADE,
			'effect\\\xb8\xb6\xb9\xfd\xb7\xc2 \xc1\xf5\xc6\xf8.wav'
		)
	], // 마법력 증폭.wav
	[SK.PF_HPCONVERSION, onSource(EF.EF_ENERGYDRAIN3)],
	[SK.PF_SOULBURN, onTarget(EF.EF_SOULBURN, EF.EF_MAGICCRASHER)],
	[SK.ASC_EDP, onSource(EF.EF_EDP)],
	[SK.SN_SIGHT, onSource(EF.EF_TRUESIGHT)],
	[SK.SN_WINDWALK, onSource(EF.EF_PORTAL4)],
	[SK.WS_MELTDOWN, onSource(EF.EF_MELTDOWN)],
	[SK.WS_CARTBOOST, onSource('effect\\EF_IncAgility.wav', EF.EF_CARTBOOST)],
	[SK.ST_CHASEWALK, onSource(message(AM_MAKE_SMOKE_FFECT))],
	[SK.ST_REJECTSWORD, onSource(EF.EF_REJECTSWORD)],
	[SK.PF_MINDBREAKER, onTarget(EF.EF_MAGICCRASHER2)],
	[[SK.PF_MEMORIZE, SK.HLIF_CHANGE], onSource(EF.EF_MEMORIZE)],
	[SK.ASC_METEORASSAULT, onSource(EF.EF_SOULBREAKER2)],
	[SK.TK_STORMKICK, onSource(EF.EF_STORMKICK)],
	[SK.TK_DODGE, soundOffset('effect\\T_\xb3\xab\xb9\xfd.wav', -150)], // T_낙법.wav
	[
		[SK.SG_SUN_WARM, SK.SG_MOON_WARM, SK.SG_STAR_WARM],
		onBoth(
			SOURCE,
			deleteEffect(EF.EF_DOUBLEGUMGANG),
			EF.EF_DOUBLEGUMGANG,
			deleteEffect(EF.EF_REDLIGHTBODY),
			EF.EF_REDLIGHTBODY,
			EF.EF_HATED2
		)
	],
	[
		[SK.SG_SUN_COMFORT, SK.SG_MOON_COMFORT, SK.SG_STAR_COMFORT],
		onSource(deleteEffect(EF.EF_FLOWERCAST), EF.EF_FLOWERCAST, EF.EF_HATED)
	],
	[SK.SG_HATE, onTarget('effect\\T_\xb5\xee\xb7\xcf.wav', deleteEffect(EF.EF_HATED), EF.EF_HATED)], // T_등록.wav
	[SK.SG_FUSION, onSource('effect\\T_\xba\xaf\xbd\xc5.wav', QUAKE)], // T_변신.wav
	[SK.SL_KAIZEL, onTarget('effect\\priest_resurrection.wav', EF.EF_HATED, EF.EF_KAIZEL)],
	[SK.SL_KAAHI, onTarget('effect\\T_\xba\xb8\xc1\xb6\xb8\xb6\xb9\xfd.wav', EF.EF_HATED)], // T_보조마법.wav
	[SK.SL_KAUPE, onTarget('effect\\T_\xc4\xa1\xc0\xd7.wav', EF.EF_BLUEBODY)], // T_치잉.wav
	[
		SK.SL_KAITE,
		onTarget(
			'effect\\T_\xb8\xb6\xb9\xfd\xb9\xdd\xbb\xe7.wav',
			deleteEffect(EF.EF_REFLECTBODY),
			EF.EF_REFLECTBODY,
			EF.EF_BLUEBODY
		)
	], // T_마법반사.wav
	[
		SK.SL_SWOO,
		onTarget(
			soundOffset('effect\\T_\xbd\xb4\xbf\xf4.wav', -50),
			deleteEffect(EF.EF_BABYBODY),
			EF.EF_BABYBODY,
			EF.EF_M07
		)
	], // T_슈웃.wav
	[
		SK.SL_SKE,
		onTarget(
			'effect\\T_\xb0\xf8\xb0\xdd\xb7\xc2.wav',
			deleteEffect(EF.EF_ASURABODY_MONSTER),
			EF.EF_ASURABODY_MONSTER
		)
	], // T_공격력.wav
	[
		SK.SL_SKA,
		onTarget(
			'effect\\T_\xb9\xe6\xbe\xee\xc7\xfc.wav',
			QUAKE,
			deleteEffect(EF.EF_STEELBODY),
			deleteEffect(EF.EF_SU_STOOP),
			EF.EF_STEELBODY,
			EF.EF_SU_STOOP,
			EF.EF_GUMGANG2
		)
	], // T_방어형.wav
	[SK.CR_FULLPROTECTION, onTarget(EF.EF_CHEMICALPROTECTION, EF.EF_CHEMICALBODY)],
	[SK.PF_DOUBLECASTING, onTarget(EF.EF_DOUBLECASTBODY, 'effect\\\xb8\xb6\xb9\xfd\xb7\xc2 \xc1\xf5\xc6\xf8.wav')], // 마법력 증폭.wav
	[SK.CG_LONGINGFREEDOM, 'effect\\ac_concentration.wav', onSource(EF.EF_BEGINSPELL_N6)],
	[SK.TK_MISSION, soundOffset('effect\\T_\xc7\xc7\xb8\xb5.wav', -100)], // T_피링.wav
	[SK.GS_GLITTERING, 'effect\\\xc7\xc3\xb8\xb3.wav'], // 플립.wav
	[SK.GS_MADNESSCANCEL, onSource(EF.EF_MADNESS_BLUE)],
	[[SK.GS_ADJUSTMENT, SK.GS_GATLINGFEVER], onSource(EF.EF_MADNESS_RED)],
	[SK.GS_CRACKER, 'effect\\\xc5\xa9\xb7\xa1\xc4\xbf.wav'], // 크래커.wav
	[SK.GS_DESPERADO, onSource(EF.EF_DESPERADO)],
	[SK.NJ_TATAMIGAESHI, 'effect\\\xb4\xd9\xb4\xd9\xb9\xcc\xb5\xda\xc1\xfd\xb1\xe2.wav'], // 다다미뒤집기.wav
	[SK.NJ_BAKUENRYU, onTarget(EF.EF_BAKU)],
	[SK.NJ_HYOUSYOURAKU, onSource(EF.EF_HYOUSYOURAKU)],
	[SK.NJ_RAIGEKISAI, onSource(EF.EF_THUNDERSTORM2)],
	[SK.MB_M_TELEPORT, onSource(message(AM_MAKE_SMOKE_FFECT)), onTarget(message(AM_MAKE_SMOKE_FFECT), EF.EF_ENTRY2)],
	[[SK.NV_FIRSTAID, SK.RK_VITALITYACTIVATION], onSource(EF.EF_FIRSTAID)],
	[[SK.SA_FLAMELAUNCHER, SK.SA_ELEMENTFIRE], onTarget(EF.EF_FLAMELAUNCHER)],
	[[SK.SA_FROSTWEAPON, SK.SA_ELEMENTWATER], onTarget(EF.EF_FROSTWEAPON)],
	[[SK.SA_LIGHTNINGLOADER, SK.SA_ELEMENTWIND], onTarget(EF.EF_LIGHTNINGLOADER)],
	[[SK.SA_SEISMICWEAPON, SK.SA_ELEMENTGROUND], onTarget(EF.EF_SEISMICWEAPON)],
	[[SK.BA_DISSONANCE, SK.DC_UGLYDANCE], onSource(EF.EF_BEGINSPELL_N6)],
	[[SK.HP_ASSUMPTIO, SK.CASH_ASSUMPTIO], onTarget(EF.EF_ASSUMPTIO, EF.EF_ASSUMPTIO2)],
	[SK.DE_BERSERKAIZER, onSource(EF.EF_POTION_BERSERK)],
	[SK.ALL_CATCRY, onSource('effect\\2008cat.wav')],
	[SK.ALL_PARTYFLEE, onTarget(EF.EF_FLOWERLEAF)],
	[SK.ALL_ANGEL_PROTECT, onTarget(EF.EF_BENEDICTIO)],
	[SK.ALL_DREAM_SUMMERNIGHT, onSource('dream_device_edq.wav')],
	[SK.ALL_WEWISH, onSource('effect\\wewish.wav', EF.EF_WEWISH)],
	[[SK.NPC_MAXPAIN, SK.NPC_MAXPAIN_ATK], onSource(EF.EF_MAXPAIN)],
	[SK.NPC_DEATHSUMMON, onSource(EF.EF_DEATHSUMMON)],
	[SK.NPC_HELLBURNING, onSource(EF.EF_FIREWALL)],
	[SK.NPC_WIDEWEB, onSource(EF.EF_NPC_WIDEWEB)],
	[SK.NPC_SR_CURSEDCIRCLE, onSource(EF.EF_GUMGANG5, 'effect\\SR_CURSEDCIRCLE.wav')],
	[
		SK.NPC_MANDRAGORA,
		onSource(
			EF.EF_GUMGANG5,
			QUAKE,
			'effect\\G\xc7\xcf\xbf\xef\xb8\xb5\xbf\xc0\xba\xea\xb8\xb8\xb5\xe5\xb6\xf3\xb0\xed\xb6\xf3.wav'
		)
	], // G하울링오브만드라고라.wav
	[[SK.NPC_VENOMIMPRESS, SK.GC_VENOMIMPRESS], onTarget(EF.EF_PURPLEBODY, 'effect\\\xbc\xf6\xb5\xd0.wav')], // 수둔.wav
	[SK.NPC_IGNITIONBREAK, 'effect\\wl_jackfrost.wav', unchecked(SOURCE, EF.EF_IGN_STR)],
	[[SK.NPC_HALLUCINATIONWALK, SK.GC_HALLUCINATIONWALK], onSource('effect\\HALLUCINATIONWALK.wav')],
	[[SK.NPC_LEASH, SK.NPC_WIDELEASH], onTarget(spawnAt(EF.EF_HEAL_PURPLE)), onSource(spawnAt(EF.EF_HEAL_PURPLE))],
	[SK.NPC_RELIEVE_ON, onTarget(EF.EF_GUARD5)],
	[SK.All_EVENT_20TH_ANNIVERSARY, onSource(spawn(EF.EF_20TH_FIREWORK))],
	[SK.CR_SHRINK, onSource(EF.EF_SHRINK)],
	[SK.RG_CLOSECONFINE, onTarget(EF.EF_QUAKEBODY4)],
	[SK.BS_GREED, onSource('effect\\ef_entry.wav')],
	[SK.RK_ENCHANTBLADE, onSource(EF.EF_POTION_BERSERK2, 'effect\\\xb4\xd1\xc0\xda_\xb4\xf8\xc1\xf6\xb1\xe2.wav')], // 닌자_던지기.wav
	[SK.GC_ANTIDOTE, onTarget(EF.EF_DETOXICATION, EF.EF_PURPLEBODY)],
	[SK.GC_POISONINGWEAPON, onSource(EF.EF_POISONWAV)],
	[SK.GC_WEAPONBLOCKING, onSource(EF.EF_PURPLEBODY, 'effect\\t_\xb3\xab\xb9\xfd.wav')], // t_낙법.wav
	[[SK.AL_INCAGI, SK.CASH_INCAGI, SK.AB_CANTO, SK.MER_INCAGI], onTarget(EF.EF_INCAGILITY)],
	[[SK.AL_BLESSING, SK.CASH_BLESSING, SK.AB_CLEMENTIA, SK.MER_BLESSING], onTarget(EF.EF_BLESSING)],
	[[SK.PR_LEXDIVINA, SK.AB_SILENTIUM], onTarget(EF.EF_LEXDIVINA)],
	[
		[SK.NPC_MILLENNIUMSHIELD, SK.RK_MILLENNIUMSHIELD],
		onSource(EF.EF_BLUECASTING, EF.EF_MILSHIELD_STR, 'effect\\ef_soulstrike.wav')
	],
	[
		[SK.NPC_PHANTOMTHRUST, SK.RK_PHANTOMTHRUST],
		onBoth(SOURCE, EF.EF_GREENBODY, EF.EF_BLUECASTING),
		onBoth(TARGET, EF.EF_GREENBODY, EF.EF_BLUECASTING)
	],
	[SK.RK_DEATHBOUND, onSource(EF.EF_BLUECASTING)],
	[
		SK.RK_IGNITIONBREAK,
		'effect\\wl_jackfrost.wav',
		onSource(spawn(EF.EF_NEW_IGNITIONBREAK), spawn(EF.EF_NEW_IGNITIONBREAK_BOTTOM))
	],
	[SK.RK_DRAGONHOWLING, onSource(QUAKE, EF.EF_DHOWL_STR, 'dragon_h.wav')],
	[SK.RK_REFRESH, onSource(EF.EF_GREENBODY, '_heal_effect.wav')],
	[SK.RK_GIANTGROWTH, onSource(EF.EF_POTION_BERSERK2, 'effect\\\xb4\xd1\xc0\xda_\xb4\xf8\xc1\xf6\xb1\xe2.wav')], // 닌자_던지기.wav
	[[SK.RK_STONEHARDSKIN, SK.RK_FIGHTINGSPIRIT], onSource(EF.EF_POTION_BERSERK2, EF.EF_BLUECASTING)],
	[
		SK.RK_STORMBLAST,
		onSource(EF.EF_MAGNUMBREAK),
		onTarget(QUAKE, 'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav', EF.EF_GUMGANG3, EF.EF_HITLINE)
	], // mon_맹룡과강.wav
	[SK.RK_ABUNDANCE, onSource(EF.EF_GREENBODY, 'effect\\\xc8\xed\xb1\xe2.wav')], // 흡기.wav
	[SK.AB_ANCILLA, onTarget('effect\\AB_ancilla.wav', EF.EF_BLUECASTING)],
	[SK.AB_PRAEFATIO, onTarget(EF.EF_KYRIE)],
	[SK.AB_ORATIO, onSource(EF.EF_DETECT2)],
	[[SK.AB_LAUDAAGNUS, SK.AB_LAUDARAMUS], onTarget(EF.EF_CURE, 'lauagnus.wav')],
	[SK.AB_RENOVATIO, onTarget('effect\\AB_renovatio.wav', EF.EF_FORESTLIGHT5)],
	[SK.AB_CLEARANCE, onTarget(spawn(EF.EF_NEW_CLEARANCE), spawn(EF.EF_NEW_CLEARANCE_BOTTOM))],
	[SK.AB_EXPIATIO, onSource('effect\\\xb9\xd9\xbd\xc7\xb8\xae\xc4\xab.wav')], // 바실리카.wav
	[SK.WL_MARSHOFABYSS, onTarget(EF.EF_SPR_MASH, EF.EF_SPINEDBODY2)],
	[SK.WL_RECOGNIZEDSPELL, onSource('effect\\wl_recognizedspell.wav')],
	[SK.WL_SIENNAEXECRATE, onTarget(EF.EF_STONERING)],
	[SK.WL_STASIS, onSource(EF.EF_STASIS)],
	[SK.RA_FEARBREEZE, onSource(spawn(EF.EF_NEW_FEARBREEZE))],
	[SK.RA_WUGMASTERY, 'wolf_attack.wav'],
	[SK.RA_WUGRIDER, 'wolf_stand.wav'],
	[SK.NC_ACCELERATION, onSource(EF.EF_AGIUP2)],
	[SK.LG_SHIELDSPELL, onSource(EF.EF_GUMGANG5, 'effect\\LG_SHIELDSPELL.wav')],
	[SK.LG_PRESTIGE, onSource(EF.EF_PRIMECHARGE2, 'effect\\LG_PRESTIGE.wav')],
	[SK.LG_INSPIRATION, onSource(EF.EF_PRIMECHARGE4)],
	[SK.SR_WINDMILL, onSource(EF.EF_STORMKICK, EF.EF_GUMGANG5, 'effect\\SR_WINDMILL.wav')],
	[
		SK.SO_SPELLFIST,
		onSource(
			'effect\\S\xbd\xba\xc6\xe7\xc7\xc7\xbd\xba\xc6\xae.wav',
			'effect\\S\xc6\xc4\xc0\xcc\xbe\xee\xbf\xf6\xc5\xa9.wav',
			'effect\\S\xc0\xcf\xb7\xba\xc6\xae\xb8\xaf\xbf\xf6\xc5\xa9.wav'
		)
	], // S스펠피스트.wav, S파이어워크.wav, S일렉트릭워크.wav
	[
		SK.SO_STRIKING,
		onSource('effect\\S\xbd\xba\xc6\xae\xb6\xf3\xc0\xcc\xc5\xb7.wav', EF.EF_GUMGANG5, EF.EF_BLUECASTING)
	], // S스트라이킹.wav
	[SK.SO_EL_ACTION, onSource(EF.EF_GUMGANG6)],
	[SK.GN_WALLOFTHORN, 'effect\\G\xb0\xa1\xbd\xc3\xb3\xaa\xb9\xab\xb5\xa3.wav'], // G가시나무덫.wav
	[
		SK.GN_MANDRAGORA,
		onSource(
			spawn(EF.EF_NEW_MANDRAGORA),
			spawn(EF.EF_NEW_MANDRAGORA_BOTTOM),
			QUAKE,
			'effect\\G\xc7\xcf\xbf\xef\xb8\xb5\xbf\xc0\xba\xea\xb8\xb8\xb5\xe5\xb6\xf3\xb0\xed\xb6\xf3.wav'
		)
	], // G하울링오브만드라고라.wav
	[[SK.GN_CHANGEMATERIAL, SK.GN_MIX_COOKING, SK.GN_MAKEBOMB, SK.GN_S_PHARMACY], onSource(EF.EF_GREENCASTING)],
	[[SK.LG_REFLECTDAMAGE, SK.LG_FORCEOFVANGUARD], onSource(EF.EF_GUMGANG5, 'effect\\LG_REFLECTDAMAGE.wav')],
	[
		SK.SR_GENTLETOUCH_CURE,
		onBoth(SOURCE, EF.EF_GUMGANG5),
		onBoth(TARGET, EF.EF_GUMGANG5),
		onBoth(SOURCE, '_heal_effect.wav')
	],
	[
		SK.SR_GENTLETOUCH_ENERGYGAIN,
		onBoth(SOURCE, EF.EF_GUMGANG5),
		onBoth(TARGET, EF.EF_GUMGANG5),
		onBoth(SOURCE, 'effect\\\xbc\xbc\xc5\xa9\xb8\xae\xc6\xc4\xc0\xcc\xbd\xba.wav')
	], // 세크리파이스.wav
	[SK.SR_GENTLETOUCH_CHANGE, onSource(EF.EF_GUMGANG5, 'effect\\\xbb\xfe\xc7\xc1\xbd\xb4\xc6\xc3.wav')], // 샤프슈팅.wav
	[SK.SR_GENTLETOUCH_REVITALIZE, onSource(EF.EF_GUMGANG5, 'effect\\mon_\xc5\xba\xc1\xf6\xbd\xc5\xc5\xeb.wav')], // mon_탄지신통.wav
	[SK.SR_RAISINGDRAGON, onSource(EF.EF_GUMGANG5, 'effect\\SR_RAISINGDRAGON.wav')],
	[
		SK.SR_POWERVELOCITY,
		onBoth(SOURCE, EF.EF_GUMGANG5),
		onBoth(TARGET, EF.EF_GUMGANG5),
		onBoth(SOURCE, 'effect\\SR_POWERVELOCITY.wav')
	],
	[SK.SR_CRESCENTELBOW, onSource(EF.EF_GUMGANG5, 'effect\\SR_CRESCENTELBOW.wav')],
	[SK.SR_LIGHTNINGWALK, onSource(EF.EF_GUMGANG5, 'effect\\SR_LIGHTNINGWALK.wav')],
	[SK.SR_CURSEDCIRCLE, onSource(EF.EF_GUMGANG5, frames(96, 3, 3, 96, 3, 1, 3000, 0), 'effect\\SR_CURSEDCIRCLE.wav')],
	[SK.WM_RANDOMIZESPELL, onTarget(EF.EF_SECRA2, 'effect\\AB_ancilla.wav')],
	[SK.WA_SWING_DANCE, onTarget(EF.EF_DANCE1, 'effect\\\xbd\xba\xc0\xae\xb4\xed\xbd\xba.wav')], // 스윙댄스.wav
	[
		SK.WA_SYMPHONY_OF_LOVER,
		onTarget(EF.EF_DANCE1, 'effect\\\xbf\xac\xc0\xce\xb5\xe9\xc0\xbb\xc0\xa7\xc7\xd1\xbd\xc9\xc6\xf7\xb4\xcf.wav')
	], // 연인들을위한심포니.wav
	[SK.WA_MOONLIT_SERENADE, onTarget(EF.EF_DANCE1, 'effect\\AB_judex.wav')],
	[
		SK.MI_RUSH_WINDMILL,
		onTarget(EF.EF_DANCE2, 'effect\\\xc7\xb3\xc2\xf7\xb8\xa6\xc7\xe2\xc7\xd8\xb5\xb9\xb0\xdd.wav')
	], // 풍차를향해돌격.wav
	[SK.MI_ECHOSONG, onTarget(EF.EF_DANCE2, 'effect\\\xb8\xde\xbe\xc6\xb8\xae\xc0\xc7\xb3\xeb\xb7\xa1.wav')], // 메아리의노래.wav
	[SK.WM_VOICEOFSIREN, onTarget('effect\\\xbc\xbc\xc0\xcc\xb7\xbb\xc0\xc7\xb8\xf1\xbc\xd2\xb8\xae.wav')], // 세이렌의목소리.wav
	[SK.NC_REPAIR, onTarget(EF.EF_REPAIRTIME)],
	[SK.SC_REPRODUCE, onSource(spawn(EF.EF_NEW_REPRODUCE), spawn(EF.EF_NEW_REPRODUCE_BOTTOM)), 'effect\\reproduce.wav'],
	[
		SK.SC_AUTOSHADOWSPELL,
		onSource(spawn(EF.EF_NEW_AUTOSHADOWSPELL), spawn(EF.EF_NEW_AUTOSHADOWSPELL_BOTTOM)),
		'effect\\autoshadow.wav'
	],
	[SK.SC_BODYPAINT, onSource('effect\\bodypaint.wav', EF.EF_STRETCH)],
	[SK.SC_INVISIBILITY, 'effect\\invisibility.wav'],
	[SK.SC_DEADLYINFECT, onSource('effect\\deadlyinfect.wav', EF.EF_BLACKBODY)],
	[SK.SC_ENERVATION, onTarget('effect\\enervation.wav', EF.EF_ENERVATION)],
	[SK.SC_GROOMY, onTarget('effect\\groomy.wav', EF.EF_ENERVATION2)],
	[SK.SC_IGNORANCE, onTarget('effect\\ignorance.wav', EF.EF_ENERVATION3)],
	[SK.SC_LAZINESS, onTarget('effect\\laziness.wav', EF.EF_ENERVATION4)],
	[SK.SC_UNLUCKY, onTarget('effect\\unlucky.wav', EF.EF_ENERVATION5)],
	[SK.SC_WEAKNESS, onTarget('effect\\weakness.wav', EF.EF_ENERVATION6)],
	[SK.NC_EMERGENCYCOOL, onSource('effect\\ef_decagility.wav', EF.EF_HATED)],
	[SK.NC_STEALTHFIELD, onSource('effect\\t_\xb5\xee\xb7\xcf.wav', EF.EF_CHEMICALBODY)], // t_등록.wav
	[SK.NC_NEUTRALBARRIER, onSource('effect\\mon_\xb1\xdd\xb0\xad\xba\xd2\xb1\xab.wav', EF.EF_GUARD4)], // mon_금강불괴.wav
	[SK.NC_SHAPESHIFT, onSource(EF.EF_AGIUP3)],
	[SK.NC_HOVERING, onSource('effect\\HOVERING.wav', EF.EF_HATED, EF.EF_DETECT3)],
	[SK.NC_B_SIDESLIDE, onSource('effect\\B_SIDESLIDE.wav', EF.EF_DETECT3)],
	[SK.NC_F_SIDESLIDE, onSource('effect\\F_SIDESLIDE.wav', EF.EF_DETECT3)],
	[
		SK.WM_SIRCLEOFNATURE,
		onTarget(
			EF.EF_CIRCLEPOWER2,
			'effect\\\xbc\xf8\xc8\xaf\xc7\xcf\xb4\xc2\xc0\xda\xbf\xac\xc0\xc7\xbc\xd2\xb8\xae.wav'
		)
	], // 순환하는자연의소리.wav
	[SK.WM_GLOOMYDAY, onTarget(EF.EF_ENERVATION7, 'effect\\AB_renovatio.wav')],
	[
		SK.WM_DEADHILLHERE,
		onTarget(
			EF.EF_CIRCLEPOWER2,
			EF.EF_SPR_PLANT,
			'effect\\\xbb\xe7\xb8\xc1\xc0\xc7\xb0\xf1\xc2\xa5\xb1\xe2\xbf\xa1\xbc\xad.wav'
		)
	], // 사망의골짜기에서.wav
	[SK.WM_SONG_OF_MANA, onTarget(EF.EF_SPR_PLANT3, 'effect\\\xb8\xb6\xb3\xaa\xc0\xc7\xb3\xeb\xb7\xa1.wav')], // 마나의노래.wav
	[
		SK.WM_DANCE_WITH_WUG,
		onTarget(EF.EF_SPR_PLANT2, 'effect\\\xbf\xf6\xb1\xd7\xbf\xcd\xc7\xd4\xb2\xb2\xc3\xe3\xc0\xbb.wav')
	], // 워그와함께춤을.wav
	[
		SK.WM_SATURDAY_NIGHT_FEVER,
		onTarget(
			EF.EF_SPR_PLANT4,
			'effect\\\xbb\xf5\xc5\xcd\xb5\xa5\xc0\xcc\xb3\xaa\xc0\xcc\xc6\xae\xc7\xc7\xb9\xf6.wav'
		)
	], // 새터데이나이트피버.wav
	[SK.WM_LERADS_DEW, onTarget(EF.EF_SPR_PLANT5, 'effect\\SR_LIGHTNINGWALK.wav')],
	[
		SK.WM_MELODYOFSINK,
		onTarget(EF.EF_SPR_PLANT6, 'effect\\\xb8\xe1\xb7\xce\xb5\xf0\xbf\xc0\xba\xea\xbd\xcc\xc5\xa9.wav')
	], // 멜로디오브싱크.wav
	[
		SK.WM_BEYOND_OF_WARCRY,
		onTarget(
			EF.EF_SPR_PLANT7,
			'effect\\\xba\xf1\xbf\xe6\xb5\xe5\xbf\xc0\xba\xea\xbf\xf6\xc5\xa9\xb6\xf3\xc0\xcc.wav'
		)
	], // 비욘드오브워크라이.wav
	[
		SK.WM_UNLIMITED_HUMMING_VOICE,
		onTarget(
			EF.EF_SPR_PLANT8,
			'effect\\\xbe\xf0\xb8\xae\xb9\xcc\xc6\xbc\xb5\xe5\xc7\xe3\xb9\xd6\xba\xb8\xc0\xcc\xbd\xba.wav'
		)
	], // 언리미티드허밍보이스.wav
	[
		SK.WM_LULLABY_DEEPSLEEP,
		unchecked(TARGET, EF.EF_CHEMICAL_ALLRANGE),
		'effect\\\xbe\xc8\xbd\xc4\xc0\xc7\xc0\xda\xc0\xe5\xb0\xa1.wav'
	], // 안식의자장가.wav
	[
		SK.GN_CARTBOOST,
		onSource(
			'effect\\G\xc4\xab\xc6\xae\xba\xce\xbd\xba\xc6\xae.wav',
			spawn(EF.EF_NEW_CARTBOOST),
			spawn(EF.EF_NEW_CARTBOOST_BOTTOM)
		)
	], // G카트부스트.wav
	[SK.WM_SOUND_OF_DESTRUCTION, onSource(EF.EF_BEGINSPELL_N5)],
	[
		SK.SR_HOWLINGOFLION,
		onSource(spawn(EF.EF_NEW_HOWLINGOFLION), spawn(EF.EF_NEW_HOWLINGOFLION_BOTTOM), 'effect\\SR_HOWLINGOFLION.wav')
	],
	[SK.RL_P_ALTER, onSource(spawn(EF.EF_P_ALTER))],
	[SK.SJ_PROMINENCEKICK, onTarget(spawn(EF.EF_PROMINENCE_KICK))],
	[SK.SP_SOULCURSE, onTarget(spawn(EF.EF_SOUL_CURSE))],
	[
		SK.KO_HUUMARANKA,
		onTarget(spawn(EF.EF_ROTATE_HUUMARANKA), spawn(EF.EF_ROTATE_LINE_BLUE), spawn(EF.EF_KO_HUUMARANKA))
	],
	[[SK.ALL_FULL_THROTTLE, EVT_FULL_THROTTLE], onSource(EF.EF_ALL_FULL_THROTTLE)],
	[SK.SR_FLASHCOMBO, onTarget(EF.EF_SR_FLASHCOMBO)],
	[SK.RK_LUXANIMA, onSource(EF.EF_RK_LUXANIMA)],
	[SK.AB_OFFERTORIUM, onSource(EF.EF_AB_OFFERTORIUM)],
	[SK.SO_ELEMENTAL_SHIELD, onSource(EF.EF_SO_ELEMENTAL_SHIELD)],
	[SK.SU_FRESHSHRIMP, onTarget(spawnAt(EF.EF_FRESHSHRIMP))],
	[SK.SU_TUNABELLY, onTarget(spawnAt(EF.EF_SU_TUNABELLY))],
	[SK.SU_SCRATCH, onTarget(spawnAt(EF.EF_SU_SCRATCH))],
	[SK.SU_BITE, onTarget(spawnAt(EF.EF_SU_BITE))],
	[SK.SU_SCAROFTAROU, onTarget(spawnAt(EF.EF_SU_SCAROFTAROU))],
	[SK.SU_ARCLOUSEDASH, onTarget(spawnAt(EF.EF_SU_ARCLOUSEDASH))],
	[SK.SU_PICKYPECK, onTarget(spawnAt(EF.EF_SU_PICKYPECK))],
	[SK.SU_BUNCHOFSHRIMP, onSource(spawnAt(EF.EF_SU_BUNCHOFSHRIMP))],
	[[SK.SU_GROOMING, SK.SU_PURRING], onTarget(spawnAt(EF.EF_SU_GROOMING))],
	[SK.SU_CHATTERING, onTarget(spawnAt(EF.EF_SU_CHATTERING))],
	[SK.SU_HISS, onTarget(spawnAt(EF.EF_SU_HISS))],
	[SK.SU_POWEROFFLOCK, onTarget(spawnAt(EF.EF_SU_POWEROFFLOCK))],
	[SK.WE_ONEFOREVER, onTarget(spawnAt(EF.EF_WE_ONEFOREVER)), onSource(spawnAt(EF.EF_WE_ONEFOREVER))],
	[SK.WE_CHEERUP, onTarget(EF.EF_BABY), onSource(spawnAt(EF.EF_WE_CHEERUP))],
	[[SK.BD_ADAPTATION, SK.CG_SPECIALSINGER], onSource(EF.EF_DANCE2)],
	[
		SK.NV_HELPANGEL,
		onSource('effect\\priest_sanctuary.wav', spawn(EF.EF_HELP_ANGEL), spawn(EF.EF_HELP_ANGEL_BOTTOM))
	],
	[[SK.AG_DEADLY_PROJECTION, SK.AG_SOUL_VC_STRIKE], onSource(frames(96, 1, 1, 96, 1, 1, 500, 0))],
	[
		SK.AG_DESTRUCTIVE_HURRICANE,
		unchecked(SOURCE, spawn(EF.EF_DESTRUCTIVE_HURRICANE), spawn(EF.EF_DESTRUCTIVE_HURRICANE_BOTTOM))
	],
	[SK.AG_CRYSTAL_IMPACT, onTarget(spawn(EF.EF_CRYSTAL_IMPACT), spawn(EF.EF_CRYSTAL_IMPACT_BOTTOM))],
	[[SK.BS_REPAIRWEAPON, SK.MT_M_MACHINE], onTarget(EF.EF_REPAIRWEAPON)],
	[SK.IQ_POWERFUL_FAITH, onSource(frames(96, 1, 1, 96, 1, 1, 500, 0), spawn(EF.EF_POWERFUL_FAITH))],
	[SK.IQ_FIRM_FAITH, onSource(frames(0x60, 1, 1, 0x60, 1, 1, 500, 0), spawn(EF.EF_FIRM_FAITH))],
	[
		SK.IQ_SINCERE_FAITH,
		onSource(frames(0x60, 1, 1, 0x60, 1, 1, 500, 0), spawn(EF.EF_SINCERE_FAITH), spawn(EF.EF_SINCERE_FAITH_BOTTOM))
	],
	[SK.IQ_OLEUM_SANCTUM, onSource(spawn(EF.EF_OLEUM_SANCTUM_BOTTOM))],
	[
		SK.IQ_EXPOSION_BLASTER,
		onSource(
			spawn(EF.EF_EXPLOSION_BLASTER),
			spawn(EF.EF_EXPLOSION_BLASTER_BOTTOM),
			interval(5),
			frames(0x60, 1, 2, 0x60, 2, 1, 1100, 0)
		)
	],
	[SK.IQ_THIRD_FLAME_BOMB, onTarget(spawn(EF.EF_THIRD_FLAME_BOMB), spawn(EF.EF_THIRD_FLAME_BOMB_BOTTOM))],
	[SK.IQ_THIRD_CONSECRATION, onTarget(spawn(EF.EF_THIRD_CONSECRATION), spawn(EF.EF_THIRD_CONSECRATION_BOTTOM))],
	[SK.IQ_THIRD_PUNISH, onTarget(spawn(EF.EF_THIRD_PUNISH), spawn(EF.EF_THIRD_PUNISH_BOTTOM))],
	[SK.CD_MEDIALE_VOTUM, onTarget(spawn(EF.EF_MEDIALE_VOTUM))],
	[SK.CD_BENEDICTUM, onTarget(spawn(EF.EF_BENEDICTUM))],
	[SK.CD_RELIGIO, onTarget(spawn(EF.EF_RELIGIO))],
	[SK.CD_ARGUTUS_VITA, onTarget(spawn(EF.EF_ARGUTUS_VITA))],
	[SK.CD_PRESENS_ACIES, onTarget(spawn(EF.EF_PRESENS_ACIES))],
	[SK.CD_ARGUTUS_TELUM, onTarget(spawn(EF.EF_ARGUTUS_TELUM))],
	[SK.CD_FRAMEN, onTarget(spawn(EF.EF_NEW_PRAMEN_BOTTOM), spawn(EF.EF_NEW_PRAMEN))],
	[SK.AG_ROCK_DOWN, onTarget(spawn(EF.EF_ROCKDOWN), spawn(EF.EF_ROCKDOWN_BOTTOM))],
	[AG_DESTRUCTIVE_HURRICANE_CLIMAX, unchecked(SOURCE, spawn(EF.EF_DESTRUCTIVE_HURRICANE_CLIMAX))],
	[SK.AG_CLIMAX, onSource(spawn(EF.EF_CLIMAX_LIGHT))],
	[SK.MT_SUMMON_ABR_MOTHER_NET, onSource(spawn(EF.EF_ABR_MOTHER_01), spawn(EF.EF_ABR_MOTHER_02))],
	[SK.MT_SUMMON_ABR_BATTLE_WARIOR, onSource(spawn(EF.EF_NEW_BATTLE_W))],
	[SK.MT_SUMMON_ABR_DUAL_CANNON, onSource(spawn(EF.EF_NEW_D_CANNON))],
	[SK.MT_SUMMON_ABR_INFINITY, onSource(spawn(EF.EF_ABR_INFINITY))],
	[SK.MT_A_MACHINE, onSource(spawn(EF.EF_A_MACHINE_CAST))],
	[SK.CD_EFFLIGO, onTarget(spawn(EF.EF_EFFLIGO), spawn(EF.EF_EFFLIGO_BOTTOM))],
	[SK.TR_MUSICAL_INTERLUDE, onSource(frames(0x60, 1, 3, 0x60, 3, 1, 500, 0), spawn(EF.EF_MUSICAL_INTERLUDE))],
	[SK.TR_NIPELHEIM_REQUIEM, onSource(frames(0x60, 1, 3, 0x60, 3, 1, 500, 0), spawn(EF.EF_NIFLHEIM))],
	[
		[SK.AG_RAIN_OF_CRYSTAL, SK.AG_ASTRAL_STRIKE, SK.TR_RETROSPECTION],
		onSource(frames(0x60, 1, 3, 0x60, 3, 1, 500, 0))
	],
	[SK.WH_WIND_SIGN, onTarget(spawn(EF.EF_WIND_SIGN))],
	[SK.WH_HAWKRUSH, onTarget(spawn(EF.EF_HAWK_RUSH))],
	[SK.CD_PETITIO, onTarget(spawn(EF.EF_PETITIO))],
	[SK.SHC_POTENT_VENOM, onSource(spawn(EF.EF_NEW_POTENT_VENOM))],
	[SK.EM_INCREASING_ACTIVITY, onTarget(spawn(EF.EF_INCREASING_ACTIVITY))],
	[SK.EM_ACTIVITY_BURN, onTarget(spawn(EF.EF_ACTIVITY_BURN))],
	[SK.EM_SPELL_ENCHANTING, onTarget(spawn(EF.EF_SPELL_ENCHANTING))],
	[SK.ABC_FROM_THE_ABYSS, onSource(spawn(EF.EF_FROM_THE_ABYSS), frames(0x60, 0, 0, 0x60, 0, 1, 0x2bc, 0))],
	[SK.ABC_DEFT_STAB, onTarget(spawn(EF.EF_DEFT_STAB))],
	[
		SK.EM_ELEMENTAL_BUSTER_FIRE,
		onSource(spawn(EF.EF_ELEMENTAL_BUSTER_FIRE), spawn(EF.EF_ELEMENTAL_BUSTER_FIRE_BOTTOM))
	],
	[
		SK.EM_ELEMENTAL_BUSTER_GROUND,
		onSource(spawn(EF.EF_ELEMENTAL_BUSTER_LAND), spawn(EF.EF_ELEMENTAL_BUSTER_LAND_BOTTOM))
	],
	[
		SK.EM_ELEMENTAL_BUSTER_POISON,
		onSource(spawn(EF.EF_ELEMENTAL_BUSTER_POISON), spawn(EF.EF_ELEMENTAL_BUSTER_POISON_BOTTOM))
	],
	[
		SK.EM_ELEMENTAL_BUSTER_WATER,
		onSource(spawn(EF.EF_ELEMENTAL_BUSTER_WATER), spawn(EF.EF_ELEMENTAL_BUSTER_WATER_BOTTOM))
	],
	[
		SK.EM_ELEMENTAL_BUSTER_WIND,
		onSource(spawn(EF.EF_ELEMENTAL_BUSTER_WIND), spawn(EF.EF_ELEMENTAL_BUSTER_WIND_BOTTOM))
	],
	[SK.BO_ADVANCE_PROTECTION, onTarget(spawn(EF.EF_ADVANCED_PROTECTION), spawn(EF.EF_ADVANCED_PROTECTION_BOTTOM))],
	[SK.BO_THE_WHOLE_PROTECTION, onTarget(spawn(EF.EF_THE_W_PROTECTION))],
	[SK.NPC_BO_HELL_HOWLING, onSource(spawn(EF.EF_HELLTREE_HOWLING))],
	[SK.NPC_BO_FAIRY_DUSTY, onSource(spawn(EF.EF_WOODEN_FAIRY_DUSTY))],
	[SK.BO_RESEARCHREPORT, onSource(spawn(EF.EF_RESEARCH_REPORT))],
	[SK.BO_BIONIC_PHARMACY, onSource(EF.EF_BEGINSPELL6)],
	[SK.MH_SILENT_BREEZE, onSource(EF.EF_SILENT_BREEZE)],
	[SK.MH_MAGMA_FLOW, onSource(EF.EF_MAGMA_FLOW)],
	[
		[SK.NPC_SELFDESTRUCTION, SK.NPC_FIRESTORM, SK.NC_SELFDESTRUCTION, SK.HVAN_EXPLOSION],
		onSource(EF.EF_SUI_EXPLOSION)
	],
	[[SK.PR_MAGNIFICAT, SK.MER_MAGNIFICAT], onSource(EF.EF_MAGNIFICAT)],
	[[SK.PR_KYRIE, SK.MER_KYRIE], onSource(EF.EF_KYRIE)],
	[[SK.SM_MAGNUM, SK.MS_MAGNUM], onSource(EF.EF_MAGNUMBREAK)],
	[[SK.CR_AUTOGUARD, SK.LK_PARRYING, SK.MS_PARRYING, SK.ML_AUTOGUARD], onSource(message(AM_MAKE_GUARD))],
	[[SK.CR_DEFENDER, SK.ML_DEFENDER], onSource(EF.EF_DEFENDER)],
	[
		[SK.LK_BERSERK, SK.LK_FURY, SK.MS_BERSERK],
		onSource(deleteEffect(EF.EF_REDBODY), EF.EF_REDBODY, QUAKE, 'effect\\\xb9\xf6\xbc\xad\xc5\xa9.wav')
	], // 버서크.wav
	[SK.HLIF_AVOID, onSource(EF.EF_AGIUP), onTarget(EF.EF_AGIUP)],
	[[SK.HFLI_FLEET, SK.HFLI_SPEED], onSource(EF.EF_HOMUNCASTING)],
	[SK.HAMI_DEFENCE, 'effect\\h_defence.wav', onSource(EF.EF_HAMIDEFENCE), onTarget(EF.EF_HAMIDEFENCE)],
	[SK.HAMI_CASTLE, 'effect\\h_castling.wav', onSource(EF.EF_HAMICASTLE), onTarget(EF.EF_HAMICASTLE)],
	[SK.HAMI_BLOODLUST, onSource(EF.EF_HAMIBLOOD)],
	[SK.MH_TOXIN_OF_MANDARA, onTarget(spawn(EF.EF_TOXIN_OF_MANDARA_BOMB), spawn(EF.EF_TOXIN_OF_MANDARA_BOMB_BOTTOM))],
	[SK.MH_HEILIGE_PFERD, onTarget(spawn(EF.EF_HEILIGE_PFERD), spawn(EF.EF_HEILIGE_PFERD_BOTTOM))],
	[SK.MH_GOLDENE_TONE, onSource(spawn(EF.EF_GOLDENE_TONE))],
	[SK.MH_THE_ONE_FIGHTER_RISES, onSource(EF.EF_THE_ONE_FIGHTER_RISES, spawn(EF.EF_THE_ONE_FIGHTER_RISES_BOTTOM))],
	[SK.MH_TEMPERING, onSource(spawn(EF.EF_TEMPERING))],
	[SK.EM_EL_FLAMETECHNIC, onTarget(spawn(EF.EF_ARDOR_FLAMETECHNIC), spawn(EF.EF_ARDOR_FLAMETECHNIC_BOTTOM))],
	[
		SK.EM_EL_DEEP_POISONING,
		onTarget(spawn(EF.EF_SERPENS_DEEP_POISONING), spawn(EF.EF_SERPENS_DEEP_POISONING_BOTTOM))
	],
	[SK.EM_EL_COLD_FORCE, onTarget(spawn(EF.EF_DILUVIO_COLD_FORCE), spawn(EF.EF_DILUVIO_COLD_FORCE_BOTTOM))],
	[SK.EM_EL_GRACE_BREEZE, onTarget(spawn(EF.EF_PROCELLA_GRACE_BREEZE), spawn(EF.EF_PROCELLA_GRACE_BREEZE_BOTTOM))],
	[SK.EM_EL_EARTH_CARE, onTarget(spawn(EF.EF_TERREMOTUS_EARTH_CARE), spawn(EF.EF_TERREMOTUS_EARTH_CARE_BOTTOM))],

	// the written-out cases and the rows with steps of their own
	[
		SK.PR_SLOWPOISON,
		({ target }) => rt.g_serviceType === SERVICE_KOREA && target !== null && launch(target, EF.EF_SLOWPOISON)
	],
	[
		SK.KN_AUTOCOUNTER,
		({ source, level, sourceAid }) => {
			if (source === null) {
				return;
			}
			// the counter's gauge, level * 400 ms; only the player's own stays
			source.SendMsg(null, AM_MAKE_SKILL_RECHARGEGAGE, Math.imul(level, 400), 0, 0, 0, 0, 0);
			source.SetState(ST_AUTOCOUNTER, 1);
			if (sourceAid !== rt.g_session.m_aid) {
				source.SendMsg(null, AM_DELETE_SKILL_RECHARGEGAGE, 0, 0, 0, 0, 0, 0);
			}
		}
	],
	[
		SK.HT_SPRINGTRAP,
		context => {
			if (context.source === null) {
				return;
			}
			// the trap sprung, and the caster's falcon (its first status effect) sent to attack it
			const trap = skillUnit(context);
			if (trap) {
				launch(trap, EF.EF_SPRINGTRAP);
				const falcon = context.source.statusEffects[0];
				if (falcon !== 0) {
					falcon.SendMsg(null, AM_REQ_ATTACK, trap.render.position, 0, 0, 0, 0, 0);
				}
			}
		}
	],
	[
		SK.HT_REMOVETRAP,
		context => {
			const trap = skillUnit(context);
			if (trap) {
				launch(trap, EF.EF_REMOVETRAP);
			}
		}
	],
	[
		SK.RL_B_FLICKER_ATK,
		context => {
			const trap = skillUnit(context);
			if (trap) {
				spawnGround(EF.EF_RL_EXPLOSION)(context, trap);
			}
		}
	],
	[
		SK.ALL_RESURRECTION,
		onTarget(EF.EF_RESURRECTION, (context, actor) => {
			if (rt.g_session.IsPlayerJob(actor.GetEffectiveJob(-1))) {
				launch(actor, EF.EF_REVIVE);
			}
		})
	],
	[SK.MG_STONECURSE, onTarget(EF.EF_STONECURSE, soundAtActor('_stonecurse.wav'))],
	[
		SK.NPC_SUICIDE,
		({ mode, source }) => {
			if (source === null) {
				return;
			}
			// on the player's character, following the caster (its position itself)
			const effect = launch(mode.scene.player, EF.EF_SUICIDE);
			if (effect) {
				effect.SendMsg(null, AM_SETPOS, 0, source.render.position, 0, 0, 0, 0);
			}
		}
	],
	[SK.RG_STEALCOIN, onTarget(mark(EF.EF_RG_COIN), EF.EF_STEALCOIN)],
	[
		SK.AM_POTIONPITCHER,
		({ mode, source, target, effectLevel }) =>
			mode.LaunchTargetEffect(EF.EF_THROWITEM2, source, target, effectLevel)
	],
	[SK.MG_SRECOVERY, onTarget((context, actor) => healNumber(actor, context.effectLevel, SP_NUMBER_COLOR))],
	[
		SK.WE_FEMALE,
		onTarget(EF.EF_ABSORBSPIRITS, (context, actor) => healNumber(actor, context.level, SP_NUMBER_COLOR))
	],
	[SK.ST_FULLSTRIP, onTarget(mark(EF.EF_RG_COIN2))],
	[SK.GS_DISARM, onTarget(mark(EF.EF_RG_COIN3))],
	[SK.SC_STRIPACCESSARY, onTarget(mark(EF.EF_RG_COIN5))],
	[
		SK.ABC_STRIP_SHADOW,
		onTarget((context, actor) => {
			// told the target's position itself
			const effect = launch(actor, EF.EF_RG_COIN2);
			if (effect) {
				effect.SendMsg(null, AM_SETPOS, 0, actor.render.position, 0, 0, 0, 0);
			}
		})
	],
	[SK.DC_SCREAM, onSource(frames(0x60, 0, 0, 0x60, 0, 1, 1200, 0), playerOnly(EF.EF_TALK_SCREAM))],
	[
		SK.BA_FROSTJOKE,
		onSource(interval(10), frames(0x60, 4, 5, 0x60, 4, 1, 1800, 1), playerOnly(EF.EF_TALK_FROSTJOKE))
	],
	[
		SK.HW_SOULDRAIN,
		onBoth(SOURCE, frames(0x58, 0, 3, 0x58, 3, 1, 1000, 0), aim(EF.EF_ENERGYDRAIN2)),
		onBoth(TARGET, EF.EF_TRANSBLUEBODY)
	],
	[
		SK.PF_SOULCHANGE,
		onBoth(SOURCE, linkTo(EF.EF_LINELINK2), EF.EF_LINKLIGHT),
		onBoth(TARGET, EF.EF_LINKLIGHT),
		onBoth(SOURCE, EF.EF_SOULCHANGE),
		onBoth(TARGET, EF.EF_SOULCHANGE)
	],
	[
		SK.CG_MOONLIT,
		({ source }) => {
			if (source !== null && !source.HasId(EF.EF_SPHEREWIND2)) {
				launch(source, EF.EF_SPHEREWIND2);
			}
			playSound('effect\\\xb4\xde\xba\xfb.wav'); // 달빛.wav
		}
	],
	[SK.CG_MARIONETTE, onBoth(SOURCE, linkTo(EF.EF_LINELINK3), EF.EF_PINKBODY), onBoth(TARGET, EF.EF_PINKBODY)],
	[SK.TK_RUN, sprint],
	[SK.TK_SEVENWIND, sevenWind],
	[SK.TK_HIGHJUMP, highJump],
	[SK.RL_FALLEN_ANGEL, onSource(EF.EF_LANDBODY, clearEffect(EF.EF_JUMPBODY1))],
	[SK.SJ_STAREMPEROR, onSource(EF.EF_LANDBODY, spawn(EF.EF_STAR_EMPEROR), clearEffect(EF.EF_JUMPBODY))],
	[SK.SU_LOPE, onSource(EF.EF_LANDBODY, clearEffect(EF.EF_JUMPBODY), EF.EF_PEONG)],
	[
		SK.AM_BERSERKPITCHER,
		({ mode, source, target }) => {
			if (source !== null && target !== null) {
				mode.LaunchTargetEffect(EF.EF_THROWITEM5, source, target, 4);
				launch(target, EF.EF_POTION_BERSERK);
			}
		}
	],
	[
		[
			SK.SL_ALCHEMIST,
			SK.SL_MONK,
			SK.SL_STAR,
			SK.SL_SAGE,
			SK.SL_CRUSADER,
			SK.SL_SUPERNOVICE,
			SK.SL_KNIGHT,
			SK.SL_WIZARD,
			SK.SL_PRIEST,
			SK.SL_BARDDANCER,
			SK.SL_ROGUE,
			SK.SL_ASSASIN,
			SK.SL_BLACKSMITH,
			SK.SL_HUNTER,
			SK.SL_SOULLINKER,
			SK.SL_HIGH,
			SK.SL_DEATHKNIGHT,
			SK.SL_COLLECTOR,
			SK.SL_NINJA,
			SK.SL_GUNNER
		],
		onTarget(link(EF.EF_SOULLINK), deleteEffect(EF.EF_ASURABODY), EF.EF_ASURABODY)
	],
	[
		SK.SP_SOULGOLEM,
		onTarget(link(EF.EF_SOULLINK), deleteEffect(EF.EF_ASURABODY), EF.EF_ASURABODY, spawn(EF.EF_SOUL_GOLEM))
	],
	[
		SK.SP_SOULSHADOW,
		onTarget(link(EF.EF_SOULLINK), deleteEffect(EF.EF_ASURABODY), EF.EF_ASURABODY, spawn(EF.EF_SOUL_SHADOW))
	],
	[
		SK.SP_SOULFALCON,
		onTarget(link(EF.EF_SOULLINK), deleteEffect(EF.EF_ASURABODY), EF.EF_ASURABODY, spawn(EF.EF_SOUL_FALCON))
	],
	[
		SK.SP_SOULFAIRY,
		onTarget(link(EF.EF_SOULLINK), deleteEffect(EF.EF_ASURABODY), EF.EF_ASURABODY, spawn(EF.EF_SOUL_FAIRY))
	],
	[
		SK.SO_ARRULLO,
		onTarget(
			EF.EF_GUMGANG5,
			EF.EF_BLUECASTING,
			'effect\\S\xc6\xf7\xc0\xcc\xc1\xf0\xb9\xf6\xbd\xba\xc5\xcd.wav', // S포이즌버스터.wav
			link(EF.EF_LINKPARTICLE2)
		)
	],
	[SK.NPC_WIDESUCK, onBoth(TARGET, aim(EF.EF_BLOODDRAIN2))],
	[SK.BA_PANGVOICE, onBoth(SOURCE, frames(0x60, 4, 5, 0x60, 4, 1, 1800, 1), 'amon_ra_die01.wav', aim(EF.EF_FVOICE))],
	[SK.DC_WINKCHARM, onBoth(SOURCE, winkEmotion, 'effect\\vallentine.wav', aim(EF.EF_WINK))],
	[
		SK.GC_COUNTERSLASH,
		onSource(
			QUAKE,
			'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav', // mon_맹룡과강.wav
			spawn(EF.EF_NEW_COUNTER_SLASH),
			whenMinimised([], [spawn(EF.EF_NEW_COUNTER_SLASH_BOTTOM)])
		)
	],
	[
		SK.GC_ROLLINGCUTTER,
		onSource(
			whenMinimised([spawn(EF.EF_MINEFFECT_ROLLINGCUTTER_CAST)], [spawn(EF.EF_NEW_ROLLINGCUTTER)]),
			rollingCutter
		)
	],
	[
		SK.WL_TETRAVORTEX_FIRE,
		tetraVortex(
			[EF.EF_MINEFFECT_TETRA_FIRE_BOTTOM, EF.EF_MINEFFECT_TETRA_FIRE],
			[EF.EF_TETRA_VORTEX_FIRE_GROUND, EF.EF_TETRA_VORTEX_FIRE_EXP],
			EF.EF_TETRA_VORTEX_FIRE_SUB
		)
	],
	[
		SK.WL_TETRAVORTEX_WATER,
		tetraVortex(
			[EF.EF_MINEFFECT_TETRA_WATER_BOTTOM, EF.EF_MINEFFECT_TETRA_WATER],
			[EF.EF_TETRA_VORTEX_WATER_GROUND, EF.EF_TETRA_VORTEX_WATER_EXP],
			EF.EF_TETRA_VORTEX_WATER_SUB
		)
	],
	[
		SK.WL_TETRAVORTEX_WIND,
		tetraVortex(
			[EF.EF_MINEFFECT_TETRA_WIND_BOTTOM, EF.EF_MINEFFECT_TETRA_WIND],
			[EF.EF_TETRA_VORTEX_WIND_GROUND, EF.EF_TETRA_VORTEX_WIND_EXP],
			EF.EF_TETRA_VORTEX_WIND_SUB
		)
	],
	[
		SK.WL_TETRAVORTEX_GROUND,
		tetraVortex(
			[EF.EF_MINEFFECT_TETRA_EARTH_BOTTOM, EF.EF_MINEFFECT_TETRA_EARTH],
			[EF.EF_TETRA_VORTEX_EARTH_GROUND, EF.EF_TETRA_VORTEX_EARTH_EXP],
			EF.EF_TETRA_VORTEX_EARTH_SUB
		)
	],
	[SK.WL_RELEASE, onBoth(SOURCE, aim(EF.EF_FIREBALL2))],
	[[SK.NPC_JACKFROST, SK.WL_JACKFROST], jackFrost],
	[SK.RK_WINDCUTTER, windCutter],
	[
		SK.AB_DUPLELIGHT,
		onTarget('effect\\AB_duplelight.wav', (context, actor) => {
			if (!actor.HasId(EF.EF_CHOOKGI_N)) {
				// AM_SETPOS's x as the sphere's scale
				const effect = launch(actor, EF.EF_CHOOKGI_N);
				if (effect) {
					effect.SendMsg(null, AM_SETPOS, 0, vec3(2, 0, 0), 0, 0, 0, 0);
				}
			}
		})
	],
	[
		SK.GN_CART_TORNADO,
		onSource(
			EF.EF_NEW_CART_TORNADO,
			whenMinimised(
				[spawn(EF.EF_MINEFFECT_CART_TORNADO), spawn(EF.EF_MINEFFECT_CART_TORNADO_BOTTOM)],
				[spawn(EF.EF_NEW_CART_TORNADO), spawn(EF.EF_NEW_CART_TORNADO_BOTTOM)]
			)
		)
	],
	[
		SK.GN_CARTCANNON,
		onBoth(SOURCE, (context, actor, other) => {
			// the cannonball on the target, from the caster's place, 200 ms on
			const aid = other.render.accountId;
			const at = actor.render.position;
			const effect = rt.g_effectMgr.Spawn(aid, EF.EF_NEW_CART_CANNON, at.x, at.y, at.z, aid, -1, 0, 0);
			if (effect) {
				effect.SetDelay(200);
			}
			playSound('effect\\mon_\xc4\xa7\xc5\xf5\xb0\xe6.wav'); // mon_침투경.wav
		})
	],
	[
		SK.GN_BLOOD_SUCKER,
		onBoth(
			TARGET,
			'effect\\S\xb9\xd9\xc5\xa8\xc0\xcd\xbd\xba\xc6\xae\xb8\xb2.wav', // S바큠익스트림.wav
			aim(EF.EF_BLOODDRAIN)
		)
	],
	[
		SK.GN_SPORE_EXPLOSION,
		({ mode, source, target }) => mode.LaunchTargetEffect(EF.EF_THROWITEM11, source, target, 4)
	],
	[
		SK.GN_SLINGITEM,
		onBoth(
			SOURCE,
			EF.EF_GUMGANG5,
			aim(
				EF.EF_CHEMICAL3,
				'effect\\G\xbd\xba\xc6\xf7\xbe\xee\xc0\xcd\xbd\xba\xc7\xc3\xb7\xce\xc1\xaf.wav' // G스포어익스플로젼.wav
			)
		)
	],
	[
		SK.SR_CRESCENTELBOW_AUTOSPELL,
		onBoth(SOURCE, EF.EF_GUMGANG5, aim(EF.EF_TRIPLEATTACK4, 'effect\\SR_CRESCENTELBOW.wav'))
	],
	[SK.MI_HARMONIZE, harmonize],
	[SK.SC_SHADOWFORM, shadowForm],
	[SK.LG_EARTHDRIVE, earthDrive],
	[SK.AB_SECRAMENT, sacrament],
	[SK.RL_MASS_SPIRAL, onTarget(spawnGround(EF.EF_MASS_SPIRAL))],
	[SK.RL_QD_SHOT, onTarget(spawnGround(EF.EF_QD_SHOT))],
	[SK.RL_R_TRIP, onSource(EF.EF_DESPERADO, spawnGround(EF.EF_STORMKICK))],
	[
		SK.SP_KAUTE,
		onSource(EF.EF_ENERGYDRAIN_BLACK),
		onTarget(
			soundAtActor('effect\\\xc8\xed\xb1\xe2.wav'), // 흡기.wav
			EF.EF_PEONG_BLACK
		)
	],
	[
		SK.SP_SOULUNITY,
		onTarget((context, actor, other) => {
			if (other !== null) {
				linkTo(EF.EF_LINELINK5)(context, actor, other);
			}
			launch(actor, EF.EF_SOULCHANGE);
		})
	],
	[
		SK.SP_SOULREVOLVE,
		onTarget(
			spawn(EF.EF_SOUL_REVOLVE),
			soundAtActor('effect\\t_\xb9\xe6\xbe\xee\xc7\xfc.wav') // t_방어형.wav
		)
	],
	[SK.SC_ESCAPE, escape],
	[SK.WM_FRIGG_SONG, friggSong],
	[SK.WL_TELEKINESIS_INTENSE, onSource(soundMirrored('effect\\Wl_Telekinesis_Intense.wav'))],
	[SK.SU_LUNATICCARROTBEAT, carrotBeat(EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER)],
	[SK.SU_LUNATICCARROTBEAT2, carrotBeat(EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER2)],
	[
		SK.DK_DRAGONIC_AURA,
		onBoth(SOURCE, spawn(EF.EF_DRAGONIC_AURA), spawn(EF.EF_DRAGONIC_AURA_BOTTOM)),
		onBoth(TARGET, spawn(EF.EF_DRAGONIC_AURA_HIT, 100), spawn(EF.EF_DRAGONIC_AURA_HIT_BOTTOM, 100))
	],
	[SK.IQ_FIRST_FAITH_POWER, onSource(spawn(EF.EF_FIRST_FAITH_POWER_START), spawn(EF.EF_FIRST_FAITH_POWER, 1000))],
	[
		SK.IQ_JUDGE,
		onSource(
			frames(0x60, 5, 5, 0x60, 5, 1, 500, 0),
			spawn(EF.EF_JUDGE_START),
			spawn(EF.EF_JUDGE, 1000),
			spawn(EF.EF_JUDGE_AURA, 1000)
		)
	],
	[
		SK.IQ_THIRD_EXOR_FLAME,
		onSource(
			frames(0x60, 2, 2, 0x60, 2, 1, 500, 0),
			spawn(EF.EF_THIRD_EXOR_FLAME_START),
			spawn(EF.EF_THIRD_EXOR_FLAME, 1000),
			spawn(EF.EF_THIRD_EXOR_FLAME_AURA, 1000)
		)
	],
	[
		SK.IQ_MASSIVE_F_BLASTER,
		onSource(spawnGround(EF.EF_MASSIVE_FLAME_BLASTER), interval(5), frames(0x60, 1, 2, 0x60, 2, 1, 1100, 0))
	],
	[SK.CD_COMPETENTIA, onTarget(spawn(EF.EF_COMPETENTIA), whenMinimised([], [spawn(EF.EF_COMPETENTIA_BOTTOM)]))],
	[SK.AG_STORM_CANNON, onBoth(SOURCE, shootFromGround(EF.EF_STORM_CANNON))],
	[SK.WH_HAWKBOOMERANG, onBoth(SOURCE, shootFromGround(EF.EF_HAWK_BOOMERANG_START))],
	[SK.AG_CRIMSON_ARROW, onBoth(SOURCE, shoot(EF.EF_CRIMSONARROW))],
	[SK.SHC_SAVAGE_IMPACT, onBoth(SOURCE, shoot(EF.EF_SAVAGE_IMPACT))],
	[SK.ABC_FRENZY_SHOT, onBoth(SOURCE, shoot(EF.EF_FRENZY_SHOT))],
	[SK.BO_ACIDIFIED_ZONE_FIRE, onBoth(SOURCE, shoot(EF.EF_ACIDIFIED_ZONE_FIRE))],
	[SK.BO_ACIDIFIED_ZONE_WATER, onBoth(SOURCE, shoot(EF.EF_ACIDIFIED_ZONE_WATER))],
	[SK.BO_ACIDIFIED_ZONE_WIND, onBoth(SOURCE, shoot(EF.EF_ACIDIFIED_ZONE_WIND))],
	[SK.BO_ACIDIFIED_ZONE_GROUND, onBoth(SOURCE, shoot(EF.EF_ACIDIFIED_ZONE_GROUND))],
	[SK.NPC_BO_THROWROCK, onBoth(SOURCE, shoot(EF.EF_WOODEN_WARRIOR_THROWROCK))],
	[SK.NPC_BO_WOODEN_ATTACK, onBoth(SOURCE, shoot(EF.EF_WOODEN_WARRIOR_ATTACK))],
	[
		SK.ABC_CHAIN_REACTION_SHOT,
		onTarget((context, actor, other) => {
			if (other !== null) {
				shoot(EF.EF_CHAIN_REACTION_SHOT)(context, other, actor);
			}
			soundMirrored('effect\\ABC_CHAIN_REACTION_SHOT.wav')(context, actor);
		})
	],
	[
		SK.AG_FROZEN_SLASH,
		onSource(
			frames(0x60, 1, 3, 0x60, 3, 1, 500, 0),
			spawnAt(EF.EF_FROZEN_SLASH),
			// its eight ice shards, EF_FROZEN_SLASH_ICE_01 to _08
			...Array.from({ length: 8 }, (_, index) => spawnAt(EF.EF_FROZEN_SLASH_ICE_01 + index))
		)
	],
	[
		SK.MT_D_MACHINE,
		spawnOnTargetId(EF.EF_NEW_D_MACHINE_CAST),
		spawnOnTargetId(EF.EF_NEW_D_MACHINE_CAST_BOTTOM),
		spawnOnTargetId(EF.EF_NEW_D_MACHINE_START, 500),
		spawnOnTargetId(EF.EF_NEW_D_MACHINE, 1430)
	],
	[SK.MT_RUSH_QUAKE, spawnOnTargetId(EF.EF_NEW_RUSH_QUAKE), spawnOnTargetId(EF.EF_NEW_RUSH_QUAKE_BOTTOM)],
	[SK.MT_AXE_STOMP, axeStomp],
	[SK.IQ_SECOND_FLAME, onTarget(spawn(EF.EF_SECOND_FLAME, 500), spawn(EF.EF_SECOND_FLAME_BOTTOM, 500))],
	[SK.CD_REPARATIO, reparatio],
	[SK.CD_DILECTIO_HEAL, dilectioHeal],
	[SK.SHC_ETERNAL_SLASH, onSource(rollingCutter, spawn(EF.EF_ETERNAL_SLASH))],
	[SK.ABC_ABYSS_DAGGER, onSource(spawn(EF.EF_ABYSS_DAGGER), state(ST_ATTACK))],
	[SK.IQ_SECOND_JUDGEMENT, onTarget(soundMirrored('effect\\IQ_SECOND_JUDGEMENT.wav'))],
	[SK.ABC_UNLUCKY_RUSH, onTarget(soundMirrored('effect\\ABC_UNLUCKY_RUSH.wav'))],
	[SK.ABC_ABYSS_SLAYER, onSource(soundMirrored('effect\\ABC_ABYSS_SLAYER.wav'))],
	[[SK.AL_HEAL, SK.WE_MALE, SK.NPC_CHEAL, SK.AB_CHEAL, SK.AB_HIGHNESSHEAL, SK.HLIF_HEAL], heal],
	[SK.ABR_NET_REPAIR, abrSupport(EF.EF_HEAL2, EF.EF_ABR_MOTHER_01)],
	[SK.ABR_NET_SUPPORT, abrSupport(EF.EF_ABSORBSPIRITS, EF.EF_ABR_MOTHER_02)],
	[SK.EM_EL_POISON_SHIELD, summonerShield(EF.EF_SERPENS_SHIELD, 'effect\\EM_SUMMON_ELEMENTAL_SERPENS_1.wav')],
	[SK.EM_EL_CRYSTAL_ARMOR, summonerShield(EF.EF_DILUVIO_ARMOR, 'effect\\EM_SUMMON_ELEMENTAL_DILUVIO_1.wav')],
	[SK.EM_EL_FLAMEARMOR, summonerShield(EF.EF_ARDOR_FLAMEARMOR, 'effect\\EM_SUMMON_ELEMENTAL_ARDOR_1.wav')],
	[SK.EM_EL_EYES_OF_STORM, summonerShield(EF.EF_PROCELLA_STORM, 'effect\\EM_SUMMON_ELEMENTAL_PROCELLA_1.wav')],
	[
		SK.EM_EL_STRONG_PROTECTION,
		summonerShield(EF.EF_TERREMOTUS_PROTECT, 'effect\\EM_SUMMON_ELEMENTAL_TERREMOTUS_1.wav')
	]
];

/** a block per item of a row: a bare string plays its sound */
function block(item) {
	return typeof item === 'string' ? () => playSound(item) : item;
}

/** skill id -> its case's blocks */
const CASE_BY_SKILL = new Map();
for (const [skills, ...items] of CASES) {
	for (const skillId of [skills].flat()) {
		CASE_BY_SKILL.set(skillId, items.map(block));
	}
}
for (const skillId of NO_EFFECT) {
	CASE_BY_SKILL.set(skillId, []);
}

/** the skills with a case of their own in the switch (the rest draw their SkillEffectInfoList.lub row) */
export const SKILL_USE_EFFECT_IDS = [...CASE_BY_SKILL.keys()].sort((a, b) => a - b);

/** the game mode's methods (CGameMode::SkillUseEffect, CGameMode::LaunchTargetEffect), called on it */
export const SkillUseEffectMethods = {
	/**
	 * ReceiveSkillUse's effect switch
	 *
	 * @param {number} skillId
	 * @param {number} level the packet's level (a heal's amount)
	 * @param {number} effectLevel the level clamped to 1..10
	 * @param {number} sourceAid the caster's id
	 * @param {number} targetAid the target's id
	 * @param {object|null} source the caster's actor, null when out of sight
	 * @param {object|null} target the target's actor, null when out of sight
	 */
	SkillUseEffect(skillId, level, effectLevel, sourceAid, targetAid, source, target) {
		const blocks = CASE_BY_SKILL.get(skillId);
		if (!blocks) {
			return;
		}
		const context = { mode: this, skillId, level, effectLevel, sourceAid, targetAid, source, target };
		for (const runBlock of blocks) {
			runBlock(context);
		}
	},

	LaunchTargetEffect
};
