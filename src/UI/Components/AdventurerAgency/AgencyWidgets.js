/**
 * UI/Components/AdventurerAgency/AgencyWidgets.js
 *
 * The controls the agency's windows are built from: UIBitmapButton and
 * UIBmpTextButton (a bitmap per state, a centred label), UIBasicButton (the
 * three-piece text button), UIJobSlotButton (a role that toggles) and
 * UIComboBoxDef2Wnd (the purpose list).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';

/**
 * The agency's bitmaps
 */
export const AGENCY_PATH = 'uiadventureragency/';

/**
 * Bitmaps loaded so far, by path
 */
const _images = {};

/**
 * Load an interface bitmap once, then hand its URL over
 *
 * @param {string} path - under the interface folder
 * @param {function} callback
 */
export function loadImage(path, callback) {
	if (_images[path]) {
		callback(_images[path]);
		return;
	}
	Client.loadFile(DB.INTERFACE_PATH + path, url => {
		_images[path] = url;
		callback(url);
	});
}

/**
 * Set an element's background to a bitmap, unless another was asked for
 * since
 *
 * @param {HTMLElement} element
 * @param {string} path
 */
export function paintImage(element, path) {
	element.dataset.image = path;
	loadImage(path, url => {
		if (element.dataset.image === path) {
			element.style.backgroundImage = `url(${url})`;
		}
	});
}

/**
 * Width of a text in the windows' font (CFrameWnd::TextWidth)
 */
const _canvas = document.createElement('canvas').getContext('2d');
export function textWidth(text, size = 12) {
	_canvas.font = `${size}px Arial`;
	return Math.ceil(_canvas.measureText(text).width);
}

/**
 * The client's messages, unescaped as it draws them (\' in the table)
 *
 * @param {number} id
 * @param {string} [fallback]
 * @return {string}
 */
export function message(id, fallback) {
	return DB.getMessage(id, fallback).replace(/\\'/g, "'");
}

/**
 * A button that changes looks with the mouse: normal, hover, down, disabled.
 * A click fires on release over it, after a press on it; a disabled one
 * does nothing.
 *
 * @param {HTMLElement} element
 * @param {function} paint - (state) draws the button
 * @param {function} onClick
 * @return {object} { setDisabled(bool), disabled(), repaint() }
 */
function stateButton(element, paint, onClick) {
	let state = 'normal';
	let disabled = element.classList.contains('disabled');
	const set = next => {
		state = next;
		element.classList.toggle('hover', state === 'hover');
		element.classList.toggle('down', state === 'down');
		paint(disabled ? 'disabled' : state);
	};

	element.addEventListener('mouseenter', () => !disabled && set('hover'));
	element.addEventListener('mouseleave', () => set('normal'));
	element.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (event.button === 0 && !disabled) {
			set('down');
		}
	});
	element.addEventListener('mouseup', event => {
		if (event.button !== 0 || state !== 'down') {
			return;
		}
		set('hover');
		onClick(event);
	});
	set('normal');

	return {
		setDisabled(value) {
			disabled = !!value;
			element.classList.toggle('disabled', disabled);
			set(disabled ? 'normal' : state);
		},
		disabled: () => disabled,
		repaint: () => set(state)
	};
}

/**
 * UIBitmapButton / UIBmpTextButton: a bitmap per state, an optional label
 * centred on it
 *
 * @param {HTMLElement} element
 * @param {object} images - { normal, hover, down, disabled } paths
 * @param {function} onClick
 * @return {object} see stateButton, plus setImages(images)
 */
export function bitmapButton(element, images, onClick) {
	let current = images;
	const button = stateButton(element, state => paintImage(element, current[state] || current.normal), onClick);
	button.setImages = next => {
		current = next;
		button.repaint();
	};
	return button;
}

/**
 * The four bitmaps of a button named <name>, <name>_over, _press, _disable
 *
 * @param {string} name - under the agency's folder, without .bmp
 * @param {string} [normal] - the normal bitmap's own name
 * @return {object}
 */
export function agencyImages(name, normal = name) {
	return {
		normal: `${AGENCY_PATH}${normal}.bmp`,
		hover: `${AGENCY_PATH}${name}_over.bmp`,
		down: `${AGENCY_PATH}${name}_press.bmp`,
		disabled: `${AGENCY_PATH}${name}_disable.bmp`
	};
}

/**
 * CUIBasicButton bitmaps by state
 */
const BASIC_FACES = {
	normal: 'out',
	hover: 'over',
	down: 'press',
	disabled: 'disable'
};

/**
 * UIBasicButton::Configure(width, label): btn_<state>_left, _mid tiled,
 * _right, 20 high; the label centred over a lighter copy
 *
 * @param {HTMLElement} element - with a .face and a .label
 * @param {string} label
 * @param {number|null} width - null for the label's width + 10
 * @param {function} onClick
 * @return {object} see stateButton
 */
export function basicButton(element, label, width, onClick) {
	element.querySelector('.label').textContent = label;
	element.style.width = `${width || textWidth(label) + 10}px`;
	const face = element.querySelector('.face');

	return stateButton(
		element,
		state => {
			const parts = ['left', 'right', 'mid'].map(part => `basic_interface/btn_${BASIC_FACES[state]}_${part}.bmp`);
			const urls = [];
			face.dataset.state = state;
			parts.forEach((path, i) =>
				loadImage(path, url => {
					urls[i] = url;
					if (urls.filter(Boolean).length === parts.length && face.dataset.state === state) {
						face.style.backgroundImage = urls.map(u => `url(${u})`).join(', ');
					}
				})
			);
		},
		onClick
	);
}

