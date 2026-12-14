/**
 * Renderer/Effects/Rag/CrossStreak.js
 *
 * Streaks of two thin planes crossed (the client's PP_3DCROSSTEXTURE primitive, moved by MoveEffectPrimitive and
 * drawn by RenderCrossTexture), and the effects made of them: EF_ENHANCE, Blitz Beat (EF_BLITZBEAT), Fire Arrow
 * (EF_FIREARROW) and Cold Bolt (EF_ICEARROW), 4 ids (CRagEffect's Enhance, BlitzBeat, FireArrow and IceArrow; Fire
 * Arrow's sparks are DriftParticle's).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/CrossStreakDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A streak (StatusChange's StatusStreak) is two planes so wide and so thick, crossed along its heading, at a place of
 * its own from its master and moving on along its heading by its speed a tick (on ticks only: the client's slot 0
 * is not set to move it every frame). Its speed and width each change by their own amounts a tick, and at a tick of
 * its own its speed and acceleration may be set anew. Its pictures may change every so many ticks, round and round;
 * its master may follow it; and it may land, stopping where it meets the ground with 25 ticks left, and telling its
 * master so.
 *
 * What is drawn for EF_ENHANCE: a flat yellow ring (Ripple, a piece every 22.5 degrees) at the effect, which
 * having no radius shows nothing; a pillar (Cylinder's Band, effect\alpha_down.tga, 6 across) growing up by 2 a tick,
 * slowing, to no more than 50, at alpha 128, fading over the last third of the effect; and every 5 ticks (15 with
 * the lighter effects) a streak 7 long 2 to 6 out from the effect, shooting up at 2 a tick for 50 ticks.
 *
 * What is drawn for Blitz Beat: its two sounds, at ticks 5 and 30; at once ten streaks (ac_center2.tga, 2 to 5.9
 * long) 15 ahead of the character, 3.5 to a random side of it and 7 up, rushing back at 1.2 a tick, ever faster,
 * until at tick 10 they slow to 0.3 a tick; they fade in at once and out over their last 2 of 20 ticks. After its
 * 35th tick, every third tick, for each of its hits (the client counts them across every Blitz Beat, counting
 * afresh as one begins) a small green ring (Cylinder's Band, magic_green.tga, 1.5 across and 3.5 tall) lying on its
 * side ahead of the character, up to 2 to its side and 2 to 12 up, moving off along its axis at 0.4 a tick and
 * slowing, fading over the last half of its 12 ticks. The effect follows its character.
 *
 * What is drawn for Fire Arrow: at tick 12 one of its three sounds; from then, every 10 ticks, an arrow for each of
 * its hits (불화살1 to 6, a new picture each tick, 14 long), 25 to 34 to the character's side, 15 to 24 behind and 60
 * up, falling at 2.75 a tick at a point near it until it lands; the effect follows the last arrow. Every 4 ticks a
 * spark (이펙트\particle4, 0.2 to 0.49 across, shrinking away) flies off from the arrow at 0.6 to 1.49 a tick, slowing,
 * within 20 degrees of its heading, for 6 to 29 ticks. Where an arrow lands a yellow ring spreads from the character,
 * 10 wide, fading in and out over its 30 ticks.
 *
 * What is drawn for Cold Bolt: the same, with its own sounds, a single icearrow.tga 11.5 long and 3.8 across for each
 * arrow, no sparks, and blue rings.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices; the random
 * numbers are the client's, drawn in its order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Band } from './Cylinder.js';
import { Drifter, SPARKLE6 } from './DriftParticle.js';
import { Ripple } from './Ripple.js';
import { StatusStreak, transform } from './StatusChange.js';

const f = Math.fround;

/** a streak moving on ticks only */
export class CrossStreak extends StatusStreak {
	constructor() {
		super();
		this.widthSpeed = 0;
		this.widthAccel = 0;
		/** at a tick, a new speed and acceleration: { at, speed, accel } */
		this.change = null;
		/** its pictures, a new one every so many ticks */
		this.textures = [];
		this.animSpeed = 4;
		this.frame = 0;
		/** its master's place follows it (the client's pattern 0x10) */
		this.tracks = false;
		/** on reaching the ground it stops, its last 25 ticks left, and tells its master (pattern 4) */
		this.lands = false;
	}

