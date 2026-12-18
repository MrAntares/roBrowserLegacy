/**
 * UI/Components/CashEmotionList/CashEmotionList.js
 *
 * The emotion list of clients from 2023-07-05 (the client's
 * UICashEmotionListWnd, WID_CASHEMOTIONLISTWND): the basic emotions, the
 * packs bought, the packs on sale and a search, as vertical tabs. Alt+L and
 * the macro window's emotion button open it instead of the old emotion window.
 * A click puts an emotion's command in the macro or chat input, a double
 * click plays it (CZ_REQ_EMOTION_EXPANSION).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ShortCuts from 'UI/Components/ShortCuts/ShortCuts.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import Emoticons from 'UI/Components/Emoticons/Emoticons.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import { attachButtonTooltip, showButtonTooltip, hideButtonTooltip, shortcutText } from 'UI/GUI/ButtonTooltip.js';
import CashEmotionManager, { BASE_PACK, formatMessage } from 'DB/CashEmotion/CashEmotionManager.js';
import {
	isSupported,
	playEmotion,
	hasBasicSkill,
	sendBuyRequest,
	setWindow,
	lookupMessage,
	refreshSaleSchedule
} from 'Engine/MapEngine/CashEmotion.js';
import {
	PIECE_SIZE,
	PACK,
	SCROLLBAR,
	LIST,
	basicPiecePosition,
	packPiecePosition,
	searchPackLayout,
	scrollState,
	thumbPieces
} from './CashEmotionLayout.js';
import htmlText from './CashEmotionList.html?raw';
import cssText from './CashEmotionList.css?raw';

/** MSI_EMOTION_LIST: "Emoji List" */
const MSI_EMOTION_LIST = 542;

/** CashEmotionTab */
export const TAB = { BASIC: 1, PURCHASED: 2, UNPURCHASED: 3, SEARCH: 4 };

const TAB_FILES = {
	[TAB.BASIC]: 'tap_basic',
	[TAB.PURCHASED]: 'tap_bought',
	[TAB.UNPURCHASED]: 'tap_unbought',
	[TAB.SEARCH]: 'tap_search'
};

const FOLDER = 'cashemotion/';

/** CashEmotionListWndInfo::Reset */
const DEFAULT_POSITION = { x: 200, y: 150 };

const CashEmotionList = new GUIComponent('CashEmotionList', cssText);

CashEmotionList.render = () => htmlText;

// Escape closes this window before the game menu's handler sees it (that one would open the menu)
CashEmotionList.captureKeyEvents = true;

/** m_tab */
let _tab = TAB.BASIC;
/** Each list's filter (Filter()) and scroll position */
const _lists = {
	[TAB.BASIC]: { filter: null, scroll: 0, height: 0 },
	[TAB.PURCHASED]: { filter: '', scroll: 0, height: 0 },
	[TAB.UNPURCHASED]: { filter: '', scroll: 0, height: 0 },
	[TAB.SEARCH]: { filter: '', scroll: 0, height: 0 }
};
/** m_placement */
let _position = null;

// ─── Bitmaps and sprites ────────────────────────────────

const _bitmaps = new Map();

/**
 * A bitmap of the interface folder as a data URI
 *
 * @param {string} path
 * @param {function(string)} callback
 */
function loadBitmap(path, callback) {
	let entry = _bitmaps.get(path);
	if (!entry) {
		entry = { uri: null, waiting: [] };
		_bitmaps.set(path, entry);
		Client.loadFile(
			DB.INTERFACE_PATH + path,
			uri => {
				entry.uri = typeof uri === 'string' ? uri : null;
				entry.waiting.splice(0).forEach(fn => entry.uri && fn(entry.uri));
			},
			() => {
				entry.waiting.length = 0;
			}
		);
	}
	if (entry.uri) {
		callback(entry.uri);
	} else {
		entry.waiting.push(callback);
	}
}

/**
 * Give an element a bitmap as its background
 *
 * @param {HTMLElement} el
 * @param {?string} path
 */
function setBitmap(el, path) {
	el.dataset.bitmap = path || '';
	if (!path) {
		el.style.backgroundImage = '';
		return;
	}
	loadBitmap(path, uri => {
		if (el.dataset.bitmap === path) {
			el.style.backgroundImage = `url(${uri})`;
		}
	});
}

const _sprites = new Map();

/**
 * An emotion's .spr and .act, once
 *
 * @param {object} emotion
 * @param {function({spr: Sprite, act: Action})} callback
 */
