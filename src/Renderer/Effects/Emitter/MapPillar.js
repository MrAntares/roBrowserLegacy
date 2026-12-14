/**
 * Renderer/Effects/Emitter/MapPillar.js
 *
 * A map's pillars of light: effect ids 231 (EF_MAPPILLAR) and 247 (EF_MAPPILLAR2), blue, 259 (EF_MAPPILLAR3),
 * green, and 260 (EF_MAPPILLAR4), red, placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TexturedCrossStaged, its PP_MAPPILLAR primitive drawn
 * by Render3DCasting), frame by frame (tests/renderer/MapPillarDiff.test.js), and against the client's own
 * frames (tests/db/RagEffectCapture.test.js).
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

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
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
		const [red, green, blue] = this.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const color = (this.alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const destinationBlend = (channels[3] === -1 ? DESTINATION_BLEND : channels[3]) >>> 0;
		const position = this.render.position;
		const at = point => vec3(f(point.x + position.x), f(point.y + position.y), f(point.z + position.z));
		const out = { index: 0, color, destinationBlend, view };
		for (const ring of this.rings) {
			let previous = null;
			for (let edge = 0; edge <= PANELS; edge++) {
				// the last edge closes the ring where it began
				const angle = (edge * PANEL_DEGREES + ring.turn) % 360;
				const cs = cosine(angle);
				const sn = sine(angle);
				const foot = vec3(f(cs * ring.distance), 0, f(sn * ring.distance));
				const outward = f(cosine(LEAN) * ring.height);
				const up = f(sine(LEAN) * ring.height);
				const head = vec3(f(foot.x + f(cs * outward)), -up, f(foot.z + f(sn * outward)));
				const current = { foot: at(foot), head: at(head) };
				if (previous) {
					this.panel(edge - 1, previous, current, out);
				}
				previous = current;
			}
		}
	}

	/** a panel between two edges of a ring: its slice of the texture, as two triangles */
	panel(part, from, to, out) {
		const left = f(part / PANELS_TEXTURE);
		const right = f((part + 1) / PANELS_TEXTURE);
		this.submit(
			[
				corner(from.foot, out.view, out.color, left, BOTTOM_V),
				corner(to.foot, out.view, out.color, right, BOTTOM_V),
				corner(to.head, out.view, out.color, right, 0)
			],
			out
		);
		this.submit(
			[
				corner(from.head, out.view, out.color, left, 0),
				corner(to.head, out.view, out.color, right, 0),
				corner(from.foot, out.view, out.color, left, BOTTOM_V)
			],
			out
		);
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
