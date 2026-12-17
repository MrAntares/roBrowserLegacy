/**
 * UI/Components/ProbabilityTable/ProbabilityTable.js
 *
 * The probability table (CUIProbabilityTable, WID_PROBABILITYTABLE 10012):
 * what a box sold for cash holds and the odds of each item, opened by the
 * help button of the item's description. A search finds an item in the list
 * and shows the word in red.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import { placeBeside } from 'UI/GUI/PlaceBeside.js';
import 'UI/Elements/Elements.js';
import { findPackage } from './ProbabilityTableLua.js';
import { packageRows, formatProbability, findRow, highlightHtml } from './ProbabilityTableData.js';
import htmlText from './ProbabilityTable.html?raw';
import cssText from './ProbabilityTable.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	NO_SEARCH_RESULTS: 4114
};

const WIDTH = 345;
const HEIGHT = 455;
const ROW_HEIGHT = 30;

const ProbabilityTable = new GUIComponent('ProbabilityTable', cssText);

ProbabilityTable.render = () => htmlText;

/** m_itemId */
ProbabilityTable.itemId = 0;

/** The list's data, its selected row and the row showing the search word */
let _rows = [];
let _selected = -1;
let _found = { index: -1, keyword: '' };
let _lastSearch = '';

ProbabilityTable.init = function init() {
	const root = this.getRoot();
	const q = selector => root.querySelector(selector);

	this.draggable(q('.titlebar'));
	q('.titlebar .close').addEventListener('click', () => this.remove());

	const search = q('.search');
	search.addEventListener('keydown', event => {
		event.stopPropagation();
		if (event.isComposing || event.keyCode === 229) {
			return;
		}
		if (event.key === 'Enter') {
			event.preventDefault();
			this.search();
		} else if (event.key === 'Escape') {
			search.blur();
		}
	});
	q('.find').addEventListener('click', () => this.search());

	const list = q('.list');
	// OnWheel: a row a step
	list.addEventListener(
		'wheel',
		event => {
			event.preventDefault();
			event.stopPropagation();
			list.scrollTop += Math.sign(event.deltaY) * ROW_HEIGHT;
		},
		{ passive: false }
	);
	q('.rows').addEventListener('mousedown', event => {
		const row = event.target.closest('.row');
		if (row) {
			_selected = Number(row.dataset.index);
		}
	});

	drawFrame(q('.frame'));
};

/**
 * OnInit: right of the item's description, else in the middle of the screen
 */
ProbabilityTable.onAppend = function onAppend() {
	const left = Math.round(Renderer.width / 2);
	const top = Math.round((Renderer.height - HEIGHT) / 2);
	this._host.style.left = `${Math.max(0, left)}px`;
	this._host.style.top = `${Math.max(0, top)}px`;
};

ProbabilityTable.onRemove = function onRemove() {
	this.itemId = 0;
	const search = this.getRoot()?.querySelector('.search');
	if (search) {
		search.value = '';
	}
	_rows = [];
	_selected = -1;
	_found = { index: -1, keyword: '' };
	_lastSearch = '';
};

ProbabilityTable.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * ID_HELP of the item's description: the table for its item, beside it
 *
 * @param {number} itemId
 * @param {?HTMLElement} anchor - the description window
 */
ProbabilityTable.open = function open(itemId, anchor) {
	if (!this.__active) {
		this.append();
	}
	this.setItem(itemId);
	if (anchor) {
		placeBeside(this._host, anchor, Renderer.width, Renderer.height);
	}
};

/**
 * SetItem: the item's name over the list, its package's rows
 *
 * @param {number} itemId
 */
