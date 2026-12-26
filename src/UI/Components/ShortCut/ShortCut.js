/**
 * UI/Components/ShortCut/ShortCut.js
 *
 * ShortCut windows component (Dark-Glass + Mobile One-Tap, Long-Press Info & MobileUI Sync)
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
import SafariSafeMode from 'UI/SafariSafeMode.js';

const ShortCut = new GUIComponent('ShortCut', cssText);
ShortCut.render = () => htmlText;

const _list = [];
let _rowCount = 4;
let _lastServerHotkeys = null;
let _isMobile = false;
let _resizeBound = false;
const _activeAnimations = new Map();

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

function getRowHeight() {
	return _isMobile ? 44 : 36;
}

function bringPopupAboveShortcut(comp) {
	if (comp && comp._host) {
		comp._host.style.zIndex = '1030';
	}
}

function syncMobileIcon(index, url, count, meta = null) {
	const mobileUI = UIManager.getComponent('MobileUI');
	if (mobileUI && mobileUI.updateShortcutIcon) {
		if (!meta && url && typeof _list !== 'undefined' && _list[index]) {
			const slot = _list[index];
			const isSkill = !!(slot.isSkill ?? slot.type);
			const id = slot.ID ?? slot.id ?? 0;
			meta = {
				isSkill,
				id,
				level: isSkill ? slot.count || count || 1 : 0
			};
		}
		mobileUI.updateShortcutIcon(index, url, count, meta);
	}
}

function clearMobileIcons() {
	const mobileUI = UIManager.getComponent('MobileUI');
	if (mobileUI && mobileUI.clearAllShortcutIcons) {
		mobileUI.clearAllShortcutIcons();
	}
}

function syncMobileDelay(index, delay) {
	const mobileUI = UIManager.getComponent('MobileUI');
	if (mobileUI && mobileUI.setShortcutDelay) {
		mobileUI.setShortcutDelay(index, delay);
	}
}

const _preferences = Preferences.get(
	'ShortCut',
	{
		x: 480,
		y: 0,
		size: 1,
		magnet_top: true,
		magnet_bottom: false,
		magnet_left: false,
		magnet_right: false
	},
	1.0
);

function applyHeight(rows) {
	const host = ShortCut._host;
	const root = ShortCut.getRoot();
	const container = root && root.querySelector('#ShortCut');
	if (!host) {
		return;
	}
	const maxRows = Math.max(1, _rowCount || 4);
	const clamped = Math.max(0, Math.min(rows, maxRows));

	if (root) {
		root.querySelectorAll('.row').forEach((rowEl, idx) => {
			rowEl.style.display = idx < clamped ? 'flex' : 'none';
		});
	}

	host.style.height = clamped > 0 ? 'auto' : '0px';
	if (container) {
		container.classList.toggle('is-collapsed', clamped === 0);
	}
}

function positionBar() {
	const host = ShortCut._host;
	const root = ShortCut.getRoot();
	const container = root && root.querySelector('#ShortCut');
	if (!host || !container) {
		return;
	}

	_isMobile = detectMobile();
	container.classList.toggle('is-mobile', _isMobile);
	// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

	applyHeight(_preferences.size);

	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	if (_isMobile) {
		const isPortrait = viewH > viewW;
		host.style.width = 'min(96vw, 410px)';
		ShortCut.magnet.TOP = false;
		ShortCut.magnet.BOTTOM = false;
		ShortCut.magnet.LEFT = false;
		ShortCut.magnet.RIGHT = false;
		if (ShortCut._userDragged) {
			const rect = host.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				host.style.transform = 'none';
				host.style.left = `${Math.round(Math.min(Math.max(4, rect.left), Math.max(4, viewW - rect.width - 4)))}px`;
				host.style.top = `${Math.round(Math.min(Math.max(4, rect.top), Math.max(4, viewH - Math.min(rect.height, 44))))}px`;
			}
			return;
		}
		host.style.left = '50%';
		const safariLandscapeTop = Math.max(58, Math.round(viewH * 0.14));
		const defaultLandscapeTop = Math.max(46, Math.round(viewH * 0.11));
		host.style.top = isPortrait
			? '132px'
			: `${SafariSafeMode.isSafari() ? safariLandscapeTop : defaultLandscapeTop}px`;
		host.style.transform = 'translateX(-50%)';
		return;
	}

	host.style.width = '344px';
	host.style.transform = '';
	const rect = host.getBoundingClientRect();
	const w = rect.width || 344;
	const h = rect.height || getRowHeight();
	const minTop = SafariSafeMode.isSafari() && _preferences.y === 0 ? 58 : 0;
	host.style.top = `${Math.min(Math.max(minTop, _preferences.y), Math.max(minTop, viewH - h))}px`;
	host.style.left = `${Math.min(Math.max(0, _preferences.x), Math.max(0, viewW - w))}px`;
}

function cycleRows() {
	const maxRows = Math.max(1, _rowCount || 4);
	const next = _preferences.size >= maxRows ? 1 : _preferences.size + 1;
	_preferences.size = next;
	_preferences.save();
	applyHeight(next);
}

ShortCut.init = function init() {
	const root = ShortCut.getRoot();
	const container = root.querySelector('#ShortCut');

	_isMobile = detectMobile();
	if (container) {
		container.classList.toggle('is-mobile', _isMobile);

		// Isolate touch & wheel events from the game world
		container.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			container.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const resizeBtn = root.querySelector('.resize');
	if (resizeBtn) {
		resizeBtn.addEventListener('mousedown', e => {
			if (_isMobile) {
				e.stopImmediatePropagation();
				return;
			}
			onResize(e);
		});
		resizeBtn.addEventListener('click', e => {
			if (_isMobile) {
				e.stopPropagation();
				cycleRows();
			}
		});
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => {
			e.stopImmediatePropagation();
			e.preventDefault();
		});
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			onClose();
		});
	}

	// Dropping to the shortcut
	container.addEventListener('drop', e => {
		const target = e.target.closest('.container');
		if (target) {
			onDrop(e, target);
		}
	});
	container.addEventListener('dragover', e => {
		if (e.target.closest('.container')) {
			e.stopImmediatePropagation();
			e.preventDefault();
		}
	});

	// Mobile single-tap execute & long-press info
	let longPressTimer = null;
	let longPressed = false;
	let touchStartX = 0;
	let touchStartY = 0;
	let touchMoved = false;

	const clearLongPress = () => {
		if (longPressTimer !== null) {
			clearTimeout(longPressTimer);
			longPressTimer = null;
		}
	};

	container.addEventListener(
		'touchstart',
		e => {
			clearLongPress();
			longPressed = false;
			touchMoved = false;
			const t = e.touches && e.touches[0];
			if (!t) return;
			touchStartX = t.clientX;
			touchStartY = t.clientY;

			const icon = e.target.closest('.icon');
			if (icon) {
				longPressTimer = setTimeout(() => {
					longPressTimer = null;
					if (!touchMoved) {
						longPressed = true;
						onElementInfo(null, icon);
					}
				}, 500);
			}
		},
		{ passive: true }
	);

	container.addEventListener(
		'touchmove',
		e => {
			const t = e.touches && e.touches[0];
			if (t && Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
				touchMoved = true;
				clearLongPress();
			}
		},
		{ passive: true }
	);

	container.addEventListener('touchend', clearLongPress, { passive: true });
	container.addEventListener('touchcancel', clearLongPress, { passive: true });

	// Icons — delegated events
	container.addEventListener('dragstart', e => {
		if (_isMobile) {
			e.preventDefault();
			return;
		}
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
	container.addEventListener('click', e => {
		if (!_isMobile) {
			return;
		}
		if (longPressed) {
			longPressed = false;
			e.preventDefault();
			e.stopPropagation();
			return;
		}
		if (touchMoved) {
			touchMoved = false;
			return;
		}
		const icon = e.target.closest('.icon');
		if (icon) {
			e.stopPropagation();
			onUseShortCut(icon);
		}
	});
	container.addEventListener('dblclick', e => {
		if (_isMobile) {
			return;
		}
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

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => {
			if (ShortCut._host && ShortCut._host.isConnected) {
				positionBar();
			}
		});
	}

	// Tooltip events (desktop only)
	root.querySelectorAll('.container').forEach(el => {
		el.addEventListener('mouseenter', onContainerMouseEnter);
		el.addEventListener('mouseleave', onContainerMouseLeave);
	});

	DB.UpdateOwnerName.ShortCut = onUpdateOwnerName;
	Inventory.onUpdateItem = onUpdateItem;
};

ShortCut.onAppend = function onAppend() {
	positionBar();

	if (!_isMobile) {
		this.magnet.TOP = _preferences.magnet_top;
		this.magnet.BOTTOM = _preferences.magnet_bottom;
		this.magnet.LEFT = _preferences.magnet_left;
		this.magnet.RIGHT = _preferences.magnet_right;
	}

	SkillWindow.onUpdateSkill = onUpdateSkill;
	updateEmptySlotTooltips();
};

ShortCut.onRemove = function onRemove() {
	const root = ShortCut.getRoot();
	const tooltip = root.querySelector('.shortcut-tooltip');
	if (tooltip) {
		tooltip.classList.remove('show');
	}

	for (const [, animationId] of _activeAnimations.entries()) {
		cancelAnimationFrame(animationId);
	}
	_activeAnimations.clear();

	if (!_isMobile && this._host) {
		const top = parseInt(this._host.style.top, 10);
		const left = parseInt(this._host.style.left, 10);
		const height = parseInt(this._host.style.height, 10);
		if (!isNaN(top)) _preferences.y = top;
		if (!isNaN(left)) _preferences.x = left;
		if (!isNaN(height)) _preferences.size = Math.round(height / getRowHeight());
		_preferences.magnet_top = this.magnet.TOP;
		_preferences.magnet_bottom = this.magnet.BOTTOM;
		_preferences.magnet_left = this.magnet.LEFT;
		_preferences.magnet_right = this.magnet.RIGHT;
		_preferences.save();
	}
};

ShortCut.clean = function clean() {
	for (const [, animationId] of _activeAnimations.entries()) {
		cancelAnimationFrame(animationId);
	}
	_activeAnimations.clear();

	_list.length = 0;
	const root = ShortCut.getRoot();
	root.querySelectorAll('.container').forEach(el => {
		el.innerHTML = '';
	});
	clearMobileIcons();
};

ShortCut.onShortCut = function onShortCut(key) {
	switch (key.cmd.replace(/\d+$/, '')) {
		case 'EXECUTE':
			clickElement(parseInt(key.cmd.match(/\d+$/).toString(), 10));
			break;

		case 'EXTEND': {
			const maxRows = Math.max(1, _rowCount || 4);
			_preferences.size = (_preferences.size + 1) % (maxRows + 1);
			_preferences.save();
			applyHeight(_preferences.size);
			break;
		}
	}
};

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

ShortCut.setList = function setList(list) {
	let skill;
	let needGuildSkills = false;
	const root = ShortCut.getRoot();

	root.querySelectorAll('.container').forEach(el => {
		el.innerHTML = '';
	});
	clearMobileIcons();

	_list.length = list.length;
	_rowCount = Math.max(1, Math.min(4, Math.floor(list.length / 9)));

	for (let i = 0, count = list.length; i < count; ++i) {
		if (list[i].isSkill) {
			skill = ShortCut.getSkillById(list[i].ID);

			if (getSkillOwner(list[i].ID) === Guild) {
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
};

ShortCut.onRequestGuildSkills = function onRequestGuildSkills() {};

function updateEmptySlotTooltips() {
	const root = ShortCut.getRoot();
	const containers = root.querySelectorAll('.container');

	for (let i = 0; i < containers.length; ++i) {
		if (!_list[i] || (!_list[i].isSkill && !_list[i].ID)) {
			const hotkey = getHotKeyString(i);
			if (hotkey) {
				containers[i].setAttribute('data-tooltip', hotkey);
			}
		}
	}
}

ShortCut.updateAllTooltips = function updateAllTooltips() {
	const root = ShortCut.getRoot();

	for (let i = 0, size = _list.length; i < size; ++i) {
		const container = root.querySelector(`.container[data-index="${i}"]`);
		if (!container) {
			continue;
		}

		const hotkey = getHotKeyString(i);

		if (!_list[i] || (!_list[i].isSkill && !_list[i].ID)) {
			if (hotkey) {
				container.setAttribute('data-tooltip', hotkey);
			}
		} else if (_list[i] && (_list[i].isSkill || _list[i].ID)) {
			let name = '';
			if (_list[i].isSkill && SkillInfo[_list[i].ID]) {
				name = SkillInfo[_list[i].ID].SkillName;
			} else if (_list[i].ID) {
				const item = Inventory.getItemById(_list[i].ID);
				if (item) {
					name = DB.getItemName(item);
				}
			}

			if (name) {
				const tooltipText = hotkey ? `[ ${hotkey} ] ${name}` : name;
				container.setAttribute('data-tooltip', tooltipText);
			}
		}
	}
};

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
	if (alt) hotkeyStr += 'ALT + ';
	if (ctrl) hotkeyStr += 'CTRL + ';
	if (shift) hotkeyStr += 'SHIFT + ';
	hotkeyStr += KEYS.toReadableKey(key);

	return hotkeyStr;
}

function onContainerMouseEnter(event) {
	if (_isMobile) {
		return;
	}
	const container = event.currentTarget;
	const tooltipText = container.getAttribute('data-tooltip');

	if (tooltipText) {
		const root = ShortCut.getRoot();
		const tooltip = root.querySelector('.shortcut-tooltip');
		const host = ShortCut._host;
		const hostRect = host.getBoundingClientRect();

		tooltip.textContent = tooltipText;
		tooltip.classList.add('show');

		const tooltipRect = tooltip.getBoundingClientRect();
		const windowHeight = window.innerHeight;
		const spaceBelow = windowHeight - (hostRect.top + hostRect.height);
		const showAbove = spaceBelow < tooltipRect.height + 10;

		const left = Math.min(
			Math.max(8, hostRect.left + hostRect.width / 2 - tooltipRect.width / 2),
			Math.max(8, window.innerWidth - tooltipRect.width - 8)
		);
		const top = showAbove ? hostRect.top - tooltipRect.height - 4 : hostRect.top + hostRect.height + 4;

		tooltip.style.left = `${left}px`;
		tooltip.style.top = `${top}px`;
	}
}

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
};

function onResize(event) {
	const host = ShortCut._host;
	const top = host.offsetTop;
	const rowH = getRowHeight();
	const maxRows = Math.max(1, _rowCount || 4);
	const startY = Mouse.screen.y;
	let lastHeight = _preferences.size;
	let dragged = false;

	function resizing() {
		if (Math.abs(Mouse.screen.y - startY) > 6) {
			dragged = true;
		}
		let h = Math.floor((Mouse.screen.y - top) / rowH + 1);
		h = Math.min(Math.max(h, 1), maxRows);

		if (h === lastHeight) {
			return;
		}

		applyHeight(h);
		_preferences.size = h;
		_preferences.save();
		lastHeight = h;
	}

	const _Interval = setInterval(resizing, 30);

	const mouseUpHandler = _event => {
		if (_event.which === 1) {
			clearInterval(_Interval);
			window.removeEventListener('mouseup', mouseUpHandler);
			if (!dragged) {
				cycleRows();
			}
		}
	};
	window.addEventListener('mouseup', mouseUpHandler);

	event.stopImmediatePropagation();
	event.preventDefault();
}

ShortCut.addElement = function addElement(index, isSkill, ID, count) {
	let file, name;
	const root = ShortCut.getRoot();
	const ui = root.querySelector(`.container[data-index="${index}"]`);
	if (!ui) return;
	ui.innerHTML = '';
	syncMobileIcon(index, null, 0);

	if (!_list[index]) {
		_list[index] = {};
	}

	_list[index].isSkill = isSkill;
	_list[index].ID = ID;

	if (isSkill) {
		if (!count || !SkillInfo[ID]) {
			return;
		}
		_list[index].count = count;
		file = SkillInfo[ID].Name;
		name = SkillInfo[ID].SkillName;
	} else {
		_list[index].count = count;
		const item = Inventory.getItemById(ID);
		if (!item) {
			return;
		}

		const it = DB.getItemInfo(ID);
		if (!it) {
			return;
		}
		file = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;
		name = DB.getItemName(item);

		if (item.type === ItemType.WEAPON || item.type === ItemType.ARMOR || item.type === ItemType.SHADOWGEAR) {
			count = 1;
		} else {
			count = item.count;
		}

		if (!count) {
			return;
		}
	}

	const hotkey = getHotKeyString(index);
	const tooltipText = hotkey ? `[ ${hotkey} ] ${name}` : name;
	const displayCount = count;

	Client.loadFile(`${DB.INTERFACE_PATH}item/${file}.bmp`, url => {
		// Ignore stale async load if the slot was cleared or replaced
		if (!_list[index] || _list[index].isSkill != isSkill || _list[index].ID !== ID) {
			return;
		}
		const target = root.querySelector(`.container[data-index="${index}"]`);
		if (!target) {
			return;
		}
		target.innerHTML = `<div draggable="${_isMobile ? 'false' : 'true'}" class="icon"><div class="img"></div><div class="amount"></div></div>`;
		target.querySelector('.img').style.backgroundImage = `url(${url})`;
		target.querySelector('.amount').textContent = displayCount;
		target.setAttribute('data-tooltip', tooltipText);
		syncMobileIcon(index, url, displayCount);
	});
};

function setDelayOnIndex(index, delay) {
	if (!_list[index]) {
		return;
	}

	if (_list[index].Delay && _list[index].Delay >= Renderer.tick + delay) {
		return;
	}

	_list[index].Delay = Renderer.tick + delay;
	syncMobileDelay(index, delay);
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

	if (_activeAnimations.has(index)) {
		cancelAnimationFrame(_activeAnimations.get(index));
		_activeAnimations.delete(index);
	}

	function updateCooldown() {
		if (!_list || !_list[index]) {
			overlay.remove();
			if (_activeAnimations.has(index)) {
				cancelAnimationFrame(_activeAnimations.get(index));
				_activeAnimations.delete(index);
			}
			return;
		}

		const now = Renderer.tick;
		const remaining = _list[index].Delay - now;

		if (remaining <= 0 || !_list[index].Delay) {
			overlay.remove();
			_list[index].Delay = 0;
			if (_activeAnimations.has(index)) {
				cancelAnimationFrame(_activeAnimations.get(index));
				_activeAnimations.delete(index);
			}
			return;
		}

		const percentage = remaining / delay;
		const degrees = (1 - percentage) * 360;
		overlay.style.background = `conic-gradient(transparent 0deg, transparent ${degrees}deg, rgba(0,0,0,0.75) ${degrees}deg)`;

		const animationId = requestAnimationFrame(updateCooldown);
		_activeAnimations.set(index, animationId);
	}

	const animationId = requestAnimationFrame(updateCooldown);
	_activeAnimations.set(index, animationId);
}

ShortCut.setGlobalSkillDelay = function setGlobalSkillDelay(delay) {
	_list.forEach((element, index) => {
		if (element && element.isSkill) {
			setDelayOnIndex(index, delay);
		}
	});
};

ShortCut.setSkillDelay = function setSkillDelay(ID, delay) {
	_list.forEach((element, index) => {
		if (element && element.isSkill && element.ID == ID) {
			setDelayOnIndex(index, delay);
		}
	});
};

ShortCut.removeElement = function removeElement(isSkill, ID, row, amount) {
	if (!ID) {
		return;
	}

	const root = ShortCut.getRoot();

	for (let i = row * 9, count = Math.min(_list.length, row * 9 + 9); i < count; ++i) {
		if (_list[i] && _list[i].isSkill == isSkill && _list[i].ID === ID && (!isSkill || _list[i].count == amount)) {
			const container = root.querySelector(`.container[data-index="${i}"]`);
			if (container) {
				container.innerHTML = '';
				syncMobileIcon(i, null, 0);
			}
			_list[i].isSkill = 0;
			_list[i].ID = 0;
			_list[i].count = 0;

			ShortCut.onChange(i, 0, 0, 0);
		}
	}
};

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

function onDragEnd(icon) {
	delete window._OBJ_DRAG_;
	icon.classList.remove('hide');
}

function onDragStart(event, icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	if (!_list[index]) {
		return;
	}
	icon.classList.add('hide');

	const imgEl = icon.querySelector('.img');
	const bgMatch = imgEl && imgEl.style.backgroundImage ? imgEl.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/) : null;
	if (bgMatch && bgMatch[1]) {
		const img = new Image();
		img.decoding = 'async';
		img.src = bgMatch[1];
		event.dataTransfer.setDragImage(img, 12, 12);
	}

	event.dataTransfer.setData(
		'Text',
		JSON.stringify(
			(window._OBJ_DRAG_ = {
				type: _list[index].isSkill ? 'skill' : 'item',
				from: 'ShortCut',
				data: _list[index]
			})
		)
	);
}

function onElementInfo(event, icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	const element = _list[index];

	if (event) {
		event.stopImmediatePropagation();
		event.preventDefault();
	}

	if (!element || (!element.isSkill && !element.ID)) {
		return;
	}

	if (element.isSkill) {
		if (SkillDescription.uid === element.ID) {
			SkillDescription.remove();
		} else {
			SkillDescription.append();
			bringPopupAboveShortcut(SkillDescription);
			SkillDescription.setSkill(element.ID);
		}
	} else {
		const item = Inventory.getItemById(element.ID);
		if (!item) {
			return;
		}
		if (ItemInfo.uid === element.ID) {
			ItemInfo.remove();
			return;
		}

		ItemInfo.append();
		bringPopupAboveShortcut(ItemInfo);
		ItemInfo.uid = element.ID;
		ItemInfo.setItem(item);
	}
}

function onUseShortCut(icon) {
	const index = parseInt(icon.parentNode.getAttribute('data-index'), 10);
	clickElement(index);
}

function clickElement(index) {
	const shortcut = _list[index];

	SkillTargetSelection.remove();

	if (!shortcut) {
		return;
	}

	if (shortcut.isSkill) {
		ShortCut.useSkill(shortcut.ID, shortcut.count);
	} else {
		const item = Inventory.getItemById(shortcut.ID);
		if (item) {
			Inventory.useItem(item);
		}
	}
}

function onClose() {
	_preferences.size = 0;
	_preferences.save();
	applyHeight(0);
}

function onUpdateItem(index, count) {
	ShortCut.setElement(false, index, count);
}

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
		if (_list[index] && !_list[index].isSkill) {
			ShortCut.setElement(false, _list[index].ID, _list[index].count);
		}
	}
}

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
		let webserverAddress = '';
		if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
			webserverAddress = Configs.get('webserverAddress', 'http://127.0.0.1:8888');
		}
		xhr.open('POST', `${webserverAddress}/userconfig/save`, true);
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
		let webserverAddress = '';
		if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
			webserverAddress = Configs.get('webserverAddress', 'http://127.0.0.1:8888');
		}
		xhr.open('POST', `${webserverAddress}/userconfig/load`, true);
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
 * Assign or clear a shortcut slot directly (used by MobileUI "+" picker)
 *
 * @param {number} index - Slot index (0..35)
 * @param {boolean} isSkill - true for skill, false for item/clear
 * @param {number} id - SKID, ITID, or 0 to clear
 * @param {number} count - Skill level (ignored for items)
 */
