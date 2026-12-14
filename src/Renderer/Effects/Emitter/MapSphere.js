/**
 * Renderer/Effects/Emitter/MapSphere.js
 *
 * A map's spheres of light: effect ids 681 (EF_MAPSPHERE) and 700 (EF_MAPSPHERE2), the great glows over Dali,
 * the Bifrost field and the Midgard camp, placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's TexturedAura, its PP_EFFECTTEXTURE primitive), frame
 * by frame (tests/renderer/MapSphereDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: four glows (effect\구체*.bmp), squares facing the camera centred on the spot, each at a random
 * angle, swelling and shrinking by a twentieth of its size, round once every 180 ticks. From the record's first
 * parameter (or a size of their own when it has none), in the order the client launches them:
 * - 1.2 of it (120), alpha 150, in dark grey and teal, turning back a degree every other tick;
 * - 3 times it (300), alpha 250, in dark grey and teal, turning on a degree every other tick;
 * - 0.7 of it (70), alpha 150, in grey, dark grey and teal, turning back;
 * - 0.7 of it (70), alpha 150, in grey, dark grey and teal, turning on.
 * The colours are drawn one over another and add to what is behind them.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers they draw come
 * from the client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { COLORS, FLAGS } from './MapTorch.js';
import { MapGlowAura } from './MapGlow.js';
import { randomBelow } from './MapCircleLight.js';

const f = Math.fround;

/** the glows' colours: the torch's from grey, or from dark grey */
const FROM_GREY = COLORS.slice(2);
const FROM_DARK_GREY = COLORS.slice(3);

/** the glows, in the client's order: their share of the record, their size without one, alpha, colours and turn */
const GLOWS = [
	{ share: 1.2000000476837158, size: 120, alpha: 150, colors: FROM_DARK_GREY, turn: -1 },
	{ share: 3, size: 300, alpha: 250, colors: FROM_DARK_GREY, turn: 1 },
	{ share: 0.699999988079071, size: 70, alpha: 150, colors: FROM_GREY, turn: -1 },
	{ share: 0.699999988079071, size: 70, alpha: 150, colors: FROM_GREY, turn: 1 }
];

/** the glows' textures (구체 2, 3, 4, 5 and 12, 3, 14, 15), the names as the client's bytes */
const SPHERE = 'effect' + String.fromCharCode(0x5c, 0xb1, 0xb8, 0xc3, 0xbc);
const TEXTURES = new Map([
	[EF.EF_MAPSPHERE, ['2', '3', '4', '5']],
	[EF.EF_MAPSPHERE2, ['12', '3', '14', '15']]
]);

/** the spot: launches its glows on its first tick, and keeps them where it is */
export class MapSphere extends Effect {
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
		if (this.state.stateCnt === 0) {
			const record = this.state.param[0];
			TEXTURES.get(this.state.type).forEach((name, index) => {
				const glow = GLOWS[index];
				this.glow(`${SPHERE}${name}.bmp`, glow, record > 0 ? f(record * glow.share) : glow.size);
			});
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** a glow, at a random angle (the client draws a starting turn after it that it never uses) */
	glow(texture, { alpha, colors, turn }, distance) {
		const glow = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE, vec3(), MapGlowAura);
		glow.state.renderFlag = FLAGS;
		glow.state.duration = this.state.duration;
		const angle = toInt16(randomBelow(360));
		randomBelow(360);
		glow.light({ texture, alpha, colors, turn }, distance, angle);
	}
}

for (const id of TEXTURES.keys()) {
	registerRagEffect(id, MapSphere);
}
