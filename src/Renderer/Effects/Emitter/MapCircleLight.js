/**
 * Renderer/Effects/Emitter/MapCircleLight.js
 *
 * A map's pools of light: effect id 703 (EF_CIRCLELIGHT, the light over the Midgard camp's and the
 * Splendide fields' wells and shrines), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TexturedBeams and FreezingCircle, their PP_BOBBING
 * and PP_3DAURA_2 primitives), frame by frame (tests/renderer/MapCircleLightDiff.test.js), and against the
 * client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn:
 * - Three ten-sided cones of effect\alpha_upper.tga, from the ground 40 up, each a little wider than the one
 *   before (3, 3.5 and 4 across at the top, four times that at the ground), breathing by a tenth, in a pale
 *   green light (230, 255, 230) of alpha 30.
 * - Sixteen motes of light (effect\whitelight.tga, white squares 2.4 across facing the camera) falling
 *   slowly from 40 up (0.15 a tick) in four groups of four, each wandering as it falls on angles that drift
 *   on their own, and starting again from the top once it reaches the ground. They brighten as they near the
 *   ground and fade out just above it.
 *
 * EF_MAP_MAGICWALL's motes (MapMagicWall.js, the client's FreezingCircle kind 6) are the same but greenish
 * (70, 120, 100), not wandering, each starting up to 17 to either side along x, from 40 to 79 up, and again from
 * 40 up at another place along x.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers they draw come
 * from the client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, drawFacingSquare, sine } from './MapTorch.js';

const f = Math.fround;

const BEAM_TEXTURE = 'effect\\alpha_upper.tga';
const MOTE_TEXTURE = 'effect\\whitelight.tga';
const BEAM_COLOR = [230, 255, 230];
const MOTE_COLORS = [[255, 255, 255]];
const WALL_MOTE_COLORS = [[70, 120, 100]];
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 2;
/** the cones: their sides, height, alpha, and how much wider they are at the ground (g_effectIconRadius) */
const SIDES = 10;
const BEAM_HEIGHT = 40;
const BEAM_ALPHA = 30;
const SPREAD = 4;
/** the motes: their size, how fast they fall, and the heights they start from (four to a group) */
const MOTE_SIZE = 2.4000000953674316;
const FALL = 0.15000000596046448;
const STARTS = [-40, -50, -60, -70];
/** how far a mote wanders a tick, and how fast the angles it wanders on drift (up, down) */
const WANDER = 0.10000000149011612;
const DRIFT_UP = 3;
const DRIFT_DOWN = 2;
/** a spot starts its motes again once its count reaches this (never, in practice) */
const RESTART = 99999998;
const FOREVER = 99999999;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's ClampedRandom: a random number below range */
export function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** the client's SafeRandom: none drawn for a range of 0 */
function safeRandom(range) {
	return range === 0 ? 0 : randomBelow(range);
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

/** the master's colour channels over a colour, and the destination blend */
function colorOf(channels, alpha, rgb) {
	const [red, green, blue] = rgb.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	return (alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
}

/** the cones */
export class LightCones extends Primitive {
	constructor() {
		super();
		this.cones = [];
		this.texture = null;
		this.triangles = Array.from({ length: 3 * SIDES * 2 }, () => makeStruct('RenderTriangle'));
	}

	light(spot) {
		this.texture = rt.g_texMgr.Load(BEAM_TEXTURE, 0, 0, 1, 0);
		this.cones = [0, 1, 2].map(index => {
			const width = f(f(index * 0.5) + 3);
			return {
				width,
				restingWidth: width,
				ticks: 0,
				turn: index * 25,
				bottom: vec3(spot.x, spot.y, spot.z),
				top: vec3(spot.x, f(spot.y - BEAM_HEIGHT), spot.z)
			};
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const cone of this.cones) {
			cone.ticks += 1;
			cone.width = f(f(sine(cone.ticks % 360) * 0.10000000149011612) + cone.restingWidth);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView();
		const channels = this.state.master.state.colorChannels;
		const color = colorOf(channels, BEAM_ALPHA, BEAM_COLOR);
		const destinationBlend = (channels[3] !== -1 ? channels[3] : DESTINATION_BLEND) >>> 0;
		let next = 0;
		for (const cone of this.cones) {
			const spread = f(cone.width * SPREAD);
			let lastBottom = null;
			let lastTop = null;
			for (let side = 0; side <= SIDES; side++) {
				let angle = toInt16(cone.turn + 36 * side);
				if (angle >= 360) {
					angle = toInt16(angle - 360);
				}
				const bottom = vec3(
					f(f(cosine(angle) * spread) + cone.bottom.x),
					cone.bottom.y,
					f(f(spread * sine(angle)) + cone.bottom.z)
				);
				const top = vec3(
					f(f(cosine(angle) * cone.width) + cone.top.x),
					cone.top.y,
					f(f(cone.width * sine(angle)) + cone.top.z)
				);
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

/**
 * How each of a group's four motes wanders, in the client's order (its vectors 2, 0, 3 and 1): the angles
 * it wanders on, and whether it wanders back along x and along z.
 */
const MOTES = [
	{ start: 0, angleX: 0, angleZ: 2, backX: false, backZ: true },
	{ start: 1, angleX: 4, angleZ: 6, backX: false, backZ: true },
	{ start: 2, angleX: 8, angleZ: 10, backX: false, backZ: true },
	{ start: 3, angleX: 12, angleZ: 14, backX: true, backZ: false }
];

/** the falling motes */
export class FallingMotes extends Primitive {
	constructor() {
		super();
		this.groups = [];
		this.texture = null;
		/** the magic wall's: scattered along x, never wandering */
		this.scattered = false;
		this.aboutY = 0;
		this.aboutX = 0;
		/** where the motes are drawn from: the spot */
		this.drawnAt = vec3();
		this.triangles = Array.from({ length: 4 * 4 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * the groups' motes and the angles they wander on, drawn at random in the client's order
	 *
	 * @param {boolean} scattered the magic wall's: along x, from 40 to 79 up, never wandering
	 */
	light(scattered = false) {
		this.scattered = scattered;
		this.texture = rt.g_texMgr.Load(MOTE_TEXTURE, 0, 0, 1, 0);
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		this.groups = [0, 1, 2, 3].map(() => {
			const angles = new Array(16).fill(0);
			const motes = MOTES.map((mote, index) => {
				const x = scattered ? randomBelow(35) - 17 : 0;
				// a height the client draws and then sets
				randomBelow(100);
				for (let k = 0; k < 4; k++) {
					angles[index * 4 + k] = randomBelow(360);
				}
				return vec3(x, STARTS[mote.start], 0);
			});
			if (scattered) {
				// its motes in the client's order (its vectors 2, 0, 3 and 1)
				for (const mote of MOTES) {
					motes[mote.start].y = -40 - randomBelow(40);
				}
			}
			return { angles, motes };
		});
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.drawnAt.x = master.render.position.x;
		this.drawnAt.y = master.render.position.y;
		this.drawnAt.z = master.render.position.z;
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
			drift(group.angles);
			MOTES.forEach((mote, index) =>
				this.scattered ? sink(group.motes[index]) : fall(group.motes[index], group.angles, mote)
			);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const channels = this.state.master.state.colorChannels;
		// the height of a square's first corner above its mote, turned to face the camera
		const rise = f(f(MOTE_SIZE * sine(45)) * sine(this.aboutX));
		let next = 0;
		for (const group of this.groups) {
			for (const mote of group.motes) {
				const y = f(mote.y + rise);
				if (y > 0) {
					continue;
				}
				let alpha = 100;
				if (y > -10) {
					alpha = toInt(f(150 - f(f(y + 10) * 15)));
				} else if (y < -40) {
					alpha = 0;
				}
				if (alpha < 0) {
					alpha = 0;
				}
				drawFacingSquare({
					size: MOTE_SIZE,
					angle: 135,
					aboutX: this.aboutX,
					aboutY: this.aboutY,
					offset: mote,
					base: this.drawnAt,
					alpha: toInt16(alpha),
					texture: this.texture,
					colors: this.scattered ? WALL_MOTE_COLORS : MOTE_COLORS,
					channels,
					triangles: this.triangles.slice(next, next + 2)
				});
				next += 2;
			}
		}
	}
}

/** the angles a group's motes wander on drift toward targets of their own, picked again once reached */
export function drift(angles) {
	for (let axis = 0; axis < 16; axis += 2) {
		if (angles[axis + 1] > angles[axis]) {
			angles[axis] = f(angles[axis] + DRIFT_UP);
			if (angles[axis] > 359) {
				angles[axis] = 359;
			}
			if (angles[axis] > angles[axis + 1]) {
				angles[axis + 1] = safeRandom(toInt(angles[axis]));
			}
		} else {
			angles[axis] = f(angles[axis] - DRIFT_DOWN);
			if (angles[axis] < 0) {
				angles[axis] = 0;
			}
			if (angles[axis] <= angles[axis + 1]) {
				angles[axis + 1] = 359 - safeRandom(toInt(angles[axis]));
			}
		}
	}
}

/** a mote falls a step, wandering below the top, and starts again from the top once it reaches the ground */
function fall(point, angles, mote) {
	let height = point.y;
	if (height > -40) {
		const stepX = f(sine(toInt(angles[mote.angleX])) * WANDER);
		const stepZ = f(sine(toInt(angles[mote.angleZ])) * WANDER);
		point.x = mote.backX ? f(point.x - stepX) : f(point.x + stepX);
		point.z = mote.backZ ? f(point.z - stepZ) : f(point.z + stepZ);
	}
	if (height > 0) {
		point.x = 0;
		point.z = 0;
		height = -40;
	}
	point.y = f(height + FALL);
}

/** a magic wall's mote falls a step, and starts again from 40 up somewhere else along x once it reaches the ground */
function sink(point) {
	let height = point.y;
	if (height > 0) {
		point.x = randomBelow(35) - 17;
		point.z = 0;
		height = -40;
	}
	point.y = f(height + FALL);
}

/** the spot: launches its cones and motes on its first tick */
export class MapCircleLight extends Effect {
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
			const cones = this.LaunchEffectPrim(PP.PP_BOBBING, vec3(), LightCones);
			cones.state.renderFlag = FLAGS;
			cones.state.duration = this.state.duration;
			cones.light(this.render.position);
		}
		this.render.position.x = spot.render.position.x;
		this.render.position.y = spot.render.position.y;
		this.render.position.z = spot.render.position.z;
		let launch = this.state.stateCnt === 0;
		if (this.state.stateCnt === RESTART) {
			this.state.stateCnt = 0;
			this.state.duration = FOREVER;
			launch = true;
		}
		if (launch) {
			const motes = this.LaunchEffectPrim(PP.PP_3DAURA_2, vec3(), FallingMotes);
			motes.state.renderFlag = FLAGS;
			motes.state.duration = this.state.duration;
			motes.light();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CIRCLELIGHT, MapCircleLight);
