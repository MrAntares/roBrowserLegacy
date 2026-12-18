/**
 * UI/Components/NpcStore/NpcStore.js
 *
 * Chararacter Basic information windows
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import { InventoryItemTransferPriority } from 'UI/Components/Inventory/InventoryItemTransfer.js';
import ItemParamChange from 'UI/Components/ItemParamChange/ItemParamChange.js';
import Renderer from 'Renderer/Renderer.js';
import { itemNameLines, itemNameWidth, vendingNameWidth } from './NpcStoreRows.js';
import { MAX_PURCHASE_COUNT, isOneEach, marketOverweight, merchantDrop, purchaseDrop } from './NpcStoreDeals.js';
import htmlText from './NpcStore.html?raw';
import cssText from './NpcStore.css?raw';

/**
 * Create NPC Store component
 */
const NpcStore = new GUIComponent('NpcStore', cssText);

NpcStore.render = () => htmlText;

/**
 * @let {enum} Store type
 */
NpcStore.Type = {
	BUY: 0,
	SELL: 1,
	VENDING_STORE: 2,
	BUYING_STORE: 3,
	MARKETSHOP: 4,
	BARTER_MARKET: 5,
	BARTER_MARKET_EXTENDED: 6,
	CASH_SHOP: 7
};

/**
 * Freeze the mouse
 */
NpcStore.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * @let {initialPreferences}
 */
const initialPreferences = {
	DEFAULT: {
		inputWindow: { x: 100, y: 100, height: 7, width: 280 },
		outputWindow: { x: 100 + 280 + 10, y: 100 + 7 * 32 - 2 * 32, height: 2, width: 280 },
		AvailableItemsWindow: { x: 100 + 280 + 10, y: 100 + 4 * 32 - 2 * 32, height: 2 },
		PurchaseResult: { x: 100 + 280 + 10, y: 100 + 7 * 32 - 2 * 32, height: 2 }
	}
};

/**
 * @let {Preferences}
 */
const _preferences = Preferences.get('NpcStore', {}, 1.0);

// "Don't ask the quantity" starts checked (M_ISDRAGALL defaults to 1)
if (typeof _preferences.select_all === 'undefined') {
	_preferences.select_all = true;
}

/**
 * @let {Array} item list
 */
const _input = [];

/**
 * @let {Array} output list
 */
const _output = [];

/**
 * @let {Array} the market receipt's items, by row (their own list, not the shop's indexes)
 */
let _receipt = [];

/**
 * @let {number} type (buy/sell)
 */
let _type;

/**
 * @let {boolean} whether the close packet was already sent to the server
 */
let _closePacketSent = false;

/**
 * Make a sub-window element draggable by its handle
 */
function _makeDraggable(element, handle) {
	handle.addEventListener('mousedown', e => {
		if (e.which !== 1) {
			return;
		}

		const offsetX = element.offsetLeft - e.pageX;
		const offsetY = element.offsetTop - e.pageY;

		const onMove = ev => {
			element.style.left = `${ev.pageX + offsetX}px`;
			element.style.top = `${ev.pageY + offsetY}px`;
		};

		const onUp = ev => {
			if (ev.which === 1) {
				window.removeEventListener('mousemove', onMove);
				window.removeEventListener('mouseup', onUp);
			}
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);

		e.stopImmediatePropagation();
	});
}

/**
 * Helper: escape HTML
 */
function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

/**
 * Initialize component
 */
NpcStore.init = function init() {
	const root = NpcStore.getRoot();

	root.querySelector('.btn.cancel').addEventListener('click', () => this.remove());
	root.querySelector('.btn.buy').addEventListener('click', () => this.submit());
	root.querySelector('.btn.sell').addEventListener('click', () => this.submit());

	const selectall = root.querySelector('.selectall');
	if (selectall) {
		selectall.addEventListener('mousedown', function () {
			onToggleSelectAmount.call(this);
		});
	}

	// Resize handlers
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	InputWindow.querySelector('.resize').addEventListener('mousedown', () => onResize(InputWindow));
	OutputWindow.querySelector('.resize').addEventListener('mousedown', () => onResize(OutputWindow));
	AvailableItemsWindow.querySelector('.resize').addEventListener('mousedown', () => onResize(AvailableItemsWindow));
	PurchaseResult.querySelector('.resize').addEventListener('mousedown', () => onResize(PurchaseResult));

	// Items options via event delegation on content areas
	root.querySelectorAll('.content').forEach(content => {
		content.addEventListener('wheel', function (event) {
			onScroll.call(this, event);
		});
		content.addEventListener('contextmenu', e => {
			const icon = e.target.closest('.icon');
			if (icon) {
				e.preventDefault();
				e.stopImmediatePropagation();
				onItemInfo.call(icon, e);
			}
		});
		content.addEventListener('dblclick', e => {
			const item = e.target.closest('.item');
			// the receipt's rows are not the shop's: nothing to move
			if (item && !item.closest('.PurchaseResult')) {
				onItemSelected.call(item);
			}
		});
		content.addEventListener('mousedown', e => {
			const item = e.target.closest('.item');
			if (item) {
				onItemFocus.call(item);
			}
		});
	});

	// Drag start on items
	root.addEventListener('dragstart', e => {
		const item = e.target.closest('.item');
		if (item) {
			onDragStart.call(item, e);
		}
	});
	root.addEventListener('dragend', e => {
		const item = e.target.closest('.item');
		if (item) {
			delete window._OBJ_DRAG_;
		}
	});

	// Drop targets
	[InputWindow, OutputWindow, AvailableItemsWindow].forEach(win => {
		win.addEventListener('drop', function (event) {
			onDrop.call(this, event);
		});
		win.addEventListener('dragover', e => {
			e.preventDefault();
			e.stopImmediatePropagation();
		});
		win.addEventListener('mousedown', () => {
			NpcStore.focus();
		});
	});

	// Draggable sub-windows
	_makeDraggable(InputWindow, InputWindow.querySelector('.titlebar'));
	_makeDraggable(OutputWindow, OutputWindow.querySelector('.titlebar'));
	_makeDraggable(AvailableItemsWindow, AvailableItemsWindow.querySelector('.titlebar'));
	_makeDraggable(PurchaseResult, PurchaseResult.querySelector('.titlebar'));

	// MarketShop close
	root.querySelector('.btn.ok').addEventListener('click', () => {
		NpcStore.closeStore();
	});
};

