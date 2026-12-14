/**
 * Renderer/Effects/Rag/ScreenHit.js
 *
 * Hit sparks drawn flat on the screen over a character: EF_HIT2 (a burst of eight), EF_HIT5 and EF_HIT6 (two
 * crossed flashes), Napalm Vulcan's (EF_NAPALMVALCAN, only its sounds), Napalm Beat's explosions (EF_NAPALMBEAT)
 * and a sand storm blown across the screen (EF_SANDWIND): 6 ids (CRagEffect's Hit2, Hit5, Hit6, NapalmFragments and
 * SandScatter, their PP_2DTEXTURE pictures moved by Move2DPrimitive and drawn by Render2DPrimitive; Endure's pictures).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ScreenHitDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, 20 above the character's place on the screen (followed tick by tick), with the effect's sound:
 * - EF_HIT2: eight sparks (effect\lens1.tga and lens2.tga in turn) every 45 degrees, each up to 15 degrees off,
 *   0 to 4 out; each stands on its place turned along its heading, flying out at 0.5 to 4.9 a tick and slowing to a
 *   stop, narrowing from 5 to 19 wide to nothing and growing ever faster from 20 to 39 long, for 10 to 29 ticks,
 *   fading in over 8;
 * - EF_HIT5 and EF_HIT6: two flashes of lens2 crossed at a random angle, spinning back and slowing, narrowing to
 *   nothing and growing ever faster, for 17 ticks, fading out over the last 9 (EF_HIT6's smaller);
 * - EF_NAPALMVALCAN: no pictures (the client's Hit2 draws only on its effect's first tick, and Napalm Vulcan calls
 *   it later), the Napalm Beat sound on ticks 20, 30, 40, 50 and 60;
 * - EF_NAPALMBEAT: an explosion each tick for its first 15 (with the Napalm Beat sound on the first), 10 to 59 from
 *   the character's place in a random direction, 20 to 59 across, fading in over 10, its 8 pictures (effect\폭발1.TGA
 *   to 폭발8.TGA) played once through, two ticks each;
 * - EF_SANDWIND: a grain of sand (effect\sand1.bmp, 30 across, half bright) every other tick for its first 60, from
 *   a random place up and to the left, blown down and to the right at 2.6 to 5.59 a tick, its heading wandering by up
 *   to 8 degrees every 10 to 19 ticks, for up to 99 ticks less than its effect, fading out over its last third.
 * The pictures move on ticks only.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: EF_HIT2's sparks', each its time, heading, speed, width, length and how far out it starts; the
 * flashes' angle, then each its width and length; each explosion's distance, direction and size; each grain's time,
 * speed, heading, place and first wander, then its next wanders.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { ScreenPicture } from './Endure.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the flashes' sizes: random widths and lengths (so many over the least), and how fast they grow */
const FLASHES = {
	big: { widths: 5, width: 20, heights: 10, height: 30, growth: 2.5 },
	small: { widths: 5, width: 10, heights: 5, height: 15, growth: 1.7000000476837158 }
};

/** each id: its sound, and its pictures (burst or flash), or its sounds on later ticks */
export const SCREEN_HITS = new Map([
	[EF.EF_HIT2, { sound: 'effect\\EF_hit2.wav', burst: true }],
	[EF.EF_HIT5, { sound: 'effect\\EF_hit5.wav', flash: FLASHES.big }],
	[EF.EF_HIT6, { sound: 'effect\\EF_hit6.wav', flash: FLASHES.small }],
	[EF.EF_NAPALMVALCAN, { later: [20, 30, 40, 50, 60], sound: 'effect\\EF_NapalmBeat.wav' }],
	[EF.EF_NAPALMBEAT, { sound: 'effect\\EF_NapalmBeat.wav', fragments: 15 }],
	[EF.EF_SANDWIND, { grains: 60 }]
]);

/** Napalm Beat's explosion, 폭발1.TGA to 폭발8.TGA */
const EXPLOSION = Array.from({ length: 8 }, (_, index) => `effect\\\xc6\xf8\xb9\xdf${index + 1}.TGA`);

/**
 * EF_HIT2's burst of eight sparks, each picture over the effect's screen point (its master.screen)
 * (CRagEffect::Hit2's first tick, but for its sound)
 * @param {RagEffect} effect
 * @param {boolean} pale the paler sparks (Hit2's option)
 */
export function sparkBurst(effect, pale) {
	let index = 0;
	for (let degree = 0; degree < 360; degree = f(degree + 45), ++index) {
		const spark = effect.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), HitSpark);
		effect.state.currentPrimitive = spark;
		const texture = rt.g_texMgr.Load(index % 2 === 0 ? 'effect\\lens1.tga' : 'effect\\lens2.tga', 0, 0, 1, 0);
		spark.spark(degree, texture, pale);
	}
}

