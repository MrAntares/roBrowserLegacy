/**
 * Renderer/Effects/Rag/RisingBubbles.js
 *
 * Bubbles rising off a character for a while: EF_HATED (blue, the character tinted as it starts and ends), EF_HATED2
 * (red, with its sound) and EF_SMA_READY (blue, later), 3 ids (CRagEffect's ParticleTime, its PP_PARTICLE_UP
 * primitives moved by PrimParticleUp and drawn by RenderFieldPanel: RisingOrbs' bubbles).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/RisingBubblesDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and
 * what it does to the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: every 4 ticks up to its 80th (EF_SMA_READY from its 40th to its 120th), four bubbles start within 5
 * of the character's feet, each a square 2 to 3 across facing the camera, added, that turns 5 degrees a tick as it
 * rises at its own speed (0.1 to 0.3 a tick), brightening over 10 ticks, then fading, each flashing for two ticks on
 * its way up. In the Einbroch field they are dimmer. For its first 200 ticks EF_HATED tints the character, fading the
 * tint in over its first 25 ticks and out from its 151st to its 175th.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers, per bubble: its size, where it starts and its speed.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { Orbs } from './RisingOrbs.js';

const f = Math.fround;

/** the bubbles (for RisingOrbs' Orbs): four, within 5 of the feet, 2 to 3 across, rising 0.1 a tick at least */
const BUBBLES = { count: 4, spread: 11, size: [10, 2], rise: 0.1 };

/** each id: its bubbles' colour and corners, the ticks it sends them over, and its sound, or its tint */
export const RISING_BUBBLES = new Map([
	[EF.EF_HATED, { ...BUBBLES, color: [150, 150, 250], from: 0, to: 80, tints: true }],
	[
		EF.EF_HATED2,
		{
			...BUBBLES,
			color: [250, 100, 100],
			mirrored: true,
			from: 0,
			to: 80,
			wave: 'effect\\T_\xb5\xfb\xb5\xed\xc7\xd1\xb8\xb6\xb9\xfd.wav'
		}
	],
	[EF.EF_SMA_READY, { ...BUBBLES, color: [150, 150, 250], from: 40, to: 120 }]
]);

/** the client's tint of the character's own drawing */
const TINTED = 0x4000;

/** the master: on its character, tints it or sounds, and sends bubbles every 4 ticks */
export class RisingBubblesEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const kind = RISING_BUBBLES.get(this.state.type);
		const tick = this.state.stateCnt;
		if (kind.tints && tick < 200 && (actor.render.flags & TINTED) === 0) {
			actor.render.flags = (actor.render.flags + TINTED) >>> 0;
			if (tick <= 25) {
				actor.render.tintPhase = toUint8(tick);
			}
			if (tick >= 151 && tick <= 175) {
				actor.render.tintPhase = toUint8(175 - tick);
			}
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (kind.wave && tick === 10) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(kind.wave, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick >= kind.from && tick <= kind.to && tick % 4 === 0) {
			const orbs = this.LaunchEffectPrim(PP.PP_PARTICLE_UP, vec3(0, 0, 0), Orbs);
			this.state.currentPrimitive = orbs;
			orbs.state.renderFlag = 1 | 4;
			orbs.state.duration = this.state.duration;
			orbs.render.position.x = position.x;
			orbs.render.position.y = position.y;
			orbs.render.position.z = position.z;
			orbs.start(kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of RISING_BUBBLES.keys()) {
	registerRagEffect(id, RisingBubblesEffect);
}
