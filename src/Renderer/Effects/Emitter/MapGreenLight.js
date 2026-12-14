/**
 * Renderer/Effects/Emitter/MapGreenLight.js
 *
 * A map's green lights: effect ids 710 (EF_MAP_GREENLIGHT) and 712 (EF_MAP_GREENLIGHT2, its rosier twin),
 * placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TexturedAura and FreezingCircle, their
 * PP_EFFECTTEXTURE and PP_3DAURA_2 primitives), frame by frame (tests/renderer/MapGreenLightDiff.test.js),
 * and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn:
 * - Three glows, squares facing the camera centred on the spot, each drawn at alpha 100 in four colours one
 *   over another (green, grey, dark grey and teal), adding to what is behind them:
 *   effect\b.bmp, 9 to a corner (nine tenths of the record's first parameter, when it has one), that keeps
 *   its random angle; and effect\glow02.bmp (glow03.bmp for 712) twice, 9.5 and 0.85 of that, turning back
 *   a degree every other tick. Each swells and shrinks by a twentieth of its size, round once every 180 ticks.
 * - Four groups of four motes of light (effect\whitelight.tga, squares 2.4 across facing the camera) in
 *   (70, 120, 100), and for 712 two groups of smaller ones (0.8) in (250, 70, 100), wandering about the spot
 *   on angles that drift on their own. Once a mote is more than 10 out it fades, and 24 ticks later starts
 *   again from the spot.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers they draw come
 * from the client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { COLORS, FLAGS, drawFacingSquare, sine } from './MapTorch.js';
import { MapGlowAura } from './MapGlow.js';
import { drift, randomBelow } from './MapCircleLight.js';

const f = Math.fround;

const GLOW_ALPHA = 100;
/** the glows' colours: the torch's, without its white */
const GLOW_COLORS = COLORS.slice(1);
/** nine tenths, as the client's float holds it, and the smaller glow's share of the bigger */
const RECORD_SHARE = 0.8999999761581421;
const SMALLER = 0.8500000238418579;

const KINDS = new Map([
	[EF.EF_MAP_GREENLIGHT, { glow: 'effect\\glow02.bmp', groups: 4, size: 2.4000000953674316, color: [70, 120, 100] }],
	[EF.EF_MAP_GREENLIGHT2, { glow: 'effect\\glow03.bmp', groups: 2, size: 0.800000011920929, color: [250, 70, 100] }]
]);

const MOTE_TEXTURE = 'effect\\whitelight.tga';
const WANDER = 0.10000000149011612;
/** a mote this far out fades, by FADE a tick, and starts again from the spot once its count reaches GONE */
const OUT = 10;
const FADE = 5;
const GONE = 120;
/** a spot starts its motes again once its count reaches this (never, in practice) */
const RESTART = 99999998;
const FOREVER = 99999999;

/**
 * How each of a group's four motes wanders, in the client's order (its vectors 2, 0, 3 and 1): the angles
 * it wanders on, and whether it wanders back along x and along z.
 */
const MOTES = [
	{ angleX: 0, angleZ: 2, backX: false, backZ: false },
	{ angleX: 4, angleZ: 6, backX: true, backZ: true },
	{ angleX: 8, angleZ: 10, backX: false, backZ: true },
	{ angleX: 12, angleZ: 14, backX: true, backZ: false }
];

