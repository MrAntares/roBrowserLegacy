/**
 * Renderer/Effects/Rag/FireSplash.js
 *
 * The fire splash's hit (EF_FIRESPLASHHIT), 1 id (its own CRagEffect case: a PP_2DTEXTURE picture moved by
 * Move2DPrimitive and drawn by Render2DPrimitive, Endure.js' ScreenPicture).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FireSplashDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, flat on the screen 20 over the character's place (followed tick by tick): a ring of fire
 * (effect\FireRing.tga) 10 across, growing 5.7 a tick each way, turned a random way and spinning back 18 degrees a
 * tick, slowing by 40% over its 30 ticks, fading over its last 15.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: one each tick (the ring's turn, used on the first).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { ScreenPicture } from './Endure.js';

const f = Math.fround;

/** the master: keeps the character's place on the screen; the ring on its first tick */
export class FireSplashEffect extends Effect {
	constructor(...args) {
		super(...args);
		this.screen = { x: 0, y: 0 };
	}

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
		const onScreen = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, cameraView().values, onScreen);
		this.screen = { x: onScreen.x, y: onScreen.y };
		// (the client draws the ring's turn every tick)
		const turn = rt.rand() % 360;
		if (this.state.stateCnt === 0) {
			const ring = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), ScreenPicture);
			this.state.currentPrimitive = ring;
			const duration = 30;
			ring.state.duration = duration;
			ring.texture = rt.g_texMgr.Load('effect\\FireRing.tga', 0, 0, 1, 0);
			ring.start.y = -20;
			ring.width = 10;
			ring.height = 10;
			ring.widthSpeed = f(5.7);
			ring.heightSpeed = f(5.7);
			ring.roll = turn;
			ring.rollSpeed = -18;
			ring.rollAccel = f(-f(ring.rollSpeed / duration) / 2.5);
			ring.fadeOutCnt = duration - toInt(duration / 2);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_FIRESPLASHHIT, FireSplashEffect);
