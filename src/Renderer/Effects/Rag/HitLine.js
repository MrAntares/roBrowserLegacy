/**
 * Renderer/Effects/Rag/HitLine.js
 *
 * White sparks flying off a hit: bouncing sparks (EF_HITLINE, EF_HITLINE2, EF_HITLINE8; CRagEffect's WhiteSparks, its
 * PP_HITLINE primitives drawn by RenderHitLine) and arcing streaks (EF_HITLINE3, EF_HITLINE6, EF_HITLINE7;
 * WhiteSparkStreak; EF_HITLINE4, White02Burst; EF_HITLINE5, WhiteSparkRing; their PP_HITLINE3 primitives drawn by
 * RenderHitLine3): 8 ids.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HitLineDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with the flags and colour
 * of the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: each spark is a thin three-sided tube of effect\white02.bmp, added, along the path it has flown
 * (its trail), in a random direction across the ground.
 * - A bouncing spark (4 a tick for the first 4 ticks, 4 sparks each) waits up to 25 ticks, then flies 6 to 13 out
 *   and up in arcs, each bounce 70% the size of the last, leaving a trail of its last 20 places, fading towards the
 *   tail; from its 36th tick it fades 5 a tick. It stays where it was struck. Its colour is warm white (EF_HITLINE2
 *   red, which also lights the character red from its 10th tick to its 20th; EF_HITLINE8 blue).
 * - An arcing streak flies one arc only, ending on the ground and following its character, with a shorter trail (3
 *   to 5 places) and a random thickness. EF_HITLINE7's (blue, 2 ticks of them) start part flown; EF_HITLINE6's
 *   (white, 5 ticks of them, a blue glow round each) wait 30 to 70 ticks. EF_HITLINE3 sends none: the client's
 *   streaks of its kind are given no ticks to start on. EF_HITLINE4's (4 ticks of them, from its 6th) are thinner,
 *   wait up to 30 ticks and leave 4 places; EF_HITLINE5's (3 ticks of them) fly away from where the effect was aimed,
 *   within 60 degrees of straight away, 6 to 12 out, wait 25 to 45 ticks and leave 3 places. Both are white with the
 *   blue glow.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees (180 when there is none) */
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

const SOURCE_BLEND = 5;
const ADDED = 2;
const PICTURE = 'effect\\white02.bmp';

/** each id: sparks or streaks, and their kind (the client's number for it) */
export const HIT_LINES = new Map([
	[EF.EF_HITLINE, { sparks: true, kind: 0 }],
	[EF.EF_HITLINE2, { sparks: true, kind: 2, glow: [255, 120, 50] }],
	[EF.EF_HITLINE8, { sparks: true, kind: 8 }],
	[EF.EF_HITLINE3, { kind: 0, ticks: [0, -1] }],
	[EF.EF_HITLINE4, { kind: 3, ticks: [6, 9], shape: 'burst' }],
	[EF.EF_HITLINE5, { kind: 3, ticks: [0, 2], shape: 'ring' }],
	[EF.EF_HITLINE6, { kind: 3, ticks: [0, 4] }],
	[EF.EF_HITLINE7, { kind: 1, ticks: [0, 1] }]
]);

/** a bounce shrinks to this of the last */
const BOUNCE = f(0.7);

