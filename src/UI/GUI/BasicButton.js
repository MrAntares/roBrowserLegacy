/**
 * UI/GUI/BasicButton.js
 *
 * The client's plain text button (UIBasicButton): 20px high, any width,
 * drawn from basic_interface/btn_{out,over,press,disable}_{left,mid,right}.bmp
 * with its caption centred on a 1px offset shadow.
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import { CLIENT_FONT, textWidth } from 'UI/GUI/TextWrap.js';

const HEIGHT = 20;
const EDGE = 6;

/**
 * UIBasicButton::Paint, per state: skin, then the two captions in the order
 * drawn (the second on top), colours as COLORREF read back to CSS
 */
const STATES = {
	normal: { skin: 'btn_out', back: ['#d7d7d7', 1], front: ['#000000', 0] },
	hover: { skin: 'btn_over', back: ['#96a7c7', 1], front: ['#000000', 0] },
	pressed: { skin: 'btn_press', back: ['#ffffff', 0], front: ['#000000', 1] },
	disabled: { skin: 'btn_disable', back: ['#e2e2e2', 0], front: ['#6f6f6f', 1] }
};

const _images = new Map();

function loadImage(name) {
	if (!_images.has(name)) {
		_images.set(
			name,
			new Promise(resolve => {
				Client.loadFile(
					`${DB.INTERFACE_PATH}basic_interface/${name}.bmp`,
					data => resolve(typeof data === 'string' ? data : null),
					() => resolve(null)
				);
			})
		);
	}
	return _images.get(name);
}

function piece(left, width) {
	const el = document.createElement('div');
	el.style.cssText = `position:absolute;top:0;left:${left}px;width:${width}px;height:${HEIGHT}px;background-repeat:repeat-x;`;
	return el;
}

function caption() {
	const el = document.createElement('span');
	el.style.cssText = `position:absolute;white-space:pre;line-height:14px;font:${CLIENT_FONT};`;
	return el;
}

/**
 * @param {object} options
 * @param {string} options.text
 * @param {number} options.width
 * @param {function(MouseEvent)} [options.onClick]
 * @return {{element: HTMLElement, setText: function(string), setDisabled: function(boolean)}}
 */
export function createBasicButton({ text, width, onClick }) {
	const element = document.createElement('div');
	element.className = 'basic-button';
	element.style.cssText = `position:absolute;width:${width}px;height:${HEIGHT}px;cursor:pointer;`;

	const left = piece(0, EDGE);
	const mid = piece(EDGE, Math.max(width - EDGE * 2, 0));
	const right = piece(width - EDGE, EDGE);
	const back = caption();
	const front = caption();
	element.append(left, mid, right, back, front);

	let label = '';
	let state = 'normal';
	let disabled = false;

	function paint() {
		const look = STATES[disabled ? 'disabled' : state];
		const x = Math.trunc((width - textWidth(label)) / 2);
		const y = Math.trunc((HEIGHT - 14) / 2);
		[
			[back, look.back],
			[front, look.front]
		].forEach(([el, [color, shift]]) => {
			el.textContent = label;
			el.style.color = color;
			el.style.left = `${x + shift}px`;
			el.style.top = `${y + shift}px`;
		});
		[
			[left, 'left'],
			[mid, 'mid'],
			[right, 'right']
		].forEach(([el, part]) => {
			const name = `${look.skin}_${part}`;
			el.dataset.skin = name;
			loadImage(name).then(url => {
				if (url && el.dataset.skin === name) {
					el.style.backgroundImage = `url(${url})`;
				}
			});
		});
	}

	function setState(next) {
		if (state !== next) {
			state = next;
			paint();
		}
	}

	element.addEventListener('mouseenter', () => setState('hover'));
	element.addEventListener('mouseleave', () => setState('normal'));
	element.addEventListener('mousedown', event => {
		if (event.button === 0) {
			setState('pressed');
		}
	});
	element.addEventListener('mouseup', () => setState('hover'));
	element.addEventListener('click', event => {
		if (!disabled && onClick) {
			onClick(event);
		}
	});

	label = String(text ?? '');
	paint();

	return {
		element,
		setText(value) {
			label = String(value ?? '');
			paint();
		},
		setDisabled(value) {
			disabled = !!value;
			element.style.cursor = disabled ? 'default' : 'pointer';
			paint();
		}
	};
}
