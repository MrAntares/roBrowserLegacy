/**
 * UI/Components/RuneSystem/RuneSystem.js
 *
 * The rune tablet window (UIRuneSystemWnd, WID_RUNESYSTEMWND), opened by the
 * server (ZC_RUNE_UI_TOGGLE): three tabs on the left (rune sets, runes,
 * decomposition) with a tag (episode) bar and a list, the selection's page on
 * the right. A set page has its own tabs: set effects, collection rewards,
 * upgrade. The client's child windows draw on the frame's surface, so the
 * body is one canvas painted in their order; the mouse goes to the child
 * under it as UIWindowMgr would send it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import { showButtonTooltip, hideButtonTooltip, attachButtonTooltip } from 'UI/GUI/ButtonTooltip.js';
import RuneSystemManager, {
	RUNE_TYPE,
	REWARD_STATE,
	MAX_GRADE,
	countSlots,
	countActiveSlots,
	getSetGradeList,
	isRewardStep,
	isSameRune,
	rewardStates,
	formatDecomPercent
} from 'DB/RuneSystem/RuneSystemManager.js';
import {
	REQUEST,
	message,
	notice,
	confirm,
	sendRequest,
	sendEquip,
	sendDecompose,
	sendWindowState
} from 'Engine/MapEngine/RuneSystemRequest.js';
import {
	RUNE_PATH,
	image,
	isMissing,
	itemIcon,
	onImageLoaded,
	textWidth,
	drawText,
	drawBitmap,
	dim,
	drawScaled,
	child
} from './RuneSystemDraw.js';
import { PART, createList, setRange, scrollBy, select, part, rowAt, travel, drawScrollBar } from './RuneSystemList.js';
import RuneDecomResult from './RuneDecomResult.js';
import 'UI/Elements/Elements.js';
import htmlText from './RuneSystem.html?raw';
import cssText from './RuneSystem.css?raw';

export const WIDTH = 910;
export const HEIGHT = 539;

/** RuneSystemTab */
export const TAB = Object.freeze({ RUNESET: 0, RUNE: 1, DECOMPOSE: 2 });

/** The window's button ids (UIRuneSystemWindows.h) */
export const BUTTON = Object.freeze({
	UNEQUIP: 344,
	DECOMPOSE: 407,
	GRADE: 509,
	ACTIVATE: 572,
	REWARD_1: 590,
	REWARD_7: 596,
	EQUIP: 'equip',
	PREV_PAGE: 'prev',
	NEXT_PAGE: 'next',
	RADIO_1: 'radio0',
	RADIO_2: 'radio1'
});

/** g_runeSetSlotX, g_runeSetSlotY: a set's six runes on its page */
export const SLOT_X = [87, 201, 19, 269, 87, 201];
export const SLOT_Y = [70, 70, 207, 207, 344, 344];

/** The reward buttons (UIRuneSet_Info::OnCreate), the seventh at (377, 207) */
const REWARD_X = [398, 486, 540, 540, 486, 398, 377];
const REWARD_Y = [97, 122, 197, 290, 365, 391, 207];
/** The reward icons UIRuneSet_Info::Paint draws, by item 1..6 */
const REWARD_ICON_X = [0, 417, 505, 559, 559, 505, 417];
const REWARD_ICON_Y = [0, 116, 141, 216, 309, 384, 410];

/** The pages' origin (0x11B, 0x11) */
const PAGE_X = 283;
const PAGE_Y = 17;

const RuneSystem = new GUIComponent('RuneSystem', cssText);

RuneSystem.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
RuneSystem.captureKeyEvents = true;

/**
 * The window's state (UIRuneSystemWnd and its children's members)
 */
const _state = {
	tab: TAB.RUNESET,
	// m_lists: rune sets under the equipped set and tags, runes under the tags, decomposable items
	lists: [createList(0, 158, 283, 345, 68), createList(0, 76, 283, 427, 47), createList(0, 44, 283, 459, 45)],
	firstTag: 0,
	nextTick: 0,
	setInfo: {
		set: null,
		tab: 0,
		lines: [],
		list: createList(377, 72, 249, 402, 15)
	},
	runeInfo: { rune: null },
	decom: {
		itemId: 0,
		index: -1,
		name: '',
		resource: '',
		ownedCount: 0,
		list: null,
		type: 0,
		disabled: true,
		radios: false
	},
	mouse: { x: -1, y: -1, down: false },
	pressed: null,
	drag: null
};

let _ctx = null;
let _stopListening = null;

/**
 * The window's state, for tests
 *
 * @return {object}
 */
RuneSystem.getState = () => _state;

RuneSystem.init = function init() {
	const root = this.getRoot();
	const canvas = root.querySelector('canvas');
	_ctx = canvas.getContext('2d', { willReadFrequently: true });

	this.draggable(root.querySelector('.titlebar'));
	// DrawTitleBar(MSI_RUNESYSTEM_TITLE)
	root.querySelector('.titlebar .title').textContent = message('MSI_RUNESYSTEM_TITLE');

	const close = root.querySelector('.titlebar .close');
	close.addEventListener('click', event => {
		event.stopPropagation();
		this.close();
	});
	// AddCloseButton(MSI_CLOSE)
	attachButtonTooltip(close, message('MSI_CLOSE'));

	canvas.addEventListener('mousedown', event => {
		event.stopPropagation();
		const { x, y } = localPoint(canvas, event);
		if (event.button === 0) {
			this.onMouseDown(x, y);
		} else if (event.button === 2) {
			this.onRightDown(x, y);
		}
	});
	canvas.addEventListener('dblclick', event => {
		event.stopPropagation();
		const { x, y } = localPoint(canvas, event);
		this.onDoubleClick(x, y);
	});
	canvas.addEventListener('contextmenu', event => event.preventDefault());
	canvas.addEventListener('mousemove', event => {
		const { x, y } = localPoint(canvas, event);
		this.onMouseMove(x, y, event);
	});
	canvas.addEventListener('mouseleave', () => {
		_state.mouse.x = -1;
		_state.mouse.y = -1;
		hideButtonTooltip();
		this.paint();
	});
	canvas.addEventListener(
		'wheel',
		event => {
			event.preventDefault();
			event.stopPropagation();
			const { x, y } = localPoint(canvas, event);
			this.onWheel(x, y, event.deltaY > 0 ? 1 : -1);
		},
		{ passive: false }
	);

	// a captured button or scroll thumb hears the button go up anywhere
	this._onWindowUp = event => {
		if (event.button !== 0 || !_state.mouse.down) {
			return;
		}
		const { x, y } = localPoint(canvas, event);
		this.onMouseUp(x, y);
	};
	this._onWindowMove = event => {
		if (_state.drag) {
			const { x, y } = localPoint(canvas, event);
			this.onDrag(x, y);
		}
	};
};

/**
 * EnsureWindow(WID_RUNESYSTEMWND): ask for the selected tag, close the mail
 * and bank windows, centre the window; the constructor tells the server
 */
RuneSystem.open = function open() {
	return RuneSystemManager.load().then(loaded => {
		if (!loaded || this.__active) {
			if (this.__active) {
				this.paint();
			}
			return;
		}
		sendRequest(REQUEST.TAG_INFO, null, -1);
		closeOtherWindows();

		this.append();
		// centred as the client centres it, but kept on screen where the screen is smaller than the
		// tablet (640 x 480): its title bar is the only handle to drag the rest into view
		this._host.style.left = Math.max(0, Math.trunc((Renderer.width - WIDTH) * 0.5)) + 'px';
		this._host.style.top = Math.max(0, Math.trunc((Renderer.height - HEIGHT) * 0.5)) + 'px';
		sendWindowState(1);
		this.create();
	});
};

/**
 * CloseWindow(WID_RUNESYSTEMWND): the destructor tells the server
 */
RuneSystem.close = function close() {
	if (!this.__active) {
		return;
	}
	this.remove();
};

RuneSystem.onAppend = function onAppend() {
	window.addEventListener('mouseup', this._onWindowUp, true);
	window.addEventListener('mousemove', this._onWindowMove, true);
	_stopListening = onImageLoaded(() => this.paint());
};

RuneSystem.onRemove = function onRemove() {
	window.removeEventListener('mouseup', this._onWindowUp, true);
	window.removeEventListener('mousemove', this._onWindowMove, true);
	if (_stopListening) {
		_stopListening();
		_stopListening = null;
	}
	hideButtonTooltip();
	RuneDecomResult.close();
	sendWindowState(0);
};

