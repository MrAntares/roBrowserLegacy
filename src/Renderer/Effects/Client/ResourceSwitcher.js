/**
 * Renderer/Effects/Client/ResourceSwitcher.js
 *
 * The client's EffectResourceSwitcher (EffectResourceSwitcher.cpp: EF_KR_ICE_PILLAR_LOOP 2472 and its floor
 * 2473): no picture of its own. SetNames spawns the first named effect on its actor (Ice Pillar's loop); Start
 * ends that effect's loop, and once it has played out the second named effect (the pillar's end) is spawned
 * where the actor stood, an effect of no actor. It lives while the effect it holds does.
 *
 * Written for roBrowser to do what the official client does.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3, vcopy } from '../RagEffect/CppRuntime.js';

/** CEZ2STREffectMgr::EffectId: a named effect's id, -1 when ez2streffect.bson has none */
function effectId(name) {
	return rt.g_state.g_ez2strEffectMgr.EffectId(name);
}

export class ResourceSwitcher extends CEffect {
	constructor() {
		super(EF.EF_NONE);
		this.active = 0;
		this.effect = null;
		this.spawnPosition = vec3(0.0, 0.0, 0.0);
		this.sourceName = '';
		this.targetName = '';
	}

	/** the named effects taken off its actor (the destructor's) */
	RetireEffects() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		if (this.sourceName) {
			rt.g_effectMgr.Retire(actor.render.accountId, effectId(this.sourceName));
		}
		if (this.targetName) {
			rt.g_effectMgr.Retire(actor.render.accountId, effectId(this.targetName));
		}
	}

	Close() {
		this.RetireEffects();
	}

	/** the held effect's loop ends; its end follows once it has played out (OnProcess) */
	Start() {
		if (this.effect) {
			this.active = 1;
			this.effect.EndLoop(1);
		}
	}

	/** the first effect spawned on the actor, which the second follows; where the actor stands is kept */
	SetNames(source, target) {
		if (!source || !target) {
			return;
		}
		this.sourceName = source;
		this.targetName = target;
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		this.effect = rt.g_effectMgr.Spawn(
			actor.render.accountId,
			effectId(this.sourceName),
			vec3(0.0, 0.0, 0.0),
			0,
			-1,
			0,
			0
		);
		this.spawnPosition = vcopy(actor.render.position);
	}

	IsAlive() {
		if (!this.effect) {
			return false;
		}
		if (this.effect.retained) {
			return true;
		}
		return !this.effect.IsFinished();
	}

	/** once started and the held effect has played out: the second effect where the actor stood */
	OnProcess() {
		if (!this.effect || !this.active || !this.effect.IsFinished()) {
			return;
		}
		const previous = this.effect;
		this.sourceName = this.targetName;
		this.targetName = '';
		this.effect = rt.g_effectMgr.Spawn(0, effectId(this.sourceName), this.spawnPosition, 0, -1, 0, 0);
		this.active = 0;
		if (previous) {
			previous.EndLoop(0);
		}
	}

	SetDelay(delay) {
		if (this.effect) {
			this.effect.SetDelay(delay);
		}
	}
}

registerAllocator(EF.EF_KR_ICE_PILLAR_LOOP, ResourceSwitcher);
registerAllocator(EF.EF_KR_ICE_PILLAR_LOOP_BOTTOM, ResourceSwitcher);
