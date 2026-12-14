/**
 * Renderer/Effects/Rag/ThrowItem.js
 *
 * An item thrown from a character to its target in an arc, leaving a short trail: the Alchemist's throws (EF_THROWITEM
 * to EF_THROWITEM9: potions, bottles, a stone, coins...) and EF_THROWITEM10 (a coin), 11 ids (CRagEffect's
 * ThrowItem, its PP_THROWITEM primitive moved by PrimThrowItem and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ThrowItemDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the item's picture, a small square facing the camera and turning (10 degrees a tick; the spun ones
 * 45), flies from the character's feet to the target (the effect's deltaPos) in so many steps: a 25th of the way
 * each tick, or for the stone and the spun ones, 2 or 3 a tick. It climbs and falls along a half sine (30 high; the
 * stone 10, the spun ones 1) as it goes, and drifts to the target's height. Every other tick it leaves its last
 * place behind for a trail of three, dimmer and dimmer. Once there it fades, 20 a tick. Most throws are lit
 * (blended): green (EF_THROWITEM), white, or tinted by the effect's count (EF_THROWITEM2, 5 and 11: red, orange,
 * yellow, white, blue, or flashed white; none for others); EF_THROWITEM4 throws two, 5 and 10 ticks in. On the
 * Einbroch field (ecl_fild01) they are dimmer.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. No random numbers.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt8, toInt16, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalY >= 0 ? angle : 360 - angle;
		}
	}
	return 180;
}

/** a right angle on, wrapped */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/**
 * The client's kinds of throw: how big the picture is, its step a tick (or a 25th of the way), how high it arcs,
 * how fast it turns, its colour (by the effect's count, for the tinted ones), whether its corners go the other way
 * round, and when it is thrown
 */
const KINDS = {
	0: { size: 3, arc: 30, turn: 10, color: [135, 255, 135], mirrored: true },
	1: { size: 3, arc: 30, turn: 10, tinted: true, mirrored: true },
	2: { size: 2, step: 2, arc: 10, turn: 10, color: [255, 255, 255] },
	3: { size: 4, step: 3, arc: 1, turn: 45, color: [255, 200, 255], from: 330 },
	10: { size: 3, arc: 30, turn: 10, color: [255, 255, 255], mirrored: true, at: 5 },
	11: { size: 3, arc: 30, turn: 10, color: [255, 255, 255], mirrored: true, at: 10 }
};

/** the tinted throws' colours, by the effect's count (6 flashed, rather than lit; none past it) */
const TINTS = {
	1: [255, 135, 135],
	2: [255, 205, 135],
	3: [255, 255, 135],
	4: [255, 255, 255],
	5: [135, 135, 255],
	6: [255, 255, 255]
};

/** the thrown item, and its trail */
export class Thrown extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = KINDS[0];
		this.tint = 0;
		this.process = 0;
		/** the item, then its trail: where each is, its turn and its alpha */
		this.places = Array.from({ length: 4 }, () => ({ at: vec3(0, 0, 0), turn: 0, alpha: 0 }));
		this.target = vec3(0, 0, 0);
		this.way = 0;
		this.step = 0;
		this.rise = 0;
		this.height = 0;
		this.steps = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} kind of KINDS
	 * @param {number} tint the effect's count
	 * @param {object} from the character
	 * @param {object} target
	 */
	throw(texture, kind, tint, from, target) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.kind = kind;
		this.tint = toInt8(tint);
		this.target = vec3(target.x, target.y, target.z);
		const x = f(target.x - from.x);
		const z = f(target.z - from.z);
		const length = f(Math.sqrt(f(f(x * x) + f(z * z))));
		const item = this.places[0];
		item.at = vec3(from.x, 0, from.z);
		item.turn = kind.from || 0;
		item.alpha = 255;
		this.height = f(from.y - 8);
		this.step = kind.step || f(length / 25);
		this.rise = f(f(this.step / length) * f(target.y - from.y));
		for (let steps = 0; steps < 100; steps++) {
			if (length < f(steps * this.step)) {
				this.steps = steps;
				break;
			}
		}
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
		const places = this.places;
		const item = places[0];
		this.process += 1;
		if (this.process % 2 === 1) {
			// the trail moves up
			for (let at = 3; at > 0; at--) {
				if (this.process > at) {
					places[at] = {
						at: vec3(places[at - 1].at.x, places[at - 1].at.y, places[at - 1].at.z),
						turn: places[at - 1].turn,
						alpha: Math.max(0, toInt16(places[at - 1].alpha - (at === 1 ? 150 : 25)))
					};
				}
			}
		}
		item.turn = toInt16(item.turn + this.kind.turn);
		if (item.turn >= 360) {
			item.turn = toInt16(item.turn - 360);
		}
		if (this.process === 1) {
			this.way = heading(f(this.target.x - item.at.x), f(this.target.z - item.at.z));
		}
		const done = f(this.process / this.steps);
		if (done > 1.0499999523162842) {
			item.alpha = Math.max(0, toInt16(item.alpha - 20));
		} else {
			const arc = toInt(f(180 * Math.min(done, 1)));
			this.height = f(this.height + this.rise);
			const lift = this.kind.arc === 1 ? sine(arc) : f(sine(arc) * this.kind.arc);
			item.at.y = f(this.height - lift);
			item.at.x = f(item.at.x + f(this.step * cosine(this.way)));
			item.at.z = f(item.at.z + f(this.step * sine(this.way)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const kind = this.kind;
		const color = kind.tinted ? TINTS[this.tint] : kind.color;
		if (!color) {
			return;
		}
		const lit = !(kind.tinted && this.tint === 6);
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
			const reach = f(f(f(kind.size * sine(0)) * f(0.05)) + kind.size);
			const angles = [place.turn];
			for (let corner = 1; corner < 4; corner++) {
				angles.push(quarterOn(angles[corner - 1]));
			}
			const [one, two, three, four] = angles.map(angle => {
				const point = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(place.at.x + point.x), f(place.at.y + point.y), f(place.at.z + point.z));
			});
			const corners = kind.mirrored ? [two, one, four, three] : [one, two, three, four];
			this.quad(corners, place.alpha, color, lit ? BLENDED : ADDED, out);
		}
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], alpha, color, blend, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? rt.toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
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

