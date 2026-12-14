/**
 * Renderer/Effects/Rag/Spray.js
 *
 * Squares sprayed out from a spot in every direction: Intimidate's (EF_INTIMIDATE to EF_INTIMIDATE4) and the item
 * pictures of the coin effects (EF_RG_COIN to EF_RG_COIN7, EF_RG_COIN_BLUE, EF_RG_COIN_BLUE_2), 13 ids
 * (CRagEffect's WhiteSpray, TexturedSpray and TexturedSprayKind, their PP_INTIMIDATE primitive moved by
 * PrimIntimidate and drawn by RenderOrbitSquare).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SprayDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and
 * what it does to the caster, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on the first tick, some sets (8 to 30) of four squares at the effect's spot (its deltaPos), each
 * set its own picture. Each square waits a while at random, then flies out from 12 away along a random direction,
 * 1.5 (a picture: 1, but Steal Coin's 30 yellow coins 1.5) further a tick, brightening for 10 ticks and fading from
 * tick 26; it spins on a random axis, or, for some, lies flat facing the camera and turns in its own plane
 * (SQUARES). Each set is so big (SIZE).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: per square, its wait (and for some its colour), its direction, turn and spin, as the
 * client draws them.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt8, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a turn a quarter on, wrapped */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

const SOURCE_BLEND = 5;
const ADDED = 2;

/**
 * The squares' looks, by the client's number for them: colour; whether they lie flat facing the camera (and turn
 * there) rather than spin; whether they are drawn in front of everything (onTop); how much they brighten a tick
 */
const SQUARES = {
	0: { color: [100, 150, 255], brighten: 15 },
	1: { color: [250, 250, 155] },
	2: { color: [250, 100, 100], flat: true, turns: true },
	3: { color: [50, 50, 255] },
	4: { color: [255, 50, 50] },
	5: { color: [50, 255, 50] },
	6: { color: [250, 100, 100], onTop: true },
	7: { color: [5, 5, 255], onTop: true },
	8: { color: [50, 50, 255], flat: true },
	9: { color: [70, 70, 70], flat: true }
};

