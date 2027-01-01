/**
 * UI/Components/QuickSlot/QuickSlot.js
 *
 * The quick slot bar (WID_QUIKSLOTWND): two more shortcut
 * slots beside the skill bar, the server's hotkeys 36 and 37. A skill or an
 * item dropped on one stays there; a double click uses it, a right click
 * shows what it is, dragging a skill off the bar onto the map takes it away.
 * The bar shows with the skill bar while the "quick slot" game option is on
 * (GameSettings.lub turns it on).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import DB from 'DB/DBManager.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import PerfProbe from 'Core/PerfProbe.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import SkillDescription from 'UI/Components/SkillDescription/SkillDescription.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import { showButtonTooltip, hideButtonTooltip } from 'UI/GUI/ButtonTooltip.js';
import { TT } from 'Renderer/Effects/RagEffect/gen/TalkType.gen.js';
import { serviceOption } from 'Renderer/Effects/RagEffect/ServiceOptions.js';
import {
	FIRST_INDEX,
	HEIGHT,
	SLOTS,
	WIDTH,
	acceptsItem,
	defaultPosition,
	identifiedItem,
	setEntry,
	shortCutBox,
	skillText,
	slotX
} from './QuickSlotLogic.js';
import htmlText from './QuickSlot.html?raw';
import cssText from './QuickSlot.css?raw';

/**
 * Client message ids
 */
const MSI = {
	EA2: 183, // "%s : %d ea"
	CAN_DROP_ITEM_TO_ITEMWND: 1696
};

const QuickSlot = new GUIComponent('QuickSlot', cssText);

QuickSlot.hasScrollbars = false;
QuickSlot.render = () => htmlText;

/** @var {Array<object>} the two slots, as the server keeps them: {isSkill, ID, count} */
const _entries = [];

/** @var {Array<number>} when each slot's cooldown ends (Renderer.tick) */
const _delays = [0, 0];

/** @var {Array<number>} total duration of each active cooldown */
const _durations = [0, 0];

/** @var {Array<number>} last rendered quantized angle for each slot */
const _lastSteps = [-1, -1];

/** @var {number} shared rAF handle for QuickSlot cooldown overlays */
let _cooldownRaf = 0;

/** @var {boolean} the skill bar is on screen */
let _shortCutShown = true;

/** @var {?{slot: number, ID: number, isSkill: boolean}} the slot being dragged, from this bar */
let _drag = null;

/** @var {boolean} the server's list has the two quick slots (from 2009-06-17) */
let _available = false;

/**
 * @var {Preference} where the bar was left
 */
const _preferences = Preferences.get('QuickSlot', { x: null, y: null }, 1.0);

function clearEntries() {
	_entries.length = 0;
	for (let i = 0; i < SLOTS; ++i) {
		_entries.push({ isSkill: false, ID: 0, count: 0 });
	}
}
clearEntries();

QuickSlot.init = function init() {
	const root = this.getRoot();
	const bar = root.querySelector('#QuickSlot');

	// A left click: right of the slots, the bar moves
	this.draggable(root.querySelector('.handle'));

	Client.loadFile(DB.INTERFACE_PATH + 'basic_interface/quickslot.bmp', url => {
		bar.style.backgroundImage = `url(${url})`;
	});

	root.querySelectorAll('.slot').forEach((slot, index) => {
		slot.style.left = `${slotX(index)}px`;

		slot.addEventListener('dragover', event => {
			event.preventDefault();
			event.stopImmediatePropagation();
		});
		slot.addEventListener('drop', event => onDrop(event, index));

		slot.addEventListener('dragstart', event => onDragStart(event, index));
		slot.addEventListener('dragend', () => {
			_drag = null;
			delete window._OBJ_DRAG_;
			slot.classList.remove('dragging');
		});

		slot.addEventListener('dblclick', () => use(index));
		slot.addEventListener('contextmenu', event => {
			event.preventDefault();
			event.stopImmediatePropagation();
			showInfo(index);
		});
		slot.addEventListener('mousedown', event => event.stopImmediatePropagation());

		slot.addEventListener('mouseenter', () => showTooltip(index));
		slot.addEventListener('mouseleave', hideButtonTooltip);
	});

	// The skill bar's changes reach the quick slots too
	ShortCut.onUpdateElement = () => this.refresh();
	ShortCut.onDelay = (id, delay) => {
		_entries.forEach((entry, index) => {
			if (entry.isSkill && entry.ID && (id === null || entry.ID === id)) {
				setDelay(index, delay);
			}
		});
	};
	ShortCut.onSizeChange = size => {
		_shortCutShown = size > 0;
		this.updateVisibility();
	};
};

