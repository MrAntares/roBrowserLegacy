/**
 * Renderer/Effects/Rag/ElectricArc.js
 *
 * Bolts of lightning snaking from a character toward its target (EF_ELECTRIC2), 1 id (CRagEffect's ElectricArc, its
 * PP_ELECTRIC2 primitives moved by PrimElectric2 and drawn by RenderLightningTube).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ElectricArcDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at the effect's first tick, twice, four bolts the way of the target, 18 pieces each, from the
 * character's feet; each a thin three-sided tube added in effect\\elec1.tga, blue with random red and green. A bolt
 * stretches 0.6 a tick and waves up and down (15 times a fifth, give or take, of its own wave, half the bolts half a
 * wave on), the wave running along it 8 degrees a tick. Its points shake up to half a unit either way every frame.
 * It brightens 15 to 20 a tick for 10 ticks and fades 5 a tick after 20; it is brightest in its middle, fainter by
 * 15 for each piece toward its ends.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { heading } from './CloudTrail.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** the points along a bolt (the client keeps a 21st, never drawn); the pieces drawn join the 2nd to the 20th */
const POINTS = 20;

/** the radius of a bolt's tube */
const THICKNESS = f(0.1);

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

/** an angle (never below 0) kept below 360 */
function wrap(angle) {
	return angle >= 360 ? f(angle - 360) : angle;
}

/** four bolts */
export class Bolts extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\elec1.tga', 0, 0, 1, 0);
		this.bolts = [];
		this.triangles = Array.from({ length: 432 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} at vec3, the master's position
	 * @param {object} target vec3
	 */
	strike(at, target) {
		for (let index = 0; index < 4; index++) {
			const way = heading(f(target.x - at.x), f(target.z - at.z));
			const wave = Array.from({ length: POINTS }, () => 0);
			wave[0] = index % 2 === 0 ? 0 : 180;
			const swing = f(f(random(6) * f(0.01)) + f(0.2));
			this.bolts.push({ process: 0, alpha: 0, length: 0, way, wave, swing, origin: vec3(at.x, at.y, at.z) });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const bolt of this.bolts) {
			++bolt.process;
			bolt.length = f(bolt.length + f(0.6));
			if (bolt.process <= 10) {
				bolt.alpha = toInt16(bolt.alpha + random(6) + 15);
			}
			if (bolt.process > 20) {
				bolt.alpha = toInt16(bolt.alpha - 5);
			}
			bolt.alpha = Math.max(bolt.alpha, 0);
			const wave = bolt.wave;
			if (bolt.process === 1) {
				// the wave laid along the bolt: 21 steps of 18 degrees, each pushing the last ones along (but a step
				// that comes round past a whole turn)
				for (let step = 0; step < 21; step++) {
					wave[0] = f(wave[0] + 18);
					if (wave[0] >= 360) {
						wave[0] = f(wave[0] - 360);
						continue;
					}
					wave.copyWithin(1, 0, POINTS - 1);
				}
			} else {
				for (let point = 0; point < POINTS; point++) {
					wave[point] = wrap(f(wave[point] + 8));
				}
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
		const half = rt.g_depthAverageHalf;
		const shake = () => f(f(random(11) * f(0.1)) - half);
		for (const bolt of this.bolts) {
			// (the client shakes every bolt's points, drawn or not)
			const jitter = Array.from({ length: POINTS }, () =>
				(([y, x, z]) => ({ x, y, z }))([shake(), shake(), shake()])
			);
			if (bolt.alpha <= 0 || bolt.process <= 0) {
				continue;
			}
			const point = index => {
				const reach = f(f(index / 5) * bolt.length);
				const rise = f(f(sine(toInt16(toInt(bolt.wave[index]))) * 15) * bolt.swing);
				return {
					x: f(f(cosine(bolt.way) * reach) + jitter[index].x),
					y: f(f(jitter[index].y - 8) - rise),
					z: f(f(sine(bolt.way) * reach) + jitter[index].z)
				};
			};
			for (let piece = 1; piece < POINTS - 1; piece++) {
				const near = point(piece);
				const far = point(piece + 1);
				const side = (heading(f(near.x - far.x), f(near.z - far.z)) + 90) % 360;
				const o = bolt.origin;
				const start = vec3(f(o.x + near.x), f(o.y + near.y), f(o.z + near.z));
				const end = vec3(f(o.x + far.x), f(o.y + far.y), f(o.z + far.z));
				const alpha = (piece < 10 ? 15 * piece - 135 : 150 - 15 * piece) + bolt.alpha;
				let previous = null;
				for (let angle = 0; angle <= 360; angle += 120) {
					const across = f(THICKNESS * cosine(angle));
					const up = f(THICKNESS * sine(angle));
					const offsetX = f(across * cosine(side));
					const offsetZ = f(across * sine(side));
					const ring = {
						start: vec3(f(offsetX + start.x), f(up + start.y), f(offsetZ + start.z)),
						end: vec3(f(offsetX + end.x), f(end.y + up), f(offsetZ + end.z))
					};
					if (previous && alpha > 0) {
						const green = random(121);
						const red = random(121);
						const corners = [ring.start, ring.end, previous.end, previous.start];
						teiRect(this, corners, toInt16(alpha), [toUint8(red), toUint8(green), 255], ADDED, out);
					}
					previous = ring;
				}
			}
		}
	}
}

/** the master: it follows its character; two sets of bolts at its first tick */
export class ElectricArcEffect extends Effect {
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
			for (let set = 0; set < 2; set++) {
				const bolts = this.LaunchEffectPrim(PP.PP_ELECTRIC2, vec3(0, 0, 0), Bolts);
				this.state.currentPrimitive = bolts;
				bolts.state.renderFlag = 1 | 4;
				bolts.state.duration = this.state.duration;
				bolts.strike(at, this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_ELECTRIC2, ElectricArcEffect);
