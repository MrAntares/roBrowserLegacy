/**
 * UI/Components/NpcStore/NpcStore.js
 *
 * NPC Store / Vending / Buying / Market / Barter / Cash Shop windows
 * Mobile-optimized with one-tap Buy/Sell, inline cart steppers, and touch isolation.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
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
import htmlText from './NpcStore.html?raw';
import cssText from './NpcStore.css?raw';

const NpcStore = new GUIComponent('NpcStore', cssText);

NpcStore.render = () => htmlText;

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

NpcStore.mouseMode = GUIComponent.MouseMode.FREEZE;

const ROW_HEIGHT = 44;

const initialPreferences = {
	[NpcStore.Type.BARTER_MARKET_EXTENDED]: {
		inputWindow: { x: 80, y: 90, height: 6, width: 390 },
		outputWindow: { x: 80 + 390 + 12, y: 90, height: 6, width: 390 },
		AvailableItemsWindow: { x: 80 + 344 + 12, y: 90, height: 2 },
		PurchaseResult: { x: 80 + 344 + 12, y: 90, height: 4 }
	},
	DEFAULT: {
		inputWindow: { x: 90, y: 90, height: 6, width: 344 },
		outputWindow: { x: 90 + 344 + 12, y: 90, height: 4, width: 344 },
		AvailableItemsWindow: { x: 90 + 344 + 12, y: 90, height: 2 },
		PurchaseResult: { x: 90 + 344 + 12, y: 90, height: 4 }
	}
};

const _preferences = Preferences.get('NpcStore', {}, 2.0);

const _input = [];
const _output = [];

let _type;
let _closePacketSent = false;
let _isMobile = false;
let _justDragged = false;

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

function isStackableItem(item) {
	if (!item) {
		return false;
	}
	return (
		item.type !== ItemType.WEAPON &&
		item.type !== ItemType.ARMOR &&
		item.type !== ItemType.EQUIP &&
		item.type !== ItemType.SHADOWGEAR &&
		item.type !== ItemType.PETEGG &&
		item.type !== ItemType.PETARMOR &&
		item.type !== ItemType.PETEQUIP
	);
}

function bringPopupAboveStore(component) {
	if (component && component._host) {
		component._host.style.zIndex = '1030';
	}
}

function getSourceContent(root) {
	if (_type === NpcStore.Type.BUYING_STORE) {
		return root.querySelector('.AvailableItemsWindow .content');
	}
	return root.querySelector('.InputWindow .content');
}

function _makeDraggable(element, handle) {
	if (!element || !handle || handle.__nsDragBound) {
		return;
	}
	handle.__nsDragBound = true;
	handle.style.touchAction = 'none';
	handle.style.cursor = 'grab';

	let activeId = null;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;
	let dragging = false;

	const onMove = ev => {
		if (activeId === null || ev.pointerId !== activeId) return;
		const dx = ev.clientX - startX;
		const dy = ev.clientY - startY;
		if (!dragging && Math.hypot(dx, dy) < 4) return;
		dragging = true;
		if (ev.cancelable) ev.preventDefault();
		ev.stopPropagation();

		const viewW = window.innerWidth || Renderer.width;
		const viewH = window.innerHeight || Renderer.height;
		const w = element.offsetWidth || 260;
		const h = element.offsetHeight || 160;
		const maxLeft = Math.max(4, viewW - w - 4);
		const maxTop = Math.max(4, viewH - Math.min(h, 44));
		const nextLeft = Math.min(Math.max(4, origLeft + dx), maxLeft);
		const nextTop = Math.min(Math.max(4, origTop + dy), maxTop);

		element.style.right = 'auto';
		element.style.bottom = 'auto';
		element.style.transform = 'none';
		element.style.left = `${Math.round(nextLeft)}px`;
		element.style.top = `${Math.round(nextTop)}px`;
	};

	const onUp = ev => {
		if (activeId === null) return;
		if (ev && ev.pointerId !== undefined && ev.pointerId !== activeId) return;
		const pid = activeId;
		activeId = null;
		dragging = false;
		handle.style.cursor = 'grab';
		window.removeEventListener('pointermove', onMove, true);
		window.removeEventListener('pointerup', onUp, true);
		window.removeEventListener('pointercancel', onUp, true);
		window.removeEventListener('blur', onUp);
		try {
			handle.releasePointerCapture(pid);
		} catch (_err) {}
	};

	handle.addEventListener('pointerdown', e => {
		if (e.pointerType === 'mouse' && e.button !== 0) return;
		if (e.target && e.target.closest('button, ui-button, input')) return;
		if (activeId !== null) return;

		const rect = element.getBoundingClientRect();
		const parentRect = element.offsetParent ? element.offsetParent.getBoundingClientRect() : { left: 0, top: 0 };
		activeId = e.pointerId;
		dragging = false;
		startX = e.clientX;
		startY = e.clientY;
		origLeft = rect.left - parentRect.left;
		origTop = rect.top - parentRect.top;
		handle.style.cursor = 'grabbing';

		if (e.cancelable) e.preventDefault();
		e.stopPropagation();

		try {
			handle.setPointerCapture(e.pointerId);
		} catch (_err) {}

		window.addEventListener('pointermove', onMove, { passive: false, capture: true });
		window.addEventListener('pointerup', onUp, true);
		window.addEventListener('pointercancel', onUp, true);
		window.addEventListener('blur', onUp);
	});
}

function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text || '';
	return div.innerHTML;
}

function syncSelectAllUI(root) {
	if (!root) {
		return;
	}
	const selectall = root.querySelector('.selectall');
	if (selectall) {
		selectall.classList.toggle('is-checked', !!_preferences.select_all);
	}
}

function layoutSubWindows(root, currentPref) {
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const container = root.querySelector('#NpcStore');
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	_isMobile = detectMobile();
	if (container) {
		container.classList.toggle('is-mobile', _isMobile);
	}

	const targetWidth = currentPref.inputWindow.width || 344;

	// Mobile & tablet responsive layout: side-by-side in landscape, stacked in portrait
	if (_isMobile || viewW < targetWidth * 2 + 32) {
		const isLandscapePair = viewW >= 560;

		if (isLandscapePair) {
			const gap = 10;
			const winW = Math.min(targetWidth, Math.floor((viewW - gap - 20) / 2));
			const startX = Math.max(10, Math.round((viewW - (winW * 2 + gap)) / 2));
			const topY = viewH > 560 ? 52 : 12;
			const maxListH = Math.max(110, viewH - topY - 122);
			const rows = Math.min(Math.max(Math.floor(maxListH / ROW_HEIGHT), 3), 6);

			InputWindow.style.width = `${winW}px`;
			OutputWindow.style.width = `${winW}px`;
			AvailableItemsWindow.style.width = `${winW}px`;
			PurchaseResult.style.width = `${Math.min(360, viewW - 24)}px`;

			resize(InputWindow.querySelector('.content'), rows);
			resize(OutputWindow.querySelector('.content'), _type === NpcStore.Type.BUYING_STORE ? Math.max(2, rows - 2) : rows);
			resize(AvailableItemsWindow.querySelector('.content'), 2);
			resize(PurchaseResult.querySelector('.content'), Math.min(rows, 5));

			InputWindow.style.left = `${startX}px`;
			InputWindow.style.top = `${topY}px`;

			OutputWindow.style.left = `${startX + winW + gap}px`;
			OutputWindow.style.top = `${topY}px`;

			const outH = OutputWindow.offsetHeight || rows * ROW_HEIGHT + 96;
			AvailableItemsWindow.style.left = `${startX + winW + gap}px`;
			AvailableItemsWindow.style.top = `${Math.min(topY + outH + 8, Math.max(topY, viewH - 170))}px`;

			PurchaseResult.style.left = `${Math.max(10, Math.round((viewW - Math.min(360, viewW - 24)) / 2))}px`;
			PurchaseResult.style.top = `${topY}px`;
			return;
		}

		// Narrow portrait phone: stack cleanly inside viewport
		const winW = Math.min(targetWidth, viewW - 20);
		const left = Math.max(10, Math.round((viewW - winW) * 0.5));
		const availH = Math.max(260, viewH - 36);
		const inputRows = Math.min(Math.max(Math.floor((availH * 0.52 - 96) / ROW_HEIGHT), 2), 5);
		const outputRows = Math.min(Math.max(Math.floor((availH * 0.44 - 96) / ROW_HEIGHT), 2), 4);

		InputWindow.style.width = `${winW}px`;
		OutputWindow.style.width = `${winW}px`;
		AvailableItemsWindow.style.width = `${winW}px`;
		PurchaseResult.style.width = `${winW}px`;

		resize(InputWindow.querySelector('.content'), inputRows);
		resize(OutputWindow.querySelector('.content'), outputRows);
		resize(AvailableItemsWindow.querySelector('.content'), 2);
		resize(PurchaseResult.querySelector('.content'), 4);

		InputWindow.style.left = `${left}px`;
		InputWindow.style.top = '12px';

		const inputBottom = 12 + (InputWindow.offsetHeight || inputRows * ROW_HEIGHT + 96) + 8;
		OutputWindow.style.left = `${left}px`;
		OutputWindow.style.top = `${Math.min(inputBottom, Math.max(12, viewH - 210))}px`;

		AvailableItemsWindow.style.left = `${left}px`;
		AvailableItemsWindow.style.top = `${Math.min(inputBottom, Math.max(12, viewH - 180))}px`;

		PurchaseResult.style.left = `${left}px`;
		PurchaseResult.style.top = '28px';
		return;
	}

	// Desktop layout (restores saved positions)
	InputWindow.style.width = `${targetWidth}px`;
	OutputWindow.style.width = `${currentPref.outputWindow.width || targetWidth}px`;

	const clampWin = (el, x, y, fallbackW, fallbackH) => {
		const w = el.offsetWidth || fallbackW;
		const h = el.offsetHeight || fallbackH;
		const cx = Math.min(Math.max(10, x), Math.max(10, viewW - w - 10));
		const cy = Math.min(Math.max(10, y), Math.max(10, viewH - h - 10));
		el.style.left = `${Math.round(cx)}px`;
		el.style.top = `${Math.round(cy)}px`;
	};

	resize(InputWindow.querySelector('.content'), currentPref.inputWindow.height);
	resize(OutputWindow.querySelector('.content'), currentPref.outputWindow.height);
	resize(AvailableItemsWindow.querySelector('.content'), currentPref.AvailableItemsWindow.height);
	resize(PurchaseResult.querySelector('.content'), currentPref.PurchaseResult.height);

	clampWin(InputWindow, currentPref.inputWindow.x, currentPref.inputWindow.y, targetWidth, 340);
	clampWin(OutputWindow, currentPref.outputWindow.x, currentPref.outputWindow.y, targetWidth, 260);
	clampWin(
		AvailableItemsWindow,
		currentPref.AvailableItemsWindow.x,
		currentPref.AvailableItemsWindow.y,
		targetWidth,
		180
	);
	clampWin(PurchaseResult, currentPref.PurchaseResult.x, currentPref.PurchaseResult.y, targetWidth, 260);
}

/**
 * Open InputBox to directly set the exact quantity of an item already in OutputWindow
 */