RuneSystem.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		// the disassembly result first, the tablet with the next Escape
		if (RuneDecomResult.__active) {
			RuneDecomResult.close();
		} else {
			this.close();
		}
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Whether the window is open (CGameMode::IsMenuWindowOpen counts it)
 *
 * @return {boolean}
 */
RuneSystem.isOpen = function isOpen() {
	return !!this.__active;
};

/**
 * UIRuneSystemWnd::OnCreate: the lists sized to the selected tag, the first tab
 */
RuneSystem.create = function create() {
	const mgr = RuneSystemManager;
	_state.tab = TAB.RUNESET;
	_state.firstTag = 0;
	_state.nextTick = 0;
	_state.pressed = null;
	_state.drag = null;
	_state.lists.forEach(list => {
		list.position = 0;
		list.selected = -1;
		setRange(list, 0, 0, 0);
	});
	_state.setInfo.set = null;
	_state.setInfo.tab = 0;
	_state.setInfo.lines = [];
	setRange(_state.setInfo.list, 0, 0, 0);
	_state.runeInfo.rune = null;
	decomReset();

	let count = mgr.getRuneCount(RUNE_TYPE.SET);
	setRange(_state.lists[0], Math.max(count - 5, 0), 5, count);
	count = mgr.getRuneCount(RUNE_TYPE.RUNE);
	setRange(_state.lists[1], Math.max(count - 9, 0), 9, count);
	this.selectTab();
};

/**
 * UIRuneSystemWnd::SelectTab
 */
RuneSystem.selectTab = function selectTab() {
	if (_state.tab === TAB.RUNESET) {
		refreshDescription();
	} else if (_state.tab === TAB.DECOMPOSE) {
		const count = RuneSystemManager.updateOwnedDecomItems();
		setRange(_state.lists[2], Math.max(count - 10, 0), 10, count);
	}
	this.refresh();
};

/**
 * UIRuneSystemWnd UM_REFRESH: the open tab's list and page
 */
RuneSystem.refresh = function refresh() {
	if (!this.__active) {
		return;
	}
	const mgr = RuneSystemManager;
	switch (_state.tab) {
		case TAB.RUNESET:
			refreshSetInfo();
			refreshList(_state.lists[0], mgr.getRuneCount(RUNE_TYPE.SET));
			break;
		case TAB.RUNE:
			refreshList(_state.lists[1], mgr.getRuneCount(RUNE_TYPE.RUNE));
			break;
		case TAB.DECOMPOSE: {
			const count = mgr.updateOwnedDecomItems();
			const list = _state.lists[2];
			if (list.total !== count) {
				setRange(list, Math.max(count - 10, 0), 10, count);
				list.selected = -1;
				list.position = 0;
				decomReset();
			} else if (_state.decom.itemId) {
				// the selected stack by its inventory index; gone, nothing stays selected
				const decom = _state.decom;
				const row = mgr.ownedDecomItems.findIndex(
					stack => stack.index === decom.index && stack.itemId === decom.itemId
				);
				if (row === -1) {
					list.selected = -1;
					decomReset();
				} else {
					list.selected = row;
					decomSetItem(mgr.getOwnedDecomStack(row));
				}
			}
			break;
		}
	}
	this.paint();
};

/**
 * UM_SET_PRESSED: no button for this long
 *
 * @param {number} ms
 */
RuneSystem.setPressed = function setPressed(ms) {
	_state.nextTick = Date.now() + ms;
};

/**
 * UM_SET_DISABLE: whether a button may act now, then not for this long
 *
 * @param {number} ms
 * @return {boolean}
 */
function setDisable(ms) {
	const now = Date.now();
	if (_state.nextTick < now) {
		_state.nextTick = now + ms;
		return true;
	}
	return false;
}

/** UIRuneSetList UM_REFRESH */
function refreshList(list, count) {
	if (count > 0 && list.total !== count) {
		setRange(list, Math.max(count - list.visible, 0), list.visible, count);
		list.position = 0;
	}
}

/**
 * The windows the rune tablet closes when it opens (UIWindowMgr::EnsureWindow)
 */
function closeOtherWindows() {
	const Rodex = UIManager.components.Rodex;
	if (Rodex && Rodex.__active && Rodex._host && Rodex._host.style.display !== 'none') {
		['WriteRodex', 'ReadRodex'].forEach(name => {
			const component = UIManager.components[name];
			if (component && component.__active) {
				component.remove();
			}
		});
		Rodex.toggle();
		notice('MSI_RUNESYSTEM_CLOSE_RODEX');
	}
	const Bank = UIManager.components.Bank;
	if (Bank && Bank.__active) {
		Bank.remove();
		notice('MSI_RUNESYSTEM_CLOSE_BANKING');
	}
}

/* ---------------------------------------------------------------------------
 * Set page (UIRuneSet_Info)
 * ------------------------------------------------------------------------- */

/** UIRuneSet_Info::RefreshDescription: each set effect's header and lines */
function refreshDescription() {
	const info = _state.setInfo;
	info.lines = [];
	const set = info.set;
	if (!set) {
		return;
	}
	const active = countActiveSlots(set);
	for (let count = 2; count !== 7; ++count) {
		const lines = set.descriptions[count - 1];
		if (!lines.length) {
			continue;
		}
		const reached = active >= count;
		addLine(message('MSI_RUNESYSTEM_RUNESET_DESC').replace('%d', count), reached ? 0xff7b00 : 0xb0a29a, true);
		addLine('', 0, false);
		lines.forEach(line => addLine(line, reached ? 0 : 0xb0a29a, false));
		addLine('', 0, false);
	}
	const visible = Math.trunc((info.list.height - 60) / 15);
	const total = info.lines.length;
	setRange(info.list, Math.max(total - visible, 0), visible, total);
	info.list.position = 0;
}

/** UIRuneSetinfoList::AddLine: centred */
function addLine(text, color, bold) {
	const width = _ctx ? textWidth(_ctx, text, 12, bold) : 0;
	const x = Math.trunc(Math.max(0, (_state.setInfo.list.width - width) * 0.5));
	_state.setInfo.lines.push({ text, color, bold, x });
}

/** UIRuneSet_Info::Refresh: an inactive set shows only its effects */
function refreshSetInfo() {
	const info = _state.setInfo;
	if (info.set && !info.set.active) {
		info.tab = 0;
	}
}

/**
 * What the set page shows (UIRuneSet_Info::Refresh)
 *
 * @return {object}
 */
function setView() {
	const mgr = RuneSystemManager;
	const info = _state.setInfo;
	const set = info.set;
	const view = {
		activeList: false,
		activate: false,
		activateDisabled: true,
		equip: false,
		unequip: false,
		tab: false,
		gauge: false,
		gaugeMax: false,
		gaugeValue: 0,
		gradeText: false,
		gradeItems: false,
		grade: false,
		gradeDisabled: true,
		infoList: false,
		rewards: [],
		rewardStates: rewardStates(set)
	};
	if (!set) {
		return view;
	}
	if (set.active) {
		if (set === mgr.curRuneSet) {
			view.unequip = true;
		} else {
			view.equip = true;
		}
	} else {
		view.activeList = true;
		view.activate = true;
		view.activateDisabled = !mgr.hasRequiredItems(set.activeType);
	}
	view.tab = true;
	if (info.tab === 1) {
		if (set.reward[0] === 1) {
			const slots = countSlots(set);
			for (let i = 0; i < slots && i < 6; i++) {
				view.rewards.push(i);
			}
			view.rewards.push(6);
		}
	} else if (info.tab === 2) {
		view.gradeText = set.grade < MAX_GRADE;
		view.gaugeMax = set.grade >= MAX_GRADE;
		view.gaugeValue = mgr.getGradeValue(set);
		view.gauge = true;
		if (set.grade < MAX_GRADE) {
			view.gradeItems = true;
			view.grade = true;
			// the equipped set can't be upgraded, nor one without the items
			view.gradeDisabled = isSameRune(mgr.curRuneSet, set) || !mgr.hasRequiredItems(getSetGradeList(set));
		}
	} else {
		view.infoList = true;
	}
	return view;
}

/* ---------------------------------------------------------------------------
 * Decomposition page (UIRune_Decom)
 * ------------------------------------------------------------------------- */

/** UIRune_Decom::Reset */
function decomReset() {
	Object.assign(_state.decom, {
		itemId: 0,
		index: -1,
		name: '',
		resource: '',
		ownedCount: 0,
		list: null,
		type: 0,
		disabled: true,
		radios: false
	});
}

