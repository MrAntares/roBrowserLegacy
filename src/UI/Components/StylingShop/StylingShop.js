/**
 * UI/Components/StylingShop/StylingShop.js
 *
 * The stylist (UIStylingShopWnd, WID_STYLINGSHOPWND), opened by ZC_UI_OPEN type 1: hair style and
 * colour, clothes colour, the accessories the shop sells and the 2nd-costume body are tried on a
 * preview of the character, their costs listed beside it (zeny or a coupon), and bought together.
 * Two looks can be kept as favourites. The costs and the order of the styles come from
 * stylingshopinfo.lub (StylingShopLua.js); what the client works out from them is in
 * StylingShopLogic.js.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Camera from 'Renderer/Camera.js';
import Entity from 'Renderer/Entity/Entity.js';
import Session from 'Engine/SessionStorage.js';
import MonsterTable from 'DB/Monsters/MonsterTable.js';
import { isDoram } from 'DB/Jobs/JobClassification.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import StylingShopLua from './StylingShopLua.js';
import {
	STYLE,
	MSI,
	hasCostumeTab,
	styleTable,
	createDisplay,
	copyStyle,
	sessionStyle,
	loadCostumes,
	selectNextStyle,
	selectPreviousStyle,
	stepCostume,
	createInfo,
	updateChangedStyles,
	paymentRows,
	styleChange,
	isSavedStyle,
	saveLikeList,
	parseLikeList
} from './StylingShopLogic.js';
import 'UI/Elements/Elements.js';
import htmlText from './StylingShop.html?raw';
import cssText from './StylingShop.css?raw';

const StylingShop = new GUIComponent('StylingShop', cssText);

StylingShop.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
StylingShop.captureKeyEvents = true;

const TAB = Object.freeze({ BASE: 'base', ACCESSORY: 'accessory', COSTUME: 'costume', FAVORITE: 'favorite' });

// AddTab order: the buttons go down the left column 40px apart
const TABS = [
	{ id: TAB.BASE, bmp: ['tab_hair_off', 'tab_hair_off', 'tab_hair_on'], tip: MSI.BASICSTYLE },
	{
		id: TAB.ACCESSORY,
		bmp: ['tab_accessories_off', 'tab_accessories_off_over', 'tab_accessories_on'],
		tip: MSI.ACCESSORYWND
	},
	{
		id: TAB.COSTUME,
		bmp: ['tab_2ndcostume_off', 'tab_2ndcostume_on_over', 'tab_2ndcostume_on'],
		tip: MSI.SECOND_COSTUMEWND
	},
	{ id: TAB.FAVORITE, bmp: ['tab_favorite_off', 'tab_favorite_off_over', 'tab_favorite_on'], tip: MSI.LIKELISTWND }
];

/**
 * The client keeps one LikeListInfoFile per install, which is one server; the browser keeps one
 * per server, so that characters of the same name on two servers keep their own looks
 */
function likeListKey() {
	return 'StylingShop.LikeListInfoFile' + (Session.ServerName ? '.' + Session.ServerName : '');
}

const ARROW = ['arrow_chr_l_upper_out', 'arrow_chr_l_upper_over', 'arrow_chr_l_upper_over'];
const ARROW_R = ['arrow_chr_r_upper_out', 'arrow_chr_r_upper_over', 'arrow_chr_r_upper_over'];

/**
 * The window's state
 */
let _session = null; // the character's look when the window opened
let _tabs = {}; // tab id -> { el, display, info, entity }
let _visible = TAB.BASE;
let _preview = null; // m_preview: carries the look from one tab to the next
let _slots = [null, null]; // the favourites: { display, info, entity }
let _selectedSlot = 0;
let _paletteSelected = -2; // the pressed colour button, -1 the default one, -2 none
let _accessorySelected = -1;
let _buyEnabled = false;
// The purchase being made, one at a time as in the client: { slot } (the favourite bought, if
// it is one) from Buy until the confirmation is answered and, once sent, until the result
let _purchase = null;
let _prompt = null; // its confirmation, while open
let _opening = false;

/**
 * Load an interface bitmap (data URI), once
 */
const _bmpCache = new Map();
function loadBmp(path) {
	if (!_bmpCache.has(path)) {
		_bmpCache.set(
			path,
			new Promise(resolve => {
				Client.loadFile(
					DB.INTERFACE_PATH + path,
					data => resolve(typeof data === 'string' ? data : null),
					() => resolve(null)
				);
			})
		);
	}
	return _bmpCache.get(path);
}

/**
 * A bitmap greyed as the client draws a disabled icon (CBitmapRes::CreateAuxiliary, grayscale):
 * each opaque pixel the mean of its channels, at least 120
 */
function loadGreyBmp(path) {
	const key = 'grey:' + path;
	if (!_bmpCache.has(key)) {
		_bmpCache.set(
			key,
			loadBmp(path).then(
				uri =>
					uri &&
					new Promise(resolve => {
						const image = new Image();
						image.onload = () => {
							const canvas = document.createElement('canvas');
							canvas.width = image.width;
							canvas.height = image.height;
							const ctx = canvas.getContext('2d');
							ctx.drawImage(image, 0, 0);
							const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
							const px = data.data;
							for (let i = 0; i < px.length; i += 4) {
								const value = Math.max(120, Math.floor((px[i] + px[i + 1] + px[i + 2]) / 3));
								px[i] = px[i + 1] = px[i + 2] = value;
							}
							ctx.putImageData(data, 0, 0);
							resolve(canvas.toDataURL());
						};
						image.onerror = () => resolve(null);
						image.src = uri;
					})
			)
		);
	}
	return _bmpCache.get(key);
}