function promptSetCartQuantity(index) {
	const root = NpcStore.getRoot();
	const inputItem = _input[index];
	const outputItem = _output[index];
	if (!inputItem || !outputItem) {
		return;
	}

	const sourceContent = getSourceContent(root);
	const outputContent = root.querySelector('.OutputWindow .content');

	InputBox.append();
	bringPopupAboveStore(InputBox);
	InputBox.setType('number', false, outputItem.count);
	InputBox.onSubmitRequest = function (rawCount) {
		InputBox.remove();
		const targetCount = parseInt(rawCount, 10);
		if (isNaN(targetCount) || targetCount < 0) {
			return;
		}
		const maxAllowed = isFinite(inputItem.count) ? inputItem.count : targetCount;
		const clamped = Math.min(targetCount, maxAllowed);
		const delta = clamped - outputItem.count;

		if (delta > 0) {
			transferItem(sourceContent, outputContent, true, index, delta);
		} else if (delta < 0) {
			transferItem(outputContent, sourceContent, false, index, -delta);
		}
	};
}

/**
 * One-tap add from InputWindow (or AvailableItemsWindow in Buying Store)
 */
function quickAddItem(index, mode = 'one') {
	const root = NpcStore.getRoot();
	const inputItem = _input[index];
	const outputItem = _output[index];
	if (!inputItem || !outputItem) {
		return;
	}

	const remaining = isFinite(inputItem.count) ? inputItem.count - outputItem.count : Infinity;
	if (remaining <= 0) {
		return;
	}

	const sourceContent = getSourceContent(root);
	const outputContent = root.querySelector('.OutputWindow .content');

	if (mode === 'qty') {
		requestMoveItem(index, sourceContent, outputContent, true, false);
		return;
	}

	if (mode === 'all') {
		const amount = isFinite(remaining) ? remaining : 1;
		transferItem(sourceContent, outputContent, true, index, amount);
		return;
	}

	// Single-tap default:
	// - In Sell with "Don't ask quantity" enabled, move the entire stack in one tap
	// - Otherwise add +1 immediately (respecting non-stackable guard)
	if (_type === NpcStore.Type.SELL && _preferences.select_all) {
		transferItem(sourceContent, outputContent, true, index, isFinite(remaining) ? remaining : 1);
		return;
	}

	const isStackable = isStackableItem(inputItem);
	if ((_type === NpcStore.Type.BUY || _type === NpcStore.Type.VENDING_STORE) && !isStackable) {
		if (outputContent.querySelector(`.item[data-index="${inputItem.index}"]`)) {
			return;
		}
	}

	transferItem(sourceContent, outputContent, true, index, 1);
}

