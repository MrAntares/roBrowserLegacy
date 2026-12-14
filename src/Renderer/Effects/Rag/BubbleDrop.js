/**
 * Renderer/Effects/Rag/BubbleDrop.js
 *
 * A bubble rising from deep under a character, a short trail of fainter ones behind it (EF_BUBBLE_DROP), 1 id
 * (CRagEffect's Bubble_Drop, its PP_BUBBLE_DROP primitive moved by PrimBubbleDrop and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/BubbleDropDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of effect\\슬로우포이즌파티클.tga, 1 from its middle to its corners, facing the camera and
 * spinning 15 degrees a tick, rising 1 a tick from as deep under the character as the effect's first parameter says
 * (50 if it says 1 or less) for as many ticks, added in pale blue; it brightens 20 a tick for 10 ticks, and once
 * risen fades 10 a tick. Each tick three copies follow it, each where the one before was the tick before: the first
 * 100 fainter, the others 25 fainter again. On the field map ecl_fild01 none is drawn brighter than 100, and one
 * drawn so stays so.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt8, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** how much fainter each copy is than the one before it */
const FAINTER = [100, 25, 25];

/** the map where the bubbles are dimmer, and how bright they may be there */
const DIM_MAP = 'ecl_fild01.rsw';
const DIM = 100;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the bubble and its copies: the bubble first */
export class Bubbles extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load(
			'effect\\\xbd\xe3\xb4\xf5\xbd\xba\xc5\xe8\xc6\xc4\xc6\xbc\xc5\xac.tga',
			0,
			0,
			1,
			0
		);
		this.process = 0;
		this.rising = 0;
		this.depth = 0;
		this.bubbles = Array.from({ length: 4 }, () => ({ at: vec3(0, 0, 0), alpha: 0, spin: 0 }));
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} depth how deep it starts, and how many ticks it rises */
	drop(depth) {
		this.depth = -depth;
		this.rising = toInt8(toInt(depth));
		this.bubbles[0].spin = toInt16(Math.max(rt.rand() % 360, 0));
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
		const bubbles = this.bubbles;
		const bubble = bubbles[0];
		++this.process;
		for (let index = 3; index > 0; index--) {
			if (this.process > index) {
				const [to, from] = [bubbles[index], bubbles[index - 1]];
				to.spin = from.spin;
				// (the client stops them at 0; none fainter is drawn either way)
				to.alpha = toInt16(from.alpha - FAINTER[index - 1]);
				to.at = vec3(from.at.x, from.at.y, from.at.z);
			}
		}
		if (this.process <= 10) {
			bubble.alpha = toInt16(bubble.alpha + 20);
		}
		if (this.process < this.rising) {
			bubble.spin = toInt16((bubble.spin + 345) % 360);
			this.depth = f(this.depth + 1);
			bubble.at = vec3(at.x, f(at.y + this.depth), at.z);
		} else {
			bubble.alpha = Math.max(toInt16(bubble.alpha - 10), 0);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const dim = rt.g_modeMgr.GetGameMode().mapName === DIM_MAP;
		for (const bubble of this.bubbles) {
			if (bubble.alpha <= 0) {
				continue;
			}
			if (dim && bubble.alpha > DIM) {
				bubble.alpha = DIM;
			}
			const [one, two, three, four] = [0, 90, 180, 270].map(turn => {
				const angle = (bubble.spin + turn) % 360;
				const corner = vec3(cosine(angle), 0, sine(angle));
				towardScreen(corner, this.yaw, this.pitch);
				return vec3(f(bubble.at.x + corner.x), f(bubble.at.y + corner.y), f(bubble.at.z + corner.z));
			});
			teiRect(this, [two, one, four, three], bubble.alpha, [130, 130, 250], ADDED, out);
		}
	}
}

/** the master: it follows its character; the bubble at its first tick */
export class BubbleDropEffect extends Effect {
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
			const depth = this.state.param[0] <= 1 ? 50 : this.state.param[0];
			const bubbles = this.LaunchEffectPrim(PP.PP_BUBBLE_DROP, vec3(0, 0, 0), Bubbles);
			this.state.currentPrimitive = bubbles;
			bubbles.state.renderFlag = 1 | 4;
			bubbles.state.duration = this.state.duration;
			bubbles.drop(depth);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_BUBBLE_DROP, BubbleDropEffect);