/**
 * Player should not be able to move when the store is opened
 */
NpcStore.onAppend = function onAppend() {
	_closePacketSent = false;

	Client.loadFile(DB.INTERFACE_PATH + 'checkbox_' + (_preferences.select_all ? 1 : 0) + '.bmp', function (data) {
		const root = NpcStore.getRoot();
		const selectall = root.querySelector('.selectall');
		if (selectall) {
			selectall.style.backgroundImage = `url(${data})`;
		}
	});
};

/**
 * Released movement and save preferences
 */
NpcStore.onRemove = function onRemove() {
	// The stat change popup goes with the shop (CGameMode closes both)
	ItemParamChange.remove();

	// MM_RELEASE_QUEST also closes the item description and clears the NPC's picture
	if (_type === NpcStore.Type.BUY || _type === NpcStore.Type.SELL) {
		ItemInfo.remove();
		document.getElementById('cutin')?.remove();
	}

	const root = NpcStore.getRoot();
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	_input.length = 0;
	_output.length = 0;

	const currentPref = getCurrentPref();

	currentPref.inputWindow.x = parseInt(InputWindow.style.left, 10);
	currentPref.inputWindow.y = parseInt(InputWindow.style.top, 10);
	currentPref.inputWindow.height = (InputWindow.querySelector('.content').offsetHeight / 32) | 0;

	currentPref.outputWindow.x = parseInt(OutputWindow.style.left, 10);
	currentPref.outputWindow.y = parseInt(OutputWindow.style.top, 10);
	currentPref.outputWindow.height = (OutputWindow.querySelector('.content').offsetHeight / 32) | 0;

	currentPref.AvailableItemsWindow.x = parseInt(AvailableItemsWindow.style.left, 10);
	currentPref.AvailableItemsWindow.y = parseInt(AvailableItemsWindow.style.top, 10);
	currentPref.AvailableItemsWindow.height = (AvailableItemsWindow.querySelector('.content').offsetHeight / 32) | 0;

	currentPref.PurchaseResult.x = parseInt(PurchaseResult.style.left, 10);
	currentPref.PurchaseResult.y = parseInt(PurchaseResult.style.top, 10);
	currentPref.PurchaseResult.height = (PurchaseResult.querySelector('.content').offsetHeight / 32) | 0;

	_preferences.save();

	root.querySelectorAll('.content').forEach(c => {
		c.innerHTML = '';
	});
	root.querySelectorAll('.total .result').forEach(r => {
		r.textContent = '0';
	});
	root.querySelectorAll('.totalP .resultP').forEach(r => {
		r.textContent = '0';
	});

	if (!_closePacketSent) {
		NpcStore.StoreClosePacket(_type);
	}
};

/**
 * Key Listener
 */
NpcStore.onKeyDown = function onKeyDown(event) {
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host.style.display !== 'none') {
		this.remove();
	}
};

/**
 * Helper to show/hide elements by selector
 */
function _hideAll(root, selector) {
	root.querySelectorAll(selector).forEach(el => {
		el.style.display = 'none';
	});
}

function _showAll(root, selector) {
	root.querySelectorAll(selector).forEach(el => {
		el.style.display = '';
	});
}

/**
 * Specify the type of the shop
 *
 * @param {number} type (see NpcStore.Type.*)
 */
NpcStore.setType = function setType(type) {
	const root = NpcStore.getRoot();

	switch (type) {
		case NpcStore.Type.BUY:
		case NpcStore.Type.MARKETSHOP:
			_hideAll(
				root,
				'.WinSell, .WinVendingStore, .WinCash, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult'
			);
			_showAll(root, '.WinBuy');
			break;

		case NpcStore.Type.SELL:
			_hideAll(
				root,
				'.WinBuy, .WinVendingStore, .WinCash, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult'
			);
			_showAll(root, '.WinSell');
			break;

		case NpcStore.Type.VENDING_STORE:
			_hideAll(root, '.WinBuy, .WinSell, .WinCash, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult');
			_showAll(root, '.WinVendingStore');
			break;

		case NpcStore.Type.BUYING_STORE:
			_hideAll(root, '.WinBuy, .WinSell, .WinCash, .WinVendingStore, .PurchaseResult');
			_showAll(root, '.WinBuyingStore, .AvailableItemsWindow');
			root.querySelectorAll('.content').forEach(c => {
				c.style.height = '160px';
			});
			root.querySelectorAll('.contentAvailable').forEach(c => {
				c.style.height = '65px';
			});
			break;

		case NpcStore.Type.CASH_SHOP:
			_hideAll(
				root,
				'.WinSell, .WinVendingStore, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult, .total'
			);
			_showAll(root, '.WinBuy');
			break;
	}

	_type = type;

	const currentPref = getCurrentPref();

	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	// Markets open UIParaItemShopWnd, whose rows start 10px further left
	InputWindow.classList.toggle('market', type === NpcStore.Type.MARKETSHOP);

	InputWindow.style.top = `${currentPref.inputWindow.y}px`;
	InputWindow.style.left = `${currentPref.inputWindow.x}px`;
	OutputWindow.style.top = `${currentPref.outputWindow.y}px`;
	OutputWindow.style.left = `${currentPref.outputWindow.x}px`;
	AvailableItemsWindow.style.top = `${currentPref.AvailableItemsWindow.y}px`;
	AvailableItemsWindow.style.left = `${currentPref.AvailableItemsWindow.x}px`;
	PurchaseResult.style.top = `${currentPref.PurchaseResult.y}px`;
	PurchaseResult.style.left = `${currentPref.PurchaseResult.x}px`;

	resize(InputWindow.querySelector('.content'), currentPref.inputWindow.height);
	resize(OutputWindow.querySelector('.content'), currentPref.outputWindow.height);
	resize(AvailableItemsWindow.querySelector('.content'), currentPref.AvailableItemsWindow.height);
	resize(PurchaseResult.querySelector('.content'), currentPref.PurchaseResult.height);

	InputWindow.style.width = `${currentPref.inputWindow.width}px`;
	OutputWindow.style.width = `${currentPref.outputWindow.width}px`;
};

