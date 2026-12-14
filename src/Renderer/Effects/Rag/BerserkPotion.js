/**
 * Renderer/Effects/Rag/BerserkPotion.js
 *
 * What the berserk potions add to their .str (StrEffect's EF_POTION_BERSERK and EF_POTION_BERSERK2; CRagEffect's
 * Potion_Berserk and Potion_Awakening): the character lit red (or yellow) and a faint pillar (Cylinder's) on the
 * first tick; on the 18th the screen shakes (and the berserk one sounds, at the player); from the 16th to the 108th,
 * every 4th tick, an ember rising (StatusChange's streak, PP_3DCROSSTEXTURE): effect\\ac_center2.tga, two thin
 * planes crossed, 2 to 8 out round the character, 3 to 9 long, rising 0.33 to 1.15 a tick, fading in to 180 over 20
 * ticks and out over its last 20 of 40. After the 150th tick the effect ends and the character's light goes out.
 *
 * Checked against the reference port by tests/renderer/StrEffectDiff.test.js.
 */

import { PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { Sparkle, transform } from './StatusChange.js';
import { raisePillar } from './Cylinder.js';

const f = Math.fround;

/** the client's game message that shakes the screen (MM_QUAKE) */
const QUAKE = 122;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** an ember: a streak rising, moving on ticks only */
export class Ember extends Sparkle {
	/**
	 * @param {object} texture
	 * @param {number[]} color
	 */
	rise(texture, color) {
		this.texture = texture;
		this.alpha = 0;
		this.maxAlpha = 180;
		this.alphaSpeed = f(180 / 20);
		this.fadeOutCnt = this.state.duration - 20;
		this.turn.MakeYRotation(rt.GetRadian(random(360)));
		this.start = transform(vec3(0, 0, random(7) + 2), this.turn.values);
		this.turn.MakeXRotation(rt.GetRadian(90));
		this.speed = f((random(50) + 20) / 60);
		this.width = f((random(60) + 30) / 10);
		this.height = f(0.2);
		this.color = color;
	}
}

/**
 * @param {number[]} light the character's light [red, green, blue]
 * @param {number[]} color the embers'
 * @param {string|null} sound played at the player as the screen shakes
 * @return {function} StrEffect's body
 */
export function berserk(light, color, sound) {
	return (effect, actor, tick) => {
		if (tick === 0) {
			actor.SendMsg(null, 127, ...light, 0, 0, 0);
			raisePillar(effect, 1, 50);
		}
		if (tick === 18) {
			rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 1, 0, 0, 0);
			if (sound) {
				rt.g_soundMgr.PlayWave(sound, 0, 0, 0, 250, 40, 1.0, 0);
			}
		}
		const at = effect.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (tick >= 16 && tick <= 108 && tick % 4 === 0) {
			const ember = effect.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), Ember);
			effect.state.currentPrimitive = ember;
			ember.state.duration = 40;
			ember.rise(rt.g_texMgr.Load('effect\\ac_center2.tga', 0, 0, 1, 0), color);
		}
	};
}

/** after the 150th tick: the character's light goes out */
export function berserkOver(effect, actor) {
	actor.SendMsg(null, 128, 0, 0, 0, 0, 0, 0);
}
