/**
 * Renderer/Effects/Status/EffectStates.js
 *
 * The actor members the status code calls: Tetra Vortex's elemental balls
 * (SetTetraBall), and the head and costume effects a status keeps on an actor (ApplyEffectState, SetHatEffect,
 * SetEffectState, SetEffectInstance).
 *
 * Written for roBrowser to do what the official client does, checked call by call against the client's own calls.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { deleteEffect, launch } from './ActorEffects.js';

/**
 * A status's element (value & 3: TETRA_BALL_FIRE, _WIND, _WATER, _EARTH) and the tetra ball effect drawing its
 * ball: the effect to spawn for the first ball, the ball's id to add to one already there
 */
const TETRA_BALLS = [
	EF.EF_TETRA_VORTEX_BALL_1,
	EF.EF_TETRA_VORTEX_BALL_3,
	EF.EF_TETRA_VORTEX_BALL_2,
	EF.EF_TETRA_VORTEX_BALL_4
];

/** The hat effect types (GetEffectType in the hat effect Lua) */
const HAT_EFFECT_TYPE_EFFECT_STATE = 0;
const HAT_EFFECT_TYPE_HAT = 1;
const HAT_EFFECT_TYPE_PAIR = 2;
const HAT_EFFECT_TYPE_FOOTPRINT_PNG = 3;
const HAT_EFFECT_TYPE_FOOTPRINT_STR = 4;

/** The appearanceFlags and virtue: the Steel Body look, kept on while either asks for it */
const STEEL_BODY_LOOK = 0x10;

/** the tetra ball effect on the actor: the first of the four ball effects found, or null */
export function findTetraBall(actor) {
	let ball = null;
	for (let id = EF.EF_TETRA_VORTEX_BALL_1; id <= EF.EF_TETRA_VORTEX_BALL_4; ++id) {
		ball = rt.g_effectMgr.Find(actor.render.accountId, id);
		if (ball) {
			break;
		}
	}
	return ball;
}

/**
 * A ball of the element into slot index: added to the actor's tetra ball effect, or a new one spawned with the
 * ball moved to the slot (ReapplySkillEffects does not check the spawn, as the client)
 */
export function addTetraBall(actor, ball, element, index, checked = true) {
	const id = TETRA_BALLS[element];
	if (ball) {
		ball.AddBall(id, index);
		return;
	}
	const spawned = rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
	if (spawned || !checked) {
		spawned.MoveFirstTo(index);
	}
}

/**
 * Setting a tetra ball (EFST_SUMMON1-5, Tetra Vortex's elements): on with a new value, the slot's ball of
 * that element; off, the slot's ball leaves (the effect with it if it was the last)
 *
 * @param {number} index slot 0-4
 * @param {number} on
 * @param {number} value the element (value & 3), 0 for none
 */
export function SetTetraBall(index, on, value) {
	if (on === 1) {
		if (value === 0 || this.movementState[index] === value) {
			return;
		}
		addTetraBall(this, findTetraBall(this), value & 3, index);
		this.movementState[index] = value;
		return;
	}
	for (let id = EF.EF_TETRA_VORTEX_BALL_1; id <= EF.EF_TETRA_VORTEX_BALL_4; ++id) {
		const ball = rt.g_effectMgr.Find(this.render.accountId, id);
		if (ball) {
			if (ball.ActiveCount() > 1) {
				ball.RemoveBall(index);
			} else {
				rt.g_effectMgr.Retire(ball, 1);
			}
			break;
		}
	}
	this.movementState[index] = 0;
}

/**
 * Applying an effect state: a stacked effect (SetStackedEffect) on or off. An id from EF_HAT_EFFECT_BASE on is
 * a hat effect, which the hat effect Lua's GetEffectType says how to draw.
 *
 * @param {number} effectId
 * @param {boolean|number} on
 * @return {boolean} false
 */
export function ApplyEffectState(effectId, on) {
	const state = +on;
	if (effectId < EF.EF_HAT_EFFECT_BASE) {
		this.SetEffectState(effectId, state);
		return false;
	}
	const hat = effectId - EF.EF_HAT_EFFECT_BASE;
	const type = { v: HAT_EFFECT_TYPE_EFFECT_STATE };
	rt.g_session.m_hotkeyScript.Call('GetEffectType', 'd>d', hat, type);
	switch (type.v) {
		case HAT_EFFECT_TYPE_EFFECT_STATE:
			this.SetEffectState(effectId, state);
			break;
		case HAT_EFFECT_TYPE_HAT:
			this.SetHatEffect(effectId, state);
			break;
		case HAT_EFFECT_TYPE_PAIR:
			this.SetEffectState(effectId, state);
			this.SetHatEffect(effectId, state);
			break;
		case HAT_EFFECT_TYPE_FOOTPRINT_PNG:
			this.SetEffectInstance(EF.EF_FOOTPRINT, hat, state);
			break;
		case HAT_EFFECT_TYPE_FOOTPRINT_STR:
			this.SetEffectInstance(EF.EF_FOOTPRINT_STR, hat, state);
			break;
	}
	return false;
}

/**
 * Setting a hat effect: the effect GetHatEffectID gives the hat, on the head, or launched on the
 * actor where none is registered. EF_STEELBODY on a player keeps its look while Steel Body or the hat wants it.
 * Off ends both kinds: the spawned head effect stayed on the actor until the next map otherwise.
 */
export function SetHatEffect(effectId, on) {
	const hatEffect = { v: 0 };
	rt.g_session.m_hotkeyScript.Call('GetHatEffectID', 'd>d', effectId - EF.EF_HAT_EFFECT_BASE, hatEffect);
	const id = hatEffect.v;
	if (id <= 0) {
		return;
	}
	deleteEffect(this, id, this);
	if (!on) {
		rt.g_effectMgr.Retire(this.render.accountId, id);
	}
	if (id === EF.EF_STEELBODY && rt.g_session.IsPlayerJob(this.GetEffectiveJob(-1))) {
		this.appearanceFlags = on ? this.appearanceFlags | STEEL_BODY_LOOK : this.appearanceFlags ^ STEEL_BODY_LOOK;
		if ((this.virtue & STEEL_BODY_LOOK) === 0 && (this.appearanceFlags & STEEL_BODY_LOOK) === 0) {
			return;
		}
	} else if (!on) {
		return;
	}
	const effect = rt.g_effectMgr.Spawn(this.render.accountId, id, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
	if (effect) {
		effect.headAttached = 1;
		return;
	}
	const ragEffect = launch(this, id);
	if (ragEffect) {
		ragEffect.state.visibilityFlags = 1;
	}
}

/** Setting an effect state: the effect on the actor's head while on */
export function SetEffectState(effectId, on) {
	if (on) {
		const effect = rt.g_effectMgr.Spawn(this.render.accountId, effectId, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
		if (effect) {
			effect.headAttached = 1;
		}
	} else {
		rt.g_effectMgr.Retire(this.render.accountId, effectId);
	}
}

/** Setting an effect instance: a costume's footprints, the effect's instance the hat's number */
export function SetEffectInstance(effectId, instance, on) {
	if (on) {
		rt.g_effectMgr.Spawn(this.render.accountId, effectId, vec3(0.0, 0.0, 0.0), 0, -1, 0, instance);
	} else {
		rt.g_effectMgr.Retire(this.render.accountId, instance, effectId);
	}
}
