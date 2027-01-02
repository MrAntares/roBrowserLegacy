/**
 * UI/Components/CashShop/CashShop.js
 *
 * CashShop windows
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

/**
 * Store cash shop items
 */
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

/**
 * Store cash shop items
 */

CashShop.cashShopListItem = [];
CashShop.csListItemSearchResult = [];

/**
 * Place the default banner image here
 */
CashShop.cashShopBannerTable = [];

/**
 * Active cash shop menu
 */
CashShop.activeCashMenu = 0;

/**
 * Current Cash shop points user
 */
CashShop.cashPoint = 0;

/**
 * Current Kafra points user
 */
CashShop.kafraPoints = 0;

/**
 * Current Item in cart item
 */
CashShop.cartItem = [];

/**
 * Current cart item total price
 */
CashShop.cartItemTotalPrice = 0;

/**
 *  Check your item_cash_db.txt if how many tab is active
 */
CashShop.totalActiveCategory = 3;

/**
 * Pagination
 */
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

/**
 * Banner Carousel
 */
CashShop.bannerInterval = null;
CashShop.currentBannerIndex = 0;
CashShop.bannerRotationTime = 5000; // 5 seconds

/**
 * Has input fields, protect key events
 */
CashShop.captureKeyEvents = true;

/**
 * Helper: query inside shadow root
 */
function _root() {
	return CashShop._shadow || CashShop._host;
}

/**
 * Helper: process data-* attributes on newly inserted content
 */
function _processContent(container) {
	const selector = '[data-background],[data-hover],[data-down],[data-active],[data-text],[data-preload]';
	if (container.matches && container.matches(selector)) {
		GUIComponent.processDataAttrs(container);
	}
	container.querySelectorAll(selector).forEach(node => GUIComponent.processDataAttrs(node));
}

/**
 * Render HTML
 */
CashShop.render = () => htmlText;

CashShop.init = function init() {
	const root = _root();

	const baseBtns = root.querySelectorAll('.titlebar .base');
	baseBtns.forEach(btn => {
		btn.addEventListener('mousedown', stopPropagation);
	});

	const closeBtn = root.querySelector('.titlebar .close');
	if (closeBtn) {
		closeBtn.addEventListener('click', () => {
			const pkt = new PACKET.CZ.CASH_SHOP_CLOSE();
			Network.sendPacket(pkt);
			CashShop.remove();
		});
	}

	this.draggable('.titlebar');

	const container = root.querySelector('.ui-component-root') || root;

	container.addEventListener('click', e => {
		const addCartBtn = e.target.closest('.purchase-btn-container button');
		if (addCartBtn) {
			onClickActionAddCartItem(e);
			return;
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
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseOverTab(tab);
		}
	});

	container.addEventListener('mousemove', e => {
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseMoveTab(e);
		}
	});

	container.addEventListener('mouseout', e => {
		const tab = e.target.closest('#panel-menu .tab');
		if (tab) {
			onMouseOutTab();
		}
	});

	// Drop to cart
	const cartBody = root.querySelector('.panel-cart-body');
	if (cartBody) {
		cartBody.addEventListener('dragover', stopPropagation);
		cartBody.addEventListener('drop', onDropToCart);
	}

	// Items events (delegated)
	const panelItems = root.querySelector('.panel-content .panel-items');
	if (panelItems) {
		panelItems.addEventListener('dragstart', function (e) {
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

	// Prevent dragover on whole component
	container.addEventListener('dragover', stopPropagation);

	// Enter in the search box searches, as the magnifier does
	const searchInput = root.querySelector('.cashshop-search');
	if (searchInput) {
		searchInput.addEventListener('keydown', e => {
			// Enter that picks an IME candidate is not a search yet
			if (e.isComposing || e.keyCode === 229) {
				return;
			}
			if (e.which === KEYS.ENTER || e.key === 'Enter') {
				e.preventDefault();
				onClickSearch();
			}
		});
	}

	const cartListItems = root.querySelector('#cart-list .items');
	if (cartListItems && cartListItems.children.length > 0) {
		onResetCartListCashShop();
	}

	CashShop.loadCashShopBanner();
};

CashShop.onAppend = function OnAppend() {
	const hostHeight = this._host.offsetHeight || 540;
	const hostWidth = this._host.offsetWidth || 723;
	this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - hostHeight)}px`;
	this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - hostWidth)}px`;

	this.magnet.TOP = _preferences.magnet_top;
	this.magnet.BOTTOM = _preferences.magnet_bottom;
	this.magnet.LEFT = _preferences.magnet_left;
	this.magnet.RIGHT = _preferences.magnet_right;

	CashShop.loadComponentCashShop();
};

