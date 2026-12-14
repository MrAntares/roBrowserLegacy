/**
 * Renderer/Effects/Rag/SoulStrike.js
 *
 * The Mage's Soul Strike: ghostly bolts curling from the caster to the target, one for each hit, EF_SOULSTRIKE (white)
 * and EF_SOULSTRIKE2 (another sprite), and the Water Ball that curls the same way (EF_WATERBALL2), 3 ids (CRagEffect's
 * SoulStrike and WaterBall2, their PP_3DPARTICLESPLINE primitives moved by Prim3DParticleSpline and drawn by
 * RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SoulStrikeDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, sounds included, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: one bolt per hit (the effect's count, 1 to 7; none for another count), the first on the effect's 6th
 * tick and the next every 11 ticks, each with the Soul Strike sound: a sprite (이펙트\particle1, or particle5 for
 * EF_SOULSTRIKE2) 2.75 big with a trail of its last 11 places (SplineParticle), set off 10 above the effect, facing
 * the target and covering the way to it in 40 ticks, falling back and curling aside: a single bolt by a degree, two
 * one each way, more fanned out from one side to the other. EF_WATERBALL2 sends one such bolt as it starts, the
 * sprite 이펙트\Waterball 0.75 big, not curled aside, with its own sound.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices. No random numbers
 * are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { SplineParticle } from './SplineParticle.js';

const f = Math.fround;

/** the client's sprite folder (이펙트) */
const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';

const SOUND = 'effect\\EF_SoulStrike.wav';

/** each id's sprite (no extension), sound and size; once: one bolt as it starts, not curled aside */
export const SOUL_STRIKES = new Map([
	[EF.EF_SOULSTRIKE, { sprite: `${EFFECT}particle1`, sound: SOUND, size: 2.75 }],
	[EF.EF_SOULSTRIKE2, { sprite: `${EFFECT}particle5`, sound: SOUND, size: 2.75 }],
	[
		EF.EF_WATERBALL2,
		{ sprite: `${EFFECT}Waterball`, sound: 'effect\\wizard_waterball_chulung.wav', size: 0.75, once: true }
	]
]);

/** hits → [the first bolt's roll less a step, the step between bolts' rolls] */
const FANS = new Map([
	[1, [0, 1]],
	[2, [-90, 180]],
	[3, [-90, 90]],
	[4, [-90, 60]],
	[5, [-90, 45]],
	[6, [-90, 30]],
	[7, [-90, 25]]
]);

/** the master: a bolt every 11 ticks from its 6th, one per hit */
export class SoulStrikeEffect extends Effect {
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
		const kind = SOUL_STRIKES.get(this.state.type);
		if (kind.once) {
			if (this.state.stateCnt === 0) {
				this.strike(0, kind);
			}
		} else {
			const [base, step] = FANS.get(this.state.count) || [0, 0];
			const hits = FANS.has(this.state.count) ? this.state.count : 0;
			const tick = this.state.stateCnt + 5;
			const bolt = toInt(tick / 11);
			if (tick % 11 === 0 && bolt <= hits) {
				this.strike(base + bolt * step, kind);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	strike(roll, kind) {
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const at = this.render.position;
		rt.g_soundMgr.PlayWave(kind.sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		const bolt = this.LaunchEffectPrim(PP.PP_3DPARTICLESPLINE, vec3(0, 0, 0), SplineParticle);
		this.state.currentPrimitive = bolt;
		bolt.state.duration = 40;
		const target = this.state.deltaPos;
		bolt.fling({
			offset: [0, -10, 0],
			reach: [target.x, target.z],
			whole: true,
			toward: [target.x, target.z],
			fall: 3.5,
			curl: -2,
			roll
		});
		bolt.state.size = kind.size;
		bolt.SetSpriteName(`${kind.sprite}.spr`);
		bolt.SetActionName(`${kind.sprite}.act`);
		bolt.trail(12);
	}
}

for (const id of SOUL_STRIKES.keys()) {
	registerRagEffect(id, SoulStrikeEffect);
}
