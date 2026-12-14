/**
 * Renderer/Effects/Rag/Blast.js
 *
 * The bursting spheres (the client's PP_3DSPHERE primitive, moved in CEffectPrim's Process and drawn by
 * RenderSphere) with their flat rings (Ripple's), and the effects made of them: Magnum Break's blast
 * (EF_MAGNUMBREAK), Water Ball's burst (EF_WATERBALL3) and the barrier (EF_BARRIER), 3 ids (CRagEffect's MagnumBreak
 * and WaterBallBurst, and its own EF_BARRIER case), and Cart Revolution's (cartBlast, for StrEffect.js'
 * EF_CARTREVOLUTION).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/BlastDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A sphere is 100 triangles, ten slices of 36 degrees round by five from the bottom up, of one texture wrapped once
 * round it, unblended (its triangles keep the blends they were made with, none), its radius growing by its speed,
 * slowing, its slices turning by its own speed; it fades in by its speed and out from its fade-out tick, as Ripple's
 * rings do.
 *
 * What is drawn, at the effect's first tick, with its sound:
 * - Magnum Break: a flat ring of effect\ring_yellow.tga 12 wide spreading from the character at 1.75 a tick, slowing
 *   by half over the effect's life (fading in over 15 ticks, out over its last 15); the blast, a sphere of
 *   effect\대폭발.tga growing at 1.15 a tick, slowing so, turning 3 degrees a tick; and a second ring that lasts 30
 *   ticks;
 * - Water Ball's burst: the same of effect\ring_blue.tga and effect\ice.tga, lasting 30 ticks (the second ring 20),
 *   fading out over their last 20 (10), where the effect was started;
 * - Cart Revolution's (twice, cartBlast): Magnum Break's sound, ring (5 wide, fading in by 12 a tick) and blast
 *   (growing at 1.35 a tick, fading in by 34 a tick), lasting 20 ticks, fading over their last 15, where the effect
 *   was put;
 * - the barrier: no sound; a still sphere of effect\대폭발.tga, of radius 13.5, its middle 10 above the effect, faint
 *   (100), turned 2 degrees, for 250 ticks (fading to end with the effect).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Fading, transform } from './StatusChange.js';
import { Ripple } from './Ripple.js';

const f = Math.fround;

/** how many degrees a slice spans (the client's arcAngle) */
const ARC = 36;

/** a sphere */
export class Sphere extends Fading {
	constructor() {
		super();
		/** its radius, and how it changes: [radius, speed, accel] */
		this.radius = [0, 0, 0];
		this.longitude = 0;
		this.longSpeed = 0;
		/** where its middle is from its master */
		this.lift = vec3(0, 0, 0);
	}

	/**
	 * @param {object} options the sphere's texture name, duration, and any of its fields to set
	 */
	set({ texture, duration, ...fields }) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.state.duration = duration;
		Object.assign(this, fields);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const from = master.render.position;
		const at = this.render.position;
		const lift = this.lift;
		[at.x, at.y, at.z] = [f(from.x + lift.x), f(from.y + lift.y), f(from.z + lift.z)];
		const radius = this.radius;
		radius[1] = f(radius[2] + radius[1]);
		radius[0] = f(radius[1] + radius[0]);
		this.longitude = f(this.longSpeed + this.longitude);
		this.fade();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const at = this.render.position;
		const radius = this.radius[0];
		const across = f(1 / f(360 / ARC));
		const up = f(1 / f(180 / ARC));
		const turn = new Matrix();
		const point = (latitude, longitude) => {
			turn.MakeXRotation(rt.GetRadian(toInt(latitude)));
			turn.AppendYRotation(rt.GetRadian(toInt(longitude)));
			const spot = transform(vec3(0, 0, radius), turn.values);
			return vec3(f(spot.x + at.x), f(spot.y + at.y), f(spot.z + at.z));
		};
		const vertex = (spot, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(spot, view, result);
			result.diffuse = this.argb;
			result.u = u;
			result.v = v;
			return result;
		};
		let v = 0;
		for (let latitude = -90; latitude <= 90 - ARC; latitude = f(latitude + ARC)) {
			let u = 0;
			for (let longitude = 0; longitude <= 360 - ARC; longitude = f(longitude + ARC)) {
				const left = f(longitude + this.longitude);
				// (the client's right edge is a quarter of a degree on, lost to the whole degrees of its turns)
				const right = f(f(longitude + ARC) + this.longitude);
				const top = f(latitude + ARC);
				const one = point(latitude, left);
				const two = point(top, left);
				const three = point(latitude, right);
				const four = point(top, right);
				const [nextU, nextV] = [f(u + across), f(v + up)];
				for (const corners of [
					[vertex(one, u, v), vertex(two, u, nextV), vertex(three, nextU, v)],
					[vertex(four, nextU, nextV), vertex(three, nextU, v), vertex(two, u, nextV)]
				]) {
					const triangle = this.triangle(corners);
					if (triangle.Visible()) {
						rt.g_renderer.SubmitTriangle(triangle, 1);
					}
				}
				u = nextU;
			}
			v = f(v + up);
		}
	}
}

