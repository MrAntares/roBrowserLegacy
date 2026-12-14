/**
 * Renderer/Effects/Emitter/MapGlow.js
 *
 * A map's glows: effect ids 693 (EF_GLOW1, the glow over Manuk's and the Nidhoggur's Nest's lights), 694
 * (EF_GLOW2), 702 (EF_GLOW12, the glow of Manuk's crystals) and 701 (EF_GLOW11, the teal glow of Morocc's
 * caves and Manuk), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle
 * against the reference port of the client's effect (CRagEffect's TexturedAura), frame by frame
 * (tests/renderer/MapGlowDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * How a glow behaves:
 * - It is one texture (effect\glow01.bmp, glow02.bmp, "glow12b .bmp" or glow11.bmp) on a square facing the camera, centred on
 *   its spot, the record's first parameter from its centre to a corner (30 when it has none).
 * - It starts at a random angle and turns a degree every other tick, and swells and shrinks by a twentieth
 *   of its size, round once every 180 ticks.
 * - EF_GLOW1, EF_GLOW2 and EF_GLOW12 are drawn at alpha 50 in five colours, one over another (white, green, grey, dark grey and teal);
 *   EF_GLOW11 at alpha 250 in teal alone. Both add to what is behind them (source alpha, one), and the
 *   master's colour channels, when it has them, replace those colours and that blend.
 * - It shows from its first tick, follows its spot, and lasts as long as the map's effects do.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables, and the random numbers it draws come from the client's rand().
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { COLORS, FLAGS, MapTorch, SWELL, drawFacingSquare, sine } from './MapTorch.js';

const f = Math.fround;

/** the size of a glow whose record gives none */
const DEFAULT_DISTANCE = 30;
/** a glow's alpha is set for its first ticks only (it keeps it after) */
const SETTLING_TICKS = 300;

const KINDS = new Map([
	[EF.EF_GLOW1, { texture: 'effect\\glow01.bmp', alpha: 50, colors: COLORS }],
	[EF.EF_GLOW2, { texture: 'effect\\glow02.bmp', alpha: 50, colors: COLORS }],
	// the space is the client's
	[EF.EF_GLOW12, { texture: 'effect\\glow12b .bmp', alpha: 50, colors: COLORS }],
	[EF.EF_GLOW11, { texture: 'effect\\glow11.bmp', alpha: 250, colors: [[51, 153, 153]] }]
]);

/** the glow: a turning, swelling square facing the camera */
export class MapGlowAura extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.distance = 0;
		this.colors = COLORS;
		this.alpha = 0;
		this.settledAlpha = 0;
		/** the angle of its first corner, in degrees */
		this.angle = 0;
		/** the degrees it turns every other tick (1, back -1, or none) */
		this.turn = 1;
		/** where it is in its swell, in degrees */
		this.swell = 0;
		this.ticks = 0;
		this.base = vec3();
		/** the camera's turns it faces (360 - yaw, and 90 - pitch), as of its last tick */
		this.aboutY = 0;
		this.aboutX = 0;
		this.triangles = Array.from({ length: COLORS.length * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind of KINDS (its texture, alpha and colours, and its turn when not 1)
	 * @param {number} distance from its centre to a corner
	 * @param {number} angle it starts at
	 */
	light(kind, distance, angle) {
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		this.settledAlpha = kind.alpha;
		this.colors = kind.colors;
		this.turn = kind.turn ?? 1;
		this.distance = distance;
		this.angle = angle;
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		this.aboutY = toInt16(360 - toInt16(camera.yaw));
		this.aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
		if (this.aboutX >= 360) {
			this.aboutX -= 360;
		}
		const spot = master.render.position;
		this.render.position.x = spot.x;
		this.render.position.y = spot.y;
		this.render.position.z = spot.z;
		if (++this.ticks < SETTLING_TICKS) {
			this.alpha = this.settledAlpha;
		}
		if ((this.ticks & 1) === 0) {
			this.angle = toInt16(this.angle + this.turn);
		}
		if (this.angle >= 360) {
			this.angle -= 360;
		} else if (this.angle < 0) {
			this.angle += 360;
		}
		this.swell = f(this.swell + 2);
		if (this.swell >= 360) {
			this.swell = f(this.swell - 360);
		}
		this.base.x = spot.x;
		this.base.y = f(spot.y - 0);
		this.base.z = spot.z;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** submit its triangles for the camera's view */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		drawFacingSquare({
			size: f(f(f(this.distance * sine(toInt(this.swell))) * SWELL) + this.distance),
			angle: this.angle,
			aboutX: this.aboutX,
			aboutY: this.aboutY,
			base: this.base,
			alpha: this.alpha,
			texture: this.texture,
			colors: this.colors,
			channels: this.state.master.state.colorChannels,
			triangles: this.triangles
		});
	}
}

/** the glow's spot: places its glow, and keeps it where the spot is */
export class MapGlow extends MapTorch {
	light() {
		const glow = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE, vec3(), MapGlowAura);
		glow.state.renderFlag = FLAGS;
		glow.state.duration = this.state.duration;
		const distance = this.state.param[0];
		const angle = toInt16(rt.rand() % 360);
		// the client draws a starting turn it never uses
		rt.rand();
		glow.light(KINDS.get(this.state.type), distance <= 0 ? DEFAULT_DISTANCE : distance, angle);
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapGlow);
}
