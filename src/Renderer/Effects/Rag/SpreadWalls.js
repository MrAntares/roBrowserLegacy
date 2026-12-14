/**
 * Renderer/Effects/Rag/SpreadWalls.js
 *
 * Little round walls scattered on a spot, rising and sinking: EF_REDLINE (three scatters of red ones) and
 * EF_BLUELINE (six of low blue ones), 2 ids (CRagEffect's TexturedSpreadFlat, its PP_HEIGHT_RAMP primitives moved by
 * PrimHeightRamp and drawn by RenderArcWalls; TetraVortex's walls).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SpreadWallsDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, where the character was as it began: each scatter is four walls of effect\ring_red.tga (or
 * ring_blue.tga) round their own spots, each an inner faint red ring and an outer one in the scatter's colour,
 * turning a degree a tick; each rises over 15 ticks from its 100th, then sinks and fades from its 125th. EF_REDLINE's
 * walls start 60 to 99 ticks along, 5 out from the spot, 120 high, red; EF_BLUELINE's 50 to 99 along, up to 16 out,
 * 30 to 120 high, fainter, each scatter blue, darker blue or darkest blue at random.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { Walls } from './TetraVortex.js';

/** each id: how many scatters, their picture and kind */
export const SPREAD_WALLS = new Map([
	[EF.EF_REDLINE, { count: 3, texture: 'effect\\ring_red.tga', kind: 3 }],
	[EF.EF_BLUELINE, { count: 6, texture: 'effect\\ring_blue.tga', kind: 12 }]
]);

/** the master: puts its scatters where the character is on its first tick */
export class SpreadWallsEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const position = this.render.position;
			position.x = actor.render.position.x;
			position.y = actor.render.position.y;
			position.z = actor.render.position.z;
			const { count, texture, kind } = SPREAD_WALLS.get(this.state.type);
			for (let index = 0; index < count; index++) {
				const walls = this.LaunchEffectPrim(PP.PP_HEIGHT_RAMP, vec3(0, 0, 0), Walls);
				this.state.currentPrimitive = walls;
				walls.state.renderFlag = 1 | 4;
				walls.state.duration = this.state.duration;
				walls.spreadFlat(texture, kind);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SPREAD_WALLS.keys()) {
	registerRagEffect(id, SpreadWallsEffect);
}
