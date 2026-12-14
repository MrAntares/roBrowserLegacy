/**
 * Renderer/Effects/Rag/KyrieGuard.js
 *
 * The barrier round a caster: Kyrie Eleison (EF_GUARD), and the same cage in other colours (EF_GUARD3, EF_GUARD5,
 * EF_MAXPAIN, EF_IMMUNE_PROPERTY), and the Blacksmith's Maximize Power cages (EF_GUARD2, EF_GUARD4), 7 ids
 * (CRagEffect's KyrieGuard and BlackMaximize, their PP_GUARD primitive moved by PrimGuard and drawn by
 * RenderSphereCage).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/KyrieGuardDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the front of a sphere round the caster (7.8 across, 9.8 up), facing the way the caster faces: 5
 * cells round by 3 up, 45 degrees apart, each three panels deep (an inner and a middle one of effect\guardK.tga, an
 * outer lit one of effect\guardK2.tga, which drifts out once the barrier fades). It brightens 20 a tick to 100,
 * holds, and from tick 27 fades 6 a tick. The middle cells are a little bigger. A panel is drawn even when it has
 * faded out. The Maximize Power cages are wider (10 across, 12 up), of effect\a01.bmp (EF_GUARD4's inner panels of
 * their own) in Kyrie's colours, and spin 10 degrees a tick from the caster's facing; the caster flashes white
 * (EF_GUARD4: yellow) on even ticks from 10 to 30, and they have their own sound.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. No random numbers.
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

/** an angle wrapped into a turn */
function wrap(angle) {
	return angle >= 360 ? angle - 360 : angle < 0 ? angle + 360 : angle;
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** the looks: the inner and middle panels' colour (the middle's default differs), and the outer's */
const LOOKS = {
	0: {
		colors: [
			[205, 255, 205],
			[155, 255, 155],
			[225, 255, 225]
		],
		outerLit: true
	},
	2: {
		colors: [
			[255, 155, 0],
			[255, 155, 0],
			[255, 155, 0]
		],
		outerLit: true
	},
	3: {
		colors: [
			[255, 100, 0],
			[255, 100, 0],
			[255, 100, 0]
		],
		outerLit: true
	},
	4: {
		colors: [
			[255, 150, 255],
			[255, 150, 255],
			[255, 150, 255]
		],
		outerLit: true
	},
	5: {
		colors: [
			[100, 100, 255],
			[100, 100, 255],
			[100, 100, 255]
		]
	}
};

