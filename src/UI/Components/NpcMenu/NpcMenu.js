/**
 * UI/Components/NpcMenu/NpcMenu.js
 *
 * Display npc menu
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';
import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import Preferences from 'Core/Preferences.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './NpcMenu.html?raw';
import cssText from './NpcMenu.css?raw';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import { SYSBOX_CSS, SYSBOX_HTML, loadSysBox } from 'UI/GUI/SysBox.js';
import { MENU, menuLines, passSendGate, placeWindow } from './NpcDialogLayout.js';

/**
 * MSI_REF_UNEQUIP: a menu line with this text is left out
 */
const MSI_REF_UNEQUIP = 666;

/**
 * Create NPC Menu component
 */
const NpcMenu = new GUIComponent('NpcMenu', cssText + SYSBOX_CSS);

NpcMenu.render = () => htmlText.replace('<div id="NpcMenu">', '<div id="NpcMenu">' + SYSBOX_HTML);

/**
 * Freeze mouse — NPC menu blocks interaction
 */
NpcMenu.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * @var {number} index selected in menu
 */
let _index = 0;

/**
 * @var {number} NPC ID
 */
let _ownerID = 0;

/**
 * Helper: escape HTML
 */
function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

/**
 * Initialize component
 */
NpcMenu.init = function init() {
	const root = NpcMenu.getRoot();

	const okBtn = root.querySelector('.ok');
	if (okBtn) {
		okBtn.addEventListener('click', () => validate());
	}

	const cancelBtn = root.querySelector('.cancel');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', () => cancel());
	}

	loadSysBox(root);
	this.draggable();

	const content = root.querySelector('.content');
	if (content) {
		content.addEventListener('mousedown', e => {
			const div = e.target.closest('div[data-index]');
			if (div && content.contains(div)) {
				selectIndex(div);
			}
			e.stopImmediatePropagation();
		});

		// The client's list scrolls three rows a wheel step. Capture and stop the shared
		// scrollbar's own wheel listener on this element
		content.addEventListener(
			'wheel',
			e => {
				e.preventDefault();
				e.stopImmediatePropagation();
				content.scrollTop += (e.deltaY > 0 ? 3 : -3) * 16;
			},
			{ passive: false, capture: true }
		);

		content.addEventListener('dblclick', e => {
			const div = e.target.closest('div[data-index]');
			if (div && content.contains(div)) {
				validate();
			}
		});
	}
};

/**
 * Clean up events
 */
/**
 * Where the player left it, or (200, 300), as the client keeps it
 */
const _preferences = Preferences.get('NpcMenu', { x: null, y: null }, 1.0);
let _placed = '';

NpcMenu.onAppend = function onAppend() {
	if (_placed) {
		return;
	}
	const { x, y } = placeWindow(_preferences, MENU, Renderer.width, Renderer.height);
	this._host.style.left = `${x}px`;
	this._host.style.top = `${y}px`;
	_placed = `${x},${y}`;
};

NpcMenu.onRemove = function onRemove() {
	// its place is saved once the player has moved it
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (_placed && `${x},${y}` !== _placed) {
		_preferences.x = x;
		_preferences.y = y;
		_preferences.save();
	}
	_placed = '';

	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	if (content) {
		content.innerHTML = '';
	}
	root.querySelector('.title').textContent = '';
};

/**
 * Bind KeyDown event
 */
NpcMenu.onKeyDown = function onKeyDown(event) {
	if (InputBox._host && InputBox._host.style.display !== 'none' && InputBox.__active) {
		return true;
	}

	if (this._host.style.display === 'none') {
		return true;
	}

	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');

	switch (event.which) {
		case KEYS.SPACE:
		case KEYS.ENTER:
			validate();
			break;

		case KEYS.ESCAPE:
			cancel();
			break;

		case KEYS.UP: {
			const divs = content.querySelectorAll('div[data-index]');
			_index = Math.max(_index - 1, 0);

			divs.forEach(d => d.classList.remove('selected'));
			if (divs[_index]) {
				divs[_index].classList.add('selected');
				divs[_index].scrollIntoView({ block: 'nearest' });
			}
			break;
		}

		case KEYS.DOWN: {
			const divs = content.querySelectorAll('div[data-index]');
			_index = Math.min(_index + 1, divs.length - 1);

			divs.forEach(d => d.classList.remove('selected'));
			if (divs[_index]) {
				divs[_index].classList.add('selected');
				divs[_index].scrollIntoView({ block: 'nearest' });
			}
			break;
		}

		default:
			return true;
	}

	event.stopImmediatePropagation();
	return false;
};

/**
 * Initialize menu
 *
 * @param {string} menu
 * @param {number} gid - npc id
 */
NpcMenu.setMenu = function setMenu(menu, gid) {
	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	const list = menuLines(menu, {
		itemName: id => DB.getItemInfo(id).identifiedDisplayName,
		unequip: DB.getMessage(MSI_REF_UNEQUIP, null)
	});

	_ownerID = gid;
	_index = 0;

	content.innerHTML = '';
	content.scrollTop = 0;

	list.forEach((line, index) => {
		const div = document.createElement('div');
		div.innerHTML = DB.formatMsgToHtml(_escapeHTML(line));
		div.dataset.index = index;
		content.appendChild(div);
	});

	const first = content.querySelector('div[data-index]');
	if (first) {
		first.classList.add('selected');
	}
};

/**
 * Submit an index
 */
function validate() {
	// ID_OK: an answer within 300ms of the last one is dropped
	if (!passSendGate(Date.now())) {
		return;
	}
	const count = NpcMenu.getRoot().querySelectorAll('.content div[data-index]').length;
	// An empty menu answers as Cancel
	if (!count) {
		cancel();
		return;
	}
	// The server kicks the player on choice 0 (clif_parse_NpcSelectMenu), so never send a choice that is not an item
	if (!Number.isInteger(_index) || _index < 0) {
		return;
	}
	NpcMenu.onSelectMenu(_ownerID, _index + 1);
}

/**
 * Pressed cancel, client send "255" as value
 */
function cancel() {
	NpcMenu.onSelectMenu(_ownerID, 255);
}

/**
 * Select an index, change background color
 */
function selectIndex(div) {
	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	const divs = content.querySelectorAll('div[data-index]');
	divs.forEach(d => d.classList.remove('selected'));
	div.classList.add('selected');

	_index = parseInt(div.dataset.index, 10);
}

/**
 * Abstract callback to define
 */
NpcMenu.onSelectMenu = function onSelectMenu(/* gid, index */) {};

/**
 * Create component and export it
 */
export default UIManager.addComponent(NpcMenu);
