/**
 * Renderer/Effects/Rag/GroundGlow.js
 *
 * Rippling bands round a character's feet: the ensemble and stealth glows (EF_BOTTOM_BARRIER, EF_BOTTOM_ETERNALCHAOS,
 * EF_BOTTOM_SIEGFRIED, EF_BOTTOM_STEALTH; CRagEffect's TexturedGlow, its PP_GI_5 primitive drawn by Render3DCasting)
 * and the flaring rings of the Taekwon floors (EF_BOTTOM_DE, EF_BOTTOM_VI, EF_BOTTOM_VO, EF_BOTTOM_SUITON;
 * TexturedFlare, its PP_GI_4 drawn by Render3DCasting_LowPolygon): 8 ids.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GroundGlowDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, following the character:
 * - a glow: a band of 21 upright panels round 315 degrees of a ring, 25 to 34 high, turning 3 degrees a tick, the
 *   ring breathing between 2 and 4 out and the panels' heights rippling; faint (40 to 50), and coloured by the
 *   kind (yellowish, or blue for Siegfried's);
 * - a flare: a full ring of 10 panels 15 high that starts at 2.14 out and spreads, leaning over as it goes and
 *   brightening while within 2.5, then fading; once faded (or leant right over) it starts again; its heights
 *   ripple. Blended white, or blue for Suiton's.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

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

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** the client's tints by number (of RenderTeiRect's): colour and blend */
const TINTS = {
	0: { color: [255, 255, 255], blend: BLENDED },
	4: { color: [100, 100, 255], blend: ADDED },
	8: { color: [255, 255, 170], blend: ADDED },
	14: { color: [120, 120, 255], blend: BLENDED }
};

/** each id: glow or flare, its picture and its tint */
export const GROUND_GLOWS = new Map([
	[EF.EF_BOTTOM_BARRIER, { glow: true, picture: 'effect\\slash01.tga', tint: 8 }],
	[EF.EF_BOTTOM_ETERNALCHAOS, { glow: true, picture: 'effect\\twirl.bmp', tint: 8 }],
	[EF.EF_BOTTOM_SIEGFRIED, { glow: true, picture: 'effect\\twirl.bmp', tint: 4 }],
	[
		EF.EF_BOTTOM_STEALTH,
		{ glow: true, picture: 'effect\\\xbd\xe3\xb4\xf5\xbd\xba\xc5\xe8\xc6\xc4\xc6\xbc\xc5\xac.tga', tint: 8 }
	],
	[EF.EF_BOTTOM_DE, { picture: 'effect\\ring_blue.tga', tint: 0 }],
	[EF.EF_BOTTOM_SUITON, { picture: 'effect\\ring_blue.tga', tint: 14 }],
	[EF.EF_BOTTOM_VI, { picture: 'effect\\magic_green.tga', tint: 0 }],
	[EF.EF_BOTTOM_VO, { picture: 'effect\\ring_red.tga', tint: 0 }]
]);