/** four sparks (or streaks), a primitive of the client's: what they share */
class Lines extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = 0;
		this.lines = [];
		this.triangles = Array.from({ length: 512 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * one side of a tube from a to b (from where the line started), the sides 120 degrees round it, square to its
	 * heading (the client's)
	 * @param {object} a
	 * @param {object} b
	 * @param {object} from
	 * @param {number} radius
	 * @param {number} lift added to each side's height
	 * @param {Function} colorOf (side) → [alpha, red, green, blue], or null to leave it out
	 * @param {Function} order the quad's corners from (last a, a, b, last b)
	 * @param {object} out
	 */
	tube(a, b, from, radius, lift, colorOf, order, out) {
		const across = toInt16((heading(f(a.x - b.x), f(a.z - b.z)) + 90) % 360);
		const start = vec3(f(a.x + from.x), f(a.y + from.y), f(a.z + from.z));
		const end = vec3(f(b.x + from.x), f(b.y + from.y), f(b.z + from.z));
		let lastA = null;
		let lastB = null;
		for (let side = 0; side <= 3; side++) {
			const out1 = f(radius * cosine(side * 120));
			const up = f(f(radius * sine(side * 120)) + lift);
			const x = f(out1 * cosine(across));
			const z = f(out1 * sine(across));
			const nextA = vec3(f(start.x + x), f(start.y + up), f(start.z + z));
			const nextB = vec3(f(end.x + x), f(end.y + up), f(end.z + z));
			if (side > 0) {
				const color = colorOf();
				if (color) {
					this.quad(order(lastA, nextA, nextB, lastB), color, out);
				}
			}
			lastA = nextA;
			lastB = nextB;
		}
	}

	/** two triangles of the picture (the client's RenderTeiRect, its points as given) */
	quad([one, two, three, four], [alpha, ...rgb], out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = rgb.map((value, channel) =>
			toUint8(channels[channel] !== -1 ? channels[channel] : value)
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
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

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const line of this.lines) {
			if (line.alpha > 0 && line.process > 0) {
				this.drawLine(line, out);
			}
		}
	}
}

/** bouncing sparks */
export class Sparks extends Lines {
	/** @param {number} kind */
	start(kind) {
		this.texture = rt.g_texMgr.Load(PICTURE, 0, 0, 1, 0);
		this.kind = kind;
		const at = this.state.master.render.position;
		for (let index = 0; index < 4; index++) {
			const process = -random(26);
			const alpha = random(51) + 125;
			const angle = random(360);
			const reach = f(random(8) + 6);
			this.lines.push({
				process,
				alpha,
				angle,
				reach,
				from: vec3(at.x, at.y, at.z),
				// its trail: how far round its arc (0 to 180) and how many bounces in, now and before
				arcs: new Array(21).fill(0),
				bounces: new Array(21).fill(0)
			});
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const line of this.lines) {
			line.process += 1;
			if (line.process <= 0) {
				continue;
			}
			if (line.process > 35) {
				line.alpha = Math.max(0, line.alpha - 5);
			}
			line.arcs[0] = f(line.arcs[0] + 8);
			if (line.arcs[0] > 180) {
				line.arcs[0] = f(line.arcs[0] - 180);
				line.bounces[0] += 1;
			}
			line.arcs.copyWithin(1, 0, 20);
			line.bounces.copyWithin(1, 0, 20);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** where on its path a spark was, so many places back */
	place(line, back) {
		let reach = 0;
		let scale = 1;
		for (let bounce = 0; bounce < line.bounces[back]; bounce++) {
			reach = f(reach + f(f(line.reach * 2) * scale));
			scale = f(scale * BOUNCE);
		}
		if (line.arcs[back] > 0) {
			reach = f(reach + f(f(line.arcs[back] / 90) * f(line.reach * scale)));
		}
		const y = f(f(f(-line.reach * sine(toInt16(line.arcs[back]))) * 1.5) * scale);
		return vec3(f(reach * cosine(line.angle)), y, f(reach * sine(line.angle)));
	}

	drawLine(line, out) {
		for (let back = 0; back < 20; back++) {
			const a = this.place(line, back);
			const b = this.place(line, back + 1);
			const tail = (20 - back) * 7;
			const color = { 2: [255, 200 - tail, 200 - tail], 8: [150 - tail, 150 - tail, 255] }[this.kind] || [
				255,
				200,
				150 - tail
			];
			const alpha = line.alpha - back * 5;
			const order = (lastA, nextA, nextB, lastB) => [lastA, nextA, nextB, lastB];
			this.tube(a, b, line.from, f(0.1), 0, () => (alpha > 0 ? [alpha, ...color] : null), order, out);
		}
	}
}

/** arcing streaks */
export class Streaks extends Lines {
	/**
	 * @param {number} kind
	 * @param {string} [shape] 'burst' (EF_HITLINE4) or 'ring' (EF_HITLINE5)
	 */
	start(kind, shape) {
		this.texture = rt.g_texMgr.Load(PICTURE, 0, 0, 1, 0);
		this.kind = kind;
		const at = this.state.master.render.position;
		for (let index = 0; index < 4; index++) {
			if (shape) {
				this.lines.push(this.shaped(shape, at));
				continue;
			}
			let process;
			let radius = f(0.1);
			let alpha;
			if (kind === 1) {
				process = -random(11);
				alpha = random(51) + 125;
			} else if (kind === 3) {
				process = -30 - random(41);
				radius = f(0.07);
				alpha = random(121) + 125;
			} else {
				process = -random(26);
				alpha = random(51) + 125;
			}
			const angle = random(360);
			const reach = kind === 1 ? f(random(5) + 5) : f(random(6) + 6);
			const length = { 1: 3, 3: 4 }[kind] || 5;
			const thickness = f(f(random(7) * f(0.1)) + f(0.6));
			const arcs = new Array(21).fill(0);
			if (kind === 1) {
				// already part flown
				for (let step = 0; step < 10; step++) {
					arcs[0] = Math.min(180, f(arcs[0] + 6));
					arcs.copyWithin(1, 0, length);
				}
			}
			this.lines.push({
				process,
				radius,
				alpha,
				angle,
				reach,
				length,
				thickness,
				arcs,
				from: vec3(at.x, at.y, at.z)
			});
		}
	}

	/** one of EF_HITLINE4's or EF_HITLINE5's streaks, its numbers drawn in the client's order */
	shaped(shape, at) {
		const ring = shape === 'ring';
		const process = ring ? -(25 + random(21)) : -random(31);
		const alpha = random(121) + 125;
		let angle;
		if (ring) {
			// away from where the effect was aimed, give or take 60 degrees
			const target = this.state.master.state.deltaPos;
			angle = toInt16(heading(f(at.x - target.x), f(at.z - target.z)) + toInt16(random(121) - 60));
			if (angle >= 360) {
				angle = toInt16(angle - 360);
			}
			if (angle < 0) {
				angle = toInt16(angle + 360);
			}
		} else {
			angle = random(360);
		}
		const reach = ring ? f(random(7) + 6) : f(random(6) + 6);
		const thickness = f(f(random(7) * f(0.1)) + f(0.8));
		return {
			process,
			radius: ring ? f(0.06) : f(0.05),
			alpha,
			angle,
			reach,
			length: ring ? 3 : 4,
			thickness,
			arcs: new Array(21).fill(0),
			from: vec3(at.x, at.y, at.z)
		};
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.state.master.render.position;
		for (const line of this.lines) {
			line.process += 1;
			if (line.process <= 0) {
				continue;
			}
			if (line.process > 35) {
				line.alpha = Math.max(0, line.alpha - 5);
			}
			line.arcs[0] = Math.min(180, f(line.arcs[0] + 6));
			line.arcs.copyWithin(1, 0, line.length);
			line.from = vec3(at.x, at.y, at.z);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** where on its arc a streak was, so many places back */
	place(line, back) {
		const arc = line.arcs[back];
		const reach = arc > 0 ? f(f(arc / 90) * line.reach) : 0;
		const y = f(f(-line.reach * sine(toInt16(arc))) * line.thickness);
		return vec3(f(reach * cosine(line.angle)), y, f(reach * sine(line.angle)));
	}

	drawLine(line, out) {
		const order = (lastA, nextA, nextB, lastB) => [nextA, nextB, lastB, lastA];
		for (let back = 0; back < line.length; back++) {
			const a = this.place(line, back);
			const b = this.place(line, back + 1);
			const alpha = line.alpha - back * 10;
			const shade = 5 - back;
			// (only kinds 1 and 3 are ever sent)
			const color =
				this.kind === 1
					? [120 - shade * 22, 120 - shade * 22, 255]
					: [255 - shade * 30, 255 - shade * 30, 255 - shade * 30];
			this.tube(a, b, line.from, line.radius, -5, () => (alpha > 0 ? [alpha, ...color] : null), order, out);
			if (this.kind >= 3) {
				// a blue glow round it
				const glow = toInt(f((line.alpha - back * 10) * 0.5));
				this.tube(
					a,
					b,
					line.from,
					f(line.radius * rt.g_effectIconRadius),
					-5,
					() => (glow > 0 ? [glow, 0, 0, 255] : null),
					order,
					out
				);
			}
		}
	}
}

/** the master: on its character, sends sparks or streaks for its first few ticks */
export class HitLineEffect extends Effect {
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
		const effect = HIT_LINES.get(this.state.type);
		const tick = this.state.stateCnt;
		if (effect.sparks ? tick <= 3 : tick >= effect.ticks[0] && tick <= effect.ticks[1]) {
			const Class = effect.sparks ? Sparks : Streaks;
			const lines = this.LaunchEffectPrim(effect.sparks ? PP.PP_HITLINE : PP.PP_HITLINE3, vec3(0, 0, 0), Class);
			this.state.currentPrimitive = lines;
			lines.state.renderFlag = 1 | 4;
			lines.state.duration = this.state.duration;
			lines.start(effect.kind, effect.shape);
		}
		if (effect.glow && tick >= 10 && tick <= 20) {
			if ((actor.render.flags & 8) === 0) {
				actor.render.flags = (actor.render.flags + 8) >>> 0;
			}
			actor.SetColor(-1, ...effect.glow);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of HIT_LINES.keys()) {
	registerRagEffect(id, HitLineEffect);
}