/**
 * The inventory stack a decomposition row names, if it still holds that item
 *
 * @param {?object} stack - { itemId, index }
 * @return {?object} the inventory item
 */
function stackItem(stack) {
	if (!stack || !stack.itemId) {
		return null;
	}
	const item = Inventory.getItemByIndex ? Inventory.getItemByIndex(stack.index) : null;
	return item && item.ITID === stack.itemId ? item : null;
}

/** The stack's quantity, 0 once it is gone */
function quantity(stack) {
	const item = stackItem(stack);
	return item ? item.count || 1 : 0;
}

/** ITEM_INFO::DisplayName, identified */
function itemName(itemId) {
	if (!itemId) {
		return '';
	}
	return DB.getItemName({ ITID: itemId, IsIdentified: true });
}

/**
 * UIRune_Decom::SetItem: the item's name, its illustration, what it gives
 *
 * @param {?object} stack - the row's { itemId, index }
 */
function decomSetItem(stack) {
	const decom = _state.decom;
	const itemId = stack ? stack.itemId : 0;
	const owned = quantity(stack);
	decom.index = stack ? stack.index : -1;
	if (decom.itemId !== itemId) {
		decom.itemId = itemId;
		decom.name = itemName(itemId);
		const info = itemId ? DB.getItemInfo(itemId) : null;
		// a card shows its card illustration (FindItemCardName), others their resource
		decom.resource = (info && (info.illustResourcesName || info.identifiedResourceName)) || '';
		decom.list = RuneSystemManager.getDecomList(itemId, decom.type);
	}
	decom.radios = owned !== 0;
	decom.ownedCount = owned;
	if (owned) {
		decomSelectType(decom.type);
	} else {
		decom.disabled = true;
	}
}

/**
 * UIRune_Decom::SelectDecomType: one at a time, or thirty at once
 *
 * @param {number} type - 0, 1
 */
function decomSelectType(type) {
	const decom = _state.decom;
	if (decom.type > 1) {
		return;
	}
	if (decom.type !== type) {
		decom.type = type;
		decom.list = RuneSystemManager.getDecomList(decom.itemId, type);
	}
	decom.disabled = decom.type === 1 && RuneSystemManager.getDecomItem(1) > decom.ownedCount;
}

/** The decomposed item's illustration: Illust\%s.bmp, else cardbmp\%s.bmp */
function decomImagePath() {
	const resource = _state.decom.resource;
	if (!resource) {
		return '';
	}
	const illust = 'illust/' + resource + '.bmp';
	image(illust);
	if (!isMissing(illust)) {
		return illust;
	}
	const card = 'cardbmp/' + resource + '.bmp';
	image(card);
	return isMissing(card) ? '' : card;
}

/**
 * UIRune_Decom RUNE_BUTTON_DECOMPOSE: room for eight more items and 30% of the weight
 */
function decompose() {
	const decom = _state.decom;
	RuneDecomResult.close();
	if (RuneSystemManager.requestPending || !setDisable(50) || !decom.ownedCount) {
		return;
	}
	const entity = Session.Entity || {};
	if (
		!RuneSystemManager.decomHasRoom(entity, (Inventory.list || []).length, Equipment.getNumber(), inventoryLimit())
	) {
		confirm('MSI_RUNESYSTEM_FAILED_ITEMCREATE');
		return;
	}
	const item = stackItem(decom);
	if (item) {
		sendDecompose(item, decom.type + 1);
	}
}

/** g_session.extraInventorySlots + 100, as the inventory window shows it */
function inventoryLimit() {
	const ui = Inventory.ui;
	const node = ui && ui.find ? ui.find('.mcnt') : null;
	const value = node && node.text ? parseInt(node.text(), 10) : NaN;
	return Number.isFinite(value) && value > 0 ? value : 100;
}

/* ---------------------------------------------------------------------------
 * Widgets: the buttons and item boxes on the window, where they are now
 * ------------------------------------------------------------------------- */

/**
 * A UIBitmapButton: four bitmaps, its size the first's
 */
function bitmapButton(id, x, y, prefix, disabled, disabledSuffix = 'disabled', ext = 'bmp') {
	const names = ['nomal', 'mouseon', 'pressed', disabledSuffix].map(name => `${RUNE_PATH}${prefix}_${name}.${ext}`);
	const img = image(names[0]);
	return { id, x, y, w: img ? img.width : 0, h: img ? img.height : 0, names, disabled };
}

/**
 * The visible buttons, in the order the client adds them (the last on top)
 *
 * @return {Array<object>}
 */
function buttons() {
	const list = [];
	const tab = _state.tab;
	if (tab !== TAB.DECOMPOSE) {
		const tagY = tagListY();
		const paged = RuneSystemManager.getTagCount() < 9;
		list.push(bitmapButton(BUTTON.NEXT_PAGE, 267, tagY + 9, 'bt_tag_right', paged, 'disable'));
		list.push(bitmapButton(BUTTON.PREV_PAGE, 7, tagY + 9, 'bt_tag_left', paged, 'disable'));
	}
	if (tab === TAB.RUNESET) {
		const view = setView();
		const X = PAGE_X;
		const Y = PAGE_Y;
		if (view.activate) {
			list.push(bitmapButton(BUTTON.ACTIVATE, X + 111, Y + 492, 'bt_active', view.activateDisabled));
		}
		if (view.equip) {
			list.push(bitmapButton(BUTTON.EQUIP, X + 111, Y + 492, 'bt_equip', false));
		}
		if (view.unequip) {
			list.push(bitmapButton(BUTTON.UNEQUIP, X + 111, Y + 492, 'bt_equiptakeoff', false));
		}
		if (view.grade) {
			list.push(bitmapButton(BUTTON.GRADE, X + 445, Y + 522 - 65, 'bt_upgrade', view.gradeDisabled));
		}
		view.rewards.forEach(index => {
			const prefix = index === 6 ? 'bt_reward_l' : 'bt_reward';
			const button = bitmapButton(
				BUTTON.REWARD_1 + index,
				X + REWARD_X[index],
				Y + REWARD_Y[index],
				prefix,
				false,
				'disabled',
				'tga'
			);
			const reward = view.rewardStates[index];
			button.reward = reward.state;
			button.itemId = reward.itemId;
			button.disabled = reward.state !== REWARD_STATE.CLAIMABLE;
			button.prefix = prefix;
			list.push(button);
		});
	} else if (tab === TAB.RUNE) {
		const rune = _state.runeInfo.rune;
		if (rune && !rune.active) {
			const disabled = !RuneSystemManager.hasRequiredItems(rune.activeType);
			list.push(bitmapButton(BUTTON.ACTIVATE, PAGE_X + 238, PAGE_Y + 522 - 30, 'bt_active', disabled));
		}
	} else {
		list.push(bitmapButton(BUTTON.DECOMPOSE, PAGE_X + 258, PAGE_Y + 493, 'bt_decom', _state.decom.disabled));
		if (_state.decom.radios) {
			list.push({ id: BUTTON.RADIO_1, x: PAGE_X + 221, y: PAGE_Y + 339, w: 104, h: 14, radio: 0 });
			list.push({ id: BUTTON.RADIO_2, x: PAGE_X + 326, y: PAGE_Y + 339, w: 104, h: 14, radio: 1 });
		}
	}
	return list;
}

function inside(x, y, rx, ry, rw, rh) {
	return x >= rx && y >= ry && x < rx + rw && y < ry + rh;
}

function buttonAt(x, y) {
	const list = buttons();
	for (let i = list.length - 1; i >= 0; i--) {
		if (inside(x, y, list[i].x, list[i].y, list[i].w, list[i].h)) {
			return list[i];
		}
	}
	return null;
}

/** The tag bar: under the equipped set on the set tab (UM_RUNE_SELECT_TAB) */
function tagListY() {
	return _state.tab === TAB.RUNESET ? 44 + 82 : 44;
}

/**
 * The item boxes (UIRuneSystem_ActiveWnd) shown now, with their item list
 *
 * @return {Array<{x: number, y: number, listId: number}>}
 */
