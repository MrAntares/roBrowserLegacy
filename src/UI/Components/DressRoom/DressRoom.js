/**
 * UI/Components/DressRoom/DressRoom.js
 *
 * The dress room (WID_SECONDCOSTUMEWND), opened by
 * ZC_DRESSROOM_OPEN (the script command opendressroom): try hair colours,
 * hair styles, body colours and body styles on the character, turning it
 * with the arrows. Nothing is bought or sent; it only shows.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Camera from 'Renderer/Camera.js';
import Entity from 'Renderer/Entity/Entity.js';
import { secondCostumeJob } from 'Renderer/Entity/EntityView.js';
import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import DressRoomLua from './DressRoomLua.js';
import { TABS, findEntryIndex, selectedValue, turn } from './DressRoomData.js';
import 'UI/Elements/Elements.js';
import htmlText from './DressRoom.html?raw';
import cssText from './DressRoom.css?raw';

const DressRoom = new GUIComponent('DressRoom', cssText);

DressRoom.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
DressRoom.captureKeyEvents = true;

/**
 * The window's state
 */
let _look = null; // the character's look when the window opened
let _lists = [[], [], [], []]; // the entries of each tab
let _selected = [0, 0, 0, 0]; // the selected row of each tab
let _tab = 0; // the open tab
let _direction = 0; // the facing
let _entity = null;
let _opening = 0;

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

/**
 * The character as the session has it
 */
function sessionLook() {
	const entity = Session.Entity;
	return {
		job: entity._job,
		displayJob: entity.job,
		sex: entity.sex,
		headPalette: entity.headpalette,
		head: entity.head,
		bodyPalette: entity.bodypalette,
		// the dress list's values: 0 the job's own clothes, 1 its second costume
		body: entity.body > 0 ? 1 : 0,
		accessory: entity.accessory,
		accessory2: entity.accessory2,
		accessory3: entity.accessory3,
		robe: entity.robe
	};
}

/**
 * Open it (ZC_DRESSROOM_OPEN: kept if already open)
 */
DressRoom.open = function open() {
	if (this.__active || !Session.Entity) {
		return;
	}
	const opening = ++_opening;
	DressRoomLua.load().then(() => {
		if (opening !== _opening || this.__active || !Session.Entity) {
			return;
		}
		_look = sessionLook();
		_lists = DressRoomLua.lists(_look.sex, _look.displayJob);
		// select the entries the character wears
		_selected = TABS.map((tab, index) => findEntryIndex(_lists[index], _look[tab.look]));
		_tab = 0;
		_direction = 0;

		this.append();
		// as the client opens a window: 200 right of a centred 640 wide view, 200 of 480 rows down, plus 46
		this._host.style.left = Math.max(0, Math.floor((Renderer.width - 640) / 2) + 200) + 'px';
		this._host.style.top = Math.max(0, Math.floor((Renderer.height * 200) / 480) + 46) + 'px';
		this._fixPositionOverflow();

		fillCombo();
		showTab(0);
		Renderer.render(renderPreview, 'DressRoom.renderPreview');
	});
};

DressRoom.init = function init() {
	const root = this.getRoot();
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.close').addEventListener('click', () => this.remove());

	// ID_LEFT and ID_RIGHT
	root.querySelector('.turn.left').addEventListener('click', () => {
		_direction = turn(_direction, 1);
	});
	root.querySelector('.turn.right').addEventListener('click', () => {
		_direction = turn(_direction, -1);
	});

	const combo = root.querySelector('.combo');
	// the combo box and its button: open or close the list
	combo.addEventListener('mouseup', event => {
		if (event.button === 0 && !event.target.closest('.options')) {
			combo.classList.toggle('expanded');
		}
	});
	loadCorners(combo);
	const options = combo.querySelector('.options');
	// the row under the mouse is the selected one
	options.addEventListener('mouseover', event => {
		const option = event.target.closest('.option');
		if (option) {
			hoverOption(Number(option.dataset.index));
		}
	});
	// releasing the left button picks it
	options.addEventListener('mouseup', event => {
		const option = event.target.closest('.option');
		if (option) {
			combo.classList.remove('expanded');
			showTab(Number(option.dataset.index));
		}
	});

	// ID_SELECT_ITEM
	root.querySelector('.list').addEventListener('mousedown', event => {
		const row = event.target.closest('.row');
		if (row) {
			_selected[_tab] = Number(row.dataset.index);
			root.querySelectorAll('.list .row.selected').forEach(el => el.classList.remove('selected'));
			row.classList.add('selected');
		}
	});
};

/**
 * The combo box's sysboxs_* corners. Their see-through pixels show the
 * combo box under the list: its grey edge on the outer column (and bottom
 * row), its fill elsewhere.
 *
 * @param {HTMLElement} combo
 */
