/**
 * Renderer/Effects/Rag/IncAgility.js
 *
 * The Acolyte's Increase and Decrease Agility on a character, and the agility and dexterity sign: EF_INCAGILITY,
 * EF_DECAGILITY and EF_INCAGIDEX, 3 ids (CRagEffect's IncAgility, DecAgility and IncAgiDex: a PP_2DTEXTURE sign
 * moved by Move2DPrimitive and drawn by Render2DPrimitive, and PP_3DCROSSTEXTURE streaks moved by
 * MoveEffectPrimitive and drawn by RenderCrossPlanes; StatusChange's sign and streaks).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/IncAgilityDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a sign 40 wide on the screen over the character, with the effect's sound, fading in over 15 frames
 * and out over the last 15: going up (effect\agi_up.bmp, or dex_agi_up.bmp; 20 high) it rises from the character,
 * slowing; going down (slow.bmp, 10 high) it starts 80 above and sinks, quickening. Every other tick a white streak
 * of light (effect\ac_center2.tga, two thin planes crossed) rises steadily from 2 to 8 out round the character, or
 * falls from 20 above onto it, quickening, for 50 frames, fading in over 20 and out over the last 20. Increase
 * Agility goes on ticking on frames with no tick of the client's clock (sending streaks then too), and its sign and
 * streaks move every frame; the others' move on ticks only.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers, per streak: its direction from the character, how far out it starts, (rising) its speed, and its
 * length.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, vec3 } from '../RagEffect/CppRuntime.js';
import { StatusSign, StatusStreak, transform } from './StatusChange.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** each id: its sound, its sign and the sign's height, up or down, and whether it ticks on every frame */
export const AGILITY_SIGNS = new Map([
	[EF.EF_INCAGILITY, { sound: 'EF_IncAgility', sign: 'agi_up', height: 20, up: true, everyFrame: true }],
	[EF.EF_DECAGILITY, { sound: 'EF_DecAgility', sign: 'slow', height: 10, up: false, everyFrame: false }],
	[EF.EF_INCAGIDEX, { sound: 'EF_IncAgiDex', sign: 'dex_agi_up', height: 20, up: true, everyFrame: false }]
]);

/** the sign, moving every frame or on ticks only */
export class AgilitySign extends StatusSign {
	onProcess() {
		if (!this.everyFrame && this.state.master && rt.g_updateTick === 0) {
			return true;
		}
		return super.onProcess();
	}
}

/** a white streak rising steadily or falling, quickening (its random numbers drawn in the client's order here) */
export class AgilityRise extends StatusStreak {
	/**
	 * @param {object} texture
	 * @param {boolean} up
	 */
	rise(texture, up) {
		this.texture = texture;
		this.turn.MakeYRotation(rt.GetRadian(random(360)));
		this.start = transform(vec3(0, 0, random(7) + 2), this.turn.values);
		if (up) {
			this.turn.MakeXRotation(rt.GetRadian(90));
			this.speed = f((random(50) + 20) / 100);
		} else {
			this.start.y = f(this.start.y - 20);
			this.turn.MakeXRotation(rt.GetRadian(-90));
			this.accel = 0.014999999664723873;
		}
		this.width = f((random(60) + 30) / 10);
		this.alpha = 0;
		this.maxAlpha = 200;
		this.alphaSpeed = f(200 / 20);
		this.fadeOutCnt = this.state.duration - 20;
	}

	onProcess() {
		if (!this.everyFrame && this.state.master && rt.g_updateTick === 0) {
			return true;
		}
		return super.onProcess();
	}
}

/** the master: follows the character (on the screen too), shows the sign on its first tick, a streak every other */
export class IncAgilityEffect extends Effect {
	constructor(...args) {
		super(...args);
		this.screen = { x: 0, y: 0 };
	}

	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const kind = AGILITY_SIGNS.get(this.state.type);
		// Increase Agility ticks on frames with no tick of the client's clock too, clearing the character's flags only
		// on ticks
		if (rt.g_updateTick === 0 && !kind.everyFrame) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const onScreen = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, cameraView().values, onScreen);
		this.screen = { x: onScreen.x, y: onScreen.y };
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(position.x - player.x);
			const z = f(position.z - player.z);
			rt.g_soundMgr.PlayWave(`effect\\${kind.sound}.wav`, x, 0, z, 250, 40, 1.0, 0);
			const sign = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), AgilitySign);
			this.state.currentPrimitive = sign;
			sign.everyFrame = kind.everyFrame;
			sign.state.duration = this.state.duration;
			sign.show(rt.g_texMgr.Load(`effect\\${kind.sign}.bmp`, 0, 0, 1, 0), kind.up);
			sign.width = 40;
			sign.height = kind.height;
		}
		if ((this.state.stateCnt & 1) === 0) {
			const streak = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), AgilityRise);
			this.state.currentPrimitive = streak;
			streak.everyFrame = kind.everyFrame;
			streak.state.duration = 50;
			streak.rise(rt.g_texMgr.Load('effect\\ac_center2.tga', 0, 0, 1, 0), kind.up);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of AGILITY_SIGNS.keys()) {
	registerRagEffect(id, IncAgilityEffect);
}
