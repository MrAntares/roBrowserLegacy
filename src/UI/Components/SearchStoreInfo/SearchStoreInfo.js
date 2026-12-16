/**
 * UI/Components/SearchStoreInfo/SearchStoreInfo.js
 *
 * The vendor search window (UISerachStoreInfoWnd, WID_SEARCH_STORE_INFO),
 * opened by a Universal or Limited Catalog (ZC_OPEN_SEARCH_STORE_INFO): an
 * item name and an optional card name become item ids (SearchItemIds), the
 * server answers with the shops that sell or buy them, ten to a page, and a
 * double-click on a shop's name asks the server where it is.
 * Engine/MapEngine/SearchStore.js keeps the state the client keeps in
 * CSession from the packets; this draws it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import { searchItemIds, parsePrices, formatPrice, priceStyle } from './SearchStoreQuery.js';
import 'UI/Elements/Elements.js';
import htmlText from './SearchStoreInfo.html?raw';
import cssText from './SearchStoreInfo.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	REST_OF_SEARCHES: 1802, // "Attempts: %d"
	ENTER_ITEM_NAME: 1809,
	ITEM_DOES_NOT_EXIST: 1799,
	CARD_DOES_NOT_EXIST: 1812,
	OVER_MAXCOUNT: 1784,
	PRICE_INVALID: 1804,
	NOTHING_FOUND: 1803,
	SEARCH_CNT: 1798,
	LIMIT_SEARCH_TIME: 1800,
	FAIL_OPEN_STORE: 1797,
	OPEN_SEARCH_STORE: 1785,
	SEARCHING: 1102,
	CARD_TOOLTIP: 1801
};

/**
 * ZC_SEARCH_STORE_INFO_FAILED reasons, and the other UM_REFRESH arguments
 */
export const SSI_REFRESH = Object.freeze({
	NOTHING_SEARCH_ITEM: 0,
	OVER_MAXCOUNT: 1,
	SEARCH_CNT: 2,
	LIMIT_SEARCH_TIME: 3,
	SSILIST_CLICK_TO_OPEN_STORE: 4,
	RESULTS: 184, // a page of results arrived
	FIRST_PAGE: 387 // ID_FIRST_PAGE: the results start again
});

const WIDTH = 445;
const ROW_HEIGHT = 25;
const ROWS = 10;
const MAX_IDS = 20;

const SearchStoreInfo = new GUIComponent('SearchStoreInfo', cssText);

SearchStoreInfo.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
SearchStoreInfo.captureKeyEvents = true;

/**
 * The search, as CSession keeps it
 */
SearchStoreInfo.state = {
	results: [], // storeSearchResults
	hasNext: false, // m_storeSearchHasNext
	count: 0, // storeSearchCount: searches left
	effect: 0, // m_storeSearchPage: 0 from a vending shop list, else a catalog that opens shops from afar
	x: -1, // storeSearchX/Y: the shop the server pointed to
	y: -1,
	ownerAID: -1 // storeSearchOwnerAid: its vendor, whose title is drawn yellow
};

/**
 * Called when the shop the server points to changes (the minimap mark, the
 * vendor's title)
 */
SearchStoreInfo.onTargetChange = function onTargetChange() {};

/**
 * The window's own state (UISerachStoreInfoWnd members)
 */
let _page = 1;
let _hoverRow = -1;
let _searchType = 0;
let _searchPending = false;
let _matchOption = true;
let _statusText = '';

/**
 * CSession::ClearStoreSearchResults, when the window is closed
 */
SearchStoreInfo.clearState = function clearState() {
	const state = this.state;
	state.results.length = 0;
	state.hasNext = false;
	state.count = 0;
	this.setTarget(-1, -1, -1);
};

/**
 * Point to a shop (ZC_SSILIST_ITEM_CLICK_ACK) or stop pointing to it
 *
 * @param {number} x
 * @param {number} y
 * @param {number} [ownerAID] - left as it is when not given
 */
