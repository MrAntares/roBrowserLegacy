/**
 * Renderer/Entity/EntityDropEffect.js
 *
 * Helper to manage entity's drop effect
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Bastien Bruant
 */

import EffectConst from 'DB/Effects/EffectConst.js';
import Altitude from 'Renderer/Map/Altitude.js';

// ItemDropGrade (Item.h): 1=BLUE, 2=YELLOW, 3=PURPLE, 4=GREEN, 5=RED
const gradeDropEffects = [
	null,
	EffectConst.DROPEFFECT_BLUE,
	EffectConst.DROPEFFECT_YELLOW,
	EffectConst.DROPEFFECT_PURPLE,
	EffectConst.DROPEFFECT_GREEN,
	EffectConst.DROPEFFECT_RED
];
const allGradeEffects = gradeDropEffects.filter(Boolean);

/**
 * DropEffect class — item drop visual column light effect (cards, rare items)
 *
 * @class DropEffect
 * @property {boolean} isLoaded Whether drop effect is currently active
 * @property {number[]} effectIds Effect IDs currently spawned for this entity
 * @property {Entity} entity Target dropped item entity
 */
class DropEffect {
	constructor(entity) {
		this.isLoaded = false; // to avoid duplicate drop effects
		this.effectIds = [];
		this.entity = entity; // reference to attached entity
	}

	/**
	 * Spawn a single drop effect at the entity's ground position.
	 *
	 * @param {object} effectManager
	 * @param {number} effectId
	 */
	_spawn(effectManager, effectId) {
		const [x, y, z] = this.entity.position;
		effectManager.spam({
			ownerAID: this.entity.GID,
			// on the ground under the item. The client's effect (CItem: the item's x and z at the terrain's
			// height, Item.cpp) starts there itself; roBrowser's .str rows are lowered from the falling item
			position: effectManager.isClientEffect(effectId) ? [x, y, Altitude.getCellHeight(x, y)] : [x, y, z - 7.5],
			effectId,
			persistent: true
		});
		this.effectIds.push(effectId);
	}

	/**
	 * Show drop effect (matches CItem::SendMsg in rodecomp Item.cpp:
	 * itemInfo.EffectID when > 0, plus grade pillar for grades 1..5).
	 *
	 * @param {object} effectManager
	 * @param {number} dropEffectMode - packet grade (0 = none, 1..5 = pillar color)
	 * @param {number|null} [itemEffectId] - itemInfo.lub EffectID if present
	 */
	load(effectManager, dropEffectMode, itemEffectId = null) {
		// TODO the dropEffectMode 0 means that we need to get the EffectID from the lua file
		// Right now, it's only used for cards and they all have the pink drop effect.
		// But we should load the EffectID from ItemInfo.lua when we implement it.
		const hasItemEffect = typeof itemEffectId === 'number' && itemEffectId > 0;
		const gradeEffect =
			Number.isInteger(dropEffectMode) && dropEffectMode >= 1 && dropEffectMode <= 5
				? gradeDropEffects[dropEffectMode]
				: null;

		if (!hasItemEffect && !gradeEffect) {
			return;
		}

		// check if entity is visible
		if (this.entity.isVisible()) {
			// drop effect is already loaded
			if (!this.isLoaded) {
				// add drop effect
				const [x, y, z] = this.entity.position;
				effectManager.spam({
					ownerAID: this.entity.GID,
					// on the ground under the item. The client's effect (the item's x and z at the terrain's
					// height) starts there itself; roBrowser's .str rows are lowered from the falling item
					position: effectManager.isClientEffect(effect)
						? [x, y, Altitude.getCellHeight(x, y)]
						: [x, y, z - 7.5],
					effectId: effect,
					persistent: true
				});
				// set flag to avoid duplicate drop effects
				this.isLoaded = true;
			}
		} else {
			// remove drop effect if entity is invisible
			this.remove(effectManager);
			return;
		}

		if (this.isLoaded) {
			return;
		}

		if (hasItemEffect) {
			this._spawn(effectManager, itemEffectId);
		}
		if (gradeEffect && gradeEffect !== itemEffectId) {
			this._spawn(effectManager, gradeEffect);
		}

		this.isLoaded = this.effectIds.length > 0;
	}

	/**
	 * Hide drop effect
	 */
	remove(effectManager) {
		const ids = this.effectIds.length > 0 ? [...this.effectIds] : allGradeEffects;
		// remove drop effects
		effectManager.remove(null, this.entity.GID, ids);
		// free drop effect - needs to be separate to avoid circular dependency
		this.free();
	}

	/**
	 * Hide drop effect
	 */
	free() {
		// reset flag to allow drop effect to be loaded
		this.isLoaded = false;
		this.effectIds.length = 0;
	}
}
/**
 * Export
 */
export default function init() {
	this.dropEffect = new DropEffect(this);
}
