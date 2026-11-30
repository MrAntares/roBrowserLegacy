/**
 * Utils/TargetCycle.js
 *
 * Pure helper for the optional mouse-wheel targeting (Controls/WheelTarget.js).
 * No imports, so it can be unit tested on its own.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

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
