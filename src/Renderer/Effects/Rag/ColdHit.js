/**
 * Renderer/Effects/Rag/ColdHit.js
 *
 * The cold hit (EF_COLDHIT), 1 id (CRagEffect's ColdHit, its PP_2DQUAD shards drawn by Render2DDiamond and PP_2DTEXTURE
 * smoke drawn by Render2DPrimitive, both moved by Move2DPrimitive).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ColdHitDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and tests/db/RagEffectCapture.test.js
 * against the client's own frames.
 *
 * What is drawn, flat on the screen over the character's place (followed frame by frame): nine shards of
 * effect\ice.tga flying out every 40 degrees (each up to 15 back and 44 on), starting 0 to 4 out and 20 up. Every
 * third is long (100 to 109 by 10 across) and fast (12.8 to 16.8 a tick), the rest 45 to 49 by 4 and 4.8 to 8.8 a
 * tick; each slows to two thirds of its speed over its 15 ticks, at alpha 200 fading over the last 10. Each is a
 * diamond turned along its heading, its two halves white at their middle edge. A puff of effect\smoke.tga rises (up to
 * 20 degrees off) at 0.85 a tick from the effect's first frame and its eighth, growing 6 a tick each way, then 0.5
 * from its 10th, for 25 ticks, fading over its last 8.
 *
 * The effect counts frames (the client's idle list), its pictures ticks.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: each shard's heading, size, speed and how far out it starts; each puff's heading.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { ScreenPicture } from './Endure.js';

const f = Math.fround;

const SCREEN_Z = 9.999999974752427e-7;
const SCREEN_RHW = 0.9999989867210388;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a shard: a diamond on the screen */
export class Shard extends ScreenPicture {
	/**
	 * @param {number} degree its place round the character
	 * @param {boolean} long
	 */
	fly(degree, long) {
		this.texture = rt.g_texMgr.Load('effect\\ice.tga', 0, 0, 1, 0);
		const heading = f(f(degree - 15) + random(60));
		this.roll = heading;
		this.heading = heading;
		if (long) {
			this.height = random(10) + 100;
			this.width = 10;
			this.speed = f(toInt(random(45) / 10) + 12.8);
		} else {
			this.height = random(5) + 45;
			this.width = 4;
			this.speed = f(toInt(random(45) / 10) + 4.8);
		}
		this.accel = f(-f(this.speed / this.state.duration) / 1.5);
		const spread = random(5);
		this.start.x = f(rt.ClientSine(toInt(degree)) * spread);
		this.start.y = f(f(rt.ClientCosine(toInt(degree)) * -spread) - 20);
		this.alpha = 200;
		this.fadeOutCnt = this.state.duration - 10;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const sn = rt.ClientSine(toInt(this.roll));
		const cs = rt.ClientCosine(toInt(this.roll));
		const halfHeight = f(this.height * 0.5);
		const halfWidth = f(this.width * 0.5);
		const notch = f(halfHeight / f(1.2));
		const { x: atX, y: atY } = this.render.position;
		const corner = (x, y, u, v, diffuse) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			vertex.x = f(f(f(x * cs) - f(y * sn)) + atX);
			vertex.y = f(f(f(y * cs) + f(x * sn)) + atY);
			vertex.z = SCREEN_Z;
			vertex.rhw = SCREEN_RHW;
			vertex.diffuse = diffuse;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		// each half: its side corner, its middle edge (white) from the far tip to the near one
		for (const [x, y, u] of [
			[-halfWidth, f(notch - halfHeight), 0],
			[halfWidth, f(halfHeight - notch), 1]
		]) {
			rt.g_renderer.SubmitTriangle(
				this.triangle([
					corner(x, y, u, 0.5, this.argb),
					corner(0, halfHeight, 0.5, 1, 0xffffffff),
					corner(0, -halfHeight, 0.5, 0, this.argb)
				]),
				1
			);
		}
	}
}

/** a puff of smoke: growing fast for 10 ticks, then slowly */
export class Puff extends ScreenPicture {
	rise() {
		this.texture = rt.g_texMgr.Load('effect\\smoke.tga', 0, 0, 1, 0);
		this.speed = f(0.85);
		this.heading = random(40) - 20;
		this.width = 1;
		this.height = 1;
		this.widthSpeed = 6;
		this.heightSpeed = 6;
		this.fadeOutCnt = this.state.duration - toInt(this.state.duration / 3);
	}

	onProcess() {
		// (on its 10th tick: an idle frame before it makes the same change)
		if (this.state.stateCnt === 10) {
			this.widthSpeed = f(0.5);
			this.heightSpeed = f(0.5);
		}
		return super.onProcess();
	}
}

/** the master: keeps the character's place on the screen, every frame; the shards and a puff at its first, a puff at its eighth */
export class ColdHitEffect extends Effect {
	constructor(...args) {
		super(...args);
		this.screen = { x: 0, y: 0 };
	}

	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		// it counts frames, not ticks (it is on the client's idle list), clearing the flags only on ticks
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const frame = this.state.stateCnt;
		if (frame === 0) {
			for (let index = 0; index < 9; index++) {
				const shard = this.LaunchEffectPrim(PP.PP_2DQUAD, vec3(0, 0, 0), Shard);
				this.state.currentPrimitive = shard;
				shard.state.duration = 15;
				shard.fly(index * 40, index % 3 === 0);
			}
		}
		const onScreen = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, cameraView().values, onScreen);
		this.screen = { x: onScreen.x, y: onScreen.y };
		if (frame === 0 || frame === 7) {
			const puff = this.LaunchEffectPrim(PP.PP_2DTEXTURE, vec3(0, 0, 0), Puff);
			this.state.currentPrimitive = puff;
			puff.state.duration = 25;
			puff.rise();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_COLDHIT, ColdHitEffect);
