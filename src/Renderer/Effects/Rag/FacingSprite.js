/**
 * Renderer/Effects/Rag/FacingSprite.js
 *
 * A sprite left where an effect was aimed, turned to face from there to its character: EF_CHIMTO, EF_CHIMTO2,
 * EF_FVOICE and EF_WINK, 4 ids (CRagEffect's CHIMTO, its PP_CHIMTO primitive drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FacingSpriteDiff.test.js checks every
 * id against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites,
 * sounds included, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on its first tick one sprite (SpriteEffect's EffectSprite) at the effect's target point, which
 * stays there; its action one of four, by the heading from there to the character as the camera sees it.
 * - EF_CHIMTO: two and a half times the size, at alpha 200, looping a frame every 2 ticks, with a sound;
 * - EF_WINK (wink), EF_FVOICE (fvoice) and EF_CHIMTO2 (with hundred.wav): a frame every 6 ticks in each layer's own
 *   colours, once through, then held on past its last frame as the client holds it.
 * Unlike SpriteEffect's, it is not scaled as its character fades.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite, facingAction } from './SpriteEffect.js';

const f = Math.fround;

/** the client's sprite folder (이펙트) */
const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';

/** the actions facing the camera for each quarter turn of the heading */
const FACING = [2, 1, 0, 3];

/** drawn in each layer's own colours */
const LAYER_COLORS = 0x200;

/** each id: its sprite, sound (at the start), frame rate, size, alpha, and whether once through in its own colours */
export const FACING_SPRITES = new Map([
	[
		EF.EF_CHIMTO,
		{
			sprite: `${EFFECT}\xc4\xa7\xc5\xf5\xb0\xe6_`,
			sound: 'effect\\mon_\xc4\xa7\xc5\xf5\xb0\xe6.wav',
			animSpeed: 2,
			size: 2.5,
			alpha: 200
		}
	],
	[EF.EF_WINK, { sprite: `${EFFECT}wink`, animSpeed: 6, size: 1, once: true }],
	[EF.EF_FVOICE, { sprite: `${EFFECT}fvoice`, animSpeed: 6, size: 1, once: true }],
	[
		EF.EF_CHIMTO2,
		{
			sprite: `${EFFECT}\xc7\xe5\xb5\xe5\xb7\xb9\xb5\xe5\xbd\xba\xc7\xc7\xbe\xee`,
			sound: 'hundred.wav',
			animSpeed: 6,
			size: 1,
			once: true
		}
	]
]);

/** the sprite: where the effect was aimed */
export class TargetSprite extends EffectSprite {
	/**
	 * @param {object} kind of FACING_SPRITES
	 * @param {RagEffect} master
	 */
	place(kind, master) {
		const s = this.state;
		s.duration = master.state.duration;
		const target = master.state.deltaPos;
		this.target = vec3(target.x, f(target.y - 0), target.z);
		if (kind.alpha !== undefined) {
			s.alpha = kind.alpha;
		}
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetActionName(`${kind.sprite}.act`);
		s.animSpeed = kind.animSpeed;
		s.size = kind.size;
		if (kind.once) {
			s.repeatAnim = 0;
			s.pattern = (s.pattern | LAYER_COLORS) >>> 0;
		}
		s.renderFlag = (s.renderFlag | LAYER_COLORS) >>> 0;
		this.SetAction(facingAction(FACING, master), 16, 1);
		// (the client also notes how to draw it before its first tick, but it has its first in the tick it is left)
	}

	onProcess() {
		const s = this.state;
		if (!s.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const position = this.render.position;
		position.x = this.target.x;
		position.y = this.target.y;
		position.z = this.target.z;
		this.clampAlpha();
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		// one played once through stays on past its last frame
		this.animate();
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	fade() {}
}

/** the master: on its character, sounds and leaves the sprite on its first tick */
export class FacingSpriteEffect extends Effect {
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
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const kind = FACING_SPRITES.get(this.state.type);
			if (kind.sound) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				const x = f(position.x - player.x);
				rt.g_soundMgr.PlayWave(kind.sound, x, 0, f(position.z - player.z), 250, 40, 1.0, 0);
			}
			const sprite = this.LaunchEffectPrim(PP.PP_CHIMTO, vec3(0, 0, 0), TargetSprite);
			this.state.currentPrimitive = sprite;
			sprite.place(kind, this);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function facingSpriteNames() {
	return [...FACING_SPRITES.values()].map(kind => kind.sprite);
}

for (const id of FACING_SPRITES.keys()) {
	registerRagEffect(id, FacingSpriteEffect);
}