SearchStoreInfo.setTarget = function setTarget(x, y, ownerAID) {
	const state = this.state;
	state.x = x;
	state.y = y;
	if (ownerAID !== undefined) {
		state.ownerAID = ownerAID;
	}
	this.onTargetChange();
};

SearchStoreInfo.init = function init() {
	const root = this.getRoot();
	const base = root.querySelector('#SearchStoreInfo');

	root.querySelector('.titlebar .close').addEventListener('click', () => this.close());
	this.draggable(root.querySelector('.titlebar'));

	root.querySelectorAll('.radio').forEach(radio => {
		radio.addEventListener('mousedown', event => {
			event.stopPropagation();
			_searchType = parseInt(radio.dataset.type, 10);
			updateRadios(root);
		});
	});

	root.querySelector('.check').addEventListener('mousedown', event => {
		event.stopPropagation();
		_matchOption = !_matchOption;
		root.querySelector('.check ui-image').setAttribute('src', _matchOption ? 'checkbox_1.bmp' : 'checkbox_0.bmp');
	});

	// disabled while the item box is empty (Paint); Enter still searches
	root.querySelector('.find').addEventListener('click', event => {
		if (!event.currentTarget.classList.contains('disabled')) {
			this.find();
		}
	});

	const card = root.querySelector('input.card');
	card.title = DB.getMessage(MSI.CARD_TOOLTIP, '');

	root.querySelectorAll('input').forEach(input => {
		input.addEventListener('input', () => updateEdits(root));
		// m_message0 = ID_FIND: Enter searches
		input.addEventListener('keydown', event => {
			if (event.which === KEYS.ENTER) {
				event.preventDefault();
				event.stopImmediatePropagation();
				this.find();
			}
		});
		input.addEventListener('mousedown', event => event.stopPropagation());
	});

	root.querySelector('.pager.prev').addEventListener('click', () => {
		if (_page > 1) {
			_hoverRow = -1;
			--_page;
			this.refresh(0);
		}
	});
	root.querySelector('.pager.next').addEventListener('click', () => this.nextPage());

	const table = root.querySelector('.table');
	base.addEventListener('mousemove', event => this.onMouseHover(event));
	// CMode::ExpireTooltip: gone once the window stops showing it
	base.addEventListener('mouseleave', () => {
		root.querySelector('.tooltip').style.display = 'none';
	});
	table.addEventListener('dblclick', event => this.onDoubleClick(event));
	table.addEventListener('contextmenu', event => {
		event.preventDefault();
		event.stopImmediatePropagation();
		this.onRightClick(event);
	});
};

/**
 * Open the window (CGameMode::ReceiveSearchStoreOpen: EnsureWindow)
 */
SearchStoreInfo.open = function open() {
	if (this.__active) {
		return;
	}

	_page = 1;
	_hoverRow = -1;
	_searchType = 0;
	_searchPending = false;
	_matchOption = true;
	_statusText = '';

	this.append();
	// the client's (300, 100), kept on a screen too small for it
	const width = this._host.offsetWidth;
	const height = this._host.offsetHeight;
	this._host.style.left = Math.max(0, Math.min(300, window.innerWidth - width)) + 'px';
	this._host.style.top = Math.max(0, Math.min(100, window.innerHeight - height)) + 'px';

	const root = this.getRoot();

	root.querySelectorAll('input').forEach(input => (input.value = ''));
	root.querySelector('.check ui-image').setAttribute('src', 'checkbox_1.bmp');
	updateRadios(root);
	updateEdits(root);
	this.refresh(0);
	root.querySelector('input.item').focus();
};

/**
 * ID_CLOSE: tell the server, forget the results and close
 */
SearchStoreInfo.close = function close() {
	Network.sendPacket(new PACKET.CZ.CLOSE_SEARCH_STORE_INFO());
	this.clearState();
	this.remove();
};

SearchStoreInfo.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		this.close();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Draw the radios' state
 */
