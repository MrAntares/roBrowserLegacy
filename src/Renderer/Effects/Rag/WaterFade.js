/**
 * Renderer/Effects/Rag/WaterFade.js
 *
 * A square of water on the ground fading between two pictures of it (EF_WATER_FADE), 1 id (CRagEffect's
 * TexturedDualSpin, its PP_GROUND_SQUARE_BLEND primitive drawn by RenderGroundSquareBlend).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/WaterFadeDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square 2 above the ground where the character stands, its corners as far out as the record's first
 * number (20 if under 5) times 0.8 to 1, by chance, turned as the record's second number says (45 if outside 0 to
 * 359), blended. effect\W_Comp_00.tga brightens 2 a tick from nothing to full in 128 ticks, and back; W_Comp_24.tga,
 * over it, the other way.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand(); the corners' reach is summed in double precision, as the client sums it.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { BLENDED, teiRect } from './TeiRect.js';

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

/** the square, in its two pictures */
export class Crossfade extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.texture = null;
		this.process = 0;
		this.corners = [];
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string[]} pictures the one fading in first, and the other
	 * @param {number} size the record's first number
	 * @param {number} turn the record's second
	 */
	lay(pictures, size, turn) {
		this.textures = pictures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		const distance = size < 5 ? 20 : size;
		const first = toInt16(turn < 0 || turn >= 360 ? 45 : toInt(turn));
		const reach = f(f(sine(random(360)) + 1) * f(distance * f(0.1))) + distance * 0.8;
		this.corners = [0, 90, 180, 270].map(quarter => {
			const angle = (first + quarter) % 360;
			return vec3(f(cosine(angle) * reach), -2, f(sine(angle) * reach));
		});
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
		this.process += 1;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const corners = this.corners.map(corner => vec3(f(corner.x + at.x), f(corner.y + at.y), f(corner.z + at.z)));
		let alpha = (this.process % 256) * 2;
		if (alpha > 255) {
			alpha = 511 - alpha;
		}
		this.texture = this.textures[0];
		teiRect(this, corners, alpha, [255, 255, 255], BLENDED, out);
		this.texture = this.textures[1];
		teiRect(this, corners, 255 - alpha, [255, 255, 255], BLENDED, out);
	}
}

/** the master: keeps to the character, and lays the square at its first tick */
export class WaterFadeEffect extends Effect {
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
			const square = this.LaunchEffectPrim(PP.PP_GROUND_SQUARE_BLEND, vec3(0, 0, 0), Crossfade);
			this.state.currentPrimitive = square;
			square.state.renderFlag = 1 | 4;
			square.state.duration = this.state.duration;
			square.lay(['effect\\W_Comp_00.tga', 'effect\\W_Comp_24.tga'], this.state.param[0], this.state.param[1]);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_WATER_FADE, WaterFadeEffect);
