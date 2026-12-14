/**
 * Renderer/Effects/Rag/SlashSpin.js
 *
 * Spinning squares of light shooting from a character toward its target, each with a trail of three after it: flat
 * on the ground and blue (EF_STIN), or stood on end and green, five together (EF_STIN5), 2 ids (CRagEffect's
 * TexturedSlashFan and TexturedSlashCross, their PP_STIN and PP_STIN5 primitives moved by the primitive's STIN and
 * STIN5 cases and drawn by RenderFloorSquare2 and RenderRotatedRing).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SlashSpinDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of effect\\270바람.tga, 20 from its middle to its corners, starting 6 to 10 below the
 * character, waits 3 ticks, then turns toward the target and slides there, turning 30 degrees a tick as it goes,
 * slowly at first and faster after its 10th tick (0.8 a tick, growing 2% a tick and then 4%; the green ones 1.5).
 * It brightens for 9 ticks (25 a tick; the green 6), then fades (5 a tick; the green 3), and is gone
 * when dark. Every 3rd tick its trail takes its place: the nearest copy of it where it is, at four fifths of its
 * brightness, and the others each the one before. The trail starts at random heights below the character (and the
 * green ones' turned each its own random way); it stays when the square is gone. EF_STIN's one square starts at the
 * character; EF_STIN5's five, one a tick, at it and 5 to each side. The sound at EF_STIN's 10th tick, EF_STIN5's 1st.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { heading } from './CloudTrail.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

const TEXTURE = 'effect\\270\xb9\xd9\xb6\xf7.tga';

/**
 * per id: its primitive, where each square starts from the character ([x, z], one a tick), its speed, how it
 * brightens and fades (a tick), whether it stands on end (its trail turned at random), its colour and the
 * master's sound [tick, wave]
 */
export const SLASH_SPINS = new Map([
	[
		EF.EF_STIN,
		{
			type: PP.PP_STIN,
			starts: [[0, 0]],
			speed: f(0.8),
			brightens: 25,
			fades: 5,
			upright: false,
			color: [80, 80, 255],
			sound: [10, 'effect\\T_\xb9\xd9\xb6\xf7\xb8\xb6\xb9\xfd.wav']
		}
	],
	[
		EF.EF_STIN5,
		{
			type: PP.PP_STIN5,
			starts: [
				[0, 0],
				[5, 0],
				[-5, 0],
				[0, 5],
				[0, -5]
			],
			speed: f(1.5),
			brightens: 6,
			fades: 3,
			upright: true,
			color: [80, 255, 80],
			sound: [1, 'effect\\t_\xb9\xd9\xb6\xf7\xb9\xe6\xc3\xe2.wav']
		}
	]
]);

/** half a square's diagonal */
const REACH = 20;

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

/** a square and its trail: the square first */
export class Spin extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load(TEXTURE, 0, 0, 1, 0);
		this.kind = null;
		this.target = vec3(0, 0, 0);
		this.squares = [];
		this.process = -3;
		this.speed = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind a SLASH_SPINS entry
	 * @param {object} at vec3, the master's position
	 * @param {number[]} start [x, z] from it
	 * @param {object} target vec3
	 */
	send(kind, at, [x, z], target) {
		this.kind = kind;
		this.target = vec3(target.x, target.y, target.z);
		this.speed = kind.speed;
		for (let index = 0; index < 4; index++) {
			const y = f(random(5) + f(at.y - 10));
			const way = kind.upright ? toInt16(random(360)) : 0;
			const center = vec3(x ? f(at.x + x) : at.x, y, z ? f(at.z + z) : at.z);
			this.squares.push({ center, alpha: 0, spin: index, way });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const squares = this.squares;
		const head = squares[0];
		const kind = this.kind;
		let gone = false;
		if (head && ++this.process > 0) {
			head.spin = toInt16((head.spin + 30) % 360);
			if (this.process === 1) {
				const at = this.render.position;
				head.way = heading(f(this.target.x - at.x), f(this.target.z - at.z));
			} else if (this.process < 11) {
				// (the client stops it at 250, the green at 60; it never gets there)
				head.alpha = toInt16(head.alpha + kind.brightens);
				this.speed = f(this.speed * f(1.02));
			} else {
				head.alpha = toInt16(head.alpha - kind.fades);
				this.speed = f(this.speed * f(1.04));
				gone = head.alpha < 0;
			}
			head.center.x = f(f(this.speed * cosine(head.way)) + head.center.x);
			head.center.z = f(f(this.speed * sine(head.way)) + head.center.z);
			if (this.process % 3 === 0) {
				for (let index = 3; index > 0; index--) {
					const [to, from] = [squares[index], squares[index - 1]];
					to.center = vec3(from.center.x, from.center.y, from.center.z);
					to.alpha = toInt16(f(from.alpha * f(0.8)));
					to.spin = from.spin;
				}
			}
			if (gone) {
				// (the square goes; its trail stays as it is)
				squares[0] = null;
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
		for (const square of this.squares) {
			if (!square || square.alpha <= 0) {
				continue;
			}
			const { center, way } = square;
			const corners = [90, 180, 270, 360].map(turn => {
				const angle = (square.spin + turn) % 360;
				if (this.kind.upright) {
					const radial = f(REACH * cosine(angle));
					return vec3(
						f(f(cosine(way) * radial) + center.x),
						f(f(REACH * sine(angle)) + center.y),
						f(f(radial * sine(way)) + center.z)
					);
				}
				return vec3(f(f(REACH * cosine(angle)) + center.x), center.y, f(f(REACH * sine(angle)) + center.z));
			});
			teiRect(this, corners, square.alpha, this.kind.color, ADDED, out);
		}
	}
}

/** the master: it follows its character; the squares at its first ticks, and the sound */
export class SlashSpinEffect extends Effect {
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
		const kind = SLASH_SPINS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (tick === kind.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(kind.sound[1], f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick < kind.starts.length) {
			const spin = this.LaunchEffectPrim(kind.type, vec3(0, 0, 0), Spin);
			this.state.currentPrimitive = spin;
			spin.state.renderFlag = 1 | 4;
			spin.state.duration = this.state.duration;
			spin.send(kind, at, kind.starts[tick], this.state.deltaPos);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SLASH_SPINS.keys()) {
	registerRagEffect(id, SlashSpinEffect);
}
