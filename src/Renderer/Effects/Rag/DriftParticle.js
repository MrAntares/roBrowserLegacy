/**
 * Renderer/Effects/Rag/DriftParticle.js
 *
 * Sprite particles drifting from their master (the client's PP_3DPARTICLE primitive, moved by Prim3DParticle and
 * drawn by RenderSegmentSprites2), and the effects made of them: Blessing (EF_BLESSING) and Sightrasher
 * (EF_SIGHTRASHER), snow (EF_SNOW, its PP_3DPARTICLE_NOMASTER flakes, moved by Prim3DParticleNoMaster, keep to
 * where they were let go), Aqua Benedicta (EF_AQUA), chimney smoke (EF_SMOKE), the poison hit (EF_POISONHIT), Dark
 * Breath (EF_DARKBREATH), Venom Dust's sparks (EF_VENOMDUST2), Ruwach (EF_RUWACH), Sight's ring of fire
 * (EF_SIGHT2), the dragon's smoke (EF_DRAGONSMOKE) and the thunderstorm's cloud (EF_THUNDERSTORM2): 12 ids
 * (CRagEffect's Blessing, Sightrasher and Snow, and nine of its own cases).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/DriftParticleDiff.test.js checks it
 * against the reference port of its CRagEffect cases, sprite by sprite and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A particle is a sprite at a place of its own from its master, moving forward along its heading at its speed,
 * which changes by its own amount a tick (or by so much along each axis, which changes too, both set anew at a tick
 * of its own); its size and roll change too. It plays its sprite's frames, one every so
 * many ticks, over and over (or once, and it is over). Its alpha goes by its speed up to its most (or, pulsing, back and forth between none
 * and its most until it fades out); from its fade-out tick it fades out by its end, and one that would outlast its
 * effect fades to end with it. Its size on the screen follows its character's pulse.
 *
 * What is drawn for Blessing: its sound; a pale blue disc (effect\alpha_down.tga) of radius 10 lying under the
 * character, fading in to 100 over 30 ticks and out over its last 30; every 3 ticks up to the 9th, the blessing's
 * sprite (이펙트\축복) 25 above the character, each fainter (200, less 6 a tick of its start), playing a frame every 2
 * ticks for as long as the effect; and every 4 ticks a small sparkle (이펙트\particle6) 2 to 8 out and 25 up, rising
 * at 0.2 to 0.39 a tick, slowing by half over its 80 ticks, pulsing in and out by 25.4 a tick, fading over its last 16.
 * All follow the character.
 *
 * What is drawn for Sightrasher: Sight on the character (a message to it) and its sound; every 5 ticks up to the 15th
 * eight fire sprites (이펙트\Sight) a ring about the effect, 20 above it (less a third of a tick of their start),
 * 5 out (and 1 more each time), flying straight out at 1 a tick until their 35th tick from the effect's start, then
 * at half that, turning; smaller and fainter each time, fading out over their last 20; each with its shadow
 * (Shadow) on the ground under it. At the 10th tick a yellow ring spreading out from the effect.
 *
 * What is drawn for snow: while more than 160 ticks of the effect are left, each tick two snowflakes
 * (이펙트\ef_snow) about the player, somewhere up to 300 out every way and 100 above the ground (and as far again as
 * the player is above it), falling at 0.5 a tick for 320 ticks, 0.5 to 0.78 across, fading in over 10 ticks and out
 * over their last 64. The effect keeps to the player.
 *
 * What is drawn for Aqua Benedicta: its sound, and the holy water sprite (이펙트\성수뜨기) 20 above the character,
 * a frame every 2 ticks, once through. For the chimney smoke: 1 to 4 puffs (이펙트\굴뚝연기) 9 above the character,
 * 1.5 across, each rising its own way (75 to 104 degrees from flat, any way round) at 0.3 to 0.5 a tick, rolling 0.75
 * a tick, fading out over the last third of the effect. Both keep to the character. For the poison hit: the poison
 * sprite (이펙트\PoisonHit), 1.5 across, in its own colours, a frame every 2 ticks, once through; its effect counts
 * frames with no clock tick too (the client's idle list). For Dark Breath: its sprite (이펙트\DarkBreath) 20 above
 * where the effect began, red, 0.8 across, a frame a tick, for 65 ticks, fading out over its last 5. For Venom Dust's
 * sparks: every 5 ticks a spark (이펙트\particle3) 0.8 across, rolling 3 a tick, shooting up at 0.25 to 0.49 a tick
 * and slowing by half over its 10 ticks, from 70 bright brightening 25.4 a tick, fading out over its last 2.
 * For Ruwach: every 3 ticks a light (이펙트\particle2) 15 out round the character (turning 5 degrees each 1.3
 * ticks), 10 up, 3 across and shrinking 0.1 a tick, from 250 bright dimming 3 a tick, for 25 ticks (fading out over
 * the last 6), with its shadow under it (1.5 across, shrinking 0.06 a tick, from 150 dimming 2.5 a tick). For Sight's
 * ring: every 2 ticks a flame (이펙트\Sight) 15 out round the character (5 degrees further each tick), 20 up, 2.5
 * across and shrinking 0.1 a tick, from 50 bright dimming 3 a tick, a frame every 3 ticks, for 20 ticks. Both keep
 * to the character. The dragon's smoke: one chimney puff, from the effect's own offset, for as long as the effect.
 * The thunderstorm's: its sound and its sprite (이펙트\썬더스톰) 4.5 over the character, 2.5 across, in its own
 * colours, a frame every 2 ticks, over and over, for as long as the effect, following it.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices; the random
 * numbers are the client's, drawn in its order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { Ripple } from './Ripple.js';
import { SplineParticle } from './SplineParticle.js';
import { transform } from './StatusChange.js';

const f = Math.fround;

/** 이펙트\축복 */
export const BLESSING = '\xc0\xcc\xc6\xd1\xc6\xae\\\xc3\xe0\xba\xb9';

