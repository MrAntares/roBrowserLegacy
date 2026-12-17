/**
 * UI/Components/Achievement/AchScrollBar.js
 *
 * UIAchScrollBar: an 11px UIScrollBar drawn with achievement_re's scroll_v_*
 * bitmaps (the list's and the tab's).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';

/** UIAchScrollBar(): arrowLength 11, thickness 11 */
export const ACH_SCROLL_ARROW = 11;
export const ACH_SCROLL_WIDTH = 11;

export const ACH_SCROLL_PART = { UP: 0, UP_PAGE: 1, THUMB: 2, DOWN_PAGE: 3, DOWN: 4 };
const PART = ACH_SCROLL_PART;

const IMAGE_FILES = {
	middle: 'achievement_re/scroll_v_bg_mid.bmp',
	bottom: 'achievement_re/scroll_v_bg_down.bmp',
	up: 'achievement_re/scroll_v_arrow_up.bmp',
	down: 'achievement_re/scroll_v_arrow_down.bmp',
	thumbUp: 'achievement_re/scroll_v_thumb_up.bmp',
	thumbMiddle: 'achievement_re/scroll_v_thumb_mid.bmp',
	thumbDown: 'achievement_re/scroll_v_thumb_down.bmp'
};

const _images = {};

function getImage(key) {
	if (!_images[key]) {
		const image = new Image();
		_images[key] = image;
		Client.loadFile(DB.INTERFACE_PATH + IMAGE_FILES[key], uri => {
			if (typeof uri === 'string') {
				image.src = uri;
			}
		});
	}
	return _images[key];
}

/** UIScrollBar::ThumbLength (the 8px minimum is off: minimumThumb is 0) */
export function achThumbLength(height, range) {
	let length = height - 2 * ACH_SCROLL_ARROW;
	if (range.total !== 0) {
		length = Math.trunc((length * range.visible) / range.total);
	}
	return Math.max(2, length);
}

/** UIScrollBar::ThumbOffset */
export function achThumbOffset(height, range, position) {
	if (!range.maximum) {
		return 0;
	}
	const travel = height - 2 * ACH_SCROLL_ARROW - achThumbLength(height, range);
	return Math.trunc((travel * position) / range.maximum);
}

/** UIScrollBar::Part for a vertical bar */
export function achScrollPart(height, range, position, y) {
	if (!range.maximum || y < 0 || y >= height) {
		return -1;
	}
	if (y < ACH_SCROLL_ARROW) {
		return PART.UP;
	}
	const offset = achThumbOffset(height, range, position);
	if (y < ACH_SCROLL_ARROW + offset) {
		return PART.UP_PAGE;
	}
	if (y < ACH_SCROLL_ARROW + achThumbLength(height, range) + offset) {
		return PART.THUMB;
	}
	if (y < height - ACH_SCROLL_ARROW) {
		return PART.DOWN_PAGE;
	}
	return PART.DOWN;
}

/** UIAchScrollBar::Paint */
function paint(canvas, range, position) {
	const ctx = canvas.getContext('2d');
	const height = canvas.height;
	ctx.clearRect(0, 0, canvas.width, height);
	if (!range.maximum) {
		return;
	}
	const draw = (key, y) => {
		const img = getImage(key);
		if (img.complete && img.naturalWidth) {
			ctx.drawImage(img, 0, y);
		}
	};
	for (let index = 0; index < Math.trunc(height / ACH_SCROLL_WIDTH); index++) {
		draw('middle', ACH_SCROLL_WIDTH * index);
	}
	draw('bottom', height - ACH_SCROLL_WIDTH);
	draw('up', 0);
	draw('down', height - ACH_SCROLL_ARROW);

	let y = achThumbOffset(height, range, position) + ACH_SCROLL_ARROW;
	draw('thumbUp', y);
	const end = achThumbLength(height, range) - 4 + y;
	while ((y += 4) < end) {
		draw('thumbMiddle', y);
	}
	draw('thumbDown', end);
}

/**
 * A scroll bar in `parent` at (x, y), `height` tall. The owner keeps the
 * position: `onScroll(kind, value)` is UM_SCROLLVERT (kind 'line', value rows),
 * UM_SCROLLVERTPAGEUP ('pageUp') or UM_SCROLLVERTPAGEDOWN ('pageDown'), and
 * answers how many rows it moved.
 *
 * @param {HTMLElement} parent
 * @param {function(string, number): number} onScroll
 */
