/**
 * Renderer/Effects/Rag/SlashFan.js
 *
 * Fans of glowing particles curling round a character as its energy is drained: EF_ENERGYDRAIN3 (green), EF_PEONG_BLACK
 * (white) and EF_ENERGYDRAIN_BLACK (dark), 3 ids (CRagEffect's SonicSlashFan, its PP_3DPARTICLESPLINE primitives
 * moved by Prim3DParticleSpline and drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SlashFanDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with what it does to
 * the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on each of its first 5 ticks, three particles (the sprite 이펙트\particle1, a frame every 4 ticks
 * over and over), each with a trail of its last 6 places (dimmer and smaller towards the tail), set off 10 above
 * where the effect began, facing a point within 3 of it: they fall back away from it, slowing, and curl aside, one
 * each way and one straight up, for 60 ticks. Each is 1 to 1.5 big and of its own shade: pale green, white or dark
 * grey. From its 50th tick to its 80th, the effect lights the character blue, paling.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices. Random numbers,
 * per particle: the point it faces, its shade and its size.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { SplineParticle } from './SplineParticle.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** each id: its particles' shade, drawn per particle as [red, green, blue] */
export const SLASH_FANS = new Map([
	[EF.EF_ENERGYDRAIN3, () => [random(81) + 160, 255, random(81) + 160]],
	[
		EF.EF_PEONG_BLACK,
		() => {
			const grey = random(55) + 200;
			return [grey, grey, grey];
		}
	],
	[
		EF.EF_ENERGYDRAIN_BLACK,
		() => {
			const grey = random(100) + 20;
			return [grey, grey, grey];
		}
	]
]);

/** the particle's sprite (이펙트\particle1 in the client's code page) */
export const SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle1';

/** the master: where it began; three particles on each of its first 5 ticks, and the character lit for a while */
export class SlashFanEffect extends Effect {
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
		const tick = this.state.stateCnt;
		if (tick <= 4) {
			const at = this.render.position;
			for (const roll of [-90, 0, 90]) {
				const particle = this.LaunchEffectPrim(PP.PP_3DPARTICLESPLINE, vec3(0, 0, 0), SplineParticle);
				this.state.currentPrimitive = particle;
				particle.state.duration = 60;
				// (the client's arguments are drawn last first)
				const z = f(f(random(7) + at.z) - 3);
				const x = f(f(random(7) + at.x) - 3);
				particle.fling({ toward: [x, z], offset: [0, -10, 0], fall: 2, curl: -2, roll });
				particle.state.color = SLASH_FANS.get(this.state.type)();
				particle.state.size = f(f(random(6) * f(0.1)) + 1);
				particle.SetSpriteName(`${SPRITE}.spr`);
				particle.SetActionName(`${SPRITE}.act`);
				particle.trail(7);
			}
		}
		if (tick >= 50 && tick <= 80) {
			if ((actor.render.flags & 8) === 0) {
				actor.render.flags = (actor.render.flags + 8) >>> 0;
			}
			const pale = toInt((125 - tick) * 2);
			actor.SetColor(-1, pale, pale, 250);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SLASH_FANS.keys()) {
	registerRagEffect(id, SlashFanEffect);
}