NpcStore.init = function init() {
	const root = NpcStore.getRoot();

	root.querySelector('.btn.cancel').addEventListener('click', () => this.remove());
	root.querySelector('.btn.buy').addEventListener('click', () => this.submit());
	root.querySelector('.btn.sell').addEventListener('click', () => this.submit());

	const headerClose = root.querySelector('.win-close');
	if (headerClose) {
		headerClose.addEventListener('mousedown', e => e.stopPropagation());
		headerClose.addEventListener('click', () => this.remove());
	}

	const askQty = root.querySelector('.ask_quantity');
	if (askQty) {
		askQty.addEventListener('click', e => {
			e.stopPropagation();
			onToggleSelectAmount();
		});
	}

	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	InputWindow.querySelector('.resize').addEventListener('mousedown', e => onResize(e, InputWindow));
	OutputWindow.querySelector('.resize').addEventListener('mousedown', e => onResize(e, OutputWindow));
	AvailableItemsWindow.querySelector('.resize').addEventListener('mousedown', e => onResize(e, AvailableItemsWindow));
	PurchaseResult.querySelector('.resize').addEventListener('mousedown', e => onResize(e, PurchaseResult));

	// Prevent camera zoom or ground movement when interacting with any shop panel
	[InputWindow, OutputWindow, AvailableItemsWindow, PurchaseResult].forEach(win => {
		win.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			win.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	});

	// Item interactions via event delegation on every content list
	root.querySelectorAll('.content').forEach(content => {
		let longPressTimer = null;
		let longPressed = false;
		let touchStartX = 0;
		let touchStartY = 0;
		let touchMoved = false;

		const clearLongPress = () => {
			if (longPressTimer !== null) {
				clearTimeout(longPressTimer);
				longPressTimer = null;
			}
		};

		// Long-press on mobile to inspect item details without interfering with scrolling or tapping
		content.addEventListener(
			'touchstart',
			e => {
				clearLongPress();
				longPressed = false;
				touchMoved = false;
				const touch = e.touches && e.touches[0];
				if (!touch) {
					return;
				}
				touchStartX = touch.clientX;
				touchStartY = touch.clientY;

				if (e.target.closest('button')) {
					return;
				}
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					longPressTimer = setTimeout(() => {
						longPressTimer = null;
						if (!touchMoved) {
							longPressed = true;
							const icon = itemEl.querySelector('.icon') || itemEl;
							onItemInfo.call(icon, e);
						}
					}, 520);
				}
			},
			{ passive: true }
		);

		content.addEventListener(
			'touchmove',
			e => {
				const touch = e.touches && e.touches[0];
				if (!touch) {
					return;
				}
				if (Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY) > 10) {
					touchMoved = true;
					clearLongPress();
				}
			},
			{ passive: true }
		);

		content.addEventListener('touchend', clearLongPress, { passive: true });
		content.addEventListener('touchcancel', clearLongPress, { passive: true });

		// Desktop right-click for ItemInfo
		content.addEventListener('contextmenu', e => {
			const icon = e.target.closest('.icon, .icon-slot');
			if (icon) {
				e.preventDefault();
				e.stopImmediatePropagation();
				onItemInfo.call(icon, e);
			}
		});

		content.addEventListener('mousedown', e => {
			const item = e.target.closest('.item');
			if (item) {
				onItemFocus.call(item);
			}
		});

		// Unified one-tap / one-click handler for source rows and cart controls
		content.addEventListener('click', e => {
			if (_justDragged) {
				return;
			}
			if (longPressed) {
				longPressed = false;
				e.preventDefault();
				e.stopPropagation();
				return;
			}

			const itemEl = e.target.closest('.item');
			if (!itemEl) {
				return;
			}

			const index = parseInt(itemEl.getAttribute('data-index'), 10);
			if (isNaN(index)) {
				return;
			}

			onItemFocus.call(itemEl);

			const isOutputList = OutputWindow.contains(content);
			const isPurchaseResult = PurchaseResult.contains(content);
			if (isPurchaseResult) {
				return;
			}

			// 1. Inline Cart Controls inside OutputWindow (Buying / Selling Items)
			if (isOutputList) {
				const sourceContent = getSourceContent(root);

				if (e.target.closest('.cart-btn-minus')) {
					e.stopPropagation();
					transferItem(content, sourceContent, false, index, 1);
					return;
				}
				if (e.target.closest('.cart-btn-plus')) {
					e.stopPropagation();
					quickAddItem(index, 'one');
					return;
				}
				if (e.target.closest('.cart-btn-qty')) {
					e.stopPropagation();
					promptSetCartQuantity(index);
					return;
				}
				if (e.target.closest('.cart-btn-remove')) {
					e.stopPropagation();
					const outItem = _output[index];
					if (outItem && outItem.count > 0) {
						transferItem(content, sourceContent, false, index, outItem.count);
					}
					return;
				}
				return;
			}

			// 2. Source Lists (InputWindow or AvailableItemsWindow)
			const isBuyStoreWantedList = _type === NpcStore.Type.BUYING_STORE && InputWindow.contains(content);
			if (isBuyStoreWantedList) {
				return;
			}

			if (e.target.closest('.row-btn-qty')) {
				e.stopPropagation();
				quickAddItem(index, 'qty');
				return;
			}
			if (e.target.closest('.row-btn-all')) {
				e.stopPropagation();
				quickAddItem(index, 'all');
				return;
			}
			if (e.target.closest('.row-btn-add')) {
				e.stopPropagation();
				quickAddItem(index, 'one');
				return;
			}

			// Tapping anywhere on the item row (icon, name, price) adds it directly
			quickAddItem(index, 'one');
		});
	});

	// Desktop Drag & Drop preserved
	root.addEventListener('dragstart', e => {
		if (_isMobile) {
			e.preventDefault();
			return;
		}
		const item = e.target.closest('.item');
		if (item) {
			_justDragged = true;
			onDragStart.call(item, e);
		}
	});
	root.addEventListener('dragend', e => {
		const item = e.target.closest('.item');
		if (item) {
			delete window._OBJ_DRAG_;
			setTimeout(() => {
				_justDragged = false;
			}, 80);
		}
	});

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

	_makeDraggable(InputWindow, InputWindow.querySelector('.titlebar'));
	_makeDraggable(OutputWindow, OutputWindow.querySelector('.titlebar'));
	_makeDraggable(AvailableItemsWindow, AvailableItemsWindow.querySelector('.titlebar'));
	_makeDraggable(PurchaseResult, PurchaseResult.querySelector('.titlebar'));

	root.querySelector('.btn.ok').addEventListener('click', () => {
		NpcStore.closeStore();
	});
};