export function createAchScrollBar(parent, onScroll) {
	const canvas = document.createElement('canvas');
	canvas.className = 'ach-scrollbar';
	canvas.width = ACH_SCROLL_WIDTH;
	canvas.style.position = 'absolute';
	canvas.style.width = ACH_SCROLL_WIDTH + 'px';
	parent.appendChild(canvas);

	let range = { maximum: 0, visible: 0, total: 0 };
	let position = 0;
	let drag = null;

	const repaint = () => {
		canvas.style.pointerEvents = range.maximum ? 'auto' : 'none';
		paint(canvas, range, position);
	};
	Object.keys(IMAGE_FILES).forEach(key => {
		const image = getImage(key);
		if (!image.complete || !image.naturalWidth) {
			image.addEventListener('load', repaint, { once: true });
		}
	});

	// UIScrollBar::OnMouseMove while captured: rows by how far the thumb was dragged
	const onMove = event => {
		const travel = canvas.height - 2 * ACH_SCROLL_ARROW - achThumbLength(canvas.height, range);
		if (!drag || travel <= 0) {
			return;
		}
		const y = event.clientY - canvas.getBoundingClientRect().top;
		const delta = Math.trunc(((y - drag.pressY) * (range.maximum + 1)) / travel) - drag.amount;
		if (delta !== 0) {
			drag.amount += onScroll('line', delta);
		}
	};
	const onUp = () => {
		drag = null;
		canvas.removeEventListener('pointermove', onMove);
		canvas.removeEventListener('pointerup', onUp);
		canvas.removeEventListener('pointercancel', onUp);
	};

	// The window's own mousedown handlers must not see presses on the bar
	canvas.addEventListener('mousedown', event => {
		event.preventDefault();
		event.stopPropagation();
	});

	// UIScrollBar::OnLBtnDown (pointer events, so touch drags the thumb too)
	canvas.style.touchAction = 'none';
	canvas.addEventListener('pointerdown', event => {
		if (event.pointerType === 'mouse' && event.button !== 0) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const y = event.clientY - canvas.getBoundingClientRect().top;
		switch (achScrollPart(canvas.height, range, position, y)) {
			case PART.UP:
				onScroll('line', -1);
				break;
			case PART.UP_PAGE:
				onScroll('pageUp', 0);
				break;
			case PART.THUMB:
				drag = { pressY: y, amount: 0 };
				try {
					canvas.setPointerCapture(event.pointerId);
				} catch (_e) {
					// The pointer is already gone: the drag ends with it
				}
				canvas.addEventListener('pointermove', onMove);
				canvas.addEventListener('pointerup', onUp);
				canvas.addEventListener('pointercancel', onUp);
				break;
			case PART.DOWN_PAGE:
				onScroll('pageDown', 0);
				break;
			case PART.DOWN:
				onScroll('line', 1);
				break;
		}
	});

	return {
		canvas,
		/** UIScrollBar::Configure / Move */
		place(x, y, height) {
			canvas.style.left = x + 'px';
			canvas.style.top = y + 'px';
			canvas.height = height;
			canvas.style.height = height + 'px';
			repaint();
		},
		/** UIScrollBar::SetRange */
		setRange(maximum, visible, total) {
			range = { maximum, visible, total };
			position = Math.min(position, maximum);
			repaint();
		},
		/** UIScrollBar::SetPosition */
		setPosition(value) {
			position = value;
			repaint();
		}
	};
}

/**
 * Touch swipes on `element` scroll it: `onRows(rows)` once per `rowHeight` px
 * the finger moves (up scrolls down, like a native list). A touch on one of
 * the scroll bars is the thumb's own drag, not a swipe.
 *
 * The moves are followed on the touched element itself: touch events keep
 * going to it even when a repaint takes it out of the page (a row's tracking
 * icon), where they would no longer reach `element`.
 *
 * @param {HTMLElement} element
 * @param {number} rowHeight
 * @param {function(number): number} onRows - answers how many rows it moved
 */
export function attachSwipeScroll(element, rowHeight, onRows) {
	element.addEventListener(
		'touchstart',
		event => {
			const target = event.target;
			if (event.touches.length !== 1 || !target || (target.closest && target.closest('.ach-scrollbar'))) {
				return;
			}
			let lastY = event.touches[0].clientY;
			let travel = 0;
			const onMove = moveEvent => {
				if (moveEvent.touches.length !== 1) {
					return;
				}
				const y = moveEvent.touches[0].clientY;
				travel += lastY - y;
				lastY = y;
				const rows = Math.trunc(travel / rowHeight);
				if (rows !== 0) {
					travel -= rows * rowHeight;
					onRows(rows);
				}
				moveEvent.preventDefault();
			};
			const onEnd = () => {
				target.removeEventListener('touchmove', onMove);
				target.removeEventListener('touchend', onEnd);
				target.removeEventListener('touchcancel', onEnd);
			};
			target.addEventListener('touchmove', onMove, { passive: false });
			target.addEventListener('touchend', onEnd);
			target.addEventListener('touchcancel', onEnd);
		},
		{ passive: true }
	);
}
