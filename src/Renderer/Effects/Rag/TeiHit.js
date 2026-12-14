/**
 * Renderer/Effects/Rag/TeiHit.js
 *
 * Sparks flying off a hit (EF_TEIHIT2; EF_BACKSTAP, more of them, with its sound), 2 ids (CRagEffect's TEIHIT2, its
 * PP_TEIHIT2 primitives moved by PrimTeiHit2 and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TeiHitDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: sets of four sparks (5 sets; Backstab's 20) at where the effect points to (its deltaPos), 8 up;
 * each waits 31 to 40 ticks, then flies off away from the character (within 30 degrees), 0.75 to 1.25 a tick, rising
 * or sinking up to a unit a tick, turning 5 degrees a tick in its own plane. A spark is a quad facing the camera, 0.1
 * to 0.85 across, turning, pale blue, added (dimmed to 100 at most on the Einbroch field); it brightens 15 a tick
 * for 9 ticks, then fades 3 a tick until gone.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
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

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees (180 when there is none) */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalY >= 0 ? angle : 360 - angle;
		}
	}
	return 180;
}

/** the sparks' colour */
const COLOR = [130, 130, 250];

/** four sparks */
export class Sparks extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.sparks = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} from where the hit is (the effect's deltaPos) */
	strike(from) {
		this.texture = rt.g_texMgr.Load('effect\\thunder_center.bmp', 0, 0, 1, 0);
		this.from = vec3(from.x, from.y, from.z);
		for (let index = 0; index < 4; index++) {
			const process = random(10) - 40;
			const size = f(f(random(16) * f(0.05)) + f(0.1));
			const speed = f(f(random(50) * f(0.01)) + f(0.75));
			const rise = f(f(random(200) * f(0.01)) - 1);
			const at = vec3(from.x, f(from.y - 8), from.z);
			this.sparks.push({ process, size, speed, rise, at, way: 0, turn: 0, alpha: 0, life: true });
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
		const here = master.render.position;
		this.render.position.x = here.x;
		this.render.position.y = here.y;
		this.render.position.z = here.z;
		for (const spark of this.sparks) {
			if (!spark.life || ++spark.process <= 0) {
				continue;
			}
			spark.turn = spark.turn - 5 < 0 ? spark.turn - 5 + 360 : spark.turn - 5;
			if (spark.process === 1) {
				// away from the character, within 30 degrees
				let way = heading(f(this.from.x - here.x), f(this.from.z - here.z)) + (random(60) - 30);
				way = way >= 360 ? way - 360 : way < 0 ? way + 360 : way;
				spark.way = way;
			} else if (spark.process <= 10) {
				spark.alpha = toInt16(spark.alpha + 15);
			} else {
				spark.alpha = toInt16(spark.alpha - 3);
				if (spark.alpha < 0) {
					spark.alpha = 0;
					spark.life = false;
				}
			}
			spark.at.y = f(spark.at.y + spark.rise);
			spark.at.x = f(spark.at.x + f(spark.speed * cosine(spark.way)));
			spark.at.z = f(spark.at.z + f(spark.speed * sine(spark.way)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const dimmed = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const spark of this.sparks) {
			if (!spark.life || spark.alpha <= 0) {
				continue;
			}
			// on the Einbroch field they are dimmer, for good
			if (dimmed && spark.alpha > 100) {
				spark.alpha = 100;
			}
			const radius = f(f(f(spark.size * sine(0)) * f(0.05)) + spark.size);
			let angle = spark.turn;
			const [one, two, three, four] = [0, 1, 2, 3].map(index => {
				if (index > 0) {
					angle = angle + 90 < 360 ? angle + 90 : angle - 270;
				}
				const point = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(spark.at.x + point.x), f(spark.at.y + point.y), f(spark.at.z + point.z));
			});
			teiRect(this, [two, one, four, three], spark.alpha, COLOR, ADDED, out);
		}
	}
}

const BACKSTAB = 'effect\\rog_back stap.wav';

/** the master: it stays on the character, and strikes its sparks at its first tick */
export class TeiHitEffect extends Effect {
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
		const backstab = this.state.type === EF.EF_BACKSTAP;
		if (backstab && this.state.stateCnt === 20) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(BACKSTAB, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (this.state.stateCnt === 0) {
			for (let set = 0; set < (backstab ? 20 : 5); set++) {
				const sparks = this.LaunchEffectPrim(PP.PP_TEIHIT2, vec3(0, 0, 0), Sparks);
				this.state.currentPrimitive = sparks;
				sparks.state.renderFlag = 1 | 4;
				sparks.state.duration = this.state.duration;
				sparks.strike(this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const TEI_HITS = [EF.EF_TEIHIT2, EF.EF_BACKSTAP];

for (const id of TEI_HITS) {
	registerRagEffect(id, TeiHitEffect);
}
