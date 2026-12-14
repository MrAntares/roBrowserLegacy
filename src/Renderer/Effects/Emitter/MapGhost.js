/**
 * Renderer/Effects/Emitter/MapGhost.js
 *
 * A map's circling ghosts and bats: effect ids 358, 359 and 360 (EF_GHOST, EF_BAT and EF_BAT2, Niflheim's),
 * placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against the
 * reference port of the client's effect (CRagEffect's Ghost, its PP_GHOST primitive), frame by frame
 * (tests/renderer/MapGhostDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * How they behave:
 * - A spot launches one sprite on each of its first ten ticks (이팩트\유령, a ghost, for EF_GHOST;
 *   이팩트\박쥐, a bat, for the others), all from where the spot then is, at 1.5 times their size.
 * - Each circles 16 from that point (a degree a tick; EF_BAT2's two, on a figure of eight), bobbing 4 up and
 *   down (3 degrees a tick), fading in a step a tick up to its own alpha: 27 for the first, 3 less for each
 *   after (EF_BAT2's first: 250).
 * - From tick 2600 they fade out (EF_BAT2's 5 a step, the others' 1, every 15 ticks), the ghosts and the
 *   EF_BAT bats circling ever faster and wider.
 * - The ghost turns its sprite to the way it flies past the camera; the bats flap now and then (their
 *   second action, on a 1 in 999 chance a tick, back on 1 in 1001).
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers they draw
 * come from the client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toInt8, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { drawSpriteCells } from './MapTorch.js';

const f = Math.fround;

const GHOST = '\xc0\xcc\xc6\xd1\xc6\xae\\\xc0\xaf\xb7\xc9';
const BAT = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb9\xda\xc1\xe3';
/** EF_GHOST, EF_BAT, EF_BAT2: the client's types 0, 1 and 2 */
const TYPE_OF_ID = new Map([
	[EF.EF_GHOST, 0],
	[EF.EF_BAT, 1],
	[EF.EF_BAT2, 2]
]);
/** a spot launches one on each of its first ticks */
const LAUNCHES = 10;
const SIZE = 1.5;
const RADIUS = 16;
const BOB = 4;
/** how long they fade in for, and when they start to fade out */
const FADE_IN = 250;
const FADE_OUT = 2600;
/** their alpha's bounds */
const MAX_ALPHA = 254;
/** a frame of their action every so many ticks */
const TICKS_PER_FRAME = 2;
/** the sprite is drawn with these flags (1 | 512) */
const RENDER_FLAGS = 1 | 512;
/** the ghost's actions as it flies away from and past the camera, and the bats' flap */
const AWAY = 6;
const PAST = 0;
const FLAP = 1;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's ClampedRandom: a random number below range */
function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** a ghost or bat circling its point */
export class Ghost extends Primitive {
	constructor() {
		super();
		this.type = 0;
		/** the point it circles */
		this.center = vec3();
		this.at = vec3();
		this.turn = 0;
		/** degrees a tick it circles by */
		this.turnSpeed = 1;
		this.bob = 0;
		this.radius = RADIUS;
		this.ticks = 0;
		this.alpha = 0;
		/** the alpha it fades in to */
		this.fullAlpha = 0;
		this.alphaSpeed = 0;
		/** its alpha has started to fall for good: it outlived its spot */
		this.fading = false;
		/** what is drawn: where, and in which colour (its alpha) */
		this.drawnAt = vec3();
		this.color = 0x00ffffff;
	}

	/** its kind, the point it circles, and its alpha; launched the spot's nth tick */
	light(type, spot, nth) {
		this.type = type;
		this.turnSpeed = type === 2 ? 2 : 1;
		this.fullAlpha = type === 2 && nth === 0 ? 250 : (LAUNCHES - nth) * 3;
		this.center.x = spot.x;
		this.center.y = spot.y;
		this.center.z = spot.z;
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		const sprite = type === 0 ? GHOST : BAT;
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
		this.SetAction(0, 16, 1);
		this.state.renderFlag = RENDER_FLAGS;
	}