/** a ring spreading at 1.75 a tick, slowing by half over its life */
function spreading(texture, duration, fadeOutCnt) {
	return {
		texture,
		duration,
		renderFlag: 1 | 0x200,
		latitude: 90,
		radius: [0, f(1.75), f(-f(f(1.75) / duration) * 0.5)],
		width: 12,
		alpha: 0,
		alphaSpeed: f(254 / 15),
		fadeOutCnt
	};
}

/** a sphere growing at 1.15 a tick, slowing by half over its life, turning 3 degrees a tick */
function blast(texture, duration, fadeOutCnt) {
	return {
		texture,
		duration,
		radius: [0, f(1.15), f(-f(f(1.15) / duration) * 0.5)],
		longSpeed: 3,
		alpha: 0,
		alphaSpeed: f(254 / 15),
		fadeOutCnt
	};
}

/** per id: its sound (and whether it is heard where the effect is), and what it launches, given its duration */
const BLASTS = new Map([
	[
		EF.EF_MAGNUMBREAK,
		{
			sound: 'effect\\EF_MagnumBreak.wav',
			heardThere: true,
			launch: duration => [
				spreading('effect\\ring_yellow.tga', duration, duration - 15),
				blast('effect\\\xb4\xeb\xc6\xf8\xb9\xdf.tga', duration, duration - 15),
				spreading('effect\\ring_yellow.tga', 30, 15)
			]
		}
	],
	[
		EF.EF_WATERBALL3,
		{
			sound: 'effect\\wizard_waterball_chulung.wav',
			heardThere: false,
			launch: () => [
				spreading('effect\\ring_blue.tga', 30, 10),
				blast('effect\\ice.tga', 30, 10),
				spreading('effect\\ring_blue.tga', 20, 10)
			]
		}
	]
]);

/** the master: its sound and its rings and sphere at its first tick */
export class BlastEffect extends Effect {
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
		if (this.state.stateCnt === 0 && this.state.type === EF.EF_BARRIER) {
			const sphere = this.LaunchEffectPrim(PP.PP_3DSPHERE, vec3(0, 0, 0), Sphere);
			this.state.currentPrimitive = sphere;
			sphere.set({
				texture: 'effect\\\xb4\xeb\xc6\xf8\xb9\xdf.tga',
				duration: 250,
				radius: [f(13.5), 0, 0],
				lift: vec3(0, -10, 0),
				longitude: 2,
				alpha: 100
			});
		} else if (this.state.stateCnt === 0) {
			const kind = BLASTS.get(this.state.type);
			const at = this.render.position;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const [x, z] = kind.heardThere ? [f(at.x - player.x), f(at.z - player.z)] : [0, 0];
			rt.g_soundMgr.PlayWave(kind.sound, x, 0, z, 250, 40, 1.0, 0);
			kind.launch(this.state.duration).forEach((options, index) => {
				const Class = index === 1 ? Sphere : Ripple;
				const primitive = this.LaunchEffectPrim(
					index === 1 ? PP.PP_3DSPHERE : PP.PP_3DCIRCLE,
					vec3(0, 0, 0),
					Class
				);
				this.state.currentPrimitive = primitive;
				primitive.set(options);
			});
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/**
 * Cart Revolution's blast (the client's CartRevolution, at its 7th and 20th ticks): Magnum Break's, smaller
 * @param {RagEffect} effect
 */
export function cartBlast(effect) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave('effect\\EF_MagnumBreak.wav', f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	const duration = 20;
	const ring = effect.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
	effect.state.currentPrimitive = ring;
	// (fading in to the client's 180 and 240 over 15 and 7 ticks, both start fading out at their 5th, well short)
	ring.set({ ...spreading('effect\\ring_yellow.tga', duration, 5), width: 5, alphaSpeed: 12 });
	const sphere = effect.LaunchEffectPrim(PP.PP_3DSPHERE, vec3(0, 0, 0), Sphere);
	effect.state.currentPrimitive = sphere;
	sphere.set({
		...blast('effect\\\xb4\xeb\xc6\xf8\xb9\xdf.tga', duration, 5),
		radius: [0, f(1.35), f(-f(f(1.35) / duration) * 0.5)],
		alphaSpeed: f(240 / 7)
	});
}

export const BLAST_IDS = [...BLASTS.keys(), EF.EF_BARRIER];

for (const id of BLAST_IDS) {
	registerRagEffect(id, BlastEffect);
}
