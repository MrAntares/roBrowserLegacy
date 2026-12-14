/**
 * Renderer/Effects/Rag/AcidDemon.js
 *
 * Acid Demonstration's wall (EF_ACIDDEMON), 1 id (its own CRagEffect case and TexturedFireWall, its PP_ACIDDEMON
 * rings moved by PrimAcidDemon and drawn by Render3DCasting, CastRing.js' acid).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/AcidDemonDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and its
 * message, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a wall of effect\ring_black.tga (magenta, tint 13) where the character stood at its first tick,
 * three bands of 315 degrees a quarter turn apart, 2.4 to 3 out, leaning 70, 57 and 45 degrees and 25, 22 and 19 tall,
 * and a whole one inside, 2.2 out and upright, 30 tall; they turn, rise over 90 ticks, brighten to 80 for 20 ticks and
 * dim out from their 40th (CastRing.js' corrode). The fire wall's sound at once, where the effect was before it moved
 * to the character; at its fifth tick it shakes the screen (the game mode's message 122).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: each band's turn, each tick.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

export class AcidDemonEffect extends Effect {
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
		if (this.state.stateCnt === 5) {
			rt.g_modeMgr.GetGameMode().SendMsg(122, 0, 0, 0, 0);
		}
		if (this.state.stateCnt === 0) {
			const at = this.render.position;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\EF_FireWall.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
			[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
			const wall = this.LaunchEffectPrim(PP.PP_ACIDDEMON, vec3(0, 0, 0), CastRings);
			this.state.currentPrimitive = wall;
			wall.state.renderFlag = 1 | 4;
			wall.state.duration = this.state.duration;
			wall.acid('effect\\ring_black.tga');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_ACIDDEMON, AcidDemonEffect);
