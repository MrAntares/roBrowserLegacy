/**
 * @module Renderer/Effects/RagEffect/ClientEffectRenderer
 *
 * Plays one effect of the client's effect family (ClientEffect.js: the max
 * level auras) on an entity through roBrowser's EffectManager: spawned as
 * the client spawns it, ticked on the client's 60 Hz clock as
 * it updates it, drawn as it renders it. Its quads go to the same
 * queue as the converted rag effects (PrimRenderQueue).
 */

import { effectLists } from './ClientEffect.js';
// the max level auras are drawn by roBrowser's own
import '../Client/AllClientEffects.js';
import RagEffectRenderer, { RAG_TICK_MS, toClientUnits } from './RagEffectRenderer.js';
import { initQueue, clearQueues } from './PrimRenderQueue.js';

const MAX_CATCH_UP = 4;

/** the effects ticked this frame, drawn by afterRender (drawTicked) */
const _ticked = new Set();

/**
 * The client keeps its active effects in a map of lists keyed by actor, so it draws actor by actor in
 * ascending id order (the effects at a map point, actor 0, first), each actor's in spawn order. Their quads go to
 * one queue in that order: Abyss Strike's ground (actor 0) lies under a 4th job's level aura in Ragexe, where
 * drawing in spawn order put it on top.
 */
function drawTicked() {
	if (!_ticked.size) {
		return;
	}
	const actors = [...effectLists.active.keys()].sort((a, b) => (a | 0) - (b | 0));
	for (const actor of actors) {
		for (const effect of effectLists.active.get(actor)) {
			if (_ticked.delete(effect)) {
				effect.UpdateVisibility();
			}
		}
	}
	// an effect listed nowhere (retired on its last tick) is not drawn, as Render never sees it
	_ticked.clear();
}

export default class ClientEffectRenderer {
	/**
	 * @param {object} Params EffectManager parameters: Init.ownerAID, Inst.effectID, Inst.position
	 */
	constructor(Params) {
		this.aid = Params.Init.ownerAID;
		this.effectId = Number(Params.Inst.effectID);
		this.startTick = Params.Inst.startTick;
		this.ticks = 0;
		// a map's effect gives the record's point in client units
		const position = Params.Inst.clientPosition || toClientUnits(Params.Inst.position);
		// the source actor the client's spawn hands to the effect (EF_SHIELD_SHOOTING's target)
		// and the frame (the effect's level, set before Open: the Climax effect picks its bottom by it)
		// and the instance SetEffectInstance gives (a costume's footprints: the FootPrintEffectTable row)
		this.effect = effectLists.Spawn(
			this.aid,
			this.effectId,
			position,
			Params.Init.sourceActor || 0,
			Params.Init.frame ?? -1,
			Params.Init.reuse || 0,
			Params.Init.instance || 0
		);
		if (!this.effect) {
			this.needCleanUp = true;
		} else if (typeof Params.Init.spiritNum === 'number' && typeof this.effect.SetCount === 'function') {
			// the spirit spheres' count (ZC_SPIRITS), as the client sets it on the actor
			this.effect.SetCount(Params.Init.spiritNum);
		}
		// the client's spawn hands back a retained effect that is already running; the client ticks each
		// listed effect once, so the renderer that owns it keeps ticking it and this one goes away
		this.spawned = this.effect;
		if (this.effect) {
			const owner = this.effect.ownerRenderer;
			if (owner && owner !== this && owner.effect === this.effect) {
				this.effect = null;
				this.needCleanUp = true;
			} else {
				this.effect.ownerRenderer = this;
			}
		}
	}

	init() {
		this.ready = true;
	}

	free() {
		this.ready = false;
		if (this.effect) {
			effectLists.Retire(this.effect);
			this.effect = null;
		}
	}

	render(gl, tick) {
		// retired by the client code: it is closed, no more ticks
		if (this.effect && this.effect.retiredFromList) {
			this.effect = null;
		}
		if (!this.effect) {
			this.needCleanUp = true;
			return;
		}
		if (tick < this.startTick) {
			return;
		}
		const target = Math.floor((tick - this.startTick) / RAG_TICK_MS) + 1;
		const due = Math.min(target, this.ticks + MAX_CATCH_UP);
		const discarded = target > due;
		while (this.ticks < due) {
			this.ticks++;
			// the client's update: an effect whose actor is gone retires
			if (!this.effect.IsAlive()) {
				this.needCleanUp = true;
				return;
			}
			this.effect.Update(this.aid);
		}
		if (discarded) {
			// a long stall (hidden tab): align clock to completed ticks so the next frame resumes cleanly
			this.startTick = tick - (this.ticks - 1) * RAG_TICK_MS;
		}
		_ticked.add(this.effect);
	}

	static init(gl) {
		initQueue(gl);
		this.ready = true;
		this.renderBeforeEntities = true;
	}

	static free() {
		clearQueues();
		this.ready = false;
	}

	static beforeRender(gl, modelView, projection, fog) {
		RagEffectRenderer.beforeRender(gl, modelView, projection, fog);
	}

	static afterRender(gl) {
		drawTicked();
		RagEffectRenderer.afterRender(gl);
	}
}

/** before EffectManager adds the first one (it reads this then): see init */
ClientEffectRenderer.renderBeforeEntities = true;

/**
 * Effects of the family spawned on no actor and ticked together: a map's new clouds (the map's clouds),
 * hundreds of clouds, through one EffectManager entry
 */
export class ClientEffectGroupRenderer extends ClientEffectRenderer {
	/**
	 * @param {object} Params EffectManager parameters: Inst.effects, the spawned effects; Inst.startTick
	 */
	constructor(Params) {
		super({ Init: { ownerAID: 0 }, Inst: { effectID: 0, startTick: Params.Inst.startTick, position: [0, 0, 0] } });
		this.effects = Params.Inst.effects;
		this.needCleanUp = !this.effects.length;
	}

	free() {
		this.ready = false;
		for (const effect of this.effects) {
			effectLists.Retire(effect);
		}
		this.effects = [];
	}

	render(gl, tick) {
		if (!this.effects.length) {
			this.needCleanUp = true;
			return;
		}
		if (tick < this.startTick) {
			return;
		}
		const target = Math.floor((tick - this.startTick) / RAG_TICK_MS) + 1;
		const due = Math.min(target, this.ticks + MAX_CATCH_UP);
		const discarded = target > due;
		while (this.ticks < due) {
			this.ticks++;
			for (const effect of this.effects) {
				effect.Update(0);
			}
		}
		if (discarded) {
			this.startTick = tick - (this.ticks - 1) * RAG_TICK_MS;
		}
		for (const effect of this.effects) {
			_ticked.add(effect);
		}
	}
}
