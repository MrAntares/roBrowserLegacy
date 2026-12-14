/**
 * Renderer/Effects/Rag/ScreenFlash.js
 *
 * Rings and sparks drawn on the screen over a character (the client's PP_2DCIRCLE and PP_2DFLASH primitives, moved
 * with the character's place on the screen and drawn by Render2DCircle and Render2D's flash), and the effects made
 * of them: Over Thrust (EF_OVERTHRUST), Bash (EF_BASH), Adrenaline Rush (EF_HASTEUP), Turn Undead (EF_TURNUNDEAD),
 * Flasher (EF_FLASHER), Summon Slave (EF_SUMMONSLAVE) and Sonic Blow (EF_SONICBLOW), 7 ids (CRagEffect's
 * StoneCurseRing, Bash, HasteUp, TurnUndead, Flasher and AlphaCenterRise, and its own EF_SONICBLOW case; HasteUp's
 * circling sparkles are OrbitParticle's, Turn Undead's ring on the ground and Flasher's flash TextureSheet's).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ScreenFlashDiff.test.js checks it
 * against the reference port of its CRagEffect cases, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A ring is a circle of pieces on the screen (one every so many degrees), from its radius in to its width less;
 * while its radius is less than its width it is a disc. Its radius grows by its speed, and that by its own amount, a
 * tick. Each piece is a quarter of its texture across, the texture going round once every four pieces; it is drawn
 * over everything. It fades from its fade-out tick out by its end. A disc's whole radius is drawn, however wide.
 *
 * A spark is a thin wedge on the screen out from the character's place: its middle at the tip of the texture, its
 * edges so long, so many degrees either side of its heading. Its heading turns by its speed, slowing by its own
 * amount, and its length grows by its speed (a length below nothing turns its growth about); at a tick of its own
 * its length's speed and its turn may be set anew. It fades in at its
 * speed up to its most, and from its fade-out tick out by its end.
 *
 * What is drawn for Over Thrust: two sounds at once, and a ring of effect\alpha_center.tga 20 above the character
 * on the screen, a piece every 10 degrees, growing from nothing by 7 a tick and slowing, 10 wide, fading over its 40
 * ticks. The effect itself lasts 9999 ticks. Sonic Blow's: the second sound and the ring, lasting as long as the
 * effect, slowing to stop 40 ticks after it.
 *
 * What is drawn for Bash (none of it with the lighter effects): its sound, a disc of effect\alpha_down.tga of
 * radius 100, 40 above the character on the screen, fading in over 6 ticks to 170 and out over the last 10 of its 40;
 * and 20 sparks of alpha_center.tga about the same place, each turning 1 to 6.9 degrees a tick (slowing to a third
 * of that over its life), 0.5 to 2.9 degrees wide either side, 20 to 59 long and growing by 2 to 4.9 a tick, fading
 * in by 20 a tick to 200 and out over the last 14 of its 40 ticks. Bash finds the character on the screen by the
 * client's TransformVert, Over Thrust by Project.
 *
 * What is drawn for Adrenaline Rush: its two sounds, at once and 30 ticks on; 20 sparks 40 above the character on
 * the screen, growing from nothing by 3.8 to 5.3 a tick and turning 1 to 6.9 degrees a tick, slowing, until at their
 * 40th tick they stop growing and turn 1.5 to 2.4 degrees a tick, for 80 ticks; and four sparkles (이펙트\particle1)
 * a quarter turn apart, 7 out from the effect, circling ever faster and rising ever faster, fading over the last 10
 * of their 100 ticks. The effect lasts 300 ticks.
 *
 * What is drawn for Turn Undead: a disc of alpha_down.tga 40 above the character on the screen, closing in from a
 * radius of 370 to nothing over its 20 ticks, fading in to 130 and out over the last 10; five sparks of
 * alpha_center.tga about the same place, 350 to 379 long and shrinking by 15 to 17.9 a tick, growing back once they
 * are through nothing; Bash's sound at tick 37; and at tick 50 a ring (ring_liner.tga) lying 7 above the character,
 * growing ever faster for 15 ticks and then ever slower, fading over the last 10 of its 30 ticks. It finds the
 * character on the screen by Project.
 *
 * What is drawn for Flasher: its sound; a flash (thunder_center.bmp, 20 by 20) facing the camera 10 above the
 * character, fading in over 6 ticks to 200, dropping to 120 at tick 40 and fading over the last 10 of its 70 ticks;
 * and 20 sparks as Bash's but growing by 5 to 7.9 a tick, for 70 ticks.
 *
 * What is drawn for Summon Slave: Bash's 20 sparks (and no disc); at tick 35 it sends its character message 63.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables;
 * the random numbers are the client's, drawn in its order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { Orbiter, SPARKLE } from './OrbitParticle.js';
import { Fading } from './StatusChange.js';
import { FACES, TextureSheet } from './TextureSheet.js';

const f = Math.fround;

/** its depth and rhw on the screen: over everything */
const SCREEN_Z = 9.999999974752427e-7;
const SCREEN_RHW = 0.9999989867210388;

