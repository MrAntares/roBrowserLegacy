/**
 * UI/Components/CashEmotionList/CashEmotionLayout.js
 *
 * Where UICashEmotionListWnd's lists put things, and its scroll bar
 * (UICashEmotionScrollBar on UIScrollWnd), without the DOM.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** UICashEmotionPiece: 40x40, 47px apart, five to a row */
export const PIECE_SIZE = 40;
export const PIECE_STEP = 47;
export const PIECES_PER_ROW = 5;

/** The lists: 271x303 at (28, 47) */
export const LIST = { x: 28, y: 47, width: 271, height: 303 };

/** UICashEmotionPack (_Purchase, _Unpurchase): 243x159 at x 9 */
export const PACK = { x: 9, width: 243, height: 159 };

/** UICashEmotionScrollBar: 11px wide, 2px from the list's right edge, 13px arrows */
export const SCROLLBAR = { width: 11, arrow: 13, step: 135, wheel: 15 };

/**
 * UICashEmotionListChildWnd_Basic::Refresh: from (15, 4)
 *
 * @param {number} index
 * @return {{x: number, y: number}}
 */
export function basicPiecePosition(index) {
	return {
		x: 15 + (index % PIECES_PER_ROW) * PIECE_STEP,
		y: 4 + Math.floor(index / PIECES_PER_ROW) * PIECE_STEP
	};
}

/**
 * UICashEmotionPack::SetPack: from (8, 63) inside the pack
 *
 * @param {number} index
 * @return {{x: number, y: number}}
 */
export function packPiecePosition(index) {
	return {
		x: 8 + (index % PIECES_PER_ROW) * PIECE_STEP,
		y: 63 + Math.floor(index / PIECES_PER_ROW) * PIECE_STEP
	};
}

/**
 * UICashEmotionPack_Search::SetResults: from (8, 39); a new row only when a
 * result is left for it. 50px under the last row, or 10 with no results.
 *
 * @param {number} count
 * @return {{height: number, positions: Array<{x: number, y: number}>}}
 */
export function searchPackLayout(count) {
	const positions = [];
	let x = 8;
	let y = 39;
	for (let index = 0; index < count; index++) {
		positions.push({ x, y });
		if (index % PIECES_PER_ROW === 4 && index + 1 < count) {
			y += PIECE_STEP;
			x = 8;
		} else {
			x += PIECE_STEP;
		}
	}
	return { height: y + (count > 0 ? 50 : 10), positions };
}

/**
 * UIScrollWnd::UpdateScrollRange and UIScrollBar's thumb, for a list with
 * content down to bottom (no horizontal bar in these lists)
 *
 * @param {number} bottom - the lowest child's bottom edge
 * @param {number} position - scroll position wanted
 * @param {number} [height] - the list's height
 * @return {{scrollable: boolean, maximum: number, position: number, thumbOffset: number, thumbLength: number}}
 */
export function scrollState(bottom, position, height = LIST.height) {
	const scrollable = bottom > height;
	const view = height;
	const total = Math.max(bottom, view);
	const maximum = scrollable ? total - view : 0;
	const clamped = Math.min(Math.max(position, 0), maximum);
	const track = height - 2 * SCROLLBAR.arrow;
	const thumbLength = Math.max(2, Math.max(8, Math.trunc((track * view) / total)));
	const travel = track - thumbLength;
	const thumbOffset = maximum ? Math.trunc((travel * clamped) / maximum) : 0;
	return { scrollable, maximum, position: clamped, thumbOffset, thumbLength, travel };
}

/**
 * UICashEmotionScrollBar::Paint: the thumb's top, middle tiles and bottom.
 * The top piece starts 2px into the up arrow, the bottom ends 2px into the
 * down one.
 *
 * @param {{thumbOffset: number, thumbLength: number}} state
 * @param {number} [pieceHeight] - scrollbar_top/mid/bottom are 3px tall
 * @return {{top: number, middle: Array<number>, bottom: number}}
 */
export function thumbPieces(state, pieceHeight = 3) {
	const top = state.thumbOffset + SCROLLBAR.arrow - 2;
	const end = top - pieceHeight + state.thumbLength + 4;
	const middle = [];
	for (let y = top + pieceHeight; y < end; y += pieceHeight) {
		middle.push(y);
	}
	return { top, middle, bottom: end };
}
