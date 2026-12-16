/**
 * UI/Components/MergeItem/MergeItem.js
 *
 * The item merge window (CMergeItemWnd, WID_MERGEITEMWND), opened by
 * ZC_MERGE_ITEM_OPEN (the "mergeitem" script command): the stacks of an item
 * that the server could put together, each with a check box. OK asks the
 * server to merge the checked ones; cancel and the close button give up.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import { GRID, fitToGrid, scrollMax, itemAt, selectSameItems } from './MergeItemGrid.js';
import 'UI/Elements/Elements.js';
import htmlText from './MergeItem.html?raw';
import cssText from './MergeItem.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	EA2: 183, // "%s : %d ea"
	SELECT_ITEM_TO_MERGE: 2170,
	MERGE_ITEM_SUCCESS: 2171,
	MERGE_ITEM_FAILED_NOT_MERGE: 2172,
	MERGE_ITEM_FAILED_MAX_COUNT: 2173
};

/**
 * ZC_ACK_MERGE_ITEM results (MERGE_ITEM_ACK)
 */
export const MERGE_ITEM_ACK = Object.freeze({
	SUCCESS: 0,
	FAILED_NOT_MERGE: 1,
	FAILED_MAX_COUNT: 2
});

const MergeItem = new GUIComponent('MergeItem', cssText);

MergeItem.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
MergeItem.captureKeyEvents = true;

/**
 * The window's state (CMergeItemWnd members)
 */
let _entries = []; // m_items: { index, itemId, checked }
let _columns = 5;
let _rows = 3;
let _scrollRow = 0;
let _size = { width: 195, height: 155 };

/**
 * Bitmaps drawn per cell
 */
const _bitmaps = {};

/**
 * @param {string} path - under the interface folder
 * @return {Promise<string>} its data URI
 */
function loadBitmap(path) {
	if (!_bitmaps[path]) {
		_bitmaps[path] = new Promise(resolve => {
			Client.loadFile(DB.INTERFACE_PATH + path, resolve, () => resolve(''));
		});
	}
	return _bitmaps[path];
}

MergeItem.init = function init() {
	const root = this.getRoot();
	const base = root.querySelector('#MergeItem');

	this.draggable(root.querySelector('.titlebar'));

	root.querySelector('.titlebar .close').addEventListener('click', () => this.cancel());
	root.querySelector('.btn.cancel').addEventListener('click', () => this.cancel());
	root.querySelector('.btn.ok').addEventListener('click', () => this.requestMerge());

	// OnLBtnDown: the left button, on the window itself (its buttons are its children)
	base.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (event.button !== 0 || event.target.closest('ui-button')) {
			return;
		}
		const { x, y } = localPoint(base, event);
		if (y >= 17) {
			this.onClick(x, y, event.ctrlKey);
		}
	});
	base.addEventListener('mousemove', event => this.onMouseHover(event));
	// CMode::ExpireTooltip: gone once the window stops showing it
	base.addEventListener('mouseleave', () => {
		root.querySelector('.tooltip').style.display = 'none';
	});

	// OnWheel: up to three rows at a time, over the scroll bar too
	base.addEventListener(
		'wheel',
		event => {
			event.preventDefault();
			event.stopPropagation();
			const step = Math.min(_rows - 1, 3);
			this.scrollTo(_scrollRow + (event.deltaY > 0 ? step : -step));
		},
		{ passive: false, capture: true }
	);

	const scroll = root.querySelector('.scroll');
	scroll.addEventListener('scroll', () => {
		const max = scrollMax(_entries.length, _columns, _rows);
		const range = scroll.scrollHeight - scroll.clientHeight;
		const row = range > 0 ? Math.round((scroll.scrollTop / range) * max) : 0;
		if (row !== _scrollRow) {
			_scrollRow = row;
			this.drawItems();
		}
	});
	scroll.addEventListener('mousedown', event => event.stopPropagation());

	this.bindResizer(root.querySelector('.resizer'));
};

/**
 * Open the window on the server's list of inventory indexes
 * (CGameMode::ReceiveWindow227Entries, UM_SETINFO)
 *
 * @param {Array<number>} indexes
 */
MergeItem.open = function open(indexes) {
	_entries = indexes.map(index => {
		const item = Inventory.getItemByIndex(index);
		return { index, itemId: item ? item.ITID : 0, checked: false };
	});
	_scrollRow = 0;

	if (!this.__active) {
		this.append();
		// EnsureWindow: 1x1, snapped to the grid, its corner at the middle of the screen
		this.resize(1, 1);
		this._host.style.left = Math.floor(Renderer.width * 0.5) + 'px';
		this._host.style.top = Math.floor(Renderer.height * 0.5) + 'px';
		// kept on a screen too small for it
		this._fixPositionOverflow();
	} else {
		this.resize(_size.width, _size.height);
	}
};

/**
 * ID_CANCEL, ID_CLOSE: tell the server and close
 */
MergeItem.cancel = function cancel() {
	Network.sendPacket(new PACKET.CZ.CANCEL_MERGE_ITEM());
	this.remove();
};

