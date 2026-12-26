/**
 * UI/Components/InputBox/InputBox.js
 *
 * NPC / Quantity input GUI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Renderer from 'Renderer/Renderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './InputBox.html?raw';
import cssText from './InputBox.css?raw';

/**
 * Create InputBox component
 */
const InputBox = new GUIComponent('InputBox', cssText);

InputBox.render = () => htmlText;

/**
 * Freeze mouse — modal dialog
 */
InputBox.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * Capture key events to allow typing in the input
 */
InputBox.captureKeyEvents = true;
InputBox.needFocus = true;

/**
 * Remember default max value for quick-fill in numeric mode
 */
let _maxValue = null;

/**
 * Keep InputBox stacked above its backdrop overlay
 */
function ensureOnTop() {
	if (InputBox._host) {
		InputBox._host.style.setProperty('z-index', '9995', 'important');
	}
}

/**
 * Center the InputBox cleanly inside the viewport
 */
function centerWindow() {
	if (!InputBox._host) {
		return;
	}
	const rect = InputBox._host.getBoundingClientRect();
	const width = rect.width || 280;
	const height = rect.height || 144;
	const vv = window.visualViewport;
	const viewW = (vv && vv.width) || Renderer.width || window.innerWidth;
	const viewH = (vv && vv.height) || Renderer.height || window.innerHeight;
	const isTouchOrCompact =
		'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerHeight <= 600 || window.innerWidth <= 960;

	const left = Math.max(10, Math.round((viewW - width) * 0.5));
	// Keep InputBox in upper band on mobile so Android numpad never hides Cancel / OK
	const top = isTouchOrCompact
		? Math.max(8, Math.min(Math.round(viewH * 0.08), Math.round((viewH - height) * 0.25)))
		: Math.max(12, Math.round((viewH - height) * 0.42));

	InputBox._host.style.left = `${left}px`;
	InputBox._host.style.top = `${top}px`;
}

let _vvResizeHandler = null;

/**
 * Make InputBox draggable via its titlebar (mouse & touch)
 */
function bindDrag(host, handle) {
	if (!host || !handle) {
		return;
	}

	let dragging = false;
	let offsetX = 0;
	let offsetY = 0;

	const startDrag = (clientX, clientY) => {
		const rect = host.getBoundingClientRect();
		dragging = true;
		offsetX = rect.left - clientX;
		offsetY = rect.top - clientY;
	};

	const moveDrag = (clientX, clientY) => {
		if (!dragging) {
			return;
		}
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const maxLeft = Math.max(8, viewW - host.offsetWidth - 8);
		const maxTop = Math.max(8, viewH - host.offsetHeight - 8);

		const left = Math.min(Math.max(8, clientX + offsetX), maxLeft);
		const top = Math.min(Math.max(8, clientY + offsetY), maxTop);

		host.style.left = `${Math.round(left)}px`;
		host.style.top = `${Math.round(top)}px`;
	};

	const endDrag = () => {
		dragging = false;
	};

	handle.addEventListener('mousedown', e => {
		if (e.button !== 0 || e.target.closest('button')) {
			return;
		}
		startDrag(e.clientX, e.clientY);
		e.stopImmediatePropagation();
	});
	window.addEventListener('mousemove', e => moveDrag(e.clientX, e.clientY));
	window.addEventListener('mouseup', endDrag);

	handle.addEventListener(
		'touchstart',
		e => {
			if (!e.touches || e.touches.length !== 1 || e.target.closest('button')) {
				return;
			}
			startDrag(e.touches[0].clientX, e.touches[0].clientY);
		},
		{ passive: true }
	);
	window.addEventListener(
		'touchmove',
		e => {
			if (dragging && e.touches && e.touches.length === 1) {
				moveDrag(e.touches[0].clientX, e.touches[0].clientY);
			}
		},
		{ passive: true }
	);
	window.addEventListener('touchend', endDrag);
	window.addEventListener('touchcancel', endDrag);
}

/**
 * Initialize GUI
 */
InputBox.init = function init() {
	const root = InputBox.getRoot();

	bindDrag(this._host, root.querySelector('.titlebar'));
	centerWindow();
	ensureOnTop();

	root.querySelectorAll('button, input').forEach(el => {
		el.addEventListener('mousedown', e => e.stopPropagation());
	});

	const okBtn = root.querySelector('.ok-btn');
	if (okBtn) {
		okBtn.addEventListener('click', e => {
			e.stopPropagation();
			validate();
		});
	}

	const cancelBtn = root.querySelector('.cancel-btn');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', e => {
			e.stopPropagation();
			if (!InputBox.isPersistent) {
				InputBox.remove();
			}
		});
	}

	const closeBtn = root.querySelector('.close-btn');
	if (closeBtn) {
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			if (!InputBox.isPersistent) {
				InputBox.remove();
			}
		});
	}

	const input = root.querySelector('input');
	const clearBtn = root.querySelector('.clear-input');
	if (clearBtn && input) {
		clearBtn.addEventListener('click', e => {
			e.stopPropagation();
			input.value = '';
			input.focus();
		});
	}

	const maxBtn = root.querySelector('.max-btn');
	if (maxBtn && input) {
		maxBtn.addEventListener('click', e => {
			e.stopPropagation();
			if (_maxValue !== null) {
				input.value = String(_maxValue);
				input.focus();
				input.select();
			}
		});
	}

	this._overlay = document.createElement('div');
	this._overlay.className = 'win_popup_overlay';
	Object.assign(this._overlay.style, {
		zIndex: '9990',
		position: 'fixed',
		top: '0',
		left: '0',
		width: '100%',
		height: '100%',
		background: 'rgba(2, 6, 23, 0.22)'
	});
	this._overlay.addEventListener('click', e => {
		if (e.target === this._overlay && !InputBox.isPersistent) {
			InputBox.remove();
		}
	});
};

