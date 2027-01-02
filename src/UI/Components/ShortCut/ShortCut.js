/**
 * UI/Components/ShortCut/ShortCut.js
 *
 * ShortCut windows component
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import SkillId from 'DB/Skills/SkillConst.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import PerfProbe from 'Core/PerfProbe.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import SkillListMH from 'UI/Components/SkillListMH/SkillListMH.js';
import SkillDescription from 'UI/Components/SkillDescription/SkillDescription.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import Guild from 'UI/Components/Guild/Guild.js';
import ShortCutControls from 'Preferences/ShortCutControls.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Configs from 'Core/Configs.js';
import PACKETVER from 'Network/PacketVerManager.js';
import SkillWindow from 'UI/Components/SkillList/SkillList.js';
import htmlText from './ShortCut.html?raw';
import cssText from './ShortCut.css?raw';

/**
 * Create Component
 */
const ShortCut = new GUIComponent('ShortCut', cssText);
ShortCut.hasScrollbars = false;
ShortCut.render = () => htmlText;

/**
 * @var {Array} ShortCut list
 */
const _list = [];

/**
 * @var {number} max number of rows (0 until setList runs)
 */
let _rowCount = 0;

function getDefaultRowCount() {
	return PACKETVER.value >= 20090603 ? 4 : 3;
}

function getRowCount() {
	return _rowCount > 0 ? _rowCount : getDefaultRowCount();
}

/**
 * @var {object} server load hotkeys
 */
let _lastServerHotkeys = null;

/**
 * @var {Array} hotkeys of each bar (the official "Switch Hotkey Bar" has two)
 */
const _tabLists = [null, null];

/**
 * @var {boolean} whether the current server session sent SHORTCUT_KEY_LIST_V4
 */
let _serverHasTabs = false;

/**
 * @var {Array} row shift of each bar (CZ_SHORTCUTKEYBAR_ROTATE): the first row
 * shown is that row of the bar's list
 */
const _rotations = [0, 0];

/**
 * @var {Map<number, number>} when each skill's cooldown ends (Renderer.tick),
 * kept for skills on a bar not shown
 */
const _cooldownEnds = new Map();

/**
 * @var {number} when the cooldown on every skill ends (Renderer.tick)
 */
let _globalCooldownEnd = 0;

/**
 * Cooldown animation slots and single shared rAF handle
 */
const _cooldownSlots = new Map();
let _cooldownRaf = 0;

/**
 * @var {Preference} structure to save informations about shortcut
 */
const _preferences = Preferences.get(
	'ShortCut',
	{
		x: 480,
		y: 0,
		size: 1,
		tab: 0,
		magnet_top: true,
		magnet_bottom: false,
		magnet_left: false,
		magnet_right: false
	},
	1.0
);

/**
 * Initialize UI
 */
ShortCut.init = function init() {
	const root = ShortCut.getRoot();

	const resizeBtn = root.querySelector('.resize');
	if (resizeBtn) {
		resizeBtn.addEventListener('mousedown', onResize);
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
		});
		closeBtn.addEventListener('click', onClose);
	}

	const container = root.querySelector('#ShortCut');

	root.querySelectorAll('.container').forEach(el => {
		el.style.setProperty('--col', String(parseInt(el.dataset.index, 10) % 9));
	});

	// 2025 window: + and - buttons instead of the close button and resize grip
	for (const [selector, action] of [
		['.btn-plus', onAddRow],
		['.btn-minus', onRemoveRow]
	]) {
		const button = root.querySelector(selector);
		if (button) {
			button.addEventListener('mousedown', e => {
				e.stopImmediatePropagation();
				e.preventDefault();
			});
			button.addEventListener('click', action);
		}
	}

	// 2025 "Switch Hotkey Bar" button (msgstringtable 3596), 1 / 2 art
	const barButton = root.querySelector('.btn-bar');
	if (barButton) {
		barButton.addEventListener('mouseenter', onContainerMouseEnter);
		barButton.addEventListener('mouseleave', onContainerMouseLeave);
		barButton.addEventListener('mousedown', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
		});
		barButton.addEventListener('click', () => ShortCut.setTab(_preferences.tab ? 0 : 1));
	}

	// The 2025 window, drawn with its own art, when the client data has it
	Client.loadFile(`${DB.INTERFACE_PATH}shortcut/shortcut_frame.bmp`, url => {
		container.classList.add('v2025');
		ShortCut._host.style.width = '290px';
		root.querySelectorAll('.row').forEach(row => {
			row.style.backgroundImage = `url(${url})`;
		});
		setRows(_preferences.size);
	});

	// Dropping to the shortcut
	container.addEventListener('drop', e => {
		const target = e.target.closest('.container');
		if (target) {
			onDrop(e, target);
		} else {
			onDropOffSlot(e);
		}
	});
	container.addEventListener('dragover', e => {
		if (e.target.closest('.container') || isHotbarSkillDrag(window._OBJ_DRAG_)) {
			e.stopImmediatePropagation();
			e.preventDefault();
		}
	});

	// Icons — delegated events
	container.addEventListener('dragstart', e => {
		const icon = e.target.closest('.icon');
		if (icon) {
			onDragStart(e, icon);
		}
	});
	container.addEventListener('dragend', e => {
		const icon = e.target.closest('.icon');
		if (icon) {
			onDragEnd(icon);
		}
	});
	container.addEventListener('dblclick', e => {
		const icon = e.target.closest('.icon');
		if (icon) {
			onUseShortCut(icon);
		}
	});
	container.addEventListener('contextmenu', e => {
		const icon = e.target.closest('.icon');
		if (icon) {
			onElementInfo(e, icon);
		}
	});
	container.addEventListener('mousedown', e => {
		if (e.target.closest('.icon')) {
			e.stopImmediatePropagation();
		}
	});

	this.draggable();

	// Tooltip events
	root.querySelectorAll('.container').forEach(el => {
		el.addEventListener('mouseenter', onContainerMouseEnter);
		el.addEventListener('mouseleave', onContainerMouseLeave);
	});

	// Add to item owner name update queue
	DB.UpdateOwnerName.ShortCut = onUpdateOwnerName;

	Inventory.onUpdateItem = onUpdateItem;
};

/**
 * Append to body
 */
