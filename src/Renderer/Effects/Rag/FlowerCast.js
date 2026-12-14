/**
 * Renderer/Effects/Rag/FlowerCast.js
 *
 * The flower cast (EF_FLOWERCAST), 1 id (CRagEffect's FLOWERCAST case and TexturedSlashAir, its PP_FLOWERCAST rings
 * moved by PrimFlowerCast and drawn by Render3DCasting, CastRing.js' flower).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FlowerCastDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and the
 * caster's outline, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two rings of effect\ring_blue.tga round the caster (keeping to it), each four pale blue bands of 315
 * degrees a quarter turn apart, 4.5 to 6.5 out, leaning 50 to 85 degrees and 27 to 30 tall (CastRing.js' flower).
 * The caster is outlined, its outline coming in over the effect's first 200 frames and going over the next 200. Its
 * sound at its sixth frame.
 *
 * The effect counts frames (the client's idle list), clearing its caster's flags only on ticks.
 *
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

/** the flag that the caster is outlined */
const OUTLINED = 0x800;

export class FlowerCastEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const frame = this.state.stateCnt;
		const at = this.render.position;
		if (frame === 5) {
			[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\T_\xbe\xc8\xb6\xf4\xc7\xd1\xb8\xb6\xb9\xfd.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if ((actor.render.flags & OUTLINED) === 0) {
			actor.render.flags = (actor.render.flags + OUTLINED) >>> 0;
			if (frame < 200) {
				actor.render.outlineAlpha = toUint8(frame);
			} else if (frame < 400) {
				actor.render.outlineAlpha = toUint8(400 - frame);
			}
		}
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		if (frame === 0) {
			for (const phase of [0, 1]) {
				const rings = this.LaunchEffectPrim(PP.PP_FLOWERCAST, vec3(0, 0, 0), CastRings);
				this.state.currentPrimitive = rings;
				rings.state.renderFlag = 1 | 4;
				rings.state.duration = this.state.duration;
				rings.flower('effect\\ring_blue.tga', phase);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_FLOWERCAST, FlowerCastEffect);
