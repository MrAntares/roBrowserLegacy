/**
 * UI/Components/NpcStore/Barter.js
 *
 * The barter shop: the client's shop list window and its items-to-exchange
 * window, opened by ZC_NPC_BARTER_MARKET_ITEMINFO.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import { showButtonTooltip, hideButtonTooltip } from 'UI/GUI/ButtonTooltip.js';
import { attachTouchDrag } from 'UI/TouchDrag.js';
import Renderer from 'Renderer/Renderer.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import { itemNameLines } from './NpcStoreRows.js';
import { formatMessage } from './NpcStoreDeals.js';
import { isSingleItem } from './ExpandedBarterCart.js';
import { BarterCart, MSI } from './BarterCart.js';
import htmlText from './Barter.html?raw';
import cssText from './Barter.css?raw';

const Barter = new GUIComponent('Barter', cssText);

Barter.render = () => htmlText;
Barter.captureKeyEvents = true;
Barter.mouseMode = GUIComponent.MouseMode.FREEZE;

const ROW_HEIGHT = 32;

/**
 * Where the windows open: the regular shop windows' saved places, at first
 * the client's default places for them
 */
const _preferences = Preferences.get(
	'Barter',
	{
		list: { x: 0, y: 120, width: 280, height: 312 },
		cart: { x: 280, y: 280, width: 280, height: 152 }
	},
	1.0
);

/** @var {BarterCart} */
let _cart = null;
/** @var {function(Array)} sends the purchase */
let _onBuy = null;
/** Row last clicked in each window, by position (the client's hovered, -1 when the window opens) */
const _selected = { list: -1, cart: -1 };

/** Where open put each window, to tell a pulled-back place from a dragged one */
const _opened = { list: null, cart: null };
/** Window sizes */
const _size = {
	list: { width: 280, height: 312 },
	cart: { width: 280, height: 152 }
};

Barter.init = function init() {
	const root = this.getRoot();

	['list', 'cart'].forEach(side => {
		const win = root.querySelector(`.win.${side}`);
		const rows = win.querySelector('.rows');

		makeDraggable(win, win.querySelector('.titlebar'));
		win.querySelector('.resize').addEventListener('mousedown', event => startResize(event, side));

		win.addEventListener('mousedown', event => {
			event.stopPropagation();
			Barter.focus();
		});

		// a left click marks the row and starts a drag
		rows.addEventListener('mousedown', event => {
			const row = event.target.closest('.row[data-id]');
			if (!row || event.button !== 0) {
				return;
			}
			_selected[side] = [...rows.querySelectorAll('.row[data-id]')].indexOf(row);
			rows.querySelectorAll('.row').forEach(r => r.classList.toggle('selected', r === row));
		});

		// a right click shows the item's description, or the currency's past the first column
		rows.addEventListener('contextmenu', event => {
			event.preventDefault();
			event.stopImmediatePropagation();
			const row = event.target.closest('.row[data-id]');
			const entry = row && findEntry(side, Number(row.dataset.id));
			if (!entry) {
				return;
			}
			// the offer comes with its slot and sprite, so headgear can be tried on
			if (columnAt(row, event) === 0) {
				showItemInfo(entry.ITID, { location: entry.location, wItemSpriteNumber: entry.viewSprite });
			} else {
				showItemInfo(entry.currency);
			}
		});

		// hovering a row shows what its item costs
		rows.addEventListener('mousemove', event => {
			const row = event.target.closest('.row[data-id]');
			const entry = row && findEntry(side, Number(row.dataset.id));
			const column = row ? columnAt(row, event) : -1;
			if (!entry || column < 0) {
				hideButtonTooltip();
				return;
			}
			const count = side === 'cart' ? entry.value * entry.currencyAmount : entry.currencyAmount;
			const rect = win.getBoundingClientRect();
			const rowTop = row.getBoundingClientRect().top - rect.top - 17;
			showTooltip(costLine(entry.currency, count), rect.left + column * 32 + 40, rect.top + rowTop + 1);
		});
		rows.addEventListener('mouseleave', () => hideButtonTooltip());

		// the wheel scrolls up to three rows, never more than a page
		rows.addEventListener(
			'wheel',
			event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				const step = Math.max(1, Math.min(3, rowCount(side) - 1));
				const top = Math.round(rows.scrollTop / ROW_HEIGHT) + (event.deltaY > 0 ? step : -step);
				rows.scrollTop = Math.max(0, top) * ROW_HEIGHT;
			},
			{ capture: true, passive: false }
		);

		rows.addEventListener('dragstart', event => {
			const row = event.target.closest('.row[data-id]');
			if (!row) {
				event.preventDefault();
				return;
			}
			hideButtonTooltip();
			const icon = row.querySelector('.slot .icon');
			const match = icon && icon.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
			if (match) {
				const img = new Image();
				img.src = match[1];
				event.dataTransfer.setDragImage(img, 12, 12);
			}
			event.dataTransfer.setData(
				'Text',
				JSON.stringify((window._OBJ_DRAG_ = { type: 'item', from: 'Barter', side, id: Number(row.dataset.id) }))
			);
		});
		rows.addEventListener('dragend', () => {
			delete window._OBJ_DRAG_;
		});

		// Touch screens have no native drag: hold a row and let go over the other window
		attachTouchDrag(rows, {
			itemSelector: '.row[data-id]',
			getPayload: row => ({ type: 'item', from: 'Barter', side, id: Number(row.dataset.id) }),
			createGhost: row => (row.querySelector('.slot .icon') || row).cloneNode(true)
		});

		win.addEventListener('dragover', event => {
			event.preventDefault();
			event.stopImmediatePropagation();
		});
		win.addEventListener('drop', event => {
			event.preventDefault();
			event.stopImmediatePropagation();
			let data;
			try {
				data = JSON.parse(event.dataTransfer.getData('Text'));
			} catch (_e) {
				return;
			}
			if (data.type !== 'item' || data.from !== 'Barter' || data.side === side) {
				return;
			}
			if (side === 'cart') {
				dropOnCart(data.id);
			} else {
				dropOnList(data.id);
			}
		});
	});

	root.querySelector('.btn.buy').addEventListener('click', () => this.buy());
	root.querySelector('.btn.cancel').addEventListener('click', () => this.remove());

	const buy = root.querySelector('.btn.buy');
	buy.addEventListener('mouseenter', () => showBuyTooltip(buy));
	buy.addEventListener('mouseleave', () => hideButtonTooltip());
};

