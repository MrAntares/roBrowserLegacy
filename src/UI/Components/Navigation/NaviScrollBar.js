/**
 * UI/Components/Navigation/NaviScrollBar.js
 *
 * UIScrollBar_Navi: the 7px scroll bar of the navigation lists (UIListBox_NaviSearch),
 * drawn with navigation_interface3's Navi_scroll_* and Navi_bar_* bitmaps over the
 * list's last 7 columns. Rows are 16px; the list scrolls by whole rows.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';

/** UIScrollBar_Navi(): arrowLength 7, thickness 7 */
export const NAVI_SCROLL_ARROW = 7;
export const NAVI_SCROLL_WIDTH = 7;

/** UIListBox_NaviSearch::OnWheel: six rows a notch */
export const NAVI_SCROLL_WHEEL = 6;

const PART = { UP: 0, UP_PAGE: 1, THUMB: 2, DOWN_PAGE: 3, DOWN: 4 };
export { PART as NAVI_SCROLL_PART };

const IMAGE_FILES = {
	up: 'navigation_interface3/Navi_scroll_up.bmp',
	middle: 'navigation_interface3/Navi_scroll_mid.bmp',
	down: 'navigation_interface3/Navi_scroll_down.bmp',
	thumbUp: 'navigation_interface3/Navi_bar_up.bmp',
	thumbMiddle: 'navigation_interface3/Navi_bar_mid.bmp',
	thumbDown: 'navigation_interface3/Navi_bar_down.bmp'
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

/**
 * UIListBox_NaviSearch::Refresh: the scroll range of a list
 *
 * @param {number} height list height
 * @param {number} count rows
 * @param {number} lineHeight
 * @returns {{maximum:number, visible:number, total:number}}
 */
export function naviScrollRange(height, count, lineHeight = 16) {
	const visible = Math.trunc(height / lineHeight);
	return { maximum: Math.max(0, count - visible), visible, total: count };
}

/**
 * UIScrollBar::ThumbLength (the minimum of 8 is off once the bar has painted)
 */
export function naviThumbLength(height, range) {
	let length = height - 2 * NAVI_SCROLL_ARROW;
	if (range.total !== 0) {
		length = Math.trunc((length * range.visible) / range.total);
	}
	return Math.max(2, length);
}

/**
 * UIScrollBar::ThumbOffset
 */
export function naviThumbOffset(height, range, position) {
	if (!range.maximum) {
		return 0;
	}
	const travel = height - 2 * NAVI_SCROLL_ARROW - naviThumbLength(height, range);
	return Math.trunc((travel * position) / range.maximum);
}

/**
 * UIScrollBar::Part for a vertical bar
 *
 * @returns {number} a NAVI_SCROLL_PART, or -1
 */
export function naviScrollPart(height, range, position, y) {
	if (!range.maximum || y < 0 || y >= height) {
		return -1;
	}
	if (y < NAVI_SCROLL_ARROW) {
		return PART.UP;
	}
	const offset = naviThumbOffset(height, range, position);
	if (y < NAVI_SCROLL_ARROW + offset) {
		return PART.UP_PAGE;
	}
	if (y < NAVI_SCROLL_ARROW + naviThumbLength(height, range) + offset) {
		return PART.THUMB;
	}
	if (y < height - NAVI_SCROLL_ARROW) {
		return PART.DOWN_PAGE;
	}
	return PART.DOWN;
}

/**
 * UIListBox::SendMsg(UM_SCROLLVERT / PAGEUP / PAGEDOWN): the new top row
 *
 * @param {number} top current top row
 * @param {string} kind 'line', 'pageUp' or 'pageDown'
 * @param {number} value rows, for 'line'
 * @param {number} height list height
 * @param {number} count rows
 */
export function naviScrollTop(top, kind, value, height, count, lineHeight = 16) {
	const page = Math.trunc(height / lineHeight);
	let next;
	if (kind === 'pageUp') {
		next = top - page + 1;
	} else if (kind === 'pageDown') {
		next = top - 1 + page;
	} else {
		next = top + value;
	}
	if (next > count - page) {
		next = count - page;
	}
	return Math.max(0, next);
}

/**
 * UIScrollBar_Navi::Paint: the track tiles, the arrows, then the thumb's three pieces
 */
function paint(canvas, range, position) {
	const ctx = canvas.getContext('2d');
	const height = canvas.height;
	ctx.clearRect(0, 0, canvas.width, height);
	if (!range.maximum) {
		return;
	}
	const image = key => {
		const img = getImage(key);
		return img.complete && img.naturalWidth ? img : null;
	};
	const draw = (key, y) => {
		const img = image(key);
		if (img) {
			ctx.drawImage(img, 0, y);
		}
	};
	const interior = height - 2 * NAVI_SCROLL_ARROW;
	const count = Math.ceil(interior / NAVI_SCROLL_ARROW);
	for (let index = 0; index < count; index++) {
		draw('middle', (index + 1) * NAVI_SCROLL_ARROW);
	}
	draw('up', 0);
	draw('down', height - NAVI_SCROLL_ARROW);

	const thumbLength = naviThumbLength(height, range);
	const thumb =
		NAVI_SCROLL_ARROW + Math.trunc(((height - 2 * NAVI_SCROLL_ARROW - thumbLength) * position) / range.maximum);
	const thumbUp = image('thumbUp');
	const thumbDown = image('thumbDown');
	const upHeight = thumbUp ? thumbUp.naturalHeight : 0;
	draw('thumbUp', thumb);
	const step = thumbDown ? Math.max(1, thumbDown.naturalHeight) : 1;
	for (let y = thumb + upHeight; y < thumb + upHeight + thumbLength; y += step) {
		draw('thumbDown', y);
	}
	draw('thumbMiddle', thumb + upHeight + thumbLength);
}

/**
 * Give a list of 16px rows the client's scroll bar. The list must not scroll by itself
 * (overflow hidden); the bar sits over its last 7 columns, in the list's parent.
 *
 * @param {HTMLElement} list
 * @returns {{refresh: Function, scrollTo: Function, top: Function}}
 */
export function attachNaviScrollBar(list, lineHeight = 16) {
	const canvas = document.createElement('canvas');
	canvas.className = 'navi-scrollbar';
	canvas.width = NAVI_SCROLL_WIDTH;
	canvas.style.position = 'absolute';
	canvas.style.width = NAVI_SCROLL_WIDTH + 'px';
	list.parentNode.appendChild(canvas);

	let top = 0;
	let range = { maximum: 0, visible: 0, total: 0 };
	let drag = null;

	// the list's own box, from its style: the view holding it may be hidden
	const box = () => {
		const style = getComputedStyle(list);
		return {
			left: parseFloat(style.left) || 0,
			top: parseFloat(style.top) || 0,
			width: parseFloat(style.width) || 0,
			height: parseFloat(style.height) || 0
		};
	};
	const height = () => box().height;
	const count = () => list.children.length;

	function refresh() {
		const { left, top: listTop, width, height: h } = box();
		range = naviScrollRange(h, count(), lineHeight);
		top = Math.min(top, range.maximum);
		list.scrollTop = top * lineHeight;
		canvas.height = h;
		canvas.style.height = h + 'px';
		canvas.style.left = left + width - NAVI_SCROLL_WIDTH + 'px';
		canvas.style.top = listTop + 'px';
		canvas.style.pointerEvents = range.maximum ? 'auto' : 'none';
		paint(canvas, range, top);
	}

	function scroll(kind, value) {
		const previous = top;
		top = naviScrollTop(top, kind, value, height(), count(), lineHeight);
		if (top !== previous) {
			refresh();
		}
		return top - previous;
	}

	Object.keys(IMAGE_FILES).forEach(key => {
		const image = getImage(key);
		if (!image.complete || !image.naturalWidth) {
			image.addEventListener('load', refresh, { once: true });
		}
	});

	const onWheel = event => {
		event.preventDefault();
		event.stopPropagation();
		if (range.maximum) {
			scroll('line', event.deltaY > 0 ? NAVI_SCROLL_WHEEL : -NAVI_SCROLL_WHEEL);
		}
	};
	list.addEventListener('wheel', onWheel, { passive: false });
	canvas.addEventListener('wheel', onWheel, { passive: false });

	// UIScrollBar::OnMouseMove while captured: rows by how far the thumb was dragged
	const onMove = event => {
		if (!drag) {
			return;
		}
		const h = height();
		const travel = h - 2 * NAVI_SCROLL_ARROW - naviThumbLength(h, range);
		if (travel <= 0) {
			return;
		}
		const y = event.clientY - canvas.getBoundingClientRect().top;
		const delta = Math.trunc(((y - drag.pressY) * (range.maximum + 1)) / travel) - drag.amount;
		if (delta !== 0) {
			drag.amount += scroll('line', delta);
		}
	};
	const onUp = () => {
		drag = null;
		window.removeEventListener('mousemove', onMove);
		window.removeEventListener('mouseup', onUp);
	};

	// UIScrollBar::OnLBtnDown
	canvas.addEventListener('mousedown', event => {
		event.preventDefault();
		event.stopPropagation();
		const y = event.clientY - canvas.getBoundingClientRect().top;
		switch (naviScrollPart(height(), range, top, y)) {
			case PART.UP:
				scroll('line', -1);
				break;
			case PART.UP_PAGE:
				scroll('pageUp', 0);
				break;
			case PART.THUMB:
				drag = { pressY: y, amount: 0 };
				window.addEventListener('mousemove', onMove);
				window.addEventListener('mouseup', onUp);
				break;
			case PART.DOWN_PAGE:
				scroll('pageDown', 0);
				break;
			case PART.DOWN:
				scroll('line', 1);
				break;
		}
	});

	return {
		refresh,
		scrollTo(row) {
			top = Math.max(0, row);
			refresh();
		},
		top: () => top
	};
}