/**
 * Draw a bitmap as an element's background, sized to it
 */
function setBmp(el, path, sized = true, grey = false) {
	el.dataset.src = path;
	(grey ? loadGreyBmp(path) : loadBmp(path)).then(uri => {
		if (!uri || el.dataset.src !== path) {
			return;
		}
		el.style.backgroundImage = `url(${uri})`;
		if (sized) {
			const image = new Image();
			image.onload = () => {
				if (el.dataset.src === path) {
					el.style.width = image.width + 'px';
					el.style.height = image.height + 'px';
				}
			};
			image.src = uri;
		}
	});
}

/**
 * A bitmap button (UIBitmapButton): out, over and pressed bitmaps; a sticky one keeps its
 * pressed bitmap after a click, until set back
 */
function skinButton(el, bitmaps) {
	el._bitmaps = bitmaps.map(name => (name.includes('/') ? name : 'styleshop/' + name + '.bmp'));
	if (!el._bound) {
		el._bound = true;
		el._hover = false;
		el._down = false;
		el.addEventListener('mouseenter', () => {
			el._hover = true;
			paintButton(el);
		});
		el.addEventListener('mouseleave', () => {
			el._hover = false;
			el._down = false;
			paintButton(el);
		});
		el.addEventListener('mousedown', event => {
			if (event.button === 0) {
				el._down = true;
				paintButton(el);
			}
		});
		el.addEventListener('mouseup', () => {
			el._down = false;
			paintButton(el);
		});
	}
	paintButton(el);
}

function paintButton(el) {
	const [out, over, down] = el._bitmaps;
	const state = el._pressed || el._down ? down || out : el._hover ? over || out : out;
	setBmp(el, state);
}

function setPressed(el, pressed) {
	el._pressed = pressed;
	paintButton(el);
}

/**
 * The character's look, as CSession keeps it
 */
function sessionLook() {
	const entity = Session.Entity;
	const job = entity._job;
	// CPc's body costume. Up to PACKETVER 20231220 LOOK_BODY2 is a flag, the body drawn for 1 the
	// job's 2nd costume (the one the entity view loaded); after it, the costume's job, 0 or 1 none
	let bodyCostume = job;
	if (PACKETVER.value <= 20231220) {
		if (entity.body > 0 && entity._bodyStyleJob) {
			bodyCostume = entity._bodyStyleJob;
		}
	} else if (entity.body > 1) {
		bodyCostume = entity.body;
	}
	return {
		name: entity.display.name,
		job,
		displayJob: entity.job,
		sex: entity.sex,
		head: entity.head,
		headPalette: entity.headpalette,
		bodyPalette: entity.bodypalette,
		bodyCostume,
		top: entity.accessory2,
		mid: entity.accessory3,
		bottom: entity.accessory,
		robe: entity.robe,
		// CZ_REQ_STYLE_CHANGE (before CZ_REQ_STYLE_CHANGE2) has no body style to buy
		buysBodyStyle: PACKETVER.value >= 20180516,
		// read when the costs are worked out, as CheckPayment reads g_session
		get zeny() {
			return Session.zeny;
		},
		get bank() {
			return Session.bankMoney || 0;
		},
		hasItem: id => !!(Inventory.getItemById && Inventory.getItemById(id))
	};
}

const call = (name, ...args) => StylingShopLua.call(name, ...args);

/**
 * Open the window (ZC_UI_OPEN type 1): the lua first, the first time
 */
StylingShop.open = function open() {
	if (this.__active || _opening) {
		return;
	}
	_opening = true;
	StylingShopLua.load()
		.then(() => {
			_opening = false;
			if (!this.__active && Session.Entity) {
				this.create();
			}
		})
		.catch(error => {
			_opening = false;
			console.error('[StylingShop] ', error);
		});
};

/**
 * UIStylingShopWnd::OnCreate and its tabs'
 */
StylingShop.create = function create() {
	_session = sessionLook();
	_visible = TAB.BASE;
	_selectedSlot = 0;
	_paletteSelected = -2;
	_accessorySelected = -1;

	this.append();
	this._host.style.left = Math.max(0, Math.floor((window.innerWidth - 480) / 2)) + 'px';
	this._host.style.top = Math.max(0, Math.floor((window.innerHeight - 330) / 2)) + 'px';

	const root = this.getRoot();
	root.querySelectorAll('.bmp[data-bmp]').forEach(el => setBmp(el, 'styleshop/' + el.dataset.bmp));

	createTabs(root);
	createDisplays(root);
	createPalettes(root);
	createShowcase(root);
	createFavorites(root);

	const zeny = DB.getMessage(MSI.BANK_3) + ' ' + Number(_session.zeny).toLocaleString('en-US') + 'z';
	root.querySelector('.onhand').textContent = zeny;

	_preview = createDisplay(_session);
	showTab(TAB.BASE);
	Renderer.render(renderDisplays);
};