NpcStore.onAppend = function onAppend() {
	_closePacketSent = false;
	_isMobile = detectMobile();

	// Keep store above MobileUI (z-index 1000) so Buy/Cancel never sit behind the Sword button
	if (this._host) {
		// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)
	}

	const root = NpcStore.getRoot();
	const container = root && root.querySelector('#NpcStore');
	if (container) {
		container.classList.toggle('is-mobile', _isMobile);
	}
	syncSelectAllUI(root);
};

NpcStore.onRemove = function onRemove() {
	const root = NpcStore.getRoot();
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');
	const PurchaseResult = root.querySelector('.PurchaseResult');

	_input.length = 0;
	_output.length = 0;

	if (!_isMobile) {
		const currentPref = getCurrentPref();
		const saveWindowPref = (win, prefObj) => {
			if (!win || !prefObj) {
				return;
			}
			const left = parseInt(win.style.left, 10);
			const top = parseInt(win.style.top, 10);
			if (!isNaN(left)) prefObj.x = left;
			if (!isNaN(top)) prefObj.y = top;
			const content = win.querySelector('.content');
			if (content && content.offsetHeight > 0) {
				prefObj.height = Math.min(Math.max(Math.round(content.offsetHeight / ROW_HEIGHT), 2), 9);
			}
		};

		saveWindowPref(InputWindow, currentPref.inputWindow);
		saveWindowPref(OutputWindow, currentPref.outputWindow);
		saveWindowPref(AvailableItemsWindow, currentPref.AvailableItemsWindow);
		saveWindowPref(PurchaseResult, currentPref.PurchaseResult);
		_preferences.save();
	}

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

NpcStore.onKeyDown = function onKeyDown(event) {
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host.style.display !== 'none') {
		this.remove();
	}
};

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

NpcStore.setType = function setType(type) {
	const root = NpcStore.getRoot();

	_showAll(root, '.InputWindow, .OutputWindow, .total');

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
			break;

		case NpcStore.Type.BARTER_MARKET:
		case NpcStore.Type.BARTER_MARKET_EXTENDED:
			_hideAll(
				root,
				'.WinSell, .WinVendingStore, .WinCash, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult, .total'
			);
			_showAll(root, '.WinBuy');
			break;

		case NpcStore.Type.CASH_SHOP:
			_hideAll(
				root,
				'.WinSell, .WinVendingStore, .WinBuyingStore, .AvailableItemsWindow, .PurchaseResult, .total'
			);
			_showAll(root, '.WinBuy, .WinCash');
			break;
	}

	_type = type;
	syncSelectAllUI(root);

	const currentPref = getCurrentPref();
	layoutSubWindows(root, currentPref);

	if (type === NpcStore.Type.BUYING_STORE) {
		const avail = root.querySelector('.contentAvailable');
		if (avail) {
			avail.style.height = '106px';
		}
	}
};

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
				items[i].count = items[i].count || Infinity;
				items[i].IsIdentified = true;
				out = Object.assign({}, items[i]);
				out.count = 0;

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

		case NpcStore.Type.BARTER_MARKET:
		case NpcStore.Type.BARTER_MARKET_EXTENDED:
			for (i = 0, count = items.length; i < count; ++i) {
				if (!('index' in items[i])) {
					items[i].index = i;
				}
				items[i].count = items[i].count || Infinity;
				items[i].IsIdentified = true;
				out = Object.assign({}, items[i]);
				out.count = 0;

				addItem(content, items[i]);

				_input[items[i].index] = items[i];
				_output[items[i].index] = out;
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
	const text = DB.getMessage(1735) || 'Price limit: %s Zeny';
	const result = text.replace('%s', prettyPrice);
	const root = NpcStore.getRoot();
	const priceLimit = root.querySelector('.priceLimit');
	if (priceLimit) {
		priceLimit.textContent = result;
	}
};

