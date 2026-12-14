/**
 * Renderer/Effects/Rag/FrostMotes.js
 *
 * Motes rising round a character: the level 99 auras' frost and lights (EF_LEVEL99_3, EF_LEVEL99_4, EF_GREEN99_3) and
 * the map's ghost (EF_MAP_GHOST), 4 ids (CRagEffect's FreezingCircle, its PP_3DAURA_2 primitive moved by
 * PrimFloatingMotes and drawn by RenderGroundFog).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FrostMotesDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, idle frames included,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn:
 * - EF_LEVEL99_3: four sets of four motes of effect\\freezing_circle.bmp facing the camera, 1.6 across, white and
 *   added (each drawn twice), starting up to 100 under the character and rising 0.15 a tick, wandering (eight angles
 *   drifting toward random goals); at 250 alpha, fading from 20 up to gone at 30 up, where they start again from
 *   below. Like the other level 99 auras it goes on when the game does not tick, and starts again for good on its
 *   99999998th tick.
 * - EF_LEVEL99_4 and EF_GREEN99_3: the same of effect\\whitelight.tga, the first 4.8 across and blue (80, 80, 255).
 * - EF_MAP_GHOST: one effect\\ghost.bmp mote, 6.4 across, grey, starting up to 8 to either side and rising 0.6 a tick;
 *   fading from 40 up and starting again from below past 50 up. (It has three more motes, never drawn.)
 * A mote under the ground is not drawn.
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
 * each id: its texture, motes' half size, rise a tick, how many sets, whether the motes start to either side, where
 * a mote starts again (the first; the others), where it fades (and to nothing 10 higher), its colour, how many motes
 * are drawn and how many times, and whether it ticks when the game does not
 */
/** the level 99 auras' motes, of a picture, so big and of a colour */
function aura(texture, size, color) {
	return {
		texture,
		size,
		rise: f(0.15),
		sets: 4,
		aside: false,
		again: [-30, -30],
		fades: -20,
		color,
		drawn: 4,
		times: 2,
		idle: true
	};
}

export const FROST_MOTES = new Map([
	[EF.EF_LEVEL99_3, aura('effect\\freezing_circle.bmp', f(0.8), [255, 255, 255])],
	[EF.EF_LEVEL99_4, aura('effect\\whitelight.tga', f(2.4), [80, 80, 255])],
	[EF.EF_GREEN99_3, aura('effect\\whitelight.tga', f(0.8), [255, 255, 255])],
	[
		EF.EF_MAP_GHOST,
		{
			texture: 'effect\\ghost.bmp',
			size: f(3.2),
			rise: f(0.6),
			sets: 1,
			aside: true,
			again: [-50, -30],
			fades: -40,
			color: [155, 155, 155],
			drawn: 1,
			times: 1,
			idle: false
		}
	]
]);

/** which way each mote wanders across and along (true: back) */
const WAYS = [
	[false, false],
	[true, true],
	[false, true],
	[true, false]
];

/** sets of four motes */
export class Motes extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.sets = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 64 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of FROST_MOTES */
	scatter(kind) {
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		const aside = () => (kind.aside ? random(15) - 8 : 0);
		for (let set = 0; set < 4; set++) {
			const motes = [];
			const angles = [];
			for (let mote = 0; mote < 4; mote++) {
				const x = aside();
				const z = aside();
				motes.push(vec3(x, random(100), z));
				for (let angle = 0; angle < 4; angle++) {
					angles.push(random(360));
				}
			}
			this.sets.push({ alive: set < kind.sets, motes, angles });
		}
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
		const kind = this.kind;
		for (const set of this.sets) {
			if (!set.alive) {
				continue;
			}
			for (let pair = 0; pair < 16; pair += 2) {
				drift(set.angles, pair);
			}
			set.motes.forEach((mote, index) => {
				let height = mote.y;
				if (height < 0) {
					const [backX, backZ] = WAYS[index];
					const across = f(sine(toInt(set.angles[index * 4])) * f(0.15));
					const along = f(sine(toInt(set.angles[index * 4 + 2])) * f(0.15));
					mote.x = backX ? f(mote.x - across) : f(across + mote.x);
					mote.z = backZ ? f(mote.z - along) : f(along + mote.z);
					if (height < kind.again[index === 0 ? 0 : 1]) {
						mote.x = kind.aside ? f(random(15) - 8) : 0;
						mote.z = kind.aside ? f(random(15) - 8) : 0;
						height = random(100);
					}
				}
				mote.y = f(height - kind.rise);
			});
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const kind = this.kind;
		const at = this.render.position;
		const corners = [45, 135, 225, 315].map(angle => {
			const point = vec3(f(kind.size * cosine(angle)), 0, f(kind.size * sine(angle)));
			towardScreen(point, this.yaw, this.pitch);
			return point;
		});
		for (const set of this.sets) {
			if (!set.alive) {
				continue;
			}
			for (const mote of set.motes.slice(0, kind.drawn)) {
				const placed = corners.map(corner =>
					vec3(f(mote.x + corner.x), f(mote.y + corner.y), f(mote.z + corner.z))
				);
				const top = placed[0].y;
				if (top > 0) {
					continue;
				}
				let alpha = 250;
				if (top < kind.fades) {
					alpha = Math.max(0, toInt(f(f(f(top - kind.fades) * 25) + 250)));
				}
				const world = placed.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)));
				for (let time = 0; time < kind.times; time++) {
					teiRect(this, world, toInt16(alpha), kind.color, ADDED, out);
				}
			}
		}
	}
}

/** the master: it follows its character; the motes at its first tick */
export class FrostMotesEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const kind = FROST_MOTES.get(this.state.type);
		// the level 99 aura goes on ticking when the game does not
		if (rt.g_updateTick === 0 && !kind.idle) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		// (the client's: a clock this far on goes round again, for good)
		if (this.state.stateCnt === 99999998) {
			this.state.stateCnt = 0;
			this.state.duration = 99999999;
		}
		if (this.state.stateCnt === 0) {
			const motes = this.LaunchEffectPrim(PP.PP_3DAURA_2, vec3(0, 0, 0), Motes);
			this.state.currentPrimitive = motes;
			motes.state.renderFlag = 1 | 4;
			motes.state.duration = this.state.duration;
			motes.scatter(kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of FROST_MOTES.keys()) {
	registerRagEffect(id, FrostMotesEffect);
}
