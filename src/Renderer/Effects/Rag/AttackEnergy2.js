/**
 * Renderer/Effects/Rag/AttackEnergy2.js
 *
 * The magic rod's swirl (EF_ATTACKENERGY2), 1 id (CRagEffect's AttackEnergy2, its PP_ATTACKENERGY2 primitives drawn by
 * RenderAttackEnergy2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/AttackEnergy2Diff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: two sets (from the effect's first frame and its fifth) of four rings of effect\cloud11.tga, pale blue
 * (100, 100, 255) and added, each drawn twice. A ring stands beside the caster (3 out a quarter turn from behind it,
 * turning with it) and curls: each is a band between two circles of a sphere 8 across, centred 8 up and 8 further out
 * along the same way, the band's lower edge its phase down from the top and its upper 10 degrees higher (to the top
 * at most). Its phase starts a quarter apart (0, 22, 44, 66) and climbs a degree a tick to 90, then starts over; the
 * band brightens 10 a tick to 60, starting over at 10, and from its 31st tick dims to nothing at its 45th. Each ring
 * turns a degree a tick round itself, its 21 steps the texture's.
 *
 * The effect counts frames (the client's idle list); the rings ticks, keeping to the caster frame by frame.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const COLOR = [100, 100, 255];
/** the sphere's radius, and how far up (and out) its centre is */
const RADIUS = 8;
/** the steps round a ring, each a 21st of the texture */
const STEP = 18;

/** four curling rings */
export class Swirl extends Primitive {
	constructor() {
		super();
		this.texture = null;
		/** each ring: { process, phase, alpha, spin } */
		this.rings = [];
		/** its round starts behind the caster; it stands a quarter turn on from there */
		this.turn = 0;
		this.side = { x: 0, z: 0 };
		this.triangles = Array.from({ length: 4 * 20 * 4 }, () => makeStruct('RenderTriangle'));
	}

	start() {
		this.texture = rt.g_texMgr.Load('effect\\cloud11.tga', 0, 0, 1, 0);
		this.rings = [0, 1, 2, 3].map(index => ({ process: 0, phase: index * 22, alpha: 0, spin: index * 45 }));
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
		for (const ring of this.rings) {
			const process = ++ring.process;
			if (ring.phase < 90) {
				ring.phase = f(ring.phase + 1);
				ring.alpha = Math.min(60, toInt16(ring.alpha + 10));
			} else {
				ring.alpha = 10;
				ring.phase = 0;
			}
			if (process > 30 && ring.alpha >= (45 - process) * 4) {
				ring.alpha = Math.max(0, toInt16((45 - process) * 4));
			}
			ring.spin = toInt16(ring.spin + 1);
			if (ring.spin >= 360) {
				ring.spin = toInt16(ring.spin - 360);
			}
			// (the same for each ring)
			this.turn = toInt16(f(master.state.parent.render.angle + 180));
			if (this.turn >= 360) {
				this.turn = toInt16(this.turn - 360);
			}
			const side = this.turn + (this.turn < 270 ? 90 : -270);
			this.side = { x: cosine(side), z: sine(side) };
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a point of a ring: so far round it, on its circle so far down from the sphere's top */
	point(round, down) {
		const across = cosine(this.turn);
		const along = sine(this.turn);
		const { x: sideX, z: sideZ } = this.side;
		const reach = f(RADIUS * sine(down));
		const at = this.render.position;
		const x = f(f(f(across * f(sine(round) * reach)) + f(sideX * 3)) + f(f(sideX * cosine(down)) * RADIUS));
		const z = f(f(f(along * f(sine(round) * reach)) + f(sideZ * 3)) + f(f(sideZ * cosine(down)) * RADIUS));
		const y = f(f(cosine(round) * reach) - RADIUS);
		return vec3(f(x + at.x), f(y + at.y), f(z + at.z));
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const ring of this.rings) {
			if (ring.alpha <= 0) {
				continue;
			}
			const lower = toInt(ring.phase);
			const upper = Math.min(90, toInt(f(ring.phase + 10)));
			let last = null;
			for (let count = 0, order = 0; count <= 360; count += STEP, order++) {
				const round =
					count === 360 ? ring.spin : count + ring.spin >= 360 ? count + ring.spin - 360 : count + ring.spin;
				const current = [this.point(round, lower), this.point(round, upper)];
				if (last) {
					// (the client takes the texture's bottom from its projection's depth numerator, 1)
					const window = [f((order - 1) / 21), f(order / 21), 0, 1];
					// (the client draws each step twice)
					for (let twice = 0; twice < 2; twice++) {
						teiRect(
							this,
							[last[0], current[0], current[1], last[1]],
							ring.alpha,
							COLOR,
							ADDED,
							out,
							false,
							window
						);
					}
				}
				last = current;
			}
		}
	}
}

/** the master: keeps to the caster, every frame; its sound and a swirl at its first frame, a swirl at its fifth */
export class AttackEnergy2Effect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		const frame = this.state.stateCnt;
		if (frame === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\T_\xb8\xb6\xb9\xfd\xb9\xdd\xbb\xe7.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (frame === 0 || frame === 4) {
			const swirl = this.LaunchEffectPrim(PP.PP_ATTACKENERGY2, vec3(0, 0, 0), Swirl);
			this.state.currentPrimitive = swirl;
			swirl.state.renderFlag = 1 | 4;
			swirl.state.duration = this.state.duration;
			swirl.start();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_ATTACKENERGY2, AttackEnergy2Effect);
