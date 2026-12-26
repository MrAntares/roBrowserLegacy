/**
 * UI/Components/Storage/StorageCommon.js
 *
 * Shared factory for the Character Storage windows (Dark-Glass + Mobile One-Tap Withdraw & Deposit).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import CartItems from 'UI/Components/CartItems/CartItems.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';

export function createStorage(config) {
	const {
		name,
		htmlText,
		cssText,
		StorageFilter = null,
		hasFilters = false,
		hasSearch = false,
		hasOrderBy = false,
		asyncDragImage = false
	} = config;

	const Component = new GUIComponent(name, cssText);

	Component.render = () => htmlText;

	Component.TAB = {
		ITEM: 0,
		KAFRA: 1,
		ARMOR: 2,
		ARMS: 3,
		AMMO: 4,
		CARD: 5,
		ETC: 6
	};

	const _list = [];
	let _openFilters = {};
	let _searchTerm = '';
	let _mode = 'withdraw'; // 'withdraw' | 'deposit'
	let _isMobile = false;
	let _justDragged = false;
	let _depositRefreshTimer = null;
	let _resizeBound = false;

	const _preferences = Preferences.get(
		'Storage',
		{
			x: 200,
			y: 120,
			height: 8,
			tab: Component.TAB.ITEM
		},
		1.0
	);

	function detectMobile() {
		return !!(
			Session.isTouchDevice ||
			'ontouchstart' in window ||
			navigator.maxTouchPoints > 0 ||
			window.innerWidth <= 1024
		);
	}

	function bringPopupAboveStorage(comp) {
		if (comp && comp._host) {
			comp._host.style.zIndex = '1030';
		}
	}

	function isComponentVisible(comp) {
		if (!comp) {
			return false;
		}
		if (comp._host) {
			return comp._host.style.display !== 'none' && comp._host.isConnected;
		}
		if (comp.ui && typeof comp.ui.is === 'function') {
			return comp.ui.is(':visible');
		}
		return false;
	}

	function getInventoryList() {
		if (!Inventory) {
			return [];
		}
		if (Array.isArray(Inventory.list)) {
			return Inventory.list;
		}
		if (typeof Inventory.getUI === 'function') {
			const ui = Inventory.getUI();
			if (ui && Array.isArray(ui.list)) {
				return ui.list;
			}
		}
		return [];
	}

	function getItemTab(item) {
		switch (item.type) {
			case ItemType.HEALING:
			case ItemType.USABLE:
			case ItemType.DELAYCONSUME:
				return Component.TAB.ITEM;
			case ItemType.CASH:
				return Component.TAB.KAFRA;
			case ItemType.ARMOR:
			case ItemType.SHADOWGEAR:
			case ItemType.PETEGG:
				return Component.TAB.ARMOR;
			case ItemType.WEAPON:
			case ItemType.PETARMOR:
				return Component.TAB.ARMS;
			case ItemType.AMMO:
				return Component.TAB.AMMO;
			case ItemType.CARD:
				return Component.TAB.CARD;
			default:
				return Component.TAB.ETC;
		}
	}

	function positionWindow() {
		const host = Component._host;
		const root = Component.getRoot();
		const container = root && root.querySelector('#Storage');
		if (!host || !container) {
			return;
		}

		_isMobile = detectMobile();
		container.classList.toggle('is-mobile', _isMobile);
		// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

		if (_isMobile) {
			host.style.height = 'auto';
			if (Component._userDragged) {
				const rect = host.getBoundingClientRect();
				if (rect.width > 0 && rect.height > 0) {
					const maxW = window.innerWidth || Renderer.width;
					const maxH = window.innerHeight || Renderer.height;
					host.style.transform = 'none';
					host.style.left = `${Math.round(Math.min(Math.max(4, rect.left), Math.max(4, maxW - rect.width - 4)))}px`;
					host.style.top = `${Math.round(Math.min(Math.max(4, rect.top), Math.max(4, maxH - Math.min(rect.height, 44))))}px`;
				}
				return;
			}
			host.style.top = '50%';
			host.style.left = '50%';
			host.style.transform = 'translate(-50%, -50%)';
			return;
		}

		host.style.transform = '';
		const rect = host.getBoundingClientRect();
		const w = rect.width || 360;
		const h = rect.height || 380;
		const maxW = Renderer.width || window.innerWidth;
		const maxH = Renderer.height || window.innerHeight;
		host.style.left = `${Math.min(Math.max(8, _preferences.x), Math.max(8, maxW - w - 8))}px`;
		host.style.top = `${Math.min(Math.max(8, _preferences.y), Math.max(8, maxH - h - 8))}px`;
	}

	function syncActiveTabUI(root) {
		if (!root) {
			return;
		}
		root.querySelectorAll('.tabs button').forEach((btn, idx) => {
			btn.classList.toggle('is-active', idx === _preferences.tab);
		});
		root.querySelectorAll('.mode-btn').forEach(btn => {
			btn.classList.toggle('is-active', btn.dataset.mode === _mode);
		});
		const hint = root.querySelector('.storage-hint');
		if (hint) {
			hint.textContent =
				_mode === 'deposit'
					? 'Tap bag item: Store 1 · Long-press: Info'
					: 'Tap item: Take 1 · Long-press: Info';
		}
	}

	function scheduleDepositRefresh() {
		if (_mode !== 'deposit') {
			return;
		}
		if (_depositRefreshTimer) {
			clearTimeout(_depositRefreshTimer);
		}
		_depositRefreshTimer = setTimeout(() => {
			_depositRefreshTimer = null;
			if (_mode === 'deposit' && Component._host && Component._host.style.display !== 'none') {
				requestFilter();
			}
		}, 120);
	}

	function executeTransfer(item, mode, transferMode) {
		if (!item) {
			return;
		}
		const maxCount = item.count || 1;

		const sendCount = qty => {
			const count = Math.min(Math.max(1, parseInt(qty, 10) || 0), maxCount);
			if (count <= 0) {
				return;
			}
			if (mode === 'deposit') {
				Component.reqAddItem(item.index, count);
				scheduleDepositRefresh();
			} else {
				Component.reqRemoveItem(item.index, count);
			}
		};

		if (transferMode === 'all' || maxCount <= 1) {
			sendCount(maxCount);
			return;
		}

		if (transferMode === 'qty') {
			InputBox.append();
			bringPopupAboveStorage(InputBox);
			InputBox.setType('number', false, maxCount);
			InputBox.onSubmitRequest = function (count) {
				InputBox.remove();
				if (count > 0) {
					sendCount(count);
				}
			};
			return;
		}

		// Default one-tap: move 1
		sendCount(1);
	}

	function renderRow(content, item, isDeposit) {
		const it = DB.getItemInfo(item.ITID);
		const countVal = item.count || 1;
		const showMulti = countVal > 1;
		const actionLabel = isDeposit ? 'Store' : 'Take';

		const itemEl = document.createElement('div');
		itemEl.className = 'item';
		itemEl.setAttribute('data-index', item.index);
		itemEl.setAttribute('data-mode', isDeposit ? 'deposit' : 'withdraw');
		itemEl.setAttribute('draggable', _isMobile || isDeposit ? 'false' : 'true');

		const iconSlot = document.createElement('div');
		iconSlot.className = 'icon-slot';

		const iconDiv = document.createElement('div');
		iconDiv.className = 'icon';
		iconSlot.appendChild(iconDiv);

		if (item.count) {
			const amountDiv = document.createElement('div');
			amountDiv.className = 'amount';
			const countSpan = document.createElement('span');
			countSpan.className = 'count';
			countSpan.textContent = item.count;
			amountDiv.appendChild(countSpan);
			iconSlot.appendChild(amountDiv);
		}
		itemEl.appendChild(iconSlot);

		const nameSpan = document.createElement('span');
		nameSpan.className = 'name';
		nameSpan.textContent = DB.getItemName(item);
		itemEl.appendChild(nameSpan);

		const actions = document.createElement('div');
		actions.className = 'row-actions';

		if (showMulti) {
			const qtyBtn = document.createElement('button');
			qtyBtn.type = 'button';
			qtyBtn.className = 'row-pill-btn row-btn-qty';
			qtyBtn.textContent = 'Qty';
			qtyBtn.title = 'Enter quantity';
			actions.appendChild(qtyBtn);

			const allBtn = document.createElement('button');
			allBtn.type = 'button';
			allBtn.className = 'row-pill-btn row-btn-all';
			allBtn.textContent = 'All';
			allBtn.title = isDeposit ? 'Store entire stack' : 'Withdraw entire stack';
			actions.appendChild(allBtn);
		}

		const oneBtn = document.createElement('button');
		oneBtn.type = 'button';
		oneBtn.className = `row-mini-btn row-btn-one${isDeposit ? ' is-deposit' : ''}`;
		oneBtn.textContent = showMulti ? '+1' : actionLabel;
		oneBtn.title = isDeposit ? 'Store 1' : 'Withdraw 1';
		actions.appendChild(oneBtn);

		itemEl.appendChild(actions);
		content.appendChild(itemEl);

		if (it) {
			const resName = item.IsIdentified !== false ? it.identifiedResourceName : it.unidentifiedResourceName;
			if (resName) {
				Client.loadFile(`${DB.INTERFACE_PATH}item/${resName}.bmp`, data => {
					if (data && iconDiv) {
						iconDiv.style.backgroundImage = `url(${data})`;
					}
				});
			}
		}
	}

	function findItemForRow(itemEl) {
		const idx = parseInt(itemEl.getAttribute('data-index'), 10);
		if (isNaN(idx)) {
			return null;
		}
		const rowMode = itemEl.getAttribute('data-mode') || _mode;
		if (rowMode === 'deposit') {
			return getInventoryList().find(it => it && it.index === idx) || null;
		}
		const i = getItemIndexById(idx);
		return i > -1 ? _list[i] : null;
	}

	Component.init = function init() {
		const root = this.getRoot();
		const container = root.querySelector('#Storage');

		_isMobile = detectMobile();
		if (container) {
			container.classList.toggle('is-mobile', _isMobile);
			container.addEventListener('wheel', e => e.stopPropagation());
			['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
				container.addEventListener(evt, e => e.stopPropagation(), { passive: true });
			});
		}

		// Category tab buttons
		root.querySelectorAll('.tabs button').forEach((btn, idx) => {
			btn.addEventListener('click', e => {
				e.stopPropagation();
				onSwitchTab(idx);
			});
		});

		// Withdraw / Deposit switcher
		root.querySelectorAll('.mode-btn').forEach(btn => {
			btn.addEventListener('mousedown', e => e.stopPropagation());
			btn.addEventListener('click', e => {
				e.stopPropagation();
				const nextMode = btn.dataset.mode === 'deposit' ? 'deposit' : 'withdraw';
				if (_mode !== nextMode) {
					_mode = nextMode;
					syncActiveTabUI(root);
					requestFilter();
				}
			});
		});

		const extendBtn = root.querySelector('.footer .extend');
		if (extendBtn) {
			extendBtn.addEventListener('mousedown', e => onResize(e));
		}

		const closeHandler = e => {
			e.stopPropagation();
			if (typeof Component.onClosePressed === 'function') {
				Component.onClosePressed();
			}
		};

		const closeBtn = root.querySelector('.footer .close');
		if (closeBtn) {
			closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			closeBtn.addEventListener('click', closeHandler);
		}

		const headerClose = root.querySelector('.win-close');
		if (headerClose) {
			headerClose.addEventListener('mousedown', e => e.stopImmediatePropagation());
			headerClose.addEventListener('click', closeHandler);
		}

		if (hasFilters) {
			root.querySelectorAll('.filter-buttons button').forEach(btn => {
				btn.addEventListener('click', e => {
					e.stopPropagation();
					onFilterWindowOpen(btn);
				});
				btn.addEventListener('mouseover', () => {
					if (!_isMobile) onFilterWindowHover(btn, root);
				});
				btn.addEventListener('mouseout', () => onFilterWindowHoverOut(root));
			});
		}

		if (hasSearch) {
			const searchInput = root.querySelector('#storage-search-input');
			const clearBtn = root.querySelector('.search-clear');
			const searchBtn = root.querySelector('.search-button');

			const syncClear = () => {
				if (clearBtn && searchInput) {
					clearBtn.classList.toggle('is-visible', searchInput.value.length > 0);
				}
			};

			if (searchInput) {
				searchInput.addEventListener('input', () => {
					_searchTerm = searchInput.value.trim().toLowerCase();
					syncClear();
					requestFilter();
				});
				searchInput.addEventListener('keydown', e => {
					e.stopPropagation();
					if (e.key === 'Enter') {
						_searchTerm = searchInput.value.trim().toLowerCase();
						requestFilter();
					} else if (e.key === 'Escape') {
						searchInput.blur();
					}
				});
			}

			if (clearBtn && searchInput) {
				clearBtn.addEventListener('click', e => {
					e.stopPropagation();
					searchInput.value = '';
					_searchTerm = '';
					syncClear();
					requestFilter();
				});
			}

			if (searchBtn) {
				searchBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
				searchBtn.addEventListener('click', e => {
					e.stopPropagation();
					Component.onSearch();
				});
			}
		}

		if (hasOrderBy) {
			const orderBySelect = root.querySelector('.storage-order-by');
			if (orderBySelect) {
				orderBySelect.addEventListener('change', () => requestFilter());
			}
		}

		if (!_isMobile) {
			resizeHeight(_preferences.height);
		}
		syncActiveTabUI(root);

		const content = root.querySelector('.container .content');
		if (content) {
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

			content.addEventListener(
				'touchstart',
				e => {
					clearLongPress();
					longPressed = false;
					touchMoved = false;
					const t = e.touches && e.touches[0];
					if (!t) return;
					touchStartX = t.clientX;
					touchStartY = t.clientY;

					if (e.target.closest('button')) return;
					const itemEl = e.target.closest('.item');
					if (itemEl) {
						longPressTimer = setTimeout(() => {
							longPressTimer = null;
							if (!touchMoved) {
								longPressed = true;
								onItemInfo(e, itemEl);
							}
						}, 520);
					}
				},
				{ passive: true }
			);

			content.addEventListener(
				'touchmove',
				e => {
					const t = e.touches && e.touches[0];
					if (t && Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
						touchMoved = true;
						clearLongPress();
					}
				},
				{ passive: true }
			);

			content.addEventListener('touchend', clearLongPress, { passive: true });
			content.addEventListener('touchcancel', clearLongPress, { passive: true });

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
				const item = findItemForRow(itemEl);
				if (!item) {
					return;
				}
				e.stopPropagation();
				const rowMode = itemEl.getAttribute('data-mode') || _mode;

				if (e.target.closest('.row-btn-qty')) {
					executeTransfer(item, rowMode, 'qty');
					return;
				}
				if (e.target.closest('.row-btn-all')) {
					executeTransfer(item, rowMode, 'all');
					return;
				}
				executeTransfer(item, rowMode, 'one');
			});

			content.addEventListener('mouseover', e => {
				if (_isMobile) return;
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					onItemOver(itemEl, root);
				}
			});
			content.addEventListener('mouseout', e => {
				if (_isMobile) return;
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					onItemOut(root);
				}
			});
			content.addEventListener('dragstart', e => {
				if (_isMobile) {
					e.preventDefault();
					return;
				}
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					_justDragged = true;
					onItemDragStart(e, itemEl);
					onItemOut(root);
				}
			});
			content.addEventListener('dragend', e => {
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					onItemDragEnd();
					setTimeout(() => {
						_justDragged = false;
					}, 80);
				}
			});
			content.addEventListener('contextmenu', e => {
				const itemEl = e.target.closest('.item');
				if (itemEl) {
					e.preventDefault();
					onItemInfo(e, itemEl);
				}
			});
		}

		this._host.addEventListener('drop', e => onDrop(e));
		this._host.addEventListener('dragover', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
		});

		this.draggable('.titlebar');

		if (!_resizeBound) {
			_resizeBound = true;
			window.addEventListener('resize', () => {
				if (Component._host && Component._host.style.display !== 'none') {
					positionWindow();
				}
			});
		}

		if (this.ui && typeof this.ui.hide === 'function') {
			this.ui.hide();
		} else {
			this._host.style.display = 'none';
		}
	};

	Component.onAppend = function onAppend() {
		if (this.ui && typeof this.ui.show === 'function') {
			this.ui.show();
		} else {
			this._host.style.display = '';
		}
		_mode = 'withdraw';
		const root = this.getRoot();
		syncActiveTabUI(root);
		positionWindow();
		requestFilter();
	};

	Component.onRemove = function onRemove() {
		const root = this.getRoot();
		const content = root.querySelector('.container .content');
		if (content) {
			content.innerHTML = '';
		}
		_list.length = 0;
		_searchTerm = '';
		_mode = 'withdraw';

		if (_depositRefreshTimer) {
			clearTimeout(_depositRefreshTimer);
			_depositRefreshTimer = null;
		}

		if (!_isMobile && this._host) {
			const top = parseInt(this._host.style.top, 10);
			const left = parseInt(this._host.style.left, 10);
			if (!isNaN(top)) _preferences.y = top;
			if (!isNaN(left)) _preferences.x = left;
			if (content && content.offsetHeight > 0) {
				_preferences.height = Math.min(Math.max(Math.round(content.offsetHeight / 44), 4), 14);
			}
			_preferences.save();
		}

		if (hasFilters) {
			for (const tabId in _openFilters) {
				if (Object.prototype.hasOwnProperty.call(_openFilters, tabId)) {
					_openFilters[tabId].remove();
				}
			}
			_openFilters = {};
		}

		if (hasSearch) {
			const searchInput = root.querySelector('#storage-search-input');
			if (searchInput) {
				searchInput.value = '';
			}
			const clearBtn = root.querySelector('.search-clear');
			if (clearBtn) {
				clearBtn.classList.remove('is-visible');
			}
		}
	};

	Component.setItems = function setItems(items) {
		for (let i = 0, count = items.length; i < count; ++i) {
			_list.push(items[i]);
		}
		requestFilter();
	};

	Component.addItem = function addItem(item) {
		const i = getItemIndexById(item.index);

		if (hasFilters) {
			const itemTab = getItemTab(item);
			if (_openFilters[itemTab]) {
				_openFilters[itemTab].addItem(item);
			}
		}

		if (hasSearch && _openFilters[ItemType.SEARCH] && matchesSearch(item)) {
			_openFilters[ItemType.SEARCH].addItem(item);
		}

		if (i > -1) {
			_list[i].count += item.count;
		} else {
			_list.push(item);
		}

		if (_mode === 'deposit') {
			scheduleDepositRefresh();
		} else {
			requestFilter();
		}
	};

	Component.addItemSub = function addItemSub(item) {
		const root = this.getRoot();
		const content = root && root.querySelector('.container .content');
		if (!content) {
			return true;
		}
		const tab = getItemTab(item);
		if (_searchTerm || tab === _preferences.tab) {
			renderRow(content, item, false);
		}
		return true;
	};

	Component.removeItem = function removeItem(index, count) {
		const i = getItemIndexById(index);
		if (i < 0) {
			return null;
		}

		if (hasFilters) {
			for (const tabId in _openFilters) {
				if (Object.prototype.hasOwnProperty.call(_openFilters, tabId)) {
					_openFilters[tabId].removeItem(index, count);
				}
			}
		}

		const root = this.getRoot();
		let removedItem = _list[i];

		if (_list[i].count) {
			_list[i].count -= count;

			if (_list[i].count > 0) {
				const countEl = root.querySelector(`.item[data-mode="withdraw"][data-index="${index}"] .count`);
				if (countEl) {
					countEl.textContent = _list[i].count;
				}
				if (_list[i].count === 1 && _mode === 'withdraw') {
					requestFilter();
				}
				if (_mode === 'deposit') {
					scheduleDepositRefresh();
				}
				return _list[i];
			}
		}

		_list.splice(i, 1);

		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'none';
		}

		if (_mode === 'deposit') {
			scheduleDepositRefresh();
		} else {
			requestFilter();
		}

		return removedItem;
	};

	Component.setItemInfo = function setItemInfo(current, limit) {
		const root = this.getRoot();
		const currentEl = root.querySelector('.current');
		const limitEl = root.querySelector('.limit');
		if (currentEl) {
			currentEl.textContent = current;
		}
		if (limitEl) {
			limitEl.textContent = limit;
		}
	};

	Component.onKeyDown = function onKeyDown(event) {
		if (this._host.style.display === 'none') {
			return;
		}

		const active = KEYS.getDeepActiveElement ? KEYS.getDeepActiveElement() : document.activeElement;
		if (active && active.id === 'storage-search-input') {
			return;
		}

		if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
			if (typeof Component.onClosePressed === 'function') {
				Component.onClosePressed();
			}
		}

		if (hasSearch && (event.which === KEYS.ENTER || event.key === 'Enter')) {
			if (typeof Component.onEnterPressed === 'function') {
				Component.onEnterPressed();
			}
		}
	};

	if (hasSearch) {
		Component.onSearch = function onSearch() {
			const root = this.getRoot();
			const searchInput = root.querySelector('#storage-search-input');
			if (!searchInput) {
				return;
			}
			_searchTerm = searchInput.value.trim().toLowerCase();
			requestFilter();

			if (_isMobile || !StorageFilter || !_searchTerm) {
				return;
			}

			const filteredItems = _list.filter(matchesSearch);

			if (!_openFilters[ItemType.SEARCH]) {
				const newFilter = new StorageFilter(ItemType.SEARCH);
				_openFilters[ItemType.SEARCH] = newFilter;

				newFilter.onCloseCallback = function () {
					if (_openFilters[ItemType.SEARCH]) {
						delete _openFilters[ItemType.SEARCH];
					}
				};

				newFilter.onTransferItemToOtherUI = function (item, count) {
					Component.transferItemToOtherUI(item, count);
				};

				newFilter.append();
				newFilter.setItems(`Search: ${searchInput.value.trim()}`, filteredItems, ItemType.SEARCH);
			} else {
				_openFilters[ItemType.SEARCH].setItems(`Search: ${searchInput.value.trim()}`, filteredItems, ItemType.SEARCH);
			}
		};
	}

	function onResize(event) {
		if (_isMobile) {
			return;
		}
		if (event) {
			event.preventDefault();
			event.stopPropagation();
		}

		const root = Component.getRoot();
		const content = root.querySelector('.container .content');
		if (!content) {
			return;
		}

		const startY = (event && event.clientY) || Mouse.screen.y;
		const startH = content.offsetHeight;

		const onMove = ev => {
			const curY = ev.clientY || Mouse.screen.y;
			const nextH = Math.min(Math.max(startH + (curY - startY), 176), 540);
			content.style.height = `${Math.round(nextH)}px`;
		};

		const onUp = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
	}

	function resizeHeight(height) {
		height = Math.min(Math.max(height, 4), 14);
		const root = Component.getRoot();
		const content = root.querySelector('.container .content');
		if (content) {
			content.style.height = `${height * 44}px`;
		}
	}

	function onSwitchTab(idx) {
		_preferences.tab = idx;
		const root = Component.getRoot();
		syncActiveTabUI(root);
		requestFilter();
	}

	function onDrop(event) {
		let data;

		try {
			data = JSON.parse(event.dataTransfer.getData('Text'));
		} catch (_e) {
			// Ignore
		}

		event.stopImmediatePropagation();

		if (!data || data.type !== 'item' || (data.from !== 'Inventory' && data.from !== 'CartItems')) {
			return false;
		}

		const item = data.data;

		if (item.count > 1) {
			InputBox.append();
			bringPopupAboveStorage(InputBox);
			InputBox.setType('number', false, item.count);
			InputBox.onSubmitRequest = function OnSubmitRequest(count) {
				InputBox.remove();
				const qty = parseInt(count, 10);
				if (qty > 0) {
					if (data.from === 'CartItems') {
						Component.reqAddItemFromCart(item.index, qty);
					} else {
						Component.reqAddItem(item.index, qty);
					}
					scheduleDepositRefresh();
				}
			};
			return false;
		}

		if (data.from === 'CartItems') {
			Component.reqAddItemFromCart(item.index, 1);
		} else {
			Component.reqAddItem(item.index, 1);
		}
		scheduleDepositRefresh();
		return false;
	}

	function requestFilter() {
		const root = Component.getRoot();
		const content = root && root.querySelector('.container .content');
		if (!content) {
			return;
		}
		content.innerHTML = '';

		const isDeposit = _mode === 'deposit';
		let sourceList = isDeposit
			? getInventoryList().filter(it => it && it.ITID && !(it.equipped > 0) && !(it.WearState > 0))
			: _list;

		let filtered = sourceList.filter(item => {
			if (!item) return false;
			if (_searchTerm) {
				return matchesSearch(item);
			}
			return getItemTab(item) === _preferences.tab;
		});

		if (hasOrderBy) {
			const orderBySelect = root.querySelector('.storage-order-by');
			const orderBy = orderBySelect ? orderBySelect.value : 'BASE';

			if (orderBy === 'UPGRADE' || orderBy === 'DOWNGRADE') {
				filtered = filtered.slice(0);
				filtered.sort((a, b) => {
					const nameA = DB.getItemName(a);
					const nameB = DB.getItemName(b);
					return orderBy === 'UPGRADE' ? nameA.localeCompare(nameB) : nameB.localeCompare(nameA);
				});
			}
		}

		if (filtered.length === 0) {
			const empty = document.createElement('div');
			empty.className = 'storage-empty';
			empty.textContent = _searchTerm
				? 'No matching items found'
				: isDeposit
					? 'No items in this bag tab'
					: 'No items in this storage tab';
			content.appendChild(empty);
			return;
		}

		for (let i = 0, count = filtered.length; i < count; ++i) {
			renderRow(content, filtered[i], isDeposit);
		}
	}

	function matchesSearch(item) {
		return DB.getItemName(item).toLowerCase().includes(_searchTerm);
	}

	function getItemIndexById(index) {
		for (let i = 0, count = _list.length; i < count; ++i) {
			if (_list[i].index === index) {
				return i;
			}
		}
		return -1;
	}

	function onFilterWindowOpen(button) {
		if (!StorageFilter) {
			return;
		}
		const tabId = parseInt(button.getAttribute('data-tab-id'), 10);
		const title = button.getAttribute('data-title') || 'Items';

		button.classList.toggle('active');

		if (_openFilters[tabId]) {
			_openFilters[tabId].remove();
			delete _openFilters[tabId];
			return;
		}

		const filtered_list = _list.filter(item => getItemTab(item) === tabId);

		const newFilter = new StorageFilter(tabId);
		_openFilters[tabId] = newFilter;

		newFilter.onCloseCallback = function () {
			button.classList.remove('active');
			if (_openFilters[tabId]) {
				delete _openFilters[tabId];
			}
		};

		newFilter.onTransferItemToOtherUI = function (item, count) {
			Component.transferItemToOtherUI(item, count);
		};

		newFilter.append();
		newFilter.setItems(title, filtered_list, tabId);
	}

	function onFilterWindowHover(button, root) {
		const title = button.getAttribute('data-title');
		const overlay = root.querySelector('.overlay');
		if (overlay && title) {
			overlay.textContent = `Pop out ${title} window`;
			overlay.style.bottom = '66px';
			overlay.style.top = 'auto';
			overlay.style.left = `${Math.max(8, button.offsetLeft)}px`;
			overlay.style.display = 'block';
		}
	}

	function onFilterWindowHoverOut(root) {
		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'none';
		}
	}

	function onItemOver(itemEl, root) {
		const item = findItemForRow(itemEl);
		if (!item) {
			return;
		}

		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'block';
			overlay.style.bottom = 'auto';
			overlay.style.top = `${Math.max(40, itemEl.offsetTop - 6)}px`;
			overlay.style.left = '44px';
			overlay.textContent = `${DB.getItemName(item)} (${item.count || 1} ea)`;
			overlay.classList.toggle('grey', item.IsIdentified === false);
		}
	}

	function onItemOut(root) {
		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'none';
		}
	}

	function onItemDragStart(event, itemEl) {
		const item = findItemForRow(itemEl);
		if (!item) {
			return;
		}

		const iconEl = itemEl.querySelector('.icon');
		if (iconEl && iconEl.style.backgroundImage) {
			const match = iconEl.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
			if (match && match[1]) {
				const img = new Image();
				if (asyncDragImage) {
					img.decoding = 'async';
				}
				img.src = match[1];
				event.dataTransfer.setDragImage(img, 12, 12);
			}
		}

		event.dataTransfer.setData(
			'Text',
			JSON.stringify(
				(window._OBJ_DRAG_ = {
					type: 'item',
					from: 'Storage',
					data: item
				})
			)
		);
	}

	function onItemDragEnd() {
		delete window._OBJ_DRAG_;
	}

	function onItemInfo(event, itemEl) {
		if (event && typeof event.stopImmediatePropagation === 'function') {
			event.stopImmediatePropagation();
		}

		const item = findItemForRow(itemEl);
		if (!item) {
			return false;
		}

		if (event && event.altKey && event.which === 3) {
			if ((itemEl.getAttribute('data-mode') || _mode) === 'deposit') {
				executeTransfer(item, 'deposit', 'all');
			} else {
				Component.transferItemToOtherUI(item);
			}
			return false;
		}

		if (ItemInfo.uid === item.ITID) {
			ItemInfo.remove();
			return false;
		}

		ItemInfo.append();
		bringPopupAboveStorage(ItemInfo);
		ItemInfo.uid = item.ITID;
		ItemInfo.setItem(item);
		return false;
	}

	Component.transferItemToOtherUI = function transferItemToOtherUI(item, customCount) {
		if (!item) {
			return false;
		}

		const count = customCount && customCount > 0 ? Math.min(customCount, item.count || 1) : item.count || 1;
		const isInventoryOpen = isComponentVisible(Inventory);
		const isCartOpen = isComponentVisible(CartItems);

		if (isCartOpen && !isInventoryOpen) {
			Component.reqMoveItemToCart(item.index, count);
		} else {
			Component.reqRemoveItem(item.index, count);
		}

		return true;
	};

	Component.onClosePressed = function onClosedPressed() {};
	Component.reqAddItem = function reqAddItem() {};
	Component.reqAddItemFromCart = function reqAddItemFromCart() {};
	Component.reqRemoveItem = function reqRemoveItem() {};
	Component.reqMoveItemToCart = function reqMoveItemToCart() {};

	Component.mouseMode = GUIComponent.MouseMode.STOP;

	return UIManager.addComponent(Component);
}