/** a ring on the screen */
export class ScreenRing extends Fading {
	constructor() {
		super();
		/** its radius, and how it changes: [radius, speed, accel] */
		this.radius = [0, 0, 0];
		/** how wide it is (the client's innerSize), and how many degrees a piece spans */
		this.width = 0;
		this.size = 1;
		this.arc = 36;
		/** where it is from its character, on the screen */
		this.lift = { x: 0, y: 0 };
		/** a disc, however wide its radius */
		this.filled = false;
		this.triangles = [];
	}

	/**
	 * @param {object} options the ring's texture name, duration, and any of its fields to set
	 */
	set({ texture, duration, ...fields }) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.state.duration = duration;
		Object.assign(this, fields);
		this.triangles = Array.from({ length: 2 * Math.ceil(360 / this.arc) }, () => makeStruct('RenderTriangle'));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		at.x = f(this.lift.x + master.state.tlvertX);
		at.y = f(this.lift.y + master.state.tlvertY);
		const radius = this.radius;
		radius[1] = f(radius[2] + radius[1]);
		radius[0] = f(radius[1] + radius[0]);
		this.size = this.filled || radius[0] < this.width ? radius[0] : this.width;
		this.fade();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const at = this.render.position;
		const radius = this.radius[0];
		const inner = f(radius - this.size);
		const vertex = (size, degrees, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			result.x = f(at.x + f(size * rt.g_angleTables[1508 + degrees]));
			result.y = f(at.y - f(size * rt.g_angleTables[786 + degrees]));
			result.z = SCREEN_Z;
			result.rhw = SCREEN_RHW;
			result.diffuse = this.argb;
			result.u = u;
			result.v = v;
			return result;
		};
		let count = 0;
		let u = 0;
		const last = f(360 - this.arc);
		for (let angle = 0; angle <= last; angle = f(angle + this.arc)) {
			const from = toInt(angle);
			const to = toInt(f(angle + this.arc));
			const across = f(u + 0.25);
			for (const vertices of [
				[vertex(inner, from, u, 1), vertex(radius, to, across, 0), vertex(radius, from, u, 0)],
				[vertex(inner, from, u, 1), vertex(inner, to, across, 1), vertex(radius, to, across, 0)]
			]) {
				const triangle = this.triangles[count++];
				triangle.vertices = vertices;
				triangle.texture = this.texture;
				rt.g_renderer.SubmitTriangle(triangle, 1);
			}
			u = across >= 1 ? 0 : across;
		}
	}
}

/** a spark on the screen: a thin wedge out from the character's place, turning */
export class ScreenSpark extends Fading {
	constructor() {
		super();
		/** its heading [angle, speed, accel], its length [length, speed], and half how wide it opens */
		this.heading = [0, 0, 0];
		this.length = [0, 0];
		this.spread = 0;
		this.lift = { x: 0, y: 0 };
		/** at a tick, a new length speed and heading [speed, accel] */
		this.change = null;
		this.triangle = makeStruct('RenderTriangle');
	}

	/**
	 * @param {object} options the spark's texture name, duration, and any of its fields to set
	 */
	set({ texture, duration, ...fields }) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.state.duration = duration;
		Object.assign(this, fields);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		at.x = f(this.lift.x + master.state.tlvertX);
		at.y = f(this.lift.y + master.state.tlvertY);
		const [heading, length] = [this.heading, this.length];
		if (this.change && this.state.stateCnt === this.change.at) {
			length[1] = this.change.length;
			[heading[1], heading[2]] = this.change.heading;
		}
		if (length[0] < 0) {
			length[1] = f(length[1] * -1);
			length[0] = 0;
		}
		heading[1] = f(heading[2] + heading[1]);
		heading[0] = f(heading[1] + heading[0]);
		length[0] = f(length[1] + length[0]);
		this.fade();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const at = this.render.position;
		const length = this.length[0];
		const vertex = (x, y, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			result.x = x;
			result.y = y;
			result.z = SCREEN_Z;
			result.rhw = SCREEN_RHW;
			result.diffuse = this.argb;
			result.u = u;
			result.v = v;
			return result;
		};
		const edge = (angle, u) => {
			const degrees = toInt(angle);
			return vertex(
				f(f(length * rt.ClientCosine(degrees)) + at.x),
				f(at.y - f(length * rt.ClientSine(degrees))),
				u,
				1
			);
		};
		const triangle = this.triangle;
		triangle.vertices = [
			vertex(at.x, at.y, 0.5, 0),
			edge(f(this.heading[0] - this.spread), 1),
			edge(f(this.heading[0] + this.spread), 0)
		];
		triangle.texture = this.texture;
		rt.g_renderer.SubmitTriangle(triangle, 1);
	}
}

