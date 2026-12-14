/**
 * Renderer/Effects/Rag/RisingFan.js
 *
 * A fan of sheets rising round the caster, facing the camera: the Guillotine Cross's rolling cutter stacks
 * (EF_ROLLING1 to EF_ROLLING10), the Archbishop's Secra (EF_SECRA, EF_SECRA2) and the heart burst of
 * EF_HEARTASURA, 13 ids (CRagEffect's TexturedSlam, whose PP_RISING_FAN primitive is drawn by
 * RenderHaloLayers).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/RisingFanDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: ten layers, one inside another, each a quad of the texture standing over the caster, turned
 * to face the camera (as the camera stood at the last tick), and round each a copy a tenth larger tinted blue
 * (red for the heart and Secra 2), both added to what is behind them except the rolling cutter's own sheets,
 * which are blended:
 * - the layers' alphas rise 10 a tick for 20 ticks, the outer ones higher (70 for the innermost to 250 for the
 *   outermost, which is also the largest); from the 20th tick all but the outermost fade 4 a tick;
 * - the fan draws in for its first 50 ticks (its radius 0.2 less a tick), from 13 for the rolling cutter, from
 *   21 for the others, whose outermost layer also fades from the 91st tick, 5 a tick, spreading out (1% a tick)
 *   as it goes;
 * - the rolling cutter's layers are 1 apart, 45 and 135 degrees round (its quads square, 30 up); the others' 3
 *   apart, 35 and 145 degrees round (narrower, 40 up).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const LAYERS = 10;
const SOURCE_BLEND = 5;
/** D3DBLEND_ONE: added; D3DBLEND_INVSRCALPHA: blended */
const ADDED = 2;
const BLENDED = 6;

/** the fans: the rolling cutter's (narrow), Secra's, and the red one of the heart and Secra 2 */
const ROLLING = { radius: 13, spread: 1, corners: [45, 135, 225, 315], lift: 30, blend: BLENDED, outer: [5, 5, 255] };
const SECRA = { radius: 21, spread: 3, corners: [35, 145, 215, 325], lift: 40, blend: ADDED, outer: [5, 5, 255] };
const RED = { ...SECRA, outer: [255, 5, 5] };

/** the turn that faces the camera as it stands now (the client's FaceCamera): yaw and pitch, in degrees */
export function cameraTurn() {
	const camera = rt.g_modeMgr.GetGameMode().camera.camera;
	const yaw = toInt16(360 - toInt16(camera.yaw));
	let pitch = toInt16(360 - toInt16(camera.pitch) + 90);
	if (pitch >= 360) {
		pitch = toInt16(pitch - 360);
	}
	return { yaw, pitch };
}

/** turns a point to face the camera: about x by the pitch, then about y by the yaw */
export function towardScreen(point, yaw, pitch) {
	const { y, z } = point;
	point.z = f(f(z * cosine(pitch)) - f(y * sine(pitch)));
	point.y = f(f(y * cosine(pitch)) + f(z * sine(pitch)));
	const x = point.x;
	const turned = point.z;
	point.x = f(f(x * cosine(yaw)) - f(turned * sine(yaw)));
	point.z = f(f(turned * cosine(yaw)) + f(x * sine(yaw)));
}

