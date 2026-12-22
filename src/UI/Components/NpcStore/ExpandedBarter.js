/**
 * UI/Components/NpcStore/ExpandedBarter.js
 *
 * The expanded barter shop: the shop's list (UIExpandedBartermarketWnd,
 * WID_EXPANDEDBARTERMARKETWND) and the items to exchange
 * (UIExpandedBarterItemPurchaseWnd, WID_EXPANDEDBARTERITEMPURCHASEWND),
 * opened by ZC_NPC_EXPANDED_BARTER_MARKET_ITEMINFO.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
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
import { ExpandedBarterCart, MSI, isSingleItem } from './ExpandedBarterCart.js';
import htmlText from './ExpandedBarter.html?raw';
import cssText from './ExpandedBarter.css?raw';

const ExpandedBarter = new GUIComponent('ExpandedBarter', cssText);

ExpandedBarter.render = () => htmlText;
ExpandedBarter.captureKeyEvents = true;
ExpandedBarter.mouseMode = GUIComponent.MouseMode.FREEZE;

/** UIWindowMgr::MakeWindow: both 366x366, at (200, 200) and (586, 200) */
const WINDOW_SIZE = 366;
const ROW_HEIGHT = 64;
/** UM_RESIZE: heights 366 to 549 (snapped to 64), the list also 366 to 439 wide */
const MIN_SIZE = 366;
const MAX_HEIGHT = 549;
const MAX_WIDTH = 439;

/** @var {ExpandedBarterCart} */
let _cart = null;
/** @var {function(Array)} sends the purchase */
let _onBuy = null;
/** Row last clicked in each window, by position (the client's hoveredRow, 0 when the window opens) */
const _selected = { list: 0, cart: 0 };
/** Window sizes */
const _size = {
	list: { width: WINDOW_SIZE, height: WINDOW_SIZE },
	cart: { width: WINDOW_SIZE, height: WINDOW_SIZE }
};

