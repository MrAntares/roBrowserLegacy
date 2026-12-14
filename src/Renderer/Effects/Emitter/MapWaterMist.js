/**
 * Renderer/Effects/Emitter/MapWaterMist.js
 *
 * A map's water mist: effect id 846 (EF_WATER_SMOKE, the spray over the falls and pools of Brasilis and its
 * dungeon), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's FrostSplash, its PP_FALLING_PETALS2 primitive),
 * frame by frame (tests/renderer/MapWaterMistDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: forty sprays of four groups of four drops, all lit on the mist's first tick. The record
 * gives the mist's rise (its scale, in tenths: 10 at the least, and the record is raised to that), its turn
 * (the sprays' sideways spread turns with it) and its colour (meant as decimal digits RRGGBB, each 0 to 99,
 * times 2.57; the client reads green before blue is known, so green is the low byte of all but the last two
 * digits, and blue what is left after taking that byte, times 100, from the number).
 * - Each spray is effect\freeze_a_small.bmp (nine sprays in ten), or else effect\waterp1.tga, with drops of
 *   4.5 (7 for waterp1) times the scale from their centre to a corner, squares facing the camera.
 * - Each drop starts up to 30 times the scale below the spot, up to 22 either way across it and 5 in front or
 *   behind (turned by the mist's turn), and rises 0.05 a tick. Above the ground it wanders sideways on angles
 *   that drift on their own, and once it is 8 times the scale up it starts again below (the first drop of a
 *   group in a coloured mist with blue starts again only up to 12 either way across).
 * - The drops are drawn with alpha 50 while their top corner is above the ground, fading in over the last
 *   half unit to the ground and fading out from 4 up, added onto what is behind them (source alpha / one),
 *   through the depth test. A map effect asking for other colours or another blend (the master's colour
 *   channels) gets those.
 * - They last as long as the map's effects do.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables, and the random numbers they draw come from the client's rand(), in the client's order.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import {
	cameraView,
	makeStruct,
	toInt,
	toInt16,
	toInt8,
	toUint16,
	toUint32,
	toUint8,
	vec3
} from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, sine } from './MapTorch.js';

const f = Math.fround;

const SPRAYS = 40;
const GROUPS = 4;
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 2;
/** one spray in this many is of water drops (effect\waterp1.tga), the others of frost */
const KINDS = 10;
const FROST_TEXTURE = 'effect\\freeze_a_small.bmp';
const WATER_TEXTURE = 'effect\\waterp1.tga';
/** a drop's size, from its centre to a corner, per unit of scale */
const FROST_SIZE = 4.5;
const WATER_SIZE = 7;
/** the least rise a record may give; the scale is the rise in tenths */
const LEAST_RISE = 10;
const TENTHS = 10;
/** how far a drop rises a tick, and how far it wanders sideways (times the sine of its angle) */
const RISE = 0.05000000074505806;
const WANDER = 0.009999999776482582;
/** a drop starts again once this far up (times the scale) */
const TOP = -8;
/** where a drop starts: across (wide or narrow), below, and in front or behind (before scaling) */
const ACROSS = 45;
const ACROSS_HALF = 22;
const NARROW_ACROSS = 25;
const NARROW_ACROSS_HALF = 12;
const BELOW = 30;
const DEPTH = 11;
const DEPTH_HALF = 5;
/** an angle a drop wanders on, picked at random */
const FULL_TURN = 360;
/** the colour's decimal digits, and the channels' scale from 0-99 to 0-255 */
const DIGITS = 1000000;
const CHANNEL_SCALE = 2.569999933242798;
/** a drop's alpha: 50, fading out from 4 up (15 a unit) and fading in over the last half unit (100 a unit) */
const ALPHA = 50;
const FADE_OUT_FROM = -4;
const FADE_OUT_RADIUS = 4;
const FADE_OUT_RATE = 15;
const FADE_IN_FROM = -0.5;
const FADE_IN_RATE = -100;
/** a drop's corners, in degrees */
const CORNERS = [45, 135, 225, 315];
/** a group's drops, in the order the client moves and draws them: their angle pairs, and their wander signs */
const DROPS = [
	{ point: 2, angleX: 0, angleZ: 2, signX: 1, signZ: 1 },
	{ point: 0, angleX: 4, angleZ: 6, signX: -1, signZ: -1 },
	{ point: 3, angleX: 8, angleZ: 10, signX: 1, signZ: -1 },
	{ point: 1, angleX: 12, angleZ: 14, signX: -1, signZ: 1 }
];

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's ClampedRandom: a random number below range */
function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** the client's SafeRandom: none drawn for a range of 0 */
function safeRandom(range) {
	return range === 0 ? 0 : randomBelow(range);
}

