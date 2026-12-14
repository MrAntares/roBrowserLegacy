/**
 * Renderer/Effects/Rag/HomingBlade.js
 *
 * The homing wind blades (EF_STIN2, EF_STIN_BLACK) and waves (EF_STIN4), 3 ids (CRagEffect's TexturedSlashLevel and
 * TexturedSlashWave, their PP_STIN2 and PP_STIN4 primitives moved by PrimSTIN3 and PrimSTIN4 and drawn by
 * RenderFloorSquare2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HomingBladeDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds.
 *
 * What is drawn: two blades of effect\270바람.tga, flat squares 25 out from their middle lying 10 above the caster,
 * spinning 30 degrees a tick and gliding 2 a tick; EF_STIN2's blue (80, 80, 255) and added, EF_STIN_BLACK's dark grey
 * (70, 70, 70) and blended. At their first tick they head a quarter turn off the way to the target (the effect's
 * deltaPos.y: the player or another character by account id), one to each side, and from their sixth they turn 5
 * degrees a tick (the first one way, the second the other) until within 3 of the way to it; they brighten 15 a tick to
 * 250 by their 20th and, after their 140th, fade 5 a tick, still turning a degree a tick. With no target they start a
 * tick later the way they were made (heading 0), steering back to where they began, and fade from their 51st. Every 3
 * ticks each leaves an echo where it is (up to three, each the one before at 0.8 of its alpha). Sounds every 15 ticks
 * from the 6th to the 66th.
 *
 * EF_STIN4's waves, as many as the effect's count (each other one turning the other way), are green (80, 255, 80),
 * each of its four squares 10 to 15 out (at random), gliding 1 to 3 a tick (at random); they head a random 25 to 45
 * degrees off the way to the target, brighten 8 a tick to 120 by their 20th tick, and fade (as the blades do) from
 * then, or once within 3 degrees of the way to it, or at once with no target. Its sound at its first tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers (EF_STIN4's): each wave's squares' sizes and its speed when it starts, its turn at its first tick.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';
import { heading } from './Heading.js';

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

/** a degree turn kept within 0 to 359 */
function wrap(degrees) {
	return toInt16(degrees < 0 ? degrees + 360 : degrees >= 360 ? degrees - 360 : degrees);
}

/** what a blade does: home on its target, fade, or (with none) steer back */
const HOME = 0;
const FADE = 10;
const BACK = 20;

/** per id: its blades' look */
const BLADES = new Map([
	[EF.EF_STIN2, { color: [80, 80, 255], blend: ADDED }],
	[EF.EF_STIN_BLACK, { color: [70, 70, 70], blend: BLENDED }],
	[EF.EF_STIN4, { color: [80, 255, 80], blend: ADDED, wave: true }]
]);

