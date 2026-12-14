/**
 * Renderer/Effects/Rag/NoteFlurry.js
 *
 * Notes that wander off a character in pairs (EF_CHEMICAL_ALLRANGE, with red glows; EF_NEW_REVERBERATION_NOTE, the
 * new Reverberation's, one note each), 2 ids (CRagEffect's TexturedSpinShards, its PP_WANDERING_FLAMES2 primitives
 * moved by PrimWanderingFlames2 and drawn by RenderTwinGlowSquares). MelodyBeam.js' notes, forked off toward their
 * effect's target (TexturedForkBolt's PP_WANDERING_FLAMES, moved by PrimWanderingFlames), are NoteFlurry's too.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/NoteFlurryDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at ticks 0, 10 and 20, four sets (the new Reverberation: two) of four notes 5 above the character's
 * feet. Each note flies off at 0.4 to 0.42 a tick along a heading that turns 2 degrees a tick toward a new random one,
 * and up or down by a pitch that eases 1 degree a tick toward one near level, both picked anew whenever reached; with
 * it a twin flies on its own heading. They face the camera, 3 to 5 across (the new Reverberation's 1 to 5), brighten
 * 25 a tick to 255 over their first 50 ticks, and fade 3 a tick from tick 60 until gone. Allrange's are white, blended
 * at a third, over red, added; the new Reverberation's, only the first of each twin, added, its corners the other
 * way round. All are drawn over everything.
 *
 * A forked note (fork) is one note and its twin, 0.8 to 1 a tick and 3 to 5 across, heading up to 45 degrees off the
 * way to the effect's target (and on to new headings so near it); it brightens over its first 10 ticks and fades from
 * its 21st. Blue (50, 50, 255) over white, red as Allrange's, or white alone with its corners the other way round.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';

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

/** an angle back into 0 to 360 */
function wrap(angle) {
	let result = angle < 0 ? f(angle + 360) : angle;
	result = result >= 360 ? f(result - 360) : result;
	return result;
}

/**
 * turns an angle by a step toward its goal, the short way round; once there, a new goal
 * @param {object} turn { angle, goal }
 * @param {number} step
 * @param {Function} next the new goal
 */
function steer(turn, step, next) {
	const difference = f(turn.angle - turn.goal);
	if (difference < 180 && difference >= 0) {
		turn.angle = f(turn.angle - step);
		if (turn.angle <= turn.goal) {
			turn.goal = next();
		}
	} else if (difference < -180) {
		turn.angle = f(turn.angle - step);
		if (turn.angle <= f(turn.goal - 360)) {
			turn.goal = next();
		}
	} else {
		turn.angle = f(turn.angle + step);
		if (turn.angle >= turn.goal) {
			turn.goal = next();
		}
	}
}

/** a new pitch to ease toward: near level */
const level = () => random(11) + 175;

const WHITE = [255, 255, 255];
const RED = [255, 50, 50];
const BLUE = [50, 50, 255];
/** the kinds (the client's): blue (a forked note's), Allrange's (red), white and the new Reverberation's */
export const BLUE_NOTE = 0;
const ALLRANGE = 1;
export const WHITE_NOTE = 2;
const NEW_REVERBERATION = 3;