/**
 * Add items to list
 *
 * @param {Array} item list
 */
NpcStore.setList = function setList(items) {
	let i, count;
	let it, item, out;

	const root = NpcStore.getRoot();
	root.querySelectorAll('.content').forEach(c => {
		c.innerHTML = '';
	});
	root.querySelectorAll('.total .result').forEach(r => {
		r.textContent = '0';
	});
	root.querySelectorAll('.totalP .resultP').forEach(r => {
		r.textContent = '0';
	});

	_input.length = 0;
	_output.length = 0;
	const content = root.querySelector('.InputWindow .content');
	const availableContent = root.querySelector('.AvailableItemsWindow .content');
	switch (_type) {
		case NpcStore.Type.BUY:
		case NpcStore.Type.VENDING_STORE:
		case NpcStore.Type.MARKETSHOP:
		case NpcStore.Type.CASH_SHOP:
			for (i = 0, count = items.length; i < count; ++i) {
				if (!('index' in items[i])) {
					items[i].index = i;
				}
				// a sold-out market item keeps its 0
				if (!items[i].soldOut) {
					items[i].count = items[i].count || Infinity;
				}
				items[i].IsIdentified = true;
				out = Object.assign({}, items[i]);
				out.count = 0;
				out.soldOut = false;

				addItem(content, items[i]);

				_input[items[i].index] = items[i];
				_output[items[i].index] = out;
			}
			break;
		case NpcStore.Type.BUYING_STORE:
			for (i = 0, count = items.length; i < count; ++i) {
				if (!('index' in items[i])) {
					items[i].index = i;
				}
				items[i].count = items[i].count || Infinity;
				items[i].IsIdentified = true;
				out = Object.assign({}, items[i]);
				out.count = 0;

				addItem(content, items[i]);
				it = Inventory.getItemById(items[i].ITID);

				if (it) {
					item = Object.assign({}, it);
					item.ITID = it.ITID;
					item.price = items[i].price;
					item.count = 'count' in item ? item.count : 1;
					item.maxCount = isFinite(items[i].count) ? items[i].count : 0;

					out = Object.assign({}, item);
					out.count = 0;

					addItem(availableContent, item);

					_input[item.index] = item;
					_output[item.index] = out;
				}
			}
			break;

		case NpcStore.Type.SELL: {
			const InventoryVersion = UIManager.getComponent('Inventory').name;
			for (i = 0, count = items.length; i < count; ++i) {
				it = Inventory.getItemByIndex(items[i].index);

				const condition =
					InventoryVersion !== 'InventoryV0' ? it && (!Inventory.npcsalelock || it.PlaceETCTab < 1) : it;

				if (condition) {
					item = Object.assign({}, it);
					item.price = items[i].price;
					item.overchargeprice = items[i].overchargeprice;
					item.count = 'count' in item ? item.count : 1;

					out = Object.assign({}, item);
					out.count = 0;

					addItem(content, item);

					_input[item.index] = item;
					_output[item.index] = out;
				}
			}
			break;
		}
	}
};

NpcStore.setPriceLimit = function setPriceLimit(price) {
	const prettyPrice = prettyZeny(price);
	const text = DB.getMessage(1735);
	const result = text.replace('%s', prettyPrice);
	const root = NpcStore.getRoot();
	const priceLimit = root.querySelector('.priceLimit');
	if (priceLimit) {
		priceLimit.textContent = result;
	}
};

/**
 * Submit data to send items
 */
NpcStore.submit = function submit() {
	const output = [];
	const count = _output.length;

	for (let i = 0; i < count; ++i) {
		if (_output[i] && _output[i].count) {
			output.push(_output[i]);
		}
	}

	// NPC buy and sell: send a cart that isn't empty, then close at once (MM_REQ_PURCHASE,
	// MM_REQ_SELL); a sale goes only while the inventory still holds every count
	if (_type === NpcStore.Type.BUY || _type === NpcStore.Type.SELL) {
		const holdsItems =
			_type !== NpcStore.Type.SELL ||
			output.every(item => {
				const owned = Inventory.getItemByIndex(item.index);
				// equipment comes without a count: one, as the sell list shows it
				return owned && (owned.count ?? 1) >= item.count;
			});
		if (output.length && holdsItems) {
			NpcStore.onSubmit(output);
			// Before 2013-12-23 the list itself ends the deal
			if (PACKETVER.value < 20131223) {
				_closePacketSent = true;
			}
		}
		NpcStore.remove();
		return;
	}

	// onSubmit returns false to keep the windows and the cart (a check failed)
	if (NpcStore.onSubmit(output) === false) {
		return;
	}

	const root = NpcStore.getRoot();
	const outputContent = root.querySelector('.OutputWindow .content');
	if (outputContent) {
		outputContent.innerHTML = '';
	}
	const resultP = root.querySelector('.totalP .resultP');
	if (resultP) {
		resultP.textContent = '0';
	}

	for (let i = 0; i < count; ++i) {
		if (_output[i] && _output[i].count) {
			_output[i].count = 0;
		}
	}
};

