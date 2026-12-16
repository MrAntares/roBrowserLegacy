/**
 * UI/Components/SelectPackageItemBox/SelectPackageItemBox.js
 *
 * The package box chooser (CUISelectPackageItemBox, WID_SELECTPACKAGEITEMBOX):
 * using a box listed in SelectPackageItem_Cln.lub opens it instead of sending
 * the use. Its sets are listed on the left; choosing one shows what it gives
 * on the right, and Confirm asks, then trades the box for that set
 * (CZ_USE_PACKAGEITEM).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import StatusConst from 'DB/Status/StatusState.js';
import SelectPackageItemTable from 'DB/Items/SelectPackageItemTable.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Trade from 'UI/Components/Trade/Trade.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import 'UI/Elements/Elements.js';
import htmlText from './SelectPackageItemBox.html?raw';
import cssText from './SelectPackageItemBox.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	CANT_USE_WHEN_OPENED_EXCHANGEWND: 1699,
	SWAP_EQUIPITEM_FAIL_DEAD: 2999,
	CLOSE: 3045,
	OK: 3384,
	PACKAGEITEM_SLEEPSTONECURSEFAIL: 3970,
	PACKAGEITEM_BURROWFAIL: 3971,
	PACKAGEITEM_SELECT: 3975 // "Do you want to choose %s?"
};

/**
 * CUIBasicButton bitmaps by state
 */
const BUTTON_FACES = {
	normal: 'out',
	hover: 'over',
	down: 'press',
	disabled: 'disable'
};

const SelectPackageItemBox = new GUIComponent('SelectPackageItemBox', cssText);

SelectPackageItemBox.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
SelectPackageItemBox.captureKeyEvents = true;

/**
 * The box being opened, its sets and the one chosen
 */
let _box = null;
let _tabs = [];
let _selected = -1;

/**
 * The confirmation asked by Confirm, while it is open
 */
let _prompt = null;

/**
 * Bitmaps loaded so far, by path
 */
const _images = {};

/**
 * Load an interface bitmap once, then hand its URL over
 *
 * @param {string} path - under the interface folder
 * @param {function} callback
 */
function loadImage(path, callback) {
	if (_images[path]) {
		callback(_images[path]);
		return;
	}
	Client.loadFile(DB.INTERFACE_PATH + path, url => {
		_images[path] = url;
		callback(url);
	});
}

/**
 * CUIBasicButton::Paint: left, right and the middle tiled between them
 *
 * @param {HTMLElement} button
 * @param {string} state - normal, hover, down or disabled
 */
function paintButton(button, state) {
	const face = button.querySelector('.face');
	const name = BUTTON_FACES[state];
	const parts = ['left', 'right', 'mid'].map(part => `basic_interface/btn_${name}_${part}.bmp`);
	const urls = [];
	parts.forEach((path, i) => {
		loadImage(path, url => {
			urls[i] = url;
			if (urls.filter(Boolean).length === parts.length && button.dataset.state === state) {
				face.style.backgroundImage = urls.map(u => `url(${u})`).join(', ');
			}
		});
	});
	button.dataset.state = state;
	button.classList.toggle('hover', state === 'hover');
	button.classList.toggle('down', state === 'down');
}

/**
 * A basic button: its label, its states and what a click does
 *
 * @param {HTMLElement} button
 * @param {string} label
 * @param {function} onClick
 */
function setupButton(button, label, onClick) {
	button.querySelector('.label').textContent = label;
	const state = () => (button.classList.contains('disabled') ? 'disabled' : 'normal');
	paintButton(button, state());

	button.addEventListener('mouseenter', () => !button.classList.contains('disabled') && paintButton(button, 'hover'));
	button.addEventListener('mouseleave', () => paintButton(button, state()));
	button.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (event.button === 0 && !button.classList.contains('disabled')) {
			paintButton(button, 'down');
		}
	});
	button.addEventListener('mouseup', event => {
		if (event.button !== 0 || button.dataset.state !== 'down') {
			return;
		}
		paintButton(button, 'hover');
		onClick();
	});
}

SelectPackageItemBox.init = function init() {
	const root = this.getRoot();

	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());

	setupButton(root.querySelector('.button.ok'), DB.getMessage(MSI.OK, 'OK'), () => this.confirm());
	setupButton(root.querySelector('.button.cancel'), DB.getMessage(MSI.CLOSE, 'Close'), () => this.remove());

	// The lists scroll a row (34px) at a time
	root.querySelectorAll('.list').forEach(list => {
		list.addEventListener(
			'wheel',
			event => {
				event.preventDefault();
				event.stopPropagation();
				list.scrollTop += event.deltaY > 0 ? 34 : -34;
			},
			{ capture: true, passive: false }
		);
		list.addEventListener('mousedown', event => event.stopPropagation());
	});

	const items = root.querySelector('.list.items');
	items.addEventListener('mouseover', event => this.showName(event.target.closest('.item')));
	items.addEventListener('mouseleave', () => this.showName(null));
	items.addEventListener('contextmenu', event => {
		event.preventDefault();
		event.stopPropagation();
		const row = event.target.closest('.item');
		if (row) {
			this.showInfo(_tabs[_selected].items[Number(row.dataset.index)]);
		}
	});
};