ShortCut.onAppend = function onAppend() {
	const root = ShortCut.getRoot();
	root.querySelector('#ShortCut').classList.toggle('tabs', hasTabs());
	const barButton = root.querySelector('.btn-bar');
	barButton?.classList.toggle('active', getTab() === 1);
	barButton?.setAttribute('data-tooltip', DB.getMessage(3596, 'Switch Hotkey Bar'));

	// Set height first so position clamping uses correct dimensions
	this._host.style.height = `${rowsHeight(_preferences.size)}px`;
	ShortCut.onSizeChange(_preferences.size);
	const rect = this._host.getBoundingClientRect();
	this._host.style.top = `${Math.min(Math.max(0, _preferences.y), Renderer.height - rect.height)}px`;
	this._host.style.left = `${Math.min(Math.max(0, _preferences.x), Renderer.width - rect.width)}px`;
	this.magnet.TOP = _preferences.magnet_top;
	this.magnet.BOTTOM = _preferences.magnet_bottom;
	this.magnet.LEFT = _preferences.magnet_left;
	this.magnet.RIGHT = _preferences.magnet_right;

	SkillWindow.onUpdateSkill = onUpdateSkill;

	// Initialize tooltips for empty slots
	updateEmptySlotTooltips();
};

/**
 * When removed, clean up
 */
ShortCut.onRemove = function onRemove() {
	// Hide tooltip
	const root = ShortCut.getRoot();
	const tooltip = root.querySelector('.shortcut-tooltip');
	if (tooltip) {
		tooltip.classList.remove('show');
	}

	// Cancels all active animation loops defensively to prevent leaks in unattached elements
	if (_cooldownRaf) {
		cancelAnimationFrame(_cooldownRaf);
		_cooldownRaf = 0;
	}
	_cooldownSlots.clear();

	// Save preferences
	_preferences.y = parseInt(this._host.style.top, 10);
	_preferences.x = parseInt(this._host.style.left, 10);
	_preferences.magnet_top = this.magnet.TOP;
	_preferences.magnet_bottom = this.magnet.BOTTOM;
	_preferences.magnet_left = this.magnet.LEFT;
	_preferences.magnet_right = this.magnet.RIGHT;
	_preferences.save();
};

/**
 * Request to clean the list
 * Used only from MapEngine when exiting the game
 */
ShortCut.clean = function clean() {
	// Cancels all active animation loops immediately to prevent post-logout TypeError
	if (_cooldownRaf) {
		cancelAnimationFrame(_cooldownRaf);
		_cooldownRaf = 0;
	}
	_cooldownSlots.clear();

	_list.length = 0;
	_rowCount = 0;
	_tabLists[0] = _tabLists[1] = null;
	_rotations[0] = _rotations[1] = 0;
	_serverHasTabs = false;
	_cooldownEnds.clear();
	_globalCooldownEnd = 0;
	const root = ShortCut.getRoot();
	root.querySelector('#ShortCut')?.classList.remove('tabs');
	root.querySelector('.btn-bar')?.classList.remove('active');
	root.querySelectorAll('.container').forEach(el => {
		el.innerHTML = '';
	});
};

/**
 * Process shortcut
 *
 * @param {object} key
 */
ShortCut.onShortCut = function onShortCut(key) {
	switch (key.cmd.replace(/\d+$/, '')) {
		case 'EXECUTE':
			clickElement(parseInt(key.cmd.match(/\d+$/).toString(), 10));
			break;

		case 'EXTEND':
			setRows((_preferences.size + 1) % (getRowCount() + 1));
			break;

		case 'ROTATE':
			ShortCut.rotate();
			break;
	}
};

/**
 * Resolve which skill window owns a skill id
 *
 * @param {number} skill id
 * @return {object} component exposing useSkillID / getSkillById
 */
function getSkillOwner(id) {
	if (id >= SkillId.GD_APPROVAL && id <= SkillId.GD_LAST) {
		return Guild;
	}
	if (id >= SkillId.HOMUN_BEGIN && id <= SkillId.HOMUN_LAST) {
		return SkillListMH.homunculus;
	}
	if (id >= SkillId.MERCENARY_BEGIN && id <= SkillId.MERCENARY_LAST) {
		return SkillListMH.mercenary;
	}
	return SkillWindow;
}

ShortCut.useSkill = function useSkill(id, level) {
	getSkillOwner(id).useSkillID(id, level);
};

ShortCut.getSkillById = function getSkillById(id) {
	return getSkillOwner(id).getSkillById(id);
};

/**
 * Bind UI with list of shortcut
 *
 * @param {Array} shortcut list
 */
ShortCut.setList = function setList(list, tab = 0, rotate = 0, tabbed = false) {
	if (tabbed) {
		_serverHasTabs = true;
		const root = ShortCut.getRoot();
		root.querySelector('#ShortCut')?.classList.toggle('tabs', true);
		root.querySelector('.btn-bar')?.classList.toggle('active', getTab() === 1);
	}
	_tabLists[tab] = list.map(copySlot);
	_rotations[tab] = (((rotate | 0) % 4) + 4) % 4;
	if (tab === getTab()) {
		drawList(rotateList(_tabLists[tab], _rotations[tab]));
	} else if (needsGuildSkills(list)) {
		ShortCut.onRequestGuildSkills();
	}
};

/**
 * Whether any slot in a shortcut list holds an unloaded guild skill
 *
 * @param {Array} list
 * @return {boolean}
 */
function needsGuildSkills(list) {
	return list.some(slot => slot?.isSkill && getSkillOwner(slot.ID) === Guild && !ShortCut.getSkillById(slot.ID));
}

/**
 * Slot of the bar's list shown at a slot of the window. The official client
 * (fcn.00d83c80) adds the row shift times 9 to the first 36 slots, wrapping.
 *
 * @param {number} index shown
 * @param {number} rotate row shift
 * @param {number} length of the list
 * @return {number} index in the list
 */
function storedIndex(index, rotate, length) {
	return length >= 36 && index < 36 ? (index + rotate * 9) % 36 : index;
}

/**
 * @param {number} index shown
 * @return {number} the server's index for that slot of the bar shown
 */
ShortCut.toServerIndex = function toServerIndex(index) {
	return storedIndex(index, _rotations[getTab()], _list.length);
};

/**
 * @param {Array} list a bar's list
 * @param {number} rotate row shift
 * @return {Array} the list in the order the window shows it
 */
function rotateList(list, rotate) {
	return list.map((_slot, i) => list[storedIndex(i, rotate, list.length)]);
}

