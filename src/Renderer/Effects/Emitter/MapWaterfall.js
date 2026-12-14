/**
 * Renderer/Effects/Emitter/MapWaterfall.js
 *
 * A map's little waterfalls: effect id 821 (EF_WATERFALL_ANI, the falls of Brasilis and its dungeon, and of
 * Malaya's fields), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's WaterBubble, its PP_WATERFALL_PANELS primitive),
 * frame by frame (tests/renderer/MapWaterfallDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn, for a fall as wide as the record says (40 if it says less than 20), turned as it says: four
 * panels playing animations of 30 frames (27 for the bubbles), a frame a tick, at alpha 230 over what is
 * behind them:
 * - the water at the top, lying flat, twice the width up, reaching the width back (effect\W_A_water_*.tga);
 * - the fall, standing, its upper half (effect\W_B_water_*.tga) and its lower half (effect\W_C_water_*.tga);
 * - the foam at its foot, a step in front and 0.6 of the width high (effect\W_bubble*.tga).
 *
 * The numbers are single precision, rounded at each step (Math.fround), as the client's are.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, sine } from './MapTorch.js';

const f = Math.fround;

const FRAMES = 30;
const BUBBLE_FRAMES = 27;
const ALPHA = 230;
const SOURCE_BLEND = 5;
/** the panels are drawn over what is behind them (D3DBLEND_INVSRCALPHA) */
const DESTINATION_BLEND = 6;
/** the width of a fall a record leaves too narrow */
const DEFAULT_WIDTH = 40;
const NARROWEST = 20;
/** how far the panels reach either side of the spot, as parts of the width */
const RIGHT = 0.5;
const LEFT = -0.5;
const FOAM_RIGHT = 0.4699999988079071;
const FOAM_LEFT = -0.4699999988079071;
/** the foam: how far in front of the fall, and how high, as a part of the width */
const FOAM_FRONT = -1;
const FOAM_HEIGHT = 0.6000000238418579;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the animations' frames, in the order the client loads them */
function textureNames() {
	const two = index => String(index).padStart(2, '0');
	return [
		...Array.from({ length: FRAMES }, (_, index) => `effect\\W_C_water_${two(index)}.tga`),
		...Array.from({ length: FRAMES }, (_, index) => `effect\\W_B_water_${two(index)}.tga`),
		...Array.from({ length: BUBBLE_FRAMES }, (_, index) => `effect\\W_bubble${two(index + 1)}.tga`),
		...Array.from({ length: FRAMES }, (_, index) => `effect\\W_A_water_${two(index)}.tga`)
	];
}
const LOWER = 0;
const UPPER = 30;
const FOAM = 60;
const TOP = 87;

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/** the fall's panels */
export class WaterfallPanels extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.width = DEFAULT_WIDTH;
		this.turn = 0;
		this.ticks = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} width of the fall, from the record
	 * @param {number} turn of the fall, from the record
	 */
	light(width, turn) {
		this.textures = textureNames().map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.width = width < NARROWEST ? DEFAULT_WIDTH : width;
		this.turn = turn >= 360 ? 0 : toInt16(turn);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.ticks += 1;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView();
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = [255, 255, 255].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const color = (ALPHA * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const destinationBlend = (channels[3] !== -1 ? channels[3] : DESTINATION_BLEND) >>> 0;
		const width = this.width;
		const cs = cosine(this.turn);
		const sn = sine(this.turn);
		const frame = this.ticks % FRAMES;
		// a point of a panel: across the fall (a part of the width), up, and out in front
		const at = (across, up, out) => vec3(f(f(cs * across) - f(sn * out)), up, f(f(sn * across) + f(cs * out)));
		const right = f(width * RIGHT);
		const left = f(width * LEFT);
		const high = f(-width * 2);
		const middle = -width;
		this.panel(
			0,
			[at(right, high, 0), at(left, high, 0), at(left, high, width), at(right, high, width)],
			TOP + frame,
			color,
			destinationBlend,
			view
		);
		this.panel(
			2,
			[at(right, 0, 0), at(left, 0, 0), at(left, middle, 0), at(right, middle, 0)],
			LOWER + frame,
			color,
			destinationBlend,
			view
		);
		this.panel(
			4,
			[at(right, middle, 0), at(left, middle, 0), at(left, high, 0), at(right, high, 0)],
			UPPER + frame,
			color,
			destinationBlend,
			view
		);
		const foamRight = f(f(cs * width) * FOAM_RIGHT);
		const foamLeft = f(f(cs * width) * FOAM_LEFT);
		const foamRightZ = f(f(sn * width) * FOAM_RIGHT);
		const foamLeftZ = f(f(sn * width) * FOAM_LEFT);
		const foamHigh = f(width * -FOAM_HEIGHT);
		const outX = f(sn * FOAM_FRONT);
		const outZ = f(cs * FOAM_FRONT);
		const foot = f(width * -0);
		const foam1 = vec3(f(foamRight - outX), foot, f(foamRightZ + outZ));
		const foam2 = vec3(f(foamLeft - outX), foot, f(foamLeftZ + outZ));
		const foam3 = vec3(foam2.x, foamHigh, foam2.z);
		const foam4 = vec3(foam1.x, foamHigh, foam1.z);
		this.panel(6, [foam1, foam2, foam3, foam4], FOAM + (this.ticks % BUBBLE_FRAMES), color, destinationBlend, view);
	}

	/** a panel: two triangles of a texture, its corners around the spot */
	panel(first, corners, texture, color, destinationBlend, view) {
		const position = this.render.position;
		const [p1, p2, p3, p4] = corners.map(point =>
			vec3(f(point.x + position.x), f(point.y + position.y), f(point.z + position.z))
		);
		this.submit(
			first,
			[corner(p1, view, color, 0, 1), corner(p2, view, color, 1, 1), corner(p3, view, color, 1, 0)],
			texture,
			destinationBlend
		);
		this.submit(
			first + 1,
			[corner(p4, view, color, 0, 0), corner(p3, view, color, 1, 0), corner(p1, view, color, 0, 1)],
			texture,
			destinationBlend
		);
	}

	submit(index, vertices, texture, destinationBlend) {
		const triangle = this.triangles[index];
		triangle.vertices = vertices;
		triangle.texture = this.textures[texture];
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
		}
	}
}

/** the spot: starts its fall on its first tick */
export class MapWaterfall extends MapTorch {
	light() {
		const panels = this.LaunchEffectPrim(PP.PP_WATERFALL_PANELS, vec3(), WaterfallPanels);
		panels.state.renderFlag = FLAGS;
		panels.state.duration = this.state.duration;
		panels.light(this.state.param[0], this.state.param[1]);
	}
}

registerRagEffect(EF.EF_WATERFALL_ANI, MapWaterfall);
