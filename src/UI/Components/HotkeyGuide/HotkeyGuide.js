/**
 * UI/Components/HotkeyGuide/HotkeyGuide.js
 *
 * The hotkey guide (UIHotkeyGuideWnd, WID_HOTKEYGUIDEWND), opened by the
 * keyboard button of the menu (ID_OPEN_HOTKEY): a keyboard, and under it
 * eighteen actions with the key each has. Holding an action's button lights
 * its keys up on the keyboard; "Set shortcut" opens the key settings on
 * their interface tab.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ShortCutControls from 'Preferences/ShortCutControls.js';
import ShortCutOption from 'UI/Components/ShortCutOption/ShortCutOption.js';
import { ALIGN, ENTRIES, LABELS, MSI_NAMES, entryKeys, keyPieces, labelText } from './HotkeyGuideKeys.js';
import 'UI/Elements/Elements.js';
import htmlText from './HotkeyGuide.html?raw';
import cssText from './HotkeyGuide.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	OPTION: 3129,
	CLOSE: 3045,
	ZOOM_IN: 3132,
	ZOOM_OUT: 3133
};

/** UIHotkeyGuideWnd's size (UIWindowMgr::MakeWindow) */
const WIDTH = 934;
const HEIGHT = 498;

/** The button skins (UIBasicButton::Paint), by state */
const SKINS = {
	out: ['btn_out_left', 'btn_out_mid', 'btn_out_right'],
	over: ['btn_over_left', 'btn_over_mid', 'btn_over_right'],
	press: ['btn_press_left', 'btn_press_mid', 'btn_press_right']
};

/** The key bitmaps DrawKey uses */
const KEY_BITMAPS = [
	'hotkey_guide/bt_keyboard.bmp',
	'hotkey_guide/bt_enter2.bmp',
	'hotkey_guide/bt_left.bmp',
	'hotkey_guide/bt_mid.bmp',
	'hotkey_guide/bt_right.bmp'
];

/**
 * A message by its MSI name, or by id where the client has no names
 *
 * @param {number} id
 * @return {string}
 */
const message = id => (MSI_NAMES[id] ? DB.getClientMessage(MSI_NAMES[id], id, '') : DB.getMessage(id, ''));

const HotkeyGuide = new GUIComponent('HotkeyGuide', cssText);

HotkeyGuide.render = () => htmlText;

// Escape closes the window before the game's Escape menu sees it
HotkeyGuide.captureKeyEvents = true;

/** The entries' keys, as last read */
let _entries = [];

/** Bitmap URLs by interface path */
const _bitmaps = new Map();

/**
 * A bitmap's URL, once loaded
 *
 * @param {string} path - interface-relative
 * @param {function(string)} callback
 */
function loadBitmap(path, callback) {
	if (_bitmaps.has(path)) {
		callback(_bitmaps.get(path));
		return;
	}
	Client.loadFile(DB.INTERFACE_PATH + path, uri => {
		_bitmaps.set(path, uri);
		callback(uri);
	});
}

HotkeyGuide.init = function init() {
	const root = this.getRoot();
	const host = root.querySelector('#HotkeyGuide');

	this.draggable(root.querySelector('.titlebar'));

	// The button skins, as variables the buttons' CSS reads
	Object.entries(SKINS).forEach(([state, names]) => {
		['left', 'mid', 'right'].forEach((piece, index) => {
			loadBitmap(`basic_interface/${names[index]}.bmp`, uri => {
				host.style.setProperty(`--${state}-${piece}`, `url(${uri})`);
			});
		});
	});
	KEY_BITMAPS.forEach(path => loadBitmap(path, () => {}));

	// The keyboard's labels (Paint: every label, over the lit keys)
	const labels = root.querySelector('.labels');
	Object.keys(LABELS).forEach(code => {
		const [, key, altKey] = LABELS[code];
		const text = labelText(Number(code), message);
		[key, altKey].forEach(place => {
			if (!place) {
				return;
			}
			labels.appendChild(keyLabel(text, place));
		});
	});

	// The fixed texts; each keeps its English text when the message is missing
	root.querySelectorAll('[data-msg]').forEach(element => {
		const text = message(Number(element.dataset.msg));
		if (text) {
			element.textContent = text;
		}
	});

	root.querySelector('.caption.option').textContent = `${message(MSI.OPTION)} / ${message(MSI.CLOSE)}`;
	root.querySelector('.caption.zoom').textContent = `${message(MSI.ZOOM_IN)} / ${message(MSI.ZOOM_OUT)}`;

	// The eighteen buttons, three columns of six
	const entries = root.querySelector('.entries');
	ENTRIES.forEach(([id], index) => {
		const left = Math.floor(index / 6) * 246;
		const top = (index % 6) * 30;

		const button = document.createElement('div');
		button.className = 'tab';
		button.style.left = `${left + 26}px`;
		button.style.top = `${top + 310}px`;
		button.textContent = message(id);
		button.dataset.index = String(index);
		entries.appendChild(button);

		const key = document.createElement('div');
		key.className = 'key';
		key.style.left = `${left + 156}px`;
		key.style.top = `${top + 315}px`;
		entries.appendChild(key);

		// OnProcess: the keys light up while the button is held, by mouse,
		// pen or finger
		button.addEventListener('pointerdown', event => {
			if (!event.isPrimary || event.button !== 0) {
				return;
			}
			event.stopPropagation();
			this.press(index);
		});
		// The mouse also sends its own mousedown, which the map would take
		// (a skill waiting for its target would be cancelled)
		button.addEventListener('mousedown', event => {
			if (event.button === 0) {
				event.stopPropagation();
			}
		});
		['pointerup', 'pointercancel', 'pointerleave'].forEach(type =>
			button.addEventListener(type, () => this.press(-1))
		);
	});

	root.querySelector('.sys.close').addEventListener('click', () => this.remove());
	root.querySelector('.settings').addEventListener('click', () => this.openSettings());
};

