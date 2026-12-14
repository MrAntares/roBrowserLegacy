/**
 * Renderer/Effects/Rag/MagnumBreak.js
 *
 * Magnum Break's fire rings (EF_MAGNUM2), 1 id (CRagEffect's Magnum2, its PP_MAGNUM2 primitives drawn by
 * RenderMagnum2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MagnumBreakDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: every 3 ticks from tick 27 to 54, a ring of effect\ring_yellow.tga round the character, each wider
 * (5, then 0.2 more a tick of the effect) and lower than the one before; a ring is two bands of 20 panels leaning
 * out from 3 above the ground, added. The first band brightens 10 a tick to 80, the second 5 to 40, for 8 ticks,
 * then they fade 30 a tick. Sounds at ticks 20 and 30.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a ring: two bands */
export class MagnumRing extends CastRings {
	/**
	 * @param {string} texture
	 * @param {number} time ticks since the 25th
	 */
	burst(texture, time) {
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [0, 1].map(index => ({
			alive: true,
			process: 0,
			height: f(20 - f(time * f(0.7))),
			turn: toInt16(index * 9 + time * 6),
			alpha: 0,
			radius: f(f(time * f(0.2)) + 5),
			lean: toInt16(70 - index * 8 - time * 2),
			second: index === 1
		}));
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
		for (const band of this.bands) {
			if (!band.alive) {
				continue;
			}
			band.process += 1;
			if (band.process < 9) {
				band.alpha = band.second
					? Math.min(40, toInt16(band.alpha + 5))
					: Math.min(80, toInt16(band.alpha + 10));
			} else {
				band.alpha = toInt16(band.alpha - 30);
				if (band.alpha < 0) {
					band.alpha = 0;
					band.alive = false;
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0, bottom: rt.g_projectionDepthNumerator };
		// the client's size 5: white, added
		const paint = this.paint(5);
		for (const band of this.bands) {
			if (!band.alive) {
				continue;
			}
			const out_ = f(cosine(band.lean) * band.height);
			const up = f(sine(band.lean) * band.height);
			let order = 0;
			let previous = null;
			for (let count = 0; count <= 360; count += 18) {
				let angle = band.turn + count;
				if (angle >= 360) {
					angle -= 360;
				}
				if (order === 20) {
					angle = band.turn;
				}
				const [cs, sn] = [cosine(angle), sine(angle)];
				const foot = vec3(f(cs * band.radius), -3, f(sn * band.radius));
				const head = vec3(f(f(cs * out_) + foot.x), -f(up + 3), f(f(sn * out_) + foot.z));
				if (order > 0 && band.alpha > 0) {
					this.panel(order - 1, band.alpha, previous, { foot, head }, paint, this.textures[0], out);
				}
				order = Math.min(order + 1, 20);
				previous = { foot, head };
			}
		}
	}
}

/** the master: on its character; the sounds, and a ring every 3 ticks from 27 to 54 */
export class MagnumBreakEffect extends Effect {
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
		const tick = this.state.stateCnt;
		const sound = tick === 20 ? 'permeter_attack.wav' : tick === 30 ? 'effect\\EF_MagnumBreak.wav' : null;
		if (sound) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick >= 25 && tick <= 55 && tick % 3 === 0) {
			const ring = this.LaunchEffectPrim(PP.PP_MAGNUM2, vec3(0, 0, 0), MagnumRing);
			this.state.currentPrimitive = ring;
			ring.state.renderFlag = 1 | 4;
			ring.state.duration = this.state.duration;
			ring.burst('effect\\ring_yellow.tga', tick - 25);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_MAGNUM2, MagnumBreakEffect);