const ITEMS = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\';

/** Each id: what it throws, as [picture, kind] */
export const THROWN_ITEMS = new Map([
	[EF.EF_THROWITEM, [[`${ITEMS}\xba\xf3\xba\xb4.bmp`, 0]]],
	[EF.EF_THROWITEM2, [[`${ITEMS}\xba\xf3\xc6\xf7\xbc\xc7\xba\xb4.bmp`, 1]]],
	[EF.EF_THROWITEM3, [[`${ITEMS}\xb5\xb9.bmp`, 2]]],
	[
		EF.EF_THROWITEM4,
		[
			[`${ITEMS}\xc8\xad\xbf\xb0\xba\xb4.bmp`, 10],
			[`${ITEMS}\xbf\xb0\xbb\xea\xba\xb4.bmp`, 11]
		]
	],
	[EF.EF_THROWITEM5, [[`${ITEMS}\xb9\xf6\xbc\xad\xc5\xa9\xc6\xf7\xbc\xc7.bmp`, 1]]],
	[EF.EF_THROWITEM6, [[`${ITEMS}\xba\xa3\xb3\xd1\xb3\xaa\xc0\xcc\xc7\xc1.bmp`, 3]]],
	[EF.EF_THROWITEM7, [[`${ITEMS}\xbc\xf6\xb8\xae\xb0\xcb.bmp`, 3]]],
	[EF.EF_THROWITEM8, [[`${ITEMS}\xc4\xed\xb3\xaa\xc0\xcc_\xb5\xb6.bmp`, 3]]],
	[EF.EF_THROWITEM9, [[`${ITEMS}\xc7\xb3\xb8\xb6_\xbf\xad\xc8\xad.bmp`, 3]]],
	[EF.EF_THROWITEM10, [['effect\\coin_a.bmp', 3]]],
	[EF.EF_THROWITEM11, [[`${ITEMS}\xc6\xf8\xc5\xba\xb9\xf6\xbc\xb8\xc6\xf7\xc0\xda.bmp`, 1]]]
]);

/** the master: follows the character, and throws on its tick */
export class ThrowItemEffect extends Effect {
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
		for (const [texture, number] of THROWN_ITEMS.get(this.state.type)) {
			const kind = KINDS[number];
			if (this.state.stateCnt === (kind.at || 0)) {
				const thrown = this.LaunchEffectPrim(PP.PP_THROWITEM, vec3(0, 0, 0), Thrown);
				this.state.currentPrimitive = thrown;
				thrown.state.renderFlag = 1 | 4;
				thrown.state.duration = this.state.duration;
				thrown.throw(texture, kind, this.state.count, position, this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of THROWN_ITEMS.keys()) {
	registerRagEffect(id, ThrowItemEffect);
}
