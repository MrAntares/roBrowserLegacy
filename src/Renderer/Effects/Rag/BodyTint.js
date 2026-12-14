/**
 * Renderer/Effects/Rag/BodyTint.js
 *
 * Effects that only mark the character for the game to draw it differently: tinted blue (EF_BLUELIGHTBODY,
 * EF_BLUEBODY, EF_MADNESS_BLUE, EF_BLUE_HIT, EF_NEW_GRANDCROSS) or red (EF_REDLIGHTBODY, EF_EARTHSHAKER_BODY,
 * EF_MADNESS_RED, EF_RED_HIT), outlined (EF_DA_SPACE; EF_UNDEADBODY and EF_UNDEADBODY_DEL, undead), sunk into a
 * manhole (EF_MANHOLE), jumping (EF_JUMPBODY1, with its sound) or burning up (EF_SOLAR_EXPLOSION, with its sound):
 * 15 ids, CRagEffect's own cases, drawing nothing.
 *
 * Written for roBrowser to do what the official client does. tests/renderer/BodyTintDiff.test.js checks every id
 * against the reference port of its CRagEffect case, tick by tick: the character's flags, tint, outline and phase,
 * and the sound.
 *
 * What it does: each tick (the game clears the character's marks each time it draws it) it sets its mark (a flag of
 * the character's) if it is not set yet, with the mark's strength by the effect's tick:
 * - blue light (EF_BLUELIGHTBODY) and the madness tints (EF_MADNESS_BLUE, EF_MADNESS_RED; every fourth tick): 20;
 * - EF_BLUEBODY: a third of its tick, for its first 150 ticks; EF_NEW_GRANDCROSS: an eighth, to 15 after its 150th;
 *   red light (EF_REDLIGHTBODY, EF_EARTHSHAKER_BODY): an eighth, to 25 after its 200th;
 * - the hits (EF_BLUE_HIT, EF_RED_HIT): three times its tick, for 16 ticks, set whether or not the mark is;
 * - the outlines: EF_DA_SPACE's 8 times its tick, to 200 from its 25th; the undead's, its tick, to 200 from its 200th;
 *   the undead's going (EF_UNDEADBODY_DEL), 200 less 5 times its tick, for 40 ticks;
 * - EF_JUMPBODY1 sounds at its start and, from its 11th tick, sets its phase to its tick less 10.
 * - EF_SOLAR_EXPLOSION sounds at its 5th tick and, from its 14th, sets its phase to its tick less 14.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toInt16, toUint8 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the character's marks */
const OUTLINED = 2;
const EXPLODING = 0x40;
const BLUE = 0x4000;
const JUMPING = 0x10000;
const RED = 0x40000;
const UNDEAD = 0x80000;
const MANHOLE = 0x100000;

/** what a mark sets with it: the tint's strength, the outline's alpha, or the phase */
const TINT = 'tintPhase';
const OUTLINE = 'outlineAlpha';
const PHASE = 'effectPhase';

/**
 * Each id: its mark, the ticks it marks on (all, if none), what it sets with it and to what at each tick (nothing, if
 * none), whether it sets them even when the mark is already set, and its sound and the tick it sounds at (its first,
 * if not told)
 */
export const BODY_TINTS = new Map([
	[EF.EF_BLUELIGHTBODY, { mark: BLUE, sets: TINT, to: () => 20 }],
	[EF.EF_MANHOLE, { mark: MANHOLE }],
	[EF.EF_DA_SPACE, { mark: OUTLINED, sets: OUTLINE, to: tick => (tick < 25 ? toUint8(tick * 8) : 200) }],
	[EF.EF_UNDEADBODY, { mark: UNDEAD, sets: OUTLINE, to: tick => (tick < 200 ? toUint8(tick) : 200) }],
	[EF.EF_UNDEADBODY_DEL, { mark: UNDEAD, on: tick => tick < 40, sets: OUTLINE, to: tick => toUint8(200 - tick * 5) }],
	[EF.EF_BLUEBODY, { mark: BLUE, on: tick => tick <= 150, sets: TINT, to: tick => toUint8(toInt(tick / 3)) }],
	[EF.EF_MADNESS_BLUE, { mark: BLUE, on: tick => tick % 4 === 0, sets: TINT, to: () => 20 }],
	[EF.EF_MADNESS_RED, { mark: RED, on: tick => tick % 4 === 0, sets: TINT, to: () => 20 }],
	[EF.EF_RED_HIT, { mark: RED, on: tick => tick <= 16, sets: TINT, to: tick => toUint8(tick * 3), always: true }],
	[EF.EF_BLUE_HIT, { mark: BLUE, on: tick => tick <= 16, sets: TINT, to: tick => toUint8(tick * 3), always: true }],
	[EF.EF_REDLIGHTBODY, { mark: RED, sets: TINT, to: tick => (tick <= 200 ? toUint8(f(tick * 0.125)) : 25) }],
	[EF.EF_EARTHSHAKER_BODY, { mark: RED, sets: TINT, to: tick => (tick <= 200 ? toUint8(f(tick * 0.125)) : 25) }],
	[EF.EF_NEW_GRANDCROSS, { mark: BLUE, sets: TINT, to: tick => (tick <= 150 ? toUint8(toInt(tick / 8)) : 15) }],
	[
		EF.EF_JUMPBODY1,
		{
			mark: JUMPING,
			on: tick => tick > 10,
			sets: PHASE,
			to: tick => toInt16(tick - 10),
			sound: 'effect\\T_\xc8\xb8\xc7\xc72.wav'
		}
	],
	[
		EF.EF_SOLAR_EXPLOSION,
		{
			mark: EXPLODING,
			on: tick => tick >= 14,
			sets: PHASE,
			to: tick => toInt16(tick - 14),
			sound: 'effect\\mon_\xc4\xa7\xc5\xf5\xb0\xe6.wav',
			soundAt: 5
		}
	]
]);

/** the master: marks the character each tick */
export class BodyTintEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const render = actor.render;
		if (render.flagsResetPending === 1) {
			render.flags = 0;
			render.flagsResetPending = 0;
		}
		const { mark, on, sets, to, always, sound, soundAt = 0 } = BODY_TINTS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (sound && tick === soundAt) {
			const at = this.render.position;
			at.x = render.position.x;
			at.y = render.position.y;
			at.z = render.position.z;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (!on || on(tick)) {
			if (always) {
				render.flags = (render.flags | mark) >>> 0;
				render[sets] = to(tick);
			} else if ((render.flags & mark) === 0) {
				render.flags = (render.flags + mark) >>> 0;
				if (sets) {
					render[sets] = to(tick);
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of BODY_TINTS.keys()) {
	registerRagEffect(id, BodyTintEffect);
}
