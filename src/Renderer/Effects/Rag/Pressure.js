/**
 * Renderer/Effects/Rag/Pressure.js
 *
 * A picture spiralling down onto a character over a ring spreading on the ground: Pressure and Shield Press
 * (EF_PRESSURE, EF_PRESSURE2, EF_PRESSURE3), the Slim potions (EF_SLIM, EF_SLIM2, EF_SLIM3), the ring alone
 * (EF_GROUNDSHAKE, EF_GROUNDSHAKE2) and Stasis (EF_STASIS: six rings, and the character flashing blue), 9 ids
 * (CRagEffect's TexturedRain and TexturedLevelRing: their PP_PRESSURE primitive moved by PrimBubbleSwirl and drawn
 * by RenderFieldPanel, and their PP_GROUNDSHAKE moved by PrimGrowFollow and drawn by RenderSizedSquare).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PressureDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle, sound by sound and frame by frame,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn:
 * - the falling picture: a square facing the camera, from 115 (Slim's: 80) above the character, turning 15
 *   degrees and coming down 3 a tick for 32 ticks (Slim's stop at 24), with a trail of three fainter copies of
 *   where it was; it brightens for 10 ticks and from the 33rd fades, when the screen shakes (Slim's do not
 *   shake). EF_PRESSURE3's three come from 115 to 170 above and spin until they are low and on the far side,
 *   when the screen shakes and they go on as the others;
 * - the ring: a square on the ground (5 above; Stasis': 5 to 10) that starts after a while (28 ticks for
 *   Pressure, 16 for Slim, 10 to 30 for Stasis'), grows by 7% a tick, brightens for 10 ticks and then fades.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the next corner of a square, a quarter turn on */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** the client's game message that shakes the screen (MM_QUAKE) */
const QUAKE = 122;

/** the client's folders and sounds (in its code page) */
const ITEMS = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\';
const PRESS = 'effect\\\xc7\xc1\xb7\xb9\xbc\xc5.wav';
const EXPLOSIVE = 'effect\\explosive_1_128.bmp';
const SLIM_RING = 'effect\\bbbb.bmp';

/**
 * The falling pictures' kinds (the client's): where they start (how far up, how far out), whether they wait to
 * come round (EF_PRESSURE3's), whether they stop turning at 24 and never shake the screen (Slim's), and how they
 * are drawn
 */
const FALLS = {
	0: { up: -115, reach: 12, color: [255, 255, 255], blend: ADDED },
	1: { up: -80, reach: 8, stops: true, color: [255, 135, 135], blend: BLENDED },
	2: { up: -80, reach: 8, stops: true, color: [255, 255, 135], blend: BLENDED },
	3: { up: -80, reach: 8, stops: true, color: [255, 255, 255], blend: BLENDED },
	4: { up: -115, reach: 14, waits: true, color: [255, 255, 255], blend: ADDED }
};

/** The rings' kinds (the client's levels): colour, drawn twice, on top of everything, brightening faster */
const RINGS = {
	0: { color: [255, 255, 255] },
	1: { color: [255, 0, 0], twice: true },
	2: { color: [255, 255, 0] },
	3: { color: [55, 55, 255], uneven: true },
	4: { color: [5, 5, 255], onTop: true, quick: true },
	10: { color: [155, 5, 5], onTop: true }
};

/** two triangles of a picture (the client's RenderTeiRect) */
function quad(primitive, [one, two, three, four], alpha, color, blend, onTop, out) {
	const channels = primitive.state.master.state.colorChannels;
	const [red, green, blue] = color.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
	const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
	const vertex = (point, u, v) => {
		const result = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(point, out.view, result);
		result.diffuse = argb;
		result.u = u;
		result.v = v;
		if (onTop) {
			result.z = 9.999999717180685e-10;
			result.rhw = 1;
		}
		return result;
	};
	submit(primitive, [vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], destination, out);
	submit(primitive, [vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], destination, out);
}

/** the client fills its triangles in turn, moving on only past one it submits */
function submit(primitive, vertices, destination, out) {
	const triangle = primitive.triangles[out.count];
	triangle.vertices = vertices;
	triangle.texture = primitive.texture;
	triangle.sourceBlend = SOURCE_BLEND;
	triangle.destinationBlend = destination;
	if (triangle.Visible()) {
		rt.g_renderer.SubmitTriangle(triangle, toUint16(primitive.state.renderFlag));
		out.count += 1;
	}
}