StylingShop.init = function init() {
	const root = this.getRoot();
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.close').addEventListener('click', () => this.close());

	const buy = root.querySelector('.buy');
	buy.addEventListener('click', () => this.buy());

	// the tooltips (UIWindow::SetTooltip)
	const base = root.querySelector('#StylingShop');
	const tooltip = root.querySelector('.tooltip');
	base.addEventListener('mousemove', event => {
		const target = event.composedPath().find(el => el.dataset && el.dataset.tip);
		if (!target) {
			tooltip.style.display = 'none';
			return;
		}
		const rect = base.getBoundingClientRect();
		tooltip.textContent = target.dataset.tip;
		tooltip.style.display = 'block';
		tooltip.style.left = Math.min(event.clientX - rect.left + 12, 480 - tooltip.offsetWidth) + 'px';
		tooltip.style.top = event.clientY - rect.top + 16 + 'px';
	});
	base.addEventListener('mouseleave', () => {
		tooltip.style.display = 'none';
	});
};

/**
 * ID_CLOSE. The 2026 client sends CZ_REQ_STYLE_CLOSE only after a purchase, but the server keeps
 * the character busy (no NPC, skill or item) until it gets it, as Ragexe is left after closing
 * without buying: it is sent whenever the window closes
 */
StylingShop.close = function close() {
	if (this.__active) {
		Network.sendPacket(new PACKET.CZ.REQ_STYLE_CLOSE());
		this.remove();
	}
};

StylingShop.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		this.close();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * ZC_STYLE_CHANGE_RES (CGameMode::ReceiveCharacterRenameResult)
 */
StylingShop.onResult = function onResult(flag) {
	if (flag === 0) {
		// UIMyStyleWnd::RemoveSelectedStyle: the favourite bought is taken off the list, once it is
		const bought = _purchase && _purchase.slot ? _slots.indexOf(_purchase.slot) : -1;
		_purchase = null;
		if (bought >= 0) {
			removeSlot(bought);
		}
		// msgstringtable writes the line break as \n, which the client unescapes when it loads the table
		UIManager.showMessageBox(DB.getMessage(MSI.SUCCESS).replace(/\\n/g, '\n'), 'ok');
		// with CZ_REQ_STYLE_CLOSE
		this.close();
	} else if (flag === 1 || flag === 2) {
		_purchase = null;
		refresh();
		UIManager.showMessageBox(DB.getMessage(MSI.SKILL_FAIL), 'ok');
	}
};

/**
 * ID_BUY: ask, then buy what the visible tab lists
 */
StylingShop.buy = function buy() {
	if (!_buyEnabled || _purchase) {
		return;
	}
	// what is bought is what the question was asked about, whatever is clicked while it is open
	const slot = _visible === TAB.FAVORITE ? _slots[_selectedSlot] : null;
	const source = _visible === TAB.FAVORITE ? slot : _tabs[_visible];
	const fields = source && styleChange(call, source.info, source.display, _session);
	if (!fields) {
		return;
	}
	// the client's confirmation is modal: the window takes no clicks while it asks
	const purchase = { slot };
	_purchase = purchase;
	setBusy(true);
	_prompt = UIManager.showPromptBox(
		DB.getMessage(MSI.ADJUST_NEW_CHAR_STYLE),
		'ok',
		'cancel',
		() => {
			if (!this.__active || _purchase !== purchase) {
				return;
			}
			_prompt = null;
			setBusy(false);
			const pkt = new PACKET.CZ.REQ_STYLE_CHANGE();
			Object.assign(pkt, fields);
			Network.sendPacket(pkt);
			// Buy stays off until ZC_STYLE_CHANGE_RES
			refresh();
		},
		() => {
			if (_purchase === purchase) {
				_prompt = null;
				_purchase = null;
				setBusy(false);
				refresh();
			}
		}
	);
};

function setBusy(busy) {
	const root = StylingShop.__active ? StylingShop.getRoot() : null;
	const ui = root && root.querySelector('#StylingShop');
	if (ui) {
		ui.classList.toggle('busy', busy);
	}
}

/**
 * The tab buttons (UIStylingShopWnd::AddTab) and their pages
 */
function createTabs(root) {
	const column = root.querySelector('.tabs');
	column.innerHTML = '';
	const costume = hasCostumeTab(_session.displayJob);

	TABS.forEach((tab, index) => {
		const button = document.createElement('div');
		button.className = 'btn tabbtn ' + tab.id;
		button.style.left = '3px';
		button.style.top = 21 + index * 40 + 'px';
		button.dataset.tip = DB.getMessage(tab.tip);
		// a job without 2nd-costume bodies sees the tab, greyed, and it does nothing
		const bitmaps = tab.id === TAB.COSTUME && !costume ? [tab.bmp[0], tab.bmp[0], tab.bmp[0]] : tab.bmp;
		skinButton(button, bitmaps);
		button.addEventListener('click', () => showTab(tab.id));
		column.appendChild(button);

		_tabs[tab.id] = { el: root.querySelector('.tab.' + tab.id), button };
	});
}

/**
 * UIStylingShopWnd::SendMsg ID_BASE..: the look carries over to the tab opened
 */
