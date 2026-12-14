/**
 * Renderer/Effects/Rag/ActorMark.js
 *
 * The marks the client lays on the ground under an actor for as long as it stands on a PvP map: effect ids 159
 * (EF_TOPRANK, the rank ring) and 160 (EF_PARTY, the party ring).
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against the
 * reference port of the client's effect (CRagEffect::OnProcess's EF_TOPRANK and EF_PARTY cases and their
 * PP_3DTEXTURE primitive), frame by frame (tests/renderer/ActorMarkDiff.test.js), and against the client's own
 * frames (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn:
 * - One square, 8 units across, lying flat 2 units above the ground under the actor, following it.
 * - The rank ring is effect\LockOn128.tga, turning 4.5 degrees a tick. Its colour says the rank: red 250 with
 *   green and blue at (10 - rank) x 25 each (white for the first, red for the tenth; a rank past 10 wraps as the
 *   client's unsigned sum does, then clamps), and plain green (0, 250, 0) for rank 11.
 * - The party ring is effect\party.tga in blue (50, 50, 253), standing still.
 * - Both at alpha 254, alpha blended over what is behind them (the queue's default blend), through the depth test.
 * - The mark lasts 9999 ticks; its master lays a new one every 9998, so the two overlap for a tick or two and the
 *   ring never ends while the actor keeps it. A master cut short fades its mark out over the master's last ticks.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's angle tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, cameraView, makeStruct, toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the mark's life, in ticks; its master lays the next one when its own count reaches RELAY */
const LIFE = 9999;
const RELAY = 9998;
/** half the square's side */
const HALF = 4;
/** the square lies flat: turned a quarter about z */
const ROLL = 90;
/** how high over the ground it lies (the client's y grows downward) */
const LIFT = 2;
/** the alpha it is drawn at, and the most it may have */
const ALPHA = 254;
/** the effect queue flag of its triangles (alpha blended) */
const RENDER_FLAG = 1;

const KINDS = {
	[EF.EF_TOPRANK]: { texture: 'effect\\LockOn128.tga', turn: 4.5, color: rankColor },
	[EF.EF_PARTY]: { texture: 'effect\\party.tga', turn: 0, color: () => [50, 50, 253] }
};

/**
 * @param {number} rank the master's count (1 to 10, or 11)
 * @return {Array<number>} red, green, blue, as the client's unsigned arithmetic leaves them
 */
function rankColor(rank) {
	if (rank === 11) {
		return [0, 250, 0];
	}
	const shade = (Math.imul((10 - rank) >>> 0, 25) >>> 0) | 0;
	return [250, shade, shade];
}

/** the mark: a flat square that follows its master, turning */
export class GroundMark extends Primitive {
	constructor() {
		super();
		this.turn = 0;
		this.longitude = 0;
		this.red = 255;
		this.green = 255;
		this.blue = 255;
		this.alpha = ALPHA;
		this.alphaSpeed = 0;
		this.fading = false;
		this.ticks = 0;
		this.argb = 0xffffffff;
		this.texture = null;
		this.matrix = new Matrix();
		this.corners = Array.from({ length: 4 }, () => makeStruct('RenderVertex'));
		this.triangles = [makeStruct('RenderTriangle'), makeStruct('RenderTriangle')];
	}

	/**
	 * @param {object} kind of KINDS
	 * @param {number} rank the master's count
	 */
	lay(kind, rank) {
		this.turn = kind.turn;
		[this.red, this.green, this.blue] = kind.color(rank);
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		// the master's position plus the mark's own offset, which stays zero (so a -0 comes out +0, as the client's)
		const at = master.render.position;
		this.render.position.x = f(at.x + 0);
		this.render.position.y = f(at.y + 0);
		this.render.position.z = f(at.z + 0);
		this.longitude = f(this.longitude + this.turn);

		// out-of-range channels: red wraps to 0 above 255 and to 255 below 0, green and blue clamp
		if (this.red > 255) {
			this.red = 0;
		} else if (this.red < 0) {
			this.red = 255;
		}
		this.green = Math.min(255, Math.max(0, this.green));
		this.blue = Math.min(255, Math.max(0, this.blue));

		// a master that ends before its mark fades it out over the master's remaining ticks
		const left = master.state.duration - master.state.stateCnt;
		if (!this.fading && LIFE - this.ticks > left + 1) {
			this.fading = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		const alpha = f(this.alphaSpeed + this.alpha);
		this.alpha = Math.min(ALPHA, Math.max(0, alpha));
		const rgb = (toUint8(this.red) << 16) | (toUint8(this.green) << 8) | toUint8(this.blue);
		this.argb = ((toInt(this.alpha) << 24) | rgb) >>> 0;

		this.matrix.MakeZRotation(rt.GetRadian(ROLL));
		this.matrix.AppendXRotation(rt.GetRadian(0));
		this.matrix.AppendYRotation(rt.GetRadian(toInt(this.longitude)));

		++this.ticks;
		this.state.stateCnt = this.ticks;
		return this.ticks <= LIFE;
	}

	/** submit the square's two triangles for the camera's view */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const m = this.matrix.values;
		const at = this.render.position;
		// the square's corners before turning: (0, -4, 4), (0, -4, -4), (0, 4, 4), (0, 4, -4)
		[
			[-HALF, HALF],
			[-HALF, -HALF],
			[HALF, HALF],
			[HALF, -HALF]
		].forEach(([y, z], index) => {
			const point = vec3(
				f(f(f(f(z * m[6]) + f(f(y * m[3]) + f(0 * m[0]))) + m[9]) + at.x),
				f(f(f(f(z * m[7]) + f(f(y * m[4]) + f(0 * m[1]))) + m[10]) + at.y),
				f(f(f(f(z * m[8]) + f(f(y * m[5]) + f(0 * m[2]))) + m[11]) + at.z)
			);
			const vertex = this.corners[index];
			assignStruct(vertex, makeStruct('RenderVertex', { specular: 0xff000000 }));
			rt.g_renderer.Project(point, view, vertex);
			vertex.diffuse = this.argb;
		});
		const [a, b, c, d] = this.corners;
		this.fill(this.triangles[0], [a, 0, 0], [b, 1, 0], [c, 0, 1]);
		this.fill(this.triangles[1], [d, 1, 1], [c, 0, 1], [b, 1, 0]);
		for (const triangle of this.triangles) {
			if (triangle.Visible()) {
				rt.g_renderer.SubmitTriangle(triangle, RENDER_FLAG);
			}
		}
	}

	/** a triangle of three projected corners, each with its texture coordinates */
	fill(triangle, ...corners) {
		corners.forEach(([corner, u, v], index) => {
			const vertex = triangle.vertices[index];
			assignStruct(vertex, corner);
			vertex.u = u;
			vertex.v = v;
		});
		triangle.texture = this.texture;
	}
}

/** the mark's master: follows its actor on the ground and keeps a mark under it */
export class ActorMark extends Effect {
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
		const at = actor.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		if (this.state.stateCnt === RELAY) {
			this.state.stateCnt = 0;
		}
		if (this.state.stateCnt === 0) {
			const mark = this.LaunchEffectPrim(PP.PP_3DTEXTURE, vec3(), GroundMark);
			mark.lay(KINDS[this.state.type], this.state.count);
		}
		const ground = rt.g_modeMgr.GetGameMode().scene.terrain.Height(this.render.position.x, this.render.position.z);
		this.render.position.y = f(ground - LIFT);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_TOPRANK, ActorMark);
registerRagEffect(EF.EF_PARTY, ActorMark);
