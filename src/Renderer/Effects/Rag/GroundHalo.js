/**
 * Renderer/Effects/Rag/GroundHalo.js
 *
 * A picture lying on the ground under a caster, breathing: EF_BOTTOM_LA, EF_BOTTOM_SPIDER (a spider web), EF_BOTTOM_RUNNER
 * and EF_BOTTOM_TRANSFER (moons), Maelstrom's turning flare and rings (EF_BOTTOM_MAELSTROM) and a manhole's turning
 * twirl with its white ripples (EF_BOTTOM_MANHOLE), and the same with a shaft of light over it (EF_FORESTLIGHT6), 7 ids
 * (CRagEffect's TexturedHalo, its PP_LANDPROTECTOR primitives drawn by RenderSizedSquare; the ripples
 * WhiteRingRipple's, CastRing's; the shaft ForestLight's, Emitter/MapForestLight.js' FOREST_GLOW).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GroundHaloDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of the picture flat on the ground (2 above it), its corners so far out (0.8 of its reach,
 * and up to a tenth more and back as it breathes, 3 degrees of its beat a tick; the web 1). The moons lie turned
 * 225 degrees, blue; the others lie square, white. Its alpha never changes: 100, the
 * moons 250. Maelstrom lays three, white at alpha 200, that do not breathe but turn 3 degrees a tick: a flare (30 out,
 * drawing in by 0.3 a tick for the first half of each turn and out again for the second) and two rings (28 and 20
 * out); their pictures the "minimise effects" ones with that option on. The manhole's twirl (12 out, white at alpha
 * 200) breathes and turns 6 degrees a tick; every 100 ticks it sends out a white ripple (CastRing's, pace 4) too.
 * EF_FORESTLIGHT6 is the manhole with a glowing sphere (구체15.bmp) for its twirl, under a shaft of light that
 * brightens for 40 ticks; at its second tick the dimension sound, where the player is.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: where each beat starts (drawn for Maelstrom's too, which start from none).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import { CastRings } from './CastRing.js';
import { FOREST_GLOW, ForestShaft } from '../Emitter/MapForestLight.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

const SOURCE_BLEND = 5;
const ADDED = 2;
/** where it lies: 2 above the ground */
const HEIGHT = -2;

const WHITE = [255, 255, 255];

/**
 * the looks: how far out it reaches, its turn, its alpha, its colour, and its beat's step a tick; or (Maelstrom's)
 * how fast it turns, beating not at all, and whether it draws in and out as it turns
 */
const LOOKS = {
	1: { reach: 7, turn: 0, alpha: 100, color: WHITE, beat: 3 },
	2: { reach: 12, turn: 0, alpha: 100, color: WHITE, beat: 1 },
	3: { reach: 10, turn: 225, alpha: 250, color: [55, 55, 255], beat: 3 },
	4: { reach: 12, turn: 0, alpha: 200, color: WHITE, beat: 3, spin: 6 },
	10: { reach: 30, turn: 0, alpha: 200, color: WHITE, spin: 3, pulls: true },
	11: { reach: 28, turn: 0, alpha: 200, color: WHITE, spin: 3 },
	12: { reach: 20, turn: 0, alpha: 200, color: WHITE, spin: 3 }
};

