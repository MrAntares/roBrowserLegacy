/**
 * Renderer/Effects/Rag/GroundSample.js
 *
 * The magic target on the ground (EF_GROUNDSAMPLE), 1 id (CRagEffect's GROUNDSAMPLE, its PP_GROUNDSAMPLE primitive
 * drawn by RenderMagicTarget).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GroundSampleDiff.test.js checks it
 * against the reference port of its CRagEffect case, quad by quad and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: effect\magic_target.tga laid on the ground's cells, a square of 7 by 7 about the cell where the effect
 * began (it stays there), turning a degree a tick and breathing (its cells showing 1 to 2 of the texture's sevenths
 * as the sine of its turn goes), twice: pale violet (0x9999ff) at alpha 0xaa, then a touch smaller at alpha 0x55.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, toInt16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

const TEXTURE = 'effect\\magic_target.tga';
/** the cells across */
const CELLS = 7;
const HALF = f(3.5);

/** the turning target */
export class MagicTarget extends Primitive {
	constructor() {
		super();
		this.turn = 0;
		/** how many of the texture's sevenths a cell shows */
		this.scale = 0;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.turn = toInt16(this.turn + 1);
		if (this.turn >= 360) {
			this.turn = toInt16(this.turn - 360);
		}
		this.scale = f(f(rt.g_angleTables[786 + this.turn] * f(0.5)) + f(1.5));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const mode = rt.g_modeMgr.GetGameMode();
		const ground = mode.scene.ground;
		const view = cameraView().values;
		const column = { v: 0 };
		const row = { v: 0 };
		mode.WorldCell(this.render.position.x, this.render.position.z, column, row);
		const cs = rt.g_angleTables[1508 + this.turn];
		const sn = rt.g_angleTables[786 + this.turn];
		// a corner of a cell (so far across and along the square from its middle), turned
		const turned = (x, z) => [f(f(z * sn) + f(x * cs)), f(f(z * cs) - f(x * sn))];
		for (let z = 0; z < CELLS; z++) {
			const [z0, z1] = [f(z - HALF), f(z + 1 - HALF)];
			for (let x = 0; x < CELLS; x++) {
				const [x0, x1] = [f(x - HALF), f(x + 1 - HALF)];
				const corners = [turned(x0, z0), turned(x1, z0), turned(x0, z1), turned(x1, z1)];
				for (const [color, scale] of [
					[0xaa9999ff, this.scale],
					[0x559999ff, f(this.scale + f(0.1))]
				]) {
					const uv = corners.flatMap(corner => corner.map(value => f(f(f(value * scale) + HALF) / 7)));
					const texture = rt.g_texMgr.Load(TEXTURE, 0, 0, 1, 0);
					ground.DrawGridDecal(view, column.v - 3 + x, row.v - 3 + z, color, texture, uv);
				}
			}
		}
	}
}

/** the master: keeps to the caster; the target at its first tick, where it is */
export class GroundSampleEffect extends Effect {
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
			const target = this.LaunchEffectPrim(PP.PP_GROUNDSAMPLE, vec3(0, 0, 0), MagicTarget);
			this.state.currentPrimitive = target;
			target.state.renderFlag = 1 | 4;
			target.state.duration = this.state.duration;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_GROUNDSAMPLE, GroundSampleEffect);
