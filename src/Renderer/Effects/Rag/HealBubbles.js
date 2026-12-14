/**
 * Renderer/Effects/Rag/HealBubbles.js
 *
 * The sweep of bubbles round a character, flashing it (EF_HEAL_N, white bubbles, the character blue; EF_HEAL_N2,
 * green, the character green), and Sonic Wave's sweeps (EF_NEW_SONICWAVE), 3 ids (CRagEffect's BubbleFanSweep and
 * TexturedFanSweep, their PP_DRIFTING_RINGS primitives moved by PrimDriftingRings and drawn by RenderTrailingArc).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HealBubblesDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with the colours it
 * gives the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: four bands of animated bubbles (13 pictures, one a tick), each an arc of 315 degrees round where the
 * character was, from behind where it faces (195 degrees round), starting 8 ticks apart, 3 out (each next a tenth
 * nearer), leaning out at 70 degrees (each next 5 less). A band rises to 30 (lower at its ends) over 15 ticks as it
 * brightens 25 a tick (to 250, or 125 with the lighter effects option) for 9, then fades 10 a tick; each time it is
 * gone it comes again, leaning out 20 degrees more and 0.4 nearer, until it would lean 40 or less. The bands drift
 * along the first's heading, their tops further than their feet. EF_HEAL_N's are white, blended; EF_HEAL_N2's green,
 * added (CastRings' tints 0 and 7). From tick 4 to 52 the character is lit, every other tick tinted.
 *
 * Sonic Wave's are the same bands, white and blended, of one still picture: two sweeps at its ticks 0, 20 and 40, round
 * where the character is then, of effect\new_sonicwave\new_sonicwave\son_wave_01.tga (20 high, 9 out) and
 * son_wave_00.tga (30 high, 6 out).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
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

/** how much of its height each of a band's 21 edges has: less toward its ends */
const SHAPE = Array.from({ length: 21 }, (_, point) => {
	const fromEnd = Math.min(point, 20 - point);
	return fromEnd < 6 ? f(f(0.4) + f(f(0.1) * fromEnd)) : 1;
});
const SPAN = 315;

/** the heal's bubbles: 13 pictures, one a tick */
const BUBBLES = Array.from(
	{ length: 13 },
	(_, index) => `effect\\W_bubble${String(index * 2 + 2).padStart(2, '0')}.tga`
);

