/**
 * Renderer/Effects/Rag/Cylinder.js
 *
 * The client's band of light about a point (its PP_3DCYLINDER primitive, moved by Prim3DCylinder and drawn by
 * RenderArcBand), and the effects made of it: the pillar of a potion drunk (EF_POTIONPILLAR), arriving (EF_ENTRY), Sonic
 * Blow's hit (EF_SONICBLOWHIT), the Fire Pillar's rings (EF_FIREPILLARON; EF_FIREPILLARON2 white, with white walls,
 * TetraVortex's), Resurrection's rings (EF_REVIVE) and the teleport's (EF_TELEPORTATION), 7 ids (CRagEffect's
 * PotionPillar, RingStack and TexturedSpreadFlat, and their cases).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/CylinderDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A band is a ring of pieces (one every 36 degrees, unless set otherwise), its top edge a circle of its inner size
 * and its bottom one of its outer size, its height below; each piece a quarter of its texture across, the texture
 * going round once every four pieces. It may move up its own axis, and turn (about x by its latitude, then about y
 * by its longitude); its sizes, height and speeds each change by their own amounts a tick. It fades in at its speed
 * up to its most, and from its fade-out tick out by its end; one that would outlast its effect fades to end with it.
 *
 * What is drawn for the potion: at every tick of the effect, a band of effect\\alpha_down.tga about the character,
 * 4.5 across and 10 high, growing 1 a tick taller and that 0.01 more each tick, brightening to 90 over 20 ticks and
 * fading over its last 10 of 50. The Fire Pillar's: three bands of effect\\magic_red.tga (or ring_white.tga) one in
 * another, 4 to 6 across and 27.5, 15.5 and 7.5 high, turning 3 degrees a tick, at 240 for as long as it lasts; the
 * white one's walls are three scatters of TetraVortex's, white and faint, 6 to 9 out, rising from their 100th tick.
 * Resurrection's: every 25 ticks a yellow band (effect\\ring_yellow.tga) 7.5 high, turning 1.5 degrees a tick and
 * that 0.03 faster each tick, at 240: the first 11 across at the bottom and 7.5 at the top for as long as the effect,
 * fading over its last tenth; the others 10.5 and 7.5, narrowing 0.12 a tick (less 0.003 each tick), for 60 ticks,
 * fading over the last 30. The teleport's: its sound and a blue band (effect\\ring_blue.tga) 4 across, growing 5
 * a tick taller and that 0.25 more each tick (to 100), turning 2 degrees a tick, fading and narrowing to nothing over
 * its 60 ticks.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and matrices.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Fading, transform } from './StatusChange.js';
import { Walls } from './TetraVortex.js';

const f = Math.fround;

/** a band of light */
export class Band extends Fading {
	constructor() {
		super();
		/** its sizes, and how they change: [size, speed, accel] */
		this.inner = [0, 0, 0];
		this.outer = [0, 0, 0];
		this.height = [0, 0, 0];
		this.maxHeight = 100;
		/** its speed up its axis [speed, accel], and how far it has gone */
		this.rise = [0, 0];
		this.moved = vec3(0, 0, 0);
		/** where it is from the master */
		this.lift = vec3(0, 0, 0);
		/** its turns: about y [angle, speed, accel], and about x */
		this.longitude = [0, 0];
		this.latitude = 0;
		/** how many degrees a piece spans */
		this.arc = 36;
		/** whether its outer size shrinks away as it fades out */
		this.shrinks = false;
		this.turn = new Matrix();
		this.triangles = [];
	}