/** the cage */
export class Cage extends Primitive {
	constructor() {
		super();
		this.look = LOOKS[0];
		this.textures = [];
		/** how far out the inner panels are, and whether it spins (rather than facing as the caster faces) */
		this.radius = f(7.8);
		this.spins = false;
		this.process = 0;
		this.alpha = 0;
		this.facing = 0;
		/** how far the outer panels have drifted out */
		this.drift = 0;
		this.triangles = Array.from({ length: 90 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} guard one of KYRIE_GUARDS
	 */
	raise(guard) {
		this.look = LOOKS[guard.look];
		this.textures = [
			rt.g_texMgr.Load(guard.inner, 0, 0, 1, 0),
			rt.g_texMgr.Load(guard.outer || GUARD_K2, 0, 0, 1, 0)
		];
		this.radius = guard.radius || this.radius;
		this.spins = Boolean(guard.spins);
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
		this.process += 1;
		// it faces the way the caster faces (one that spins, at first), or turns 10 a tick
		this.facing = wrap(
			this.spins && this.process > 1
				? toInt16(this.facing + 10)
				: toInt16(f(master.state.parent.render.angle + 270))
		);
		if (this.process > 26) {
			this.drift = f(this.drift + f(0.1));
			if (this.alpha > 0) {
				this.alpha = Math.max(0, toInt16(this.alpha - 6));
			}
		} else if (this.alpha < 100) {
			// it reaches 100 by its fifth tick
			this.alpha = toInt16(this.alpha + 20);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const inner = this.radius;
		const layers = [
			[inner, f(inner + 2)],
			[f(inner + f(0.2)), inner],
			[f(f(inner + f(0.4)) + this.drift), inner]
		];
		for (let row = 0; row < 3; row++) {
			// the middle row's cells are a little bigger
			const half = row === 1 ? 3 : 2;
			const up = row * 45 - 45;
			for (let column = 0; column < 5; column++) {
				const round = this.facing + column * 45 - 90;
				layers.forEach(([radius, drop], layer) => {
					this.panel(radius, drop, up, round, half, layer, out);
				});
			}
		}
	}

	/** a panel of a cell: on the sphere of so much radius, at its turn up and round, facing out */
	panel(radius, drop, up, round, half, layer, out) {
		const across = f(radius * cosine(wrap(up)));
		const middle = vec3(
			f(across * cosine(wrap(round))),
			f(f(radius * sine(wrap(up))) + -drop),
			f(across * sine(wrap(round)))
		);
		const tilt = wrap(90 + up);
		const turn = wrap(round - 90);
		const at = this.render.position;
		const corner = (x, y) => {
			const z = f(y * cosine(tilt));
			return vec3(
				f(f(f(f(x * cosine(turn)) - f(z * sine(turn))) + middle.x) + at.x),
				f(f(f(y * sine(tilt)) + middle.y) + at.y),
				f(f(f(f(x * sine(turn)) + f(z * cosine(turn))) + middle.z) + at.z)
			);
		};
		const corners = [corner(half, half), corner(-half, half), corner(-half, -half), corner(half, -half)];
		const lit = layer === 2 && this.look.outerLit;
		this.quad(corners, this.look.colors[layer], lit ? BLENDED : ADDED, this.textures[lit ? 1 : 0], out);
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], color, blend, texture, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], texture, destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], texture, destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, texture, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

const GUARD_K = 'effect\\guardK.tga';
const GUARD_K2 = 'effect\\guardK2.tga';
const A01 = 'effect\\a01.bmp';
const KYRIE = 'effect\\kyrie_guard.wav';
const MAXIMIZE = 'effect\\black_maximize_power_sword_bic.wav';

/**
 * Each id: its look, its inner (and outer) panels' picture, its radius, whether it spins, its sound, and the colour
 * the caster flashes from tick 10 to 30
 */
export const KYRIE_GUARDS = new Map([
	[EF.EF_GUARD, { look: 0, inner: GUARD_K, sound: KYRIE }],
	[EF.EF_GUARD3, { look: 2, inner: GUARD_K, sound: KYRIE }],
	[EF.EF_MAXPAIN, { look: 3, inner: GUARD_K, sound: KYRIE }],
	[EF.EF_IMMUNE_PROPERTY, { look: 4, inner: GUARD_K, sound: KYRIE }],
	[EF.EF_GUARD5, { look: 5, inner: GUARD_K, sound: KYRIE }],
	[
		EF.EF_GUARD2,
		{ look: 0, inner: A01, outer: A01, radius: 10, spins: true, sound: MAXIMIZE, flash: [250, 250, 250] }
	],
	[
		EF.EF_GUARD4,
		{
			look: 0,
			inner: 'effect\\\xbc\xba\xc3\xbc\xb0\xad\xba\xb9.tga',
			outer: A01,
			radius: 10,
			spins: true,
			sound: MAXIMIZE,
			flash: [250, 250, 0]
		}
	]
]);

/** the master: follows the caster, and raises the cage with its sound on its first tick */
export class KyrieGuardEffect extends Effect {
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
		const guard = KYRIE_GUARDS.get(this.state.type);
		if (this.state.stateCnt === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(position.x - player.x);
			const z = f(position.z - player.z);
			rt.g_soundMgr.PlayWave(guard.sound, x, 0, z, 250, 40, 1.0, 0);
			const cage = this.LaunchEffectPrim(PP.PP_GUARD, vec3(0, 0, 0), Cage);
			this.state.currentPrimitive = cage;
			cage.state.renderFlag = 1 | 4;
			cage.state.duration = this.state.duration;
			cage.raise(guard);
		}
		const count = this.state.stateCnt;
		if (guard.flash && count >= 10 && count <= 30) {
			// the caster flashes on even ticks
			if (count % 2 === 0) {
				if ((actor.render.flags & 1) === 0) {
					actor.render.flags = (actor.render.flags + 1) >>> 0;
				}
				actor.SetColor(-1, ...guard.flash);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of KYRIE_GUARDS.keys()) {
	registerRagEffect(id, KyrieGuardEffect);
}
