/**
 * Renderer/Effects/Emitter/MapBigPortal.js
 *
 * Juperos's big portals: effect ids 561 (EF_BIG_PORTAL) and 562 (EF_BIG_PORTAL2), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TexturedMagicRing, its PP_HEAL primitive drawn by
 * Render3DCasting and its PP_WIND primitive drawn by RenderRiseArc), frame by frame
 * (tests/renderer/MapBigPortalDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn, in (100, 100, 255) added to what is behind it (source alpha / one), unless the master's colour
 * channels say another colour or blend:
 * - on the spot's first tick, three rings of effect\magic_violet.tga, 7, 5.5 and 4 out, each a band of 20
 *   upright panels (40 triangles), the texture laid once round it. Each starts at a random turn (the client's
 *   rand(), one draw a ring) and turns 6, 7 and 8 degrees a tick; each rises over 90 ticks (a quarter of a
 *   sine) to 80 high, and fades in over 15 ticks, 2 alpha a tick (to 30). Those of EF_BIG_PORTAL fade out
 *   again from their 1400th tick, 2 a tick to nothing; those of EF_BIG_PORTAL2 never do. The rings stay with
 *   the spot.
 * - on its third tick, four arcs of effect\cloud11.tga, 13, 11, 9 and 8 out and 2.5, 5, 7.5 and 10 up, each
 *   a strip of upright panels 1.5 high, starting a quarter turn apart. Each turns 5 degrees a tick and opens
 *   3 degrees a tick from 30 degrees to 120 (its panels a 21st of the arc wide, rounded down to whole degrees,
 *   so up to 30 of them, the panels past the 20th repeating the 20th's slice of the texture); each fades in
 *   over 11 ticks, 10 alpha a tick (to 110), and stays. The arcs stay where the spot was on its third tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint8, vec3, vset } from '../RagEffect/CppRuntime.js';
import { FLAGS, sine } from './MapTorch.js';

const f = Math.fround;

/** the colour of every panel (the primitives' size 4), and its blend */
const COLOR = [100, 100, 255];
const SOURCE_BLEND = 5;
/** added to what is behind them (D3DBLEND_ONE) */
const DESTINATION_BLEND = 2;
/** the texture's bottom edge (the client's projection depth numerator, 1) */
const BOTTOM_V = 1;
/** a band's texture is laid across 21 slices */
const SLICES = 21;
/** the panels lean out from flat by a quarter turn: upright */
const UPRIGHT = 90;

const RING_TEXTURE = 'effect\\magic_violet.tga';
const RINGS = [
	{ distance: 7, spin: 6 },
	{ distance: 5.5, spin: 7 },
	{ distance: 4, spin: 8 }
];
/** the panels of a ring, and the degrees each spans */
const RING_PANELS = 20;
const RING_PANEL_DEGREES = 18;
/** a ring rises over RISE_TICKS (a quarter sine) to RING_HEIGHT */
const RING_HEIGHT = 80;
const RISE_TICKS = 90;
/** a ring fades in for its first ticks, by FADE_IN a tick (to 30) */
const FADE_IN_TICKS = 16;
const FADE_IN = 2;
/** EF_BIG_PORTAL's rings fade out from their tick 1400, by FADE_OUT a tick */
const FADE_OUT_FROM = 1400;
const FADE_OUT = 2;

const WIND_TEXTURE = 'effect\\cloud11.tga';
const WINDS = [
	{ distance: 13, up: 2.5, turn: 0 },
	{ distance: 11, up: 5, turn: 90 },
	{ distance: 9, up: 7.5, turn: 180 },
	{ distance: 8, up: 10, turn: 270 }
];
/** the arcs are launched on this tick of the spot */
const WIND_TICK = 2;
/** an arc's panels are 1.5 high */
const WIND_HEIGHT = 1.5;
/** an arc turns WIND_SPIN a tick and opens WIDEN a tick, from WIND_ARC to WIDEST degrees */
const WIND_SPIN = 5;
const WIND_ARC = 30;
const WIDEN = 3;
const WIDEST = 120;
/** an arc fades in for its first ticks, by WIND_FADE_IN a tick (to 110) */
const WIND_FADE_IN_TICKS = 12;
const WIND_FADE_IN = 10;
/** an arc's panels: a 21st of its arc, the texture slices past the 20th all the 20th's (slice 19) */
const WIND_STEPS = 21;
const LAST_SLICE = 19;
/** the most panels an arc has (38, at 39 degrees in steps of 1) */
const WIND_PANELS = 40;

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

/** the panels of a band of upright panels, drawn the client's way (RenderTeiRect) */
class Bands extends Primitive {
	constructor(triangles) {
		super();
		this.texture = null;
		this.triangles = Array.from({ length: triangles }, () => makeStruct('RenderTriangle'));
	}

