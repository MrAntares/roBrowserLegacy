/**
 * Renderer/Effects/Rag/FloorColumns.js
 *
 * Square walls round a cell with lights running round them: Basilica (EF_BOTTOM_BASILICA, EF_BOTTOM_BASILICA2),
 * EF_BOTTOM_BLUE and 2, and EF_ALPHA_DOWN_ANIM, 5 ids (CRagEffect's TexturedFourRing, its PP_RECT_UP2 primitives
 * moved by PrimFadingColumns and drawn by RenderRectUp2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FloorColumnsDiff.test.js checks
 * every id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its
 * sound, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * Each id puts up two sets, an inner and an outer: each set two low square walls (a little apart in size) that rise
 * over 90 ticks, and two lights, lengths of wall that run round the square half a unit a tick, half a lap apart. Pale
 * green for Basilica and Alpha Down, blue for the blue cells. After a while (about 2400 ticks; the blue cells' 90
 * before they end; Basilica 2's at once once its character has moved, after 200) they sink back into the ground.
 * Alpha Down's are tinted orange, and start over each time it comes round.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

const SOURCE_BLEND = 5;
const ADDED = 2;

const ALPHA_DOWN = 'effect\\alpha_down.tga';
const RING_BLUE = 'effect\\ring_blue.tga';

/** each id: its sets ([picture, the client's kind of set]), and its sound ([tick, wave]) or tint */
export const FLOOR_COLUMNS = new Map([
	[
		EF.EF_BOTTOM_BASILICA,
		{
			sets: [
				[ALPHA_DOWN, 0],
				[ALPHA_DOWN, 1]
			]
		}
	],
	[
		EF.EF_BOTTOM_BASILICA2,
		{
			sets: [
				[ALPHA_DOWN, 20],
				[ALPHA_DOWN, 21]
			],
			sound: [6, 'effect\\wl_whiteimprison.wav']
		}
	],
	[
		EF.EF_BOTTOM_BLUE,
		{
			sets: [
				[RING_BLUE, 10],
				[RING_BLUE, 11]
			]
		}
	],
	[
		EF.EF_BOTTOM_BLUE2,
		{
			sets: [
				[RING_BLUE, 10],
				[RING_BLUE, 11]
			]
		}
	],
	[
		EF.EF_ALPHA_DOWN_ANIM,
		{
			sets: [
				[ALPHA_DOWN, 0],
				[ALPHA_DOWN, 1]
			],
			tint: [255, 115, 0],
			loops: true
		}
	]
]);

/**
 * a set's walls and lights. The client's kinds: 0 and 1 (Basilica's, inner and outer), 10 and 11 (the blue cells'),
 * 20 and 21 (Basilica 2's)
 */
