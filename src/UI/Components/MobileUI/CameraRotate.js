/**
 * UI/Components/MobileUI/CameraRotate.js
 *
 * One-handed mobile camera rotation for roBrowserLegacy:
 * - 1-finger drag on open map canvas (tap = walk/attack, drag = rotate, 2 fingers = zoom)
 * - Dedicated MobileUI thumb orb (drag to rotate, tap to toggle canvas swipe, double-tap to reset North)
 */

import Camera from 'Renderer/Camera.js';
import Renderer from 'Renderer/Renderer.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';

const DRAG_THRESHOLD_PX = 10;
const HOLD_WALK_MS = 220;
const DOUBLE_TAP_MS = 300;
const YAW_SENSITIVITY = 0.42;   // degrees per px (flip sign to invert)
const PITCH_SENSITIVITY = 0.25; // degrees per px

const _prefs = Preferences.get(
	'MobileCameraRotate',
	{
		canvasSwipe: true,
		allowPitch: true
	},
	1.0
);

let _root = null;
let _hooks = null;
let _bound = false;
let _defaultPitch = 210;
let _lastOrbTapAt = 0;

// Canvas 1-finger gesture state
const _gesture = {
	active: false,
	touchId: -1,
	mode: 'pending', // 'pending' | 'rotate' | 'walk'
	startX: 0,
	startY: 0,
	lastX: 0,
	lastY: 0,
	holdTimer: null
};

// Orb thumb-drag state
const _orb = {
	active: false,
	touchId: -1,
	moved: false,
	startX: 0,
	startY: 0,
	lastX: 0,
	lastY: 0
};

function getCameraAngleTarget() {
	if (Camera && Camera.angleFinal && Camera.angleFinal.length >= 2) {
		return Camera.angleFinal;
	}
	if (Camera && Camera.angle && Camera.angle.length >= 2) {
		return Camera.angle;
	}
	return null;
}

function captureDefaultPitch() {
	const ang = getCameraAngleTarget();
	if (ang && Number.isFinite(ang[0]) && ang[0] > 150 && ang[0] < 270) {
		_defaultPitch = ang[0];
	}
}

function applyCameraDelta(dx, dy) {
	const ang = getCameraAngleTarget();
	if (!ang) {
		return;
	}

	if (Camera.action) {
		Camera.action.active = false;
	}

	// Horizontal yaw (360 deg)
	ang[1] = (ang[1] + dx * YAW_SENSITIVITY) % 360;

	// Optional vertical pitch tilt clamped safely to RO bounds
	if (_prefs.allowPitch && dy !== 0) {
		const minPitch = Math.max(190, _defaultPitch - 22);
		const maxPitch = Math.min(248, _defaultPitch + 28);
		ang[0] = Math.max(minPitch, Math.min(maxPitch, ang[0] + dy * PITCH_SENSITIVITY));
	}
}

function resetCameraNorth() {
	const ang = getCameraAngleTarget();
	if (!ang) {
		return;
	}
	if (Camera.action) {
		Camera.action.active = false;
	}
	// Shortest path back to 0° (North)
	const cur = ((ang[1] % 360) + 360) % 360;
	ang[1] = cur > 180 ? ang[1] + (360 - cur) : ang[1] - cur;
	ang[0] = _defaultPitch;
}

function replayCanvasMouse(type, x, y) {
	const canvas = Renderer && Renderer.canvas;
	if (!canvas) {
		return;
	}
	const evt = new MouseEvent(type, {
		bubbles: true,
		cancelable: true,
		view: window,
		clientX: x,
		clientY: y,
		button: 0,
		buttons: type === 'mouseup' ? 0 : 1
	});
	canvas.dispatchEvent(evt);
}

function clearHoldTimer() {
	if (_gesture.holdTimer) {
		clearTimeout(_gesture.holdTimer);
		_gesture.holdTimer = null;
	}
}

function resetGesture() {
	clearHoldTimer();
	_gesture.active = false;
	_gesture.touchId = -1;
	_gesture.mode = 'pending';
}

function findTouchById(touchList, id) {
	for (let i = 0; i < touchList.length; i++) {
		if (touchList[i].identifier === id) {
			return touchList[i];
		}
	}
	return null;
}

