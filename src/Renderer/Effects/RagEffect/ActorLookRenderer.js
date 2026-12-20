/**
 * @module Renderer/Effects/RagEffect/ActorLookRenderer
 *
 * What converted effects do to actors, drawn with roBrowser's entities:
 *
 * - tints: an effect's SetColor / AM_CHANGE_COLOR lands in the entity's
 *   _effectTint (RagEffectRenderer bindTint); as the client does for players and NPCs
 *   each tick, the colour steps back to white by 8 a tick
 *   (ModifyArgb(8, 8, 8, 8)) unless it is locked (colorLocked).
 * - afterimages (Afterimage.js): a frozen copy of the actor's entity (body,
 *   head, weapon, shield: the client's copies drop headgear and robe),
 *   tinted with the object's colour, ticked by its OnProcess until it ends.
 *
 * Both run on the client's 60 Hz clock from the entity's own render call, so
 * they go on after the effect that started them has ended.
 */

import Entity from 'Renderer/Entity/Entity.js';
import EntityManager from 'Renderer/EntityManager.js';
import { RAG_TICK_MS, toRoBrowserUnits } from './RagEffectRenderer.js';

/** most ticks caught up in one frame */
const MAX_CATCH_UP = 30;

const WHITE = 0xffffffff;

/** ids of the copies: below any server id */
let _nextGid = -0x40000000;

/**
 * Run `step` once per client tick elapsed, from the entity's render call
 *
 * @param {Entity} entity
 * @param {function(): boolean} step false ends it (the entity's own render is restored)
 * @param {function()} [before] each frame, after the ticks, before the entity draws
 */
function driveFromRender(entity, step, before) {
	const base = entity.render;
	let last = Date.now();
	entity.render = function renderDriven(modelView, projection) {
		const now = Date.now();
		let due = Math.floor((now - last) / RAG_TICK_MS);
		last = due > MAX_CATCH_UP ? now : last + due * RAG_TICK_MS;
		due = Math.min(due, MAX_CATCH_UP);
		while (due-- > 0) {
			if (!step()) {
				entity.render = base;
				if (entity.isAfterimage) {
					// EntityManager drops it next frame
					entity.remove_tick = now - 1;
					entity.remove_delay = 0;
					return undefined;
				}
				break;
			}
		}
		if (before && entity.render === renderDriven) {
			before();
		}
		return base.call(this, modelView, projection);
	};
}

/**
 * An effect changed the actor's colour: step it back to white as the client does
 *
 * @param {object} actor the effect actor of a roBrowser entity
 */
export function fadeTint(actor) {
	const entity = actor.entity;
	if (!entity || entity._tintFading || typeof entity.render !== 'function') {
		return;
	}
	entity._tintFading = true;
	const tinted = () => actor.render.colorLocked !== 0 || actor.render.color >>> 0 !== WHITE;
	driveFromRender(entity, () => {
		if (tinted()) {
			actor.ModifyArgb(8, 8, 8, 8);
		}
		// white and unlocked: the entity's own render comes back
		const going = tinted();
		if (!going) {
			entity._tintFading = false;
		}
		return going;
	});
}

/** the object's colour as the copy's tint */
function applyTint(ghost, object) {
	const channels = object.render.colorChannels;
	const tint = ghost._effectTint;
	tint[0] = channels.red / 255;
	tint[1] = channels.green / 255;
	tint[2] = channels.blue / 255;
	tint[3] = object.drawn ? channels.alpha / 255 : 0;
	ghost.recalculateBlendingColor();
}

/** the look of the source entity, standing still at its current frame */
function copyLook(ghost, source) {
	ghost.objecttype = source.objecttype;
	ghost.sex = source.sex;
	ghost.job = source.job;
	ghost.bodypalette = source.bodypalette;
	ghost.head = source.head;
	ghost.headpalette = source.headpalette;
	ghost.weapon = source.weapon;
	ghost.shield = source.shield;
	ghost.direction = source.direction;
	ghost.headDir = source.headDir;
	ghost.setAction({ action: source.action, frame: 0, play: false, repeat: false });
	Object.assign(ghost.animation, source.animation, { next: false, save: false });
	if (source.walk && ghost.walk) {
		ghost.walk.dist = source.walk.dist;
	}
	// the copy keeps the source's time into its animation
	return Date.now() - source.animation.tick;
}

/**
 * An afterimage joins the world's objects: draw it with a copy of its source's entity
 *
 * @param {object} object Afterimage.js object
 */
export function addWorldObject(object) {
	const ghost = new Entity();
	ghost.GID = _nextGid--;
	ghost.isAfterimage = true;
	ghost.hideShadow = true;
	const position = toRoBrowserUnits(object.render.position);
	ghost.position[0] = position[0];
	ghost.position[1] = position[1];
	ghost.position[2] = position[2];

	const source = object.source && object.source.entity;
	let frozen = null;
	if (object.drawn && source) {
		frozen = copyLook(ghost, source);
	} else if (object.drawn && object.job >= 0) {
		// A hallucination plant: a monster sprite, standing
		ghost.objecttype = Entity.TYPE_MOB;
		ghost.job = object.job;
		ghost.setAction({ action: ghost.ACTION.IDLE, frame: 0, play: false, repeat: false });
	} else {
		ghost.objecttype = Entity.TYPE_EFFECT;
	}
	object.entity = ghost;
	applyTint(ghost, object);

	driveFromRender(
		ghost,
		() => object.OnProcess(),
		() => {
			applyTint(ghost, object);
			if (frozen !== null) {
				ghost.animation.tick = Date.now() - frozen;
			}
		}
	);
	EntityManager.add(ghost);
}
