/**
 * Renderer/Effects/Rag/SoulLight.js
 *
 * Soul lights drifting off a character (EF_SOULLIGHT, EF_SOULLIGHT2, EF_SOULLIGHT3), 3 ids (CRagEffect's
 * TexturedStorm2, its PP_SOULPARTICLE primitive moved by PrimSoulParticle and drawn by RenderSoulParticle).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SoulLightDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two sets of three small squares of effect\\whitelight.tga (1 to 2 across) facing the camera at the
 * effect's target: one rising 0.07 a tick, one sinking as fast, one staying level; each wanders while above the
 * target (each way by a sway that turns 3 degrees a tick towards a random mark and back 2). They brighten 20 a tick
 * for their first 9 ticks and fade 3 a tick after their 30th; one below the target is not drawn. They are added in a colour by
 * the id: blue (80, 80, 255) for the first, for the second each pale blue by its place (40, 10 or 70 red and green),
 * for the third one of three pinks at random. The effect follows its character, ticking when the game does not too
 * (the lights move only on its ticks).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: for each set, its size and its twelve sways and marks (and for the third id its pink), and the
 * marks as each sway reaches its own.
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

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's SafeRandom: none drawn for a range of 0 */
function safeRandom(range) {
	return range === 0 ? 0 : random(range);
}

/** how far each light goes a tick */
const STEP = f(0.07);

/** each light's colour by its set's tint (the second id's by the light's own shade), as the client's switch */
function colour(tint, shade) {
	switch (tint) {
		case 0:
			return [80, 80, 255];
		case 1:
			return [255, 200, 200];
		case 2:
			return [255, 160, 160];
		case 3:
			return [255, 120, 120];
		case 4:
			return [shade, shade, 255];
		default:
			return null;
	}
}

/** two sets of three lights, at the master's target */
export class SoulLights extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.sets = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 12 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} kind the id's: 0, 2 (pale blues) or 3 (a pink at random)
	 * @param {object} target where they start, from the master (its deltaPos)
	 */
	spread(texture, kind, target) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.sets = [0, 1].map(() => {
			const size = f(f(random(11) * f(0.1)) + 1);
			const light = shade => {
				const sways = [random(360), random(360), random(360), random(360)];
				return { at: vec3(target.x, target.y, target.z), sways, alpha: 0, shade };
			};
			// (the client's order: the rising light, the sinking one, then the level one)
			const rising = light(40);
			const sinking = light(10);
			const level = light(70);
			let tint = 0;
			if (kind === 2) {
				tint = 4;
			} else if (kind === 3) {
				tint = (rt.rand() % 3) + 1;
			}
			return { size, process: 0, lights: [rising, sinking, level], tint };
		});
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// it follows its master even when the game does not tick
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const set of this.sets) {
			set.process += 1;
			for (const light of set.lights) {
				this.sway(light.sways);
			}
			for (const light of set.lights) {
				if (set.process < 10) {
					light.alpha = f(light.alpha + 20);
				} else if (set.process > 30) {
					light.alpha = Math.max(0, f(light.alpha - 3));
				}
			}
			const [rising, sinking, level] = set.lights;
			// each wanders once it is above its master (y under 0: up)
			if (rising.at.y < 0) {
				rising.at.x = f(rising.at.x + f(STEP * sine(toInt(rising.sways[0]))));
				rising.at.z = f(rising.at.z + f(STEP * sine(toInt(rising.sways[2]))));
			}
			rising.at.y = f(rising.at.y - STEP);
			if (sinking.at.y < 0) {
				sinking.at.x = f(sinking.at.x - f(STEP * sine(toInt(sinking.sways[0]))));
				sinking.at.z = f(sinking.at.z - f(STEP * sine(toInt(sinking.sways[2]))));
			}
			sinking.at.y = f(sinking.at.y + STEP);
			if (level.at.y < 0) {
				const step = f(STEP * f(1.2));
				level.at.x = f(level.at.x + f(step * sine(toInt(level.sways[0]))));
				level.at.z = f(level.at.z - f(step * sine(toInt(level.sways[2]))));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a light's two sways, each turning 3 a tick towards its mark (a new one past it), or back 2 (a new one past it) */
	sway(sways) {
		for (let index = 0; index < 4; index += 2) {
			const mark = sways[index + 1];
			if (mark > sways[index]) {
				sways[index] = Math.min(359, f(sways[index] + 3));
				if (sways[index] > mark) {
					sways[index + 1] = safeRandom(toInt(sways[index]));
				}
			} else {
				sways[index] = Math.max(0, f(sways[index] - 2));
				if (sways[index] <= sways[index + 1]) {
					sways[index + 1] = 359 - safeRandom(toInt(sways[index]));
				}
			}
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		for (const set of this.sets) {
			// a square 45 degrees round, turned to face the camera
			const corners = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(cosine(angle) * set.size), 0, f(sine(angle) * set.size));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
			for (const light of set.lights) {
				const placed = corners.map(corner =>
					vec3(f(light.at.x + corner.x), f(light.at.y + corner.y), f(light.at.z + corner.z))
				);
				// none below its master (y over 0: down)
				if (placed[0].y > 0) {
					continue;
				}
				const color = colour(set.tint, light.shade);
				if (!color) {
					continue;
				}
				const alpha = toInt16(Math.max(toInt(light.alpha), 0));
				const world = placed.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)));
				teiRect(this, world, alpha, color, ADDED, out);
			}
		}
	}
}

/** the master: it follows its character, ticking when the game does not too; the lights at its first tick */
export class SoulLightEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const lights = this.LaunchEffectPrim(PP.PP_SOULPARTICLE, vec3(0, 0, 0), SoulLights);
			this.state.currentPrimitive = lights;
			lights.state.renderFlag = 1 | 4;
			lights.state.duration = this.state.duration;
			lights.spread('effect\\whitelight.tga', SOUL_LIGHTS.get(this.state.type), this.state.deltaPos);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** each id's kind */
export const SOUL_LIGHTS = new Map([
	[EF.EF_SOULLIGHT, 0],
	[EF.EF_SOULLIGHT2, 2],
	[EF.EF_SOULLIGHT3, 3]
]);

for (const id of SOUL_LIGHTS.keys()) {
	registerRagEffect(id, SoulLightEffect);
}
