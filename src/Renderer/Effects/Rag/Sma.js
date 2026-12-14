/**
 * Renderer/Effects/Rag/Sma.js
 *
 * The comets' trails (EF_SMA, EF_STIN3, EF_SMA_BLACK), 3 ids (CRagEffect's SMA, its PP_SMA primitive moved by
 * PrimSMA and "drawn" by RenderSMA3).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SmaDiff.test.js checks every id
 * against the reference port of its CRagEffect case, frame by frame, with the effects it launches and its sound.
 *
 * Nothing is drawn by the trail itself: it is a point starting 10 above the caster (plus a random 0 to 4 down) that,
 * from its fourth tick, glides 0.8 a tick towards the effect's target (the effect's deltaPos, on the ground plane, to
 * the nearest degree), launching on the player, where it is:
 * - EF_SMA: a blue ring (EF_SMA2) every 8 ticks, from its third, told its tick and whether it is a sixteenth one
 *   (EF_SMA2's deltaPos2: the tick, 0 on every sixteenth and 1 on the others, 0);
 * - EF_STIN3: every frame, the comet's balls of light (EF_SMA3, RisingOrbs'), with its sound at its first tick;
 * - EF_SMA_BLACK: as EF_SMA, its dark rings (EF_SMA_BLACK2).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: four drawn at its first tick (the first for the point's height; the client starts three more trails
 * that launch nothing).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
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

/** per id: what the trail launches, and how often (every frame, or every 8 ticks) */
const TRAILS = new Map([
	[EF.EF_SMA, { launches: EF.EF_SMA2, every: 8 }],
	[EF.EF_STIN3, { launches: EF.EF_SMA3, every: 1, sound: 'effect\\T_\xbf\xa1\xb3\xca\xc1\xf6\xb9\xe6\xc3\xe2.wav' }],
	[EF.EF_SMA_BLACK, { launches: EF.EF_SMA_BLACK2, every: 8 }]
]);

/** the point gliding to the target */
export class SmaTrail extends Primitive {
	constructor() {
		super();
		this.trail = null;
		this.process = -3;
		this.at = vec3(0, 0, 0);
		this.turn = 0;
	}

	/**
	 * @param {object} trail the id's (TRAILS')
	 * @param {object} from the caster's place
	 */
	start(trail, from) {
		this.trail = trail;
		this.at = vec3(from.x, f(f(from.y - 10) + random(5)), from.z);
		// (the client's three other trails' heights)
		for (let n = 0; n < 3; n++) {
			rt.rand();
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (++this.process > 0) {
			if (this.process === 1) {
				const target = this.state.deltaPos;
				const at = this.render.position;
				this.turn = heading(f(target.x - at.x), f(target.z - at.z));
			}
			this.at.x = f(this.at.x + f(f(0.8) * cosine(this.turn)));
			this.at.z = f(this.at.z + f(f(0.8) * sine(this.turn)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** what it launches, each frame it is drawn */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const { launches, every } = this.trail;
		if (this.process % every !== 0) {
			return;
		}
		const effect = rt.g_modeMgr.GetGameMode().scene.player.LaunchEffect(launches, vec3(0, 0, 0), 0);
		if (!effect) {
			return;
		}
		const at = vec3(this.at.x, this.at.y, this.at.z);
		if (every === 1) {
			effect.SendMsg(null, 14, 0, at, 0, 0, 0, 0);
			return;
		}
		effect.SendMsg(null, 14, 0, at, [this.process, this.process % 16 === 0 ? 0 : 1, 0], 0, 0, 0);
	}
}

/** the master: keeps to the caster, and starts the trail at its first tick */
export class SmaEffect extends Effect {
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
			const trail = TRAILS.get(this.state.type);
			if (trail.sound) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				rt.g_soundMgr.PlayWave(trail.sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			}
			const primitive = this.LaunchEffectPrim(PP.PP_SMA, vec3(0, 0, 0), SmaTrail);
			this.state.currentPrimitive = primitive;
			primitive.state.duration = this.state.duration;
			const { deltaPos } = this.state;
			[primitive.state.deltaPos.x, primitive.state.deltaPos.y, primitive.state.deltaPos.z] = [
				deltaPos.x,
				deltaPos.y,
				deltaPos.z
			];
			primitive.render.position.x = at.x;
			primitive.render.position.y = at.y;
			primitive.render.position.z = at.z;
			primitive.start(trail, at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const SMA_IDS = [...TRAILS.keys()];

for (const id of SMA_IDS) {
	registerRagEffect(id, SmaEffect);
}