/** the picture on the ground */
export class HaloSheet extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.look = LOOKS[1];
		this.reach = this.look.reach;
		this.turn = this.look.turn;
		this.beat = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} look of LOOKS
	 */
	spread(texture, look) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.look = LOOKS[look];
		this.reach = this.look.reach;
		this.turn = this.look.turn;
		this.beat = toInt16(Math.max(rt.rand() % 360, 0));
		if (this.look.spin && !this.look.beat) {
			// (a full turn: none, from its first tick)
			this.beat = 360;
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (this.look.spin) {
			this.turn = toInt16(this.turn + this.look.spin);
			if (this.turn >= 360) {
				this.turn = toInt16(this.turn - 360);
			}
			if (this.look.pulls) {
				this.reach = f(this.turn < 181 ? this.reach - f(0.3) : this.reach + f(0.3));
			}
		}
		if (this.look.beat) {
			this.beat = toInt16(this.beat + this.look.beat);
		}
		if (this.beat >= 360) {
			this.beat = toInt16(this.beat - 360);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const { alpha, color } = this.look;
		const { reach, turn } = this;
		const breath = f(f(reach * f(0.1)) * f(rt.g_angleTables[786 + this.beat] + rt.g_projectionDepthNumerator));
		const radius = reach * 0.8 + breath;
		const at = this.render.position;
		const [one, two, three, four] = [0, 90, 180, 270].map(quarter => {
			const angle = (turn + quarter) % 360;
			return vec3(
				f(f(rt.g_angleTables[1508 + angle] * radius) + at.x),
				f(HEIGHT + at.y),
				f(f(rt.g_angleTables[786 + angle] * radius) + at.z)
			);
		});
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const out = { view: cameraView().values, count: 0 };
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

const MAELSTROM = 'effect\\new_maelstrom\\new_maelstrom\\';
const MAELSTROM_MINE = 'effect\\mineffect\\new_maelstrom\\new_maelstrom\\';

/** Each id: its pictures and their looks, laid in turn (mine: with the "minimise effects" option on) */
export const GROUND_HALOS = new Map([
	[EF.EF_BOTTOM_LA, { sheets: [['effect\\aaa copy.bmp', 1]] }],
	[EF.EF_BOTTOM_SPIDER, { sheets: [['effect\\spiderweb.tga', 2]] }],
	[EF.EF_BOTTOM_RUNNER, { sheets: [['effect\\hanmoon1.tga', 3]] }],
	[EF.EF_BOTTOM_TRANSFER, { sheets: [['effect\\hanmoon2.tga', 3]] }],
	// a turning twirl, and a white ripple's rings (tint 4, pace 4) every 100 ticks
	[EF.EF_BOTTOM_MANHOLE, { sheets: [['effect\\twirl.bmp', 4]], ripple: [4, 4, 'effect\\ring_white.tga'] }],
	// the same, a sphere for its twirl, with a shaft of light, and a sound
	[
		EF.EF_FORESTLIGHT6,
		{
			sheets: [['effect\\\xb1\xb8\xc3\xbc15.bmp', 4]],
			ripple: [4, 4, 'effect\\ring_white.tga'],
			shaft: true,
			sound: [1, 'effect\\dimension.wav']
		}
	],
	[
		EF.EF_BOTTOM_MAELSTROM,
		{
			sheets: [`${MAELSTROM}mae_flare_00.bmp`, `${MAELSTROM}mae_ring_00.tga`, `${MAELSTROM}mae_ring_01.tga`],
			mine: [
				`${MAELSTROM_MINE}mae_flare_00.bmp`,
				`${MAELSTROM_MINE}mae_ring_00.tga`,
				`${MAELSTROM_MINE}mae_ring_01.tga`
			],
			looks: [10, 11, 12]
		}
	]
]);

/** an id's pictures and their looks */
function sheetsOf(id) {
	const halo = GROUND_HALOS.get(id);
	if (!halo.looks) {
		return halo.sheets;
	}
	const textures = rt.g_serviceOptions.Get(229) ? halo.mine : halo.sheets;
	return textures.map((texture, index) => [texture, halo.looks[index]]);
}

/** the master: follows the caster, and lays the picture down on its first tick */
export class GroundHaloEffect extends Effect {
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
		const halo = GROUND_HALOS.get(this.state.type);
		if (halo.sound && this.state.stateCnt === halo.sound[0]) {
			rt.g_soundMgr.PlayWave(halo.sound[1], 0, 0, 0, 250, 40, 1.0, 0);
		}
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		if (halo.shaft && this.state.stateCnt === 0) {
			const shaft = this.LaunchEffectPrim(PP.PP_FOREST, vec3(0, 0, 0), ForestShaft);
			this.state.currentPrimitive = shaft;
			shaft.state.renderFlag = 1 | 4;
			shaft.state.duration = this.state.duration;
			shaft.light(FOREST_GLOW, this.render.position);
		}
		if (this.state.stateCnt === 0) {
			for (const [texture, look] of sheetsOf(this.state.type)) {
				const sheet = this.LaunchEffectPrim(PP.PP_LANDPROTECTOR, vec3(0, 0, 0), HaloSheet);
				this.state.currentPrimitive = sheet;
				sheet.state.renderFlag = 1 | 4;
				sheet.state.duration = this.state.duration;
				sheet.spread(texture, look);
			}
		}
		const { ripple } = halo;
		if (ripple && this.state.stateCnt % 100 === 0) {
			const rings = this.LaunchEffectPrim(PP.PP_PORTAL, vec3(0, 0, 0), CastRings);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.ripple(...ripple);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of GROUND_HALOS.keys()) {
	registerRagEffect(id, GroundHaloEffect);
}
