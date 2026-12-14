/**
 * Renderer/Effects/Rag/Portal.js
 *
 * The portals' ring clouds (EF_PORTAL2, blue and violet, and EF_PORTAL3, red and pink): 2 ids (CRagEffect's
 * VioletRingCloud, of CastRing's rings, PP_HEAL and PP_PORTAL, and StormKick's arcs, PP_WIND).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PortalDiff.test.js checks it against
 * the reference port of its CRagEffect cases, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, each for the effect's time:
 * - at once, three columns of magic_violet.tga (ring_red.tga for EF_PORTAL3), 50 tall, 4, 3 and 2 out from the
 *   effect, each at a random turn, their heights swinging round them, brightening over their first 15 ticks;
 * - a tick on, the effect moves to its character, and a ripple of ring_blue.tga (ring_red.tga) begins there: three
 *   low bands, 10 ticks apart, spreading from the middle and fading past 7 out, over and over; EF_PORTAL3's are 20
 *   ticks apart and close in from 14 out instead, fading within 7;
 * - a tick after that, four still arcs of cloud11.tga, 30 degrees wide a quarter turn apart, 9, 7.5, 6 and 4.5 out
 *   and 1.5, 3.5, 5.5 and 7.5 up, turning 5 degrees a tick as they open to 120, brightening over their first 11.
 * The rings are tinted blue (EF_PORTAL3 pink), all of them added.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables;
 * the random numbers are the client's, drawn in its order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';
import { Burst } from './StormKick.js';

/** each id's ring kind: 0, blue, or 3, red, closing */
export const PORTALS = new Map([
	[EF.EF_PORTAL2, 0],
	[EF.EF_PORTAL3, 3]
]);

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the master: raises its rings over its first three ticks */
export class PortalEffect extends Effect {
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
		const kind = PORTALS.get(this.state.type);
		const red = kind === 3;
		// the client's tint is its primitives' size
		const tint = red ? 10 : 4;
		const tick = this.state.stateCnt;
		if (tick === 0) {
			const columns = [4, 3, 2].map(distance => ({
				rotStart: toInt16(random(360)),
				maxHeight: 50,
				distance,
				alphaT: 1400,
				kind: 1
			}));
			this.launch(PP.PP_HEAL, CastRings).pulse(
				tint,
				red ? 'effect\\ring_red.tga' : 'effect\\magic_violet.tga',
				columns
			);
		}
		if (tick === 1) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			this.launch(PP.PP_PORTAL, CastRings).ripple(
				tint,
				kind,
				red ? 'effect\\ring_red.tga' : 'effect\\ring_blue.tga',
				red ? 20 : 10
			);
		}
		if (tick === 2) {
			this.launch(PP.PP_WIND, Burst).burst(red ? 'portal3' : 'portal');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

for (const id of PORTALS.keys()) {
	registerRagEffect(id, PortalEffect);
}
