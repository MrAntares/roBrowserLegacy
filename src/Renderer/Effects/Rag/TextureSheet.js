/**
 * Renderer/Effects/Rag/TextureSheet.js
 *
 * Effects made of the client's plain textured sheet (its PP_3DTEXTURE primitive, moved by MoveEffectPrimitive and
 * drawn by DrawEffectPrimitive15): the violet and green walls standing round a spot (EF_BOTTOM, EF_BOTTOM2), the
 * lock-on ring lying under a target (EF_LOCKON), Water Ball's splash (EF_WATERBALL), Jupitel Thunder's bolt
 * (EF_YUFITEL) and its hit flashes (EF_YUFITELHIT, EF_YUFITEL2), the spray pond (EF_SPRAYPOND), Fire Ivy's flame
 * (EF_FIREIVY), the curse mark (EF_CURSEATTACK) and Jack Frost's rune (EF_NEW_JACKFROST_ART): 11 ids (CRagEffect's
 * Bottom, Bottom2, LockOnMarker, WaterBall, Yufitel, YufitelHit and SprayPond, and three of its own cases).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TextureSheetDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: each sheet a rectangle, so wide and so tall about its middle (the walls only the half below it, as
 * though standing on the ground), turned by its roll, then its latitude, then its longitude, at its place: the
 * master's, so far off, and moving on so much a tick (the splash). Its size, its longitude and its colour change by
 * so much a tick; its alpha by so much a tick, between none and its most, until, so many ticks before its end (or
 * the master's end, should that come first), it fades out. Some flip their growth every so many ticks (the walls:
 * every 50, from their first); the splash faces the camera and plays its pictures over and over. The lock-on ring's
 * colours run down and wrap from 0 to 254, a step every 20 ticks once one of them is at 254.
 * - The walls: four sheets 5 across (EF_BOTTOM2's 2.5), 15 tall, standing about the spot, square to the character's
 *   facing; EF_BOTTOM's violet, fading in over 6 ticks to 180, EF_BOTTOM2's green at 180. They last 9999 ticks,
 *   fading over the last 35, the effect too.
 * - The lock-on ring: two sheets of LockOn128.tga lying flat (an eighth turn apart), 30 across and shrinking 1 a
 *   tick for 20 ticks, turning 4.5 degrees a tick, red 250 and green and blue running down from 150 by 15; it lies 2
 *   above the ground under the target.
 * - The splash: three pictures of water, 3.5 across, 5 below the effect and sinking 25 over its life, facing the
 *   camera; with its sound. Fire Ivy's flame the same, of one picture (fire_ivy.bmp), with its own sound.
 * - Jack Frost's rune: a white sheet of jack_magic_rune.tga lying flat under the character, 40 across and
 *   shrinking 1 a tick for 20 ticks, turning 2.5 degrees a tick, for as long as the effect; and every 40 ticks three
 *   small runes (EF_NEW_JACKFROST_RUNE, or EF_MINEFFECT_JACKFROST_RUNE with the lighter effects) spawned 5 to 16 out
 *   at 100, 200 and 300 degrees.
 * - The curse mark: a sheet of curse.bmp, 4 across, 30 above the effect, turning 4.5 degrees a tick, for 9999 ticks
 *   (fading to end with the effect).
 * - The bolt: with its sound, a glow (thunder_center.bmp, 3.5 across, alpha 170) and a ball of six pictures (a new
 *   one each tick, 4.5 across), facing the camera 5 above the effect, flying to the target in 20 ticks; within 3 of
 *   it they stop where they are.
 * - The hit flashes: every 20 ticks a flash (thunder_pang.bmp, EF_YUFITEL2's pokjuk_d.bmp) facing the camera 5
 *   above the target, growing 2.5 a tick and fading out over its 10 ticks; and at the 10th tick a ball of five
 *   pictures (a new one each tick), 7.5 across, for 300 ticks. They follow the target.
 * - The spray pond: eight sheets of flowing water (pond_water.bmp, its texture scrolling a tenth down a tick, over
 *   and over), 5 by 2.7, 12.2 out about the effect and 2 above it, at alpha 120 for 130 ticks; every 10 ticks eight
 *   glints (alpha_down.tga, 5.5 by 1) 13.8 out, fading from 100 over their 30 ticks; and every 20 ticks a flat ring
 *   (Ripple) at 13 out, spreading slowly, of no width. The sheets' own turns are made anew on their first tick from
 *   their roll and turns, all none, so they all face one way.
 *
 * The numbers are single precision, rounded at each step (Math.fround). No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { Ripple } from './Ripple.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** what a sheet does (its pattern's bits) */
