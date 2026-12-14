/**
 * Renderer/Effects/Rag/QuadRings.js
 *
 * Four rings round a character: Defender's (EF_DEFENDER, black) and Reflect Shield's (EF_REFLECTSHIELD, yellow),
 * 2 ids (CRagEffect's QuadRingStack, its PP_3DCASTING_2 primitive drawn by Render3DCasting, CastRings' bands).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/QuadRingsDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: four bands standing straight up round the character, 8 to 7.7 out and 40 to 37 high, each a little
 * inside and under the one before, white and blended, turning (1 or 2 degrees a tick) and waving (30% of their height
 * at the middle, each at its own pace); they brighten 1 a tick to 80 and fade 5 a tick over the effect's last 20.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine table.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

/** each band: how high, turned and far out */
const BANDS = [
	[40, 180, 8],
	[39, 270, 7.9],
	[38, 0, 7.8],
	[37, 90, 7.7]
];

/** each id: its texture */
export const QUAD_RINGS = new Map([
	[EF.EF_DEFENDER, 'effect\\ring_black.tga'],
	[EF.EF_REFLECTSHIELD, 'effect\\ring_yellow.tga']
]);

/** the four bands */
export class QuadRingSet extends CastRings {
	/** @param {string} texture */
	raise(texture) {
		// the client's size 0: white, blended
		this.tint = 0;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = BANDS.map(([high, rotStart, distance]) => ({
			life: 1,
			process: 0,
			fullDisplayAngle: 360,
			maxHeight: f(high),
			rotStart,
			alphaB: 0,
			alphaT: 0,
			distance: f(distance),
			riseAngle: 90,
			height: new Array(21).fill(0)
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		this.bands.forEach((ring, index) => {
			ring.process += 1;
			ring.rotStart = toInt16(ring.rotStart + (index % 2 === 0 ? 1 : 2));
			if (ring.rotStart >= 360) {
				ring.rotStart = toInt16(ring.rotStart - 360);
			}
			if (ring.process < this.state.duration - 20) {
				if (ring.process < 100) {
					ring.alphaB = Math.min(80, toInt16(ring.alphaB + 1));
				}
			} else {
				ring.alphaB = Math.max(0, toInt16(ring.alphaB - 5));
			}
			const wave = index * 45 < 90 ? ring.process + index * 90 : (ring.process + index * 45) * 2;
			for (let sample = 0; sample < 21; sample++) {
				const high = f(ring.maxHeight * sine(sample * 9));
				ring.height[sample] = f(f(f(high * f(0.3)) * sine(wave % 360)) + high);
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}
}

/** the master: it follows its character; the rings at its first tick */
export class QuadRingsEffect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const rings = this.LaunchEffectPrim(PP.PP_3DCASTING_2, vec3(0, 0, 0), QuadRingSet);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.raise(QUAD_RINGS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of QUAD_RINGS.keys()) {
	registerRagEffect(id, QuadRingsEffect);
}
