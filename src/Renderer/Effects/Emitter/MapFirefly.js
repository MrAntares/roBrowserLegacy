/**
 * Renderer/Effects/Emitter/MapFirefly.js
 *
 * A map's firefly sparks: effect id 45 (EF_FIREFLY, the sparks over Glast Heim's, Payon's and many other
 * maps' fires and fields), placed by a map's .rsw. The map's effect maker launches one spark at a time, at
 * a jittered interval.
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against the
 * reference port of the client's effect (CRagEffect's FireSparks), frame by frame
 * (tests/renderer/MapFireflyDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * How a spark behaves:
 * - It is the sprite 이팩트\particle1 playing its action (a frame every 4 ticks, over and over), facing the
 *   camera, at a random size from 0.3 to 1.
 * - It starts 2 to 14 away from its spot, 10 up, in a random direction, and flies on that way at a random
 *   speed (0.15 to 0.5 a tick). Every 5 to 14 ticks it changes speed and turns by up to 40 degrees each way.
 * - Its alpha bounces between 0 and 80 (by 53 a tick), then from tick 40 jumps to 120 and bounces up to
 *   200, and from tick 100 drops to 0 and bounces up to 80 again.
 * - It lasts 140 ticks, flying from where its spot was when it was launched.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers it draws come
 * from the client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { drawSpriteCells } from './MapTorch.js';

const f = Math.fround;

const SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle1.spr';
const ACTION = '\xc0\xcc\xc6\xd1\xc6\xae\\particle1.act';
/** how long a spark lasts */
const LIFE = 140;
/** it starts this far above its spot (g_projectionDepthOffset) */
const RISE = 10;
/** a frame of its action every so many ticks */
const TICKS_PER_FRAME = 4;
/** its alpha's first bounds, and how fast it moves between them */
const FIRST_MAX_ALPHA = 80;
const ALPHA_SPEED = f(FIRST_MAX_ALPHA / 1.5);
/** at these ticks its alpha and the alpha it bounces under change */
const FLASHES = [
	{ at: 40, alpha: 120, maxAlpha: 200 },
	{ at: 100, alpha: 0, maxAlpha: 80 }
];

/** the client's ClampedRandom: a random number below range */
function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** a point along a matrix's forward (z) axis, as the client works it out */
function forward(matrix, distance) {
	const along = column =>
		f(
			f(f(f(0 * matrix[3 + column]) + f(0 * matrix[column])) + f(distance * matrix[6 + column])) +
				matrix[9 + column]
		);
	return vec3(along(0), along(1), along(2));
}

/** the spark: a little sprite flying about its spot */
export class FireflySpark extends Primitive {
	constructor() {
		super();
		/** where it started from its spot, and how far it has flown since */
		this.start = vec3();
		this.flown = vec3();
		/** where it is drawn */
		this.drawnAt = vec3();
		this.speed = 0;
		this.longitude = 0;
		this.latitude = 0;
		/** the ticks between its turns */
		this.turnEvery = 1;
		this.scale = 1;
		this.alpha = 0;
		this.minAlpha = 0;
		this.maxAlpha = FIRST_MAX_ALPHA;
		this.alphaSpeed = ALPHA_SPEED;
		/** the next of FLASHES */
		this.flash = 0;
		/** its alpha has started to fall for good: it outlived its spot */
		this.fading = false;
		this.color = 0x00ffffff;
	}

	/** its random speed, size, direction and starting point, in the client's order */
	light() {
		this.speed = f((randomBelow(35) + 15) / 100);
		this.longitude = randomBelow(360);
		this.latitude = randomBelow(360);
		this.aim();
		const away = forward(this.state.transform.values, randomBelow(13) + 2);
		this.start.x = f(away.x + 0);
		this.start.y = f(away.y - RISE);
		this.start.z = f(away.z + 0);
		this.turnEvery = randomBelow(25) + 5;
		this.scale = f((randomBelow(70) + 30) / 100);
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		this.SetSpriteName(SPRITE);
		this.SetActionName(ACTION);
	}

	/** its heading: turned about y by its longitude, then about x by its latitude */
	aim() {
		this.state.transform.MakeYRotation(rt.GetRadian(toInt(this.longitude)));
		this.state.transform.AppendXRotation(rt.GetRadian(toInt(this.latitude)));
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const tick = this.state.stateCnt;
		const spot = master.render.position;
		const step = forward(this.state.transform.values, this.speed);
		this.flown.x = f(this.flown.x + step.x);
		this.flown.y = f(this.flown.y + step.y);
		this.flown.z = f(this.flown.z + step.z);
		if (tick % this.turnEvery === 0) {
			this.speed = f((randomBelow(35) + 15) / 100);
			this.longitude = f(f(this.longitude - 40) + randomBelow(80));
			this.latitude = f(f(this.latitude - 40) + randomBelow(80));
			this.aim();
			this.turnEvery = randomBelow(10) + 5;
		}
		this.drawnAt.x = f(f(spot.x + this.start.x) + this.flown.x);
		this.drawnAt.y = f(f(spot.y + this.start.y) + this.flown.y);
		this.drawnAt.z = f(f(spot.z + this.start.z) + this.flown.z);
		this.render.position.x = this.drawnAt.x;
		this.render.position.y = this.drawnAt.y;
		this.render.position.z = this.drawnAt.z;
		this.fade(tick, master);
		this.animate(tick);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** its alpha: its flashes, bouncing between its bounds, and fading out if its spot ends first */
	fade(tick, master) {
		if (this.flash >= FLASHES.length) {
			this.flash = 0;
		}
		const flash = FLASHES[this.flash];
		if (tick === flash.at) {
			this.alpha = flash.alpha;
			this.maxAlpha = flash.maxAlpha;
			this.flash += 1;
		}
		if (!this.fading) {
			if (this.alphaSpeed < 0) {
				if (this.alpha <= this.minAlpha) {
					this.alphaSpeed = f(this.alphaSpeed * -1);
				}
			} else if (this.alpha >= this.maxAlpha) {
				this.alphaSpeed = f(this.alphaSpeed * -1);
			}
			const spotLeft = master.state.duration - master.state.stateCnt;
			if (this.state.duration - tick > spotLeft + 1) {
				this.fading = true;
				this.alphaSpeed = -f(this.alpha / spotLeft);
			}
		}
		const alpha = Math.min(this.maxAlpha, Math.max(this.minAlpha, f(this.alphaSpeed + this.alpha)));
		this.alpha = alpha;
		this.color = ((toInt(alpha) << 24) + (toUint8(255) << 16) + (toUint8(255) << 8) + toUint8(255)) >>> 0;
	}

	/** the next frame of its action every 4 ticks, over and over */
	animate(tick) {
		const action = this.GetActRes();
		if (tick % TICKS_PER_FRAME !== 0) {
			return;
		}
		const frames = action.FrameCount(this.render.previousAnimation) | 0;
		this.render.curMotion = frames ? (this.render.curMotion + 1) % frames : 0;
	}

	/** submit the sprite's cells for the camera's view, in its own alpha */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		drawSpriteCells(this, this.drawnAt, this.scale, () => this.color);
	}
}

/** the spark's spot: launches it, and stays where it was then (the client's does not follow its actor) */
export class MapFirefly extends Effect {
	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		if (this.state.stateCnt === 0) {
			this.light();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	light() {
		const spark = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(), FireflySpark);
		spark.state.duration = LIFE;
		this.state.duration = LIFE;
		spark.light();
	}
}

registerRagEffect(EF.EF_FIREFLY, MapFirefly);