function itemBoxes() {
	const boxes = [];
	if (_state.tab === TAB.RUNESET) {
		const set = _state.setInfo.set;
		const view = setView();
		if (view.activeList) {
			boxes.push({ x: PAGE_X + 70, y: PAGE_Y + 342, w: 230, h: 140, listId: set.activeType });
		}
		if (view.gradeItems) {
			boxes.push({ x: PAGE_X + 381, y: PAGE_Y + 304, w: 230, h: 140, listId: getSetGradeList(set) });
		}
	} else if (_state.tab === TAB.RUNE) {
		const rune = _state.runeInfo.rune;
		if (rune && !rune.active) {
			boxes.push({ x: PAGE_X + 197, y: PAGE_Y + 345, w: 234, h: 120, listId: rune.activeType });
		}
	}
	return boxes;
}

/**
 * UIRuneSystem_ActiveWnd::HitTestItem
 *
 * @return {number} the entry, -1 for none
 */
export function activeHitTest(listId, x, y) {
	if (listId === -1 || x < 18 || y < 11 || y > 119) {
		return -1;
	}
	const column = x - 18 > 0 ? Math.min(Math.trunc((x - 18) / 54), 3) : 0;
	const row = y - 11 > 54 ? 4 : 0;
	const index = row + column;
	return RuneSystemManager.getItemListCount(listId) > index ? index : -1;
}

/**
 * A disassembly output slot on the page, as UIRune_Decom::Paint lays them out: four a row,
 * two rows, 54 pixels apart; the slot frame at (x - 1, y - 6), the icon at (x + 7, y)
 *
 * @param {number} index - 0..7
 * @return {{x: number, y: number, w: number, h: number}} the frame, which holds the icon
 */
export function decomSlotRect(index) {
	const x = 216 + (index % 4) * 54;
	const y = 375 + Math.trunc(index / 4) * 54;
	return { x: x - 1, y: y - 6, w: 42, h: 42 };
}

/**
 * UIRune_Decom::HitTestItem: the slot under the point, the gutters between slots none
 *
 * @return {number} the entry, -1 for none
 */
export function decomHitTest(list, x, y) {
	if (!list) {
		return -1;
	}
	for (let index = 0; index < 8 && index < list.length; index++) {
		const rect = decomSlotRect(index);
		if (inside(x, y, rect.x, rect.y, rect.w, rect.h)) {
			return index;
		}
	}
	return -1;
}

/** The list of the open tab, with the set effects' list on the set page */
function listAt(x, y) {
	const list = _state.lists[_state.tab];
	if (inside(x, y, list.x, list.y, list.width, list.height)) {
		return list;
	}
	const info = _state.setInfo;
	if (_state.tab === TAB.RUNESET && setView().infoList) {
		const il = info.list;
		if (inside(x, y, PAGE_X + il.x, PAGE_Y + il.y, il.width, il.height)) {
			return il;
		}
	}
	return null;
}

function listOrigin(list) {
	return list === _state.setInfo.list ? { x: PAGE_X + list.x, y: PAGE_Y + list.y } : { x: list.x, y: list.y };
}

/* ---------------------------------------------------------------------------
 * Mouse
 * ------------------------------------------------------------------------- */

RuneSystem.onMouseDown = function onMouseDown(x, y) {
	_state.mouse.down = true;
	const button = buttonAt(x, y);
	if (button) {
		if (button.radio !== undefined) {
			decomSelectType(button.radio);
			this.paint();
			return;
		}
		// UIBitmapButton::OnLBtnDown: a disabled one stays as it is (a reward
		// still shows its pressed bitmap)
		if (!button.disabled || button.reward !== undefined) {
			_state.pressed = button.id;
		}
		this.paint();
		return;
	}

	// the tabs: four slots of 66px, the fourth unused
	if (inside(x, y, 9, 18, 265, 26)) {
		const index = Math.min(Math.max(Math.trunc((x - 9) / 66), 0), 3);
		if (index < 3 && index !== _state.tab) {
			_state.tab = index;
			RuneDecomResult.close();
			this.selectTab();
		}
		return;
	}

	if (_state.tab === TAB.RUNESET && inside(x, y, 0, 44, 283, 82)) {
		this.selectItem(-1);
		return;
	}

	if (_state.tab !== TAB.DECOMPOSE) {
		const tagY = tagListY();
		if (inside(x, y, 0, tagY, 283, 32)) {
			this.onTagClick(x);
			return;
		}
	}

	if (_state.tab === TAB.RUNESET && setView().tab && inside(x, y, PAGE_X + 384, PAGE_Y + 1, 196, 26)) {
		const index = Math.min(Math.max(Math.trunc((x - PAGE_X - 384) / 65), 0), 2);
		if (index !== _state.setInfo.tab) {
			this.onSetTab(index);
		}
		return;
	}

	const list = listAt(x, y);
	if (list) {
		const origin = listOrigin(list);
		const lx = x - origin.x;
		const ly = y - origin.y;
		const row = rowAt(list, lx, ly);
		if (row >= 0) {
			list.selected = row;
			if (list !== _state.setInfo.list) {
				this.selectItem(row);
			}
			this.paint();
			return;
		}
		this.onScrollBarDown(list, lx, ly);
	}
};

/**
 * UIScrollBar::OnLBtnDown: the arrows a row, the track a page, the thumb dragged
 */
RuneSystem.onScrollBarDown = function onScrollBarDown(list, x, y) {
	if (list.maximum === 0 || x < list.width - 7) {
		return;
	}
	switch (part(list, x, y)) {
		case PART.UP:
			scrollBy(list, -1);
			break;
		case PART.DOWN:
			scrollBy(list, 1);
			break;
		case PART.PAGE_UP:
			scrollBy(list, -list.visible);
			break;
		case PART.PAGE_DOWN:
			scrollBy(list, list.visible);
			break;
		case PART.THUMB:
			_state.drag = { list, y, position: list.position };
			break;
	}
	this.paint();
};

/** UIScrollBar::OnMouseMove while the thumb is held */
RuneSystem.onDrag = function onDrag(x, y) {
	const { list, position } = _state.drag;
	const origin = listOrigin(list);
	const length = travel(list);
	if (!length) {
		return;
	}
	const delta = Math.trunc(((y - origin.y - _state.drag.y) * (list.maximum + 1)) / length);
	const next = Math.min(Math.max(position + delta, 0), list.maximum);
	if (next !== list.position) {
		list.position = next;
		this.paint();
	}
};

RuneSystem.onMouseUp = function onMouseUp(x, y) {
	_state.mouse.down = false;
	_state.drag = null;
	const pressed = _state.pressed;
	_state.pressed = null;
	if (pressed === null) {
		return;
	}
	const button = buttonAt(x, y);
	if (button && button.id === pressed) {
		if (button.reward !== undefined) {
			this.onRewardUp(button);
		} else if (!button.disabled) {
			this.command(button.id);
		}
	}
	this.paint();
};

/** UIRuneSetReWard::OnLBtnUp */
RuneSystem.onRewardUp = function onRewardUp(button) {
	switch (button.reward) {
		case REWARD_STATE.CLAIMABLE:
			this.command(button.id);
			break;
		case REWARD_STATE.CLAIMED:
			notice('MSI_RUNESYSTEM_REWARD_COMPLETE');
			break;
		case REWARD_STATE.EMPTY:
			notice('MSI_RUNESYSTEM_REWARD_EMPTY');
			break;
	}
};

/**
 * UM_COMMAND from a button
 *
 * @param {number|string} id
 */
RuneSystem.command = function command(id) {
	const set = _state.setInfo.set;
	switch (id) {
		case BUTTON.PREV_PAGE:
			_state.firstTag = Math.max(_state.firstTag - 1, 0);
			break;
		case BUTTON.NEXT_PAGE:
			if (RuneSystemManager.getTagCount() >= _state.firstTag + 1 + 10) {
				_state.firstTag++;
			}
			break;
		case BUTTON.ACTIVATE:
			if (_state.tab === TAB.RUNE) {
				// UIRune_Info: three seconds before the next
				const rune = _state.runeInfo.rune;
				if (setDisable(3000) && rune) {
					sendRequest(REQUEST.RUNE_ACTIVATE, rune);
				}
			} else if (!set) {
				confirm('MSI_RUNESYSTEM_RUNE_RUNE_NULL');
			} else if (setDisable(100)) {
				sendRequest(REQUEST.RUNESET_ACTIVATE, set);
			}
			break;
		case BUTTON.GRADE:
			if (!set) {
				confirm('MSI_RUNESYSTEM_RUNE_RUNE_NULL');
			} else if (setDisable(100)) {
				sendRequest(REQUEST.RUNESET_UPGRADE, set);
			}
			break;
		case BUTTON.EQUIP:
			if (set && setDisable(1500)) {
				this.equip(set);
			}
			break;
		case BUTTON.UNEQUIP:
			if (setDisable(1500)) {
				this.unequip();
			}
			break;
		case BUTTON.DECOMPOSE:
			decompose();
			break;
		default:
			if (id >= BUTTON.REWARD_1 && id <= BUTTON.REWARD_7 && set) {
				if (!isRewardStep(set, id - BUTTON.REWARD_1)) {
					notice('MSI_RUNESYSTEM_REWARD_NOTMET');
				} else {
					sendRequest(REQUEST.RUNESET_REWARD, set, id - BUTTON.REWARD_1 + 1);
				}
			}
			break;
	}
	this.paint();
};

