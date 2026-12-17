/**
 * UI/Components/EquipmentProperties/EquipmentProperties.js
 *
 * The bonuses of everything the character wears, by kind (the client's
 * CUIEquipmentPropertiesWnd, WID_EQUIPMENTPROPERTIESWND). The equipment
 * window's ability button and its hotkey open it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import EquipmentPropertiesManager from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';
import htmlText from './EquipmentProperties.html?raw';
import cssText from './EquipmentProperties.css?raw';
import { parseLine, snapHeight, MIN_HEIGHT } from './PropertyLine.js';

const MSI_EQUIPMENT_PROPERTIES_TAB0 = 4263;

/**
 * OnCreate's tab labels, written into the client in Korean (an English
 * client draws them as mojibake); the message table's names are tooltips
 */
const TAB_LABELS = ['전체', '스탯', '어빌', '전투', '속성', '종족', '스킬', '특수'];

const ROW_HEIGHT = 18;
// the list is 270px tall in a 308px window
const LIST_MARGIN = MIN_HEIGHT - 270;

/** CUITabButton colours: the outline and the selected fill */
const TAB_BORDER = '#cecece';
const TAB_SELECTED = '#cedeff';
const TAB_NORMAL = '#ffffff';

/**
 * CUITabButton::OnDraw, orientation 1: a box with its left corners cut by one
 * pixel, open on the right when selected and one pixel wider to the left.
 * Drawn pixel by pixel, as CSS rounds the corners with antialiasing.
 *
 * @param {HTMLCanvasElement} canvas - 18x34
 * @param {boolean} selected
 */
function drawTabFace(canvas, selected) {
	const ctx = canvas.getContext('2d');
	const width = canvas.width;
	const height = canvas.height;
	const left = selected ? 0 : 1;
	const right = width - 1;
	ctx.clearRect(0, 0, width, height);

	ctx.fillStyle = selected ? TAB_SELECTED : TAB_NORMAL;
	ctx.fillRect(left + 2, 1, right - left - 1, height - 2);
	ctx.fillRect(left + 1, 2, 1, height - 4);

	ctx.fillStyle = TAB_BORDER;
	ctx.fillRect(left + 2, 0, right - left - 1, 1); // top
	ctx.fillRect(left + 2, height - 1, right - left - 1, 1); // bottom
	ctx.fillRect(left + 1, 1, 1, 1);
	ctx.fillRect(left + 1, height - 2, 1, 1);
	ctx.fillRect(left, 2, 1, height - 4); // left
	if (!selected) {
		ctx.fillRect(right, 0, 1, height); // right
	}
}

const EquipmentProperties = new GUIComponent('EquipmentProperties', cssText);

// what the item scripts' getters read
EquipmentPropertiesManager.lookups = {
	skillLevel(id) {
		const skill = SkillList.getSkillById ? SkillList.getSkillById(id) : null;
		return skill ? skill.level | 0 : 0;
	},
	skillName: id => DB.getSkillName(id),
	mapName: () => MapRenderer.currentMap,
	charpage: () => DB.userCharpage
};

EquipmentProperties.render = () => htmlText;

/** CUIEquipmentPropertiesWnd::currentTab */
let _tab = 0;
let _height = MIN_HEIGHT;
let _placed = false;

EquipmentProperties.init = function init() {
	const root = this.getRoot();

	const tabs = root.querySelector('.tabs');
	TAB_LABELS.forEach((label, id) => {
		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'tab';
		button.style.top = `${id * 33}px`;
		button.title = DB.getMessage(MSI_EQUIPMENT_PROPERTIES_TAB0 + id, '');
		button.innerHTML = '<canvas class="face" width="18" height="34"></canvas><div class="text"></div>';
		const text = button.querySelector('.text');
		for (const character of label) {
			const span = document.createElement('span');
			span.textContent = character;
			text.appendChild(span);
		}
		button.addEventListener('click', () => this.setTab(id));
		tabs.appendChild(button);
	});

	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());
	this.bindResizer(root.querySelector('.resizer'));
	this.draggable(root.querySelector('.titlebar'));
};