/**
 * Open the shop
 *
 * @param {Array} itemList - ZC_NPC_BARTER_MARKET_ITEMINFO items
 * @param {function(Array<{ITID: number, index: number, count: number, currency: number}>)} onBuy
 */
Barter.open = function open(itemList, onBuy) {
	this.remove();
	_cart = new BarterCart(itemList);
	_onBuy = onBuy;
	_selected.list = -1;
	_selected.cart = -1;
	this.append();

	const root = this.getRoot();
	['list', 'cart'].forEach(side => {
		const saved = _preferences[side];
		_size[side] = snapSize(saved.width, saved.height);
		// The saved place, pulled back inside a screen smaller than the one it was saved on
		const x = Math.max(0, Math.min(saved.x, Renderer.width - _size[side].width));
		const y = Math.max(0, Math.min(saved.y, Renderer.height - _size[side].height));
		place(root.querySelector(`.win.${side}`), x, y);
		_opened[side] = { x, y };
		applySize(side);
	});
	refresh();
};

/**
 * Buy (ID_OK): the checks of ::Purchase, then the cart is sent and the shop closes.
 * A failed check closes the shop too.
 */
Barter.buy = function buy() {
	if (!_cart) {
		return;
	}
	const message = _cart.checkPurchase(playerItems());
	if (message) {
		printMessage(message);
		this.remove();
		return;
	}
	// MM_NPC_BARTER_MARKET_PURCHASE, then MM_RELEASE_QUEST closes the windows,
	// so the close packet follows the purchase
	const list = _cart.entries.map(entry => ({
		ITID: entry.ITID,
		index: entry.id,
		count: entry.value,
		currency: entry.currency
	}));
	if (_onBuy && list.length) {
		_onBuy(list);
	}
	this.remove();
};

Barter.onRemove = function onRemove() {
	hideButtonTooltip();
	InputBox.remove();
	const root = this.getRoot();
	['list', 'cart'].forEach(side => {
		const win = root.querySelector(`.win.${side}`);
		const x = parseInt(win.style.left, 10) || 0;
		const y = parseInt(win.style.top, 10) || 0;
		const opened = _opened[side];
		// A window left where open pulled it keeps the place the player chose
		const moved = !opened || opened.x !== x || opened.y !== y;
		_preferences[side] = {
			x: moved ? x : _preferences[side].x,
			y: moved ? y : _preferences[side].y,
			..._size[side]
		};
	});
	_preferences.save();
	_cart = null;
	_onBuy = null;
	Barter.onClose();
};

/**
 * Sends the close packet (closing the purchase window sends MM_NPC_BARTER_MARKET_CLOSE)
 */
Barter.onClose = function onClose() {};

