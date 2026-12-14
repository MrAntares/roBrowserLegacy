/**
 * Renderer/Effects/Rag/FeatherRing.js
 *
 * The rings of ivy that wrap round a character (EF_SPHEREWIND, blue; EF_SPHEREWIND2, larger and pink) and the
 * baby's burst of them (EF_BABY), 3 ids (CRagEffect's FeatherRing and FeatherBurst, their PP_SPHEREWIND and
 * PP_SPHEREWIND2 primitives, the burst's moved by PrimSphereWind2, all drawn by RenderSphereWind).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FeatherRingDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: five rings (tilted 0, 9, 18, 27 and 36 degrees), each of four arcs of 180 to 270 degrees round the
 * character at 14, tilted a further 45 degrees each, 14 up, 4 to 6 wide, turning 3 to 6 degrees a tick. Each arc is
 * up to 20 panels of the ivy texture, laid once along it, tinted (CastRings' tints 4 and 10) and added, at 100.
 * The baby's burst, with the blessing's sound: the same five rings of the pink ivy, but at 5 and 10 up, 2 to 4 wide;
 * each arc waits up to 19 ticks, then brightens 2 a tick over 25 ticks, and from its 70th tick dims 2 a tick, while
 * it widens 1% a tick and tilts 1 or 2 degrees further.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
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

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a ring of four arcs */
export class FeatherRings extends CastRings {
	/**
	 * @param {string} texture
	 * @param {number} tilt
	 * @param {number} tint CastRings' tint: 4 (blue) or 10 (pink)
	 */
	wrap(texture, tilt, tint) {
		this.tint = tint;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.arcs = [0, 1, 2, 3].map(index => {
			const width = f(f(random(11) * f(0.2)) + 4);
			const turn = toInt16(random(360));
			const tilted = toInt16(index * 45 + tilt);
			const span = toInt16(random(91) + 180);
			const speed = random(4) + 3;
			return { width, turn, tilted, span, speed, radius: 14, lift: -14, alpha: 100 };
		});
	}

	/**
	 * the baby's burst: smaller arcs, each waiting its turn, that widen, tilt, brighten and dim
	 * @param {number} tilt
	 */
	burst(tilt) {
		this.bursts = true;
		this.tint = 10;
		this.textures = [rt.g_texMgr.Load('effect\\fire_ivy.bmp', 0, 0, 1, 0)];
		this.arcs = [0, 1, 2, 3].map(index => {
			const process = -random(20);
			const width = f(f(random(11) * f(0.2)) + 2);
			const turn = toInt16(random(360));
			const tilted = toInt16(index * 45 + tilt);
			const span = toInt16(random(91) + 180);
			const speed = random(4) + 3;
			return { process, width, turn, tilted, span, speed, radius: 5, lift: -10, alpha: 0 };
		});
	}

	/** an arc of the burst, at a tick */
	spread(arc) {
		if (++arc.process <= 0) {
			return;
		}
		if (arc.process <= 25) {
			arc.alpha = toInt16(arc.alpha + 2);
		} else if (arc.process > 70) {
			arc.alpha = toInt16(arc.alpha - 2);
		}
		if (arc.alpha < 0) {
			arc.alpha = 0;
		}
		arc.radius = f(arc.radius * f(1.01));
		arc.tilted = toInt16(arc.tilted + 1);
		if (random(2) === 0) {
			arc.tilted = toInt16(arc.tilted + 1);
		}
		if (arc.tilted >= 360) {
			arc.tilted = toInt16(arc.tilted - 360);
		}
		arc.turn = toInt16(arc.turn + arc.speed);
		if (arc.turn >= 360) {
			arc.turn = toInt16(arc.turn - 360);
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		for (const arc of this.arcs) {
			if (this.bursts) {
				this.spread(arc);
				continue;
			}
			arc.turn = toInt16(toInt(f(arc.turn + arc.speed)));
			if (arc.turn >= 360) {
				arc.turn = toInt16(arc.turn - 360);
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
		for (const arc of this.arcs) {
			const step = toInt(arc.span / 20);
			const [tiltX, tiltY] = [cosine(arc.tilted), sine(arc.tilted)];
			// across the arc, the width: square to the tilt
			const across = vec3(-f(arc.width * tiltY), f(arc.width * tiltX), 0);
			let order = 0;
			let previous = null;
			for (let count = 0; count <= arc.span; count += step) {
				let angle = arc.turn + count;
				if (angle >= 360) {
					angle -= 360;
				}
				const [cs, sn] = [cosine(angle), sine(angle)];
				const middle = vec3(f(cs * f(tiltX * arc.radius)), f(cs * f(tiltY * arc.radius)), f(sn * arc.radius));
				const foot = vec3(f(middle.x + across.x), f(f(middle.y + across.y) + arc.lift), f(middle.z + across.z));
				const head = vec3(f(middle.x - across.x), f(f(middle.y - across.y) + arc.lift), f(middle.z - across.z));
				if (order > 0) {
					this.panel(order - 1, arc.alpha, previous, { foot, head }, paint, this.textures[0], out);
				}
				order = Math.min(order + 1, 20);
				previous = { foot, head };
			}
		}
	}
}

/** the master: five rings at its first tick, staying on the character */
export class FeatherRingEffect extends Effect {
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
		if (this.state.stateCnt === 0 && this.state.type === EF.EF_BABY) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\EF_Blessing.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
			for (let tilt = 0; tilt < 45; tilt += 9) {
				const rings = this.LaunchEffectPrim(PP.PP_SPHEREWIND2, vec3(0, 0, 0), FeatherRings);
				this.state.currentPrimitive = rings;
				rings.state.renderFlag = 1 | 4;
				rings.state.duration = this.state.duration;
				rings.burst(tilt);
			}
		} else if (this.state.stateCnt === 0) {
			const large = this.state.type === EF.EF_SPHEREWIND2;
			for (let tilt = 0; tilt < 45; tilt += 9) {
				const rings = this.LaunchEffectPrim(PP.PP_SPHEREWIND, vec3(0, 0, 0), FeatherRings);
				this.state.currentPrimitive = rings;
				rings.state.renderFlag = 1 | 4;
				rings.state.duration = this.state.duration;
				rings.wrap(large ? 'effect\\fire_ivy.bmp' : 'effect\\blue_ivy.bmp', tilt, large ? 10 : 4);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const FEATHER_RINGS = [EF.EF_SPHEREWIND, EF.EF_SPHEREWIND2, EF.EF_BABY];

for (const id of FEATHER_RINGS) {
	registerRagEffect(id, FeatherRingEffect);
}