/** a wave, played where the effect is */
function sound(effect, name) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** per id, what the effect does at a tick */
/** Bash's 20 sparks flying out over the character, 40 ticks each */
function bashSparks(effect) {
	for (let index = 0; index < 20; index++) {
		const heading = random(360);
		const turn = f((random(60) + 10) / 10);
		const spread = f((random(25) + 5) / 10);
		const length = random(40) + 20;
		const growth = f((random(30) + 20) / 10);
		effect.spark({
			texture: 'EFFECT\\alpha_center.tga',
			duration: 40,
			lift: { x: 0, y: -40 },
			heading: [heading, turn, f(-f(turn / 40) / 1.5)],
			spread,
			length: [length, growth],
			alpha: 0,
			maxAlpha: 200,
			alphaSpeed: 20,
			fadeOutCnt: 40 - toInt(40 / 3)
		});
	}
}

/**
 * Signum Crucis's flash at its 30th tick, under its cross (StrEffect's body): a disc fading in over the character and
 * 20 sparks turning about it, slowing, and growing out for good (the client's Signum)
 */
export function signum(effect, actor, tick) {
	if (tick !== 30) {
		return;
	}
	const ring = effect.LaunchEffectPrim(PP.PP_2DCIRCLE, vec3(0, 0, 0), ScreenRing);
	effect.state.currentPrimitive = ring;
	ring.set({
		texture: 'effect\\alpha_down.tga',
		duration: 40,
		filled: true,
		lift: { x: 0, y: -40 },
		radius: [100, 0, 0],
		alpha: 0,
		maxAlpha: 170,
		alphaSpeed: f(170 / 6),
		fadeOutCnt: 40 - toInt(40 / 3)
	});
	for (let index = 0; index < 20; index++) {
		const heading = random(360);
		const turn = f((random(60) + 10) / 10);
		const spread = f((random(25) + 15) / 10);
		const length = random(60) + 30;
		const growth = f((random(35) + 95) / 10);
		const spark = effect.LaunchEffectPrim(PP.PP_2DFLASH, vec3(0, 0, 0), ScreenSpark);
		effect.state.currentPrimitive = spark;
		spark.set({
			texture: 'EFFECT\\alpha_center.tga',
			duration: 35,
			lift: { x: 0, y: -40 },
			heading: [heading, turn, f(-f(turn / 35) / 1.5)],
			spread,
			length: [length, growth],
			alpha: 0,
			maxAlpha: 200,
			alphaSpeed: 20
		});
	}
}

