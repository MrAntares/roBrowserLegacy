/**
 * Renderer/Effects/Rag/PoisonGrid.js
 *
 * A grid of poison over the ground round a character (EF_POISON), 1 id (CRagEffect's POISON, its PP_POISON primitive
 * moved by PrimPoison and drawn by RenderGrid).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PoisonGridDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: 10 by 6 squares of effect\\poison_f.bmp, 30 across, from 150 to the one side of the character to
 * 150 to the other and 90 back to 90 forward, 10 up, each turned to face the camera about its corner, white and
 * blended, brightening 5 a tick to 50. On its first tick the effect sits 9 higher than its character. Like the
 * other auras it starts again for good on its 99999998th tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** the grid */
export class Grid extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\poison_f.bmp', 0, 0, 1, 0);
		this.alpha = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 120 }, () => makeStruct('RenderTriangle'));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (this.alpha <= 45) {
			this.alpha = toInt16(this.alpha + 5);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		for (let x = -150; x < 150; x += 30) {
			for (let z = -90; z < 90; z += 30) {
				const corners = [
					vec3(x, -10, z),
					vec3(x + 30, -10, z),
					vec3(x + 30, -10, z + 30),
					vec3(x, -10, z + 30)
				].map(point => {
					towardScreen(point, this.yaw, this.pitch);
					return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
				});
				teiRect(this, corners, this.alpha, [255, 255, 255], BLENDED, out);
			}
		}
	}
}

/** the master: it follows its character; the grid at its first tick */
export class PoisonGridEffect extends Effect {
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
		// (the client's: a clock this far on goes round again, for good)
		if (this.state.stateCnt === 99999998) {
			this.state.stateCnt = 0;
			this.state.duration = 99999999;
		}
		if (this.state.stateCnt === 0) {
			const grid = this.LaunchEffectPrim(PP.PP_POISON, vec3(0, 0, 0), Grid);
			this.state.currentPrimitive = grid;
			grid.state.renderFlag = (grid.state.renderFlag | 0x200) >>> 0;
			grid.state.duration = this.state.duration;
			at.y = f(at.y - 9);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_POISON, PoisonGridEffect);