function showTab(id) {
	if (id === TAB.COSTUME && !hasCostumeTab(_session.displayJob)) {
		return;
	}

	if (_visible !== TAB.FAVORITE && _tabs[_visible].display && _tabs[_visible].el.classList.contains('visible')) {
		copyStyle(_preview, _tabs[_visible].display);
	}

	for (const tab of TABS) {
		const page = _tabs[tab.id];
		if (tab.id === id) {
			if (id !== TAB.FAVORITE) {
				copyStyle(page.display, _preview);
			}
			page.el.classList.add('visible');
			setPressed(page.button, true);
		} else {
			page.el.classList.remove('visible');
			setPressed(page.button, false);
		}
	}
	_visible = id;
	refresh();
}

/**
 * A preview: its canvas, shadow and, outside the favourites, its buttons (UIDisplayCharacter::CreateButtons)
 */
function createDisplayElements(container, width, height, withButtons, display) {
	container.innerHTML = '';
	const shadow = document.createElement('div');
	shadow.className = 'bmp shadow';
	shadow.style.left = Math.round(width * 0.55) - 40 + 'px';
	shadow.style.top = Math.round(height * 0.877) - 17 + 'px';
	setBmp(shadow, 'styleshop/shadow_chr_off.bmp');
	container.appendChild(shadow);

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	container.appendChild(canvas);

	if (!withButtons) {
		return { canvas, shadow };
	}

	const button = (x, y, bitmaps, action, name) => {
		const el = document.createElement('div');
		el.className = 'btn ' + (name || '');
		el.style.left = x + 'px';
		el.style.top = y + 'px';
		skinButton(el, bitmaps);
		el.addEventListener('click', () => {
			action();
			refresh();
		});
		container.appendChild(el);
		return el;
	};

	const tableOf = type => styleTable(type, _session.displayJob);
	button(11, 90, ARROW, () => {
		display.head = selectPreviousStyle(call, tableOf(STYLE.HEAD_STYLE), display.head, _session);
	});
	button(231, 90, ARROW_R, () => {
		display.head = selectNextStyle(call, tableOf(STYLE.HEAD_STYLE), display.head, _session);
	});
	button(11, 117, ARROW, () => {
		display.bodyStyle = selectPreviousStyle(call, tableOf(STYLE.BODY_PALETTE), display.bodyStyle, _session);
	});
	button(231, 117, ARROW_R, () => {
		display.bodyStyle = selectNextStyle(call, tableOf(STYLE.BODY_PALETTE), display.bodyStyle, _session);
	});
	const favorite = button(
		7,
		174,
		['btn_favorite_off', 'btn_favorite_off_over', 'btn_favorite_on'],
		() => addFavorite(display, favorite),
		'favorite'
	);
	button(7, 193, ['btn_refresh_out', 'btn_refresh_over', 'btn_refresh_press'], () => {
		Object.assign(display, sessionStyle(_session));
	});
	const half = Math.floor(width * 0.5);
	button(half - 21, 212, ['btn_rotatearrow_l_out', 'btn_rotatearrow_l_over', 'btn_rotatearrow_l_press'], () => {
		display.direction = display.direction >= 7 ? 0 : display.direction + 1;
	});
	button(half, 212, ['btn_rotatearrow_r_out', 'btn_rotatearrow_r_over', 'btn_rotatearrow_r_press'], () => {
		display.direction = display.direction <= 0 ? 7 : display.direction - 1;
	});

	return { canvas, shadow, favorite };
}

function createDisplays(root) {
	for (const id of [TAB.BASE, TAB.ACCESSORY, TAB.COSTUME]) {
		const page = _tabs[id];
		const display = createDisplay(_session);
		loadCostumes(call, display, _session);
		page.display = display;
		page.info = createInfo();
		page.view = createDisplayElements(page.el.querySelector('.display'), 243, 226, true, display);
		page.infoEl = page.el.querySelector('.info');
	}

	const costume = _tabs[TAB.COSTUME];
	const step = forward => () => {
		stepCostume(costume.display, forward);
		refresh();
	};
	const prev = costume.el.querySelector('.job.prev');
	const next = costume.el.querySelector('.job.next');
	skinButton(prev, ARROW);
	skinButton(next, ARROW_R);
	prev.onclick = step(false);
	next.onclick = step(true);
}

/**
 * The hair colours (UIBasicStylingWnd::OnCreate): one button per HeadPalette goods, and the
 * default colour
 */
