/**
 * Renderer/Effects/Rag/InfraredScan.js
 *
 * Infrared Scan's sweeping arcs of lightning (EF_INFRAREDSCAN), 1 id (CRagEffect's ElectricFan, twice, its
 * PP_TRAIL_SHIFT primitives moved by PrimTrailShift and drawn by RenderJitterSweeps).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/InfraredScanDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, 10 above the character and following it: two fans of four arcs of effect\elec1.tga, added, each arc
 * a half circle 40 across standing out of the character's right side (90 degrees round from where it faces) and
 * bowing up a random 0 to 0.1 of its height, made of 18 pieces that jitter by up to 0.6 each frame. The first fan
 * turns one way, the second the other, 2 degrees a tick, each arc starting 10 ticks after the last. The first arc of a
 * fan is a tube of three faces, red fading to pale along it (alpha 250, less 5 a piece); the other three are flat red
 * strips from its last face back to it (110, 80 and 50, at a third, a half and all of it). From their 61st tick they
 * fade 6 a tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand() (two numbers a piece of each arc each frame, even arcs not drawn, and one an arc when it is made).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, teiRect } from './TeiRect.js';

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

/** the points along an arc (pieces between them: one fewer) */
const POINTS = 20;

/** how far out an arc reaches */
const DISTANCE = 20;

/** the first arc of a fan's tube: three faces round it, so far out */
const TUBE = f(0.1);

/** the client's Get_Angle: the first whole degree (from 0) whose cosine the direction's x reaches, below the axis if z is */
function direction(x, z) {
	const length = f(Math.sqrt(f(f(x * x) + f(z * z))));
	const normalZ = f(z / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalZ >= 0 ? angle : toInt16(360 - angle);
		}
	}
	return 180;
}

/** a random jitter, -0.3 to 0.3 */
function jitter() {
	return f(f(random(7) * f(0.1)) - f(0.3));
}

