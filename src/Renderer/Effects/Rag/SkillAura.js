/**
 * Renderer/Effects/Rag/SkillAura.js
 *
 * The flash of light that spreads on the ground under a caster: Detecting (EF_DETECTING, EF_DETECT2 to
 * EF_DETECT4), Wind Cutter (EF_WINDCUTTER) and Black Body (EF_BLACKBODY), 6 ids (CRagEffect's TexturedSkillAura,
 * its PP_3DTEXTURE primitive moved by MoveEffectPrimitive and drawn by DrawEffectPrimitive15).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SkillAuraDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds
 * and what it does to the caster, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of effect\fashasha.tga lying on the ground 5 above where the effect was put, growing
 * fast (1.5 a tick, faster each tick) for 17 ticks (10 for EF_DETECT3 and Black Body), then slowly (0.1 a tick);
 * white, or tinted red (EF_DETECT4), green (Wind Cutter) or near black (Black Body). It stays opaque, then fades
 * out from its 40th tick (30th) to its 57th, or sooner if the effect ends sooner. Black Body also flashes the
 * caster black and white from its 6th to its 60th tick, and then, for a character in that state, locks it pink.
 *
 * The numbers are single precision, rounded at each step (Math.fround). No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** how long the sheet lasts */
const LIFE = 57;
/** how far above the effect's spot it lies (its y, the client's up being negative) */
const LIFT = -5;
const START_SPEED = 1.5;
const SLOW_SPEED = f(0.1);
const OPAQUE = 254;

/** each type: the sound when it starts, its colour, and the ticks at which it slows and starts to fade */
const TYPES = new Map([
	[0, { wave: 'effect\\hunter_detecting.wav' }],
	[2, { wave: 'effect\\priest_benedictio.wav' }],
	[3, { quick: true }],
	[4, { wave: 'effect\\cru_grand cross.wav', color: [0xff, 0x8c, 0x8c] }],
	[5, { wave: 'effect\\ANALYZE.wav', color: [0xd2, 0xfa, 0xd2] }],
	[6, { quick: true, color: [10, 10, 10] }],
	[7, { color: [0xfa, 0xd2, 0x8c] }],
	[8, { color: [0x8c, 0xff, 0x8c] }]
]);

/** a point turned by the sheet's matrix (the client's TransformPrimitiveVertex) */
function transform(m, point) {
	return vec3(
		f(f(f(point.z * m[6]) + f(f(point.y * m[3]) + f(point.x * m[0]))) + m[9]),
		f(f(f(point.z * m[7]) + f(f(point.y * m[4]) + f(point.x * m[1]))) + m[10]),
		f(f(f(point.z * m[8]) + f(f(point.y * m[5]) + f(point.x * m[2]))) + m[11])
	);
}