ExpandedBarter.init = function init() {
	const root = this.getRoot();

	['list', 'cart'].forEach(side => {
		const win = root.querySelector(`.win.${side}`);
		const rows = win.querySelector('.rows');

		makeDraggable(win, win.querySelector('.titlebar'));
		win.querySelector('.resize').addEventListener('mousedown', event => startResize(event, side));

		win.addEventListener('mousedown', event => {
			event.stopPropagation();
			ExpandedBarter.focus();
		});

		// OnLBtnDown: the row is marked and starts a drag
		rows.addEventListener('mousedown', event => {
			const row = event.target.closest('.row[data-id]');
			if (!row || event.button !== 0) {
				return;
			}
			_selected[side] = [...rows.querySelectorAll('.row[data-id]')].indexOf(row);
			rows.querySelectorAll('.row').forEach(r => r.classList.toggle('selected', r === row));
			if (side === 'list' && row.classList.contains('soldout')) {
				event.preventDefault();
				printMessage({ id: MSI.ITEM_OUT_OF_STOCK });
			}
		});

		// OnRBtnDown: the item's (or a cost's) description
		rows.addEventListener('contextmenu', event => {
			const target = event.target.closest('[data-itid]');
			event.preventDefault();
			event.stopImmediatePropagation();
			if (target) {
				// the offer comes with its slot and sprite, so headgear can be tried on
				const extra =
					'location' in target.dataset
						? {
								location: Number(target.dataset.location),
								wItemSpriteNumber: Number(target.dataset.sprite)
							}
						: {};
				showItemInfo(Number(target.dataset.itid), Number(target.dataset.refine || 0), extra);
			}
		});

		// OnMouseHover over the item: what it costs
		rows.addEventListener('mouseover', event => {
			const icon = event.target.closest('.row[data-id] > .slot.main');
			if (!icon) {
				hideButtonTooltip();
				return;
			}
			showCostTooltip(side, Number(icon.parentNode.dataset.id), event);
		});
		rows.addEventListener('mouseleave', () => hideButtonTooltip());

		// OnWheel: up to three rows, never more than a page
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
			if (!row || (side === 'list' && row.classList.contains('soldout'))) {
				event.preventDefault();
				return;
			}
			hideButtonTooltip();
			const icon = row.querySelector('.slot.main .icon');
			const match = icon && icon.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
			if (match) {
				const img = new Image();
				img.src = match[1];
				event.dataTransfer.setDragImage(img, 12, 12);
			}
			event.dataTransfer.setData(
				'Text',
				JSON.stringify(
					(window._OBJ_DRAG_ = { type: 'item', from: 'ExpandedBarter', side, id: Number(row.dataset.id) })
				)
			);
		});
		rows.addEventListener('dragend', () => {
			delete window._OBJ_DRAG_;
		});

		// Touch screens have no native drag: hold a row and let go over the other window
		attachTouchDrag(rows, {
			itemSelector: '.row[data-id]',
			getPayload: row =>
				side === 'list' && row.classList.contains('soldout')
					? null
					: { type: 'item', from: 'ExpandedBarter', side, id: Number(row.dataset.id) },
			createGhost: row => (row.querySelector('.slot.main .icon') || row).cloneNode(true)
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
			if (data.type !== 'item' || data.from !== 'ExpandedBarter' || data.side === side) {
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
 * @param {Array} itemList - ZC_NPC_EXPANDED_BARTER_MARKET_ITEMINFO items
 * @param {function(Array<{ITID: number, index: number, count: number}>)} onBuy
 */
ExpandedBarter.open = function open(itemList, onBuy) {
	this.remove();
	_cart = new ExpandedBarterCart(itemList);
	_onBuy = onBuy;
	_selected.list = 0;
	_selected.cart = 0;
	this.append();

	const root = this.getRoot();
	placeWindows(root);
	['list', 'cart'].forEach(applySize);
	refresh();
};

/**
 * Buy (ID_OK): the checks of ::Purchase, then the cart is sent and the shop closes.
 * A failed check closes the shop too.
 */
ExpandedBarter.buy = function buy() {
	if (!_cart) {
		return;
	}
	const message = _cart.checkPurchase(playerItems());
	if (message) {
		printMessage(message);
		this.remove();
		return;
	}
	// MM_NPC_EXPANDED_BARTER_MARKET_PURCHASE, then MM_RELEASE_QUEST closes the windows,
	// so the close packet follows the purchase
	const list = _cart.entries.map(entry => ({ ITID: entry.ITID, index: entry.id, count: entry.value }));
	if (_onBuy && list.length) {
		_onBuy(list);
	}
	this.remove();
};

ExpandedBarter.onRemove = function onRemove() {
	hideButtonTooltip();
	InputBox.remove();
	// The client closes the item description with the shop, and so its try-on
	ItemInfo.remove();
	_cart = null;
	_onBuy = null;
	ExpandedBarter.onClose();
};

/**
 * Sends the close packet (closing the purchase window sends
 * MM_NPC_EXPANDED_BARTER_MARKET_CLOSE)
 */
ExpandedBarter.onClose = function onClose() {};

ExpandedBarter.onKeyDown = function onKeyDown(event) {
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
 * List -> cart (UIExpandedBarterItemPurchaseWnd::DragAndDrop): equipment and
 * cash items go in one at a time, anything else asks a quantity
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
 * Cart -> list (UIExpandedBartermarketWnd::DragAndDrop): one goes back at once,
 * more asks how many
 *
 * @param {number} id
 */
function dropOnList(id) {
	const inCart = _cart.inCart(id);
	if (inCart === 1) {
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
	const bag = playerItems().inventory;
	const check = _cart.checkDrop(id, count, {
		zeny: Session.zeny,
		weight: Session.Entity.weight,
		maxWeight: Session.Entity.max_weight,
		findItem: (ITID, refine) => {
			return bag.find(item => item.ITID === ITID && item.refine >= refine) || null;
		}
	});
	if (!check.ok) {
		printMessage(check.message);
		return;
	}
	_cart.add(_cart.findItem(id), count);
	refresh();
}

/**
 * UIItemDropCntWnd, starting at 1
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
	const items = (Inventory.list || []).map(item => ({
		ITID: item.ITID,
		refine: item.RefiningLevel || 0,
		count: item.count || 1,
		identified: item.IsIdentified !== 0 && item.IsIdentified !== false
	}));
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

/**
 * Rows a window shows: (height - 46) / 64
 *
 * @param {string} side
 * @return {number}
 */
function rowCount(side) {
	return Math.floor((_size[side].height - 46) / ROW_HEIGHT);
}

function place(win, x, y) {
	win.style.left = `${x}px`;
	win.style.top = `${y}px`;
}

/**
 * The client's places, (200, 200) and (586, 200), kept inside a screen too small
 * to hold them (the client's never is): side by side with up to the client's
 * 20px between them, slid left as far as needed, while the two fit across;
 * otherwise the cart goes under the list, or, when the screen is too short for
 * that too, the two go to opposite corners
 */
function placeWindows(root) {
	const onScreen = (x, y, size) => ({
		x: Math.max(0, Math.min(x, Renderer.width - size.width)),
		y: Math.max(0, Math.min(y, Renderer.height - size.height))
	});
	let list, cart;
	const room = Renderer.width - _size.list.width - _size.cart.width;
	const below = Renderer.height - _size.list.height - _size.cart.height;
	if (room >= 0) {
		const cartX = Math.min(586, Renderer.width - _size.cart.width);
		const gap = Math.min(20, room);
		list = onScreen(Math.min(200, cartX - gap - _size.list.width), 200, _size.list);
		cart = onScreen(cartX, 200, _size.cart);
	} else if (below >= 0) {
		list = onScreen(200, Math.min(200, below), _size.list);
		cart = onScreen(list.x, list.y + _size.list.height, _size.cart);
	} else {
		// Fits neither way: opposite corners, so each keeps most of its rows
		list = onScreen(0, 0, _size.list);
		cart = onScreen(Renderer.width, Renderer.height, _size.cart);
	}
	place(root.querySelector('.win.list'), list.x, list.y);
	place(root.querySelector('.win.cart'), cart.x, cart.y);
}

function applySize(side) {
	const win = ExpandedBarter.getRoot().querySelector(`.win.${side}`);
	win.style.width = `${_size[side].width}px`;
	win.style.height = `${_size[side].height}px`;
	win.querySelector('.rows').style.height = `${_size[side].height - 46}px`;
}

/**
 * Redraw both windows (UM_REFRESHITEM)
 */
function refresh() {
	if (!_cart) {
		return;
	}
	const root = ExpandedBarter.getRoot();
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
		if (!cart && !entry.unlimited && entry.value === 0) {
			classes.push('soldout');
		}

		// The list shows the stock (none when unlimited), the cart how many are in it
		const count = cart ? entry.value : entry.unlimited ? -1 : entry.value;
		html += `<div class="${classes.join(' ')}" data-id="${entry.id}" draggable="true">`;
		html += `<div class="selection" style="width:${width - 90}px"></div>`;
		html += `<div class="slot main" style="left:40px;top:0" data-itid="${entry.ITID}" data-refine="${entry.refine}" data-location="${entry.location || 0}" data-sprite="${entry.viewSprite || 0}">`;
		html += `<div class="icon" data-icon="${entry.ITID}" style="left:4px;top:4px"></div>`;
		html += countHTML(count, 18, 19);
		html += '</div>';
		html += nameHTML(entry);
		if (entry.refine > 0) {
			html += `<div class="refine" style="left:50px;top:1px">+${entry.refine}</div>`;
		}

		entry.chunks.forEach((chunk, i) => {
			const x = 72 + i * 42;
			const amount = cart ? chunk.amount * entry.value : chunk.amount;
			html += `<div class="slot cost" style="left:${x}px;top:32px" data-itid="${chunk.ITID}" data-refine="${chunk.refine}">`;
			html += `<div class="icon" data-icon="${chunk.ITID}" style="left:4px;top:0"></div>`;
			html += countHTML(amount, 18, 15);
			html += '</div>';
			if (chunk.refine > 0) {
				html += `<div class="refine" style="left:${x + 12}px;top:32px">+${chunk.refine}</div>`;
			}
		});

		const price = cart ? entry.price * entry.value : entry.price;
		html += `<div class="price" style="left:0;width:${width - 20}px">${price} z</div>`;
		html += '</div>';
	});

	// Empty frames: one for an item and two for its costs
	for (let i = entries.length; i < rowCount(side); i++) {
		html += '<div class="row empty">';
		html += '<div class="slot" style="left:40px;top:0"></div>';
		html += '<div class="slot" style="left:72px;top:32px"></div>';
		html += '<div class="slot" style="left:114px;top:32px"></div>';
		html += '</div>';
	}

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
 * DrawItemAndQuantity's count: none for -1 or 0, outlined at icon + (14, 15),
 * or from the icon's x from 1000 on
 */
function countHTML(count, left, top) {
	if (count === -1 || count === 0) {
		return '';
	}
	return `<div class="count" style="left:${count < 1000 ? left : 4}px;top:${top}px">${count}</div>`;
}

function nameHTML(entry) {
	const lines = itemNameLines(itemName(entry.ITID, entry.refine), 100);
	return (
		`<div class="name${lines.length > 1 ? ' wrapped' : ''}">` +
		lines.map(line => `<div>${escapeHtml(line)}</div>`).join('') +
		'</div>'
	);
}

function itemName(ITID, refine) {
	return DB.getItemName({ ITID, RefiningLevel: refine, IsIdentified: true });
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

function showItemInfo(ITID, refine, extra = {}) {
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
	ItemInfo.setItem({ ITID, RefiningLevel: refine, IsIdentified: true, ...extra });
}

/**
 * "+N name %d ea" per cost (MSI_BARTERITEM_NAME_COUNT), counted for the whole
 * cart in the purchase window
 */
function costLine(chunk, count) {
	const name = DB.getItemName({ ITID: chunk.ITID, IsIdentified: true });
	return (
		(chunk.refine > 0 ? `+${chunk.refine} ` : '') +
		formatMessage(DB.getMessage(MSI.BARTERITEM_NAME_COUNT, '%s %d ea'), [name, count])
	);
}

function showTooltip(text, x, y) {
	const box = showButtonTooltip(text, x, y);
	if (box) {
		box.style.whiteSpace = 'pre';
		showButtonTooltip(text, x, y);
	}
}

function showCostTooltip(side, id, event) {
	const entry = side === 'cart' ? _cart && _cart.findEntry(id) : _cart && _cart.findItem(id);
	if (!entry || !entry.chunks.length) {
		return;
	}
	const text = entry.chunks
		.map(chunk => costLine(chunk, side === 'cart' ? chunk.amount * entry.value : chunk.amount))
		.join('\n');
	const row = event.target.closest('.row');
	showTooltip(text, event.clientX, row.getBoundingClientRect().top + 1);
}

/**
 * The buy button's tooltip: everything the cart costs, at most 30 lines, and the zeny
 */
function showBuyTooltip(button) {
	if (!_cart) {
		return;
	}
	const lines = _cart.chunks.slice(0, 30).map(chunk => costLine(chunk, chunk.amount));
	if (_cart.chunks.length > 30) {
		lines.push('...');
	}
	if (_cart.total > 0) {
		lines.push(formatMessage(DB.getMessage(MSI.TOTAL_NEED_MONEY, '%d'), [_cart.total]));
	}
	if (!lines.length) {
		return;
	}
	const rect = button.getBoundingClientRect();
	showTooltip(lines.join('\n'), rect.left, rect.top - 4 - Math.min(_cart.chunks.length, 30) * 16);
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
 * UIResizer: the cart only grows down, the list also sideways
 */
function startResize(event, side) {
	event.preventDefault();
	event.stopPropagation();
	const start = { x: event.pageX, y: event.pageY, ..._size[side] };
	const move = ev => {
		let height = Math.min(Math.max(start.height + ev.pageY - start.y, MIN_SIZE), MAX_HEIGHT);
		height = Math.floor(height / ROW_HEIGHT) * ROW_HEIGHT;
		let width = start.width;
		if (side === 'list') {
			width = Math.min(Math.max(start.width + ev.pageX - start.x, MIN_SIZE), MAX_WIDTH);
		}
		if (width !== _size[side].width || height !== _size[side].height) {
			_size[side] = { width, height };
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

export default UIManager.addComponent(ExpandedBarter);