MergeItem.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		this.cancel();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

MergeItem.onRemove = function onRemove() {
	this.getRoot().querySelector('.tooltip').style.display = 'none';
	_entries = [];
};

/**
 * RequestMerge: the checked stacks, at least two, in the server's order
 *
 * @return {boolean} sent
 */
MergeItem.requestMerge = function requestMerge() {
	const indexes = _entries.filter(entry => entry.checked).map(entry => entry.index);

	if (indexes.length < GRID.MIN_SELECTION) {
		ChatBox.addText(DB.getMessage(MSI.SELECT_ITEM_TO_MERGE), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
		return false;
	}

	const pkt = new PACKET.CZ.REQ_MERGE_ITEM();
	pkt.indexes = indexes;
	Network.sendPacket(pkt);
	return true;
};

/**
 * ZC_ACK_MERGE_ITEM (CGameMode::ReceiveWindow227Result): the merged stack
 * takes the total, and the window closes whatever the result
 *
 * @param {object} pkt
 */
MergeItem.onResult = function onResult(pkt) {
	switch (pkt.result) {
		case MERGE_ITEM_ACK.SUCCESS:
			ChatBox.addText(DB.getMessage(MSI.MERGE_ITEM_SUCCESS), ChatBox.TYPE.INFO, ChatBox.FILTER.ITEM, '#FFFF64');
			// UM_REFRESH
			if (this.__active && pkt.count > 0) {
				Inventory.updateItem(pkt.index, pkt.count);
			}
			break;
		case MERGE_ITEM_ACK.FAILED_NOT_MERGE:
			ChatBox.addText(DB.getMessage(MSI.MERGE_ITEM_FAILED_NOT_MERGE), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;
		case MERGE_ITEM_ACK.FAILED_MAX_COUNT:
			ChatBox.addText(DB.getMessage(MSI.MERGE_ITEM_FAILED_MAX_COUNT), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;
	}

	if (this.__active) {
		this.remove();
	}
};

/**
 * OnLBtnDown: the icon's circle toggles its box, as the box itself does;
 * with Ctrl, SelectSameItems
 *
 * @param {number} x
 * @param {number} y
 * @param {boolean} ctrl
 */
MergeItem.onClick = function onClick(x, y, ctrl) {
	let position = itemAt(x, y, _columns, _rows, _scrollRow, _entries.length);
	if (position < 0) {
		position = checkAt(x, y);
	}

	if (position >= 0) {
		_entries[position].checked = !_entries[position].checked;
	}
	if (ctrl) {
		selectSameItems(_entries, position);
	}
	this.drawChecks();
};

/**
 * The check box under (x, y): the 12px strip at the bottom of its cell
 * (a UICheckBox 120x12, which later boxes cover from their own cell)
 *
 * @param {number} x
 * @param {number} y
 * @return {number} position in the list, or -1
 */
function checkAt(x, y) {
	const { CELL, TOP, LEFT, CHECK_X, CHECK_Y } = GRID;
	const column = Math.floor((x - LEFT - CHECK_X) / CELL);
	const row = Math.floor((y - TOP - CHECK_Y) / CELL);
	const inside = y - TOP - CHECK_Y - row * CELL < 12;
	const position = (_scrollRow + row) * _columns + column;

	if (!inside || column < 0 || column >= _columns || row < 0 || row >= _rows || position >= _entries.length) {
		return -1;
	}
	return position;
}

/**
 * OnMouseHover: "<name> : <amount> ea" over the icon
 *
 * @param {MouseEvent} event
 */
MergeItem.onMouseHover = function onMouseHover(event) {
	const root = this.getRoot();
	const tooltip = root.querySelector('.tooltip');
	const { x, y } = localPoint(root.querySelector('#MergeItem'), event);
	const position = y >= 17 ? itemAt(x, y, _columns, _rows, _scrollRow, _entries.length) : -1;
	const item = position >= 0 ? Inventory.getItemByIndex(_entries[position].index) : null;

	if (!item) {
		tooltip.style.display = 'none';
		return;
	}

	tooltip.textContent = DB.getMessage(MSI.EA2)
		.replace('%s', DB.getItemName(item))
		.replace('%d', item.count || 1);
	// GetItemNameColor: grey while unidentified
	tooltip.style.color = item.IsIdentified ? 'white' : '#AAAAAA';
	tooltip.style.display = 'block';

	// kept on the screen, as far as 3px over its edges
	const left = Math.max(-3, Math.min(event.clientX, Renderer.width - tooltip.offsetWidth + 3));
	const top = Math.max(-3, Math.min(event.clientY, Renderer.height - tooltip.offsetHeight + 3));
	tooltip.style.left = left + 'px';
	tooltip.style.top = top + 'px';
};

/**
 * FitToGrid, then Resize: the size snaps to whole cells
 *
 * @param {number} width
 * @param {number} height
 */
MergeItem.resize = function resize(width, height) {
	const fit = fitToGrid(width, height);
	_size = { width: fit.width, height: fit.height };
	_columns = fit.columns;
	_rows = fit.rows;

	const root = this.getRoot();
	const base = root.querySelector('#MergeItem');
	base.style.width = fit.width + 'px';
	base.style.height = fit.height + 'px';

	this.drawSlots();
	this.scrollTo(_scrollRow);
};

/**
 * UIResizer: drag the corner, the window snaps to the grid as it goes
 *
 * @param {HTMLElement} handle
 */
MergeItem.bindResizer = function bindResizer(handle) {
	handle.addEventListener('mousedown', event => {
		event.stopPropagation();
		event.preventDefault();

		const startX = event.clientX;
		const startY = event.clientY;
		const start = { ..._size };

		const onMove = moveEvent => {
			this.resize(start.width + moveEvent.clientX - startX, start.height + moveEvent.clientY - startY);
		};
		const onUp = () => {
			window.removeEventListener('mousemove', onMove, true);
			window.removeEventListener('mouseup', onUp, true);
		};
		window.addEventListener('mousemove', onMove, true);
		window.addEventListener('mouseup', onUp, true);
	});
};

/**
 * UpdateScroll: keep the first row shown in range and the bar in step
 *
 * @param {number} row
 */
MergeItem.scrollTo = function scrollTo(row) {
	const max = scrollMax(_entries.length, _columns, _rows);
	_scrollRow = Math.max(0, Math.min(row, max));

	const scroll = this.getRoot().querySelector('.scroll');
	scroll.classList.toggle('on', max > 0);
	scroll.querySelector('.spacer').style.height =
		Math.round((scroll.clientHeight * (max + _rows)) / Math.max(_rows, 1)) + 'px';
	const range = scroll.scrollHeight - scroll.clientHeight;
	scroll.scrollTop = max > 0 ? Math.round((range * _scrollRow) / max) : 0;

	this.drawItems();
};

/**
 * Paint: an empty slot at every cell shown
 */
MergeItem.drawSlots = function drawSlots() {
	const slots = this.getRoot().querySelector('.slots');
	const { CELL, TOP, LEFT } = GRID;
	let html = '';

	for (let i = 0; i < _columns * _rows; ++i) {
		const x = CELL * (i % _columns) + LEFT;
		const y = CELL * Math.floor(i / _columns) + TOP;
		html += `<div class="slot" style="left:${x}px;top:${y}px"></div>`;
	}
	slots.innerHTML = html;

	loadBitmap('basic_interface/itemwin_mid.bmp').then(uri => {
		slots.querySelectorAll('.slot').forEach(slot => (slot.style.backgroundImage = `url(${uri})`));
	});
};

/**
 * Paint: the stacks from the first row shown, each with its amount and box
 */
MergeItem.drawItems = function drawItems() {
	const container = this.getRoot().querySelector('.items');
	const { CELL, TOP, LEFT } = GRID;
	const first = _scrollRow * _columns;
	container.textContent = '';

	for (let i = 0; i < _columns * _rows && first + i < _entries.length; ++i) {
		const entry = _entries[first + i];
		const item = Inventory.getItemByIndex(entry.index);
		if (!item) {
			continue;
		}

		const cell = document.createElement('div');
		cell.className = 'item';
		cell.dataset.position = first + i;
		cell.style.left = CELL * (i % _columns) + LEFT + 'px';
		cell.style.top = CELL * Math.floor(i / _columns) + TOP + 'px';

		const icon = document.createElement('div');
		icon.className = 'icon';
		cell.appendChild(icon);

		const count = item.count || 1;
		const amount = document.createElement('div');
		amount.className = 'amount';
		amount.style.left = GRID.SLOT_X + (count < 1000 ? 14 : 0) + 'px';
		amount.textContent = count;
		cell.appendChild(amount);

		const check = document.createElement('div');
		check.className = 'check';
		cell.appendChild(check);

		container.appendChild(cell);

		const it = DB.getItemInfo(item.ITID);
		loadBitmap(
			'item/' + (item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName) + '.bmp'
		).then(uri => (icon.style.backgroundImage = `url(${uri})`));
	}

	this.drawChecks();
};

/**
 * The boxes' state: checkbox_1 checked, checkbox_0 not
 */
MergeItem.drawChecks = function drawChecks() {
	const root = this.getRoot();
	Promise.all([loadBitmap('checkbox_1.bmp'), loadBitmap('checkbox_0.bmp')]).then(([on, off]) => {
		root.querySelectorAll('.item').forEach(cell => {
			const entry = _entries[parseInt(cell.dataset.position, 10)];
			if (entry) {
				cell.querySelector('.check').style.backgroundImage = `url(${entry.checked ? on : off})`;
			}
		});
	});
};

/**
 * @param {HTMLElement} base
 * @param {MouseEvent} event
 * @return {{x: number, y: number}} the point in the window
 */
function localPoint(base, event) {
	const rect = base.getBoundingClientRect();
	return { x: Math.floor(event.clientX - rect.left), y: Math.floor(event.clientY - rect.top) };
}

export default UIManager.addComponent(MergeItem);