EquipmentProperties.onAppend = function onAppend() {
	if (!_placed) {
		// OnCreate: the top left corner
		_placed = true;
		this._host.style.left = '0px';
		this._host.style.top = '0px';
	}
	EquipmentPropertiesManager.setWindow(this);
	this.resize(_height);
	this.setTab(_tab, true);
};

EquipmentProperties.onRemove = function onRemove() {
	EquipmentPropertiesManager.setWindow(null);
};

/** The equipment window that opens it: EquipmentV4 */
export const MIN_PACKETVER = 20220831;

/**
 * HK_EQUIPMENT_PROPERTIES_ONOFF, for the clients with the latest equipment
 * window and the property files
 *
 * @param {object} key
 */
EquipmentProperties.onShortCut = function onShortCut(key) {
	if (key.cmd === 'TOGGLE' && PACKETVER.value >= MIN_PACKETVER && EquipmentPropertiesManager.isAvailable()) {
		this.toggle();
	}
};

/**
 * Open it, or close it when it is open (HK_EQUIPMENT_PROPERTIES_ONOFF,
 * ID_EQUIPMENT_PROPERTIES)
 */
EquipmentProperties.toggle = function toggle() {
	if (this.__active) {
		this.remove();
	} else {
		this.append();
	}
};

/**
 * SetTab: the tab's lines from the manager
 *
 * @param {number} tab
 * @param {boolean} [force] - redraw although the tab is the same
 */
EquipmentProperties.setTab = function setTab(tab, force) {
	if (tab === _tab && !force) {
		return;
	}
	_tab = tab;
	const root = this.getRoot();
	root.querySelectorAll('.tab').forEach((button, id) => {
		button.classList.toggle('selected', id === tab);
		drawTabFace(button.querySelector('.face'), id === tab);
	});
	this.refresh();
};

/**
 * UM_REFRESH: the equipment changed, so the lines are read again
 */
EquipmentProperties.refresh = function refresh() {
	if (!this.__active) {
		return;
	}
	if (!EquipmentPropertiesManager.isAvailable()) {
		// this client has no equipment property files
		this.remove();
		return;
	}
	const lines = EquipmentPropertiesManager.getDescriptions(_tab);
	const rows = this.getRoot().querySelector('.rows');
	rows.textContent = '';
	lines.forEach((text, index) => {
		const line = parseLine(text);
		const row = document.createElement('div');
		row.className = index & 1 ? 'row odd' : 'row';
		const label = document.createElement('div');
		label.className = line.special ? 'label special' : 'label';
		label.textContent = line.label;
		const value = document.createElement('div');
		value.className = 'value';
		value.textContent = line.value;
		row.append(label, value);
		rows.appendChild(row);
	});
};

/**
 * Grow: the window, the list and the resizer move with the height
 *
 * @param {number} height
 */
EquipmentProperties.resize = function resize(height) {
	_height = snapHeight(height);
	const root = this.getRoot();
	root.querySelector('#EquipmentProperties').style.height = `${_height}px`;
	root.querySelector('.list').style.height = `${_height - LIST_MARGIN}px`;
	root.querySelector('.itemwin').style.height = `${_height - LIST_MARGIN + 1}px`;
};

/**
 * UIResizer: up and down only, in steps of a row
 *
 * @param {HTMLElement} handle
 */
EquipmentProperties.bindResizer = function bindResizer(handle) {
	handle.addEventListener('mousedown', event => {
		event.stopPropagation();
		event.preventDefault();
		const startY = event.clientY;
		const start = _height;
		const onMove = moveEvent => this.resize(start + moveEvent.clientY - startY);
		const onUp = () => {
			window.removeEventListener('mousemove', onMove, true);
			window.removeEventListener('mouseup', onUp, true);
		};
		window.addEventListener('mousemove', onMove, true);
		window.addEventListener('mouseup', onUp, true);
	});
};

export { ROW_HEIGHT };
export default UIManager.addComponent(EquipmentProperties);
