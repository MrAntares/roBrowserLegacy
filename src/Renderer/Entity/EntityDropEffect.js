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

const dropEffects = [
	EffectConst.DROPEFFECT_PINK,
	EffectConst.DROPEFFECT_BLUE,
	EffectConst.DROPEFFECT_YELLOW,
	EffectConst.DROPEFFECT_PURPLE,
	EffectConst.DROPEFFECT_GREEN,
	EffectConst.DROPEFFECT_RED
];

/**
 * DropEffect class — item drop visual column light effect (cards, rare items)
 *
 * @class DropEffect
 * @property {boolean} isLoaded Whether drop effect is currently active
 * @property {Entity} entity Target dropped item entity
 */
class DropEffect {
	constructor(entity) {
		this.isLoaded = false; // to avoid duplicate drop effects
		this.entity = entity; // reference to attached entity
	}

	/**
	 * Show drop effect
	 */
	load(effectManager, dropEffectMode) {
		// TODO the dropEffectMode 0 means that we need to get the EffectID from the lua file
		// Right now, it's only used for cards and they all have the pink drop effect.
		// But we should load the EffectID from ItemInfo.lua when we implement it.
		const effect = dropEffects[dropEffectMode];

		// check if drop effect is valid
		if (!effect) {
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
					// on the ground under the item. The client's effect (CItem: the item's x and z at the terrain's
					// height, Item.cpp) starts there itself; roBrowser's .str rows are lowered from the falling item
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
		}
	}

	/**
	 * Hide drop effect
	 */
	remove(effectManager) {
		// remove drop effects
		effectManager.remove(null, this.entity.GID, dropEffects);
		// free drop effect - needs to be separate to avoid circular dependency
		this.free();
	}

	/**
	 * Hide drop effect
	 */
	free() {
		// reset flag to allow drop effect to be loaded
		this.isLoaded = false;
	}
}
/**
 * Export
 */
export default function init() {
	this.dropEffect = new DropEffect(this);
}
