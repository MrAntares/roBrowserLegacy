/**
 * @module Renderer/Effects/RagEffect/Footprints
 *
 * CPc::UpdateFootprints (RagEffect.cpp): the footprints a player leaves on the ground. CPc::Render calls it
 * with kind 1 while the actor's option has the chase walk bit (IsChaseWalking, 0x4000: Chase Walk) and with
 * kind 2 while its render.flags has 0x8000 (EF_RUN sets it: Taekwon's Running). Every `interval` updates it
 * launches EF_FOOT / EF_FOOT2 (kind 1, every 12) or EF_FOOT3 / EF_FOOT4 (kind 2, every 7, once the run is past
 * its first frames) where the last print was, turned the way the player went: LaunchDummyEffect with 333
 * frames, whose value is the angle.
 *
 * The client calls it from each frame's Render while g_updateTick > 0; here it runs once per 60 Hz client
 * tick, from the entity's render call (EntityRender), so it goes on while the player is drawn invisible.
 */

import { g_cosTable, g_modeMgr } from './CppRuntime.js';
import { RAG_TICK_MS, toClientUnits } from './RagEffectRenderer.js';

/** OPTION_CHASEWALK: IsChaseWalking ((flags >> 14) & 1) */
const OPTION_CHASEWALK = 0x4000;

/** render.flags EF_RUN keeps set on its actor */
const FLAG_RUNNING = 0x8000;

const EF_FOOT = 326;
const EF_FOOT3 = 447;
const EF_FOOT4 = 448;

/** most ticks caught up in one frame */
const MAX_CATCH_UP = 30;

/**
 * One CPc::UpdateFootprints call
 *
 * @param {object} state the CPc members: counter (footprintCounter), position (footprintPosition)
 * @param {{x: number, y: number, z: number}} position the actor's render.position
 * @param {number} kind 1 chase walk, 2 running
 * @param {number} runStartTick the actor's render.runStartTick (kind 2)
 * @param {function(object, number, number, number)} launch CGameMode::LaunchDummyEffect
 */
export function updateFootprints(state, position, kind, runStartTick, launch) {
	const interval = kind !== 1 ? 7 : 12;

	++state.counter;
	if (state.counter > interval * 2) {
		state.counter = 1;
	} else {
		if (state.counter < 0) {
			state.counter = 0;
		}
		if (state.counter === 0) {
			copy(state.position, position);
		}
	}

	if (state.counter !== interval && state.counter !== interval * 2) {
		return;
	}

	const dx = Math.fround(position.x - state.position.x);
	const dz = Math.fround(position.z - state.position.z);
	copy(state.position, position);
	if (dx === 0 && dz === 0) {
		return;
	}

	const length = Math.fround(Math.sqrt(Math.fround(Math.fround(dz * dz) + Math.fround(dx * dx))));
	const cosine = Math.fround(dx / length);
	const sine = Math.fround(dz / length);
	let direction = 180;
	for (let index = 0; index <= 180; ++index) {
		if (cosine >= g_cosTable[index]) {
			direction = sine >= 0 ? index : 360 - index;
			break;
		}
	}

	let angle = direction + 135;
	if (angle >= 360) {
		angle -= 360;
	}

	const at = { x: state.position.x, y: state.position.y, z: state.position.z };
	if (kind === 1) {
		launch(at, (state.counter !== interval ? 1 : 0) + EF_FOOT, 333, angle);
	} else if (kind === 2 && runStartTick >>> 0 > interval) {
		launch(at, state.counter === interval ? EF_FOOT3 : EF_FOOT4, 333, angle);
	}
}

function copy(target, source) {
	target.x = source.x;
	target.y = source.y;
	target.z = source.z;
}

/**
 * CPc::Render's footprints for a roBrowser entity, once per client tick since its last call
 *
 * @param {Entity} entity
 */
export function stepFootprints(entity) {
	// CPc only: players, not their afterimages
	if (entity.objecttype !== 0 || entity.isAfterimage || !entity.position) {
		return;
	}
	const chaseWalking = ((entity._effectState | 0) & OPTION_CHASEWALK) !== 0;
	const actor = entity._effectActor;
	const running = !!actor && ((actor.render.flags >>> 0) & FLAG_RUNNING) !== 0;
	let state = entity._footprints;
	if (!chaseWalking && !running) {
		// the client does not call it then: the counter keeps its value, the clock restarts
		if (state) {
			state.last = 0;
		}
		return;
	}
	if (!state) {
		state = entity._footprints = { counter: 0, position: { x: 0, y: 0, z: 0 }, last: 0 };
	}

	const now = Date.now();
	let due;
	if (!state.last) {
		state.last = now;
		due = 1;
	} else {
		due = Math.floor((now - state.last) / RAG_TICK_MS);
		state.last = due > MAX_CATCH_UP ? now : state.last + due * RAG_TICK_MS;
		due = Math.min(due, MAX_CATCH_UP);
	}

	const position = toClientUnits(entity.position);
	const mode = g_modeMgr.GetGameMode();
	const launch = (at, effectId, life, value) => mode.LaunchDummyEffect(at, effectId, life, value);
	const runStartTick = actor ? actor.render.runStartTick | 0 : 0;
	while (due-- > 0) {
		if (chaseWalking) {
			updateFootprints(state, position, 1, runStartTick, launch);
		}
		if (running) {
			updateFootprints(state, position, 2, runStartTick, launch);
		}
	}
}
