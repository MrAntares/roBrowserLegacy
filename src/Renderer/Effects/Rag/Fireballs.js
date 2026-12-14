/**
 * Renderer/Effects/Rag/Fireballs.js
 *
 * Sprites flown from the caster to the target: the Mage's Fire Ball (EF_FIREBALL), the volleys of three waves of
 * fireballs (EF_FIREBALL2 tinted, EF_FIREBALL4 blue, EF_FIREBALL5 pale) and the rocket punches (EF_FIREBALL3,
 * EF_FIREBALL6 green), and the spears of Spear Boomerang (EF_SPEARBMR), 7 ids (CRagEffect's FireBall,
 * ShadedFireballVolley, BlueFireballVolley, PaleFireballVolley, RocketPunch, GreenRocketPunch and SpearBmr, their
 * PP_3DPARTICLE primitives moved by Prim3DParticle).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FireballsDiff.test.js checks every id
 * against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites,
 * sounds included, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on given ticks a sprite (SpriteEffect's EffectSprite) is set off from the caster, 15 up, facing the
 * target (the effect's deltaPos), to cover the way there in 20 ticks (the spears: 15); it is gone once within 3 of it or when its time
 * is up, and it fades out with the effect when it would outlive it. Its frames go on one a tick, looping.
 * - EF_FIREBALL: four fireballs (ticks 20, 24, 28 and 32), each with the Fire Ball sound, 1.3 big; the first as drawn,
 *   the others orange and fainter; EF_SPEARBMR the same with four spears (ticks 0, 4, 8 and 12), 1 big, not tinted;
 * - the volleys: three waves of four fireballs (ticks 0 to 3 straight at the target, 6 to 9 turned 5 degrees one way,
 *   12 to 15 the other), each wave its own colour, each ball fainter than the one before, with the Fire Ball sound at
 *   the player on tick 5; the blue and pale ones added to what is behind them;
 * - the rocket punches: four (ticks 0, 2, 4 and 6), the first in its sprite's own colours, the next fainter; their
 *   action one of four by the heading from the target to the caster as the camera sees it; the green ones added.
 * The fireballs turn with the camera (their roll is their heading less the camera's); the punches do not.
 *
 * The numbers are single precision, rounded at each step (Math.fround). No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite, facingAction } from './SpriteEffect.js';

const f = Math.fround;

/** the client's sprite folder (이펙트) */
const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';
const FIREBALL = `${EFFECT}fireball`;
/** 남_로케트펀치 */
const ROCKET_PUNCH = `${EFFECT}\xb3\xb2_\xb7\xce\xc4\xcf\xc6\xae\xc6\xdd\xc4\xa1`;
/** 창 */
const SPEAR = `${EFFECT}\xc3\xa2`;
const SOUND = 'effect\\EF_FireBall.wav';

/** pattern bits: gone within 3 of the target; turned with the camera; drawn in each layer's own colours */
const STOPS = 0x100;
const TURNS = 0x20;
const LAYER_COLORS = 0x200;
/** added to what is behind it */
const ADDED = 1 | 4;

/** the punches' actions, for each quarter turn of the heading */
const PUNCH_FACING = [0, 6, 4, 2];

/** the volleys' waves: [first tick, turn, colour, the tick its alpha would reach 0] */
const wave = (from, turn, color, fade) => ({ from, turn, color, fade });

export const FIREBALLS = new Map([
	[EF.EF_FIREBALL, { shots: [20, 24, 28, 32], size: f(1.3), sprite: FIREBALL, duration: 20, tint: [246, 199, 76] }],
	[EF.EF_SPEARBMR, { shots: [0, 4, 8, 12], size: 1, sprite: SPEAR, duration: 15 }],
	[
		EF.EF_FIREBALL2,
		{
			waves: [wave(0, 0, [155, 155, 255], 5), wave(6, -5, [155, 255, 155], 11), wave(12, 5, [255, 155, 155], 17)]
		}
	],
	[
		EF.EF_FIREBALL4,
		{
			added: true,
			waves: [wave(0, 0, [55, 55, 255], 5), wave(6, -5, [30, 30, 255], 11), wave(12, 5, [5, 5, 255], 17)]
		}
	],
	[
		EF.EF_FIREBALL5,
		{
			added: true,
			waves: [wave(0, 0, [155, 155, 255], 5), wave(6, -5, [130, 130, 255], 11), wave(12, 5, [105, 105, 255], 17)]
		}
	],
	[EF.EF_FIREBALL3, { punch: true }],
	[EF.EF_FIREBALL6, { punch: true, added: true, color: [105, 255, 105] }]
]);

