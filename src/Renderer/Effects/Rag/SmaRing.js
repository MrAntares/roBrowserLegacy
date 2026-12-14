/**
 * Renderer/Effects/Rag/SmaRing.js
 *
 * The comet trails' rings (EF_SMA2, EF_SMA_BLACK2), 2 ids (CRagEffect's TexturedBlueRing and BlueRingStack, their
 * PP_SMA2 primitive drawn by RenderSMA2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SmaRingDiff.test.js checks it against
 * the reference port of its CRagEffect cases, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: where the trail (Sma.js) was when it launched them (the effect's deltaPos), three open rings of
 * effect\ring_blue.tga, each 315 degrees of a circle in 21 steps, the texture's width along it: 3.4, 3.6 and 3.8 out
 * (a whole unit less when the trail said so, its deltaPos2.y not 0), a quarter turn apart and turning 3, 4 and 5
 * degrees a tick. Each is a wall leaning out (55, 50 and 45 degrees up) whose height along the ring follows a half
 * sine, up to 13, 11 and 9 at its middle, rising over 90 ticks. They brighten 5 a tick to 180 (for 40 ticks) and fade
 * 5 a tick over the effect's last 40; a trail older than 50 ticks (deltaPos2.x) dims them to 200 less 5 for each tick
 * past. EF_SMA2's are pale blue (90, 90, 255), added; EF_SMA_BLACK2's grey (70, 70, 70) and blended whatever the
 * master's colour channels say. They stay where they were launched.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, ALWAYS_BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the points along a ring, and so the steps of its texture */
const POINTS = 21;
/** a ring's 315 degrees in steps of 15 (the client's 315 / 20, whole), the last step drawn with the last point twice */
const STEP = 15;
const OPEN = 315;

/** per id: the rings' colour and blend */
const LOOKS = new Map([
	[EF.EF_SMA2, { color: [90, 90, 255], blend: ADDED, stacked: false }],
	[EF.EF_SMA_BLACK2, { color: [70, 70, 70], blend: ALWAYS_BLENDED, stacked: true }]
]);

/** the three rings */
export class Rings extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.look = null;
		/** each ring: { process, turn, distance, rise, peak, alpha, heights } */
		this.rings = [];
		this.triangles = Array.from({ length: 3 * (POINTS + 1) * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} look the id's (LOOKS')
	 * @param {boolean} tight the trail's tighter rings
	 */
	lay(look, tight) {
		this.texture = rt.g_texMgr.Load('effect\\ring_blue.tga', 0, 0, 1, 0);
		this.look = look;
		this.rings = [0, 1, 2].map(index => ({
			process: 0,
			turn: index * 90,
			// (EF_SMA2's are written out, EF_SMA_BLACK2's stacked a fifth apart: 3.6 one way, a hair over the other)
			distance: look.stacked
				? f(f(index * f(0.2)) + (tight ? f(2.4) : f(3.4)))
				: f([tight ? 2.4 : 3.4, tight ? 2.6 : 3.6, tight ? 2.8 : 3.8][index]),
			rise: (11 - index) * 5,
			peak: 13 - index * 2,
			alpha: 0,
			heights: new Array(POINTS).fill(0)
		}));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const { duration, deltaPos2 } = this.state;
		this.rings.forEach((ring, index) => {
			const process = ++ring.process;
			ring.turn = toInt16(ring.turn + 3 + index);
			if (ring.turn > 359) {
				ring.turn = toInt16(ring.turn - 360);
			}
			if (process >= duration - 40) {
				ring.alpha = Math.max(0, toInt16(ring.alpha - 5));
			} else if (process < 40) {
				ring.alpha = Math.min(180, toInt16(ring.alpha + 5));
			}
			if (deltaPos2.x > 50) {
				const limit = f(200 - f(f(deltaPos2.x - 50) * 5));
				if (limit < ring.alpha) {
					ring.alpha = toInt16(limit);
				}
				if (ring.alpha < 0) {
					ring.alpha = 0;
				}
			}
			// (the client also stops each height once over its peak, which it never is)
			if (process < 91) {
				for (let point = 0; point < POINTS; point++) {
					// (the client keeps any below 0 at 0; the half sine has none)
					ring.heights[point] = f(f(sine(point * 9) * ring.peak) * sine(process));
				}
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.state.deltaPos;
		const { color, blend } = this.look;
		for (const ring of this.rings) {
			const cs = cosine(ring.rise);
			const sn = sine(ring.rise);
			let previous = null;
			for (let count = 0, order = 0; count <= OPEN; count += STEP) {
				const angle = (count + ring.turn) % 360;
				const across = cosine(angle);
				const along = sine(angle);
				const foot = vec3(f(across * ring.distance), 0, f(along * ring.distance));
				const out1 = f(cs * ring.heights[order]);
				const top = vec3(
					f(foot.x + f(across * out1)),
					-f(sn * ring.heights[order]),
					f(foot.z + f(along * out1))
				);
				const place = point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
				const [bottom, up] = [place(foot), place(top)];
				if (order > 0) {
					const window = [f((order - 1) / POINTS), f(order / POINTS), 0, 1];
					teiRect(this, [previous[0], bottom, up, previous[1]], ring.alpha, color, blend, out, false, window);
				}
				order = Math.min(order + 1, POINTS - 1);
				previous = [bottom, up];
			}
		}
	}
}

/** the master: lays the rings at its first tick */
export class SmaRingEffect extends Effect {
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
			const rings = this.LaunchEffectPrim(PP.PP_SMA2, vec3(0, 0, 0), Rings);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			const { deltaPos, deltaPos2 } = this.state;
			for (const [to, from] of [
				[rings.state.deltaPos, deltaPos],
				[rings.state.deltaPos2, deltaPos2]
			]) {
				[to.x, to.y, to.z] = [from.x, from.y, from.z];
			}
			rings.lay(LOOKS.get(this.state.type), deltaPos2.y !== 0);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const RING_IDS = [...LOOKS.keys()];

for (const id of RING_IDS) {
	registerRagEffect(id, SmaRingEffect);
}