/**
 * Calculate the cost of all items in the output box
 *
 * @return {number}
 */
NpcStore.calculateCost = function calculateCost() {
	let i, total;

	total = 0;
	const count = _output.length;

	for (i = 0; i < count; ++i) {
		if (_output[i]) {
			total += (_output[i].discountprice || _output[i].overchargeprice || _output[i].price) * _output[i].count;
		}
	}

	const root = NpcStore.getRoot();
	root.querySelectorAll('.total .result').forEach(r => {
		r.textContent = prettyZeny(total);
	});
	root.querySelectorAll('.totalP .resultP').forEach(r => {
		r.textContent = prettyZeny(total);
	});

	return total;
};

/**
 * Calculate the total weight of all items in the output box
 *
 * @return {number}
 */
NpcStore.calculateWeight = function calculateWeight() {
	let totalWeight = 0;

	_output.forEach(item => {
		if (item && item.count > 0 && item.total_weight) {
			totalWeight += item.total_weight;
		}
	});

	return totalWeight;
};

/**
 * Prettify zeny : 1000000 -> 1,000,000
 *
 * @param {number} zeny
 * @param {boolean} use color
 * @return {string}
 */
function prettyZeny(val, useStyle) {
	const list = val.toString().split('');
	let i;
	const count = list.length;
	let str = '';

	for (i = 0; i < count; i++) {
		str = list[count - i - 1] + (i && i % 3 === 0 ? ',' : '') + str;
	}

	if (useStyle) {
		const style = [
			'color:#000000; text-shadow:1px 0px #00ffff;',
			'color:#0000ff; text-shadow:1px 0px #ce00ce;',
			'color:#0000ff; text-shadow:1px 0px #00ffff;',
			'color:#ff0000; text-shadow:1px 0px #ffff00;',
			'color:#ff18ff;',
			'color:#0000ff;',
			'color:#000000; text-shadow:1px 0px #00ff00;',
			'color:#ff0000;',
			'color:#000000; text-shadow:1px 0px #cece63;',
			'color:#ff0000; text-shadow:1px 0px #ff007b;'
		];
		str = `<span style="${style[count - 1]}">${str}</span>`;
	}

	return str;
}

/**
 * The item's name, wrapped to two lines as DrawWrappedItemName does
 *
 * @param {Item} item
 * @param {number} width
 * @return {string} html
 */
function nameHTML(item, width) {
	const lines = itemNameLines(DB.getItemName(item), width);
	return (
		`<div class="name${lines.length > 1 ? ' wrapped' : ''}">` +
		lines.map(line => `<div>${_escapeHTML(line)}</div>`).join('') +
		`</div>`
	);
}

/**
 * Counts of 1000 or more start at the icon's x, not 14px in (DrawItemAndQuantity)
 *
 * @param {number} count
 * @return {string} class to add
 */
function wideCount(count) {
	return count >= 1000 ? ' wide' : '';
}

/**
 * The sell cart and a vendor's cart write " 45 Zeny" as one right-aligned text, every other
 * list puts a "Z" at width - 18 (UIItemSellWnd / UIMerchantItemPurchaseWnd ::Paint)
 *
 * @param {Element} content element
 * @return {boolean}
 */
function zenyUnit(content) {
	return (_type === NpcStore.Type.SELL || _type === NpcStore.Type.VENDING_STORE) && !content.closest('.InputWindow');
}

/**
 * Name width of a priced row, as each client window passes it
 *
 * @param {Element} content element
 * @param {Item} item info
 * @return {number}
 */
function priceRowNameWidth(content, item) {
	const vending = _type === NpcStore.Type.VENDING_STORE || _type === NpcStore.Type.BUYING_STORE;
	const discounted =
		('discountprice' in item && item.price !== item.discountprice) ||
		('overchargeprice' in item && item.price !== item.overchargeprice);

	// UIItemPurchaseWnd (110) / UIItemSellWnd (100) / UIMerchantItemPurchaseWnd (90): the cart
	if (!content.closest('.InputWindow')) {
		return vending ? 90 : itemNameWidth(_type === NpcStore.Type.SELL ? 100 : 110, item.price, discounted);
	}

	// UIMerchantItemShopWnd (a vendor's or a buying store's items)
	if (vending) {
		return vendingNameWidth(content.closest('.InputWindow').offsetWidth || 280, prettyZeny(item.price));
	}

	// UIParaItemShopWnd (a market's items)
	if (_type === NpcStore.Type.MARKETSHOP) {
		return 120;
	}

	// UIItemShopWnd / UIItemSellWnd
	return itemNameWidth(100, item.price, discounted);
}

/**
 * Add item to the list
 *
 * @param {Element} content element
 * @param {Item} item info
 */
