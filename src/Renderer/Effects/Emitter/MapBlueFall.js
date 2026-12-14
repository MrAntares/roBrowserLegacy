/**
 * Renderer/Effects/Emitter/MapBlueFall.js
 *
 * The blue falls of Juperos: effect ids 557 (EF_BLUEFALL), 558 (EF_BLUEFALL_90), 559 (EF_FASTBLUEFALL) and 560
 * (EF_FASTBLUEFALL_90), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's WaterfallSheets, its PP_WATERFALL primitive, drawn by
 * RenderScrollColumn), frame by frame (tests/renderer/MapBlueFallDiff.test.js), and against the client's own
 * frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: four sheets of falling water, one behind another, standing where the spot was placed on its
 * first tick (the spot never follows its actor after that). Sheet n (0 to 3):
 * - is 36 + n units wide (half of it either side), and stands n / 4 - 1 units in front of the spot (the _90
 *   ids turn it a quarter: it then runs along z, standing that far along x);
 * - is a column of five rows of 40 units, from the spot up, scrolling down by 40 units every so many ticks
 *   (80 - 13 n ticks; the fast ids 30 - 6 n), its top row cut down and its bottom row cut short so the column
 *   always ends where it starts;
 * - plays effect\waterfall11, 12 and 13 in turn down its rows, moving one texture on every time it scrolls a
 *   full row;
 * - is drawn blue (55, 55, 255), alpha 120, added onto what is behind it (source alpha / one). A map effect
 *   asking for other colours or another blend (the master's colour channels) gets those.
 *
 * EF_MAP_MAGICWALL's sheets (MapMagicWall.js) are still: one row each of effect\alpha_down.tga, from the spot 40 up,
 * magenta (255, 55, 255) at alpha 70.
 *
 * The numbers are single precision, rounded at each step (Math.fround), as the client's are.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS } from './MapTorch.js';

const f = Math.fround;

const TEXTURES = ['effect\\waterfall11.tga', 'effect\\waterfall12.tga', 'effect\\waterfall13.tga'];
const SHEETS = 4;
const ROWS = 5;
/** a row's height, and how far a sheet scrolls before it starts again */
const ROW = 40;
/** the share of a row scrolled, per unit (1 / 40, as the client's float holds it) */
const ROW_SHARE = 0.02500000037252903;
/** a sheet's half width before the depth average: 36, 37, 38 and 39 */
const HALF_WIDTH = 36;
/** a sheet's ticks to scroll a row: 80 - 13 n (fast: 30 - 6 n) */
const SLOW = { ticks: 80, less: 13 };
const FAST = { ticks: 30, less: 6 };
const ALPHA = 120;
const COLOR = [55, 55, 255];
/** the magic wall's sheets */
const WALL_TEXTURE = 'effect\\alpha_down.tga';
const WALL_ALPHA = 70;
const WALL_COLOR = [255, 55, 255];
const SOURCE_BLEND = 5;
/** the sheets are added onto what is behind them (D3DBLEND_ONE) */
const DESTINATION_BLEND = 2;

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/** the four sheets of the fall */
export class BlueFallSheets extends Primitive {
	constructor() {
		super();
		this.textures = [];
		/** the _90 ids: the sheets run along z */
		this.turned = false;
		this.speed = SLOW;
		/** the magic wall's: one row, never scrolling */
		this.still = false;
		this.alpha = ALPHA;
		this.color = COLOR;
		/** ticks the sheets have scrolled */
		this.ticks = 0;
		this.triangles = Array.from({ length: SHEETS * ROWS * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {boolean} turned the sheets run along z
	 * @param {boolean} fast the sheets scroll faster
	 */
	light(turned, fast) {
		this.textures = TEXTURES.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.turned = turned;
		this.speed = fast ? FAST : SLOW;
	}

	/** the magic wall's: still, one row each, magenta */
	wall() {
		this.textures = TEXTURES.map(() => rt.g_texMgr.Load(WALL_TEXTURE, 0, 0, 1, 0));
		this.still = true;
		this.alpha = WALL_ALPHA;
		this.color = WALL_COLOR;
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
		const [red, green, blue] = this.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const color = (this.alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const destinationBlend = (channels[3] !== -1 ? channels[3] : DESTINATION_BLEND) >>> 0;
		const submitted = { count: 0 };
		for (let sheet = 0; sheet < SHEETS; ++sheet) {
			const frames = this.speed.ticks - Math.imul(sheet, this.speed.less);
			// how far down the sheet has scrolled (it falls, so from the row's top), and its textures' turn
			const scroll = this.still ? 0 : f(ROW - f(f((this.ticks % frames) * ROW) / frames));
			const shift = this.still ? 0 : Math.trunc((this.ticks % Math.imul(frames, 3)) / frames);
			const cut = f(scroll * ROW_SHARE);
			const halfWidth = HALF_WIDTH + sheet;
			const left = f(-halfWidth * rt.g_depthAverageHalf);
			const right = f(halfWidth * rt.g_depthAverageHalf);
			const depth = f(f(sheet * 0.25) - 1);
			// a point of the sheet: across it, and up
			const at = this.turned ? (across, up) => vec3(depth, up, across) : (across, up) => vec3(across, up, depth);
			for (let row = 0; row < (this.still ? 1 : ROWS); ++row) {
				let top = f(scroll - row * ROW);
				let bottom = f(scroll - (row + 1) * ROW);
				let [vTop, vBottom] = [0, 1];
				if (row === 0) {
					// the top row: only the part scrolled in shows
					top = f(top - f(f(top - bottom) * cut));
					vTop = cut;
				} else if (row === ROWS - 1) {
					// the bottom row: only the part not yet scrolled out shows
					bottom = f(f(f(top - bottom) * f(1 - cut)) + bottom);
					vBottom = cut;
				}
				const texture = ((((row % 3) - shift) % 3) + 3) % 3;
				this.quad(
					submitted,
					[at(left, bottom), at(right, bottom), at(right, top), at(left, top)],
					[vTop, vBottom],
					this.textures[texture],
					color,
					destinationBlend,
					view
				);
			}
		}
	}

	/** a row: two triangles, its corners (bottom left, bottom right, top right, top left) around the spot */
	quad(submitted, corners, [vTop, vBottom], texture, color, destinationBlend, view) {
		const position = this.render.position;
		const [bottomLeft, bottomRight, topRight, topLeft] = corners.map(point =>
			vec3(f(point.x + position.x), f(point.y + position.y), f(point.z + position.z))
		);
		this.submit(
			submitted,
			[
				corner(bottomLeft, view, color, 0, vBottom),
				corner(bottomRight, view, color, 1, vBottom),
				corner(topRight, view, color, 1, vTop)
			],
			texture,
			destinationBlend
		);
		this.submit(
			submitted,
			[
				corner(topLeft, view, color, 0, vTop),
				corner(topRight, view, color, 1, vTop),
				corner(bottomLeft, view, color, 0, vBottom)
			],
			texture,
			destinationBlend
		);
	}

	submit(submitted, vertices, texture, destinationBlend) {
		const triangle = this.triangles[submitted.count];
		triangle.vertices = vertices;
		triangle.texture = texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
			submitted.count += 1;
		}
	}
}

/** which way each id's sheets run, and how fast they scroll */
const KINDS = new Map([
	[EF.EF_BLUEFALL, { turned: false, fast: false }],
	[EF.EF_BLUEFALL_90, { turned: true, fast: false }],
	[EF.EF_FASTBLUEFALL, { turned: false, fast: true }],
	[EF.EF_FASTBLUEFALL_90, { turned: true, fast: true }]
]);

/** the spot: on its first tick, takes its actor's place and starts its sheets there */
export class MapBlueFall extends Effect {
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
		if (this.state.stateCnt === 0) {
			this.render.position.x = actor.render.position.x;
			this.render.position.y = actor.render.position.y;
			this.render.position.z = actor.render.position.z;
			const { turned, fast } = KINDS.get(this.state.type);
			const sheets = this.LaunchEffectPrim(PP.PP_WATERFALL, vec3(), BlueFallSheets);
			sheets.state.renderFlag = FLAGS;
			sheets.state.duration = this.state.duration;
			sheets.light(turned, fast);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapBlueFall);
}