/** the motes wandering about the spot */
export class WanderingMotes extends Primitive {
	constructor() {
		super();
		this.groups = [];
		this.texture = null;
		this.colors = [];
		this.size = 0;
		this.aboutY = 0;
		this.aboutX = 0;
		/** where the motes are drawn from: the spot */
		this.drawnAt = vec3();
		this.triangles = Array.from({ length: 4 * 4 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * The groups' motes and the angles they wander on, drawn at random in the client's order (for all four
	 * groups, though only so many wander)
	 *
	 * @param {object} kind of KINDS
	 */
	light(kind) {
		this.texture = rt.g_texMgr.Load(MOTE_TEXTURE, 0, 0, 1, 0);
		this.colors = [kind.color];
		this.size = kind.size;
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		this.groups = [0, 1, 2, 3].map(() => {
			const angles = new Array(16).fill(0);
			for (let mote = 0; mote < 4; mote++) {
				// a height the client draws and then sets
				randomBelow(100);
				for (let k = 0; k < 4; k++) {
					angles[mote * 4 + k] = randomBelow(360);
				}
			}
			return { angles, motes: MOTES.map(() => ({ at: vec3(), fading: 0 })) };
		});
		this.groups.length = kind.groups;
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.drawnAt.x = master.render.position.x;
		this.drawnAt.y = master.render.position.y;
		this.drawnAt.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		this.aboutY = toInt16(360 - toInt16(camera.yaw));
		this.aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
		if (this.aboutX >= 360) {
			this.aboutX = toInt16(this.aboutX - 360);
		}
		for (const group of this.groups) {
			drift(group.angles);
			MOTES.forEach((way, index) => wander(group.motes[index], group.angles, way));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const channels = this.state.master.state.colorChannels;
		let next = 0;
		for (const group of this.groups) {
			for (const mote of group.motes) {
				drawFacingSquare({
					size: this.size,
					angle: 135,
					aboutX: this.aboutX,
					aboutY: this.aboutY,
					offset: mote.at,
					base: this.drawnAt,
					alpha: toInt16(255 - 2 * mote.fading),
					texture: this.texture,
					colors: this.colors,
					channels,
					triangles: this.triangles.slice(next, next + 2)
				});
				next += 2;
			}
		}
	}
}

/** a mote wanders a step; once out far enough it fades, and starts again from the spot when gone */
function wander(mote, angles, way) {
	const point = mote.at;
	const stepX = f(sine(toInt(angles[way.angleX])) * WANDER);
	const stepZ = f(sine(toInt(angles[way.angleZ])) * WANDER);
	point.x = way.backX ? f(point.x - stepX) : f(point.x + stepX);
	point.z = way.backZ ? f(point.z - stepZ) : f(point.z + stepZ);
	// how far out, by x, or by z when x is under OUT (whole units, toward 0)
	let out = Math.abs(toInt16(point.x));
	if (out < OUT) {
		out = Math.abs(toInt16(point.z));
	}
	if (out > OUT) {
		mote.fading += FADE;
		if (mote.fading >= GONE) {
			mote.fading = 0;
			point.x = 0;
			point.z = 0;
		}
	}
}

/** the spot: launches its glows on its first tick, and its motes */
export class MapGreenLight extends Effect {
	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		this.render.position.x = spot.render.position.x;
		this.render.position.y = spot.render.position.y;
		this.render.position.z = spot.render.position.z;
		const kind = KINDS.get(this.state.type);
		if (this.state.stateCnt === 0) {
			const record = this.state.param[0];
			const fromRecord = record > 0 ? f(record * RECORD_SHARE) : 0;
			this.glow('effect\\b.bmp', 0, record > 0 ? fromRecord : 9);
			const glow = record > 0 ? fromRecord : 9.5;
			this.glow(kind.glow, -1, glow);
			this.glow(kind.glow, -1, f(glow * SMALLER));
		}
		let launch = this.state.stateCnt === 0;
		if (this.state.stateCnt === RESTART) {
			this.state.stateCnt = 0;
			this.state.duration = FOREVER;
			launch = true;
		}
		if (launch) {
			const motes = this.LaunchEffectPrim(PP.PP_3DAURA_2, vec3(), WanderingMotes);
			motes.state.renderFlag = FLAGS;
			motes.state.duration = this.state.duration;
			motes.light(kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** a glow, at a random angle (the client draws a starting turn after it that it never uses) */
	glow(texture, turn, distance) {
		const glow = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE, vec3(), MapGlowAura);
		glow.state.renderFlag = FLAGS;
		glow.state.duration = this.state.duration;
		const angle = toInt16(randomBelow(360));
		randomBelow(360);
		glow.light({ texture, alpha: GLOW_ALPHA, colors: GLOW_COLORS, turn }, distance, angle);
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapGreenLight);
}
