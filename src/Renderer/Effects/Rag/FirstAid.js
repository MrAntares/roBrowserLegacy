/**
 * Renderer/Effects/Rag/FirstAid.js
 *
 * First Aid's sparkle (EF_FIRSTAID), 1 id (CRagEffect's FirstAid, its PP_FIRSTAID primitive moved by PrimFirstAid and
 * drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FirstAidDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a sparkle facing the camera, 12 above where the character was, 20 across, breathing 5% in and out
 * (3 degrees a tick), pale blue, added; it brightens 4 a tick for 20 ticks and from tick 100 fades 1 a tick (on the
 * Einbroch field, 100 at most). The heal sound plays at its first tick, 150 up.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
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

const SIZE = 10;
const COLOR = [150, 150, 250];

/** the sparkle */
export class Sparkle extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.at = vec3(0, 0, 0);
		this.turn = 0;
		this.breath = 0;
		this.alpha = 0;
		this.age = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} at where the character is */
	shine(at) {
		this.texture = rt.g_texMgr.Load('effect\\pikapika2.bmp', 0, 0, 1, 0);
		this.at = vec3(at.x, f(at.y - 12), at.z);
		this.turn = toInt16(random(360));
		this.breath = random(360);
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
		this.age += 1;
		this.breath = f(this.breath + 3);
		if (this.breath >= 360) {
			this.breath = f(this.breath - 360);
		}
		if (this.age <= 20) {
			this.alpha = toInt16(this.alpha + 4);
		}
		if (this.age > 100) {
			this.alpha = Math.max(0, toInt16(this.alpha - 1));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		// on the Einbroch field it is dimmer, for good
		if (rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw' && this.alpha > 100) {
			this.alpha = 100;
		}
		const out = { view: cameraView().values, count: 0 };
		const radius = f(f(f(SIZE * sine(toInt(this.breath))) * f(0.05)) + SIZE);
		let angle = this.turn;
		const corners = [0, 1, 2, 3].map(index => {
			if (index > 0) {
				angle = angle + 90 < 360 ? angle + 90 : angle - 270;
			}
			const point = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
			towardScreen(point, this.yaw, this.pitch);
			return vec3(f(this.at.x + point.x), f(this.at.y + point.y), f(this.at.z + point.z));
		});
		teiRect(this, corners, this.alpha, COLOR, ADDED, out);
	}
}

/** the master: it stays on the character; at its first tick it sounds and shows the sparkle */
export class FirstAidEffect extends Effect {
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
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave('_heal_effect.wav', f(at.x - player.x), 150, f(at.z - player.z), 250, 40, 1.0, 0);
			const sparkle = this.LaunchEffectPrim(PP.PP_FIRSTAID, vec3(0, 0, 0), Sparkle);
			this.state.currentPrimitive = sparkle;
			sparkle.state.renderFlag = 1 | 4;
			sparkle.state.duration = this.state.duration;
			sparkle.shine(at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const FIRST_AID = [EF.EF_FIRSTAID];

for (const id of FIRST_AID) {
	registerRagEffect(id, FirstAidEffect);
}
