/**
 * Core/Mobile.js
 *
 * Help to handle touch devices
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */
// TODO: resize event on mobile keyboard bug
// TODO: body overflow
// TODO: responsive design

/**
 * Import dependencies
 */
import Context from 'Core/Context.js';
import Events from 'Core/Events.js';
import Camera from 'Renderer/Camera.js';
import Session from 'Engine/SessionStorage.js';
import Mouse from 'Controls/MouseEventHandler.js';
import KEYS from 'Controls/KeyEventHandler.js';
import MobileUI from 'UI/Components/MobileUI/MobileUI.js';

/**
 * Detect iOS / iPadOS (WebKit touch quirks)
 */
const _isIOS =
	/iPad|iPhone|iPod/.test(navigator.userAgent) ||
	(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * @var {boolean} is doing a gesture ?
 */
let _processGesture = false;

/**
 * @var {number} save angle and scale value
 */
let _scale, _angle, _touches, _intersect;

/**
 * Timer to detect delayed click
 */
let _timer = -1;

/**
 * Long-press detection (emulates right-click context menu on players/pets)
 */
const LONG_PRESS_DELAY = 500;
const LONG_PRESS_MOVE_TOLERANCE = 15;
let _longPressTimer = -1;
let _longPressTriggered = false;
let _touchStartX = 0;
let _touchStartY = 0;

/**
 * UI tap & double-tap synthesis (fixes iOS Safari missing dblclick & swallowed first taps)
 */
const DOUBLE_TAP_DELAY = 350;
const DOUBLE_TAP_DISTANCE = 32;
const UI_TAP_MOVE_TOLERANCE = 15;
const NATIVE_CLICKABLE_SELECTOR = 'a, button, label, input, textarea, select, option, [contenteditable]';
const FORM_CONTROL_SELECTOR = 'input, textarea, select, option, [contenteditable]';
const ITEM_CONTAINER_SELECTOR = '.item, .icon, .slot, .draggable, .node, .option, li, tr';

let _uiTapTarget = null;
let _uiTapStartX = 0;
let _uiTapStartY = 0;
let _uiTapStartTime = 0;
let _uiTapMoved = false;
let _uiTapIsForm = false;
let _uiTapIsNativeClickable = false;

let _lastTapTime = 0;
let _lastTapX = 0;
let _lastTapY = 0;
let _lastTapTarget = null;
let _lastSynthDblClickTime = 0;
let _fallbackClickTimer = -1;

/**
 * @var {boolean} current touch sequence started on an interactive UI element
 * (owned by the UI until every finger is lifted)
 */
let _uiTouch = false;

/**
 * @var {boolean} the page itself is zoomed in (browser pinch or input focus zoom):
 * touches are left to the browser so the user can pinch the page back out
 */
let _pageZoomed = false;

/**
 * Viewport meta applied when the host page doesn't define one: `width=device-width` keeps
 * mobile browsers from laying the page out at desktop width (and zooming into focused
 * inputs to compensate), `maximum-scale=1` suppresses the input focus zoom on iOS WebKit.
 */
const VIEWPORT_META = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';

/**
 * Elements that must receive the tap themselves (as synthesized mouse
 * events) instead of being treated as a click on the map.
 */
const UI_TOUCH_SELECTOR =
	'input, textarea, select, button, a, label, [contenteditable], ui-button, [data-background], [data-hover], [data-down], .event_add_cursor, td.tab, .draggable, .item, .icon, .slot, [draggable="true"], .ro-scrollable, .ro-custom-scrollbar, #ContextMenu, .context-menu, #ChatBox .header, #ChatBox .resize';

/**
 * Does the touch land on an interactive UI element (walking through Shadow DOM) ?
 *
 * @param {TouchEvent} event
 * @return {boolean}
 */
function isUITouch(event) {
	const path = event.composedPath ? event.composedPath() : [event.target];

	for (const node of path) {
		if (!(node instanceof Element)) {
			continue;
		}

		if (node instanceof HTMLCanvasElement) {
			return false;
		}

		if (node.matches(UI_TOUCH_SELECTOR)) {
			return true;
		}

		// Also allow touch scrolling on native scrollable UI containers
		if (
			node !== document.documentElement &&
			node !== document.body &&
			node.scrollHeight > node.clientHeight + 1
		) {
			const overflowY = getComputedStyle(node).overflowY;
			if (overflowY === 'auto' || overflowY === 'scroll') {
				return true;
			}
		}
	}

	return false;
}

/**
 * Clear pending iOS fallback single-click timer
 */
function clearFallbackClick() {
	if (_fallbackClickTimer > -1) {
		window.clearTimeout(_fallbackClickTimer);
		_fallbackClickTimer = -1;
	}
}

/**
 * Check if two tap targets refer to the same UI item (handles hover overlays appearing between taps)
 */
function isSameTapTarget(a, b) {
	if (!a || !b) {
		return false;
	}
	if (a === b || a.contains(b) || b.contains(a)) {
		return true;
	}
	const boxA = a.closest ? a.closest(ITEM_CONTAINER_SELECTOR) : null;
	const boxB = b.closest ? b.closest(ITEM_CONTAINER_SELECTOR) : null;
	return !!(boxA && boxA === boxB);
}

/**
 * Capture-phase UI tap tracker: sees taps inside Shadow DOM and .ro-scrollable
 * containers so iPhone gets reliable single-tap and double-tap (dblclick) events.
 */
function onUITapStart(event) {
	clearFallbackClick();

	if (event.touches.length !== 1) {
		_uiTapTarget = null;
		return;
	}

	const path = event.composedPath ? event.composedPath() : [event.target];
	const target = path[0];
	if (!(target instanceof Element)) {
		_uiTapTarget = null;
		return;
	}

	// Skip game canvas, MobileUI (has its own touch handler), and custom scrollbar controls
	for (const node of path) {
		if (!(node instanceof Element)) {
			continue;
		}
		if (
			node instanceof HTMLCanvasElement ||
			node.id === 'MobileUI' ||
			node.classList.contains('ro-custom-scrollbar')
		) {
			_uiTapTarget = null;
			return;
		}
	}

	const touch = event.touches[0];
	_uiTapTarget = target;
	_uiTapStartX = touch.clientX;
	_uiTapStartY = touch.clientY;
	_uiTapStartTime = Date.now();
	_uiTapMoved = false;
	_uiTapIsForm = !!target.closest(FORM_CONTROL_SELECTOR);
	_uiTapIsNativeClickable = !!target.closest(NATIVE_CLICKABLE_SELECTOR);
}

function onUITapMove(event) {
	if (!_uiTapTarget) {
		return;
	}
	if (event.touches.length !== 1) {
		_uiTapMoved = true;
		return;
	}
	const touch = event.touches[0];
	if (Math.hypot(touch.clientX - _uiTapStartX, touch.clientY - _uiTapStartY) > UI_TAP_MOVE_TOLERANCE) {
		_uiTapMoved = true;
	}
}

function onUITapEnd(event) {
	const target = _uiTapTarget;
	_uiTapTarget = null;

	if (!target || _uiTapMoved || _uiTapIsForm || event.touches.length > 0) {
		return;
	}

	const now = Date.now();
	if (now - _uiTapStartTime > 450) {
		return;
	}

	const touch = event.changedTouches[0];
	if (!touch) {
		return;
	}

	const clientX = touch.clientX;
	const clientY = touch.clientY;
	const screenX = touch.screenX;
	const screenY = touch.screenY;

	const isDoubleTap =
		_lastTapTarget &&
		now - _lastTapTime <= DOUBLE_TAP_DELAY &&
		Math.hypot(clientX - _lastTapX, clientY - _lastTapY) <= DOUBLE_TAP_DISTANCE &&
		isSameTapTarget(target, _lastTapTarget);

	if (isDoubleTap) {
		clearFallbackClick();
		_lastTapTime = 0;
		_lastTapTarget = null;
		_lastSynthDblClickTime = now;

		// Dispatch dblclick after the second tap's click settles
		window.setTimeout(() => {
			if (!target.isConnected) {
				return;
			}
			target.dispatchEvent(
				new MouseEvent('dblclick', {
					bubbles: true,
					cancelable: true,
					composed: true,
					view: window,
					detail: 2,
					clientX,
					clientY,
					screenX,
					screenY,
					button: 0,
					buttons: 0
				})
			);
		}, 0);
		return;
	}

	_lastTapTime = now;
	_lastTapX = clientX;
	_lastTapY = clientY;
	_lastTapTarget = target;

	// iOS Safari sticky-hover workaround: if Safari swallows a tap on a custom div/span
	// instead of dispatching click, synthesize mousedown/mouseup/click after 60ms.
	if (_isIOS && !_uiTapIsNativeClickable) {
		_fallbackClickTimer = window.setTimeout(() => {
			_fallbackClickTimer = -1;
			if (!target.isConnected) {
				return;
			}
			const opts = {
				bubbles: true,
				cancelable: true,
				composed: true,
				view: window,
				detail: 1,
				clientX,
				clientY,
				screenX,
				screenY,
				button: 0,
				buttons: 1
			};
			target.dispatchEvent(new MouseEvent('mousedown', opts));
			target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
			target.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
		}, 60);
	}
}

/**
 * Cancel pending long-press timer
 */
function clearLongPress() {
	if (_longPressTimer > -1) {
		Events.clearTimeout(_longPressTimer);
		_longPressTimer = -1;
	}
}

/**
 * Trigger right-click context menu on entity after holding finger still
 */
const triggerLongPress = () => {
	_longPressTimer = -1;

	if (_processGesture || _uiTouch) {
		return;
	}

	if (Mobile.onLongPress && Mobile.onLongPress()) {
		_longPressTriggered = true;
		_intersect = false;
		Mouse.intersect = false;
	}
};

/**
 * Make sure the document has a viewport meta (see VIEWPORT_META).
 */
function ensureViewportMeta() {
	if (!document.head || document.head.querySelector('meta[name="viewport"]')) {
		return;
	}

	const meta = document.createElement('meta');
	meta.name = 'viewport';
	meta.content = VIEWPORT_META;
	document.head.appendChild(meta);
}

/**
 * Track the browser page zoom (visual viewport smaller than the layout viewport).
 * Threshold is 1.08 to avoid false lockouts from iOS Safari viewport rounding.
 */
function onVisualViewportResize() {
	_pageZoomed = window.visualViewport.scale > 1.08;
	document.body.classList.toggle('ro-page-zoomed', _pageZoomed);
}

/**
 * @namespace Mobile
 */
class Mobile {
	/**
	 * Initialize
	 */
	static init() {}
}

/**
 * Return distance between touches
 *
 * @param {TouchList} touches
 * @return {number} distance
 */
function touchDistance(touches) {
	const x = touches[0].clientX - touches[1].clientX;
	const y = touches[0].clientY - touches[1].clientY;

	return Math.sqrt(x * x + y * y);
}

/**
 * Get angle from touches
 *
 * @param {TouchList} touches
 * @return {number} rotation angle
 */
function touchAngle(touches) {
	const x = touches[0].clientX - touches[1].clientX;
	const y = touches[0].clientY - touches[1].clientY;

	return (Math.atan2(y, x) * 180) / Math.PI;
}

/**
 * Get translation size (width)
 *
 * @param {TouchList} old touches
 * @param {TouchList} new touches
 */
function touchTranslationX(oldTouches, touches) {
	const x1 = touches[0].clientX - oldTouches[0].clientX;
	const x2 = touches[1].clientX - oldTouches[1].clientX;

	if (
		x1 &&
		x2 && // need a direction
		x1 < 0 === x2 < 0 && // same direction
		Math.abs(1 - x1 / x2) < 0.25 // need a coordinate movement
	) {
		return (x1 + x2) >> 1;
	}

	return 0;
}

/**
 * Get translation size (height)
 *
 * @param {TouchList} old touches
 * @param {TouchList} new touches
 */
function touchTranslationY(oldTouches, touches) {
	const y1 = touches[0].clientY - oldTouches[0].clientY;
	const y2 = touches[1].clientY - oldTouches[1].clientY;

	if (
		y1 &&
		y2 && // need a direction
		y1 < 0 === y2 < 0 && // same direction
		Math.abs(1 - y1 / y2) < 0.25 // need a coordinate movement
	) {
		return (y1 + y2) >> 1;
	}

	return 0;
}

/**
 * Delayed tap on the map: only dispatched when no gesture started meanwhile
 */
const delayedClick = () => {
	if (_processGesture || _longPressTriggered) {
		return;
	}

	_timer = -1;

	if (Mobile.onTouchStart) {
		Mobile.onTouchStart();
	}

	if (!_intersect && Mobile.onTouchEnd) {
		Mobile.onTouchEnd();
	}

	Mouse.intersect = _intersect;
};

/**
 * Start touching the screen
 * Process gesture, or action
 */
const onTouchStart = event => {
	_touches = event.touches;

	// Let the browser deliver the tap to the UI element as mouse events
	// (mouseenter/mousedown/click), exactly like a mouse would do.
	// Extra fingers landing during a UI touch stay with the UI too.
	if (_pageZoomed) {
		_uiTouch = true;
	} else if (_touches.length === 1) {
		_uiTouch = isUITouch(event);
	}
	if (_uiTouch) {
		clearLongPress();
		if (_timer > -1) {
			Events.clearTimeout(_timer);
			_timer = -1;
		}
		return;
	}

	event.preventDefault();
	event.stopImmediatePropagation();

	clearLongPress();
	_longPressTriggered = false;

	// If a previous quick tap already lifted and is still queued, flush it
	// so rapid double-taps on the map or entities are never dropped.
	if (_timer > -1) {
		Events.clearTimeout(_timer);
		_timer = -1;
		if (_touches.length === 1 && !_intersect) {
			delayedClick();
		}
	}

	// Gesture
	if (_touches.length > 1) {
		_scale = touchDistance(_touches);
		_angle = touchAngle(_touches);
		_processGesture = true;
		return;
	}

	_touchStartX = _touches[0].clientX;
	_touchStartY = _touches[0].clientY;
	Mouse.screen.x = _touchStartX;
	Mouse.screen.y = _touchStartY;

	if (!Session.FreezeUI) {
		Mouse.intersect = true;
		_intersect = true;
	}

	_timer = Events.setTimeout(delayedClick, 100);
	_longPressTimer = Events.setTimeout(triggerLongPress, LONG_PRESS_DELAY);
};

/**
 * Hook touch end to know when a gesture end
 * process OnMouseUp if no gesture detected
 */
function onTouchEnd(event) {
	clearLongPress();

	if (_longPressTriggered) {
		if (event.touches.length === 0) {
			_longPressTriggered = false;
		}
		return;
	}

	if (_uiTouch) {
		if (event.touches.length === 0) {
			_uiTouch = false;
		}
		return;
	}

	if (_processGesture) {
		_processGesture = false;
		KEYS.SHIFT = false;
		Camera.rotate(false);
		return;
	}

	if (_timer > -1) {
		_intersect = false;
		return;
	}

	if (Mobile.onTouchEnd) {
		Mobile.onTouchEnd();
	}

	Mouse.intersect = false;
}

/**
 * The browser aborted the touch sequence: drop any pending tap or gesture
 * without acting on the map.
 */
function onTouchCancel(event) {
	clearLongPress();
	clearFallbackClick();
	_uiTapTarget = null;

	// A cancelled gesture must end even if a finger remains on screen
	if (event.touches.length > 0 && !_processGesture) {
		return;
	}

	if (_longPressTriggered) {
		_longPressTriggered = false;
	} else if (_uiTouch) {
		_uiTouch = false;
	} else if (_processGesture) {
		_processGesture = false;
		KEYS.SHIFT = false;
		Camera.rotate(false);
	} else if (_timer > -1) {
		Events.clearTimeout(_timer);
		_timer = -1;
	} else if (Mobile.onTouchEnd) {
		// Map press already dispatched: release it so walking stops
		Mobile.onTouchEnd();
	}

	_intersect = false;
	Mouse.intersect = false;
}

/**
 * Process gesture (scale, rotate)
 * Else move.
 */
function onTouchMove(event) {
	if (_uiTouch) {
		return;
	}

	event.stopImmediatePropagation();

	if (_longPressTriggered) {
		return;
	}

	const touches = event.touches;

	if (
		_longPressTimer > -1 &&
		touches.length === 1 &&
		Math.hypot(touches[0].clientX - _touchStartX, touches[0].clientY - _touchStartY) > LONG_PRESS_MOVE_TOLERANCE
	) {
		clearLongPress();
	}

	Mouse.screen.x = touches[0].clientX;
	Mouse.screen.y = touches[0].clientY;

	// Not in gesture, just process
	if (!_processGesture) {
		return;
	}

	const scale = touchDistance(touches) - _scale;
	const x = Math.abs(touchTranslationX(_touches, touches));
	const y = Math.abs(touchTranslationY(_touches, touches));

	if (!Camera.action.active && (x > 10 || y > 10)) {
		KEYS.SHIFT = y > x;
		Camera.rotate(true);
		return;
	}

	// Process zoom
	if (Math.abs(scale) > 10) {
		Camera.zoomFinal -= scale * 0.1;
		Camera.zoomFinal = Math.min(
			Camera.zoomFinal,
			Math.abs(Camera.altitudeTo - Camera.altitudeFrom) * Camera.MAX_ZOOM
		);
		Camera.zoomFinal = Math.max(Camera.zoomFinal, 2.0);
	}
}

// Add full screen on mobile (skip iOS: iPhone Safari does not support document Fullscreen API)
if (!_isIOS && Math.max(screen.availHeight, screen.availWidth) <= 800) {
	// Fullscreen on action
	window.addEventListener('touchstart', () => {
		if (!Context.isFullScreen()) {
			Context.requestFullScreen();
		}
	});
}

// Add mobile UI on touch
function touchDevice(event) {
	Session.isTouchDevice = true;

	if (Session.Playing) {
		// Already playing, don't wait for map change, just show it
		// If the guide popup opened, the activating touch must not reach the map
		if (MobileUI.show()) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}
}
window.addEventListener('touchstart', touchDevice, { once: true, passive: false });

ensureViewportMeta();

if (window.visualViewport) {
	window.visualViewport.addEventListener('resize', onVisualViewportResize);
	onVisualViewportResize();
}

// Capture-phase UI tap & double-tap support (fixes iPhone Safari)
window.addEventListener('touchstart', onUITapStart, { capture: true, passive: true });
window.addEventListener('touchmove', onUITapMove, { capture: true, passive: true });
window.addEventListener('touchend', onUITapEnd, { capture: true, passive: true });
window.addEventListener(
	'click',
	event => {
		if (event.isTrusted) {
			clearFallbackClick();
		}
	},
	{ capture: true }
);
window.addEventListener(
	'dblclick',
	event => {
		if (event.isTrusted && Date.now() - _lastSynthDblClickTime < 450) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	},
	{ capture: true }
);

// Touch controls
window.addEventListener('touchstart', onTouchStart, { passive: false });
window.addEventListener('touchend', onTouchEnd);
window.addEventListener('touchcancel', onTouchCancel);
window.addEventListener('touchmove', onTouchMove, { passive: false });
window.addEventListener(
	'touchstart',
	() => {
		document.body.classList.add('ro-touch-input');
	},
	{ capture: true }
);

const onPointerInput = event => {
	if (event.pointerType === 'mouse') {
		document.body.classList.remove('ro-touch-input');
	}
};
window.addEventListener('pointermove', onPointerInput);
window.addEventListener('pointerdown', onPointerInput);

/**
 * Export
 */
export default Mobile;