/**
 * Renderer/Effects/Emitter/MapForestLight.js
 *
 * A map's shafts of light: effect ids 307, 322, 323 and 324 (EF_FORESTLIGHT to EF_FORESTLIGHT4, the light
 * falling through Glast Heim's, Umbala's and Gefenia's roofs and trees), placed by a map's .rsw; and two that
 * glow up and fade on a character, EF_FORESTLIGHT5 and EF_ITEM_LIGHT.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's ForestLight, its PP_FOREST primitive), frame by
 * frame (tests/renderer/MapForestLightDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * How a shaft is drawn:
 * - Four five-sided tubes of effect\cloud11.tga, from the spot up to a point 300 above it and 70 back on x
 *   and z (EF_FORESTLIGHT4's: 60 above, 15 back), each a little wider than the one before.
 * - The second and fourth tubes breathe: their width swings by half a unit, a full swing every 720 ticks
 *   (the fourth half a swing ahead).
 * - A pale green light (230, 255, 230), faint: an alpha of 40 (EF_FORESTLIGHT3's 30, EF_FORESTLIGHT4's 25).
 * - EF_FORESTLIGHT5's (from 30) and EF_ITEM_LIGHT's (from 0) tubes brighten by one a tick for their first 40
 *   ticks and dim by one a tick from their 141st; the fourth tube, half a swing ahead, only ever dims.
 * - The glow of EF_FORESTLIGHT6 (Rag/GroundHalo.js', the client's flag 13: FOREST_GLOW) is EF_FORESTLIGHT3's, its
 *   tubes but the fourth brightening by one a tick for their first 40 ticks, and never dimming, in blue (80, 80, 255).
 *
 * The numbers are single precision, rounded at each step (Math.fround).
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, sine } from './MapTorch.js';

const f = Math.fround;

const TEXTURE = 'effect\\cloud11.tga';
const COLOR = [230, 255, 230];
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 2;
/** a tube's five sides, this many degrees apart */
const SIDE = 72;

/**
 * The kinds of shaft: each tube's width (from its first), the alpha, and how far up and back its top is.
 * The client's flags: 0, 1, 2, 10, 12 and 11.
 */
const KINDS = new Map([
	[EF.EF_FORESTLIGHT, { widths: [2, 3, 4, 2], alpha: 40, top: { back: 70, up: 300 } }],
	[EF.EF_FORESTLIGHT2, { widths: [4, 6, 8, 4], alpha: 40, top: { back: 70, up: 300 } }],
	[EF.EF_FORESTLIGHT3, { widths: [1, 1.5, 2, 1], alpha: 30, top: { back: 70, up: 300 } }],
	[EF.EF_FORESTLIGHT4, { widths: [2, 3, 4, 2], alpha: 25, top: { back: 15, up: 60 } }],
	[EF.EF_FORESTLIGHT5, { widths: [1, 1.5, 2, 1], alpha: 30, top: { back: 70, up: 300 }, fades: true }],
	[EF.EF_ITEM_LIGHT, { widths: [4, 6, 8, 4], alpha: 0, top: { back: 70, up: 300 }, fades: true }]
]);

/** EF_FORESTLIGHT6's shaft (the client's flag 13): blue, it brightens for its first 40 ticks, and stays */
export const FOREST_GLOW = {
	widths: [1, 1.5, 2, 1],
	alpha: 30,
	top: { back: 70, up: 300 },
	brightens: true,
	color: [80, 80, 255]
};

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/** the shaft: its four tubes */
export class ForestShaft extends Primitive {
	constructor() {
		super();
		this.tubes = [];
		this.fades = false;
		this.brightens = false;
		this.color = COLOR;
		this.texture = null;
		/** a triangle for each half of each side of each tube, reused frame to frame */
		this.triangles = Array.from({ length: 4 * 5 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** its tubes, standing at a spot */
	light(kind, spot) {
		this.fades = Boolean(kind.fades);
		this.brightens = Boolean(kind.brightens);
		this.color = kind.color || COLOR;
		this.texture = rt.g_texMgr.Load(TEXTURE, 0, 0, 1, 0);
		const top = vec3(f(spot.x - kind.top.back), f(spot.y - kind.top.up), f(spot.z - kind.top.back));
		this.tubes = kind.widths.map((width, index) => ({
			alpha: kind.alpha,
			width: f(width),
			restingWidth: f(width),
			// the fourth starts half a swing ahead
			ticks: index === 3 ? 180 : 0,
			breathes: index === 1 || index === 3,
			turn: index * 25,
			bottom: vec3(spot.x, spot.y, spot.z),
			top: vec3(top.x, top.y, top.z)
		}));
	}

	/** one tick: false once its time is up */
	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const tube of this.tubes) {
			tube.ticks += 1;
			if (this.fades) {
				if (tube.ticks <= 40) {
					tube.alpha += 1;
				} else if (tube.ticks > 140) {
					tube.alpha -= 1; // past 0 it is never drawn, and never brightens again
				}
			} else if (this.brightens && tube.ticks <= 40) {
				tube.alpha += 1;
			}
			if (tube.breathes) {
				const phase = toInt((tube.ticks % 720) / 2);
				tube.width = f(tube.restingWidth + f(sine(phase) * 0.5));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** each tube's five sides, a quad each */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView();
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = this.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destinationBlend = (channels[3] !== -1 ? channels[3] : DESTINATION_BLEND) >>> 0;
		let next = 0;
		for (const tube of this.tubes) {
			if (tube.alpha <= 0) {
				continue;
			}
			const color = (tube.alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
			let lastBottom = null;
			let lastTop = null;
			for (let side = 0; side <= 5; side++) {
				let angle = tube.turn + side * SIDE;
				if (angle >= 360) {
					angle -= 360;
				}
				const dx = f(tube.width * cosine(angle));
				const dz = f(tube.width * sine(angle));
				const bottom = vec3(f(tube.bottom.x + dx), tube.bottom.y, f(tube.bottom.z + dz));
				const top = vec3(f(tube.top.x + dx), tube.top.y, f(tube.top.z + dz));
				if (side !== 0) {
					this.submit(
						next++,
						[
							corner(lastBottom, view, color, 0, 1),
							corner(bottom, view, color, 1, 1),
							corner(top, view, color, 1, 0)
						],
						destinationBlend
					);
					this.submit(
						next++,
						[
							corner(lastTop, view, color, 0, 0),
							corner(top, view, color, 1, 0),
							corner(lastBottom, view, color, 0, 1)
						],
						destinationBlend
					);
				}
				lastBottom = bottom;
				lastTop = top;
			}
		}
	}

	submit(index, vertices, destinationBlend) {
		const triangle = this.triangles[index];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
		}
	}
}

/** the shaft's spot: launches it on its first tick */
export class MapForestLight extends MapTorch {
	light() {
		const shaft = this.LaunchEffectPrim(PP.PP_FOREST, vec3(), ForestShaft);
		shaft.state.renderFlag = FLAGS;
		shaft.state.duration = this.state.duration;
		shaft.light(KINDS.get(this.state.type), this.render.position);
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapForestLight);
}