NpcStore.submit = function submit() {
	const output = [];
	const count = _output.length;
	const expandNonStackable =
		_type === NpcStore.Type.BUY ||
		_type === NpcStore.Type.MARKETSHOP ||
		_type === NpcStore.Type.CASH_SHOP;

	for (let i = 0; i < count; ++i) {
		const entry = _output[i];
		if (entry && entry.count) {
			if (expandNonStackable && !isStackableItem(entry) && entry.count > 1) {
				for (let q = 0; q < entry.count; ++q) {
					output.push(Object.assign({}, entry, { count: 1 }));
				}
			} else {
				output.push(entry);
			}
		}
	}

	NpcStore.onSubmit(output);

	const root = NpcStore.getRoot();
	const outputContent = root.querySelector('.OutputWindow .content');
	if (outputContent) {
		outputContent.innerHTML = '';
	}
	root.querySelectorAll('.total .result').forEach(r => {
		r.textContent = '0';
	});
	root.querySelectorAll('.totalP .resultP').forEach(r => {
		r.textContent = '0';
	});

	for (let i = 0; i < count; ++i) {
		if (_output[i] && _output[i].count) {
			_output[i].count = 0;
		}
	}
};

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

	if (_type === NpcStore.Type.BARTER_MARKET || _type === NpcStore.Type.BARTER_MARKET_EXTENDED) {
		_hideAll(root, '.total');
	}

	return total;
};

NpcStore.calculateWeight = function calculateWeight() {
	let totalWeight = 0;

	_output.forEach(item => {
		if (item && item.count > 0 && item.total_weight) {
			totalWeight += item.total_weight;
		}
	});

	return totalWeight;
};

function prettyZeny(val, useStyle) {
	const list = String(val).split('');
	const count = list.length;
	let str = '';

	for (let i = 0; i < count; i++) {
		str = list[count - i - 1] + (i && i % 3 === 0 ? ',' : '') + str;
	}

	if (useStyle) {
		const style = [
			'color:#e2e8f0;',
			'color:#cbd5e1;',
			'color:#93c5fd;',
			'color:#67e8f9;',
			'color:#6ee7b7;',
			'color:#fde047;',
			'color:#fbbf24;',
			'color:#fb923c;',
			'color:#f472b6;',
			'color:#f87171; text-shadow:0 0 6px rgba(248,113,113,0.55);'
		];
		const tierStyle = style[Math.min(count - 1, style.length - 1)] || style[0];
		str = `<span style="${tierStyle}">${str}</span>`;
	}

	return str;
}

function buildRowActionsHTML(item, isOutput) {
	const stackable = isStackableItem(item);

	if (isOutput) {
		const countVal = isFinite(item.count) ? item.count : 1;
		return (
			`<div class="cart-controls">` +
			`<button class="row-mini-btn cart-btn-minus" type="button" title="Remove 1">−</button>` +
			`<button class="cart-btn-qty" type="button" title="Tap to set quantity">${countVal}</button>` +
			(stackable ? `<button class="row-mini-btn cart-btn-plus" type="button" title="Add 1">+</button>` : '') +
			`<button class="row-mini-btn cart-btn-remove" type="button" title="Remove all">✕</button>` +
			`</div>`
		);
	}

	// Buying Store's InputWindow is read-only (wanted items list)
	if (_type === NpcStore.Type.BUYING_STORE) {
		return '';
	}

	if (_type === NpcStore.Type.SELL) {
		const showAll = stackable && isFinite(item.count) && item.count > 1;
		return (
			`<div class="row-actions">` +
			(showAll ? `<button class="row-pill-btn row-btn-all" type="button" title="Sell entire stack">All</button>` : '') +
			`<button class="row-mini-btn row-btn-add" type="button" title="Add 1">+</button>` +
			`</div>`
		);
	}

	// Buy / Vending / Market / Cash / Barter
	const showQty = stackable && (!isFinite(item.count) || item.count > 1);
	return (
		`<div class="row-actions">` +
		(showQty ? `<button class="row-pill-btn row-btn-qty" type="button" title="Choose quantity">Qty</button>` : '') +
		`<button class="row-mini-btn row-btn-add" type="button" title="Add 1">+</button>` +
		`</div>`
	);
}