function updateRadios(root) {
	root.querySelectorAll('.radio').forEach(radio => {
		const on = parseInt(radio.dataset.type, 10) === _searchType;
		radio.querySelector('ui-image').setAttribute('src', on ? 'radiobtn_on.bmp' : 'radiobtn_off.bmp');
	});
}

/**
 * UISerachStoreInfoWnd::Paint: the card and price boxes and the find button
 * work once an item name is typed
 */
function updateEdits(root) {
	const empty = root.querySelector('input.item').value.length === 0;
	root.querySelector('input.card').disabled = empty;
	root.querySelector('input.min').disabled = empty;
	root.querySelector('input.max').disabled = empty;
	root.querySelector('.find').classList.toggle('disabled', empty);
}

/**
 * ID_FIND: check what was typed and send CZ_SEARCH_STORE_INFO
 */
SearchStoreInfo.find = function find() {
	const root = this.getRoot();
	const itemName = root.querySelector('input.item').value;
	const cardName = root.querySelector('input.card').value;
	const minText = root.querySelector('input.min').value;
	const maxText = root.querySelector('input.max').value;
	const fail = message => {
		_searchPending = false;
		_statusText = DB.getMessage(message, '');
		this.refresh(0);
	};

	_searchPending = true;

	if (!itemName.length) {
		fail(MSI.ENTER_ITEM_NAME);
		return;
	}

	const itemIds = searchItemIds(itemName, false, _matchOption);
	let cardIds = [];
	if (!itemIds.length) {
		fail(MSI.ITEM_DOES_NOT_EXIST);
		return;
	}
	if (cardName.length) {
		cardIds = searchItemIds(cardName, true, _matchOption);
		if (!cardIds.length) {
			fail(MSI.CARD_DOES_NOT_EXIST);
			return;
		}
	}

	if (itemIds.length + cardIds.length > MAX_IDS) {
		this.refresh(1, SSI_REFRESH.OVER_MAXCOUNT);
		return;
	}

	const { valid, minPrice, maxPrice } = parsePrices(minText, maxText);
	if (!valid) {
		fail(MSI.PRICE_INVALID);
		return;
	}

	const pkt = new PACKET.CZ.SEARCH_STORE_INFO();
	pkt.StoreType = _searchType;
	pkt.maxPrice = maxPrice;
	pkt.minPrice = minPrice;
	pkt.ItemIDList = itemIds;
	pkt.CardIDList = cardIds;
	Network.sendPacket(pkt);

	this.refresh(0);
};

/**
 * Next: a page already received, or the next one from the server
 */
SearchStoreInfo.nextPage = function nextPage() {
	const state = this.state;
	_hoverRow = -1;

	if (_page * ROWS < state.results.length) {
		++_page;
		this.refresh(0);
		return;
	}

	if (state.hasNext) {
		++_page;
		Network.sendPacket(new PACKET.CZ.SEARCH_STORE_INFO_NEXT_PAGE());
	}
};

/**
 * UM_REFRESH: with a reason from the server (or the window), and a redraw
 *
 * @param {number} fromServer - 0 for a redraw only
 * @param {number} [reason] - SSI_REFRESH
 */
