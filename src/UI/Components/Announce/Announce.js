/**
 * UI/Components/Announce/Announce.js
 *
 * Transparent rolling-marquee broadcast banner
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './Announce.html?raw';
import cssText from './Announce.css?raw';

const Announce = new GUIComponent('Announce', cssText);

Announce.render = () => htmlText;
Announce.mouseMode = GUIComponent.MouseMode.CROSS;
Announce.needFocus = false;

const ROLL_SPEED_PX_PER_SEC = 95;
const MIN_ROLL_SEC = 6;
const MAX_ROLL_SEC = 18;
const MAX_QUEUE = 5;

const _queue = [];
let _rolling = false;
let _timer = null;

function clearRollTimer() {
	if (_timer !== null) {
		clearTimeout(_timer);
		_timer = null;
	}
}

function playNext() {
	clearRollTimer();

	const root = Announce.getRoot();
	if (!root || !_queue.length) {
		_rolling = false;
		Announce.remove();
		return;
	}

	const trackEl = root.querySelector('.announce-track');
	const textEl = root.querySelector('.announce-text');
	const msgEl = root.querySelector('.announce-msg');
	if (!trackEl || !textEl || !msgEl) {
		_rolling = false;
		return;
	}

	const next = _queue.shift();
	_rolling = true;

	msgEl.textContent = next.text;
	textEl.style.color = next.color || '#ffe24a';

	// Reset animation before measuring
	textEl.classList.remove('is-rolling');
	void textEl.offsetWidth;

	const trackWidth = trackEl.clientWidth || Math.round(window.innerWidth * 0.9);
	const textWidth = textEl.scrollWidth || 300;
	const totalDist = trackWidth + textWidth + 24;
	const durationSec = Math.max(MIN_ROLL_SEC, Math.min(MAX_ROLL_SEC, totalDist / ROLL_SPEED_PX_PER_SEC));

	textEl.style.setProperty('--start-x', `${trackWidth}px`);
	textEl.style.setProperty('--end-x', `${-(textWidth + 24)}px`);
	textEl.style.setProperty('--roll-duration', `${durationSec.toFixed(2)}s`);

	textEl.classList.add('is-rolling');

	_timer = setTimeout(() => {
		playNext();
	}, Math.ceil(durationSec * 1000) + 120);
}

Announce.init = function init() {
	const root = this.getRoot();
	const textEl = root && root.querySelector('.announce-text');
	if (textEl) {
		textEl.addEventListener('animationend', () => {
			if (_rolling) {
				playNext();
			}
		});
	}
};

Announce.onRemove = function onRemove() {
	clearRollTimer();
	_rolling = false;
	_queue.length = 0;
};

/**
 * Display a broadcast announcement
 *
 * @param {string} text
 * @param {string} [color]
 */
Announce.set = function set(text, color) {
	const clean = String(text || '').trim();
	if (!clean) {
		return;
	}

	if (!this._host || !this._host.isConnected) {
		this.append();
	}

	if (_queue.length >= MAX_QUEUE) {
		_queue.shift();
	}
	_queue.push({ text: clean, color: color || '#ffe24a' });

	if (!_rolling) {
		playNext();
	}
};

/**
 * Compatibility alias if called externally
 */
Announce.timeEnd = function timeEnd() {
	clearRollTimer();
	_rolling = false;
	_queue.length = 0;
	this.remove();
};

export default UIManager.addComponent(Announce);