/**
 * Renderer/Effects/Rag/Scatter.js
 *
 * Things thrown up round a character to fall and bounce: Steal's sparkles (EF_STEAL) and Mammonite's coins
 * (EF_COIN, whose Maemor.str is StrEffect's), 2 ids (CRagEffect's Steal and Coin, their PP_3DPARTICLEGRAVITY
 * sprites, MeleeHit's Spark).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ScatterDiff.test.js checks EF_STEAL
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame with the client's
 * sprite, and tests/renderer/StrEffectDiff.test.js EF_COIN; tests/db/RagEffectCapture.test.js both against the
 * client's own frames.
 *
 * What is drawn, from 10 above where the effect was made:
 * - Steal: with its sound, ten of the sprite 이펙트\particle7 set off every way, up to 50 degrees up or down, from 4 to
 *   7 out, each flying level at 0.5 to 0.99 a tick (slowing to half that) as it is thrown up at 0.6 to 1.49, falling
 *   back ever faster and bouncing off the ground (a third as fast again, the other way); 1 to 1.99 big, shrinking to
 *   nothing over the effect's time, and fading out over its last third;
 * - Mammonite, unless the client's "fewer effects" option is on: at tick 20, five coins (the sprite 이펙트\동전, a frame
 *   a tick) set off at a twelfth of the turn, 2 or 3 out, each flying level at 0.5 to 0.99 a tick (losing a 3.5th of
 *   that) as it is thrown up at 2 to 5.96, falling back ever faster and bouncing, clinking (one of three sounds); 2
 *   big, for 40 to 69 ticks, fading out over its last third. Each is drawn twice, where it is and where it was.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Spark } from './MeleeHit.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the sprites (이펙트\particle7 and 이펙트\동전 in the client's code page) */
const SPARKLE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle7';
const COIN = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb5\xbf\xc0\xfc';

/** over its last third */
function lastThird(duration) {
	return duration - toInt(duration / 3);
}

/** Steal's master: its sound and sparkles at its first tick */
export class StealEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const at = this.render.position;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave('effect\\EF_Steal.wav', f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			for (let count = 0; count < 10; count++) {
				const sparkle = this.LaunchEffectPrim(PP.PP_3DPARTICLEGRAVITY, vec3(0, 0, 0), Spark);
				this.state.currentPrimitive = sparkle;
				sparkle.aim(random(360), random(100) - 50, random(4) + 4);
				const duration = this.state.duration;
				sparkle.start({
					duration,
					speed: f((random(50) + 50) / 100),
					lift: f(-(random(90) + 60) / 100),
					size: f((random(100) + 100) / 100),
					fadeOutCnt: lastThird(duration),
					sprite: SPARKLE,
					segments: 1
				});
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_STEAL, StealEffect);

/**
 * Mammonite's coins, at a tick of its effect (StrEffect's body)
 * @param {RagEffect} effect
 */
export function scatterCoins(effect) {
	if (rt.g_serviceOptions.Get(229) != 0 || effect.state.stateCnt !== 20) {
		return;
	}
	for (let count = 0; count < 5; count++) {
		const coin = effect.LaunchEffectPrim(PP.PP_3DPARTICLEGRAVITY, vec3(0, 0, 0), Spark);
		effect.state.currentPrimitive = coin;
		const duration = random(30) + 40;
		// (the client does not pitch a coin, which is the same as pitching it 0)
		coin.aim(random(12) * 30, 0, random(2) + 2);
		const speed = f((random(50) + 50) / 100);
		coin.start({
			duration,
			speed,
			braking: 3.5,
			lift: f(-(random(100) + 50) / 25),
			falling: 4,
			size: 2,
			shrinks: false,
			fadeOutCnt: lastThird(duration),
			sprite: COIN,
			segments: 2,
			animSpeed: 1,
			clinks: true
		});
	}
}

/** @return {Array<string>} the sprites and actions */
export function spriteNames() {
	return [SPARKLE, COIN].flatMap(sprite => [`${sprite}.spr`, `${sprite}.act`]);
}