/**
 * The roles, in the order the client lays them out
 */
export const ROLES = [
	{ key: 'tanker', image: 'def', msg: 3420 },
	{ key: 'healer', image: 'heal', msg: 3491 },
	{ key: 'dealer', image: 'atk', msg: 3444 },
	{ key: 'assist', image: 'buf', msg: 3508 }
];

/**
 * A role's bitmap
 *
 * @param {object} role
 * @param {boolean} on
 * @return {string}
 */
export function roleImage(role, on) {
	return `${AGENCY_PATH}btn_job_${role.image}_${on ? 'on' : 'off'}.bmp`;
}

/**
 * UIJobSlotButton: on or off, a click toggles it; pressed it shows the other
 * look
 *
 * @param {HTMLElement} element
 * @param {object} role
 * @param {boolean} selected
 * @return {object} { selected(), setSelected(bool) }
 */
export function jobSlot(element, role, selected) {
	let on = !!selected;
	const images = () => ({
		normal: roleImage(role, on),
		hover: roleImage(role, on),
		down: roleImage(role, !on),
		disabled: roleImage(role, on)
	});
	const button = bitmapButton(element, images(), () => {
		on = !on;
		button.setImages(images());
	});
	element.title = '';
	element.dataset.tooltip = message(role.msg);

	return {
		selected: () => on,
		setSelected(value) {
			on = !!value;
			button.setImages(images());
		}
	};
}

/**
 * The purposes a party is listed for (UIPartyInfoWnd::TypeName)
 */
export const PURPOSES = [3377, 3360, 3361, 3362, 3363, 3364, 3365];

/**
 * A purpose's name
 *
 * @param {number} type
 * @return {string}
 */
export function purposeName(type) {
	return PURPOSES[type] ? message(PURPOSES[type]) : '';
}

/**
 * UIComboBoxDef2Wnd: the chosen purpose, btn_dropdown at its right, and the
 * list it drops below
 *
 * @param {HTMLElement} element - with .label, .arrow and .options
 * @param {function} onSelect - (index)
 * @return {object} { select(index), selected(), close() }
 */
export function comboBox(element, onSelect) {
	const label = element.querySelector('.label');
	const arrow = element.querySelector('.arrow');
	const options = element.querySelector('.options');
	let selected = 0;

	options.textContent = '';
	PURPOSES.forEach((msg, index) => {
		const option = document.createElement('div');
		option.className = 'option';
		option.textContent = message(msg);
		option.addEventListener('mousedown', event => event.stopPropagation());
		option.addEventListener('mouseup', event => {
			if (event.button === 0) {
				combo.select(index);
				onSelect(index);
			}
		});
		options.appendChild(option);
	});

	bitmapButton(
		arrow,
		{
			normal: `${AGENCY_PATH}btn_dropdown_out.bmp`,
			hover: `${AGENCY_PATH}btn_dropdown_over.bmp`,
			down: `${AGENCY_PATH}btn_dropdown_press.bmp`
		},
		() => element.classList.toggle('open')
	);

	const combo = {
		select(index) {
			selected = index;
			label.textContent = message(PURPOSES[index]);
			element.classList.remove('open');
			options
				.querySelectorAll('.option')
				.forEach((option, i) => option.classList.toggle('selected', i === index));
		},
		selected: () => selected,
		close: () => element.classList.remove('open')
	};
	combo.select(0);
	return combo;
}

/**
 * Level bounds as the client fills them in: five under and over the player
 *
 * @param {number} level
 * @return {Array} [minimum, maximum] as text
 */
export function defaultLevels(level) {
	return [String(Math.max(1, level - 5)), String(level + 5)];
}

/**
 * Only digits, and at least one (Digits)
 *
 * @param {string} text
 * @return {boolean}
 */
export function isDigits(text) {
	return /^[0-9]+$/.test(text);
}

/**
 * SetTooltip: the label of whatever under the mouse has one, by it
 *
 * @param {HTMLElement} frame - the window
 * @param {HTMLElement} overlay
 */
export function tooltips(frame, overlay) {
	frame.addEventListener('mouseover', event => {
		const target = event.target.closest('[data-tooltip]');
		if (!target || !target.dataset.tooltip) {
			overlay.style.display = 'none';
			return;
		}
		const box = frame.getBoundingClientRect();
		const rect = target.getBoundingClientRect();
		overlay.textContent = target.dataset.tooltip;
		overlay.style.display = 'block';
		overlay.style.left = `${rect.left - box.left}px`;
		overlay.style.top = `${rect.top - box.top - 22}px`;
	});
	frame.addEventListener('mouseleave', () => (overlay.style.display = 'none'));
}

/**
 * WrapPlainText: lines of at most `width` characters, broken between words
 * where it can
 *
 * @param {string} text
 * @param {number} width
 * @return {Array<string>}
 */
export function wrapText(text, width) {
	const lines = [];
	let line = '';
	text.split(' ').forEach(word => {
		while (word.length > width) {
			if (line) {
				lines.push(line);
				line = '';
			}
			lines.push(word.slice(0, width));
			word = word.slice(width);
		}
		const next = line ? `${line} ${word}` : word;
		if (next.length > width) {
			lines.push(line);
			line = word;
		} else {
			line = next;
		}
	});
	if (line) {
		lines.push(line);
	}
	return lines;
}

/**
 * The warning the forms end with, a line every 12px
 *
 * @param {HTMLElement} element
 */
export function fillWarning(element) {
	element.textContent = '';
	wrapText(message(3370), 40).forEach(line => {
		const div = document.createElement('div');
		div.textContent = line;
		element.appendChild(div);
	});
}
