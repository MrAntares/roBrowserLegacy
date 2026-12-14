/**
 * Renderer/Effects/Rag/PulseWall.js
 *
 * A low square wall round a cell that rises and breathes: EF_BOTTOM_MAG (Magnus Exorcismus' cells), EF_BOTTOM_SANC
 * (Sanctuary's), EF_BOTTOM_FOGWALL (Fog Wall's) and EF_POWER_OF_GAIA, 4 ids (CRagEffect's TexturedPulseKind, its
 * PP_RECT_UP primitive moved by PrimPulseRing and drawn by RenderRectUp).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PulseWallDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * Four walls of the kind's picture stand on the sides of a square (10 wide; Magnus' 5 wide), rising over 90 ticks to
 * a height that then breathes between 30% and 100% of its top, a degree a tick from a phase picked at random; Magnus'
 * walls are white and added (their top 50, or 10 with the client's lighter effects option), Sanctuary's pale green,
 * Fog Wall's dark grey with two more walls across, Gaia's yellow, its blue slowly coming and going. After a while
 * (Magnus' 864 ticks, Sanctuary's and Gaia's 1880) they fade.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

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

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/**
 * each id's wall: its picture, its top (a function of the lighter effects option), half its width, its alpha, the tick
 * it starts to fade after, its colour and blend; whether two walls cross it (Fog Wall's) and whether its blue comes
 * and goes (Gaia's)
 */
export const WALLS = new Map([
	[
		EF.EF_BOTTOM_MAG,
		{
			picture: 'effect\\ring_red.tga',
			top: () => (rt.g_serviceOptions.Get(229) != 0 ? 10 : 50),
			half: 5,
			alpha: 30,
			fades: 864,
			color: [255, 255, 255],
			blend: ADDED
		}
	],
	[
		EF.EF_BOTTOM_SANC,
		{
			picture: 'effect\\alpha_down.tga',
			top: () => 16,
			half: 2.5,
			alpha: 120,
			fades: 1880,
			color: [235, 255, 235],
			blend: BLENDED
		}
	],
	[
		EF.EF_BOTTOM_FOGWALL,
		{
			picture: 'effect\\ring_white.tga',
			top: () => 32,
			half: 2.5,
			alpha: 30,
			fades: 29999,
			color: [80, 80, 80],
			blend: BLENDED,
			crossed: true
		}
	],
	[
		EF.EF_POWER_OF_GAIA,
		{
			picture: 'effect\\ring_yellow.tga',
			top: () => 16,
			half: 2.5,
			alpha: 120,
			fades: 1880,
			// and its blue comes and goes
			color: [255, 255],
			blend: BLENDED,
			pulsing: true
		}
	]
]);

/** the wall */
export class PulseWall extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = WALLS.get(EF.EF_BOTTOM_MAG);
		this.process = 0;
		this.phase = 0;
		this.top = 0;
		this.alpha = 0;
		this.height = 0;
		/** Gaia's blue: where it starts, and how far it has come and whether it is going back */
		this.blue = 0;
		this.pulse = 0;
		this.back = false;
		this.triangles = Array.from({ length: 12 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of WALLS */
	stand(kind) {
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(kind.picture, 0, 0, 1, 0);
		this.phase = toInt16(random(360));
		this.top = kind.top();
		this.alpha = kind.alpha;
		if (kind.pulsing) {
			this.blue = random(50);
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.process += 1;
		this.phase += 1;
		if (this.phase >= 360) {
			this.phase -= 360;
		}
		if (this.process > this.kind.fades) {
			this.alpha = Math.max(0, this.alpha - 2);
		}
		// it breathes between 30% and 100% of its top, rising over its first 90 ticks
		this.height = f(f(f(this.top * sine(this.phase)) * f(0.35)) + f(this.top * f(0.65)));
		if (this.process < 90) {
			this.height = f(this.height * sine(this.process));
		}
		if (this.kind.pulsing) {
			if (!this.back) {
				this.pulse += 1;
				if (this.pulse > 200) {
					this.back = true;
					this.pulse = 200;
				}
			} else {
				this.pulse -= 1;
				if (this.pulse < 0) {
					this.back = false;
					this.pulse = 0;
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const half = this.kind.half;
		// the square's corners (the client turns them by a turn of 0), on the ground and raised
		const corner = (x, z) => vec3(f(f(cosine(0) * x) - f(sine(0) * z)), -1, f(f(sine(0) * x) + f(cosine(0) * z)));
		const a = corner(half, -half);
		const b = corner(-half, -half);
		const c = corner(half, half);
		const d = corner(-half, half);
		const raised = point => vec3(point.x, f(point.y - this.height), point.z);
		const [aUp, bUp, cUp, dUp] = [a, b, c, d].map(raised);
		const color = this.kind.pulsing
			? [...this.kind.color, toUint8(toInt(f(f(this.blue + 0) + this.pulse)))]
			: this.kind.color;
		for (const [low1, low2, high2, high1] of [
			[c, a, aUp, cUp],
			[a, b, bUp, aUp],
			[b, d, dUp, bUp],
			[d, c, cUp, dUp]
		]) {
			this.quad([low1, low2, high2, high1], this.alpha, color, out);
		}
		if (this.kind.crossed) {
			const alpha = Math.min(255, this.alpha * 2);
			this.quad([c, b, bUp, cUp], alpha, color, out);
			this.quad([a, d, dUp, aUp], alpha, color, out);
		}
	}

	/** two triangles of a picture (the client's RenderTeiRect), on the wall's place */
	quad([one, two, three, four], alpha, color, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? this.kind.blend : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const at = this.render.position;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)), out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** the master: on its character, puts up its wall at its start */
export class PulseWallEffect extends Effect {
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
			const wall = this.LaunchEffectPrim(PP.PP_RECT_UP, vec3(0, 0, 0), PulseWall);
			this.state.currentPrimitive = wall;
			wall.state.renderFlag = 1 | 4;
			wall.state.duration = this.state.duration;
			wall.stand(WALLS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of WALLS.keys()) {
	registerRagEffect(id, PulseWallEffect);
}
