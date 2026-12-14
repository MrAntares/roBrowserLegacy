/**
 * Renderer/Effects/Rag/HalfSphere.js
 *
 * A pale dome over a character (EF_HALFSPHERE), and with a burst of light (EF_ATTACKENERGY), 2 ids (CRagEffect's
 * TexturedPulse, its PP_HALFSPHERE primitive drawn by RenderHalfSphere, and TexturedBurst, its PP_ATTACKENERGY
 * primitive drawn by RenderCone, CastRing's panels).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HalfSphereDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: half a ball of effect\white02.bmp, 8 across and standing 8 above the character's feet, its open
 * side down, half a turn of its round starting behind the character and 5 out a quarter turn on from there;
 * nearly white (250, 250, 255), blended, brightening 5 a tick to 120 over its first 24 ticks. It and its effect go
 * on when the game does not tick (following the character), its effect's clock too.
 *
 * EF_ATTACKENERGY's burst (effect
ing_blue.tga, white, added): four rings standing upright along the way the
 * character faces (from behind it), 8 across about the dome's middle, a quarter of a half turn apart round
 * themselves, the first two turning a degree a tick, each the narrow end of a band out to a ring 24 across that is
 * 100 across from the dome on the other side; brightening 5 a tick to 40.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { BLENDED, teiRect } from './TeiRect.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the dome's radius, and how high its middle stands */
const RADIUS = 8;
const HEIGHT = 8;

/** how far round its round (half a turn), and its steps round and down */
const ROUND = 180;
const STEP = 18;

const COLOR = [250, 250, 255];

/** the dome */
export class Dome extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.turn = 0;
		this.alpha = 0;
		this.offset = { x: 0, z: 0 };
		this.triangles = Array.from({ length: 2 * (ROUND / STEP) * (ROUND / STEP) }, () =>
			makeStruct('RenderTriangle')
		);
	}

	/** @param {string} texture */
	cover(texture) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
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
		this.process += 1;
		// its round starts behind the character, and it stands a quarter turn on from there
		this.turn = toInt16(f(master.state.parent.render.angle + 180));
		if (this.turn >= 360) {
			this.turn = toInt16(this.turn - 360);
		}
		const side = this.turn + (this.turn < 270 ? 90 : -270);
		this.offset = { x: f(cosine(side) * 5), z: f(sine(side) * 5) };
		if (this.process <= 50 && this.alpha < 120) {
			this.alpha = toInt16(this.alpha + 5);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a point of the dome, so far down from its top and round its round */
	point(down, round) {
		const across = f(sine(down) * RADIUS);
		const at = this.render.position;
		return vec3(
			f(f(f(cosine(round) * across) + this.offset.x) + at.x),
			f(f(f(cosine(down) * RADIUS) - HEIGHT) + at.y),
			f(f(f(sine(round) * across) + this.offset.z) + at.z)
		);
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (let down = 0; down < ROUND; down += STEP) {
			let last = null;
			for (let count = 0; count <= ROUND; count += STEP) {
				const round = count + this.turn >= 360 ? count + this.turn - 360 : count + this.turn;
				const current = { upper: this.point(down, round), lower: this.point(down + STEP, round) };
				if (last) {
					teiRect(
						this,
						[last.upper, current.upper, current.lower, last.lower],
						this.alpha,
						COLOR,
						BLENDED,
						out
					);
				}
				last = current;
			}
		}
	}
}

/** where the dome stands from the character, and the way round it starts, given the character's angle */
function place(angle) {
	let turn = toInt16(f(angle + 180));
	if (turn >= 360) {
		turn = toInt16(turn - 360);
	}
	const side = turn + (turn < 270 ? 90 : -270);
	return { turn, offset: { x: f(cosine(side) * 5), z: f(sine(side) * 5) } };
}

/** the burst's four rings, CastRing's panels round each */
export class Burst extends CastRings {
	constructor() {
		super();
		this.tint = 100;
		this.rings = [0, 1, 2, 3].map(index => ({ round: index * 45, alpha: 0 }));
		this.turn = 0;
		this.offset = { x: 0, z: 0 };
	}

	/** @param {string} texture */
	cover(texture) {
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// it follows its master even when the game does not tick
		this.follow();
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.rings.forEach((ring, index) => {
			if (index < 2) {
				ring.round = toInt16(ring.round + 1);
			}
			if (ring.round >= 360) {
				ring.round = toInt16(ring.round - 360);
			}
			if (ring.alpha < 40) {
				ring.alpha = toInt16(ring.alpha + 5);
			}
		});
		({ turn: this.turn, offset: this.offset } = place(master.state.parent.render.angle));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0, bottom: rt.g_projectionDepthNumerator };
		const across = { x: cosine(this.turn), z: sine(this.turn) };
		const far = f(f(f(20 * RADIUS) * f(0.1)) + RADIUS);
		for (const ring of this.rings) {
			if (ring.alpha <= 0) {
				continue;
			}
			let previous = null;
			for (let count = 0; count <= 360; count += 18) {
				// a whole round's last edge closes it where it began
				const round =
					count === 360
						? ring.round
						: ring.round + count >= 360
							? ring.round + count - 360
							: ring.round + count;
				const edge = (distance, shift) => {
					const reach = f(sine(round) * distance);
					return vec3(
						f(f(across.x * reach) + shift.x),
						f(f(cosine(round) * distance) - HEIGHT),
						f(f(across.z * reach) + shift.z)
					);
				};
				const current = {
					foot: edge(RADIUS, this.offset),
					head: edge(far, { x: -f(this.offset.x * 20), z: -f(this.offset.z * 20) })
				};
				if (previous) {
					this.panel(
						count / 18 - 1,
						ring.alpha,
						previous,
						current,
						this.paint(this.tint),
						this.textures[0],
						out
					);
				}
				previous = current;
			}
		}
	}
}

/** the master: following its character, ticking when the game does not too; the dome at its first tick */
export class HalfSphereEffect extends Effect {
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
			const dome = this.LaunchEffectPrim(PP.PP_HALFSPHERE, vec3(0, 0, 0), Dome);
			this.state.currentPrimitive = dome;
			dome.state.renderFlag = 1 | 512;
			dome.state.duration = this.state.duration;
			dome.cover('effect\\white02.bmp');
			if (this.state.type === EF.EF_ATTACKENERGY) {
				const burst = this.LaunchEffectPrim(PP.PP_ATTACKENERGY, vec3(0, 0, 0), Burst);
				this.state.currentPrimitive = burst;
				burst.state.renderFlag = 1 | 512;
				burst.state.duration = this.state.duration;
				burst.cover('effect\\ring_blue.tga');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_HALFSPHERE, HalfSphereEffect);
registerRagEffect(EF.EF_ATTACKENERGY, HalfSphereEffect);