	/**
	 * @param {object} options the streak's texture name, duration, and any of its fields to set
	 */
	set({ texture, textures = [texture], duration, ...fields }) {
		this.textures = textures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.texture = this.textures[0];
		this.state.duration = duration;
		Object.assign(this, fields);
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
		// at a tick of its own a new speed and acceleration; its width grows by its own speed, sped by its own amount
		if (this.change && s.stateCnt === this.change.at) {
			this.speed = this.change.speed;
			this.accel = this.change.accel;
		}
		this.widthSpeed = f(this.widthSpeed + this.widthAccel);
		this.speed = f(this.speed + this.accel);
		const step = transform(vec3(0, 0, this.speed), this.turn.values);
		this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
		const from = master.render.position;
		const at = this.render.position;
		at.x = f(f(from.x + this.start.x) + this.moved.x);
		at.y = f(f(from.y + this.start.y) + this.moved.y);
		at.z = f(f(from.z + this.start.z) + this.moved.z);
		this.width = f(this.width + this.widthSpeed);
		if (this.tracks) {
			const { start, moved } = this;
			master.state.deltaPos = vec3(f(start.x + moved.x), f(start.y + moved.y), f(start.z + moved.z));
		}
		if (this.lands && at.y > rt.g_modeMgr.GetGameMode().scene.terrain.Height(at.x, at.z)) {
			this.lands = false;
			s.stateCnt = s.duration - 25;
			this.speed = 0;
			master.state.flag = 1;
		}
		this.fade();
		if (s.stateCnt % this.animSpeed === 0) {
			this.frame = (this.frame + 1) % this.textures.length;
			this.texture = this.textures[this.frame];
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** per id, what the effect does at a tick */
/** the client's own count of Blitz Beat's hits, shared by every Blitz Beat (set anew as one begins) */
let beats = 0;

/** the client's Heading: the way from one point to another, in degrees */
function heading(x, z, toX, toZ) {
	const dx = f(toX - x);
	const dz = f(toZ - z);
	// (the client's pi, a little short)
	let angle = f(f(f(Math.atan2(dx, -dz)) / 3.141592025756836) * 180);
	// (the client also takes 360 off an angle of 360 or more, which atan2 never gives)
	if (angle < 0) {
		angle = f(angle + 360);
	}
	return angle;
}

/** Fire Arrow's arrow, six pictures of flame (불화살1 to 6) */
const FIRE_ARROW = [1, 2, 3, 4, 5, 6].map(n => `effect\\\xba\xd2\xc8\xad\xbb\xec${n}.tga`);
const SPARK = SPARKLE6.replace('particle6', 'particle4');

/**
 * Fire Arrow's and Cold Bolt's script
 * @param {object} arrow its sound's name, its arrow's pictures, size and pace (a picture every so many ticks, 4
 * unless given), whether sparks trail it, its ring
 */
function arrows(arrow) {
	return (effect, tick) => {
		const actor = effect.state.parent.render;
		const at = effect.render.position;
		[at.x, at.y, at.z] = [actor.position.x, actor.position.y, actor.position.z];
		if (tick === 12) {
			sound(effect, `effect\\${arrow.sound}${random(3) + 1}.wav`);
			effect.state.count = Math.imul(effect.state.count, 10) >>> 0;
		}
		if (tick >= 12 && (tick - 12) % 10 === 0 && tick - 12 < (effect.state.count | 0)) {
			const spreadZ = random(10);
			const spreadX = random(10);
			const start = vec3(spreadX + 25, -60, spreadZ + 15);
			// the point it heads for, the client's arguments drawn from the right
			const toZ = random(4) - 2;
			const toX = random(4) - 2;
			const longitude = -heading(start.x, start.z, toX, toZ);
			const run = f(Math.sqrt(f(f(start.x * start.x) + f(start.z * start.z))));
			const latitude = heading(-Math.abs(start.y), run, 0, 0);
			effect.state.longitude = longitude;
			effect.state.latitude = latitude;
			const turn = new Matrix();
			turn.MakeXRotation(rt.GetRadian(toInt(latitude)));
			turn.AppendYRotation(rt.GetRadian(toInt(longitude)));
			effect.streak({
				textures: arrow.textures,
				duration: 70,
				tracks: true,
				lands: true,
				start,
				turn,
				speed: -2.75,
				width: arrow.width,
				height: arrow.height,
				fadeOutCnt: 70 - 20,
				animSpeed: arrow.animSpeed ?? 4
			});
		}
		if (arrow.sparks && tick > 0 && tick % 4 === 0) {
			const duration = random(24) + 6;
			const longitude = f(random(40) + f(effect.state.longitude - 20));
			const latitude = f(random(20) + f(effect.state.latitude - 10));
			const turn = new Matrix();
			turn.MakeXRotation(rt.GetRadian(toInt(latitude)));
			turn.AppendYRotation(rt.GetRadian(toInt(longitude)));
			const speed = f((random(90) + 60) / 100);
			const size = f((random(30) + 20) / 100);
			const from = effect.state.deltaPos;
			effect.spark({
				sprite: SPARK,
				duration,
				size,
				lift: vec3(from.x, from.y, from.z),
				heading: turn,
				speed: [speed, f(-f(speed / duration) / 1.5)],
				growth: -f(size / duration),
				fadeOutCnt: 0
			});
		}
		if (effect.state.flag === 0) {
			return;
		}
		effect.state.flag = 0;
		const speed = f(1.2);
		const slowing = -f(speed / (30 + 40));
		effect.ring({
			texture: arrow.ring,
			duration: 30,
			latitude: 90,
			radius: [0, speed, f(slowing + slowing)],
			width: 10,
			alpha: 0,
			alphaSpeed: f(254 / 10),
			fadeOutCnt: 30 - 10
		});
	};
}

/** a sound where the effect is */
function sound(effect, name) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
}

const SCRIPTS = new Map([
	// Enhance: a pillar growing up, and streaks shooting up about it
	[
		EF.EF_ENHANCE,
		(effect, tick) => {
			const duration = effect.state.duration;
			if (tick === 0) {
				effect.ring({
					texture: 'effect\\ring_yellow.tga',
					duration,
					arc: 22.5,
					size: 7,
					latitude: 90,
					alpha: 128,
					fadeOutCnt: duration - toInt(duration / 3)
				});
				const speed = 2;
				effect.band({
					texture: 'effect\\alpha_down.tga',
					duration,
					outer: [6, 0, 0],
					inner: [6, 0, 0],
					height: [0, speed, f(-f(speed / duration) / 1.5)],
					maxHeight: 50,
					alpha: 128,
					fadeOutCnt: duration - toInt(duration / 3)
				});
			}
			if (tick % (rt.g_serviceOptions.Get(229) == 0 ? 5 : 15) !== 0) {
				return;
			}
			const turn = new Matrix();
			turn.MakeYRotation(rt.GetRadian(random(360)));
			const start = transform(vec3(0, 0, random(5) + 2), turn.values);
			turn.MakeXRotation(rt.GetRadian(90));
			effect.streak({
				texture: 'effect\\alpha_down.tga',
				duration: 50,
				start,
				turn,
				speed: 2,
				width: 7,
				height: f(0.25)
			});
		}
	],
	// Blitz Beat: ten streaks rushing in at the character from ahead of it, and after 35 ticks, every third tick, a
	// green ring for each of its hits
	[
		EF.EF_BLITZBEAT,
		(effect, tick) => {
			if (tick === 5) {
				sound(effect, 'effect\\hunter_blitzbeat_1st.wav');
			}
			if (tick === 30) {
				sound(effect, 'effect\\hunter_blitzbeat.wav');
			}
			const actor = effect.state.parent.render;
			const at = effect.render.position;
			[at.x, at.y, at.z] = [actor.position.x, actor.position.y, actor.position.z];
			if (tick === 0) {
				beats = 0;
				for (let index = 0; index < 10; index++) {
					const turn = new Matrix();
					turn.MakeYRotation(rt.GetRadian(toInt(actor.angle)));
					const spin = random(360);
					// (the client also sets its render flag 0x200, which its crossed planes never read)
					effect.streak({
						texture: 'effect\\ac_center2.tga',
						duration: 20,
						turn,
						moved: transform(vec3(0, 0, 15), turn.values),
						start: vec3(f(rt.ClientSine(spin) * 3.5), -7, f(rt.ClientCosine(spin) * -3.5)),
						speed: f(-1.2),
						accel: f(-0.1),
						width: f((random(40) + 20) / 10),
						height: f(0.2),
						widthSpeed: f(0.1),
						widthAccel: f(-0.01),
						alpha: 0,
						maxAlpha: 250,
						change: { at: 10, speed: f(-0.3), accel: f(0.001) },
						alphaSpeed: f(250 * 0.5),
						fadeOutCnt: 20 - 2
					});
				}
			}
			if (tick <= 35 || tick % 3 !== 0 || beats >= (effect.state.count | 0)) {
				return;
			}
			const facing = toInt(actor.angle);
			const driftX = random(10);
			const driftY = random(20);
			rt.rand();
			const turn = new Matrix();
			turn.MakeXRotation(rt.GetRadian(-90));
			turn.AppendYRotation(rt.GetRadian(facing));
			const speed = f(0.4);
			effect.band({
				texture: 'effect\\magic_green.tga',
				duration: 12,
				longitude: [facing, 0],
				latitude: -90,
				moved: transform(vec3(0, -2, 1), turn.values),
				lift: vec3(toInt((driftX + 1) / 5), toInt((driftY + 1) / 2) - 12, 0),
				rise: [speed, f(-f(speed / 12) * 0.5)],
				outer: [1.5, 0, 0],
				inner: [0.5, 0, 0],
				height: [3.5, 0, 0],
				fadeOutCnt: 12 - toInt(12 / 2)
			});
			beats += 1;
		}
	],
	// Fire Arrow and Cold Bolt: arrows (one every 10 ticks from tick 12, one for each of its hits) falling on the
	// character from above and behind, and a ring where each lands; sparks trail Fire Arrow's
	[
		EF.EF_FIREARROW,
		arrows({
			sound: 'EF_FireArrow',
			textures: FIRE_ARROW,
			width: 14,
			height: 3.5,
			animSpeed: 1,
			sparks: true,
			ring: 'effect\\ring_yellow.tga'
		})
	],
	[
		EF.EF_ICEARROW,
		arrows({
			sound: 'EF_IceArrow',
			textures: ['effect\\icearrow.tga'],
			width: 11.5,
			height: f(3.8),
			sparks: false,
			ring: 'effect\\ring_blue.tga'
		})
	]
]);

export class CrossStreakEffect extends Effect {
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
	 * @param {object} options as Ripple's set
	 * @return {Ripple}
	 */
	ring(options) {
		const ring = this.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
		this.state.currentPrimitive = ring;
		ring.set(options);
		return ring;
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
	 * @param {object} options as Drifter's set
	 * @return {Drifter}
	 */
	spark(options) {
		const spark = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(0, 0, 0), Drifter);
		this.state.currentPrimitive = spark;
		spark.set(options);
		return spark;
	}

	/**
	 * @param {object} options as CrossStreak's set
	 * @return {CrossStreak}
	 */
	streak(options) {
		const streak = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), CrossStreak);
		this.state.currentPrimitive = streak;
		streak.set(options);
		return streak;
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, CrossStreakEffect);
}
