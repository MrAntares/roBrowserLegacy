/**
 * Renderer/Effects/Emitter/MapOldWaterfall.js
 *
 * A map's old-style waterfalls: effect ids 349 (EF_WATERFALL), 350 (EF_WATERFALL_90), 351 (EF_WATERFALL_SMALL),
 * 352 (EF_WATERFALL_SMALL_90), 353 (EF_WATERFALL_T2), 354 (EF_WATERFALL_T2_90, on no map, drawn the same way),
 * 355 (EF_WATERFALL_SMALL_T2) and 356 (EF_WATERFALL_SMALL_T2_90), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's Waterfall and FrostScatter, their PP_WATERFALL and
 * PP_FALLING_PETALS primitives), frame by frame (tests/renderer/MapOldWaterfallDiff.test.js), and against the
 * client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn, all of it lit on the spot's first tick, where the spot was then (it never follows it):
 * - the fall: four sheets one behind another (a unit apart, the first a unit in front of the spot), each as
 *   wide as 36, 37, 38 and 39 (18 to 21 for the small falls), standing across the spot (along the other axis
 *   for the _90 falls). Each sheet is five bands, 40 high, that scroll down a band every 80, 67, 54 and 41
 *   ticks, cycling three textures (effect\waterfall11 to 13.tga, waterfall31 to 33 for the _T2 falls); the top
 *   band fades in and the bottom one out as they scroll. A record's first parameter over 10 squeezes the fall's
 *   height to 10 parts in that many. Alpha 80, white, over what is behind (D3DBLEND_INVSRCALPHA).
 * - the spray: 40 sprays (20 for the small falls), each of four clusters of four specks (squares facing the
 *   camera, 4.5 from their centre to a corner, or 7 with effect\waterp1.tga, one spray in ten; the others
 *   effect\freeze_a_small.bmp). The specks start somewhere in a box around the spot (45 across, 23 for the
 *   small falls; 11 deep; 30 down from the spot), rise 0.05 a tick, drift a hundredth of a sine of a slowly
 *   wandering angle on each side once above the spot, and start again in the box once 8 above it. A speck
 *   is shown only above the spot, its alpha 50 fading in over its first half unit and out from 4 up to 7.33
 *   up; teal-grey (70, 120, 100), added to what is behind (source alpha / one).
 * The master's colour channels (-1 = its own) replace the colours and destination blend, as for every effect.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables, and the random numbers it draws come from the client's rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toInt8, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, sine } from './MapTorch.js';

const f = Math.fround;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** blends: source alpha, and over what is behind (the fall) or added to it (the spray) */
const SOURCE_BLEND = 5;
const OVER = 6;
const ADDED = 2;

/** the fall's sheets */
const SHEETS = 4;
const BANDS = 5;
const BAND_HEIGHT = 40;
const SHEET_ALPHA = 80;
/** the first sheet's width (the small falls': half), each sheet behind a unit wider */
const SHEET_WIDTH = 36;
const SMALL_SHEET_WIDTH = 18;
/** the ticks the first sheet takes to scroll a band, each sheet behind 13 fewer */
const SHEET_TICKS = 80;
const SHEET_TICKS_STEP = 13;
/** a record's first parameter above this squeezes the fall to 10 parts in that many */
const SQUEEZE_FROM = 10;
/** 1 / 40: how much of the top and bottom bands shows, per unit scrolled */
const BAND_SHOWING = 0.02500000037252903;
const TEXTURES = [
	['effect\\waterfall11.tga', 'effect\\waterfall12.tga', 'effect\\waterfall13.tga'],
	['effect\\waterfall31.tga', 'effect\\waterfall32.tga', 'effect\\waterfall33.tga']
];

