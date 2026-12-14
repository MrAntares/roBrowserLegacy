/**
 * Renderer/Effects/Rag/Peong.js
 *
 * Puffs of smoke bursting out round where something pops in or out: EF_PEONG (at its 35th tick, with white specks
 * rising) and EF_MOVE_COORDINATE (at once, with Storm Kick's pale blue specks), 2 ids (CRagEffect's TexturedScatterArc,
 * its PP_PEONG primitives moved by PrimPeong and drawn by RenderPeong, and WhiteLightTrail, StormLight's Specks).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PeongDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, where the effect was made: 30 primitives of specks (StormLight's), then for each quarter of the turn
 * four primitives of puffs (effect\peong1.tga, peong2, peong3 and peong2 again), each of four puffs facing the camera,
 * 2.5 to 4.5 across, blended. A puff starts 4 out and 4 up, heading out at an angle within its quarter; it waits up
 * to 10 ticks, then for 90 ticks drifts out 0.03 a tick as it rises and falls back once (1.5 at the top, 2 degrees of
 * its arc a tick), brightening 2 a tick for 25 ticks and from its 71st fading 1 a tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand(). Random numbers, per puff: its size, its heading, its wait, and four the client never reads.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { BLENDED, teiRect } from './TeiRect.js';
import { SPECKS, Specks } from './StormLight.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** how far a puff drifts out a tick, and a fiftieth of how high it rises */
const DRIFT = f(0.03);

/** four puffs */
export class Puffs extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.puffs = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} quarter the first heading of their quarter
	 */
	burst(texture, quarter) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.puffs = [0, 1, 2, 3].map(() => {
			const size = f(f(random(11) * f(0.2)) + f(2.5));
			let heading = toInt16(random(90) + quarter);
			if (heading >= 360) {
				heading = toInt16(heading - 360);
			}
			const process = -random(11);
			// (four angles the client draws for them and never reads)
			for (let unread = 0; unread < 4; unread++) {
				random(360);
			}
			return { size, heading, process, at: vec3(f(cosine(heading) * 4), 0, f(sine(heading) * 4)), alpha: 0 };
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const puff of this.puffs) {
			if (++puff.process <= 0) {
				continue;
			}
			if (puff.process <= 90) {
				puff.at.x = f(puff.at.x + f(cosine(puff.heading) * DRIFT));
				puff.at.z = f(puff.at.z + f(sine(puff.heading) * DRIFT));
				puff.at.y = f(-4 - f(f(sine(puff.process * 2) * DRIFT) * 50));
			}
			if (puff.process <= 25) {
				puff.alpha = toInt16(puff.alpha + 2);
			}
			if (puff.process > 70) {
				puff.alpha = Math.max(0, toInt16(puff.alpha - 1));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const origin = this.render.position;
		for (const puff of this.puffs) {
			const corners = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(cosine(angle) * puff.size), 0, f(sine(angle) * puff.size));
				towardScreen(point, this.yaw, this.pitch);
				const x = f(point.x + puff.at.x);
				const y = f(point.y + puff.at.y);
				const z = f(point.z + puff.at.z);
				return vec3(f(x + origin.x), f(y + origin.y), f(z + origin.z));
			});
			teiRect(this, corners, puff.alpha, [255, 255, 255], BLENDED, out);
		}
	}
}

const PUFFS = ['effect\\peong1.tga', 'effect\\peong2.tga', 'effect\\peong3.tga', 'effect\\peong2.tga'];

/** per id: the tick it bursts at, and its specks */
const PEONGS = new Map([
	[EF.EF_PEONG, { tick: 35, specks: SPECKS.white }],
	[EF.EF_MOVE_COORDINATE, { tick: 0, specks: SPECKS.pale }]
]);

/** the master: at its tick, the specks and the puffs, where it was made */
export class PeongEffect extends Effect {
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
		const { tick, specks } = PEONGS.get(this.state.type);
		if (this.state.stateCnt === tick) {
			for (let index = 0; index < 30; index++) {
				this.launch(PP.PP_PEONGUP, Specks).scatter('effect\\whitelight.tga', specks);
			}
			for (let quarter = 0; quarter < 4; quarter++) {
				for (const texture of PUFFS) {
					this.launch(PP.PP_PEONG, Puffs).burst(texture, quarter * 90);
				}
			}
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

export const PEONG_IDS = [...PEONGS.keys()];

for (const id of PEONG_IDS) {
	registerRagEffect(id, PeongEffect);
}