/** UIRuneSystemWnd UM_SELECT_ITEM ID_EQUIP: one set at a time */
RuneSystem.equip = function equip(set) {
	if (RuneSystemManager.curRuneSet) {
		confirm('MSI_RUNESYSTEM_EQUIP_PUTERR');
	} else if (!set) {
		confirm('MSI_RUNESYSTEM_EQUIP_NOTPUT');
	} else {
		sendEquip(set.tagId, set.id);
	}
};

/** UIRuneSystemWnd UM_SELECT_ITEM RUNE_BUTTON_UNEQUIP: asked first */
RuneSystem.unequip = function unequip() {
	const set = RuneSystemManager.curRuneSet;
	if (!set) {
		confirm('MSI_RUNESYSTEM_EQUIP_NOT');
		return;
	}
	UIManager.showPromptBox(
		message('MSI_RUNESYSTEM_EQUIP_OUT'),
		'ok',
		'cancel',
		() => sendEquip(set.tagId, 0),
		() => {}
	);
};

/**
 * UIRuneSystemWnd UM_SELECT_ITEM ID_ITEMS: the row's page (-1: the equipped set)
 *
 * @param {number} index
 */
RuneSystem.selectItem = function selectItem(index) {
	const mgr = RuneSystemManager;
	switch (_state.tab) {
		case TAB.RUNESET: {
			const set = index === -1 ? mgr.curRuneSet : mgr.getCurrentRune(RUNE_TYPE.SET, index);
			if (!set) {
				return;
			}
			_state.setInfo.set = set;
			refreshDescription();
			refreshSetInfo();
			break;
		}
		case TAB.RUNE: {
			const rune = mgr.getCurrentRune(RUNE_TYPE.RUNE, index);
			if (rune) {
				_state.runeInfo.rune = rune;
			}
			break;
		}
		case TAB.DECOMPOSE:
			decomSetItem(mgr.getOwnedDecomStack(index));
			break;
	}
	this.paint();
};

/**
 * UIRuneSystem_tagListWnd::OnLBtnDown: select the tag, ask the server for it
 *
 * @param {number} x
 */
RuneSystem.onTagClick = function onTagClick(x) {
	if (x < 20 || 283 - 23 < x) {
		return;
	}
	const index = Math.trunc((x - 20) / 27);
	const tag = RuneSystemManager.getTagByIndex(_state.firstTag + index);
	if (index < 9 && tag) {
		const previous = RuneSystemManager.selectTag;
		RuneSystemManager.setSelectTag(tag.id);
		if (RuneSystemManager.selectTag !== previous) {
			clearEpisodeSelection();
		}
		sendRequest(REQUEST.TAG_INFO, null, -1);
		this.refresh();
	}
};

/**
 * Another episode: the set and rune rows and pages were the old episode's, so nothing
 * stays selected (the highlight and the buttons would name different runes)
 */
function clearEpisodeSelection() {
	[_state.lists[0], _state.lists[1]].forEach(list => {
		list.selected = -1;
		list.position = 0;
	});
	_state.setInfo.set = null;
	_state.setInfo.tab = 0;
	_state.setInfo.lines = [];
	setRange(_state.setInfo.list, 0, 0, 0);
	_state.runeInfo.rune = null;
	if (_state.tab === TAB.RUNESET) {
		refreshDescription();
	}
}

/**
 * UIRuneSet_Info UM_TAB: an inactive set stays on its effects, with a word why
 *
 * @param {number} index
 */
RuneSystem.onSetTab = function onSetTab(index) {
	const info = _state.setInfo;
	info.tab = index;
	if (!info.set) {
		this.paint();
		return;
	}
	if (!info.set.active) {
		info.tab = 0;
		confirm('MSI_RUNESYSTEM_RUNE_UNACTIVEDESC');
	}
	refreshSetInfo();
	this.paint();
};

RuneSystem.onDoubleClick = function onDoubleClick(x, y) {
	// UIEquipRuneSetWnd::OnLBtnDblClk: take the equipped set off
	if (_state.tab === TAB.RUNESET && inside(x, y, 0, 44, 283, 82)) {
		this.unequip();
		return;
	}
	// UIRuneSet_Info::OnLBtnDblClk: a rune of the set opens on the rune tab
	const set = _state.setInfo.set;
	if (_state.tab !== TAB.RUNESET || !set) {
		return;
	}
	const lx = x - PAGE_X;
	const ly = y - PAGE_Y;
	let slot = -1;
	for (let index = lx >= 201 ? 1 : 0; index < 6; index += 2) {
		if (SLOT_X[index] < lx && SLOT_X[index] + 90 > lx && SLOT_Y[index] < ly && SLOT_Y[index] + 120 > ly) {
			slot = index;
			break;
		}
	}
	if (slot === -1 || !set.slots[slot]) {
		return;
	}
	const mgr = RuneSystemManager;
	if (set.tagId !== mgr.selectTag) {
		mgr.setSelectTag(set.tagId);
		sendRequest(REQUEST.TAG_INFO, null, -1);
	}
	this.selectRune(set.slots[slot].id);
};

/**
 * UIRuneSystemWnd UM_RUNE_SELECT_TAB to the rune tab
 *
 * @param {number} runeId
 */
RuneSystem.selectRune = function selectRune(runeId) {
	_state.tab = TAB.RUNE;
	this.selectTab();
	const index = RuneSystemManager.findRuneIndex(-1, RUNE_TYPE.RUNE, runeId);
	if (index >= 0) {
		select(_state.lists[1], index);
		this.selectItem(index);
	}
	this.paint();
};

/** OnRBtnDown: the item's description */
RuneSystem.onRightDown = function onRightDown(x, y) {
	const itemId = this.itemAt(x, y);
	if (itemId) {
		const item = { ITID: itemId, IsIdentified: true };
		if (ItemInfo.uid === itemId) {
			ItemInfo.remove();
			return;
		}
		ItemInfo.append();
		ItemInfo.uid = itemId;
		ItemInfo.setItem(item);
	}
};

/**
 * The item under the mouse (item boxes, decomposition results, rewards)
 *
 * @return {number}
 */
RuneSystem.itemAt = function itemAt(x, y) {
	return this.hoverAt(x, y).itemId || 0;
};

/**
 * What the mouse is over: a tooltip's text and place, and its item
 *
 * @return {{text?: string, x?: number, y?: number, itemId?: number}}
 */