/**
 * CSelectPackageItemMgr::OpenItem: a box from the table opens here
 *
 * @param {object} item - the box, from the inventory
 * @return {boolean} the box was opened, so the use is not sent
 */
SelectPackageItemBox.openItem = function openItem(item) {
	if (PACKETVER.value < 20220216 || !item || !SelectPackageItemTable.has(item.ITID)) {
		return false;
	}
	this.open(item);
	return true;
};

/**
 * CUISelectPackageItemBox::Open: the box's sets, none chosen
 *
 * @param {object} item - the box
 */
SelectPackageItemBox.open = function open(item) {
	// Another box replaces the one open (onRemove clears the state first)
	if (this.__active) {
		this.remove();
	}
	_box = item;
	_tabs = SelectPackageItemTable.get(item.ITID);
	_selected = -1;
	this.append();

	const root = this.getRoot();
	const it = DB.getItemInfo(item.ITID);
	root.querySelector('.title').textContent = (it && it.identifiedDisplayName) || '';
	root.querySelector('.list.tabs').scrollTop = 0;

	this.ui.css({
		left: Math.floor((Renderer.width - 387) / 2),
		top: Math.floor((Renderer.height - 283) / 2)
	});
	this._fixPositionOverflow();

	const ok = root.querySelector('.button.ok');
	ok.classList.remove('disabled');
	paintButton(ok, 'normal');

	this.renderTabs();
	this.renderItems();
};

/**
 * The sets, the chosen one (or the one under the mouse) on btn_set_press
 */
SelectPackageItemBox.renderTabs = function renderTabs() {
	const list = this.getRoot().querySelector('.list.tabs');
	list.textContent = '';
	_tabs.forEach((tab, index) => {
		const row = document.createElement('div');
		row.className = 'tab';
		const name = document.createElement('div');
		name.className = 'name';
		name.textContent = tab.name;
		row.appendChild(name);

		const paint = hover => {
			const path = `selectpackage/btn_set_${hover || index === _selected ? 'press' : 'list'}.bmp`;
			loadImage(path, url => (row.style.backgroundImage = `url(${url})`));
		};
		paint(false);
		row.addEventListener('mouseenter', () => paint(true));
		row.addEventListener('mouseleave', () => paint(false));
		row.addEventListener('mousedown', event => {
			if (event.button === 0) {
				this.select(index);
			}
		});
		list.appendChild(row);
	});
};

/**
 * OnSelectTab: the items of the chosen set
 *
 * @param {number} index
 */
SelectPackageItemBox.select = function select(index) {
	if (index === _selected) {
		return;
	}
	_selected = index;
	this.renderTabs();
	this.getRoot().querySelector('.list.items').scrollTop = 0;
	this.renderItems();
};

/**
 * BindItem: item_list, item_list_time (rented), item_list_ranop (random
 * options) or item_list_timeran, the item with its grade and amount, and
 * its name
 */
SelectPackageItemBox.renderItems = function renderItems() {
	const list = this.getRoot().querySelector('.list.items');
	list.textContent = '';
	this.showName(null);

	const tab = _tabs[_selected];
	if (!tab) {
		return;
	}

	tab.items.forEach((entry, index) => {
		const item = toItem(entry);
		const row = document.createElement('div');
		row.className = 'item';
		row.dataset.index = String(index);

		let background = 'item_list';
		if (entry.hours > 0) {
			background = entry.randomOption ? 'item_list_timeran' : 'item_list_time';
		} else if (entry.randomOption) {
			background = 'item_list_ranop';
		}
		loadImage(`selectpackage/${background}.bmp`, url => (row.style.backgroundImage = `url(${url})`));

		const icon = document.createElement('div');
		icon.className = 'icon';
		const it = DB.getItemInfo(item.ITID);
		if (it) {
			Client.loadFile(
				DB.INTERFACE_PATH + 'item/' + it.identifiedResourceName + '.bmp',
				url => (icon.style.backgroundImage = `url(${url})`)
			);
		}
		if (item.enchantgrade) {
			const grade = document.createElement('div');
			grade.className = 'grade';
			loadImage(
				`grade_enchant/grade_icon${item.enchantgrade}.bmp`,
				url => (grade.style.backgroundImage = `url(${url})`)
			);
			icon.appendChild(grade);
		}
		const count = document.createElement('div');
		count.className = 'count';
		count.textContent = String(item.count);
		icon.appendChild(count);
		row.appendChild(icon);

		const name = document.createElement('div');
		name.className = 'name';
		name.textContent = plainText(DB.getItemName(item));
		row.appendChild(name);

		list.appendChild(row);
	});
};

