/**
 * Renderer/Effects/Rag/Stretch.js
 *
 * Four pale blue shards narrowing over a character, drawn over everything (EF_STRETCH), 1 id (CRagEffect's
 * TexturedDescendingRings, its PP_RISE_FOLLOW primitive moved by PrimRiseFollow and drawn by RenderTaperedQuad).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/StretchDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: four quads of effect\freezing_stick.bmp facing the camera, pale blue (100, 100, 255), added, at the
 * screen's nearest depth; 20 long, each 30, 20, 10 and 0 above where the character stood when the effect was made (on
 * the character's spot as it moves), starting 10 ticks apart. A shard narrows from its far end, a tenth of its length
 * a tick, for 20 ticks; then it fades 2 a tick. One not started yet is drawn, whole and bright, at the ground's zero
 * height where the effect was made.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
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

/** a shard's length, and the way it points (its sides at 125 and 305) */
const LENGTH = 20;
const POINTING = 215;

/** the four shards */
export class Shards extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.shards = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	stand(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		const at = this.state.master.render.position;
		this.shards = [30, 20, 10, 0].map((above, index) => ({
			process: index * -10,
			height: f(at.y - above),
			narrowing: 0,
			alpha: 255,
			// (where it is drawn: before it starts, at the ground's zero height where the effect was made)
			at: vec3(at.x, 0, at.z)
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
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const position = this.render.position;
		position.x = master.render.position.x;
		position.y = master.render.position.y;
		position.z = master.render.position.z;
		for (const shard of this.shards) {
			if (++shard.process <= 0) {
				continue;
			}
			shard.narrowing = toInt16(shard.narrowing + 5);
			if (shard.narrowing > 100) {
				shard.alpha = toInt16(shard.alpha - 2);
				shard.narrowing = 100;
			}
			shard.alpha = Math.min(255, Math.max(0, shard.alpha));
			shard.at = vec3(position.x, shard.height, position.z);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const side = angle => [f(f(LENGTH * cosine(angle)) * 0.5), f(f(LENGTH * sine(angle)) * 0.5)];
		const [nearX, nearZ] = side(POINTING - 90);
		const [farX, farZ] = side(POINTING + 90);
		const endX = f(cosine(POINTING) * LENGTH);
		const endZ = f(sine(POINTING) * LENGTH);
		for (const shard of this.shards) {
			if (shard.alpha <= 0) {
				continue;
			}
			const inner = f(LENGTH - f(f(shard.narrowing * LENGTH) / 50));
			const innerX = f(cosine(POINTING) * inner);
			const innerZ = f(sine(POINTING) * inner);
			const corners = [
				vec3(f(nearX + innerX), 0, f(nearZ + innerZ)),
				vec3(f(farX + innerX), 0, f(farZ + innerZ)),
				vec3(f(farX + endX), 0, f(farZ + endZ)),
				vec3(f(nearX + endX), 0, f(nearZ + endZ))
			].map(corner => {
				towardScreen(corner, this.yaw, this.pitch);
				return vec3(f(corner.x + shard.at.x), f(corner.y + shard.at.y), f(corner.z + shard.at.z));
			});
			teiRect(this, corners, shard.alpha, [100, 100, 255], ADDED, out, true);
		}
	}
}

/** the master: keeps to the character, and stands the shards at its first tick */
export class StretchEffect extends Effect {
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
			const shards = this.LaunchEffectPrim(PP.PP_RISE_FOLLOW, vec3(0, 0, 0), Shards);
			this.state.currentPrimitive = shards;
			shards.state.renderFlag = 1 | 4;
			shards.state.duration = this.state.duration;
			shards.stand('effect\\freezing_stick.bmp');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_STRETCH, StretchEffect);