function addItem(content, item) {
	const it = DB.getItemInfo(item.ITID);
	const currencyit = item.currencyITID ? DB.getItemInfo(item.currencyITID) : null;
	const element = content.querySelector(`.item[data-index="${item.index}"]`);
	const isOutput = !!content.closest('.OutputWindow');
	let price;
	let amountText;

	let currency_item;
	if (_type === NpcStore.Type.BARTER_MARKET && item.currencyITID) {
		currency_item = { ...item, ITID: item.currencyITID };
	}

	if (item.count === 0) {
		if (element) {
			element.remove();
		}
		return;
	}

	if (element) {
		amountText =
			_type === NpcStore.Type.BUYING_STORE && !content.classList.contains('contentAvailable') && !isOutput
				? ' ea.'
				: '';
		const amountEl = element.querySelector('.amount');
		if (amountEl) {
			amountEl.textContent = isFinite(item.count) ? item.count + amountText : '';
		}
		const qtyBtn = element.querySelector('.cart-btn-qty');
		if (qtyBtn && isFinite(item.count)) {
			qtyBtn.textContent = String(item.count);
		}
		return;
	}

	const itemNameEsc = _escapeHTML(DB.getItemName(item));
	const dragAttr = _isMobile ? 'false' : 'true';

	if (
		!content.classList.contains('contentAvailable') &&
		_type !== NpcStore.Type.BARTER_MARKET &&
		_type !== NpcStore.Type.BARTER_MARKET_EXTENDED
	) {
		price = prettyZeny(item.price, _type === NpcStore.Type.VENDING_STORE || _type === NpcStore.Type.BUYING_STORE);

		if ('discountprice' in item && item.price !== item.discountprice) {
			price += ' &rarr; ' + prettyZeny(item.discountprice);
		} else if ('overchargeprice' in item && item.price !== item.overchargeprice) {
			price += ' &rarr; ' + prettyZeny(item.overchargeprice);
		}

		const isBuyingWanted = _type === NpcStore.Type.BUYING_STORE && !isOutput;
		const countStr = isFinite(item.count) ? item.count : isBuyingWanted ? 0 : '';
		const unitLabel = _type === NpcStore.Type.CASH_SHOP ? 'P' : 'z';

		const amountInSlot = !isBuyingWanted && !isOutput && countStr !== '' ? `<div class="amount">${countStr}</div>` : '';
		const buyingBadge = isBuyingWanted ? `<div class="amount amountBuying">${countStr} ea.</div>` : '';
		const actionsHtml = buildRowActionsHTML(item, isOutput);

		const html =
			`<div class="item${isOutput ? ' is-cart-row' : ''}" draggable="${dragAttr}" data-index="${item.index}" title="${itemNameEsc}">` +
			`<div class="icon-slot"><div class="icon"></div>${amountInSlot}</div>` +
			`<div class="item-meta">` +
			`<div class="name">${itemNameEsc}</div>` +
			(isOutput
				? `<div class="price-wrap price-sub"><div class="price">${price}</div><div class="unity">${unitLabel}</div></div>`
				: '') +
			`</div>` +
			buyingBadge +
			(!isOutput
				? `<div class="price-wrap"><div class="price">${price}</div><div class="unity">${unitLabel}</div></div>`
				: '') +
			actionsHtml +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);
	} else if (_type === NpcStore.Type.BARTER_MARKET) {
		const countStr = isFinite(item.count) ? item.count : '';
		const currencyNameEsc = currency_item ? _escapeHTML(DB.getItemName(currency_item)) : '';
		const actionsHtml = buildRowActionsHTML(item, isOutput);
		const html =
			`<div class="item${isOutput ? ' is-cart-row' : ''}" draggable="${dragAttr}" data-index="${item.index}"` +
			` data-weight="${item.weight}"` +
			` data-location="${item.location}"` +
			` data-viewSprite="${item.viewSprite}"` +
			` title="${itemNameEsc}">` +
			`<div class="icon-slot"><div class="icon"></div><div class="amount">${isOutput ? '' : countStr}</div></div>` +
			`<div class="name">${itemNameEsc}</div>` +
			`<div class="barter-cost">` +
			`<div class="currency_icon" data-item="${item.currencyITID}"></div>` +
			`<div class="currency_amount">${item.currencyamount}</div>` +
			`</div>` +
			actionsHtml +
			`<div class="currency_nameOverlay">${currencyNameEsc} &times; ${item.currencyamount}</div>` +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);
	} else if (_type === NpcStore.Type.BARTER_MARKET_EXTENDED) {
		let currencySlotsHTML = '';
		let currencyOverlay = '';
		if (item.currencyList && item.currencyList.length > 0) {
			for (let i = 0; i < item.currencyList.length; i++) {
				const currency = item.currencyList[i];
				const currencyItem = DB.getItemInfo(currency.ITID);

				currencySlotsHTML +=
					`<div class="currency_slot" data-item="${currency.ITID}">` +
					`<div class="expanded_currency_holder">` +
					`<div class="expanded_currency_icon"></div>` +
					`<div class="expanded_currency_amount">${currency.amount}</div>` +
					(currency.refine_level > 0
						? `<div class="expanded_currency_refinelvl">+${currency.refine_level}</div>`
						: '') +
					`</div>` +
					`</div>`;

				currencyOverlay += `${_escapeHTML(currencyItem ? currencyItem.identifiedDisplayName : currency.ITID)} &times; ${currency.amount}<br>`;
			}
		}

		const countStr = isFinite(item.count) ? item.count : '';
		const actionsHtml = buildRowActionsHTML(item, isOutput);
		const html =
			`<div class="item expanded-barter${isOutput ? ' is-cart-row' : ''}" draggable="${dragAttr}" data-index="${item.index}"` +
			` data-weight="${item.weight}"` +
			` data-location="${item.location}"` +
			` data-viewSprite="${item.viewSprite}"` +
			` title="${itemNameEsc}">` +
			`<div class="expanded-barter-top">` +
			`<div class="expanded_currency_holder"><div class="icon"></div><div class="amount">${isOutput ? '' : countStr}</div></div>` +
			`<div class="name">${itemNameEsc}</div>` +
			actionsHtml +
			`</div>` +
			`<div class="expanded-barter-bottom">` +
			`<div class="currency_section">${currencySlotsHTML}</div>` +
			`<div class="expanded_price">${prettyZeny(item.price || 0)}z</div>` +
			`</div>` +
			(currencyOverlay ? `<div class="expanded_currency_nameOverlay">${currencyOverlay}</div>` : '') +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);

		if (item.currencyList && item.currencyList.length > 0) {
			for (let i = 0; i < item.currencyList.length; i++) {
				const currency = item.currencyList[i];
				const currencyItem = DB.getItemInfo(currency.ITID);
				if (!currencyItem || !currencyItem.identifiedResourceName) {
					continue;
				}
				Client.loadFile(
					DB.INTERFACE_PATH + 'item/' + currencyItem.identifiedResourceName + '.bmp',
					function (data) {
						const icons = content.querySelectorAll(
							`.currency_slot[data-item="${currency.ITID}"] .expanded_currency_icon`
						);
						icons.forEach(icon => {
							icon.style.backgroundImage = `url(${data})`;
						});
					}
				);
			}
		}
	} else {
		const countStr = isFinite(item.count) ? item.count : '';
		const html =
			`<div class="item itemAvailable" draggable="${dragAttr}" data-index="${item.index}" title="${itemNameEsc}">` +
			`<div class="icon-slot"><div class="icon"></div><div class="amount">${countStr}</div></div>` +
			`<div class="nameOverlay">${itemNameEsc}</div>` +
			`</div>`;
		content.insertAdjacentHTML('beforeend', html);
	}

	if (it) {
		const resName = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;
		if (resName) {
			Client.loadFile(DB.INTERFACE_PATH + 'item/' + resName + '.bmp', function (data) {
				const icons = content.querySelectorAll(`.item[data-index="${item.index}"] .icon`);
				icons.forEach(icon => {
					icon.style.backgroundImage = `url(${data})`;
				});
			});
		}
	}

	if (currencyit && item.currencyITID) {
		const curRes = item.IsIdentified ? currencyit.identifiedResourceName : currencyit.unidentifiedResourceName;
		if (curRes) {
			Client.loadFile(DB.INTERFACE_PATH + 'item/' + curRes + '.bmp', function (data) {
				const icons = content.querySelectorAll(`.item[data-index="${item.index}"] .currency_icon`);
				icons.forEach(icon => {
					icon.style.backgroundImage = `url(${data})`;
				});
			});
		}
	}
}

