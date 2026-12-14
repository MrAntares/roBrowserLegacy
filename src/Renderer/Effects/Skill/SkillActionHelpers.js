/**
 * Renderer/Effects/Skill/SkillActionHelpers.js
 *
 * What the client's CSkillAction classes (Contents/Skills/SkillAction*.cpp, SkillInfo.cpp) write over and over,
 * named once: an ez2str effect's id by its name, an effect spawned on an actor, the
 * screen angle from one actor to another, the caster's song pose.
 *
 * A handler keeps the ez2str.EffectId('name') of the first effect it spawns in its own body: SkillActions.js reads the
 * handler's source for it (classEffectReady), to know whether the client's handler can draw that skill.
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';

/**
 * CEZ2STREffectMgr::GetInstance(): ez2str.EffectId(name), an ez2str effect's id by its name (-1 when there is
 * none). Called as a member, so the name stays next to `.EffectId(` in a handler's source once bundled or
 * transformed (SkillActions.js's classEffectReady looks for it there).
 */
export const ez2str = {
	EffectId(name) {
		return rt.g_state.g_ez2strEffectMgr.EffectId(name);
	}
};

/**
 * g_effectMgr->Spawn(actor->render.accountId, id, {0, 0, 0}, 0, -1, 0, 0): the effect on the actor, following
 * it; the effect, or null
 */
export function spawnOn(actor, effectId) {
	return rt.g_effectMgr.Spawn(actor.render.accountId, effectId, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
}

/**
 * ScreenAngle(&from->render.position.x, &to->render.position.x, camera view): the direction on the screen
 * (degrees) from one actor to the other
 */
export function screenAngle(from, to) {
	// a float in the client: the difference matters where ScreenAngle turns the angle (360 - angle, in double)
	return Math.fround(rt.ScreenAngle(from.render.position, to.render.position));
}

/**
 * the singer's pose the Troubadour's songs set: SetFrameSequence(animation 96, frames 1 to 3, then animation 96
 * frame 3, timed, 500 ms, no loop)
 */
export function playSongPose(actor) {
	actor.SetFrameSequence(96, 1, 3, 96, 3, 1, 500, 0);
}

/**
 * a shot on the caster, turned from the caster toward the target: the shot's .str faces the other way, so the
 * angle is the screen angle + 180; the effect, or null
 */
export function spawnShot(source, target, shotEffectId) {
	const effect = spawnOn(source, shotEffectId);
	if (effect) {
		effect.SetAngle(Math.fround(screenAngle(source, target) + 180.0));
	}
	return effect;
}

/** static_cast<int>(actor->attackMotion * actor->render.speed * 16.0f): when the actor's attack lands (ms) */
export function attackHitDelay(actor) {
	return toInt(Math.fround(Math.fround(actor.attackMotion * actor.render.speed) * 16.0));
}

/**
 * previousAnimation % 8 >= 4: the actor last faced one of the four directions of the screen's other half (the
 * effects mirror themselves then: SetFlipX's 1, else 0)
 */
export function facesOtherSide(actor) {
	return +(actor.render.previousAnimation % 8 >= 4);
}

/** an AM_SETPOS message: an actor's effect is told where to go */
const AM_SETPOS = 14;

/** EffectActor::LaunchEffect(id, {0, 0, 0}, 0.0f): a CRagEffect on the actor; the effect, or null */
export function launchEffect(actor, effectId) {
	return actor.LaunchEffect(effectId, vec3(0.0, 0.0, 0.0), 0.0);
}

/** a line effect: launched on the caster, sent the target's position (AM_SETPOS) to reach for */
export function launchLine(source, effectId, target) {
	const effect = launchEffect(source, effectId);
	if (effect) {
		effect.SendMsg(null, AM_SETPOS, 0, target.render.position, 0, 0, 0, 0);
	}
	return effect;
}

/** the service option "minimised effects" (TT_MIN_EFFECT_ON_OFF) */
const TT_MIN_EFFECT_ON_OFF = 229;

/** g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF): the player asked for fewer effects (some floors are left out) */
export function minimizedEffects() {
	return rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
}

/**
 * g_soundMgr->PlayWave(wave, x, 0, z, 250, 40, 1.0f, 0) at a point relative to the player (the listener): the
 * skill's sound heard from where it happens
 */
export function playWaveAt(wave, position) {
	const listener = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	const x = Math.fround(position.x - listener.x);
	const z = Math.fround(position.z - listener.z);
	rt.g_soundMgr.PlayWave(wave, x, 0.0, z, 250, 40, 1.0, 0);
}

/**
 * The elements a skill's level picks (SKILL_ELEMENT_WATER 1 to SKILL_ELEMENT_RESET 7) as the effects' names
 * spell them (Colors of Hyun Rok, Grenade Fragment)
 */
const SKILL_ELEMENT_NAMES = [null, 'water', 'wind', 'earth', 'fire', 'darkness', 'saint', 'reset'];

/** the element's name for a level, or null for a level that is none */
export function skillElementName(level) {
	return SKILL_ELEMENT_NAMES[level] || null;
}
