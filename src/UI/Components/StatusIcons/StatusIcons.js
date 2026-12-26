/**
 * UI/Components/StatusIcons/StatusIcons.js
 *
 * Status Icons UI (Compact horizontal mobile bar under BasicInfo)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import StatusTable from 'DB/Status/StatusInfo.js';
import SC from 'DB/Status/StatusConst.js';
import DB from 'DB/DBManager.js';
import Texture from 'Utils/Texture.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import ScreenEffectManager from 'Renderer/ScreenEffectManager.js';
import Session from 'Engine/SessionStorage.js';
import htmlText from './StatusIcons.html?raw';
import cssText from './StatusIcons.css?raw';

/**
 * Create component
 */
const StatusIcons = new GUIComponent('StatusIcons', cssText);

const _siPrefs = Preferences.get(
	'StatusIcons',
	{
		x: null,
		y: null
	},
	1.0
);

let _siDragging = false;
let _siMoved = false;

function applyStatusIconsPos() {
	if (!StatusIcons._host || _siPrefs.x === null || _siPrefs.y === null) {
		return;
	}
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const rect = StatusIcons._host.getBoundingClientRect();
	const w = Math.max(36, rect.width || 120);
	const h = Math.max(32, rect.height || 36);
	const left = Math.max(4, Math.min(viewW - Math.min(w, 120) - 4, Number(_siPrefs.x) || 8));
	const top = Math.max(4, Math.min(viewH - h - 4, Number(_siPrefs.y) || 126));
	StatusIcons._host.style.left = `${Math.round(left)}px`;
	StatusIcons._host.style.top = `${Math.round(top)}px`;
	StatusIcons._host.style.right = 'auto';
	StatusIcons._host.style.bottom = 'auto';
}

function attachStatusDrag(el, item, index) {
	if (!el || el.__siDragBound) return;
	el.__siDragBound = true;
	['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown'].forEach(evt => {
		el.addEventListener(evt, e => e.stopPropagation(), { passive: true });
	});

	let activeId = null;
	let startX = 0;
	let startY = 0;
	let origLeft = 0;
	let origTop = 0;

	el.addEventListener('pointerdown', e => {
		if (e.button !== undefined && e.button !== 0) return;
		activeId = e.pointerId;
		_siDragging = true;
		_siMoved = false;
		const rect = StatusIcons._host.getBoundingClientRect();
		origLeft = rect.left;
		origTop = rect.top;
		startX = e.clientX;
		startY = e.clientY;
		try { el.setPointerCapture(e.pointerId); } catch (_err) {}
		e.stopPropagation();
	});

	el.addEventListener('pointermove', e => {
		if (activeId !== e.pointerId) return;
		const dx = e.clientX - startX;
		const dy = e.clientY - startY;
		if (!_siMoved && Math.hypot(dx, dy) < 6) return;
		_siMoved = true;
		clearTappedTooltip();
		const viewW = Renderer.width || window.innerWidth;
		const viewH = Renderer.height || window.innerHeight;
		const nextLeft = Math.max(4, Math.min(viewW - 44, origLeft + dx));
		const nextTop = Math.max(4, Math.min(viewH - 36, origTop + dy));
		StatusIcons._host.style.left = `${Math.round(nextLeft)}px`;
		StatusIcons._host.style.top = `${Math.round(nextTop)}px`;
		StatusIcons._host.style.right = 'auto';
		StatusIcons._host.style.bottom = 'auto';
		e.stopPropagation();
	});

	const finishStatusDrag = e => {
		if (activeId !== e.pointerId) return;
		activeId = null;
		_siDragging = false;
		try { el.releasePointerCapture(e.pointerId); } catch (_err) {}
		if (_siMoved) {
			const rect = StatusIcons._host.getBoundingClientRect();
			_siPrefs.x = Math.round(rect.left);
			_siPrefs.y = Math.round(rect.top);
			_siPrefs.save();
		} else if (item && _status[index] && StatusTable[index] && StatusTable[index].descript) {
			const wasOpen = _tappedStatus === item;
			clearTappedTooltip();
			if (!wasOpen) {
				_tappedStatus = item;
				el.classList.add('is-open');
				updateStatusTime(item, Renderer.tick);
				_tapCloseTimer = setTimeout(clearTappedTooltip, 3500);
			}
		}
	};
	el.addEventListener('pointerup', finishStatusDrag);
	el.addEventListener('pointercancel', finishStatusDrag);
}

StatusIcons.render = () => htmlText;

/**
 * Mouse can cross this UI
 */
StatusIcons.mouseMode = GUIComponent.MouseMode.CROSS;

/**
 * @var {boolean} do not focus this UI
 */
