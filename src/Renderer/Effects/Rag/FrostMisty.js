/**
 * Renderer/Effects/Rag/FrostMisty.js
 *
 * Frost Misty (EF_FROSTMYSTY), 1 id (its own CRagEffect case: SaintWing, its PP_RISING_FAN2 primitive moved by
 * PrimRisingFan2 and drawn by RenderRipple; and SnowFall, its PP_PARTICLE_UP primitives, RisingOrbs.js' Orbs).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FrostMistyDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on the character, a fan of ten layers of effect\freeze_a.bmp, one inside another (27 to 0 out of
 * its reach, 24 at first and widening 1% a tick), standing 30 up and turned to face the camera, added: the
 * outermost blue (55, 55, 255), the others deep blue (5, 5, 255). Their alphas rise 13 a tick for 20 ticks (to 70
 * for the innermost, 20 more for each further out, 250 the outermost); then all but the outermost fade 5 a tick, and
 * from its 101st tick the outermost too, the fan widening another 1% a tick while it shows. Every 8 ticks for its
 * first 100, four flakes of snow (E9_snow03.tga flashing to E9_snow02.tga, pale blue) rise round it, up to 40 out.
 * At its 10th tick the frost sound (t_frost misty), where the character is.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';
import { Orbs } from './RisingOrbs.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

const LAYERS = 10;
const SOUND = 'effect\\t_\xbf\xa1\xb3\xca\xc1\xf6\xb9\xe6\xc3\xe2.wav';

/** the snow: Orbs' kind (RisingOrbs.js) */
export const SNOW = {
	snow: true,
	pictures: ['effect\\E9_snow03.tga', 'effect\\E9_snow02.tga'],
	color: [150, 150, 250],
	count: 4
};

/** the fan of layers */
export class FrostFan extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.radius = 24;
		/** the layers' alphas, the innermost first */
		this.alphas = new Array(LAYERS).fill(0);
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: LAYERS * 2 }, () => makeStruct('RenderTriangle'));
	}

	raise() {
		this.texture = rt.g_texMgr.Load('effect\\freeze_a.bmp', 0, 0, 1, 0);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		[at.x, at.y, at.z] = [master.render.position.x, master.render.position.y, master.render.position.z];
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.process += 1;
		const alphas = this.alphas;
		if (this.process < 20) {
			alphas.forEach((alpha, layer) => {
				alphas[layer] = Math.min(f(alpha + 13), 70 + layer * 20);
			});
		} else {
			for (let layer = 0; layer < LAYERS - 1; layer++) {
				alphas[layer] = Math.max(0, f(alphas[layer] - 5));
			}
			if (this.process > 100) {
				const outermost = f(alphas[LAYERS - 1] - 5);
				if (outermost > 0) {
					this.radius = f(this.radius * f(1.01));
				}
				alphas[LAYERS - 1] = Math.max(0, outermost);
			}
		}
		this.radius = f(this.radius * f(1.01));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		// the outermost layer first
		for (let layer = LAYERS - 1; layer >= 0; layer--) {
			const radius = f((LAYERS - 1 - layer) * 3 + this.radius);
			const [one, two, three, four] = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(radius * cosine(angle)), 0, f(sine(angle) * radius));
				towardScreen(point, this.yaw, this.pitch);
				point.y = f(point.y - 30);
				return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
			});
			const alpha = toInt(this.alphas[layer]);
			if (alpha > 0) {
				const color = layer === LAYERS - 1 ? [55, 55, 255] : [5, 5, 255];
				teiRect(this, [two, one, four, three], alpha, color, ADDED, out);
			}
		}
	}
}

/** the master: on its character; the fan at its first tick, snow every 8 ticks, and the sound at its 10th */
export class FrostMistyEffect extends Effect {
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
		const at = this.render.position;
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		const tick = this.state.stateCnt;
		if (tick === 10) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(SOUND, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick === 0) {
			const fan = this.launch(PP.PP_RISING_FAN2, FrostFan);
			fan.raise();
		}
		if (tick <= 100 && tick % 8 === 0) {
			const snow = this.launch(PP.PP_PARTICLE_UP, Orbs);
			snow.start(SNOW);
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
}

registerRagEffect(EF.EF_FROSTMYSTY, FrostMistyEffect);