RuneSystem.hoverAt = function hoverAt(x, y) {
	const mgr = RuneSystemManager;
	const button = buttonAt(x, y);
	if (button) {
		// UIRuneSetReWard::OnMouseHover: the item, unless unknown
		if (button.reward !== undefined && button.itemId) {
			const info = DB.getItemInfo(button.itemId);
			if (info && info.identifiedDisplayName && info.identifiedDisplayName !== 'Unknown Item') {
				return { text: itemName(button.itemId), x: button.x, y: button.y - 10, itemId: button.itemId };
			}
			return { itemId: button.itemId };
		}
		return {};
	}

	for (const box of itemBoxes()) {
		if (inside(x, y, box.x, box.y, box.w, box.h)) {
			const index = activeHitTest(box.listId, x - box.x, y - box.y);
			if (index < 0) {
				return {};
			}
			const [itemId] = mgr.getItemListEntry(box.listId, index);
			if (!itemId) {
				return {};
			}
			return {
				text: itemName(itemId),
				x: box.x + (index % 4) * 54 + 14,
				y: box.y + (index > 3 ? 44 : -10),
				itemId
			};
		}
	}

	if (_state.tab === TAB.DECOMPOSE) {
		const list = _state.decom.list;
		const index = decomHitTest(list, x - PAGE_X, y - PAGE_Y);
		if (index >= 0) {
			const itemId = list[index].itemId;
			return {
				text: itemName(itemId),
				x: PAGE_X + (index % 4) * 54 + 211,
				y: PAGE_Y + (index > 3 ? 387 : 333),
				itemId
			};
		}
		return {};
	}

	// UIRuneSystem_tagListWnd::OnMouseHover
	const tagY = tagListY();
	if (inside(x, y, 0, tagY, 283, 32)) {
		if (x < 20 || 283 - 23 < x) {
			return {};
		}
		const index = Math.trunc((x - 20) / 27);
		const tag = mgr.getTagByIndex(_state.firstTag + index);
		if (index < 9 && tag && tag.name) {
			return { text: tag.name, x: index * 27 + 19, y: tagY - 18 };
		}
		return {};
	}

	if (_state.tab === TAB.RUNESET) {
		// UIEquipRuneSetWnd::OnMouseHover
		if (inside(x, y, 0, 44, 283, 82)) {
			const set = mgr.curRuneSet;
			const lx = x;
			const ly = y - 44;
			if (!set) {
				return {};
			}
			if (lx >= 11 && lx <= 36 && ly >= 8 && ly <= 27) {
				const tag = mgr.getTag(set.tagId);
				return tag ? { text: tag.name, x: 6, y: 44 - 15 } : {};
			}
			if (lx < 22 || 283 - 24 < lx || ly < 34 || 82 - 11 < ly) {
				return {};
			}
			const column = Math.trunc((lx - 22) / 40);
			const rune = lx - column * 40 - 22 > 37 ? null : set.slots[column];
			return rune ? { text: rune.name, x: column * 40 + 21, y: 44 + 12 } : {};
		}
		// UIRuneSetList::OnMouseHover
		const list = _state.lists[0];
		if (inside(x, y, list.x, list.y, list.width, list.height)) {
			const lx = x - list.x;
			const ly = y - list.y;
			if (lx < 19 || lx > 256 || ly < 25 || list.height - 10 < ly) {
				return {};
			}
			const row = Math.trunc((ly - 1) / list.itemHeight);
			const cellY = ly - row * list.itemHeight;
			const column = Math.trunc((lx - 19) / 40);
			if (cellY < 24 || cellY > 61 || lx - column * 40 - 19 > 37) {
				return {};
			}
			const set = mgr.getCurrentRune(RUNE_TYPE.SET, list.position + row);
			const rune = set && set.slots[column];
			return rune ? { text: rune.name, x: list.x + column * 40 + 17, y: list.y + row * list.itemHeight + 4 } : {};
		}
		// UIRuneSet_Info::OnMouseHover: an active set's runes
		const set = _state.setInfo.set;
		if (set && set.active) {
			const lx = x - PAGE_X;
			const ly = y - PAGE_Y;
			for (let index = 0; index < set.slots.length; index++) {
				if (SLOT_X[index] < lx && SLOT_X[index] + 90 > lx && SLOT_Y[index] < ly && SLOT_Y[index] + 120 > ly) {
					const rune = set.slots[index];
					return rune
						? { text: rune.name, x: PAGE_X + SLOT_X[index] - 6, y: PAGE_Y + SLOT_Y[index] - 24 }
						: {};
				}
			}
		}
	}
	return {};
};

RuneSystem.onMouseMove = function onMouseMove(x, y, event) {
	_state.mouse.x = x;
	_state.mouse.y = y;
	const hover = this.hoverAt(x, y);
	if (hover.text) {
		const rect = event.currentTarget.getBoundingClientRect();
		showButtonTooltip(hover.text, rect.left + hover.x, rect.top + hover.y);
	} else {
		hideButtonTooltip();
	}
	this.paint();
};

/** UIRuneSetList::OnWheel: a row at a time */
RuneSystem.onWheel = function onWheel(x, y, step) {
	const list = listAt(x, y);
	if (list && scrollBy(list, step)) {
		this.paint();
	}
};

/* ---------------------------------------------------------------------------
 * Paint
 * ------------------------------------------------------------------------- */

RuneSystem.paint = function paint() {
	if (!_ctx || !this.__active) {
		return;
	}
	const ctx = _ctx;
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, WIDTH, HEIGHT);

	// UIRuneSystemWnd::Paint
	drawBitmap(ctx, 0, 16, RUNE_PATH + 'bg_left_title.bmp');
	drawBitmap(ctx, 0, HEIGHT - 36, RUNE_PATH + 'bg_left_down.bmp');

	// its children, in the order OnCreate adds them
	child(ctx, 9, 18, 265, 26, () => drawBitmap(ctx, 0, 0, `${RUNE_PATH}runesystam_tab_${_state.tab}.bmp`));
	if (_state.tab === TAB.RUNESET) {
		child(ctx, 0, 44, 283, 82, () => paintEquipped(ctx));
	}
	if (_state.tab !== TAB.DECOMPOSE) {
		const tagY = tagListY();
		child(ctx, 0, tagY, 283, 32, () => paintTags(ctx, tagY));
	}
	const list = _state.lists[_state.tab];
	child(ctx, list.x, list.y, list.width, list.height, () => {
		if (_state.tab === TAB.RUNESET) {
			paintSetList(ctx, list);
		} else if (_state.tab === TAB.RUNE) {
			paintRuneList(ctx, list);
		} else {
			paintDecomList(ctx, list);
		}
	});
	child(ctx, PAGE_X, PAGE_Y, 627, 522, () => {
		if (_state.tab === TAB.RUNESET) {
			paintSetInfo(ctx);
		} else if (_state.tab === TAB.RUNE) {
			paintRuneInfo(ctx);
		} else {
			paintDecom(ctx);
		}
	});
	paintItemBoxes(ctx);
	paintButtons(ctx);
};

/** UIEquipRuneSetWnd::Paint */
function paintEquipped(ctx) {
	const set = RuneSystemManager.curRuneSet;
	if (!set) {
		drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_runeequip_empty.bmp');
		return;
	}
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_runeequip.bmp');
	set.slots.forEach((rune, index) => {
		if (!rune) {
			return;
		}
		const x = index * 40 + 25;
		const img = drawBitmap(ctx, x, 35, `${RUNE_PATH}rune_icon/${rune.resName}.bmp`);
		if (img && !rune.active) {
			dim(ctx, x, 35, img.width, img.height);
		}
	});
	let titleX = 37;
	if (set.grade) {
		const grade = '+' + set.grade;
		drawText(ctx, 37, 12, grade, 13, 0xfcdde5, true);
		drawText(ctx, 37, 11, grade, 13, 0xff7e00, true);
		titleX = set.grade > 9 ? 62 : 55;
	}
	titleX += 2;
	const title = message('MSI_RUNESYSTEM_RUNESET_TITLE').replace('%s', set.name);
	drawText(ctx, titleX, 12, title, 13, 0xfcdee6, true);
	drawText(ctx, titleX, 11, title, 13, 0x864d43, true);
	drawBitmap(ctx, 9, 6, `${RUNE_PATH}tag/bt_tag_${set.tagId}_equip.bmp`);
}

/** UIRuneSystem_tagListWnd::Paint */
function paintTags(ctx, tagY) {
	const mgr = RuneSystemManager;
	drawBitmap(ctx, 0, 0, `${RUNE_PATH}bg_tag${tagY === 44 ? 2 : 1}.bmp`);
	const selected = mgr.getTag(-1);
	for (let index = 0; index < 9; index++) {
		const x = index * 27 + 22;
		const tag = mgr.getTagByIndex(_state.firstTag + index);
		if (!tag) {
			drawBitmap(ctx, x, 4, RUNE_PATH + 'tag/bt_tag_bg.bmp');
			continue;
		}
		drawBitmap(ctx, x, 4, `${RUNE_PATH}tag/bt_tag_${tag.id}${selected === tag ? '_1' : '_0'}.bmp`);
	}
}

/** UIRuneSetList::DrawRuneIcon */
function drawRuneIcon(ctx, x, y, resName, active) {
	drawBitmap(ctx, x, y, RUNE_PATH + 'collection_stroke_small.bmp');
	const img = drawBitmap(ctx, x + 1, y + 1, `${RUNE_PATH}rune_icon/${resName}.bmp`);
	if (img && !active) {
		dim(ctx, x + 1, y + 1, img.width, img.height);
	}
}

