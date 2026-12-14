/**
 * Renderer/Effects/Rag/CallZone.js
 *
 * The call zone (EF_CALLZONE), 1 id (CRagEffect's CALLZONE, its PP_CALLZONE primitive drawn by RenderHalfSphere2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/CallZoneDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at tick 100, where the character then is (10 up), ten rounds of 10 panels of effect\white02.bmp
 * on a circle 8 across, pink and added, brightening 1 a tick to 10. The client's half sphere has no height here (its
 * heights are all 0), so every panel is flat: drawn, but with nothing to see.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the zone */
export class Zone extends CastRings {
	/** @param {string} texture */
	open(texture) {
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.age = 0;
		this.alpha = 0;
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
		this.age += 1;
		if (this.age < 11 && this.alpha < 100) {
			this.alpha = toInt16(this.alpha + 1);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0, bottom: rt.g_projectionDepthNumerator };
		// the client's size 1: pink, added
		const paint = this.paint(1);
		let level = 0;
		let previous = null;
		for (let round = 0; round < 10; round++) {
			for (let count = 0; count <= 360; count += 36) {
				const angle = count % 360;
				const foot = vec3(f(8 * cosine(angle)), 0, f(8 * sine(angle)));
				// no height: the head is the foot
				const head = vec3(foot.x, -0, foot.z);
				if (level > 0) {
					this.panel(level - 1, this.alpha, previous, { foot, head }, paint, this.textures[0], out);
				}
				level = Math.min(level + 1, 20);
				previous = { foot, head };
			}
		}
	}
}

/** the master: at tick 100 it moves to its character, lays the zone there and moves 10 up */
export class CallZoneEffect extends Effect {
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
		if (this.state.stateCnt === 100) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const zone = this.LaunchEffectPrim(PP.PP_CALLZONE, vec3(0, 0, 0), Zone);
			this.state.currentPrimitive = zone;
			zone.state.renderFlag = 1 | 4;
			zone.state.duration = this.state.duration;
			zone.open('effect\\white02.bmp');
			at.y = f(at.y - 10);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CALLZONE, CallZoneEffect);