/** the sheet */
export class AuraSheet extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.color = [255, 255, 255];
		this.slowAt = 17;
		this.fadeAt = 40;
		this.width = 0;
		this.speed = START_SPEED;
		this.growth = f(START_SPEED / 14);
		this.alpha = OPAQUE;
		this.fade = 0;
		this.fading = false;
		/** the colour the client works out each tick (before its first the sheet has no size: nothing is seen) */
		this.argb = 0;
		this.triangles = [makeStruct('RenderTriangle'), makeStruct('RenderTriangle')];
	}

	/** @param {object} type of TYPES */
	spread(type) {
		this.texture = rt.g_texMgr.Load('effect\\fashasha.tga', 0, 0, 1, 0);
		this.color = type.color || this.color;
		this.slowAt = type.quick ? 10 : 17;
		this.fadeAt = type.quick ? 30 : 40;
		this.state.duration = LIFE;
		// it lies flat: turned a quarter about z
		const matrix = this.state.rotTransform;
		matrix.MakeZRotation(rt.GetRadian(90));
		matrix.AppendXRotation(rt.GetRadian(0));
		matrix.AppendYRotation(rt.GetRadian(0));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const count = this.state.stateCnt;
		if (count === this.slowAt) {
			this.speed = SLOW_SPEED;
			this.growth = f(SLOW_SPEED / 30);
		}
		this.speed = f(this.speed + this.growth);
		this.render.position.x = f(master.render.position.x + 0);
		this.render.position.y = f(master.render.position.y + LIFT);
		this.render.position.z = f(master.render.position.z + 0);
		this.width = f(this.width + this.speed);
		this.fadeOut(master, count);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** fades from its fading tick to its end, or, should the effect end first, by then */
	fadeOut(master, count) {
		const left = master.state.duration - master.state.stateCnt;
		if (!this.fading && this.state.duration - count > left + 1) {
			this.fading = true;
			this.fade = -f(this.alpha / left);
		}
		if (count === this.fadeAt) {
			this.fade = -f(this.alpha / (this.state.duration - count));
		}
		const sum = f(this.fade + this.alpha);
		this.alpha = Math.min(OPAQUE, Math.max(0, sum));
		const [red, green, blue] = this.color;
		this.argb = ((((((toInt(this.alpha) * 256) >>> 0) + red) * 256) >>> 0) + green) * 256 + blue;
		this.argb >>>= 0;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const size = this.width;
		const m = this.state.rotTransform.values;
		const at = this.render.position;
		const view = cameraView().values;
		const [a, b, c, d] = [
			[-size, size],
			[-size, -size],
			[size, size],
			[size, -size]
		].map(([y, z]) => {
			const point = transform(m, vec3(0, y, z));
			const placed = vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
			return placed;
		});
		const corner = (point, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, view, vertex);
			vertex.diffuse = this.argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		this.triangles[0].vertices = [corner(a, 0, 0), corner(b, 1, 0), corner(c, 0, 1)];
		this.triangles[1].vertices = [corner(d, 1, 1), corner(c, 0, 1), corner(b, 1, 0)];
		for (const triangle of this.triangles) {
			triangle.texture = this.texture;
			if (triangle.Visible()) {
				rt.g_renderer.SubmitTriangle(triangle, this.state.renderFlag);
			}
		}
	}
}

/** each id's type */
export const SKILL_AURAS = new Map([
	[EF.EF_BLACKBODY, 6],
	[EF.EF_DETECT2, 2],
	[EF.EF_DETECT3, 3],
	[EF.EF_DETECT4, 4],
	[EF.EF_DETECTING, 0],
	[EF.EF_WINDCUTTER, 8]
]);

/**
 * spreads a sheet of a type under an effect, with its sound (CRagEffect::TexturedSkillAura's first tick)
 * @param {RagEffect} effect
 * @param {number} kind of TYPES
 */
export function spreadAura(effect, kind) {
	const type = TYPES.get(kind);
	if (type.wave) {
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const x = f(effect.render.position.x - player.x);
		const z = f(effect.render.position.z - player.z);
		rt.g_soundMgr.PlayWave(type.wave, x, 0, z, 250, 40, 1.0, 0);
	}
	const sheet = effect.LaunchEffectPrim(PP.PP_3DTEXTURE, vec3(0, 0, 0), AuraSheet);
	effect.state.currentPrimitive = sheet;
	sheet.spread(type);
}

/** the master: spreads the sheet on its first tick, where it was put */
export class SkillAuraEffect extends Effect {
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
		if (this.state.type === EF.EF_BLACKBODY) {
			this.blacken(actor, count);
		}
		if (this.state.type === EF.EF_WINDCUTTER && count === 1) {
			// Wind Cutter's sound, from the caster, a tick in
			this.render.position.x = actor.render.position.x;
			this.render.position.y = actor.render.position.y;
			this.render.position.z = actor.render.position.z;
			this.playWave('effect\\wl_siennaexecrate.wav');
		}
		if (count === 0) {
			spreadAura(this, SKILL_AURAS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** Black Body: the caster flashes black and white, then, a character in that state, is locked pink */
	blacken(actor, count) {
		if (count >= 6 && count <= 60) {
			const value = count & 1 ? 255 : 0;
			actor.SetColor(-1, value, value, value);
		} else if (count >= 61 && actor.render.isCharacter !== 0 && (actor.effectState & 1) !== 0) {
			actor.render.colorLocked = 1;
			actor.SetColor(-1, 255, 128, 255);
		}
	}

	/** a sound from the effect's spot, relative to the player */
	playWave(name) {
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const x = f(this.render.position.x - player.x);
		const z = f(this.render.position.z - player.z);
		rt.g_soundMgr.PlayWave(name, x, 0, z, 250, 40, 1.0, 0);
	}
}

for (const id of SKILL_AURAS.keys()) {
	registerRagEffect(id, SkillAuraEffect);
}