function createPalettes(root) {
	const page = _tabs[TAB.BASE];
	const container = page.el.querySelector('.palettes');
	container.innerHTML = '';
	const count = call('StylingShop_GetSizeInTable', styleTable(STYLE.HEAD_PALETTE, _session.displayJob))[0] | 0;
	const buttons = [];

	const choose = index => {
		const display = page.display;
		if (index >= 0) {
			let coloring = true;
			if (isDoram(_session.displayJob)) {
				coloring = call('StylingShop_GetIsColoring_by_goods', display.head)[0] === true;
			}
			if (coloring) {
				display.headPalette = index + 1;
			} else {
				UIManager.showMessageBox(DB.getMessage(MSI.IS_NOT_COLORING_HEAD), 'ok');
			}
		} else {
			display.headPalette = 0;
		}
		_paletteSelected = index;
		buttons.forEach((button, i) => setPressed(button, i === index));
		setPressed(defaultButton, index === -1);
		refresh();
	};

	for (let i = 0; i < count; ++i) {
		const button = document.createElement('div');
		const name = 'color' + String(i + 1).padStart(2, '0');
		button.className = 'btn palette';
		button.style.left = 18 * (i % 4) + 108 + 'px';
		button.style.top = 18 * Math.floor(i / 4) + 237 + 'px';
		skinButton(button, [name + '_off', name + '_off_over', name + '_on']);
		button.addEventListener('click', () => choose(i));
		container.appendChild(button);
		buttons.push(button);
	}

	const defaultButton = document.createElement('div');
	defaultButton.className = 'btn palette default';
	defaultButton.style.left = '77px';
	defaultButton.style.top = '256px';
	skinButton(defaultButton, ['color00_off', 'color00_off', 'color00_on']);
	defaultButton.addEventListener('click', () => choose(-1));
	container.appendChild(defaultButton);
}

/**
 * The accessories on sale (UIAccessoryShowCase::LoadAccessories): five to a row, top, middle
 * then lower headgear
 */
function createShowcase(root) {
	const page = _tabs[TAB.ACCESSORY];
	const container = page.el.querySelector('.showcase');
	container.innerHTML = '';
	const frames = [];
	let shown = 0;

	[
		['TopAccessory', 'top'],
		['MidAccessory', 'middle'],
		['BottomAccessory', 'bottom']
	].forEach(([table, slot]) => {
		const count = call('StylingShop_GetSizeInTable', table)[0] | 0;
		for (let order = 1; order <= count; ++order) {
			const itemId = call('StylingShop_GetGoods', table, order)[0] | 0;
			if (isDoram(_session.displayJob) && call('StylingShop_GetIsDoram_by_goods', table, itemId)[0] !== true) {
				continue;
			}
			const index = shown++;
			const column = index % 5;
			const row = Math.floor(index / 5);
			const it = DB.getItemInfo(itemId);

			const frame = document.createElement('div');
			frame.className = 'bmp';
			frame.style.left = 31 * column + 6 + 'px';
			frame.style.top = 31 * row + 18 + 'px';
			setBmp(frame, 'styleshop/shadow_item_off.bmp');
			container.appendChild(frame);
			frames.push(frame);

			const button = document.createElement('div');
			button.className = 'btn accessory';
			button.style.left = 31 * column + 8 + 'px';
			button.style.top = 31 * row + 8 + 'px';
			button.style.width = '24px';
			button.style.height = '24px';
			button.dataset.tip = it.identifiedDisplayName || '';
			if (it.identifiedResourceName) {
				setBmp(button, 'item/' + it.identifiedResourceName + '.bmp');
			}
			button.addEventListener('click', () => {
				_accessorySelected = index;
				frames.forEach((el, i) =>
					setBmp(el, 'styleshop/' + (i === index ? 'shadow_item_on.bmp' : 'shadow_item_off.bmp'))
				);
				toggleAccessory(page.display, itemId, slot);
				refresh();
			});
			// UM_BMP_RBTN_UP: the item's description
			button.addEventListener('contextmenu', event => {
				event.preventDefault();
				event.stopImmediatePropagation();
				ItemInfo.append();
				ItemInfo.uid = itemId;
				ItemInfo.setItem({ ITID: itemId, IsIdentified: 1, count: 1 });
			});
			container.appendChild(button);
		}
	});
}

/**
 * UIAccessoryShowCase::ToggleStylingAccessory: put it on, or off again
 */
function toggleAccessory(display, itemId, slot) {
	const view = DB.getItemInfo(itemId).ClassNum | 0;
	const keys = {
		top: ['topAccessory', 'topAccessoryItemId'],
		middle: ['middleAccessory', 'middleAccessoryItemId'],
		bottom: ['bottomAccessory', 'bottomAccessoryItemId']
	}[slot];
	if (view !== display[keys[0]]) {
		display[keys[1]] = itemId;
		display[keys[0]] = view;
	} else {
		display[keys[1]] = 0;
		display[keys[0]] = 0;
	}
}

/**
 * The favourites (UIMyStyleWnd::OnCreate, LoadLikeList)
 */
