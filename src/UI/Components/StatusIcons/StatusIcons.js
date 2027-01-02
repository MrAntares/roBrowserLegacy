/**
 * UI/Components/StatusIcons/StatusIcons.js
 *
 * Status Icons UI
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
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ScreenEffectManager from 'Renderer/ScreenEffectManager.js';
import Session from 'Engine/SessionStorage.js';
import htmlText from './StatusIcons.html?raw';
import cssText from './StatusIcons.css?raw';

/**
 * Create component
 */
const StatusIcons = new GUIComponent('StatusIcons', cssText);

StatusIcons.hasScrollbars = false;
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
const _statusList = [];
let _cursor = 0;
let _hoveredStatus = null;
let _cleanGeneration = 0;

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

/**
 * Start rendering icons
 */
StatusIcons.onAppend = function onAppend() {
	Renderer.render(rendering, 'StatusIcons.render');
};

/**
 * Stop rendering icons
 */
StatusIcons.onRemove = function onRemove() {
	Renderer.stop(rendering);
	StatusIcons.clean();
};

/**
 * The statuses shown, as the client keeps them: the
 * converted status column (RagEffect EF_STATUS_STATE) reads them.
 *
 * @return {Array<{id: number, start: number, end: number, total: number}>} end Infinity when it has none
 */
StatusIcons.getActive = function getActive() {
	return Object.keys(_status).map(index => ({
		id: Number(index),
		start: _status[index].start,
		end: _status[index].end,
		total: _status[index].total
	}));
};

/**
 * Clean up component
 */
StatusIcons.clean = function clean() {
	_cleanGeneration++;
	const root = StatusIcons.__loaded ? StatusIcons.getRoot() : null;
	const container = root ? root.querySelector('#StatusIcons') : null;
	if (container) {
		container.innerHTML = '';
	}
	_status = {};
	_statusList.length = 0;
	_cursor = 0;
	_hoveredStatus = null;
	ScreenEffectManager.clean();
};

function getSceneTick() {
	return Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick || Date.now();
}

/**
 * Update icon on screen
 *
 * @param {number} status id
 * @param {number} enable/disable
 * @param {number} life time
 * @param {number} [total] whole duration (MSG_STATE_CHANGE TotalMS), for the client's cooldown clock
 */
StatusIcons.update = function update(index, state, life, total) {
	// Not in DB, no icons...
	if (!(index in StatusTable) || !StatusTable[index].icon) {
		return;
	}

	// Remove it
	if (!state && (!life || life <= 0)) {
		removeElementIndex(index);
		resetElementsPosition();
		return;
	}

	// Intialize slot
	if (!(index in _status)) {
		createElement(index);
	}

	// Save tick for progressbar
	const now = getSceneTick();
	_status[index].start = now;
	_status[index].end = now + life;
	_status[index].total = total > 0 ? total : life;

	// 9999 means Infinity in official client (lol)
	if (life === 9999) {
		_status[index].end = Infinity;
	}

	// Force canvas/tooltip refresh when a status duration is updated
	_status[index]._lastStep = -1;
	_status[index]._lastColor = null;
	_status[index]._lastText = null;

	// Image already loaded.
	//
	// For statuses with a TKM (Warm Wind) icon override, the variant
	// can flip when the player's job changes (e.g. @job from a
	// TaeKwon-tree class to another, or vice versa). The official
	// client also re-resolves the icon path on every status update —
	// so as long as the server re-emits the status (re-cast, refresh
	// scroll), we pick up the new variant. If the buff is held
	// without any re-emit, the cached icon stays, which matches the
	// official client behaviour.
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
	const gen = _cleanGeneration;
	const isTKM = Session.Entity && DB.isTaeKwon(Session.Entity._job);
	const tkmVariant = (isTKM && TKM_ICON_OVERRIDE[index]) || null;
	const iconName = tkmVariant || StatusTable[index].icon;
	_status[index].tkmVariant = tkmVariant;
	Client.loadFile(`data/texture/effect/${iconName}`, data => {
		if (gen !== _cleanGeneration || !_status[index] || _status[index].img) {
			return;
		}
		Texture.load(data, function () {
			if (gen === _cleanGeneration && _status[index] && !_status[index].img) {
				addResizedStatusIcon(this, index, gen);
			}
		});
	});
}