const SCRIPTS = new Map([
	// Haste Up (Adrenaline Rush): two sounds, 20 sparks growing out and then turning faster, and four sparkles circling
	// up about the character, ever faster
	[
		EF.EF_HASTEUP,
		(effect, tick) => {
			if (tick === 0) {
				effect.state.duration = 300;
				sound(effect, 'effect\\black_adrenalinerush_a.wav');
			}
			if (tick === 30) {
				sound(effect, 'effect\\black_adrenalinerush_b.wav');
			}
			if (tick !== 0) {
				return;
			}
			for (let index = 0; index < 20; index++) {
				const heading = random(360);
				const turn = f((random(60) + 10) / 10);
				const slowing = f(-f(turn / 80) / 1.5);
				const spread = f((random(25) + 5) / 10);
				const growth = f((random(20) + 50) / 13);
				const after = f((random(10) + 15) / 10);
				effect.spark({
					texture: 'EFFECT\\alpha_center.tga',
					duration: 80,
					lift: { x: 0, y: -40 },
					heading: [heading, turn, slowing],
					spread,
					length: [0, growth],
					change: { at: 40, length: 0, heading: [after, 0] }
				});
			}
			for (let index = 0; index < 4; index++) {
				effect.orbiter({
					sprite: SPARKLE,
					duration: 100,
					radius: [7, 0, 0],
					rise: [f(-0.1), f(-0.002)],
					heading: [index * 90, f(f(tick * f(0.2)) + f(0.3)), f(0.2)],
					size: f(1.2),
					fadeOutCnt: 100 - toInt(100 / 10)
				});
			}
		}
	],
	// Bash: a disc fading in over the character, and 20 sparks flying out
	[
		EF.EF_BASH,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			sound(effect, 'effect\\EF_Bash.wav');
			effect.ring({
				texture: 'effect\\alpha_down.tga',
				duration: 40,
				filled: true,
				lift: { x: 0, y: -40 },
				radius: [100, 0, 0],
				alpha: 0,
				maxAlpha: 170,
				alphaSpeed: f(170 / 6),
				fadeOutCnt: 40 - 10
			});
			bashSparks(effect);
		}
	],
	// Summon Slave: Bash's sparks, and at tick 35 a word to the character (its message 63)
	[
		EF.EF_SUMMONSLAVE,
		(effect, tick) => {
			if (tick === 0) {
				bashSparks(effect);
			} else if (tick === 35) {
				effect.state.parent.SendMsg(null, 63, 0, 0, 0, 0, 0, 0);
			}
		}
	],
	// Turn Undead: a disc closing in on the character, five sparks, and at tick 50 a ring growing about it
	[
		EF.EF_TURNUNDEAD,
		(effect, tick) => {
			if (tick === 37) {
				sound(effect, 'effect\\EF_Bash.wav');
			}
			const at = effect.render.position;
			const actor = effect.state.parent.render.position;
			if (tick === 0) {
				effect.ring({
					texture: 'effect\\alpha_down.tga',
					duration: 20,
					filled: true,
					lift: { x: 0, y: -40 },
					radius: [370, -f(370 / 20), 0],
					alpha: 0,
					maxAlpha: 130,
					alphaSpeed: f(130 / 6),
					fadeOutCnt: 20 - 10
				});
				for (let index = 0; index < 5; index++) {
					const heading = random(360);
					const turn = f((random(60) + 10) / 10);
					const spread = f((random(25) + 5) / 10);
					const length = random(30) + 350;
					const growth = f(-(random(30) + 150) / 10);
					effect.spark({
						texture: 'EFFECT\\alpha_center.tga',
						duration: 20,
						lift: { x: 0, y: -40 },
						heading: [heading, turn, f(-f(turn / 20) / 1.5)],
						spread,
						length: [length, growth],
						alpha: 0,
						maxAlpha: 150,
						alphaSpeed: 15,
						fadeOutCnt: 20 - toInt(20 / 3)
					});
				}
			}
			[at.x, at.y, at.z] = [actor.x, actor.y, actor.z];
			if (tick === 50) {
				const sheet = effect.sheet('effect\\ring_liner.tga', 30);
				sheet.roll = 90;
				sheet.widthSpeed = 1.5;
				sheet.heightSpeed = 1.5;
				sheet.offset = vec3(0, -7, 0);
				sheet.widthAccel = f(1.5 / 10);
				sheet.heightAccel = f(1.5 / 10);
				sheet.alpha = 150;
				sheet.fadeAt = 30 - 10;
				const slowing = f(-0.5 / 15);
				sheet.change = { at: 15, width: [0.5, slowing], height: [0.5, slowing] };
			}
		}
	],
	// Flasher: a flash facing the camera over the character, and 20 sparks flying out
	[
		EF.EF_FLASHER,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			sound(effect, 'effect\\hunter_flasher.wav');
			const flash = effect.sheet('effect\\thunder_center.bmp', 70);
			flash.pattern = FACES;
			flash.state.renderFlag = (flash.state.renderFlag | 2) >>> 0;
			flash.offset = vec3(0, -10, 0);
			flash.width = 20;
			flash.height = 20;
			flash.alpha = 0;
			flash.maxAlpha = 200;
			flash.alphaSpeed = f(200 / 6);
			flash.cycle = [
				[40, 120, 200],
				[100, 0, 80]
			];
			flash.fadeAt = 70 - 10;
			for (let index = 0; index < 20; index++) {
				const heading = random(360);
				const turn = f((random(60) + 10) / 10);
				const spread = f((random(25) + 5) / 10);
				const length = random(40) + 20;
				const growth = f((random(30) + 50) / 10);
				effect.spark({
					texture: 'EFFECT\\alpha_center.tga',
					duration: 70,
					lift: { x: 0, y: -40 },
					heading: [heading, turn, f(-f(turn / 70) / 1.5)],
					spread,
					length: [length, growth],
					alpha: 0,
					maxAlpha: 200,
					alphaSpeed: 20,
					fadeOutCnt: 70 - toInt(70 / 3)
				});
			}
		}
	],
	// Over Thrust: a ring over the character
	[
		EF.EF_OVERTHRUST,
		(effect, tick) => {
			if (tick !== 0) {
				return;
			}
			effect.state.duration = 9999;
			stoneCurseRing(effect, 40);
		}
	],
	// Sonic Blow: the ring, as long as the effect
	[
		EF.EF_SONICBLOW,
		(effect, tick) => {
			if (tick === 0) {
				stoneCurseRing(effect, effect.state.duration);
			}
		}
	]
]);