function createFavorites(root) {
	const page = _tabs[TAB.FAVORITE];
	page.el.querySelector('.slots').innerHTML = '';
	_slots = [null, null];

	let saved = '';
	try {
		saved = localStorage.getItem(likeListKey()) || '';
	} catch {
		saved = '';
	}
	for (const style of parseLikeList(saved)) {
		if (style.characterName !== _session.name || style.slotNum > 1) {
			continue;
		}
		const display = createDisplay(_session);
		Object.assign(display, {
			slotNumber: style.slotNum,
			robe: style.robe | 0,
			head: style.headStyle | 0,
			job: style.bodyStyle | 0,
			headPalette: style.headPaletteNum | 0,
			bodyStyle: style.bodyPaletteNum | 0,
			topAccessory: style.topAccNum | 0,
			middleAccessory: style.midAccNum | 0,
			bottomAccessory: style.bottomAccNum | 0,
			topAccessoryItemId: accessoryItemId('TopAccessory', style.topAccNum | 0),
			middleAccessoryItemId: accessoryItemId('MidAccessory', style.midAccNum | 0),
			bottomAccessoryItemId: accessoryItemId('BottomAccessory', style.bottomAccNum | 0)
		});
		addSlot(style.slotNum, display);
	}

	const select = page.el.querySelector('.select');
	select.onmousedown = event => {
		if (event.button !== 0) {
			return;
		}
		_selectedSlot = event.offsetX < 220 ? 0 : 1;
		_slots.forEach((slot, i) => {
			if (slot) {
				setBmp(
					slot.view.shadow,
					'styleshop/' + (i === _selectedSlot ? 'shadow_chr_on.bmp' : 'shadow_chr_off.bmp')
				);
			}
		});
		refresh();
	};
	// UM_REFRESH_PAGES: try the favourite on in the hair tab
	select.ondblclick = () => {
		const slot = _slots[_selectedSlot];
		if (slot) {
			copyStyle(_preview, slot.display);
			showTab(TAB.BASE);
		}
	};

	page.el.querySelectorAll('.btn.delete').forEach(button => {
		skinButton(button, ['btn_delete_out', 'btn_delete_over', 'btn_delete_press']);
		button.onclick = () => {
			const index = Number(button.dataset.slot);
			UIManager.showPromptBox(DB.getMessage(MSI.DELETE_CHAR), 'ok', 'cancel', () => {
				removeSlot(index);
				refresh();
			});
		};
	});
	page.el.querySelectorAll('.btn.rotate').forEach(button => {
		const left = button.classList.contains('left');
		skinButton(
			button,
			left
				? ['btn_rotatearrow_l_out', 'btn_rotatearrow_l_over', 'btn_rotatearrow_l_press']
				: ['btn_rotatearrow_r_out', 'btn_rotatearrow_r_over', 'btn_rotatearrow_r_press']
		);
		button.onclick = () => {
			const slot = _slots[Number(button.dataset.slot)];
			if (slot) {
				const d = slot.display;
				d.direction = left ? (d.direction >= 7 ? 0 : d.direction + 1) : d.direction <= 0 ? 7 : d.direction - 1;
			}
		};
	});
	updateSlotButtons();
}

/**
 * The accessory a saved view id was bought as (LoadLikeList)
 */
function accessoryItemId(table, view) {
	if (!view) {
		return 0;
	}
	const count = call('StylingShop_GetSizeInTable', table)[0] | 0;
	for (let index = 1; index <= count; ++index) {
		const goods = call('StylingShop_GetGoods', table, index)[0] | 0;
		if ((DB.getItemInfo(goods).ClassNum | 0) === view) {
			return goods;
		}
	}
	return 0;
}

/**
 * A favourite's page (UISlotOfMyStyleWnd): its preview, and its costs under it
 */
function addSlot(index, from) {
	const page = _tabs[TAB.FAVORITE];
	const el = document.createElement('div');
	el.className = 'slot';
	el.style.left = 220 * index + 'px';
	el.innerHTML = '<div class="display"></div><div class="info narrow"></div>';
	page.el.querySelector('.slots').appendChild(el);

	const display = createDisplay(_session);
	loadCostumes(call, display, _session);
	copyStyle(display, from);
	display.slotNumber = index;

	_slots[index] = {
		el,
		display,
		info: createInfo(),
		infoEl: el.querySelector('.info'),
		view: createDisplayElements(el.querySelector('.display'), 218, 225, false, display)
	};
}

function removeSlot(index) {
	const slot = _slots[index];
	if (slot) {
		slot.el.remove();
		_slots[index] = null;
	}
	updateSlotButtons();
	saveFavorites();
}

function updateSlotButtons() {
	const page = _tabs[TAB.FAVORITE];
	if (!page) {
		return;
	}
	page.el.querySelectorAll('.btn[data-slot]').forEach(button => {
		button.classList.toggle('hidden', !_slots[Number(button.dataset.slot)]);
	});
}

/**
 * ID_BOOKMARK (UIStylingShopWnd::AddToMyStyle): keep the look in the first free slot
 */
function addFavorite(display, button) {
	if (button._favorite) {
		return;
	}
	const index = _slots.findIndex(slot => !slot);
	if (index < 0) {
		button.dataset.tip = DB.getMessage(MSI.FAIL_TO_ADD_CHAR_TO_LIKE);
		return;
	}
	display.slotNumber = index;
	addSlot(index, display);
	updateSlotButtons();
	saveFavorites();
	UIManager.showMessageBox(DB.getMessage(MSI.REGISTER_BOOKMARK), 'ok');
}

/**
 * UIMyStyleWnd::SaveLikeList, kept in the browser instead of savedata\LikeListInfoFile.lua
 */
function saveFavorites() {
	if (!_session) {
		return;
	}
	try {
		const saved = localStorage.getItem(likeListKey()) || '';
		localStorage.setItem(
			likeListKey(),
			saveLikeList(
				saved,
				_session.name,
				_slots.map(slot => (slot ? slot.display : null))
			)
		);
	} catch {
		// no storage
	}
}

/**
 * Bring every visible part up to date, as the client's Paint does each frame
 */