/** the fan of layers */
export class RisingFans extends Primitive {
	constructor() {
		super();
		this.fan = ROLLING;
		this.texture = null;
		this.process = 0;
		this.radius = 0;
		/** the layers' alphas, the innermost first */
		this.alphas = new Array(LAYERS).fill(0);
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: LAYERS * 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} fan ROLLING, SECRA or RED
	 */
	raise(texture, fan) {
		this.fan = fan;
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.radius = fan.radius;
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.process += 1;
		const alphas = this.alphas;
		if (this.process < 20) {
			alphas.forEach((alpha, layer) => {
				alphas[layer] = Math.min(f(alpha + 10), 70 + layer * 20);
			});
		} else {
			for (let layer = 0; layer < LAYERS - 1; layer++) {
				alphas[layer] = Math.max(0, f(alphas[layer] - 4));
			}
			if (this.fan !== ROLLING && this.process > 90) {
				const outermost = f(alphas[LAYERS - 1] - 5);
				if (outermost > 0) {
					this.radius = f(this.radius * f(1.01));
				}
				alphas[LAYERS - 1] = Math.max(0, outermost);
			}
		}
		if (this.process < 50) {
			this.radius = f(this.radius - f(0.2));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const channels = this.state.master.state.colorChannels;
		const out = { view: cameraView().values, count: 0, channels };
		const fan = this.fan;
		// the outermost layer first
		for (let layer = LAYERS - 1; layer >= 0; layer--) {
			const radius = f((LAYERS - 1 - layer) * fan.spread + this.radius);
			const corners = fan.corners.map(angle => vec3(f(radius * cosine(angle)), 0, f(sine(angle) * radius)));
			const alpha = toInt(this.alphas[layer]);
			const larger = corners.map(corner => vec3(f(corner.x * f(1.1)), 0, f(corner.z * f(1.1))));
			if (alpha > 0) {
				this.quad(corners, alpha, [255, 255, 255], fan.blend, out);
				this.quad(larger, alpha, fan.outer, ADDED, out);
			}
		}
	}

	/** a layer's quad, its corners round the caster (first, second, third and fourth round), faced and lifted */
	quad(corners, alpha, color, blend, out) {
		const at = this.render.position;
		const [first, second, third, fourth] = corners.map(corner => {
			const point = vec3(corner.x, corner.y, corner.z);
			towardScreen(point, this.yaw, this.pitch);
			point.y = f(point.y - this.fan.lift);
			return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		});
		const [red, green, blue] = color.map((value, channel) =>
			out.channels[channel] !== -1 ? toUint8(out.channels[channel]) : value
		);
		const destination = (out.channels[3] === -1 ? blend : out.channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const corner = (point, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, vertex);
			vertex.diffuse = argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		this.submit([corner(second, 0, 1), corner(first, 1, 1), corner(fourth, 1, 0)], destination, out);
		this.submit([corner(third, 0, 0), corner(fourth, 1, 0), corner(second, 0, 1)], destination, out);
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

/** the rolling cutter's stack of n: effect\회전카운터n.tga */
const rolling = n => [`effect\\\xc8\xb8\xc0\xfc\xc4\xab\xbf\xee\xc5\xcd${n}.tga`, ROLLING];

/** each id's texture and fan */
export const RISING_FANS = new Map([
	[EF.EF_HEARTASURA, ['effect\\kiss2.bmp', RED]],
	[EF.EF_ROLLING1, rolling(1)],
	[EF.EF_ROLLING2, rolling(2)],
	[EF.EF_ROLLING3, rolling(3)],
	[EF.EF_ROLLING4, rolling(4)],
	[EF.EF_ROLLING5, rolling(5)],
	[EF.EF_ROLLING6, rolling(6)],
	[EF.EF_ROLLING7, rolling(7)],
	[EF.EF_ROLLING8, rolling(8)],
	[EF.EF_ROLLING9, rolling(9)],
	[EF.EF_ROLLING10, rolling(10)],
	[EF.EF_SECRA, ['effect\\priest_spell.bmp', SECRA]],
	[EF.EF_SECRA2, ['effect\\priest_spell.bmp', RED]]
]);

/** the master: follows the caster, and on its first tick raises the fan */
export class RisingFanEffect extends Effect {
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
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const fans = this.LaunchEffectPrim(PP.PP_RISING_FAN, vec3(0, 0, 0), RisingFans);
			this.state.currentPrimitive = fans;
			fans.state.renderFlag = 1 | 4;
			fans.state.duration = this.state.duration;
			fans.raise(...RISING_FANS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of RISING_FANS.keys()) {
	registerRagEffect(id, RisingFanEffect);
}