function loadSprite(emotion, callback) {
	const key = emotion.spr + '|' + emotion.act;
	let entry = _sprites.get(key);
	if (!entry) {
		entry = { data: null, waiting: [] };
		_sprites.set(key, entry);
		const path = file => 'data/sprite/' + file.replace(/\\/g, '/');
		const fail = error => {
			console.error('[CashEmotion] ' + (error && error.message ? error.message : error));
			entry.waiting.length = 0;
		};
		// raw bytes in their own cache: the same files over an actor are the renderer's decoded
		// sprite and action (Client.loadFile), which must not meet these
		Client.getRawFile(
			path(emotion.spr),
			spr =>
				Client.getRawFile(
					path(emotion.act),
					act => {
						try {
							entry.data = { spr: new Sprite(spr), act: new Action(act) };
						} catch (error) {
							fail(error);
							return;
						}
						entry.waiting.splice(0).forEach(fn => fn(entry.data));
					},
					fail
				),
			fail
		);
	}
	if (entry.data) {
		callback(entry.data);
	} else {
		entry.waiting.push(callback);
	}
}

/**
 * UISpriteButton::Paint: one frame, still, its first layer centred on the
 * button and the others where the .act puts them from it
 *
 * @param {HTMLCanvasElement} canvas - 40x40
 * @param {{spr: Sprite, act: Action}} data
 * @param {object} emotion
 */
export function drawEmotion(canvas, { spr, act }, emotion) {
	const ctx = canvas.getContext('2d');
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	const action = act.actions[Math.max(emotion.actionIndex, 0)] || act.actions[0];
	const frame = action && (action.animations[Math.max(emotion.frameIndex, 0)] || action.animations[0]);
	if (!frame) {
		return;
	}
	let base = null;
	frame.layers.forEach(layer => {
		if (layer.index < 0) {
			return;
		}
		const index = layer.index + (layer.spr_type === 1 ? spr.rgba_index : 0);
		const image = spr.frames[index];
		if (!image || image.width <= 0 || image.height <= 0) {
			return;
		}
		if (!base) {
			base = layer.pos;
		}
		// the decompiled Paint offsets every layer by the first one's half size,
		// which would put a small layer off its bubble: the client draws each
		// layer centred on its own position, as here
		const x = (canvas.width >> 1) + layer.pos[0] - base[0] - (image.width >> 1);
		const y = (canvas.height >> 1) + layer.pos[1] - base[1] - (image.height >> 1);
		const source = spr.getCanvasFromFrame(index);
		ctx.save();
		if (layer.is_mirror) {
			ctx.translate(x + image.width, y);
			ctx.scale(-1, 1);
			ctx.drawImage(source, 0, 0);
		} else {
			ctx.drawImage(source, x, y);
		}
		ctx.restore();
	});
}

// ─── Actions ────────────────────────────────────────────

/**
 * CCashEmotionAction_Register: the emotion's command into the macro window's
 * input when that window is open, else into the chat input
 *
 * @param {number} packId
 * @param {number} emotionId
 */
export function registerEmotion(packId, emotionId) {
	const name = CashEmotionManager.getEmotion(packId, emotionId)?.name;
	_lastRegistered = null;
	if (!name) {
		return false;
	}
	// the selected macro gets the command and keeps it (its hotkey runs the saved one)
	if (ShortCuts.__active && ShortCuts._host && ShortCuts._host.style.display !== 'none') {
		const previous = ShortCuts.getSelectedMacro();
		const slot = ShortCuts.getSelectedMacroSlot();
		if (previous !== null && ShortCuts.setSelectedMacro(name)) {
			_lastRegistered = { packId, emotionId, slot, previous, tile: _clickedTile, time: Date.now() };
			return true;
		}
	}
	// sent from chat or a macro, a pack's own name (/ok_<pack>) plays it (CSession::ProcessEmotionShortcut)
	const chat = ChatBox.ui && ChatBox.ui.find('.input .message');
	if (chat && chat.length) {
		chat.text(name);
	}
	return true;
}

/** the macro the last click wrote, so the double-click it began can give the macro back */
let _lastRegistered = null;

/** the tile whose click is being handled: only its own double-click gives back what its click wrote */
let _clickedTile = null;

/** how long after its first click a double-click can come */
const DOUBLE_CLICK_TIME = 1000;

/**
 * A double-click plays the emotion. Its first click registered it: in the client that writes into the macro
 * field under the mouse (UIEmotionWnd::SetMacroText(name, -1)), so never into a macro from this list; here
 * the selected macro gets its command back.
 *
 * @param {number} packId
 * @param {number} emotionId
 * @param {?HTMLElement} [tile] - the tile double-clicked
 */
export function undoRegister(packId, emotionId, tile = null) {
	const last = _lastRegistered;
	_lastRegistered = null;
	if (!last || last.packId !== packId || last.emotionId !== emotionId || last.tile !== tile) {
		return;
	}
	if (Date.now() - last.time <= DOUBLE_CLICK_TIME) {
		// the slot the click wrote, whichever is selected now
		ShortCuts.setMacro(last.slot, last.previous);
	}
}

/**
 * CCashEmotionAction_SelectedUnPurchasedPack: the pack in the Not Purchased
 * tab, or why it cannot be bought
 *
 * @param {number} packId
 */