ProbabilityTable.setItem = function setItem(itemId) {
	const root = this.getRoot();
	this.itemId = itemId;
	root.querySelector('.item-name').textContent = DB.getItemName({ ITID: itemId, IsIdentified: true });
	_rows = packageRows(findPackage(itemId));
	_selected = -1;
	_found = { index: -1, keyword: '' };
	const list = root.querySelector('.list');
	list.scrollTop = 0;
	root.querySelector('.rows').innerHTML = _rows
		.map(
			(row, index) =>
				`<div class="row" data-index="${index}" style="background:${row.color}">` +
				`<div class="name">${highlightHtml(row.name, '')}</div>` +
				`<div class="value">${formatProbability(row.value)}</div></div>`
		)
		.join('');
};

/**
 * The row's name, with the search word in red when it is the one found
 *
 * @param {number} index
 */
function bindName(index) {
	const row = ProbabilityTable.getRoot().querySelector(`.row[data-index="${index}"] .name`);
	if (row && _rows[index]) {
		row.innerHTML = highlightHtml(_rows[index].name, _found.index === index ? _found.keyword : '');
	}
}

/**
 * Search: the next row with the word, scrolled to the top and selected, the
 * word in red; a message when no row has it
 */
ProbabilityTable.search = function search() {
	if (!_rows.length) {
		return;
	}
	const root = this.getRoot();
	// the last row found loses its highlight (the client clears only the
	// selected row's, so a row clicked in between left two rows in red)
	if (_found.index !== -1) {
		const previous = _found.index;
		_found = { index: -1, keyword: '' };
		bindName(previous);
	}

	const keyword = root.querySelector('.search').value;
	if (!keyword) {
		_lastSearch = keyword;
		return;
	}

	const index = findRow(
		_rows.map(row => row.name),
		keyword,
		_selected,
		_lastSearch
	);
	if (index !== -1) {
		_found = { index, keyword };
		bindName(index);
		// SelectIndex: the scroll bar to the row, then the row selected
		root.querySelector('.list').scrollTop = index * ROW_HEIGHT;
		_selected = index;
	} else {
		UIManager.showMessageBox(DB.getMessage(MSI.NO_SEARCH_RESULTS), 'ok');
	}
	_lastSearch = keyword;
};

/**
 * Paint: the rounded white frame with its grey outline, the yellow header and
 * the grid of the twelve rows
 *
 * @param {HTMLCanvasElement} canvas
 */
function drawFrame(canvas) {
	const ctx = canvas.getContext('2d');
	const fill = (x, y, w, h, color) => {
		ctx.fillStyle = color;
		ctx.fillRect(x, y, w, h);
	};
	ctx.clearRect(0, 0, WIDTH, HEIGHT);

	// DrawFilledRoundedOutline / DrawRoundedOutline: corners cut by 3px steps
	// 0x808080 and 0x99E5FF come out of the client's 16-bit backbuffer as these
	const GREY = '#848484';
	fill(1, 0, WIDTH - 2, HEIGHT - 3, 'white');
	fill(2, HEIGHT - 3, WIDTH - 4, 1, 'white');
	fill(3, HEIGHT - 2, WIDTH - 6, 1, 'white');
	fill(0, 0, 1, HEIGHT - 3, GREY);
	fill(WIDTH - 1, 0, 1, HEIGHT - 3, GREY);
	fill(1, HEIGHT - 3, 1, 2, GREY);
	fill(2, HEIGHT - 2, 1, 1, GREY);
	fill(WIDTH - 2, HEIGHT - 3, 1, 2, GREY);
	fill(WIDTH - 3, HEIGHT - 2, 1, 1, GREY);
	fill(3, HEIGHT - 1, WIDTH - 6, 1, GREY);

	const LINE = '#a5adce';
	fill(10, 60, 312, 25, '#ffe79c');
	fill(10, 60, 312, 1, LINE);
	for (let y = 84; y <= 444; y += 30) {
		fill(10, y, 312, 1, LINE);
	}
	fill(10, 60, 1, 385, LINE);
	fill(242, 60, 1, 385, LINE);
	fill(321, 60, 1, 385, LINE);
}

export default UIManager.addComponent(ProbabilityTable);
