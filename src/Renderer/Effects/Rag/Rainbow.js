/**
 * Renderer/Effects/Rag/Rainbow.js
 *
 * A rainbow over the character (EF_RAINBOW): 1 id (CRagEffect's Rainbow, its PP_RAINBOW primitive drawn by
 * RenderRainbow).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/RainbowDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: where the character was when it began, a half circle 50 across and twice as high, standing across
 * the way the camera looked then, in seven bands (red, orange, yellow, green, blue, indigo and violet, each 5 in 100
 * of it inward), of 21 pieces each, added; each piece a 21st of effect\alpha_center.tga down. It turns a degree a
 * tick about its middle, brightening one a tick for 180 ticks, then fading one a tick for 180 more.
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

/** the bands' colours, outside in */
const BANDS = [
	[255, 0, 0],
	[255, 126, 0],
	[255, 255, 0],
	[0, 255, 0],
	[0, 0, 255],
	[115, 50, 200],
	[255, 0, 255]
];

const ADDED = 2;
const ARC = 180;
const STEP = ARC / 20;
const RADIUS = 50;

/** the rainbow */
export class Arc extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.alpha = 0;
		this.process = 0;
		/** how far it has turned about its middle, and the way it stands */
		this.roll = 0;
		this.facing = 0;
		this.triangles = Array.from({ length: 2 * 7 * 21 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} facing 360 less the camera's yaw */
	raise(facing) {
		this.texture = rt.g_texMgr.Load('effect\\alpha_center.tga', 0, 0, 1, 0);
		this.facing = facing;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		++this.process;
		if (this.process <= 180) {
			this.alpha += 1;
			this.roll += 1;
		} else if (this.process <= 360) {
			this.alpha -= 1;
			this.roll += 1;
		}
		this.alpha = Math.min(Math.max(this.alpha, 0), 250);
		if (this.facing >= 360) {
			this.facing = toInt16(this.facing - 360);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const turnCos = cosine(this.facing);
		const turnSin = sine(this.facing);
		// a point of the half circle, the share of it in, the way it stands
		const point = (angle, band) => {
			const scale = 1 - f(band * f(0.05));
			const across = f(f(cosine(angle) * RADIUS) * scale);
			const up = f(f(sine(angle) * RADIUS) * scale * 2);
			return vec3(f(turnCos * across), up, f(turnSin * across));
		};
		const wrap = angle => (angle >= 360 ? angle - 360 : angle);
		BANDS.forEach((color, band) => {
			let piece = 0;
			for (let count = 0; count <= ARC; count += STEP) {
				const from = wrap(count + this.roll);
				const to = wrap(count + this.roll + STEP);
				const top = piece === 0 ? 0 : f(piece / 21);
				const bottom = f((piece + 1) / 21);
				this.strip(
					[point(to, band), point(to, band + 1), point(from, band + 1), point(from, band)],
					[top, bottom],
					color,
					out
				);
				piece = Math.min(piece + 1, 20);
			}
		});
	}

	/** two triangles: the piece's outer and inner edge at its far end, then at its near one (RenderTeiRect$13) */
	strip(corners, [top, bottom], color, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const at = this.render.position;
		const [one, two, three, four] = corners.map(corner =>
			vec3(f(corner.x + at.x), f(corner.y + at.y), f(corner.z + at.z))
		);
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		for (const vertices of [
			[vertex(one, 1, top), vertex(two, 1, bottom), vertex(three, 0, bottom)],
			[vertex(four, 0, top), vertex(three, 0, bottom), vertex(one, 1, top)]
		]) {
			const triangle = this.triangles[out.count];
			triangle.vertices = vertices;
			triangle.texture = this.texture;
			triangle.sourceBlend = 5;
			triangle.destinationBlend = destination;
			if (triangle.Visible()) {
				rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
				out.count += 1;
			}
		}
	}
}

/** the master: at its first tick, where its character is, the rainbow */
export class RainbowEffect extends Effect {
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
			const camera = rt.g_modeMgr.GetGameMode().camera.camera;
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const arc = this.LaunchEffectPrim(PP.PP_RAINBOW, vec3(0, 0, 0), Arc);
			this.state.currentPrimitive = arc;
			arc.state.renderFlag = 1 | 4;
			arc.state.duration = this.state.duration;
			arc.raise(toInt16(360 - toInt16(camera.yaw)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_RAINBOW, RainbowEffect);