/** four notes and their twins */
export class NoteFlurry extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = ALLRANGE;
		/** a forked note's: it heads near its target, and comes and goes sooner */
		this.forked = false;
		this.notes = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 32 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} kind
	 * @param {object} at where the effect is
	 * @param {object} toward where it points to (its deltaPos)
	 */
	scatter(texture, kind, at, toward) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.kind = kind;
		const start = vec3(f(at.x - at.x), f(f(at.y - 5) - at.y), f(at.z - at.z));
		for (let index = 0; index < 4; index++) {
			const speed = f(f(random(21) * f(0.001)) + f(0.4));
			const size = kind === NEW_REVERBERATION ? f(f(random(41) * f(0.1)) + 1) : f(f(random(21) * f(0.1)) + 3);
			const rise = heading(f(toward.x - at.x), f(toward.z - at.z));
			// a heading (turning toward its goal) and pitch, for the note and its twin
			const note = { from: rise, goal: wrap(rise + (rt.rand() % 360)) };
			note.angle = wrap((rt.rand() % 360) + rise);
			const twin = { from: rise, goal: wrap(rise + (rt.rand() % 360)) };
			twin.angle = wrap(rise + (rt.rand() % 360));
			this.notes.push({
				speed,
				size,
				alpha: 0,
				age: 0,
				life: true,
				one: { heading: note, pitch: { angle: 180, goal: 180 }, at: vec3(start.x, start.y, start.z) },
				two: { heading: twin, pitch: { angle: 180, goal: 180 }, at: vec3(start.x, start.y, start.z) }
			});
		}
	}

	/**
	 * one note (and its twin) toward the effect's target (TexturedForkBolt)
	 * @param {string} texture
	 * @param {number} kind
	 * @param {object} at where the effect is
	 * @param {object} toward where it points to (its deltaPos)
	 */
	fork(texture, kind, at, toward) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.kind = kind;
		this.forked = true;
		const start = vec3(f(at.x - at.x), f(f(at.y - 5) - at.y), f(at.z - at.z));
		const speed = f(f(random(21) * f(0.01)) + f(0.8));
		const size = f(f(random(21) * f(0.1)) + 3);
		const rise = heading(f(toward.x - at.x), f(toward.z - at.z));
		const near = () => wrap(rise - 45 + (rt.rand() % 91));
		const note = { from: rise, goal: near() };
		note.angle = near();
		const twin = { from: rise, goal: near() };
		twin.angle = near();
		this.notes.push({
			speed,
			size,
			alpha: 0,
			age: 0,
			life: true,
			one: { heading: note, pitch: { angle: 180, goal: 180 }, at: vec3(start.x, start.y, start.z) },
			two: { heading: twin, pitch: { angle: 180, goal: 180 }, at: vec3(start.x, start.y, start.z) }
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
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const note of this.notes) {
			if (!note.life) {
				continue;
			}
			note.age += 1;
			for (const flier of [note.one, note.two]) {
				const from = flier.heading.from;
				steer(flier.heading, 2, () =>
					this.forked ? f(f(from - 45) + (rt.rand() % 91)) : f((rt.rand() % 360) + from)
				);
				steer(flier.pitch, 1, level);
			}
			for (const flier of [note.one, note.two]) {
				flier.heading.goal = wrap(flier.heading.goal);
				flier.heading.angle = wrap(flier.heading.angle);
				flier.pitch.goal = wrap(flier.pitch.goal);
				flier.pitch.angle = wrap(flier.pitch.angle);
			}
			const [brightening, fading] = this.forked ? [10, 20] : [50, 60];
			if (note.age < brightening) {
				note.alpha = Math.min(255, f(note.alpha + 25));
			} else if (note.age > fading) {
				note.alpha = f(note.alpha - 3);
				if (note.alpha < 0) {
					note.life = false;
					note.alpha = 0;
				}
			}
			const { one, two, speed } = note;
			one.at.x = f(one.at.x + f(speed * cosine(toInt(one.heading.angle))));
			one.at.z = f(one.at.z + f(speed * sine(toInt(one.heading.angle))));
			one.at.y = f(one.at.y - f(speed * sine(toInt(one.pitch.angle))));
			two.at.x = f(two.at.x + f(speed * cosine(toInt(two.heading.angle))));
			two.at.z = f(two.at.z + f(speed * sine(toInt(two.heading.angle))));
			two.at.y = f(two.at.y + f(speed * sine(toInt(two.pitch.angle))));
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
		for (const note of this.notes) {
			if (!note.life) {
				continue;
			}
			const square = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(note.size * cosine(angle)), 0, f(note.size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
			const alpha = toInt(note.alpha);
			const fliers = this.kind === NEW_REVERBERATION ? [note.one] : [note.one, note.two];
			for (const flier of fliers) {
				const [first, second, third, fourth] = square.map(point =>
					vec3(
						f(f(flier.at.x + point.x) + origin.x),
						f(f(flier.at.y + point.y) + origin.y),
						f(f(flier.at.z + point.z) + origin.z)
					)
				);
				if (this.kind === NEW_REVERBERATION || this.kind === WHITE_NOTE) {
					teiRect(this, [second, first, fourth, third], alpha, WHITE, ADDED, out, true);
				} else {
					teiRect(this, [first, second, third, fourth], toInt(alpha / 3), WHITE, BLENDED, out, true);
					teiRect(
						this,
						[first, second, third, fourth],
						alpha,
						this.kind === ALLRANGE ? RED : BLUE,
						ADDED,
						out,
						true
					);
				}
			}
		}
	}
}

const MELODIES = ['effect\\melody_a.bmp', 'effect\\melody_b.bmp', 'effect\\melody_a.bmp', 'effect\\melody_b.bmp'];
const NOTES = ['effect\\new_reverberation\\rev_note_01.tga', 'effect\\new_reverberation\\rev_note_02.tga'];
const NOTES_MINE = [
	'effect\\mineffect\\new_reverberation\\rev_note_01.tga',
	'effect\\mineffect\\new_reverberation\\rev_note_02.tga'
];

/** the master: it stays on the character, and lets go its notes at ticks 0, 10 and 20 */
export class NoteFlurryEffect extends Effect {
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
		const count = this.state.stateCnt;
		if (count < 30 && count % 10 === 0) {
			const allrange = this.state.type === EF.EF_CHEMICAL_ALLRANGE;
			const textures = allrange ? MELODIES : rt.g_serviceOptions.Get(229) ? NOTES_MINE : NOTES;
			for (const texture of textures) {
				const notes = this.LaunchEffectPrim(PP.PP_WANDERING_FLAMES2, vec3(0, 0, 0), NoteFlurry);
				notes.state.renderFlag = 5;
				notes.state.duration = this.state.duration;
				notes.scatter(texture, allrange ? ALLRANGE : NEW_REVERBERATION, at, this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const NOTE_FLURRIES = [EF.EF_CHEMICAL_ALLRANGE, EF.EF_NEW_REVERBERATION_NOTE];

for (const id of NOTE_FLURRIES) {
	registerRagEffect(id, NoteFlurryEffect);
}
