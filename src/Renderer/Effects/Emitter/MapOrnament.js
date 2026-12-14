/**
 * Renderer/Effects/Emitter/MapOrnament.js
 *
 * A map's twinkling ornaments: effect id 165 (EF_BANJJAKII, the Christmas ornaments of Lutie), placed by a
 * map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked against the reference port of
 * the client's effect (CRagEffect's EF_BANJJAKII, its PP_3DPARTICLE primitive), frame by frame
 * (tests/renderer/MapOrnamentDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn: the sprite 이팩트\크리스마스.spr, 10 above the spot, facing the camera, playing one of its
 * five actions (picked at random each time the spot lights it) for 125 ticks, a frame every so many ticks as
 * the record says. One time in three (also at random) it is drawn a hundredth of its size: there, but too
 * small to see.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { MapTorch, TorchSpriteFlame } from './MapTorch.js';

const ORNAMENT_SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\\xc5\xa9\xb8\xae\xbd\xba\xb8\xb6\xbd\xba.spr';
const ORNAMENT_ACTION = '\xc0\xcc\xc6\xd1\xc6\xae\\\xc5\xa9\xb8\xae\xbd\xba\xb8\xb6\xbd\xba.act';
/** how long an ornament plays once lit */
const LIFETIME = 125;
/** the size of the ornaments drawn too small to see */
const TINY = 0.009999999776482582;

/** the spot: lights its ornament on its first tick */
export class MapOrnament extends MapTorch {
	light() {
		const ornament = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(), TorchSpriteFlame);
		ornament.state.duration = LIFETIME;
		const param = this.state.param;
		if (param[0] <= 0) {
			param[0] = 1;
		}
		if (param[1] < 1) {
			param[1] = 1;
		}
		const kind = rt.rand() % 10;
		ornament.light(kind % 3 === 1 ? TINY : 1, toInt(param[1]), ORNAMENT_SPRITE, ORNAMENT_ACTION);
		ornament.SetAction(toInt(kind / 2), 1, 1);
	}
}

registerRagEffect(EF.EF_BANJJAKII, MapOrnament);