/** the spray */
const SPRAYS = 40;
const SMALL_SPRAYS = 20;
const CLUSTERS = 4;
const SPECKS = 4;
/** one spray in this many is drops (effect\waterp1.tga, bigger), the others frost */
const DROPS_ONE_IN = 10;
const FROST = { texture: 'effect\\freeze_a_small.bmp', size: 4.5 };
const DROPS = { texture: 'effect\\waterp1.tga', size: 7 };
/** 0.05 as the client's float holds it: how far a speck rises a tick */
const RISE = 0.05000000074505806;
/** 0.01 as the client's float holds it: how far a speck drifts a tick, times the sine of its angle */
const DRIFT = 0.009999999776482582;
/** a speck above this starts again */
const TOP = -8;
const SPECK_COLOR = [70, 120, 100];
const SPECK_ALPHA = 50;
/** the angles of a speck's corners (top left, top right, bottom right, bottom left) */
const CORNER_ANGLES = [45, 135, 225, 315];
/**
 * how each speck of a cluster drifts on x and z with the sines of its two angles (the client's order of the
 * specks: its vectors 2, 0, 3 and 1)
 */
const DRIFT_SIGNS = [
	[1, 1],
	[-1, -1],
	[1, -1],
	[-1, 1]
];

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/**
 * A quad as the client's RenderTeiRect draws it: two triangles (bottom left, bottom right, top right; then
 * top left, top right, bottom left), each submitted when it is in front of the camera
 *
 * @param {EffectPrimitive} primitive its triangles, render flag, position and master's colour channels
 * @param {Array} quad [bottomLeft, bottomRight, topRight, topLeft] around the primitive (vec3)
 * @param {object} look { alpha, color: [r, g, b], blend, texture, top, bottom } (the v of its top and bottom edges)
 */
function drawQuad(primitive, quad, { alpha, color, blend, texture, top, bottom }) {
	const channels = primitive.state.master.state.colorChannels;
	const [red, green, blue] = color.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	const diffuse = (alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
	const destinationBlend = (channels[3] !== -1 ? channels[3] : blend) >>> 0;
	const position = primitive.render.position;
	const [bottomLeft, bottomRight, topRight, topLeft] = quad.map(point =>
		vec3(f(point.x + position.x), f(point.y + position.y), f(point.z + position.z))
	);
	const view = cameraView();
	const halves = [
		[
			corner(bottomLeft, view, diffuse, 0, bottom),
			corner(bottomRight, view, diffuse, 1, bottom),
			corner(topRight, view, diffuse, 1, top)
		],
		[
			corner(topLeft, view, diffuse, 0, top),
			corner(topRight, view, diffuse, 1, top),
			corner(bottomLeft, view, diffuse, 0, bottom)
		]
	];
	for (const [half, vertices] of halves.entries()) {
		const triangle = primitive.triangles[half];
		triangle.vertices = vertices;
		triangle.texture = texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
		}
	}
}

/** the fall: four sheets of scrolling bands */
export class OldWaterfallSheets extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.width = SHEET_WIDTH;
		this.turned = false;
		/** the record's first parameter, as the client's char holds it */
		this.squeeze = 0;
		/** the ticks each sheet has scrolled */
		this.ticks = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {boolean} turned along the other axis (the _90 falls)
	 * @param {boolean} small half as wide
	 * @param {boolean} second the second textures (the _T2 falls)
	 * @param {number} squeeze the record's first parameter
	 */
	light(turned, small, second, squeeze) {
		this.textures = TEXTURES[second ? 1 : 0].map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.turned = turned;
		this.width = small ? SMALL_SHEET_WIDTH : SHEET_WIDTH;
		this.squeeze = toInt8(toInt(squeeze));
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
		for (let sheet = 0; sheet < SHEETS; ++sheet) {
			this.drawSheet(sheet);
		}
	}

	/** a sheet: its five bands, scrolled down as far as its ticks say */
	drawSheet(sheet) {
		const ticksPerBand = SHEET_TICKS - sheet * SHEET_TICKS_STEP;
		const cycle = this.ticks % (ticksPerBand * 3);
		const scroll = f(f((this.ticks % ticksPerBand) * BAND_HEIGHT) / ticksPerBand);
		const shift = toInt(cycle / ticksPerBand);
		const width = this.width + sheet;
		const left = f(-width * 0.5);
		const right = f(width * 0.5);
		const depth = sheet - 1;
		const showing = f(scroll * BAND_SHOWING);
		for (let band = 0; band < BANDS; ++band) {
			let top = f(scroll - band * BAND_HEIGHT);
			let bottom = f(scroll - (band + 1) * BAND_HEIGHT);
			if (this.squeeze > SQUEEZE_FROM) {
				top = f(f(top * 10) / this.squeeze);
				bottom = f(f(bottom * 10) / this.squeeze);
			}
			// the top band shows its lower part only, the bottom band its upper part
			let vTop = 0;
			let vBottom = 1;
			if (band === 0) {
				top = f(top - f(f(top - bottom) * showing));
				vTop = showing;
			} else if (band === BANDS - 1) {
				bottom = f(f(f(top - bottom) * f(1 - showing)) + bottom);
				vBottom = showing;
			}
			let texture = (band % 3) + shift;
			if (texture > 2) {
				texture -= 3;
			}
			const at = (across, up) => (this.turned ? vec3(depth, up, across) : vec3(across, up, depth));
			drawQuad(this, [at(left, bottom), at(right, bottom), at(right, top), at(left, top)], {
				alpha: SHEET_ALPHA,
				color: [255, 255, 255],
				blend: OVER,
				texture: this.textures[texture],
				top: vTop,
				bottom: vBottom
			});
		}
	}
}

