/**
 * Renderer/Effects/Rag/SaintWing.js
 *
 * A pair of wings on a character's back (EF_SAINTWING), 1 id (CRagEffect's TexturedPair, its PP_SAINTWING primitive
 * moved by PrimSaintWing and drawn by RenderSaintWing).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SaintWingDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two wings of effect\\wing003.bmp, 10.55 up and 2 out, turned 135 and 45 degrees from the way the
 * player's character faces (the player's, whoever wears them), each a fan of ten feathers 10 long: five lit ones
 * (added, pale blue, fainter toward the root) opening and closing with a beat (20 to 40 degrees, a full beat every
 * 360 ticks), and five bright ones over them (blended, paler) growing 0 to 1 longer with the beat.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** an angle brought once into 0 to 359 */
function wrap(angle) {
	if (angle >= 360) {
		return angle - 360;
	}
	return angle < 0 ? angle + 360 : angle;
}

/** how high the wings are (the client's, from a value it leaves at 0) */
const HIGH = f(-9 - f((0 - 115) * f(0.17)));
const LONG = 10;
const OUT = 2;
const ALPHA = 200;

/** the wings: [turn from the player's way, whether drawn the other way round] */
const WINGS = [
	[135, true],
	[45, false]
];

/** the two wings */
export class Wings extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\wing003.bmp', 0, 0, 1, 0);
		this.beat = 0;
		this.open = 0;
		this.turns = [0, 0];
		this.triangles = Array.from({ length: 40 }, () => makeStruct('RenderTriangle'));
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
		this.beat = toInt16(this.beat + 1);
		if (this.beat >= 360) {
			this.beat = toInt16(this.beat - 360);
		}
		this.open = toInt16(toInt(f(f(sine(this.beat) * 20) + 20)));
		const player = rt.g_modeMgr.GetGameMode().scene.player;
		this.turns = WINGS.map(([turn]) => toInt16(toInt(f(player.render.angle + turn))));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		WINGS.forEach(([, reversed], wing) => {
			const turn = this.turns[wing];
			const left = wrap(turn - 65);
			const right = wrap(turn + 65);
			const way = wrap(turn);
			const root = [
				vec3(f(OUT * cosine(left)), HIGH, f(OUT * sine(left))),
				vec3(f(OUT * cosine(right)), HIGH, f(OUT * sine(right)))
			];
			for (let feather = 0; feather < 10; feather++) {
				const lit = feather < 5;
				const step = feather % 5;
				const long = lit ? LONG : f(LONG + f(f(f(0.5) * sine(this.beat)) + f(0.5)));
				const angle = (lit ? 0 : 45) + step * 3 + (lit ? this.open : 0);
				const reach = f(cosine(angle) * long);
				const rise = f(sine(angle) * long);
				const offset = [f(cosine(way) * reach), f(sine(way) * reach)];
				const tip = root.map(point => vec3(f(point.x + offset[0]), f(point.y - rise), f(point.z + offset[1])));
				const corners = [root[0], tip[0], tip[1], root[1]].map(point =>
					vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z))
				);
				if (reversed) {
					corners.reverse();
				}
				if (step < 4) {
					let alpha = ALPHA;
					for (let fade = 3; fade >= step; fade--) {
						alpha = toInt(f(alpha * f(0.7)));
					}
					teiRect(this, corners, toInt16(alpha), [105, 105, 255], ADDED, out);
				} else {
					teiRect(this, corners, ALPHA, [205, 205, 255], BLENDED, out);
				}
			}
		});
	}
}

/** the master: it follows its character; the wings at its first tick */
export class SaintWingEffect extends Effect {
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
			const wings = this.LaunchEffectPrim(PP.PP_SAINTWING, vec3(0, 0, 0), Wings);
			this.state.currentPrimitive = wings;
			wings.state.renderFlag = 1 | 4;
			wings.state.duration = this.state.duration;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_SAINTWING, SaintWingEffect);