/**
 * Over Thrust's and Sonic Blow's: the sound, and a ring 20 over the character growing by 7 a tick, slowing to stop
 * 40 ticks after its end
 * @param {ScreenFlashEffect} effect
 * @param {number} duration
 */
function stoneCurseRing(effect, duration) {
	sound(effect, 'effect\\EF_StoneCurse.wav');
	const speed = 7;
	const slowing = -f(speed / (duration + 40));
	effect.ring({
		texture: 'effect\\alpha_center.tga',
		duration,
		lift: { x: 0, y: -20 },
		arc: 10,
		width: 10,
		radius: [0, speed, f(slowing + slowing)],
		fadeOutCnt: 0
	});
}

/** the first sound of each id, at once */
const SOUNDS = new Map([[EF.EF_OVERTHRUST, 'effect\\black_overthrust.wav']]);

/** the ids that find their character on the screen by TransformVert (the others project it) */
const TRANSFORMED = new Set([EF.EF_BASH]);

/** the master: where its character is on the screen, and its id's rings */
export class ScreenFlashEffect extends Effect {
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
		// (Bash draws nothing with the lighter effects)
		if (this.state.type === EF.EF_BASH && rt.g_serviceOptions.Get(229) != 0) {
			++this.state.stateCnt;
			return this.state.stateCnt < this.state.duration;
		}
		if (this.state.stateCnt === 0 && SOUNDS.has(this.state.type)) {
			sound(this, SOUNDS.get(this.state.type));
		}
		const camera = rt.g_modeMgr.GetGameMode().camera;
		if (TRANSFORMED.has(this.state.type)) {
			const screen = rt.TransformVert(camera.frame.view, actor.render.position);
			this.state.tlvertX = screen.x;
			this.state.tlvertY = screen.y;
		} else {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(actor.render.position, camera.frame.view.values, vertex);
			this.state.tlvertX = vertex.x;
			this.state.tlvertY = vertex.y;
		}
		SCRIPTS.get(this.state.type)(this, this.state.stateCnt);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/**
	 * @param {object} options as ScreenRing's set
	 * @return {ScreenRing}
	 */
	ring(options) {
		const ring = this.LaunchEffectPrim(PP.PP_2DCIRCLE, vec3(0, 0, 0), ScreenRing);
		this.state.currentPrimitive = ring;
		ring.set(options);
		return ring;
	}

	/**
	 * @param {object} options as Orbiter's set
	 * @return {Orbiter}
	 */
	orbiter(options) {
		const particle = this.LaunchEffectPrim(PP.PP_3DPARTICLEORBIT, vec3(0, 0, 0), Orbiter);
		this.state.currentPrimitive = particle;
		particle.set(options);
		return particle;
	}

	/**
	 * a flat sheet (TextureSheet) about the effect
	 * @param {string} texture
	 * @param {number} duration
	 * @return {TextureSheet}
	 */
	sheet(texture, duration) {
		const sheet = this.LaunchEffectPrim(PP.PP_3DTEXTURE, vec3(0, 0, 0), TextureSheet);
		this.state.currentPrimitive = sheet;
		sheet.state.duration = duration;
		sheet.show([texture]);
		return sheet;
	}

	/**
	 * @param {object} options as ScreenSpark's set
	 * @return {ScreenSpark}
	 */
	spark(options) {
		const spark = this.LaunchEffectPrim(PP.PP_2DFLASH, vec3(0, 0, 0), ScreenSpark);
		this.state.currentPrimitive = spark;
		spark.set(options);
		return spark;
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, ScreenFlashEffect);
}