/**
 * @param {Array} shown slots in the order the window shows them
 * @param {number} rotate row shift
 * @return {Array} the bar's list
 */
function unrotateList(shown, rotate) {
	const list = new Array(shown.length);
	shown.forEach((slot, i) => {
		list[storedIndex(i, rotate, shown.length)] = slot;
	});
	return list;
}

/**
 * Keep what the window shows as the shown bar's list
 */
function saveShown() {
	_tabLists[getTab()] = unrotateList(Array.from(_list, copySlot), _rotations[getTab()]);
}

/**
 * Draw a bar again from its list, keeping running cooldowns
 *
 * @param {number} tab
 */
function redraw(tab) {
	cancelCooldowns();
	ShortCut.getRoot()
		.querySelectorAll('.container')
		.forEach(el => el.removeAttribute('data-tooltip'));
	drawList(rotateList(_tabLists[tab] || emptyList(_list.length || 38), _rotations[tab]));
	ShortCut.updateAllTooltips();
	restoreCooldowns();
}

/**
 * Shift the rows of the bar shown by one: the second row comes first. The
 * official client does it on Ctrl+F12 (hotkey_v2.lub MSI_HK_SHORTCUTWND_ROTATE)
 * and keeps the shift on the server.
 */
ShortCut.rotate = function rotate() {
	// Before 20140129 the server has no row shift to keep (CZ_SHORTCUTKEYBAR_ROTATE1)
	if (_list.length < 36 || PACKETVER.value < 20140129) {
		return;
	}
	const tab = getTab();
	saveShown();
	_rotations[tab] = (_rotations[tab] + 1) % 4;
	redraw(tab);
	ShortCut.onRotate(tab, _rotations[tab]);
};

/**
 * Hook: tell the server a bar's row shift (set by MapEngine/Skill)
 *
 * @param {number} tab
 * @param {number} rotate
 */
ShortCut.onRotate = function onRotate(/* tab, rotate */) {};

/**
 * @return {boolean} whether the current server session keeps a second hotkey bar (0x0b20 / 0x0b21 / 0x0b22)
 */
function hasTabs() {
	return _serverHasTabs;
}

ShortCut.hasTabs = hasTabs;

/**
 * @return {number} the bar shown: 0, or 1 for the second one
 */
function getTab() {
	return hasTabs() && _preferences.tab ? 1 : 0;
}

ShortCut.getTab = getTab;

/**
 * Show the other hotkey bar. The official client (UIShortCutWnd SendMsg 6,
 * id 0x225) keeps the choice as a client option and redraws every slot from
 * that bar's list.
 *
 * @param {number} tab 0 or 1
 */
ShortCut.setTab = function setTab(tab) {
	if (!hasTabs() || tab === getTab()) {
		return;
	}

	saveShown();
	_preferences.tab = tab;
	_preferences.save();
	ShortCut.getRoot()
		.querySelector('.btn-bar')
		?.classList.toggle('active', tab === 1);

	redraw(tab);
};

/**
 * @param {object} slot
 * @return {{isSkill: number|boolean, ID: number, count: number}}
 */
function copySlot(slot) {
	return { isSkill: slot?.isSkill || 0, ID: slot?.ID || 0, count: slot?.count || 0 };
}

/**
 * @param {number} length
 * @return {Array} empty slots
 */
function emptyList(length) {
	return Array.from({ length }, () => ({ isSkill: 0, ID: 0, count: 0 }));
}

/**
 * Stop every cooldown drawn on the bar
 */
function cancelCooldowns() {
	if (_cooldownRaf) {
		cancelAnimationFrame(_cooldownRaf);
		_cooldownRaf = 0;
	}
	_cooldownSlots.clear();
	ShortCut.getRoot()
		.querySelectorAll('.cooldown-overlay')
		.forEach(el => el.remove());
}

/**
 * Draw the running cooldowns on the skills the bar now shows, from what the
 * server said whichever bar was shown then
 */
function restoreCooldowns() {
	_list.forEach((slot, index) => {
		if (!slot?.isSkill) {
			return;
		}
		const end = Math.max(_cooldownEnds.get(slot.ID) || 0, _globalCooldownEnd);
		if (end > Renderer.tick) {
			setDelayOnIndex(index, end - Renderer.tick);
		}
	});
}

/**
 * Draw a list of hotkeys in the slots
 *
 * @param {Array} list
 */
function drawList(list) {
	let skill;
	let needGuildSkills = false;
	const root = ShortCut.getRoot();

	root.querySelectorAll('.container').forEach(el => {
		el.innerHTML = '';
	});
	_list.length = 0;
	_list.length = list.length;
	const rows = Math.floor(list.length / 9);
	_rowCount = rows > 0 ? Math.min(4, rows) : getDefaultRowCount();
	updateRowButtons(_preferences.size);

	for (let i = 0, count = list.length; i < count; ++i) {
		if (list[i].isSkill) {
			skill = ShortCut.getSkillById(list[i].ID);

			if (!skill && getSkillOwner(list[i].ID) === Guild) {
				needGuildSkills = true;
			}

			if (skill && skill.level) {
				ShortCut.addElement(i, true, list[i].ID, list[i].count || skill.level);
			} else {
				if (!_list[i]) {
					_list[i] = {};
				}

				_list[i].isSkill = true;
				_list[i].ID = list[i].ID;
				_list[i].count = list[i].count;
			}
		} else {
			ShortCut.addElement(i, list[i].isSkill, list[i].ID, list[i].count);
		}
	}

	if (needGuildSkills) {
		ShortCut.onRequestGuildSkills();
	}
}

/**
 * Hook: ask the server for the guild skill list (set by MapEngine/Guild)
 */
ShortCut.onRequestGuildSkills = function onRequestGuildSkills() {};

/**
 * Update tooltip for empty slots with hotkey only
 */
function updateEmptySlotTooltips() {
	const root = ShortCut.getRoot();
	const containers = root.querySelectorAll('.container');

	for (let i = 0; i < containers.length; ++i) {
		// Only update empty slots
		if (!_list[i] || (!_list[i].isSkill && !_list[i].ID)) {
			const hotkey = getHotKeyString(i);
			if (hotkey) {
				containers[i].setAttribute('data-tooltip', hotkey);
			}
		}
	}
}

/**
 * Update all tooltips (for both empty and filled slots)
 * Called when hotkey settings change
 */
