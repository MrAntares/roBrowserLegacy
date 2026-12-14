/**
 * Renderer/Effects/Rag/PrimeCharge.js
 *
 * Sparks drawn in from all round a character, which swirl round it on arriving: the Royal Guard's charges
 * (EF_PRIMECHARGE, EF_PRIMECHARGE2, EF_PRIMECHARGE3, EF_PRIMECHARGE4; CRagEffect's TexturedScatterSphere, its
 * PP_SPIRAL_COLLAPSE primitives moved by PrimSpiralCollapse and drawn by RenderBladeQuads): 4 ids.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PrimeChargeDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, sounds included,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, following the character:
 * - 160 sparks, each starting 70 away in a random direction (5 up), set off after up to 100 ticks; each flies in at
 *   0.5 a tick, brightening by 5 a tick for its first 19 ticks;
 * - within 12 of the middle, it turns 9 degrees a tick for 10 ticks, shrinking and dimming, then swirls round (its
 *   heading falling 3 degrees a tick and its tilt rising 1), and past its 300th tick shrinks and dims again;
 * - a spark is two thin crossing blades of effect\alpha_center.tga, added: an inner one in the id's colour and a
 *   wider outer one in its second colour;
 * - EF_PRIMECHARGE, 3 and 4 play their sounds on their 10th tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toUint16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

const SOURCE_BLEND = 5;
const ADDED = 2;

const PICTURE = 'effect\\alpha_center.tga';

/** each id: the colours of its blades (inner, outer), and its sound */
export const PRIME_CHARGES = new Map([
	[
		EF.EF_PRIMECHARGE,
		{
			colors: [
				[0, 250, 250],
				[250, 0, 0]
			],
			sound: 'effect\\LG_EXEEDBREAK.wav'
		}
	],
	[
		EF.EF_PRIMECHARGE2,
		{
			colors: [
				[250, 250, 250],
				[250, 250, 0]
			]
		}
	],
	[
		EF.EF_PRIMECHARGE3,
		{
			colors: [
				[250, 100, 100],
				[255, 166, 210]
			],
			sound: 'effect\\LG_BANDING.wav'
		}
	],
	[
		EF.EF_PRIMECHARGE4,
		{
			colors: [
				[200, 200, 255],
				[5, 5, 255]
			],
			sound: 'effect\\LG_INSPIRATION.wav'
		}
	]
]);

/** sparks set off together: 4 of them, a primitive of the client's */
export class Sparks extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.colors = null;
		this.sparks = [];
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of PRIME_CHARGES */
	start(kind) {
		this.texture = rt.g_texMgr.Load(PICTURE, 0, 0, 1, 0);
		this.colors = kind.colors;
		for (let index = 0; index < 4; index++) {
			// some wait up to 100 ticks
			const process = -rt.rand() % 101;
			const heading = random(360);
			const tilt = random(360);
			const across = f(cosine(heading) * 70);
			this.sparks.push({
				process,
				alpha: 0,
				size: 4,
				heading,
				tilt,
				stage: 0,
				turning: 0,
				at: vec3(f(across * cosine(tilt)), f(f(across * sine(tilt)) + -5), f(sine(heading) * 70))
			});
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = master.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		for (const spark of this.sparks) {
			this.fly(spark);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	fly(spark) {
		spark.process += 1;
		if (spark.process <= 0) {
			return;
		}
		if (spark.process < 20) {
			// (up to 95 at most)
			spark.alpha += 5;
		}
		const { at } = spark;
		const length = f(Math.sqrt(f(f(f(at.x * at.x) + f(at.y * at.y)) + f(at.z * at.z))));
		if (spark.stage === 0 && length < 12) {
			spark.stage = 1;
		}
		if (spark.stage === 1) {
			// arrived: it turns, shrinking and dimming, for 10 ticks
			spark.heading = (spark.heading + 9) % 360;
			spark.turning += 1;
			if (spark.turning >= 10) {
				spark.stage = 2;
			}
			// (never below 0: it has gained more by then)
			spark.alpha -= 2;
			spark.size = f(spark.size * f(0.99));
		}
		if (spark.stage === 2) {
			// then swirls round
			spark.heading = (spark.heading + 357) % 360;
			spark.tilt = (spark.tilt + 1) % 360;
			if (spark.process > 300) {
				spark.alpha = Math.max(0, spark.alpha - 1);
				spark.size = f(spark.size * f(0.99));
			}
		}
		const across = f(f(0.5) * cosine(spark.heading));
		at.x = f(at.x - f(across * cosine(spark.tilt)));
		at.y = f(at.y - f(sine(spark.tilt) * across));
		at.z = f(at.z - f(sine(spark.heading) * f(0.5)));
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const spark of this.sparks) {
			if (spark.alpha > 0) {
				this.blade(spark, 2, this.colors[0], out);
				this.blade(spark, 8, this.colors[1], out);
			}
		}
	}

	/**
	 * a blade: the spark's thin ring, spread by an angle each way at its heading and opposite it, and tilted
	 * @param {object} spark
	 * @param {number} spread degrees
	 * @param {Array<number>} color
	 * @param {object} out
	 */
	blade(spark, spread, color, out) {
		const { heading, size } = spark;
		const point = angle => {
			const across = f(size * cosine(angle));
			return vec3(f(across * cosine(spark.tilt)), f(f(across * sine(spark.tilt)) + -5), f(size * sine(angle)));
		};
		const corners = [
			point((heading - spread + 360) % 360),
			point((heading + spread) % 360),
			point((heading - 180 - spread + 720) % 360),
			point((heading + 180 + spread) % 360)
		];
		this.quad(corners, spark, color, out);
	}

	/** two triangles of the picture (the client's RenderTeiRect), round the spark's place */
	quad(corners, spark, color, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((spark.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const at = this.render.position;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			const place = vec3(
				f(f(point.x + spark.at.x) + at.x),
				f(f(point.y + spark.at.y) + at.y),
				f(f(point.z + spark.at.z) + at.z)
			);
			rt.g_renderer.Project(place, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		const [one, two, three, four] = corners;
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

/** the master: on its character, sets the sparks off and plays its sound */
export class PrimeChargeEffect extends Effect {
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
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		const kind = PRIME_CHARGES.get(this.state.type);
		if (this.state.stateCnt === 10 && kind.sound) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(kind.sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (this.state.stateCnt === 0) {
			for (let index = 0; index < 40; index++) {
				const sparks = this.LaunchEffectPrim(PP.PP_SPIRAL_COLLAPSE, vec3(0, 0, 0), Sparks);
				this.state.currentPrimitive = sparks;
				sparks.state.renderFlag = 1 | 4;
				sparks.state.duration = this.state.duration;
				sparks.start(kind);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of PRIME_CHARGES.keys()) {
	registerRagEffect(id, PrimeChargeEffect);
}
