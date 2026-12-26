/**
 * Renderer/Effects/Emitter/MapPillar.js
 *
 * A map's pillars of light: effect ids 231 (EF_MAPPILLAR) and 247 (EF_MAPPILLAR2), blue, 259 (EF_MAPPILLAR3),
 * green, and 260 (EF_MAPPILLAR4), red, placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the client's own frames.
 *
 * What is drawn: four rings, one inside another, each a band of 20 panels (40 triangles) round the spot,
 * standing almost upright (leaning out at 89 degrees), its texture (effect\ring_blue.tga, magic_green.tga or
 * ring_red.tga) laid once round the ring, adding to what is behind it (source alpha / one):
 * - the rings are 2, 2.5, 3 and 3.5 out (11 to 12.5 for EF_MAPPILLAR2), at alpha 50 (70 for EF_MAPPILLAR2),
 *   in (100, 100, 255), (100, 255, 100) for EF_MAPPILLAR3, or (255, 100, 100) for EF_MAPPILLAR4; the master's
 *   colour channels, when it has them, replace that colour and that blend;
 * - each turns a degree a tick, a quarter turn from the one before;
 * - they rise one after another, 30 ticks apart, the outermost first (111 ticks after the spot's first, the
 *   innermost 201), each over 90 ticks (a quarter of a sine) to 120 high; 600 ticks after it began to rise,
 *   each sinks a unit a tick to nothing.
 * The spot stays where it was on its first tick; the rings stay with the spot.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, sine } from './MapTorch.js';

const f = Math.fround;

const KINDS = new Map([
	[EF.EF_MAPPILLAR, { texture: 'effect\\ring_blue.tga', color: [100, 100, 255], alpha: 50, inner: 2 }],
	[EF.EF_MAPPILLAR2, { texture: 'effect\\ring_blue.tga', color: [100, 100, 255], alpha: 70, inner: 11 }],
	[EF.EF_MAPPILLAR3, { texture: 'effect\\magic_green.tga', color: [100, 255, 100], alpha: 50, inner: 2 }],
	[EF.EF_MAPPILLAR4, { texture: 'effect\\ring_red.tga', color: [255, 100, 100], alpha: 50, inner: 2 }]
]);

const RINGS = 4;
/** how much further out each ring is than the one before */
const RING_STEP = 0.5;
/** the panels of a ring, and the degrees each spans */
const PANELS = 20;
const PANEL_DEGREES = 18;
/** the texture is laid across 21 slices, of which a ring's 20 panels take the first 20 */
const PANELS_TEXTURE = 21;
/** each ring starts this many ticks behind the one before, and a quarter turn on */
const STAGGER = 30;
const QUARTER = 90;
/** a ring rises at RISE, over RISE_TICKS (a quarter sine), and sinks a unit a tick from SINK on (its own count) */
const RISE = 200;
const RISE_TICKS = 90;
const SINK = 800;
const HEIGHT = 120;
/** the rings lean out from upright by a degree */
const LEAN = 89;
const SOURCE_BLEND = 5;
/** added to what is behind them (D3DBLEND_ONE) */
const DESTINATION_BLEND = 2;
/** the texture's bottom edge (the client's projection depth numerator, 1) */
const BOTTOM_V = 1;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const _out = { index: 0, color: 0, destinationBlend: 0, view: null };
const _prevEdge = { foot: vec3(), head: vec3() };
const _currEdge = { foot: vec3(), head: vec3() };
const _projPoint = vec3();
const _triVerts0 = [
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 })
];
const _triVerts1 = [
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 })
];

/** a triangle's corner, projected into a reused vertex */
function projectCorner(x, y, z, view, color, u, v, vertex) {
	_projPoint.x = x;
	_projPoint.y = y;
	_projPoint.z = z;
	rt.g_renderer.Project(_projPoint, view, vertex);
	vertex.specular = 0xff000000;
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
}

