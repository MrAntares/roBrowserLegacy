/**
 * Renderer/Effects/Rag/ShockwaveRing.js
 *
 * Rays of light flashing out round a character (EF_CHEMICALPROTECTION), 1 id (CRagEffect's ShockwaveRing, its
 * PP_CHEMICALPROTECTION primitives moved by PrimChemical and drawn by RenderChemical).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ShockwaveRingDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: eight rays from the character's feet, at 30 degrees and every 30 on, each 100 long and turned to
 * face the camera; each a narrow wedge of effect\\shockwave_c.bmp added in white at half its brightness, over a wider
 * one in blue. They brighten 18 a tick for 10 ticks, hold, and from the 21st tick fade 15 a tick. A sound as they
 * start.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** how long a ray is */
const LENGTH = 100;

/** a ray's two wedges: how many degrees to either side, the share of its brightness, and the colour */
const WEDGES = [
	{ spread: 3, half: true, color: [255, 255, 255] },
	{ spread: 5, half: false, color: [130, 130, 255] }
];

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** four rays, a quarter turn apart */
export class Rays extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\shockwave_c.bmp', 0, 0, 1, 0);
		this.rays = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} first the first ray's angle */
	flash(first) {
		for (let index = 0; index < 4; index++) {
			this.rays.push({ process: 0, alpha: 0, angle: index * 90 + first });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const ray of this.rays) {
			++ray.process;
			if (ray.process <= 10) {
				ray.alpha = toInt16(ray.alpha + 18);
			} else if (ray.process > 20) {
				ray.alpha = Math.max(toInt16(ray.alpha - 15), 0);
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
		for (const ray of this.rays) {
			if (ray.alpha <= 0) {
				continue;
			}
			for (const wedge of WEDGES) {
				const edge = angle => vec3(f(cosine(angle) * LENGTH), 0, f(sine(angle) * LENGTH));
				const corners = [
					vec3(0, 0, 0),
					edge(ray.angle - wedge.spread),
					edge(ray.angle + wedge.spread),
					vec3(0, 0, 0)
				];
				const placed = corners.map(point => {
					towardScreen(point, this.yaw, this.pitch);
					return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
				});
				const alpha = wedge.half ? toInt16(toInt(f(ray.alpha * rt.g_depthAverageHalf))) : ray.alpha;
				teiRect(this, placed, alpha, wedge.color, ADDED, out);
			}
		}
	}
}

/** the master: it follows its character; the rays and the sound at its first tick */
export class ShockwaveRingEffect extends Effect {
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
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave('apocalips_attack.wav', f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			for (const first of [30, 60]) {
				const rays = this.LaunchEffectPrim(PP.PP_CHEMICALPROTECTION, vec3(0, 0, 0), Rays);
				this.state.currentPrimitive = rays;
				rays.state.renderFlag = 1 | 4;
				rays.state.duration = this.state.duration;
				rays.flash(first);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CHEMICALPROTECTION, ShockwaveRingEffect);