function addItem(content, item) {
	const it = DB.getItemInfo(item.ITID);
	const element = content.querySelector(`.item[data-index="${item.index}"]`);
	let price;
	let amountText;

	if (item.count === 0 && !item.soldOut) {
		if (element) {
			element.remove();
		}
		return;
	}

	if (element) {
		amountText =
			_type === NpcStore.Type.BUYING_STORE && !content.classList.contains('contentAvailable') ? ' ea.' : '';
		const amountEl = element.querySelector('.amount');
		if (amountEl) {
			amountEl.textContent = isFinite(item.count) ? item.count + amountText : '';
		}
		return;
	}

	if (!content.classList.contains('contentAvailable')) {
		price = prettyZeny(item.price, _type === NpcStore.Type.VENDING_STORE || _type === NpcStore.Type.BUYING_STORE);

		if ('discountprice' in item && item.price !== item.discountprice) {
			price += ' -> ' + prettyZeny(item.discountprice);
		} else if ('overchargeprice' in item && item.price !== item.overchargeprice) {
			price += ' -> ' + prettyZeny(item.overchargeprice);
		}

		const buyingClass = _type === NpcStore.Type.BUYING_STORE ? ' amountBuying' : '';
		amountText = _type === NpcStore.Type.BUYING_STORE ? ' ea.' : '';
		const html =
			// A buying store's wanted list is only to look at: nothing drags from it
			`<div class="item" draggable="${!(_type === NpcStore.Type.BUYING_STORE && content.closest('.InputWindow'))}" data-index="${item.index}">` +
			`<div class="icon"></div>` +
			`<div class="amount${buyingClass}${wideCount(item.count)}">` +
			(item.soldOut ? '' : isFinite(item.count) ? item.count : _type === NpcStore.Type.BUYING_STORE ? 0 : '') +
			amountText +
			`</div>` +
			nameHTML(item, priceRowNameWidth(content, item)) +
			(zenyUnit(content)
				? `<div class="price zeny">${price} Zeny</div>`
				: `<div class="price">${price}</div><div class="unity">Z</div>`) +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);
	} else {
		const html =
			`<div class="item itemAvailable" draggable="true" data-index="${item.index}">` +
			`<div class="icon"></div>` +
			`<div class="amount${wideCount(item.count)}">${isFinite(item.count) ? item.count : ''}</div>` +
			`<div class="nameOverlay">${_escapeHTML(DB.getItemName(item))}</div>` +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);
	}

	Client.loadFile(
		DB.INTERFACE_PATH +
			'item/' +
			(item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName) +
			'.bmp',
		function (data) {
			const icons = content.querySelectorAll(`.item[data-index="${item.index}"] .icon`);
			const apply = url => {
				icons.forEach(icon => {
					icon.style.backgroundImage = `url(${url})`;
				});
			};
			if (item.soldOut) {
				greyIcon(data, apply);
			} else {
				apply(data);
			}
		}
	);
}

/**
 * Resize the content
 *
 * @param {Element} content
 * @param {number} height
 */
function resize(content, height) {
	height = Math.min(Math.max(height, 2), 9);
	content.style.height = `${height * 32}px`;
}

/**
 * Resizing window
 *
 * @param {Element} ui element
 */
function onResize(ui) {
	const top = ui.offsetTop;
	const content = ui.querySelector('.content');
	let lastHeight = 0;

	function resizing() {
		const extraY = 31 + 19 - 30;
		let h = Math.floor((Mouse.screen.y - top - extraY) / 32);

		h = Math.min(Math.max(h, 2), 9);
		if (h === lastHeight) {
			return;
		}

		resize(content, h);
		lastHeight = h;
	}

	const interval = setInterval(resizing, 30);

	function onMouseUp(event) {
		if (event.which === 1) {
			clearInterval(interval);
			window.removeEventListener('mouseup', onMouseUp);
		}
	}

	window.addEventListener('mouseup', onMouseUp);
}

/**
 * UIParaItemPurchaseWnd UM_DROP: how many of a market item go to the cart.
 * Equipment goes one at a time (MSI_EQUIPITEM_OLNY_ONE once it is in the cart), the cart holds at most
 * 30000 of an item (MSI_LIMIT_BUY_ITEM2), and a request over the stock left takes what is left
 * (MSI_PARA_WRONG_PURCHASE_COUNT_MSG; a sold-out item gets the message and nothing)
 *
 * @param {object} inputItem shop item (count: the stock, Infinity if unlimited)
 * @param {object} outputItem the same item in the cart
 * @param {number} count requested
 * @return {number} count to add, 0 for none
 */