ShortCut.updateAllTooltips = function updateAllTooltips() {
	const root = ShortCut.getRoot();

	for (let i = 0, size = _list.length; i < size; ++i) {
		const container = root.querySelector(`.container[data-index="${i}"]`);
		if (!container) {
			continue;
		}

		const hotkey = getHotKeyString(i);

		// Update empty slots
		if (!_list[i] || (!_list[i].isSkill && !_list[i].ID)) {
			if (hotkey) {
				container.setAttribute('data-tooltip', hotkey);
			}
		}
		// Update filled slots
		else if (_list[i] && (_list[i].isSkill || _list[i].ID)) {
			let name = '';
			if (_list[i].isSkill && SkillInfo[_list[i].ID]) {
				name = SkillInfo[_list[i].ID].SkillName;
			} else if (_list[i].ID) {
				const item = Inventory.getItemById(_list[i].ID);
				if (item) {
					name = itemTooltipName(item, isEquipment(item) ? 1 : item.count);
				}
			}

			if (name) {
				const tooltipText = hotkey ? `[ ${hotkey} ] ${name}` : name;
				container.setAttribute('data-tooltip', tooltipText);
			}
		}
	}
};

/**
 * An emptied slot's tooltip: its hotkey alone, or none
 *
 * @param {HTMLElement} container slot
 * @param {number} index of the slot
 */
function resetSlotTooltip(container, index) {
	const hotkey = getHotKeyString(index);
	if (hotkey) {
		container.setAttribute('data-tooltip', hotkey);
	} else {
		container.removeAttribute('data-tooltip');
	}
}

/**
 * Get hotkey string for shortcut index
 *
 * @param {number} index of the shortcut slot
 * @return {string} hotkey string or empty string
 */
function getHotKeyString(index) {
	const shortcutKeys = [
		'F1_1',
		'F1_2',
		'F1_3',
		'F1_4',
		'F1_5',
		'F1_6',
		'F1_7',
		'F1_8',
		'F1_9',
		'F2_1',
		'F2_2',
		'F2_3',
		'F2_4',
		'F2_5',
		'F2_6',
		'F2_7',
		'F2_8',
		'F2_9',
		'F3_1',
		'F3_2',
		'F3_3',
		'F3_4',
		'F3_5',
		'F3_6',
		'F3_7',
		'F3_8',
		'F3_9',
		'F4_1',
		'F4_2',
		'F4_3',
		'F4_4',
		'F4_5',
		'F4_6',
		'F4_7',
		'F4_8',
		'F4_9'
	];

	if (index < 0 || index >= shortcutKeys.length) {
		return '';
	}

	const scKey = shortcutKeys[index];
	const shortcut = ShortCutControls.ShortCuts[scKey];

	if (!shortcut) {
		return '';
	}

	const key = shortcut.cust ? shortcut.cust.key : shortcut.init.key;
	const alt = shortcut.cust ? shortcut.cust.alt : shortcut.init.alt;
	const ctrl = shortcut.cust ? shortcut.cust.ctrl : shortcut.init.ctrl;
	const shift = shortcut.cust ? shortcut.cust.shift : shortcut.init.shift;

	if (!key) {
		return '';
	}

	let hotkeyStr = '';
	if (alt) {
		hotkeyStr += 'ALT + ';
	}
	if (ctrl) {
		hotkeyStr += 'CTRL + ';
	}
	if (shift) {
		hotkeyStr += 'SHIFT + ';
	}
	hotkeyStr += KEYS.toReadableKey(key);

	return hotkeyStr;
}

/**
 * Show fixed tooltip on container hover
 */
function onContainerMouseEnter(event) {
	const container = event.currentTarget;
	const tooltipText = container.getAttribute('data-tooltip');

	if (tooltipText) {
		const root = ShortCut.getRoot();
		const tooltip = root.querySelector('.shortcut-tooltip');
		const host = ShortCut._host;
		const hostRect = host.getBoundingClientRect();

		tooltip.textContent = tooltipText;
		tooltip.classList.add('show');

		// Calculate tooltip dimensions
		const tooltipRect = tooltip.getBoundingClientRect();

		// Check if there's enough space below
		const windowHeight = window.innerHeight;
		const spaceBelow = windowHeight - (hostRect.top + hostRect.height);
		const showAbove = spaceBelow < tooltipRect.height + 10;

		// Position tooltip centered horizontally
		const left = hostRect.left + hostRect.width / 2 - tooltipRect.width / 2;
		let top;

		if (showAbove) {
			top = hostRect.top - tooltipRect.height - 2;
		} else {
			top = hostRect.top + hostRect.height + 2;
		}

		tooltip.style.left = `${left}px`;
		tooltip.style.top = `${top}px`;
	}
}

/**
 * Hide fixed tooltip on container leave
 */
function onContainerMouseLeave() {
	const root = ShortCut.getRoot();
	const tooltip = root.querySelector('.shortcut-tooltip');
	if (tooltip) {
		tooltip.classList.remove('show');
	}
}

ShortCut.setElement = function setElement(isSkill, ID, count) {
	for (let i = 0, size = _list.length; i < size; ++i) {
		if (_list[i] && _list[i].isSkill == isSkill && _list[i].ID === ID) {
			if (isSkill && _list[i].count && _list[i].count <= count) {
				ShortCut.addElement(i, isSkill, ID, _list[i].count);
			} else {
				ShortCut.addElement(i, isSkill, ID, count);
			}
		}
	}
	ShortCut.onUpdateElement(isSkill, ID, count);
};

/**
 * The bar's number of rows, 0 when it is closed
 *
 * @return {number}
 */
ShortCut.getSize = function getSize() {
	return _preferences.size;
};

/**
 * Hook: a skill or an item the bars may show changed (set by QuickSlot)
 *
 * @param {boolean} isSkill
 * @param {number} ID
 * @param {number} count
 */
ShortCut.onUpdateElement = function onUpdateElement(/*isSkill, ID, count*/) {};

/**
 * Hook: a cooldown started, for one skill or (ID null) for every skill
 * (set by QuickSlot)
 *
 * @param {?number} ID
 * @param {number} delay - in ms
 */
ShortCut.onDelay = function onDelay(/*ID, delay*/) {};

/**
 * Hook: the bar's number of rows changed, 0 when it is closed (set by
 * QuickSlot, which shows with it)
 *
 * @param {number} size
 */
