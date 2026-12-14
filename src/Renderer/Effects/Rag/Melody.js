/**
 * Renderer/Effects/Rag/Melody.js
 *
 * The note that bobs over a character after Reverberation (EF_BOT_REVERB, its halo white; EF_BOT_REVERB2, blue; the
 * new one, EF_NEW_REVERBERATION, added, with white ripples), 3 ids (CRagEffect's TexturedDrop, its PP_HOVER_FOLLOW
 * primitive moved by PrimHoverFollow and drawn by RenderJitterQuads; the ripples WhiteRingRippleSized's, CastRing's).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MelodyDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the note facing the camera, 6 across, breathing 5% in and out (5 degrees a tick), 6 above the
 * character's feet and bobbing 3 up and down (1 degree a tick), blended, at alpha 120; and four copies of it at half
 * that, nudged 0.2 each way, added, for a halo. Its corners shake: each is drawn 85 to 100 degrees round from the
 * last, anew at every frame. The new Reverberation's note is effect\\new_reverberation\\melody_a.bmp (mineffect's when
 * that option is on), added, and every 100 ticks a white ripple spreads from it (CastRing's, tint 28, pace 1).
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
import { ADDED, BLENDED, teiRect } from './TeiRect.js';
import { CastRings } from './CastRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the note's size, and how far above the feet it bobs */
const SIZE = 6;
const ABOVE = 6;
const BOB = 3;
const ALPHA = 120;
/** where the halo's copies are nudged to */
const NUDGES = [
	[0.2, 0],
	[-0.2, 0],
	[0, 0.2],
	[0, -0.2]
];
const WHITE = [255, 255, 255];
const BLUE = [5, 5, 255];

/** the note */
export class Note extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.halo = WHITE;
		/** how the note itself is drawn */
		this.blend = BLENDED;
		this.breath = 0;
		this.bob = 0;
		this.at = vec3(0, 0, 0);
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 10 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number[]} halo its colour
	 * @param {number} [blend] how the note itself is drawn
	 */
	hover(texture, halo, blend = BLENDED) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.halo = halo;
		this.blend = blend;
		this.bob = toInt16(Math.max(rt.rand() % 360, 0));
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		this.breath = f(this.breath + 5);
		if (this.breath >= 360) {
			this.breath = f(this.breath - 360);
		}
		this.bob = this.bob + 1 >= 360 ? this.bob + 1 - 360 : this.bob + 1;
		this.at.x = at.x;
		this.at.z = at.z;
		this.at.y = f(f(sine(this.bob) * BOB) + f(at.y - ABOVE));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const radius = f(f(f(SIZE * sine(toInt(this.breath))) * f(0.05)) + SIZE);
		// each corner 85 to 100 degrees on from the last
		let angle = 45;
		const corners = [0, 1, 2, 3].map(index => {
			if (index > 0) {
				angle += (rt.rand() % 16) + 85;
				angle = angle >= 360 ? angle - 360 : angle;
			}
			const point = vec3(f(radius * cosine(angle)), 0, f(radius * sine(angle)));
			towardScreen(point, this.yaw, this.pitch);
			return vec3(f(this.at.x + point.x), f(this.at.y + point.y), f(this.at.z + point.z));
		});
		const [first, second, third, fourth] = corners;
		const order = [second, first, fourth, third];
		teiRect(this, order, ALPHA, WHITE, this.blend, out);
		for (const [x, z] of NUDGES) {
			const nudged = order.map(corner => vec3(f(corner.x + f(x)), corner.y, f(corner.z + f(z))));
			teiRect(this, nudged, toInt(ALPHA / 2), this.halo, ADDED, out);
		}
	}
}

/** the master: it stays on the character, and shows the note at its first tick */
export class MelodyEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const note = this.LaunchEffectPrim(PP.PP_HOVER_FOLLOW, vec3(0, 0, 0), Note);
			this.state.currentPrimitive = note;
			note.state.renderFlag = 1 | 4;
			note.state.duration = this.state.duration;
			const { texture, halo, blend } = MELODY.get(this.state.type);
			note.hover(typeof texture === 'function' ? texture() : texture, halo, blend);
		}
		if (this.state.type === EF.EF_NEW_REVERBERATION && this.state.stateCnt % 100 === 0) {
			const rings = this.LaunchEffectPrim(PP.PP_PORTAL, vec3(0, 0, 0), CastRings);
			this.state.currentPrimitive = rings;
			rings.state.renderFlag = 1 | 4;
			rings.state.duration = this.state.duration;
			rings.ripple(28, 1, 'effect\\ring_white.tga');
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** per id: the note's picture (or a function picking it), its halo's colour and how the note is drawn */
const MELODY = new Map([
	[EF.EF_BOT_REVERB, { texture: 'effect\\melody_a.bmp', halo: WHITE, blend: BLENDED }],
	[EF.EF_BOT_REVERB2, { texture: 'effect\\melody_a.bmp', halo: BLUE, blend: BLENDED }],
	[
		EF.EF_NEW_REVERBERATION,
		{
			texture: () =>
				rt.g_serviceOptions.Get(229)
					? 'effect\\mineffect\\new_reverberation\\melody_a.bmp'
					: 'effect\\new_reverberation\\melody_a.bmp',
			halo: WHITE,
			blend: ADDED
		}
	]
]);

export const MELODIES = [...MELODY.keys()];

for (const id of MELODIES) {
	registerRagEffect(id, MelodyEffect);
}