/** a fan's four arcs */
export class ElectricArcs extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.arcs = [];
		this.triangles = Array.from({ length: 2 * (3 * 18 + 3 * 18) }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} at where the effect is
	 * @param {number} angle the character's
	 * @param {boolean} back whether the fan turns the other way
	 */
	spread(at, angle, back) {
		this.texture = rt.g_texMgr.Load('effect\\elec1.tga', 0, 0, 1, 0);
		this.back = back;
		let turn = toInt16(f(angle - 90));
		if (turn < 0) {
			turn = toInt16(turn + 360);
		}
		this.arcs = [0, 1, 2, 3].map(index => ({
			process: 0,
			alpha: index === 0 ? 250 : toInt16(140 - index * 30),
			turn,
			bow: f(random(11) * f(0.01)),
			from: vec3(at.x, f(at.y - 10), at.z),
			heights: new Array(POINTS + 1).fill(0)
		}));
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
		this.arcs.forEach((arc, index) => {
			arc.process += 1;
			arc.from = vec3(at.x, f(at.y - 10), at.z);
			if (arc.process <= 0) {
				return;
			}
			if (arc.process > index * 10) {
				arc.turn = toInt16(arc.turn + (this.back ? 2 : -2));
			}
			if (this.back && arc.turn >= 360) {
				arc.turn = toInt16(arc.turn - 360);
			}
			if (!this.back && arc.turn < 0) {
				arc.turn = toInt16(arc.turn + 360);
			}
			if (arc.process > 60) {
				arc.alpha = Math.max(0, toInt16(arc.alpha - 6));
			}
			if (arc.process === 1) {
				this.rise(arc.heights);
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** at its first tick an arc's heights (angles round it) rise, 9 degrees a point, to 180, the rest following */
	rise(heights) {
		for (let step = 0; step <= POINTS; step++) {
			heights[0] = f(heights[0] + 9);
			if (heights[0] > 180) {
				heights[0] = 180;
				continue;
			}
			for (let point = POINTS; point >= 1; point--) {
				heights[point] = heights[point - 1];
			}
		}
	}

	/** a point of an arc: its height round it, jittered, from where it starts */
	point(arc, height, [jitterX, jitterY, jitterZ]) {
		const radius = height > 0 ? f(f(height / 90) * DISTANCE) : 0;
		return vec3(
			f(f(f(cosine(arc.turn) * radius) + jitterX) + arc.from.x),
			f(f(f(f(-DISTANCE * sine(toInt16(height))) * arc.bow) + f(jitterY - 2)) + arc.from.y),
			f(f(f(sine(arc.turn) * radius) + jitterZ) + arc.from.z)
		);
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		// where the first arc's tube ends, piece by piece
		const bottoms = Array.from({ length: POINTS }, () => vec3());
		const tops = Array.from({ length: POINTS }, () => vec3());
		this.arcs.forEach((arc, layer) => {
			// (the client draws the jitter for every arc, drawn or not: y, x and z for each point but the last)
			const jitters = Array.from({ length: POINTS + 1 }, () => [0, 0, 0]);
			for (let i = 0; i < POINTS; i++) {
				const y = jitter();
				const x = jitter();
				jitters[i] = [x, y, jitter()];
			}
			if (arc.alpha <= 0 || arc.process <= 0) {
				return;
			}
			for (let i = 1; i < POINTS - 1; i++) {
				// the start and end of the piece, without the jitter, set its direction
				const start = this.point(arc, arc.heights[i], jitters[i]);
				const end = this.point(arc, arc.heights[i + 1], jitters[i + 1]);
				const across = this.across(arc, i, jitters);
				let last = null;
				let current = null;
				for (let turn = 0; turn <= 360; turn += 120) {
					const rise = f(TUBE * sine(turn));
					const radial = f(TUBE * cosine(turn));
					const dx = f(radial * cosine(across));
					const dz = f(radial * sine(across));
					current = {
						bottom: vec3(f(start.x + dx), f(start.y + rise), f(start.z + dz)),
						top: vec3(f(end.x + dx), f(end.y + rise), f(end.z + dz))
					};
					const alpha = arc.alpha - i * 5;
					if (last && layer === 0 && alpha > 0) {
						teiRect(
							this,
							[current.bottom, current.top, last.top, last.bottom],
							toInt16(alpha),
							[255, toUint8(i * 3), toUint8(i * 3)],
							ADDED,
							out
						);
					}
					last = current;
				}
				if (layer === 0) {
					bottoms[i] = current.bottom;
					tops[i] = current.top;
				} else {
					const alpha = layer === 1 ? toInt(arc.alpha / 3) : layer === 2 ? toInt(arc.alpha / 2) : arc.alpha;
					teiRect(
						this,
						[current.bottom, current.top, tops[i], bottoms[i]],
						toInt16(alpha),
						[255, 0, 0],
						ADDED,
						out
					);
				}
			}
		});
	}

	/** a quarter turn round from the direction of a piece of an arc (the client's, before it is moved to the arc) */
	across(arc, i, jitters) {
		const local = (height, [jitterX, , jitterZ]) => {
			const radius = height > 0 ? f(f(height / 90) * DISTANCE) : 0;
			return [f(f(cosine(arc.turn) * radius) + jitterX), f(f(sine(arc.turn) * radius) + jitterZ)];
		};
		const [startX, startZ] = local(arc.heights[i], jitters[i]);
		const [endX, endZ] = local(arc.heights[i + 1], jitters[i + 1]);
		const facing = toInt16(direction(f(startX - endX), f(startZ - endZ)) + 90);
		return facing >= 360 ? toInt16(facing - 360) : facing;
	}
}

/** the master: following its character, the sound and both fans at its first tick */
export class InfraredScanEffect extends Effect {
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
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			rt.g_soundMgr.PlayWave('effect\\INFRAREDSCAN.wav', 0, 0, 0, 250, 40, 1.0, 0);
			for (const back of [false, true]) {
				const fan = this.LaunchEffectPrim(PP.PP_TRAIL_SHIFT, vec3(0, 0, 0), ElectricArcs);
				this.state.currentPrimitive = fan;
				fan.state.renderFlag = 1 | 4;
				fan.state.duration = this.state.duration;
				fan.spread(position, actor.render.angle, back);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_INFRAREDSCAN, InfraredScanEffect);
