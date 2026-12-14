/**
 * Renderer/Effects/Rag/Dance.js
 *
 * Sparkles rising round a dancing character as it flickers pink or violet: EF_DANCE1 (pink), EF_DANCE2 (violet) and
 * EF_ENERVATION7 (violet, with Masquerade's falling sparkles as well), 3 ids (CRagEffect's RisingSparkles and
 * TintedRisingSparkles, their PP_3DCROSSTEXTURE primitives drawn as StatusChange's Sparkle).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/DanceDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with what it does to
 * the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on every even tick a sparkle (effect\ac_center2.tga) 3 to 9 out from the character and 5 up, rising,
 * 3 to 9 wide, fading in over 20 ticks and out over its last 20 of 50: red with a random green and blue alike (pink),
 * or a random red and green alike with blue (violet). EF_ENERVATION7 also drops one of Masquerade's tinted sparkles
 * each time. From its 4th tick to its 90th the effect flickers the character between its colour (lit) and white.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers, per sparkle: its turn, how far out, its width and its colour.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, vec3 } from '../RagEffect/CppRuntime.js';
import { Sparkle } from './StatusChange.js';

const TEXTURE = 'effect\\ac_center2.tga';

const PINK = () => {
	const green = rt.rand() % 256;
	return [255, green, green];
};
const VIOLET = () => {
	const red = rt.rand() % 256;
	return [red, red, 255];
};

/** each id: the character's colour as it flickers, its sparkles' colour, and whether Masquerade's fall too */
export const DANCES = new Map([
	[EF.EF_DANCE1, { flicker: [255, 89, 182], color: PINK }],
	[EF.EF_DANCE2, { flicker: [182, 89, 255], color: VIOLET }],
	[EF.EF_ENERVATION7, { flicker: [182, 89, 255], color: VIOLET, curse: true }]
]);

export class DanceEffect extends Effect {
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
		const dance = DANCES.get(this.state.type);
		const tick = this.state.stateCnt;
		if (tick >= 4 && tick <= 90) {
			if (tick % 2 === 0) {
				if ((actor.render.flags & 1) === 0) {
					actor.render.flags = (actor.render.flags + 1) >>> 0;
				}
				actor.SetColor(-1, ...dance.flicker);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
		this.sparkle(actor, { drop: 5, accel: -0.014999999664723873, color: dance.color });
		if (dance.curse) {
			this.sparkle(actor);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** keeps to the character (on the screen too), and on even ticks sets off a sparkle */
	sparkle(actor, how) {
		const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(actor.render.position, rt.g_modeMgr.GetGameMode().camera.frame.view.values, vertex);
		this.state.tlvertX = vertex.x;
		this.state.tlvertY = vertex.y;
		const at = actor.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		if ((this.state.stateCnt & 1) !== 0) {
			return;
		}
		const sparkle = this.LaunchEffectPrim(PP.PP_3DCROSSTEXTURE, vec3(0, 0, 0), Sparkle);
		this.state.currentPrimitive = sparkle;
		sparkle.state.duration = 50;
		sparkle.sparkle(rt.g_texMgr.Load(TEXTURE, 0, 0, 1, 0), how);
	}
}

for (const id of DANCES.keys()) {
	registerRagEffect(id, DanceEffect);
}