QuickSlot.onAppend = function onAppend() {
	let x = _preferences.x;
	let y = _preferences.y;
	if (x === null || y === null) {
		// wndInfo.lub puts it at (900, 0), on the minimap of a 1024 screen:
		// until it is moved, it sits beside the skill bar instead
		const host = ShortCut._host;
		const bar = host ? shortCutBox(host.getBoundingClientRect(), host.style) : null;
		({ x, y } = defaultPosition(bar, Renderer.width));
	}
	// The skill bar was appended first: whether it was left closed
	_shortCutShown = ShortCut.getSize() > 0;
	const left = Math.min(Math.max(0, x), Renderer.width - WIDTH);
	const top = Math.min(Math.max(0, y), Renderer.height - HEIGHT);
	this._host.style.left = `${left}px`;
	this._host.style.top = `${top}px`;
	this.updateVisibility();
	this.refresh();
};

QuickSlot.onRemove = function onRemove() {
	hideButtonTooltip();
	_preferences.x = parseInt(this._host.style.left, 10);
	_preferences.y = parseInt(this._host.style.top, 10);
	_preferences.save();
};

/**
 * Logging out: the slots belong to the character
 */
QuickSlot.clean = function clean() {
	clearEntries();
	_available = false;
	cancelAnimationFrame(_cooldownRaf);
	_cooldownRaf = 0;
	for (let i = 0; i < SLOTS; ++i) {
		_delays[i] = 0;
		_durations[i] = 0;
		_lastSteps[i] = -1;
	}
	if (this.__loaded) {
		this.refresh();
	}
};

/**
 * Showing WID_SHORTCUTWND shows the bar with the skill bar, while
 * TT_QUICK_SLOT_ON_OFF is on
 */
QuickSlot.updateVisibility = function updateVisibility() {
	if (!this._host) {
		return;
	}
	const shown = _available && _shortCutShown && serviceOption(TT.TT_QUICK_SLOT_ON_OFF);
	this._host.style.display = shown ? '' : 'none';
};

/**
 * The shortcut page packet: the server's hotkeys 36 and 37 (main bar only)
 *
 * @param {Array<object>} list - the whole list: {isSkill, ID, count}
 */
QuickSlot.setList = function setList(list) {
	_available = list.length >= FIRST_INDEX + SLOTS;
	this.updateVisibility();
	for (let i = 0; i < SLOTS; ++i) {
		const entry = list[FIRST_INDEX + i];
		_entries[i] =
			entry && entry.ID
				? { isSkill: !!entry.isSkill, ID: entry.ID, count: entry.count || 0 }
				: { isSkill: false, ID: 0, count: 0 };
	}
	this.refresh();
};

/**
 * UM_REFRESHITEM and Paint: each slot's icon, a skill only while it is
 * known, an item only while it is in the inventory
 */
QuickSlot.refresh = function refresh() {
	if (!this.__loaded) {
		return;
	}
	const root = this.getRoot();
	root.querySelectorAll('.slot').forEach((slot, index) => {
		const shown = shownEntry(index);
		const key = shown ? `${shown.file}:${shown.text}:${shown.grade}` : '';
		if (slot.dataset.key === key) {
			return;
		}
		slot.dataset.key = key;
		slot.querySelector('.icon').style.backgroundImage = '';
		slot.querySelector('.grade').style.backgroundImage = '';
		slot.querySelector('.count').textContent = '';
		slot.querySelector('.count').className = 'count';
		slot.draggable = !!shown;
		if (!shown) {
			return;
		}

		Client.loadFile(`${DB.INTERFACE_PATH}item/${shown.file}.bmp`, url => {
			if (slot.dataset.key === key) {
				slot.querySelector('.icon').style.backgroundImage = `url(${url})`;
			}
		});
		if (shown.grade) {
			Client.loadFile(`${DB.INTERFACE_PATH}grade_enchant/grade_icon${shown.grade}.bmp`, url => {
				if (slot.dataset.key === key) {
					slot.querySelector('.grade').style.backgroundImage = `url(${url})`;
				}
			});
		}
		const count = slot.querySelector('.count');
		count.textContent = shown.text;
		count.classList.add(shown.skill ? 'level' : 'quantity');
	});
};

/**
 * What a slot draws, or null
 *
 * @param {number} index
 * @return {?{file: string, text: string, grade: number, skill: boolean}}
 */
function shownEntry(index) {
	const entry = _entries[index];
	if (!entry || !entry.ID) {
		return null;
	}
	if (entry.isSkill) {
		const skill = ShortCut.getSkillById(entry.ID);
		if (!skill || !skill.level || !SkillInfo[entry.ID]) {
			return null;
		}
		// A skill without levels shows the level it has
		const level = usesLevel(entry.ID) ? entry.count : skill.level;
		return { file: SkillInfo[entry.ID].Name, text: level ? String(level) : '', grade: 0, skill: true };
	}
	const item = identifiedItem(Inventory.list, entry.ID);
	if (!item) {
		return null;
	}
	const info = DB.getItemInfo(entry.ID);
	return {
		file: info.identifiedResourceName,
		text: item.count ? String(item.count) : '',
		grade: item.enchantgrade || 0,
		skill: false
	};
}