	/** one tick: false once its time is up */
	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const tick = this.state.stateCnt;
		this.fly();
		this.fade(tick, master);
		this.animate(tick);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** round its point, up and down, faster and wider once it fades out; its action */
	fly() {
		this.ticks += 1;
		if (this.ticks <= FADE_IN && this.fullAlpha > this.alpha) {
			this.alpha = f(this.alpha + 1);
		}
		if (this.ticks >= FADE_OUT) {
			if (this.type <= 1) {
				const lap = toInt(360 / this.turnSpeed);
				if (this.ticks % lap === 0) {
					this.turnSpeed = toInt8(this.turnSpeed + 1);
				}
				this.radius = f(this.radius * 1.0019999742507935);
			}
			if (this.ticks % 15 === 0) {
				this.alpha = f(this.alpha - (this.type === 2 ? 5 : 1));
				if (this.alpha < 0) {
					this.alpha = 0;
				}
			}
		}
		this.bob = toInt16(this.bob + 3);
		if (this.bob >= 360) {
			this.bob = toInt16(this.bob - 360);
		}
		this.turn = toInt16(this.turn + this.turnSpeed);
		if (this.turn >= 360) {
			this.turn = toInt16(this.turn - 360);
		}
		let across = this.turn;
		if (this.type === 2) {
			across = this.turn * 2;
			if (across >= 360) {
				across -= 360;
			}
		}
		this.at.x = f(this.center.x + f(this.radius * cosine(this.turn)));
		this.at.z = f(this.center.z + f(this.radius * sine(across)));
		this.at.y = f(this.center.y + f(BOB * sine(this.bob)));
		if (this.type === 0) {
			this.face();
		} else {
			if (randomBelow(999) === 1) {
				this.render.previousAnimation = FLAP;
			}
			if (randomBelow(1001) === 0) {
				this.render.previousAnimation = PAST;
			}
		}
		this.render.position.x = this.at.x;
		this.render.position.y = this.at.y;
		this.render.position.z = this.at.z;
	}

	/** the ghost's action: away while it flies away from the camera, past while it flies across */
	face() {
		let angle = this.turn + toInt(rt.g_modeMgr.GetGameMode().camera.camera.yaw);
		if (angle < 0) {
			angle += 360;
		}
		if (angle >= 360) {
			angle -= 360;
		}
		this.render.previousAnimation = angle >= 0 && angle < 180 ? PAST : AWAY;
	}

	/** its alpha, kept in bounds, and fading out if its spot ends first */
	fade(tick, master) {
		if (!this.fading) {
			const spotLeft = master.state.duration - master.state.stateCnt;
			if (this.state.duration - tick > spotLeft + 1) {
				this.fading = true;
				this.alphaSpeed = -f(this.alpha / spotLeft);
			}
		}
		this.alpha = Math.min(MAX_ALPHA, Math.max(0, f(this.alphaSpeed + this.alpha)));
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		this.color = ((toInt(this.alpha) << 24) + (toUint8(255) << 16) + (toUint8(255) << 8) + toUint8(255)) >>> 0;
	}

	/** the next frame of its action every 2 ticks, over and over */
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
		drawSpriteCells(this, this.drawnAt, SIZE, () => this.color);
	}
}

/** the spot: launches a ghost or bat on each of its first ten ticks */
export class MapGhost extends Effect {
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
		this.render.position.x = spot.render.position.x;
		this.render.position.y = spot.render.position.y;
		this.render.position.z = spot.render.position.z;
		const nth = this.state.stateCnt;
		if (nth < LAUNCHES) {
			const ghost = this.LaunchEffectPrim(PP.PP_GHOST, vec3(), Ghost);
			ghost.state.duration = this.state.duration;
			ghost.light(TYPE_OF_ID.get(this.state.type), this.render.position, nth);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of TYPE_OF_ID.keys()) {
	registerRagEffect(id, MapGhost);
}