Barter.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		event.stopImmediatePropagation();
		// Escape closes the window on top: the quantity prompt or the item's
		// description, when one is open, and only then the shop
		if (InputBox.__active) {
			InputBox.remove();
			return false;
		}
		if (ItemInfo.__active) {
			ItemInfo.onKeyDown(event);
			if (!ItemInfo.__active) {
				return false;
			}
		}
		this.remove();
		return false;
	}
	return true;
};

/**
 * List -> cart, as the client drops it: equipment and cash items
 * go in one at a time, anything else asks a quantity
 *
 * @param {number} id
 */
function dropOnCart(id) {
	const item = _cart.findItem(id);
	if (!item) {
		return;
	}
	if (isSingleItem(item.type)) {
		addToCart(id, 1);
		return;
	}
	askCount(requested => {
		const { count, message } = _cart.purchaseCount(id, requested);
		if (message) {
			printMessage(message);
		}
		if (count > 0) {
			addToCart(id, count);
		}
	});
}

/**
 * Cart -> list, as the client drops it: one goes back at once, more asks how many
 *
 * @param {number} id
 */
function dropOnList(id) {
	if (_cart.inCart(id) === 1) {
		_cart.remove(id, 1);
		refresh();
		return;
	}
	askCount(requested => {
		const count = _cart.returnCount(id, requested);
		if (count > 0) {
			_cart.remove(id, count);
			refresh();
		}
	});
}

function addToCart(id, count) {
	const check = _cart.checkDrop(id, count, {
		isEquipped,
		weight: Session.Entity.weight,
		maxWeight: Session.Entity.max_weight
	});
	if (!check.ok) {
		printMessage(check.message);
		return;
	}
	_cart.add(_cart.findItem(id), count);
	refresh();
}

/**
 * Whether the item is worn, as gear, costume or the arrows, as the client checks it
 *
 * @param {number} ITID
 * @return {boolean}
 */
function isEquipped(ITID) {
	if (Equipment.getEquippedItems().some(item => item.ITID === ITID)) {
		return true;
	}
	return (Inventory.list || []).some(item => item.ITID === ITID && item.WearState > 0);
}

/**
 * The client's item count window, starting at 1
 *
 * @param {function(number)} onCount
 */
function askCount(onCount) {
	InputBox.append();
	InputBox.setType('number', false, 1);
	InputBox.onSubmitRequest = function onSubmitRequest(count) {
		InputBox.remove();
		onCount(Number(count) || 0);
	};
}

/**
 * The player's items for the checks: the bag, and how many slots it uses
 */
function playerItems() {
	const items = (Inventory.list || []).map(item => ({ ITID: item.ITID, count: item.count || 1 }));
	// ZC_EXTEND_BODYITEM_SIZE only reaches the inventory's "max" label
	const label = Inventory.ui && Inventory.ui.find ? parseInt(Inventory.ui.find('.mcnt').text(), 10) : NaN;
	return {
		inventory: items,
		slots: items.length + Equipment.getNumber(),
		maxSlots: label > 100 ? label : 100
	};
}

function printMessage(message) {
	const text = DB.getMessage(message.id);
	ChatBox.addText(
		'value' in message ? formatMessage(text, [message.value]) : text,
		ChatBox.TYPE.ERROR,
		ChatBox.FILTER.PUBLIC_LOG
	);
}

function findEntry(side, id) {
	if (!_cart) {
		return null;
	}
	return side === 'cart' ? _cart.findEntry(id) : _cart.findItem(id);
}

/**
 * The 32px column under the mouse, from x 40 to width - 20
 */
function columnAt(row, event) {
	const x = event.clientX - row.getBoundingClientRect().left;
	const side = row.closest('.win').classList.contains('cart') ? 'cart' : 'list';
	if (x < 40 || x >= _size[side].width - 20) {
		return -1;
	}
	return Math.floor((x - 40) / 32);
}

/**
 * Rows a window shows: the list (height - 46) / 32, the cart (height - 38) / 32
 *
 * @param {string} side
 * @return {number}
 */
function rowCount(side) {
	return Math.floor(scrollHeight(side) / ROW_HEIGHT);
}

/**
 * UM_RESIZE: width 232 to 320 and height 120 to 336, snapped to 32 from 280 and 120
 */
function snapSize(width, height) {
	const w = Math.min(Math.max(width, 232), 320);
	const h = Math.min(Math.max(height, 120), 336);
	return {
		width: Math.trunc((w - 280) / 32) * 32 + 280,
		height: Math.trunc((h - 120) / 32) * 32 + 120
	};
}

