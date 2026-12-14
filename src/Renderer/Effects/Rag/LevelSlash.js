/**
 * Renderer/Effects/Rag/LevelSlash.js
 *
 * The slashes of light round a character reaching job level 50 (EF_JOBLVUP50, whose JobLvUP.str is StrEffect's, and
 * EF_JOBLVUP50_2, which has none), the shorter blue ones of a stop (EF_STOPEFFECT), and Kaizel's (EF_KAIZEL), 4 ids
 * (CRagEffect's JobLvUp50, RunStop and JobLvUp50_2, their PP_SLASH1 primitives drawn by RenderSlash1).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LevelSlashDiff.test.js checks
 * EF_JOBLVUP50_2 against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/renderer/StrEffectDiff.test.js EF_JOBLVUP50; tests/db/RagEffectCapture.test.js both against the client's
 * own frames.
 *
 * What is drawn: at the 5th tick, two sets of four slashes (a quarter turn apart, the second set turned 45 degrees),
 * flat strokes on the ground pointing out from the character that run outward 2 a tick and stand up to 4 high,
 * brightening 5 a tick for 7 ticks and, from their 10th, fading 2 a tick. Each slash is three thin panels a degree
 * apart, the middle one twice as tall and three times as bright. A stop's (effect\\magic_blue.tga), from its first tick and
 * sounding then, start flat, run 1 a tick, stand up to 2 high and brighten for 5 ticks. Kaizel's, at its 15th
 * frame, are the job level's in effect\\magic_blue.tga, starting 1.5 high; they stay where the character was then.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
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

const ADDED = 2;

/** a slash */
function slash(direction, height) {
	return { direction, alive: true, process: 0, length: 2, height, inner: 1, alpha: 0 };
}

/** a set of four slashes */
export class LevelSlashes extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.slashes = [];
		/** a stop's: shorter and slower */
		this.short = false;
		this.triangles = Array.from({ length: 24 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} turn the first one's direction
	 * @param {string} [texture]
	 * @param {boolean} [short] a stop's
	 * @param {number} [height] how high they start
	 */
	cut(turn, texture = 'effect\\magic_green.tga', short = false, height = short ? 0 : 2) {
		this.short = short;
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.slashes = [0, 1, 2, 3].map(index => slash(toInt16(index * 90 + turn), height));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		for (const one of this.slashes) {
			if (!one.alive) {
				continue;
			}
			one.process += 1;
			one.inner = f(one.inner + 1);
			if (one.inner > 10) {
				one.alpha = toInt16(one.alpha - 2);
				if (one.alpha < 0) {
					one.alpha = 0;
					one.alive = false;
				}
			}
			const [stretch, rise, top, brightening] = this.short ? [1, f(0.2), 2, 5] : [2, f(0.4), 4, 7];
			one.length = f(one.length + stretch);
			if (one.height < top) {
				one.height = f(one.height + rise);
			}
			if (one.process <= brightening) {
				one.alpha = toInt16(one.alpha + 5);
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
		const at = this.render.position;
		const point = (x, y, z) => vec3(f(x + at.x), f(y + at.y), f(z + at.z));
		for (const one of this.slashes) {
			if (!one.alive || one.alpha <= 0) {
				continue;
			}
			for (let panel = 0; panel <= 2; panel++) {
				let angle = one.direction - 1 + panel;
				if (angle < 0) {
					angle += 360;
				} else if (angle >= 360) {
					angle -= 360;
				}
				const [x, z] = [cosine(angle), sine(angle)];
				const middle = panel === 1;
				const near = [f(x * one.inner), f(z * one.inner)];
				const reach = f(one.inner + one.length);
				const far = [f(x * reach), f(z * reach)];
				const nearTop = -f(one.height * (middle ? f(0.2) : f(0.1)));
				const farTop = middle ? -one.height : -f(one.height * f(0.4));
				const alpha = toInt16(middle ? one.alpha : toInt(one.alpha / 3));
				this.quad(
					[
						point(near[0], 0, near[1]),
						point(far[0], 0, far[1]),
						point(far[0], farTop, far[1]),
						point(near[0], nearTop, near[1])
					],
					alpha,
					out
				);
			}
		}
	}

	/** two triangles of a panel, white and added (the master's colour channels may say otherwise) */
	quad([one, two, three, four], alpha, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = [255, 255, 255].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (at, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(at, out.view, result);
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
		triangle.sourceBlend = 5;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/**
 * the two sets, at the effect's 5th tick
 * @param {RagEffect} effect
 */
export function cutSlashes(effect) {
	if (effect.state.stateCnt !== 5) {
		return;
	}
	for (const turn of [0, 45]) {
		const slashes = effect.LaunchEffectPrim(PP.PP_SLASH1, vec3(0, 0, 0), LevelSlashes);
		effect.state.currentPrimitive = slashes;
		slashes.state.renderFlag = 1 | 4;
		slashes.state.duration = effect.state.duration;
		slashes.cut(turn);
	}
}

/** the master of EF_JOBLVUP50_2: it stays on the character */
export class LevelSlashEffect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		cutSlashes(this);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_JOBLVUP50_2, LevelSlashEffect);

/** Kaizel's master: at its 15th frame it takes the character's place, and cuts its two sets there */
export class KaizelSlashEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		// it counts frames, not ticks (it is on the client's idle list), clearing the flags only on ticks
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		if (this.state.stateCnt === 15) {
			const at = this.render.position;
			for (const turn of [0, 45]) {
				at.x = actor.render.position.x;
				at.y = actor.render.position.y;
				at.z = actor.render.position.z;
				const slashes = this.LaunchEffectPrim(PP.PP_SLASH1, vec3(0, 0, 0), LevelSlashes);
				this.state.currentPrimitive = slashes;
				slashes.state.renderFlag = 1 | 4;
				slashes.state.duration = this.state.duration;
				slashes.cut(turn, 'effect\\magic_blue.tga', false, f(1.5));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_KAIZEL, KaizelSlashEffect);

/** a stop's master: on the character; it sounds and cuts its two sets on its first tick */
export class StopSlashEffect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const wave = 'effect\\T_\xc8\xbf\xb0\xfa\xc0\xbd1.wav';
			rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			for (const turn of [0, 45]) {
				const slashes = this.LaunchEffectPrim(PP.PP_SLASH1, vec3(0, 0, 0), LevelSlashes);
				this.state.currentPrimitive = slashes;
				slashes.state.renderFlag = 1 | 4;
				slashes.state.duration = this.state.duration;
				slashes.cut(turn, 'effect\\magic_blue.tga', true);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_STOPEFFECT, StopSlashEffect);
