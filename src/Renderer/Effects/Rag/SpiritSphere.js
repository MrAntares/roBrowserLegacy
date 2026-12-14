/**
 * Renderer/Effects/Rag/SpiritSphere.js
 *
 * The spheres circling a caster: the Monk's spirit spheres (EF_CHOOKGI, EF_CHOOKGI2, EF_CHOOKGI3), the Sura's
 * elemental ones (EF_CHOOKGI_FIRE, EF_CHOOKGI_WIND, EF_CHOOKGI_WATER, EF_CHOOKGI_GROUND) and the Rebellion's coins
 * (EF_RL_B_TRAP), 8 ids (CRagEffect's ElementalOrbit, its PP_CHOOKGI primitive moved by PrimDriftingOrbs and drawn
 * by RenderLayeredGlow).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SpiritSphereDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: as many spheres as the effect's count (its deltaPos.x, up to 5), each a few squares facing the
 * camera, one over the other: a glow and a smaller core (and for the spheres past 5, or past 10, one or two blue
 * halos round them). They circle the caster 7 out and 15 up, evenly spaced, a degree a tick (the coins every other
 * tick; the elemental ones every so many ticks, 6 out; the second kind 5.5 out, 14 up and 1.3 big, wobbling a little
 * more; the third laid out as the coins), wobbling a little on three wandering angles, breathing with
 * a random beat, and fading in over 200 ticks. Told so (the client's message 143), the elemental ones spin out and
 * up, faster; and their glow is lit (blended) rather than flashed.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: per sphere, its six wandering angles, its place round the caster (the elemental ones)
 * and its beat; each tick, its beat's step, and new targets for its angles.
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

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the same, but none at all (and 0) for no range */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

/** an angle on by so much, wrapped */
function around(angle, step) {
	const next = f(angle + step);
	return next >= 360 ? f(next - 360) : next;
}

const ADDED = 2;
/** the client's flash: a source blend of 2 and a destination of 1 (whatever the effect's colour asks) */
const FLASH = 'flash';

/**
 * The spheres' looks, by the client's number for them: the glow's colour (and whether it flashes), the core's, and
 * the halos round the glow (how many times its size; the first at half its alpha)
 */
const LOOKS = {
	0: { glow: [0, 0, 255], core: [255, 255, 0] },
	1: { glow: [68, 42, 30], core: [255, 255, 255] },
	10: { glow: [255, 50, 50], core: [255, 50, 50], flashes: true },
	11: { glow: [200, 200, 50], core: [200, 200, 50], flashes: true },
	12: { glow: [50, 50, 255], core: [50, 50, 255], flashes: true },
	13: { glow: [255, 255, 255], core: [100, 150, 100], flashes: true },
	20: { glow: [40, 40, 255], core: [150, 150, 255], halos: [1.3] },
	21: { glow: [40, 40, 255], core: [250, 250, 255], halos: [3, 1.7] }
};
const HALO = [0, 0, 255];

