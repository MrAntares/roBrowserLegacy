/**
 * Renderer/Effects/Rag/SkillIcon.js
 *
 * Halos of a picture over the caster: the Asura Strike casts' moons (EF_BEGINASURA1 to EF_BEGINASURA7) and Recognized
 * Spell's skill icons (EF_RECOGNIZED, EF_RECOGNIZED2), 9 ids (CRagEffect's TexturedSkillIcon, its PP_ASURACASTING
 * primitive moved by PrimAsuraCasting and drawn by RenderHaloLayers).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SkillIconDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: ten layers of the picture, each a square facing the camera and turned 45 degrees in its own plane,
 * one inside the other (3 apart for a moon, 1 for an icon), 30 (an icon: 40) up and lit (blended). For 20 ticks the
 * layers brighten, 13 a tick up to 70 for the innermost and 20 more for each one out; then all but the outermost
 * fade, 5 a tick, and the outermost (after 140 ticks, an icon's after 25) too, growing 1% a tick while it does. A
 * moon also shrinks a tenth a tick for its first 50 ticks. A moon's is drawn at once; Recognized Spell's icons one
 * every 30 ticks (10 of them, at random from two ranges of skills; the second's 5 are all one skill), each a unit
 * to the side.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: two for each random icon (which range, which skill).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const LAYERS = 10;
const SOURCE_BLEND = 5;
const BLENDED = 6;
/** where the skill icons are: the client's user interface folder */
const ICONS = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\%s.bmp';
/** EF_RECOGNIZED2's icon */
const RECOGNIZED_SKILL = 2285;

/** a moon's halo and an icon's: how far apart the layers are, how far up and to the side, when the last fades */
const MOON = { apart: 3, size: 18, lift: 30, aside: 0, lastFades: 140, shrinks: true };
const ICON = { apart: 1, size: 5, lift: 40, aside: 1, lastFades: 25, shrinks: false };

/** the halo */
export class Halo extends Primitive {
	constructor() {
		super();
		this.look = MOON;
		this.texture = null;
		this.process = 0;
		this.size = 0;
		/** the layers' alphas, the innermost first */
		this.alphas = new Array(LAYERS).fill(0);
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: LAYERS * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} look MOON or ICON
	 */
	show(texture, look) {
		this.look = look;
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.size = look.size;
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
				alphas[layer] = Math.min(f(alpha + 13), 70 + layer * 20);
			});
		} else {
			for (let layer = 0; layer < LAYERS - 1; layer++) {
				alphas[layer] = Math.max(0, f(alphas[layer] - 5));
			}
			if (this.process > this.look.lastFades) {
				const last = f(alphas[LAYERS - 1] - 5);
				alphas[LAYERS - 1] = Math.max(0, last);
				if (last > 0) {
					this.size = f(this.size * f(1.01));
				}
			}
		}
		if (this.process < 50 && this.look.shrinks) {
			this.size = f(this.size - f(0.1));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const look = this.look;
		const at = this.render.position;
		for (let layer = LAYERS - 1; layer >= 0; --layer) {
			const radius = f((LAYERS - 1 - layer) * look.apart + this.size);
			const [right, left, back, front] = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(look.aside + f(radius * cosine(angle))), 0, f(sine(angle) * radius));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(point.x + at.x), f(f(point.y - look.lift) + at.y), f(point.z + at.z));
			});
			const alpha = toInt(this.alphas[layer]);
			if (alpha > 0) {
				this.quad([left, right, front, back], toInt16(alpha), out);
			}
		}
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], alpha, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = [255, 255, 255].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? BLENDED : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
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

/** Each id: a moon's picture, or how many icons (random ones, or all one skill) */
export const SKILL_ICONS = new Map([
	[EF.EF_BEGINASURA1, { moon: 'effect\\hanmoon1.tga' }],
	[EF.EF_BEGINASURA2, { moon: 'effect\\hanmoon2.tga' }],
	[EF.EF_BEGINASURA3, { moon: 'effect\\hanmoon3.tga' }],
	[EF.EF_BEGINASURA4, { moon: 'effect\\hanmoon4.tga' }],
	[EF.EF_BEGINASURA5, { moon: 'effect\\hanmoon7.tga' }],
	[EF.EF_BEGINASURA6, { moon: 'effect\\hanmoon5.tga' }],
	[EF.EF_BEGINASURA7, { moon: 'effect\\hanmoon6.tga' }],
	[EF.EF_RECOGNIZED, { icons: 10 }],
	[EF.EF_RECOGNIZED2, { icons: 5, skill: RECOGNIZED_SKILL }]
]);

/** a random skill's icon: of the first or the second range, half and half */
function randomSkill() {
	return rt.rand() % 2 === 0 ? (rt.rand() % 12) + 9 : (rt.rand() % 13) + 80;
}

/**
 * the master: follows the caster, and shows its moon at once or an icon every 30 ticks; a moon's master counts
 * frames (its halo still ticks)
 */
export class SkillIconEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const effect = SKILL_ICONS.get(this.state.type);
		// the moons count frames, not ticks: they play on frames with no tick too
		if (rt.g_updateTick === 0 && !effect.moon) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		const count = this.state.stateCnt;
		if (effect.moon && count === 0) {
			this.raise(effect.moon, MOON);
		}
		if (effect.icons && count % 30 === 1 && count < effect.icons * 30) {
			const skill = effect.skill || randomSkill();
			this.raise(rt.formatString(ICONS, rt.SkillIdName(skill)), ICON);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	raise(texture, look) {
		const halo = this.LaunchEffectPrim(PP.PP_ASURACASTING, vec3(0, 0, 0), Halo);
		this.state.currentPrimitive = halo;
		halo.state.renderFlag = 1 | 4;
		halo.state.duration = this.state.duration;
		halo.state.totalTexture = 1;
		halo.show(texture, look);
	}
}

for (const id of SKILL_ICONS.keys()) {
	registerRagEffect(id, SkillIconEffect);
}
