/**
 * Renderer/Effects/Rag/LinkParticle.js
 *
 * The links' soul lights (EF_LINKPARTICLE, EF_LINKPARTICLE2), 2 ids (CRagEffect's TexturedTumbleOrb, its
 * PP_SPIRAL_FADE primitive moved by PrimSpiralFade and "drawn" by RenderLaunchEffects).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LinkParticleDiff.test.js checks every
 * id against the reference port of its CRagEffect case, frame by frame, with the soul lights it sends.
 *
 * Nothing is drawn by the spiral itself: it is a point 25 up circling the caster a turn every 60 ticks (EF_LINKPARTICLE2
 * has two, one each way), 5 out and a twentieth further each tick (to the whole unit). While it has not passed its
 * 300th tick and is "seen" (its alpha, coming in over 10 ticks and fading 5 a tick after its 270th tick, or after its
 * 90th for EF_LINKPARTICLE2, is not 0), each frame it sends a soul light to the target (the effect's deltaPos.y: the player or another character by
 * account id) with where it is: EF_SOULLIGHT2 (EF_LINKPARTICLE2's EF_SOULLIGHT3).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: four drawn when each spiral starts (the client's, used for nothing).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's spiral kinds: 0 (EF_LINKPARTICLE's), 1 (turning back) and 2 */
const BACK = 1;

/** the point circling the caster */
export class LinkSpiral extends Primitive {
	constructor() {
		super();
		this.kind = 0;
		this.process = 0;
		this.alpha = 0;
		this.radius = 5;
		this.at = vec3(0, 0, 0);
		/** the account id of the one it sends its soul lights to */
		this.target = 0;
	}

	/**
	 * @param {number} kind
	 * @param {number} target the account id
	 */
	start(kind, target) {
		this.kind = kind;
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
		if (rt.g_updateTick === 0) {
			return true;
		}
		const process = ++this.process;
		if (process <= 10) {
			this.alpha = f(this.alpha + 20);
		} else if (process > (this.kind >= 1 ? 90 : 270)) {
			this.alpha = Math.max(0, f(this.alpha - 5));
		}
		this.radius = f(this.radius + f(0.05));
		const radius = toInt(this.radius);
		const phase = this.kind === BACK ? 60 - (process % 60) : process % 60;
		this.at = vec3(f(radius * sine(6 * phase)), -25, f(radius * cosine(6 * phase)));
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** its soul light, each frame it is drawn */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		// (the client also asks that the top corner of its square, 2.5 across, be under the ground's height; at 25 up
		// it always is)
		if (this.process >= 300 || this.alpha <= 0) {
			return;
		}
		const scene = rt.g_modeMgr.GetGameMode().scene;
		const actor =
			rt.g_session.m_aid === this.target ? scene.player : scene.GetGameActorByAID(toUint32(this.target));
		const id = this.kind === 0 ? EF.EF_SOULLIGHT2 : EF.EF_SOULLIGHT3;
		const light = actor ? actor.LaunchEffect(id, vec3(0, 0, 0), 0) : null;
		if (light) {
			light.SendMsg(null, 14, 0, vec3(this.at.x, this.at.y, this.at.z), 0, 0, 0, 0);
		}
	}
}

/** per id: its spirals' kinds */
const LINKS = new Map([
	[EF.EF_LINKPARTICLE, [0]],
	[EF.EF_LINKPARTICLE2, [2, BACK]]
]);

/** the master: keeps to the caster, and starts its spirals at its first tick */
export class LinkParticleEffect extends Effect {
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
			for (const kind of LINKS.get(this.state.type)) {
				const spiral = this.LaunchEffectPrim(PP.PP_SPIRAL_FADE, vec3(0, 0, 0), LinkSpiral);
				this.state.currentPrimitive = spiral;
				spiral.state.renderFlag = 1 | 4;
				spiral.state.duration = this.state.duration;
				spiral.start(kind, this.state.deltaPos.y);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const LINK_IDS = [...LINKS.keys()];

for (const id of LINK_IDS) {
	registerRagEffect(id, LinkParticleEffect);
}