function refresh() {
	const root = StylingShop.getRoot && StylingShop.__active ? StylingShop.getRoot() : null;
	if (!root || !_tabs[TAB.BASE] || !_tabs[TAB.BASE].display) {
		return;
	}

	refreshFavoriteButton();

	if (_visible === TAB.FAVORITE) {
		_slots.forEach(slot => {
			if (slot) {
				drawInfo(slot.infoEl, slot.info, slot.display, 'narrow', 13);
			}
		});
		const slot = _slots[_selectedSlot];
		setBuyEnabled(root, !!(slot && slot.info.buyable));
	} else {
		const page = _tabs[_visible];
		// the rows are an eighth of the list's height: 283 beside the preview, 113 under it
		const narrow = _visible === TAB.ACCESSORY;
		drawInfo(page.infoEl, page.info, page.display, narrow ? 'narrow' : 'wide', narrow ? 14 : 35);
		setBuyEnabled(root, page.info.buyable);
	}

	if (_visible === TAB.COSTUME) {
		const job = _tabs[TAB.COSTUME].display.job;
		_tabs[TAB.COSTUME].el.querySelector('.jobname').textContent = MonsterTable[job] || '';
	}
}

/**
 * UIStylingShopWnd::RefreshFavoriteButton: the heart is full for a look already kept
 */
function refreshFavoriteButton() {
	if (_visible === TAB.FAVORITE) {
		return;
	}
	const page = _tabs[_visible];
	const button = page.view.favorite;
	const favorite = isSavedStyle(
		_slots.map(slot => (slot ? slot.display : null)),
		page.display
	);
	const full = _slots.every(Boolean);
	if (!full) {
		button.dataset.tip = '';
	}
	button._favorite = favorite;
	skinButton(
		button,
		favorite
			? ['btn_favorite_on', 'btn_favorite_on', 'btn_favorite_on']
			: ['btn_favorite_off', 'btn_favorite_off', 'btn_favorite_off']
	);
}

function setBuyEnabled(root, enabled) {
	enabled = enabled && !_purchase;
	_buyEnabled = enabled;
	skinButton(
		root.querySelector('.buy'),
		enabled
			? ['btn_buy_out', 'btn_buy_over', 'btn_buy_down']
			: ['btn_buy_disable', 'btn_buy_disable', 'btn_buy_disable']
	);
}

/**
 * UIShowInfoWnd::Paint: the changed styles, their costs and the check boxes
 *
 * @param {HTMLElement} el
 * @param {object} info
 * @param {object} display
 * @param {string} layout - 'wide' (a row each, icons, dotted lines) or 'narrow' (two columns)
 * @param {number} rowHeight - the window's height / 8
 */
function drawInfo(el, info, display, layout, rowHeight) {
	updateChangedStyles(call, info, display, _session);
	const rows = paymentRows(call, info, display, _session);
	const wide = layout === 'wide';
	let html = '';

	const checkPos = index =>
		wide ? [20, rowHeight * index + 6] : [(index % 2) * 105 + 7, rowHeight * Math.floor(index / 2) + 1];
	const textPos = index =>
		wide ? [71, rowHeight * index + 6] : [index % 2 ? 125 : 20, rowHeight * Math.floor(index / 2)];
	const bmp = name => `data-bmp="styleshop/${name}.bmp"`;

	if (wide) {
		for (let i = 0; i < 8; ++i) {
			const [x, y] = checkPos(i);
			html += `<div class="bmp" ${bmp('line_dotted_1px_light')} style="left:${x}px;top:${y + 17}px"></div>`;
		}
	}

	rows.forEach((row, index) => {
		const [cx, cy] = checkPos(index);
		const [x, y] = textPos(index);
		const tip = row.tooltip ? ` data-tip="${escapeAttr(DB.getMessage(row.tooltip))}"` : '';
		html += `<div class="bmp" ${bmp(wide ? 'checkbox_off' : 'checkbox_mini_off')} style="left:${cx}px;top:${cy}px"></div>`;
		if (info.checks[index]) {
			html += `<div class="bmp" ${bmp(wide ? 'check_able' : 'checkbox_mini_on')} style="left:${cx}px;top:${cy}px"></div>`;
		}
		// the check box carries the tooltip
		html += `<div class="check" style="left:${cx}px;top:${cy}px;width:17px;height:13px"${tip}></div>`;

		const color = row.payable ? '#5a5a84' : '#bfbfbf';
		const iconY = rowHeight * index - 2;
		const icon = (path, enabled) =>
			wide
				? `<div class="icon" data-icon="${path}" ${enabled ? '' : ' data-grey="1"'} style="left:41px;top:${iconY}px"></div>`
				: '';
		const text = (value, strike, textColor) =>
			`<div class="text" style="left:${x}px;top:${y}px;color:${textColor || color}"${strike ? ' data-strike="1"' : ''}>${escapeHtml(value)}</div>`;

		switch (row.kind) {
			case 'zeny':
				html += icon(row.iconItem ? itemIcon(row.iconItem) : 'styleshop/icon_zeny.bmp', row.payable);
				html += text(row.zeny + 'Zeny', !row.payable);
				break;
			case 'item':
				html += icon(itemIcon(row.iconItem), row.payable);
				html += text(itemName(row.itemId), !row.payable);
				break;
			case 'item icon':
				html += icon(itemIcon(row.iconItem), false);
				break;
			case 'coupon box':
				html += icon(itemIcon(row.iconItem), true);
				html += text(itemName(row.costumeItemId), false);
				break;
			case 'reset':
				html += icon('styleshop/icon_color_off.bmp', true);
				html += text(DB.getMessage(MSI.COLOR_RESET), false, '#5a5a84');
				break;
			case 'costume':
				html += icon('styleshop/icon_zeny.bmp', true);
				html += text('0Zeny', false, '#5a5a84');
				break;
		}
	});

	// nothing changed yet: the opening comment, word-wrapped
	if (!rows.length && wide) {
		html += `<div class="comment">${escapeHtml(DB.getMessage(MSI.OPENING_COMMENT))}</div>`;
	}

	el.innerHTML = html;
	el.querySelectorAll('[data-bmp]').forEach(node => setBmp(node, node.dataset.bmp));
	el.querySelectorAll('[data-icon]').forEach(node => setBmp(node, node.dataset.icon, true, !!node.dataset.grey));
	// FillRegion(x - 2, y + 5, width + 2, 1): the struck-through costs
	el.querySelectorAll('[data-strike]').forEach(node => {
		const line = document.createElement('div');
		line.className = 'strike';
		line.style.left = node.offsetLeft - 2 + 'px';
		line.style.top = node.offsetTop + 4 + 'px';
		line.style.width = node.offsetWidth + 2 + 'px';
		el.appendChild(line);
	});
}

