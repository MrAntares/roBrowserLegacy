/**
 * Renderer/Effects/Rag/ColdThrow.js
 *
 * Snow thrown at a character, which flashes blue (EF_COLDTHROW, with its sound; EF_COLDTHROW2), 2 ids (CRagEffect's
 * SnowDrift, its PP_BLADE_TRAIL primitives drawn by RenderBladeTrail).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ColdThrowDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and the
 * colours it gives the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: twelve flakes facing the camera, 2.5 to 4.1 across, turning a degree a tick, flying from where the
 * effect points to (its deltaPos) on past the character, 12 up, each a little off the line (160 to 200 degrees from
 * the way back), covering that distance in 40 to 60 ticks; each with four fainter copies trailing behind. They
 * brighten 25 a tick for 9 ticks and fade 5 a tick from tick 40. Three sets of four, each set its own shade of blue,
 * added. From tick 6 to 40 the character is lit, every other tick blue.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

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

/** a set's shades of blue */
const SHADES = [
	[55, 55, 255],
	[105, 105, 255],
	[75, 75, 255],
	[85, 85, 255]
];
const TEXTURES = ['effect\\E9_snow.tga', 'effect\\E9_snow01.tga', 'effect\\E9_snow02.tga', 'effect\\E9_snow03.tga'];
/** how high the flakes fly */
const HEIGHT = 12;

/** four flakes */
export class Flakes extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.flakes = [];
		this.shade = SHADES[0];
		this.ticks = 40;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 40 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} at the character
	 * @param {object} from where the effect points to
	 */
	throw(at, from) {
		const textures = TEXTURES.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.texture = textures[3];
		this.from = vec3(from.x, from.y, from.z);
		for (let index = 0; index < 4; index++) {
			const size = f(f((rt.rand() % 21) * f(0.08)) + f(2.5));
			const shade = rt.rand() % 4;
			const turn = toInt16(rt.rand() % 360);
			let way = heading(f(at.x - from.x), f(at.z - from.z)) + (rt.rand() % 41) + 160;
			way = way >= 360 ? way - 360 : way;
			// (a start the client draws and never uses)
			rt.rand();
			const ticks = 60 - (rt.rand() % 21);
			if (index === 0) {
				// the first flake's shade and time are the set's
				this.shade = SHADES[shade];
				this.ticks = ticks;
			}
			this.flakes.push({ size, turn, way, alpha: 0, age: 0 });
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
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const flake of this.flakes) {
			flake.age += 1;
			flake.turn = flake.turn + 1 > 359 ? flake.turn + 1 - 360 : flake.turn + 1;
			if (flake.age < 10) {
				flake.alpha = toInt16(flake.alpha + 25);
			} else if (flake.age > 40) {
				flake.alpha = toInt16(flake.alpha - 5);
			}
			flake.alpha = Math.max(0, Math.min(255, flake.alpha));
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
		const deltaX = f(this.from.x - at.x);
		const deltaZ = f(this.from.z - at.z);
		const length = f(Math.sqrt(f(f(deltaZ * deltaZ) + f(deltaX * deltaX))));
		for (const flake of this.flakes) {
			if (flake.alpha <= 0) {
				continue;
			}
			const size = f(f(f(flake.size * sine(0)) * f(0.05)) + flake.size);
			const square = [0, 90, 180, 270].map(back => {
				const angle = flake.turn - back < 0 ? flake.turn - back + 360 : flake.turn - back;
				const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return point;
			});
			for (let trail = 0; trail < 5; trail++) {
				const along = Math.max(f(f(f(length / this.ticks) * flake.age) - trail * 2), 0);
				const base = vec3(
					f(f(along * cosine(flake.way)) + at.x),
					f(at.y - HEIGHT),
					f(f(along * sine(flake.way)) + at.z)
				);
				const [one, two, three, four] = square.map(point =>
					vec3(f(base.x + point.x), f(base.y + point.y), f(base.z + point.z))
				);
				const alpha = trail > 0 ? Math.max(0, toInt16(flake.alpha - 20 * (5 + trail))) : flake.alpha;
				teiRect(this, [two, one, four, three], alpha, this.shade, ADDED, out);
			}
		}
	}
}

/** the master: it stays on the character and lights it, and throws three sets of flakes at its first tick */
export class ColdThrowEffect extends Effect {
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
		if (count === 0 && this.state.type === EF.EF_COLDTHROW) {
			rt.g_soundMgr.PlayWave('ice_titan_attack.wav', 0, 0, 0, 250, 40, 1.0, 0);
		}
		if (count >= 6 && count <= 40) {
			actor.render.flags = (actor.render.flags | 8) >>> 0;
			if (count % 2 === 0) {
				actor.render.flags = (actor.render.flags | 1) >>> 0;
				actor.SetColor(-1, 0, 0, 255);
			} else {
				actor.SetColor(-1, 255, 255, 255);
			}
		}
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		if (count === 0) {
			for (let set = 0; set < 3; set++) {
				const flakes = this.LaunchEffectPrim(PP.PP_BLADE_TRAIL, vec3(0, 0, 0), Flakes);
				this.state.currentPrimitive = flakes;
				flakes.state.renderFlag = 1 | 4;
				flakes.state.duration = this.state.duration;
				flakes.throw(at, this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const COLD_THROWS = [EF.EF_COLDTHROW, EF.EF_COLDTHROW2];

for (const id of COLD_THROWS) {
	registerRagEffect(id, ColdThrowEffect);
}