ShortCut.onSizeChange = function onSizeChange(/*size*/) {};

/**
 * Resizing hotkey window
 */
function onResize(event) {
	const host = ShortCut._host;
	const top = host.offsetTop;
	let lastHeight = 0;

	function resizing() {
		let h = Math.floor((Mouse.screen.y - top) / rowHeight() + 1);

		// Maximum and minimum window size
		h = Math.min(Math.max(h, 1), getRowCount());

		if (h === lastHeight) {
			return;
		}

		setRows(h);
		lastHeight = h;
	}

	// Start resizing
	const _Interval = setInterval(resizing, 30);

	// Stop resizing on left click
	const mouseUpHandler = _event => {
		if (_event.which === 1) {
			clearInterval(_Interval);
			window.removeEventListener('mouseup', mouseUpHandler);
		}
	};
	window.addEventListener('mouseup', mouseUpHandler);

	event.stopImmediatePropagation();
	event.preventDefault();
}

/**
 * @param {object} item inventory item
 * @return {boolean} whether the hotbar shows it with a count of 1
 */
function isEquipment(item) {
	return item.type === ItemType.WEAPON || item.type === ItemType.ARMOR || item.type === ItemType.SHADOWGEAR;
}

/**
 * Item part of a slot's tooltip. The official client (UIShortCutWnd mouse
 * move handler, msgstringtable 184 "%s %s: %d") puts the count after the name.
 *
 * @param {object} item inventory item
 * @param {number} count
 * @return {string}
 */
function itemTooltipName(item, count) {
	return `${DB.getItemName(item)}: ${count}`;
}

/**
 * Add an element to shortcut
 *
 * @param {number} index of the element
 * @param {boolean} is a skill ?
 * @param {number} ID
 * @param {number} count or level
 */
ShortCut.addElement = function addElement(index, isSkill, ID, count) {
	let file, name;
	const root = ShortCut.getRoot();
	const ui = root.querySelector(`.container[data-index="${index}"]`);
	if (!ui) return;
	ui.innerHTML = '';

	// Until something is drawn here, the slot shows its hotkey alone
	resetSlotTooltip(ui, index);

	if (!_list[index]) {
		_list[index] = {};
	}

	_list[index].isSkill = isSkill;
	_list[index].ID = ID;

	if (isSkill) {
		// Do not display if no level or unknown skill.
		if (!count || !SkillInfo[ID]) {
			return;
		} else {
			_list[index].count = count;
			file = SkillInfo[ID].Name;
			name = SkillInfo[ID].SkillName;
		}
	} else {
		_list[index].count = count;
		const item = Inventory.getItemById(ID);

		// Do not display items not in inventory
		if (!item) {
			return;
		}

		const it = DB.getItemInfo(ID);
		file = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;

		// If equipment, do not display count
		if (isEquipment(item)) {
			count = 1;
		}
		// Get item count
		else {
			count = item.count;
		}

		// Do not display item if there is none in the inventory
		if (!count) {
			return;
		}

		name = itemTooltipName(item, count);
	}

	// Get hotkey for this slot
	const hotkey = getHotKeyString(index);
	const tooltipText = hotkey ? `[ ${hotkey} ] ${name}` : name;

	Client.loadFile(`${DB.INTERFACE_PATH}item/${file}.bmp`, url => {
		ui.innerHTML = '<div draggable="true" class="icon"><div class="img"></div><div class="amount"></div></div>';

		ui.querySelector('.img').style.backgroundImage = `url(${url})`;
		ui.querySelector('.amount').textContent = count;
		ui.setAttribute('data-tooltip', tooltipText);
	});
};

function stepCooldowns() {
	_cooldownRaf = 0;
	const perfOn = PerfProbe.enabled;
	const cdT0 = perfOn ? performance.now() : 0;
	const now = Renderer.tick;

	for (const [index, slot] of _cooldownSlots) {
		if (!_list || !_list[index]) {
			slot.overlay.remove();
			_cooldownSlots.delete(index);
			continue;
		}

		const remaining = _list[index].Delay - now;
		if (remaining <= 0 || !_list[index].Delay) {
			slot.overlay.remove();
			_list[index].Delay = 0;
			_cooldownSlots.delete(index);
			continue;
		}

		const percentage = remaining / slot.delay;
		const degrees = (1 - percentage) * 360;
		const step = Math.round(degrees * 0.5) * 2;
		if (step !== slot.lastStep) {
			slot.lastStep = step;
			slot.overlay.style.background = `conic-gradient(transparent 0deg, transparent ${step}deg, rgba(0,0,0,0.75) ${step}deg)`;
		}
	}

	if (_cooldownSlots.size > 0) {
		_cooldownRaf = requestAnimationFrame(stepCooldowns);
	}
	if (perfOn) {
		PerfProbe.endPhase(PerfProbe.PHASE.UI_COOLDOWN_RAF, cdT0);
	}
}

/**
 * Displays the cooldown overlay on an icon
 *
 * @param {number} index of the icon
 * @param {number} delay in ms
 */
function setDelayOnIndex(index, delay) {
	// Safety validation to ensure the index exists in the list
	if (!_list[index]) {
		return;
	}

	// Clear existing cooldown overlay when server sends delay <= 0 (e.g. cooldown reset)
	if (!delay || delay <= 0) {
		_list[index].Delay = 0;
		_cooldownSlots.delete(index);
		const root = ShortCut.getRoot();
		const ui = root && root.querySelector(`.container[data-index="${index}"]`);
		const existing = ui && ui.querySelector('.cooldown-overlay');
		if (existing) {
			existing.remove();
		}
		return;
	}

	// do nothing, the new delay would end sooner.
	if (_list[index].Delay && _list[index].Delay >= Renderer.tick + delay) {
		return;
	}

	_list[index].Delay = Renderer.tick + delay;
	const root = ShortCut.getRoot();
	const ui = root.querySelector(`.container[data-index="${index}"]`);
	if (!ui) return;
	const existing = ui.querySelector('.cooldown-overlay');
	if (existing) {
		existing.remove();
	}

	const overlay = document.createElement('div');
	overlay.className = 'cooldown-overlay';
	const icon = ui.querySelector('.icon');
	if (icon) {
		icon.appendChild(overlay);
		const img = icon.querySelector('.img');
		if (img) {
			img.style.filter = 'none';
		}
	}

	_cooldownSlots.set(index, { overlay, delay, lastStep: -1 });
	if (!_cooldownRaf) {
		_cooldownRaf = requestAnimationFrame(stepCooldowns);
	}
}