/** UIRuneSetList::Paint */
function paintSetList(ctx, list) {
	const mgr = RuneSystemManager;
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_runeset_list.bmp');
	const tag = mgr.getTag(-1);
	if (!tag || !tag.locked) {
		drawBitmap(ctx, 57, 100, RUNE_PATH + 'loding.bmp');
		return;
	}
	for (let row = 0; row < 5; row++) {
		const index = list.position + row;
		const set = mgr.getCurrentRune(RUNE_TYPE.SET, index);
		if (!set) {
			continue;
		}
		const y = row * list.itemHeight + 1;
		drawBitmap(
			ctx,
			0,
			y,
			`${RUNE_PATH}list_runeset_item_${set.active ? 1 : 0}_${index === list.selected ? 1 : 0}.bmp`
		);
		set.slots.forEach((rune, slot) => {
			if (rune) {
				drawRuneIcon(ctx, 40 * slot + 20, y + 25, rune.resName, !!rune.active);
			}
		});
		const title = message('MSI_RUNESYSTEM_RUNESET_TITLE').replace('%s', set.name);
		const titleWidth = textWidth(ctx, title, 12);
		const grade = set.grade ? '+' + set.grade : '';
		const gradeWidth = grade ? textWidth(ctx, grade, 12) : 0;
		let x = Math.trunc((list.width - gradeWidth - titleWidth) * 0.5);
		if (grade) {
			drawText(ctx, x, y + 7, grade, 12, 0xff7e00);
			x += gradeWidth + 5;
		}
		drawText(ctx, x, y + 7, title, 12, 0);
	}
	drawScrollBar(ctx, list, true);
}

/** UIRuneList::Paint */
function paintRuneList(ctx, list) {
	const mgr = RuneSystemManager;
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_rune_list.bmp');
	for (let row = 0; row < 9; row++) {
		const index = list.position + row;
		const rune = mgr.getCurrentRune(RUNE_TYPE.RUNE, index);
		if (!rune) {
			continue;
		}
		const y = list.itemHeight * row + 1;
		const active = rune.active ? 1 : 0;
		drawBitmap(ctx, 0, y, `${RUNE_PATH}list_rune_item_${active}_${index === list.selected ? 1 : 0}.bmp`);
		drawRuneIcon(ctx, 18, y + 6, rune.resName, !!active);
		drawText(ctx, 62, y + 9, message('MSI_RUNESYSTEM_RUNE_TITLE').replace('%s', rune.name), 12, 0);
	}
	drawScrollBar(ctx, list, true);
}

/** UIDecomlist::Paint */
function paintDecomList(ctx, list) {
	const mgr = RuneSystemManager;
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_decom_list.bmp');
	if (!mgr.ownedDecomItems.length) {
		drawBitmap(ctx, 56, 175, RUNE_PATH + 'decom_empty.bmp');
		return;
	}
	for (let row = 0; row < list.visible; row++) {
		const index = list.position + row;
		const stack = mgr.getOwnedDecomStack(index);
		if (!stack) {
			continue;
		}
		const itemId = stack.itemId;
		const y = list.itemHeight * row + 4;
		drawBitmap(ctx, 0, y, `${RUNE_PATH}list_decom_item_1_${index === list.selected ? 1 : 0}.bmp`);
		drawBitmap(ctx, 19, y + 5, itemIcon(itemId));
		drawText(ctx, 57, y + 8, itemName(itemId), 13, 0);
		drawText(ctx, 58, y + 28, String(quantity(stack)), 13, 0);
	}
	drawScrollBar(ctx, list, false);
}

/** UIRuneSet_Info::Paint, then its gauge, upgrade title and effects list */
function paintSetInfo(ctx) {
	const mgr = RuneSystemManager;
	const info = _state.setInfo;
	const set = info.set;
	if (!set) {
		drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_main.bmp');
		drawBitmap(ctx, 244, 183, RUNE_PATH + 'bg_runeset.bmp');
		return;
	}
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_runeset_center.bmp');
	const setImage = `${RUNE_PATH}runeset/${set.resName}.bmp`;
	if (set.active) {
		drawBitmap(ctx, 118, 191, RUNE_PATH + 'bg_runeset.bmp');
		drawBitmap(ctx, 118, 191, setImage);
		for (let slot = 0; slot < 6; slot++) {
			const rune = set.slots[slot];
			if (!rune) {
				drawBitmap(ctx, SLOT_X[slot] - 3, SLOT_Y[slot] - 3, RUNE_PATH + 'rune_empty.bmp');
				continue;
			}
			drawBitmap(ctx, SLOT_X[slot] - 3, SLOT_Y[slot] - 3, RUNE_PATH + 'rune_edge.bmp');
			const img = image(`${RUNE_PATH}rune/${rune.resName}.bmp`);
			if (img) {
				drawScaled(ctx, SLOT_X[slot], SLOT_Y[slot], 90, 120, img);
				if (!rune.active) {
					dim(ctx, SLOT_X[slot], SLOT_Y[slot], 90, 120);
				}
			}
		}
	} else {
		drawBitmap(ctx, 118, 149, RUNE_PATH + 'bg_runeset.bmp');
		drawBitmap(ctx, 118, 149, setImage);
	}

	if (info.tab === 0) {
		drawBitmap(ctx, 377, 0, RUNE_PATH + 'bg_runeset_desc_title.bmp');
		drawBitmap(ctx, 377, 522 - 72, RUNE_PATH + 'bg_runeset_desc_down.bmp');
	} else if (info.tab === 1) {
		drawBitmap(ctx, 377, 0, RUNE_PATH + 'bg_runeset_reward.bmp');
		if (set.reward[0] === 1) {
			const count = Math.min(countSlots(set), 6);
			for (let index = 1; index <= count; index++) {
				if (set.reward[index]) {
					drawBitmap(ctx, REWARD_ICON_X[index], REWARD_ICON_Y[index], itemIcon(set.reward[index]));
				}
			}
			const last = set.reward[7] ? DB.getItemInfo(set.reward[7]) : null;
			if (last && last.identifiedResourceName) {
				drawBitmap(ctx, 392, 225, `collection/${last.identifiedResourceName}.bmp`);
			}
			const title = message('MSI_RUNESYSTEM_REWARD_TITLE');
			drawText(ctx, 444, 48, title, 13, 0xfff0e1, true);
			drawText(ctx, 444, 49, title, 13, 0x864d43, true);
		}
	} else {
		drawBitmap(ctx, 377, 0, RUNE_PATH + 'bg_runeset_upgrade.bmp');
		let text;
		if (set.grade < MAX_GRADE) {
			const fail = Math.fround(mgr.getGradeFailValue(set) * Math.fround(0.001));
			text = message('MSI_RUNESYSTEM_RUNE_FAILDESC').replace('%.2f', fail.toFixed(2)).replace('%%', '%');
		} else {
			text = message('MSI_RUNESYSTEM_RUNE_UPGRADEMAXDESC');
		}
		const width = textWidth(ctx, text, 12);
		drawText(ctx, 501 - Math.trunc(width * 0.5), 259, text, 12, 0);
	}

	const title = message('MSI_RUNESYSTEM_RUNESET_TITLE').replace('%s', set.name);
	const titleWidth = textWidth(ctx, title, 13, true);
	let x = Math.trunc(186 - titleWidth * 0.5);
	if (set.grade) {
		x += set.grade > 9 ? 13 : 10;
	}
	drawText(ctx, x, 25, title, 13, 0xfff0e1, true);
	drawText(ctx, x, 26, title, 13, 0x864d43, true);
	if (set.grade) {
		const grade = '+' + set.grade;
		const gradeX = x - (set.grade > 9 ? 5 : 0) - 20;
		drawText(ctx, gradeX, 26, grade, 12, 0xfff0e1, true);
		drawText(ctx, gradeX, 27, grade, 12, 0xec720f, true);
	}

	const view = setView();
	if (view.tab) {
		// UIRuneSystemTab with runeset_tab_%d.bmp
		child(ctx, 384, 1, 196, 26, () => drawBitmap(ctx, 0, 0, `${RUNE_PATH}runeset_tab_${info.tab}.bmp`));
	}
	if (view.gauge) {
		child(ctx, 433, 81, 137, 127, () => paintGauge(ctx, view.gaugeMax, view.gaugeValue));
	}
	if (view.gradeText) {
		// UIStaticText with an outline: 0x969696 left, right and below, white on top
		const text = message('MSI_RUNESYSTEM_RUNE_UPGRADEPER');
		const gx = Math.trunc(500 - textWidth(ctx, text, 12) * 0.5);
		child(ctx, gx, 130, 137, 127, () => {
			drawText(ctx, -1, 0, text, 12, 0x969696);
			drawText(ctx, 1, 0, text, 12, 0x969696);
			drawText(ctx, 0, 1, text, 12, 0x969696);
			drawText(ctx, 0, 0, text, 12, 0xffffff);
		});
	}
	if (view.infoList) {
		const list = info.list;
		child(ctx, list.x, list.y, list.width, list.height, () => {
			drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_runeset_desc.bmp');
			for (let row = 0; row < list.visible; row++) {
				const line = info.lines[list.position + row];
				if (line) {
					drawText(ctx, line.x, list.itemHeight * row + 30, line.text, 12, line.color, line.bold);
				}
			}
			drawScrollBar(ctx, list, false);
		});
	}
}

