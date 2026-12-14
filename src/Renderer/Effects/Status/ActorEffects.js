/**
 * Renderer/Effects/Status/ActorEffects.js
 *
 * What the client's status code does over and over to an actor's effects (GameObject.cpp, Player.cpp,
 * RenderObject.cpp): the actor messages it sends, and the effect calls it makes.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { EFST } from './StatusIds.js';

/** ACTORMESSAGE (ActorEnums.h): the messages the status code sends an actor or an effect */
export const AM_CHAT = 7;
export const AM_SETPOS = 14;
export const AM_SETCOUNT = 44;
export const AM_MAKE_CART = 51;
export const AM_DELETE_CART = 52;
export const AM_MAKE_SLEEP_EFFECT = 69;
export const AM_DELETE_SLEEP_EFFECT = 70;
export const AM_MAKE_CHICKEN = 105;
export const AM_DELETE_CHICKEN = 106;
export const AM_DELETE_EFFECT = 109;
export const AM_STATUS_CHANGE = 110;
export const AM_CHANGE_COLOR = 127;
export const AM_RETURN_COLOR = 128;
export const AM_MAKE_LASSITUDE_EFFECT = 152;
export const AM_DELETE_LASSITUDE_EFFECT = 153;
export const AM_MAKE_MISFORTUNE_EFFECT = 154;
export const AM_DELETE_MISFORTUNE_EFFECT = 155;
export const AM_MAKE_DEEPSILENCE_EFFECT = 156;
export const AM_DELETE_DEEPSILENCE_EFFECT = 157;

/** AM_SETCOUNT's colour modes: the effect takes the colour of the effect id sent with it, or resets it */
export const SETCOUNT_EFFECT_COLOR = 0xffff;
export const SETCOUNT_EFFECT_COLOR_RESET = 0xfffe;

/** ServiceOptions: TT_MIN_EFFECT_ON_OFF, the "fewer effects" option */
export const TT_MIN_EFFECT_ON_OFF = 229;

/** CGameActor::LaunchEffect(id, {0, 0, 0}, 0): a CRagEffect on the actor, or null */
export function launch(actor, effectId) {
	return actor.LaunchEffect(effectId, vec3(0.0, 0.0, 0.0), 0.0);
}

/** AM_DELETE_EFFECT: the first CRagEffect of the id the actor launched ends */
export function deleteEffect(actor, effectId, sender = null) {
	actor.SendMsg(sender, AM_DELETE_EFFECT, effectId, 0, 0, 0, 0, 0);
}

/** while the actor has a CRagEffect of the id, AM_DELETE_EFFECT */
export function deleteAll(actor, effectId, sender = null) {
	while (actor.HasId(effectId)) {
		deleteEffect(actor, effectId, sender);
	}
}

/** AM_DELETE_EFFECT once, if the actor has the effect */
export function deleteOne(actor, effectId) {
	if (actor.HasId(effectId)) {
		deleteEffect(actor, effectId);
	}
}

/** a body effect tinted by AM_SETCOUNT (EF_MAKEBLUR's afterimages in the colour of colorId) */
export function launchTinted(actor, effectId, colorId, mode = SETCOUNT_EFFECT_COLOR) {
	const effect = launch(actor, effectId);
	if (effect) {
		effect.SendMsg(null, AM_SETCOUNT, 0, mode, colorId, 0, 0, 0);
	}
}

/** CEZ2STRScreenEffect & co. (EffectLists::Spawn) on the actor's account id, at the origin or a point */
export function spawn(owner, effectId, position = vec3(0.0, 0.0, 0.0), frame = -1) {
	return rt.g_effectMgr.Spawn(owner, effectId, position, 0, frame, 0, 0);
}

/** EffectLists::Retire(owner, id): the first such effect */
export function retire(owner, effectId) {
	rt.g_effectMgr.Retire(owner, effectId);
}

/** EffectLists::Find then Retire(effect, 1): that very effect ends */
export function retireFound(owner, effectId) {
	const effect = rt.g_effectMgr.Find(owner, effectId);
	if (effect) {
		rt.g_effectMgr.Retire(effect, 1);
	}
}

/** g_soundMgr->PlayWave of a sound where the actor is, from the player (the volume and range every status uses) */
export function playNear(actor, name) {
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	const at = actor.render.position;
	rt.g_soundMgr.PlayWave(name, Math.fround(at.x - player.x), 0.0, Math.fround(at.z - player.z), 250, 40, 1.0, 0);
}

/** g_soundMgr->PlayWave of a sound at (x, y, z) from the listener */
export function playAt(name, x = 0.0, y = 0.0, z = 0.0) {
	rt.g_soundMgr.PlayWave(name, x, y, z, 250, 40, 1.0, 0);
}

/** sounds two statuses play (CP949 names, as the sound manager is given them) */
export const SOUND_CASTING = 'effect\\t_\xc4\xb3\xbd\xba\xc6\xc3.wav'; // t_캐스팅
export const SOUND_WIND_RELEASE = 'effect\\t_\xb9\xd9\xb6\xf7\xb9\xe6\xc3\xe2.wav'; // t_바람방출

/** the effect of an EFST_IMMUNE_PROPERTY_* status: EF_IMMUNE_PROPERTY_NOTHING... in the statuses' order */
export function immunePropertyEffect(type) {
	return type - EFST.IMMUNE_PROPERTY_NOTHING + EF.EF_IMMUNE_PROPERTY_NOTHING;
}

/** the effect of Rolling Cutter's count (1-10), the smaller one with the fewer effects option */
export function rollingCutterCount(count) {
	const first = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)
		? EF.EF_MINEFFECT_ROLLINGCUTTER_01
		: EF.EF_NEW_ROLLINGCUTTER_COUNT_01;
	return first + count - 1;
}