/**
 * A skill whose level can be chosen
 *
 * @param {number} id
 * @return {boolean}
 */
function usesLevel(id) {
	const info = SkillInfo[id];
	return !info || info.bSeperateLv !== false;
}

/**
 * A skill from a skill list or the skill bar, an item from the
 * inventory or the skill bar, or the other quick slot
 *
 * @param {DragEvent} event
 * @param {number} index
 */
function onDrop(event, index) {
	event.preventDefault();
	event.stopImmediatePropagation();

	let data;
	try {
		data = JSON.parse(event.dataTransfer.getData('Text'));
	} catch (_e) {
		return;
	}
	if (!data || !data.data) {
		return;
	}
	const element = data.data;

	if (data.type === 'skill') {
		let id, level;
		switch (data.from) {
			case 'SkillList':
			case 'Guild':
			case 'SkillListMH':
				id = element.SKID;
				level = element.selectedLevel ? element.selectedLevel : element.level;
				break;
			case 'ShortCut':
			case 'QuickSlot':
				id = element.ID;
				level = element.count;
				break;
			default:
				return;
		}
		const skill = ShortCut.getSkillById(id);
		if (!skill || !skill.level) {
			return;
		}
		change(true, id, level, index);
		return;
	}

	if (data.type === 'item') {
		// the dragged item itself, or its first identified copy
		let item;
		switch (data.from) {
			case 'Inventory':
				item = Inventory.getItemByIndex(element.index);
				break;
			case 'ShortCut':
			case 'QuickSlot':
				item = identifiedItem(Inventory.list, element.ID);
				break;
			default:
				return;
		}
		if (!acceptsItem(item)) {
			return;
		}
		change(false, item.ITID, 0, index);
	}
}

/**
 * Each slot is set, then tell the server about every slot that changed
 *
 * @param {boolean} isSkill
 * @param {number} id
 * @param {number} count
 * @param {number} index
 */
function change(isSkill, id, count, index) {
	setEntry(_entries, isSkill, id, count, index, usesLevel).forEach(slot => {
		const entry = _entries[slot];
		ShortCut.onChange(FIRST_INDEX + slot, entry.isSkill, entry.ID, entry.count, 0);
		if (!entry.ID) {
			setDelay(slot, 0);
		}
	});
	QuickSlot.refresh();
}

/**
 * The map was the drop target: a skill leaves the bar (drag from
 * DRAG_QUICKSLOT), an item stays and the chat says where items go
 *
 * @param {object} data - the drag's data
 */
