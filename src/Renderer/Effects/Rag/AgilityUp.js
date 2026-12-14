/**
 * Renderer/Effects/Rag/AgilityUp.js
 *
 * Streaks of light rising round a character whose agility goes up: EF_AGIUP, EF_AGIUP2 and EF_AGIUP3, 3 ids
 * (CRagEffect's IncAgilityCenter, its PP_3DCROSSTEXTURE primitives moved by MoveEffectPrimitive and drawn by
 * RenderCrossPlanes).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/AgilityUpDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and what
 * it does to the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: every other tick, a white streak (StatusChange's, effect\ac_center2.tga, two thin planes crossed)
 * rising from 2 to 8 out round the character, for 50 ticks, fading in to 60 over 20 and out over the last 20; it
 * moves on ticks only. EF_AGIUP2's and EF_AGIUP3's are faster, longer and thinner, and for their first 61 ticks they
 * light the character, blue on even ticks and white on odd ones. The effect sounds at the start (EF_AGIUP3 its own).
 *
 * The numbers are single precision, rounded at each step (Math.fround). Random numbers, per streak: its direction
 * from the character, how far out it starts, its speed, length and thickness.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { StatusStreak, transform } from './StatusChange.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/**
 * each id: its sound, whether its streaks are the quick ones, and whether it lights the character
 */
export const AGILITY_UPS = new Map([
	[EF.EF_AGIUP, { sound: 'effect\\EF_IncAgility.wav', quick: false, lights: false }],
	[EF.EF_AGIUP2, { sound: 'effect\\EF_IncAgility.wav', quick: true, lights: true }],
	[EF.EF_AGIUP3, { sound: 'effect\\\xbc\xd2\xbf\xef \xc3\xbc\xc0\xce\xc1\xf6.wav', quick: true, lights: true }]
]);

/** a rising streak, white, moving on ticks only */
export class AgilityStreak extends StatusStreak {
	/**
	 * @param {object} texture
	 * @param {boolean} quick
	 */
	rise(texture, quick) {
		this.texture = texture;
		this.turn.MakeYRotation(rt.GetRadian(random(360)));
		this.start = transform(vec3(0, 0, random(7) + 2), this.turn.values);
		this.turn.MakeXRotation(rt.GetRadian(90));
		if (quick) {
			this.speed = f((random(50) + 40) / 100);
			this.width = f((random(100) + 40) / 10);
			this.height = f(f(random(6) * f(0.05)) + f(0.1));
		} else {
			this.speed = f((random(50) + 20) / 100);
			this.width = f((random(100) + 20) / 10);
			this.height = f(f(random(4) * f(0.1)) + f(0.1));
		}
		this.alpha = 0;
		this.maxAlpha = 60;
		this.alphaSpeed = f(60 / 20);
		this.fadeOutCnt = this.state.duration - 20;
	}

	onProcess() {
		if (this.state.master && rt.g_updateTick === 0) {
			return true;
		}
		return super.onProcess();
	}
}

/** the master: on its character, sounds at the start, lights it (EF_AGIUP2 and 3) and sends a streak every other tick */
export class AgilityUpEffect extends Effect {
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
		const kind = AGILITY_UPS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (kind.lights && tick < 61) {
			if ((actor.render.flags & 8) === 0) {
				actor.render.flags = (actor.render.flags + 8) >>> 0;
			}
			if (tick % 2 === 0) {
				if ((actor.render.flags & 1) === 0) {
					actor.render.flags = (actor.render.flags + 1) >>> 0;
				}
				actor.SetColor(-1, 155, 155, 255);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (tick === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(kind.sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if ((tick & 1) === 0) {
			const streak = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), AgilityStreak);
			this.state.currentPrimitive = streak;
			streak.state.duration = 50;
			streak.rise(rt.g_texMgr.Load('effect\\ac_center2.tga', 0, 0, 1, 0), kind.quick);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of AGILITY_UPS.keys()) {
	registerRagEffect(id, AgilityUpEffect);
}