StatusIcons.needFocus = false;

/**
 * @var {Object} status map by id, plus flat list for staggered iteration
 */
let _status = {};
const _activeStatuses = new Map();
const _statusList = [];
let _cursor = 0;
let _hoveredStatus = null;
let _tappedStatus = null;
let _tapCloseTimer = null;

/**
 * @var {int} render wait time (ms per icon) and max icons checked per frame
 */
const _render_time = 500;
const MAX_PER_FRAME = 10;

const TKM_ICON_OVERRIDE = {
	[SC.ASPERSIO]: 'i_p_SAINT.tga',
	[SC.PROPERTYFIRE]: 'i_p_FIRE.tga',
	[SC.PROPERTYWATER]: 'i_p_WATER.tga',
	[SC.PROPERTYWIND]: 'i_p_WIND.tga',
	[SC.PROPERTYGROUND]: 'i_p_EARTH.tga',
	[SC.PROPERTYDARK]: 'i_p_DARK.tga',
	[SC.PROPERTYTELEKINESIS]: 'i_p_TELE.tga'
};

function clearTappedTooltip() {
	if (_tapCloseTimer) {
		clearTimeout(_tapCloseTimer);
		_tapCloseTimer = null;
	}
	if (_tappedStatus && _tappedStatus.element) {
		_tappedStatus.element.classList.remove('is-open');
	}
	_tappedStatus = null;
}

/**
 * Start rendering icons
 */
StatusIcons.onAppend = function onAppend() {
	SafariSafeMode.applyShadowClasses(this.getRoot());
	applyStatusIconsPos();
	if (!StatusIcons._resizeBound) {
		StatusIcons._resizeBound = true;
		window.addEventListener('resize', () => {
			if (StatusIcons._host && StatusIcons._host.isConnected) {
				applyStatusIconsPos();
			}
		});
	}
	Renderer.render(rendering);
};

/**
 * Stop rendering icons
 */
StatusIcons.onRemove = function onRemove() {
	clearTappedTooltip();
	Renderer.stop(rendering);
};

/**
 * Clean up component
 */
StatusIcons.clean = function clean() {
	clearTappedTooltip();
	const root = StatusIcons.getRoot();
	const container = root.querySelector('#StatusIcons');
	if (container) {
		container.innerHTML = '';
	}
	_status = {};
	_activeStatuses.clear();
	_statusList.length = 0;
	_cursor = 0;
	_hoveredStatus = null;
	ScreenEffectManager.clean();
};

/**
 * Update icon on screen
 *
 * @param {number} status id
 * @param {number} enable/disable
 * @param {number} life time
 */
StatusIcons.update = function update(index, state, life) {
	// Not in DB, no icons...
	if (!state && (!life || life <= 0)) {
		_activeStatuses.delete(index);
	} else {
		_activeStatuses.set(index, life === 9999 || !life ? Infinity : Renderer.tick + life);
	}
	if (!(index in StatusTable) || !StatusTable[index].icon) {
		return;
	}

	// Remove it
	if (!state && (!life || life <= 0)) {
		removeElementIndex(index);
		return;
	}

	// Initialize slot
	if (!(index in _status)) {
		createElement(index);
	}

	// Save tick for progressbar
	_status[index].start = Renderer.tick;
	_status[index].end = Renderer.tick + life;

	// 9999 means Infinity in official client
	if (life === 9999) {
		_status[index].end = Infinity;
	}

	// Force canvas/tooltip refresh when a status duration is updated
	_status[index]._lastStep = -1;
	_status[index]._lastColor = null;
	_status[index]._lastText = null;
	_status[index]._lastShortTime = null;

	// Image already loaded
	if (_status[index].img) {
		if (TKM_ICON_OVERRIDE[index]) {
			const isTKM = Session.Entity && DB.isTaeKwon(Session.Entity._job);
			const wantVariant = (isTKM && TKM_ICON_OVERRIDE[index]) || null;
			if (_status[index].tkmVariant !== wantVariant) {
				_status[index].img = null;
				_status[index]._iconDrawn = false;
			} else {
				return;
			}
		} else {
			return;
		}
	}

	loadStatusIcon(index);

	ScreenEffectManager.parseStatus(index);
};

function loadStatusIcon(index) {
	const isTKM = Session.Entity && DB.isTaeKwon(Session.Entity._job);
	const tkmVariant = (isTKM && TKM_ICON_OVERRIDE[index]) || null;
	const iconName = tkmVariant || StatusTable[index].icon;
	_status[index].tkmVariant = tkmVariant;
	Client.loadFile(`data/texture/effect/${iconName}`, data => {
		Texture.load(data, function () {
			if (_status[index] && !_status[index].img) {
				addResizedStatusIcon(this, index);
			}
		});
	});
}