function loadCorners(combo) {
	const EDGE = '#646464';
	const FILL = '#e8e8e8';
	const under = {
		lu: `linear-gradient(to right, ${EDGE} 1px, ${FILL} 1px)`,
		ru: `linear-gradient(to left, ${EDGE} 1px, ${FILL} 1px)`,
		ld: `linear-gradient(to right, ${EDGE} 1px, transparent 1px), linear-gradient(to top, ${EDGE} 1px, ${FILL} 1px)`,
		rd: `linear-gradient(to left, ${EDGE} 1px, transparent 1px), linear-gradient(to top, ${EDGE} 1px, ${FILL} 1px)`
	};
	for (const corner of Object.keys(under)) {
		Client.loadFile(`${DB.INTERFACE_PATH}basic_interface/sysboxs_${corner}.bmp`, url => {
			combo.querySelector(`.corner.${corner}`).style.backgroundImage = `url(${url}), ${under[corner]}`;
		});
	}
}

/**
 * The combo box's four lists (MSI_DRESSROOM_*)
 */
function fillCombo() {
	const options = DressRoom.getRoot().querySelector('.combo .options');
	options.querySelectorAll('.option').forEach(option => option.remove());
	TABS.forEach((tab, index) => {
		const option = document.createElement('div');
		option.className = 'option';
		option.dataset.index = String(index);
		const text = document.createElement('span');
		text.textContent = DB.getMessage(tab.msg);
		option.appendChild(text);
		options.appendChild(option);
	});
	// the client's list starts on its first row
	hoverOption(0);
}

/**
 * @param {number} index - the combo row to fill
 */
function hoverOption(index) {
	DressRoom.getRoot()
		.querySelectorAll('.combo .option')
		.forEach(option => option.classList.toggle('hover', Number(option.dataset.index) === index));
}

/**
 * UM_COMBOBOX_SELECTED, and the list refreshed
 *
 * @param {number} tab
 */
function showTab(tab) {
	_tab = tab;
	const root = DressRoom.getRoot();
	root.querySelector('.combo .label').textContent = DB.getMessage(TABS[tab].msg);

	const list = root.querySelector('.list');
	list.textContent = '';
	_lists[tab].forEach((entry, index) => {
		const row = document.createElement('div');
		row.className = 'row' + (index === _selected[tab] ? ' selected' : '');
		row.dataset.index = String(index);
		row.textContent = entry.name;
		list.appendChild(row);
	});
	list.scrollTop = 0;
}

/**
 * What the preview wears
 */
function previewLook() {
	const value = index => selectedValue(_lists[index], _selected[index]);
	const costume = value(3);
	// LOOK_BODY2: a flag up to PACKETVER 20231220, the costume's job after it
	let body = 0;
	if (costume > 0) {
		body = PACKETVER.value > 20231220 ? secondCostumeJob(_look.job) : 1;
	}
	return {
		headpalette: value(0),
		head: value(1),
		bodypalette: value(2),
		body,
		accessory: _look.accessory,
		accessory2: _look.accessory2,
		accessory3: _look.accessory3,
		robe: _look.robe
	};
}

function previewEntity() {
	if (!_entity) {
		_entity = new Entity();
		_entity.set({
			GID: 'DRESSROOM',
			objecttype: Entity.TYPE_PC,
			job: _look.displayJob,
			sex: _look.sex,
			name: '',
			hideShadow: true
		});
		_entity._look = {};
	}
	const look = previewLook();
	for (const field of Object.keys(look)) {
		if (_entity._look[field] !== look[field]) {
			_entity._look[field] = look[field];
			_entity[field] = look[field];
		}
	}
	return _entity;
}

/**
 * Paint: the character on the stage, each frame
 */
function renderPreview() {
	if (!DressRoom.__active || !_look) {
		return;
	}
	const canvas = DressRoom.getRoot().querySelector('.stage canvas');
	const ctx = canvas.getContext('2d');
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	const entity = previewEntity();

	_savedColor.set(entity.effectColor);
	entity.effectColor.set(_cleanColor);
	entity.direction = (_direction - Camera.direction + 8) % 8;
	entity.headDir = 0;
	entity.action = entity.ACTION.IDLE;
	entity.animation = _animation;

	// the character drawn at (x + 100, height - 35), the stage's (100, 150); the 2D renderer draws 17.5px above
	SpriteRenderer.bind2DContext(ctx, 100, 150 + 18);
	entity.renderEntity(ctx);
	entity.effectColor.set(_savedColor);
}

DressRoom.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

DressRoom.onRemove = function onRemove() {
	_opening++;
	Renderer.stop(renderPreview);
	_entity = null;
	_look = null;
	const combo = this.getRoot()?.querySelector('.combo');
	combo?.classList.remove('expanded');
};

export default UIManager.addComponent(DressRoom);
