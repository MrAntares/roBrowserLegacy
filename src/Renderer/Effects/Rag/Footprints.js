/**
 * Renderer/Effects/Rag/Footprints.js
 *
 * A footprint on the ground: EF_FOOT and EF_FOOT2 (a left and a right one), EF_FOOT3 and EF_FOOT4 (bigger ones), 4
 * ids (CRagEffect's TexturedRise, its PP_FOOT primitive drawn by RenderSizedSquare).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FootprintsDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * The footprint's picture lies on a square just above the ground under the character, turned the way the record
 * gives (its target's x), and follows it; it starts at 150 and fades by one every other tick. The small ones are
 * blended; the big ones added, twice over.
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

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** each id's footprint: its picture, and whether it is a big one */
export const FOOTPRINTS = new Map([
	[EF.EF_FOOT, { picture: 'effect\\foot_l_b.tga' }],
	[EF.EF_FOOT2, { picture: 'effect\\foot_r_b.tga' }],
	[EF.EF_FOOT3, { picture: 'effect\\foot_l2.tga', big: true }],
	[EF.EF_FOOT4, { picture: 'effect\\foot_r2.tga', big: true }]
]);

/** the footprint */
export class Footprint extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.big = false;
		this.process = 0;
		this.alpha = 150;
		this.turn = 0;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind of FOOTPRINTS
	 * @param {number} turn which way it points, in degrees
	 */
	print(kind, turn) {
		this.texture = rt.g_texMgr.Load(kind.picture, 0, 0, 1, 0);
		this.big = !!kind.big;
		this.turn = toInt16(turn);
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
		this.process += 1;
		if (this.process % 2 > 0) {
			this.alpha = Math.max(0, this.alpha - 1);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		// drawn even when faded out, as the client does
		const out = { view: cameraView().values, count: 0 };
		const size = this.big ? 6 : 5;
		const radius = size * 0.8 + f(f(size * f(0.1)) * f(sine(0) + 1));
		const corners = [];
		let angle = this.turn;
		for (let corner = 0; corner < 4; corner++) {
			corners.push(vec3(f(cosine(angle) * radius), f(-0.2), f(sine(angle) * radius)));
			angle += 90;
			if (angle >= 360) {
				angle -= 360;
			}
		}
		for (let time = 0; time < (this.big ? 2 : 1); time++) {
			this.quad(corners, this.big ? ADDED : BLENDED, out);
		}
	}

	/** two triangles of a picture (the client's RenderTeiRect), on the footprint's place */
	quad([one, two, three, four], blend, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = [255, 255, 255].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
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

/** the master: on its character, prints its footprint at its start */
export class FootprintEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const footprint = this.LaunchEffectPrim(PP.PP_FOOT, vec3(0, 0, 0), Footprint);
			this.state.currentPrimitive = footprint;
			footprint.state.renderFlag = 1;
			footprint.state.duration = this.state.duration;
			footprint.print(FOOTPRINTS.get(this.state.type), this.state.deltaPos.x);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of FOOTPRINTS.keys()) {
	registerRagEffect(id, FootprintEffect);
}
