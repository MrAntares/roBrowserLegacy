/**
 * UI/Components/MergeItem/MergeItemGrid.js
 *
 * What CMergeItemWnd works out for its grid: the size it snaps to, which
 * item is under the mouse, how far it scrolls, and which boxes a Ctrl+click
 * checks.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * CMergeItemWnd's constructor
 */
export const GRID = Object.freeze({
	CELL: 35, // m_cellSize
	TOP: 20, // m_gridTop
	LEFT: 10, // m_gridLeft
	MARGIN_RIGHT: 10, // m_marginRight
	MARGIN_BOTTOM: 30, // m_marginBottom
	SLOT_X: 5, // m_slotOffsetX: the icon in its cell
	SLOT_Y: 2,
	CHECK_X: 0, // m_checkOffsetX: the check box in its cell
	CHECK_Y: 20,
	RADIUS: 10, // m_slotRadius: the icon's clickable circle
	MIN_SELECTION: 2 // m_minSelection
});

/**
 * FitToGrid: the window's size for the one asked, whole cells from 5 to 10
 * columns and 3 to 6 rows
 *
 * @param {number} width
 * @param {number} height
 * @return {{width: number, height: number, columns: number, rows: number}}
 */
export function fitToGrid(width, height) {
	const { CELL, TOP, LEFT, MARGIN_RIGHT, MARGIN_BOTTOM } = GRID;

	let gridWidth = width - MARGIN_RIGHT - LEFT;
	gridWidth -= gridWidth % CELL;
	gridWidth = Math.min(Math.max(gridWidth, CELL * 5), CELL * 10);

	let gridHeight = height - MARGIN_BOTTOM - TOP;
	gridHeight = gridHeight - (gridHeight % CELL) + TOP;
	gridHeight = Math.min(Math.max(gridHeight, TOP + CELL * 3), TOP + CELL * 6);

	return {
		width: gridWidth + LEFT + MARGIN_RIGHT,
		height: gridHeight + MARGIN_BOTTOM,
		columns: gridWidth / CELL,
		rows: (gridHeight - TOP) / CELL
	};
}

/**
 * UpdateScroll: the rows the grid can scroll by. The client counts
 * floor(items / columns) + 1 rows, one more than needed when the items fill
 * their last row, and none when they don't fill the first; here it's the
 * rows the items take.
 *
 * @param {number} itemCount
 * @param {number} columns
 * @param {number} rows - shown at once
 * @return {number}
 */
export function scrollMax(itemCount, columns, rows) {
	return Math.max(0, Math.ceil(itemCount / columns) - rows);
}

/**
 * ItemAt: the item whose icon circle is under (x, y), in the window. Only
 * the rows shown count: below them, the client's test would find the next
 * row scrolled out of sight.
 *
 * @param {number} x
 * @param {number} y
 * @param {number} columns
 * @param {number} rows - shown at once
 * @param {number} scrollRow
 * @param {number} itemCount
 * @return {number} position in the list, or -1
 */
export function itemAt(x, y, columns, rows, scrollRow, itemCount) {
	const { CELL, TOP, LEFT, SLOT_X, SLOT_Y, RADIUS } = GRID;
	const column = Math.trunc((x - LEFT) / CELL);
	const row = Math.trunc((y - TOP) / CELL);
	const position = (scrollRow + row) * columns + column;

	if (x < LEFT || y < TOP || column >= columns || row >= rows || position >= itemCount) {
		return -1;
	}

	const dx = x - CELL * column - SLOT_X - RADIUS - LEFT;
	const dy = y - CELL * row - SLOT_Y - RADIUS - TOP;
	return Math.sqrt(dx * dx + dy * dy) < RADIUS ? position : -1;
}

/**
 * SelectSameItems (with Ctrl held), after the click toggled its box: every
 * stack of the clicked item is checked, unless the clicked one was just
 * unchecked and the others were all checked, then none are; the other items
 * are unchecked.
 *
 * @param {Array<{itemId: number, checked: boolean}>} entries - changed in place
 * @param {number} clicked - position in the list, or -1
 */
export function selectSameItems(entries, clicked) {
	const itemId = clicked >= 0 ? entries[clicked].itemId : 0;
	let checked = false;

	for (let i = 0; i < entries.length; ++i) {
		const entry = entries[i];
		if (entry.itemId !== itemId) {
			continue;
		}
		if (i === clicked ? entry.checked : !entry.checked) {
			checked = true;
			break;
		}
	}

	for (const entry of entries) {
		entry.checked = entry.itemId === itemId ? checked : false;
	}
}