/** UIGage_Circle::Paint: the empty bitmap over the full one, down to the chance */
function paintGauge(ctx, max, value) {
	if (max) {
		drawBitmap(ctx, 0, 0, RUNE_PATH + 'gage_max.bmp');
		return;
	}
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'gage_full.bmp');
	const empty = image(RUNE_PATH + 'gage_empty.bmp');
	if (empty) {
		const height = Math.trunc(Math.fround(1 - Math.fround(value * Math.fround(0.00001))) * empty.height);
		if (height > 0) {
			ctx.drawImage(empty, 0, 0, empty.width, height, 0, 0, empty.width, height);
		}
	}
	const text = Math.fround(value * Math.fround(0.001)).toFixed(2) + '%';
	const x = Math.trunc((137 - textWidth(ctx, text, 12)) * 0.5);
	drawText(ctx, x, 69, text, 12, 0xffffff, true);
}

/** UIRune_Info::Paint */
function paintRuneInfo(ctx) {
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_main.bmp');
	const rune = _state.runeInfo.rune;
	if (!rune) {
		return;
	}
	const img = image(`${RUNE_PATH}rune/${rune.resName}.bmp`);
	if (rune.active) {
		drawBitmap(ctx, 225, 134, img);
		drawBitmap(ctx, 214, 123, RUNE_PATH + 'card_stone_frame.bmp');
	} else {
		drawBitmap(ctx, 221, 80, RUNE_PATH + 'rune_edge_big.bmp');
		if (img) {
			drawBitmap(ctx, 225, 84, img);
			dim(ctx, 225, 84, img.width, img.height);
		}
	}
	// the client's own Korean "%s의 룬 조각"; MSI_RUNESYSTEM_RUNETITLE is its message
	const name = message('MSI_RUNESYSTEM_RUNETITLE').replace('%s', rune.name);
	const x = Math.trunc((627 - textWidth(ctx, name, 13, true)) * 0.5 + 2);
	drawText(ctx, x, 25, name, 13, 0xfff0e1, true);
	drawText(ctx, x - 1, 26, name, 13, 0x864d43, true);
}

/** UIRune_Decom::Paint */
function paintDecom(ctx) {
	const decom = _state.decom;
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_main.bmp');
	drawBitmap(ctx, 221, 142, RUNE_PATH + 'rune_edge_big.bmp');
	const imagePath = decomImagePath();
	if (!decom.list || !imagePath) {
		return;
	}
	drawBitmap(ctx, 0, 0, RUNE_PATH + 'bg_main.bmp');
	drawBitmap(ctx, 221, 71, RUNE_PATH + 'rune_edge_big.bmp');
	drawScaled(ctx, 225, 75, 180, 240, image(imagePath));
	if (decom.name) {
		const x = Math.trunc((627 - textWidth(ctx, decom.name, 13)) * 0.5);
		drawText(ctx, x, 25, decom.name, 13, 0xfff0e1, true);
		drawText(ctx, x - 1, 26, decom.name, 13, 0x864d43, true);
	}
	drawBitmap(ctx, 200, 329, RUNE_PATH + 'bg_radio2.bmp');
	for (let index = 0; index < 8; index++) {
		const rect = decomSlotRect(index);
		const x = rect.x + 1;
		const y = rect.y + 6;
		drawBitmap(ctx, rect.x, rect.y, RUNE_PATH + 'iconslot_yellow.bmp');
		const entry = decom.list[index];
		if (!entry) {
			continue;
		}
		drawBitmap(ctx, x + 7, y, itemIcon(entry.itemId));
		const percent = formatDecomPercent(entry.percent);
		let width = textWidth(ctx, percent, 12);
		drawText(ctx, x - width + 35, y + 19, percent, 12, 0xfff7e7);
		drawText(ctx, x - width + 34, y + 18, percent, 12, 0x875f51);
		const range = `${entry.minCount} ~ ${entry.maxCount}`;
		width = textWidth(ctx, range, 12);
		drawText(ctx, x - Math.trunc(width * 0.5) + 19, y + 35, range, 11, 0x875f51);
	}
}

/** UIRuneSystem_ActiveWnd::Paint: each item, red while short of it */
function paintItemBoxes(ctx) {
	const mgr = RuneSystemManager;
	itemBoxes().forEach(box => {
		child(ctx, box.x, box.y, box.w, box.h, () => {
			for (let row = 0; row < 2; row++) {
				for (let column = 0; column < 4; column++) {
					const x = column * 54 + 18;
					const y = row * 54 + 11;
					drawBitmap(ctx, x, y, RUNE_PATH + 'iconslot_blue.bmp');
					const [itemId, need] = mgr.getItemListEntry(box.listId, row * 4 + column);
					if (!itemId) {
						continue;
					}
					const owned = mgr.countItem(itemId);
					const lacking = need > owned;
					drawBitmap(ctx, x, y, RUNE_PATH + (lacking ? 'iconslot_red.bmp' : 'iconslot_blue.bmp'));
					drawBitmap(ctx, x + 8, y + 4, itemIcon(itemId));
					const text = `${Math.min(owned, need)} / ${need}`;
					const tx = Math.trunc(x + 18 - textWidth(ctx, text, 10) * 0.5);
					drawText(ctx, tx, y + 39, text, 10, lacking ? 0xff : 0x875f51);
				}
			}
		});
	});
}

/** The buttons: normal, under the mouse, pressed, disabled */
function paintButtons(ctx) {
	const { x: mx, y: my } = _state.mouse;
	buttons().forEach(button => {
		const hover = inside(mx, my, button.x, button.y, button.w, button.h);
		const pressed = _state.pressed === button.id && hover;
		if (button.radio !== undefined) {
			paintRadio(ctx, button);
			return;
		}
		let path;
		if (button.reward !== undefined) {
			const base = `${RUNE_PATH}${button.prefix}_`;
			switch (button.reward) {
				case REWARD_STATE.CLAIMED:
					path = base + 'complete.tga';
					break;
				case REWARD_STATE.EMPTY:
					path = base + 'empty.tga';
					break;
				case REWARD_STATE.LOCKED:
					path = base + (hover ? 'disabled_mouseon.tga' : 'disabled.tga');
					break;
				default:
					path = button.names[pressed ? 2 : hover ? 1 : 0];
			}
		} else if (button.disabled) {
			path = button.names[3];
		} else {
			path = button.names[pressed ? 2 : hover ? 1 : 0];
		}
		drawBitmap(ctx, button.x, button.y, path);
	});
}

/** UIRuneSystem_Decom_RadioBtn::Paint: "Dismantle %d" beside its bullet */
function paintRadio(ctx, button) {
	const checked = _state.decom.type === button.radio;
	const img = image(RUNE_PATH + (checked ? 'btn_radio_on.bmp' : 'btn_radio_off.bmp'));
	child(ctx, button.x, button.y, button.w, button.h, () => {
		if (!img) {
			return;
		}
		drawBitmap(ctx, 0, Math.trunc((button.h - img.height) * 0.5), img);
		const text = message('MSI_DECOM_NUM').replace('%d', RuneSystemManager.getDecomItem(button.radio));
		drawText(ctx, img.width + 3, Math.trunc((button.h - 14) * 0.5), text, 12, 0);
	});
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {MouseEvent} event
 * @return {{x: number, y: number}} the point in the window
 */
function localPoint(canvas, event) {
	const rect = canvas.getBoundingClientRect();
	return { x: Math.floor(event.clientX - rect.left), y: Math.floor(event.clientY - rect.top) };
}

export default UIManager.addComponent(RuneSystem);
