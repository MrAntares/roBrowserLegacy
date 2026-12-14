/**
 * Renderer/Effects/Rag/FoldingRibbon.js
 *
 * The scroll's folding ribbons (EF_SELFSCROLL), 1 id (CRagEffect's TexturedDoubleSpiral, its PP_FOLDING_RIBBON
 * primitives moved by PrimFramePhase and drawn by RenderFoldingRibbon).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FoldingRibbonDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: sixteen ribbons of effect\shockwave_c.bmp lying flat 5 above the caster, 45 degrees apart (eight at the
 * effect's first tick, eight at its second, a half turn on), each a band 24 long standing 12 out from the middle,
 * bending 20 degrees and running on 32 (its outer edge 40) twice, so that it curls round. The texture slides along
 * it, wrapping: the wider ones (21 across, dark blue (30, 30, 255), alpha 255) by 0.015 of its length a tick, the
 * narrower (12 across, pale blue (155, 155, 255), alpha 205) by 0.01. Added; they keep to the caster.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** four ribbons */
export class Ribbons extends Primitive {
	constructor() {
		super();
		this.texture = null;
		/** half its width */
		this.width = 6;
		this.alpha = 205;
		this.shade = 155;
		/** how far the texture slides a tick */
		this.slide = 0;
		/** each ribbon: { process, turn, phase } */
		this.ribbons = [];
		this.triangles = Array.from({ length: 4 * 6 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {boolean} wide the wider, darker ones
	 * @param {number} first the first ribbon's place, in eighths of a turn
	 */
	lay(wide, first) {
		this.texture = rt.g_texMgr.Load('effect\\shockwave_c.bmp', 0, 0, 1, 0);
		this.width = wide ? f(10.5) : 6;
		this.alpha = wide ? 255 : 205;
		this.shade = wide ? 30 : 155;
		this.slide = wide ? f(0.015) : f(0.01);
		this.ribbons = [0, 1, 2, 3].map(index => ({ process: 0, turn: toInt16((first + index) * 45), phase: 0 }));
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
		for (const ribbon of this.ribbons) {
			if (++ribbon.process <= 0) {
				continue;
			}
			ribbon.phase = f(this.slide + ribbon.phase);
			if (ribbon.phase >= 1) {
				ribbon.phase = f(ribbon.phase - 1);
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
		const at = this.render.position;
		const color = [this.shade, this.shade, 255];
		const quad = (corners, window) =>
			teiRect(
				this,
				corners.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z))),
				this.alpha,
				color,
				ADDED,
				out,
				false,
				window
			);
		for (const { turn, phase } of this.ribbons) {
			const width = this.width;
			const cs = cosine(turn);
			const sn = sine(turn);
			// the band stands 12 out, a quarter turn on
			const out12 = turn + (turn >= 270 ? -270 : 90);
			const place = (x, z) =>
				vec3(
					f(f(f(x * cs) - f(z * sn)) + f(cosine(out12) * 12)),
					-5,
					f(f(f(z * cs) + f(x * sn)) + f(sine(out12) * 12))
				);
			// the band, cut where the texture has slid to
			const fold = f(12 - f(phase * 24));
			const ahead = [f(phase), 1, 0, 1];
			const behind = [0, f(phase), 0, 1];
			quad([place(width, -12), place(width, fold), place(-width, fold), place(-width, -12)], ahead);
			const inner = place(width, 12);
			const outer = place(-width, 12);
			quad([place(width, fold), inner, outer, place(-width, fold)], behind);
			// then twice on, bent 20 degrees more each time: the part the texture has not reached yet, then the rest
			const rest = f(1 - phase);
			let from = [inner, outer];
			let bend = out12 - 20 < 0 ? out12 - 20 + 360 : out12 - 20;
			for (let fold2 = 0; fold2 < 2; fold2++) {
				const [near, far] = from;
				const reach = (point, length) =>
					vec3(f(f(cosine(bend) * length) + point.x), point.y, f(f(sine(bend) * length) + point.z));
				const nearPart = reach(near, f(rest * 32));
				const farPart = reach(far, f(rest * 40));
				quad([near, nearPart, farPart, far], ahead);
				const nearEnd = reach(near, 32);
				const farEnd = reach(far, 40);
				quad([nearPart, nearEnd, farEnd, farPart], behind);
				from = [nearEnd, farEnd];
				// (the client's second bend: 20 less, kept from going under 0 only when it would)
				bend = bend - 20 < 0 ? bend + 360 - 20 : bend - 20;
			}
		}
	}
}

/** the master: keeps to the caster; two sets of ribbons at its first tick and two at its second */
export class FoldingRibbonEffect extends Effect {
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
		const tick = this.state.stateCnt;
		if (tick <= 1) {
			for (const wide of [false, true]) {
				const ribbons = this.LaunchEffectPrim(PP.PP_FOLDING_RIBBON, vec3(0, 0, 0), Ribbons);
				this.state.currentPrimitive = ribbons;
				ribbons.state.renderFlag = 1 | 4;
				ribbons.state.duration = this.state.duration;
				ribbons.lay(wide, tick * 4);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_SELFSCROLL, FoldingRibbonEffect);
