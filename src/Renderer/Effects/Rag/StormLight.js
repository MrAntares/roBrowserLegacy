/**
 * Renderer/Effects/Rag/StormLight.js
 *
 * Specks of light rising round a character after a Storm Kick (EF_STORMKICK4; EF_STORMKICK5, which also sets
 * the character's motion), 2 ids (CRagEffect's WhiteLightTrail, its PP_PEONGUP primitives moved by PrimPeongUp and
 * drawn by RenderPeongUp).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/StormLightDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and what
 * it does to the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: 120 specks facing the camera, 2 to 2.5 across, pale blue, added, each 3.5 out from where the effect
 * was made, up to 7 up; each waits up to 25 ticks, then brightens 5 a tick (from its 30th, fades 2 a tick) and rises
 * 0.08 to 0.13 a tick, wandering a little while above the ground (two angles that drift toward random goals, 3
 * degrees a tick up and 2 down). A speck whose first corner is below the ground is not drawn. At tick 15 the effect moves to the character
 * and sounds; EF_STORMKICK5 then also puts the character in its motion 37.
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

/** the client's SafeRandom: random(range), or 0 for none */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

/**
 * an angle drifting toward its goal (3 a tick up, 2 down, within 0 to 359), and once past it a new goal beyond
 * @param {number[]} angles [angle, goal, ...]
 * @param {number} at where the pair is in it
 */
function drift(angles, at) {
	if (angles[at + 1] > angles[at]) {
		angles[at] = Math.min(359, f(angles[at] + 3));
		if (angles[at] > angles[at + 1]) {
			angles[at + 1] = randomOrNone(toInt(angles[at]));
		}
	} else {
		angles[at] = Math.max(0, f(angles[at] - 2));
		if (angles[at] <= angles[at + 1]) {
			angles[at + 1] = 359 - randomOrNone(toInt(angles[at]));
		}
	}
}

/**
 * the kinds of specks (WhiteLightTrail's): how many to a primitive, how fast they rise and how big they are ([range,
 * step, least]), how far out they start, and their colour. Storm Kick's are pale blue, four to a primitive; Peong's
 * white, one
 */
export const SPECKS = {
	pale: { count: 4, rise: [11, f(0.005), f(0.08)], size: [11, f(0.05), 2], reach: f(3.5), color: [105, 105, 225] },
	white: { count: 1, rise: [16, f(0.01), f(0.1)], size: [11, f(0.1), 3], reach: f(2.5), color: [255, 255, 255] }
};

/** four specks */
export class Specks extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.specks = [];
		this.color = SPECKS.pale.color;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} [kind] of SPECKS
	 */
	scatter(texture, { count, rise, size: sizes, reach, color } = SPECKS.pale) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.color = color;
		for (let index = 0; index < count; index++) {
			const sink = f(f(random(rise[0]) * rise[1]) + rise[2]);
			const size = f(f(random(sizes[0]) * sizes[1]) + sizes[2]);
			const process = -random(26);
			const at = vec3(0, -random(8), 0);
			const way = random(360);
			at.x = f(cosine(way) * reach);
			at.z = f(sine(way) * reach);
			const angles = [random(360), random(360), random(360), random(360)];
			this.specks.push({ sink, size, process, at, angles, alpha: 0 });
		}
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
		for (const speck of this.specks) {
			if (++speck.process <= 0) {
				continue;
			}
			speck.alpha = Math.max(0, toInt16(speck.alpha + (speck.process >= 30 ? -2 : 5)));
			drift(speck.angles, 0);
			drift(speck.angles, 2);
			const height = speck.at.y;
			if (height < 0) {
				speck.at.x = f(speck.at.x + f(sine(toInt(speck.angles[0])) * f(0.03)));
				speck.at.z = f(speck.at.z + f(sine(toInt(speck.angles[2])) * f(0.03)));
			}
			speck.at.y = f(height - speck.sink);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const origin = this.render.position;
		for (const speck of this.specks) {
			const corners = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(cosine(angle) * speck.size), 0, f(sine(angle) * speck.size));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(point.x + speck.at.x), f(point.y + speck.at.y), f(point.z + speck.at.z));
			});
			if (corners[0].y > 0) {
				continue;
			}
			const placed = corners.map(corner =>
				vec3(f(corner.x + origin.x), f(corner.y + origin.y), f(corner.z + origin.z))
			);
			teiRect(this, placed, speck.alpha, this.color, ADDED, out);
		}
	}
}

const KICK = 'effect\\T_\xc8\xb8\xc7\xc7.wav';

/** the master: lets the specks go at its first tick; at tick 15 moves to the character and sounds */
export class StormLightEffect extends Effect {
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
		if (this.state.stateCnt === 15) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(KICK, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			if (this.state.type === EF.EF_STORMKICK5) {
				actor.render.state = 37;
				actor.SetFrameSequence(0x60, 2, 2, 0x60, 2, 1, 25, 0);
			}
		}
		if (this.state.stateCnt === 0) {
			for (let index = 0; index < 30; index++) {
				const specks = this.LaunchEffectPrim(PP.PP_PEONGUP, vec3(0, 0, 0), Specks);
				this.state.currentPrimitive = specks;
				specks.state.renderFlag = 1 | 4;
				specks.state.duration = this.state.duration;
				specks.scatter('effect\\whitelight.tga');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const STORM_LIGHTS = [EF.EF_STORMKICK4, EF.EF_STORMKICK5];

for (const id of STORM_LIGHTS) {
	registerRagEffect(id, StormLightEffect);
}