function addResizedStatusIcon(img, index) {
	if (!_status[index]) {
		return;
	}

	if (img.width < 33 && img.height < 33) {
		_status[index].img = img;
		addElement(_status[index].element);
		return;
	}

	const canvas = document.createElement('canvas');
	canvas.width = 32;
	canvas.height = 32;
	const ctx = canvas.getContext('2d');

	ctx.save();
	ctx.translate(0, 32);
	ctx.scale(1, -1); // flip vertical (official client does)

	const scale = Math.min(32 / img.width, 32 / img.height);
	const width = img.width * scale;
	const height = img.height * scale;
	const x = (32 - width) / 2;
	const y = (32 - height) / 2;

	ctx.drawImage(img, x, y, width, height);
	ctx.restore();

	const resizedImg = new Image();
	resizedImg.src = canvas.toDataURL();
	resizedImg.onload = () => {
		if (!_status[index]) {
			return;
		}
		_status[index].img = resizedImg;
		addElement(_status[index].element);
	};
}

/**
 * Remove an element from list and DOM
 *
 * @param {number} index
 */
function removeElementIndex(index) {
	if (!(index in _status)) {
		return;
	}

	const item = _status[index];
	const element = item.element;

	if (element && element.parentNode) {
		element.parentNode.removeChild(element);
	}

	if (_hoveredStatus === item) {
		_hoveredStatus = null;
	}
	if (_tappedStatus === item) {
		clearTappedTooltip();
	}

	const listIdx = _statusList.indexOf(item);
	if (listIdx !== -1) {
		_statusList.splice(listIdx, 1);
		if (_cursor > listIdx) {
			_cursor--;
		}
	}

	ScreenEffectManager.cleanStatusEffect(index);

	delete _status[index];
}

/**
 * Create an element
 *
 * @param {number} index
 */
function createElement(index) {
	const state = document.createElement('div');
	state.className = 'state';

	const canvas = document.createElement('canvas');
	canvas.width = 32;
	canvas.height = 32;

	const pie = document.createElement('div');
	pie.className = 'pie';
	pie.style.display = 'none';

	const shortTime = document.createElement('div');
	shortTime.className = 'short-time';

	state.appendChild(canvas);
	state.appendChild(pie);
	state.appendChild(shortTime);

	const item = {};
	_status[index] = item;
	_statusList.push(item);
	item.element = state;
	item.ctx = canvas.getContext('2d');
	item.pie = pie;
	item.shortTime = shortTime;
	item._iconDrawn = false;
	item._lastCheck = 0;
	item._lastStep = -1;
	item._lastColor = null;
	item._lastText = null;
	item._lastShortTime = null;
	item._hovered = false;

	// Add description tooltip (hover on desktop, tap-to-inspect on mobile)
	if (StatusTable[index].descript) {
		const info = document.createElement('div');
		info.className = 'description';

		const lines = StatusTable[index].descript;
		const count = lines.length;

		for (let i = 0; i < count; ++i) {
			const line = document.createElement('div');
			line.textContent = lines[i][0];

			if (lines[i][1]) {
				line.style.color = lines[i][1];
			}

			line.innerHTML = line.innerHTML.replace('%s', '<span class="time">0</span>');
			info.appendChild(line);
		}

		const time = info.getElementsByClassName('time');
		if (time.length) {
			item.time = time[0];
			item.timeTick = 0;

			state.addEventListener('mouseenter', () => {
				if (_status[index]) {
					_status[index]._hovered = true;
					_hoveredStatus = _status[index];
					updateStatusTime(_status[index], Renderer.tick);
				}
			});
			state.addEventListener('mouseleave', () => {
				if (_status[index]) {
					_status[index]._hovered = false;
				}
				if (_hoveredStatus === _status[index]) {
					_hoveredStatus = null;
				}
			});
		}

		state.appendChild(info);
	}

	attachStatusDrag(state, item, index);
}

/**
 * Append icon to horizontal flex container
 *
 * @param {HTMLElement} element
 */
function addElement(element) {
	const root = StatusIcons.getRoot();
	const container = root && root.querySelector('#StatusIcons');
	if (container && !element.parentNode) {
		container.appendChild(element);
	}
}

/**
 * Format compact duration badge for the icon bottom (e.g. "45s", "12m", "1h")
 */
function formatShortDuration(remainingMs, isInfinity) {
	if (isInfinity || remainingMs <= 0) {
		return '';
	}
	const secs = (remainingMs / 1000) | 0;
	if (secs < 60) {
		return `${secs}s`;
	}
	const mins = (secs / 60) | 0;
	if (mins < 60) {
		return `${mins}m`;
	}
	return `${(mins / 60) | 0}h`;
}