function selectUnpurchasedPack(packId) {
	const now = CashEmotionManager.getServerTime();
	if (CashEmotionManager.isPackAvailable(now, packId)) {
		CashEmotionList.showPack(packId);
		return;
	}
	const pack = CashEmotionManager.getPack(packId);
	if (!pack) {
		return;
	}
	if (pack.endTime) {
		notice(now < pack.endTime ? 'EMSG_NOT_YET_SALE_START_TIME' : 'EMSG_EMOTION_EXPANTION_FAIL_DATE');
	} else if (pack.startTime > now) {
		notice('EMSG_NOT_YET_SALE_START_TIME');
	}
}

function notice(key) {
	const text = CashEmotionManager.getString(key);
	if (text) {
		ChatBox.addText(text, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG, '#FF0000');
	}
}

// ─── Window ─────────────────────────────────────────────

/**
 * UICashEmotionListWnd's bitmap buttons: normal, over, press, and disable
 * when the button has one
 *
 * @param {HTMLElement} el
 * @param {function} onClick
 */
function bindButton(el, onClick) {
	const name = FOLDER + el.dataset.name;
	const state = { hover: false, down: false };
	const paint = () => {
		if (el.classList.contains('disabled')) {
			setBitmap(el, name + (el.dataset.disable ? '_disable.bmp' : '_normal.bmp'));
		} else if (state.down && state.hover) {
			setBitmap(el, name + '_press.bmp');
		} else if (state.hover) {
			setBitmap(el, name + '_over.bmp');
		} else {
			setBitmap(el, name + '_normal.bmp');
		}
	};
	el.paint = paint;
	el.addEventListener('mouseenter', () => {
		state.hover = true;
		paint();
	});
	el.addEventListener('mouseleave', () => {
		state.hover = false;
		paint();
	});
	el.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (event.button !== 0 || el.classList.contains('disabled')) {
			return;
		}
		state.down = true;
		paint();
		const up = () => {
			window.removeEventListener('mouseup', up, true);
			const clicked = state.down && state.hover && !el.classList.contains('disabled');
			state.down = false;
			paint();
			if (clicked) {
				onClick();
			}
		};
		window.addEventListener('mouseup', up, true);
	});
	paint();
}

function setDisabled(el, disabled) {
	el.classList.toggle('disabled', disabled);
	if (el.paint) {
		el.paint();
	}
}

CashEmotionList.init = function init() {
	const root = this.getRoot();

	root.querySelector('.title').textContent = DB.getMessage(MSI_EMOTION_LIST, 'Emoji List');

	const close = root.querySelector('.sys-close');
	close.addEventListener('mousedown', event => event.stopPropagation());
	close.addEventListener('click', () => this.remove());
	attachButtonTooltip(close, () => shortcutText('Emoticons', 'TOGGLE'));

	root.querySelectorAll('.tab').forEach(el => {
		const tab = Number(el.dataset.tab);
		el.addEventListener('mousedown', event => {
			event.stopPropagation();
			if (event.button === 0) {
				this.selectTab(tab);
			}
		});
	});

	bindButton(root.querySelector('.button.back'), () => {
		// ID_BUTTON1: the whole list again
		this.getRoot().querySelector('.search-edit').value = '';
		this.refreshList(_tab, null);
	});
	bindButton(root.querySelector('.button.search'), () => this.refreshCurrentList());
	bindButton(root.querySelector('.button.shortcut'), () => {
		// ID_CASHEMOTION_SHORTCUT: the macro window
		ShortCuts.onShortCut({ cmd: 'TOGGLE' });
	});
	bindButton(root.querySelector('.button.buy'), () => this.buy());

	const edit = root.querySelector('.search-edit');
	edit.addEventListener('mousedown', event => event.stopPropagation());
	edit.addEventListener('keydown', event => {
		if (event.key === 'Escape') {
			return;
		}
		event.stopPropagation();
		if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
			// UM_DEFPUSH
			this.refreshCurrentList();
		}
	});

	setBitmap(root.querySelector('.thumb-top'), FOLDER + 'scrollbar_top.bmp');
	setBitmap(root.querySelector('.thumb-mid'), FOLDER + 'scrollbar_mid.bmp');
	setBitmap(root.querySelector('.thumb-bottom'), FOLDER + 'scrollbar_bottom.bmp');
	this.bindScroll();
	this.draggable(root.querySelector('.titlebar'));
};

CashEmotionList.onAppend = function onAppend() {
	if (!_position) {
		_position = { ...DEFAULT_POSITION };
	}
	// CashEmotionListWndInfo::IsValid: on the screen, else back to (200, 150)
	if (
		_position.x < 0 ||
		_position.y < 0 ||
		_position.x + 298 > window.innerWidth ||
		_position.y + 380 > window.innerHeight
	) {
		_position = { ...DEFAULT_POSITION };
	}
	this._host.style.left = `${_position.x}px`;
	this._host.style.top = `${_position.y}px`;
	setWindow(this);
	// OnCreate: every list from the start, on the basic tab
	_tab = 0;
	Object.values(_lists).forEach(list => {
		list.filter = list.filter === null ? null : '';
		list.scroll = 0;
	});
	this.selectTab(TAB.BASIC);
};

