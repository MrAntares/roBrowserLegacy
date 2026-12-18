/**
 * UI/Components/RuneSystem/RuneDecomResult.js
 *
 * What a decomposition gave (UIRuneSystem_DecomResultWnd,
 * WID_RUNESYSTEM_DECOMRESULTWND): 240x180 beside the rune tablet, up to
 * eight items with their counts, an OK button.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import { RUNE_PATH, image, itemIcon, onImageLoaded, textWidth, drawText, drawBitmap } from './RuneSystemDraw.js';

const WIDTH = 240;
const HEIGHT = 180;

const RuneDecomResult = new GUIComponent(
	'RuneDecomResult',
	`
	:host { top: 0; left: 0; }
	#RuneDecomResult { position: relative; width: ${WIDTH}px; height: ${HEIGHT}px; user-select: none; }
	#RuneDecomResult canvas { position: absolute; left: 0; top: 0; }
`
);

RuneDecomResult.render = () => `<div id="RuneDecomResult"><canvas width="${WIDTH}" height="${HEIGHT}"></canvas></div>`;

let _ctx = null;
let _itemIds = new Array(8).fill(0);
let _counts = new Array(8).fill(0);
let _total = 0;
let _mouse = { x: -1, y: -1 };
let _pressed = false;
let _stopListening = null;

RuneDecomResult.init = function init() {
	const root = this.getRoot();
	const base = root.querySelector('#RuneDecomResult');
	const canvas = root.querySelector('canvas');
	_ctx = canvas.getContext('2d');
	// a UIFrameWnd moves by any point that isn't a button
	this.draggable(base);

	canvas.addEventListener(
		'mousedown',
		event => {
			const { x, y } = localPoint(canvas, event);
			if (event.button === 0 && overOk(x, y)) {
				event.stopImmediatePropagation();
				event.stopPropagation();
				_pressed = true;
				this.paint();
			}
		},
		true
	);
	canvas.addEventListener('mouseup', event => {
		const { x, y } = localPoint(canvas, event);
		const ok = _pressed && overOk(x, y);
		_pressed = false;
		if (ok) {
			this.close();
		} else {
			this.paint();
		}
	});
	canvas.addEventListener('mousemove', event => {
		_mouse = localPoint(canvas, event);
		this.paint();
	});
	canvas.addEventListener('mouseleave', () => {
		_mouse = { x: -1, y: -1 };
		this.paint();
	});
};

/**
 * EnsureWindow(WID_RUNESYSTEM_DECOMRESULTWND) and UM_SETSTATE
 *
 * @param {Array<number>} itemIds
 * @param {Array<number>} counts
 */
RuneDecomResult.open = function open(itemIds, counts) {
	_itemIds = itemIds.slice(0, 8);
	_counts = counts.slice(0, 8);
	_total = _counts.reduce((sum, count) => sum + count, 0);
	if (!this.__active) {
		this.append();
		const RuneSystem = UIManager.components.RuneSystem;
		if (RuneSystem && RuneSystem._host) {
			this._host.style.left = parseInt(RuneSystem._host.style.left, 10) + 478 + 'px';
			this._host.style.top = parseInt(RuneSystem._host.style.top, 10) + 129 + 'px';
		}
	}
	this.focus();
	this.paint();
};

/** CloseWindow(WID_RUNESYSTEM_DECOMRESULTWND) */
RuneDecomResult.close = function close() {
	if (this.__active) {
		this.remove();
	}
};

RuneDecomResult.onAppend = function onAppend() {
	_stopListening = onImageLoaded(() => this.paint());
};

RuneDecomResult.onRemove = function onRemove() {
	if (_stopListening) {
		_stopListening();
		_stopListening = null;
	}
};

RuneDecomResult.onKeyDown = function onKeyDown(event) {
	if ((event.which === KEYS.ENTER || event.which === KEYS.ESCAPE) && this.__active) {
		this.close();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/** The OK button: centred at 154 */
function okRect() {
	const img = image(RUNE_PATH + 'bt_ok_nomal.bmp');
	const w = img ? img.width : 0;
	const h = img ? img.height : 0;
	return { x: Math.trunc((WIDTH - w) * 0.5), y: 154, w, h };
}

function overOk(x, y) {
	const r = okRect();
	return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/** UIRuneSystem_DecomResultWnd::Paint */
RuneDecomResult.paint = function paint() {
	if (!_ctx || !this.__active) {
		return;
	}
	const ctx = _ctx;
	ctx.clearRect(0, 0, WIDTH, HEIGHT);
	drawBitmap(ctx, 0, 0, `${RUNE_PATH}bg_decomResult_${_total > 0 ? 1 : 0}.bmp`);
	if (_total > 0) {
		for (let row = 0; row < 2; row++) {
			for (let column = 0; column < 4; column++) {
				const index = row * 4 + column;
				if (!_itemIds[index]) {
					continue;
				}
				const x = column * 54 + 19;
				const y = row * 54 + 77;
				drawBitmap(ctx, x + 8, y - 35, itemIcon(_itemIds[index]));
				const count = String(_counts[index]);
				drawText(ctx, x - Math.trunc(textWidth(ctx, count, 12) * 0.5) + 19, y, count, 12, 0);
			}
		}
	}
	const r = okRect();
	const hover = overOk(_mouse.x, _mouse.y);
	const name = _pressed && hover ? 'pressed' : hover ? 'mouseon' : 'nomal';
	drawBitmap(ctx, r.x, r.y, `${RUNE_PATH}bt_ok_${name}.bmp`);
};

function localPoint(canvas, event) {
	const rect = canvas.getBoundingClientRect();
	return { x: Math.floor(event.clientX - rect.left), y: Math.floor(event.clientY - rect.top) };
}

export default UIManager.addComponent(RuneDecomResult);
