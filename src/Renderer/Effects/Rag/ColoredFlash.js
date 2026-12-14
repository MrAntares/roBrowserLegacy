/**
 * Renderer/Effects/Rag/ColoredFlash.js
 *
 * A tint washed over the screen round a character: Crystal's blue (EF_CRYSTAL_BLUE) and Bleeding's red (EF_BLEEDING,
 * whose wideb.str is StrEffect's), 2 ids (CRagEffect's ColoredFlash, its PP_COLORED_FLASH primitive moved by
 * PrimPoison and drawn by its own case of Render).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ColoredFlashDiff.test.js checks
 * EF_CRYSTAL_BLUE against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/renderer/StrEffectDiff.test.js EF_BLEEDING; tests/db/RagEffectCapture.test.js both against the client's own
 * frames.
 *
 * What is drawn: a square of effect\white02.bmp 400 across, 10 above the character's feet (9 more on its first tick)
 * and facing the camera, blended, in the effect's colour. The blue brightens 5 a tick to 50 and stays; the red
 * brightens 10 a tick to 50 over its first 10 ticks and from its 66th fades 10 a tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** half the square's side */
const HALF = 200;

/** the wash */
export class Flash extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.color = [255, 255, 255];
		/** whether it fades out (the red) or stays (the blue) */
		this.fades = false;
		this.process = 0;
		this.alpha = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number[]} color red, green, blue
	 * @param {boolean} fades
	 */
	wash(color, fades) {
		this.texture = rt.g_texMgr.Load('effect\\white02.bmp', 0, 0, 1, 0);
		this.color = color;
		this.fades = fades;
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		this.process += 1;
		if (!this.fades) {
			if (this.alpha <= 45) {
				this.alpha = toInt16(this.alpha + 5);
			}
		} else if (this.process < 10) {
			if (this.alpha <= 45) {
				this.alpha = toInt16(this.alpha + 10);
			}
		} else if (this.process > 65 && this.alpha >= 10) {
			this.alpha = toInt16(this.alpha - 10);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const corners = [
			[-HALF, -HALF],
			[HALF, -HALF],
			[HALF, HALF],
			[-HALF, HALF]
		].map(([x, z]) => {
			const point = vec3(x, -10, z);
			towardScreen(point, this.yaw, this.pitch);
			return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		});
		teiRect(this, corners, this.alpha, this.color, BLENDED, out);
	}
}

/**
 * the client's ColoredFlash, at a tick of its effect: the effect keeps to the character, and puts the wash on at its
 * first tick, 9 higher for that tick
 * @param {RagEffect} effect
 * @param {object} actor
 * @param {number[]} color
 * @param {boolean} fades
 */
export function coloredFlash(effect, actor, color, fades) {
	const at = effect.render.position;
	at.x = actor.render.position.x;
	at.y = actor.render.position.y;
	at.z = actor.render.position.z;
	if (effect.state.stateCnt !== 0) {
		return;
	}
	const flash = effect.LaunchEffectPrim(PP.PP_COLORED_FLASH, vec3(0, 0, 0), Flash);
	effect.state.currentPrimitive = flash;
	flash.state.renderFlag = (flash.state.renderFlag | 512) >>> 0;
	flash.state.duration = effect.state.duration;
	flash.wash(color, fades);
	at.y = f(at.y - 9);
}

/** Crystal's master: the blue wash */
export class ColoredFlashEffect extends Effect {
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
		coloredFlash(this, actor, [0, 0, 255], false);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CRYSTAL_BLUE, ColoredFlashEffect);