/** the four rings */
export class PillarRings extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.color = [255, 255, 255];
		this.alpha = 0;
		this.rings = [];
		this.triangles = Array.from({ length: RINGS * PANELS * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of KINDS */
	light(kind) {
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		this.color = kind.color;
		this.alpha = kind.alpha;
		this.rings = Array.from({ length: RINGS }, (_, index) => ({
			/** its own count of ticks, from where it starts behind the others */
			ticks: index * STAGGER,
			/** the angle of its first panel's edge, in degrees */
			turn: index * QUARTER,
			distance: f(f(index * RING_STEP) + kind.inner),
			top: HEIGHT,
			height: 0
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
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		for (const ring of this.rings) {
			ring.ticks += 1;
			ring.turn += 1;
			if (ring.turn >= 360) {
				ring.turn -= 360;
			}
			if (ring.ticks >= SINK) {
				ring.top = f(ring.top - 1);
				if (ring.top < 0) {
					ring.top = 0;
				}
			}
			if (ring.ticks < RISE) {
				ring.height = 0;
			} else if (ring.ticks <= RISE + RISE_TICKS) {
				ring.height = f(sine(ring.ticks - RISE) * ring.top);
			} else {
				ring.height = ring.top;
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const channels = this.state.master.state.colorChannels;
		const red = channels[0] !== -1 ? toUint8(channels[0]) : this.color[0];
		const green = channels[1] !== -1 ? toUint8(channels[1]) : this.color[1];
		const blue = channels[2] !== -1 ? toUint8(channels[2]) : this.color[2];
		_out.index = 0;
		_out.color = (this.alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		_out.destinationBlend = (channels[3] === -1 ? DESTINATION_BLEND : channels[3]) >>> 0;
		_out.view = view;
		const position = this.render.position;
		const px = position.x;
		const py = position.y;
		const pz = position.z;
		const outwardCoef = cosine(LEAN);
		const upCoef = sine(LEAN);
		for (const ring of this.rings) {
			let hasPrev = false;
			const outward = f(outwardCoef * ring.height);
			const up = f(upCoef * ring.height);
			for (let edge = 0; edge <= PANELS; edge++) {
				// the last edge closes the ring where it began
				const angle = (edge * PANEL_DEGREES + ring.turn) % 360;
				const cs = cosine(angle);
				const sn = sine(angle);
				const fx = f(cs * ring.distance);
				const fz = f(sn * ring.distance);
				_currEdge.foot.x = f(fx + px);
				_currEdge.foot.y = py;
				_currEdge.foot.z = f(fz + pz);
				_currEdge.head.x = f(f(fx + f(cs * outward)) + px);
				_currEdge.head.y = f(-up + py);
				_currEdge.head.z = f(f(fz + f(sn * outward)) + pz);
				if (hasPrev) {
					this.panel(edge - 1, _prevEdge, _currEdge, _out);
				}
				_prevEdge.foot.x = _currEdge.foot.x;
				_prevEdge.foot.y = _currEdge.foot.y;
				_prevEdge.foot.z = _currEdge.foot.z;
				_prevEdge.head.x = _currEdge.head.x;
				_prevEdge.head.y = _currEdge.head.y;
				_prevEdge.head.z = _currEdge.head.z;
				hasPrev = true;
			}
		}
	}

	/** a panel between two edges of a ring: its slice of the texture, as two triangles */
	panel(part, from, to, out) {
		const left = f(part / PANELS_TEXTURE);
		const right = f((part + 1) / PANELS_TEXTURE);
		const view = out.view;
		const color = out.color;

		projectCorner(from.foot.x, from.foot.y, from.foot.z, view, color, left, BOTTOM_V, _triVerts0[0]);
		projectCorner(to.foot.x, to.foot.y, to.foot.z, view, color, right, BOTTOM_V, _triVerts0[1]);
		projectCorner(to.head.x, to.head.y, to.head.z, view, color, right, 0, _triVerts0[2]);
		this.submit(_triVerts0, out);

		projectCorner(from.head.x, from.head.y, from.head.z, view, color, left, 0, _triVerts1[0]);
		projectCorner(to.head.x, to.head.y, to.head.z, view, color, right, 0, _triVerts1[1]);
		projectCorner(from.foot.x, from.foot.y, from.foot.z, view, color, left, BOTTOM_V, _triVerts1[2]);
		this.submit(_triVerts1, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, out) {
		const triangle = this.triangles[out.index];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = out.destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, this.state.renderFlag);
			out.index += 1;
		}
	}
}

/** the spot: on its first tick, takes where it is and raises its rings */
export class MapPillar extends Effect {
	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		if (this.state.stateCnt === 0) {
			this.render.position.x = spot.render.position.x;
			this.render.position.y = spot.render.position.y;
			this.render.position.z = spot.render.position.z;
			const rings = this.LaunchEffectPrim(PP.PP_MAPPILLAR, vec3(), PillarRings);
			rings.state.renderFlag = FLAGS;
			rings.state.duration = this.state.duration;
			rings.light(KINDS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapPillar);
}
