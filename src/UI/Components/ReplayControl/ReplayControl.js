/**
 * UI/Components/ReplayControl/ReplayControl.js
 *
 * Replay playback control bar (WID_REPLAYCONTROLWND = 187).
 * Modeled after UIReplayControlWnd in the Ragnarok Online client.
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './ReplayControl.html?raw';
import cssText from './ReplayControl.css?raw';

const ReplayControl = new GUIComponent('ReplayControl', cssText);
ReplayControl.render = () => htmlText;
ReplayControl.mouseMode = GUIComponent.MouseMode.STOP;

const _preferences = Preferences.get(
	'ReplayControl',
	{
		x: null,
		y: null
	},
	1.0
);

const SPEED_MESSAGE_MAP = {
	0.25: [1956, 'Speed : 1/4x'],
	0.5: [1957, 'Speed : 1/2x'],
	1.0: [1958, 'Speed : 1x'],
	2.0: [1959, 'Speed : 2x'],
	4.0: [1960, 'Speed : 4x'],
	8.0: [1961, 'Speed : 8x'],
	16.0: [1962, 'Speed : 16x']
};

let _elRoot = null;
let _elTime = null;
let _elSpeed = null;
let _elLocation = null;
let _elProgressFill = null;
let _btnPlay = null;
let _btnPause = null;
let _lastKey = '';

function formatHms(ms) {
	const totalSeconds = Math.max(0, Math.floor((ms || 0) / 1000));
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;
	return [hours, minutes, seconds].map(n => String(n).padStart(2, '0')).join(':');
}

function formatTimeRange(elapsedMs, durationMs) {
	const template = DB.getMessage(1955, '');
	const eTotal = Math.max(0, Math.floor((elapsedMs || 0) / 1000));
	const dTotal = Math.max(0, Math.floor((durationMs || 0) / 1000));
	const eH = Math.floor(eTotal / 3600);
	const eM = Math.floor((eTotal % 3600) / 60);
	const eS = eTotal % 60;
	const dH = Math.floor(dTotal / 3600);
	const dM = Math.floor((dTotal % 3600) / 60);
	const dS = dTotal % 60;

	if (template && template.includes('%')) {
		const vals = [eH, eM, eS, dH, dM, dS];
		let idx = 0;
		return template.replace(/%0?(\d*)d/g, (_m, width) => {
			const val = vals[idx++] ?? 0;
			const w = parseInt(width, 10) || 2;
			return String(val).padStart(w, '0');
		});
	}

	return `${formatHms(elapsedMs)} / ${formatHms(durationMs)}`;
}

function formatSpeed(speed) {
	const entry = SPEED_MESSAGE_MAP[speed];
	if (entry) {
		return DB.getMessage(entry[0], entry[1]);
	}
	return DB.getMessage(1963, `Speed : ${speed}x`);
}

function bindBitmapButton(btn, prefix) {
	if (!btn) {
		return;
	}
	const normalPath = `${DB.INTERFACE_PATH}replay_interface/${prefix}a.bmp`;
	const pressedPath = `${DB.INTERFACE_PATH}replay_interface/${prefix}b.bmp`;

	Client.loadFile(normalPath, normalUrl => {
		btn.classList.add('has-bmp');
		btn.style.backgroundImage = `url(${normalUrl})`;

		let pressedUrl = normalUrl;
		Client.loadFile(pressedPath, url => {
			pressedUrl = url;
		});

		btn.addEventListener('mousedown', () => {
			btn.style.backgroundImage = `url(${pressedUrl})`;
		});
		btn.addEventListener('mouseup', () => {
			btn.style.backgroundImage = `url(${normalUrl})`;
		});
		btn.addEventListener('mouseleave', () => {
			btn.style.backgroundImage = `url(${normalUrl})`;
		});
	});
}

ReplayControl.init = function init() {
	const root = this.getRoot();
	_elRoot = root.querySelector('#ReplayControl');
	_elTime = root.querySelector('.info.time');
	_elSpeed = root.querySelector('.info.speed');
	_elLocation = root.querySelector('.info.location');
	_elProgressFill = root.querySelector('.progress-fill');
	_btnPlay = root.querySelector('.btn.play');
	_btnPause = root.querySelector('.btn.pause');

	const btnSpeedUp = root.querySelector('.btn.speed-up');
	const btnSpeedDown = root.querySelector('.btn.speed-down');
	const btnRestart = root.querySelector('.btn.restart');
	const btnExit = root.querySelector('.btn.exit');

	this.draggable('.titlebar');

	root.addEventListener('contextmenu', e => {
		e.preventDefault();
	});

	Client.loadFile(`${DB.INTERFACE_PATH}replay_interface/replay_base.bmp`, url => {
		if (_elRoot) {
			_elRoot.classList.add('has-bmp');
			_elRoot.style.backgroundImage = `url(${url})`;
		}
	});

	bindBitmapButton(_btnPlay, 'replay_start_');
	bindBitmapButton(_btnPause, 'replay_pause_');
	bindBitmapButton(btnSpeedUp, 'replay_speedadd_');
	bindBitmapButton(btnSpeedDown, 'replay_speedmin_');
	bindBitmapButton(btnRestart, 'replay_stop_');
	bindBitmapButton(btnExit, 'replay_end_');

	if (_btnPlay) {
		_btnPlay.addEventListener('click', () => ReplayControl.onTogglePlay());
	}
	if (_btnPause) {
		_btnPause.addEventListener('click', () => ReplayControl.onTogglePlay());
	}
	if (btnSpeedUp) {
		btnSpeedUp.addEventListener('click', () => ReplayControl.onSpeedUp());
	}
	if (btnSpeedDown) {
		btnSpeedDown.addEventListener('click', () => ReplayControl.onSpeedDown());
	}
	if (btnRestart) {
		btnRestart.addEventListener('click', () => ReplayControl.onRestart());
	}
	if (btnExit) {
		btnExit.addEventListener('click', () => ReplayControl.onExit());
	}
};

ReplayControl.onAppend = function onAppend() {
	const width = Renderer.width || window.innerWidth || 640;
	const height = Renderer.height || window.innerHeight || 480;
	const defaultX = Math.max(0, width - 197);
	const defaultY = Math.max(0, height - 138);
	this._host.style.display = '';
	this._host.style.left = `${_preferences.x !== null ? _preferences.x : defaultX}px`;
	this._host.style.top = `${_preferences.y !== null ? _preferences.y : defaultY}px`;
	_lastKey = '';
};

ReplayControl.onRemove = function onRemove() {
	if (this._host) {
		const left = parseInt(this._host.style.left, 10);
		const top = parseInt(this._host.style.top, 10);
		if (Number.isFinite(left) && Number.isFinite(top)) {
			_preferences.x = left;
			_preferences.y = top;
			_preferences.save();
		}
	}
};

/**
 * Update displayed playback telemetry and button states.
 *
 * @param {object} state
 * @param {number} state.elapsedMs
 * @param {number} state.durationMs
 * @param {number} state.speed
 * @param {boolean} state.playing
 * @param {string} state.mapName
 */
