/**
 * Renderer/Effects/Rag/GroundSprite.js
 *
 * A sprite on the ground under a character: Demonstration's (EF_DEMONSTRATION, left where it was cast) and the NPC
 * stops' (EF_NPC_STOP, EF_NPC_STOP2, on the character), 3 ids (CRagEffect's Demonstration and NpcStop, their
 * PP_BOTTOMSPR primitive drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GroundSpriteDiff.test.js checks every
 * id against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: one sprite (SpriteEffect's EffectSprite), in a single colour at a fixed alpha:
 * - EF_DEMONSTRATION: 1.2 times the size, alpha 200, 1 under where the character was, looping a frame every 4 ticks;
 * - EF_NPC_STOP: alpha 200 on the character, looping a frame every 4 ticks;
 * - EF_NPC_STOP2: the confining sprite at alpha 100 on the character, a frame every 12 ticks, holding its last.
 * Unlike SpriteEffect's, it is not scaled as its character fades.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite } from './SpriteEffect.js';

const f = Math.fround;

const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';

/** past the last frame, hold it */
const HOLD_LAST = 0x800;

/** each id: its sprite, size, alpha, frame rate, whether it stays where it was cast (how far under), and if held */
export const GROUND_SPRITES = new Map([
	[
		EF.EF_DEMONSTRATION,
		{
			sprite: `${EFFECT}\xb5\xa5\xb8\xf3\xbd\xba\xc6\xae\xb7\xb9\xc0\xcc\xbc\xc7`,
			size: 1.2,
			alpha: 200,
			animSpeed: 4,
			left: 1
		}
	],
	[EF.EF_NPC_STOP, { sprite: `${EFFECT}\xbd\xba\xc5\xe9`, size: 1, alpha: 200, animSpeed: 4, stop: true }],
	[EF.EF_NPC_STOP2, { sprite: `${EFFECT}cconfine`, size: 1, alpha: 100, animSpeed: 12, stop: true, held: true }]
]);

/** the sprite: on the character, or where it was cast */
export class GroundSprite extends EffectSprite {
	/**
	 * @param {object} kind of GROUND_SPRITES
	 * @param {object} at where the character is
	 */
	lay(kind, at) {
		const s = this.state;
		if (kind.stop) {
			s.renderFlag = (s.renderFlag | 512) >>> 0;
		}
		s.size = f(kind.size);
		this.spot = kind.left === undefined ? null : vec3(at.x, f(at.y - kind.left), at.z);
		s.alpha = kind.alpha;
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetActionName(`${kind.sprite}.act`);
		s.animSpeed = kind.animSpeed;
		if (kind.held) {
			s.repeatAnim = 0;
			s.pattern = HOLD_LAST;
		}
		this.SetAction(0, 16, 0);
		// what it is drawn with until its first tick
		this.shown = { position: { ...this.render.position }, scale: s.size, color: this.colorOf(s.alpha) };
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
		const position = this.render.position;
		const at = this.spot || master.render.position;
		position.x = at.x;
		position.y = at.y;
		position.z = at.z;
		this.clampAlpha();
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		this.animate();
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the next frame every animSpeed ticks; one held stays on its last (one not held would run past it) */
	animate() {
		const s = this.state;
		const render = this.render;
		if (s.stateCnt % s.animSpeed !== 0) {
			return;
		}
		const frames = this.GetActRes().FrameCount(render.previousAnimation >>> 0);
		++render.curMotion;
		if (s.repeatAnim !== 0) {
			render.curMotion = ((render.curMotion % (frames | 0)) >>> 0) | 0;
		} else if (s.pattern & HOLD_LAST && render.curMotion >>> 0 === frames) {
			--render.curMotion;
		}
	}

	fade() {}
}

/** the master: on its character; lays the sprite at its first tick */
export class GroundSpriteEffect extends Effect {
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
			const sprite = this.LaunchEffectPrim(PP.PP_BOTTOMSPR, vec3(0, 0, 0), GroundSprite);
			this.state.currentPrimitive = sprite;
			sprite.state.duration = this.state.duration;
			sprite.lay(GROUND_SPRITES.get(this.state.type), position);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function groundSpriteNames() {
	return [...GROUND_SPRITES.values()].map(kind => kind.sprite);
}

for (const id of GROUND_SPRITES.keys()) {
	registerRagEffect(id, GroundSpriteEffect);
}
