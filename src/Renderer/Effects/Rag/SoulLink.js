/**
 * Renderer/Effects/Rag/SoulLink.js
 *
 * The Soul Link (EF_SOULLINK), 1 id (CRagEffect's TexturedOrbit, its PP_SOULLINK primitive moved in CEffectPrim's
 * Process and drawn by RenderSoulLink, and BeginAsura2, two PP_ASURACASTING primitives of Asura's AsuraLayers).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SoulLinkDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and the soul
 * lights it sends, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, round the caster (the effect counts frames with no tick as ticks):
 * - from its first frame, with its first sound, a light (effect\whitelight.tga, blue, added, 2.5 across, facing the
 *   camera) 30 to the screen's left of the caster and 40 up, coming in over 10 ticks, then sweeping to the screen's
 *   right (on an angle growing faster each tick, a sixth of a unit a degree) and dipping as it goes, fading 5 a tick
 *   after its 170th tick. While it is shown and has not passed its 180th tick, each frame it sends a soul light
 *   (EF_SOULLIGHT, SoulLight's) to the target (the effect's deltaPos.y: the player or another character by account
 *   id) with where it is;
 * - at its second tick the letters S, O, U, L and at its 22nd L, I, N, K (effect\soul_?.tga), white, each ten layers
 *   (Asura's spell);
 * - at its 146th tick its second sound.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: four drawn when the light starts (the client's, used for nothing).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';
import { AsuraLayers } from './Asura.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the light sweeping past the caster */
export class SoulOrbit extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.alpha = 0;
		this.angle = 0;
		/** where it is from the caster, along the screen and up */
		this.along = -30;
		this.up = -40;
		/** the account id of the one it sends its soul lights to */
		this.target = 0;
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} target the account id */
	start(target) {
		this.texture = rt.g_texMgr.Load('effect\\whitelight.tga', 0, 0, 1, 0);
		this.target = target;
		// (the client draws four it never uses)
		for (let n = 0; n < 4; n++) {
			rt.rand();
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const process = ++this.process;
		if (process <= 10) {
			this.alpha = f(this.alpha + 20);
		} else if (process > 170) {
			this.alpha = Math.max(0, f(this.alpha - 5));
		}
		this.angle = Math.min(359, f(f(f(process / 10) / 3) + this.angle));
		const angle = toInt(this.angle);
		this.along = f(f(angle / 6) - 30);
		this.up = f(-f(sine(angle) * 20) - 40);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const shift = vec3(f(this.along * cosine(this.yaw)), this.up, f(this.along * sine(this.yaw)));
		const corners = [45, 135, 225, 315].map(angle => {
			const point = vec3(f(cosine(angle) * f(2.5)), 0, f(sine(angle) * f(2.5)));
			towardScreen(point, this.yaw, this.pitch);
			return vec3(f(point.x + shift.x), f(point.y + shift.y), f(point.z + shift.z));
		});
		// shown only while its first corner is above the ground
		if (corners[0].y > 0) {
			return;
		}
		if (this.process < 180) {
			this.sendLight(shift);
		}
		const placed = corners.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)));
		teiRect(this, placed, toInt(this.alpha), [125, 125, 255], ADDED, out);
	}

	/** a soul light on the target, told where the light is */
	sendLight(shift) {
		const scene = rt.g_modeMgr.GetGameMode().scene;
		const actor =
			rt.g_session.m_aid === this.target ? scene.player : scene.GetGameActorByAID(toUint32(this.target));
		const light = actor ? actor.LaunchEffect(EF.EF_SOULLIGHT, vec3(0, 0, 0), 0) : null;
		if (light) {
			light.SendMsg(null, 14, 0, vec3(shift.x, shift.y, shift.z), 0, 0, 0, 0);
		}
	}
}

/** the letters: S, O, U, L, then L, I, N, K */
const WORDS = [
	['l', 'u', 'o', 's'],
	['k', 'n', 'i', 'l']
];

/** the master: keeps to the caster; its light at its first frame, its words at its second and 22nd */
export class SoulLinkEffect extends Effect {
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
		const tick = this.state.stateCnt;
		if (tick === 0 || tick === 145) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				tick === 0 ? 'effect\\T_\xc4\xb3\xbd\xba\xc6\xc3.wav' : 'effect\\T_\xbf\xb5\xc8\xa5.wav',
				f(at.x - player.x),
				tick === 0 ? 0 : -50,
				f(at.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (tick === 0) {
			this.launch(PP.PP_SOULLINK, SoulOrbit).start(this.state.deltaPos.y);
		}
		if (tick === 1 || tick === 21) {
			const second = tick === 21;
			const letters = WORDS[second ? 1 : 0].map(letter => `effect\\soul_${letter}.tga`);
			this.launch(PP.PP_ASURACASTING, AsuraLayers).spell(letters, second);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

registerRagEffect(EF.EF_SOULLINK, SoulLinkEffect);