SearchStoreInfo.refresh = function refresh(fromServer, reason) {
	if (!this.__active) {
		return;
	}

	const state = this.state;

	if (fromServer) {
		_statusText = '';
		switch (reason) {
			case SSI_REFRESH.FIRST_PAGE:
				_page = 1;
				break;
			case SSI_REFRESH.NOTHING_SEARCH_ITEM:
				_page = 1;
				state.results.length = 0;
				state.hasNext = false;
				_statusText = DB.getMessage(MSI.NOTHING_FOUND, '');
				--state.count;
				break;
			case SSI_REFRESH.OVER_MAXCOUNT:
				_statusText = DB.getMessage(MSI.OVER_MAXCOUNT, '');
				break;
			case SSI_REFRESH.SEARCH_CNT:
				_statusText = DB.getMessage(MSI.SEARCH_CNT, '');
				break;
			case SSI_REFRESH.LIMIT_SEARCH_TIME:
				UIManager.showMessageBox(DB.getMessage(MSI.LIMIT_SEARCH_TIME, ''), 'ok');
				return;
			case SSI_REFRESH.SSILIST_CLICK_TO_OPEN_STORE:
				this.setTarget(-1, -1, -1);
				UIManager.showMessageBox(DB.getMessage(MSI.FAIL_OPEN_STORE, ''), 'ok');
				return;
		}
		_searchPending = false;
	} else if (!state.results.length && _searchPending) {
		_statusText = DB.getMessage(MSI.SEARCHING, '');
	}

	this.draw();
};

/**
 * UISerachStoreInfoWnd::Paint
 */
SearchStoreInfo.draw = function draw() {
	const root = this.getRoot();
	const state = this.state;
	const results = state.results;

	root.querySelector('.attempts').textContent = DB.getMessage(MSI.REST_OF_SEARCHES, 'Attempts: %d').replace(
		'%d',
		state.count
	);
	root.querySelector('.status').textContent = _statusText;
	root.querySelector('.page').textContent = ` ${_page} `;

	// UITextButton::Enable hides them
	root.querySelector('.pager.prev').style.display = _page > 1 ? '' : 'none';
	root.querySelector('.pager.next').style.display = state.hasNext || _page * ROWS < results.length ? '' : 'none';

	const rows = root.querySelector('.rows');
	rows.textContent = '';

	const first = (_page - 1) * ROWS;
	for (let row = 0; row < ROWS && first + row < results.length; ++row) {
		rows.appendChild(drawRow(results[first + row], row));
	}
	rows.querySelectorAll('.price').forEach(fitPrice);
};

/**
 * Narrow a price wider than its column (1,000,000,000 Z and up) to fit it
 *
 * @param {HTMLElement} cell - a row's .price
 */
function fitPrice(cell) {
	const text = cell.firstElementChild;
	const room = cell.clientWidth;
	const width = text.offsetWidth;
	text.style.transform = width > room && room > 0 ? `scaleX(${room / width})` : '';
}

/**
 * One result
 *
 * @param {object} entry - a ZC_SEARCH_STORE_INFO_ACK item
 * @param {number} row
 * @return {HTMLElement}
 */
function drawRow(entry, row) {
	const element = document.createElement('div');
	element.className = 'row';
	element.style.top = `${19 + row * ROW_HEIGHT + 1}px`;
	element.classList.toggle('hover', row === _hoverRow);
	element.classList.toggle('lined', row + 1 < ROWS);

	const item = resultItem(entry);
	const price = priceStyle(entry.price);
	element.innerHTML =
		'<div class="col shop"></div><div class="col qty"></div>' +
		'<div class="icon"></div>' +
		`<div class="text clip shop">${escapeHtml(shopName(entry))}</div>` +
		`<div class="text clip name">${escapeHtml(DB.getItemName(item))}</div>` +
		`<div class="text qty">${entry.count}</div>` +
		`<div class="text price"><span style="color: ${price.color}; text-shadow: ${price.shadow}">${formatPrice(entry.price)}</span></div>`;

	const it = DB.getItemInfo(entry.ITID);
	Client.loadFile(`${DB.INTERFACE_PATH}item/${it.identifiedResourceName}.bmp`, data => {
		element.querySelector('.icon').style.backgroundImage = `url(${data})`;
	});

	if (entry.enchantgrade > 0) {
		const grade = document.createElement('div');
		grade.className = 'grade';
		grade.innerHTML = `<ui-image src="grade_enchant/grade_icon${entry.enchantgrade}.bmp"></ui-image>`;
		element.appendChild(grade);
	}

	return element;
}

/**
 * The shop's name up to its first line break
 *
 * @param {object} entry
 * @return {string}
 */
