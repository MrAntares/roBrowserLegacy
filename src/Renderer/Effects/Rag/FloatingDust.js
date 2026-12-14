/**
 * Renderer/Effects/Rag/FloatingDust.js
 *
 * Specks rising round a character and fading at its feet (EF_RAIN_PARTICLE; EF_RAIN_PARTICLE2, of stone, with its
 * sound), 2 ids (CRagEffect's TexturedFloatingDust, its PP_ORBIT_FADE primitives moved by PrimOrbitFade and drawn by
 * RenderGlowSquare).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FloatingDustDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: every 10 ticks for 1000, four more specks where the effect then is, each somewhere up to 32 from it,
 * 60 to 80 below its origin, facing the camera, 7 to 10 across, white or pink; each over a red one a tenth larger,
 * both added, and drawn over everything. A speck brightens 25 a tick over its first 9, falls 2.5 to 3 a tick down to
 * the origin, and there fades, 15 a tick, and is gone.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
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

/** the specks' colours, and the red one under each */
const COLORS = [
	[255, 255, 255],
	[255, 160, 160],
	[255, 90, 90]
];
const RED = [255, 1, 1];

/** four specks */
export class Specks extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.specks = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	scatter(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		for (let index = 0; index < 4; index++) {
			const speed = f(f(random(51) * f(0.01)) + f(2.5));
			const size = f(f(random(31) * f(0.1)) + 7);
			const angle = toInt16(rt.rand() % 360);
			const out = rt.rand() % 33;
			const at = vec3(0, (rt.rand() % 21) - 80, 0);
			const color = COLORS[rt.rand() % 3];
			this.specks.push({ speed, size, angle, out, at, color, alpha: 0, age: 0, life: true });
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
		for (const speck of this.specks) {
			if (!speck.life) {
				continue;
			}
			speck.age += 1;
			if (speck.age < 10) {
				speck.alpha = Math.min(255, toInt16(speck.alpha + 25));
			}
			if (speck.at.y >= 0) {
				speck.alpha = toInt16(speck.alpha - 15);
			} else {
				speck.at.y = f(speck.at.y + speck.speed);
			}
			speck.at.x = f(speck.out * cosine(speck.angle));
			speck.at.z = f(speck.out * sine(speck.angle));
			if (speck.alpha < 0) {
				speck.alpha = 0;
				speck.life = false;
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
		const origin = this.render.position;
		for (const speck of this.specks) {
			if (!speck.life) {
				continue;
			}
			const square = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(speck.size * cosine(angle)), 0, f(speck.size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
			const place = scale => {
				return square.map(point => {
					const x = scale === 1 ? point.x : f(point.x * f(scale));
					const y = scale === 1 ? point.y : f(point.y * f(scale));
					const z = scale === 1 ? point.z : f(point.z * f(scale));
					return vec3(
						f(f(x + speck.at.x) + origin.x),
						f(f(y + speck.at.y) + origin.y),
						f(f(z + speck.at.z) + origin.z)
					);
				});
			};
			teiRect(this, place(1), speck.alpha, speck.color, ADDED, out, true);
			teiRect(this, place(1.1), speck.alpha, RED, ADDED, out, true);
		}
	}
}

/** where the stones' sound is */
const STONES = 'effect\\\xb8\xc5\xc1\xf7 \xc5\xa9\xb7\xa1\xbd\xac.wav';

/** the master: it stays on the character, and lets go four specks every 10 ticks for 1000 */
export class FloatingDustEffect extends Effect {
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
		const stone = this.state.type === EF.EF_RAIN_PARTICLE2;
		const count = this.state.stateCnt;
		if (stone && count === 1) {
			rt.g_soundMgr.PlayWave(STONES, 0, 0, 0, 250, 40, 1.0, 0);
		}
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (count < 1000 && count % 10 === 0) {
			const specks = this.LaunchEffectPrim(PP.PP_ORBIT_FADE, vec3(0, 0, 0), Specks);
			this.state.currentPrimitive = specks;
			specks.state.renderFlag = 1 | 4;
			specks.state.duration = this.state.duration;
			specks.scatter(stone ? 'effect\\stone_part.bmp' : 'effect\\\xb9\xf8\xb0\xb31.bmp');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const FLOATING_DUST = [EF.EF_RAIN_PARTICLE, EF.EF_RAIN_PARTICLE2];

for (const id of FLOATING_DUST) {
	registerRagEffect(id, FloatingDustEffect);
}
