/**
 * UI/Components/FPS/FPS.js
 *
 * Manage Graphics details
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author IssID, AoShinHo
 */

import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import FramePacer from 'Renderer/FramePacer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './FPS.html?raw';
import cssText from './FPS.css?raw';

/**
 * Create Component
 */
const FPS = new GUIComponent('FPS', cssText);

FPS.render = () => htmlText;

/** @type {number} */
let _maxFPSRegistered = 0;

/** @type {number} */
let _minFPSRegistered = Infinity;

/** @type {function} */
let _tickFn = null;

/**
 * @var {Preferences} Graphics
 */
const _preferences = Preferences.get(
	'FPS',
	{
		show: false,
		x: 100,
		y: 100
	},
	1.1
);

/**
 * Initialize UI
 */
FPS.init = function init() {
	const root = this.getRoot();

	const baseBtn = root.querySelector('.base');
	if (baseBtn) {
		baseBtn.addEventListener('mousedown', function (event) {
			event.stopImmediatePropagation();
		});
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('click', function () {
			FPS.remove();
		});
	}

	this.draggable('.titlebar');
};

/**
 * When appended to DOM
 */
FPS.onAppend = function onAppend() {
	// Apply preferences & keep onscreen
	const left = Math.max(8, Math.min(_preferences.x, Math.max(8, window.innerWidth - 150)));
	const top = Math.max(8, Math.min(_preferences.y, Math.max(8, window.innerHeight - 40)));
	this._host.style.top = top + 'px';
	this._host.style.left = left + 'px';
	this._host.style.display = _preferences.show ? '' : 'none';

	const root = this.getRoot();
	const fpsEl = root.querySelector('#fpsCounter');
	const fpsMain = root.querySelector('.fps-main');
	const fpsDot = root.querySelector('#fpsDot');
	const fpsLowEl = root.querySelector('#fpsLowCounter');

	_minFPSRegistered = Infinity;
	_maxFPSRegistered = 0;
	fpsLowEl.textContent = '--';

	let startTime = 0;
	let lastResetTime = 0;
	let frame = 0;
	let lastValue = null;
	let lastClass = null;

	const FPS_COLORS = {
		'fps-good': '#4ade80',
		'fps-warn': '#fbbf24',
		'fps-bad': '#f87171'
	};

	function getFPSClass(value, frameLimit) {
		const ratio = value / frameLimit;

		if (ratio >= 0.7) return 'fps-good'; // >= 70%
		if (ratio >= 0.4) return 'fps-warn'; // >= 40%
		return 'fps-bad'; // < 40%
	}

	function tick(time) {
		if (startTime === 0) {
			lastResetTime = time;
			startTime = time;
			frame = 0;
			return;
		}
		frame++;
		if (time - startTime < 1000) {
			return;
		}
		const value = +(frame / ((time - startTime) / 1000)).toFixed(1);

		// Update text only if changed
		if (value !== lastValue) {
			fpsEl.textContent = value;
			lastValue = value;
		}

		// Check if FPS increased
		if (_maxFPSRegistered < value) _maxFPSRegistered = value;

		if (time - lastResetTime > 5000) {
			if (value < _minFPSRegistered) {
				_minFPSRegistered = value;
				fpsLowEl.textContent = value;
			}
		}

		const limit = FramePacer.targetRate(Renderer.frameLimit) || _maxFPSRegistered;
		const cls = getFPSClass(value, limit);

		// Update colors only if changed
		if (cls !== lastClass) {
			const color = FPS_COLORS[cls] || FPS_COLORS['fps-good'];
			if (fpsMain) fpsMain.style.color = color;
			if (fpsDot) {
				fpsDot.style.backgroundColor = color;
				fpsDot.style.color = color;
			}
			lastClass = cls;
		}

		startTime = time;
		frame = 0;
	}

	// Passive FPS listener (no render logic impact)
	if (_tickFn) Renderer.stop(_tickFn);
	_tickFn = tick;
	Renderer.render(tick);
};

/**
 * Once remove, save preferences
 */
FPS.onRemove = function onRemove() {
	if (_tickFn) {
		Renderer.stop(_tickFn);
		_tickFn = null;
	}
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (!Number.isNaN(x)) _preferences.x = x;
	if (!Number.isNaN(y)) _preferences.y = y;
	_preferences.show = this._host.style.display !== 'none';
	_preferences.save();
};

/**
 * Current visibility (works even on the login screen before FPS is appended)
 */
FPS.isVisible = function isVisible() {
	if (this._host) {
		return this._host.style.display !== 'none';
	}
	return !!_preferences.show;
};

/**
 * Show/Hide UI (safe to call from Login Screen before FPS.append())
 */
FPS.toggle = function toggle(isVisible) {
	if (this._host) {
		const x = parseInt(this._host.style.left, 10);
		const y = parseInt(this._host.style.top, 10);
		if (!Number.isNaN(x)) _preferences.x = x;
		if (!Number.isNaN(y)) _preferences.y = y;

		if (typeof isVisible === 'boolean') {
			this._host.style.display = isVisible ? '' : 'none';
		} else {
			this._host.style.display = this._host.style.display === 'none' ? '' : 'none';
		}

		_preferences.show = this._host.style.display !== 'none';
		_preferences.save();

		if (this._host.style.display !== 'none') {
			this.focus();
		}
	} else {
		_preferences.show = typeof isVisible === 'boolean' ? isVisible : !_preferences.show;
		_preferences.save();
	}
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(FPS);