function place(win, x, y) {
	win.style.left = `${x}px`;
	win.style.top = `${y}px`;
}

function applySize(side) {
	const win = Barter.getRoot().querySelector(`.win.${side}`);
	win.style.width = `${_size[side].width}px`;
	win.style.height = `${_size[side].height}px`;
	// The rows box is as tall as the scroll bar (height - 46, the cart's height - 38);
	// below the last whole row the client draws nothing
	const rows = rowCount(side) * ROW_HEIGHT;
	win.querySelector('.rows').style.height = `${scrollHeight(side)}px`;
	const mask = win.querySelector('.rest');
	mask.style.top = `${17 + rows}px`;
	mask.style.height = `${Math.max(0, _size[side].height - 29 - 17 - rows)}px`;
}

/**
 * The scroll bar's height: the list's height - 46, the cart's height - 38
 *
 * @param {string} side
 * @return {number}
 */
function scrollHeight(side) {
	return _size[side].height - (side === 'cart' ? 38 : 46);
}

/**
 * Redraw both windows (UM_REFRESHITEM)
 */
function refresh() {
	if (!_cart) {
		return;
	}
	const root = Barter.getRoot();
	drawRows(root.querySelector('.win.list .rows'), 'list', _cart.items);
	drawRows(root.querySelector('.win.cart .rows'), 'cart', _cart.entries);
}

/**
 * ::Paint: one row per entry, and empty frames to fill the window
 *
 * @param {Element} rows
 * @param {string} side
 * @param {Array} entries
 */
function drawRows(rows, side, entries) {
	const width = _size[side].width;
	const cart = side === 'cart';
	let html = '';

	entries.forEach((entry, index) => {
		const classes = ['row'];
		if (_selected[side] === index) {
			classes.push('selected');
		}

		// The list shows the stock (none when unlimited), the cart how many are in it
		const count = cart ? entry.value : entry.unlimited ? -1 : entry.value;
		const amount = cart ? entry.value * entry.currencyAmount : entry.currencyAmount;
		html += `<div class="${classes.join(' ')}" data-id="${entry.id}" draggable="true">`;
		html += `<div class="selection" style="width:${cart ? 191 : width - 88}px"></div>`;
		html += '<div class="slot">';
		html += `<div class="icon" data-icon="${entry.ITID}" style="left:4px;top:4px"></div>`;
		html += countHTML(count);
		html += '</div>';
		html += nameHTML(entry.ITID, cart ? 100 : 120);
		html += `<div class="icon" data-icon="${entry.currency}" style="left:${width - 70}px;top:4px"></div>`;
		if (entry.currencyAmount > 0) {
			html += `<div class="amount" style="width:${width - 25}px">${amount}</div>`;
		}
		html += '</div>';
	});

	for (let i = entries.length; i < rowCount(side); i++) {
		html += '<div class="row empty"><div class="slot"></div></div>';
	}
	// Scrolled to the end, the last row still sits on a whole row
	html += `<div class="pad" style="height:${Math.max(0, scrollHeight(side) - 3 - rowCount(side) * ROW_HEIGHT)}px"></div>`;

	setRows(rows, html);
	loadImages(rows);
}

/**
 * Replaces the rows but keeps the shared scrollbar they carry: rebuilt on each
 * redraw, it would leave its old timer and wheel listener behind
 */
function setRows(rows, html) {
	const bar = rows.querySelector(':scope > .ro-custom-scrollbar');
	rows.innerHTML = html;
	if (bar) {
		// Back at the top, so its old offset does not hold the scroll range open
		// past fewer rows; the restart then puts it where the rows now scroll
		bar.style.top = '0px';
		rows.appendChild(bar);
		rows._roScrollbarRestart?.();
	}
}

/**
 * The item's count: none for -1 or 0, outlined at icon + (14, 15),
 * or from the icon's x from 1000 on
 */
function countHTML(count) {
	if (count === -1 || count === 0) {
		return '';
	}
	return `<div class="count" style="left:${count < 1000 ? 18 : 4}px;top:19px">${count}</div>`;
}

function nameHTML(ITID, width) {
	const lines = itemNameLines(itemName(ITID), width);
	return (
		`<div class="name${lines.length > 1 ? ' wrapped' : ''}">` +
		lines.map(line => `<div>${escapeHtml(line)}</div>`).join('') +
		'</div>'
	);
}

function itemName(ITID) {
	return DB.getItemName({ ITID, IsIdentified: true });
}