/**
 * The item's name by the mouse (showNameTooltip)
 *
 * @param {HTMLElement|null} row
 */
SelectPackageItemBox.showName = function showName(row) {
	const overlay = this.getRoot().querySelector('.overlay');
	const tab = _tabs[_selected];
	if (!row || !tab) {
		overlay.style.display = 'none';
		return;
	}
	const item = toItem(tab.items[Number(row.dataset.index)]);
	overlay.textContent = plainText(DB.getItemName(item));
	overlay.style.display = 'block';

	const box = this.getRoot().querySelector('#SelectPackageItemBox').getBoundingClientRect();
	const rect = row.querySelector('.icon').getBoundingClientRect();
	overlay.style.left = `${rect.right - box.left + 4}px`;
	overlay.style.top = `${rect.top - box.top - 2}px`;
};

/**
 * Right click: the item's description (allowItemInfo)
 *
 * @param {object} entry
 */
SelectPackageItemBox.showInfo = function showInfo(entry) {
	if (!entry) {
		return;
	}
	const item = toItem(entry);
	if (ItemInfo.uid === item.ITID) {
		ItemInfo.remove();
		return;
	}
	ItemInfo.append();
	ItemInfo.uid = item.ITID;
	ItemInfo.setItem(item);
};

/**
 * OnOk: ask, then send the chosen set
 */
SelectPackageItemBox.confirm = function confirm() {
	const tab = _tabs[_selected];
	if (!tab || !_box) {
		return;
	}
	const box = _box;
	const text = DB.getMessage(MSI.PACKAGEITEM_SELECT).replace('%s', tab.name);
	closePrompt();
	_prompt = UIManager.showPromptBox(
		text,
		'ok',
		'cancel',
		() => {
			_prompt = null;
			// Only for the box still open
			if (this.__active && _box === box) {
				this.use(box, tab.id);
			}
		},
		() => {
			_prompt = null;
		}
	);
};

/**
 * CGameMode MM_USE_PACKAGEITEM: refused while trading, dead, hidden,
 * asleep or stoned; otherwise sent, and the window closed
 *
 * @param {object} box - the box
 * @param {number} group - the set's group
 */
SelectPackageItemBox.use = function use(box, group) {
	const entity = Session.Entity;
	let message = 0;
	if (Trade.__active) {
		message = MSI.CANT_USE_WHEN_OPENED_EXCHANGEWND;
	} else if (entity && entity.action === entity.ACTION.DIE) {
		message = MSI.SWAP_EQUIPITEM_FAIL_DEAD;
	} else if (entity && entity.effectState & StatusConst.EffectState.HIDE) {
		message = MSI.PACKAGEITEM_BURROWFAIL;
	} else if (
		entity &&
		(entity.bodyState === StatusConst.BodyState.SLEEP || entity.bodyState === StatusConst.BodyState.STONE)
	) {
		message = MSI.PACKAGEITEM_SLEEPSTONECURSEFAIL;
	}
	if (message) {
		ChatBox.addText(DB.getMessage(message), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	const pkt = new PACKET.CZ.USE_PACKAGEITEM();
	pkt.index = box.index;
	pkt.AID = Session.AID;
	pkt.itemID = box.ITID;
	pkt.BoxIndex = group;
	Network.sendPacket(pkt);

	this.remove();
};

/**
 * Escape closes the window
 *
 * @param {object} event
 * @return {boolean}
 */
SelectPackageItemBox.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

SelectPackageItemBox.onRemove = function onRemove() {
	// The client's Confirm is modal; here it goes with the window
	closePrompt();
	_box = null;
	_tabs = [];
	_selected = -1;
	if (this.__loaded) {
		this.showName(null);
	}
};

/**
 * Close the confirmation if it is still open
 */
function closePrompt() {
	if (_prompt && _prompt.__active) {
		_prompt.remove();
	}
	_prompt = null;
}

/**
 * A set's entry as an identified item (CSelectPackageItemMgr::AddItem)
 *
 * @param {object} entry
 * @return {object}
 */
function toItem(entry) {
	return {
		ITID: entry.ITID,
		count: entry.count,
		IsIdentified: 1,
		RefiningLevel: entry.RefiningLevel,
		enchantgrade: entry.enchantgrade,
		type: entry.type,
		slot: { card1: 0, card2: 0, card3: 0, card4: 0 },
		Options: []
	};
}

/**
 * getItemName marks up a forged weapon's maker (<font color>); only its text
 * is drawn
 *
 * @param {string} html
 * @return {string}
 */
function plainText(html) {
	const template = document.createElement('template');
	template.innerHTML = html;
	return template.content.textContent;
}

export default UIManager.addComponent(SelectPackageItemBox);
