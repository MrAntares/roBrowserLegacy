/**
 * Controls/ExtraControlsMath.js
 *
 * Pure helpers for the optional keyboard and mouse controls (WASD walk and
 * mouse-wheel targeting). No imports, so they can be unit tested on their own.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * Key id -> direction on screen (x right, y up), before the camera rotation.
 * W, A, S, D
 */
export const WALK_KEYS = Object.freeze({
	87: Object.freeze([0, 1]),
	65: Object.freeze([-1, 0]),
	83: Object.freeze([0, -1]),
	68: Object.freeze([1, 0])
});

/**
 * Is the key id one of the walk keys?
 *
 * @param {number} keyId
 * @return {boolean}
 */
export function isWalkKey(keyId) {
	return Object.prototype.hasOwnProperty.call(WALK_KEYS, keyId);
}

/**
 * Direction for the keys being held. Opposite keys cancel out and two
 * neighbours make a diagonal.
 *
 * @param {Iterable<number>} heldKeys key ids being held
 * @return {Array<number>|null} [x, y] or null when the keys cancel out
 */
export function getWalkVector(heldKeys) {
	let x = 0;
	let y = 0;

	for (const keyId of heldKeys) {
		if (isWalkKey(keyId)) {
			x += WALK_KEYS[keyId][0];
			y += WALK_KEYS[keyId][1];
		}
	}

	x = Math.sign(x);
	y = Math.sign(y);

	return x || y ? [x, y] : null;
}

/**
 * Next target in a list ordered nearest first.
 * Without a current target in the list, the nearest one is picked.
 *
 * @param {Array<number>} gids candidate GIDs, nearest first
 * @param {number|null} currentGID GID of the current target
 * @param {number} step 1 for the next one, -1 for the previous one
 * @return {number|null} the GID to target, or null without candidates
 */
export function getCycledTarget(gids, currentGID, step) {
	const count = gids.length;
	if (!count) {
		return null;
	}

	const index = gids.indexOf(currentGID);
	if (index < 0) {
		return gids[0];
	}

	return gids[(((index + (step < 0 ? -1 : 1)) % count) + count) % count];
}