/** a sphere */
export class Sphere extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.look = 0;
		this.process = 0;
		this.alpha = 0;
		this.size = 2;
		this.lift = -15;
		/** how far out it circles, and how far it wobbles */
		this.reach = 7;
		this.wobble = 1;
		this.round = 0;
		this.beat = 0;
		/** three wandering angles, each with its target */
		this.wander = [0, 0, 0, 0, 0, 0];
		this.at = vec3(0, 0, 0);
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} kind the client's: 0, 1, 3 (laid out as the coins), the coins (4), or an element (10 to 13)
	 * @param {number} index which sphere
	 * @param {number} total the effect's count (its deltaPos.x)
	 */
	place(texture, kind, index, total) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.wander = this.wander.map(() => random(360));
		if (kind === 1) {
			this.round = index * 72;
			this.lift = -14;
			this.size = f(1.3);
			this.reach = f(5.5);
			this.wobble = f(0.7);
			this.look = 0;
		} else if (kind === 3 || kind === 4) {
			this.round = total <= 5 ? f((index * 360) / total) : index * 72;
			this.size = total > 5 && f(total - index) >= 6 ? 2 : 1;
			this.look = 1;
		} else {
			this.round = index * 72;
			this.look = total > 10 ? (f(total - index) >= 11 ? 21 : 20) : total > 5 && f(total - index) >= 6 ? 20 : 0;
			if (kind >= 10) {
				this.round = around(this.round, rt.rand() % 360);
				// (and 6 big, as each tick makes them)
				this.look = kind;
			}
		}
		this.beat = random(360);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.process += 1;
		if (this.process <= 200) {
			this.alpha = toInt16(this.alpha + 1);
		}
		this.drift();
		const look = this.look;
		if (look >= 10 && look < 20) {
			// an element's: every so many ticks (one more for each element), faster and spreading once told
			const step = this.process % (look - 9) === 0;
			if (this.state.isChangeProcessed === 0) {
				if (step) {
					this.round = around(this.round, 1);
				}
				this.size = 6;
				this.lift = -15;
			} else if (this.state.isChangeProcessed === 1) {
				if (step) {
					this.round = around(this.round, 15);
				}
				this.lift = Math.max(-30, f(this.lift - f(0.1)));
				this.size = Math.min(10, f(this.size + f(0.02)));
			}
		} else if (look !== 1 || this.process % 2 === 0) {
			this.round = around(this.round, 1);
		}
		const wobble = this.wobble !== 1 ? this.wobble : look === 1 || (look >= 10 && look < 20) ? 0.5 : 1;
		const [x, z, y] = [0, 2, 4].map(axis =>
			wobble === 1 ? sine(toInt(this.wander[axis])) : f(sine(toInt(this.wander[axis])) * f(wobble))
		);
		const round = toInt(this.round);
		this.at.x = f(f(sine(round) * this.reach) + x);
		this.at.z = f(f(cosine(round) * this.reach) + z);
		this.at.y = f(this.lift + y);
		this.beat = around(this.beat, random(5) + 5);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** the three wandering angles each move a degree a tick towards their target, which moves on when reached */
	drift() {
		const wander = this.wander;
		for (let axis = 0; axis < 6; axis += 2) {
			if (wander[axis + 1] > wander[axis]) {
				wander[axis] = Math.min(359, f(wander[axis] + 1));
				if (wander[axis] > wander[axis + 1]) {
					wander[axis + 1] = randomOrNone(toInt(wander[axis]));
				}
			} else {
				wander[axis] = Math.max(0, f(wander[axis] - 1));
				if (wander[axis] <= wander[axis + 1]) {
					wander[axis + 1] = 359 - randomOrNone(toInt(wander[axis]));
				}
			}
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const look = LOOKS[this.look];
		const alpha = this.alpha;
		(look.halos || []).forEach((times, halo) => {
			this.square(
				f(this.size * f(times)),
				halo === 0 && look.halos.length > 1 ? toInt16(toInt(alpha / 2)) : alpha,
				HALO,
				ADDED,
				out
			);
		});
		const flash = look.flashes && this.state.isChangeProcessed !== 1;
		this.square(this.size, alpha, look.glow, flash ? FLASH : ADDED, out);
		this.square(f(this.size * f(0.5)), alpha, look.core, ADDED, out);
	}

	/** a square of the sphere facing the camera, so big (and breathing) */
	square(size, alpha, color, blend, out) {
		const breath = f(f(sine(toInt(this.beat)) * this.size) * f(0.05));
		const reach = f(size + breath);
		const at = this.render.position;
		const [one, two, three, four] = [0, 90, 180, 270].map(angle => {
			const point = vec3(f(cosine(angle) * reach), 0, f(sine(angle) * reach));
			towardScreen(point, this.yaw, this.pitch);
			return vec3(
				f(f(point.x + this.at.x) + at.x),
				f(f(point.y + this.at.y) + at.y),
				f(f(point.z + this.at.z) + at.z)
			);
		});
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const [source, destination] = blend === FLASH ? [2, 1] : [5, (channels[3] === -1 ? blend : channels[3]) >>> 0];
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], source, destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], source, destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, source, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = source;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** Each id: the client's kind for its spheres, and their picture; whether its master counts frames, not ticks */
export const SPIRIT_SPHERES = new Map([
	[EF.EF_CHOOKGI, { kind: 0, texture: 'effect\\thunder_center.bmp', everyFrame: true }],
	[EF.EF_CHOOKGI2, { kind: 1, texture: 'effect\\thunder_center.bmp', everyFrame: true }],
	[EF.EF_CHOOKGI3, { kind: 3, texture: 'effect\\thunder_center.bmp', everyFrame: true }],
	[EF.EF_CHOOKGI_FIRE, { kind: 10, texture: 'effect\\fire-1.bmp' }],
	[EF.EF_CHOOKGI_WIND, { kind: 11, texture: 'effect\\lightning-1.bmp' }],
	[EF.EF_CHOOKGI_WATER, { kind: 12, texture: 'effect\\water-1.bmp' }],
	[EF.EF_CHOOKGI_GROUND, { kind: 13, texture: 'effect\\stone-1.bmp' }],
	[EF.EF_RL_B_TRAP, { kind: 4, texture: 'effect\\RL_richs_coin_B\\rcoin1.bmp' }]
]);

/** the master: follows the caster, and puts its spheres round it on its first tick */
export class SpiritSphereEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const { kind, texture, everyFrame } = SPIRIT_SPHERES.get(this.state.type);
		if (rt.g_updateTick === 0 && !everyFrame) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		const total = this.state.deltaPos.x;
		const count = Math.min(5, toInt(total));
		if (this.state.stateCnt === 0 && count > 0) {
			for (let index = 0; index < count; index++) {
				const sphere = this.LaunchEffectPrim(PP.PP_CHOOKGI, vec3(0, 0, 0), Sphere);
				this.state.currentPrimitive = sphere;
				sphere.state.renderFlag = 1 | 4;
				sphere.state.duration = this.state.duration;
				sphere.place(texture, kind, index, total);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SPIRIT_SPHERES.keys()) {
	registerRagEffect(id, SpiritSphereEffect);
}
