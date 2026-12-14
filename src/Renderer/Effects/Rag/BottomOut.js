/**
 * Renderer/Effects/Rag/BottomOut.js
 *
 * Rokisweil's ground (EF_BOTTOM_ROKISWEIL), 1 id (CRagEffect's Bottom_Out, its PP_BOTTOMOUT primitive moved by
 * PrimBottomOut and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/BottomOutDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two glows of effect\safeline.bmp (130, 130, 250, added) facing the camera, each 5 to 10 across and
 * breathing 5% in and out (5 degrees a tick), over the character. Each brightens 25 a tick for 10 ticks, then dims 5
 * a tick, sinking 0.2 a tick, and when it is out starts again from the character's height. The first time round they
 * sink from the ground's zero, not the character's height: the client never sets it until the first is out.
 * On the Einbroch field (ecl_fild01) they are never brighter than 100.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: for each glow, where in its round it starts and its size.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the glows' colour */
const COLOR = [130, 130, 250];

/** the glows */
export class Glows extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.glows = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/** its two glows, from where the effect is */
	start(from) {
		for (let index = 0; index < 2; index++) {
			const process = random(11);
			const size = f(random(6) + 5);
			this.glows.push({ process, size, phase: 0, alpha: 0, at: vec3(from.x, 0, from.z) });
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
		const here = this.render.position;
		[here.x, here.y, here.z] = [master.render.position.x, master.render.position.y, master.render.position.z];
		for (const glow of this.glows) {
			++glow.process;
			if (glow.process <= 10) {
				glow.alpha = toInt16(glow.alpha + 25);
			} else {
				glow.alpha = toInt16(glow.alpha - 5);
				if (glow.alpha <= 0) {
					glow.alpha = 0;
					glow.process = 0;
					glow.at.y = here.y;
				}
				glow.at.y = f(glow.at.y - f(0.2));
			}
			glow.phase = f(glow.phase + 5);
			if (glow.phase >= 360) {
				glow.phase = f(glow.phase - 360);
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
		const dimmed = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const glow of this.glows) {
			if (glow.alpha <= 0) {
				continue;
			}
			// on the Einbroch field they are dimmer, for good
			if (dimmed && glow.alpha > 100) {
				glow.alpha = 100;
			}
			const radius = f(f(f(glow.size * sine(toInt(glow.phase))) * f(0.05)) + glow.size);
			const [one, two, three, four] = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(glow.at.x + point.x), f(glow.at.y + point.y), f(glow.at.z + point.z));
			});
			teiRect(this, [two, one, four, three], glow.alpha, COLOR, ADDED, out);
		}
	}
}

/** the master: it stays on the character, and starts its glows at its first tick */
export class BottomOutEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const glows = this.LaunchEffectPrim(PP.PP_BOTTOMOUT, vec3(0, 0, 0), Glows);
			this.state.currentPrimitive = glows;
			glows.state.renderFlag = 1 | 4;
			glows.state.duration = this.state.duration;
			glows.texture = rt.g_texMgr.Load('effect\\safeline.bmp', 0, 0, 1, 0);
			glows.start(at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_BOTTOM_ROKISWEIL, BottomOutEffect);
