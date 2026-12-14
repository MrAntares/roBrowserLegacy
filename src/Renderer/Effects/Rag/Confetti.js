/**
 * Renderer/Effects/Rag/Confetti.js
 *
 * The wedding's confetti (EF_COLORPAPER, with its sound, and EF_COLORPAPER2, without), 2 ids (CRagEffect's
 * WeddingBurst, its PP_COLORPAPER primitives drawn by RenderColorPaper).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ConfettiDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: fifty handfuls of four little squares of paper, each its own colour, falling from 110 to 160 above a spot near the
 * character (up to 50 each way) and tumbling, two degrees a tick. Each falls at its own speed, brightening 5 a tick
 * to 250 over its first 60; within 10 of the ground it dims 10 a tick, and once gone falls again from the top, three
 * times. They stay where they were thrown.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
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

/** a spot to fall from: up to 50 each way, 110 to 160 up */
function top(paper) {
	paper.at.x = random(101) - 50;
	paper.at.z = random(101) - 50;
	paper.at.y = -110 - random(50);
}

/** the papers */
export class Confetti extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.papers = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {string} texture */
	throw(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		for (let index = 0; index < 4; index++) {
			const size = f(f(random(31) * f(0.01)) + f(0.3));
			const turn = toInt16(random(360));
			const color = [random(360), random(360), random(360)].map(toUint8);
			const paper = { size, turn, tumble: toInt16(index * 45), alpha: 0, color, at: vec3(0, 0, 0), age: 0 };
			paper.at.x = random(101) - 50;
			paper.at.y = -110 - random(50);
			paper.at.z = random(101) - 50;
			paper.speed = f(f(random(26) * f(0.01)) + f(0.25));
			paper.falls = 0;
			this.papers.push(paper);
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
		for (const paper of this.papers) {
			paper.age += 1;
			paper.tumble = toInt16(paper.tumble + 2);
			if (paper.tumble >= 360) {
				paper.tumble = toInt16(paper.tumble - 360);
			}
			paper.at.y = f(paper.speed + paper.at.y);
			if (paper.at.y > -10) {
				paper.alpha = toInt16(paper.alpha - 10);
				if (paper.alpha < 0) {
					paper.alpha = 0;
					paper.falls = toInt16(paper.falls + 1);
					if (paper.falls < 3) {
						top(paper);
						paper.age = 0;
					}
				}
			}
			if (paper.age < 60) {
				paper.alpha = toInt16(paper.alpha + 5);
				if (paper.alpha > 250) {
					paper.alpha = 250;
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
		for (const paper of this.papers) {
			const [tumbleX, tumbleY] = [cosine(paper.tumble), sine(paper.tumble)];
			const corners = [0, 90, 180, 270].map(quarter => {
				let angle = paper.turn + quarter;
				if (angle >= 360) {
					angle -= 360;
				}
				// a square in its own plane, tipped over by its tumble
				const up = f(paper.size * sine(angle));
				const corner = vec3(f(paper.size * cosine(angle)), f(up * tumbleX), f(up * tumbleY));
				return vec3(
					f(f(corner.x + paper.at.x) + at.x),
					f(f(corner.y + paper.at.y) + at.y),
					f(f(corner.z + paper.at.z) + at.z)
				);
			});
			teiRect(this, corners, paper.alpha, paper.color, ADDED, out);
		}
	}
}

/** the master: it stays on the character, and throws the paper at its first tick */
export class ConfettiEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			// fifty handfuls, each with its sound (EF_COLORPAPER's)
			for (let handful = 0; handful < 50; handful++) {
				if (this.state.type === EF.EF_COLORPAPER) {
					const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
					rt.g_soundMgr.PlayWave(
						'effect\\wedding.wav',
						f(at.x - player.x),
						0,
						f(at.z - player.z),
						250,
						40,
						1.0,
						0
					);
				}
				const paper = this.LaunchEffectPrim(PP.PP_COLORPAPER, vec3(0, 0, 0), Confetti);
				this.state.currentPrimitive = paper;
				paper.state.renderFlag = 1 | 4;
				paper.state.duration = this.state.duration;
				paper.throw('effect\\white02.bmp');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const CONFETTI = [EF.EF_COLORPAPER, EF.EF_COLORPAPER2];

for (const id of CONFETTI) {
	registerRagEffect(id, ConfettiEffect);
}
