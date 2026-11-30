/**
 * Controls/WheelTarget.js
 *
 * Optional mouse-wheel targeting (Shortcut Settings > Keyboard, off by default).
 *
 * The wheel over the map moves the attack target through the monsters around
 * the player, nearest first. The attack goes through Entity.onFocus(), the
 * same path as a click on the monster. Ctrl + wheel keeps zooming the camera.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import ControlsSettings from 'Preferences/Controls.js';
import { getCycledTarget } from 'Utils/ExtraControlsMath.js';

/**
 * Monsters further than this (in cells) are not candidates
 */
const RANGE = 15;

/**
 * Touchpads send many wheel events for one swipe
 */
const WHEEL_DELAY = 150;

let _lastWheel = 0;

/**
 * Monsters around the player, nearest first
 *
 * @param {Entity} player
 * @return {Array<number>} GIDs
 */
function getCandidates(player) {
	const Entity = player.constructor;
	const x = player.position[0];
	const y = player.position[1];
	const list = [];

	EntityManager.forEach(entity => {
		if (entity.objecttype !== Entity.TYPE_MOB || entity.action === entity.ACTION.DIE || entity.remove_tick !== 0) {
			return;
		}

		const dx = entity.position[0] - x;
		const dy = entity.position[1] - y;
		const distance = dx * dx + dy * dy;

		if (distance <= RANGE * RANGE) {
			list.push({ gid: entity.GID, distance: distance });
		}
	});

	list.sort((a, b) => a.distance - b.distance || a.gid - b.gid);

	return list.map(item => item.gid);
}

/**
 * Target and attack the next monster
 *
 * @param {number} step 1 for the next one, -1 for the previous one
 */
function cycle(step) {
	const player = Session.Entity;
	if (!player) {
		return;
	}

	const focus = EntityManager.getFocusEntity();
	const gid = getCycledTarget(getCandidates(player), focus ? focus.GID : null, step);
	const target = gid === null ? null : EntityManager.get(gid);

	if (!target) {
		return;
	}

	// The only candidate is already the target: attack it again, as a new
	// click on it does (an attack refused for weight or reach can be retried)
	if (target === focus) {
		target.onFocus();
		return;
	}

	if (focus) {
		focus.onFocusEnd();
		EntityManager.setFocusEntity(null);
	}

	Session.moveAction = null;
	Session.autoFollow = false;

	target.onFocus();
	EntityManager.setFocusEntity(target);
}

/**
 * Wheel over the map
 *
 * @param {WheelEvent} event
 * @return {boolean} true if the wheel was used for targeting
 */
function onWheel(event) {
	if (!ControlsSettings.wheelTarget) {
		return false;
	}

	// Ctrl + wheel zooms the camera, not the page
	if (event.ctrlKey) {
		event.preventDefault();
		return false;
	}

	// Touch targeting only marks the monster, it never attacks: keep the zoom
	if (event.shiftKey || event.altKey || !Session.Entity || Session.TouchTargeting) {
		return false;
	}

	event.preventDefault();

	const now = Date.now();
	if (!event.deltaY || now - _lastWheel < WHEEL_DELAY) {
		return true;
	}
	_lastWheel = now;

	cycle(event.deltaY > 0 ? 1 : -1);
	return true;
}

export default {
	onWheel: onWheel,
	cycle: cycle
};
