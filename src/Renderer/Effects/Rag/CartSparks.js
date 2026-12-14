/**
 * Renderer/Effects/Rag/CartSparks.js
 *
 * Cart Termination's burst of sparks (EF_CARTTER), 1 id (CRagEffect's TexturedTumble, four times, its PP_3DAURA_3
 * primitives moved by PrimParticleSpread and drawn by RenderSoulParticle).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/CartSparksDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, from the character's feet at the effect's 30th tick (with the fire pillar sound, from there) and
 * following it: sixteen groups of three sparks of effect\whitelight.tga, each 5 to 6 across and facing the camera,
 * added, pink, paler pink or red by group (255 and 200, 160 or 120); each spark flies off in its own random
 * direction (any way round, from straight down to straight up) at 1 a tick, from its 26th tick slowing by a tenth a
 * tick and fading 6 a tick from 230. A spark below the character's feet is not drawn.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand(): each group's size, its sparks' directions, then its colour. The camera they face is the camera at
 * the last tick.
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

/** a group's colour, by its random 1 to 3 */
const COLORS = [null, [255, 200, 200], [255, 160, 160], [255, 120, 120]];

/** the tick it starts at */
const START = 30;

/** sixteen groups of sparks, four to a primitive */
export class SparkGroups extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.groups = [];
		this.turn = { yaw: 0, pitch: 0 };
		this.triangles = Array.from({ length: 4 * 3 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	spread(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.groups = [0, 1, 2, 3].map(() => {
			const size = f(f(random(6) * f(0.1)) + 2.5);
			const sparks = [0, 1, 2].map(() => {
				const heading = random(360);
				return { heading, pitch: random(180), at: vec3(0, 0, 0), alpha: 230 };
			});
			return { size, sparks, speed: 1, process: 0, color: COLORS[random(3) + 1] };
		});
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.turn = cameraTurn();
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		for (const group of this.groups) {
			group.process += 1;
			for (const spark of group.sparks) {
				spark.at.y = f(spark.at.y - f(group.speed * sine(spark.pitch)));
				const along = f(group.speed * cosine(spark.pitch));
				spark.at.x = f(spark.at.x + f(along * sine(spark.heading)));
				spark.at.z = f(spark.at.z + f(along * cosine(spark.heading)));
			}
			if (group.process > 25) {
				group.speed = f(group.speed * f(0.9));
				for (const spark of group.sparks) {
					spark.alpha = Math.max(0, f(spark.alpha - 6));
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const { yaw, pitch } = this.turn;
		for (const group of this.groups) {
			const corners = [45, 135, 225, 315].map(angle => {
				const corner = vec3(f(cosine(angle) * group.size), 0, f(sine(angle) * group.size));
				towardScreen(corner, yaw, pitch);
				return corner;
			});
			for (const spark of group.sparks) {
				const placed = corners.map(corner =>
					vec3(f(spark.at.x + corner.x), f(spark.at.y + corner.y), f(spark.at.z + corner.z))
				);
				// (none whose first corner is below the character's feet)
				if (placed[0].y > 0) {
					continue;
				}
				const alpha = toInt16(Math.max(toInt(spark.alpha), 0));
				const world = placed.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)));
				teiRect(this, world, alpha, group.color, ADDED, out);
			}
		}
	}
}

/** the master: following its character; at its 30th tick the sound and the four primitives */
export class CartSparksEffect extends Effect {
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
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === START) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(position.x - player.x);
			const z = f(position.z - player.z);
			rt.g_soundMgr.PlayWave('effect\\wizard_fire_pillar_b.wav', x, 0, z, 250, 40, 1.0, 0);
			for (let index = 0; index < 4; index++) {
				const sparks = this.LaunchEffectPrim(PP.PP_3DAURA_3, vec3(0, 0, 0), SparkGroups);
				this.state.currentPrimitive = sparks;
				sparks.state.renderFlag = 1 | 4;
				sparks.state.duration = this.state.duration;
				sparks.spread('effect\\whitelight.tga');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CARTTER, CartSparksEffect);
