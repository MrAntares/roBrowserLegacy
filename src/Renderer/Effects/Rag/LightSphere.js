/**
 * Renderer/Effects/Rag/LightSphere.js
 *
 * The ball of light round a character (EF_LIGHTSPHERE, EF_LIGHTSPHERE2), 2 ids (CRagEffect's TexturedAura and
 * TexturedSparkle, a PP_EFFECTTEXTURE glow and PP_LIGHTSPHERE primitives drawn by RenderBeam).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LightSphereDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a glow facing the camera (GlowAura's kind 0: 1 a tick brighter to tick 300, then fainter), and 320
 * thin beams from 10 above the character's feet, each two crossed quads tapering to a point in some direction, blue
 * or paler blue, added, at alpha 40. Each beam reaches out from 1 to 10 (2% further a tick) and back in and out
 * again as it pulses (1 or 2 degrees a tick); from tick 500 they fade, 1 a tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { Glow } from './GlowAura.js';
import { ADDED, teiRect } from './TeiRect.js';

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

/** how far below the origin the beams start */
const FOOT = 10;

/** four beams */
export class Beams extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.beams = [];
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	shine(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		for (let index = 0; index < 4; index++) {
			const rise = toInt16(random(360));
			const turn = toInt16(random(360));
			const pulse = toInt16(random(360));
			const speed = random(2) + 1;
			const color = random(2) === 0 ? [105, 105, 255] : [55, 55, 225];
			this.beams.push({ rise, turn, pulse, speed, color, reach: 1, alpha: 40, age: 0 });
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
		for (const beam of this.beams) {
			beam.age += 1;
			if (beam.reach < 10) {
				beam.reach = f(beam.reach * f(1.02));
			}
			if (beam.age > 500 && beam.alpha > 0) {
				beam.alpha = toInt16(beam.alpha - 1);
			}
			beam.pulse = toInt16(toInt(f(beam.pulse + beam.speed)));
			if (beam.pulse >= 360) {
				beam.pulse = toInt16(beam.pulse - 360);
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
		const at = this.render.position;
		const place = (x, y, z) => vec3(f(x + at.x), f(y + at.y), f(z + at.z));
		for (const beam of this.beams) {
			if (beam.alpha <= 0) {
				continue;
			}
			const length = f(f(beam.reach * sine(beam.pulse)) + beam.reach);
			const reach = f(length * cosine(beam.rise));
			const tip = place(
				f(reach * cosine(beam.turn)),
				f(f(length * sine(beam.rise)) - FOOT),
				f(reach * sine(beam.turn))
			);
			const across = [place(0.5, -FOOT, 0), tip, tip, place(-0.5, -FOOT, 0)];
			const along = [place(0, -FOOT, 0.5), tip, tip, place(0, -FOOT, -0.5)];
			teiRect(this, across, beam.alpha, beam.color, ADDED, out);
			teiRect(this, along, beam.alpha, beam.color, ADDED, out);
		}
	}
}

/** the master: it stays on the character, and at its first tick shows the glow and 80 sets of beams */
export class LightSphereEffect extends Effect {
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
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const glow = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE, vec3(0, 0, 0), Glow);
			this.state.currentPrimitive = glow;
			glow.state.renderFlag = 1 | 4;
			glow.state.duration = this.state.duration;
			glow.show('effect\\thunder_center.bmp', 0, at, this.state.param[0]);
			for (let index = 0; index < 80; index++) {
				const beams = this.LaunchEffectPrim(PP.PP_LIGHTSPHERE, vec3(0, 0, 0), Beams);
				this.state.currentPrimitive = beams;
				beams.state.renderFlag = 1 | 4;
				beams.state.duration = this.state.duration;
				beams.shine('effect\\white02.bmp');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const LIGHT_SPHERES = [EF.EF_LIGHTSPHERE, EF.EF_LIGHTSPHERE2];

for (const id of LIGHT_SPHERES) {
	registerRagEffect(id, LightSphereEffect);
}
