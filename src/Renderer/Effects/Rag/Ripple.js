/**
 * Renderer/Effects/Rag/Ripple.js
 *
 * The client's flat ring (its PP_3DCIRCLE primitive, moved by Prim3DCircle and drawn by RenderRecordRings), and the
 * effects made of it: the warp portal (EF_PORTAL), Bowling Bash (EF_BOWLINGBASH) and the portal being readied
 * (EF_READYPORTAL), 3 ids (CRagEffect's Portal and BowlingBash, and its own EF_READYPORTAL case).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/RippleDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A ring is a circle of pieces (one every 36 degrees), from its radius in to its width less; while its radius is
 * less than its width it is a disc. It lies turned about x by its latitude; its radius grows by its speed, and that
 * by its own amount, a tick (both may be set anew at a tick of its own). Each piece is a quarter of its texture
 * across, the texture going round once every four pieces. It fades in at its speed up to its most, and from its
 * fade-out tick out by its end; one that would outlast its effect fades to end with it.
 *
 * What is drawn for the portal: two bands of effect\ring_blue.tga about the spot, 3.5 and 4 across and 40 and 50
 * high, turning 4 and 5 degrees a tick, fading in over 6 ticks to 128 and out over the last 6; and every 14 ticks a
 * ring of it on the ground, growing from nothing by 1 a tick and slowing to half that over its 30 ticks, 8 wide,
 * fading over its last 15. The readied portal: only the ring, every 14 ticks, each with its sound. For Bowling Bash: a cone of effect\ring_blue.tga thrown the way the character faces,
 * 8 across at its mouth and 3 at its point, 3.5 long, widening by 0.5 a tick less 0.03 more each tick, from 240
 * bright, fading over the last half of its 20 ticks; 5 ticks on, another, 20 degrees round, 7 fainter, for 15. And at
 * once a faint ring of effect\ring_yellow.tga round the character, 8 out and 5 wide, growing by 0.7 a tick slowing to
 * nothing over 30 ticks, from its 20th growing 0.08 a tick; 45 bright, fading over its last 15 of 50.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and matrices.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Fading, transform } from './StatusChange.js';
import { Band } from './Cylinder.js';

const f = Math.fround;

/** a flat ring */
export class Ripple extends Fading {
	constructor() {
		super();
		/** its radius, and how it changes: [radius, speed, accel] */
		this.radius = [0, 0, 0];
		/** how wide it is (the client's innerSize; its size is the lesser of this and its radius) */
		this.width = 0;
		this.size = 1;
		/** a disc, however wide its radius (the client's pattern 1) */
		this.filled = false;
		/** where it is from the master */
		this.lift = vec3(0, 0, 0);
		this.latitude = 0;
		/** how many degrees a piece spans */
		this.arc = 36;
		/** at a tick, a new speed and accel for its radius: { at, speed, accel } */
		this.change = null;
		this.turn = new Matrix();
		/** what it draws from, kept at its last tick (the client's segment record) */
		this.record = { at: vec3(0, 0, 0), radius: 0, argb: 0 };
		this.triangles = [];
	}