/** a sprite flown at the target */
export class Flown extends EffectSprite {
	/**
	 * aimed at its master's target, to get there in its time (20 ticks unless told)
	 * @param {RagEffect} master
	 * @param {object} how { pattern, turn, flip, size, sprite, added, duration }
	 */
	aim(master, { pattern, turn = 0, flip, size, sprite, added, duration = 20 }) {
		const s = this.state;
		const target = master.state.deltaPos;
		if (added) {
			s.renderFlag = ADDED;
		}
		s.duration = duration;
		s.pattern = (s.pattern | pattern) >>> 0;
		s.deltaPos2.y = -15;
		this.Face(target.x, target.z);
		const render = this.render;
		if (turn !== 0) {
			render.angle = f(render.angle + turn);
			if (render.angle < 0) {
				render.angle = f(render.angle + 360);
			}
			if (render.angle >= 360) {
				render.angle = f(render.angle - 360);
			}
		}
		s.longitude = -render.angle;
		if (flip) {
			render.angle = f(180 - render.angle);
		}
		if (render.angle < 0) {
			render.angle = f(render.angle + 360);
		}
		s.speed = -f(this.CalcDist$2(target.x, target.z) / s.duration);
		s.transform.MakeYRotation(rt.GetRadian(toInt(s.longitude)));
		s.size = size;
		s.animSpeed = 1;
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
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
		const at = master.render.position;
		s.orgPos.x = f(at.x + s.deltaPos2.x);
		s.orgPos.y = f(at.y + s.deltaPos2.y);
		s.orgPos.z = f(at.z + s.deltaPos2.z);
		// forward along its heading
		const m = s.transform.values;
		const z = s.speed;
		s.speed3d.x = f(f(f(f(m[3] * 0) + f(m[0] * 0)) + f(z * m[6])) + m[9]);
		s.speed3d.y = f(f(f(f(m[4] * 0) + f(m[1] * 0)) + f(z * m[7])) + m[10]);
		s.speed3d.z = f(f(f(f(m[5] * 0) + f(m[2] * 0)) + f(z * m[8])) + m[11]);
		s.deltaPos.x = f(s.deltaPos.x + s.speed3d.x);
		s.deltaPos.y = f(s.deltaPos.y + s.speed3d.y);
		s.deltaPos.z = f(s.deltaPos.z + s.speed3d.z);
		const position = this.render.position;
		position.x = f(s.orgPos.x + s.deltaPos.x);
		position.y = f(s.orgPos.y + s.deltaPos.y);
		position.z = f(s.orgPos.z + s.deltaPos.z);
		if (s.pattern & STOPS && this.CalcDist$2(master.state.deltaPos.x, master.state.deltaPos.z) <= 3) {
			return false;
		}
		if (s.pattern & TURNS) {
			s.roll = f(this.render.angle - rt.g_modeMgr.GetGameMode().camera.camera.yaw);
		}
		this.fadeWithMaster();
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		if (!this.animate()) {
			return false;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** one that would outlive its master fades out over what is left of the master's time */
	fadeWithMaster() {
		const s = this.state;
		const master = s.master.state;
		if (s.isDisappear === 0 && s.duration - s.stateCnt > master.duration - master.stateCnt + 1) {
			s.isDisappear = 1;
			s.alphaSpeed = -f(s.alpha / (master.duration - master.stateCnt));
		}
		const alpha = f(s.alphaSpeed + s.alpha);
		const atLeast = s.minAlpha > alpha ? s.minAlpha : alpha;
		s.alpha = s.maxAlpha < atLeast ? s.maxAlpha : atLeast;
	}
}

/** the master: sets the sprites off on their ticks */
export class FireballsEffect extends Effect {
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
		const kind = FIREBALLS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (kind.shots) {
			this.shoot(kind, tick);
		} else if (kind.punch) {
			this.punch(kind, tick);
		} else {
			this.volley(kind, tick);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch() {
		const sprite = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(0, 0, 0), Flown);
		this.state.currentPrimitive = sprite;
		return sprite;
	}

	/** Fire Ball and Spear Boomerang: four, the first as drawn and the others (Fire Ball's orange) fainter and fainter */
	shoot(kind, tick) {
		const shot = kind.shots.indexOf(tick);
		if (shot < 0) {
			return;
		}
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const at = this.render.position;
		rt.g_soundMgr.PlayWave(SOUND, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		const ball = this.launch();
		const { size, sprite, duration } = kind;
		ball.aim(this, { pattern: STOPS | TURNS, flip: true, size, sprite, duration });
		if (shot > 0) {
			const s = ball.state;
			if (kind.tint) {
				[s.red, s.green, s.blue] = kind.tint;
			}
			s.alpha = [180, 130, 80][shot - 1];
		}
		ball.InitSegment();
	}

	/** three waves of four, each ball fainter */
	volley(kind, tick) {
		if (tick === 5) {
			rt.g_soundMgr.PlayWave(SOUND, 0, 0, 0, 250, 40, 1.0, 0);
		}
		for (const { from, turn, color, fade } of kind.waves) {
			if (tick < from || tick > from + 3) {
				continue;
			}
			const ball = this.launch();
			ball.aim(this, { pattern: STOPS | TURNS, turn, flip: true, size: 1, sprite: FIREBALL, added: kind.added });
			const s = ball.state;
			[s.red, s.green, s.blue] = color;
			s.alpha = Math.imul(fade - tick, 40);
			ball.InitSegment();
		}
	}

	/** four punches, facing as the camera sees them */
	punch(kind, tick) {
		if (tick !== 0 && tick !== 2 && tick !== 4 && tick !== 6) {
			return;
		}
		const punch = this.launch();
		punch.aim(this, { pattern: STOPS, flip: false, size: 1, sprite: ROCKET_PUNCH, added: kind.added });
		const s = punch.state;
		if (tick === 0) {
			s.pattern = (s.pattern | LAYER_COLORS) >>> 0;
		} else {
			s.alpha = Math.imul(8 - tick, 10);
		}
		if (kind.color) {
			[s.red, s.green, s.blue] = kind.color;
			s.alpha = Math.imul(5 - tick, 40);
		}
		punch.SetAction(facingAction(PUNCH_FACING, this), 16, 1);
		punch.InitSegment();
	}
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function fireballSpriteNames() {
	return [FIREBALL, ROCKET_PUNCH, SPEAR];
}

for (const id of FIREBALLS.keys()) {
	registerRagEffect(id, FireballsEffect);
}
