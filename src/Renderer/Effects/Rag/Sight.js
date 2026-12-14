/**
 * Renderer/Effects/Rag/Sight.js
 *
 * The Mage's Sight: EF_SIGHT, 1 id (CRagEffect's Sight, its PP_3DPARTICLE primitives moved by Prim3DParticle and
 * drawn by RenderSegmentSprites2; PoisonSmoke's puffs, drawn the same).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SightDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: every other tick, a flame (the sprite 이펙트\Sight, a frame every 3 ticks over and over) 15 out
 * from the character and 20 up, going round it 10 degrees backwards each time, and its shadow (the sprite Shadow, a
 * frame every 2 ticks) on the ground under it; for 20 ticks each, following the character, the flame shrinking from
 * 2.5 by 0.1 a tick and fading from 150 by 3, the shadow from 1.5 by 0.06 and from 120 by 1. Until its first tick a
 * new one is drawn on the character itself; one that would outlive its effect fades out with it instead.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { Puff } from './PoisonSmoke.js';

const f = Math.fround;

/** the flame's sprite (이펙트\Sight in the client's code page), and its shadow's */
const FLAME = '\xc0\xcc\xc6\xd1\xc6\xae\\Sight';
const SHADOW = 'Shadow';

/** a flame's ticks */
const LIFE = 20;

/** the two particles: sprite, height, size and its change, alpha and its change, ticks a frame */
const PARTS = [
	{ sprite: FLAME, height: -20, size: 2.5, shrink: f(-0.1), alpha: 150, fade: -3, frameTicks: 3 },
	{ sprite: SHADOW, height: 0, size: 1.5, shrink: f(-0.06), alpha: 120, fade: -1, frameTicks: 2 }
];

/** a sprite set beside the character that follows it, shrinking and fading; its animation plays over and over */
export class SightParticle extends Puff {
	/**
	 * @param {object} part one of PARTS
	 * @param {object} offset from the character
	 */
	place(part, offset) {
		const s = this.state;
		s.duration = LIFE;
		this.offset = offset;
		this.size = part.size;
		this.shrink = part.shrink;
		this.alpha = part.alpha;
		this.fading = part.fade;
		this.frameTicks = part.frameTicks;
		this.fadesWithMaster = false;
		this.SetSpriteName(`${part.sprite}.spr`);
		this.SetActionName(`${part.sprite}.act`);
		// drawn on its character, until its first tick
		const at = this.render.position;
		this.shown = { position: vec3(at.x, at.y, at.z), scale: this.size, roll: 0, color: this.colorOf(this.alpha) };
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
		const position = this.render.position;
		position.x = f(at.x + this.offset.x);
		position.y = f(at.y + this.offset.y);
		position.z = f(at.z + this.offset.z);
		this.size = f(this.size + this.shrink);
		// one that would outlive its master fades out with it, from its first tick
		const left = master.state.duration - master.state.stateCnt;
		if (!this.fadesWithMaster && s.duration - s.stateCnt > left + 1) {
			this.fadesWithMaster = true;
			this.fading = -f(this.alpha / left);
		}
		this.alpha = Math.min(254, Math.max(0, f(this.fading + this.alpha)));
		this.shown = { position: vec3(position.x, position.y, position.z), scale: this.size, roll: 0 };
		this.shown.color = this.colorOf(this.alpha);
		if (s.stateCnt % this.frameTicks === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}
}

/** the master: follows the character, setting a flame and its shadow every other tick */
export class SightEffect extends Effect {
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
		if ((this.state.stateCnt & 1) === 0) {
			const angle = toInt(f(this.state.stateCnt * -5));
			const x = f(15 * rt.ClientSine(angle));
			const z = f(-15 * rt.ClientCosine(angle));
			for (const part of PARTS) {
				const particle = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(0, 0, 0), SightParticle);
				this.state.currentPrimitive = particle;
				particle.place(part, vec3(x, part.height, z));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_SIGHT, SightEffect);

export function spriteNames() {
	return [FLAME, SHADOW].flatMap(sprite => [`${sprite}.spr`, `${sprite}.act`]);
}