	/**
	 * @param {object} options the band's texture name, duration, and any of its fields to set
	 */
	set({ texture, duration, ...fields }) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.state.duration = duration;
		Object.assign(this, fields);
		this.turn.MakeXRotation(rt.GetRadian(toInt(this.latitude)));
		this.turn.AppendYRotation(rt.GetRadian(toInt(this.longitude[0])));
		const pieces = Math.ceil(360 / this.arc) + 1;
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
		const origin = vec3(f(from.x + this.lift.x), f(from.y + this.lift.y), f(from.z + this.lift.z));
		const grow = band => {
			band[1] = f(band[1] + band[2]);
		};
		this.rise[0] = f(this.rise[0] + this.rise[1]);
		grow(this.height);
		grow(this.outer);
		grow(this.inner);
		// (the client also turns about x, by amounts none of these sets)
		this.longitude[1] = f(this.longitude[1] + (this.longitude[2] || 0));
		this.longitude[0] = f(this.longitude[0] + this.longitude[1]);
		this.turn.MakeXRotation(rt.GetRadian(toInt(this.latitude)));
		this.turn.AppendYRotation(rt.GetRadian(toInt(this.longitude[0])));
		const step = transform(vec3(0, -this.rise[0], 0), this.turn.values);
		this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
		const at = this.render.position;
		at.x = f(origin.x + this.moved.x);
		at.y = f(origin.y + this.moved.y);
		at.z = f(origin.z + this.moved.z);
		// (the client turns it on twice a tick, the second after it is placed)
		this.longitude[0] = f(this.longitude[0] + this.longitude[1]);
		for (const band of [this.outer, this.inner, this.height]) {
			band[0] = f(band[0] + band[1]);
		}
		this.height[0] = Math.min(this.height[0], this.maxHeight);
		if (this.shrinks && this.state.stateCnt === this.fadeOutCnt) {
			this.outer[1] = -f(this.outer[0] / (this.state.duration - this.state.stateCnt + 1));
		}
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
		const [inner, outer, height] = [this.inner[0], this.outer[0], this.height[0]];
		const point = local => {
			const turned = transform(local, this.turn.values);
			return vec3(f(turned.x + at.x), f(turned.y + at.y), f(turned.z + at.z));
		};
		const vertex = (spot, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(spot, view, result);
			result.diffuse = this.argb;
			result.u = u;
			result.v = v;
			return result;
		};
		let count = 0;
		let u = 0;
		const last = f(360 - this.arc);
		for (let angle = 0; angle <= last; angle = f(angle + this.arc)) {
			const next = toInt(f(angle + this.arc));
			const from = toInt(angle);
			const edge = (size, degrees, y) =>
				point(vec3(f(size * rt.g_angleTables[1508 + degrees]), y, f(size * rt.g_angleTables[786 + degrees])));
			const top = [edge(inner, from, 0), edge(inner, next, 0)];
			const bottom = [edge(outer, from, -height), edge(outer, next, -height)];
			const across = f(u + 0.25);
			for (const corners of [
				[vertex(top[0], u, 1), vertex(bottom[0], u, 0), vertex(top[1], across, 1)],
				[vertex(top[1], across, 1), vertex(bottom[0], u, 0), vertex(bottom[1], across, 0)]
			]) {
				const triangle = this.triangles[count];
				triangle.vertices = corners;
				triangle.texture = this.texture;
				if (triangle.Visible()) {
					rt.g_renderer.SubmitTriangle(triangle, 1);
					count += 1;
				}
			}
			u = across >= 1 ? 0 : across;
		}
	}
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the way a character faces, as a band's longitude */
function facing(actor) {
	// (the client keeps it from 0 to 360; the turn is the same)
	return toInt(f(180 - actor.render.angle));
}

/** per id, what the effect does at a tick: the bands it launches and its sounds */
/** the Fire Pillar's rings (RingStack): three bands one in another, turning */
function ringStack(effect, texture) {
	for (let index = 0; index < 3; index++) {
		effect.band({
			texture,
			duration: effect.state.duration,
			longitude: [0, -3],
			outer: [index + 4, 0, 0],
			inner: [f(index + 2.5), 0, 0],
			height: [f((6 - 2 * index) * (4 - index) + 1 + 2.5), 0, 0],
			alpha: 240
		});
	}
}