/**
 * Displays the cooldown over every skill and updates Session global post-delay timer
 *
 * @param {number} delay in ms
 */
ShortCut.setGlobalSkillDelay = function setGlobalSkillDelay(delay) {
	_globalCooldownEnd = Math.max(_globalCooldownEnd, Renderer.tick + delay);
	Session.setGlobalSkillDelay(delay);
	_list.forEach((element, index) => {
		if (element.isSkill) {
			setDelayOnIndex(index, delay);
		}
	});
	ShortCut.onDelay(null, delay);
};

/**
 * Displays the cooldown over a single skill and updates Session skill timer
 *
 * @param {number} ID of the skill
 * @param {number} delay in ms
 */
ShortCut.setSkillDelay = function setSkillDelay(ID, delay) {
	_cooldownEnds.set(ID, Math.max(_cooldownEnds.get(ID) || 0, Renderer.tick + delay));
	Session.setSkillDelay(ID, delay);
	_list.forEach((element, index) => {
		if (element.isSkill && element.ID == ID) {
			setDelayOnIndex(index, delay);
		}
	});
	ShortCut.onDelay(ID, delay);
};

/**
 * Check whether a skill request is ready (100ms early-send tolerance, matches the client).
 *
 * @param {number} skillId
 * @param {number} [now]
 * @returns {boolean}
 */
ShortCut.isSkillRequestReady = function isSkillRequestReady(skillId, now) {
	return Session.isRequestReady(skillId, now);
};

/**
 * Empty a single shortcut slot and tell the server
 *
 * @param {number} index of the slot
 */
ShortCut.removeAt = function removeAt(index) {
	if (!_list[index]) {
		return;
	}
	const container = ShortCut.getRoot().querySelector(`.container[data-index="${index}"]`);
	if (container) {
		container.innerHTML = '';
		resetSlotTooltip(container, index);
	}
	_list[index].isSkill = 0;
	_list[index].ID = 0;
	_list[index].count = 0;

	ShortCut.onChange(index, 0, 0, 0);
};

/**
 * Whether an inventory item may go in a hotbar slot. The official client
 * (UIShortCutWnd drop handler) takes consumables, ammunition and gear that can
 * be worn, and refuses the rest without a message: etc items, cards, cash shop
 * boxes, gear with no equip slot such as pet eggs, and any other kind.
 *
 * @param {object} item inventory item
 * @return {boolean}
 */
ShortCut.canHoldItem = function canHoldItem(item) {
	switch (item.type) {
		case ItemType.HEALING:
		case ItemType.UNKNOWN:
		case ItemType.USABLE:
		case ItemType.DELAYCONSUME:
		case ItemType.AMMO:
			return true;

		case ItemType.ARMOR:
		case ItemType.WEAPON:
		case ItemType.PETARMOR:
		case ItemType.SHADOWGEAR:
			return !!item.location;
	}
	return false;
};

/**
 * Remove an element from shortcut
 *
 * @param {boolean} is a skill ?
 * @param {number} ID of the element to remove
 * @param {number} row id
 * @param {number} amount (optional)
 */
ShortCut.removeElement = function removeElement(isSkill, ID, row, amount) {
	// Do not need to modify empty slot
	if (!ID) {
		return;
	}

	for (let i = row * 9, count = Math.min(_list.length, row * 9 + 9); i < count; ++i) {
		if (_list[i] && _list[i].isSkill == isSkill && _list[i].ID === ID && (!isSkill || _list[i].count == amount)) {
			ShortCut.removeAt(i);
		}
	}
};

/**
 * Drop something in the shortcut
 * Does the client allow other source than shortcut, inventory
 * and skill window to save to shortcut ?
 */
function onDrop(event, target) {
	let data, element;
	const index = parseInt(target.getAttribute('data-index'), 10);
	const row = Math.floor(index / 9);

	event.stopImmediatePropagation();
	event.preventDefault();

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
		element = data.data;
	} catch (_e) {
		return;
	}

	// Do not process others things than item and skill
	if (data.type !== 'item' && data.type !== 'skill') {
		return;
	}

	switch (data.from) {
		case 'SkillList':
		case 'Guild':
		case 'SkillListMH':
			ShortCut.removeElement(
				true,
				element.SKID,
				row,
				element.selectedLevel ? element.selectedLevel : element.level
			);
			ShortCut.addElement(
				index,
				true,
				element.SKID,
				element.selectedLevel ? element.selectedLevel : element.level
			);
			ShortCut.onChange(index, true, element.SKID, element.selectedLevel ? element.selectedLevel : element.level);
			break;

		case 'Inventory':
			if (!ShortCut.canHoldItem(element)) {
				return;
			}
			ShortCut.removeElement(false, element.ITID, row);
			ShortCut.addElement(index, false, element.ITID, 0);
			ShortCut.onChange(index, false, element.ITID, 0);
			break;

		case 'ShortCut':
			ShortCut.removeElement(element.isSkill, element.ID, row, element.isSkill ? element.count : null);
			ShortCut.addElement(index, element.isSkill, element.ID, element.count);
			ShortCut.onChange(index, element.isSkill, element.ID, element.count);
			break;
	}
}

/**
 * Whether a drag payload is a skill picked up from a hotbar slot
 *
 * @param {object} data drag payload
 * @return {boolean}
 */
function isHotbarSkillDrag(data) {
	return !!data && data.from === 'ShortCut' && data.type === 'skill' && Number.isInteger(data.index);
}

/**
 * Dropping on the hotbar away from any slot. The official client
 * (UIShortCutWnd drop handler) empties the slot a skill was dragged from;
 * an item dragged from the bar carries no slot there and stays.
 */
function onDropOffSlot(event) {
	let data;

	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (_e) {
		return;
	}

	if (!isHotbarSkillDrag(data)) {
		return;
	}

	event.stopImmediatePropagation();
	event.preventDefault();

	const slot = _list[data.index];
	if (slot && slot.isSkill && slot.ID === data.data?.ID) {
		ShortCut.removeAt(data.index);
	}
}

/**
 * Stop the drag and drop
 */
function onDragEnd(icon) {
	delete window._OBJ_DRAG_;
	icon.classList.remove('hide');
}

