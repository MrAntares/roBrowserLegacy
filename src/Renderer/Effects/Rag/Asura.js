/**
 * Renderer/Effects/Rag/Asura.js
 *
 * The cast of Asura Strike: dark shapes rising and drawing in round the caster (EF_BEGINASURA, and its later
 * pictures EF_BEGINASURA11), 2 ids (CRagEffect's BeginAsura: two casting rings, CastRing's, and PP_ASURACASTING
 * primitives moved by PrimAsuraCasting and drawn by RenderHaloLayers).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/AsuraDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, round the caster (the effect lasts at least 350 ticks; EF_BEGINASURA counts frames with no tick
 * as ticks):
 * - at its first tick, with its sound, two casting rings of effect\ring_white.tga (CastRing's gather, kind 2);
 * - at its second, three pictures (effect\asura3, 2 and 1; EF_BEGINASURA11's asura13, 12 and 11), each ten layers,
 *   one inside another 3 apart, square quads facing the camera, 30 up, blended, black (EF_BEGINASURA11's nearly black,
 *   its outermost layer drawn twice, the first at half its alpha), 6, 18 and 30 to the left of where the effect was
 *   (EF_BEGINASURA11's 8, 24 and 40), starting 20 ticks apart from 40 ticks before; at its 22nd, three more
 *   (asura4, 5 and 6; asura14, 15 and 16) as far to the right, from 40, 60 and 80 ticks on;
 * - each picture's layers darken 13 a tick for 20 ticks, the outer ones further (to 70 for the innermost, 20 more
 *   each, 247 for the outermost), then all but the outermost fade 5 a tick; from its 141st tick the outermost also
 *   fades 5 a tick, spreading out (1% a tick) as it goes. The picture draws in for its first 50 ticks, 0.1 a tick,
 *   from 18 (EF_BEGINASURA11's 24).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { BLENDED, teiRect } from './TeiRect.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const LAYERS = 10;

/** three pictures, each in ten layers */
export class AsuraLayers extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.texture = null;
		/** each picture: { process, distance, offset, alphas (index 1, the outermost, to 10, the innermost) } */
		this.pictures = [];
		/** EF_BEGINASURA11's: nearly black, the outermost layer twice */
		this.later = false;
		/** Soul Link's letters (the client's mode 2): white, layers 1 apart, 40 up */
		this.letters = false;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 4 * (LAYERS + 1) * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string[]} textures the three pictures'
	 * @param {boolean} later EF_BEGINASURA11's
	 * @param {number} side -1, the left (the first set), or 1
	 */
	raise(textures, later, side) {
		this.textures = textures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.later = later;
		this.pictures = [0, 1, 2].map(index => ({
			process: side < 0 ? index * 20 - 40 : -40 - index * 20,
			distance: later ? 24 : 18,
			offset: side * (later ? 8 + index * 16 : 6 + index * 12),
			alphas: new Array(LAYERS + 1).fill(0)
		}));
	}

	/**
	 * Soul Link's letters: four pictures, 5 out, 20 ticks apart
	 * @param {string[]} textures the four letters'
	 * @param {boolean} second the second word (from 120 ticks before, to the right; the first from 60, to the left)
	 */
	spell(textures, second) {
		this.textures = textures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.letters = true;
		this.pictures = [0, 1, 2, 3].map(index => ({
			process: index * 20 - (second ? 120 : 60),
			distance: 5,
			offset: (second ? 22 : -4) - index * 6,
			alphas: new Array(LAYERS + 1).fill(0)
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const picture of this.pictures) {
			if (++picture.process <= 0) {
				continue;
			}
			if (this.letters) {
				this.letter(picture);
				continue;
			}
			const alphas = picture.alphas;
			if (picture.process < 20) {
				for (let layer = 1; layer <= LAYERS; layer++) {
					alphas[layer] = Math.min(f(alphas[layer] + 13), 50 + layer * 20);
				}
			} else {
				for (let layer = 1; layer < LAYERS; layer++) {
					alphas[layer] = Math.max(0, f(alphas[layer] - 5));
				}
				if (picture.process > 140) {
					const outermost = f(alphas[LAYERS] - 5);
					if (outermost > 0) {
						picture.distance = f(picture.distance * f(1.01));
					}
					alphas[LAYERS] = Math.max(0, outermost);
				}
			}
			if (picture.process < 50) {
				picture.distance = f(picture.distance - f(0.1));
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/**
	 * a letter, a tick on: its layers darken 13 a tick for 20 ticks (to 33 for the innermost, 23 more each, 240 for
	 * the outermost), then all but the two outermost fade 2 a tick; from its 101st tick those two fade 5 a tick, each
	 * spreading the letter out 0.5% a tick as it goes
	 */
	letter(picture) {
		const alphas = picture.alphas;
		if (picture.process < 20) {
			for (let layer = 1; layer <= LAYERS; layer++) {
				alphas[layer] = Math.min(f(alphas[layer] + 13), 10 + layer * 23);
			}
			return;
		}
		for (let layer = 1; layer < LAYERS - 1; layer++) {
			alphas[layer] = Math.max(0, f(alphas[layer] - 2));
		}
		if (picture.process > 100) {
			for (const layer of [LAYERS - 1, LAYERS]) {
				const left = f(alphas[layer] - 5);
				if (left > 0) {
					picture.distance = f(picture.distance * f(1.005));
				}
				alphas[layer] = Math.max(0, left);
			}
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		this.pictures.forEach((picture, index) => {
			this.texture = this.textures[index];
			// the outermost layer first
			for (let layer = LAYERS; layer >= 1; layer--) {
				const radius = f((LAYERS - layer) * (this.letters ? 1 : 3) + picture.distance);
				const lift = this.letters ? 40 : 30;
				const [first, second, third, fourth] = [45, 135, 225, 315].map(angle => {
					const point = vec3(f(picture.offset + f(radius * cosine(angle))), 0, f(sine(angle) * radius));
					towardScreen(point, this.yaw, this.pitch);
					point.y = f(point.y - lift);
					return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
				});
				const corners = [second, first, fourth, third];
				const alpha = toInt(picture.alphas[layer]);
				if (alpha <= 0) {
					continue;
				}
				if (this.letters) {
					teiRect(this, corners, alpha, [255, 255, 255], BLENDED, out);
					continue;
				}
				if (!this.later) {
					teiRect(this, corners, alpha, [0, 0, 0], BLENDED, out);
					continue;
				}
				if (layer === LAYERS) {
					teiRect(this, corners, toInt(alpha / 2), [10, 10, 10], BLENDED, out);
				}
				teiRect(this, corners, alpha, [10, 10, 10], BLENDED, out);
			}
		});
	}
}

/**
 * per id: whether it is the later one, its pictures (the first set's, then the second's), and whether its master
 * counts frames with no tick too (the client's EF_BEGINASURA does)
 */
const ASURAS = new Map([
	[
		EF.EF_BEGINASURA,
		{
			later: false,
			pictures: [
				[3, 2, 1],
				[4, 5, 6]
			],
			idle: true
		}
	],
	[
		EF.EF_BEGINASURA11,
		{
			later: true,
			pictures: [
				[13, 12, 11],
				[14, 15, 16]
			]
		}
	]
]);

/** the master: keeps to the caster; its rings at its first tick, its pictures at its second and 22nd */
export class AsuraEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const { later, pictures, idle } = ASURAS.get(this.state.type);
		if (!idle && rt.g_updateTick === 0) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		const tick = this.state.stateCnt;
		if (tick === 0) {
			this.state.duration = Math.max(this.state.duration, 350);
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\EF_BeginSpell.wav',
				f(at.x - player.x),
				0,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
			for (const baseAlpha of [45, 25]) {
				this.launch(PP.PP_GI_1, CastRings, 1 | 4).gather(baseAlpha, 'effect\\ring_white.tga', 2);
			}
		}
		if (tick === 1 || tick === 21) {
			const textures = pictures[tick === 1 ? 0 : 1].map(n => `effect\\asura${n}.tga`);
			this.launch(PP.PP_ASURACASTING, AsuraLayers, 1 | 5).raise(textures, later, tick === 1 ? -1 : 1);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(type, Class, renderFlag) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = renderFlag;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

export const ASURA_IDS = [...ASURAS.keys()];

for (const id of ASURA_IDS) {
	registerRagEffect(id, AsuraEffect);
}
