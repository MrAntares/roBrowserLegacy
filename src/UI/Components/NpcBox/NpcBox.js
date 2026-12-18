/**
 * UI/Components/NpcBox/NpcBox.js
 *
 * NPC Box windows
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';
import Renderer from 'Renderer/Renderer.js';
import Preferences from 'Core/Preferences.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './NpcBox.html?raw';
import cssText from './NpcBox.css?raw';
import NpcMenu from 'UI/Components/NpcMenu/NpcMenu.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import { LINK_CSS, markupToHtml } from 'UI/GUI/TextMarkup.js';
import { onLinkClick } from 'UI/GUI/TextLinks.js';
import { SYSBOX_CSS, SYSBOX_HTML, loadSysBox } from 'UI/GUI/SysBox.js';
import { DIALOG, passSendGate, placeWindow } from 'UI/Components/NpcMenu/NpcDialogLayout.js';

/**
 * Create NpcBox component
 */
const NpcBox = new GUIComponent('NpcBox', cssText + SYSBOX_CSS + LINK_CSS);

NpcBox.render = () => htmlText.replace('<div id="NpcBox">', '<div id="NpcBox">' + SYSBOX_HTML);

/**
 * Freeze mouse — NPC dialog blocks interaction
 */
NpcBox.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * @var {boolean} does the box need to be clean up?
 */
let _needCleanUp = false;

/**
 * @var {integer} NPC GID
 */
NpcBox.ownerID = 0;

/**
 * Initialize Component
 */
NpcBox.init = function init() {
	const root = NpcBox.getRoot();
	loadSysBox(root);

	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.addEventListener('click', () => NpcBox.next());
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('click', () => NpcBox.close());
	}

	const content = root.querySelector('.content');
	if (content) {
		content.addEventListener('mousedown', e => e.stopImmediatePropagation());
		// The client's dialog text scrolls 30px a wheel step, and only while the
		// dialog has its Next or Close button. Capture and stop the shared
		// scrollbar's own wheel listener on this element
		content.addEventListener(
			'wheel',
			e => {
				e.preventDefault();
				e.stopImmediatePropagation();
				if (_isVisible(root.querySelector('.next')) || _isVisible(root.querySelector('.close'))) {
					content.scrollTop += e.deltaY > 0 ? 30 : -30;
				}
			},
			{ passive: false, capture: true }
		);
	}

	// Links in the text (delegated: the text is replaced on each page)
	root.addEventListener('click', onLinkClick);

	this.draggable();

	// Only a position the player dragged it to is kept: Item Reform moves
	// the dialog with the pointer, and that must not be saved
	const grab = () => {
		_grabbed = true;
	};
	this._host.addEventListener('mousedown', grab, true);
	this._host.addEventListener('touchstart', grab, { capture: true, passive: true });
};

/**
 * Once NPC Box is removed from HTML, clean up data
 */
/**
 * Where the player left it, or (200, 100), as the client keeps it
 */
const _preferences = Preferences.get('NpcBox', { x: null, y: null }, 1.0);
let _placed = '';
let _grabbed = false;

NpcBox.onAppend = function onAppend() {
	// append() runs again for each message: place it only when it opens
	if (_placed) {
		return;
	}
	const { x, y } = placeWindow(_preferences, DIALOG, Renderer.width, Renderer.height);
	this._host.style.left = `${x}px`;
	this._host.style.top = `${y}px`;
	_placed = `${x},${y}`;
};

NpcBox.onRemove = function onRemove() {
	// its place is saved once the player has moved it
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (_placed && _grabbed && `${x},${y}` !== _placed) {
		_preferences.x = x;
		_preferences.y = y;
		_preferences.save();
	}
	_placed = '';
	_grabbed = false;

	const root = NpcBox.getRoot();

	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'none';
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'none';
	}

	const content = root.querySelector('.content');
	if (content) {
		content.textContent = '';
	}

	_needCleanUp = false;
	NpcBox.ownerID = 0;

	const cutin = document.getElementById('cutin');
	if (cutin) {
		document.body.removeChild(cutin);
	}
};

function _isVisible(el) {
	return !!el && getComputedStyle(el).display !== 'none';
}

/**
 * Add support for Enter key
 */
NpcBox.onKeyDown = function onKeyDown(event) {
	if (NpcMenu._host && NpcMenu._host.style.display !== 'none' && NpcMenu.__active) {
		return true;
	}

	if (InputBox._host && InputBox._host.style.display !== 'none' && InputBox.__active) {
		return true;
	}

	if (this._host.style.display === 'none') {
		return true;
	}

	const root = NpcBox.getRoot();

	switch (event.which) {
		case KEYS.SPACE:
		case KEYS.ENTER: {
			const nextBtn = root.querySelector('.next');
			if (_isVisible(nextBtn)) {
				this.next();
				break;
			}
			const closeBtn = root.querySelector('.close');
			if (_isVisible(closeBtn)) {
				this.close();
				break;
			}
			return true;
		}

		case KEYS.ESCAPE: {
			const closeBtn = root.querySelector('.close');
			if (_isVisible(closeBtn)) {
				this.close();
				break;
			}
			return true;
		}

		default:
			return true;
	}

	event.stopImmediatePropagation();
	return false;
};

/**
 * Add text to box
 *
 * @param {string} text to display
 * @param {number} gid - npc id
 */
NpcBox.setText = function setText(text, gid) {
	const root = NpcBox.getRoot();
	const content = root.querySelector('.content');
	NpcBox.ownerID = gid;

	if (_needCleanUp) {
		_needCleanUp = false;
		content.textContent = '';
	}

	const div = document.createElement('div');
	div.innerHTML = markupToHtml(text);
	content.appendChild(div);
};

/**
 * Add next button
 *
 * @param {number} gid - npc id
 */
NpcBox.addNext = function addNext(gid) {
	NpcBox.ownerID = gid;
	const root = NpcBox.getRoot();
	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'block';
	}
};

/**
 * Add close button
 *
 * @param {number} gid - npc id
 */
NpcBox.addClose = function addClose(gid) {
	NpcBox.ownerID = gid;
	const root = NpcBox.getRoot();
	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'block';
	}
};

/**
 * Press "next" button
 */
NpcBox.next = function next() {
	// ID_NEXT: a second press within 300ms does nothing
	if (!passSendGate(Date.now())) {
		return;
	}
	_needCleanUp = true;
	const root = NpcBox.getRoot();
	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'none';
	}
	this.onNextPressed(NpcBox.ownerID);
};

/**
 * Press "close" button
 */
NpcBox.close = function close() {
	// Close is ID_NEXT too, under the same 300ms guard
	if (!passSendGate(Date.now())) {
		return;
	}
	_needCleanUp = true;
	const root = NpcBox.getRoot();
	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'none';
	}
	this.onClosePressed(NpcBox.ownerID);
};

/**
 * Callback
 */
NpcBox.onClosePressed = function onClosePressed() {};
NpcBox.onNextPressed = function onNextPressed() {};

/**
 * Create component based on view file and export it
 */
export default UIManager.addComponent(NpcBox);
