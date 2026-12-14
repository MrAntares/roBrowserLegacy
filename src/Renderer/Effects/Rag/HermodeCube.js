/**
 * Renderer/Effects/Rag/HermodeCube.js
 *
 * The little spinning block of Hermode's ground (EF_BOTTOM_HERMODE), 1 id (CRagEffect's TexturedSpin, its PP_HERMODE
 * primitive drawn by RenderHermode).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HermodeCubeDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, following the character: a box of effect\white02.bmp, 1.6 high, its corners 1.28 to 1.44 out (as
 * the box breathes, a degree a tick from a random phase) about a point 12 above the character's feet, turning a
 * degree a tick from a random turn and bobbing up and down by 2 as it turns; its six faces added, blue (250, 220, 190,
 * 130, 160 and 250 by face) with a little of a random grey (0 to 30), brightening 2 a tick to 140.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand() (the phase, the turn, then the grey).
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

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the box's height, and how high it stands */
const SIZE = f(1.6);
const HEIGHT = -12;

/** each face's blue: the top, the four sides, the bottom */
const BLUES = [250, 220, 190, 130, 160, 250];

/** the box */
export class SpinningBox extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.alpha = 0;
		this.phase = 0;
		this.turn = 0;
		this.grey = 0;
		this.triangles = Array.from({ length: BLUES.length * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	set(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.phase = random(360);
		this.turn = random(360);
		this.grey = random(31);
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
		if (this.alpha < 140) {
			this.alpha = toInt16(this.alpha + 2);
		}
		this.phase = this.phase === 359 ? 0 : this.phase + 1;
		this.turn = this.turn === 359 ? 0 : this.turn + 1;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const breath = f(f(SIZE * f(0.1)) * f(sine(this.phase) + 1));
		const radius = SIZE * 0.8 + breath;
		const top = f(HEIGHT + f(sine(this.turn) * 2));
		// its corners, a quarter turn apart, at the top and a box's height under it
		const corners = [0, 90, 180, 270].map(quarter => {
			const angle = (this.turn + quarter) % 360;
			const x = f(f(cosine(angle) * radius) + at.x);
			const z = f(f(sine(angle) * radius) + at.z);
			return { high: vec3(x, f(top + at.y), z), low: vec3(x, f(f(top - SIZE) + at.y), z) };
		});
		const [a, b, c, d] = corners;
		const faces = [
			[a.high, b.high, c.high, d.high],
			[a.high, b.high, b.low, a.low],
			[b.high, c.high, c.low, b.low],
			[c.high, d.high, d.low, c.low],
			[d.high, a.high, a.low, d.low],
			[a.low, b.low, c.low, d.low]
		];
		faces.forEach((face, index) =>
			teiRect(this, face, this.alpha, [this.grey, this.grey, BLUES[index]], ADDED, out)
		);
	}
}

/** the master: following its character; the box at its first tick */
export class HermodeCubeEffect extends Effect {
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
			const box = this.LaunchEffectPrim(PP.PP_HERMODE, vec3(0, 0, 0), SpinningBox);
			this.state.currentPrimitive = box;
			box.state.renderFlag = 1 | 4;
			box.state.duration = this.state.duration;
			box.set('effect\\white02.bmp');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_BOTTOM_HERMODE, HermodeCubeEffect);
