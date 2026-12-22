/**
 * UI/Components/NpcMenu/DraggedPlace.js
 *
 * Saves where the player drags the NPC dialog and menu to.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * Save a window's place when a drag of it ends. Other moves are not saved:
 * being pushed back inside a small screen, or Item Reform moving the dialog
 * with the pointer.
 *
 * @param {HTMLElement} host
 * @param {{x: ?number, y: ?number, save: function}} preferences
 * @return {function} ends a drag still going, for when the window closes
 */
export function saveDraggedPlace(host, preferences) {
	let from = null;
	const place = () => ({ x: parseInt(host.style.left, 10), y: parseInt(host.style.top, 10) });

	const start = event => {
		if (event.type === 'touchstart' || event.button === 0) {
			from = place();
		}
	};
	const end = () => {
		if (!from) {
			return;
		}
		const { x, y } = place();
		if (x !== from.x || y !== from.y) {
			preferences.x = x;
			preferences.y = y;
			preferences.save();
		}
		from = null;
	};

	host.addEventListener('mousedown', start, true);
	host.addEventListener('touchstart', start, { capture: true, passive: true });
	window.addEventListener('mouseup', end, true);
	window.addEventListener('touchend', end, true);
	return end;
}