export class Columns extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = 0;
		this.walls = [];
		this.lights = [];
		this.triangles = Array.from({ length: 24 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} picture
	 * @param {number} kind the client's kind of set
	 * @param {number} duration the master's
	 */
	raise(picture, kind, duration) {
		this.texture = rt.g_texMgr.Load(picture, 0, 0, 1, 0);
		this.kind = kind;
		const inner = kind % 10 === 0;
		const blue = kind >= 10 && kind < 20;
		const top = index => f(index + (inner ? 30 : rt.g_fireflyGroundOffset));
		// the blue cells sink 90 ticks before they end
		const sinking = fades => (blue ? toInt16(duration > 30000 ? 30000 : duration - 90) : fades);
		const small = kind >= 10;
		this.walls = [0, 1].map(index => ({
			process: 0,
			top: top(index),
			alpha: kind === 0 || kind === 10 || kind === 20 ? 65 : 32,
			sinks: sinking({ 0: 2415, 10: 2415, 20: 2170, 21: 2140 }[kind] ?? 2385),
			half: f(f(index * f(0.4)) + (small ? (inner ? 7 : 8.5) : inner ? 12.5 : 14)),
			height: 0
		}));
		const side = f(small ? 30.2 : 53.2);
		this.lights = [2, 3].map(index => ({
			process: 0,
			top: top(index),
			alpha: 15,
			sinks: sinking(kind >= 20 ? 2170 : 2415),
			// half a lap apart, the outer set's a quarter lap on
			distance: inner ? f((index - 2) * side) : f(f((index - 2) * side) + f(side / 2)),
			half: f(small ? (inner ? 7.8 : 9.3) : inner ? 13.3 : 14.8),
			length: f(small ? 18.6 : 26.6),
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
		for (const wall of this.walls) {
			wall.process = Math.min(29000, wall.process + 1);
			this.rise(wall);
		}
		for (const light of this.lights) {
			light.process = Math.min(29000, light.process + 1);
			light.distance = f(light.distance + 0.5);
			const lap = f(light.half * 8);
			if (light.distance > lap) {
				light.distance = f(light.distance - lap);
			}
			this.rise(light);
		}
		const at = master.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a wall's (or light's) height: up over 90 ticks, down when it sinks (the client's FadeColumnHeight) */
	rise(part) {
		const kind = this.kind;
		const at = this.render.position;
		const there = this.state.master.render.position;
		// Basilica 2's sink once their character has moved, after 200 ticks
		if (kind >= 20 && part.process > 200 && (at.x !== there.x || at.z !== there.z) && part.sinks > 2000) {
			part.sinks = toInt16(part.process);
		}
		if (part.process > part.sinks) {
			let angle;
			if (kind >= 20) {
				angle = (part.sinks - part.process + 18) * 5;
			} else if (kind >= 10) {
				angle = part.sinks - part.process + 90;
			} else {
				angle = (kind === 0 ? 2505 : 2475) - part.process;
			}
			part.height = f(sine(Math.max(0, Math.min(90, angle))) * part.top);
		} else if (part.process < 90) {
			part.height = f(sine(part.process) * part.top);
		} else {
			part.height = part.top;
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const blueWalls = this.kind >= 10;
		for (const wall of this.walls) {
			if (wall.alpha <= 0) {
				continue;
			}
			const color = blueWalls ? [100, 100, 250] : [200, 250, 200];
			const { a, b, c, d } = square(wall.half);
			const y = f(-1 - wall.height);
			const [aUp, bUp, cUp, dUp] = [a, b, c, d].map(point => vec3(point.x, y, point.z));
			this.quad([c, a, aUp, cUp], wall.alpha, color, out);
			this.quad([a, b, bUp, aUp], wall.alpha, color, out);
			this.quad([b, d, dUp, bUp], wall.alpha, color, out);
			this.quad([d, c, cUp, dUp], wall.alpha, color, out);
		}
		for (const light of this.lights) {
			if (light.alpha <= 0) {
				continue;
			}
			const color = blueWalls ? [50, 50, 250] : [150, 250, 150];
			const { half, length, distance } = light;
			// a, b, c and d: the square's corners at (x, z) = (+, -), (-, -), (+, +), (-, +); the light runs from c
			// along the side to a, then to b, d and back to c, the corner it is passing bent round it
			const { a, b, c, d } = square(half);
			let bent = 0;
			let side;
			if (distance < f(half * 2)) {
				side = 0;
				c.z = f(half - distance);
				a.z = f(c.z - length);
				if (a.z < -half) {
					bent = f(-half - a.z);
					a.z = -half;
					b.x = f(a.x - bent);
				}
			} else if (distance < f(half * 4)) {
				side = 1;
				a.x = f(half - f(distance - f(half * 2)));
				b.x = f(a.x - length);
				if (b.x < -half) {
					bent = f(-half - b.x);
					b.x = -half;
					d.z = f(b.z + bent);
				}
			} else if (distance < f(half * 6)) {
				side = 2;
				b.z = f(f(distance - f(half * 4)) - half);
				d.z = f(b.z + length);
				if (d.z > half) {
					bent = f(d.z - half);
					d.z = half;
					c.x = f(d.x + bent);
				}
			} else {
				side = 3;
				d.x = f(f(distance - f(half * 6)) - half);
				c.x = f(d.x + length);
				if (c.x > half) {
					bent = f(c.x - half);
					c.x = half;
					a.z = f(c.z - bent);
				}
			}
			const y = f(-1 - light.height);
			const [aUp, bUp, cUp, dUp] = [a, b, c, d].map(point => vec3(point.x, y, point.z));
			const sides = [
				[c, a, aUp, cUp],
				[a, b, bUp, aUp],
				[b, d, dUp, bUp],
				[d, c, cUp, dUp]
			];
			this.quad(sides[side], light.alpha, color, out);
			if (bent > 0) {
				this.quad(sides[(side + 1) % 4], light.alpha, color, out);
			}
		}
	}

	/** two triangles of a picture (the client's RenderTeiRect), on the set's place */
	quad([one, two, three, four], alpha, color, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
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

/** a square's corners, just above the ground */
function square(half) {
	return {
		a: vec3(half, -1, -half),
		b: vec3(-half, -1, -half),
		c: vec3(half, -1, half),
		d: vec3(-half, -1, half)
	};
}

/** the master: on its character, puts up its sets at its start (Alpha Down's each time round) */
export class FloorColumnsEffect extends Effect {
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
		const kind = FLOOR_COLUMNS.get(this.state.type);
		if (kind.loops && this.state.stateCnt >= this.state.duration - 1) {
			this.state.stateCnt = 0;
		}
		const tick = this.state.stateCnt;
		if (kind.sound && tick === kind.sound[0]) {
			rt.g_soundMgr.PlayWave(kind.sound[1], 0, 0, 0, 250, 40, 1.0, 0);
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (tick === 0) {
			for (const [picture, set] of kind.sets) {
				const columns = this.LaunchEffectPrim(PP.PP_RECT_UP2, vec3(0, 0, 0), Columns);
				this.state.currentPrimitive = columns;
				columns.state.renderFlag = 1 | 5;
				columns.state.duration = this.state.duration;
				columns.raise(picture, set, this.state.duration);
			}
		}
		if (kind.tint) {
			this.state.colorChannels[0] = kind.tint[0];
			this.state.colorChannels[1] = kind.tint[1];
			this.state.colorChannels[2] = kind.tint[2];
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of FLOOR_COLUMNS.keys()) {
	registerRagEffect(id, FloorColumnsEffect);
}
