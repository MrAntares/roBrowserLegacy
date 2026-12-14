/**
 * Renderer/Effects/Emitter/MapWaterBelow.js
 *
 * The pools at the foot of a map's waterfalls: effect id 838 (EF_WATER_BELOW, below the falls of Brasilis and
 * its dungeon), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TorchDustRing, its PP_TEXTURE_SPIN primitive), frame
 * by frame (tests/renderer/MapWaterBelowDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: a square of churning water (effect\W_c_*.tga, 51 frames, a frame every 4 ticks) lying 2
 * above the ground at alpha 200 over what is behind it, turned as the record says (45 if it says nothing
 * that makes sense), as big as the record says (20 if it says less than 5): its corners between 0.8 and 1.0
 * of that from the spot, as a random angle the client picks once says.
 *
 * The numbers are single precision, rounded at each step (Math.fround), as the client's are, except the
 * square's size, which the client adds up in double precision before using it.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, sine } from './MapTorch.js';

const f = Math.fround;

const FRAMES = 51;
const TICKS_PER_FRAME = 4;
const ALPHA = 200;
const HEIGHT = -2;
const SOURCE_BLEND = 5;
/** the water is drawn over what is behind it (D3DBLEND_INVSRCALPHA) */
const DESTINATION_BLEND = 6;
/** the size of a pool a record leaves too small, and the turn of one it leaves out */
const DEFAULT_SIZE = 20;
const SMALLEST = 5;
const DEFAULT_TURN = 45;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's ClampedRandom: a random number below range */
function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** a quarter turn on, wrapping as the client wraps it */
function quarterOn(angle) {
	return angle + (angle + 90 < 360 ? 90 : -270);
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

/** the pool */
export class WaterPool extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.size = DEFAULT_SIZE;
		this.turn = DEFAULT_TURN;
		this.swell = 0;
		this.ticks = 0;
		this.frame = 0;
		/** whether it turns (6 degrees a tick, its swell 3), and what it is drawn over (TorchDustRing's dust: added) */
		this.spins = false;
		this.blend = DESTINATION_BLEND;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} size of the pool, from the record
	 * @param {number} turn of the pool, from the record
	 */
	light(size, turn) {
		this.textures = Array.from({ length: FRAMES }, (_, index) =>
			rt.g_texMgr.Load(`effect\\W_c_${String(index).padStart(2, '0')}.tga`, 0, 0, 1, 0)
		);
		this.size = size < SMALLEST ? DEFAULT_SIZE : size;
		this.turn = toInt16(turn < 0 || turn >= 360 ? DEFAULT_TURN : toInt(turn));
		this.swell = toInt16(randomBelow(360));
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
		if (this.spins) {
			this.turn = toInt16((this.turn + 6) % 360);
			this.swell = toInt16((this.swell + 3) % 360);
		}
		this.ticks += 1;
		if (this.ticks % TICKS_PER_FRAME === 0) {
			this.frame = f(this.frame + 1);
		}
		const frames = this.textures.length;
		if (this.frame >= frames) {
			this.frame = f(this.frame - frames);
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
		const [red, green, blue] = [255, 255, 255].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const color = (ALPHA * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const destinationBlend = (channels[3] !== -1 ? channels[3] : this.blend) >>> 0;
		// in double precision, as the client adds it up
		const radius = f(f(sine(this.swell) + 1) * f(this.size * 0.10000000149011612)) + this.size * 0.8;
		const position = this.render.position;
		const at = angle =>
			vec3(
				f(f(cosine(angle) * radius) + position.x),
				f(HEIGHT + position.y),
				f(f(sine(angle) * radius) + position.z)
			);
		const first = this.turn;
		const second = first + (first < 270 ? 90 : -270);
		const third = quarterOn(second);
		const fourth = quarterOn(third);
		const [p1, p2, p3, p4] = [at(first), at(second), at(third), at(fourth)];
		const texture = this.textures[toInt(this.frame)];
		this.submit(
			0,
			[corner(p1, view, color, 0, 1), corner(p2, view, color, 1, 1), corner(p3, view, color, 1, 0)],
			texture,
			destinationBlend
		);
		this.submit(
			1,
			[corner(p4, view, color, 0, 0), corner(p3, view, color, 1, 0), corner(p1, view, color, 0, 1)],
			texture,
			destinationBlend
		);
	}

	submit(index, vertices, texture, destinationBlend) {
		const triangle = this.triangles[index];
		triangle.vertices = vertices;
		triangle.texture = texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
		}
	}
}

/** the spot: fills its pool on its first tick */
export class MapWaterBelow extends MapTorch {
	light() {
		const pool = this.LaunchEffectPrim(PP.PP_TEXTURE_SPIN, vec3(), WaterPool);
		pool.state.renderFlag = FLAGS;
		pool.state.duration = this.state.duration;
		pool.light(this.state.param[0], this.state.param[1]);
	}
}

registerRagEffect(EF.EF_WATER_BELOW, MapWaterBelow);