/** a set of four squares */
export class Sprays extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.squares = [];
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {Function} start a square's wait and look (drawing their random numbers)
	 * @param {number} size how big the squares are
	 * @param {number} speed how much further they fly a tick
	 * @param {object} at where they fly from
	 */
	spray(texture, start, size, speed, at) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.squares = [0, 1, 2, 3].map(() => {
			const [process, look] = start();
			return {
				process,
				look,
				size,
				speed,
				at: vec3(at.x, at.y, at.z),
				distance: 12,
				alpha: 0,
				direction: toInt16(random(360)),
				up: toInt16(random(360)),
				turn: toInt16(random(360)),
				spin: random(360)
			};
		});
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const square of this.squares) {
			const look = SQUARES[square.look];
			square.process += 1;
			if (square.process > 0) {
				square.distance = f(square.distance + square.speed);
			}
			if (square.process > 0 && square.process <= 10) {
				square.alpha = toInt16(square.alpha + (look.brighten || 25));
			} else if (square.process > 25) {
				square.alpha = Math.max(0, toInt16(square.alpha - 7));
			}
			if (look.turns) {
				square.turn = square.turn + 3 >= 360 ? square.turn + 3 - 360 : square.turn + 3;
			}
			// (the flat ones, whose spin is never seen, spin 3 a tick)
			const spin = f(square.spin + 5);
			square.spin = spin >= 360 ? f(spin - 360) : spin;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const square of this.squares) {
			if (square.alpha > 0) {
				this.square(square, out);
			}
		}
	}

	/** a square, out along its direction: spinning on its axis, or flat facing the camera */
	square(square, out) {
		const look = SQUARES[square.look];
		const out1 = f(cosine(square.up) * square.distance);
		const lift = f(sine(square.up) * square.distance);
		const across = f(out1 * cosine(square.direction));
		const along = f(out1 * sine(square.direction));
		const size = square.size;
		const angles = [square.turn];
		for (let corner = 1; corner < 4; corner++) {
			angles.push(quarterOn(angles[corner - 1]));
		}
		let corners;
		if (look.flat) {
			corners = angles.map(angle => {
				const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
		} else {
			const spin = toInt(square.spin);
			corners = angles.map(angle => {
				const flat = f(size * cosine(angle));
				return vec3(f(cosine(spin) * flat), f(size * sine(angle)), f(sine(spin) * flat));
			});
		}
		const at = square.at;
		const [one, two, three, four] = corners.map(point =>
			vec3(f(f(across + point.x) + at.x), f(f(lift + point.y) + at.y), f(f(along + point.z) + at.z))
		);
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = look.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((square.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			if (look.onTop) {
				result.z = f(1e-9);
				result.rhw = 1;
			}
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** Intimidate's squares (WhiteSpray), by kind: picture, size, and each square's wait and look */
const WHITE = {
	0: { texture: 'effect\\white01.bmp', size: 3.5, start: () => [-70 - random(30), 0] },
	2: { texture: 'effect\\white01.bmp', size: 2.5, start: () => [Math.imul(random(26), -2), 2] },
	3: { texture: 'effect\\white01.bmp', size: 4, start: () => [-70 - random(30), toInt8((rt.rand() % 3) + 3)] },
	4: { texture: 'effect\\white03.bmp', size: 3, start: () => [-30 - random(20), toInt8((rt.rand() % 3) + 3)] }
};

/** a coin effect's pictures (TexturedSprayKind) take the client's looks by kind */
const COIN_LOOKS = { 0: 2, 1: 6, 7: 7, 8: 8, 9: 9, coin: 1 };

const ITEMS = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\';
const SHIELD = 'effect\\shield.bmp';
const SWORD = 'effect\\sword.bmp';
const COIN_SOUND = 'effect\\\xba\xb9\xc8\xa3\xb0\xdd.wav';
const BASH = 'effect\\EF_Bash.wav';
const INTIMIDATE = 'effect\\rog_intimidate.wav';

/** sets of pictures, each with its size, so many times over */
function times(count, ...sets) {
	return Array.from({ length: count }, () => sets).flat();
}

const ARMS = times(4, [SHIELD, 5], [SWORD, 9]);
const COIN_SOUNDS = [1, 11, 21, 31].map(tick => [tick, COIN_SOUND, true]);

/**
 * Each id: its squares (Intimidate's kind and how many sets; or a coin effect's pictures, sizes and kind); its
 * sounds (tick, name, and whether the effect first moves to the caster); for EF_RG_COIN7, the caster's flag 2
 * two ticks in four
 */
export const SPRAYS = new Map([
	[
		EF.EF_INTIMIDATE,
		{
			white: [0, 20],
			sounds: [
				[0, BASH, true],
				[35, INTIMIDATE]
			]
		}
	],
	[EF.EF_INTIMIDATE2, { white: [2, 16] }],
	[
		EF.EF_INTIMIDATE3,
		{
			white: [3, 20],
			sounds: [
				[0, BASH, true],
				[35, INTIMIDATE]
			]
		}
	],
	[EF.EF_INTIMIDATE4, { white: [4, 10], sounds: [[25, 'effect\\triangle.wav']] }],
	[
		EF.EF_RG_COIN,
		{
			coins: [times(30, ['effect\\coin_a.bmp', 3.5]), 'coin', 1.5],
			sounds: [[0, 'effect\\rog_steal coin.wav', true]]
		}
	],
	[EF.EF_RG_COIN2, { coins: [ARMS, 0], sounds: COIN_SOUNDS }],
	[
		EF.EF_RG_COIN3,
		{
			coins: [
				[
					[`${ITEMS}\xb0\xf1\xb5\xe5\xb7\xe8\xbd\xba.bmp`, 5],
					[`${ITEMS}\xb4\xf5\xb0\xb3\xb8\xae\xbd\xbc.bmp`, 5],
					[`${ITEMS}\xb4\xf5\xba\xed\xbc\xa6\xb0\xc7.bmp`, 5],
					[`${ITEMS}\xb4\xf5\xbd\xba\xc5\xa9.bmp`, 5]
				],
				0
			],
			sounds: [[21, 'effect\\\xb5\xf0\xbd\xba\xbe\xcf.wav', true]]
		}
	],
	[
		EF.EF_RG_COIN4,
		{
			coins: [
				[
					[`${ITEMS}\xb7\xe7\xb5\xe5\xb6\xf3\xc0\xc7\xc8\xb0.bmp`, 5],
					[`${ITEMS}\xbe\xc6\xc6\xae\xb7\xce\xbd\xba\xc0\xc7\xc8\xe4\xb1\xe2.bmp`, 5],
					[`${ITEMS}\xb8\xf0\xb4\xd7\xbd\xba\xc5\xb8.bmp`, 5],
					[`${ITEMS}\xb9\xd9\xbd\xba\xc5\xb8\xb5\xe5\xbc\xd2\xb5\xe5.bmp`, 5],
					[`${ITEMS}\xb1\xdb\xb7\xb9\xc0\xcc\xba\xea.bmp`, 5],
					[`${ITEMS}\xba\xed\xb7\xb9\xc0\xcc\xb5\xe5\xc8\xdb.bmp`, 5],
					[`${ITEMS}\xb5\xe5\xb7\xa1\xb0\xef\xbd\xbd\xb7\xb9\xc0\xcc\xbe\xee.bmp`, 5],
					[`${ITEMS}\xb9\xe8\xc6\xb2\xbe\xd7\xbd\xba.bmp`, 5]
				],
				0
			],
			sounds: COIN_SOUNDS
		}
	],
	[
		EF.EF_RG_COIN5,
		{
			coins: [
				[
					[`${ITEMS}\xb0\xa5\xbb\xf6\xb9\xdd\xc1\xf6.bmp`, 5],
					[`${ITEMS}\xb1\xdd\xb9\xdd\xc1\xf6.bmp`, 5],
					[`${ITEMS}\xb1\xdd\xb9\xe6\xbf\xef.bmp`, 5],
					[`${ITEMS}\xb2\xc9\xb9\xdd\xc1\xf6.bmp`, 5],
					[`${ITEMS}\xb3\xb0\xc0\xba\xc6\xe6\xb4\xf8\xc6\xae.bmp`, 5],
					[`${ITEMS}\xb4\xab\xb1\xb8\xbd\xbd\xb9\xdd\xc1\xf6.bmp`, 5],
					[`${ITEMS}\xbb\xf3\xc0\xda.bmp`, 4],
					[`${ITEMS}\xbc\xf6\xc1\xa6\xc3\xca\xc4\xdd\xb7\xbf.bmp`, 5]
				],
				1
			],
			sounds: COIN_SOUNDS
		}
	],
	[
		EF.EF_RG_COIN6,
		{
			coins: [times(2, ['effect\\melody_a.bmp', 6], ['effect\\melody_b.bmp', 6]), 1],
			sounds: COIN_SOUNDS
		}
	],
	[EF.EF_RG_COIN7, { coins: [ARMS, 7], sounds: [[26, 'effect\\LG_PINPOINTATTACK.wav', true]], flashes: true }],
	[EF.EF_RG_COIN_BLUE, { coins: [ARMS, 8], sounds: COIN_SOUNDS }],
	[EF.EF_RG_COIN_BLUE_2, { coins: [ARMS, 9], sounds: COIN_SOUNDS }]
]);

/** the master: sounds in time, sprays on its first tick */
export class SprayEffect extends Effect {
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
		const effect = SPRAYS.get(this.state.type);
		const count = this.state.stateCnt;
		const position = this.render.position;
		for (const [tick, name, follows] of effect.sounds || []) {
			if (count === tick) {
				if (follows) {
					this.follow();
				}
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				rt.g_soundMgr.PlayWave(name, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
			}
		}
		if (effect.flashes && count % 4 <= 1 && (actor.render.flags & 2) === 0) {
			actor.render.flags = (actor.render.flags + 2) >>> 0;
		}
		if (count === 0) {
			if (effect.white) {
				const [kind, sets] = effect.white;
				const white = WHITE[kind];
				for (let set = 0; set < sets; set++) {
					this.launch(white.texture, white.start, white.size, 1.5);
				}
			} else {
				const [pictures, kind, speed = 1] = effect.coins;
				const look = COIN_LOOKS[kind];
				for (const [texture, size] of pictures) {
					this.launch(texture, () => [-18 - random(30), look], size, speed);
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	follow() {
		const at = this.state.parent.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
	}

	/** a set of squares from the effect's spot (the client then lowers the effect, which nothing sees) */
	launch(texture, start, size, speed) {
		this.follow();
		const sprays = this.LaunchEffectPrim(PP.PP_INTIMIDATE, vec3(0, 0, 0), Sprays);
		this.state.currentPrimitive = sprays;
		sprays.state.renderFlag = 1 | 4;
		sprays.state.duration = this.state.duration;
		sprays.spray(texture, start, size, speed, this.state.deltaPos);
	}
}

for (const id of SPRAYS.keys()) {
	registerRagEffect(id, SprayEffect);
}
