/**
 * UI/Components/ItemParamChange/ItemParamChange.js
 *
 * The item stat change popup (UIItemParamChangeDisplayWnd,
 * WID_ITEMPARAMCHANGEDISPLAYWND): a strip that opens with an NPC's buy list
 * and shows the ATK and DEF of the equipment worn, and what they become
 * with the item looked at in the list in place of the one worn in its slot.
 * The values are the client's own, from itemParamTable.txt.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import { LABELS, compare, direction, parseParams, parseSlots } from './ItemParamChangeLogic.js';
import htmlText from './ItemParamChange.html?raw';
import cssText from './ItemParamChange.css?raw';

const WIDTH = 280;
const HEIGHT = 34;

/**
 * ItemParamChangeDisplayWndInfo::Reset: (280, 246), on top of the buy
 * window's own default (280, 280)
 */
const DEFAULT_POSITION = { x: 280, y: 246 };

/**
 * DrawParamChangeArrow's three shapes, from (x, 11)
 */
const ARROWS = {
	up: '4,0 0,8 8,8',
	same: '0,2 8,2 8,6 0,6',
	down: '0,0 8,0 4,8'
};

const ItemParamChange = new GUIComponent('ItemParamChange', cssText);

ItemParamChange.render = () => htmlText;

/**
 * @var {Preference} where it was left (StoreInfo)
 */
const _preferences = Preferences.get('ItemParamChange', { x: null, y: null }, 1.0);

/** @var {Promise<object>|null} itemParamTable and itemSlotTable, read once per archive generation */
let _tables = null;

/** @var {number|null} client DB file generation _tables was loaded for */
let _tablesGeneration = null;

/** @var {number} the item looked at (UM_PARAM), 0 for none */
let _itemId = 0;

/** @var {DOMRect|null} the buy window it sits on until moved */
let _anchor = null;

/** @var {string} where it was put on opening, to tell whether it was moved */
let _placed = '';

/**
 * Read a table file as text, empty when the client has none
 *
 * @param {string} path
 * @return {Promise<string>}
 */
function readText(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			data => {
				if (typeof data === 'string') {
					resolve(data);
					return;
				}
				resolve(new TextDecoder('latin1').decode(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
			},
			() => resolve('')
		);
	});
}

/**
 * @return {{generation: number, promise: Promise<object>}}
 */
function loadTables() {
	const generation = Client.getDBFileGeneration ? Client.getDBFileGeneration() : 0;
	if (!_tables || _tablesGeneration !== generation) {
		_tablesGeneration = generation;
		_tables = Promise.all([readText('data/itemparamtable.txt'), readText('data/itemslottable.txt')]).then(
			([params, slots]) => ({ params: parseParams(params), slots: parseSlots(slots) })
		);
	}
	return { generation, promise: _tables };
}

ItemParamChange.init = function init() {
	const root = this.getRoot();
	// A UIFrameWnd without a title bar: it moves from anywhere
	this.draggable(root.querySelector('#ItemParamChange'));

	for (const piece of ['lu', 'mu', 'ru', 'lm', 'rm', 'ld', 'md', 'rd']) {
		Client.loadFile(DB.INTERFACE_PATH + `sysbox_${piece}.bmp`, url => {
			root.querySelector(`.box.${piece}`).style.backgroundImage = `url(${url})`;
		});
	}
	root.querySelector('.label.atk').textContent = DB.getMessage(LABELS.ATK);
	root.querySelector('.label.def').textContent = DB.getMessage(LABELS.DEF);
};

ItemParamChange.onAppend = function onAppend() {
	let x = _preferences.x;
	let y = _preferences.y;
	if (x === null || y === null) {
		// The client's default sits on top of its buy window; roBrowser's buy
		// window is elsewhere, so it sits on top of that one
		x = _anchor ? Math.round(_anchor.left) : DEFAULT_POSITION.x;
		y = _anchor ? Math.round(_anchor.top) - HEIGHT : DEFAULT_POSITION.y;
	}
	// IsValid: on screen, or back to the default
	if (x < 0 || y < 0 || x > Renderer.width - WIDTH || y > Renderer.height - HEIGHT) {
		x = DEFAULT_POSITION.x;
		y = DEFAULT_POSITION.y;
	}
	this._host.style.left = `${x}px`;
	this._host.style.top = `${y}px`;
	_placed = `${x},${y}`;
	this.refresh();
};

ItemParamChange.onRemove = function onRemove() {
	_itemId = 0;
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	// StoreInfo, once the player has put it somewhere
	if (`${x},${y}` !== _placed) {
		_preferences.x = x;
		_preferences.y = y;
		_preferences.save();
	}
};

/**
 * Open it, with nothing looked at yet (EnsureWindow with the buy list)
 *
 * @param {HTMLElement} [buyWindow] - where the items to buy are put
 */
ItemParamChange.open = function open(buyWindow) {
	_itemId = 0;
	_anchor = buyWindow ? buyWindow.getBoundingClientRect() : null;
	if (!this.__active) {
		this.append();
	} else {
		this.refresh();
	}
};

/**
 * UM_PARAM: an item of the list was picked
 *
 * @param {number} itemId
 */
ItemParamChange.setItem = function setItem(itemId) {
	_itemId = itemId || 0;
	this.refresh();
};

/**
 * UM_REFRESH: count again (equipment put on or taken off)
 */
ItemParamChange.refresh = function refresh() {
	if (!this.__active) {
		return;
	}
	const itemId = _itemId;
	const { generation, promise } = loadTables();
	promise.then(tables => {
		const currentGeneration = Client.getDBFileGeneration ? Client.getDBFileGeneration() : 0;
		if (!this.__active || itemId !== _itemId || generation !== currentGeneration) {
			return;
		}
		const worn = Equipment.getEquippedItems ? Equipment.getEquippedItems() : [];
		const { before, after } = compare(worn, itemId, tables);
		const root = this.getRoot();
		['atk', 'def'].forEach((name, i) => {
			root.querySelector(`.${name}-before`).textContent = before[i];
			root.querySelector(`.${name}-after`).textContent = after[i];
			const arrow = root.querySelector(`.${name}-arrow`);
			const way = direction(before[i], after[i]);
			arrow.setAttribute('class', `arrow ${name}-arrow ${way}`);
			arrow.querySelector('polygon').setAttribute('points', ARROWS[way]);
		});
	});
};

export default UIManager.addComponent(ItemParamChange);