/** a speck of spray: where it is, around the spot, and the drifting angles it wanders by */
class Speck {
	constructor() {
		this.at = vec3();
		/** for its drift on x, and on z: each an angle, and the angle it wanders toward */
		this.angles = [0, 0, 0, 0];
	}
}

/** a spray: four clusters of four specks rising past the fall */
export class OldWaterfallSpray extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.size = FROST.size;
		this.turned = false;
		this.small = false;
		this.clusters = Array.from({ length: CLUSTERS }, () => Array.from({ length: SPECKS }, () => new Speck()));
		/** the camera's turns the specks face (360 - yaw, and 90 - pitch), as of its last tick */
		this.aboutY = 0;
		this.aboutX = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {boolean} turned along the other axis (the _90 falls)
	 * @param {boolean} small a narrower box
	 */
	light(turned, small) {
		const kind = random(DROPS_ONE_IN) > 0 ? FROST : DROPS;
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		this.size = kind.size;
		this.turned = turned;
		this.small = small;
		for (const cluster of this.clusters) {
			for (const speck of cluster) {
				speck.at.x = small ? random(23) - 11 : random(45) - 22;
				speck.at.y = random(30);
				speck.at.z = random(11) - 5;
				for (let angle = 0; angle < 4; ++angle) {
					speck.angles[angle] = random(360);
				}
				this.turn(speck.at);
			}
		}
	}

	/** the _90 falls' specks: x and z swapped */
	turn(at) {
		if (this.turned) {
			const x = toInt(at.x);
			at.x = at.z;
			at.z = x;
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		this.aboutY = toInt16(360 - toInt16(camera.yaw));
		this.aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
		if (this.aboutX >= 360) {
			this.aboutX -= 360;
		}
		for (const cluster of this.clusters) {
			// every angle of the cluster wanders first, then its specks move
			for (const speck of cluster) {
				wander(speck.angles, 0);
				wander(speck.angles, 2);
			}
			cluster.forEach((speck, index) => this.move(speck, DRIFT_SIGNS[index]));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a speck: drifts once above the spot, starts again once too high, and rises */
	move(speck, [signX, signZ]) {
		const at = speck.at;
		if (at.y < 0) {
			at.x = f(at.x + signX * f(sine(toInt(speck.angles[0])) * DRIFT));
			at.z = f(at.z + signZ * f(sine(toInt(speck.angles[2])) * DRIFT));
			if (at.y < TOP) {
				at.x = this.small ? random(25) - 12 : random(45) - 22;
				at.y = random(30);
				at.z = random(11) - 5;
				this.turn(at);
			}
		}
		at.y = f(at.y - RISE);
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		// a speck's corners, facing the camera
		const corners = CORNER_ANGLES.map(degrees => {
			const point = vec3(f(this.size * cosine(degrees)), 0, f(this.size * sine(degrees)));
			const { y, z } = point;
			point.z = f(f(z * cosine(this.aboutX)) - f(y * sine(this.aboutX)));
			point.y = f(f(y * cosine(this.aboutX)) + f(z * sine(this.aboutX)));
			const { x, z: turned } = point;
			point.x = f(f(x * cosine(this.aboutY)) - f(turned * sine(this.aboutY)));
			point.z = f(f(turned * cosine(this.aboutY)) + f(x * sine(this.aboutY)));
			return point;
		});
		for (const cluster of this.clusters) {
			for (const speck of cluster) {
				const [topLeft, topRight, bottomRight, bottomLeft] = corners.map(point =>
					vec3(f(speck.at.x + point.x), f(speck.at.y + point.y), f(speck.at.z + point.z))
				);
				// shown above the spot only, by the height of its first corner
				const height = topLeft.y;
				if (height > 0) {
					continue;
				}
				let alpha = SPECK_ALPHA;
				if (height < -4) {
					alpha = toInt(f(f(f(height + 4) * 15) + SPECK_ALPHA));
				}
				if (height > -0.5) {
					alpha = toInt(f(height * -100));
				}
				drawQuad(this, [topLeft, topRight, bottomRight, bottomLeft], {
					alpha: toInt16(Math.max(alpha, 0)),
					color: SPECK_COLOR,
					blend: ADDED,
					texture: this.texture,
					top: 0,
					bottom: 1
				});
			}
		}
	}
}

/**
 * An angle wandering a degree a tick toward the angle after it, which moves on, at random, each time it is
 * reached (the client's DriftSlotAngles, for one pair)
 */
function wander(angles, index) {
	const angle = angles[index];
	const toward = angles[index + 1];
	const pick = range => (range === 0 ? 0 : random(range));
	if (toward > angle) {
		angles[index] = Math.min(f(angle + 1), 359);
		if (angles[index] > toward) {
			angles[index + 1] = pick(toInt(angles[index]));
		}
	} else {
		angles[index] = Math.max(f(angle - 1), 0);
		if (angles[index] <= toward) {
			angles[index + 1] = 359 - pick(toInt(angles[index]));
		}
	}
}

/** which falls are which: turned, small, and of the second textures */
const KINDS = new Map([
	[EF.EF_WATERFALL, { turned: false, small: false, second: false }],
	[EF.EF_WATERFALL_90, { turned: true, small: false, second: false }],
	[EF.EF_WATERFALL_SMALL, { turned: false, small: true, second: false }],
	[EF.EF_WATERFALL_SMALL_90, { turned: true, small: true, second: false }],
	[EF.EF_WATERFALL_T2, { turned: false, small: false, second: true }],
	[EF.EF_WATERFALL_T2_90, { turned: true, small: false, second: true }],
	[EF.EF_WATERFALL_SMALL_T2, { turned: false, small: true, second: true }],
	[EF.EF_WATERFALL_SMALL_T2_90, { turned: true, small: true, second: true }]
]);

/** the spot: lights its fall and its sprays on its first tick, where it is then */
export class MapOldWaterfall extends Effect {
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
			this.light(KINDS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	light({ turned, small, second }) {
		const sheets = this.LaunchEffectPrim(PP.PP_WATERFALL, vec3(), OldWaterfallSheets);
		sheets.state.renderFlag = FLAGS;
		sheets.state.duration = this.state.duration;
		sheets.light(turned, small, second, this.state.param[0]);
		for (let index = 0; index < (small ? SMALL_SPRAYS : SPRAYS); ++index) {
			const spray = this.LaunchEffectPrim(PP.PP_FALLING_PETALS, vec3(), OldWaterfallSpray);
			spray.state.renderFlag = FLAGS;
			spray.state.duration = this.state.duration;
			spray.light(turned, small);
		}
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapOldWaterfall);
}
