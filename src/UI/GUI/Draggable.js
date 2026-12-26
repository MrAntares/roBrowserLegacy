/**
 * UI/GUI/Draggable.js
 *
 * Unified Mouse + Touch drag-and-drop for all GUIComponents (v6.2).
 */

import UIPreferences from 'Preferences/UI.js';
import { getRenderer } from 'UI/GUI/GUIDeps.js';

let _snapCache = [];

const INTERACTIVE_SELECTOR =
	'button, ui-button, input, textarea, select, option, a, label, [contenteditable="true"], .close, .mini, .base, .icon, .no-drag, .ro-custom-scrollbar';

export function attachDraggable(component, handle) {
	const host = component._host;
	const SNAP_DISTANCE = 10;
	const DRAG_THRESHOLD = 5;

	if (!host) return component;

	component._isDraggable = true;

	let handleEl;
	if (!handle) {
		handleEl = host;
	} else if (typeof handle === 'string') {
		handleEl =
			(component._shadow && component._shadow.querySelector(handle)) ||
			(component._container && component._container.querySelector(handle));
	} else if (handle instanceof HTMLElement) {
		handleEl = handle;
	} else {
		handleEl = handle[0] || handle;
	}

	if (!handleEl || handleEl.__roUnifiedDragBound) return component;
	handleEl.__roUnifiedDragBound = true;

	// Prevent browser scroll/gestures on dedicated titlebars & headers
	if (handleEl !== host) {
		handleEl.style.touchAction = 'none';
		handleEl.style.cursor = 'grab';
	}

	let activePointerId = null;
	let dragging = false;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;
	let width = 0;
	let height = 0;

	const buildSnapCache = () => {
		_snapCache = [];
		if (!UIPreferences.windowmagnet || !component.manager) return;
		const hostParent = host.offsetParent;
		const components = component.manager.components;
		for (const name in components) {
			const other = components[name];
			if (!other || other === component || !other.__active || !other.needFocus) continue;
			const el = other._host || (other.ui && other.ui[0]);
			if (!el || el.style.display === 'none') continue;
			if (hostParent && el.offsetParent && el.offsetParent !== hostParent) continue;
			const r = el.getBoundingClientRect();
			if (r.width <= 0 || r.height <= 0) continue;
			_snapCache.push({
				left: r.left,
				top: r.top,
				right: r.right,
				bottom: r.bottom
			});
		}
	};

	const onMove = event => {
		if (activePointerId === null || event.pointerId !== activePointerId) return;

		const dx = event.clientX - startX;
		const dy = event.clientY - startY;

		if (!dragging) {
			if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
			dragging = true;
			buildSnapCache();
			host.style.transition = '';
			host.style.right = 'auto';
			host.style.bottom = 'auto';
			host.style.transform = 'none';
			host.style.left = `${Math.round(origLeft)}px`;
			host.style.top = `${Math.round(origTop)}px`;
			host.style.opacity = '0.88';
			if (handleEl !== host) {
				handleEl.style.cursor = 'grabbing';
			}
		}

		if (event.cancelable) event.preventDefault();
		event.stopPropagation();

		const viewW = window.innerWidth || getRenderer()?.width || 800;
		const viewH = window.innerHeight || getRenderer()?.height || 600;

		let x_ = origLeft + dx;
		let y_ = origTop + dy;

		if (component.magnet) {
			component.magnet.TOP = component.magnet.BOTTOM = component.magnet.LEFT = component.magnet.RIGHT = false;
		}

		// Keep titlebar reachable inside viewport
		const minX = width < viewW - 8 ? 4 : -(width - 80);
		const maxX = width < viewW - 8 ? Math.max(4, viewW - width - 4) : viewW - 80;
		const maxY = Math.max(4, viewH - Math.min(height, 44));
		x_ = Math.max(minX, Math.min(maxX, x_));
		y_ = Math.max(4, Math.min(maxY, y_));

		// Border magnet
		if (Math.abs(x_) < SNAP_DISTANCE && minX >= 0) {
			x_ = 0;
			if (component.magnet) component.magnet.LEFT = true;
		}
		if (Math.abs(y_) < SNAP_DISTANCE) {
			y_ = 0;
			if (component.magnet) component.magnet.TOP = true;
		}
		if (Math.abs(x_ + width - viewW) < SNAP_DISTANCE) {
			x_ = viewW - width;
			if (component.magnet) component.magnet.RIGHT = true;
		}
		if (Math.abs(y_ + height - viewH) < SNAP_DISTANCE) {
			y_ = viewH - height;
			if (component.magnet) component.magnet.BOTTOM = true;
		}

		// Window-to-window snapping
		if (UIPreferences.windowmagnet && _snapCache.length) {
			const lockX = component.magnet && (component.magnet.LEFT || component.magnet.RIGHT);
			const lockY = component.magnet && (component.magnet.TOP || component.magnet.BOTTOM);
			let snapX = null;
			let snapY = null;
			let snapXD = SNAP_DISTANCE + 1;
			let snapYD = SNAP_DISTANCE + 1;

			const checkX = val => {
				const d = Math.abs(val - x_);
				if (d < snapXD) {
					snapXD = d;
					snapX = val;
				}
			};
			const checkY = val => {
				const d = Math.abs(val - y_);
				if (d < snapYD) {
					snapYD = d;
					snapY = val;
				}
			};
			const isNear = (sA, eA, sB, eB) => !(eA + SNAP_DISTANCE < sB || eB + SNAP_DISTANCE < sA);

			for (let i = 0; i < _snapCache.length; i++) {
				const box = _snapCache[i];
				if (!lockX && isNear(y_, y_ + height, box.top, box.bottom)) {
					checkX(box.left);
					checkX(box.right);
					checkX(box.left - width);
					checkX(box.right - width);
				}
				if (!lockY && isNear(x_, x_ + width, box.left, box.right)) {
					checkY(box.top);
					checkY(box.bottom);
					checkY(box.top - height);
					checkY(box.bottom - height);
				}
			}

			if (!lockX && snapX !== null) x_ = snapX;
			if (!lockY && snapY !== null) y_ = snapY;
		}

		host.style.left = `${Math.round(x_)}px`;
		host.style.top = `${Math.round(y_)}px`;
	};

	const onEnd = event => {
		if (activePointerId === null) return;
		if (event && event.pointerId !== undefined && event.pointerId !== activePointerId) return;

		const pid = activePointerId;
		const wasDragging = dragging;
		activePointerId = null;
		dragging = false;
		_snapCache = [];

		window.removeEventListener('pointermove', onMove, true);
		window.removeEventListener('pointerup', onEnd, true);
		window.removeEventListener('pointercancel', onEnd, true);
		window.removeEventListener('blur', onEnd);
		try {
			handleEl.releasePointerCapture(pid);
		} catch (_err) {}

		if (handleEl !== host) {
			handleEl.style.cursor = 'grab';
		}

		if (!wasDragging) return;

		component._userDragged = true;

		if (component.gridSnap) {
			const gw = component.gridSnap.width;
			const gh = component.gridSnap.height;
			const padX = component.gridSnap.padX || 0;
			const padY = component.gridSnap.padY || 0;
			const viewW = window.innerWidth || getRenderer()?.width || 800;
			const viewH = window.innerHeight || getRenderer()?.height || 600;

			const curRect = host.getBoundingClientRect();
			const maxXI = Math.max(0, Math.floor((viewW - width - padX) / gw));
			const maxYI = Math.max(0, Math.floor((viewH - height - padY) / gh));

			let gxi = Math.round((curRect.left - padX) / gw);
			let gyi = Math.round((curRect.top - padY) / gh);
			gxi = Math.max(0, Math.min(gxi, maxXI));
			gyi = Math.max(0, Math.min(gyi, maxYI));

			host.style.transition = `left ${component.snapDuration || 150}ms, top ${component.snapDuration || 150}ms, opacity 150ms`;
			host.style.left = `${gxi * gw + padX}px`;
			host.style.top = `${gyi * gh + padY}px`;
			host.style.opacity = '1';
		} else {
			host.style.transition = 'opacity 150ms';
			host.style.opacity = '1';
		}

		setTimeout(() => {
			host.style.transition = '';
			if (component.onDragEnd) component.onDragEnd();
		}, 160);
	};

	handleEl.addEventListener('pointerdown', event => {
		if (event.pointerType === 'mouse' && event.button !== 0) return;
		if (activePointerId !== null) return;

		const target = event.target;
		if (target && target.closest && target.closest(INTERACTIVE_SELECTOR)) {
			return;
		}

		// When dragging via whole host, let scrollable inner areas scroll normally
		if (handleEl === host && target && target.closest) {
			const scrollable = target.closest('.content, .custom-scroll');
			if (scrollable && scrollable.scrollHeight > scrollable.clientHeight + 2) {
				return;
			}
		}

		if (typeof component.focus === 'function') {
			component.focus();
		}

		const rect = host.getBoundingClientRect();
		activePointerId = event.pointerId;
		dragging = false;
		startX = event.clientX;
		startY = event.clientY;
		origLeft = rect.left;
		origTop = rect.top;
		width = rect.width || host.offsetWidth || 200;
		height = rect.height || host.offsetHeight || 100;

		if (handleEl !== host && event.cancelable) {
			event.preventDefault();
		}
		event.stopPropagation();

		try {
			handleEl.setPointerCapture(event.pointerId);
		} catch (_err) {}

		window.addEventListener('pointermove', onMove, { passive: false, capture: true });
		window.addEventListener('pointerup', onEnd, true);
		window.addEventListener('pointercancel', onEnd, true);
		window.addEventListener('blur', onEnd);
	});

	return component;
}
