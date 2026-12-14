/**
 * Renderer/Effects/Rag/Endure.js
 *
 * The Swordman's Endure: EF_ENDURE, 1 id (CRagEffect's Endure: PP_2DTEXTURE pictures moved by Move2DPrimitive and
 * drawn by Render2DPrimitive; StatusChange's sign, drawn the same).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/EndureDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, on the screen over the character (20 up): the picture effect\endure.tga, 150 each way out from
 * its middle, shrinking ever slower until 35 frames before the effect ends, fading in over 20 frames and out over
 * the last third; and for its first 50 ticks a streak (effect\alpha_down.tga) every tick, 100 to 139 out from the
 * middle in a random direction and turned along it, racing in at 4 a frame and slowing to a stop over its 40
 * frames, fading in over 20 and out over the last 13. The effect sounds as it starts. Frames count ticks here: the
 * pictures move on ticks only, following the character's place on the screen.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers, per streak: its direction, its width (0.6 to 1.59), its length (30 to 49) and how far out it starts.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { StatusSign } from './StatusChange.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a picture on the screen that moves along its heading and may grow or shrink (the client's Move2DPrimitive) */
export class ScreenPicture extends StatusSign {
	constructor() {
		super();
		this.widthSpeed = 0;
		this.heightSpeed = 0;
		this.widthAccel = 0;
		this.heightAccel = 0;
		this.rollSpeed = 0;
		this.rollAccel = 0;
		/** from this tick on it keeps its size, if set */
		this.settlesAt = null;
		/** whether its heading wanders by up to 8 degrees every 10 to 19 ticks (the client's pattern 8), and when next */
		this.wanders = false;
		this.chCnt = 0;
		/** pictures played once through, a new one every animSpeed ticks */
		this.textures = null;
		this.animSpeed = 4;
		this.frame = 0;
	}

	/**
	 * the big picture: shrinking ever slower until 35 frames before its end
	 * @param {object} texture
	 */
	sign(texture) {
		const s = this.state;
		this.texture = texture;
		this.start.y = -20;
		this.width = 150;
		this.height = 150;
		this.widthSpeed = -5;
		this.heightSpeed = -5;
		// the client keeps the tick unsigned and divides by it signed
		this.settlesAt = toUint32(s.duration - 35) | 0;
		this.widthAccel = f(5 / this.settlesAt);
		this.heightAccel = f(5 / this.settlesAt);
		this.fadeIn(s.duration - toInt(s.duration / 3));
	}

	/**
	 * a streak racing in from a random direction
	 * @param {object} texture
	 */
	streak(texture) {
		const s = this.state;
		this.texture = texture;
		const heading = random(360);
		this.roll = heading;
		this.heading = heading;
		this.speed = -4;
		this.accel = -f(this.speed / s.duration);
		this.width = f((random(100) + 60) / 100);
		this.height = random(20) + 30;
		this.fadeIn(s.duration - toInt(s.duration / 3));
		const radius = random(40) + 100;
		this.start.x = f(rt.ClientSine(heading) * radius);
		this.start.y = f(f(rt.ClientCosine(heading) * -radius) - 20);
	}

	/** in over 20 frames, out from the tick given */
	fadeIn(fadeOutCnt) {
		this.alpha = 0;
		this.alphaSpeed = f(this.maxAlpha / 20);
		this.fadeOutCnt = fadeOutCnt;
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// unlike the stat signs, they move on ticks only
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		at.x = f(master.screen.x + this.start.x);
		at.y = f(master.screen.y + this.start.y);
		this.speed = f(this.accel + this.speed);
		this.rollSpeed = f(this.rollAccel + this.rollSpeed);
		this.widthSpeed = f(this.widthSpeed + this.widthAccel);
		this.heightSpeed = f(this.heightAccel + this.heightSpeed);
		if (this.settlesAt !== null && this.state.stateCnt >= this.settlesAt) {
			this.widthAccel = 0;
			this.widthSpeed = 0;
			this.heightAccel = 0;
			this.heightSpeed = 0;
		}
		this.roll = f(this.rollSpeed + this.roll);
		this.width = f(this.widthSpeed + this.width);
		this.height = f(this.heightSpeed + this.height);
		this.moved.x = f(f(rt.ClientSine(toInt(this.heading)) * this.speed) + this.moved.x);
		this.moved.y = f(this.moved.y - f(rt.ClientCosine(toInt(this.heading)) * this.speed));
		at.x = f(this.moved.x + at.x);
		at.y = f(this.moved.y + at.y);
		if (this.wanders && this.state.stateCnt % (this.chCnt | 0) === 0) {
			this.heading = f(random(16) + f(this.heading - 8));
			this.chCnt = toUint32(random(10) + 10);
		}
		this.fade();
		if (this.textures && !this.flip()) {
			return false;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** the next of its pictures, every animSpeed ticks: false when played once through */
	flip() {
		if (this.state.stateCnt % this.animSpeed !== 0) {
			return true;
		}
		this.frame += 1;
		if (this.frame === this.textures.length) {
			return false;
		}
		this.texture = this.textures[this.frame];
		return true;
	}
}

/** the master: keeps the character's place on the screen; the picture on its first tick, a streak on its first 50 */
export class EndureEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			// from where the effect began: it never follows its character in the world
			const position = this.render.position;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(position.x - player.x);
			const z = f(position.z - player.z);
			rt.g_soundMgr.PlayWave('effect\\EF_Endure.wav', x, 0, z, 250, 40, 1.0, 0);
			const sign = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), ScreenPicture);
			this.state.currentPrimitive = sign;
			sign.state.duration = this.state.duration;
			sign.sign(rt.g_texMgr.Load('effect\\endure.tga', 0, 0, 1, 0));
		}
		if (this.state.stateCnt < 50) {
			const streak = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), ScreenPicture);
			this.state.currentPrimitive = streak;
			streak.state.duration = 40;
			streak.streak(rt.g_texMgr.Load('effect\\alpha_down.tga', 0, 0, 1, 0));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_ENDURE, EndureEffect);
