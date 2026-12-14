/**
 * Renderer/Effects/Rag/BottomDust.js
 *
 * Spinning squares of dust or fire on the ground under a character, with white ripples spreading from it: a whirl of
 * dust (EF_BOTTOM_ANI) and three of flame (EF_BOTTOM_BLOODYLUST), 2 ids (CRagEffect's TorchDustRing, its
 * PP_TEXTURE_SPIN primitive drawn by RenderGroundSquare, MapWaterBelow's WaterPool; and WhiteRingRipple's rings,
 * CastRing's).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/BottomDustDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square 18 from its middle to its corners (breathing between 0.8 and 1.0 of that), 2 above the
 * character's feet, added at 200, turning 6 degrees a tick, its breath 3; its picture a frame every 4 ticks, over
 * and over: effect\\dust01 to 09, or for the flames three of effect\\torch_red01 to 13, a third of a turn apart.
 * Every 100 ticks, a white ripple's rings (effect\\ring_white.tga; pace 4, tinted 8 for the dust and 6 for the flames).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { WaterPool } from '../Emitter/MapWaterBelow.js';
import { CastRings } from './CastRing.js';
import { ADDED } from './TeiRect.js';

/** per id: the squares' pictures (a name with the frame's number, and how many frames), their turns, and the ripple's tint */
export const BOTTOM_DUSTS = new Map([
	[EF.EF_BOTTOM_ANI, { picture: ['effect\\dust', 9], turns: [0], ripple: 8 }],
	[EF.EF_BOTTOM_BLOODYLUST, { picture: ['effect\\torch_red', 13], turns: [0, 120, 240], ripple: 6 }]
]);

/** a square, turning */
export class DustSquare extends WaterPool {
	/**
	 * @param {Array} picture [name, frames]
	 * @param {number} turn
	 */
	whirl([name, frames], turn) {
		this.textures = Array.from({ length: frames }, (_, index) =>
			rt.g_texMgr.Load(`${name}${String(index + 1).padStart(2, '0')}.bmp`, 0, 0, 1, 0)
		);
		this.size = 18;
		this.turn = turn;
		this.swell = toInt16(Math.max(rt.rand() % 360, 0));
		this.spins = true;
		this.blend = ADDED;
	}
}

/** the master: it follows its character; the squares at its first tick, a ripple every 100 */
export class BottomDustEffect extends Effect {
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
		const kind = BOTTOM_DUSTS.get(this.state.type);
		if (this.state.stateCnt === 0) {
			for (const turn of kind.turns) {
				const square = this.LaunchEffectPrim(PP.PP_TEXTURE_SPIN, vec3(0, 0, 0), DustSquare);
				this.state.currentPrimitive = square;
				square.state.renderFlag = 1 | 4;
				square.state.duration = this.state.duration;
				square.whirl(kind.picture, turn);
			}
		}
		if (this.state.stateCnt % 100 === 0) {
			const rings = this.LaunchEffectPrim(PP.PP_PORTAL, vec3(0, 0, 0), CastRings);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.ripple(kind.ripple, 4, 'effect\\ring_white.tga');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of BOTTOM_DUSTS.keys()) {
	registerRagEffect(id, BottomDustEffect);
}
