/**
 * Controls/KeyboardWalk.js
 *
 * Optional WASD walking (Shortcut Settings > Keyboard, off by default).
 *
 * The keys only walk while no text box has the caret, so with the chat line
 * shut (battle mode) or unfocused. Movement goes through the gamepad's
 * camera-relative step (JoystickCharacterControl.move).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import KEYS from 'Controls/KeyEventHandler.js';
import Events from 'Core/Events.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import ControlsSettings from 'Preferences/Controls.js';
import Character from 'UI/Components/JoystickUI/JoystickCharacterControl.js';
import ShortCutOption from 'UI/Components/ShortCutOption/ShortCutOption.js';
import { isWalkKey, getWalkVector } from 'Controls/ExtraControlsMath.js';

/**
 * Delay between two move requests while a key is held
 */
const STEP_DELAY = 200;

const _held = new Set();
let _timer = null;

/**
 * Can the player take a step right now ?
 *
 * @return {boolean}
 */
function canWalk() {
	const player = Session.Entity;
	if (!player) {
		return false;
	}

	// The mouse only turns a sitting player, it doesn't walk
	if (player.action === player.ACTION.SIT) {
		return false;
	}

	// Talking to an NPC
	if (document.querySelector('#NpcMenu, #NpcBox')) {
		return false;
	}

	return true;
}

/**
 * Walking starts: forget the pending action as a click on the ground does
 */
function onWalkStart() {
	Session.moveAction = null;
	Session.autoFollow = false;

	const focus = EntityManager.getFocusEntity();
	if (focus) {
		focus.onFocusEnd();
		EntityManager.setFocusEntity(null);
	}
}

/**
 * Send a step toward the held direction and schedule the next one
 */
function step() {
	Events.clearTimeout(_timer);
	_timer = null;

	const direction = getWalkVector(_held);
	if (!direction) {
		return;
	}

	if (canWalk()) {
		Character.move(direction[0], direction[1]);
	}

	_timer = Events.setTimeout(step, STEP_DELAY);
}

/**
 * Stop walking and let every key go
 *
 * @param {boolean} stopInPlace ask the server to stop on the current cell
 */
function release(stopInPlace) {
	const wasWalking = _held.size > 0;

	_held.clear();
	Events.clearTimeout(_timer);
	_timer = null;

	if (wasWalking && stopInPlace && canWalk()) {
		Character.move(0, 0);
	}
}

/**
 * Key pressed while no text box has the caret
 *
 * @param {KeyboardEvent} event
 * @return {boolean} true if the key was used to walk
 */
function onKeyDown(event) {
	if (!ControlsSettings.wasdWalk || !isWalkKey(event.which)) {
		return false;
	}

	if (KEYS.ALT || KEYS.CTRL || KEYS.SHIFT || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) {
		return false;
	}

	// Shortcut Settings is waiting for a key to bind
	if (ShortCutOption.isCapturing) {
		return false;
	}

	if (!Session.Entity) {
		return false;
	}

	// Auto-repeat of a key already held
	if (_held.has(event.which)) {
		return true;
	}

	if (!_held.size) {
		onWalkStart();
	}

	_held.add(event.which);
	step();
	return true;
}

/**
 * Key released
 *
 * @param {KeyboardEvent} event
 */
function onKeyUp(event) {
	if (!_held.delete(event.which)) {
		return;
	}

	if (_held.size) {
		step();
		return;
	}

	// Last key released: stop on the current cell
	Events.clearTimeout(_timer);
	_timer = null;
	if (canWalk()) {
		Character.move(0, 0);
	}
}

window.addEventListener('keyup', onKeyUp);

// The release of a key held while the window loses focus goes to the other app
window.addEventListener('blur', () => release(true));

export default {
	onKeyDown: onKeyDown,
	release: release
};