/** a point turned about the x axis, then the y axis (to face a camera) */
function face(point, aboutX, aboutY) {
	const { y, z } = point;
	point.z = f(f(z * cosine(aboutX)) - f(y * sine(aboutX)));
	point.y = f(f(y * cosine(aboutX)) + f(z * sine(aboutX)));
	const { x, z: turned } = point;
	point.x = f(f(x * cosine(aboutY)) - f(turned * sine(aboutY)));
	point.z = f(f(turned * cosine(aboutY)) + f(x * sine(aboutY)));
}

/** a drop's start, scaled and turned by the mist's turn */
function place(point, x, y, z, scale, turn) {
	point.x = f(scale * x);
	point.z = f(scale * z);
	point.y = f(scale * y);
	const across = point.x;
	const depth = point.z;
	point.x = f(f(cosine(turn) * across) - f(sine(turn) * depth));
	point.z = f(f(sine(turn) * across) + f(cosine(turn) * depth));
}

/** a drop starts again below the spot (the client's RespawnRotatedPoint) */
function restart(point, scale, narrow, turn) {
	const x = narrow ? randomBelow(NARROW_ACROSS) - NARROW_ACROSS_HALF : randomBelow(ACROSS) - ACROSS_HALF;
	const y = randomBelow(BELOW);
	const z = randomBelow(DEPTH) - DEPTH_HALF;
	place(point, x, y, z, scale, turn);
}