/** 이펙트\Sight, and the shadow under it */
export const SIGHT = '\xc0\xcc\xc6\xd1\xc6\xae\\Sight';
export const SHADOW = 'Shadow';

/** 이펙트\particle6 */
export const SPARKLE6 = '\xc0\xcc\xc6\xd1\xc6\xae\\particle6';

/** 이펙트\성수뜨기 (Aqua Benedicta's holy water) */
export const HOLY_WATER = '\xc0\xcc\xc6\xd1\xc6\xae\\\xbc\xba\xbc\xf6\xb6\xdf\xb1\xe2';

/** 이펙트\굴뚝연기 (chimney smoke) */
export const CHIMNEY_SMOKE = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb1\xbc\xb6\xd2\xbf\xac\xb1\xe2';

/** 이펙트\PoisonHit */
export const POISON_HIT = '\xc0\xcc\xc6\xd1\xc6\xae\\PoisonHit';

/** 이펙트\썬더스톰 (the thunderstorm) */
export const THUNDERSTORM = '\xc0\xcc\xc6\xd1\xc6\xae\\\xbd\xe3\xb4\xf5\xbd\xba\xc5\xe8';

/** 이펙트\DarkBreath, 이펙트\particle3 */
export const DARK_BREATH = '\xc0\xcc\xc6\xd1\xc6\xae\\DarkBreath';
export const SPARKLE3 = '\xc0\xcc\xc6\xd1\xc6\xae\\particle3';

/** 이펙트\particle2 */
export const SPARKLE2 = '\xc0\xcc\xc6\xd1\xc6\xae\\particle2';

/** the ids that count frames with no clock tick too (the client's idle list) */
const IDLE = new Set([EF.EF_POISONHIT]);

/** 이펙트\ef_snow */
export const SNOWFLAKE = '\xc0\xcc\xc6\xd1\xc6\xae\\ef_snow';