function marketPurchaseCount(inputItem, outputItem, count) {
	// UIParaItemPurchaseWnd UM_DROP's equipment types: the ones isOneEach lists
	if (isOneEach(inputItem.type)) {
		if (outputItem.count > 0) {
			ChatBox.addText(DB.getMessage(119), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			return 0;
		}
		count = 1;
	}

	if (outputItem.count + count > MAX_PURCHASE_COUNT) {
		count = MAX_PURCHASE_COUNT - outputItem.count;
		ChatBox.addText(
			DB.getMessage(1704).replace('%d', MAX_PURCHASE_COUNT),
			ChatBox.TYPE.ERROR,
			ChatBox.FILTER.PUBLIC_LOG
		);
	}

	const available = inputItem.count - outputItem.count;
	if (available < count) {
		ChatBox.addText(DB.getMessage(2531), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		count = available;
	}

	return count;
}

/**
 * The market items in the cart, with the packet's weight per item
 *
 * @return {Array<{weight: number, count: number}>}
 */
function marketCart() {
	const cart = [];
	for (let i = 0; i < _output.length; ++i) {
		if (_output[i] && _output[i].count > 0 && _input[i]) {
			cart.push({ weight: _input[i].weight, count: _output[i].count });
		}
	}
	return cart;
}

/**
 * CBitmapRes::CreateAuxiliary(BITMAP_AUXILIARY_GRAYSCALE): a sold-out item's icon, each pixel the mean of
 * its channels and no darker than 120
 *
 * @param {string} url
 * @param {function(string)} callback
 */
function greyIcon(url, callback) {
	const img = new Image();
	img.onload = () => {
		const canvas = document.createElement('canvas');
		canvas.width = img.width;
		canvas.height = img.height;
		const ctx = canvas.getContext('2d');
		ctx.drawImage(img, 0, 0);
		const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
		const data = image.data;
		for (let i = 0; i < data.length; i += 4) {
			if (data[i + 3] === 0) {
				continue;
			}
			const value = Math.max(((data[i] + data[i + 1] + data[i + 2]) / 3) | 0, 120);
			data[i] = data[i + 1] = data[i + 2] = value;
		}
		ctx.putImageData(image, 0, 0);
		callback(canvas.toDataURL());
	};
	img.onerror = () => callback(url);
	img.src = url;
}

/**
 * Transfer item from input to output (or the inverse)
 */
const transferItem = (function () {
	const tmpItem = {
		ITID: 0,
		count: 0,
		price: 0,
		index: 0
	};

	const updateTmpItem = (inputItem, outputItem) => {
		tmpItem.ITID = inputItem.ITID;
		tmpItem.count = inputItem.count - outputItem.count;
		tmpItem.price = inputItem.price;
		tmpItem.index = inputItem.index;
	};

	return function (fromContent, toContent, isAdding, index, count) {
		const inputItem = _input[index];
		const outputItem = _output[index];

		if (isAdding && _type === NpcStore.Type.BUY) {
			const deal = purchaseDrop({
				type: inputItem.type,
				requested: count,
				inCart: outputItem.count,
				price: inputItem.discountprice || inputItem.price,
				cartTotal: NpcStore.calculateCost(),
				budget: Session.zeny
			});
			deal.messages.forEach(message => {
				const text = DB.getMessage(message.id);
				ChatBox.addText(
					'value' in message ? text.replace('%d', message.value) : text,
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
			});
			if (!deal.count) {
				return;
			}
			count = deal.count;
		}

		if (isAdding && (_type === NpcStore.Type.VENDING_STORE || _type === NpcStore.Type.BUYING_STORE)) {
			const buyingStore = _type === NpcStore.Type.BUYING_STORE;
			const deal = merchantDrop({
				buyingStore,
				requested: count,
				inCart: outputItem.count,
				limit: buyingStore ? inputItem.maxCount : inputItem.count,
				price: inputItem.price,
				pending: NpcStore.calculateCost(),
				zeny: Session.zeny
			});
			deal.messages.forEach(message => {
				const text = DB.getMessage(message.id);
				ChatBox.addText(
					'value' in message ? text.replace('%d', message.value) : text,
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
			});
			if (!deal.count) {
				return;
			}
			count = deal.count;
		}

		if (isAdding) {
			if (_type === NpcStore.Type.MARKETSHOP) {
				count = marketPurchaseCount(inputItem, outputItem, count);
				if (count <= 0) {
					return;
				}
			}

			if (
				_type === NpcStore.Type.MARKETSHOP &&
				NpcStore.calculateCost() + (inputItem.discountprice || inputItem.price) * count > Session.zeny
			) {
				ChatBox.addText(DB.getMessage(55), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
				return;
			}

			// UIParaItemPurchaseWnd UM_DROP: MSI_PARA_PURCHASE_ITEM_WEIGHT when the cart would overload the player
			if (
				_type === NpcStore.Type.MARKETSHOP &&
				Session.Entity &&
				marketOverweight({
					weight: Session.Entity.weight,
					maxWeight: Session.Entity.max_weight,
					itemWeight: inputItem.weight,
					count,
					cart: marketCart()
				})
			) {
				ChatBox.addText(DB.getMessage(2536), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
				return;
			}

			outputItem.count = Math.min(outputItem.count + count, inputItem.count);

			// A vendor's list keeps showing its stock: the cart only copies from it (UIMerchantItemShopWnd)
			if (_type !== NpcStore.Type.VENDING_STORE) {
				updateTmpItem(inputItem, outputItem);
				addItem(fromContent, tmpItem);
			}
			addItem(toContent, outputItem);
		} else {
			count = Math.min(count, outputItem.count);
			if (!count) {
				return;
			}

			outputItem.count -= count;

			addItem(fromContent, outputItem);
			if (_type !== NpcStore.Type.VENDING_STORE) {
				updateTmpItem(inputItem, outputItem);
				addItem(toContent, tmpItem);
			}
		}

		NpcStore.calculateCost();
		NpcStore.calculateWeight();
	};
})();

/**
 * Request move item from box to another
 */
function requestMoveItem(index, fromContent, toContent, isAdding, transferAll = false) {
	let count;
	const item = isAdding ? _input[index] : _output[index];
	const isStackable = !isOneEach(item.type);

	// A sold-out market item: the stock check answers it (MSI_PARA_WRONG_PURCHASE_COUNT_MSG)
	if (isAdding && item.soldOut) {
		transferItem(fromContent, toContent, isAdding, index, 1);
		return false;
	}

	if (isAdding) {
		// The buy list and a vendor's list drag one: the quantity window starts at 1
		count =
			_type === NpcStore.Type.BUY || _type === NpcStore.Type.VENDING_STORE
				? 1
				: isFinite(_input[index].count)
					? _input[index].count
					: 1;
	} else {
		count = _output[index].count;
	}

	// A second copy of an equipment is refused: MSI_EQUIPITEM_OLNY_ONE (for the NPC buy list, in transferItem)
	if (_type === NpcStore.Type.VENDING_STORE && !isStackable && isAdding && _output[index].count) {
		ChatBox.addText(DB.getMessage(119), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return false;
	}

	// A vendor's item always asks a quantity, even the last one of a stack
	const single = item.count === 1 && !(_type === NpcStore.Type.VENDING_STORE && isAdding);
	if (transferAll || single || (_type === NpcStore.Type.SELL && _preferences.select_all) || !isStackable) {
		transferItem(fromContent, toContent, isAdding, index, isFinite(item.count) ? item.count : 1);
		return false;
	}

	InputBox.append();
	InputBox.setType('number', false, count);
	InputBox.onSubmitRequest = function (_count) {
		InputBox.remove();
		if (_count > 0) {
			// UIItemDropCntWnd caps a purchase at 30000 before the cart sees it
			if (_type === NpcStore.Type.BUY && isAdding && _count > MAX_PURCHASE_COUNT) {
				_count = MAX_PURCHASE_COUNT;
				ChatBox.addText(
					DB.getMessage(1704).replace('%d', MAX_PURCHASE_COUNT),
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
			}
			transferItem(fromContent, toContent, isAdding, index, _count);
		}
	};
}

function transferSellItemStack(index) {
	if (_type !== NpcStore.Type.SELL || !_input[index]) {
		return false;
	}

	const root = NpcStore.getRoot();
	requestMoveItem(
		index,
		root.querySelector('.InputWindow .content'),
		root.querySelector('.OutputWindow .content'),
		true,
		true
	);
	return true;
}

NpcStore.inventoryTransferPriority = InventoryItemTransferPriority.NPC_STORE;
NpcStore.receiveInventoryItemStack = function receiveInventoryItemStack(item) {
	return item ? transferSellItemStack(item.index) : false;
};

/**
 * Drop an input in the InputWindow or OutputWindow
 */
function onDrop(event) {
	let data;

	event.preventDefault();
	event.stopImmediatePropagation();

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (_e) {
		return false;
	}

	const target = windowKey(this);
	if (
		data.type !== 'item' ||
		data.from !== 'NpcStore' ||
		!WINDOW_KEYS.includes(data.container) ||
		data.container === target
	) {
		return false;
	}

	// Items to sell go back to the player's own list, never onto the buyer's wanted list
	if (_type === NpcStore.Type.BUYING_STORE && this.classList.contains('InputWindow')) {
		return false;
	}

	const root = NpcStore.getRoot();
	const from = root.querySelector('.' + data.container + ' .content');
	const to = this.querySelector('.content');
	if (!from || !to) {
		return false;
	}

	requestMoveItem(data.index, from, to, target === 'OutputWindow');

	return false;
}

/**
 * Get informations about an item
 */
function onItemInfo(event) {
	const index = parseInt(this.parentNode.getAttribute('data-index'), 10);
	const item = this.closest('.PurchaseResult') ? _receipt[index] : _input[index];

	event.stopImmediatePropagation();

	if (!item) {
		return false;
	}

	const inputWindow = NpcStore.getRoot().querySelector('.InputWindow');
	if (_type === NpcStore.Type.SELL && event.altKey && event.which === 3 && inputWindow.contains(this)) {
		transferSellItemStack(index);
		return false;
	}

	if (ItemInfo.uid === item.ITID) {
		ItemInfo.remove();
		return false;
	}

	ItemInfo.append();
	ItemInfo.uid = item.ITID;
	ItemInfo.setItem(item);
	return false;
}

/**
 * Select an item, put it on the other box
 */
function onItemSelected() {
	let from, to;

	if (
		(_type === NpcStore.Type.BUY ||
			_type === NpcStore.Type.CASH_SHOP ||
			_type === NpcStore.Type.VENDING_STORE ||
			_type === NpcStore.Type.BUYING_STORE) &&
		!Session.isTouchDevice
	) {
		return;
	}

	// Selling: double-click moves the whole stack, and only with "Don't ask the quantity" on
	if (_type === NpcStore.Type.SELL && !_preferences.select_all && !Session.isTouchDevice) {
		return;
	}

	const root = NpcStore.getRoot();
	const input = root.querySelector('.InputWindow');

	if (input.contains(this)) {
		from = input;
		to = root.querySelector('.OutputWindow');
	} else {
		from = root.querySelector('.OutputWindow');
		to = input;
	}

	requestMoveItem(
		parseInt(this.getAttribute('data-index'), 10),
		from.querySelector('.content'),
		to.querySelector('.content'),
		from === input,
		_type === NpcStore.Type.SELL && _preferences.select_all
	);
}

/**
 * Focus an item
 */
function onItemFocus() {
	const root = NpcStore.getRoot();
	root.querySelectorAll('.item.selected').forEach(el => el.classList.remove('selected'));
	this.classList.add('selected');

	// UM_PARAM: an item of an NPC's buy list goes to the stat change popup
	if (_type === NpcStore.Type.BUY && root.querySelector('.InputWindow').contains(this)) {
		const item = _input[parseInt(this.getAttribute('data-index'), 10)];
		if (item) {
			ItemParamChange.setItem(item.ITID);
		}
	}
}

/**
 * Update scroll by block (32px)
 */
function onScroll(event) {
	let delta;

	if (event.deltaY) {
		delta = event.deltaY > 0 ? -1 : 1;
	} else if (event.wheelDelta) {
		delta = event.wheelDelta / 120;
	} else if (event.detail) {
		delta = -event.detail;
	}

	this.scrollTop = Math.floor(this.scrollTop / 32) * 32 - delta * 32;
	event.preventDefault();
}

/**
 * The windows an item moves between, named by a class each always carries
 * (the market style class is added next to InputWindow, so className is not a key)
 */
const WINDOW_KEYS = ['InputWindow', 'OutputWindow', 'AvailableItemsWindow'];

function windowKey(element) {
	const win = element.closest('.InputWindow, .OutputWindow, .AvailableItemsWindow');
	return win ? WINDOW_KEYS.find(key => win.classList.contains(key)) : undefined;
}

/**
 * Start dragging an item
 */
function onDragStart(event) {
	const container = windowKey(this);

	const img = new Image();
	const bgImage = this.firstChild.style.backgroundImage;
	const match = bgImage.match(/url\(["']?([^"')]+)["']?\)/);
	if (match) {
		img.decoding = 'async';
		img.src = match[1];
		event.dataTransfer.setDragImage(img, 12, 12);
	}

	event.dataTransfer.setData(
		'Text',
		JSON.stringify(
			(window._OBJ_DRAG_ = {
				type: 'item',
				from: 'NpcStore',
				container: container,
				index: this.getAttribute('data-index')
			})
		)
	);
}

/**
 * Option to automatically buy/sell all items instead of specify the amount
 */
function onToggleSelectAmount() {
	_preferences.select_all = !_preferences.select_all;

	Client.loadFile(
		DB.INTERFACE_PATH + 'checkbox_' + (_preferences.select_all ? 1 : 0) + '.bmp',
		function (data) {
			this.style.backgroundImage = `url(${data})`;
		}.bind(this)
	);
}

/**
 * Handles the packet to send to the server when closing stores
 */
NpcStore.closeStore = function () {
	NpcStore.remove();
	const root = NpcStore.getRoot();
	root.querySelectorAll('.total').forEach(el => {
		el.style.display = '';
	});
};

/**
 * Handles packet to close store based on the store type
 */
NpcStore.StoreClosePacket = function (type) {
	const root = NpcStore.getRoot();
	const inputWindow = root.querySelector('.InputWindow');
	const outputWindow = root.querySelector('.OutputWindow');

	InputBox.remove();

	let pkt;

	if (PACKETVER.value < 20131223) {
		if (type === NpcStore.Type.SELL) {
			pkt = new PACKET.CZ.PC_SELL_ITEMLIST();
		} else {
			pkt = new PACKET.CZ.PC_PURCHASE_ITEMLIST();
		}
	} else {
		switch (type) {
			case NpcStore.Type.MARKETSHOP:
				pkt = new PACKET.CZ.NPC_MARKET_CLOSE();
				inputWindow.style.display = '';
				outputWindow.style.display = '';
				break;
			case NpcStore.Type.BARTER_MARKET:
				pkt = new PACKET.CZ.NPC_BARTER_MARKET_CLOSE();
				break;
			case NpcStore.Type.BARTER_MARKET_EXTENDED:
				pkt = new PACKET.CZ.NPC_EXPANDED_BARTER_MARKET_CLOSE();
				break;
			default:
				pkt = new PACKET.CZ.NPC_TRADE_QUIT();
				break;
			case NpcStore.Type.VENDING_STORE:
			case NpcStore.Type.BUYING_STORE:
				_closePacketSent = true;
				return;
		}
	}
	_closePacketSent = true;
	Network.sendPacket(pkt);
};

/**
 * Returns Npc Store Type
 */
NpcStore.getCurrentType = function () {
	return _type;
};

/**
 * Returns the current preference for NPCStore Type
 */
function getCurrentPref() {
	if (!_preferences[_type]) {
		_preferences[_type] = JSON.parse(JSON.stringify(initialPreferences[_type] || initialPreferences.DEFAULT));
	}
	return _preferences[_type];
}

/**
 * Update Marketshop Result UI
 */
NpcStore.onMarketShopResultUI = function (itemList) {
	const root = NpcStore.getRoot();
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const resultUI = root.querySelector('.PurchaseResult');
	const resultUIContent = resultUI.querySelector('.content');

	InputWindow.style.display = 'none';
	OutputWindow.style.display = 'none';
	resultUI.style.display = 'block';
	resultUIContent.innerHTML = '';
	_receipt = [];

	if (!itemList || itemList.length === 0) {
		return;
	}

	// CGameMode::ReceiveParaResultList: the bought items, their count and price, from the packet
	let total = 0;
	itemList.forEach((entry, i) => {
		const item = { ITID: entry.ITID, IsIdentified: true };
		_receipt[i] = item;
		total += entry.price * entry.qty;
		resultUIContent.insertAdjacentHTML(
			'beforeend',
			`<div class="item" data-index="${i}">` +
				`<div class="icon"></div>` +
				`<div class="amount">${entry.qty}</div>` +
				`<div class="name">${_escapeHTML(DB.getItemName(item))}</div>` +
				`<div class="price">${prettyZeny(entry.price)}</div>` +
				`<div class="unity">Z</div>` +
				`</div>`
		);
		const it = DB.getItemInfo(entry.ITID);
		Client.loadFile(DB.INTERFACE_PATH + 'item/' + it.identifiedResourceName + '.bmp', data => {
			const icon = resultUIContent.querySelector(`.item[data-index="${i}"] .icon`);
			if (icon) {
				icon.style.backgroundImage = `url(${data})`;
			}
		});
	});

	// UIParaResultWnd UM_REFRESHITEM: "Total : %s Zeny"
	resultUI.querySelectorAll('.total .result').forEach(r => {
		r.textContent = prettyZeny(total);
	});

	// UM_SETTITLE: one row per item past two, centred on the screen
	resize(resultUIContent, Math.max(itemList.length, 2));
	resultUI.style.left = `${Math.floor((Renderer.width - resultUI.offsetWidth) / 2)}px`;
	resultUI.style.top = `${Math.floor((Renderer.height - resultUI.offsetHeight) / 2)}px`;
};

/**
 * Exports
 */
NpcStore.onSubmit = function onSubmit(/* itemList */) {};

NpcStore.setClosePacketSent = function (bool) {
	_closePacketSent = bool;
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(NpcStore);
