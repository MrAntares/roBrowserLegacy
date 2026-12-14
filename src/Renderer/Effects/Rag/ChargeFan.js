/**
 * Renderer/Effects/Rag/ChargeFan.js
 *
 * Twelve blue spokes round a character, a twelfth of a turn apart, 5 under its feet: thin slices over everything
 * (EF_DQ9_CHARGE), short pointed wedges (EF_DQ9_CHARGE2), and rows of squares running in to it, straight
 * (EF_DQ9_CHARGE3) or curling and fading in (EF_DQ9_CHARGE4), 4 ids (CRagEffect's TexturedSpiral, TexturedSpiralSmall,
 * TexturedSpiralTall and TexturedSpiralFade, their PP_FAN_SLICE, PP_FAN_WEDGE, PP_FRAME_SCROLL and
 * PP_CURVED_FAN_TRAIL primitives drawn by RenderFanSlice, RenderFanWedge, RenderFanTrail and RenderCurvedFanTrail).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ChargeFanDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the master sends four spokes a tick for its first three ticks, at (its tick * 4 + which) * 30
 * degrees; they follow the character, added at 255:
 * - a slice (effect\\alpha_center.tga, blue): from the middle out to 100, 10 degrees wide, drawn over everything;
 * - a wedge (effect\\shockwave_c.bmp, [105, 105, 255]): 50 long and 14 degrees wide, its back 7 to each side;
 * - squares (shockwave_c, [105, 105, 255]): 15 from their middles to their corners (40 degrees apart about the
 *   spoke), 15 apart along it and moving in 1 a tick, those out to 100 drawn;
 * - curling squares (shockwave_c, [65, 65, 255]): the same, 7 of them moving in 0.66 a tick and brightening 2 a tick
 *   to 255, 30 degrees about the spoke, and behind them a darker row ([35, 35, 255]), 50 degrees about it, moving in 1
 * a tick; past 20 out, the spoke bends 5 degrees, and again past 33, 46, 59, 71 and
 *   84, the squares turning with it.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** how far under the character the spokes lie */
const BASE = -5;

/** a curling square's spoke bends 5 degrees past each of these, going on this far */
const BENDS = [
	[20, 20],
	[33, 13],
	[46, 13],
	[59, 13],
	[71, 12],
	[84, 13]
];

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

function around(degrees) {
	return (degrees + 360) % 360;
}

/** a point this far out at this angle, under the character */
function out(reach, angle) {
	return vec3(f(reach * cosine(angle)), BASE, f(reach * sine(angle)));
}

function plus(a, b) {
	return vec3(f(a.x + b.x), f(a.y + b.y), f(a.z + b.z));
}

/** per id: its primitive, picture, colour, and how it is drawn */
export const CHARGE_FANS = new Map([
	[
		EF.EF_DQ9_CHARGE,
		{ count: PP.PP_FAN_SLICE, texture: 'effect\\alpha_center.tga', color: [0, 0, 255], shape: 'slice' }
	],
	[
		EF.EF_DQ9_CHARGE2,
		{ count: PP.PP_FAN_WEDGE, texture: 'effect\\shockwave_c.bmp', color: [105, 105, 255], shape: 'wedge' }
	],
	[
		EF.EF_DQ9_CHARGE3,
		{ count: PP.PP_FRAME_SCROLL, texture: 'effect\\shockwave_c.bmp', color: [105, 105, 255], shape: 'squares' }
	],
	[
		EF.EF_DQ9_CHARGE4,
		{ count: PP.PP_CURVED_FAN_TRAIL, texture: 'effect\\shockwave_c.bmp', color: [65, 65, 255], shape: 'curl' }
	]
]);