/**
 * Update the tooltip remaining-time text for a hovered or tapped status icon.
 *
 * @param {object} status
 * @param {number} now
 */
function updateStatusTime(status, now) {
	if (!status.time) {
		return;
	}
	const end = Math.max(now, status.end);
	const tick = ((end - now) / 1000) | 0;
	const seconds = tick % 60;
	const minutes = (tick / 60) | 0;

	const text =
		now >= end || status.end === Infinity
			? ''
			: (minutes ? `${minutes} ${DB.getMessage(1807, 'minute')} ` : '') +
				`${seconds} ${DB.getMessage(1808, 'second')}`;

	if (text !== status._lastText) {
		status._lastText = text;
		status.time.textContent = text;
	}
}

/**
 * Rendering a status icon
 *
 * @param {object} status
 * @param {number} now
 */
function renderStatus(status, now) {
	if (!status.img) {
		return;
	}

	if (!status._iconDrawn) {
		status._iconDrawn = true;
		status.ctx.clearRect(0, 0, 32, 32);
		status.ctx.drawImage(status.img, 0, 0);
	}

	const start = status.start;
	let end = status.end;
	let color, perc;

	if (now > end) {
		end = now;
	}

	const isInfinity = end === Infinity;
	const remaining = isInfinity ? Infinity : end - now;
	const expiring = !isInfinity && remaining < 60000;

	if (expiring) {
		color = 'rgba(255,150,50,0.65)';
		perc = 1 - remaining / 60000;
	} else {
		color = 'rgba(255,255,255,0.55)';
		perc = isInfinity ? 0 : (now - start) / (end - 60000 - start);
	}

	status.element.classList.toggle('is-expiring', expiring);

	const shortStr = formatShortDuration(remaining, isInfinity);
	if (shortStr !== status._lastShortTime) {
		status._lastShortTime = shortStr;
		status.shortTime.textContent = shortStr;
	}

	const step = Math.round(Math.max(0, Math.min(1, perc)) * 64);

	if (step !== status._lastStep || color !== status._lastColor) {
		status._lastStep = step;
		status._lastColor = color;

		if (step <= 0) {
			status.pie.style.display = 'none';
		} else {
			const deg = Math.round((step / 64) * 360);
			status.pie.style.display = '';
			status.pie.style.background = `conic-gradient(${color} ${deg}deg, transparent 0)`;
		}
	}
}

/**
 * Rendering status icons progressbar (staggered across frames for 100+ buffs)
 *
 * @param {number} tick
 */
function rendering(tick) {
	const activeTooltip = _hoveredStatus || _tappedStatus;
	if (activeTooltip && activeTooltip.time && activeTooltip.timeTick + 1000 < tick) {
		activeTooltip.timeTick = tick;
		updateStatusTime(activeTooltip, tick);
	}

	const len = _statusList.length;
	if (!len) {
		return;
	}

	const count = Math.min(len, MAX_PER_FRAME);
	for (let i = 0; i < count; ++i) {
		if (_cursor >= len) {
			_cursor = 0;
		}
		const status = _statusList[_cursor++];
		if (tick - status._lastCheck >= _render_time) {
			status._lastCheck = tick;
			renderStatus(status, tick);
		}
	}
}

/**
 * Create component and return it
 */
/**
 * Check whether a status ID (SC.*) is currently active on the player.
 *
 * @param {number} index
 * @param {number} [minRemainingMs=0]
 * @returns {boolean}
 */
StatusIcons.hasStatus = function hasStatus(index, minRemainingMs = 0) {
	if (index === undefined || index === null || index < 0) {
		return false;
	}
	const end = _activeStatuses.get(index);
	if (end === undefined) {
		return false;
	}
	if (end === Infinity) {
		return true;
	}
	return end - Renderer.tick > minRemainingMs;
};

/**
 * Get remaining duration in ms for a status ID (Infinity if permanent, 0 if inactive).
 */
StatusIcons.getRemainingTime = function getRemainingTime(index) {
	const end = _activeStatuses.get(index);
	if (end === undefined) {
		return 0;
	}
	if (end === Infinity) {
		return Infinity;
	}
	return Math.max(0, end - Renderer.tick);
};

/**
 * Return all currently active status IDs.
 */
StatusIcons.getActiveStatusIds = function getActiveStatusIds() {
	const now = Renderer.tick;
	const active = [];
	_activeStatuses.forEach((end, id) => {
		if (end === Infinity || end > now) {
			active.push(id);
		}
	});
	return active;
};
export default UIManager.addComponent(StatusIcons);