/**
 * Renderer/Effects/Rag/StatusChange.js
 *
 * The signs of a stat going up or down over a character: EF_STATUS_PATK_UP and _DOWN, EF_STATUS_SMATK_UP and _DOWN,
 * EF_STATUS_PATK_SMATK_UP, EF_STATUS_RES_UP and _DOWN, EF_STATUS_MRES_UP and _DOWN, EF_STATUS_HPLUS_UP and _DOWN,
 * EF_STATUS_CRATE_UP and _DOWN, 13 ids (CRagEffect's AgilityChange: a PP_2DTEXTURE sign moved by Move2DPrimitive and
 * drawn by Render2DPrimitive, and PP_3DCROSSTEXTURE streaks moved by MoveEffectPrimitive and drawn by
 * RenderCrossPlanes).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/StatusChangeDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the stat's sign, on the screen over the character (at 0.625 of its picture's size), fading in over
 * 15 frames and out over the last 15; going up, it rises from the character, slowing; going down, it starts 80
 * above and sinks, quickening. Every other tick, a streak of light (effect\ac_center2.tga, two thin planes crossed)
 * rises from round the character (cyan, steadily) or falls onto it (red, quickening), for 50 frames, fading in over
 * 20 and out over the last 20. Unlike most effects, the sign and the streaks move every frame, not every tick; the
 * sign follows the character's place on the screen as of the last tick. Both fade early to end with the effect.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers, per streak: its length, its direction from the character, and how far out it starts (and
 * going up, its speed).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a point turned and moved by a client matrix, as the client's MatrixMult */
export function transform(point, values) {
	const along = row =>
		f(
			f(f(f(point.y * values[3 + row]) + f(point.x * values[row])) + f(point.z * values[6 + row])) +
				values[9 + row]
		);
	return vec3(along(0), along(1), along(2));
}

/** the sign's and the streaks' white, and their depth and rhw on the screen (the sign's) */
const WHITE = [255, 255, 255];
const SCREEN_Z = 9.999999974752427e-7;
const SCREEN_RHW = 0.9999989867210388;

/**
 * Both fade alike (the client's ProcessAlpha and LimitAlpha): in at their speed up to their most; from their fade-out
 * tick, out by their own end. One launched too late to end with the effect stays dark.
 */
export class Fading extends Primitive {
	constructor() {
		super();
		this.alpha = 254;
		this.maxAlpha = 254;
		this.alphaSpeed = 0;
		this.fadeOutCnt = -1;
		this.cutShort = false;
		this.color = WHITE;
		this.argb = 0xffffffff;
		this.texture = null;
	}

