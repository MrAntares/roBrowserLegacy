/**
 * Renderer/Effects/Emitter/MapMagicWall.js
 *
 * A map's magic wall: EF_MAP_MAGICWALL, placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's WaterfallSheets kind 10 and FreezingCircle kind 6, their
 * PP_WATERFALL and PP_3DAURA_2 primitives), frame by frame (tests/renderer/MapMagicWallDiff.test.js), and against
 * the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: four still sheets of effect\alpha_down.tga one behind another where the spot was on its first tick,
 * 40 up, magenta at alpha 70 (MapBlueFall.js' sheets, its wall); and two lots of sixteen greenish motes falling
 * through them from up to 79 up, scattered along x (MapCircleLight.js' motes, scattered). Like the level 99 auras
 * the motes start again for good on its 99999998th tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and the random numbers come from the
 * client's rand(), in the client's order.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS } from './MapTorch.js';
import { BlueFallSheets } from './MapBlueFall.js';
import { FallingMotes } from './MapCircleLight.js';

/** the motes start again on this tick, and then last as long as this */
const RESTART = 99999998;
const FOREVER = 99999999;

/** the spot: its sheets on its first tick; its motes then, and again should it last so long */
export class MapMagicWall extends Effect {
	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		const at = this.render.position;
		[at.x, at.y, at.z] = [spot.render.position.x, spot.render.position.y, spot.render.position.z];
		if (this.state.stateCnt === 0) {
			const sheets = this.LaunchEffectPrim(PP.PP_WATERFALL, vec3(), BlueFallSheets);
			sheets.state.renderFlag = FLAGS;
			sheets.state.duration = this.state.duration;
			sheets.wall();
		}
		if (this.state.stateCnt === RESTART) {
			this.state.stateCnt = 0;
			this.state.duration = FOREVER;
		}
		if (this.state.stateCnt === 0) {
			for (let lot = 0; lot < 2; lot++) {
				const motes = this.LaunchEffectPrim(PP.PP_3DAURA_2, vec3(), FallingMotes);
				motes.state.renderFlag = FLAGS;
				motes.state.duration = this.state.duration;
				motes.light(true);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_MAP_MAGICWALL, MapMagicWall);
