/**
 * Renderer/Effects/Rag/TeleportRings.js
 *
 * The teleport's rising rings (EF_TELEPORTATION2), 1 id (CRagEffect's TeleportRings, its PP_TELEPORTATION2 primitive
 * drawn by Render3DCasting, CastRings' bands).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TeleportRingsDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: where the character was, four bands of effect\\Magic_Violet.tga, tinted blue and added, ever
 * wider (1.5 to 5 out) and lower (100 to 15 high) and fainter (100 to 40), standing almost straight up, each turning
 * (5, 4, 3, 2 degrees a tick). They rise and sink again over 90 ticks (a sine), waving round as they do (30% of their
 * height); from tick 68 they fade 1 a tick, and from 90 10 a tick. The teleport sound plays at the start.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt8, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

/** each band: how high, turned, bright, far out and leaning */
const BANDS = [
	[100, 180, 100, 1.5, 90],
	[70, 270, 80, 3, 89],
	[40, 0, 60, 4, 88],
	[15, 90, 40, 5, 87]
];

/** the rings */
export class TeleportRingSet extends CastRings {
	/** @param {string} texture */
	raise(texture) {
		// the client's size 4: blue, added
		this.tint = 4;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = BANDS.map(([high, rotStart, alphaB, distance, riseAngle]) => ({
			life: 1,
			process: 0,
			fullDisplayAngle: 360,
			maxHeight: f(high),
			rotStart,
			alphaB,
			alphaT: 0,
			distance: f(distance),
			riseAngle,
			height: new Array(21).fill(0),
			top: toInt8(high),
			sinking: false
		}));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.bands.forEach((ring, index) => {
			ring.process += 1;
			ring.rotStart = toInt16(ring.rotStart + (5 - index));
			if (ring.rotStart >= 360) {
				ring.rotStart = toInt16(ring.rotStart - 360);
			}
			const half = ring.process * 2;
			if (!ring.sinking) {
				if (half < 180) {
					if (half > 134) {
						ring.alphaB = Math.max(0, toInt16(ring.alphaB - 1));
					}
				} else {
					ring.sinking = true;
				}
				ring.maxHeight = f(ring.top * sine(half));
			} else {
				ring.alphaB = Math.max(0, toInt16(ring.alphaB - 10));
			}
			const wave = index * 90 < 180 ? ring.process + index * 90 : (ring.process + index * 30) * 3;
			for (let value = 0; value < 21; value++) {
				const sway = f(f(f(sine(value * 9) * ring.maxHeight) * f(0.3)) * sine(wave % 360));
				ring.height[value] = f(ring.maxHeight + sway);
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}
}

/** the master: at its first tick, where its character is, it sounds and raises the rings */
export class TeleportRingsEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const sound = 'effect\\EF_Teleportation.wav';
			rt.g_soundMgr.PlayWave(sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			const rings = this.LaunchEffectPrim(PP.PP_TELEPORTATION2, vec3(0, 0, 0), TeleportRingSet);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.raise('effect\\Magic_Violet.tga');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_TELEPORTATION2, TeleportRingsEffect);