/** the angles a group's drops wander on drift a degree a tick toward targets of their own, picked again once reached */
function drift(angles) {
	for (let axis = 0; axis < 16; axis += 2) {
		if (angles[axis + 1] > angles[axis]) {
			angles[axis] = f(angles[axis] + 1);
			if (angles[axis] > 359) {
				angles[axis] = 359;
			}
			if (angles[axis] > angles[axis + 1]) {
				angles[axis + 1] = safeRandom(toInt(angles[axis]));
			}
		} else {
			angles[axis] = f(angles[axis] - 1);
			if (angles[axis] < 0) {
				angles[axis] = 0;
			}
			if (angles[axis] <= angles[axis + 1]) {
				angles[axis + 1] = 359 - safeRandom(toInt(angles[axis]));
			}
		}
	}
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

/** one spray: four groups of four drops */
export class MistSpray extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.groups = [];
		/** the camera's turns the drops face (360 - yaw, and 90 - pitch), as of the last tick */
		this.aboutY = 0;
		this.aboutX = 0;
		this.triangles = Array.from({ length: GROUPS * DROPS.length * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {Array} param the master's record: its rise (raised to at least 10 here), turn and colour
	 */
	light(param) {
		const water = !(randomBelow(KINDS) > 0);
		this.texture = rt.g_texMgr.Load(water ? WATER_TEXTURE : FROST_TEXTURE, 0, 0, 1, 0);
		for (let index = 0; index < GROUPS; ++index) {
			const turn = toInt16(toInt16(param[1]) % 360);
			if (param[0] < LEAST_RISE) {
				param[0] = LEAST_RISE;
			}
			const rise = toInt16(param[0]);
			const scale = f(rise / TENTHS);
			const color = toUint32(param[2]) % DIGITS;
			// the client takes green's digits before it has blue's, so green is all but the last two digits
			const red = toInt8(toUint32(color / 10000));
			const green = toInt8(toUint32(color / 100));
			const blue = toInt8((color - Math.imul(toInt8(toUint32(color / 100)), 100)) >>> 0);
			const angles = new Array(16).fill(0);
			const points = Array.from({ length: 4 }, () => vec3());
			// the first drop draws its height first, then its four angles, then across and depth
			const y = randomBelow(BELOW);
			for (let a = 0; a < 4; ++a) {
				angles[a] = randomBelow(FULL_TURN);
			}
			const x = randomBelow(ACROSS) - ACROSS_HALF;
			const z = randomBelow(DEPTH) - DEPTH_HALF;
			place(points[2], x, y, z, scale, turn);
			// the others draw across, height and depth, then their four angles
			for (const { point, angleX } of DROPS.slice(1)) {
				const across = randomBelow(ACROSS) - ACROSS_HALF;
				const height = randomBelow(BELOW);
				const depth = randomBelow(DEPTH) - DEPTH_HALF;
				for (let a = angleX; a < angleX + 4; ++a) {
					angles[a] = randomBelow(FULL_TURN);
				}
				place(points[point], across, height, depth, scale, turn);
			}
			this.groups.push({
				turn,
				rise,
				size: f(scale * (water ? WATER_SIZE : FROST_SIZE)),
				red,
				green,
				blue,
				angles,
				points
			});
		}
	}

	/** one tick: false once over (its master gone, or its time up) */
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
			this.aboutX = toInt16(this.aboutX - 360);
		}
		for (const group of this.groups) {
			const scale = f(group.rise / TENTHS);
			drift(group.angles);
			for (const { point, angleX, angleZ, signX, signZ } of DROPS) {
				const drop = group.points[point];
				if (drop.y < 0) {
					const wanderX = f(sine(toInt(group.angles[angleX])) * WANDER);
					const wanderZ = f(sine(toInt(group.angles[angleZ])) * WANDER);
					drop.x = signX > 0 ? f(wanderX + drop.x) : f(drop.x - wanderX);
					drop.z = signZ > 0 ? f(wanderZ + drop.z) : f(drop.z - wanderZ);
					if (drop.y < f(scale * TOP)) {
						restart(drop, scale, point === 2 && group.blue !== 0, group.turn);
					}
				}
				drop.y = f(drop.y - RISE);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** submit the drops' triangles for the camera's view */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView();
		const channels = this.state.master.state.colorChannels;
		const destinationBlend = toUint32(channels[3] !== -1 ? channels[3] : DESTINATION_BLEND);
		const position = this.render.position;
		let submitted = 0;
		for (const group of this.groups) {
			const own = [group.red, group.green, group.blue].map(digits => toUint16(f(digits * CHANNEL_SCALE)));
			const [red, green, blue] = own.map((value, channel) =>
				toUint8(channels[channel] !== -1 ? toUint8(channels[channel]) : value)
			);
			// the square's corners about its drop, facing the camera
			const offsets = CORNERS.map(degrees => {
				const offset = vec3(f(group.size * cosine(degrees)), 0, f(group.size * sine(degrees)));
				face(offset, this.aboutX, this.aboutY);
				return offset;
			});
			for (const { point } of DROPS) {
				const drop = group.points[point];
				const corners = offsets.map(offset =>
					vec3(f(drop.x + offset.x), f(drop.y + offset.y), f(drop.z + offset.z))
				);
				const top = corners[0].y;
				let alpha = ALPHA;
				if (top < FADE_OUT_FROM) {
					alpha = toInt(f(f(f(top + FADE_OUT_RADIUS) * FADE_OUT_RATE) + ALPHA));
				}
				if (FADE_IN_FROM < top) {
					alpha = toInt(f(top * FADE_IN_RATE));
				}
				if (top > 0) {
					continue;
				}
				alpha = toInt16(alpha >= 0 ? alpha : 0);
				const color = toUint32(((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue);
				const [p1, p2, p3, p4] = corners.map(c =>
					vec3(f(c.x + position.x), f(c.y + position.y), f(c.z + position.z))
				);
				const halves = [
					[corner(p1, view, color, 0, 1), corner(p2, view, color, 1, 1), corner(p3, view, color, 1, 0)],
					[corner(p4, view, color, 0, 0), corner(p3, view, color, 1, 0), corner(p1, view, color, 0, 1)]
				];
				for (const vertices of halves) {
					// the client fills its triangles in turn, reusing one that was not drawn
					const triangle = this.triangles[submitted];
					triangle.vertices = vertices;
					triangle.texture = this.texture;
					triangle.sourceBlend = SOURCE_BLEND;
					triangle.destinationBlend = destinationBlend;
					if (triangle.Visible()) {
						rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
						++submitted;
					}
				}
			}
		}
	}
}

/** the spot: lights its forty sprays on its first tick */
export class MapWaterMist extends MapTorch {
	light() {
		for (let index = 0; index < SPRAYS; ++index) {
			const spray = this.LaunchEffectPrim(PP.PP_FALLING_PETALS2, vec3(), MistSpray);
			spray.state.renderFlag = FLAGS;
			spray.state.duration = this.state.duration;
			spray.light(this.state.param);
		}
	}
}

registerRagEffect(EF.EF_WATER_SMOKE, MapWaterMist);