function addResizedStatusIcon(img, index, gen) {
	if (gen !== _cleanGeneration || !_status[index]) {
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
	ctx.translate(0, 32); // Move to left
	ctx.scale(1, -1); // flip vertical  (official client does)

	// resize with scale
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
		if (gen !== _cleanGeneration || !_status[index]) {
			return;
		}
		_status[index].img = resizedImg;
		addElement(_status[index].element);
	};
}

/**
 * Reset elements position.
 *
 * Used when one element is removed.
 */
function resetElementsPosition() {
	const root = StatusIcons.getRoot();
	const elements = root.querySelectorAll('.state');
	const count = elements.length;
	let x = 0;
	let y = 0;

	for (let i = 0; i < count; ++i, y += 36) {
		if (y > Renderer.height - 166) {
			y = 0;
			x += 45;
		}

		const element = elements[i];
		element.style.top = `${y}px`;
		element.style.right = `${x}px`;
	}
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

	state.appendChild(canvas);
	state.appendChild(pie);

	const item = {};
	_status[index] = item;
	_statusList.push(item);
	item.element = state;
	item.ctx = canvas.getContext('2d');
	item.pie = pie;
	item._iconDrawn = false;
	item._lastCheck = 0;
	item._lastStep = -1;
	item._lastColor = null;
	item._lastText = null;
	item._hovered = false;

	// Add description
	if (StatusTable[index].descript) {
		const info = document.createElement('div');
		info.className = 'description';

		const lines = StatusTable[index].descript;
		const count = lines.length;

		for (let i = 0; i < count; ++i) {
			const line = document.createElement('div');
			line.textContent = lines[i][0];

			// Custom color
			if (lines[i][1]) {
				line.style.color = lines[i][1];
			}

			// Time value
			line.innerHTML = line.innerHTML.replace('%s', '<span class="time">0</span>');
			info.appendChild(line);
		}

		const time = info.getElementsByClassName('time');
		if (time.length) {
			_status[index].time = time[0];
			_status[index].timeTick = 0;

			state.addEventListener('mouseenter', () => {
				if (_status[index]) {
					_status[index]._hovered = true;
					_hoveredStatus = _status[index];
					updateStatusTime(_status[index], getSceneTick());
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
}

/**
 * Add element to the list, helper for multi-column
 *
 * @param {CanvasElement}
 */
function addElement(element) {
	const root = StatusIcons.getRoot();
	const elements = root.querySelectorAll('.state');
	const max = ((Renderer.height - 166) / 36) | 0;
	const count = elements.length;
	const x = ((count / max) | 0) * 45;
	const y = (count % max) * 36;

	element.style.top = `${y}px`;
	element.style.right = `${x}px`;

	const container = root.querySelector('#StatusIcons');
	if (container) {
		container.appendChild(element);
	}
}

/**
 * Update the tooltip remaining-time text for a hovered status icon.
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

	if (end < now + 60000) {
		color = 'rgba(255,150,50,0.65)';
		perc = 1 - (end - now) / 60000;
	} else {
		color = 'rgba(255,255,255,0.65)';
		perc = end === Infinity ? 0 : (now - start) / (end - 60000 - start);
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
	const sceneTick = Session.isReplay ? Renderer.sceneTick || Session.getReplayNow(tick) : tick;
	if (_hoveredStatus && _hoveredStatus.time && _hoveredStatus.timeTick + 1000 < sceneTick) {
		_hoveredStatus.timeTick = sceneTick;
		updateStatusTime(_hoveredStatus, sceneTick);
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
		if (sceneTick - status._lastCheck >= _render_time) {
			status._lastCheck = sceneTick;
			renderStatus(status, sceneTick);
		}
	}
}

/**
 * Create component and return it
 */
export default UIManager.addComponent(StatusIcons);