export const SCROLLS = 0x2;
export const HALF = 0x8;
export const FLIPS = 0x20;
export const FACES = 0x40;
export const DRIFTS = 0x100;
export const FLIES = 0x400;
export const CYCLES = 0x800;

/** the client's matrix times a point (its rotation, then its translation) */
function transform(m, point) {
	return vec3(
		f(f(f(point.z * m[6]) + f(f(point.y * m[3]) + f(point.x * m[0]))) + m[9]),
		f(f(f(point.z * m[7]) + f(f(point.y * m[4]) + f(point.x * m[1]))) + m[10]),
		f(f(f(point.z * m[8]) + f(f(point.y * m[5]) + f(point.x * m[2]))) + m[11])
	);
}

/** a colour channel's next value: the cycling ones wrap between 0 and 254, red 0 to 255; the others stop */
function channel(value, cycles, wraps) {
	if (cycles) {
		return value > 254 ? 0 : value < 0 ? 254 : value;
	}
	if (wraps) {
		return value > 255 ? 0 : value < 0 ? 255 : value;
	}
	return value > 255 ? 255 : value < 0 ? 0 : value;
}

/** the sheet */
export class TextureSheet extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.pattern = 0;
		/** the ticks between the flips of its growth */
		this.every = 0;
		this.width = 0;
		this.height = 0;
		this.widthSpeed = 0;
		this.heightSpeed = 0;
		this.widthAccel = 0;
		this.heightAccel = 0;
		/** at a tick, new speeds and accelerations for its size: { at, width: [speed, accel], height: [speed, accel] } */
		this.change = null;
		this.longitude = 0;
		this.longSpeed = 0;
		this.roll = 0;
		/** where it is, from its master, and where it has moved to */
		this.offset = vec3(0, 0, 0);
		this.moved = vec3(0, 0, 0);
		this.drift = vec3(0, 0, 0);
		/** how fast it flies to its master's target (negative: the client's heading is turned about) */
		this.speed = 0;
		this.alpha = 254;
		this.maxAlpha = 254;
		this.alphaSpeed = 0;
		this.fadeAt = -1;
		this.disappearing = false;
		/** at ticks of its own, a new alpha and most: [[tick, alpha, most], ...] (the client's alpha cycle) */
		this.cycle = [];
		this.cycleAt = 0;
		this.rgb = [255, 255, 255];
		this.rgbSpeed = [0, 0, 0];
		this.cycleDelay = 0;
		this.cycleCount = 0;
		/** the tick its size stops changing (the lock-on ring's) */
		this.stopAt = -1;
		this.frame = 0;
		this.animSpeed = 4;
		/** its texture's v at its top and bottom, and the count that scrolls them (SCROLLS) */
		this.v = [0, 1];
		this.scroll = 0;
		this.argb = 0xffffffff;
		this.triangles = [makeStruct('RenderTriangle'), makeStruct('RenderTriangle')];
	}

	/**
	 * headed for its master's target, to get there in its time
	 * @param {RagEffect} master
	 */
	aim(master) {
		const target = master.state.deltaPos;
		this.Face(target.x, target.z);
		// its heading (the client also turns its angle about, which a sheet facing the camera never shows)
		this.longitude = -this.render.angle;
		this.speed = -f(this.CalcDist$2(target.x, target.z) / this.state.duration);
		this.state.transform.MakeYRotation(rt.GetRadian(toInt(this.longitude)));
	}

	/** @param {string[]} names its pictures */
	show(names) {
		this.textures = names.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const tick = this.state.stateCnt;
		const pattern = this.pattern;
		const from = master.render.position;
		const origin = vec3(f(from.x + this.offset.x), f(from.y + this.offset.y), f(from.z + this.offset.z));
		if (tick === this.stopAt) {
			this.widthSpeed = 0;
			this.heightSpeed = 0;
			this.drift = vec3(0, 0, 0);
		}
		if (this.change && tick === this.change.at) {
			[this.widthSpeed, this.widthAccel] = this.change.width;
			[this.heightSpeed, this.heightAccel] = this.change.height;
		}
		this.widthSpeed = f(this.widthSpeed + this.widthAccel);
		this.heightSpeed = f(this.heightSpeed + this.heightAccel);
		if (pattern & FLIES) {
			// forward along its heading, until it is at the target
			const m = this.state.transform.values;
			const z = this.speed;
			const step = vec3(
				f(f(f(f(m[3] * 0) + f(m[0] * 0)) + f(z * m[6])) + m[9]),
				f(f(f(f(m[4] * 0) + f(m[1] * 0)) + f(z * m[7])) + m[10]),
				f(f(f(f(m[5] * 0) + f(m[2] * 0)) + f(z * m[8])) + m[11])
			);
			this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
			// at the target it stops where it was for the tick (the client ignores what its motion returns)
			if (this.CalcDist$2(master.state.deltaPos.x, master.state.deltaPos.z) <= 3) {
				++this.state.stateCnt;
				return this.state.stateCnt <= this.state.duration;
			}
		} else if (pattern & DRIFTS) {
			this.moved = vec3(
				f(this.moved.x + this.drift.x),
				f(this.moved.y + this.drift.y),
				f(this.moved.z + this.drift.z)
			);
		}
		const at = this.render.position;
		at.x = f(origin.x + this.moved.x);
		at.y = f(origin.y + this.moved.y);
		at.z = f(origin.z + this.moved.z);
		this.width = f(this.width + this.widthSpeed);
		this.height = f(this.height + this.heightSpeed);
		this.longitude = f(this.longitude + this.longSpeed);
		if (this.height > 100) {
			this.heightAccel = 0;
			this.heightSpeed = 0;
		}
		this.turn();
		if (pattern & SCROLLS) {
			const top = f(this.scroll / 10);
			this.v = [top, f(top + 1)];
			this.scroll = (this.scroll + 1) % 10;
		}
		if (pattern & FLIPS && tick % this.every === 0) {
			this.heightSpeed = f(this.heightSpeed * -1);
		}
		this.recolor();
		this.fadeOut(master, tick);
		if (tick % this.animSpeed === 0) {
			this.frame = (this.frame + 1) % this.textures.length;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** its rotation: roll, latitude (none here), longitude; facing the camera, the camera's */
	turn() {
		const matrix = this.state.rotTransform;
		if (this.pattern & FACES) {
			const { camera } = rt.g_modeMgr.GetGameMode().camera;
			this.longitude = f(camera.yaw + 90);
			this.roll = camera.pitch;
			matrix.MakeXRotation(rt.GetRadian(0));
			matrix.AppendZRotation(rt.GetRadian(toInt(this.roll)));
		} else {
			matrix.MakeZRotation(rt.GetRadian(toInt(this.roll)));
			matrix.AppendXRotation(rt.GetRadian(0));
		}
		matrix.AppendYRotation(rt.GetRadian(toInt(this.longitude)));
	}

	/** the lock-on ring's colours step every so many ticks once one is at 254; the others' every tick */
	recolor() {
		const cycles = (this.pattern & CYCLES) !== 0;
		let step = true;
		if (cycles && this.rgb.includes(254)) {
			if (this.cycleDelay !== 0) {
				this.cycleCount += 1;
			}
			step = this.cycleDelay === this.cycleCount;
			if (step) {
				this.cycleCount = 0;
			}
		}
		if (step) {
			this.rgb = this.rgb.map((value, index) => value + this.rgbSpeed[index]);
		}
		this.rgb = this.rgb.map((value, index) => channel(value, cycles, index === 0));
	}

	/** fades in or out by its alpha's speed; out over its last ticks, or the master's should they come first */
	fadeOut(master, tick) {
		if (this.cycle.length !== 0) {
			if (this.cycleAt > this.cycle.length - 1) {
				this.cycleAt = 0;
			}
			const [at, alpha, most] = this.cycle[this.cycleAt];
			if (tick === at) {
				this.alpha = alpha;
				this.maxAlpha = most;
				this.cycleAt += 1;
			}
		}
		const left = master.state.duration - master.state.stateCnt;
		if (!this.disappearing && this.state.duration - tick > left + 1) {
			this.disappearing = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		if (tick === this.fadeAt) {
			this.alphaSpeed = -f(this.alpha / (this.state.duration - tick));
		}
		this.alpha = Math.min(this.maxAlpha, Math.max(0, f(this.alphaSpeed + this.alpha)));
		const [red, green, blue] = this.rgb.map(toUint8);
		this.argb = ((((((toInt(this.alpha) * 256) >>> 0) + red) * 256) >>> 0) + green) * 256 + blue;
		this.argb >>>= 0;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const { width, height } = this;
		// the walls only the half below their middle
		const bottom = this.pattern & HALF ? 0 : height;
		const m = this.state.rotTransform.values;
		const at = this.render.position;
		const view = cameraView().values;
		const [a, b, c, d] = [
			[-height, width],
			[-height, -width],
			[bottom, width],
			[bottom, -width]
		].map(([y, z]) => {
			const point = transform(m, vec3(0, y, z));
			return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		});
		const corner = (point, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, view, vertex);
			vertex.diffuse = this.argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		const [near, far] = this.v;
		this.triangles[0].vertices = [corner(a, 0, near), corner(b, 1, near), corner(c, 0, far)];
		this.triangles[1].vertices = [corner(d, 1, far), corner(c, 0, far), corner(b, 1, near)];
		for (const triangle of this.triangles) {
			triangle.texture = this.textures[this.frame];
			if (triangle.Visible()) {
				rt.g_renderer.SubmitTriangle(triangle, this.state.renderFlag);
			}
		}
	}
}

/** the walls: EF_BOTTOM's violet, fading in; EF_BOTTOM2's narrower, green */
const WALLS = new Map([
	[
		EF.EF_BOTTOM,
		{ texture: 'effect\\magic_violet.tga', across: [5, 5], height: 15, lasts: 9999, fadesIn: true, fadeOver: 35 }
	],
	[EF.EF_BOTTOM2, { texture: 'effect\\magic_green.tga', across: [2.5, 2.5], height: 15, lasts: 9999, fadeOver: 35 }]
]);

/**
 * four walls about an effect's spot, two square to its character's facing and two along it, each standing on the
 * ground, growing a quarter a tick and shrinking back every 50 ticks
 * @param {RagEffect} effect
 * @param {object} wall { texture, across: the widths of the walls square to the facing and along it (each pair that
 *   far out from the spot as the others are wide), height, lasts: their time (the effect's, if not told), fadesIn: from
 *   nothing to 180 over 6 ticks (else at 180), fadeOver: the ticks they fade out over at their end }
 */
export function raiseWalls(effect, { texture, across: [square, along], height, lasts, fadesIn, fadeOver }) {
	let angle = toInt(f(180 - effect.state.parent.render.angle));
	if (angle < 0) {
		angle += 360;
	}
	const facing = new Matrix();
	facing.MakeYRotation(rt.GetRadian(angle));
	for (const side of [1, -1]) {
		for (const [offset, longitude, width] of [
			[vec3(0, 0, f(side * along)), angle + 90, square],
			[vec3(f(side * square), 0, 0), angle, along]
		]) {
			const wall = effect.LaunchEffectPrim(PP.PP_3DTEXTURE, vec3(0, 0, 0), TextureSheet);
			effect.state.currentPrimitive = wall;
			wall.state.duration = lasts ?? effect.state.duration;
			wall.pattern = FLIPS | HALF;
			wall.every = 50;
			wall.offset = transform(facing.values, offset);
			wall.longitude = longitude;
			wall.width = width;
			wall.height = height;
			wall.heightSpeed = 0.25;
			if (fadesIn) {
				wall.alpha = 0;
				wall.maxAlpha = 180;
				wall.alphaSpeed = f(180 / 6);
			} else {
				wall.alpha = 180;
			}
			wall.fadeAt = wall.state.duration - fadeOver;
			wall.show([texture]);
		}
	}
}

const LOCK_ON = 'effect\\LockOn128.tga';
/** the splashes: Water Ball's water, Fire Ivy's flame */
const SPLASHES = new Map([
	[
		EF.EF_WATERBALL,
		{
			sound: 'effect\\wizard_waterball_chulung.wav',
			pictures: ['effect\\water_out_a.bmp', 'effect\\water_out_b.bmp', 'effect\\water_out_c.bmp']
		}
	],
	[EF.EF_FIREIVY, { sound: 'effect\\wizard_fire_ivy.wav', pictures: ['effect\\fire_ivy.bmp'] }]
]);
const BOLT_SOUND = 'effect\\hunter_shockwavetrap.wav';
const BOLT = ['a', 'b', 'c', 'd', 'e', 'f'].map(letter => `effect\\thunder_ball_${letter}.bmp`);

/** the hit flashes, Jupitel Thunder's (EF_YUFITELHIT) and EF_YUFITEL2's: the flash and the ball's pictures */
const HITS = new Map([
	[
		EF.EF_YUFITELHIT,
		{
			flash: 'effect\\thunder_pang.bmp',
			ball: [
				'thunder_plazma_blast_a',
				'thunder_plazma_blast_b',
				'thunder_ball_d',
				'thunder_ball_e',
				'thunder_ball_f'
			]
		}
	],
	[
		EF.EF_YUFITEL2,
		{
			flash: 'effect\\pokjuk_d.bmp',
			ball: ['twirl_soft', 'thunder_ball_b', 'twirl_soft', 'thunder_ball_c', 'twirl_soft']
		}
	]
]);

export const TEXTURE_SHEETS = [
	...WALLS.keys(),
	EF.EF_LOCKON,
	...SPLASHES.keys(),
	EF.EF_CURSEATTACK,
	EF.EF_NEW_JACKFROST_ART,
	EF.EF_YUFITEL,
	...HITS.keys(),
	EF.EF_SPRAYPOND
];

/** the master: lays its sheets on its first tick */
export class TextureSheetEffect extends Effect {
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
		const type = this.state.type;
		if (WALLS.has(type)) {
			if (this.state.stateCnt === 0) {
				this.state.duration = 9999;
				raiseWalls(this, WALLS.get(type));
			}
		} else if (type === EF.EF_LOCKON) {
			this.lockOn(actor);
		} else if (type === EF.EF_YUFITEL) {
			if (this.state.stateCnt === 0) {
				this.bolt();
			}
		} else if (HITS.has(type)) {
			this.hit(actor, HITS.get(type));
		} else if (type === EF.EF_NEW_JACKFROST_ART) {
			this.jackFrost(actor);
		} else if (type === EF.EF_SPRAYPOND) {
			this.pond(this.state.stateCnt);
		} else if (this.state.stateCnt !== 0) {
			// the others lay theirs on their first tick
		} else if (type === EF.EF_CURSEATTACK) {
			this.curse();
		} else {
			this.splash(SPLASHES.get(type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	sheet() {
		const sheet = this.LaunchEffectPrim(PP.PP_3DTEXTURE, vec3(0, 0, 0), TextureSheet);
		this.state.currentPrimitive = sheet;
		sheet.state.duration = this.state.duration;
		return sheet;
	}

	/**
	 * the spray pond: eight sheets of flowing water about it, glints over them every 10 ticks, and a ring every 20
	 * @param {number} tick
	 */
	pond(tick) {
		// (the client also sets each sheet's own turn, but makes it anew on its first tick from its roll, latitude
		// and longitude, all none: only its place counts)
		const turned = (degrees, distance) => {
			const turn = new Matrix();
			turn.MakeYRotation(rt.GetRadian(degrees));
			return transform(turn.values, vec3(0, 0, distance));
		};
		for (let angle = 0; tick === 0 && angle < 360; angle += 45) {
			const sheet = this.sheet();
			sheet.pattern = SCROLLS;
			sheet.state.duration = 130;
			const edge = turned(toInt(f(angle + 22.5)), f(12.2));
			sheet.offset = vec3(edge.x, f(edge.y - 2), edge.z);
			sheet.alpha = 120;
			sheet.width = 5;
			sheet.height = f(2.7);
			sheet.show(['effect\\pond_water.bmp']);
		}
		for (let angle = 0; tick % 10 === 0 && angle < 360; angle += 45) {
			const sheet = this.sheet();
			sheet.state.duration = 30;
			sheet.offset = turned(toInt(f(angle + 22.5)), f(13.8));
			sheet.alpha = 100;
			sheet.fadeAt = 0;
			sheet.width = f(5.5);
			sheet.height = 1;
			sheet.show(['effect\\alpha_down.tga']);
		}
		if (tick % 20 === 0) {
			const speed = 0.25;
			const ring = this.LaunchEffectPrim(PP.PP_3DCIRCLE, vec3(0, 0, 0), Ripple);
			this.state.currentPrimitive = ring;
			ring.set({
				texture: 'effect\\alpha_center.tga',
				duration: 25,
				radius: [13, speed, -f(speed / 25)],
				arc: 10,
				size: f(1.25),
				latitude: 90,
				alpha: 100,
				fadeOutCnt: 0
			});
		}
	}

	/** the lock-on ring: under the target, 2 above the ground */
	lockOn(actor) {
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			for (const longitude of [0, 45]) {
				const ring = this.sheet();
				ring.pattern = CYCLES;
				ring.longitude = longitude;
				ring.longSpeed = 4.5;
				ring.roll = 90;
				ring.width = 30;
				ring.height = 30;
				ring.widthSpeed = -1;
				ring.heightSpeed = -1;
				ring.stopAt = 20;
				ring.cycleDelay = 20;
				ring.rgb = [250, 150, 150];
				ring.rgbSpeed = [0, -15, -15];
				ring.show([LOCK_ON]);
			}
		}
		at.y = f(rt.g_modeMgr.GetGameMode().scene.terrain.Height(at.x, at.z) - 2);
	}

	/** a sound where the effect is */
	sound(name) {
		const at = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	}

	/** Jupitel Thunder's bolt: a glow and a ball, flying to the target */
	bolt() {
		this.sound(BOLT_SOUND);
		for (const [size, pictures] of [
			[3.5, ['effect\\thunder_center.bmp']],
			[4.5, BOLT]
		]) {
			const sheet = this.sheet();
			sheet.state.duration = 20;
			sheet.pattern = FACES | FLIES;
			sheet.state.renderFlag = (sheet.state.renderFlag | 2) >>> 0;
			sheet.width = size;
			sheet.height = size;
			sheet.aim(this);
			sheet.offset = vec3(0, -5, 0);
			if (pictures.length === 1) {
				sheet.alpha = 170;
			} else {
				sheet.animSpeed = 1;
			}
			sheet.show(pictures);
		}
	}

	/** a flash every 20 ticks and, at the 10th, the ball; on the target */
	hit(actor, { flash, ball }) {
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		const tick = this.state.stateCnt;
		if (tick % 20 === 0) {
			const sheet = this.sheet();
			sheet.state.duration = 10;
			sheet.pattern = FACES;
			sheet.state.renderFlag = (sheet.state.renderFlag | 2 | 0x200) >>> 0;
			sheet.offset = vec3(0, -5, 0);
			sheet.widthSpeed = 2.5;
			sheet.heightSpeed = 2.5;
			sheet.stopAt = 10;
			sheet.fadeAt = 1;
			sheet.show([flash]);
		}
		if (tick === 10) {
			const sheet = this.sheet();
			sheet.state.duration = 300;
			sheet.pattern = FACES;
			sheet.state.renderFlag = (sheet.state.renderFlag | 0x200 | 2) >>> 0;
			sheet.offset = vec3(0, -5, 0);
			sheet.width = 7.5;
			sheet.height = 7.5;
			sheet.animSpeed = 1;
			sheet.show(ball.map(name => `effect\\${name}.bmp`));
		}
	}

	/**
	 * Jack Frost's rune under the character, and every 40 ticks three small ones about it
	 * @param {object} actor
	 */
	jackFrost(actor) {
		const at = this.render.position;
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		const tick = this.state.stateCnt;
		if (tick % 40 === 0) {
			for (let index = 1; index < 4; index++) {
				const distance = Math.max(rt.rand() % 17, 5);
				const turn = new Matrix();
				// (the client's own radians: index * 100 degrees, with its single-precision pi)
				turn.MakeYRotation(f(f(f(f(index * 5) * 20) / 180) * 3.141592025756836));
				const m = turn.values;
				const spot = vec3(
					f(f(m[0] * distance) + at.x),
					f(f(m[1] * distance) + at.y),
					f(f(m[2] * distance) + at.z)
				);
				const id = rt.g_serviceOptions.Get(229) ? EF.EF_MINEFFECT_JACKFROST_RUNE : EF.EF_NEW_JACKFROST_RUNE;
				rt.g_effectMgr.Spawn(0, id, spot, 0, -1, 0, 0);
			}
		}
		if (tick === 0) {
			const rune = this.sheet();
			rune.pattern = CYCLES;
			rune.longSpeed = 2.5;
			rune.roll = 90;
			rune.width = 40;
			rune.height = 40;
			rune.widthSpeed = -1;
			rune.heightSpeed = -1;
			rune.change = { at: 20, width: [0, 0], height: [0, 0] };
			rune.rgb = [254, 254, 254];
			rune.show(['effect\\new_jackfrost\\new_jackfrost_magicrune\\jack_magic_rune.tga']);
		}
	}

	/** the curse mark: turning, over the effect */
	curse() {
		const sheet = this.sheet();
		sheet.state.duration = 9999;
		sheet.longSpeed = 4.5;
		sheet.offset = vec3(0, -30, 0);
		sheet.width = 4;
		sheet.height = 4;
		sheet.show(['effect\\curse.bmp']);
	}

	/** a splash (Water Ball's, Fire Ivy's), with its sound */
	splash({ sound, pictures }) {
		this.sound(sound);
		const splash = this.sheet();
		splash.pattern = FACES | DRIFTS;
		splash.state.renderFlag = (splash.state.renderFlag | 2) >>> 0;
		splash.width = 3.5;
		splash.height = 3.5;
		splash.drift = vec3(0, -f(25 / splash.state.duration), 0);
		splash.offset = vec3(0, -5, 0);
		splash.animSpeed = 5;
		splash.show(pictures);
	}
}

for (const id of TEXTURE_SHEETS) {
	registerRagEffect(id, TextureSheetEffect);
}