	/** how its panels are drawn this frame, or null when they are not */
	start() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return null;
		}
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = COLOR.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		return {
			index: 0,
			rgb: red * 0x10000 + green * 0x100 + blue,
			destinationBlend: (channels[3] === -1 ? DESTINATION_BLEND : channels[3]) >>> 0,
			view: cameraView().values
		};
	}

	/** an edge of a band: its foot and its head, out and up from the primitive */
	edge(angle, distance, up, height) {
		const cs = cosine(angle);
		const sn = sine(angle);
		const outward = f(cosine(UPRIGHT) * height);
		const rise = f(sine(UPRIGHT) * height);
		const position = this.render.position;
		const at = (x, y, z) => vec3(f(x + position.x), f(y + position.y), f(z + position.z));
		const footX = f(cs * distance);
		const footZ = f(sn * distance);
		return {
			foot: at(footX, 0 - up, footZ),
			head: at(f(footX + f(cs * outward)), -f(rise + up), f(footZ + f(sn * outward)))
		};
	}

	/** a panel between two edges: its slice of the texture, as two triangles */
	panel(slice, from, to, alpha, out) {
		const color = (alpha * 0x1000000 + out.rgb) >>> 0;
		const left = slice === 0 ? 0 : f(slice / SLICES);
		const right = f((slice + 1) / SLICES);
		this.submit(
			[
				corner(from.foot, out.view, color, left, BOTTOM_V),
				corner(to.foot, out.view, color, right, BOTTOM_V),
				corner(to.head, out.view, color, right, 0)
			],
			out
		);
		this.submit(
			[
				corner(from.head, out.view, color, left, 0),
				corner(to.head, out.view, color, right, 0),
				corner(from.foot, out.view, color, left, BOTTOM_V)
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

/** the three violet rings */
export class PortalRings extends Bands {
	constructor() {
		super(RINGS.length * RING_PANELS * 2);
		this.rings = [];
		this.fadesOut = true;
	}

	/** @param {boolean} fadesOut whether the rings fade out (EF_BIG_PORTAL) */
	light(fadesOut) {
		this.texture = rt.g_texMgr.Load(RING_TEXTURE, 0, 0, 1, 0);
		this.fadesOut = fadesOut;
		this.rings = RINGS.map(({ distance, spin }) => ({
			distance,
			spin,
			/** the angle of its first edge, in degrees: random, one draw a ring */
			turn: (rt.rand() % 360) | 0,
			ticks: 0,
			alpha: 0,
			height: 0
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// the rings stay with the spot, even on a frame with no tick
		vset(this.render.position, master.render.position);
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const ring of this.rings) {
			ring.ticks += 1;
			ring.turn += ring.spin;
			if (ring.turn >= 360) {
				ring.turn -= 360;
			}
			if (this.fadesOut && ring.ticks >= FADE_OUT_FROM) {
				ring.alpha = Math.max(ring.alpha - FADE_OUT, 0);
			} else if (ring.ticks < FADE_IN_TICKS) {
				// (the client caps it at 180, which it never reaches)
				ring.alpha += FADE_IN;
			}
			ring.height = ring.ticks <= RISE_TICKS ? f(RING_HEIGHT * sine(ring.ticks)) : RING_HEIGHT;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		const out = this.start();
		if (!out) {
			return;
		}
		for (const ring of this.rings) {
			let previous = null;
			for (let edge = 0; edge <= RING_PANELS; edge++) {
				// the last edge closes the ring where it began
				const angle = edge === RING_PANELS ? ring.turn : (edge * RING_PANEL_DEGREES + ring.turn) % 360;
				const current = this.edge(angle, ring.distance, 0, ring.height);
				if (previous) {
					this.panel(edge - 1, previous, current, ring.alpha, out);
				}
				previous = current;
			}
		}
	}
}

/** the four swirling arcs */
export class PortalWinds extends Bands {
	constructor() {
		super(WINDS.length * WIND_PANELS * 2);
		this.winds = [];
	}

	light() {
		this.texture = rt.g_texMgr.Load(WIND_TEXTURE, 0, 0, 1, 0);
		this.winds = WINDS.map(({ distance, up, turn }) => ({ distance, up, turn, arc: WIND_ARC, ticks: 0, alpha: 0 }));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const wind of this.winds) {
			wind.ticks += 1;
			wind.turn += WIND_SPIN;
			if (wind.turn >= 360) {
				wind.turn -= 360;
			}
			wind.arc = Math.min(wind.arc + WIDEN, WIDEST);
			if (wind.ticks < WIND_FADE_IN_TICKS) {
				// (the client caps it at 250, which it never reaches)
				wind.alpha += WIND_FADE_IN;
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		const out = this.start();
		if (!out) {
			return;
		}
		for (const wind of this.winds) {
			const step = toInt(wind.arc / WIND_STEPS);
			let slice = 0;
			let previous = null;
			for (let offset = 0; offset < wind.arc; offset += step) {
				const current = this.edge((wind.turn + offset) % 360, wind.distance, wind.up, WIND_HEIGHT);
				if (previous) {
					this.panel(slice, previous, current, wind.alpha, out);
					slice = Math.min(slice + 1, LAST_SLICE);
				}
				previous = current;
			}
		}
	}
}

/** the spot: raises its rings on its first tick and its arcs on its third */
export class MapBigPortal extends Effect {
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
			const rings = this.LaunchEffectPrim(PP.PP_HEAL, vec3(), PortalRings);
			rings.state.renderFlag = FLAGS;
			rings.state.duration = this.state.duration;
			rings.light(this.state.type === EF.EF_BIG_PORTAL);
		}
		if (this.state.stateCnt === WIND_TICK) {
			const winds = this.LaunchEffectPrim(PP.PP_WIND, vec3(), PortalWinds);
			winds.state.renderFlag = FLAGS;
			winds.state.duration = this.state.duration;
			winds.light();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_BIG_PORTAL, MapBigPortal);
registerRagEffect(EF.EF_BIG_PORTAL2, MapBigPortal);