function follow(primitive) {
	const at = primitive.state.master.render.position;
	primitive.render.position.x = at.x;
	primitive.render.position.y = at.y;
	primitive.render.position.z = at.z;
}

/** the falling picture and its trail */
export class Fall extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = FALLS[0];
		this.process = 0;
		this.waits = false;
		/** how far above the character it is */
		this.height = 0;
		/** the picture, then its trail */
		this.places = Array.from({ length: 4 }, () => ({ turn: 0, reach: 0, alpha: 0, at: vec3(0, 0, 0) }));
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} number its kind, of FALLS
	 */
	fall(texture, number) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		const kind = FALLS[number];
		this.kind = kind;
		this.waits = Boolean(kind.waits);
		const lead = this.places[0];
		lead.reach = f(kind.reach);
		this.height = kind.waits ? f(kind.up - (rt.rand() % 56)) : kind.up;
		const turn = rt.rand() % 360;
		lead.turn = turn >= 0 ? turn : 0;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		follow(this);
		const [lead, ...trail] = this.places;
		this.process += 1;
		// the trail takes the places the picture had, fainter (the client does not copy into the trail before its
		// second tick, nor take alphas below 0, but what it would copy then is dark, and a dark place is not drawn)
		for (let index = 3; index > 0; index--) {
			const from = this.places[index - 1];
			const to = trail[index - 1];
			to.turn = from.turn;
			to.reach = from.reach;
			to.alpha = from.alpha - (index === 1 ? 100 : 25);
			to.at = vec3(from.at.x, from.at.y, from.at.z);
		}
		if (this.process <= 10) {
			lead.alpha += 20;
		}
		if (this.waits || this.process <= 32) {
			if (this.waits || !this.kind.stops || this.process <= 24) {
				lead.turn -= 15;
				if (lead.turn < 0) {
					lead.turn += 360;
				}
				this.height = f(this.height + 3);
			}
			const at = this.render.position;
			lead.at = vec3(f(at.x + 0), f(at.y + this.height), f(at.z + 0));
			if (this.waits && this.height >= -60 && lead.turn >= 250 && lead.turn <= 280) {
				this.waits = false;
				rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			}
		} else {
			if (!this.kind.stops && this.process === 33) {
				rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			}
			lead.alpha = Math.max(0, lead.alpha - 5);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const dimmed = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const place of this.places) {
			if (place.alpha <= 0) {
				continue;
			}
			if (dimmed && place.alpha > 100) {
				place.alpha = 100;
			}
			// the client's breathing size, which stays still
			const reach = f(f(f(place.reach * sine(0)) * f(0.05)) + place.reach);
			const angles = [place.turn];
			for (let corner = 1; corner < 4; corner++) {
				angles.push(quarterOn(angles[corner - 1]));
			}
			const [one, two, three, four] = angles.map(angle => {
				const point = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(place.at.x + point.x), f(place.at.y + point.y), f(place.at.z + point.z));
			});
			quad(this, [two, one, four, three], place.alpha, this.kind.color, this.kind.blend, false, out);
		}
	}
}

/** the ring on the ground */
export class Ring extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = RINGS[0];
		this.process = 0;
		this.reach = 0;
		this.height = 0;
		this.alpha = 0;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} wait ticks before it starts (as a negative process)
	 * @param {number} level its kind, of RINGS
	 */
	spread(texture, wait, level) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.kind = RINGS[level];
		this.process = wait;
		this.reach = this.kind.uneven ? 13 : 15;
		this.height = this.kind.uneven ? f(-5 - (rt.rand() % 6)) : -5;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		follow(this);
		this.process += 1;
		if (this.process > 0) {
			if (this.process <= 10) {
				this.alpha += this.kind.quick ? 6 : 2;
			}
			this.reach = f(this.reach * f(1.07));
			if (this.process > 10) {
				this.alpha = Math.max(0, this.alpha - 1);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const extra = f(f(this.reach * f(0.1)) * f(sine(0) + 1));
		const radius = this.reach * 0.8 + extra;
		const at = this.render.position;
		const corners = [0, 90, 180, 270].map(angle =>
			vec3(f(at.x + f(cosine(angle) * radius)), f(at.y + this.height), f(at.z + f(sine(angle) * radius)))
		);
		// drawn even before it shows (at an alpha of 0), as the client does
		for (let time = this.kind.twice ? 2 : 1; time > 0; time--) {
			quad(this, corners, this.alpha, this.kind.color, ADDED, this.kind.onTop, out);
		}
	}
}

