/**
 * Renderer/Effects/Rag/DoubleRing.js
 *
 * The level 99 aura's sparkle (EF_LEVEL99_2, EF_LEVEL99_6), its green (EF_GREEN99_6) and its blue rings for the
 * 150 aura (EF_LEVEL99_150), 4 ids (CRagEffect's TexturedDoubleRing, its PP_3DAURA primitive drawn by
 * RenderSizedSquare).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/DoubleRingDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two flat squares of effect\\pikapika2.bmp lying 1 above the ground under the character, the
 * second turned 23 degrees from the first, white at alpha 200 and added; each breathes in and out (by its own phase,
 * half a turn apart, 3 degrees a tick) between 12 and 15 out. The green sparkle is the same in green; the 150 aura
 * lays two pairs, of effect\\emp shock.tga in pale blue and of effect\\cir0002.bmp in blue, the second between 19.2
 * and 24 out. Like the other level 99 auras it goes on when the game does not tick (following the character), and
 * starts again for good on its 99999998th tick.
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

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const WHITE = [255, 255, 255];

/** how far out */
const DISTANCE = 15;

/** the two squares */
export class Sparkles extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.squares = [];
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} [look] how far out, in what colour, how bright, and whether it fades over its last 25 ticks
	 * (8 a tick: the swirling cast's twin squares, TexturedTwinSpin's PP_TWIN_SPIN)
	 */
	lay(texture, { distance = DISTANCE, color = WHITE, alpha = 200, fades = false } = {}) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.distance = distance;
		this.color = color;
		this.fades = fades;
		this.squares = [
			{ turn: 0, phase: 0, alpha },
			{ turn: 23, phase: 180, alpha }
		];
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// it follows its master even when the game does not tick
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const square of this.squares) {
			square.phase = toInt16(square.phase + 3);
			if (square.phase >= 360) {
				square.phase = toInt16(square.phase - 360);
			}
			if (this.fades && this.state.stateCnt + 1 > this.state.duration - 25) {
				square.alpha = Math.max(0, toInt16(square.alpha - 8));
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
		for (const square of this.squares) {
			const breath = f(f(this.distance * f(0.1)) * f(sine(square.phase) + rt.g_projectionDepthNumerator));
			const radius = this.distance * 0.8 + breath;
			let angle = square.turn;
			const corners = [0, 1, 2, 3].map(index => {
				if (index > 0) {
					angle = angle + 90 >= 360 ? angle - 270 : angle + 90;
				}
				return vec3(f(f(cosine(angle) * radius) + at.x), f(-1 + at.y), f(f(sine(angle) * radius) + at.z));
			});
			teiRect(this, corners, square.alpha, this.color, ADDED, out);
		}
	}
}

/** the master: it follows its character, ticking when the game does not too; the squares at its first tick */
export class DoubleRingEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		// (the client's: a clock this far on goes round again, for good)
		if (this.state.stateCnt === 99999998) {
			this.state.stateCnt = 0;
			this.state.duration = 99999999;
		}
		if (this.state.stateCnt === 0) {
			for (const [texture, look] of DOUBLE_RINGS.get(this.state.type)) {
				const sparkles = this.LaunchEffectPrim(PP.PP_3DAURA, vec3(0, 0, 0), Sparkles);
				this.state.currentPrimitive = sparkles;
				sparkles.state.renderFlag = 1 | 4 | 8;
				sparkles.state.duration = this.state.duration;
				sparkles.lay(texture, look);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** the sparkle, of the client's level 0: 4 (white) */
const SPARKLE = [['effect\\pikapika2.bmp', {}]];

/** each id's pairs of squares: picture, and how far out and in what colour (the client's levels 1 to 3) */
export const DOUBLE_RINGS = new Map([
	[EF.EF_LEVEL99_2, SPARKLE],
	[EF.EF_LEVEL99_6, SPARKLE],
	[EF.EF_GREEN99_6, [['effect\\pikapika2.bmp', { color: [35, 255, 35] }]]],
	[
		EF.EF_LEVEL99_150,
		[
			['effect\\emp shock.tga', { color: [105, 105, 255] }],
			['effect\\cir0002.bmp', { distance: 24, color: [35, 35, 255] }]
		]
	]
]);

for (const id of DOUBLE_RINGS.keys()) {
	registerRagEffect(id, DoubleRingEffect);
}
