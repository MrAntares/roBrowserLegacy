/**
 * Renderer/Effects/Rag/HitPlates.js
 *
 * Long thin plates of light thrown out from a hit: EF_TEIHIT1, EF_TEIHIT1T, EF_TEIHIT1X and EF_TEIHIT3, 4 ids
 * (CRagEffect's TexturedScatter and TexturedScatterLow, their PP_TEIHIT1 primitives moved by PrimExpandPulse and drawn
 * by RenderRotatedPlate).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HitPlatesDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, sounds included, with
 * the "mineffect" option on and off, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, where the character was struck (the plates stay there):
 * - on its first tick, 20 sets of 4 plates (EF_TEIHIT1X 24; EF_TEIHIT1T 20, or 6 with the "mineffect" option on),
 *   each plate a long narrow strip of the picture, turned to a random heading and tilted a random way about it;
 * - each waits 10 to 34 ticks, then flies out from 10 behind the middle at 3 a tick, brightening by 15 a tick (with
 *   the option on, by 8) from its 11th tick to its 20th and fading by 5 a tick after;
 * - EF_TEIHIT1's are yellow (alpha_center.tga), EF_TEIHIT1X's white (lens1.tga), and EF_TEIHIT1T's light blue
 *   (alpha_center.tga) drawn over everything; all added;
 * - EF_TEIHIT1T sounds on its 5th tick;
 * - EF_TEIHIT3's 20 sets are of shorter, wider plates (lens2.tga, light blue, over everything) that wait 20 to 29
 *   ticks, fly out at 2 a tick and brighten by 15 a tick with the option on or off.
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

/** (x, y) turned by an angle's cosine and sine, as the client rounds it */
function turn(x, y, cos, sin) {
	return [f(f(x * cos) - f(y * sin)), f(f(x * sin) + f(y * cos))];
}

const SOURCE_BLEND = 5;
const ADDED = 2;

/** the plates' wait (at least, and so many more at random), speed, half width, and half length in widths */
const PLATES = { wait: [10, 25], speed: 3, width: f(0.7), length: 24 };

/**
 * each id: how many sets (with the "mineffect" option on, and off), the picture, colour, on top, and its sound; and
 * EF_TEIHIT3's own plates, which brighten as fast with the option on
 */
export const HIT_PLATES = new Map([
	[EF.EF_TEIHIT1, { sets: [20, 20], picture: 'effect\\alpha_center.tga', color: [225, 225, 80] }],
	[EF.EF_TEIHIT1X, { sets: [24, 24], picture: 'effect\\lens1.tga', color: [255, 255, 255] }],
	[
		EF.EF_TEIHIT1T,
		{
			sets: [6, 20],
			picture: 'effect\\alpha_center.tga',
			color: [65, 184, 240],
			onTop: true,
			sound: [5, 'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav']
		}
	],
	[
		EF.EF_TEIHIT3,
		{
			sets: [20, 20],
			picture: 'effect\\lens2.tga',
			color: [65, 184, 240],
			onTop: true,
			plates: { wait: [20, 10], speed: 2, width: 1, length: 16, steady: true }
		}
	]
]);

/** four plates, a primitive of the client's */
export class Plates extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = null;
		this.plates = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of HIT_PLATES */
	start(kind) {
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(kind.picture, 0, 0, 1, 0);
		const [wait, more] = (kind.plates || PLATES).wait;
		for (let index = 0; index < 4; index++) {
			const process = -wait - random(more);
			const heading = random(360);
			const tilt = random(360);
			this.plates.push({ process, heading, tilt, distance: -10, alpha: 0 });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const { speed, steady } = this.kind.plates || PLATES;
		for (const plate of this.plates) {
			plate.process += 1;
			if (plate.process > 0) {
				plate.distance = f(plate.distance + speed);
			}
			if (plate.process >= 11 && plate.process <= 20) {
				plate.alpha += !steady && rt.g_serviceOptions.Get(229) ? 8 : 15;
			} else {
				plate.alpha = Math.max(0, plate.alpha - 5);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const plate of this.plates) {
			if (plate.alpha > 0) {
				this.plate(plate, out);
			}
		}
	}

	/** a plate: from inside to outside along its heading, its width tilted about it */
	plate(plate, out) {
		const tiltCos = cosine(plate.tilt);
		const tiltSin = sine(plate.tilt);
		const headingCos = cosine(plate.heading);
		const headingSin = sine(plate.heading);
		const corner = (along, across) => {
			const [out1, y] = turn(along, across, tiltCos, tiltSin);
			const [x, z] = turn(out1, 0, headingCos, headingSin);
			return vec3(x, y, z);
		};
		const { width, length } = this.kind.plates || PLATES;
		const half = f(length * width);
		const outer = f(half + plate.distance);
		const inner = f(plate.distance - half);
		const back = f(width * -1);
		this.quad(
			[corner(outer, back), corner(outer, width), corner(inner, width), corner(inner, back)],
			plate.alpha,
			out
		);
	}

	/** two triangles of the picture (the client's RenderTeiRect), round where the plates were set off */
	quad([one, two, three, four], alpha, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = this.kind.color.map((value, channel) =>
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
			if (this.kind.onTop) {
				result.z = 9.999999717180685e-10;
				result.rhw = 1;
			}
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

/** the master: on its character, sets the plates off on its first tick and plays its sound */
export class HitPlatesEffect extends Effect {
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
		const kind = HIT_PLATES.get(this.state.type);
		if (kind.sound && this.state.stateCnt === kind.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				kind.sound[1],
				f(position.x - player.x),
				0,
				f(position.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (this.state.stateCnt === 0) {
			const sets = kind.sets[rt.g_serviceOptions.Get(229) ? 0 : 1];
			for (let index = 0; index < sets; index++) {
				const plates = this.LaunchEffectPrim(PP.PP_TEIHIT1, vec3(0, 0, 0), Plates);
				this.state.currentPrimitive = plates;
				plates.state.renderFlag = 1 | 4;
				plates.state.duration = this.state.duration;
				plates.start(kind);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of HIT_PLATES.keys()) {
	registerRagEffect(id, HitPlatesEffect);
}