/** a band of panels round a ring, rippling: what glows and flares share */
class Band extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.tint = TINTS[0];
		this.process = 0;
		this.alpha = 0;
		this.turn = 0;
		this.radius = 0;
		this.top = 0;
		this.lean = 90;
		this.heights = new Array(21).fill(0);
		this.triangles = Array.from({ length: 42 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} picture
	 * @param {number} tint of TINTS
	 */
	load(picture, tint) {
		this.texture = rt.g_texMgr.Load(picture, 0, 0, 1, 0);
		this.tint = TINTS[tint];
	}

	follow() {
		const at = this.state.master.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
	}

	/**
	 * the band's panels: round span degrees in panels steps, each edge leant out by the band's lean
	 * @param {number} span
	 * @param {number} panels
	 */
	drawBand(span, panels) {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		// drawn even when faded out, as the client does
		const out = { view: cameraView().values, count: 0 };
		const step = toInt(span / panels);
		let last = null;
		let edge = 0;
		for (let offset = 0; offset <= span; offset += step) {
			// (a full ring closes where it began)
			const angle = (this.turn + offset) % 360;
			const cos = cosine(angle);
			const sin = sine(angle);
			const foot = vec3(f(cos * this.radius), 0, f(sin * this.radius));
			const outward = f(cosine(this.lean) * this.heights[edge]);
			const up = f(sine(this.lean) * this.heights[edge]);
			const head = vec3(f(foot.x + f(cos * outward)), -up, f(foot.z + f(sin * outward)));
			if (edge > 0) {
				this.panel(edge - 1, last.foot, foot, head, last.head, out);
			}
			edge = Math.min(edge + 1, panels);
			last = { foot, head };
		}
	}

	/** a panel: its slice of the picture (the client's RenderTeiRect, by the band's tint) */
	panel(part, one, two, three, four, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = this.tint.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? this.tint.blend : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const left = part === 0 ? 0 : f(part / 21);
		const right = f((part + 1) / 21);
		const at = this.render.position;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)), out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		this.submit([vertex(one, left, 1), vertex(two, right, 1), vertex(three, right, 0)], destination, out);
		this.submit([vertex(four, left, 0), vertex(three, right, 0), vertex(one, left, 1)], destination, out);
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

/** the glow: 315 degrees of panels, turning and breathing */
export class Glow extends Band {
	/** @param {object} kind of GROUND_GLOWS */
	start(kind) {
		this.load(kind.picture, kind.tint);
		this.top = f(random(10) + 25);
		this.turn = random(360);
		this.alpha = 50 - random(10);
		this.lean = 90;
		this.phase = random(360);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.follow();
		this.process += 1;
		this.phase += 1;
		if (this.phase >= 360) {
			this.phase -= 360;
		}
		this.radius = f(sine(this.phase) + 3);
		this.turn += 3;
		if (this.turn >= 360) {
			this.turn -= 360;
		}
		const ripple = sine(this.process % 360);
		for (let edge = 0; edge < 21; edge++) {
			const height = f(sine(edge * 9) * this.top);
			this.heights[edge] = f(height + f(f(height * f(0.3)) * ripple));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		this.drawBand(315, 20);
	}
}

/** the flare: a full ring of 10 panels, spreading, leaning and starting again */
export class Flare extends Band {
	/** @param {object} kind of GROUND_GLOWS */
	start(kind) {
		this.load(kind.picture, kind.tint);
		this.top = 15;
		this.turn = random(360);
		this.alpha = random(100);
		this.radius = f(2.6);
		this.lean = 80;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.follow();
		this.process += 1;
		this.radius = f(this.radius + f(0.04));
		this.lean -= 1;
		if (this.lean < 10) {
			this.lean = 10;
			this.alpha = 0;
		}
		if (this.radius < 2.5) {
			this.alpha += 20;
		} else {
			this.alpha -= 2;
			if (this.alpha < 1) {
				// faded: it starts again further in
				this.alpha = 0;
				// (the client's 2.14 is the float just below it)
				this.radius = 2.1399998664855957;
				this.lean = 74;
			}
		}
		const ripple = sine(this.process % 360);
		for (let edge = 0; edge < 21; edge++) {
			this.heights[edge] = f(f(f(f(sine(edge * 9) * this.top) * f(0.3)) * ripple) + this.top);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		this.drawBand(360, 10);
	}
}

/** the master: on its character, starts its glow or flare */
export class GroundGlowEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const kind = GROUND_GLOWS.get(this.state.type);
			const band = kind.glow
				? this.LaunchEffectPrim(PP.PP_GI_5, vec3(0, 0, 0), Glow)
				: this.LaunchEffectPrim(PP.PP_GI_4, vec3(0, 0, 0), Flare);
			this.state.currentPrimitive = band;
			band.state.renderFlag = 1 | 4;
			band.state.duration = this.state.duration;
			band.start(kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of GROUND_GLOWS.keys()) {
	registerRagEffect(id, GroundGlowEffect);
}