function resize(content, rows) {
	if (!content) {
		return;
	}
	rows = Math.min(Math.max(rows, 2), 9);
	content.style.height = `${rows * ROW_HEIGHT}px`;
}

function onResize(event, ui) {
	if (_isMobile) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();

	const content = ui.querySelector('.content');
	if (!content) {
		return;
	}

	const startY = event.clientY || Mouse.screen.y;
	const startH = content.offsetHeight;

	const onMouseMove = moveEvt => {
		const curY = moveEvt.clientY || Mouse.screen.y;
		const nextH = Math.min(Math.max(startH + (curY - startY), 2 * ROW_HEIGHT), 9 * ROW_HEIGHT);
		content.style.height = `${Math.round(nextH)}px`;
	};

	const onMouseUp = () => {
		window.removeEventListener('mousemove', onMouseMove);
		window.removeEventListener('mouseup', onMouseUp);
	};

	window.addEventListener('mousemove', onMouseMove);
	window.addEventListener('mouseup', onMouseUp);
}

/**
 * Transfer item from input to output (or the inverse)
 * Preserves full item metadata (refine, cards, overcharge/discount price) when returning items to InputWindow.
 */
const transferItem = (function () {
	const makeRemainingInput = (inputItem, outputItem) =>
		Object.assign({}, inputItem, {
			count: inputItem.count - outputItem.count
		});

	return function (fromContent, toContent, isAdding, index, count) {
		const inputItem = _input[index];
		const outputItem = _output[index];
		const root = NpcStore.getRoot();

		if (!inputItem || !outputItem || !fromContent || !toContent) {
			return;
		}

		if (isAdding) {
			if (
				(_type === NpcStore.Type.BUY ||
					_type === NpcStore.Type.VENDING_STORE ||
					_type === NpcStore.Type.MARKETSHOP) &&
				NpcStore.calculateCost() + (inputItem.discountprice || inputItem.price) * count > Session.zeny
			) {
				ChatBox.addText(DB.getMessage(55), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
				return;
			}

			const originalCount = outputItem.count;
			outputItem.count = Math.min(outputItem.count + count, inputItem.count);
			if (outputItem.count === originalCount) {
				return;
			}

			if (_type === NpcStore.Type.BARTER_MARKET) {
				const inputCurrency = root.querySelector(`.InputWindow .item[data-index="${index}"]`);
				const inputCurrencyDiv = root.querySelector(
					`.InputWindow .item[data-index="${index}"] .currency_amount`
				);
				const currencyItemWeight = parseInt(inputCurrency.getAttribute('data-weight'), 10);
				const currencyAmount = parseInt(inputCurrencyDiv.textContent, 10);
				const additionalWeight = currencyItemWeight * (outputItem.count - originalCount);
				const expectedWeight = Session.Entity.weight + NpcStore.calculateWeight() + additionalWeight;

				if (expectedWeight > Session.Entity.max_weight) {
					ChatBox.addText(DB.getMessage(56), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
					outputItem.count = originalCount;
					return;
				}

				outputItem.total_weight = currencyItemWeight * outputItem.count;

				addItem(fromContent, makeRemainingInput(inputItem, outputItem));
				addItem(toContent, outputItem);

				const outputCurrencyDiv = root.querySelector(
					`.OutputWindow .item[data-index="${index}"] .currency_amount`
				);
				const currencyItemDiv = root.querySelector(`.OutputWindow .item[data-index="${index}"] .currency_icon`);
				const currencyItem = parseInt(currencyItemDiv.getAttribute('data-item'), 10);
				const currencyTotal = currencyAmount * outputItem.count;

				if (outputCurrencyDiv) {
					outputCurrencyDiv.textContent = currencyTotal;
				}
				outputItem.shopIndex = index;
				outputItem.matcurrency = currencyItem;
				outputItem.matcurrencyamount = currencyTotal;
			} else {
				addItem(fromContent, makeRemainingInput(inputItem, outputItem));
				addItem(toContent, outputItem);
			}

			if (typeof outputItem.maxCount !== 'undefined' && outputItem.count > outputItem.maxCount) {
				const text = DB.getMessage(1739).replace('%d', outputItem.maxCount);
				ChatBox.addText(text, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			}
		} else {
			count = Math.min(count, outputItem.count);
			if (!count) {
				return;
			}

			outputItem.count -= count;

			if (_type === NpcStore.Type.BARTER_MARKET) {
				const inputCurrency = root.querySelector(`.InputWindow .item[data-index="${index}"]`);
				const currencyItemWeight = parseInt(inputCurrency.getAttribute('data-weight'), 10);
				outputItem.total_weight = currencyItemWeight * outputItem.count;

				const inputCurrencyDiv = root.querySelector(
					`.InputWindow .item[data-index="${index}"] .currency_amount`
				);
				const outputCurrencyDiv = root.querySelector(
					`.OutputWindow .item[data-index="${index}"] .currency_amount`
				);
				const currencyAmount = parseInt(inputCurrencyDiv.textContent, 10);
				const currencyTotal = currencyAmount * outputItem.count;

				if (outputCurrencyDiv) {
					outputCurrencyDiv.textContent = currencyTotal;
				}
				outputItem.matcurrencyamount = currencyTotal;
			}

			addItem(fromContent, outputItem);
			addItem(toContent, makeRemainingInput(inputItem, outputItem));
		}

		NpcStore.calculateCost();
		NpcStore.calculateWeight();
	};
})();

function requestMoveItem(index, fromContent, toContent, isAdding, transferAll = false) {
	let count;
	const inputItem = _input[index];
	const outputItem = _output[index];
	const item = isAdding ? inputItem : outputItem;
	if (!item) {
		return false;
	}

	const isStackable = isStackableItem(item);

	if (isAdding) {
		const remaining = isFinite(inputItem.count) ? inputItem.count - outputItem.count : Infinity;
		count = isFinite(remaining) ? remaining : 1;
	} else {
		count = outputItem.count;
	}

	if ((_type === NpcStore.Type.BUY || _type === NpcStore.Type.VENDING_STORE) && !isStackable && isAdding) {
		if (toContent.querySelector(`.item[data-index="${item.index}"]`)) {
			return false;
		}
	}

	if (transferAll || count === 1 || (_type === NpcStore.Type.SELL && _preferences.select_all) || !isStackable) {
		transferItem(fromContent, toContent, isAdding, index, count);
		return false;
	}

	InputBox.append();
	bringPopupAboveStore(InputBox);
	InputBox.setType('number', false, count);
	InputBox.onSubmitRequest = function (_count) {
		InputBox.remove();
		if (_count > 0) {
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

function onDrop(event) {
	let data;

	event.preventDefault();
	event.stopImmediatePropagation();

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (_e) {
		return false;
	}

	if (data.type !== 'item' || data.from !== 'NpcStore' || data.container === this.className) {
		return false;
	}

	const root = NpcStore.getRoot();

	requestMoveItem(
		parseInt(data.index, 10),
		root.querySelector('.' + data.container + ' .content'),
		this.querySelector('.content'),
		this.className.indexOf('OutputWindow') !== -1
	);

	return false;
}

function onItemInfo(event) {
	const itemEl = this.closest('.item');
	if (!itemEl) {
		return false;
	}

	const index = parseInt(itemEl.getAttribute('data-index'), 10);
	const item = _input[index];

	if (event && typeof event.stopImmediatePropagation === 'function') {
		event.stopImmediatePropagation();
	}

	if (!item) {
		return false;
	}

	const inputWindow = NpcStore.getRoot().querySelector('.InputWindow');
	if (_type === NpcStore.Type.SELL && event && event.altKey && event.which === 3 && inputWindow.contains(this)) {
		transferSellItemStack(index);
		return false;
	}

	if (ItemInfo.uid === item.ITID) {
		ItemInfo.remove();
		return false;
	}

	ItemInfo.append();
	bringPopupAboveStore(ItemInfo);
	ItemInfo.uid = item.ITID;
	ItemInfo.setItem(item);
	return false;
}

function onItemFocus() {
	const root = NpcStore.getRoot();
	root.querySelectorAll('.item.selected').forEach(el => el.classList.remove('selected'));
	this.classList.add('selected');
}

function onDragStart(event) {
	const root = NpcStore.getRoot();
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const AvailableItemsWindow = root.querySelector('.AvailableItemsWindow');

	let container;
	if (InputWindow.contains(this)) {
		container = InputWindow.className;
	} else if (AvailableItemsWindow.contains(this)) {
		container = AvailableItemsWindow.className;
	} else {
		container = OutputWindow.className;
	}

	const iconEl = this.querySelector('.icon');
	if (iconEl && iconEl.style.backgroundImage) {
		const match = iconEl.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
		if (match) {
			const img = new Image();
			img.decoding = 'async';
			img.src = match[1];
			event.dataTransfer.setDragImage(img, 12, 12);
		}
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

function onToggleSelectAmount() {
	_preferences.select_all = !_preferences.select_all;
	syncSelectAllUI(NpcStore.getRoot());
}

NpcStore.closeStore = function () {
	NpcStore.remove();
	const root = NpcStore.getRoot();
	root.querySelectorAll('.total').forEach(el => {
		el.style.display = '';
	});
};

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

NpcStore.getCurrentType = function () {
	return _type;
};

function getCurrentPref() {
	if (!_preferences[_type]) {
		_preferences[_type] = JSON.parse(JSON.stringify(initialPreferences[_type] || initialPreferences.DEFAULT));
	}
	return _preferences[_type];
}

NpcStore.onMarketShopResultUI = function (itemList) {
	const root = NpcStore.getRoot();
	const InputWindow = root.querySelector('.InputWindow');
	const OutputWindow = root.querySelector('.OutputWindow');
	const OutputWindowContent = OutputWindow.querySelector('.content');
	const resultUI = root.querySelector('.PurchaseResult');
	const resultUIContent = resultUI.querySelector('.content');

	InputWindow.style.display = 'none';
	OutputWindow.style.display = 'none';
	resultUI.style.display = 'flex';
	resultUIContent.innerHTML = '';

	if (!itemList || itemList.length === 0) {
		return;
	}

	resultUIContent.innerHTML = OutputWindowContent.innerHTML;
};

NpcStore.onSubmit = function onSubmit(/* itemList */) {};

NpcStore.setClosePacketSent = function (bool) {
	_closePacketSent = bool;
};

export default UIManager.addComponent(NpcStore);