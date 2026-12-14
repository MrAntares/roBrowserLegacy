/**
 * Renderer/Effects/Rag/Maple.js
 *
 * Leaves falling round a character: maple (EF_MAPLE) and cherry blossom (EF_SAKURA), 2 ids (CRagEffect's Maple and
 * Sakura, their PP_SAKURA primitives moved by PrimSakura and drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MapleDiff.test.js checks each against
 * the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprite, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a leaf sprite every other tick for 200 ticks (the blossom's 300), 0.35 to 0.4 times the size (the
 * blossom's 0.22 to 0.27, one of its three actions), at alpha 200, starting 200 above a random spot up to 150 either
 * way round the character; each falls 0.06 to 0.15 a tick (the blossom's 0.2 or 0.3), wandering (two angles that
 * drift toward random goals, 3 degrees a tick up and 2 down; the blossom twice as far) and, once at the character's
 * feet, starts again from above. A leaf left after the effect's first ticks fades out over what is left of the effect.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine table and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite } from './SpriteEffect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Random: random(range), or 0 for none */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

/**
 * an angle drifting toward its goal (3 a tick up, 2 down, within 0 to 359), and once past it a new goal beyond
 * @param {number[]} angles [angle, goal, ...]
 * @param {number} at where the pair is in it
 */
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

export const LEAF = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb4\xdc\xc7\xb3';
export const BLOSSOM = '\xc0\xcc\xc6\xd1\xc6\xae\\sakura01';

/**
 * each id: its sprite, how fast its leaves fall (random range and scale), how big (hundredths, and 6 more at random),
 * how far they wander across and along a tick, how long leaves come, how many actions to pick from (none: the
 * first), and whether a leaf's place across is drawn before its wandering angles
 */
export const LEAVES = new Map([
	[
		EF.EF_MAPLE,
		{
			sprite: LEAF,
			speed: [4, f(0.03)],
			size: 35,
			wander: [f(0.12), f(0.15)],
			until: 200,
			actions: 0,
			acrossFirst: true
		}
	],
	[
		EF.EF_SAKURA,
		{
			sprite: BLOSSOM,
			speed: [2, f(0.1)],
			size: 22,
			wander: [f(0.24), f(0.3)],
			until: 300,
			actions: 3,
			acrossFirst: false
		}
	]
]);

/** a leaf */
export class Leaf extends EffectSprite {
	/**
	 * @param {object} at where the character is
	 * @param {object} kind of LEAVES
	 */
	fall(at, kind) {
		const s = this.state;
		this.kind = kind;
		this.speed = f((random(kind.speed[0]) + 2) * kind.speed[1]);
		s.size = f((random(6) + kind.size) / 100);
		this.at = vec3(0, 0, 0);
		if (kind.acrossFirst) {
			this.at.x = f(f(random(300) + at.x) - 150);
		}
		this.angles = [random(360), random(360), random(360), random(360)];
		if (!kind.acrossFirst) {
			this.at.x = f(f(random(300) + at.x) - 150);
		}
		this.at.y = f(at.y - 200);
		this.at.z = f(f(random(300) + at.z) - 150);
		s.alpha = 200;
		this.alphaSpeed = 0;
		this.fading = false;
		this.SetActionName(`${kind.sprite}.act`);
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetAction(kind.actions ? random(kind.actions) : 0, 36, 0);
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
		const feet = master.render.position;
		drift(this.angles, 0);
		drift(this.angles, 2);
		const at = this.at;
		at.y = f(at.y + this.speed);
		const [across, along] = this.kind.wander;
		at.x = f(at.x + f(across * sine(toInt(this.angles[0]))));
		at.z = f(at.z + f(along * sine(toInt(this.angles[2]))));
		if (at.y > feet.y) {
			at.x = f(f(feet.x + randomOrNone(300)) - 150);
			at.y = f(feet.y - 200);
			at.z = f(f(feet.z + randomOrNone(300)) - 150);
		}
		const position = this.render.position;
		position.x = at.x;
		position.y = at.y;
		position.z = at.z;
		this.fadeOut(master);
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		this.animate();
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** once it would outlast its master by more than a tick, it fades out over the master's time left */
	fadeOut(master) {
		const s = this.state;
		const left = master.state.duration - master.state.stateCnt;
		if (!this.fading && s.duration - s.stateCnt > left + 1) {
			this.fading = true;
			this.alphaSpeed = -f(s.alpha / left);
		}
		s.alpha = Math.min(s.maxAlpha, Math.max(s.minAlpha, f(this.alphaSpeed + s.alpha)));
	}

	fade() {}
}

/** the master: on its character; a leaf every other tick for 200 ticks (the blossom's 300) */
export class MapleEffect extends Effect {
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
		const tick = this.state.stateCnt;
		// (the client's: a clock this far on goes round again)
		if (tick === 99999998) {
			this.state.duration = 99999999;
			this.state.stateCnt = 0;
		}
		const kind = LEAVES.get(this.state.type);
		if (tick === 99999998 || (tick % 2 === 0 && tick < kind.until)) {
			const leaf = this.LaunchEffectPrim(PP.PP_SAKURA, vec3(0, 0, 0), Leaf);
			this.state.currentPrimitive = leaf;
			leaf.state.duration = this.state.duration;
			leaf.fall(position, kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of LEAVES.keys()) {
	registerRagEffect(id, MapleEffect);
}