ShortCut.assignSlot = function assignSlot(index, isSkill, id, count) {
	if (index < 0 || index >= 36) {
		return;
	}

	// Clear slot
	if (!id) {
		if (_activeAnimations.has(index)) {
			cancelAnimationFrame(_activeAnimations.get(index));
			_activeAnimations.delete(index);
		}

		const root = ShortCut.getRoot();
		const container = root ? root.querySelector(`.container[data-index="${index}"]`) : null;
		if (container) {
			container.innerHTML = '';
			const hotkey = getHotKeyString(index);
			if (hotkey) {
				container.setAttribute('data-tooltip', hotkey);
			} else {
				container.removeAttribute('data-tooltip');
			}
		}

		if (!_list[index]) {
			_list[index] = {};
		}
		_list[index].isSkill = 0;
		_list[index].ID = 0;
		_list[index].count = 0;
		_list[index].Delay = 0;

		syncMobileIcon(index, null, 0);
		ShortCut.onChange(index, 0, 0, 0);
		return;
	}

	const row = Math.floor(index / 9);

	if (isSkill) {
		if (!SkillInfo[id] || !count) {
			return;
		}
		ShortCut.removeElement(true, id, row, count);
		ShortCut.addElement(index, true, id, count);
		ShortCut.onChange(index, true, id, count);
	} else {
		ShortCut.removeElement(false, id, row);
		ShortCut.addElement(index, false, id, 0);
		ShortCut.onChange(index, false, id, 0);
	}
};

export default UIManager.addComponent(ShortCut);