const SCRIPTS = new Map([
	// the Fire Pillar's rings
	[
		EF.EF_FIREPILLARON,
		(effect, tick) => {
			if (tick === 0) {
				ringStack(effect, 'effect\\magic_red.tga');
			}
		}
	],
	// and white, with three scatters of white walls where the character is
	[
		EF.EF_FIREPILLARON2,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			ringStack(effect, 'effect\\ring_white.tga');
			for (let index = 0; index < 3; index++) {
				const at = effect.render.position;
				const from = effect.state.parent.render.position;
				at.x = from.x;
				at.y = from.y;
				at.z = from.z;
				const walls = effect.LaunchEffectPrim(PP.PP_HEIGHT_RAMP, vec3(0, 0, 0), Walls);
				effect.state.currentPrimitive = walls;
				walls.state.renderFlag = 1 | 4;
				walls.state.duration = effect.state.duration;
				walls.spreadFlat('effect\\ring_white.tga', 11);
			}
		}
	],
	// Resurrection: every 25 ticks a yellow band, the first one wider and lasting as long as the effect
	[
		EF.EF_REVIVE,
		(effect, tick) => {
			if (tick % 25 !== 0) {
				return;
			}
			const first = tick === 0;
			const duration = first ? effect.state.duration : 60;
			effect.band({
				texture: 'effect\\ring_yellow.tga',
				duration,
				longitude: [0, f(1.5), f(0.03)],
				outer: first ? [11, 0, 0] : [f(10.5), f(-0.12), f(0.003)],
				inner: first ? [f(7.5), 0, 0] : [f(7.5), f(-0.12), f(0.003)],
				height: [f(7.5), 0, 0],
				alpha: 240,
				fadeOutCnt: duration - toInt(duration / (first ? 10 : 2))
			});
		}
	],
	// the teleport: a blue band growing taller, narrowing away
	[
		EF.EF_TELEPORTATION,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			effect.sound('effect\\EF_Teleportation.wav');
			effect.band({
				texture: 'effect\\ring_blue.tga',
				duration: 60,
				shrinks: true,
				longitude: [0, 2],
				outer: [4, 0, 0],
				inner: [4, 0, 0],
				height: [0, 5, f(0.25)],
				fadeOutCnt: 0
			});
		}
	],
	// a potion's pillar, at every tick
	[EF.EF_POTIONPILLAR, effect => effect.pillar(1, 50)],
	// arriving: a ring turning one way, widening and sinking, inside a pillar turning the other, growing then shrinking
	[
		EF.EF_ENTRY,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			effect.band({
				texture: 'effect\\ring_blue.tga',
				duration: 55,
				rise: [0, f(-0.00007)],
				longitude: [0, -10],
				outer: [6, f(0.08), 0],
				inner: [5, 0, 0],
				height: [f(6.5), f(-0.1), 0],
				alpha: 5,
				maxAlpha: 245,
				alphaSpeed: 10,
				fadeOutCnt: 55 - 11
			});
			const slowing = -f(2.5 / 55);
			effect.band({
				texture: 'effect\\ring_blue.tga',
				duration: 55,
				arc: 45,
				longitude: [0, 10],
				outer: [f(4.5), 0, 0],
				inner: [f(4.5), 0, 0],
				height: [0, 2.5, f(slowing + slowing)],
				alpha: 160,
				fadeOutCnt: 55 - 18
			});
		}
	],
	// Sonic Blow's hit: a red cone thrown the way the character faces, from somewhere about its middle
	[
		EF.EF_SONICBLOWHIT,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			effect.sound('effect\\assasin_sonicblow.wav');
			const across = random(10);
			const up = random(20);
			rt.rand();
			const band = effect.band({
				texture: 'effect\\magic_red.tga',
				duration: 12,
				longitude: [facing(effect.state.parent), 0],
				latitude: -90,
				lift: vec3(toInt((across + 1) / 4), toInt((up + 1) / 2) - 11, 0),
				rise: [f(0.4), f(-f(f(0.4) / 12) * 0.5)],
				outer: [7, 0, 0],
				inner: [4, 0, 0],
				height: [f(3.5), 0, 0],
				fadeOutCnt: 12 - 6
			});
			band.moved = transform(vec3(0, -2, 0), band.turn.values);
		}
	]
]);

/** the master: the bands of its id, at its ticks */
/**
 * the client's PotionPillar: a faint pillar round its effect's spot, fading in and growing (fast at first)
 *
 * @param {RagEffect} effect
 * @param {number} growth how much taller it grows at first, a tick
 * @param {number} duration
 * @return {Band}
 */
export function raisePillar(effect, growth, duration) {
	const band = effect.LaunchEffectPrim(PP.PP_3DCYLINDER, vec3(0, 0, 0), Band);
	effect.state.currentPrimitive = band;
	band.set({
		texture: 'effect\\alpha_down.tga',
		duration,
		inner: [f(4.5), 0, 0],
		outer: [f(4.5), 0, 0],
		height: [10, growth, f(0.01)],
		alpha: 0,
		maxAlpha: 90,
		alphaSpeed: f(90 / 20),
		fadeOutCnt: duration - 10
	});
	return band;
}

export class CylinderEffect extends Effect {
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
	 * the client's PotionPillar
	 *
	 * @param {number} growth how much taller it grows at first, a tick
	 * @param {number} duration
	 * @return {Band}
	 */
	pillar(growth, duration) {
		return raisePillar(this, growth, duration);
	}

	/** @param {string} name a wave, played where the effect is */
	sound(name) {
		const at = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, CylinderEffect);
}