/** four spokes */
export class Spokes extends Primitive {
	constructor() {
		super();
		this.kind = null;
		this.texture = null;
		this.angles = [];
		this.distance = 0;
		/** a curling spoke's second row, wider and darker, moving in 1 a tick */
		this.outer = 0;
		this.alpha = 255;
		this.triangles = Array.from({ length: 112 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind a CHARGE_FANS entry
	 * @param {number} first the first spoke's place (of the twelve)
	 */
	send(kind, first) {
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		this.angles = [0, 1, 2, 3].map(index => toInt16((first + index) * 30));
		if (kind.shape === 'curl') {
			this.alpha = 0;
		} else if (kind.shape === 'squares') {
			this.distance = 100;
		}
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
		const shape = this.kind.shape;
		if (shape === 'squares') {
			this.distance = f(this.distance - 1);
			if (this.distance < 0) {
				this.distance = f(this.distance + 15);
			}
		} else if (shape === 'curl') {
			this.alpha = Math.min(toInt16(this.alpha + 2), 255);
			this.distance = f(this.distance - f(0.66));
			this.outer = f(this.outer - 1);
			if (this.distance < 0) {
				this.distance = f(this.distance + 15);
			}
			if (this.outer < 0) {
				this.outer = f(this.outer + 15);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out_ = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const { color, shape } = this.kind;
		const quad = (corners, onTop = false, tint = color) =>
			teiRect(
				this,
				corners.map(corner => plus(corner, at)),
				this.alpha,
				tint,
				ADDED,
				out_,
				onTop
			);
		for (const angle of this.angles) {
			if (shape === 'slice') {
				const middle = vec3(0, BASE, 0);
				quad([out(100, around(angle - 5)), out(100, around(angle + 5)), middle, middle], true);
			} else if (shape === 'wedge') {
				const [tip, left, right, back] = [-90, -7, 7, 90].map((turn, index) =>
					out(index === 1 || index === 2 ? 50 : 7, around(angle + turn))
				);
				quad([tip, left, right, back]);
			} else if (shape === 'squares') {
				const [left, right, backRight, backLeft] = [-20, 20, -160, 160].map(turn =>
					out(15, around(angle + turn))
				);
				for (let step = 0; step < 6; step++) {
					const reach = f(step * 15 + this.distance);
					if (reach > 100) {
						break;
					}
					if (reach > 0) {
						const along = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
						quad([backRight, left, right, backLeft].map(corner => plus(corner, along)));
					}
				}
			} else {
				this.curl(angle, this.distance, 15, quad, color);
				this.curl(angle, this.outer, 25, quad, [35, 35, 255]);
			}
		}
	}

	/** a curling spoke's row of squares, so far along and turned so far about it */
	curl(angle, distance, spread, quad, tint) {
		for (let step = 0; step < 7; step++) {
			const reach = f(step * 15 + distance);
			if (reach > 100) {
				break;
			}
			// the square turns with the spoke, and lies along it from where it last bent
			const passed = BENDS.filter(([past]) => reach > past).length;
			const turned = around(angle + passed * 5);
			const corners = [spread - 180, -spread, spread, 180 - spread].map(turn => out(15, around(turned + turn)));
			let way = angle;
			let rest = reach;
			const bends = BENDS.map(([past, length], index) => {
				if (reach <= past) {
					return vec3(0, 0, 0);
				}
				if (index > 0) {
					way = around(way + 5);
				}
				rest = f(reach - past);
				return vec3(f(cosine(way) * length), 0, f(sine(way) * length));
			});
			if (passed > 0) {
				way = around(way + 5);
			}
			bends.push(vec3(f(rest * cosine(way)), 0, f(rest * sine(way))));
			if (reach > 0) {
				quad(
					corners.map(corner => bends.reduce(plus, corner)),
					false,
					tint
				);
			}
		}
	}
}

/** the master: it follows its character; four spokes a tick for its first three */
export class ChargeFanEffect extends Effect {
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
		if (this.state.stateCnt <= 2) {
			const kind = CHARGE_FANS.get(this.state.type);
			const spokes = this.LaunchEffectPrim(kind.count, vec3(0, 0, 0), Spokes);
			this.state.currentPrimitive = spokes;
			spokes.state.renderFlag = 1 | 4;
			spokes.state.duration = this.state.duration;
			spokes.send(kind, this.state.stateCnt * 4);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of CHARGE_FANS.keys()) {
	registerRagEffect(id, ChargeFanEffect);
}