/** a particle drifting from its master */
export class Drifter extends SplineParticle {
	constructor() {
		super();
		/** where it starts from its master (or from where it was let go, home), and how far it has moved */
		this.home = null;
		this.lift = vec3(0, 0, 0);
		this.moved = vec3(0, 0, 0);
		/** its speed along its heading [speed, accel], its size's speed */
		this.speed = [0, 0];
		this.growth = 0;
		this.rollSpeed = 0;
		this.heading = new Matrix();
		/** or so far a tick along each axis, changing by its accel (the client's pattern 0x400) */
		this.velocity = null;
		this.accel = vec3(0, 0, 0);
		/** at a tick, a new velocity and accel: { at, velocity, accel } */
		this.change = null;
		this.maxAlpha = 254;
		this.fadeOutCnt = -1;
		/** its alpha goes back and forth between none and its most (the client's pattern 0x80) */
		this.pulses = false;
		/** a frame every so many ticks */
		this.animSpeed = 4;
		/** it plays its frames once, and is over (the client's repeatAnim 0) */
		this.once = false;
		/** it is drawn in its sprite's own colours (the client's pattern 0x200) */
		this.ownColors = false;
	}

	/**
	 * @param {object} options its sprite's name, duration, colour [red, green, blue], render flags to add, and any of
	 * its fields to set
	 */
	set({ sprite, duration, size = 1, color = [255, 255, 255], flags = 0, ...fields }) {
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
		this.state.duration = duration;
		this.state.size = size;
		this.state.color = color;
		this.state.renderFlag |= flags;
		Object.assign(this, fields);
		this.trail(1);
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
		const home = this.home || master.render.position;
		if (this.change && s.stateCnt === this.change.at) {
			this.velocity = vec3(this.change.velocity.x, this.change.velocity.y, this.change.velocity.z);
			this.accel = this.change.accel;
		}
		const speed = this.speed;
		speed[0] = f(speed[0] + speed[1]);
		let step;
		if (this.velocity) {
			const { velocity, accel } = this;
			this.velocity = vec3(f(velocity.x + accel.x), f(velocity.y + accel.y), f(velocity.z + accel.z));
			step = this.velocity;
		} else {
			step = transform(vec3(0, 0, speed[0]), this.heading.values);
		}
		this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
		this.roll = f(this.roll + this.rollSpeed);
		s.size = f(s.size + this.growth);
		const at = this.render.position;
		at.x = f(f(home.x + this.lift.x) + this.moved.x);
		at.y = f(f(home.y + this.lift.y) + this.moved.y);
		at.z = f(f(home.z + this.lift.z) + this.moved.z);
		this.fade();
		this.shift();
		if (s.stateCnt % this.animSpeed === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			if (this.once && this.render.curMotion + 1 === frames) {
				return false;
			}
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the client's ProcessAlpha and LimitAlpha */
	fade() {
		const s = this.state;
		const master = s.master.state;
		const left = master.duration - master.stateCnt;
		if (this.pulses) {
			if (this.alphaSpeed < 0 ? this.alpha <= 0 : this.alpha >= this.maxAlpha) {
				this.alphaSpeed = f(this.alphaSpeed * -1);
			}
		}
		if (!this.fading && s.duration - s.stateCnt > left + 1) {
			this.fading = true;
			this.pulses = false;
			this.alphaSpeed = -f(this.alpha / left);
		}
		if (s.stateCnt === this.fadeOutCnt) {
			this.pulses = false;
			this.alphaSpeed = f(-f(this.alpha / (s.duration - s.stateCnt)) * 1);
		}
		this.alpha = Math.min(this.maxAlpha, Math.max(0, f(this.alphaSpeed + this.alpha)));
	}

	colorOf(cell, color) {
		if (!this.ownColors) {
			return color;
		}
		const { alpha, red, green, blue } = cell.colorChannels;
		return toUint32((alpha << 24) + (red << 16) + (green << 8) + blue);
	}

	/** its size on the screen follows its character's pulse (not a snowflake's: ScaleByMaster's PP_3DPARTICLE only) */
	distance(d) {
		const distance = { v: d };
		const actor = this.state.master && this.state.master.state.parent;
		if (actor && this.state.count === PP.PP_3DPARTICLE) {
			actor.ScaleByFadePulse(distance);
		}
		return distance.v;
	}
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a wave, played where the effect is */
function sound(effect, name) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
}

/** a heading of so many degrees about y, as a matrix */
function about(degrees) {
	const matrix = new Matrix();
	matrix.MakeYRotation(rt.GetRadian(degrees));
	return matrix;
}

/**
 * a puff of chimney smoke 9 over the effect (and so far off), rising its own way, for as long as the effect
 * @param {DriftParticleEffect} effect
 * @param {object} moved vec3
 */
function chimneyPuff(effect, moved) {
	const duration = effect.state.duration;
	const heading = new Matrix();
	heading.MakeXRotation(rt.GetRadian(random(30) + 75));
	heading.AppendYRotation(rt.GetRadian(random(360)));
	effect.drifter({
		sprite: CHIMNEY_SMOKE,
		duration,
		heading,
		moved,
		lift: vec3(0, -9, 0),
		rollSpeed: 0.75,
		speed: [f((random(3) + 3) / 10), 0],
		size: 1.5,
		fadeOutCnt: duration - toInt(duration / 3)
	});
}

/** per id, what the effect does at a tick */
const SCRIPTS = new Map([
	// Sightrasher: Sight on the character, and every 5 ticks up to the 15th eight fire sprites (with their shadows)
	// flung out every way, slowing after a while; at the 10th tick a yellow ring spreading out
	[
		EF.EF_SIGHTRASHER,
		(effect, tick) => {
			if (tick === 0) {
				effect.state.parent.SendMsg(null, 109, EF.EF_SIGHT, 0, 0, 0, 0, 0);
				sound(effect, 'effect\\wizard_sightrasher.wav');
			}
			if (tick % 5 === 0 && tick < 20) {
				const reach = f(toInt(tick / 5) + 5);
				for (const shadow of [false, true]) {
					for (let index = 0; index < 8; index++) {
						const angle = toInt(f(index * -45));
						const [sine, cosine] = [rt.ClientSine(angle), rt.ClientCosine(angle)];
						effect.drifter({
							sprite: shadow ? SHADOW : SIGHT,
							duration: 85 - tick,
							lift: vec3(f(reach * sine), shadow ? 0 : toInt(tick / 3) - 20, f(-reach * cosine)),
							velocity: vec3(sine, 0, f(cosine * -1)),
							animSpeed: shadow ? 3 : random(2) + 3,
							size: shadow ? f(1 - f(tick / 30)) : f(2.5 - f(tick / 10)),
							alpha: (75 - tick) * 2,
							change: {
								at: 35 - tick,
								velocity: vec3(f(sine * 0.5), 0, f(cosine * -0.5)),
								accel: vec3(f(-0.004), 0, f(0.004))
							},
							fadeOutCnt: 65 - tick
						});
					}
				}
			}
			if (tick === 10) {
				const speed = 2.5;
				effect.ring({
					texture: 'effect\\ring_yellow.tga',
					duration: 30,
					latitude: 90,
					radius: [0, speed, f(-f(speed / 30) / 1.5)],
					width: -10,
					alpha: 150,
					fadeOutCnt: 30 - 10
				});
			}
		}
	],
	// Aqua Benedicta: the holy water over the character, once through
	[
		EF.EF_AQUA,
		(effect, tick) => {
			effect.follow();
			if (tick === 0) {
				sound(effect, 'effect\\EF_Aqua.wav');
				effect.drifter({
					sprite: HOLY_WATER,
					duration: effect.state.duration,
					lift: vec3(0, -20, 0),
					animSpeed: 2,
					once: true
				});
			}
		}
	],
	// chimney smoke: 1 to 4 puffs rising their own ways from over the character
	[
		EF.EF_SMOKE,
		(effect, tick) => {
			effect.follow();
			if (tick !== 0) {
				return;
			}
			const count = random(4) + 1;
			for (let index = 0; index < count; index++) {
				chimneyPuff(effect, vec3(0, 0, 0));
			}
		}
	],
	// the thunderstorm: its sprite over the character, in its own colours
	[
		EF.EF_THUNDERSTORM2,
		(effect, tick) => {
			effect.follow();
			if (tick === 0) {
				sound(effect, 'effect\\EF_ThunderStorm.wav');
				effect.drifter({
					sprite: THUNDERSTORM,
					duration: effect.state.duration,
					flags: 512,
					ownColors: true,
					lift: vec3(0, f(-4.5), 0),
					animSpeed: 2,
					size: 2.5
				});
			}
		}
	],
	// the dragon's smoke: one puff, from the effect's offset
	[
		EF.EF_DRAGONSMOKE,
		(effect, tick) => {
			effect.follow();
			if (tick === 0) {
				const { x, y, z } = effect.state.deltaPos;
				chimneyPuff(effect, vec3(x, y, z));
			}
		}
	],
	// the poison hit: its sprite in its own colours, once through, where the effect began
	[
		EF.EF_POISONHIT,
		(effect, tick) => {
			if (tick === 0) {
				effect.drifter({
					sprite: POISON_HIT,
					duration: effect.state.duration,
					size: 1.5,
					animSpeed: 2,
					ownColors: true,
					once: true
				});
			}
		}
	],
	// Dark Breath: its red sprite where the effect began
	[
		EF.EF_DARKBREATH,
		(effect, tick) => {
			if (tick === 0) {
				effect.drifter({
					sprite: DARK_BREATH,
					duration: 65,
					flags: 512,
					lift: vec3(0, -20, 0),
					size: f(0.8),
					animSpeed: 1,
					color: [255, 0, 0],
					fadeOutCnt: 60
				});
			}
		}
	],
	// Venom Dust's sparks: every 5 ticks one shooting up, slowing
	[
		EF.EF_VENOMDUST2,
		(effect, tick) => {
			if (tick % 5 !== 0) {
				return;
			}
			// the client draws a heading about y, and then sets it upright over it
			random(360);
			const up = new Matrix();
			up.MakeXRotation(rt.GetRadian(90));
			const speed = f((random(20) + 20) / 80);
			effect.drifter({
				sprite: SPARKLE3,
				duration: 10,
				heading: up,
				speed: [speed, f(-f(speed / 10) * 0.5)],
				size: f(0.8),
				rollSpeed: 3,
				alpha: 70,
				alphaSpeed: f(254 / 10),
				fadeOutCnt: 10 - toInt(10 / 5)
			});
		}
	],
	// Ruwach: every 3 ticks a light and its shadow round the character
	[
		EF.EF_RUWACH,
		(effect, tick) => {
			effect.follow();
			if (tick % 3 !== 0) {
				return;
			}
			const angle = toInt(f((tick / 1.3) * -5));
			const x = f(rt.ClientSine(angle) * 15);
			const z = f(rt.ClientCosine(angle) * -15);
			effect.drifter({
				sprite: SPARKLE2,
				duration: 25,
				lift: vec3(x, -10, z),
				size: 3,
				growth: f(-0.1),
				alpha: 250,
				alphaSpeed: -3,
				fadeOutCnt: 25 - 6
			});
			effect.drifter({
				sprite: SHADOW,
				duration: 25,
				lift: vec3(x, 0, z),
				animSpeed: 2,
				size: 1.5,
				growth: f(-0.06),
				alpha: 150,
				alphaSpeed: -2.5,
				fadeOutCnt: 25 - 6
			});
		}
	],
	// Sight's ring: every 2 ticks a flame round the character
	[
		EF.EF_SIGHT2,
		(effect, tick) => {
			effect.follow();
			if (tick % 2 !== 0) {
				return;
			}
			const angle = toInt(f(tick * -5));
			effect.drifter({
				sprite: SIGHT,
				duration: 20,
				lift: vec3(f(15 * rt.ClientSine(angle)), -20, f(-15 * rt.ClientCosine(angle))),
				animSpeed: 3,
				size: 2.5,
				growth: f(-0.1),
				alpha: 50,
				alphaSpeed: -3
			});
		}
	],
	// Blessing: a pale blue disc, the blessing's sprite three times over, and sparkles rising about the character
	// snow: two flakes a tick about the player, while more than 160 ticks are left
	[
		EF.EF_SNOW,
		(effect, tick) => {
			const scene = rt.g_modeMgr.GetGameMode().scene;
			const at = effect.render.position;
			const player = scene.player.render.position;
			[at.x, at.y, at.z] = [player.x, player.y, player.z];
			if (effect.state.duration - tick <= 160) {
				return;
			}
			const down = new Matrix();
			down.MakeXRotation(rt.GetRadian(90));
			for (let index = 0; index < 2; index++) {
				const turn = about(random(360));
				const out = random(300) - 300;
				const above = f(scene.terrain.Height(at.x, at.z) - 100);
				effect.drifter(
					{
						sprite: SNOWFLAKE,
						duration: 320,
						home: vec3(at.x, at.y, at.z),
						lift: transform(vec3(0, above, out), turn.values),
						heading: down,
						speed: [-0.5, 0],
						size: f((random(15) + 25) / 50),
						alpha: 0,
						alphaSpeed: f(254 / 10),
						fadeOutCnt: 320 - toInt(320 / 5)
					},
					PP.PP_3DPARTICLE_NOMASTER
				);
			}
		}
	],
	[
		EF.EF_BLESSING,
		(effect, tick) => {
			effect.follow();
			const duration = effect.state.duration;
			if (tick === 0) {
				sound(effect, 'effect\\EF_Blessing.wav');
				effect.ring({
					texture: 'effect\\alpha_down.tga',
					duration,
					renderFlag: 1 | 0x200,
					filled: true,
					radius: [10, 0, 0],
					latitude: 90,
					color: [32, 176, 232],
					alpha: 0,
					maxAlpha: 100,
					alphaSpeed: f(100 / 30),
					fadeOutCnt: duration - 30
				});
			}
			if (tick % 3 === 0 && tick < 10) {
				effect.drifter({
					sprite: BLESSING,
					duration,
					animSpeed: 2,
					alpha: tick * -6 + 200,
					lift: vec3(0, -25, 0)
				});
			}
			if (tick % 4 === 0) {
				const turn = about(random(360));
				const out = transform(vec3(0, -25, random(7) + 2), turn.values);
				const up = new Matrix();
				up.MakeXRotation(rt.GetRadian(-90));
				const speed = f((random(20) + 20) / 100);
				effect.drifter({
					sprite: SPARKLE6,
					duration: 80,
					pulses: true,
					lift: out,
					heading: up,
					speed: [speed, f(-f(speed / 80) * 0.5)],
					alpha: 0,
					size: f(0.5),
					fadeOutCnt: 80 - toInt(80 / 5),
					alphaSpeed: f(254 / 10)
				});
			}
		}
	]
]);

export class DriftParticleEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0 && !IDLE.has(this.state.type)) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		SCRIPTS.get(this.state.type)(this, this.state.stateCnt);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** where its character is */
	follow() {
		const from = this.state.parent.render.position;
		const at = this.render.position;
		[at.x, at.y, at.z] = [from.x, from.y, from.z];
	}

	/**
	 * @param {object} options as Ripple's set
	 * @return {Ripple}
	 */
	ring(options) {
		const ring = this.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
		this.state.currentPrimitive = ring;
		ring.set(options);
		return ring;
	}

	/**
	 * @param {object} options as Drifter's set
	 * @param {number} kind the client's primitive kind
	 * @return {Drifter}
	 */
	drifter(options, kind = PP.PP_3DPARTICLE) {
		const particle = this.LaunchEffectPrim(kind, vec3(0, 0, 0), Drifter);
		this.state.currentPrimitive = particle;
		particle.set(options);
		return particle;
	}
}

for (const id of SCRIPTS.keys()) {
	registerRagEffect(id, DriftParticleEffect);
}
