/**
 * Renderer/Effects/Rag/GThunder.js
 *
 * The ground thunder (EF_GTHUNDER), 1 id (its own CRagEffect case: TexturedMark's kind 10, StormKick.js' Rings, and
 * TexturedRisingPillar, its PP_RANDOM_SPIN primitive moved by PrimRandomSpin and drawn by RenderSpinSquares).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GThunderDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a column of 14 rings of effect\storm2.tga (StormKick.js' kind 10) from 70 up, 14 out, turning; and
 * where the character was, a spiral of white01.bmp squares facing the camera, two of them every 2 down from the
 * spot to 70 below it, 10 round it: one 1 across (blue, blended) and one 2 across (fainter blue, added), each 45
 * degrees further round than the one above, the whole turning a degree a tick and each square turning 10 degrees a tick. It
 * brightens 10 a tick to 90 from its second tick and from its 101st dims 1 a tick, gone when it is out.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: the rings' turns; for the column, one to start with (its rate of rising, which the client never
 * uses) and one at its first tick (a turn it never uses).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';
import { Rings } from './StormKick.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the next corner's angle round a square, a quarter turn on */
const quarterOn = angle => angle + (angle + 90 < 360 ? 90 : -270);

/** the spiral of squares */
export class SpinColumn extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.alpha = 0;
		/** each square's own turn */
		this.turn = 45;
		this.spot = vec3(0, 0, 0);
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 2 * 72 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} spot where the character is */
	stand(spot) {
		this.texture = rt.g_texMgr.Load('effect\\white01.bmp', 0, 0, 1, 0);
		this.spot = vec3(spot.x, spot.y, spot.z);
		// (its rate of rising, never used)
		random(20);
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
		if (++this.process > 0) {
			this.turn = toInt16(this.turn - 10);
			if (this.turn < 0) {
				this.turn = toInt16(this.turn + 360);
			}
			if (this.process === 1) {
				// (a turn, never used)
				rt.rand();
			} else if (this.process <= 10) {
				this.alpha = toInt16(this.alpha + 10);
			} else if (this.process > 100) {
				this.alpha = toInt16(this.alpha - 1);
				if (this.alpha < 0) {
					this.alpha = 0;
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a square so far across, facing the camera, at the spot */
	square(radius) {
		const one = this.turn;
		const two = quarterOn(one);
		const three = quarterOn(two);
		const four = quarterOn(three);
		return [one, two, three, four].map(angle => {
			const corner = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
			towardScreen(corner, this.yaw, this.pitch);
			return vec3(f(this.spot.x + corner.x), f(this.spot.y + corner.y), f(this.spot.z + corner.z));
		});
	}

	/** the spiral of a square: 36 of it, each 2 lower and 45 degrees further round, 10 out */
	spiral(corners, out, color, blend) {
		for (let drop = 0, step = 0; drop < 72; drop += 2, ++step) {
			const spin = toInt16(toInt16(step * 45 + this.process) % 360);
			const [x, z] = [f(cosine(spin) * 10), f(sine(spin) * 10)];
			const placed = corners.map(corner => vec3(f(x + corner.x), f(corner.y - drop), f(z + corner.z)));
			teiRect(this, placed, this.alpha, color, blend, out);
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		// (each square's breath, never moving: its distance 1, at 0 degrees of its beat)
		const breath = f(f(1 * sine(0)) * f(0.05));
		this.spiral(this.square(f(1 + breath)), out, [55, 55, 255], BLENDED);
		this.spiral(this.square(f(breath + 2)), out, [25, 25, 255], ADDED);
	}
}

/** the master: on its character; the rings and the column at its first tick */
export class GThunderEffect extends Effect {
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
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		if (this.state.stateCnt === 0) {
			const rings = this.LaunchEffectPrim(PP.PP_STORMKICK, vec3(0, 0, 0), Rings);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.mark(10);
			const column = this.LaunchEffectPrim(PP.PP_RANDOM_SPIN, vec3(0, 0, 0), SpinColumn);
			this.state.currentPrimitive = column;
			column.state.renderFlag = 1 | 4;
			column.state.duration = this.state.duration;
			column.stand(at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_GTHUNDER, GThunderEffect);