/** the four bands */
export class Bubbles extends CastRings {
	/**
	 * @param {number} tint CastRings' tint: 0 (white, blended) or 7 (green)
	 * @param {number} facing the heading the bands start behind
	 * @param {object} [look] its pictures (one a tick, in turn), how high it rises and how far out it starts
	 */
	sweep(tint, facing, { pictures = BUBBLES, height = 30, distance = 3 } = {}) {
		this.tint = tint;
		this.textures = pictures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.height = height;
		const turn = facing + 195 >= 360 ? facing + 195 - 360 : facing + 195;
		this.drift = vec3(0, 0, 0);
		this.arcs = [0, 1, 2, 3].map(index => ({
			life: true,
			process: index * -8,
			turn,
			alpha: 0,
			distance: f(distance - f(index * f(0.1))),
			lean: toInt16((14 - index) * 5),
			heights: new Array(21).fill(0),
			drift: index === 0 ? this.drift : vec3(0, 0, 0)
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
		const brightest = rt.g_serviceOptions.Get(229) ? 125 : 250;
		for (const arc of this.arcs) {
			if (!arc.life || ++arc.process <= 0) {
				continue;
			}
			const way = arc.turn + 345 >= 360 ? arc.turn + 345 - 360 : arc.turn + 345;
			arc.drift.x = f(arc.drift.x + cosine(way));
			arc.drift.z = f(arc.drift.z + sine(way));
			if (arc.process < 10) {
				arc.alpha = Math.min(brightest, toInt16(arc.alpha + 25));
			} else {
				arc.alpha = toInt16(arc.alpha - 10);
				if (arc.alpha < 0) {
					arc.lean = toInt16(arc.lean - 20);
					arc.alpha = 0;
					arc.process = 0;
					arc.distance = f(arc.distance - f(0.4));
					if (arc.lean <= 40) {
						arc.lean = 40;
						arc.life = false;
					}
				}
			}
			for (let point = 0; point < 21; point++) {
				let height = f(SHAPE[point] * this.height);
				if (arc.process <= 15) {
					height = f(height * sine(6 * arc.process));
				}
				arc.heights[point] = Math.max(0, height);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0, bottom: rt.g_projectionDepthNumerator };
		const paint = this.paint(this.tint);
		const drift = this.drift;
		for (const arc of this.arcs) {
			if (!arc.life || arc.process <= 0) {
				continue;
			}
			const texture = this.textures[arc.process % this.textures.length];
			const step = toInt(SPAN / 20);
			let order = 0;
			let previous = null;
			for (let offset = 0; offset <= SPAN; offset += step) {
				const angle = (offset + arc.turn) % 360;
				const baseZ = f(arc.distance * sine(angle));
				const baseX = f(arc.distance * cosine(angle));
				const rise = arc.heights[order];
				const out_ = f(rise * cosine(arc.lean));
				const foot = vec3(f(baseX - f(drift.x * f(0.75))), 0, f(baseZ - f(drift.z * f(0.75))));
				const head = vec3(
					f(f(f(out_ * cosine(angle)) + baseX) - drift.x),
					-f(rise * sine(arc.lean)),
					f(f(f(out_ * sine(angle)) + baseZ) - drift.z)
				);
				if (order > 0) {
					this.panel(order - 1, arc.alpha, previous, { foot, head }, paint, texture, out);
				}
				order = Math.min(order + 1, 20);
				previous = { foot, head };
			}
		}
	}
}

/** each id: its tint, and the character's */
const SWEEPS = new Map([
	[EF.EF_HEAL_N, { tint: 0, color: [5, 5, 255] }],
	[EF.EF_HEAL_N2, { tint: 7, color: [55, 255, 55] }]
]);

/** the master: lights the character, and sweeps the bubbles round where it is at its first tick */
export class HealBubblesEffect extends Effect {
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
		const sweep = SWEEPS.get(this.state.type);
		const count = this.state.stateCnt;
		if (count >= 4 && count <= 52) {
			if (count % 2 === 0) {
				actor.render.flags = (actor.render.flags | 8 | 1) >>> 0;
				actor.SetColor(-1, ...sweep.color);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
		if (count === 0) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const bubbles = this.LaunchEffectPrim(PP.PP_DRIFTING_RINGS, vec3(0, 0, 0), Bubbles);
			this.state.currentPrimitive = bubbles;
			bubbles.state.renderFlag = 1 | 4;
			bubbles.state.duration = this.state.duration;
			const toward = this.state.deltaPos;
			bubbles.sweep(sweep.tint, heading(f(toward.x - at.x), f(toward.z - at.z)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const HEAL_BUBBLES = [...SWEEPS.keys()];

for (const id of HEAL_BUBBLES) {
	registerRagEffect(id, HealBubblesEffect);
}

/** Sonic Wave's two sweeps: [picture, how high, how far out] */
const SONIC_WAVES = [
	['effect\\new_sonicwave\\new_sonicwave\\son_wave_01.tga', 20, 9],
	['effect\\new_sonicwave\\new_sonicwave\\son_wave_00.tga', 30, 6]
];

/** Sonic Wave's master: two sweeps round where the character is, at its ticks 0, 20 and 40 */
export class SonicWaveEffect extends Effect {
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
		const count = this.state.stateCnt;
		if (count === 0 || count === 20 || count === 40) {
			const at = this.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const toward = this.state.deltaPos;
			const facing = heading(f(toward.x - at.x), f(toward.z - at.z));
			for (const [picture, height, distance] of SONIC_WAVES) {
				const sweep = this.LaunchEffectPrim(PP.PP_DRIFTING_RINGS, vec3(0, 0, 0), Bubbles);
				this.state.currentPrimitive = sweep;
				sweep.state.renderFlag = 1 | 4;
				sweep.state.duration = this.state.duration;
				sweep.sweep(0, facing, { pictures: [picture], height, distance });
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_NEW_SONICWAVE, SonicWaveEffect);
