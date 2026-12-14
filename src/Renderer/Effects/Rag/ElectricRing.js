/**
 * Renderer/Effects/Rag/ElectricRing.js
 *
 * Arcs of lightning bursting out round a character: the ring that opens a spell (EF_ELECTRIC3, flickering green and
 * red), and the later ones (EF_ELECTRIC4, EF_ELECTRIC), 3 ids (CRagEffect's ElectricRingEarly, ElectricRing and
 * ElectricRingLate, their PP_ELECTRIC primitives moved by the primitive's ELECTRIC case and drawn by
 * RenderLightningArc).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ElectricRingDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at each of four ticks (the first four; EF_ELECTRIC4's 11th to 14th; EF_ELECTRIC's 20th to 23rd)
 * two sets of four arcs, one set at 0, 45, 90 and 135 degrees and the other at 180 to 315, from the character's feet
 * (EF_ELECTRIC3's 5 higher). An arc is a half circle stood on its end, 18 pieces bent from nearly straight up over
 * toward the ground, each a thin three-sided tube added in effect\\elec1.tga, blue, whitening toward the far end (EF_ELECTRIC3's
 * each a random green and red). Every frame its points shake up to 0.3 either way. An arc grows 0.4 a tick across,
 * and dips by up to a tenth of that; it brightens 5 to 8 a tick for 25 ticks, and past 15 across fades 2 a tick, each
 * piece 5 fainter than the one before. The spell's ring sounds at its 5th tick, EF_ELECTRIC at its 25th.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { heading } from './CloudTrail.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/**
 * per id: the master's ticks that launch arcs, how far below the character's height they start (negative: above), whether
 * they flicker green and red, and the master's sound [tick, wave]
 */
export const ELECTRIC_RINGS = new Map([
	[EF.EF_ELECTRIC3, { launches: [0, 3], lift: 5, flickers: true, sound: [5, 'effect\\MAGNETICFIELD.wav'] }],
	[EF.EF_ELECTRIC4, { launches: [11, 14], lift: 0, flickers: false, sound: null }],
	[EF.EF_ELECTRIC, { launches: [20, 23], lift: 0, flickers: false, sound: [25, 'effect\\T_\xc0\xfc\xb1\xe2.wav'] }]
]);

/** the angle of an arc's drawn points (the 1st to the 19th), from 180 round to 18 */
const bend = point => 9 * (21 - point);

/** the radius of an arc's tube */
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

/** four arcs */
export class Arcs extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\elec1.tga', 0, 0, 1, 0);
		this.flickers = false;
		this.arcs = [];
		this.triangles = Array.from({ length: 432 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind an ELECTRIC_RINGS entry
	 * @param {object} at vec3, the master's position
	 * @param {number} turn the first arc's angle
	 */
	burst(kind, at, turn) {
		this.flickers = kind.flickers;
		for (let index = 0; index < 4; index++) {
			const dip = f(random(11) * f(0.01));
			const origin = vec3(at.x, kind.lift ? f(at.y - kind.lift) : at.y, at.z);
			this.arcs.push({ process: 0, alpha: 0, across: 0, angle: toInt16(index * 45 + turn), dip, origin });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const arc of this.arcs) {
			++arc.process;
			arc.across = f(arc.across + f(0.4));
			if (arc.across > 15) {
				arc.alpha = toInt16(arc.alpha - 2);
			}
			if (arc.process <= 25) {
				arc.alpha = toInt16(arc.alpha + random(4) + 5);
			}
			// (the client stops it at 0; it is never drawn then, nor brightens again)
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const shake = () => f(f(random(7) * f(0.1)) - f(0.3));
		for (const arc of this.arcs) {
			// (the client shakes every arc's first 20 points, drawn or not)
			const jitter = Array.from({ length: 20 }, () =>
				(([y, x, z]) => ({ x, y, z }))([shake(), shake(), shake()])
			);
			if (arc.alpha <= 0 || arc.process <= 0) {
				continue;
			}
			const point = index => {
				const angle = bend(index);
				const reach = f(f(angle / 90) * arc.across);
				return {
					x: f(f(cosine(arc.angle) * reach) + jitter[index].x),
					y: f(f(f(-arc.across * sine(angle)) * arc.dip) + f(jitter[index].y - 2)),
					z: f(f(sine(arc.angle) * reach) + jitter[index].z)
				};
			};
			for (let piece = 1; piece < 19; piece++) {
				const near = point(piece);
				const far = point(piece + 1);
				const side = (heading(f(near.x - far.x), f(near.z - far.z)) + 90) % 360;
				const o = arc.origin;
				const start = vec3(f(o.x + near.x), f(near.y + o.y), f(near.z + o.z));
				const end = vec3(f(o.x + far.x), f(far.y + o.y), f(far.z + o.z));
				const alpha = arc.alpha - piece * 5;
				let previous = null;
				for (let angle = 0; angle <= 360; angle += 120) {
					const across = f(THICKNESS * cosine(angle));
					const up = f(THICKNESS * sine(angle));
					const offsetX = f(across * cosine(side));
					const offsetZ = f(across * sine(side));
					const ring = {
						start: vec3(f(offsetX + start.x), f(up + start.y), f(offsetZ + start.z)),
						end: vec3(f(offsetX + end.x), f(up + end.y), f(offsetZ + end.z))
					};
					if (previous && alpha > 0) {
						let color;
						if (this.flickers) {
							const green = toUint8(random(100));
							color = [toUint8(random(50) - 56), green, 255];
						} else {
							color = [toUint8(6 * piece), toUint8(6 * piece), 255];
						}
						const corners = [ring.start, ring.end, previous.end, previous.start];
						teiRect(this, corners, toInt16(alpha), color, ADDED, out);
					}
					previous = ring;
				}
			}
		}
	}
}

/** the master: it follows its character; two sets of arcs at four of its ticks, and the sound */
export class ElectricRingEffect extends Effect {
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
		const kind = ELECTRIC_RINGS.get(this.state.type);
		if (kind.sound && this.state.stateCnt === kind.sound[0]) {
			this.sound(kind.sound[1]);
		}
		const [first, last] = kind.launches;
		if (this.state.stateCnt >= first && this.state.stateCnt <= last) {
			for (const turn of [0, 180]) {
				const arcs = this.LaunchEffectPrim(PP.PP_ELECTRIC, vec3(0, 0, 0), Arcs);
				this.state.currentPrimitive = arcs;
				arcs.state.renderFlag = 1 | 4;
				arcs.state.duration = this.state.duration;
				arcs.burst(kind, at, turn);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** @param {string} name a wave, played where the effect is */
	sound(name) {
		const at = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	}
}

for (const id of ELECTRIC_RINGS.keys()) {
	registerRagEffect(id, ElectricRingEffect);
}