function itemIcon(itemId) {
	const it = DB.getItemInfo(itemId);
	return 'item/' + (it.identifiedResourceName || '') + '.bmp';
}

function itemName(itemId) {
	return DB.getItemInfo(itemId).identifiedDisplayName || '';
}

function escapeHtml(text) {
	return String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

const escapeAttr = escapeHtml;

/**
 * The previews (UIDisplayCharacter::Paint): the character with the look tried on, each frame
 */
const _entities = new Map();
const _animation = {
	tick: 0,
	frame: 0,
	repeat: true,
	play: true,
	next: false,
	delay: 0,
	save: false
};
const _cleanColor = new Float32Array([1.0, 1.0, 1.0, 1.0]);
const _savedColor = new Float32Array(4);

function previewEntity(key, display) {
	let entity = _entities.get(key);
	if (!entity) {
		entity = new Entity();
		entity.set({
			GID: 'STYLINGSHOP_' + key,
			objecttype: Entity.TYPE_PC,
			job: _session.displayJob,
			sex: _session.sex,
			name: '',
			hideShadow: true
		});
		entity._look = {};
		_entities.set(key, entity);
	}

	// CSession::GetBodyStyle: the body a costume draws, by the packet version's meaning of LOOK_BODY2
	const body = display.job === _session.job ? 0 : PACKETVER.value > 20231220 ? display.job : display.job > 1 ? 1 : 0;
	const look = {
		head: display.head,
		headpalette: display.headPalette,
		body,
		bodypalette: display.bodyStyle,
		accessory: display.bottomAccessory,
		accessory2: display.topAccessory,
		accessory3: display.middleAccessory,
		robe: display.robe
	};
	for (const field of Object.keys(look)) {
		if (entity._look[field] !== look[field]) {
			entity._look[field] = look[field];
			entity[field] = look[field];
		}
	}
	return entity;
}

function drawPreview(key, canvas, display) {
	const ctx = canvas.getContext('2d');
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	const entity = previewEntity(key, display);

	_savedColor.set(entity.effectColor);
	entity.effectColor.set(_cleanColor);
	Camera.direction = 0;
	entity.direction = display.direction;
	entity.headDir = 0;
	entity.action = entity.ACTION.IDLE;
	entity.animation = _animation;

	// FuncDrawWNDChar at (width / 2, height - 33); the 2D renderer draws 17.5px above the point it is given
	SpriteRenderer.bind2DContext(ctx, Math.floor(canvas.width / 2), canvas.height - 33 + 18);
	entity.renderEntity(ctx);
	entity.effectColor.set(_savedColor);
}

function renderDisplays() {
	if (!StylingShop.__active || !_session) {
		return;
	}
	if (_visible === TAB.FAVORITE) {
		_slots.forEach((slot, index) => {
			if (slot) {
				drawPreview('slot' + index, slot.view.canvas, slot.display);
			}
		});
	} else {
		const page = _tabs[_visible];
		drawPreview(_visible, page.view.canvas, page.display);
	}
}

StylingShop.onRemove = function onRemove() {
	saveFavorites();
	Renderer.stop(renderDisplays);
	_entities.clear();
	_tabs = {};
	_slots = [null, null];
	// the window closed while it asked: the question goes with it
	if (_prompt) {
		_prompt.remove();
		_prompt = null;
	}
	// the DOM is kept for the next opening: it must not keep blocking clicks
	const ui = this.getRoot() && this.getRoot().querySelector('#StylingShop');
	if (ui) {
		ui.classList.remove('busy');
	}
	_purchase = null;
	_session = null;
};

export default UIManager.addComponent(StylingShop);