/**
 * A label on the keyboard (DrawKeyLabel)
 *
 * @param {string} text
 * @param {Array<number>} place - [x, y, align, width, padding, height]
 * @return {HTMLElement}
 */
function keyLabel(text, place) {
	const [x, y, align, width, padding, height] = place;
	const label = document.createElement('div');
	label.className = 'label';
	label.textContent = text;
	label.style.left = `${x}px`;
	label.style.top = `${y + Math.floor((height - 12) * 0.5)}px`;
	label.style.width = `${width}px`;
	if (align === ALIGN.LEFT) {
		label.style.textAlign = 'left';
		label.style.paddingLeft = `${padding}px`;
	} else if (align === ALIGN.RIGHT) {
		label.style.textAlign = 'right';
		label.style.paddingRight = `${padding}px`;
	}
	return label;
}

/**
 * Open or close it, as the menu's keyboard button does (ToggleWindow)
 */
HotkeyGuide.toggle = function toggle() {
	if (this.__active) {
		this.remove();
	} else {
		this.open();
	}
};

/**
 * EnsureWindow(WID_HOTKEYGUIDEWND): in the middle of the screen
 */
HotkeyGuide.open = function open() {
	if (!this.__active) {
		this.append();
		this.fit();
		const { width, height } = this._host.getBoundingClientRect();
		this._host.style.left = Math.floor((Renderer.width - (width || WIDTH)) / 2) + 'px';
		this._host.style.top = Math.floor((Renderer.height - (height || HEIGHT)) / 2) + 'px';
		this._fixPositionOverflow();
	}
	this.update();
};

/**
 * Shrink the whole guide, buttons included, on a screen smaller than it, so
 * "Set shortcut" at the bottom stays in reach; full size otherwise
 */
HotkeyGuide.fit = function fit() {
	const scale = Math.min(1, Renderer.width / WIDTH, Renderer.height / HEIGHT);
	this.getRoot().querySelector('#HotkeyGuide').style.zoom = scale < 1 ? String(scale) : '';
};

HotkeyGuide.onAppend = function onAppend() {
	this.update();
};

HotkeyGuide.onRemove = function onRemove() {
	this.press(-1);
};

HotkeyGuide.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Read every action's key again (the client reads them once, at OnCreate;
 * here a key changed in the settings shows the next time the guide opens)
 */
HotkeyGuide.update = function update() {
	const root = this.getRoot();
	const shortcuts = ShortCutControls.ShortCuts || {};
	const keyName = code => KEYS.toReadableKey(code);

	_entries = ENTRIES.map(([, name]) => entryKeys(name, shortcuts, message, keyName));
	root.querySelectorAll('.entries .key').forEach((key, index) => {
		key.textContent = _entries[index].text;
	});
};

/**
 * Light up the keys of the action held, or none (-1)
 *
 * @param {number} index
 */
HotkeyGuide.press = function press(index) {
	const root = this.getRoot();
	if (!root) {
		return;
	}
	root.querySelectorAll('.tab.pressed').forEach(tab => tab.classList.remove('pressed'));
	const lit = root.querySelector('.lit');
	lit.textContent = '';
	if (index < 0 || !_entries[index]) {
		return;
	}
	root.querySelector(`.tab[data-index="${index}"]`).classList.add('pressed');

	_entries[index].keys.forEach(code => {
		const label = LABELS[code];
		if (!label) {
			return;
		}
		[label[1], label[2]].forEach(place => {
			if (!place) {
				return;
			}
			keyPieces(place).forEach(piece => {
				const div = document.createElement('div');
				div.className = 'piece';
				div.style.left = `${piece.x}px`;
				div.style.top = `${piece.y}px`;
				div.style.width = `${piece.width}px`;
				div.style.height = `${place[5]}px`;
				loadBitmap(piece.src, uri => {
					div.style.backgroundImage = `url(${uri})`;
				});
				lit.appendChild(div);
			});
		});
	});
};

/**
 * ID_HOTKEY_SETTINGS: the key settings on their interface tab, and the
 * guide closes
 */
HotkeyGuide.openSettings = function openSettings() {
	if (!ShortCutOption.__active) {
		ShortCutOption.append();
	}
	ShortCutOption.selectTab('t_ui');
	this.remove();
};

export default UIManager.addComponent(HotkeyGuide);