/**
 * Input Post-Render callback
 */
InputBox.onAppend = function onAppend() {
	centerWindow();
	requestAnimationFrame(centerWindow);
	if (window.visualViewport) {
		if (_vvResizeHandler) {
			window.visualViewport.removeEventListener('resize', _vvResizeHandler);
		}
		_vvResizeHandler = () => centerWindow();
		window.visualViewport.addEventListener('resize', _vvResizeHandler);
	}
	this.focus();
	ensureOnTop();

	const root = InputBox.getRoot();
	const input = root.querySelector('input');
	if (input) {
		input.focus();
		if (input.value) {
			input.select();
		}
	}
};

/**
 * Remove data from UI
 */
InputBox.onRemove = function onRemove() {
	if (_vvResizeHandler && window.visualViewport) {
		window.visualViewport.removeEventListener('resize', _vvResizeHandler);
		_vvResizeHandler = null;
	}
	_maxValue = null;
	const root = InputBox.getRoot();
	const innerRoot = root.querySelector('#inputbox');
	if (innerRoot) {
		innerRoot.classList.remove('is-persistent');
	}

	const input = root.querySelector('input');
	if (input) {
		input.value = '';
		input.inputMode = 'text';
	}

	const maxBtn = root.querySelector('.max-btn');
	if (maxBtn) {
		maxBtn.classList.remove('is-visible');
	}

	const text = root.querySelector('.text');
	if (text) {
		text.textContent = '';
	}

	if (this._overlay && this._overlay.parentNode) {
		this._overlay.remove();
	}
};

/**
 * Key Listener
 *
 * @param {object} event
 * @return {boolean}
 */
InputBox.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ENTER || event.key === 'Enter') {
		validate();
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && !this.isPersistent) {
		this.remove();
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
 * Validate input
 */
function validate() {
	const root = InputBox.getRoot();
	const input = root.querySelector('input');
	let text = input ? input.value : '';

	if (!InputBox.isPersistent || text.length) {
		const innerRoot = root.querySelector('#inputbox');
		if (innerRoot && innerRoot.classList.contains('number')) {
			text = parseInt(text, 10) | 0;
		}

		InputBox.onSubmitRequest(text);
	}
}

/**
 * Set input type
 *
 * @param {string} type (number, price, text, shopname, pass, mail, birthdate, item)
 * @param {boolean} isPersistent
 * @param {string|number} defaultVal
 * @param {number} itemId
 */
InputBox.setType = function setType(type, isPersistent, defaultVal, itemId = null) {
	this.isPersistent = !!isPersistent;
	_maxValue = null;

	const root = InputBox.getRoot();
	const innerRoot = root.querySelector('#inputbox');
	const textEl = root.querySelector('.text');
	const input = root.querySelector('input');
	const maxBtn = root.querySelector('.max-btn');

	if (innerRoot) {
		innerRoot.classList.toggle('is-persistent', this.isPersistent);
	}

	if (!this.isPersistent) {
		if (this._overlay && !this._overlay.parentNode) {
			document.body.appendChild(this._overlay);
		}
	} else if (this._overlay && this._overlay.parentNode) {
		this._overlay.remove();
	}

	ensureOnTop();

	let isNumeric = false;

	switch (type) {
		case 'number':
			isNumeric = true;
			if (textEl) {
				textEl.textContent = DB.getMessage(1259) || 'Input Quantity';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'Enter amount...';
			}
			defaultVal = defaultVal || 0;
			break;

		case 'price':
			isNumeric = true;
			if (textEl) {
				textEl.textContent = 'Input Price';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'Enter price...';
			}
			defaultVal = defaultVal || 0;
			break;

		case 'text':
			if (textEl) {
				textEl.textContent = 'Enter Text';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'Type here...';
			}
			break;

		case 'shopname':
			if (textEl) {
				textEl.textContent = 'Input your Shop Name';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'Shop name...';
			}
			break;

		case 'pass':
			if (textEl) {
				textEl.textContent = 'Enter Password';
			}
			if (input) {
				input.type = 'password';
				input.placeholder = 'Password...';
			}
			break;

		case 'mail':
			if (textEl) {
				textEl.textContent = DB.getMessage(300) || 'Enter Email';
			}
			if (input) {
				input.type = 'password';
				input.placeholder = 'Email address...';
			}
			break;

		case 'birthdate':
			if (textEl) {
				textEl.textContent = DB.getMessage(1815) || 'Enter Birthdate';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'YYMMDD...';
			}
			break;

		case 'item': {
			isNumeric = true;
			const it = itemId !== null ? DB.getItemInfo(itemId) : null;
			if (textEl) {
				textEl.textContent = (it && it.identifiedDisplayName) || 'Input Quantity';
			}
			if (input) {
				input.type = 'text';
				input.placeholder = 'Enter amount...';
			}
			defaultVal = defaultVal || 0;
			break;
		}
	}

	if (innerRoot) {
		innerRoot.classList.toggle('number', isNumeric);
	}
	if (input) {
		input.inputMode = isNumeric ? 'numeric' : 'text';
	}

	if (isNumeric && typeof defaultVal === 'number' && defaultVal > 1) {
		_maxValue = defaultVal;
	}
	if (maxBtn) {
		maxBtn.classList.toggle('is-visible', _maxValue !== null);
	}

	if (typeof defaultVal !== 'undefined' && input) {
		input.value = defaultVal;
		input.focus();
		input.select();
	}

	centerWindow();
};

/**
 * Callback to define
 */
InputBox.onSubmitRequest = function onSubmitRequest() {};

/**
 * Stored component and return it
 */
export default UIManager.addComponent(InputBox);