	fade() {
		const state = this.state;
		const master = state.master.state;
		const left = master.duration - master.stateCnt;
		if (!this.cutShort && state.duration - state.stateCnt > left + 1) {
			// (only ever on its first frame: one starting dark stays so)
			this.cutShort = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		if (state.stateCnt === this.fadeOutCnt) {
			this.alphaSpeed = f(-f(this.alpha / (state.duration - state.stateCnt)) * 1);
		}
		this.alpha = Math.min(this.maxAlpha, Math.max(0, f(this.alphaSpeed + this.alpha)));
		const [red, green, blue] = this.color;
		this.argb = (((((((toInt(this.alpha) << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
	}

	/** the client submits its triangles without blends of their own */
	triangle(vertices) {
		const result = makeStruct('RenderTriangle');
		result.vertices = vertices;
		result.texture = this.texture;
		return result;
	}
}

/** the sign, on the screen */
export class StatusSign extends Fading {
	constructor() {
		super();
		this.width = 0;
		this.height = 0;
		this.speed = 0;
		this.accel = 0;
		/** where it starts from the character, and how far it has gone (on the screen) */
		this.start = { x: 0, y: 0 };
		this.moved = { x: 0, y: 0 };
		/** its heading: 0 up, 180 down */
		this.heading = 0;
		/** how far it is turned on the screen (Endure's streaks), and whether it stands on its place (the hits') */
		this.roll = 0;
		this.anchored = false;
	}

	/**
	 * @param {object} texture
	 * @param {boolean} up
	 */
	show(texture, up) {
		this.texture = texture;
		this.width = f(texture.Width() * 0.625);
		this.height = f(texture.Height() * 0.625);
		this.alpha = 0;
		this.maxAlpha = 200;
		this.alphaSpeed = f(200 / 15);
		this.fadeOutCnt = this.state.duration - 15;
		if (up) {
			this.speed = 1.5;
			this.accel = f(-f(this.speed / this.state.duration) * f(1.2));
		} else {
			this.start.y = -80;
			this.heading = 180;
			this.speed = 1;
			this.accel = -f(this.speed / this.state.duration);
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		at.x = f(master.screen.x + this.start.x);
		at.y = f(master.screen.y + this.start.y);
		this.speed = f(this.accel + this.speed);
		this.moved.x = f(f(rt.ClientSine(this.heading) * this.speed) + this.moved.x);
		this.moved.y = f(this.moved.y - f(rt.ClientCosine(this.heading) * this.speed));
		at.x = f(this.moved.x + at.x);
		at.y = f(this.moved.y + at.y);
		this.fade();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const { x, y } = this.render.position;
		const [width, height] = [this.width, this.height];
		// its foot (on the place unless it stands on it) and its head
		const foot = this.anchored ? 0 : height;
		const head = this.anchored ? f(-height + -height) : -height;
		// turned by its roll (the stat signs': 0)
		const sine = rt.ClientSine(toInt(this.roll));
		const cosine = rt.ClientCosine(toInt(this.roll));
		const left = f(-width * cosine);
		const top = f(-width * sine);
		const corner = (cornerX, cornerY, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			vertex.x = f(f(cornerX + x) - 0.5);
			vertex.y = f(f(cornerY + y) - 0.5);
			vertex.z = SCREEN_Z;
			vertex.rhw = SCREEN_RHW;
			vertex.diffuse = this.argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		const bottomLeft = () => corner(f(left - f(foot * sine)), f(top + f(foot * cosine)), 0, 1);
		const topLeft = () => corner(f(left - f(head * sine)), f(top + f(head * cosine)), 0, 0);
		const bottomRight = () =>
			corner(f(f(width * cosine) - f(foot * sine)), f(f(width * sine) + f(foot * cosine)), 1, 1);
		const topRight = corner(f(f(width * cosine) - f(head * sine)), 0, 1, 0);
		// its last corner's y, as the client adds it
		topRight.y = f(f(f(y + f(width * sine)) + f(head * cosine)) - 0.5);
		rt.g_renderer.SubmitTriangle(this.triangle([bottomLeft(), topLeft(), bottomRight()]), 1);
		rt.g_renderer.SubmitTriangle(this.triangle([bottomRight(), topLeft(), topRight]), 1);
	}
}

/** a streak: two thin planes crossed, rising or falling */
export class StatusStreak extends Fading {
	constructor() {
		super();
		this.width = 0;
		this.height = f(0.18);
		this.speed = 0;
		this.accel = 0;
		this.turn = new Matrix();
		this.start = vec3(0, 0, 0);
		this.moved = vec3(0, 0, 0);
	}

	/**
	 * @param {object} texture
	 * @param {boolean} up
	 */
	send(texture, up) {
		this.texture = texture;
		this.alpha = 0;
		this.maxAlpha = 200;
		this.alphaSpeed = f(200 / 20);
		this.fadeOutCnt = this.state.duration - 20;
		this.width = f((random(60) + 30) / 10);
		this.turn.MakeYRotation(rt.GetRadian(random(360)));
		this.start = transform(vec3(0, 0, random(7) + 2), this.turn.values);
		if (up) {
			this.turn.MakeXRotation(rt.GetRadian(90));
			this.speed = f((random(50) + 20) / 100);
			this.color = [0, 255, 255];
		} else {
			this.start.y = f(this.start.y - 20);
			this.turn.MakeXRotation(rt.GetRadian(-90));
			this.accel = 0.014999999664723873;
			this.color = [255, 0, 0];
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const from = master.render.position;
		const origin = vec3(f(from.x + this.start.x), f(from.y + this.start.y), f(from.z + this.start.z));
		this.speed = f(this.speed + this.accel);
		const step = transform(vec3(0, 0, this.speed), this.turn.values);
		this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
		const at = this.render.position;
		at.x = f(origin.x + this.moved.x);
		at.y = f(origin.y + this.moved.y);
		at.z = f(origin.z + this.moved.z);
		this.fade();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const [width, height] = [this.width, this.height];
		const at = this.render.position;
		const planes = [
			[vec3(-height, 0, width), vec3(-height, 0, -width), vec3(height, 0, width), vec3(height, 0, -width)],
			[vec3(0, -height, width), vec3(0, -height, -width), vec3(0, height, width), vec3(0, height, -width)]
		];
		for (const plane of planes) {
			const [one, two, three, four] = plane.map(corner => {
				const turned = transform(corner, this.turn.values);
				return vec3(f(at.x + turned.x), f(at.y + turned.y), f(at.z + turned.z));
			});
			const vertex = (point, u, v) => {
				const result = makeStruct('RenderVertex', { specular: 0xff000000 });
				rt.g_renderer.Project(point, view, result);
				result.diffuse = this.argb;
				result.u = u;
				result.v = v;
				return result;
			};
			for (const triangle of [
				this.triangle([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 0, 0)]),
				this.triangle([vertex(four, 1, 0), vertex(three, 0, 0), vertex(two, 1, 1)])
			]) {
				if (triangle.Visible()) {
					rt.g_renderer.SubmitTriangle(triangle, 1);
				}
			}
		}
	}
}

/** a sparkle's colour: each channel 255 one time in three, else 140 */
function tinted() {
	return [0, 0, 0].map(() => (rt.rand() % 3 === 0 ? 255 : 140));
}

/**
 * a falling sparkle of a curse (Masquerade's, CRagEffect::TintedRisingSparkles): a streak falling onto the character
 * as the stats' going down does, but a little further out and tinted at random, each of red, green and blue full in
 * one in three; unlike the stats' streaks it moves on ticks only (the client's slot 0 is not set to every frame).
 * Dance's (RisingSparkles) start lower, rise, and are tinted their own way.
 */
export class Sparkle extends StatusStreak {
	/**
	 * @param {object} texture
	 * @param {object} [how] drop: how far above the character it starts (20); accel: its drift each tick
	 *   (0.015, down); color: its colour, drawn last (by default each channel 255 one time in three, else 140)
	 */
	sparkle(texture, { drop = 20, accel = 0.014999999664723873, color = tinted } = {}) {
		this.texture = texture;
		this.alpha = 0;
		this.maxAlpha = 200;
		this.alphaSpeed = f(200 / 20);
		this.fadeOutCnt = this.state.duration - 20;
		this.turn.MakeYRotation(rt.GetRadian(random(360)));
		this.start = transform(vec3(0, 0, random(7) + 3), this.turn.values);
		this.start.y = f(this.start.y - drop);
		this.turn.MakeXRotation(rt.GetRadian(-90));
		this.accel = accel;
		this.width = f((random(60) + 30) / 10);
		this.color = color();
	}

	onProcess() {
		if (this.state.master && rt.g_updateTick === 0) {
			return true;
		}
		return super.onProcess();
	}
}

const SIGNS = 'effect\\status_effect\\';

/** Each id: its sign, and whether the stat goes up */
export const STATUS_CHANGES = new Map([
	[EF.EF_STATUS_PATK_UP, { sign: 'P_atk_Up.bmp', up: true }],
	[EF.EF_STATUS_PATK_DOWN, { sign: 'P_atk_Down.bmp', up: false }],
	[EF.EF_STATUS_SMATK_UP, { sign: 'S_matk_Up.bmp', up: true }],
	[EF.EF_STATUS_SMATK_DOWN, { sign: 'S_matk_Down.bmp', up: false }],
	[EF.EF_STATUS_PATK_SMATK_UP, { sign: 'P_atk_S_matk_Up.bmp', up: true }],
	[EF.EF_STATUS_RES_UP, { sign: 'Res_Up.bmp', up: true }],
	[EF.EF_STATUS_RES_DOWN, { sign: 'Res_Down.bmp', up: false }],
	[EF.EF_STATUS_MRES_UP, { sign: 'Mres_Up.bmp', up: true }],
	[EF.EF_STATUS_MRES_DOWN, { sign: 'Mres_Down.bmp', up: false }],
	[EF.EF_STATUS_HPLUS_UP, { sign: 'H_plus_Up.bmp', up: true }],
	[EF.EF_STATUS_HPLUS_DOWN, { sign: 'H_plus_Down.bmp', up: false }],
	[EF.EF_STATUS_CRATE_UP, { sign: 'C_rate_Up.bmp', up: true }],
	[EF.EF_STATUS_CRATE_DOWN, { sign: 'C_rate_Down.bmp', up: false }]
]);

/**
 * the master: follows the character (on the screen too), shows the sign with its sound on its first tick, and
 * sends a streak every other tick
 */
export class StatusChangeEffect extends Effect {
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
		const onScreen = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, cameraView().values, onScreen);
		this.screen = { x: onScreen.x, y: onScreen.y };
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		const { sign, up } = STATUS_CHANGES.get(this.state.type);
		if (this.state.stateCnt === 0) {
			const shown = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), StatusSign);
			this.state.currentPrimitive = shown;
			const texture = rt.g_texMgr.Load(SIGNS + sign, 0, 0, 1, 0);
			if (texture === null) {
				return false;
			}
			shown.state.duration = this.state.duration;
			shown.show(texture, up);
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const sound = up ? 'effect\\EF_IncAgility.wav' : 'effect\\EF_DecAgility.wav';
			rt.g_soundMgr.PlayWave(sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if ((this.state.stateCnt & 1) === 0) {
			const texture = rt.g_texMgr.Load('effect\\ac_center2.tga', 0, 0, 1, 0);
			const streak = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), StatusStreak);
			this.state.currentPrimitive = streak;
			if (texture === null) {
				return false;
			}
			streak.state.duration = 50;
			streak.send(texture, up);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of STATUS_CHANGES.keys()) {
	registerRagEffect(id, StatusChangeEffect);
}
