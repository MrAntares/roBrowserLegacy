/**
 * UI/Components/Inventory/InventoryCommon.js
 *
 * Shared factory for the Inventory window versions (V0 - V3).
 * Mobile-optimized with centered layout, live search, one-tap Selected Item Action Bar,
 * and persistent SVG drop-lock toggle.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 * In some cases the client will send packet twice.eg NORMAL_ITEMLIST4; fixit [skybook888]
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import CartItems from 'UI/Components/CartItems/CartItems.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ItemCompare from 'UI/Components/ItemCompare/ItemCompare.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import Storage from 'UI/Components/Storage/Storage.js';
import SwitchEquip from 'UI/Components/SwitchEquip/SwitchEquip.js';
import UIVersionManager from 'UI/UIVersionManager.js';
import Configs from 'Core/Configs.js';
import PACKETVER from 'Network/PacketVerManager.js';
import BasicInfo from 'UI/Components/BasicInfo/BasicInfo.js';
import Refine from 'UI/Components/Refine/Refine.js';
import EnchantGrade from 'UI/Components/EnchantGrade/EnchantGrade.js';
import EnchantUI from 'UI/Components/Enchant/Enchant.js';
import Mail from 'UI/Components/Mail/Mail.js';
import WriteRodex from 'UI/Components/Rodex/WriteRodex.js';
import { attachTouchDrag } from 'UI/TouchDrag.js';
import { transferInventoryItemStack } from './InventoryItemTransfer.js';

function _sanitizeHtml(str) {
	const whitelist = ['font', 'i', 'b'];
	const div = document.createElement('div');
	div.innerHTML = str;
	div.querySelectorAll('*').forEach(el => {
		if (!whitelist.includes(el.tagName.toLowerCase())) {
			el.replaceWith(...el.childNodes);
		}
	});
	return div.innerHTML;
}

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

function bringPopupAboveInventory(comp) {
	if (comp && comp._host) {
		comp._host.style.zIndex = '1030';
	}
}

export function createInventory(config) {
	const {
		name,
		htmlText,
		cssText,
		defaultHeight,
		resizableHeight = false,
		tabSprite = false,
		favoriteTab = false,
		equipSwitch = false,
		enchantGrade = false,
		inventoryExpansion = false,
		refineEnchant = false,
		useHiddenClass = false,
		hostDropPreventDefault = false,
		tabDropPreventDefault = false
	} = config;

	const Component = new GUIComponent(name, cssText);
	Component.render = () => htmlText;

	Component.TAB = {
		USABLE: 0,
		EQUIP: 1,
		ETC: 2,
		FAV: 3
	};

	Component.list = [];
	Component.newItems = [];
	Component.equippedItems = [];
	if (equipSwitch) {
		Component.equipswitchlist = [];
	}

	let _reduced = false;
	let _height = 0;
	let lockOverlayTimeout;
	let _isMobile = false;
	let _selectedIndex = -1;
	let _searchTerm = '';
	let _resizeBound = false;

	const prefDefaults = {
		x: 0,
		y: UIVersionManager.getInventoryVersion() > 0 ? 172 : 120,
		width: 7,
		height: defaultHeight,
		show: false,
		reduce: false,
		tab: Component.TAB.USABLE,
		magnet_top: false,
		magnet_bottom: false,
		magnet_left: true,
		magnet_right: false
	};
	if (favoriteTab) {
		prefDefaults.itemlock = false;
		prefDefaults.itemcomp = true;
		prefDefaults.npcsalelock = false;
	}

	const _preferences = Preferences.get(name, prefDefaults, 1.0);

	if (favoriteTab) {
		Component.itemlock = _preferences.itemlock;
		Component.itemcomp = _preferences.itemcomp;
		Component.npcsalelock = _preferences.npcsalelock;
	}

	function setElHidden(el, hidden) {
		if (!el) {
			return;
		}
		if (useHiddenClass) {
			el.classList.toggle('hidden', hidden);
		} else {
			el.style.display = hidden ? 'none' : '';
		}
	}

	function getTransferTargetLabel() {
		if (Storage && Storage._host && Storage._host.isConnected && Storage._host.style.display !== 'none') {
			return 'Store';
		}
		const npcStore = UIManager.getComponent('NpcStore');
		if (npcStore && npcStore._host && npcStore._host.isConnected && npcStore._host.style.display !== 'none') {
			return 'Sell';
		}
		const trade = UIManager.getComponent('Trade');
		if (trade && trade._host && trade._host.isConnected && trade._host.style.display !== 'none') {
			return 'Trade';
		}
		if (CartItems && CartItems._host && CartItems._host.isConnected && CartItems._host.style.display !== 'none') {
			return 'Cart';
		}
		return '';
	}

	function getPrimaryActionLabel(item) {
		if (!item) {
			return '';
		}
		switch (item.type) {
			case ItemType.HEALING:
			case ItemType.USABLE:
			case ItemType.CASH:
				return 'Use';
			case ItemType.CARD:
				return 'Card';
			case ItemType.WEAPON:
			case ItemType.ARMOR:
			case ItemType.SHADOWGEAR:
			case ItemType.PETARMOR:
			case ItemType.AMMO:
				return item.IsIdentified && !item.IsDamaged ? 'Equip' : '';
			default:
				return '';
		}
	}

	function updateSelectedActionBar() {
		const root = Component.getRoot();
		if (!root) {
			return;
		}
		const bar = root.querySelector('.inv-action-bar');
		if (!bar) {
			return;
		}

		const item = _selectedIndex >= 0 ? Component.getItemByIndex(_selectedIndex) : null;
		const nameEl = bar.querySelector('.inv-action-name');
		const primaryBtn = bar.querySelector('.inv-act-primary');
		const transferBtn = bar.querySelector('.inv-act-transfer');
		const dropBtn = bar.querySelector('.inv-act-drop');
		const infoBtn = bar.querySelector('.inv-act-info');
		const favBtn = bar.querySelector('.inv-act-fav');

		root.querySelectorAll('.content .item.is-selected').forEach(el => {
			if (!item || parseInt(el.getAttribute('data-index'), 10) !== item.index) {
				el.classList.remove('is-selected');
			}
		});

		if (!item) {
			_selectedIndex = -1;
			bar.classList.add('is-empty');
			if (nameEl) nameEl.textContent = 'Tap an item to manage';
			if (primaryBtn) primaryBtn.classList.add('hidden');
			if (transferBtn) transferBtn.classList.add('hidden');
			if (dropBtn) dropBtn.classList.add('hidden');
			if (infoBtn) infoBtn.classList.add('hidden');
			if (favBtn) favBtn.classList.add('hidden');
			return;
		}

		const selectedEl = root.querySelector(`.content .item[data-index="${item.index}"]`);
		if (selectedEl) {
			selectedEl.classList.add('is-selected');
		}

		bar.classList.remove('is-empty');
		if (nameEl) {
			const qtyText = item.count > 1 ? ` ×${item.count}` : '';
			nameEl.textContent = `${DB.getItemName(item)}${qtyText}`;
		}

		const primaryLabel = getPrimaryActionLabel(item);
		if (primaryBtn) {
			primaryBtn.textContent = primaryLabel;
			primaryBtn.classList.toggle('hidden', !primaryLabel);
		}

		const transferLabel = getTransferTargetLabel();
		if (transferBtn) {
			transferBtn.textContent = transferLabel;
			transferBtn.classList.toggle('hidden', !transferLabel);
		}

		if (dropBtn) {
			const isDropLocked = !!(favoriteTab && _preferences.itemlock);
			dropBtn.classList.remove('hidden');
			dropBtn.classList.toggle('is-locked', isDropLocked);
			dropBtn.setAttribute('aria-disabled', String(isDropLocked));
			dropBtn.title = isDropLocked ? 'Drop Lock is ON (Unlock padlock to drop)' : 'Drop Item';
		}

		if (infoBtn) {
			infoBtn.classList.remove('hidden');
		}

		if (favBtn) {
			favBtn.classList.toggle('hidden', !favoriteTab);
			favBtn.classList.toggle('is-fav', !!item.PlaceETCTab);
			favBtn.title = item.PlaceETCTab ? 'Remove from Favorites' : 'Add to Favorites';
		}
	}

	function selectItemByIndex(index) {
		_selectedIndex = index;
		updateSelectedActionBar();
	}

	function openItemInfoForItem(item) {
		if (!item) {
			return;
		}
		if (ItemInfo.uid === item.ITID) {
			ItemInfo.remove();
			if (favoriteTab && ItemCompare.ui) {
				ItemCompare.remove();
			}
			return;
		}

		if (favoriteTab && ItemCompare.ui) {
			ItemCompare.remove();
		}

		ItemInfo.append();
		bringPopupAboveInventory(ItemInfo);
		ItemInfo.uid = item.ITID;
		ItemInfo.setItem(item);

		if (favoriteTab) {
			const compareItem = Equipment.isInEquipList(item.location);
			if (compareItem && Component.itemcomp) {
				ItemCompare.prepare();
				ItemCompare.append();
				bringPopupAboveInventory(ItemCompare);
				ItemCompare.uid = compareItem.ITID;
				ItemCompare.setItem(compareItem);
			}
		}
	}

	function positionWindow() {
		const host = Component._host;
		const root = Component.getRoot();
		const inner = root && root.querySelector(`#${name}`);
		if (!host) {
			return;
		}

		_isMobile = detectMobile();
		if (inner) {
			inner.classList.toggle('is-mobile', _isMobile);
		}
		// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

		if (_isMobile) {
			host.style.width = 'min(92vw, 376px)';
			host.style.height = 'auto';
			Component.magnet.TOP = false;
			Component.magnet.BOTTOM = false;
			Component.magnet.LEFT = false;
			Component.magnet.RIGHT = false;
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
		Component.resize(_preferences.width, _preferences.height);
		const hostRect = host.getBoundingClientRect();
		const w = hostRect.width || 280;
		const h = hostRect.height || 396;
		const maxW = Renderer.width || window.innerWidth;
		const maxH = Renderer.height || window.innerHeight;
		host.style.top = `${Math.min(Math.max(8, _preferences.y), Math.max(8, maxH - h - 8))}px`;
		host.style.left = `${Math.min(Math.max(8, _preferences.x), Math.max(8, maxW - w - 8))}px`;
	}

	function syncDropLockUI(root) {
		if (!root) {
			return;
		}
		const btn = root.querySelector('.item_drop_lock');
		if (!btn) {
			return;
		}
		const locked = !!_preferences.itemlock;
		btn.classList.toggle('is-locked', locked);
		btn.setAttribute('aria-pressed', String(locked));
		btn.title = locked ? 'Drop Lock: ON (Tap to unlock)' : 'Drop Lock: OFF (Tap to lock)';
		btn.innerHTML = locked
			? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'
			: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/></svg>';
		updateSelectedActionBar();
	}

	function isConfirmDropItem(item) {
		if (!item) return false;
		return (
			item.type === ItemType.WEAPON ||
			item.type === ItemType.ARMOR ||
			item.type === ItemType.EQUIP ||
			item.type === ItemType.SHADOWGEAR ||
			item.type === ItemType.PETEGG ||
			item.type === ItemType.PETARMOR ||
			item.type === ItemType.PETEQUIP ||
			item.type === ItemType.CARD
		);
	}

	function sendDropItemPacket(index, count) {
		const qty = parseInt(count, 10);
		if (!qty || qty <= 0) return;

		if (typeof Component.reqDropItem === 'function') {
			Component.reqDropItem(index, qty);
			return;
		}

		const PktClass =
			PACKETVER.value >= 20180307 && PACKET.CZ && PACKET.CZ.ITEM_THROW2
				? PACKET.CZ.ITEM_THROW2
				: PACKET.CZ && PACKET.CZ.ITEM_THROW;
		if (!PktClass) return;

		const pkt = new PktClass();
		pkt.Index = index;
		pkt.count = qty;
		Network.sendPacket(pkt);
	}

	function requestDropSelectedItem(item) {
		if (!item) return;

		if (favoriteTab && _preferences.itemlock) {
			if (ChatBox && typeof ChatBox.addText === 'function') {
				ChatBox.addText(
					'Drop Lock is ON. Tap the padlock icon in Inventory to unlock dropping.',
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
			}
			return;
		}

		if (item.count > 1) {
			InputBox.append();
			bringPopupAboveInventory(InputBox);
			InputBox.setType('number', false, item.count);
			InputBox.onSubmitRequest = function onDropCountSubmit(count) {
				InputBox.remove();
				const qty = Math.min(item.count, parseInt(count, 10) || 0);
				if (qty > 0) {
					sendDropItemPacket(item.index, qty);
				}
			};
			return;
		}

		if (isConfirmDropItem(item)) {
			UIManager.showPromptBox(
				`Drop ${DB.getItemName(item)}?`,
				'ok',
				'cancel',
				() => {
					sendDropItemPacket(item.index, 1);
				}
			);
			return;
		}

		sendDropItemPacket(item.index, 1);
	}

	Component.init = function Init() {
		const root = Component.getRoot();
		const inner = root.querySelector(`#${name}`);

		_isMobile = detectMobile();
		if (inner) {
			inner.classList.toggle('is-mobile', _isMobile);
			inner.addEventListener('wheel', e => e.stopPropagation());
			['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
				inner.addEventListener(evt, e => e.stopPropagation(), { passive: true });
			});
		}

		root.querySelectorAll('.titlebar .base, .footer-tools button, .inv-action-btns button, .tabs button').forEach(
			btn => {
				btn.addEventListener('mousedown', e => e.stopImmediatePropagation());
			}
		);

		const miniBtn = root.querySelector('.titlebar .mini');
		if (miniBtn) {
			miniBtn.addEventListener('click', onToggleReduction);
		}

		const tabButtons = root.querySelectorAll('.tabs button');
		tabButtons.forEach(btn => {
			btn.addEventListener('click', onSwitchTab);
			if (favoriteTab) {
				btn.addEventListener('dragover', e => {
					if (tabDropPreventDefault) {
						e.preventDefault();
					}
					e.stopImmediatePropagation();
				});
				btn.addEventListener('drop', onTabDrop);
			}
		});

		// Live search bar (if present in template)
		const searchInput = root.querySelector('.inv-search-input');
		const searchClear = root.querySelector('.inv-search-clear');
		if (searchInput) {
			const syncSearchClear = () => {
				if (searchClear) {
					searchClear.classList.toggle('is-visible', searchInput.value.length > 0);
				}
			};
			searchInput.addEventListener('input', () => {
				_searchTerm = searchInput.value.trim().toLowerCase();
				syncSearchClear();
				requestFilter();
			});
			searchInput.addEventListener('keydown', e => {
				e.stopPropagation();
				if (e.key === 'Escape' || e.key === 'Enter') {
					searchInput.blur();
				}
			});
			let _savedTopBeforeKb = null;
			const nudgeForKeyboard = open => {
				const host = Component._host;
				const invEl = root.querySelector('#InventoryV3, #InventoryV2, #InventoryV1, #InventoryV0');
				if (!host) return;
				if (open && root.activeElement === searchInput) {
					if (_savedTopBeforeKb === null) {
						_savedTopBeforeKb = host.style.top || '';
					}
					host.style.top = '6px';
					if (invEl && window.visualViewport) {
						invEl.style.maxHeight = `${Math.max(180, Math.floor(window.visualViewport.height - 14))}px`;
					}
				} else if (!open && _savedTopBeforeKb !== null) {
					host.style.top = _savedTopBeforeKb;
					_savedTopBeforeKb = null;
					if (invEl) {
						invEl.style.maxHeight = '';
					}
				}
			};
			searchInput.addEventListener('focus', () => {
				if (window.visualViewport && window.visualViewport.height < window.innerHeight * 0.78) {
					nudgeForKeyboard(true);
				}
			});
			searchInput.addEventListener('blur', () => nudgeForKeyboard(false));
			window.addEventListener('ro:keyboard-toggle', e => nudgeForKeyboard(!!(e && e.detail && e.detail.open)));
			if (searchClear) {
				searchClear.addEventListener('click', e => {
					e.stopPropagation();
					searchInput.value = '';
					_searchTerm = '';
					syncSearchClear();
					requestFilter();
				});
			}
		}

		// Selected Item Action Bar buttons
		const primaryBtn = root.querySelector('.inv-act-primary');
		if (primaryBtn) {
			primaryBtn.addEventListener('click', e => {
				e.stopPropagation();
				const item = Component.getItemByIndex(_selectedIndex);
				if (item) {
					Component.useItem(item);
					onItemOut();
				}
			});
		}

		const transferBtn = root.querySelector('.inv-act-transfer');
		if (transferBtn) {
			transferBtn.addEventListener('click', e => {
				e.stopPropagation();
				const item = Component.getItemByIndex(_selectedIndex);
				if (item) {
					transferItemToOtherUI(item);
				}
			});
		}

		const dropBtn = root.querySelector('.inv-act-drop');
		if (dropBtn) {
			dropBtn.addEventListener('click', e => {
				e.stopPropagation();
				const item = Component.getItemByIndex(_selectedIndex);
				if (item) {
					requestDropSelectedItem(item);
				}
			});
		}

		const infoBtn = root.querySelector('.inv-act-info');
		if (infoBtn) {
			infoBtn.addEventListener('click', e => {
				e.stopPropagation();
				const item = Component.getItemByIndex(_selectedIndex);
				if (item) {
					openItemInfoForItem(item);
				}
			});
		}

		const favBtn = root.querySelector('.inv-act-fav');
		if (favBtn && favoriteTab) {
			favBtn.addEventListener('click', e => {
				e.stopPropagation();
				const item = Component.getItemByIndex(_selectedIndex);
				if (!item) return;
				const pkt = new PACKET.CZ.INVENTORY_TAB();
				pkt.item_index = item.index;
				// Server protocol: 0 adds to Fav tab, 1 removes from Fav tab
				pkt.favorite = item.PlaceETCTab ? 1 : 0;
				Network.sendPacket(pkt);
			});
		}

		const extendBtn = root.querySelector('.footer .extend');
		if (extendBtn) {
			extendBtn.addEventListener('mousedown', onResize);
		}

		const closeBtn = root.querySelector('.titlebar .close');
		if (closeBtn) {
			closeBtn.addEventListener('click', () => {
				Component._host.style.display = 'none';
			});
		}

		this._host.addEventListener('drop', onDrop);
		this._host.addEventListener('dragover', e => {
			e.stopImmediatePropagation();
			if (hostDropPreventDefault) {
				e.preventDefault();
			}
		});

		const content = root.querySelector('.container .content');
		if (content) {
			let lastTapIdx = -1;
			let lastTapTime = 0;

			content.addEventListener('mouseover', e => {
				if (_isMobile) return;
				const item = e.target.closest('.item');
				if (item) {
					onItemOver.call(item, e);
				}
			});
			content.addEventListener('mouseout', e => {
				if (_isMobile) return;
				const item = e.target.closest('.item');
				if (item) {
					onItemOut();
				}
			});
			content.addEventListener('dragstart', e => {
				if (_isMobile) {
					e.preventDefault();
					return;
				}
				const item = e.target.closest('.item');
				if (item) {
					onItemDragStart.call(item, e);
				}
			});
			content.addEventListener('dragend', e => {
				const item = e.target.closest('.item');
				if (item) {
					onItemDragEnd();
				}
			});
			content.addEventListener('contextmenu', e => {
				e.preventDefault();
				const item = e.target.closest('.item');
				if (item) {
					onItemInfo.call(item, e);
				}
			});
			content.addEventListener('dblclick', e => {
				if (_isMobile) {
					return;
				}
				const item = e.target.closest('.item');
				if (item) {
					onItemUsed.call(item, e);
				}
			});
			content.addEventListener('click', e => {
				const itemEl = e.target.closest('.item');
				if (!itemEl) {
					return;
				}

				if (e.shiftKey && e.which === 1) {
					onItemClick.call(itemEl, e);
					return;
				}

				const idx = parseInt(itemEl.getAttribute('data-index'), 10);
				if (isNaN(idx)) {
					return;
				}

				selectItemByIndex(idx);

				if (_isMobile) {
					const now = Date.now();
					if (idx === lastTapIdx && now - lastTapTime <= 340) {
						lastTapIdx = -1;
						lastTapTime = 0;
						onItemUsed.call(itemEl, e);
					} else {
						lastTapIdx = idx;
						lastTapTime = now;
					}
				}
			});

			attachTouchDrag(content, {
				itemSelector: '.item',
				getPayload: itemEl => {
					const item = Component.getItemByIndex(parseInt(itemEl.getAttribute('data-index'), 10));
					return item
						? {
								type: 'item',
								from: 'Inventory',
								data: item
							}
						: null;
				},
				createGhost: itemEl => {
					const icon = itemEl.querySelector('.icon');
					if (icon?.tagName === 'IMG') {
						return icon.cloneNode(true);
					}

					const iconImage = icon?.querySelector('img');
					if (iconImage) {
						return iconImage.cloneNode(true);
					}

					const ghost = document.createElement('div');
					ghost.style.width = '24px';
					ghost.style.height = '24px';
					ghost.style.backgroundImage = icon ? icon.style.backgroundImage : '';
					ghost.style.backgroundRepeat = 'no-repeat';
					ghost.style.backgroundPosition = 'center';
					return ghost;
				}
			});
		}

		const ncnt = root.querySelector('.ncnt');
		if (ncnt) {
			ncnt.textContent = favoriteTab ? '0 / ' : '0';
		}
		const mcnt = root.querySelector('.mcnt');
		if (mcnt) {
			mcnt.textContent = '100';
		}

		this.draggable('.titlebar');

		if (!_resizeBound) {
			_resizeBound = true;
			window.addEventListener('resize', () => {
				if (Component._host && Component._host.style.display !== 'none') {
					positionWindow();
				}
			});
		}

		if (!tabSprite) {
			root.querySelectorAll('.tabs button').forEach(b => b.classList.remove('selected'));
			const allTabs = root.querySelectorAll('.tabs button');
			if (allTabs[_preferences.tab]) {
				allTabs[_preferences.tab].classList.add('selected');
			}
		}

		if (favoriteTab) {
			syncDropLockUI(root);

			const btnComp = root.querySelector('.item_compare');
			if (btnComp) {
				btnComp.style.color = _preferences.itemcomp ? '#38bdf8' : '#cbd5e1';
			}

			const dealOn = root.querySelector('.deallock_on');
			const dealOff = root.querySelector('.deallock_off');
			const onFavTab = _preferences.tab === Component.TAB.FAV;
			setElHidden(dealOn, !(onFavTab && _preferences.npcsalelock));
			setElHidden(dealOff, !(onFavTab && !_preferences.npcsalelock));
			setElHidden(root.querySelector('.sort'), !onFavTab);

			const itemDropLock = root.querySelector('.item_drop_lock');
			if (itemDropLock) {
				itemDropLock.addEventListener('click', onItemLock);
			}
			const itemCompare = root.querySelector('.item_compare');
			if (itemCompare) {
				itemCompare.addEventListener('click', onItemCompare);
			}
			root.querySelectorAll('.deal_lock').forEach(btn => btn.addEventListener('click', onNPCLock));

			const overlayClose = root.querySelector('.lockoverlayclose');
			if (overlayClose) {
				overlayClose.addEventListener('click', () => {
					setElHidden(root.querySelector('.lockoverlaymsg'), true);
					clearTimeout(lockOverlayTimeout);
				});
			}

			const sortBtn = root.querySelector('.sort');
			if (sortBtn) {
				sortBtn.addEventListener('click', () => requestFilter());
			}
		}

		if (inventoryExpansion) {
			const itemExpansion = root.querySelector('.item_expansion');
			if (itemExpansion) {
				itemExpansion.addEventListener('click', onInventoryExpand);
			}
		}
	};

	Component.onAppend = function OnAppend() {
		const root = Component.getRoot();

		if (tabSprite) {
			Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/tab_itm_0' + (_preferences.tab + 1) + '.bmp', data => {
				const tabSpriteEl = root.querySelector('.tab-sprite');
				if (tabSpriteEl) {
					tabSpriteEl.style.backgroundImage = `url("${data}")`;
				}
			});
		}

		positionWindow();
		syncDropLockUI(root);

		if (!_isMobile) {
			this.magnet.TOP = _preferences.magnet_top;
			this.magnet.BOTTOM = _preferences.magnet_bottom;
			this.magnet.LEFT = _preferences.magnet_left;
			this.magnet.RIGHT = _preferences.magnet_right;
		}

		if (root.querySelector('.titlebar .mini')) {
			setReduced(!!_preferences.reduce);
		}

		if (!_preferences.show) {
			this._host.style.display = 'none';
		}
	};

	Component.onRemove = function OnRemove() {
		const root = Component.getRoot();
		const content = root.querySelector('.container .content');
		if (content) {
			content.innerHTML = '';
		}
		this.list.length = 0;
		if (equipSwitch) {
			this.equipswitchlist.length = 0;
		}
		Component.newItems.length = 0;
		_selectedIndex = -1;
		_searchTerm = '';
		const searchInput = root.querySelector('.inv-search-input');
		if (searchInput) {
			searchInput.value = '';
		}
		document.querySelectorAll('.ItemInfo').forEach(el => el.remove());

		_preferences.show = this._host.style.display !== 'none';
		_preferences.reduce = _reduced;

		if (!_isMobile && this._host) {
			const top = parseInt(this._host.style.top, 10);
			const left = parseInt(this._host.style.left, 10);
			if (!isNaN(top)) _preferences.y = top;
			if (!isNaN(left)) _preferences.x = left;
			const hostRect = this._host.getBoundingClientRect();
			if (hostRect.width > 0) {
				_preferences.width = Math.floor((hostRect.width - (23 + 16 + 16 - 30)) / 32);
			}
			if (resizableHeight) {
				_preferences.height = _height;
			}
			_preferences.magnet_top = this.magnet.TOP;
			_preferences.magnet_bottom = this.magnet.BOTTOM;
			_preferences.magnet_left = this.magnet.LEFT;
			_preferences.magnet_right = this.magnet.RIGHT;
		}
		_preferences.save();
	};

	Component.onShortCut = function onShurtCut(key) {
		switch (key.cmd) {
			case 'TOGGLE':
				this.toggle();
				break;
		}
	};

	Component.toggle = function toggle() {
		if (this._host.style.display === 'none') {
			this._host.style.display = '';
			positionWindow();
			syncDropLockUI(Component.getRoot());
			updateSelectedActionBar();
			this.focus();
		} else {
			this._host.dispatchEvent(new Event('mouseleave'));
			this.clearNewItems();
			const root = Component.getRoot();
			root.querySelectorAll('.new_item').forEach(el => {
				el.style.backgroundImage = '';
			});
			this._host.style.display = 'none';
		}

		const basicInfoUI = BasicInfo;
		if (basicInfoUI._host) {
			const changeUI = basicInfoUI.getRoot().querySelector('#item .btn_overlay');
			if (changeUI) {
				changeUI.style.display = 'none';
			}
		}
	};

	Component.clearNewItems = function clearNewItems() {
		this.newItems = [];
	};

	Component.resize = function Resize(width, height) {
		if (_isMobile) {
			return;
		}
		width = Math.min(Math.max(width, 6), 8);

		const root = Component.getRoot();
		const content = root.querySelector('.container .content');
		if (content) {
			content.style.width = `${width * 32}px`;
		}

		if (resizableHeight) {
			_height = Math.min(Math.max(height, 2), 5);
			this._host.style.width = `${27 + 16 + 16 + width * 32}px`;
			this._host.style.height = expandedHeight();
		} else {
			this._host.style.width = `${23 + 16 + 16 + width * 32}px`;
		}

		this.updateScroll();
	};

	Component.updateScroll = function updateScroll() {
		const root = Component.getRoot();
		const hostEl = root.querySelector('.scroll-host');
		if (!hostEl) {
			return;
		}

		const contentEl = root.querySelector('.content');
		let ticker = 0;

		const clamp = () => {
			const maxScroll = Math.max(0, hostEl.scrollHeight - hostEl.clientHeight);

			const lastItem = contentEl ? contentEl.querySelector('.item:last-child') : null;
			if (lastItem) {
				const itemRect = lastItem.getBoundingClientRect();
				const hostRect = hostEl.getBoundingClientRect();

				if (itemRect.bottom < hostRect.bottom && hostEl.scrollTop > 0) {
					hostEl.scrollTop = Math.max(0, hostEl.scrollTop - (hostRect.bottom - itemRect.bottom));
				}
			}

			if (hostEl.scrollTop > maxScroll) {
				hostEl.scrollTop = maxScroll;
			}

			if (hostEl._roScrollbarRestart) {
				hostEl._roScrollbarRestart();
			}

			if (ticker++ < 20) {
				requestAnimationFrame(clamp);
			}
		};
		clamp();
	};

	Component.getItemById = function GetItemById(id) {
		const list = Component.list;
		for (let i = 0, count = list.length; i < count; ++i) {
			if (list[i].ITID === id) {
				return list[i];
			}
		}
		return null;
	};

	Component.getItemByIndex = function getItemByIndex(index) {
		const list = Component.list;
		for (let i = 0, count = list.length; i < count; ++i) {
			if (list[i].index === index) {
				return list[i];
			}
		}
		return null;
	};

	function getItemTab(item) {
		switch (item.type) {
			case ItemType.HEALING:
			case ItemType.USABLE:
			case ItemType.DELAYCONSUME:
			case ItemType.CASH:
				return Component.TAB.USABLE;

			case ItemType.WEAPON:
			case ItemType.ARMOR:
			case ItemType.SHADOWGEAR:
			case ItemType.PETEGG:
			case ItemType.PETARMOR:
				return Component.TAB.EQUIP;

			default:
			case ItemType.ETC:
			case ItemType.CARD:
			case ItemType.AMMO:
				return Component.TAB.ETC;
		}
	}

	Component.setItems = function SetItems(items) {
		const root = Component.getRoot();
		for (let i = 0, count = items.length; i < count; ++i) {
			const object = this.getItemByIndex(items[i].index);
			if (object) {
				this.removeItem(object.index, object.count);
			}
			if (this.addItemSub(items[i])) {
				this.list.push(items[i]);
				const ncnt = root.querySelector('.ncnt');
				if (ncnt) {
					ncnt.textContent = countLabel();
				}
				this.onUpdateItem(items[i].ITID, items[i].count ? items[i].count : 1);
			}
		}
	};

	function countLabel() {
		return Component.list.length + Equipment.getNumber() + (favoriteTab ? ' / ' : '');
	}

	Component.addItem = function AddItem(item) {
		let object = this.getItemByIndex(item.index);
		const root = Component.getRoot();

		const equippedIndex = Component.equippedItems.indexOf(item.index);
		if (equippedIndex !== -1) {
			Component.equippedItems.splice(equippedIndex, 1);
		} else {
			Component.newItems.push(item.index);

			const basicInfoUI = BasicInfo;
			if (basicInfoUI._host) {
				const changeUI = basicInfoUI.getRoot().querySelector('#item .btn_overlay');
				if (changeUI) {
					changeUI.style.display = 'block';
				}
			}
		}

		if (refineEnchant) {
			const hasRefineFlag = Configs.get('enableRefineUI') || PACKETVER.value >= 20161012;
			if (hasRefineFlag && Refine.isRefineOpen()) {
				const refineRoot = Refine._shadow || Refine._host;
				if (refineRoot) {
					const refinecount = refineRoot.querySelector(
						`.materials .item[data-index="${item.ITID}"] .mat_count`
					);
					if (refinecount) {
						const previousData = parseInt(refinecount.textContent.split('/')[0], 10);
						const newCount = previousData + item.count;
						refinecount.textContent = `${newCount}/1`;
					}
				}
			}
		}

		if (object) {
			if (isNaN(object.count)) {
				object.count = 1;
			}
			if (isNaN(item.count)) {
				item.count = 1;
			}
			object.count += item.count;
			const countEl = root.querySelector(`.item[data-index="${item.index}"] .count`);
			if (countEl) {
				countEl.textContent = object.count;
			}
			this.onUpdateItem(object.ITID, object.count);
			if (Component.newItems.indexOf(item.index) === -1) {
				Component.newItems.push(item.index);
			}
			if (getItemTab(item) === _preferences.tab) {
				Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/new_item.bmp', data => {
					const el = root.querySelector(`.item[data-index="${item.index}"] .new_item`);
					if (el) {
						el.style.backgroundImage = `url(${data})`;
					}
				});
			}
			if (object.index === _selectedIndex) {
				updateSelectedActionBar();
			}
			return;
		}

		object = Object.assign({}, item);
		if (this.addItemSub(object)) {
			this.list.push(object);
			const ncnt = root.querySelector('.ncnt');
			if (ncnt) {
				ncnt.textContent = countLabel();
			}
			this.onUpdateItem(object.ITID, object.count);
		}
	};

	Component.isNewItem = function isNewItem(index) {
		return Component.newItems.includes(index);
	};

	Component.addItemSub = function AddItemSub(item) {
		let tab = getItemTab(item);

		if (favoriteTab && item.PlaceETCTab) {
			tab = Component.TAB.FAV;
		}

		if (item.WearState && item.type !== ItemType.AMMO && item.type !== ItemType.CARD) {
			Equipment.equip(item, item.WearState);
			return false;
		}

		const isInSwitchList = equipSwitch
			? Component.equipswitchlist.some(equipItem => equipItem.index === item.index)
			: false;

		if (isInSwitchList) {
			SwitchEquip.equip(item, item.location, true);
		}

		const matchesFilter = _searchTerm
			? DB.getItemName(item).toLowerCase().includes(_searchTerm)
			: tab === _preferences.tab;

		if (matchesFilter) {
			const it = DB.getItemInfo(item.ITID);
			const root = Component.getRoot();
			const content = root.querySelector('.container .content');
			if (!content) {
				return true;
			}

			const isSelected = item.index === _selectedIndex;
			content.insertAdjacentHTML(
				'beforeend',
				`<div class="item${isSelected ? ' is-selected' : ''}" data-index="${item.index}" draggable="${_isMobile ? 'false' : 'true'}">` +
					'<div class="new_item"></div>' +
					'<div class="icon"></div>' +
					(equipSwitch ? '<div class="switch1"></div>' + '<div class="switch2"></div>' : '') +
					(enchantGrade ? '<div class="grade"></div>' : '') +
					`<div class="amount"><span class="count">${item.count || 1}</span></div>` +
					'</div>'
			);

			if (it) {
				const resName = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;
				if (resName) {
					Client.loadFile(`${DB.INTERFACE_PATH}item/${resName}.bmp`, data => {
						const icon = root.querySelector(`.item[data-index="${item.index}"] .icon`);
						if (icon) {
							icon.style.backgroundImage = `url(${data})`;
						}
					});
				}
			}

			if (Component.isNewItem(item.index)) {
				Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/new_item.bmp', data => {
					const el = root.querySelector(`.item[data-index="${item.index}"] .new_item`);
					if (el) {
						el.style.backgroundImage = `url(${data})`;
					}
				});
			} else {
				const el = root.querySelector(`.item[data-index="${item.index}"] .new_item`);
				if (el) {
					el.style.backgroundImage = '';
				}
			}

			if (isInSwitchList) {
				Client.loadFile(DB.INTERFACE_PATH + 'swap_equipment/bg_change.bmp', data => {
					const el = root.querySelector(`.item[data-index="${item.index}"] .switch1`);
					if (el) {
						el.style.backgroundImage = `url(${data})`;
					}
				});
				Client.loadFile(DB.INTERFACE_PATH + 'swap_equipment/ico_change.bmp', data => {
					const el = root.querySelector(`.item[data-index="${item.index}"] .switch2`);
					if (el) {
						el.style.backgroundImage = `url(${data})`;
					}
				});
			}

			if (enchantGrade && item.enchantgrade) {
				Client.loadFile(DB.INTERFACE_PATH + 'grade_enchant/grade_icon' + item.enchantgrade + '.bmp', data => {
					const el = root.querySelector(`.item[data-index="${item.index}"] .grade`);
					if (el) {
						el.style.backgroundImage = `url(${data})`;
					}
				});
			}
		}

		return true;
	};

	if (equipSwitch) {
		Component.isInEquipSwitchList = function (location) {
			return this.equipswitchlist.some(existingItem => (existingItem.location & location) !== 0);
		};
	}

	Component.removeItem = function RemoveItem(index, count) {
		const item = this.getItemByIndex(index);
		const root = Component.getRoot();

		if (!item || count <= 0) {
			return null;
		}

		if (item.count > count) {
			item.count -= count;
			const countEl = root.querySelector(`.item[data-index="${item.index}"] .count`);
			if (countEl) {
				countEl.textContent = item.count;
			}
			this.onUpdateItem(item.ITID, item.count);
			if (item.index === _selectedIndex) {
				updateSelectedActionBar();
			}
			return item;
		}

		this.list.splice(this.list.indexOf(item), 1);
		const el = root.querySelector(`.item[data-index="${item.index}"]`);
		if (el) {
			el.remove();
		}
		const ncnt = root.querySelector('.ncnt');
		if (ncnt) {
			ncnt.textContent = countLabel();
		}
		this.onUpdateItem(item.ITID, 0);

		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'none';
		}

		if (item.index === _selectedIndex) {
			_selectedIndex = -1;
			updateSelectedActionBar();
		}

		return item;
	};

	Component.updateItem = function UpdateItem(index, count) {
		const item = this.getItemByIndex(index);
		if (!item) {
			return;
		}

		item.count = count;
		const root = Component.getRoot();

		if (item.count > 0) {
			const countEl = root.querySelector(`.item[data-index="${item.index}"] .count`);
			if (countEl) {
				countEl.textContent = item.count;
			}
			this.onUpdateItem(item.ITID, item.count);
			if (item.index === _selectedIndex) {
				updateSelectedActionBar();
			}
			return;
		}

		this.list.splice(this.list.indexOf(item), 1);
		const el = root.querySelector(`.item[data-index="${item.index}"]`);
		if (el) {
			el.remove();
		}
		const ncnt = root.querySelector('.ncnt');
		if (ncnt) {
			ncnt.textContent = countLabel();
		}
		this.onUpdateItem(item.ITID, 0);

		if (item.index === _selectedIndex) {
			_selectedIndex = -1;
			updateSelectedActionBar();
		}

		this.updateScroll();
	};

	Component.useItem = function UseItem(item) {
		switch (item.type) {
			case ItemType.HEALING:
			case ItemType.USABLE:
			case ItemType.CASH:
				Component.onUseItem(item.index);
				break;
			case ItemType.CARD:
				Component.onUseCard(item.index);
				break;
			case ItemType.DELAYCONSUME:
				break;
			case ItemType.WEAPON:
			case ItemType.ARMOR:
			case ItemType.SHADOWGEAR:
				if (refineEnchant) {
					const hasRefineFlag = Configs.get('enableRefineUI') || PACKETVER.value >= 20161012;
					const hasEnchantGradeFlag = PACKETVER.value >= 20200916;
					const hasEnchantFlag = PACKETVER.value >= 20211103;

					if (hasRefineFlag && Refine.isRefineOpen()) {
						Refine.onRequestItemRefine(item);
						break;
					}
					if (hasEnchantGradeFlag && EnchantGrade.isEnchantGradeOpen()) {
						EnchantGrade.onRequestItemEnchantGrade(item);
						break;
					}
					if (hasEnchantFlag && EnchantUI.isEnchantOpen()) {
						EnchantUI.onRequestItemEnchant(item);
						break;
					}
				}
			// falls through
			case ItemType.PETARMOR:
			case ItemType.AMMO:
				if (item.IsIdentified && !item.IsDamaged) {
					Component.onEquipItem(item.index, item.location);
				}
				break;
		}
	};

	function onResize() {
		if (_isMobile) {
			return;
		}
		const top = Component._host.offsetTop;
		const left = Component._host.offsetLeft;
		let lastWidth = 0;
		let lastHeight = 0;

		function resizing() {
			const extraX = 23 + 16 + 16 - 30;

			let w = Math.floor((Mouse.screen.x - left - extraX) / 32);
			w = Math.min(Math.max(w, 6), resizableHeight ? 8 : 9);

			if (resizableHeight) {
				const extraY = 31 + 19 - 30;
				let h = Math.floor((Mouse.screen.y - top - extraY) / 32);
				h = Math.min(Math.max(h, 2), 5);

				if (w === lastWidth && h === lastHeight) {
					return;
				}

				Component.resize(w, h);
				lastWidth = w;
				lastHeight = h;
			} else {
				if (w === lastWidth) {
					return;
				}

				Component.resize(w);
				lastWidth = w;
			}
		}

		const _Interval = setInterval(resizing, 30);

		const onMouseUp = event => {
			if (event.which === 1) {
				clearInterval(_Interval);
				window.removeEventListener('mouseup', onMouseUp);
			}
		};
		window.addEventListener('mouseup', onMouseUp);
	}

	function onSwitchTab() {
		const root = Component.getRoot();
		const buttons = root.querySelectorAll('.tabs button');
		const idx = Array.from(buttons).indexOf(this);
		_preferences.tab = parseInt(idx, 10);

		if (tabSprite) {
			Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/tab_itm_0' + (idx + 1) + '.bmp', data => {
				const tabSpriteEl = root.querySelector('.tab-sprite');
				if (tabSpriteEl) {
					tabSpriteEl.style.backgroundImage = `url("${data}")`;
				}
				requestFilter();
			});
			return;
		}

		requestFilter();

		buttons.forEach(b => b.classList.remove('selected'));
		this.classList.add('selected');

		if (favoriteTab) {
			const dealOn = root.querySelector('.deallock_on');
			const dealOff = root.querySelector('.deallock_off');
			const lockOverlay = root.querySelector('.lockoverlay');
			const lockMsg = root.querySelector('.lockoverlaymsg');
			const sort = root.querySelector('.sort');
			const onFavTab = _preferences.tab === Component.TAB.FAV;

			setElHidden(dealOn, !(onFavTab && _preferences.npcsalelock));
			setElHidden(dealOff, !(onFavTab && !_preferences.npcsalelock));
			setElHidden(lockOverlay, !(onFavTab && _preferences.npcsalelock));
			setElHidden(lockMsg, true);
			setElHidden(sort, !onFavTab);
		}
	}

	function onToggleReduction() {
		setReduced(!_reduced);
	}

	function setReduced(reduced) {
		const panel = Component.getRoot().querySelector('.panel');

		_reduced = reduced;
		if (panel) {
			panel.style.display = reduced ? 'none' : 'flex';
		}
		Component._host.style.height = reduced ? '36px' : expandedHeight();
	}

	function expandedHeight() {
		return resizableHeight ? `${31 + 4 + 27 + _height * 32}px` : '';
	}

	function requestFilter() {
		const root = Component.getRoot();
		const host = root.querySelector('.scroll-host');
		if (host) {
			host.scrollTop = 0;
		}

		const content = root.querySelector('.container .content');
		if (content) {
			content.innerHTML = '';
		}

		const list = Component.list;
		for (let i = 0, count = list.length; i < count; ++i) {
			Component.addItemSub(list[i]);
		}

		updateSelectedActionBar();
		Component.updateScroll();
	}

	function onDrop(event) {
		let item, data;
		event.stopImmediatePropagation();

		try {
			data = JSON.parse(event.dataTransfer.getData('Text'));
			item = data.data;
		} catch (_e) {
			return false;
		}

		if (
			data.type !== 'item' ||
			(data.from !== 'Storage' && data.from !== 'CartItems' && data.from !== 'Mail' && data.from !== 'WriteRodex')
		) {
			return false;
		}

		if (item.count > 1) {
			InputBox.append();
			bringPopupAboveInventory(InputBox);
			InputBox.setType('number', false, item.count);

			InputBox.onSubmitRequest = function OnSubmitRequest(count) {
				InputBox.remove();

				switch (data.from) {
					case 'Storage':
						Storage.reqRemoveItem(item.index, parseInt(count, 10));
						break;
					case 'CartItems':
						CartItems.reqRemoveItem(item.index, parseInt(count, 10));
						break;
					case 'Mail':
						Mail.reqRemoveItem(item.index, parseInt(count, 10));
						break;
					case 'WriteRodex':
						WriteRodex.requestRemoveItemRodex(item.index, parseInt(count, 10));
						break;
				}
			};
			return false;
		}

		switch (data.from) {
			case 'Storage':
				Storage.reqRemoveItem(item.index, 1);
				break;
			case 'CartItems':
				CartItems.reqRemoveItem(item.index, 1);
				break;
			case 'Mail':
				Mail.reqRemoveItem(item.index, 1);
				break;
			case 'WriteRodex':
				WriteRodex.requestRemoveItemRodex(item.index, 1);
				break;
		}

		return false;
	}

	function onItemOver(_e) {
		const idx = parseInt(this.getAttribute('data-index'), 10);
		const item = Component.getItemByIndex(idx);

		if (!item) {
			return;
		}

		let quantity = ' ea';
		if (
			item.Options &&
			(item.type === ItemType.WEAPON || item.type === ItemType.ARMOR || item.type === ItemType.SHADOWGEAR) &&
			item.Options.filter(Option => Option.index !== 0).length > 0
		) {
			quantity = ' Quantity';
		}

		const root = Component.getRoot();
		const overlay = root.querySelector('.overlay');
		const rootEl = root.querySelector(`#${name}`) || root;
		const itemRect = this.getBoundingClientRect();
		const rootRect = rootEl.getBoundingClientRect();

		if (overlay) {
			overlay.style.display = 'block';
			overlay.style.top = `${itemRect.top - rootRect.top}px`;
			overlay.style.left = `${itemRect.left - rootRect.left + 35}px`;
			overlay.innerHTML = _sanitizeHtml(`${DB.getItemName(item)}: ${item.count || 1}${quantity}`);

			if (item.IsIdentified) {
				overlay.classList.remove('grey');
			} else {
				overlay.classList.add('grey');
			}
		}
	}

	function onItemOut() {
		const root = Component.getRoot();
		const overlay = root.querySelector('.overlay');
		if (overlay) {
			overlay.style.display = 'none';
		}
	}

	function onItemDragStart(event) {
		const index = parseInt(this.getAttribute('data-index'), 10);
		const item = Component.getItemByIndex(index);

		if (!item) {
			return;
		}

		const img = new Image();
		const iconEl = this.querySelector('.icon');
		const url = iconEl ? iconEl.style.backgroundImage.match(/\((.*?)\)/)?.[1]?.replace(/('|")/g, '') : '';
		img.decoding = 'async';
		img.src = url || '';

		event.dataTransfer.setDragImage(img, 12, 12);
		event.dataTransfer.setData(
			'Text',
			JSON.stringify(
				(window._OBJ_DRAG_ = {
					type: 'item',
					from: 'Inventory',
					data: item
				})
			)
		);

		onItemOut();
	}

	function onItemDragEnd() {
		delete window._OBJ_DRAG_;
	}

	function onItemInfo(event) {
		event.stopImmediatePropagation();

		const index = parseInt(this.getAttribute('data-index'), 10);
		const item = Component.getItemByIndex(index);

		if (!item) {
			return false;
		}

		if (event.altKey && event.which === 3) {
			event.stopImmediatePropagation();
			transferItemToOtherUI(item);
			return false;
		}

		openItemInfoForItem(item);
		return false;
	}

	function transferItemToOtherUI(item) {
		if (transferInventoryItemStack(item, UIManager.components)) {
			return true;
		}

		const storageUI = Storage;
		const isStorageOpen = storageUI._host
			? storageUI._host.isConnected && storageUI._host.style.display !== 'none'
			: false;
		const isCartOpen = CartItems._host
			? CartItems._host.isConnected && CartItems._host.style.display !== 'none'
			: false;

		if (!item) {
			return false;
		}

		const count = item.count || 1;

		if (isStorageOpen) {
			Storage.reqAddItem(item.index, count);
		} else if (isCartOpen) {
			Component.reqMoveItemToCart(item.index, count);
		}

		return true;
	}

	function onItemUsed(event) {
		const index = parseInt(this.getAttribute('data-index'), 10);
		const item = Component.getItemByIndex(index);

		if (item) {
			Component.useItem(item);
			onItemOut();
		}

		event.stopImmediatePropagation();
		event.preventDefault();
	}

	function onItemClick(event) {
		if (event.shiftKey && event.which === 1) {
			const idx = parseInt(this.getAttribute('data-index'), 10);
			const item = Component.getItemByIndex(idx);
			if (!item) {
				return false;
			}

			item.name = DB.getItemName(item);
			const link =
				'<span data-item="' +
				DB.createItemLink(item) +
				'" class="item-link" style="color:#A9B95F;">&lt;' +
				item.name +
				'&gt;</span>';

			const chatRoot = ChatBox._shadow || ChatBox._host || document;
			const msgBox = chatRoot.querySelector('.input-chatbox');
			if (msgBox) {
				msgBox.innerHTML += link + ' ';
				msgBox.focus();
			}

			event.stopImmediatePropagation();
		}

		return false;
	}

	function onTabDrop(event) {
		let item, data;
		event.stopImmediatePropagation();

		try {
			data = JSON.parse(event.dataTransfer.getData('Text'));
			item = data.data;
		} catch (_e) {
			return false;
		}

		if (data.type !== 'item' || !item) {
			return false;
		}

		const targetTab = event.target.getAttribute('data-tab');
		const itemfav = targetTab === 'fav' ? 0 : 1;

		const pkt = new PACKET.CZ.INVENTORY_TAB();
		pkt.item_index = item.index;
		pkt.favorite = itemfav;
		Network.sendPacket(pkt);
	}

	if (favoriteTab) {
		Component.updatePlaceETCTab = function (itemIndex, newValue) {
			const item = Component.getItemByIndex(itemIndex);
			if (!item) {
				return;
			}

			if (newValue) {
				let favoriteval;
				switch (item.type) {
					case ItemType.HEALING:
					case ItemType.USABLE:
					case ItemType.DELAYCONSUME:
					case ItemType.CASH:
					case ItemType.ETC:
					case ItemType.CARD:
					case ItemType.AMMO:
						favoriteval = 2;
						break;
					case ItemType.WEAPON:
					case ItemType.ARMOR:
					case ItemType.SHADOWGEAR:
					case ItemType.PETEGG:
					case ItemType.PETARMOR:
						favoriteval = 4;
						break;
					default:
						break;
				}
				item.PlaceETCTab = favoriteval;
			} else {
				item.PlaceETCTab = newValue;
			}

			requestFilter();
		};
	}

	function onItemLock(e) {
		if (e) {
			e.preventDefault();
			e.stopPropagation();
		}
		_preferences.itemlock = !_preferences.itemlock;
		Component.itemlock = _preferences.itemlock;
		_preferences.save();
		syncDropLockUI(Component.getRoot());
	}

	function onItemCompare(e) {
		if (e) {
			e.stopPropagation();
		}
		_preferences.itemcomp = !_preferences.itemcomp;
		Component.itemcomp = _preferences.itemcomp;
		_preferences.save();

		const root = Component.getRoot();
		const btn = root.querySelector('.item_compare');
		if (btn) {
			btn.style.color = _preferences.itemcomp ? '#38bdf8' : '#cbd5e1';
		}
	}

	function onNPCLock(e) {
		if (e) {
			e.stopPropagation();
		}
		_preferences.npcsalelock = !_preferences.npcsalelock;
		Component.npcsalelock = _preferences.npcsalelock;
		_preferences.save();

		const root = Component.getRoot();
		const dealOn = root.querySelector('.deallock_on');
		const dealOff = root.querySelector('.deallock_off');
		const lockOverlay = root.querySelector('.lockoverlay');
		const lockMsg = root.querySelector('.lockoverlaymsg');

		setElHidden(dealOn, !_preferences.npcsalelock);
		setElHidden(dealOff, _preferences.npcsalelock);

		if (_preferences.npcsalelock) {
			setElHidden(lockOverlay, false);
			setElHidden(lockMsg, false);

			lockOverlayTimeout = setTimeout(() => {
				setElHidden(root.querySelector('.lockoverlaymsg'), true);
			}, 3000);
		} else {
			setElHidden(lockOverlay, true);
			setElHidden(lockMsg, true);
		}
	}

	if (equipSwitch) {
		Component.addItemtoSwitch = function (index) {
			const item = this.getItemByIndex(index);
			if (!item) {
				console.warn(`Item with index ${index} not found in inventory.`);
				return;
			}

			const existingItemIndex = this.equipswitchlist.findIndex(
				existingItem => existingItem.location === item.location
			);

			if (existingItemIndex > -1) {
				const existingItem = this.equipswitchlist[existingItemIndex];
				SwitchEquip.unEquip(existingItem.index, existingItem.location);
				this.equipswitchlist.splice(existingItemIndex, 1);
			}

			this.equipswitchlist.push(item);

			const root = Component.getRoot();
			Client.loadFile(DB.INTERFACE_PATH + 'swap_equipment/bg_change.bmp', data => {
				const el = root.querySelector(`.item[data-index="${item.index}"] .switch1`);
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});
			Client.loadFile(DB.INTERFACE_PATH + 'swap_equipment/ico_change.bmp', data => {
				const el = root.querySelector(`.item[data-index="${item.index}"] .switch2`);
				if (el) {
					el.style.backgroundImage = `url(${data})`;
				}
			});

			SwitchEquip.equip(item, item.location, true);
			ChatBox.addText(DB.getItemName(item) + ' ' + DB.getMessage(3143), ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);
		};

		Component.removeItemFromSwitch = function (index) {
			const item = this.getItemByIndex(index);
			if (!item) {
				console.warn(`Item with index ${index} not found in inventory.`);
				return;
			}

			const existingItemIndex = this.equipswitchlist.findIndex(existingItem => existingItem.index === item.index);

			if (existingItemIndex > -1) {
				const root = Component.getRoot();
				const sw1 = root.querySelector(`.item[data-index="${item.index}"] .switch1`);
				if (sw1) {
					sw1.style.backgroundImage = 'none';
				}
				const sw2 = root.querySelector(`.item[data-index="${item.index}"] .switch2`);
				if (sw2) {
					sw2.style.backgroundImage = 'none';
				}

				SwitchEquip.unEquip(item.index, item.location);
				this.equipswitchlist.splice(existingItemIndex, 1);

				ChatBox.addText(
					DB.getItemName(item) + ' ' + DB.getMessage(3144),
					ChatBox.TYPE.BLUE,
					ChatBox.FILTER.ITEM
				);

				Equipment.equipItemsToSwitch();
				Component.equipAllFromSwitchList();
			}
		};

		Component.equipAllFromSwitchList = function equipAllFromSwitchList() {
			const equipSwitchList = Component.equipswitchlist;
			for (let i = 0; i < equipSwitchList.length; i++) {
				const item = equipSwitchList[i];
				if (item) {
					SwitchEquip.equip(item, item.location, true);
				}
			}
		};
	}

	function onInventoryExpand() {
		const itemIds = [25791, 25792, 25793];
		let itemforexpand = null;

		for (let i = 0; i < itemIds.length; i++) {
			itemforexpand = Component.getItemById(itemIds[i]);
			if (itemforexpand) {
				break;
			}
		}

		if (!itemforexpand) {
			ChatBox.addText(DB.getMessage(3564), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			return false;
		}

		const pkt = new PACKET.CZ.REQ_OPEN_MSGBOX_EXTEND_BODYITEM_SIZE();
		Network.sendPacket(pkt);
	}

	if (inventoryExpansion) {
		const onRequestInventoryExpandResult = function onRequestInventoryExpandResult(pkt) {
			if (pkt) {
				switch (pkt.result) {
					case 0: {
						const item = Component.getItemById(pkt.itemId);
						if (!item) {
							return false;
						}

						const itemname = DB.getItemName(item);
						const root = Component.getRoot();
						const mcntEl = root.querySelector('.mcnt');
						const currentlimit = mcntEl ? parseInt(mcntEl.textContent, 10) : 100;
						const newlimit = currentlimit + 10;

						UIManager.showPromptBox(
							DB.getMessage(3561)
								.replace('%s', itemname)
								.replace('%d', currentlimit)
								.replace('%d', newlimit),
							'ok',
							'cancel',
							InventoryExpandReq,
							InventoryExpandCancel
						);
						break;
					}
					case 1:
						ChatBox.addText(DB.getMessage(3562), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 2:
						ChatBox.addText(DB.getMessage(3563), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 3:
						ChatBox.addText(DB.getMessage(3564), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 4:
						ChatBox.addText(DB.getMessage(3565), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					default:
						break;
				}
			}
		};

		function InventoryExpandReq() {
			const pkt = new PACKET.CZ.REQ_EXTEND_BODYITEM_SIZE();
			Network.sendPacket(pkt);
		}

		function InventoryExpandCancel() {
			const pkt = new PACKET.CZ.CLOSE_MSGBOX_EXTEND_BODYITEM_SIZE();
			Network.sendPacket(pkt);
		}

		const onFinalReqInventoryExpandResult = function onFinalReqInventoryExpandResult(pkt) {
			if (pkt) {
				switch (pkt.result) {
					case 0:
						ChatBox.addText(DB.getMessage(3566), ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 1:
						ChatBox.addText(DB.getMessage(3562), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 2:
						ChatBox.addText(DB.getMessage(3563), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 3:
						ChatBox.addText(DB.getMessage(3564), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					case 4:
						ChatBox.addText(DB.getMessage(3565), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
						break;
					default:
						break;
				}
			}
		};

		Network.hookPacket(PACKET.ZC.ACK_OPEN_MSGBOX_EXTEND_BODYITEM_SIZE, onRequestInventoryExpandResult);
		Network.hookPacket(PACKET.ZC.ACK_EXTEND_BODYITEM_SIZE, onFinalReqInventoryExpandResult);
	}

	Component.onUseItem = function OnUseItem(/* index */) {};
	Component.onUseCard = function onUseCard(/* index */) {};
	Component.onEquipItem = function OnEquipItem(/* index, location */) {};
	Component.onUpdateItem = function OnUpdateItem(/* index, amount */) {};
	Component.reqMoveItemToCart = function reqMoveItemToCart(/* index, amount */) {};

	return UIManager.addComponent(Component);
}