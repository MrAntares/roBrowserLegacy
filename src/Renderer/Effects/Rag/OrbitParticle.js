/**
 * Renderer/Effects/Rag/OrbitParticle.js
 *
 * Sprite particles circling their master (the client's PP_3DPARTICLEORBIT primitive, moved by Prim3DParticleOrbit
 * and drawn by RenderSegmentSprites2), and the effects made of them: Remove Trap (EF_REMOVETRAP), the sphere
 * (EF_SPHERE), the exit's and SP recovery's pillars (EF_EXIT, EF_HEALSP), the warp portal and warp zone (EF_WARP,
 * EF_WARPZONE), the cone (EF_CONE): 7 ids (CRagEffect's RemoveTrap, Sphere, Exit, HealSP, Warp and WarpZone, and
 * its own EF_CONE case).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/OrbitParticleDiff.test.js checks it
 * against the reference port of its CRagEffect cases, sprite by sprite and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A particle is a sprite so far out from its master along its heading, its radius and heading changing by their
 * speeds (and those by theirs) a tick, its radius's at a set tick; it rises or falls by its own speed, which changes
 * too. It starts at a place of its own, so far from its master (out along its heading). It plays its sprite's
 * frames, one every 4 ticks, over and over. It fades from its fade-out tick out by its end; one that would outlast
 * its effect fades to end with it.
 *
 * What is drawn for Remove Trap: its sound, and at once and again 7 ticks on, twelve sparkles (이펙트\particle1)
 * flung up at 2 a tick from where the effect is, each along a heading of its own, falling back ever faster (by
 * 0.08 to 0.089 more a tick) and moving out by 0.2 a tick, fading over their last 15 of 50 ticks.
 * - The sphere: every 10 ticks a sparkle 30 below the character, spiralling out by 0.15 a tick (8 degrees a tick,
 *   slowing by 0.01) and rising by 0.15, for 300 ticks; after 95 it comes back in. The effect lasts until its count
 *   reaches 500 less the tick of its latest sparkle: 251 ticks, the last sparkle at 250.
 * - Exit: a pillar (4.5 across, 35 tall, of effect\alpha_down.tga) fading in to 90 over 30 ticks and out over its
 *   last 20 of 100, with its sound; and every 9 ticks a sparkle 6 out, rising at 1.2 a tick, slowing to a third of
 *   that, over 50 ticks (none with the lighter effects).
 * - SP recovery: three such pillars, pale blue (2.5, 3.5 and 4.5 across; 15, 25, 35 tall; to 16, 32 and 64),
 *   turning 5 degrees a tick, and every other tick a sparkle of 이펙트\particle2 rising so, over 30 ticks.
 * - The warp portal: every 20 ticks a flat yellow ring (Ripple, a piece every 22.5 degrees) 10 wide, spreading from 2
 *   by 1.25 a tick, slowing, at alpha 200, lasting as long as the effect and fading over its last half; and every
 *   other tick a small sparkle 2 or 3.4 out (its radius again from its start), circling 3 or 6 degrees a tick and
 *   rising or falling by up to 0.6 a tick, slowing by half, over 40 ticks.
 * - The warp zone, over and over every 145 ticks: a faint disc of effect\alpha_down.tga of radius 15 lying 1 above the
 *   ground, fading in to 128 over 10 ticks and out over the last 10 of its 158; every 28 ticks up to the 112th a
 *   blue ring 4 wide closing in from 14 by 0.15 a tick, fading in by 10 from 5 to 200, out over the last 16 of its
 *   80; and every 10 ticks a sparkle 10 or 11.5 out, circling 2 degrees a tick and rising slowly, over 130 ticks.
 * - The cone: at once and at its 130th tick a sparkle 30 below the effect, spiralling out by 0.2 a tick (15 degrees a
 *   tick, slowing by 0.01) and rising by 0.1 a tick, faster by 0.005 each tick, 1.2 across, for 300 ticks; each
 *   time the effect lasts 200 ticks from its start.
 * Exit, SP recovery and the sphere follow the character.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { Band } from './Cylinder.js';
import { CastRings } from './CastRing.js';
import { Ripple } from './Ripple.js';
import { SplineParticle } from './SplineParticle.js';
import { transform } from './StatusChange.js';

const f = Math.fround;

/** 이펙트\particle1 */
export const SPARKLE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle1';

/** its other sparkle */
export const SPARKLE2 = SPARKLE.replace('particle1', 'particle2');

/** a particle circling its master */
export class Orbiter extends SplineParticle {
	constructor() {
		super();
		/** its radius and heading [value, speed, accel], its rise [speed, accel] */
		this.radius = [0, 0, 0];
		this.heading = [0, 0, 0];
		this.rise = [0, 0];
		/** the tick its radius changes speed, and to what [speed, accel] */
		this.change = { at: -1, radius: [0, 0] };
		/** where it circles from its master (its rise moves it up or down) */
		this.lift = vec3(0, 0, 0);
		this.maxAlpha = 254;
		this.fadeOutCnt = -1;
	}