function isGameCanvasTarget(target) {
	if (!target) {
		return false;
	}
	if (Renderer && Renderer.canvas) {
		return target === Renderer.canvas;
	}
	return (
		target.tagName === 'CANVAS' &&
		!target.classList.contains('entity-life') &&
		!target.classList.contains('entity-display')
	);
}

/* =========================================================================
 * 1-Finger Canvas Swipe Handlers
 * ========================================================================= */

function onCanvasTouchStart(e) {
	if (!_prefs.canvasSwipe || !Session.Playing) {
		return;
	}
	if (_hooks && typeof _hooks.isEditMode === 'function' && _hooks.isEditMode()) {
		return;
	}
	if (e.touches.length !== 1) {
		// 2+ fingers: yield immediately to pinch-zoom
		if (_gesture.active) {
			if (_gesture.mode === 'walk') {
				replayCanvasMouse('mouseup', _gesture.lastX, _gesture.lastY);
			}
			resetGesture();
		}
		return;
	}
	if (!isGameCanvasTarget(e.target)) {
		return;
	}

	const t = e.touches[0];
	captureDefaultPitch();

	e.stopImmediatePropagation();
	if (e.cancelable) {
		e.preventDefault();
	}

	_gesture.active = true;
	_gesture.touchId = t.identifier;
	_gesture.mode = 'pending';
	_gesture.startX = t.clientX;
	_gesture.startY = t.clientY;
	_gesture.lastX = t.clientX;
	_gesture.lastY = t.clientY;

	clearHoldTimer();
	_gesture.holdTimer = setTimeout(() => {
		if (!_gesture.active || _gesture.mode !== 'pending') {
			return;
		}
		// Finger stayed still: transition into normal press-and-hold walk
		_gesture.mode = 'walk';
		replayCanvasMouse('mousemove', _gesture.lastX, _gesture.lastY);
		replayCanvasMouse('mousedown', _gesture.lastX, _gesture.lastY);
	}, HOLD_WALK_MS);
}

function onCanvasTouchMove(e) {
	if (!_gesture.active) {
		return;
	}
	if (e.touches.length > 1) {
		if (_gesture.mode === 'walk') {
			replayCanvasMouse('mouseup', _gesture.lastX, _gesture.lastY);
		}
		resetGesture();
		return;
	}

	const t = findTouchById(e.touches, _gesture.touchId);
	if (!t) {
		return;
	}

	if (e.cancelable) {
		e.preventDefault();
	}
	e.stopImmediatePropagation();

	const dx = t.clientX - _gesture.lastX;
	const dy = t.clientY - _gesture.lastY;
	_gesture.lastX = t.clientX;
	_gesture.lastY = t.clientY;

	if (_gesture.mode === 'pending') {
		const moved = Math.hypot(t.clientX - _gesture.startX, t.clientY - _gesture.startY);
		if (moved >= DRAG_THRESHOLD_PX) {
			clearHoldTimer();
			_gesture.mode = 'rotate';
			applyCameraDelta(t.clientX - _gesture.startX, t.clientY - _gesture.startY);
		}
		return;
	}

	if (_gesture.mode === 'rotate') {
		applyCameraDelta(dx, dy);
	} else if (_gesture.mode === 'walk') {
		replayCanvasMouse('mousemove', t.clientX, t.clientY);
	}
}

function onCanvasTouchEnd(e) {
	if (!_gesture.active) {
		return;
	}
	const ended = findTouchById(e.changedTouches, _gesture.touchId);
	if (!ended) {
		return;
	}

	const mode = _gesture.mode;
	const x = ended.clientX;
	const y = ended.clientY;
	resetGesture();

	if (e.cancelable) {
		e.preventDefault();
	}
	e.stopImmediatePropagation();

	if (mode === 'pending') {
		// Short tap: forward cleanly to walk / attack / loot / NPC
		replayCanvasMouse('mousemove', x, y);
		replayCanvasMouse('mousedown', x, y);
		replayCanvasMouse('mouseup', x, y);
	} else if (mode === 'walk') {
		replayCanvasMouse('mouseup', x, y);
	}
}

/* =========================================================================
 * Dedicated MobileUI Camera Orb (Drag to Rotate / Tap Toggle / Double-Tap North)
 * ========================================================================= */

