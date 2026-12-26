/**
 * UI/Components/CashShop/CashShop.js
 *
 * CashShop windows (Mobile-Responsive Landscape & Portrait + Above-HUD Layering)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Stephen-A
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import KEYS from 'Controls/KeyEventHandler.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Renderer from 'Renderer/Renderer.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './CashShop.html?raw';
import cssText from './CashShop.css?raw';
import whenDrawn from 'UI/WhenDrawn.js';

const CashShop = new GUIComponent('CashShop', cssText);

CashShop.list = [];

const _preferences = Preferences.get(
	'CashShop',
	{
		x: 80,
		y: 100,
		magnet_top: false,
		magnet_bottom: false,
		magnet_left: false,
		magnet_right: false
	},
	1.0
);

CashShop.cashShopListItem = [];
CashShop.csListItemSearchResult = [];
CashShop.cashShopBannerTable = [];
CashShop.activeCashMenu = 0;
CashShop.cashPoint = 0;
CashShop.kafraPoints = 0;
CashShop.cartItem = [];
CashShop.cartItemTotalPrice = 0;
CashShop.totalActiveCategory = 3;

CashShop.pageOffset = 1;
CashShop.pageLimit = 9;
CashShop.currentPage = 1;
CashShop.totalPage = 0;
CashShop.isFirstPage = true;
CashShop.isLastPage = false;
CashShop.cartItemLen = 0;
CashShop.checkCartItemLen = 0;
CashShop.pageEnd = 9;
CashShop.isSearch = false;

CashShop.bannerInterval = null;
CashShop.currentBannerIndex = 0;
CashShop.bannerRotationTime = 5000;
CashShop.captureKeyEvents = true;

let _isMobile = false;
let _resizeBound = false;

function _root() {
	return CashShop._shadow || CashShop._host;
}

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024 ||
		window.innerHeight <= 600
	);
}

function bringPopupAboveCashShop(comp) {
	if (comp && comp._host) {
		comp._host.style.zIndex = '1035';
	}
}

function showShopMessage(text) {
	const popup = UIManager.showMessageBox(text, 'ok');
	bringPopupAboveCashShop(popup);
}

function positionWindow() {
	const host = CashShop._host;
	const root = _root();
	const wrapper = root && root.querySelector('#CashShop');
	if (!host || !wrapper) {
		return;
	}

	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	_isMobile = detectMobile();
	const isPortrait = viewH > viewW;

	wrapper.classList.toggle('is-mobile', _isMobile);
	wrapper.classList.toggle('is-portrait', _isMobile && isPortrait);
	if (!isPortrait) {
		wrapper.classList.remove('show-cart');
		syncMobileCartToggle();
	}

	// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

	if (_isMobile) {
		const wPx = isPortrait ? Math.min(Math.round(viewW * 0.94), 400) : Math.min(Math.round(viewW * 0.94), 660);
		const hPx = isPortrait ? Math.min(Math.round(viewH * 0.84), 600) : Math.min(Math.round(viewH * 0.92), 450);
		host.style.width = `${wPx}px`;
		host.style.height = `${hPx}px`;
		host.style.transform = '';
		const maxL = Math.max(4, viewW - wPx - 4);
		const maxT = Math.max(4, viewH - hPx - 4);
		const hasSaved = _preferences.mobileUserMoved && typeof _preferences.mx === 'number' && typeof _preferences.my === 'number';
		const leftPx = hasSaved ? Math.min(Math.max(4, _preferences.mx), maxL) : Math.max(4, Math.round((viewW - wPx) / 2));
		const topPx = hasSaved ? Math.min(Math.max(4, _preferences.my), maxT) : Math.max(4, Math.round((viewH - hPx) / 2));
		host.style.left = `${leftPx}px`;
		host.style.top = `${topPx}px`;
		CashShop.magnet.TOP = false;
		CashShop.magnet.BOTTOM = false;
		CashShop.magnet.LEFT = false;
		CashShop.magnet.RIGHT = false;
		return;
	}

	host.style.width = '730px';
	host.style.height = '550px';
	host.style.transform = '';

	const hostWidth = host.offsetWidth || 730;
	const hostHeight = host.offsetHeight || 550;
	const maxLeft = Math.max(8, viewW - hostWidth - 8);
	const maxTop = Math.max(8, viewH - hostHeight - 8);
	host.style.top = `${Math.min(Math.max(8, _preferences.y), maxTop)}px`;
	host.style.left = `${Math.min(Math.max(8, _preferences.x), maxLeft)}px`;
}

function syncMobileCartToggle() {
	const root = _root();
	if (!root) {
		return;
	}
	const wrapper = root.querySelector('#CashShop');
	const btn = root.querySelector('.mobile-cart-toggle');
	const label = root.querySelector('.mobile-cart-label');
	const badge = root.querySelector('.mobile-cart-badge');

	const totalQty = CashShop.cartItem.reduce((sum, item) => sum + (item.amount || 1), 0);
	if (badge) {
		badge.textContent = String(totalQty);
	}
	const showingCart = !!(wrapper && wrapper.classList.contains('show-cart'));
	if (btn) {
		btn.classList.toggle('is-active', showingCart);
	}
	if (label) {
		label.textContent = showingCart ? 'Shop' : 'Cart';
	}
}

function _processContent(container) {
	const selector = '[data-background],[data-hover],[data-down],[data-active],[data-text],[data-preload]';
	if (container.matches && container.matches(selector)) {
		GUIComponent.processDataAttrs(container);
	}
	container.querySelectorAll(selector).forEach(node => GUIComponent.processDataAttrs(node));
}

CashShop.render = () => htmlText;

CashShop.init = function init() {
	const root = _root();
	const wrapper = root.querySelector('#CashShop');

	_isMobile = detectMobile();
	if (wrapper) {
		wrapper.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			wrapper.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const baseBtns = root.querySelectorAll('.titlebar .base, .mobile-cart-toggle');
	baseBtns.forEach(btn => {
		btn.addEventListener('mousedown', e => e.stopImmediatePropagation());
	});

	const closeBtn = root.querySelector('.titlebar .close');
	if (closeBtn) {
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			const pkt = new PACKET.CZ.CASH_SHOP_CLOSE();
			Network.sendPacket(pkt);
			CashShop.remove();
		});
	}

	const mobileCartToggle = root.querySelector('.mobile-cart-toggle');
	if (mobileCartToggle && wrapper) {
		mobileCartToggle.addEventListener('click', e => {
			e.stopPropagation();
			wrapper.classList.toggle('show-cart');
			syncMobileCartToggle();
		});
	}

	const titlebar = root.querySelector('.titlebar');
	if (titlebar) {
		let activeId = null;
		let startX = 0;
		let startY = 0;
		let origLeft = 0;
		let origTop = 0;
		let moved = false;

		titlebar.addEventListener('pointerdown', e => {
			if (e.button !== undefined && e.button !== 0) return;
			if (e.target && e.target.closest('button, .base, .close, .mobile-cart-toggle')) return;
			e.preventDefault();
			e.stopPropagation();
			activeId = e.pointerId;
			moved = false;
			const rect = CashShop._host.getBoundingClientRect();
			origLeft = rect.left;
			origTop = rect.top;
			startX = e.clientX;
			startY = e.clientY;
			CashShop._host.style.transform = '';
			try { titlebar.setPointerCapture(e.pointerId); } catch (_err) {}
			CashShop.focus();
		});

		titlebar.addEventListener('pointermove', e => {
			if (activeId !== e.pointerId) return;
			e.preventDefault();
			e.stopPropagation();
			moved = true;
			const viewW = Renderer.width || window.innerWidth;
			const viewH = Renderer.height || window.innerHeight;
			const w = CashShop._host.offsetWidth || 400;
			const h = CashShop._host.offsetHeight || 350;
			const nextLeft = Math.max(4, Math.min(viewW - w - 4, origLeft + (e.clientX - startX)));
			const nextTop = Math.max(4, Math.min(viewH - h - 4, origTop + (e.clientY - startY)));
			CashShop._host.style.left = `${Math.round(nextLeft)}px`;
			CashShop._host.style.top = `${Math.round(nextTop)}px`;
		});

		const finishCsDrag = e => {
			if (activeId !== e.pointerId) return;
			activeId = null;
			try { titlebar.releasePointerCapture(e.pointerId); } catch (_err) {}
			if (moved && CashShop._host) {
				const rect = CashShop._host.getBoundingClientRect();
				if (_isMobile) {
					_preferences.mx = Math.round(rect.left);
					_preferences.my = Math.round(rect.top);
					_preferences.mobileUserMoved = true;
				} else {
					_preferences.x = Math.round(rect.left);
					_preferences.y = Math.round(rect.top);
				}
				_preferences.save();
			}
		};
		titlebar.addEventListener('pointerup', finishCsDrag);
		titlebar.addEventListener('pointercancel', finishCsDrag);
	}

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => {
			if (CashShop._host && CashShop._host.isConnected && CashShop._host.style.display !== 'none') {
				positionWindow();
			}
		});
	}

	const container = root.querySelector('.ui-component-root') || root;

	container.addEventListener('click', e => {
		const addCartBtn = e.target.closest('.purchase-btn-container button');
		if (addCartBtn) {
			onClickActionAddCartItem(e);
			return;
		}

		// Tap item artwork on mobile to view ItemInfo
		if (_isMobile) {
			const itemImg = e.target.closest('#panel-items .item .item-left-img');
			if (itemImg) {
				const itemEl = itemImg.closest('.item');
				if (itemEl) {
					onItemInfo.call(itemEl, e);
				}
				return;
			}
		}

		const purchaseBtn = e.target.closest('#purchase-btn');
		if (purchaseBtn) {
			onClickActionBuyItem();
			return;
		}

		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onClickMenu(tab);
			return;
		}

		const pagiHandler = e.target.closest('.panel-pagination .pagi-handler');
		if (pagiHandler) {
			onClickPagination(pagiHandler);
			return;
		}

		const searchBtn = e.target.closest('.cashshop-search-btn');
		if (searchBtn) {
			onClickSearch();
			return;
		}

		const counterBtn = e.target.closest('#cart-list .items .item .counter-btn');
		if (counterBtn) {
			onClickActionCounterButtonCart(counterBtn);
			return;
		}

		const deleteBtn = e.target.closest('#cart-list .items .item .delete-item');
		if (deleteBtn) {
			onClickDeleteItemInCart(deleteBtn);
			return;
		}

		const bannerDot = e.target.closest('.banner-dot');
		if (bannerDot) {
			const index = parseInt(bannerDot.getAttribute('data-index'), 10);
			CashShop.goToBanner(index);
			return;
		}

		const bannerSlide = e.target.closest('.banner-slide');
		if (bannerSlide) {
			const url = bannerSlide.getAttribute('data-url');
			if (url && url !== 'undefined' && url !== 'null') {
				window.open(url, '_blank');
			}
			return;
		}

		const chargeBtn = e.target.closest('.panel-cart-charge-btn');
		if (chargeBtn) {
			window.open(DB.getMessage(3301), '_blank');
			return;
		}
	});

	container.addEventListener('mouseover', e => {
		if (_isMobile) return;
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseOverTab(tab);
		}
	});

	container.addEventListener('mousemove', e => {
		if (_isMobile) return;
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseMoveTab(e);
		}
	});

	container.addEventListener('mouseout', e => {
		if (_isMobile) return;
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseOutTab();
		}
	});

	const cartBody = root.querySelector('.panel-cart-body');
	if (cartBody) {
		cartBody.addEventListener('dragover', stopPropagation);
		cartBody.addEventListener('drop', onDropToCart);
	}

	const panelItems = root.querySelector('.panel-content .panel-items');
	if (panelItems) {
		panelItems.addEventListener('dragstart', function (e) {
			if (_isMobile) {
				e.preventDefault();
				return;
			}
			const item = e.target.closest('.item');
			if (item) onItemDragStart.call(item, e);
		});
		panelItems.addEventListener('dragend', function (e) {
			const item = e.target.closest('.item');
			if (item) onItemDragEnd.call(item, e);
		});
		panelItems.addEventListener('contextmenu', function (e) {
			const item = e.target.closest('.item');
			if (item) onItemInfo.call(item, e);
		});
	}

	container.addEventListener('dragover', stopPropagation);

	const searchInput = root.querySelector('.cashshop-search');
	if (searchInput) {
		searchInput.addEventListener('keydown', e => {
			e.stopPropagation();
			if (e.isComposing || e.keyCode === 229) {
				return;
			}
			if (e.which === KEYS.ENTER || e.key === 'Enter') {
				e.preventDefault();
				onClickSearch();
			}
		});
	}

	const freePointsInput = root.querySelector('#use-free-points');
	if (freePointsInput) {
		freePointsInput.addEventListener('keydown', e => e.stopPropagation());
	}

	const cartListItems = root.querySelector('#cart-list .items');
	if (cartListItems && cartListItems.children.length > 0) {
		onResetCartListCashShop();
	}

	CashShop.loadCashShopBanner();
};

CashShop.onAppend = function OnAppend() {
	positionWindow();

	if (!_isMobile) {
		this.magnet.TOP = _preferences.magnet_top;
		this.magnet.BOTTOM = _preferences.magnet_bottom;
		this.magnet.LEFT = _preferences.magnet_left;
		this.magnet.RIGHT = _preferences.magnet_right;
	}

	syncMobileCartToggle();
	CashShop.loadComponentCashShop();
};

CashShop.onRemove = function onRemove() {
	if (!_isMobile && this._host) {
		const left = parseInt(this._host.style.left, 10);
		const top = parseInt(this._host.style.top, 10);
		if (!isNaN(left)) _preferences.x = left;
		if (!isNaN(top)) _preferences.y = top;
		_preferences.magnet_top = this.magnet.TOP;
		_preferences.magnet_bottom = this.magnet.BOTTOM;
		_preferences.magnet_left = this.magnet.LEFT;
		_preferences.magnet_right = this.magnet.RIGHT;
		_preferences.save();
	}

	CashShop.stopBannerRotation();

	CashShop.csListItemSearchResult = [];
	CashShop.cashShopBannerTable = [];

	const root = _root();
	const wrapper = root && root.querySelector('#CashShop');
	if (wrapper) wrapper.classList.remove('show-cart');

	const panelItems = root && root.querySelector('.panel-items');
	if (panelItems) panelItems.innerHTML = '';

	CashShop.cartItem = [];
	CashShop.cartItemTotalPrice = 0;
	CashShop.cartItemLen = 0;
	CashShop.checkCartItemLen = 0;
	const cartListItems = root && root.querySelector('.cart-list .items');
	if (cartListItems) cartListItems.innerHTML = '';

	const totalPrice = root && root.querySelector('.cart-footer-action .total-price span');
	if (totalPrice) totalPrice.textContent = '0 C';
	const freePoints = root && root.querySelector('#use-free-points');
	if (freePoints) freePoints.value = '0';

	syncMobileCartToggle();
};

CashShop.clean = function clean() {
	CashShop.cashShopListItem = [];
	CashShop.csListItemSearchResult = [];
	CashShop.cashShopBannerTable = [];
	CashShop.cartItem = [];
	CashShop.cartItemTotalPrice = 0;
	CashShop.cartItemLen = 0;
	CashShop.checkCartItemLen = 0;
	Session.requestCashShop = true;
};

CashShop.loadCashShopBanner = function loadCashShopBanner() {
	this.cashShopBannerTable = DB.getCashShopBannerTable();
	const root = _root();
	const bannerEl = root && root.querySelector('.panel-banner');

	if (CashShop.cashShopBannerTable?.length > 0) {
		if (bannerEl) bannerEl.classList.remove('is-empty');
		const banners = CashShop.cashShopBannerTable;
		const slidesContainer = root.querySelector('.banner-slides');
		const dotsContainer = root.querySelector('.banner-dots');

		if (slidesContainer) slidesContainer.innerHTML = '';
		if (dotsContainer) dotsContainer.innerHTML = '';

		banners.forEach((banner, index) => {
			const slide = document.createElement('div');
			slide.className = 'banner-slide' + (index === 0 ? ' active' : '');
			slide.setAttribute('data-index', index);
			slide.setAttribute('data-url', banner.url || '');
			slide.innerHTML = '<button class="btn-banner"></button>';

			whenDrawn(slidesContainer || slide, () =>
				Client.loadFile(DB.INTERFACE_PATH + 'cashshop/' + banner.bmp, function (data) {
					slide.style.backgroundImage = `url(${data})`;
				})
			);

			if (slidesContainer) slidesContainer.appendChild(slide);

			const dot = document.createElement('li');
			dot.className = 'banner-dot' + (index === 0 ? ' active' : '');
			dot.setAttribute('data-background', 'cashshop/btn_ad_off.bmp');
			dot.setAttribute('data-active', 'cashshop/btn_ad_on.bmp');
			dot.setAttribute('data-index', index);
			dot.innerHTML = '<button class="btn-banner"></button>';

			if (dotsContainer) dotsContainer.appendChild(dot);
		});

		if (dotsContainer) whenDrawn(dotsContainer, () => _processContent(dotsContainer));

		CashShop.currentBannerIndex = 0;
	} else if (bannerEl) {
		bannerEl.classList.add('is-empty');
	}
};

CashShop.onKeyDown = function onKeyDown(event) {
	if (this.isEditableFocused()) return;
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host && this._host.parentNode) {
		const pkt = new PACKET.CZ.CASH_SHOP_CLOSE();
		Network.sendPacket(pkt);
		CashShop.remove();
	}
};

CashShop.readPoints = function readPoints(cashPoint, kafraPoints, tab) {
	const root = _root();
	this.cashPoint = cashPoint;
	this.kafraPoints = kafraPoints;
	this.activeCashMenu = tab || 0;

	const cashpointSpan = root.querySelector('#cashpoint > span');
	if (cashpointSpan) cashpointSpan.textContent = this.cashPoint;

	const cashpointFooter = root.querySelector('.cashpoint_footer');
	if (cashpointFooter) cashpointFooter.textContent = this.cashPoint + ' C';

	const freePoint = root.querySelector('.free-point');
	if (freePoint) freePoint.textContent = this.kafraPoints + ' C';
};

CashShop.getItemByIndex = function getItemByIndex(index) {
	let i, count;
	let list;

	if (CashShop.isSearch) {
		list = CashShop.csListItemSearchResult;
		for (i = 0, count = list.length; i < count; ++i) {
			if (list[i].itemId === index) {
				return list[i];
			}
		}
	} else {
		if (CashShop.cashShopListItem[CashShop.activeCashMenu]) {
			list = CashShop.cashShopListItem[CashShop.activeCashMenu].items;
			for (i = 0, count = list.length; i < count; ++i) {
				if (list[i].itemId === index) {
					return list[i];
				}
			}
		}
	}

	return null;
};

CashShop.setSuccessCashShopUpdate = function setSuccessCashShopUpdate(res) {
	if (res) {
		CashShop.checkCartItemLen += 1;
		switch (res.result) {
			case 0:
				if (CashShop.checkCartItemLen >= CashShop.cartItemLen) {
					CashShop.cartItemLen = 0;
					CashShop.checkCartItemLen = 0;
					showShopMessage('Successfully done buying items from cash shop!');
					ChatBox.addText(
						'Successfully done buying items from cash shop!',
						ChatBox.TYPE.INFO,
						ChatBox.FILTER.PUBLIC_LOG
					);
					CashShop.readPoints(res.cashPoints, res.kafraPoints, CashShop.activeCashMenu);
					onResetCartListCashShop();
				}
				break;
			case 2:
				showShopMessage('Insufficient cash points or kafra points!');
				ChatBox.addText(
					'Insufficient cash points or kafra points!',
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
				break;
			case 4:
				showShopMessage('You are over your weight limit!');
				ChatBox.addText('You are over your weight limit!', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
				break;
			default:
				showShopMessage('Something went wrong while using cashshop!');
				ChatBox.addText(
					'Something went wrong while using cashshop!',
					ChatBox.TYPE.ERROR,
					ChatBox.FILTER.PUBLIC_LOG
				);
				break;
		}
	}
};

CashShop.readCashShopItems = function readCashShopItems(pkt) {
	const tab = CashShop.cashShopListItem[pkt.tabNum];
	if (tab) {
		tab.items = tab.items.concat(pkt.items);
		tab.count = tab.items.length;
		return;
	}
	CashShop.cashShopListItem[pkt.tabNum] = {
		count: pkt.count,
		items: pkt.items,
		tabNum: pkt.tabNum
	};
};

CashShop.loadComponentCashShop = function loadComponentCashShop() {
	const root = _root();

	if (CashShop.cashShopBannerTable?.length > 0) {
		CashShop.startBannerRotation();
	}

	CashShop.isSearch = false;

	root.querySelectorAll('#panel-menu .tab').forEach(el => el.classList.remove('active'));
	const activeTab = root.querySelector(`#panel-menu .tab[data-index="${CashShop.activeCashMenu}"]`);
	if (activeTab) activeTab.classList.add('active');

	const tab_items =
		CashShop.cashShopListItem[CashShop.activeCashMenu]?.items?.length >= 0
			? CashShop.cashShopListItem[CashShop.activeCashMenu].items
			: [];
	CashShop.initPagination(tab_items);
	CashShop.renderCashShopItems(CashShop.paginate(tab_items, CashShop.pageOffset, CashShop.pageEnd));
};

CashShop.startBannerRotation = function () {
	this.stopBannerRotation();
	if (this.cashShopBannerTable.length > 1) {
		this.bannerInterval = setInterval(() => {
			this.nextBanner();
		}, this.bannerRotationTime);
	}
};

CashShop.stopBannerRotation = function () {
	if (this.bannerInterval) {
		clearInterval(this.bannerInterval);
		this.bannerInterval = null;
	}
};

CashShop.nextBanner = function () {
	let nextIndex = this.currentBannerIndex + 1;
	if (nextIndex >= this.cashShopBannerTable.length) {
		nextIndex = 0;
	}
	this.goToBanner(nextIndex);
};

CashShop.goToBanner = function (index) {
	if (index === this.currentBannerIndex) {
		return;
	}

	const root = _root();
	const slides = root.querySelectorAll('.banner-slide');
	const dots = root.querySelectorAll('.banner-dot');

	slides.forEach(s => s.classList.remove('active'));
	dots.forEach(d => d.classList.remove('active'));

	if (slides[index]) slides[index].classList.add('active');
	if (dots[index]) dots[index].classList.add('active');

	this.currentBannerIndex = index;
	this.startBannerRotation();
};

CashShop.renderCashShopItems = function renderCashShopItems(items) {
	const root = _root();
	const content = root.querySelector('#panel-items');
	if (!content) return;

	content.innerHTML = '';
	content.scrollTop = 0;

	for (let i = 0; i < items.length; i++) {
		const item = structuredClone(items[i]);
		const it = DB.getItemInfo(item.itemId);
		if (!it) continue;

		content.insertAdjacentHTML(
			'beforeend',
			`<div class="item" draggable="${_isMobile ? 'false' : 'true'}" title="${it.identifiedDisplayName}" data-index="${item.itemId}" data-background="cashshop/img_shop_itembg.bmp">
				<div class="top-con">
					<span class="item-name">${it.identifiedDisplayName}</span>
				</div>
				<div class="lower-con">
					<div class="item-left-img" data-background="${'collection/' + it.identifiedResourceName + '.bmp'}"></div>
					<div class="item-right-desc">
						<div class="item-desc-price">
							<span>${item.price}</span>
						</div>
						<div class="purchase-btn-container">
							<button class="add-to-cart" data-itemid="${item.itemId}" tab-index="${i}" data-background="cashshop/btn_add_normal.bmp" data-down="cashshop/btn_add_press.bmp">Purchase</button>
						</div>
					</div>
				</div>
			</div>`
		);
	}
	_processContent(content);
};

CashShop.initPagination = function initPagination(items) {
	const root = _root();
	CashShop.currentPage = 1;
	CashShop.pageOffset = 0;
	CashShop.pageEnd = CashShop.pageLimit;
	CashShop.isFirstPage = true;
	CashShop.isLastPage = items.length <= CashShop.pageLimit;

	const arrowsL = CashShop.isFirstPage ? 'off' : 'on';
	const arrowsR = CashShop.isLastPage ? 'off' : 'on';

	CashShop.totalPage = Math.ceil(items.length / CashShop.pageLimit);

	const countPage = root.querySelector('.panel-pagination span.pagi-countpage');
	if (countPage) countPage.textContent = CashShop.totalPage;

	const changePage = root.querySelector('.panel-pagination span.pagi-changepage');
	if (changePage) changePage.textContent = CashShop.totalPage > 0 ? 1 : 0;

	const goNext = root.querySelector('.panel-pagination .go-next');
	const goLast = root.querySelector('.panel-pagination .go-last');
	const goPrev = root.querySelector('.panel-pagination .go-prev');
	const goFirst = root.querySelector('.panel-pagination .go-first');

	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowR_' + arrowsR + '.bmp', function (data) {
		if (goNext) goNext.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowR2_' + arrowsR + '.bmp', function (data) {
		if (goLast) goLast.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowL_' + arrowsL + '.bmp', function (data) {
		if (goPrev) goPrev.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowL2_' + arrowsL + '.bmp', function (data) {
		if (goFirst) goFirst.style.backgroundImage = `url(${data})`;
	});
};

CashShop.paginate = function paginate(items, start, end) {
	return items.slice(start, end);
};

CashShop.paginationOffsetLimit = function paginationOffsetLimit() {
	const start = (CashShop.currentPage - 1) * CashShop.pageLimit;
	const end = CashShop.pageLimit * CashShop.currentPage;
	CashShop.pageOffset = start;
	CashShop.pageEnd = end;
};

function onClickPagination(target) {
	const root = _root();
	const index = parseInt(target.dataset.index, 10);
	const items = CashShop.isSearch
		? CashShop.csListItemSearchResult
		: CashShop.cashShopListItem[CashShop.activeCashMenu]?.items || [];
	if (items.length === 0) {
		return;
	}

	CashShop.isFirstPage = false;
	CashShop.isLastPage = false;

	switch (index) {
		case 1:
			CashShop.currentPage = 1;
			CashShop.pageOffset = 0;
			CashShop.isFirstPage = true;
			break;
		case 2:
			CashShop.currentPage--;
			if (CashShop.currentPage <= 1) {
				CashShop.currentPage = 1;
				CashShop.isFirstPage = true;
			}
			break;
		case 3:
			CashShop.currentPage++;
			if (CashShop.currentPage >= CashShop.totalPage) {
				CashShop.currentPage = CashShop.totalPage;
				CashShop.isLastPage = true;
			}
			break;
		case 4:
			CashShop.currentPage = CashShop.totalPage;
			CashShop.pageOffset = (CashShop.currentPage - 1) * CashShop.pageLimit;
			CashShop.isLastPage = true;
			break;
	}
	CashShop.paginationOffsetLimit();

	const arrowsL = CashShop.isFirstPage ? 'off' : 'on';
	const arrowsR = CashShop.isLastPage ? 'off' : 'on';

	const goNext = root.querySelector('.panel-pagination .go-next');
	const goLast = root.querySelector('.panel-pagination .go-last');
	const goPrev = root.querySelector('.panel-pagination .go-prev');
	const goFirst = root.querySelector('.panel-pagination .go-first');

	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowR_' + arrowsR + '.bmp', function (data) {
		if (goNext) goNext.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowR2_' + arrowsR + '.bmp', function (data) {
		if (goLast) goLast.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowL_' + arrowsL + '.bmp', function (data) {
		if (goPrev) goPrev.style.backgroundImage = `url(${data})`;
	});
	Client.loadFile(DB.INTERFACE_PATH + 'cashshop/bt_arrowL2_' + arrowsL + '.bmp', function (data) {
		if (goFirst) goFirst.style.backgroundImage = `url(${data})`;
	});

	const changePage = root.querySelector('.panel-pagination span.pagi-changepage');
	if (changePage) changePage.textContent = CashShop.currentPage;

	CashShop.renderCashShopItems(CashShop.paginate(items, CashShop.pageOffset, CashShop.pageEnd));
}

function onClickSearch() {
	const root = _root();
	const searchInput = root.querySelector('.cashshop-search');
	const val = searchInput ? searchInput.value.trim().toLowerCase() : '';
	const newList = [];

	CashShop.isSearch = true;
	CashShop.activeCashMenu = 9;
	if (val && CashShop.cashShopListItem.length > 0) {
		for (const tab of CashShop.cashShopListItem.filter(Boolean)) {
			const items = tab.items;
			for (let iit = 0; iit < items.length; ++iit) {
				items[iit].tab = tab.tabNum;
				const it = DB.getItemInfo(items[iit].itemId);
				if (it && it.identifiedDisplayName && it.identifiedDisplayName.toLowerCase().includes(val)) {
					newList.push(items[iit]);
				}
			}
		}
	}

	const searchResultTab = root.querySelector('#panel-menu .search-result');
	if (!searchResultTab) {
		root.querySelectorAll('#panel-menu .tab').forEach(el => el.classList.remove('active'));
	}

	if (newList.length === 0) {
		showShopMessage('No items found in search');
		return;
	}

	CashShop.csListItemSearchResult = newList;
	CashShop.initPagination(newList);
	CashShop.paginationOffsetLimit();
	CashShop.renderCashShopItems(CashShop.paginate(newList, CashShop.pageOffset, CashShop.pageEnd));
}

function onClickActionCounterButtonCart(target) {
	const counter = target.dataset.index;
	const itemEl = target.closest('.item');
	if (!itemEl) return;
	const itemId = parseInt(itemEl.getAttribute('data-index'), 10);
	const itemCart = CashShop.cartItem.find(i => i.itemId === itemId);

	if (!itemCart) return;

	if (itemCart.amount >= 99 && counter === 'up') {
		showShopMessage('Max Quantity 99!');
		ChatBox.addText('Max Quantity 99!', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	if (itemCart.amount <= 1 && counter === 'down') {
		showShopMessage('Minimum Quantity 1!');
		ChatBox.addText('Minimum Quantity 1!', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	itemCart.amount += counter === 'up' ? 1 : -1;

	const cntEl = itemEl.querySelector('.item-counter .item-cnt');
	if (cntEl) cntEl.textContent = itemCart.amount;
	updateCartTotal();
}

function onClickDeleteItemInCart(target) {
	const itemEl = target.closest('.item');
	if (!itemEl) return;
	const itemId = parseInt(itemEl.getAttribute('data-index'), 10);

	CashShop.cartItem = CashShop.cartItem.filter(i => i.itemId != itemId);
	itemEl.remove();
	updateCartTotal();
}

function updateCartTotal() {
	const root = _root();
	if (CashShop.cartItem.length === 0) {
		CashShop.cartItemTotalPrice = 0;
	} else {
		CashShop.cartItemTotalPrice = CashShop.cartItem.reduce((total, item) => total + item.price * item.amount, 0);
	}
	const totalPriceEl = root.querySelector('.cart-footer-action .total-price span');
	if (totalPriceEl) totalPriceEl.textContent = CashShop.cartItemTotalPrice + ' C';
	syncMobileCartToggle();
}

function onResetCartListCashShop() {
	const root = _root();
	CashShop.cartItem = [];
	CashShop.cartItemTotalPrice = 0;
	const totalPriceEl = root.querySelector('.cart-footer-action .total-price span');
	if (totalPriceEl) totalPriceEl.textContent = '0 C';
	const cartItems = root.querySelector('.panel-cart #cart-list .items');
	if (cartItems) cartItems.innerHTML = '';
	syncMobileCartToggle();
}

function onDropToCart(event) {
	let item, data;
	event.stopImmediatePropagation();
	event.preventDefault();

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
		item = data.data;
	} catch (_e) {
		return false;
	}

	if (data.type === 'item' && data.from === 'CashShop') {
		InputBox.append();
		bringPopupAboveCashShop(InputBox);
		InputBox.setType('number', false, 1);
		InputBox.onSubmitRequest = function OnSubmitRequest(count) {
			addItemToCart(item.itemId, parseInt(count, 10) || 1);
			InputBox.remove();
		};
	}

	return false;
}

function addItemToCart(itemId, amount = 1) {
	const root = _root();
	const it = DB.getItemInfo(itemId);
	const cartContainer = root.querySelector('.panel-cart');
	const itemCart = CashShop.cartItem.find(i => i.itemId === itemId);
	let sourceItem = null;
	let tab = 0;

	if (CashShop.activeCashMenu !== 9) {
		const tabData = CashShop.cashShopListItem[CashShop.activeCashMenu];
		sourceItem = tabData ? tabData.items.find(i => i.itemId === itemId) : null;
		tab = tabData ? tabData.tabNum : 0;
	} else {
		sourceItem = CashShop.csListItemSearchResult.find(i => i.itemId === itemId);
		tab = sourceItem ? sourceItem.tab : 0;
	}

	if (!sourceItem || !it) {
		return;
	}

	const noItems = cartContainer ? cartContainer.querySelector('#cart-list .items .no-items') : null;
	if (noItems) {
		noItems.remove();
	}

	if (CashShop.cartItem.length > 7 && typeof itemCart === 'undefined') {
		showShopMessage('8 Items can only be stored in cart!');
		return;
	}

	const qtyToAdd = Math.max(1, parseInt(amount, 10) || 1);

	if (itemCart && itemCart.amount + qtyToAdd > 99) {
		showShopMessage('Max Quantity 99!');
		ChatBox.addText('Max Quantity 99!', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	if (typeof itemCart === 'undefined') {
		const cartEntry = Object.assign({}, sourceItem, {
			amount: Math.min(99, qtyToAdd),
			tab
		});
		CashShop.cartItem.push(cartEntry);
		const html = `<li class="item" data-index="${itemId}" data-background="cashshop/img_shop_itembg2.bmp">
			<div class="inner-item-dt">
				<div class="delete-item" data-background="cashshop/btn_close.bmp"></div>
				<div class="item-dt-img"></div>
				<div class="item-dt-desc">
					<div class="item-desc-top">${it.identifiedDisplayName}</div>
					<div class="item-counter">
						<div class="item-cnt">${cartEntry.amount}</div>
						<button class="counter-btn item-cnt-up" data-index="up"></button>
						<button class="counter-btn item-cnt-down" data-index="down"></button>
					</div>
					<div class="item-desc-price">
						<span>${cartEntry.price}</span> C
					</div>
				</div>
			</div>
		</li>`;
		const itemsList = cartContainer ? cartContainer.querySelector('.items') : null;
		if (itemsList) {
			itemsList.insertAdjacentHTML('beforeend', html);
			_processContent(itemsList);
		}
		Client.loadFile(DB.INTERFACE_PATH + 'collection/' + it.identifiedResourceName + '.bmp', function (data) {
			const imgEl = cartContainer
				? cartContainer.querySelector(`.item[data-index="${itemId}"] .item-dt-img`)
				: null;
			if (imgEl) imgEl.style.backgroundImage = `url(${data})`;
		});
	} else {
		itemCart.amount += qtyToAdd;
		const cntEl = cartContainer
			? cartContainer.querySelector(`.items .item[data-index="${itemId}"] .item-cnt`)
			: null;
		if (cntEl) cntEl.textContent = itemCart.amount;
	}
	updateCartTotal();
}

function onClickActionAddCartItem(e) {
	const btn = e.target.closest('.purchase-btn-container button');
	if (!btn) return;
	const itemId = parseInt(btn.dataset.itemid, 10);
	addItemToCart(itemId);
}

function onClickActionBuyItem() {
	const root = _root();
	const itemlist = CashShop.cartItem;
	CashShop.cartItemLen = itemlist.length;

	const prompt = UIManager.showPromptBox('Are you sure you want to buy these items?', 'ok', 'cancel', () => {
		if (CashShop.cartItem.length > 0) {
			const pkt = new PACKET.CZ.SE_PC_BUY_CASHITEM_LIST();
			const freePointsInput = root.querySelector('#use-free-points');
			const useFreePoints = parseInt(freePointsInput ? freePointsInput.value : 0, 10) || 0;
			if (useFreePoints >= 0 && useFreePoints <= CashShop.kafraPoints) {
				pkt.kafraPoints = useFreePoints;
				pkt.item_list = CashShop.cartItem;
				Network.sendPacket(pkt);
			} else {
				showShopMessage("You don't have enough Kafra Points!");
			}
		} else {
			showShopMessage('No item in cart!');
		}
	});
	bringPopupAboveCashShop(prompt);
}

function onClickMenu(target) {
	const root = _root();
	const selectedMenu = parseInt(target.dataset.index, 10);

	const searchInput = root.querySelector('#cashshop-search');
	if (searchInput) searchInput.value = '';

	if (selectedMenu !== CashShop.activeCashMenu) {
		CashShop.isSearch = false;
		CashShop.activeCashMenu = selectedMenu;
		const panelItems = root.querySelector('.panel-items');
		if (panelItems) panelItems.innerHTML = '';
		root.querySelectorAll('#panel-menu .tab').forEach(el => el.classList.remove('active'));
		target.classList.add('active');

		const tab_items =
			CashShop.cashShopListItem[CashShop.activeCashMenu]?.items?.length >= 0
				? CashShop.cashShopListItem[CashShop.activeCashMenu].items
				: [];
		CashShop.initPagination(tab_items);
		CashShop.renderCashShopItems(CashShop.paginate(tab_items, CashShop.pageOffset, CashShop.pageEnd));
	}
}

function onItemOut() {
	const overlay = _root().querySelector('.overlay');
	if (overlay) overlay.style.display = 'none';
}

function onMouseMoveTab(event) {
	const root = _root();
	const overlay = root.querySelector('.overlay');
	if (!overlay) return;
	const hostRect = CashShop._host.getBoundingClientRect();
	const x = event.clientX - hostRect.left;
	const y = event.clientY - hostRect.top - 30;

	Object.assign(overlay.style, {
		top: y + 'px',
		left: x + 'px'
	});
}

function onMouseOverTab(target) {
	const title = target.getAttribute('data-title');
	const overlay = _root().querySelector('.overlay');
	if (overlay) {
		overlay.textContent = title;
		overlay.style.display = 'block';
	}
}

function onMouseOutTab() {
	const overlay = _root().querySelector('.overlay');
	if (overlay) overlay.style.display = 'none';
}

function onItemDragStart(event) {
	const index = parseInt(this.getAttribute('data-index'), 10);
	const item = CashShop.getItemByIndex(index);

	if (!item) {
		return;
	}

	const img = new Image();
	const imgEl = this.querySelector('.item-left-img');
	const url = imgEl ? imgEl.style.backgroundImage.match(/\(([^)]+)/)?.[1] : null;
	if (url) {
		img.decoding = 'async';
		img.src = url.replace(/^"/, '').replace(/"$/, '');
		event.dataTransfer.setDragImage(img, 12, 12);
	}

	event.dataTransfer.setData(
		'Text',
		JSON.stringify(
			(window._OBJ_DRAG_ = {
				type: 'item',
				from: 'CashShop',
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
	event.preventDefault();

	const index = parseInt(this.getAttribute('data-index'), 10);
	const item = CashShop.getItemByIndex(index);

	if (!item) {
		return false;
	}

	if (ItemInfo.uid === item.itemId) {
		ItemInfo.remove();
		return false;
	}

	const it = Object.assign({}, DB.getItemInfo(item.itemId), {
		ITID: item.itemId,
		IsIdentified: true
	});

	ItemInfo.append();
	bringPopupAboveCashShop(ItemInfo);
	ItemInfo.uid = it.ITID;
	ItemInfo.setItem(it);

	return false;
}

function stopPropagation(event) {
	event.stopImmediatePropagation();
	event.preventDefault();
	return false;
}

export default UIManager.addComponent(CashShop);