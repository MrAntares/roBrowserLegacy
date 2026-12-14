/**
 * Renderer/Effects/Client/ShowEffect.js
 *
 * The client's CShowEffect (EF_SHOW_EFFECT 2375), from its ShowEffect.cpp: no picture of its own, it keeps the
 * effects a server's "show effect" adds to its character, one per tag, and takes them off again.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port of
 * the class (tests/renderer/ShowEffectDiff.test.js).
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';

/** the message that takes a tagged effect off an actor (CGameActor::SendMsg) */
const MSG_REMOVE_TAGGED_EFFECT = 159;

/** the game actor with this id in the scene, or null */
function findActor(aid) {
	const mode = rt.g_modeMgr.GetGameMode();
	const scene = mode && mode.scene;
	return scene ? scene.GetGameActorByAID(aid) : null;
}

/**
 * Show Effect (CShowEffect): its effects, as the client's std::map from tag to effect id ({ first: tag, second:
 * id }, in tag order). Add puts an effect on the character under a tag (an effect of its own, or the
 * character's tagged one), unless the tag is taken or the character has that effect already; Remove takes a
 * tag's effect off; Close takes them all off (the character's, or the effect lists' if it has gone).
 */
export class ShowEffect extends CEffect {
	constructor() {
		super(0);
		this.effects = [];
	}

	/** where a tag is (its index), or the end */
	indexOf(tag) {
		return rt.mapFind(this.effects, tag);
	}

	Add(tag, effectId) {
		const aid = this.actor;
		if (this.indexOf(tag) !== this.effects.length || rt.g_effectMgr.Find(aid, effectId)) {
			return;
		}
		if (!rt.g_effectMgr.Spawn(aid, effectId, vec3(), 0, -1, 0, tag)) {
			const mode = rt.g_modeMgr.GetGameMode();
			if (!mode) {
				return;
			}
			const world = mode.scene;
			const target = rt.g_session.m_aid === aid ? world.player : world.GetGameActorByAID(aid);
			if (!target || !target.LaunchTaggedEffect(effectId, tag)) {
				return;
			}
		}
		rt.mapAt(this.effects, tag, () => 0).second = effectId;
	}

	Remove(tag) {
		if (this.indexOf(tag) === this.effects.length) {
			return;
		}
		const target = findActor(this.actor);
		if (!target) {
			return;
		}
		const effectId = rt.mapAt(this.effects, tag, () => 0).second;
		target.SendMsg(target, MSG_REMOVE_TAGGED_EFFECT, tag, effectId >>> 0, 0, 0, 0, 0);
		rt.mapErase(this.effects, tag);
	}

	Count() {
		return this.effects.length;
	}

	Close() {
		if (this.effects.length === 0) {
			return;
		}
		const aid = this.actor;
		const target = findActor(aid);
		for (const { first: tag, second: effectId } of this.effects) {
			if (target) {
				target.SendMsg(null, MSG_REMOVE_TAGGED_EFFECT, tag, effectId >>> 0, 0, 0, 0, 0);
			} else if (rt.g_effectMgr.HasAllocator(effectId)) {
				rt.g_effectMgr.Retire(aid, tag, effectId);
			}
		}
		this.effects.length = 0;
	}
}

registerAllocator(EF.EF_SHOW_EFFECT, ShowEffect);
