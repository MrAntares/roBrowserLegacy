/**
 * Renderer/Effects/Rag/KingsGrace.js
 *
 * King's Grace (EF_LG_KINGS_GRACE), 1 id (its own CRagEffect case: four PP_GLOW_DISC primitives, moved in
 * CEffectPrim's Process and drawn by RenderGlowDisc).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/KingsGraceDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: four discs of effect\lg_kings_grace.tga a quarter turn apart, 15 out round the character and 8 up,
 * facing the camera, following the character. Each brightens 4 a tick to 255, then dims 2 a tick to nothing, over and
 * over. Each is drawn twice: a grey glow (180) at its alpha, a little nearer the camera and wider as it brightens
 * (up to a fifth), and over it the disc itself, white, 8 across each way, at full alpha.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

/** a disc */
export class GlowDisc extends Primitive {
	constructor() {
		super();
		/** where round the character it is, in degrees */
		this.turn = 0;
		this.distance = 8;
		this.alpha = 0;
		this.brightening = true;
		/** where it is from the character */
		this.center = vec3(0, 0, 0);
		/** the camera's turn, as it faces it */
		this.yaw = 0;
		this.pitch = 0;
		this.texture = null;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/** where its master is */
	follow() {
		const from = this.state.master.render.position;
		const at = this.render.position;
		[at.x, at.y, at.z] = [from.x, from.y, from.z];
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		// (on frames with no clock tick it only keeps to its master)
		this.follow();
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		if (this.brightening) {
			this.alpha = toInt16(this.alpha + 4);
			if (this.alpha > 255) {
				this.alpha = 255;
				this.brightening = false;
			}
		} else {
			this.alpha = toInt16(this.alpha - 2);
			if (this.alpha < 0) {
				this.alpha = 0;
				this.brightening = true;
			}
		}
		this.center = vec3(f(sine(this.turn) * 15), -8, f(cosine(this.turn) * 15));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** its corners, so wide, facing the camera, in the world */
	corners(across) {
		const at = this.render.position;
		const center = this.center;
		return [45, 135, 225, 315].map(angle => {
			const corner = vec3(f(cosine(angle) * across), 0, f(sine(angle) * across));
			towardScreen(corner, this.yaw, this.pitch);
			return vec3(
				f(f(center.x + corner.x) + at.x),
				f(f(center.y + corner.y) + at.y),
				f(f(center.z + corner.z) + at.z)
			);
		});
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		// the glow, a hundredth nearer the camera
		const nearer = new Matrix();
		for (let index = 0; index < 12; index++) {
			nearer.values[index] = view[index];
		}
		nearer.AppendTranslate([0, 0, f(0.01)]);
		const out = { view: nearer.values, count: 0 };
		const distance = this.distance;
		const widening = f(f(distance * sine(0)) * f(0.05));
		const glow = f(f(f(f(f(this.alpha / 255) * f(0.2)) + 1) * distance) + widening);
		this.state.renderFlag = 5;
		teiRect(this, this.corners(glow), this.alpha, [180, 180, 180], ADDED, out);
		out.view = view;
		this.state.renderFlag = 257;
		teiRect(this, this.corners(f(widening + distance)), 255, [255, 255, 255], ADDED, out);
	}
}

/** the master: follows the character; the four discs at its first tick */
export class KingsGraceEffect extends Effect {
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
		const from = actor.render.position;
		[at.x, at.y, at.z] = [from.x, from.y, from.z];
		if (this.state.stateCnt === 0) {
			for (let turn = 0; turn < 360; turn += 90) {
				const disc = this.LaunchEffectPrim(PP.PP_GLOW_DISC, vec3(0, 0, 0), GlowDisc);
				this.state.currentPrimitive = disc;
				disc.state.renderFlag = 1 | 4;
				disc.state.duration = this.state.duration;
				disc.turn = turn;
				disc.texture = rt.g_texMgr.Load('effect\\lg_kings_grace.tga', 0, 0, 1, 0);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_LG_KINGS_GRACE, KingsGraceEffect);
