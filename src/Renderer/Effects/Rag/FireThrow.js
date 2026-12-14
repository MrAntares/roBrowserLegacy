/**
 * Renderer/Effects/Rag/FireThrow.js
 *
 * A jet of flame from a character to where it is aimed (EF_FIRETHROW), 1 id (CRagEffect's TorchRedRing, its
 * PP_ANIMATED_FLASH primitive moved by PrimAnimatedFlash and drawn by RenderSpiralBlades).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FireThrowDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, each aimed at a point near its
 * character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, from 12 above where the character stood when the effect was made toward the point it is aimed at
 * (the effect's deltaPos): fourteen quads facing the camera, pinkish red (255, 150, 150), added, from 4 to 17 twelfths
 * of the way there, each wider than the last (from 5 across to 26), each a frame of the flame's 13 (effect\torch_red01
 * to 13.bmp) further on; the flame moves on a frame every 4 ticks. It brightens 10 a tick for its first 29 ticks and
 * from its 81st fades 3 a tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand() (one random number, which the client never reads).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';
import { heading } from './CloudTrail.js';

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

const FRAMES = 13;

/** how wide the jet is (the client's slot distance) */
const WIDTH = 12;

/** the jet */
export class FlameJet extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.texture = null;
		this.process = 0;
		this.frame = 0;
		this.alpha = 0;
		/** where it is aimed, and the way there */
		this.target = vec3(0, 0, 0);
		this.way = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 14 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} from where it starts (the master's spot)
	 * @param {object} target where it is aimed
	 */
	aim(from, target) {
		this.textures = Array.from({ length: FRAMES }, (_, index) =>
			rt.g_texMgr.Load(`effect\\torch_red${String(index + 1).padStart(2, '0')}.bmp`, 0, 0, 1, 0)
		);
		this.target = vec3(target.x, 0, target.z);
		let way = toInt16(heading(f(from.x - target.x), f(from.z - target.z)) + 180);
		if (way >= 360) {
			way = toInt16(way - 360);
		}
		this.way = way;
		// (a turn the client draws and never reads)
		random(360);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.process += 1;
		if (this.process % 4 === 0) {
			this.frame = (this.frame + 1) % FRAMES;
		}
		if (this.process < 30) {
			this.alpha = toInt16(this.alpha + 10);
		} else if (this.process > 80) {
			this.alpha = toInt16(this.alpha - 3);
		}
		this.alpha = Math.min(255, Math.max(0, this.alpha));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const dx = f(this.target.x - at.x);
		const dz = f(this.target.z - at.z);
		const twelfth = f(f(Math.sqrt(f(f(dx * dx) + f(dz * dz)))) / 12);
		for (let step = 4; step < 18; step++) {
			const radius = f(f(f(f(WIDTH * step) / 14) * (step + 46)) / 50);
			const [first, second, third, fourth] = [135, 45, 315, 225].map(angle => {
				const point = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
			const along = f(twelfth * step);
			const base = vec3(
				f(f(along * cosine(this.way)) + at.x),
				f(f(at.y - 12) + 0),
				f(f(along * sine(this.way)) + at.z)
			);
			const corners = [second, first, fourth, third].map(point =>
				vec3(f(base.x + point.x), f(base.y + point.y), f(base.z + point.z))
			);
			this.texture = this.textures[(step + this.frame) % FRAMES];
			teiRect(this, corners, this.alpha, [255, 150, 150], ADDED, out);
		}
	}
}

/** the master: keeps to the character, and lets the jet go at its first tick */
export class FireThrowEffect extends Effect {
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
			const jet = this.LaunchEffectPrim(PP.PP_ANIMATED_FLASH, vec3(0, 0, 0), FlameJet);
			this.state.currentPrimitive = jet;
			jet.state.renderFlag = 1 | 4;
			jet.state.duration = this.state.duration;
			jet.aim(at, this.state.deltaPos);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_FIRETHROW, FireThrowEffect);