/** a spark or a flash */
export class HitSpark extends ScreenPicture {
	/**
	 * one of the burst's sparks
	 * @param {number} degree its direction from the middle
	 * @param {object} texture
	 * @param {boolean} pale the paler kind (less red and green)
	 */
	spark(degree, texture, pale) {
		const s = this.state;
		this.texture = texture;
		this.anchored = true;
		s.duration = random(20) + 10;
		const heading = f(f(degree - 15) + random(30));
		this.roll = heading;
		this.heading = heading;
		this.speed = f((random(45) + 5) / 10);
		this.accel = f(-f(this.speed / s.duration) * rt.g_depthAverageHalf);
		this.width = random(15) + 5;
		this.height = random(20) + 20;
		this.widthSpeed = -f(this.width / s.duration);
		this.heightSpeed = 1.5;
		this.heightAccel = 0.25;
		const spread = random(5);
		this.start.x = f(rt.ClientSine(toInt(degree)) * spread);
		this.start.y = f(f(rt.ClientCosine(toInt(degree)) * -spread) - 20);
		if (pale) {
			this.color = [120, 120, 255];
		}
		this.alpha = 0;
		this.alphaSpeed = f(this.maxAlpha * 0.125);
	}

	/**
	 * one of the two flashes
	 * @param {number} angle its turn
	 * @param {object} texture
	 * @param {object} size one of FLASHES
	 */
	flash(angle, texture, size) {
		const s = this.state;
		this.texture = texture;
		s.duration = 17;
		this.start.y = -20;
		this.roll = angle;
		this.rollSpeed = -5;
		this.rollAccel = f(-f(this.rollSpeed / s.duration) / 1.5);
		this.width = random(size.widths) + size.width;
		this.height = random(size.heights) + size.height;
		this.widthSpeed = -f(this.width / s.duration);
		this.heightSpeed = size.growth;
		this.heightAccel = 0.5;
		this.fadeOutCnt = s.duration - toInt(s.duration / 2);
	}

	/**
	 * one of Napalm Beat's fragments: an explosion played once through somewhere round the character
	 * @param {Array<object>} textures
	 */
	fragment(textures) {
		const s = this.state;
		s.duration = 30;
		const distance = random(50) + 10;
		const angle = random(360);
		this.start.x = f(rt.ClientSine(angle) * distance);
		this.start.y = f(f(rt.ClientCosine(angle) * -distance) - 20);
		const size = random(40) + 20;
		this.width = size;
		this.height = size;
		this.alpha = 0;
		this.alphaSpeed = f(this.maxAlpha / 10);
		// (it has played its pictures through before then)
		this.fadeOutCnt = s.duration - toInt(s.duration / 3);
		this.animSpeed = 2;
		this.textures = textures;
		this.texture = textures[0];
	}

	/**
	 * a grain of the sand storm, blown across the screen
	 * @param {object} texture
	 * @param {number} duration its master's
	 */
	grain(texture, duration) {
		const s = this.state;
		this.texture = texture;
		this.wanders = true;
		s.duration = duration - random(100);
		this.speed = f((random(300) + 260) / 100);
		this.heading = random(15) + 130;
		this.width = 30;
		this.height = 30;
		this.start.x = random(640) - 500;
		this.start.y = random(50) - 240;
		this.chCnt = toUint32(random(10) + 10);
		this.alpha = 128;
		this.fadeOutCnt = s.duration - toInt(s.duration / 3);
	}
}

/** the master: keeps the character's place on the screen, setting its pictures off on its first tick */
export class ScreenHitEffect extends Effect {
	constructor(...args) {
		super(...args);
		this.screen = { x: 0, y: 0 };
	}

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
		const hit = SCREEN_HITS.get(this.state.type);
		const position = this.render.position;
		if (hit.fragments || hit.grains) {
			this.follow(actor);
			this.scatter(hit);
		} else if (hit.later) {
			if (hit.later.includes(this.state.stateCnt)) {
				position.x = actor.render.position.x;
				position.y = actor.render.position.y;
				position.z = actor.render.position.z;
				this.sound(hit.sound);
				this.follow(actor);
			}
		} else {
			this.follow(actor);
			if (this.state.stateCnt === 0) {
				// from where the effect began: it never follows its character in the world
				this.sound(hit.sound);
				this.setOff(hit);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** the character's place on the screen */
	follow(actor) {
		const onScreen = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, cameraView().values, onScreen);
		this.screen = { x: onScreen.x, y: onScreen.y };
	}

	sound(name) {
		const position = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(name, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
	}

	/** the burst's sparks, or the two flashes */
	setOff(hit) {
		if (hit.burst) {
			sparkBurst(this, false);
			return;
		}
		const angle = random(360);
		for (const turn of [angle, angle + 90]) {
			this.launch().flash(turn, rt.g_texMgr.Load('effect\\lens2.tga', 0, 0, 1, 0), hit.flash);
		}
	}

	/** Napalm Beat's fragments, one a tick for its first 15; the sand storm's grains, every other tick for its first 60 */
	scatter(hit) {
		const tick = this.state.stateCnt;
		if (hit.fragments) {
			if (tick >= hit.fragments) {
				return;
			}
			if (tick === 0) {
				this.sound(hit.sound);
			}
			this.launch().fragment(EXPLOSION.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0)));
			return;
		}
		if (tick < hit.grains && tick % 2 === 0) {
			this.launch().grain(rt.g_texMgr.Load('effect\\sand1.bmp', 0, 0, 1, 0), this.state.duration);
		}
	}

	launch() {
		const picture = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), HitSpark);
		this.state.currentPrimitive = picture;
		return picture;
	}
}

for (const id of SCREEN_HITS.keys()) {
	registerRagEffect(id, ScreenHitEffect);
}