/** Each id: its sounds ([tick, wave]), falling pictures ([texture, kind]) and rings ([texture, wait, level]) */
export const PRESSURES = new Map([
	[EF.EF_GROUNDSHAKE, { rings: [[EXPLOSIVE, 0, 4]] }],
	[EF.EF_GROUNDSHAKE2, { rings: [[EXPLOSIVE, 0, 10]] }],
	[EF.EF_PRESSURE, { sounds: [[3, PRESS]], falls: [['effect\\cross_old.bmp', 0]], rings: [[EXPLOSIVE, -28, 0]] }],
	[
		EF.EF_PRESSURE2,
		{
			sounds: [
				[3, PRESS],
				[25, 'effect\\LG_SHIELDPRESS.wav']
			],
			falls: [['effect\\shield.bmp', 0]],
			rings: [[EXPLOSIVE, -28, 0]]
		}
	],
	[
		EF.EF_PRESSURE3,
		{
			sounds: [
				[3, PRESS],
				[22, 'effect\\S\xb9\xd9\xb7\xb9\xc6\xbc\xb8\xa3\xbd\xba\xc7\xc7\xbe\xee.wav']
			],
			falls: [
				[ITEMS + '\xbd\xba\xc7\xc7\xbe\xee.bmp', 4],
				[ITEMS + '\xc6\xc4\xc0\xcc\xc5\xa9.bmp', 4],
				[ITEMS + '\xb1\xc3\xb1\xd7\xb4\xd2.bmp', 4]
			],
			rings: [[EXPLOSIVE, -28, 0]]
		}
	],
	[
		EF.EF_SLIM,
		{ falls: [[ITEMS + '\xb7\xb9\xb5\xe5\xbd\xbd\xb8\xb2\xc6\xf7\xbc\xc7.bmp', 1]], rings: [[SLIM_RING, -16, 1]] }
	],
	[
		EF.EF_SLIM2,
		{
			falls: [[ITEMS + '\xbf\xbb\xb7\xce\xbf\xec\xbd\xbd\xb8\xb2\xc6\xf7\xbc\xc7.bmp', 2]],
			rings: [[SLIM_RING, -16, 2]]
		}
	],
	[
		EF.EF_SLIM3,
		{
			falls: [[ITEMS + '\xc8\xad\xc0\xcc\xc6\xae\xbd\xbd\xb8\xb2\xc6\xf7\xbc\xc7.bmp', 3]],
			rings: [[SLIM_RING, -16, 0]]
		}
	],
	[
		EF.EF_STASIS,
		{
			flashes: true,
			rings: [1, 2, 3, 4, 5, 6].map(n => [`effect\\thunder_ball_000${n}.bmp`, -6 - 4 * n, 3])
		}
	]
]);

/** the master: follows the character, sounds, and puts its pictures and rings on at its start */
export class PressureEffect extends Effect {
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
		const effect = PRESSURES.get(this.state.type);
		const tick = this.state.stateCnt;
		for (const [at, wave] of effect.sounds || []) {
			if (tick === at) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				rt.g_soundMgr.PlayWave(wave, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
			}
		}
		if (effect.flashes) {
			this.flash(actor);
		}
		if (tick === 0) {
			for (const [texture, kind] of effect.falls || []) {
				const fall = this.launch(PP.PP_PRESSURE, Fall);
				fall.fall(texture, kind);
			}
			for (const [texture, wait, level] of effect.rings) {
				const ring = this.launch(PP.PP_GROUNDSHAKE, Ring);
				ring.spread(texture, wait, level);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}

	/** Stasis: its sound, and the character flashing blue every other tick from the 6th to the 40th */
	flash(actor) {
		const tick = this.state.stateCnt;
		if (tick === 6) {
			rt.g_soundMgr.PlayWave('effect\\wl_stasis.wav', 0, 0, 0, 250, 40, 1.0, 0);
		}
		if (tick >= 6 && tick <= 40) {
			if (tick % 2 === 0) {
				if ((actor.render.flags & 1) === 0) {
					actor.render.flags = (actor.render.flags + 1) >>> 0;
				}
				actor.SetColor(-1, 0, 0, 255);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
	}
}

for (const id of PRESSURES.keys()) {
	registerRagEffect(id, PressureEffect);
}