	/**
	 * @param {object} options the ring's texture name, duration, and any of its fields to set
	 */
	set({ texture, duration, renderFlag = 1, ...fields }) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.state.duration = duration;
		this.state.renderFlag = renderFlag;
		Object.assign(this, fields);
		this.turn.MakeXRotation(rt.GetRadian(toInt(this.latitude)));
		this.turn.AppendYRotation(rt.GetRadian(0));
		const pieces = Math.floor(f(360 - this.arc) / this.arc) + 1;
		this.triangles = Array.from({ length: pieces * 2 }, () => makeStruct('RenderTriangle'));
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
		const radius = this.radius;
		const change = this.change;
		if (change && change.at === this.state.stateCnt) {
			radius[1] = change.speed;
			radius[2] = change.accel;
		}
		radius[1] = f(radius[1] + radius[2]);
		radius[0] = f(radius[0] + radius[1]);
		const at = this.render.position;
		at.x = f(from.x + this.lift.x);
		at.y = f(from.y + this.lift.y);
		at.z = f(from.z + this.lift.z);
		this.size = this.filled || radius[0] < this.width ? radius[0] : this.width;
		this.fade();
		this.record = { at: vec3(at.x, at.y, at.z), radius: radius[0], argb: this.argb };
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const { at, radius, argb } = this.record;
		const inner = f(radius - this.size);
		const point = (size, degrees) => {
			const local = vec3(
				f(size * rt.g_angleTables[1508 + degrees]),
				f(size * rt.g_angleTables[786 + degrees]),
				0
			);
			const turned = transform(local, this.turn.values);
			return vec3(f(turned.x + at.x), f(turned.y + at.y), f(turned.z + at.z));
		};
		const vertex = (spot, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(spot, view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		let count = 0;
		let u = 0;
		const last = f(360 - this.arc);
		for (let angle = 0; angle <= last; angle = f(angle + this.arc)) {
			const across = f(u + 0.25);
			const [from, to] = [toInt(angle), toInt(f(angle + this.arc))];
			const edges = [point(inner, from), point(inner, to), point(radius, from), point(radius, to)];
			for (const corners of [
				[vertex(edges[0], u, 1), vertex(edges[1], across, 1), vertex(edges[2], u, 0)],
				[vertex(edges[3], across, 0), vertex(edges[2], u, 0), vertex(edges[1], across, 1)]
			]) {
				const triangle = this.triangles[count];
				triangle.vertices = corners;
				triangle.texture = this.texture;
				if (triangle.Visible()) {
					rt.g_renderer.SubmitTriangle(triangle, this.state.renderFlag);
					count += 1;
				}
			}
			u = across >= 1 ? 0 : across;
		}
	}
}

/** per id, what the effect does at a tick */
const SCRIPTS = new Map([
	// the warp portal: two bands turning, and a ring on the ground every 14 ticks
	[
		EF.EF_PORTAL,
		(effect, tick) => {
			if (tick === 0) {
				for (const [width, turn, height] of [
					[f(3.5), 4, 40],
					[4, 5, 50]
				]) {
					effect.band({
						texture: 'effect\\ring_blue.tga',
						duration: effect.state.duration,
						longitude: [0, turn],
						outer: [width, 0, 0],
						inner: [width, 0, 0],
						height: [height, 0, 0],
						alpha: 0,
						maxAlpha: 128,
						alphaSpeed: f(128 / 6),
						fadeOutCnt: effect.state.duration - 6
					});
				}
			}
			if (tick % 14 === 0) {
				portalRing(effect);
			}
		}
	],
	// the portal being readied: the ring every 14 ticks, with its sound
	[
		EF.EF_READYPORTAL,
		(effect, tick) => {
			if (tick % 14 === 0) {
				const at = effect.render.position;
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				const [x, z] = [f(at.x - player.x), f(at.z - player.z)];
				rt.g_soundMgr.PlayWave('effect\\EF_ReadyPortal.wav', x, 0, z, 250, 40, 1.0, 0);
				portalRing(effect);
			}
		}
	]
]);

/**
 * the portal's ring on the ground: growing from nothing by 1 a tick, slowing to half that over its 30 ticks
 * @param {RippleEffect} effect
 */
function portalRing(effect) {
	effect.ripple({
		texture: 'effect\\ring_blue.tga',
		duration: 30,
		lift: vec3(0, -1, 0),
		width: 8,
		latitude: 90,
		radius: [0, 1, f(-f(1 / 30) * 0.5)],
		fadeOutCnt: 30 - 15
	});
}

/** Bowling Bash: two cones thrown the way the character faces, and a ring on the ground */
function bowlingBash(effect, tick) {
	if (tick !== 0 && tick !== 5) {
		return;
	}
	const facing = toInt(f(180 - effect.state.parent.render.angle));
	const duration = 20 - tick;
	effect.band({
		texture: 'effect\\ring_blue.tga',
		duration,
		longitude: [(facing < 0 ? facing + 360 : facing) + tick * 20, 0],
		outer: [8, 0.5, f(-0.03)],
		inner: [3, 0.5, f(-0.03)],
		height: [f(3.5), 0, 0],
		alpha: 240 - 7 * tick,
		fadeOutCnt: duration - toInt(duration / 2)
	});
	if (tick === 0) {
		effect.ripple({
			texture: 'effect\\ring_yellow.tga',
			duration: 50,
			renderFlag: 1 | 0x200,
			latitude: 90,
			radius: [8, f(0.7), -f(f(0.7) / 30)],
			width: 5,
			change: { at: 20, speed: f(0.08), accel: 0 },
			alpha: 45,
			fadeOutCnt: 35
		});
	}
}

SCRIPTS.set(EF.EF_BOWLINGBASH, bowlingBash);

export class RippleEffect extends Effect {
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
	ripple(options) {
		const ring = this.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
		this.state.currentPrimitive = ring;
		ring.set(options);
		return ring;
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, RippleEffect);
}
