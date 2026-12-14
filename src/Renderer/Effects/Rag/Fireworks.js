/**
 * Renderer/Effects/Rag/Fireworks.js
 *
 * Fireworks over the player (EF_POKJUK), and their sound (EF_POKJUK_SOUND): 2 ids (CRagEffect's PokBurst, its PP_POKJUK
 * primitive drawn by RenderTrailSquares, and Fireworks, which draws nothing).
 *
 * Written for roBrowser to draw and sound what the official client does. tests/renderer/FireworksDiff.test.js checks
 * it against the reference port of its CRagEffect cases, triangle by triangle and tick by tick, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: four sparks, 15 to the left of the player, each set off after 300 to 349 ticks; one rises a quarter
 * a tick for 155 ticks, unseen, then bursts: it flies off along a heading and a slope of its own, at 0.4 to 0.8 a
 * tick and slowing by 2 in 100 each tick, sinking 0.02 a tick, from 250 bright fading by 1 or 2 a tick. A spark is
 * a square 2 across facing the camera, turning 5 degrees a tick, added, in its colour (blue, red, green, yellow or
 * pink), with a smaller fainter one where it was some ticks before (its place is kept every 3 ticks); for 21 ticks
 * from its 160th, 180th, 200th or 220th it twinkles, two of every 20 ticks white in effect\pok3.tga and one in
 * effect\pok2.tga, a quarter as bright. After 2000 ticks a spark starts again from where the player is.
 *
 * What is heard: effect\폭죽.wav on its 300th tick, where the player is; from its 2301st tick it goes back to its
 * 300th, so one that lasts long enough sounds every 2002 ticks for as long as it lasts.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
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

/** the sparks' colours, by their kind */
const COLORS = [
	[70, 70, 255],
	[255, 70, 70],
	[70, 255, 70],
	[255, 255, 90],
	[255, 70, 255]
];

/** the four sparks */
export class Sparks extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.sparks = [];
		this.turn = { yaw: 0, pitch: 0 };
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} from where they start */
	launch(from) {
		this.textures = ['pok1', 'pok3', 'pok2'].map(name => rt.g_texMgr.Load(`effect\\${name}.tga`, 0, 0, 1, 0));
		this.sparks = [0, 1, 2, 3].map(() => {
			const process = -300 - random(50);
			const spin = random(360);
			const kind = random(5);
			const twinkle = random(4) * 20;
			const speed = f(f(random(100) * f(0.004)) + f(0.4));
			const slope = random(360);
			const heading = random(360);
			return {
				process,
				spin,
				kind,
				twinkle,
				speed,
				slope,
				heading,
				burst: false,
				flash: 0,
				alpha: 0,
				at: vec3(from.x, from.y, from.z),
				/** where it was, kept every 3 ticks */
				trail: vec3(from.x, from.y, from.z)
			};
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
		for (const spark of this.sparks) {
			if (++spark.process <= 0) {
				continue;
			}
			const process = spark.process;
			if (process % 3 === 0) {
				spark.trail = vec3(spark.at.x, spark.at.y, spark.at.z);
			}
			spark.flash = 0;
			if (process >= 160 + spark.twinkle && process <= 180 + spark.twinkle) {
				const beat = process % 20;
				spark.flash = beat === 15 || beat === 19 ? 1 : beat === 17 ? 2 : 0;
			}
			spark.spin += 5;
			if (spark.spin >= 360) {
				spark.spin -= 360;
			}
			if (!spark.burst) {
				spark.at.y = f(spark.at.y - 0.25);
				if (process > 154) {
					spark.burst = true;
					spark.alpha = 250;
				}
			} else {
				spark.at.y = f(spark.at.y + f(sine(spark.slope) * spark.speed));
				const across = f(cosine(spark.slope) * spark.speed);
				spark.at.y = f(spark.at.y + f(0.02));
				spark.at.x = f(spark.at.x + f(cosine(spark.heading) * across));
				spark.at.z = f(spark.at.z + f(sine(spark.heading) * across));
				spark.speed = f(spark.speed * f(0.98));
				spark.alpha -= 1;
				if (random(2) === 0) {
					spark.alpha -= 1;
				}
				spark.alpha = Math.max(spark.alpha, 0);
			}
			if (process > 2000) {
				spark.process = 0;
				spark.burst = false;
				spark.heading = random(360);
				spark.at = vec3(f(at.x - 15), at.y, at.z);
				spark.speed = f(f(0.4) + f(random(100) * f(0.004)));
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
		const { yaw, pitch } = this.turn;
		for (const spark of this.sparks) {
			if (spark.alpha <= 0) {
				continue;
			}
			// the spark, 2 across, then where it was, 1.5 across and half as bright
			[
				[spark.at, 2, 1],
				[spark.trail, f(1.5), 2]
			].forEach(([place, size, fainter]) => {
				const corners = [0, 90, 180, 270].map(turn => {
					const angle = (spark.spin + turn) % 360;
					const corner = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
					towardScreen(corner, yaw, pitch);
					return vec3(f(place.x + corner.x), f(place.y + corner.y), f(place.z + corner.z));
				});
				const alpha = toInt(spark.alpha / fainter);
				this.texture = this.textures[spark.flash];
				if (spark.flash === 0) {
					teiRect(this, corners, alpha, COLORS[spark.kind], ADDED, out);
				} else {
					teiRect(this, corners, toInt(alpha / 4), [255, 255, 255], ADDED, out);
				}
			});
		}
	}
}

/** the master of the fireworks: over the player; at its first tick, the sparks */
export class PokBurstEffect extends Effect {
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
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		at.x = player.x;
		at.y = player.y;
		at.z = player.z;
		if (this.state.stateCnt === 0) {
			const sparks = this.LaunchEffectPrim(PP.PP_POKJUK, vec3(0, 0, 0), Sparks);
			this.state.currentPrimitive = sparks;
			sparks.state.renderFlag = 1 | 4;
			sparks.state.duration = this.state.duration;
			at.x = f(at.x - 15);
			sparks.launch(at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_POKJUK, PokBurstEffect);

/** 폭죽.wav */
const SOUND = 'effect\\\xc6\xf8\xc1\xd7.wav';
/** the tick it sounds on, and the last before it goes back to the one before that */
const BANG = 300;
const LAST = 2300;

export class FireworksEffect extends Effect {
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
		if (this.state.stateCnt === BANG) {
			rt.g_soundMgr.PlayWave(SOUND, 0, 0, 0, 250, 40, 1.0, 0);
		}
		if (this.state.stateCnt > LAST) {
			this.state.stateCnt = BANG - 1;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_POKJUK_SOUND, FireworksEffect);
