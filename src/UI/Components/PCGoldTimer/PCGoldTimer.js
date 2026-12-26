/**
 * UI/Components/PCGoldTimer/PCGoldTimer.js
 *
 * PCGoldTimer Icon (Dark-Glass + Gold Draggable Mobile/Desktop Pill)
 *
 * @author Alisonrag
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Preferences from 'Core/Preferences.js';
import htmlText from './PCGoldTimer.html?raw';
import cssText from './PCGoldTimer.css?raw';
import PACKET from 'Network/PacketStructure.js';
import Network from 'Network/NetworkManager.js';
import Session from 'Engine/SessionStorage.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const MAX_GOLDPC_VAR = 300;
const DRAG_THRESHOLD_PX = 8;
const VIEWPORT_MARGIN = 6;

const _data = {
	isActive: 0,
	mode: 0,
	point: 0,
	playedTime: 0,
	startTime: Date.now()
};

const _preferences = Preferences.get(
	'PCGoldTimer',
	{
		portrait: { x: null, y: null },
		landscape: { x: null, y: null }
	},
	1.0
);

let _resizeBound = false;
let _suppressClickUntil = 0;

const PCGoldTimer = new GUIComponent('PCGoldTimer', cssText);

PCGoldTimer.render = () => htmlText;
PCGoldTimer.needFocus = false;

function getOrientationKey() {
	return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
}

function getSlotPrefs(key) {
	if (!_preferences[key] || typeof _preferences[key] !== 'object') {
		_preferences[key] = { x: null, y: null };
	}
	return _preferences[key];
}

function clampPosition(x, y) {
	const host = PCGoldTimer._host;
	const rect = host ? host.getBoundingClientRect() : null;
	const w = rect && rect.width > 0 ? rect.width : 115;
	const h = rect && rect.height > 0 ? rect.height : 30;
	const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - w - VIEWPORT_MARGIN);
	const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - h - VIEWPORT_MARGIN);
	return {
		x: Math.round(Math.min(Math.max(VIEWPORT_MARGIN, x), maxX)),
		y: Math.round(Math.min(Math.max(VIEWPORT_MARGIN, y), maxY))
	};
}

function applySavedPosition() {
	const host = PCGoldTimer._host;
	if (!host) {
		return;
	}

	const slot = getSlotPrefs(getOrientationKey());
	if (typeof slot.x === 'number' && typeof slot.y === 'number') {
		const clamped = clampPosition(slot.x, slot.y);
		host.style.left = `${clamped.x}px`;
		host.style.top = `${clamped.y}px`;
		host.style.right = 'auto';
		host.style.bottom = 'auto';
	} else {
		// Fall back to responsive CSS defaults for this orientation
		host.style.left = '';
		host.style.top = '';
		host.style.right = '';
		host.style.bottom = '';
	}
}

function updateDisplay() {
	const root = PCGoldTimer.getRoot();
	if (!root) {
		return;
	}

	const wrapper = root.querySelector('#PCGoldTimer');
	const timerEl = root.querySelector('.timer-text-value');
	const pointsEl = root.querySelector('.total-points-value');
	const points = Math.min(_data.point || 0, MAX_GOLDPC_VAR);
	const isMax = points >= MAX_GOLDPC_VAR;

	let text;
	if (isMax) {
		text = 'MAX';
	} else {
		const elapsed = Date.now() - (_data.startTime || Date.now()) + (_data.playedTime || 0) * 1000;
		const millisecondsMissing = Math.max(0, 60 * 60 * 1000 - elapsed);
		text = PCGoldTimer.formatTime(millisecondsMissing);
	}

	if (wrapper) {
		wrapper.classList.toggle('is-mode-2', _data.mode != 1);
		wrapper.classList.toggle('is-max', isMax);
	}
	if (timerEl) {
		timerEl.textContent = text;
	}
	if (pointsEl) {
		pointsEl.textContent = String(points);
	}
}

function onClickPCGoldTimer(e) {
	if (e) {
		e.stopPropagation();
	}
	if (Date.now() < _suppressClickUntil) {
		if (e) {
			e.preventDefault();
		}
		return;
	}
	const packet = new PACKET.CZ.DYNAMICNPC_CREATE_REQUEST();
	packet.name = 'GOLDPCCAFE';
	Network.sendPacket(packet);
}

function attachDragHandlers(container) {
	container.style.touchAction = 'none';
	container.style.cursor = 'grab';

	let activePointerId = null;
	let startClientX = 0;
	let startClientY = 0;
	let originLeft = 0;
	let originTop = 0;
	let moved = false;

	container.addEventListener('pointerdown', e => {
		if (e.pointerType === 'mouse' && e.button !== 0) {
			return;
		}
		e.stopPropagation();

		const host = PCGoldTimer._host;
		if (!host) {
			return;
		}

		const rect = host.getBoundingClientRect();
		activePointerId = e.pointerId;
		startClientX = e.clientX;
		startClientY = e.clientY;
		originLeft = rect.left;
		originTop = rect.top;
		moved = false;

		try {
			container.setPointerCapture(e.pointerId);
		} catch (_err) {
			// Ignore if capture is unsupported
		}
	});

	container.addEventListener('pointermove', e => {
		if (activePointerId !== e.pointerId) {
			return;
		}
		e.stopPropagation();

		const dx = e.clientX - startClientX;
		const dy = e.clientY - startClientY;

		if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
			return;
		}

		moved = true;
		container.style.cursor = 'grabbing';

		const host = PCGoldTimer._host;
		if (!host) {
			return;
		}

		const clamped = clampPosition(originLeft + dx, originTop + dy);
		host.style.left = `${clamped.x}px`;
		host.style.top = `${clamped.y}px`;
		host.style.right = 'auto';
		host.style.bottom = 'auto';
	});

	const finishDrag = e => {
		if (activePointerId !== e.pointerId) {
			return;
		}
		e.stopPropagation();
		activePointerId = null;
		container.style.cursor = 'grab';

		try {
			if (container.hasPointerCapture && container.hasPointerCapture(e.pointerId)) {
				container.releasePointerCapture(e.pointerId);
			}
		} catch (_err) {
			// Ignore release errors
		}

		if (moved) {
			_suppressClickUntil = Date.now() + 300;
			const host = PCGoldTimer._host;
			if (host) {
				const rect = host.getBoundingClientRect();
				const clamped = clampPosition(rect.left, rect.top);
				const slot = getSlotPrefs(getOrientationKey());
				slot.x = clamped.x;
				slot.y = clamped.y;
				_preferences.save();
			}
		}
	};

	container.addEventListener('pointerup', finishDrag);
	container.addEventListener('pointercancel', finishDrag);
}

PCGoldTimer.init = function init() {
	const root = this.getRoot();
	SafariSafeMode.applyShadowClasses(root);
	const wrapper = root.querySelector('#PCGoldTimer');
	const container = root.querySelector('.container');

	if (wrapper) {
		wrapper.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			wrapper.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	if (container) {
		container.addEventListener('mousedown', e => e.stopImmediatePropagation());
		attachDragHandlers(container);
		container.addEventListener('click', onClickPCGoldTimer);
	}

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => {
			if (PCGoldTimer._host && PCGoldTimer._host.style.display !== 'none') {
				applySavedPosition();
			}
		});
	}
};

PCGoldTimer.onAppend = function onAppend() {
	SafariSafeMode.applyShadowClasses(this.getRoot());
	if (this._host) {
		// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)
	}

	if (_data.isActive === 1 || Session.PCGoldTimer) {
		if (_data.isActive !== 1) {
			this.setData(Session.PCGoldTimer, true);
		}

		this._host.style.display = '';
		applySavedPosition();
		updateDisplay();
		this.startTimer();
	} else {
		this.stopTimer();
		if (this._host.style.display !== 'none') {
			this._host.style.display = 'none';
		}
	}
};

PCGoldTimer.toggle = function toggle() {
	const willShow = this._host.style.display === 'none';
	this._host.style.display = willShow ? '' : 'none';
	if (willShow) {
		applySavedPosition();
	}
};

PCGoldTimer.resetPosition = function resetPosition() {
	const slot = getSlotPrefs(getOrientationKey());
	slot.x = null;
	slot.y = null;
	_preferences.save();
	applySavedPosition();
};

PCGoldTimer.setData = function setData(packet, refresh = false) {
	if (!packet) {
		return;
	}

	_data.isActive = packet.isActive ? packet.isActive : 0;
	_data.mode = packet.mode ? packet.mode : 0;
	_data.point = packet.point ? packet.point : 0;
	_data.playedTime = packet.playedTime ? packet.playedTime : 0;

	if (!refresh || !Session.PCGoldTimer || !Session.PCGoldTimer.startTime) {
		_data.startTime = Date.now();
	} else {
		_data.startTime = Session.PCGoldTimer.startTime;
	}

	Session.PCGoldTimer = _data;
	updateDisplay();
};

PCGoldTimer.startTimer = function startTimer() {
	this.stopTimer();
	updateDisplay();
	this.timer = setInterval(updateDisplay, 1000);
};

PCGoldTimer.stopTimer = function stopTimer() {
	if (this.timer) {
		clearInterval(this.timer);
		this.timer = null;
	}
};

PCGoldTimer.onRemove = function onRemove() {
	this.stopTimer();
};

PCGoldTimer.formatTime = function formatTime(millisecondsMissing) {
	const clamped = Math.max(0, millisecondsMissing);
	const minutes = Math.floor((clamped % 3600000) / 60000);
	const seconds = Math.floor((clamped % 60000) / 1000);
	return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

export default UIManager.addComponent(PCGoldTimer);