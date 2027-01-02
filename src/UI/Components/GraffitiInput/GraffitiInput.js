/**
 * UI/Components/GraffitiInput/GraffitiInput.js
 *
 * Graffiti (Rogue's Scribble) text input window, matching the official
 * desktop client's UIGraffiStrboxWnd (WID_GRAFFISTRBOXWND).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Renderer from 'Renderer/Renderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import PACKETVER from 'Network/PacketVerManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './GraffitiInput.html?raw';
import cssText from './GraffitiInput.css?raw';

/**
 * Create GraffitiInput component
 */
const GraffitiInput = new GUIComponent('GraffitiInput', cssText);

GraffitiInput.render = () => htmlText;

/**
 * Modal dialog: block scene interaction and capture keyboard input
 */
GraffitiInput.mouseMode = GUIComponent.MouseMode.FREEZE;
GraffitiInput.needFocus = true;
GraffitiInput.captureKeyEvents = true;

/** @type {{skillId: number, level: number, x: number, y: number}|null} */
let _target = null;

/**
 * Submit entered text and close window
 */
function submit() {
	const root = GraffitiInput.getRoot();
	const input = root.querySelector('.input');
	const text = input ? input.value : '';
	const target = _target;

	GraffitiInput.remove();

	if (target) {
		GraffitiInput.onSubmit(target.skillId, target.level, target.x, target.y, text);
	}
}

/**
 * Cancel and close window
 */
function cancel() {
	GraffitiInput.remove();
}

/**
 * Initialize GUI
 */
GraffitiInput.init = function init() {
	const root = this.getRoot();

	this.draggable(root.querySelector('.titlebar'));

	const container = root.querySelector('#GraffitiInput');
	if (container) {
		container.addEventListener('contextmenu', e => {
			e.preventDefault();
			e.stopImmediatePropagation();
		});
	}

	const input = root.querySelector('.input');
	if (input) {
		input.addEventListener('mousedown', e => e.stopImmediatePropagation());
	}

	const okBtn = root.querySelector('.btn.ok');
	if (okBtn) {
		okBtn.addEventListener('click', submit);
	}

	const cancelBtn = root.querySelector('.btn.cancel');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', cancel);
	}
};

/**
 * Position window and focus text input when shown
 */
GraffitiInput.onAppend = function onAppend() {
	this._host.style.left = `${Math.floor((Renderer.width - 280) / 2)}px`;
	this._host.style.top = `${Math.floor((Renderer.height - 120) / 2)}px`;

	const root = this.getRoot();
	const input = root.querySelector('.input');
	if (input) {
		input.maxLength = PACKETVER.value >= 20190904 ? 20 : 79;
		input.value = '';
		input.focus();
	}
};

/**
 * Clean up state when closed
 */
GraffitiInput.onRemove = function onRemove() {
	_target = null;

	const root = this.getRoot();
	const input = root.querySelector('.input');
	if (input) {
		input.value = '';
	}
};

/**
 * Handle Enter / Escape and protect editable input
 *
 * @param {object} event
 * @return {boolean}
 */
GraffitiInput.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ENTER) {
		submit();
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}
	if (event.which === KEYS.ESCAPE) {
		cancel();
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}
	if (this.isEditableFocused()) {
		event.stopImmediatePropagation();
		return true;
	}
	return true;
};

/**
 * Open the Graffiti input window for a target ground cell
 *
 * @param {number} skillId
 * @param {number} level
 * @param {number} x
 * @param {number} y
 */
GraffitiInput.open = function open(skillId, level, x, y) {
	_target = { skillId, level, x, y };

	if (!this._host || !this._host.isConnected) {
		this.append();
	} else {
		const input = this.getRoot().querySelector('.input');
		if (input) {
			input.focus();
		}
	}
};

/**
 * Callback overridden by MapEngine/Skill.js
 *
 * @param {number} skillId
 * @param {number} level
 * @param {number} x
 * @param {number} y
 * @param {string} text
 */
GraffitiInput.onSubmit = function onSubmit() {};

/**
 * Register component and export
 */
export default UIManager.addComponent(GraffitiInput);