/** a blade and its three echoes */
export class Blade extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.look = null;
		/** 1: it turns the other way */
		this.side = 0;
		this.mode = HOME;
		/** the blade (first) and its echoes: { life, process, alpha, at, spin, turn, size, speed } */
		this.blades = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} look the id's (BLADES')
	 * @param {number} side
	 * @param {object} from the caster's place
	 */
	start(look, side, from) {
		this.texture = rt.g_texMgr.Load('effect\\270\xb9\xd9\xb6\xf7.tga', 0, 0, 1, 0);
		this.look = look;
		this.side = side;
		this.blades = [0, 1, 2, 3].map(index => {
			// a wave's squares are 10 to 15 out, it glides 1 to 3 a tick
			const [size, speed] = look.wave ? [f(f(random(11) * f(0.5)) + 10), f(f(random(21) * f(0.1)) + 1)] : [25, 2];
			return {
				life: 1,
				process: 0,
				alpha: 0,
				at: vec3(from.x, f(from.y - 10), from.z),
				spin: index,
				turn: 0,
				size,
				speed
			};
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const blade = this.blades[0];
		if (blade.life === 1 && ++blade.process > 0) {
			this.move(blade);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	move(blade) {
		const scene = rt.g_modeMgr.GetGameMode().scene;
		const aid = this.state.deltaPos.y;
		const target = aid === rt.g_session.m_aid ? scene.player : scene.GetGameActorByAID(toUint32(aid));
		const process = blade.process;
		const wave = this.look.wave;
		if (!target && this.mode < FADE) {
			this.mode = wave ? FADE : BACK;
			if (process === 1) {
				return;
			}
		}
		blade.spin = wrap(blade.spin + 30);
		if (process === 1) {
			const from = this.render.position;
			const to = target.render.position;
			const way = heading(f(to.x - from.x), f(to.z - from.z));
			const off = wave ? random(21) + 25 : 90;
			blade.turn = wrap(this.side === 0 ? way + off : way - off);
		} else if (process <= 20) {
			blade.alpha = wave ? Math.min(120, toInt16(blade.alpha + 8)) : Math.min(250, toInt16(blade.alpha + 15));
		} else if (wave || process > 140) {
			this.mode = FADE;
		}
		if (process > 5) {
			if (this.mode === HOME) {
				this.steer(blade, target.render.position);
			} else if (this.mode === FADE) {
				for (const each of this.blades) {
					each.alpha = toInt16(each.alpha - 5);
					if (each.alpha < 0) {
						each.alpha = 0;
						each.life = 0;
					}
				}
				blade.turn = wrap(blade.turn + (this.side === 0 ? -1 : 1));
			} else {
				this.steer(blade, this.render.position);
				if (process > 50) {
					this.mode = FADE;
				}
			}
		}
		blade.at.x = f(blade.at.x + f(blade.speed * cosine(blade.turn)));
		blade.at.z = f(blade.at.z + f(blade.speed * sine(blade.turn)));
		if (process % 3 === 0) {
			for (let echo = 3; echo > 0; echo--) {
				const from = this.blades[echo - 1];
				const to = this.blades[echo];
				to.at = vec3(from.at.x, from.at.y, from.at.z);
				to.alpha = toInt16(toInt(f(from.alpha * f(0.8))));
				to.spin = from.spin;
			}
		}
	}

	/** turns 5 degrees (its side's way) unless within 3 of the way to the point, where a wave starts to fade */
	steer(blade, point) {
		const way = heading(f(point.x - blade.at.x), f(point.z - blade.at.z));
		if (blade.turn < way - 3 || blade.turn > way + 3) {
			blade.turn = wrap(blade.turn + (this.side === 0 ? -5 : 5));
		} else if (this.look.wave) {
			this.mode = FADE;
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const blade of this.blades) {
			if (blade.life !== 1 || blade.alpha <= 0) {
				continue;
			}
			const { at } = blade;
			const y = f(at.y + 0);
			let angle = blade.spin + (blade.spin < 270 ? 90 : -270);
			const corners = [];
			for (let corner = 0; corner < 4; corner++) {
				corners.push(vec3(f(f(blade.size * cosine(angle)) + at.x), y, f(f(blade.size * sine(angle)) + at.z)));
				angle = angle + 90 >= 360 ? angle - 270 : angle + 90;
			}
			teiRect(this, corners, blade.alpha, this.look.color, this.look.blend, out);
		}
	}
}

/** the master: keeps to the caster, starts its blades (or waves) at its first tick, and its sounds */
export class HomingBladeEffect extends Effect {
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
		const tick = this.state.stateCnt;
		const look = BLADES.get(this.state.type);
		if (look.wave && tick === 0) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\\xc7\xb3\xc0\xce.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (!look.wave && tick >= 5 && tick <= 65 && tick % 15 === 5) {
			rt.g_soundMgr.PlayWave(
				'effect\\T_\xb3\xaf\xb6\xf3\xc2\xf7\xb1\xe2.wav',
				0,
				tick <= 50 ? 5 - tick : -50,
				0,
				250,
				40,
				1.0,
				0
			);
		}
		if (tick === 0) {
			const count = look.wave ? this.state.count | 0 : 2;
			for (let index = 0; index < count; index++) {
				const side = index % 2;
				const blade = this.LaunchEffectPrim(PP.PP_STIN2, vec3(0, 0, 0), Blade);
				this.state.currentPrimitive = blade;
				blade.state.renderFlag = 1 | 4;
				blade.state.duration = this.state.duration;
				const { deltaPos } = this.state;
				[blade.state.deltaPos.x, blade.state.deltaPos.y, blade.state.deltaPos.z] = [
					deltaPos.x,
					deltaPos.y,
					deltaPos.z
				];
				blade.render.position.x = at.x;
				blade.render.position.y = at.y;
				blade.render.position.z = at.z;
				blade.start(look, side, at);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const BLADE_IDS = [...BLADES.keys()];

for (const id of BLADE_IDS) {
	registerRagEffect(id, HomingBladeEffect);
}