CashEmotionList.onRemove = function onRemove() {
	// StoreInfo
	if (this._host) {
		_position = { x: parseInt(this._host.style.left, 10) || 0, y: parseInt(this._host.style.top, 10) || 0 };
	}
	setWindow(null);
	hideButtonTooltip();
	closeBuyPrompt();
};

/** the purchase question: modal in the client (RunModal), so it goes with the window here */
let _buyPrompt = null;

function closeBuyPrompt() {
	const prompt = _buyPrompt;
	_buyPrompt = null;
	if (prompt && prompt.__active) {
		prompt.remove();
	}
}

CashEmotionList.onKeyDown = function onKeyDown(event) {
	// a skill being aimed takes the Escape first (its own capture listener may come after this one)
	if (SkillTargetSelection.__active && SkillTargetSelection._host?.style.display !== 'none') {
		return true;
	}
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Whether Alt+L opens this window: a 2023-07 client (toggle() falls back
 * to the old window when its data has no packs)
 *
 * @return {boolean}
 */
CashEmotionList.isSupported = function isSupportedClient() {
	return isSupported();
};

/**
 * Open it or close it (Alt+L, the macro window's emotion button). The Lua
 * files load the first time; without them the old window opens.
 */
CashEmotionList.toggle = function toggle() {
	if (this.__active) {
		this.remove();
		return;
	}
	CashEmotionManager.lookupMessage = lookupMessage;
	CashEmotionManager.load().then(ok => {
		if (ok) {
			// the tables may have come after the owned-pack list: the sale timer starts from them
			if (CashEmotionManager.listReceived) {
				refreshSaleSchedule();
			}
			this.append();
		} else {
			Emoticons.toggleOld();
		}
	});
};

/**
 * SetTab (and the radio buttons' states)
 *
 * @param {number} tab
 */
CashEmotionList.selectTab = function selectTab(tab) {
	if (tab === _tab) {
		return;
	}
	_tab = tab;
	const root = this.getRoot();
	root.querySelectorAll('.tab').forEach(el => {
		const selected = Number(el.dataset.tab) === tab;
		setBitmap(el, `${FOLDER}${TAB_FILES[el.dataset.tab]}_${selected ? 'press' : 'normal'}.bmp`);
	});
	this.refreshSelection();
	// SetSearchDisabled: nothing to search on the basic tab
	const basic = tab === TAB.BASIC;
	const edit = root.querySelector('.search-edit');
	edit.disabled = basic;
	if (basic) {
		edit.blur();
	}
	setDisabled(root.querySelector('.button.back'), basic);
	setDisabled(root.querySelector('.button.search'), basic);
	edit.value = _lists[tab].filter || '';
	this.drawList();
};

/**
 * RefreshSelection: the buy button and the period of the pack picked, on
 * the Not Purchased tab only
 */
CashEmotionList.refreshSelection = function refreshSelection() {
	const root = this.getRoot();
	const packId = _tab === TAB.UNPURCHASED ? CashEmotionManager.selectedPackId : 0;
	// UIButton::Enable(0) hides it
	root.querySelector('.button.buy').style.display = packId > 0 ? '' : 'none';
	this.setPeriod(packId);
};

/**
 * SetPeriod: "use for N days" under the list
 *
 * @param {number} packId
 */
CashEmotionList.setPeriod = function setPeriod(packId) {
	const el = this.getRoot().querySelector('.period');
	const period = packId > 0 ? CashEmotionManager.getPackPeriod(packId) : 0;
	if (period > 0) {
		const text = formatMessage(CashEmotionManager.getString('EMSG_PERIOD_OF_USE') || '{}', Math.trunc(period / 24));
		el.textContent = text;
		el.title = '';
		el.style.display = '';
		// SetTextFitted: cut with "..." and the whole text as a tooltip
		if (el.scrollWidth > el.clientWidth) {
			el.title = text;
		}
	} else {
		el.style.display = 'none';
	}
};

/**
 * RefreshCurrentList: the current list with the edit's text
 */
CashEmotionList.refreshCurrentList = function refreshCurrentList() {
	this.refreshList(_tab, this.getRoot().querySelector('.search-edit').value);
};

/**
 * A list's Refresh(filter): back to its top
 *
 * @param {number} tab
 * @param {?string} filter
 */
CashEmotionList.refreshList = function refreshList(tab, filter) {
	const list = _lists[tab];
	list.filter = tab === TAB.BASIC ? null : filter || '';
	list.scroll = 0;
	if (tab === _tab) {
		this.drawList();
	}
};

/**
 * RefreshPackLists: the owned packs changed
 */
CashEmotionList.refreshPackLists = function refreshPackLists() {
	if (!this.__active) {
		return;
	}
	const text = this.getRoot().querySelector('.search-edit').value;
	[TAB.PURCHASED, TAB.UNPURCHASED, TAB.SEARCH].forEach(tab => {
		_lists[tab].filter = tab === _tab ? text : '';
		_lists[tab].scroll = 0;
	});
	this.refreshSelection();
	this.drawList();
};

/**
 * ResetLists: a pack was bought
 */
CashEmotionList.resetLists = function resetLists() {
	if (!this.__active) {
		return;
	}
	this.getRoot().querySelector('.search-edit').value = '';
	[TAB.PURCHASED, TAB.UNPURCHASED, TAB.SEARCH].forEach(tab => {
		_lists[tab].filter = '';
		_lists[tab].scroll = 0;
	});
	this.refreshSelection();
	this.drawList();
};

/**
 * ShowPack: the Not Purchased tab with the pack picked
 *
 * @param {number} packId
 */
CashEmotionList.showPack = function showPack(packId) {
	const title = CashEmotionManager.getPackTitle(packId);
	if (title === null) {
		return;
	}
	if (!this.__active) {
		this.append();
	}
	this.selectTab(TAB.UNPURCHASED);
	this.getRoot().querySelector('.search-edit').value = title;
	this.refreshCurrentList();
	this.getRoot().querySelector('.search-edit').value = '';
	// as the client (UM_CASH_EMOTION_SELECT_PACK, then UM_TOGGLEPUSH): the pack is picked and the
	// buy button shown whether or not the Not Purchased list holds it; the server answers a pack
	// not on sale with EMSG_EMOTION_EXPANTION_FAIL_DATE. The client's search result checks only the sale
	// dates first (CCashEmotionAction_SelectedUnPurchasedPack, CashEmotionMgr.cpp:188), not ZC_CASH_EMOTION_LIST
	this.selectPack(packId);
};

/**
 * UM_TOGGLEPUSH: a pack of the Not Purchased tab picked
 *
 * @param {number} packId
 */
CashEmotionList.selectPack = function selectPack(packId) {
	CashEmotionManager.selectedPackId = packId;
	this.refreshSelection();
	this.getRoot()
		.querySelectorAll('.pack.unpurchased')
		.forEach(el => {
			const pressed = Number(el.dataset.pack) === packId;
			setBitmap(el.querySelector('.bg'), FOLDER + (pressed ? 'bg_list_press.bmp' : 'bg_list_normal.bmp'));
			el.classList.toggle('pressed', pressed);
		});
};

/**
 * ID_CASHEMOTION_BUY: ask, then CZ_REQ_BUY_EMOTION_EXPANSION
 */
CashEmotionList.buy = function buy() {
	const packId = CashEmotionManager.selectedPackId;
	if (packId <= 0) {
		return;
	}
	if (!hasBasicSkill()) {
		notice('EMSG_EMOTION_EXPANTION_NOT_ENOUGH_BASICSKILL_LEVEL');
		return;
	}
	const price = CashEmotionManager.getPackPrice(packId);
	if (price < 0) {
		return;
	}
	const free = price === 0;
	const item = Inventory.getItemById ? Inventory.getItemById(CashEmotionManager.purchaseItemId) : null;
	if (!free && (!item || item.count < price)) {
		notice('EMSG_EMOTION_EXPANTION_NOT_ENOUGH_NYANGVINE');
		return;
	}
	const title = CashEmotionManager.getPackTitle(packId);
	const format = CashEmotionManager.getString(
		free ? 'EMSG_CASH_EMOTION_FREE_PURCHASE_QUESTION' : 'EMSG_CASH_EMOTION_PURCHASE_QUESTION'
	);
	if (title === null || !format) {
		return;
	}
	const text = free ? formatMessage(format, title) : formatMessage(format, title, price);
	closeBuyPrompt();
	const prompt = UIManager.showPromptBox(
		text,
		'ok',
		'cancel',
		() => {
			// only while this window, of this character, is still open (it closes the prompt with it)
			if (_buyPrompt === prompt && this.__active) {
				_buyPrompt = null;
				sendBuyRequest(packId);
			}
		},
		() => {
			if (_buyPrompt === prompt) {
				_buyPrompt = null;
			}
		}
	);
	_buyPrompt = prompt;
};

// ─── Lists ──────────────────────────────────────────────

/**
 * UICashEmotionPiece: an emotion's sprite in a 40x40 button, with a rounded
 * outline under the mouse when hoverable
 *
 * @param {number} packId
 * @param {number} emotionId
 * @param {{tooltip: boolean, hoverable: boolean, onClick: function, onDoubleClick: function}} options
 * @return {HTMLElement}
 */
function createPiece(packId, emotionId, { tooltip, hoverable, onClick, onDoubleClick }) {
	const el = document.createElement('div');
	el.className = hoverable ? 'piece hoverable' : 'piece';
	const canvas = document.createElement('canvas');
	canvas.width = PIECE_SIZE;
	canvas.height = PIECE_SIZE;
	el.appendChild(canvas);
	const emotion = CashEmotionManager.getEmotion(packId, emotionId);
	if (!emotion) {
		return el;
	}
	if (emotion.act && emotion.spr) {
		loadSprite(emotion, data => drawEmotion(canvas, data, emotion));
	}
	if (tooltip && emotion.name) {
		// OnMouseHover: 20px above the button
		el.addEventListener('mouseenter', () => {
			const rect = el.getBoundingClientRect();
			showButtonTooltip(emotion.name, rect.left, rect.top - 20);
		});
		el.addEventListener('mouseleave', hideButtonTooltip);
	}
	el.addEventListener('mousedown', event => event.stopPropagation());
	el.addEventListener('click', event => {
		event.stopPropagation();
		// the second click of a double-click is the double-click's
		if (event.detail > 1) {
			return;
		}
		// UM_COMMAND (UM_CASH_EMOTION_ACTIVATE)
		_clickedTile = el;
		try {
			onClick(packId, emotionId);
		} finally {
			_clickedTile = null;
		}
	});
	el.addEventListener('dblclick', event => {
		event.stopPropagation();
		undoRegister(packId, emotionId, el);
		// UM_CASH_EMOTION_SELECT
		onDoubleClick(packId, emotionId);
	});
	return el;
}

function positioned(el, { x, y }) {
	el.style.left = `${x}px`;
	el.style.top = `${y}px`;
	return el;
}

function textElement(className, text) {
	const el = document.createElement('div');
	el.className = className;
	el.textContent = text;
	return el;
}

const noop = () => {};

/**
 * UICashEmotionListChildWnd_Basic::Refresh
 *
 * @param {HTMLElement} content
 * @return {number} the content's height
 */
function drawBasic(content) {
	const emotions = CashEmotionManager.findBaseEmotions(_lists[TAB.BASIC].filter);
	let bottom = 0;
	let index = 0;
	emotions.forEach(emotionId => {
		if (!CashEmotionManager.getEmotion(BASE_PACK, emotionId)) {
			return;
		}
		const position = basicPiecePosition(index++);
		content.appendChild(
			positioned(
				createPiece(BASE_PACK, emotionId, {
					tooltip: false,
					hoverable: true,
					onClick: registerEmotion,
					onDoubleClick: playEmotion
				}),
				position
			)
		);
		bottom = Math.max(bottom, position.y + PIECE_SIZE);
	});
	return bottom;
}

/**
 * The expiry of a pack bought (UICashEmotionPack_Purchase::ShowExpiry):
 * days, hours and minutes left
 *
 * @param {string} format
 * @param {number} expiry - server seconds
 * @return {string}
 */
export function purchaseExpiryText(format, expiry, now = CashEmotionManager.getServerTime()) {
	let remaining = (expiry - now) >>> 0;
	if (remaining <= 60) {
		return CashEmotionManager.getString('EMSG_PERIOD_OF_LAST_TIME') || '';
	}
	const days = Math.trunc(remaining / 86400);
	remaining -= days * 86400;
	const hours = Math.trunc(remaining / 3600);
	remaining -= hours * 3600;
	return formatMessage(format, days, hours, Math.trunc(remaining / 60));
}

/**
 * UICashEmotionPack::ShowExpiry: a date, as year, month, day, hour, minute
 *
 * @param {string} format
 * @param {number} time - seconds
 * @return {string}
 */
export function dateText(format, time) {
	const date = new Date(time * 1000);
	return formatMessage(
		format,
		date.getFullYear(),
		date.getMonth() + 1,
		date.getDate(),
		date.getHours(),
		date.getMinutes()
	);
}

/**
 * UICashEmotionPack::GetPriceText
 *
 * @param {number} packId
 * @return {string}
 */
export function priceText(packId) {
	const price = CashEmotionManager.getPackPrice(packId);
	if (price > 0) {
		const format = CashEmotionManager.getString('EMSG_PURCHASE_PRICE');
		return format ? formatMessage(format, price) : String(price);
	}
	if (price === 0) {
		return CashEmotionManager.getString('EMSG_PURCHASE_FREE_PRICE') || '';
	}
	return '';
}

/**
 * UICashEmotionPack: a pack's background, badges, title, the red line and
 * its emotions
 *
 * @param {number} packId
 * @param {boolean} owned
 * @return {HTMLElement}
 */
function createPack(packId, owned) {
	const info = CashEmotionManager.getPack(packId);
	const el = document.createElement('div');
	el.className = owned ? 'pack purchased' : 'pack unpurchased';
	el.dataset.pack = packId;
	const bg = document.createElement('div');
	bg.className = 'bg';
	el.appendChild(bg);
	const pressed = !owned && CashEmotionManager.selectedPackId === packId;
	setBitmap(bg, FOLDER + (owned ? 'bg_list_bought.bmp' : pressed ? 'bg_list_press.bmp' : 'bg_list_normal.bmp'));
	el.classList.toggle('pressed', pressed);

	const badge = { 1: 'sale_account.bmp', 2: 'sale_char.bmp' }[info.saleBadge];
	if (badge) {
		const img = document.createElement('div');
		img.className = 'badge';
		setBitmap(img, FOLDER + badge);
		el.appendChild(img);
	}
	if (info.period > 0) {
		const icon = document.createElement('div');
		icon.className = 'limited';
		setBitmap(icon, FOLDER + 'icon_limitemotion.bmp');
		el.appendChild(icon);
	}

	el.appendChild(fitted(textElement('pack-title', info.name)));

	// the red line: the expiry of a pack bought, the end of a sale
	let red = '';
	if (owned) {
		const expiry = CashEmotionManager.expiry.get(packId);
		const format = CashEmotionManager.getString('EMSG_EMOTION_USEABLE_EXPIRE_TIME');
		if (expiry && format) {
			red = purchaseExpiryText(format, expiry);
		}
	} else if (info.endTime) {
		const format = CashEmotionManager.getString('EMSG_EMOTION_SALE_END_TIME');
		if (format) {
			red = dateText(format, info.endTime);
		}
	}
	if (red) {
		el.appendChild(fitted(textElement('pack-red', red)));
	}
	if (!owned) {
		const price = priceText(packId);
		if (price) {
			el.appendChild(textElement('price', price));
		}
	}

	const select = () => {
		if (!el.classList.contains('pressed')) {
			CashEmotionList.selectPack(packId);
		}
	};
	CashEmotionManager.getPackEmotions(packId).forEach((emotionId, index) => {
		if (!CashEmotionManager.getEmotion(packId, emotionId)) {
			return;
		}
		const piece = owned
			? createPiece(packId, emotionId, {
					tooltip: true,
					hoverable: true,
					onClick: registerEmotion,
					onDoubleClick: playEmotion
				})
			: createPiece(packId, emotionId, {
					tooltip: false,
					hoverable: false,
					onClick: select,
					onDoubleClick: noop
				});
		el.appendChild(positioned(piece, packPiecePosition(index)));
	});
	if (!owned) {
		el.addEventListener('mousedown', event => {
			event.stopPropagation();
			if (event.button === 0) {
				select();
			}
		});
	}
	return el;
}

/**
 * UIStaticText::SetTextFitted: cut with "...", the whole text as a tooltip
 *
 * @param {HTMLElement} el
 * @return {HTMLElement}
 */
function fitted(el) {
	el.dataset.fitted = '1';
	return el;
}

/**
 * The purchase and Not Purchased lists: one pack under the other
 *
 * @param {HTMLElement} content
 * @param {boolean} owned
 * @return {number}
 */
function drawPacks(content, owned) {
	const tab = owned ? TAB.PURCHASED : TAB.UNPURCHASED;
	const filter = _lists[tab].filter;
	const packs = owned ? CashEmotionManager.sortOwnedPacks(filter) : CashEmotionManager.sortUnownedPacks(filter);
	let y = 0;
	packs.forEach(packId => {
		if (!CashEmotionManager.getPack(packId) || !CashEmotionManager.hasPackEmotions(packId)) {
			return;
		}
		content.appendChild(positioned(createPack(packId, owned), { x: PACK.x, y }));
		y += PACK.height;
	});
	return y;
}

/**
 * UICashEmotionListChildWnd_Search::Refresh: three groups, when anything matched
 *
 * @param {HTMLElement} content
 * @return {number}
 */
function drawSearch(content) {
	const results = CashEmotionManager.search(_lists[TAB.SEARCH].filter);
	if (!results.basic.length && !results.owned.length && !results.others.length) {
		return 0;
	}
	let y = 0;
	[
		['EMSG_SEARCH_WND_BASIC_TITLE', results.basic, false],
		['EMSG_SEARCH_WND_PURCHASE_TITLE', results.owned, false],
		['EMSG_SEARCH_WND_UNPURCHASED_TITLE', results.others, true]
	].forEach(([key, list, unowned]) => {
		const layout = searchPackLayout(list.length);
		const el = document.createElement('div');
		el.className = 'pack search';
		el.style.height = `${layout.height}px`;
		const bg = document.createElement('div');
		bg.className = 'bg';
		setBitmap(bg, FOLDER + 'bg_list_search.bmp');
		el.appendChild(bg);
		el.appendChild(fitted(textElement('pack-title', CashEmotionManager.getString(key) || '')));
		list.forEach(([packId, emotionId], index) => {
			const piece = createPiece(packId, emotionId, {
				tooltip: false,
				hoverable: true,
				// UICashEmotionPack_Search sends a click to the list (Play); the
				// Not Purchased group picks the pack instead
				onClick: unowned ? selectUnpurchasedPack : playEmotion,
				onDoubleClick: noop
			});
			el.appendChild(positioned(piece, layout.positions[index]));
		});
		content.appendChild(positioned(el, { x: PACK.x, y }));
		y += layout.height;
	});
	return y;
}

/**
 * Draw the current list and its scroll bar
 */
CashEmotionList.drawList = function drawList() {
	if (!this.__active) {
		return;
	}
	const root = this.getRoot();
	const content = root.querySelector('.list .content');
	hideButtonTooltip();
	content.textContent = '';
	let height = 0;
	switch (_tab) {
		case TAB.BASIC:
			height = drawBasic(content);
			break;
		case TAB.PURCHASED:
			height = drawPacks(content, true);
			break;
		case TAB.UNPURCHASED:
			height = drawPacks(content, false);
			break;
		case TAB.SEARCH:
			height = drawSearch(content);
			break;
	}
	_lists[_tab].height = height;
	content.querySelectorAll('[data-fitted]').forEach(el => {
		if (el.scrollWidth > el.clientWidth) {
			el.title = el.textContent;
			el.classList.add('cut');
		}
	});
	this.scrollTo(_lists[_tab].scroll);
};

/**
 * UM_SCROLLVERT: move the list, then the thumb
 *
 * @param {number} position
 */
CashEmotionList.scrollTo = function scrollTo(position) {
	const list = _lists[_tab];
	const state = scrollState(list.height, position);
	list.scroll = state.position;
	const root = this.getRoot();
	root.querySelector('.list .content').style.top = `${-state.position}px`;
	const bar = root.querySelector('.scrollbar');
	bar.classList.toggle('disabled', !state.scrollable);
	const pieces = thumbPieces(state);
	const thumb = bar.querySelector('.thumb');
	thumb.style.display = state.scrollable ? '' : 'none';
	// inside the bar's 1px outline
	thumb.style.top = `${pieces.top - 1}px`;
	thumb.style.height = `${pieces.bottom + 3 - pieces.top}px`;
	thumb.querySelector('.thumb-mid').style.height = `${Math.max(0, pieces.bottom - pieces.top - 3)}px`;
	thumb.querySelector('.thumb-bottom').style.top = `${pieces.bottom - pieces.top}px`;
	this.paintArrows();
	return state;
};

CashEmotionList.paintArrows = function paintArrows() {
	const bar = this.getRoot().querySelector('.scrollbar');
	const disabled = bar.classList.contains('disabled');
	['up', 'down'].forEach(name => {
		const el = bar.querySelector('.arrow.' + name);
		let state = 'normal';
		if (disabled) {
			// the client's file name
			state = name === 'up' ? 'diasble' : 'disable';
		} else if (el.classList.contains('pressed')) {
			state = 'press';
		} else if (el.classList.contains('over')) {
			state = 'over';
		}
		setBitmap(el, `${FOLDER}scroll_btn_${name}_${state}.bmp`);
	});
};

/**
 * UICashEmotionScrollBar and the wheel (UICashEmotionListChildWnd_Abstract::OnWheel)
 */
CashEmotionList.bindScroll = function bindScroll() {
	const root = this.getRoot();
	const list = root.querySelector('.list');
	const bar = root.querySelector('.scrollbar');

	list.addEventListener('wheel', event => {
		event.preventDefault();
		event.stopPropagation();
		this.scrollTo(_lists[_tab].scroll + (event.deltaY > 0 ? SCROLLBAR.wheel : -SCROLLBAR.wheel));
	});

	['up', 'down'].forEach(name => {
		const el = bar.querySelector('.arrow.' + name);
		el.addEventListener('mouseenter', () => {
			el.classList.add('over');
			this.paintArrows();
		});
		el.addEventListener('mouseleave', () => {
			el.classList.remove('over');
			this.paintArrows();
		});
		el.addEventListener('mousedown', event => {
			event.stopPropagation();
			if (bar.classList.contains('disabled')) {
				return;
			}
			el.classList.add('pressed');
			this.paintArrows();
			this.scrollTo(_lists[_tab].scroll + (name === 'up' ? -SCROLLBAR.step : SCROLLBAR.step));
			const up = () => {
				window.removeEventListener('mouseup', up, true);
				el.classList.remove('pressed');
				this.paintArrows();
			};
			window.addEventListener('mouseup', up, true);
		});
	});

	// the thumb drags; the track pages (the client moves 1px)
	bar.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (bar.classList.contains('disabled') || event.target.classList.contains('arrow')) {
			return;
		}
		const thumb = bar.querySelector('.thumb');
		const rect = thumb.getBoundingClientRect();
		const state = scrollState(_lists[_tab].height, _lists[_tab].scroll);
		if (thumb.contains(event.target)) {
			const startY = event.clientY;
			const start = state.position;
			const move = moveEvent => {
				const travel = state.travel || 1;
				this.scrollTo(start + Math.round(((moveEvent.clientY - startY) * state.maximum) / travel));
			};
			const up = () => {
				window.removeEventListener('mousemove', move, true);
				window.removeEventListener('mouseup', up, true);
			};
			window.addEventListener('mousemove', move, true);
			window.addEventListener('mouseup', up, true);
			return;
		}
		this.scrollTo(state.position + (event.clientY < rect.top ? -LIST.height : LIST.height));
	});
};

// The old emotion window's Alt+L and button open this one on newer clients
Emoticons.cashEmotionWindow = CashEmotionList;

export default UIManager.addComponent(CashEmotionList);