/**
 * Remove Cash shop
 */
CashShop.onRemove = function onRemove() {
	_preferences.x = parseInt(this._host.style.left, 10) || 0;
	_preferences.y = parseInt(this._host.style.top, 10) || 0;
	_preferences.magnet_top = this.magnet.TOP;
	_preferences.magnet_bottom = this.magnet.BOTTOM;
	_preferences.magnet_left = this.magnet.LEFT;
	_preferences.magnet_right = this.magnet.RIGHT;
	_preferences.save();

	CashShop.stopBannerRotation();

	CashShop.csListItemSearchResult = [];
	CashShop.cashShopBannerTable = [];

	// empty .panel-items
	const panelItems = _root().querySelector('.panel-items');
	if (panelItems) panelItems.innerHTML = '';

	// empty .cart-list .items
	CashShop.cartItem = [];
	CashShop.cartItemTotalPrice = 0;
	CashShop.cartItemLen = 0;
	CashShop.checkCartItemLen = 0;
	const cartListItems = _root().querySelector('.cart-list .items');
	if (cartListItems) cartListItems.innerHTML = '';

	// set price to 0C
	const totalPrice = _root().querySelector('.cart-footer-action .total-price span');
	if (totalPrice) totalPrice.textContent = '0 C';
	const freePoints = _root().querySelector('#use-free-points');
	if (freePoints) freePoints.value = '0';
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

	if (CashShop.cashShopBannerTable?.length > 0) {
		const banners = CashShop.cashShopBannerTable;
		const slidesContainer = root.querySelector('.banner-slides');
		const dotsContainer = root.querySelector('.banner-dots');

		if (slidesContainer) slidesContainer.innerHTML = '';
		if (dotsContainer) dotsContainer.innerHTML = '';

		banners.forEach((banner, index) => {
			// Slide
			const slide = document.createElement('div');
			slide.className = 'banner-slide' + (index === 0 ? ' active' : '');
			slide.setAttribute('data-index', index);
			slide.setAttribute('data-url', banner.url || '');
			slide.innerHTML = '<button class="btn-banner"></button>';

			// The banners are about 60 KB each: fetch them when the shop is
			// first drawn, not on entering the map (UI/WhenDrawn.js).
			whenDrawn(slidesContainer || slide, () =>
				Client.loadFile(DB.INTERFACE_PATH + 'cashshop/' + banner.bmp, function (data) {
					slide.style.backgroundImage = `url(${data})`;
				})
			);

			if (slidesContainer) slidesContainer.appendChild(slide);

			// Dot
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
	}
};

CashShop.onKeyDown = function onKeyDown(event) {
	if (this.isEditableFocused()) return;
	// a field of another window (the probability table's search) keeps its Escape
	const active = KEYS.getDeepActiveElement();
	if (active && ((active.tagName && /input|select|textarea/i.test(active.tagName)) || active.isContentEditable)) {
		return;
	}
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host && this._host.parentNode) {
		if (this.manager?.hasHigherEscapeTarget?.(this)) {
			return;
		}
		const pkt = new PACKET.CZ.CASH_SHOP_CLOSE();
		Network.sendPacket(pkt);
		CashShop.remove();
		event.preventDefault();
		event.stopImmediatePropagation();
	}
};

CashShop.readPoints = function readPoints(cashPoint, kafraPoints, tab) {
	const root = _root();
	this.cashPoint = cashPoint;
	this.kafraPoints = kafraPoints;
	this.activeCashMenu = tab || 0; // 0x0845 no tab

	const cashpointSpan = root.querySelector('#cashpoint > span');
	if (cashpointSpan) cashpointSpan.textContent = this.cashPoint;

	const cashpointFooter = root.querySelector('.cashpoint_footer');
	if (cashpointFooter) cashpointFooter.textContent = this.cashPoint + ' C';

	const freePoint = root.querySelector('.free-point');
	if (freePoint) freePoint.textContent = this.kafraPoints + ' C';
};

/**
 * Search in a list for an item by its index
 *
 * @param {number} index
 * @returns {Item}
 */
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

/**
 * Success reponse buying cash shop item
 */
CashShop.setSuccessCashShopUpdate = function setSuccessCashShopUpdate(res) {
	if (!res) {
		return;
	}
	// Official ZC_SE_PC_BUY_CASHITEM_RESULT 0x00cd3b70: success only updates
	// the points; a failure is a red line in the chat.
	if (res.result === 0) {
		CashShop.checkCartItemLen += 1;
		if (CashShop.checkCartItemLen >= CashShop.cartItemLen) {
			CashShop.cartItemLen = 0;
			CashShop.checkCartItemLen = 0;
			CashShop.readPoints(res.cashPoints, res.kafraPoints, CashShop.activeCashMenu);
			onResetCartListCashShop();
		}
		return;
	}
	// A partial purchase (8) still updates the points; any failure ends this
	// purchase and leaves the cart as it is.
	if (res.result === 8) {
		CashShop.readPoints(res.cashPoints, res.kafraPoints, CashShop.activeCashMenu);
	}
	CashShop.cartItemLen = 0;
	CashShop.checkCartItemLen = 0;
	ChatBox.addText(DB.getMessage(buyResultMessage(res.result)), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
};

/**
 * msgstringtable line for a failed purchase (official 0x00cd3b70)
 *
 * @param {number} result - e_CASHSHOP_ACK
 * @return {number}
 */
function buyResultMessage(result) {
	switch (result) {
		case 8:
			return 1814; // Some items could not be purchased.
		case 9:
			return 1944; // runes over the limit
		case 10:
			return 1945; // too many of one item
		case 11:
			return 1946; // unknown error
		case 12:
			return 1947; // try again later
		default:
			return 57; // The deal has failed.
	}
}

/**
 * Store a tab's items by its tab number, which is also the menu's data-index
 *
 * rAthena sends one ZC_ACK_SCHEDULER_CASHITEM per tab that has items, skipping
 * empty tabs, and splits a tab too big for one packet over several.
 *
 * @param {object} pkt - PACKET.ZC.ACK_SCHEDULER_CASHITEM
 */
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

/**
 * Load Cash Shop Components
 */
CashShop.loadComponentCashShop = function loadComponentCashShop() {
	const root = _root();

	if (CashShop.cashShopBannerTable?.length > 0) {
		CashShop.startBannerRotation();
	}

	CashShop.isSearch = false;

	// toggle active at activeCashmenu using data-index to search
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

	// Reset timer on manual interaction
	this.startBannerRotation();
};

CashShop.renderCashShopItems = function renderCashShopItems(items) {
	const root = _root();
	const content = root.querySelector('#panel-items');
	if (!content) return;

	content.innerHTML = '';
	for (let i = 0; i < items.length; i++) {
		const item = structuredClone(items[i]);
		const it = DB.getItemInfo(item.itemId);
		content.insertAdjacentHTML(
			'beforeend',
			`<div class="item" draggable="true" title="${it.identifiedDisplayName}" data-index="${item.itemId}" data-background="cashshop/img_shop_itembg.bmp">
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
	CashShop.isLastPage = items.length >= CashShop.pageLimit ? false : true;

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
	const index = parseInt(target.dataset.index);
	const items = CashShop.isSearch
		? CashShop.csListItemSearchResult
		: CashShop.cashShopListItem[CashShop.activeCashMenu]?.items || [];
	if (items.length === 0) {
		return;
	}

	CashShop.isFirstPage = false;
	CashShop.isLastPage = false;

	switch (index) {
		case 1: //go first//
			CashShop.currentPage = 1;
			CashShop.pageOffset = 0;
			CashShop.isFirstPage = true;
			break;
		case 2: //go prev//
			CashShop.currentPage--;
			if (CashShop.currentPage <= 1) {
				CashShop.currentPage = 1;
				CashShop.isFirstPage = true;
			}
			break;
		case 3: //go next//
			CashShop.currentPage++;
			if (CashShop.currentPage >= CashShop.totalPage) {
				CashShop.currentPage = CashShop.totalPage;
				CashShop.isLastPage = true;
			}
			break;
		case 4: //go last//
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
	const val = searchInput ? searchInput.value.toLowerCase() : '';
	const newList = [];

	CashShop.isSearch = true;
	CashShop.activeCashMenu = 9;
	if (val && CashShop.cashShopListItem.length > 0) {
		// Indexed by tab number: a tab with no items has no entry
		for (const tab of CashShop.cashShopListItem.filter(Boolean)) {
			const items = tab.items;
			for (let iit = 0; iit < items.length; ++iit) {
				items[iit].tab = tab.tabNum;
				const it = DB.getItemInfo(items[iit].itemId);

				if (it.identifiedDisplayName) {
					// Plain text: a name search, so "[" or "+" is just a character
					if (it.identifiedDisplayName.toLowerCase().includes(val)) {
						newList.push(items[iit]);
					}
				}
			}
		}
	}

	const searchResultTab = root.querySelector('#panel-menu .search-result');
	if (!searchResultTab) {
		root.querySelectorAll('#panel-menu .tab').forEach(el => el.classList.remove('active'));
	}

	if (newList.length === 0) {
		UIManager.showMessageBox('No items found in auction search', 'ok');
		return;
	}

	CashShop.csListItemSearchResult = newList;
	CashShop.initPagination(newList);
	CashShop.paginationOffsetLimit();
	CashShop.renderCashShopItems(CashShop.paginate(newList, CashShop.pageOffset, CashShop.pageEnd));
}

/** Kinds of items the cart holds */
const MAX_CART_ITEMS = 8;

/** Amount of one item the cart holds */
const MAX_ITEM_AMOUNT = 99;

function showMaxAmount() {
	const text = DB.getMessage(1704, 'It is not possible to purchase the same item more than %d pieces at a time');
	UIManager.showMessageBox(text.replace('%d', MAX_ITEM_AMOUNT), 'ok');
}

function onClickActionCounterButtonCart(target) {
	const counter = target.dataset.index;
	const itemEl = target.closest('.item');
	if (!itemEl) return;
	const itemId = parseInt(itemEl.getAttribute('data-index'), 10);
	const itemCart = CashShop.cartItem.find(i => i.itemId === itemId);

	if (!itemCart) return;

	if (itemCart.amount >= MAX_ITEM_AMOUNT && counter === 'up') {
		showMaxAmount();
		return;
	}

	if (itemCart.amount <= 1 && counter === 'down') {
		UIManager.showMessageBox('Minimum Quantity 1!', 'ok');
		ChatBox.addText('Minimum Quantity 1!', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	if (counter === 'up') {
		itemCart.amount += 1;
	} else {
		itemCart.amount -= 1;
	}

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
}

function onResetCartListCashShop() {
	const root = _root();
	CashShop.cartItem = [];
	CashShop.cartItemTotalPrice = 0;
	const totalPriceEl = root.querySelector('.cart-footer-action .total-price span');
	if (totalPriceEl) totalPriceEl.textContent = '0 C';
	const cartItems = root.querySelector('.panel-cart #cart-list .items');
	if (cartItems) cartItems.innerHTML = '';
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
		InputBox.setType('number', false, 1);
		InputBox.onSubmitRequest = function OnSubmitRequest(count) {
			InputBox.remove();
			const amount = parseInt(count, 10);
			if (amount > 0) {
				addItemToCart(item.itemId, amount);
			}
		};
	}

	return false;
}

function addItemToCart(itemId, amount = 1) {
	const root = _root();
	const it = DB.getItemInfo(itemId);
	const cartContainer = root.querySelector('.panel-cart');
	const itemCart = CashShop.cartItem.find(i => i.itemId === itemId);
	let item = [];
	let tab = 0;

	if (CashShop.activeCashMenu !== 9) {
		item = CashShop.cashShopListItem[CashShop.activeCashMenu].items.find(i => i.itemId === itemId);
		tab = CashShop.cashShopListItem[CashShop.activeCashMenu].tabNum;
	} else {
		item = CashShop.csListItemSearchResult.find(i => i.itemId === itemId);
		tab = item.tab;
	}

	if (!item) {
		return;
	}

	const noItems = cartContainer ? cartContainer.querySelector('#cart-list .items .no-items') : null;
	if (noItems) {
		noItems.remove();
	}

	// The official cart holds 8 kinds of items, 100 of each (UICashShopWnd_Cart
	// vfunc37 0x00798b80, messages 3312 and 1704)
	if (CashShop.cartItem.length >= MAX_CART_ITEMS && typeof itemCart === 'undefined') {
		UIManager.showMessageBox(DB.getMessage(3312, 'The number of items that can be purchased in 8.'), 'ok');
		return;
	}

	if ((itemCart ? itemCart.amount : 0) + amount > MAX_ITEM_AMOUNT) {
		showMaxAmount();
		return;
	}

	if (typeof itemCart === 'undefined') {
		item.amount = amount;
		item.tab = tab;
		CashShop.cartItem.push(item);
		const html = `<li class="item" data-index="${itemId}" data-background="cashshop/img_shop_itembg2.bmp">
			<div class="inner-item-dt">
				<div class="delete-item" data-background="cashshop/btn_close.bmp"></div>
				<div class="item-dt-img"></div>
				<div class="item-dt-desc">
					<div class="item-desc-top">${it.identifiedDisplayName}</div>
					<div class="item-counter">
						<div class="item-cnt">${item.amount}</div>
						<button class="counter-btn item-cnt-up" data-index="up"></button>
						<button class="counter-btn item-cnt-down" data-index="down"></button>
					</div>
					<div class="item-desc-price">
						<span>${item.price}</span> C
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
		itemCart.amount += amount;
		const cntEl = cartContainer
			? cartContainer.querySelector(`.items .item[data-index="${itemId}"] .item-cnt`)
			: null;
		if (cntEl) cntEl.textContent = itemCart.amount;
	}
	updateCartTotal();
}

/**
 * Add cash item in cart list
 */
function onClickActionAddCartItem(e) {
	const btn = e.target.closest('.purchase-btn-container button');
	if (!btn) return;
	const itemId = parseInt(btn.dataset.itemid);
	addItemToCart(itemId);
}

/**
 * purchase item list in cart
 */
function onClickActionBuyItem() {
	const root = _root();
	const itemlist = CashShop.cartItem;
	CashShop.cartItemLen = itemlist.length;

	UIManager.showPromptBox('Are you sure you want to buy this items?', 'ok', 'cancel', () => {
		if (CashShop.cartItem.length > 0) {
			const pkt = new PACKET.CZ.SE_PC_BUY_CASHITEM_LIST();
			const freePointsInput = root.querySelector('#use-free-points');
			const useFreePoints = (freePointsInput ? freePointsInput.value : 0) || 0;
			if (useFreePoints >= 0 && useFreePoints <= CashShop.kafraPoints) {
				pkt.kafraPoints = useFreePoints;
				pkt.item_list = CashShop.cartItem;
				Network.sendPacket(pkt);
			} else {
				UIManager.showMessageBox('You dont have enough Kafra Points!', 'ok');
			}
		} else {
			UIManager.showMessageBox('No item in cart!', 'ok');
		}
	});
}

/**
 * Menu navigation
 */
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

/**
 * Hide the item name
 */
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

/**
 * Start dragging an item
 */
function onItemDragStart(event) {
	const index = parseInt(this.getAttribute('data-index'), 10);
	const item = CashShop.getItemByIndex(index);

	if (!item) {
		return;
	}

	// Set image to the drag drop element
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

/**
 * Stop dragging an item
 */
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

	// Don't add the same UI twice, remove it
	if (ItemInfo.uid === item.itemId) {
		ItemInfo.remove();
		return false;
	}

	const it = DB.getItemInfo(item.itemId);
	it.ITID = item.itemId;
	it.IsIdentified = true;

	// Add ui to window
	ItemInfo.append();
	ItemInfo.uid = it.ITID;
	ItemInfo.setItem(it);

	return false;
}

/**
 * Stop event propagation
 */
function stopPropagation(event) {
	event.stopImmediatePropagation();
	event.preventDefault();
	return false;
}
export default UIManager.addComponent(CashShop);
