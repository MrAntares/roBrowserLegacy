/**
 * Renderer/Effects/Rag/FreezeSphere.js
 *
 * The frozen spirit spheres circling a caster (EF_CHOOKGI_N), 1 id (CRagEffect's ThunderFreeze, its PP_DRIFTING_SPARKS
 * primitive moved by PrimDriftingSparks and drawn by RenderPillarSquares).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FreezeSphereDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: as many spheres as the effect's count (its deltaPos.x, up to 5), evenly spaced round the caster, 7 out
 * and 15 up, turning a degree every other tick and wobbling half a unit on three wandering angles. Each is two squares
 * of effect\\thunder_center.bmp facing the camera, a blue glow 1 across and a paler core half that, breathing with a
 * random beat and fading in over 200 ticks; round it four standing panels of effect\\freeze_a.bmp (blue, paler by
 * panel), one coming in every 20 ticks, each facing its own random way, growing 2% a tick from 3 (wavering 10% as it
 * turns a degree a tick) and, past 6, fading 3 a tick from 200, then starting again small, facing a new way.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: per sphere, its three wandering angles and their goals, its beat, and each panel's turn and facing;
 * each tick, the beat's step and the angles' new goals; a panel's new facing each time it starts again.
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

/** the client's SafeRandom: none drawn for a range of 0 */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

/** the panels' shades of blue, by panel */
const SHADES = [105, 35, 75, 5];

/** a sphere with its panels */
export class FreezeSphere extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.sphere = null;
		this.panel = null;
		this.process = 0;
		this.alpha = 0;
		/** three wandering angles, each with its goal */
		this.wander = [0, 0, 0, 0, 0, 0];
		this.round = 0;
		this.beat = 0;
		this.at = vec3(0, 0, 0);
		this.panels = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 12 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} index which sphere
	 * @param {number} total the effect's count (its deltaPos.x)
	 */
	place(index, total) {
		this.wander = this.wander.map(() => random(360));
		this.round = f((index * 360) / total);
		this.beat = random(360);
		this.sphere = rt.g_texMgr.Load('effect\\thunder_center.bmp', 0, 0, 1, 0);
		this.panel = rt.g_texMgr.Load('effect\\freeze_a.bmp', 0, 0, 1, 0);
		this.panels = [0, 1, 2, 3].map(panel => ({
			process: panel * -20,
			phase: toInt16(random(360)),
			height: 3,
			facing: toInt16(random(360)),
			alpha: 200,
			size: 0
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.process += 1;
		if (this.process <= 200) {
			this.alpha = toInt16(this.alpha + 1);
		}
		this.drift();
		if ((this.process & 1) === 0) {
			this.round = f(this.round + 1);
			if (this.round >= 360) {
				this.round = f(this.round - 360);
			}
		}
		const [x, z, y] = [0, 2, 4].map(axis => f(sine(toInt(this.wander[axis])) * f(0.5)));
		const round = toInt(this.round);
		this.at.x = f(f(sine(round) * 7) + x);
		this.at.z = f(f(cosine(round) * 7) + z);
		this.at.y = f(-15 + y);
		this.beat = f(this.beat + (random(5) + 5));
		if (this.beat >= 360) {
			this.beat = f(this.beat - 360);
		}
		this.panels.forEach((panel, index) => {
			panel.process += 1;
			if (panel.process <= 0) {
				return;
			}
			panel.phase = toInt16(panel.phase + 1);
			if (panel.phase >= 360) {
				panel.phase = toInt16(panel.phase - 360);
			}
			panel.height = f(panel.height * f(1.02));
			if (panel.height > 6) {
				panel.alpha = toInt16(panel.alpha - 3);
				if (panel.alpha <= 0) {
					panel.height = 3;
					panel.facing = toInt16(random(360));
					panel.alpha = 200;
				}
			}
			panel.size = Math.max(0, f(f(f(panel.height * sine(panel.phase)) * f(0.1)) + f(panel.height * f(0.9))));
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** the three wandering angles each move a degree a tick towards their goal, which moves on when reached */
	drift() {
		const wander = this.wander;
		for (let axis = 0; axis < 6; axis += 2) {
			if (wander[axis + 1] > wander[axis]) {
				wander[axis] = Math.min(359, f(wander[axis] + 1));
				if (wander[axis] > wander[axis + 1]) {
					wander[axis + 1] = randomOrNone(toInt(wander[axis]));
				}
			} else {
				wander[axis] = Math.max(0, f(wander[axis] - 1));
				if (wander[axis] <= wander[axis + 1]) {
					wander[axis + 1] = 359 - randomOrNone(toInt(wander[axis]));
				}
			}
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const breath = f(f(sine(toInt(this.beat)) * 1) * f(0.05));
		this.texture = this.sphere;
		this.square(f(breath + 1), [68, 42, 255], out);
		this.square(f(breath + f(0.5)), [155, 155, 255], out);
		this.texture = this.panel;
		const at = this.render.position;
		// a corner by the sphere, then where the effect is
		const near = point => vec3(f(point.x + this.at.x), f(point.y + this.at.y), f(point.z + this.at.z));
		const place = point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		this.panels.forEach((panel, index) => {
			if (panel.size <= 0) {
				return;
			}
			const half = f(panel.size * f(0.5));
			const facing = panel.facing;
			const opposite = facing + (facing < 180 ? 180 : -180);
			const one = near(vec3(f(cosine(facing) * half), half, f(sine(facing) * half)));
			const two = near(vec3(f(cosine(opposite) * half), half, f(sine(opposite) * half)));
			const three = vec3(two.x, f(two.y - panel.size), two.z);
			const four = vec3(one.x, f(one.y - panel.size), one.z);
			const shade = SHADES[index];
			teiRect(this, [one, two, three, four].map(place), panel.alpha, [shade, shade, 255], ADDED, out);
		});
	}

	/** a square of the sphere facing the camera, so big */
	square(reach, color, out) {
		const at = this.render.position;
		const corners = [0, 90, 180, 270].map(angle => {
			const point = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
			towardScreen(point, this.yaw, this.pitch);
			return vec3(
				f(f(this.at.x + point.x) + at.x),
				f(f(this.at.y + point.y) + at.y),
				f(f(this.at.z + point.z) + at.z)
			);
		});
		teiRect(this, corners, this.alpha, color, ADDED, out);
	}
}

/** the master: follows the caster, and puts its spheres round it on its first frame */
export class FreezeSphereEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		// it counts frames, not ticks (it is on the client's idle list), clearing the flags only on ticks
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		const total = this.state.deltaPos.x;
		const count = Math.min(5, toInt(total));
		if (this.state.stateCnt === 0 && count > 0) {
			for (let index = 0; index < count; index++) {
				const sphere = this.LaunchEffectPrim(PP.PP_DRIFTING_SPARKS, vec3(0, 0, 0), FreezeSphere);
				this.state.currentPrimitive = sphere;
				sphere.state.renderFlag = 1 | 4;
				sphere.state.duration = this.state.duration;
				sphere.place(index, total);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CHOOKGI_N, FreezeSphereEffect);
