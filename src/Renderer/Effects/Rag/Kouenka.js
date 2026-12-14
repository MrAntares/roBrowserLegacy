/**
 * Renderer/Effects/Rag/Kouenka.js
 *
 * Kouenka, the Ninja's flaming petals (EF_KOUENKA), 1 id (its own CRagEffect case: SakuraFireArrow, its PP_KOUENKA
 * embers moved by PrimKouenka and drawn by RenderSegmentSprites2, and two of TexturedQuadSpin's sets of beams,
 * FanBeam.js' Beams).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/KouenkaDiff.test.js checks it against
 * the reference port of its CRagEffect case, quad by quad and triangle by triangle, frame by frame with the client's
 * sprite and sounds, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: for its first 20 ticks a petal a tick (the cherry blossom's sprite, sakura01, one of its three
 * actions, 0.31 to 0.39 times the size) 8 out from the character at a random way, rising 0.3 to 0.6 a tick and
 * wandering (Maple.js' leaves' angles, 0.15 a tick each way), from 250 dimming 3 a tick; one of the fire arrow's three
 * sounds on each of its 12th to 15th ticks; and at its first tick two sets of four beams (FanBeam.js' kind 2, the
 * second turned 22 degrees), following the character.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables and
 * its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { BLOSSOM, Leaf } from './Maple.js';
import { Beams } from './FanBeam.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Random: random(range), or 0 for none */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

/** an angle drifting toward its goal (Maple.js' leaves': 3 a tick up, 2 down, within 0 to 359) */
function drift(angles, at) {
	if (angles[at + 1] > angles[at]) {
		angles[at] = Math.min(359, f(angles[at] + 3));
		if (angles[at] > angles[at + 1]) {
			angles[at + 1] = randomOrNone(toInt(angles[at]));
		}
	} else {
		angles[at] = Math.max(0, f(angles[at] - 2));
		if (angles[at] <= angles[at + 1]) {
			angles[at + 1] = 359 - randomOrNone(toInt(angles[at]));
		}
	}
}

/** a burning petal */
export class Ember extends Leaf {
	/** @param {object} at where the character is */
	kindle(at) {
		const s = this.state;
		this.rise = f((random(3) + 2) * f(0.15));
		s.size = f((random(6) + 22) / 70);
		const way = toInt16(random(360));
		this.at = vec3(f(f(cosine(way) * 8) + at.x), at.y, f(f(sine(way) * 8) + at.z));
		this.angles = [random(360), random(360), random(360), random(360)];
		s.alpha = 250;
		this.alphaSpeed = 0;
		this.fading = false;
		this.SetSpriteName(`${BLOSSOM}.spr`);
		this.SetActionName(`${BLOSSOM}.act`);
		this.SetAction(random(3), 36, 0);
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
		drift(this.angles, 0);
		drift(this.angles, 2);
		const at = this.at;
		at.y = f(at.y - this.rise);
		s.alpha = f(s.alpha - 3);
		if (s.alpha < 3) {
			s.alpha = 0;
		}
		at.x = f(at.x + f(f(0.15) * sine(toInt(this.angles[0]))));
		at.z = f(at.z + f(f(0.15) * sine(toInt(this.angles[2]))));
		const position = this.render.position;
		[position.x, position.y, position.z] = [at.x, at.y, at.z];
		this.fadeOut(master);
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		if (!this.animate()) {
			return false;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}
}

/** the master: on its character; a petal a tick for 20 ticks, their sounds, and the beams at its first tick */
export class KouenkaEffect extends Effect {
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
		const at = this.render.position;
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		const tick = this.state.stateCnt;
		if (tick >= 12 && tick <= 15) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const wave = `effect\\EF_FireArrow${random(3) + 1}.wav`;
			rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick < 20) {
			const ember = this.LaunchEffectPrim(PP.PP_KOUENKA, vec3(0, 0, 0), Ember);
			this.state.currentPrimitive = ember;
			ember.state.duration = this.state.duration;
			ember.kindle(at);
		}
		if (tick === 0) {
			for (let set = 0; set < 2; set++) {
				const beams = this.LaunchEffectPrim(PP.PP_BASH3D, vec3(0, 0, 0), Beams);
				this.state.currentPrimitive = beams;
				beams.state.renderFlag = 1 | 4;
				beams.state.duration = this.state.duration;
				beams.burst('effect\\alpha_center.tga', set, 2, 22);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_KOUENKA, KouenkaEffect);
