/**
 * UI/Components/RuneSystem/RuneSystemList.js
 *
 * The rune tablet's lists (UIRuneSetList, a UIScrollBar): a position from 0
 * to maximum, rows of a fixed height, a 7px scroll bar at the right with 6px
 * arrows.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { RUNE_PATH, drawBitmap, fillRegion } from './RuneSystemDraw.js';

/** UIScrollBar::Part */
export const PART = Object.freeze({ NONE: -1, UP: 0, PAGE_UP: 1, THUMB: 2, PAGE_DOWN: 3, DOWN: 4 });

/**
 * @param {number} x - in its parent
 * @param {number} y
 * @param {number} width
 * @param {number} height
 * @param {number} itemHeight
 * @return {object}
 */
export function createList(x, y, width, height, itemHeight) {
	return {
		x,
		y,
		width,
		height,
		itemHeight,
		arrowLength: 6,
		position: 0,
		maximum: 0,
		visible: 0,
		total: 0,
		selected: -1
	};
}

/** UIScrollBar::SetRange */
export function setRange(list, maximum, visible, total) {
	list.maximum = maximum;
	list.visible = visible;
	list.total = total;
	if (list.position > list.maximum) {
		list.position = list.maximum;
	}
}

/** UIRuneSetList::ScrollBy, OnWheel */
export function scrollBy(list, delta) {
	const previous = list.position;
	list.position = Math.min(Math.max(previous + delta, 0), list.maximum);
	return list.position !== previous;
}

/** UIRuneSetList::Select */
export function select(list, index) {
	list.position = Math.min(index, list.maximum);
	list.selected = index;
}

/** UIScrollBar::ThumbLength */
export function thumbLength(list) {
	let length = list.height - 2 * list.arrowLength;
	if (list.total !== 0) {
		length = Math.trunc((length * list.visible) / list.total);
	}
	return Math.max(2, length);
}

/** UIScrollBar::Travel */
export function travel(list) {
	return list.height - 2 * list.arrowLength - thumbLength(list);
}

/** UIScrollBar::ThumbOffset */
export function thumbOffset(list) {
	return list.maximum ? Math.trunc((travel(list) * list.position) / list.maximum) : 0;
}

/** UIScrollBar::Part (vertical) */
export function part(list, x, y) {
	if (list.maximum === 0 || x < 0 || x >= list.width || y < 0 || y >= list.height) {
		return PART.NONE;
	}
	const arrow = list.arrowLength;
	const offset = thumbOffset(list);
	if (y < arrow) {
		return PART.UP;
	}
	if (y < arrow + offset) {
		return PART.PAGE_UP;
	}
	if (y < arrow + thumbLength(list) + offset) {
		return PART.THUMB;
	}
	if (y < list.height - arrow) {
		return PART.PAGE_DOWN;
	}
	return PART.DOWN;
}

/**
 * UIRuneSetList::OnLBtnDown: the row under the point, or -1 off the rows
 * (the scroll bar, the space under the last row)
 *
 * @return {number}
 */
export function rowAt(list, x, y) {
	if (y === 0) {
		return -1;
	}
	if (list.width - 7 > x && list.visible * list.itemHeight > y) {
		return Math.trunc(y / list.itemHeight) + list.position;
	}
	return -1;
}

/**
 * UIRuneSetList::DrawScrollBar
 *
 * @param {CanvasRenderingContext2D} ctx - at the list's origin
 * @param {object} list
 * @param {boolean} drawLine - the line over the list
 */
export function drawScrollBar(ctx, list, drawLine) {
	const x = list.width - 7;
	fillRegion(ctx, x, 0, 7, list.height, 0xdcc4b1);
	fillRegion(ctx, x + 1, 1, 5, list.height - 2, 0xffffff);
	if (drawLine) {
		fillRegion(ctx, 0, 0, list.width, 1, 0xd1af9e);
	}
	if (list.maximum === 0) {
		return;
	}
	drawBitmap(ctx, x, 1, RUNE_PATH + 'scrollbar_arrow_upper.bmp');
	drawBitmap(ctx, x, list.height - list.arrowLength - 1, RUNE_PATH + 'scrollbar_arrow_down.bmp');
	const top = list.arrowLength + 1 + thumbOffset(list);
	drawBitmap(ctx, x, top, RUNE_PATH + 'scrollBar_up.bmp');
	const bottom = thumbLength(list) - 5 + top;
	for (let y = top + 3; y < bottom; y += 3) {
		drawBitmap(ctx, x, y, RUNE_PATH + 'scrollBar_m.bmp');
	}
	drawBitmap(ctx, x, bottom, RUNE_PATH + 'scrollBar_down.bmp');
}