function syncOrbVisual() {
	if (!_root) {
		return;
	}
	const orb = _root.querySelector('#camRotateOrb');
	if (!orb) {
		return;
	}
	orb.classList.toggle('is-active', !!_prefs.canvasSwipe);
	orb.title = _prefs.canvasSwipe
		? '1-Hand Rotate: ON (Drag orb or map | Double-tap to reset North)'
		: '1-Hand Rotate: Orb Only (Drag orb | Tap to enable map swipe)';
}

function bindCameraOrb(orb) {
	if (!orb || orb.__camRotateBound) {
		return;
	}
	orb.__camRotateBound = true;

	orb.addEventListener(
		'touchstart',
		e => {
			if (e.touches.length !== 1) {
				return;
			}
			e.stopPropagation();
			if (e.cancelable) {
				e.preventDefault();
			}
			captureDefaultPitch();
			const t = e.touches[0];
			_orb.active = true;
			_orb.touchId = t.identifier;
			_orb.moved = false;
			_orb.startX = t.clientX;
			_orb.startY = t.clientY;
			_orb.lastX = t.clientX;
			_orb.lastY = t.clientY;
			orb.classList.add('is-dragging');
		},
		{ passive: false }
	);

	orb.addEventListener(
		'touchmove',
		e => {
			if (!_orb.active) {
				return;
			}
			const t = findTouchById(e.touches, _orb.touchId);
			if (!t) {
				return;
			}
			e.stopPropagation();
			if (e.cancelable) {
				e.preventDefault();
			}
			const dx = t.clientX - _orb.lastX;
			const dy = t.clientY - _orb.lastY;
			_orb.lastX = t.clientX;
			_orb.lastY = t.clientY;

			if (!_orb.moved && Math.hypot(t.clientX - _orb.startX, t.clientY - _orb.startY) >= 6) {
				_orb.moved = true;
			}
			if (_orb.moved) {
				applyCameraDelta(dx * 1.25, dy * 1.1);
			}
		},
		{ passive: false }
	);

	const endOrb = e => {
		if (!_orb.active) {
			return;
		}
		if (e.changedTouches && !findTouchById(e.changedTouches, _orb.touchId)) {
			return;
		}
		e.stopPropagation();
		const wasDrag = _orb.moved;
		_orb.active = false;
		_orb.touchId = -1;
		orb.classList.remove('is-dragging');

		if (!wasDrag) {
			const now = Date.now();
			if (now - _lastOrbTapAt <= DOUBLE_TAP_MS) {
				_lastOrbTapAt = 0;
				resetCameraNorth();
			} else {
				_lastOrbTapAt = now;
				_prefs.canvasSwipe = !_prefs.canvasSwipe;
				_prefs.save();
				syncOrbVisual();
			}
		}
	};

	orb.addEventListener('touchend', endOrb, { passive: false });
	orb.addEventListener('touchcancel', endOrb, { passive: false });
}

/* =========================================================================
 * Public API
 * ========================================================================= */

const CameraRotate = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks || null;
		captureDefaultPitch();

		if (!_bound) {
			_bound = true;
			window.addEventListener('touchstart', onCanvasTouchStart, { capture: true, passive: false });
			window.addEventListener('touchmove', onCanvasTouchMove, { capture: true, passive: false });
			window.addEventListener('touchend', onCanvasTouchEnd, { capture: true, passive: false });
			window.addEventListener('touchcancel', onCanvasTouchEnd, { capture: true, passive: false });
		}

		const orb = root && root.querySelector('#camRotateOrb');
		if (orb) {
			bindCameraOrb(orb);
		}
		syncOrbVisual();
	},

	resetNorth() {
		resetCameraNorth();
	},

	destroy() {
		resetGesture();
		if (_bound) {
			_bound = false;
			window.removeEventListener('touchstart', onCanvasTouchStart, { capture: true });
			window.removeEventListener('touchmove', onCanvasTouchMove, { capture: true });
			window.removeEventListener('touchend', onCanvasTouchEnd, { capture: true });
			window.removeEventListener('touchcancel', onCanvasTouchEnd, { capture: true });
		}
	}
};

export default CameraRotate;