function shopName(entry) {
	const end = entry.StoreName.indexOf('\r');
	return end === -1 ? entry.StoreName : entry.StoreName.substring(0, end);
}

/**
 * The result as an item, for its name and ItemInfo
 *
 * @param {object} entry
 * @return {object}
 */
function resultItem(entry) {
	return {
		ITID: entry.ITID,
		type: entry.ItemType,
		count: entry.count,
		IsIdentified: 1,
		RefiningLevel: entry.RefiningLevel,
		slot: entry.slot,
		Options: entry.Options,
		enchantgrade: entry.enchantgrade || 0
	};
}

/**
 * ItemAt: the row under the mouse, and its result
 *
 * @param {MouseEvent} event
 * @return {{x: number, y: number, entry: object|null}}
 */
SearchStoreInfo.itemAt = function itemAt(event) {
	const rect = this.getRoot().querySelector('#SearchStoreInfo').getBoundingClientRect();
	const x = Math.floor(event.clientX - rect.left);
	const y = Math.floor(event.clientY - rect.top);
	const results = this.state.results;
	let entry = null;

	_hoverRow = -1;
	if (results.length && x > 5 && x < WIDTH - 10 && y > 100 && y < (ROW_HEIGHT + 10) * ROWS) {
		const row = Math.floor((y - 100) / ROW_HEIGHT);
		_hoverRow = row;
		entry = results[row + (_page - 1) * ROWS] || null;
	}

	return { x, y, entry };
};

/**
 * OnMouseHover: highlight the row; the shop's name or the item's as a tooltip
 */
SearchStoreInfo.onMouseHover = function onMouseHover(event) {
	const previous = _hoverRow;
	const { x, y, entry } = this.itemAt(event);
	const tooltip = this.getRoot().querySelector('.tooltip');
	tooltip.style.display = 'none';

	if (entry && ((x > 160 && x < 330) || (x > 5 && x < 50) || (x >= 51 && x <= 159))) {
		const text = x >= 51 && x <= 159 ? shopName(entry) : DB.getItemName(resultItem(entry));
		if (text) {
			tooltip.textContent = text;
			tooltip.style.left = `${Math.floor((x - 40) / 32) * 32 + 40}px`;
			tooltip.style.top = `${Math.floor((y - 17) / 32) * 32 + 1}px`;
			tooltip.style.display = 'block';
		}
	}

	if (previous !== _hoverRow) {
		this.draw();
	}
};

/**
 * OnLBtnDblClk on a shop's name: ask the server where the shop is
 * (CZ_SSILIST_ITEM_CLICK); a catalog that opens shops from afar asks first
 */
SearchStoreInfo.onDoubleClick = function onDoubleClick(event) {
	const { x, entry } = this.itemAt(event);
	if (!entry || x < 51 || x > 159) {
		return;
	}

	const send = () => {
		this.setTarget(-1, -1, -1);
		const pkt = new PACKET.CZ.SSILIST_ITEM_CLICK();
		pkt.AID = entry.AID;
		pkt.SSI_ID = entry.SSI_ID;
		pkt.ITID = entry.ITID;
		Network.sendPacket(pkt);
		this.setTarget(-1, -1, entry.AID);
	};

	if (this.state.effect) {
		UIManager.showPromptBox(DB.getMessage(MSI.OPEN_SEARCH_STORE, ''), 'ok', 'cancel', send);
		return;
	}
	send();
};

/**
 * OnRBtnDown on an item: its description
 */
SearchStoreInfo.onRightClick = function onRightClick(event) {
	const { x, entry } = this.itemAt(event);
	if (!entry || !((x > 160 && x < 330) || (x >= 6 && x <= 49))) {
		return;
	}

	const item = resultItem(entry);
	ItemInfo.append();
	ItemInfo.uid = item.ITID;
	ItemInfo.setItem(item);
};

export default UIManager.addComponent(SearchStoreInfo);