	/**
	 * @param {object} options its sprite's name, duration, and any of its fields to set
	 */
	set({ sprite, duration, size = 1, from, ...fields }) {
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
		this.state.duration = duration;
		this.state.size = size;
		Object.assign(this, fields);
		if (from) {
			// [height, out]: where it circles from, out along its heading
			const turn = new Matrix();
			turn.MakeYRotation(rt.GetRadian(toInt(this.heading[0])));
			this.lift = transform(vec3(0, from[0], from[1]), turn.values);
		}
		this.trail(1);
	}

	onProcess() {
		const s = this.state;
		const master = s.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const home = master.render.position;
		const [radius, heading] = [this.radius, this.heading];
		radius[1] = f(radius[1] + radius[2]);
		this.rise[0] = f(this.rise[0] + this.rise[1]);
		heading[1] = f(heading[1] + heading[2]);
		radius[0] = f(radius[0] + radius[1]);
		heading[0] = f(heading[0] + heading[1]);
		this.lift.y = f(this.lift.y + this.rise[0]);
		if (s.stateCnt === this.change.at) {
			[radius[1], radius[2]] = this.change.radius;
		}
		const turn = new Matrix();
		turn.MakeYRotation(rt.GetRadian(toInt(this.heading[0])));
		const out = transform(vec3(0, 0, this.radius[0]), turn.values);
		const at = this.render.position;
		at.x = f(f(home.x + this.lift.x) + out.x);
		at.y = f(f(home.y + this.lift.y) + out.y);
		at.z = f(f(home.z + this.lift.z) + out.z);
		this.fade();
		this.shift();
		if (s.stateCnt % 4 === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the client's ProcessAlpha: in at its speed up to its most; from its fade-out tick, out by its end */
	fade() {
		const s = this.state;
		const master = s.master.state;
		const left = master.duration - master.stateCnt;
		if (!this.fading && s.duration - s.stateCnt > left + 1) {
			this.fading = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		if (s.stateCnt === this.fadeOutCnt) {
			this.alphaSpeed = f(-f(this.alpha / (s.duration - s.stateCnt)) * 1);
		}
		this.alpha = Math.min(this.maxAlpha, Math.max(0, f(this.alphaSpeed + this.alpha)));
	}
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a wave, played where the effect is */
function sound(effect, name) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
}

/** sparkles rising round the character as from a heal (Exit's and HealSP's), fading over their last third */
function rising(effect, sprite, duration) {
	rt.rand();
	const heading = random(360);
	const rise = f(-1.2);
	effect.orbiter({
		sprite,
		duration,
		radius: [3, 0, 0],
		heading: [heading, 0, 0],
		rise: [rise, f(-f(rise / duration) / 1.5)],
		from: [0, 3],
		size: f(0.55),
		fadeOutCnt: duration - toInt(duration / 3)
	});
}

/** a pale blue pillar, in three bands each taller and fainter outside (Exit's and HealSP's) */
function pillar(effect, bands, color) {
	for (const [size, height, alpha] of bands) {
		effect.band({
			texture: 'effect\\alpha_down.tga',
			duration: 100,
			longitude: [0, color ? 5 : 0],
			outer: [size, 0, 0],
			inner: [size, 0, 0],
			height: [height, 0, 0],
			alpha: 0,
			maxAlpha: alpha,
			alphaSpeed: f(alpha / 30),
			fadeOutCnt: 100 - 20,
			...(color ? { color } : {})
		});
	}
}

/** per id, what the effect does at a tick */
/**
 * Aspersio's drops (StrEffect's body): from its 61st tick to its 139th, every 5 ticks a sparkle 30 up and 1.5 out
 * from the effect, falling ever faster; the effect lasts 400 ticks from the first (the client's Aspersio)
 */
export function aspersio(effect, actor, tick) {
	if (tick % 5 !== 0 || tick <= 60 || tick >= 140) {
		return;
	}
	effect.state.duration = 400;
	const particle = effect.LaunchEffectPrim(PP.PP_3DPARTICLEORBIT, vec3(0, 0, 0), Orbiter);
	effect.state.currentPrimitive = particle;
	const radius = f(1.5);
	particle.set({
		sprite: SPARKLE,
		duration: 40,
		radius: [radius, 0, 0],
		rise: [f(0.19), f(0.01)],
		heading: [random(360), 0, 0],
		from: [-30, radius],
		size: f(1.2),
		fadeOutCnt: 30
	});
}

const SCRIPTS = new Map([
	// a warp portal: every 20 ticks a yellow ring spreading out, and every other tick a sparkle circling up or down
	[
		EF.EF_WARP,
		(effect, tick) => {
			if (tick % 20 === 0) {
				const duration = effect.state.duration;
				const speed = 1.25;
				effect.ring({
					texture: 'EFFECT\\RING_YELLOW.TGA',
					duration,
					renderFlag: 1 | 0x200,
					radius: [2, speed, f(-f(speed / duration) * 0.5)],
					arc: 22.5,
					width: 10,
					latitude: 90,
					alpha: 200,
					fadeOutCnt: duration - toInt(duration / 2)
				});
			}
			if ((tick & 1) === 0) {
				const band = toInt(random(200) / 100);
				const radius = f(f(band * f(0.7)) + 1);
				const heading = random(360);
				const rise = f((60 - random(240)) / 100);
				effect.orbiter({
					sprite: SPARKLE,
					duration: 40,
					radius: [radius, 0, 0],
					heading: [heading, f(f(band * 3) + 3), 0],
					rise: [rise, f(-f(rise / 40) * 0.5)],
					from: [0, radius],
					size: f(0.2),
					fadeOutCnt: 40 - toInt(40 / 3)
				});
			}
		}
	],
	// a warp zone, over and over every 145 ticks: a faint blue disc, rings closing in every 28 ticks up to 112, and
	// every 10 ticks a sparkle circling slowly up
	[
		EF.EF_WARPZONE,
		(effect, tick) => {
			if (tick === 145) {
				effect.state.stateCnt = tick = 0;
			}
			if (tick === 0) {
				effect.ring({
					texture: 'effect\\alpha_down.tga',
					duration: 158,
					filled: true,
					radius: [15, 0, 0],
					lift: vec3(0, -1, 0),
					latitude: 90,
					alpha: 0,
					maxAlpha: 128,
					alphaSpeed: f(128 / 10),
					fadeOutCnt: 158 - 10
				});
			}
			if (tick % 28 === 0 && tick < 117) {
				effect.ring({
					texture: 'effect\\ring_blue.tga',
					duration: 80,
					width: 4,
					latitude: 90,
					lift: vec3(0, -1, 0),
					radius: [14, f(-0.15), 0],
					alpha: 5,
					maxAlpha: 200,
					alphaSpeed: 10,
					fadeOutCnt: 80 - toInt(80 / 5)
				});
			}
			if (tick % 10 === 0) {
				const radius = f(f(toInt(random(200) / 100) * 0.75) + 5);
				const heading = random(360);
				rt.rand();
				const rise = f(-0.2);
				effect.orbiter({
					sprite: SPARKLE,
					duration: 130,
					radius: [radius, f(0.0005), 0],
					heading: [heading, 2, 0],
					rise: [rise, f(-f(rise / 130) / 1.5)],
					from: [0, radius],
					size: f(toInt(random(10) / 10) + f(0.7)),
					fadeOutCnt: 130 - toInt(130 / 3)
				});
			}
		}
	],
	// the other warp zones (AlphaDownRipples)
	...[
		[EF.EF_WARPZONE2, 'effect\\ring_blue.tga', 0],
		[EF.EF_WARPZONE3, 'effect\\ring_red.tga', 1]
	].map(([id, texture, kind]) => [
		id,
		(effect, tick) => {
			if (tick === 99999998) {
				effect.state.stateCnt = tick = 0;
			}
			if (tick === 1 || tick === 2) {
				effect.follow();
				// the client's tint is the rings' size: 11 then 4 (blue), 18 (red)
				const tint = kind === 1 ? 18 : tick === 1 ? 11 : 4;
				effect.rings().inward(tint, texture, tick === 1 ? 0 : 1, tick === 1 ? 0 : f(0.2));
			}
			if (tick === 0) {
				effect.ring({
					texture: 'effect\\alpha_down.tga',
					duration: 99999999,
					filled: true,
					radius: [15, 0, 0],
					lift: vec3(0, f(-1.5), 0),
					latitude: 90,
					alpha: 0,
					maxAlpha: 128,
					alphaSpeed: f(128 / 10),
					fadeOutCnt: 99999999 - 10
				});
			}
			if (tick % 10 === 0) {
				const radius = f(f(toInt(random(200) / 100) * 0.75) + f(4.5));
				const heading = random(360);
				const turn = random(2) === 0 ? f(2.5 - f(random(11) * f(0.1))) : f(f(random(11) * f(0.1)) - 2.5);
				const rise = f(-0.3);
				effect.orbiter({
					sprite: SPARKLE,
					duration: 70,
					radius: [radius, f(0.0005), 0],
					heading: [heading, turn, 0],
					rise: [rise, f(-f(rise / 70) / 1.5)],
					from: [0, radius],
					size: f(toInt(random(10) / 10) + f(0.7)),
					fadeOutCnt: 70 - toInt(70 / 3)
				});
			}
		}
	]),
	// Exit: a pillar, and a sparkle rising round the character every 9 ticks (none with the lighter effects)
	[
		EF.EF_EXIT,
		(effect, tick) => {
			effect.follow();
			if (tick === 0) {
				effect.state.duration = 100;
				pillar(effect, [[f(4.5), 35, 90]]);
				sound(effect, '_heal_effect.wav');
			}
			if (rt.g_serviceOptions.Get(229) != 0) {
				return;
			}
			if (tick % 9 === 0) {
				rising(effect, SPARKLE, 50);
			}
		}
	],
	// SP recovery: a turning pale blue pillar of three bands, and a sparkle rising every other tick
	[
		EF.EF_HEALSP,
		(effect, tick) => {
			effect.follow();
			if (tick === 0) {
				effect.state.duration = 100;
				const blue = [0x20, 0xb0, 0xe8];
				pillar(
					effect,
					[
						[f(2.5), 15, 16],
						[f(3.5), 25, 32],
						[f(4.5), 35, 64]
					],
					blue
				);
				sound(effect, '_heal_effect.wav');
			}
			if ((tick & 1) === 0) {
				rising(effect, SPARKLE2, 30);
			}
		}
	],
	// a sphere: every 10 ticks a sparkle spiralling out and up from below the character, back in after 95 ticks
	[
		EF.EF_SPHERE,
		(effect, tick) => {
			effect.follow();
			if (tick % 10 !== 0) {
				return;
			}
			effect.state.duration = 500 - tick;
			const radius = f(0.1);
			effect.orbiter({
				sprite: SPARKLE,
				duration: 300,
				radius: [radius, f(0.15), 0],
				rise: [f(0.15), 0],
				heading: [2, 8, f(-0.01)],
				from: [-30, radius],
				size: f(1.2),
				change: { at: 95, radius: [f(-0.15), 0] }
			});
		}
	],
	// the cone: at once and at 130 ticks a sparkle spiralling out and up from below the effect
	[
		EF.EF_CONE,
		(effect, tick) => {
			if (tick % 130 !== 0) {
				return;
			}
			const radius = f(0.1);
			effect.orbiter({
				sprite: SPARKLE,
				duration: 300,
				radius: [radius, f(0.2), 0],
				rise: [f(0.1), f(0.005)],
				heading: [2, 15, f(-0.01)],
				from: [-30, radius],
				size: f(1.2)
			});
			effect.state.duration = 200;
		}
	],
	// Remove Trap: twelve sparkles flung up, twice
	[
		EF.EF_REMOVETRAP,
		(effect, tick) => {
			if (tick === 0) {
				sound(effect, 'effect\\hunter_removetrap.wav');
			}
			if (tick !== 0 && tick !== 7) {
				return;
			}
			for (let count = 0; count < 12; count++) {
				rt.rand();
				const falling = f(f(random(10) / 1000) + f(0.08));
				effect.orbiter({
					sprite: SPARKLE,
					duration: 50,
					radius: [0, f(0.2), 0],
					rise: [-2, falling],
					heading: [random(360), 0, 0],
					size: f(0.8),
					fadeOutCnt: 35
				});
			}
		}
	]
]);

export class OrbitParticleEffect extends Effect {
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
		SCRIPTS.get(this.state.type)(this, this.state.stateCnt);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** where its character is */
	follow() {
		const from = this.state.parent.render.position;
		const at = this.render.position;
		[at.x, at.y, at.z] = [from.x, from.y, from.z];
	}

	/**
	 * @param {object} options as Band's set
	 * @return {Band}
	 */
	band(options) {
		const band = this.LaunchEffectPrim(PP.PP_3DCYLINDER, vec3(0, 0, 0), Band);
		this.state.currentPrimitive = band;
		band.set(options);
		return band;
	}

	/**
	 * @param {object} options as Ripple's set
	 * @return {Ripple}
	 */
	ring(options) {
		const ring = this.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
		this.state.currentPrimitive = ring;
		ring.set(options);
		return ring;
	}

	/** the warp zones' closing rings (CastRings' inward) */
	rings() {
		const rings = this.LaunchEffectPrim(PP.PP_3DCASTING_4, vec3(0, 0, 0), CastRings);
		this.state.currentPrimitive = rings;
		rings.state.renderFlag = 1 | 4;
		rings.state.duration = this.state.duration;
		return rings;
	}

	/**
	 * @param {object} options as Orbiter's set
	 * @return {Orbiter}
	 */
	orbiter(options) {
		const particle = this.LaunchEffectPrim(PP.PP_3DPARTICLEORBIT, vec3(0, 0, 0), Orbiter);
		this.state.currentPrimitive = particle;
		particle.set(options);
		return particle;
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, OrbitParticleEffect);
}
