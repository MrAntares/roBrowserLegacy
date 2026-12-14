/**
 * Renderer/Effects/Rag/EnergyDrain.js
 *
 * Particles flung from a character towards (or away from) the one it drains: EF_BLOODDRAIN and EF_BLOODDRAIN2 (red),
 * EF_ENERGYDRAIN (blue) and EF_ENERGYDRAIN2 (pale green, lighting the character blue for a moment), 4 ids
 * (CRagEffect's RedParticleSpray, BloodDrain and EnergyDrain2, their PP_3DPARTICLESPLINE primitives moved by
 * Prim3DParticleSpline and drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/EnergyDrainDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with what it does to
 * the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on its first tick, three particles (one for EF_BLOODDRAIN2) of the sprite 이펙트\particle1 with their
 * trails (SplineParticle), set off 10 above the effect, curling aside one each way and one straight up (EF_BLOODDRAIN2:
 * aside), for 60 ticks:
 * - the blood and energy drains' face the effect's target and cover the way to it in half that time;
 * - EF_ENERGYDRAIN2's set off from the target instead, facing away from it, and cover half the way.
 * They are 1.7 big (EF_ENERGYDRAIN2's: 1.5 to 2, each its own pale green). From its 55th tick to its 65th,
 * EF_ENERGYDRAIN2 lights the character blue.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices. Random numbers:
 * EF_ENERGYDRAIN2's particles' colours and sizes.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { SPRITE } from './SlashFan.js';
import { SplineParticle } from './SplineParticle.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** each id: its particles' rolls, colour and size (drawn per particle) and whether they set off from the target */
export const ENERGY_DRAINS = new Map([
	[EF.EF_BLOODDRAIN, { rolls: [-90, 0, 90], look: () => [[250, 100, 100], f(1.7)] }],
	[EF.EF_BLOODDRAIN2, { rolls: [-90], look: () => [[250, 100, 100], f(1.7)] }],
	[EF.EF_ENERGYDRAIN, { rolls: [-90, 0, 90], look: () => [[100, 100, 250], f(1.7)] }],
	[
		EF.EF_ENERGYDRAIN2,
		{
			rolls: [-90, 0, 90],
			away: true,
			look: () => {
				const red = random(81) + 160;
				const green = random(81) + 160;
				return [[red, green, 255], f(f(random(6) * f(0.1)) + 1.5)];
			}
		}
	]
]);

/** the master: its particles on its first tick; EF_ENERGYDRAIN2 lights the character for a while */
export class EnergyDrainEffect extends Effect {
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
		const drain = ENERGY_DRAINS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (tick === 0) {
			for (const roll of drain.rolls) {
				this.fling(drain, roll);
			}
		}
		if (drain.away && tick >= 55 && tick <= 65) {
			if ((actor.render.flags & 1) === 0) {
				actor.render.flags = (actor.render.flags + 1) >>> 0;
			}
			actor.SetColor(-1, 100, 100, 255);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	fling(drain, roll) {
		const particle = this.LaunchEffectPrim(PP.PP_3DPARTICLESPLINE, vec3(0, 0, 0), SplineParticle);
		this.state.currentPrimitive = particle;
		particle.state.duration = 60;
		const at = this.render.position;
		const target = this.state.deltaPos;
		if (drain.away) {
			// from the target, half the way, away from it
			const x = f(target.x - at.x);
			const z = f(target.z - at.z);
			particle.fling({
				offset: [x, -10, z],
				reach: [f(target.x - f(x * 0.5)), f(target.z - f(z * 0.5))],
				toward: [f(f(at.x + at.x) - target.x), f(f(at.z + at.z) - target.z)],
				fall: 2,
				curl: -2,
				roll
			});
		} else {
			particle.fling({
				offset: [0, -10, 0],
				reach: [target.x, target.z],
				toward: [target.x, target.z],
				fall: 2,
				curl: -2,
				roll
			});
		}
		const [color, size] = drain.look();
		particle.state.color = color;
		particle.state.size = size;
		particle.SetSpriteName(`${SPRITE}.spr`);
		particle.SetActionName(`${SPRITE}.act`);
		particle.trail(7);
	}
}

for (const id of ENERGY_DRAINS.keys()) {
	registerRagEffect(id, EnergyDrainEffect);
}