/**
 * Prepare data to be stored in the dragged element
 * to change position in the shortcut.
 */
function onDragStart(event, icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	icon.classList.add('hide');

	// Extract image from css to get it when dragging the element
	const img = new Image();
	img.decoding = 'async';
	img.src = icon
		.querySelector('.img')
		.style.backgroundImage.match(/\(([^)]+)/)[1]
		.replace(/"/g, '');

	event.dataTransfer.setDragImage(img, 12, 12);
	event.dataTransfer.setData(
		'Text',
		JSON.stringify(
			(window._OBJ_DRAG_ = {
				type: _list[index].isSkill ? 'skill' : 'item',
				from: 'ShortCut',
				index,
				data: _list[index]
			})
		)
	);
}

/**
 * Get informations from a skill/item when
 * using right click on it.
 */
function onElementInfo(event, icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	const element = _list[index];

	event.stopImmediatePropagation();
	event.preventDefault();

	// Display skill informations
	if (element.isSkill) {
		if (SkillDescription.uid === _list[index].ID) {
			SkillDescription.remove();
		} else {
			SkillDescription.append();
			SkillDescription.setSkill(_list[index].ID);
		}
	}
	// Display item informations
	else {
		if (ItemInfo.uid === _list[index].ID) {
			ItemInfo.remove();
			return;
		}

		ItemInfo.append();
		ItemInfo.uid = _list[index].ID;
		ItemInfo.setItem(Inventory.getItemById(_list[index].ID));
	}
}

/**
 * Double-click on a shortcut
 */
function onUseShortCut(icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	clickElement(index);
}

/**
 * Clicking on a shortcut
 *
 * @param {number} shortcut index
 */
function clickElement(index) {
	const shortcut = _list[index];

	SkillTargetSelection.remove();

	// Nothing here ?
	if (!shortcut) {
		return;
	}

	// Execute skill
	if (shortcut.isSkill) {
		ShortCut.useSkill(shortcut.ID, shortcut.count);
	}
	// Use the item
	else {
		const item = Inventory.getItemById(_list[index].ID);
		if (item) {
			Inventory.useItem(item);
		}
	}
}

/**
 * Closing the window
 */
function onClose() {
	setRows(0);
}

/**
 * Height of one row: the 2025 frame (shortcut_frame.bmp, 34px tall) is drawn
 * every 33px, each row's top edge over the one above.
 *
 * @return {number} px
 */
function rowHeight() {
	return is2025() ? 33 : 34;
}

/**
 * @param {number} rows shown
 * @return {number} window height in px; the last 2025 frame keeps its bottom edge
 */
function rowsHeight(rows) {
	if (!rows) {
		return 0;
	}
	return rows * rowHeight() + (is2025() ? 1 : 0);
}

/**
 * @return {boolean} the window is drawn with the 2025 art
 */
function is2025() {
	return !!ShortCut.getRoot().querySelector('#ShortCut.v2025');
}

/**
 * Show a number of rows (0 hides the bar) and remember it
 *
 * @param {number} rows
 */
function setRows(rows) {
	_preferences.size = rows;
	_preferences.save();
	if (ShortCut._host) {
		ShortCut._host.style.height = `${rowsHeight(rows)}px`;
	}
	ShortCut.onSizeChange(rows);
	updateRowButtons(rows);
}

/**
 * Place and enable the 2025 - and + buttons for a number of rows
 *
 * @param {number} rows
 */
function updateRowButtons(rows) {
	// 2025 buttons sit at the right of the last row (UIShortCutWnd SendMsg 0xe):
	// - at rows * 33 - 28, + at rows * 33 - 13. - is off with one row, + shows
	// its disabled art with every row shown, and a click there hides the bar.
	const root = ShortCut.getRoot();
	const minus = root.querySelector('.btn-minus');
	const plus = root.querySelector('.btn-plus');
	if (minus && plus) {
		minus.style.top = `${rows * 33 - 28}px`;
		plus.style.top = `${rows * 33 - 13}px`;
		minus.classList.toggle('disabled', rows <= 1);
		plus.classList.toggle('active', rows >= maxRows());
	}
}

/**
 * @return {number} rows the server's hotkey list fills (4 when not known yet)
 */
function maxRows() {
	return _rowCount || 4;
}

/**
 * 2025 + button (UIShortCutWnd SendMsg 6, id 0xd8): one more row, and past the
 * last one the bar hides and comes back with one row.
 */
function onAddRow() {
	const rows = _preferences.size + 1;
	setRows(rows > maxRows() ? 0 : rows);
}

/**
 * 2025 - button (id 0xd9): one row less, down to one
 */
function onRemoveRow() {
	if (_preferences.size > 1) {
		setRows(_preferences.size - 1);
	}
}

/**
 * Hook Inventory, get informations when there is a change
 * to update the shortcut
 *
 * @param {number} index
 * @param {number} count
 */
function onUpdateItem(index, count) {
	ShortCut.setElement(false, index, count);
}

/**
 * Hook Skill List, get informations when there is a change
 * to update the shortcut
 *
 * @param {number} skill id
 * @param {number} level
 */
function onUpdateSkill(id, level) {
	ShortCut.setElement(true, id, level);
}

Guild.onUpdateSkill = (id, level) => {
	ShortCut.setElement(true, id, level);
};

SkillListMH.mercenary.onUpdateSkill = (id, level) => {
	ShortCut.setElement(true, id, level);
};

SkillListMH.homunculus.onUpdateSkill = (id, level) => {
	ShortCut.setElement(true, id, level);
};

function onUpdateOwnerName() {
	for (const index in _list) {
		if (!_list[index].isSkill) {
			ShortCut.setElement(false, _list[index].ID, _list[index].count);
		}
	}
}

/**
 * Method to define to notify a change.
 *
 * @param {number} index
 * @param {boolean} isSkill
 * @param {number} id
 * @param {number} count
 */
ShortCut.onChange = function onChange(/*index, isSkill, ID, count*/) {};

function convertHotkeysToServerFormat() {
	const serverData = {
		Type: 1,
		data: {
			EmotionHotkey: [],
			UserHotkey_V2: {
				SkillBar_1Tab: []
			}
		}
	};

	const emotionKeys = [
		'Macro1',
		'Macro2',
		'Macro3',
		'Macro4',
		'Macro5',
		'Macro6',
		'Macro7',
		'Macro8',
		'Macro9',
		'Macro10'
	];
	emotionKeys.forEach((key, index) => {
		const shortcut = ShortCutControls.ShortCuts[key];
		if (shortcut && shortcut.cust && shortcut.cust.emotion) {
			serverData.data.EmotionHotkey[index] = shortcut.cust.emotion;
		}
	});

	const shortcutKeys = [
		'F1_1',
		'F1_2',
		'F1_3',
		'F1_4',
		'F1_5',
		'F1_6',
		'F1_7',
		'F1_8',
		'F1_9',
		'F2_1',
		'F2_2',
		'F2_3',
		'F2_4',
		'F2_5',
		'F2_6',
		'F2_7',
		'F2_8',
		'F2_9',
		'F3_1',
		'F3_2',
		'F3_3',
		'F3_4',
		'F3_5',
		'F3_6',
		'F3_7',
		'F3_8',
		'F3_9',
		'F4_1',
		'F4_2',
		'F4_3',
		'F4_4',
		'F4_5',
		'F4_6',
		'F4_7',
		'F4_8',
		'F4_9'
	];

	shortcutKeys.forEach((key, index) => {
		const shortcut = ShortCutControls.ShortCuts[key];
		if (shortcut) {
			const keyData = shortcut.cust || shortcut.init;
			serverData.data.UserHotkey_V2.SkillBar_1Tab.push({
				desc: `Skill ${index + 1}`,
				index: index,
				key1: keyData.key || 0,
				key2: 0
			});
		}
	});

	return serverData;
}

function convertHotkeysFromServerFormat(serverData) {
	if (!serverData || !serverData.data) {
		return;
	}

	if (serverData.data.EmotionHotkey) {
		const emotionKeys = [
			'Macro1',
			'Macro2',
			'Macro3',
			'Macro4',
			'Macro5',
			'Macro6',
			'Macro7',
			'Macro8',
			'Macro9',
			'Macro10'
		];
		serverData.data.EmotionHotkey.forEach((emotion, index) => {
			if (emotion && emotionKeys[index]) {
				if (!ShortCutControls.ShortCuts[emotionKeys[index]].cust) {
					ShortCutControls.ShortCuts[emotionKeys[index]].cust = {};
				}
				ShortCutControls.ShortCuts[emotionKeys[index]].cust.emotion = emotion;
			}
		});
	}

	if (serverData.data.UserHotkey_V2 && serverData.data.UserHotkey_V2.SkillBar_1Tab) {
		const shortcutKeys = [
			'F1_1',
			'F1_2',
			'F1_3',
			'F1_4',
			'F1_5',
			'F1_6',
			'F1_7',
			'F1_8',
			'F1_9',
			'F2_1',
			'F2_2',
			'F2_3',
			'F2_4',
			'F2_5',
			'F2_6',
			'F2_7',
			'F2_8',
			'F2_9',
			'F3_1',
			'F3_2',
			'F3_3',
			'F3_4',
			'F3_5',
			'F3_6',
			'F3_7',
			'F3_8',
			'F3_9',
			'F4_1',
			'F4_2',
			'F4_3',
			'F4_4',
			'F4_5',
			'F4_6',
			'F4_7',
			'F4_8',
			'F4_9'
		];

		serverData.data.UserHotkey_V2.SkillBar_1Tab.forEach(skillData => {
			if (skillData && skillData.index < shortcutKeys.length) {
				const key = shortcutKeys[skillData.index];
				if (key && skillData.key1) {
					if (!ShortCutControls.ShortCuts[key].cust) {
						ShortCutControls.ShortCuts[key].cust = {};
					}
					ShortCutControls.ShortCuts[key].cust.key = skillData.key1;
				}
			}
		});
	}
}

function haveHotkeysChanged(currentData) {
	if (!_lastServerHotkeys) {
		return true;
	}
	return JSON.stringify(currentData) !== JSON.stringify(_lastServerHotkeys);
}

ShortCut.saveToServer = function saveToServer() {
	if (PACKETVER.value >= 20170315 && Session.WebToken) {
		const hotkeys = JSON.stringify(convertHotkeysToServerFormat());
		if (!haveHotkeysChanged(hotkeys)) {
			return;
		}
		const formData = new FormData();
		formData.append('AID', Session.AID);
		formData.append('WorldName', Session.ServerName);
		formData.append('AuthToken', Session.WebToken);
		formData.append('data', hotkeys);

		const xhr = new XMLHttpRequest();
		xhr.open('POST', Configs.getWebServerUrl('/userconfig/save'), true);
		xhr.timeout = 5000;
		xhr.onload = () => {
			if (xhr.status === 200) {
				console.log('Hotkeys saved to server successfully');
			} else {
				console.warn('Hotkey save returned non-200 status:', xhr.status);
			}
		};
		xhr.onerror = () => {
			console.warn('Hotkey save failed: web-server unreachable');
		};
		xhr.ontimeout = () => {
			console.warn('Hotkey save timed out');
		};
		xhr.send(formData);
	}
};

ShortCut.loadFromServer = function loadFromServer(callback) {
	if (PACKETVER.value >= 20170315 && Session.WebToken) {
		const formData = new FormData();
		formData.append('AID', Session.AID);
		formData.append('WorldName', Session.ServerName);
		formData.append('AuthToken', Session.WebToken);

		const xhr = new XMLHttpRequest();
		xhr.open('POST', Configs.getWebServerUrl('/userconfig/load'), true);
		xhr.timeout = 5000;
		xhr.onload = () => {
			if (xhr.status === 200) {
				try {
					const serverData = JSON.parse(xhr.responseText);
					_lastServerHotkeys = JSON.parse(JSON.stringify(serverData));
					convertHotkeysFromServerFormat(serverData);
				} catch (e) {
					console.error('Error parsing server hotkeys:', e);
				}
			} else {
				console.warn('Hotkey load returned non-200 status:', xhr.status);
			}
			if (callback) {
				callback();
			}
		};
		xhr.onerror = () => {
			console.warn('Hotkey load failed: web-server unreachable');
			if (callback) {
				callback();
			}
		};
		xhr.ontimeout = () => {
			console.warn('Hotkey load timed out');
			if (callback) {
				callback();
			}
		};
		xhr.send(formData);
	} else if (callback) {
		callback();
	}
};

ShortCut.getList = function getList() {
	return _list;
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(ShortCut);