function loadImages(rows) {
	Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/itemwin_mid.bmp', data => {
		rows.querySelectorAll('.slot').forEach(slot => {
			slot.style.backgroundImage = `url(${data})`;
		});
	});
	const ids = new Set([...rows.querySelectorAll('.icon')].map(icon => icon.dataset.icon));
	ids.forEach(ITID => {
		const it = DB.getItemInfo(Number(ITID));
		Client.loadFile(DB.INTERFACE_PATH + 'item/' + it.identifiedResourceName + '.bmp', data => {
			rows.querySelectorAll(`.icon[data-icon="${ITID}"]`).forEach(icon => {
				icon.style.backgroundImage = `url(${data})`;
			});
		});
	});
}

function showItemInfo(ITID, extra = {}) {
	if (ItemInfo.uid === ITID) {
		ItemInfo.remove();
		return;
	}
	// Another item's description: closing it closes its try-on as well
	if (ItemInfo.__active) {
		ItemInfo.remove();
	}
	ItemInfo.append();
	ItemInfo.uid = ITID;
	ItemInfo.setItem({ ITID, IsIdentified: true, ...extra });
}

/** "name %d ea" (MSI_BARTERITEM_NAME_COUNT) */
function costLine(ITID, count) {
	return formatMessage(DB.getMessage(MSI.BARTERITEM_NAME_COUNT, '%s %d ea'), [itemName(ITID), count]);
}

function showTooltip(text, x, y) {
	const box = showButtonTooltip(text, x, y);
	if (box) {
		box.style.whiteSpace = 'pre';
		showButtonTooltip(text, x, y);
	}
}

/**
 * The buy button's hover text: what the cart costs per currency; the 30th
 * line is "..." and the list stops there
 */
function showBuyTooltip(button) {
	if (!_cart) {
		return;
	}
	const totals = _cart.totals();
	if (!totals.length) {
		return;
	}
	const lines = [];
	for (let i = 0; i < totals.length; i++) {
		if (i === 29) {
			lines.push('...');
			break;
		}
		lines.push(costLine(totals[i].ITID, totals[i].amount));
	}
	const rect = button.getBoundingClientRect();
	showTooltip(lines.join('\n'), rect.left, rect.top - 4 - lines.length * 16);
}

function makeDraggable(win, handle) {
	handle.addEventListener('mousedown', event => {
		if (event.button !== 0) {
			return;
		}
		const dx = win.offsetLeft - event.pageX;
		const dy = win.offsetTop - event.pageY;
		const move = ev => place(win, ev.pageX + dx, ev.pageY + dy);
		const up = () => {
			window.removeEventListener('mousemove', move);
			window.removeEventListener('mouseup', up, true);
		};
		window.addEventListener('mousemove', move);
		// Capture: the shared scrollbar stops a release over it from bubbling up
		window.addEventListener('mouseup', up, true);
	});

	// Touch screens drag the title bar with a finger: a window opened partly
	// covered or off a small screen can still be moved into view
	handle.addEventListener(
		'touchstart',
		event => {
			if (event.touches.length !== 1) {
				return;
			}
			// No preventDefault here: a tap's mousedown still brings the shop to
			// the front; touchmove keeps the page from scrolling instead
			const dx = win.offsetLeft - event.touches[0].pageX;
			const dy = win.offsetTop - event.touches[0].pageY;
			const move = ev => {
				ev.preventDefault();
				place(win, ev.touches[0].pageX + dx, ev.touches[0].pageY + dy);
			};
			// On the title bar, where the touch began: Mobile.js stops touchmove
			// at the window
			const end = () => {
				handle.removeEventListener('touchmove', move);
				handle.removeEventListener('touchend', end);
				handle.removeEventListener('touchcancel', end);
			};
			handle.addEventListener('touchmove', move, { passive: false });
			handle.addEventListener('touchend', end);
			handle.addEventListener('touchcancel', end);
		},
		{ passive: false }
	);
}

/**
 * Both windows resize both ways, in 32px steps
 */
function startResize(event, side) {
	event.preventDefault();
	event.stopPropagation();
	const start = { x: event.pageX, y: event.pageY, ..._size[side] };
	const move = ev => {
		const size = snapSize(start.width + ev.pageX - start.x, start.height + ev.pageY - start.y);
		if (size.width !== _size[side].width || size.height !== _size[side].height) {
			_size[side] = size;
			applySize(side);
			refresh();
		}
	};
	const up = () => {
		window.removeEventListener('mousemove', move);
		window.removeEventListener('mouseup', up, true);
	};
	window.addEventListener('mousemove', move);
	// Capture: the shared scrollbar stops a release over it from bubbling up
	window.addEventListener('mouseup', up, true);
}

export default UIManager.addComponent(Barter);