QuickSlot.onDropOnMap = function onDropOnMap(data) {
	// only a drag this bar started: a drop from elsewhere only claims to come from it
	const drag = _drag;
	_drag = null;
	if (!drag || !data || !data.data || data.data.slot !== drag.slot) {
		return;
	}
	const entry = _entries[drag.slot];
	if (!entry || entry.ID !== drag.ID || entry.isSkill !== drag.isSkill) {
		return;
	}
	if (drag.isSkill) {
		change(false, 0, 0, drag.slot);
	} else {
		ChatBox.addText(DB.getMessage(MSI.CAN_DROP_ITEM_TO_ITEMWND), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
	}
};

/**
 * A left click: drag what the slot holds
 *
 * @param {DragEvent} event
 * @param {number} index
 */
function onDragStart(event, index) {
	const entry = _entries[index];
	const slot = event.currentTarget;
	if (!entry.ID || !slot.dataset.key) {
		event.preventDefault();
		return;
	}
	hideButtonTooltip();
	slot.classList.add('dragging');
	_drag = { slot: index, ID: entry.ID, isSkill: entry.isSkill };

	const img = new Image();
	img.decoding = 'async';
	const match = slot.querySelector('.icon').style.backgroundImage.match(/\(([^)]+)/);
	if (match) {
		img.src = match[1].replace(/"/g, '');
		event.dataTransfer.setDragImage(img, 12, 12);
	}
	event.dataTransfer.setData(
		'Text',
		JSON.stringify(
			(window._OBJ_DRAG_ = {
				type: entry.isSkill ? 'skill' : 'item',
				from: 'QuickSlot',
				data: { isSkill: entry.isSkill, ID: entry.ID, count: entry.count, slot: index }
			})
		)
	);
}

/**
 * A double click or UM_USE_SHORTEN_ITEM: cast the skill, or use or wear the item
 *
 * @param {number} index
 */
function use(index) {
	const entry = _entries[index];
	SkillTargetSelection.remove();
	if (!entry.ID || !shownEntry(index)) {
		return;
	}
	if (entry.isSkill) {
		const skill = ShortCut.getSkillById(entry.ID);
		ShortCut.useSkill(entry.ID, usesLevel(entry.ID) ? entry.count : skill.level);
		return;
	}
	const item = identifiedItem(Inventory.list, entry.ID);
	if (item) {
		Inventory.useItem(item);
	}
}

/**
 * A right click: the skill's description, or the item's
 *
 * @param {number} index
 */
function showInfo(index) {
	const entry = _entries[index];
	if (!entry.ID || !shownEntry(index)) {
		return;
	}
	if (entry.isSkill) {
		if (SkillDescription.uid === entry.ID) {
			SkillDescription.remove();
		} else {
			SkillDescription.append();
			SkillDescription.setSkill(entry.ID);
		}
		return;
	}
	if (ItemInfo.uid === entry.ID) {
		ItemInfo.remove();
		return;
	}
	ItemInfo.append();
	ItemInfo.uid = entry.ID;
	ItemInfo.setItem(identifiedItem(Inventory.list, entry.ID));
}

/**
 * On hover: "Name Use Lv 5 (Sp : 25)" or "Name : 3 ea", 17px above
 * the slot
 *
 * @param {number} index
 */
function showTooltip(index) {
	const entry = _entries[index];
	if (!entry.ID || !shownEntry(index)) {
		hideButtonTooltip();
		return;
	}
	let text;
	if (entry.isSkill) {
		const skill = ShortCut.getSkillById(entry.ID);
		const level = usesLevel(entry.ID) ? entry.count : skill.level;
		const table = SkillInfo[entry.ID].SpAmount;
		const sp = table && table[level - 1] !== undefined ? table[level - 1] : skill.spcost || 0;
		text = skillText(SkillInfo[entry.ID].SkillName, level, sp);
	} else {
		const item = identifiedItem(Inventory.list, entry.ID);
		text = DB.getMessage(MSI.EA2).replace('%s', DB.getItemName(item)).replace('%d', item.count);
	}
	const rect = QuickSlot._host.getBoundingClientRect();
	showButtonTooltip(text, rect.left + slotX(index) - 1, rect.top - 17);
}

function stepCooldowns() {
	_cooldownRaf = 0;
	const perfOn = PerfProbe.enabled;
	const cdT0 = perfOn ? performance.now() : 0;
	const root = QuickSlot.__loaded ? QuickSlot.getRoot() : null;
	if (!root) {
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.UI_COOLDOWN_RAF, cdT0);
		}
		return;
	}
	const overlays = root.querySelectorAll('.slot .cooldown');
	const now = Renderer.tick;
	let anyActive = false;

	for (let i = 0; i < SLOTS; ++i) {
		if (!_delays[i]) {
			continue;
		}
		const overlay = overlays[i];
		const remaining = _delays[i] - now;
		if (!overlay || remaining <= 0) {
			_delays[i] = 0;
			_durations[i] = 0;
			_lastSteps[i] = -1;
			if (overlay) {
				overlay.style.background = '';
			}
			continue;
		}
		anyActive = true;
		const degrees = (1 - remaining / _durations[i]) * 360;
		const step = Math.round(degrees * 0.5) * 2;
		if (step !== _lastSteps[i]) {
			_lastSteps[i] = step;
			overlay.style.background = `conic-gradient(transparent 0deg, transparent ${step}deg, rgba(0,0,0,0.75) ${step}deg)`;
		}
	}

	if (anyActive) {
		_cooldownRaf = requestAnimationFrame(stepCooldowns);
	}
	if (perfOn) {
		PerfProbe.endPhase(PerfProbe.PHASE.UI_COOLDOWN_RAF, cdT0);
	}
}

/**
 * The cooldown drawn over a slot
 *
 * @param {number} index
 * @param {number} delay - in ms, 0 to clear
 */
function setDelay(index, delay) {
	const root = QuickSlot.__loaded ? QuickSlot.getRoot() : null;
	const overlay = root ? root.querySelectorAll('.slot .cooldown')[index] : null;
	if (!delay || delay <= 0) {
		_delays[index] = 0;
		_durations[index] = 0;
		_lastSteps[index] = -1;
		if (overlay) {
			overlay.style.background = '';
		}
		return;
	}
	const end = Renderer.tick + delay;
	// a shorter delay leaves the running one, and its animation, alone
	if (_delays[index] >= end) {
		return;
	}
	_delays[index] = end;
	_durations[index] = delay;
	_lastSteps[index] = -1;

	if (!_cooldownRaf) {
		_cooldownRaf = requestAnimationFrame(stepCooldowns);
	}
}

export default UIManager.addComponent(QuickSlot);