ReplayControl.update = function update({
	elapsedMs = 0,
	durationMs = 0,
	speed = 1.0,
	playing = false,
	mapName = ''
} = {}) {
	if (!this.__loaded) {
		return;
	}

	const key = `${Math.floor(elapsedMs / 250)}:${Math.floor(durationMs / 1000)}:${speed}:${playing ? 1 : 0}:${mapName}`;
	if (key === _lastKey) {
		return;
	}
	_lastKey = key;

	if (_elTime) {
		_elTime.textContent = formatTimeRange(elapsedMs, durationMs);
	}
	if (_elSpeed) {
		_elSpeed.textContent = formatSpeed(speed);
	}
	if (_elLocation) {
		const cleanMap = (mapName || '').replace(/\.(rsw|gat)$/i, '');
		const mapDisplay = cleanMap ? DB.getMapName(`${cleanMap}.rsw`) || cleanMap : '';
		_elLocation.textContent = mapDisplay;
	}
	if (_elProgressFill) {
		const pct = durationMs > 0 ? Math.min(100, Math.max(0, (elapsedMs / durationMs) * 100)) : 0;
		_elProgressFill.style.width = `${pct.toFixed(1)}%`;
	}

	if (_btnPlay && _btnPause) {
		_btnPlay.style.display = playing ? 'none' : 'flex';
		_btnPause.style.display = playing ? 'flex' : 'none';
	}
};

const NOOP = () => {};

ReplayControl.onTogglePlay = NOOP;
ReplayControl.onSpeedUp = NOOP;
ReplayControl.onSpeedDown = NOOP;
ReplayControl.onRestart = NOOP;
ReplayControl.onExit = NOOP;

ReplayControl.resetCallbacks = function resetCallbacks() {
	ReplayControl.onTogglePlay = NOOP;
	ReplayControl.onSpeedUp = NOOP;
	ReplayControl.onSpeedDown = NOOP;
	ReplayControl.onRestart = NOOP;
	ReplayControl.onExit = NOOP;
};

export default UIManager.addComponent(ReplayControl);
