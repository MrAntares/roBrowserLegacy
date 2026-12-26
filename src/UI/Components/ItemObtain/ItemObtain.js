/**
 * UI/Components/ItemObtain/ItemObtain.js
 *
 * Item Obtain window (when you get an item, a window popup near the announce box)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Events from 'Core/Events.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './ItemObtain.html?raw';
import cssText from './ItemObtain.css?raw';

/**
 * Create component
 */
const ItemObtain = new GUIComponent('ItemObtain', cssText);

ItemObtain.render = () => htmlText;

/**
 * Mouse can cross this UI
 */
ItemObtain.mouseMode = GUIComponent.MouseMode.CROSS;

/**
 * @var {boolean} do not focus this UI
 */
ItemObtain.needFocus = false;

/**
 * Sanitize HTML, allowing only whitelisted tags (font, i, b)
 */
function _sanitizeHtml(str) {
	const whitelist = ['font', 'i', 'b'];
	const div = document.createElement('div');
	div.innerHTML = str;
	div.querySelectorAll('*').forEach(el => {
		if (!whitelist.includes(el.tagName.toLowerCase())) {
			el.replaceWith(...el.childNodes);
		}
	});
	return div.innerHTML;
}

/**
 * Find lowest bottom edge of any visible top-center HUD (e.g. Target HUD / Auto-Hunt badge)
 * so the ItemObtain toast never overlaps it.
 */
function _getTopCenterHudBottom() {
	const viewW = Renderer.width || window.innerWidth || 0;
	const centerX = viewW / 2;
	if (!centerX) {
		return 0;
	}

	const maxHudWidth = viewW * 0.65;
	let maxBottom = 0;

	const inspectEl = node => {
		if (!node || node.id === 'MobileUI' || node.id === 'ItemObtain') {
			return;
		}
		const rect = node.getBoundingClientRect();
		if (
			rect.width < 40 ||
			rect.height < 16 ||
			rect.width > maxHudWidth ||
			rect.height > 150 ||
			rect.top < 0 ||
			rect.top > 140 ||
			rect.bottom <= 0
		) {
			return;
		}
		if (rect.left <= centerX && rect.right >= centerX) {
			const style = getComputedStyle(node);
			if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
				return;
			}
			if (rect.bottom > maxBottom) {
				maxBottom = rect.bottom;
			}
		}
	};

	const all = UIManager && UIManager.components;
	if (all) {
		const entries = all instanceof Map ? Array.from(all.entries()) : Object.entries(all);
		for (let i = 0; i < entries.length; i++) {
			const [name, comp] = entries[i];
			if (!comp || name === 'ItemObtain') {
				continue;
			}
			const ui = typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
			const host = (ui && ui._host) || comp._host;
			if (!host || !host.isConnected || host.style.display === 'none') {
				continue;
			}

			inspectEl(host);

			if (name === 'MobileUI') {
				const root = (typeof ui.getRoot === 'function' && ui.getRoot()) || ui._shadow || host;
				if (root && typeof root.querySelectorAll === 'function') {
					const children = root.querySelectorAll('div, section, header, button.autoHuntBadge, #autoHuntBadge');
					for (let j = 0; j < children.length; j++) {
						inspectEl(children[j]);
					}
				}
			}
		}
	}

	return maxBottom;
}

/**
 * Center horizontally and place cleanly below any visible top-center HUD
 */
function _positionToast(component) {
	if (!component || !component._host) {
		return;
	}
	const root = component.getRoot();
	const el = root && root.querySelector('#ItemObtain');
	const width = el ? el.offsetWidth : 0;
	const topHudBottom = _getTopCenterHudBottom();
	const topPos = topHudBottom > 0 ? Math.min(220, Math.ceil(topHudBottom + 8)) : 56;

	component._host.style.top = `${topPos}px`;
	component._host.style.left = `${(Renderer.width - width) >> 1}px`;
}

/**
 * @var {TimeOut} timer
 */
let _timer = 0;

/**
 * @var {number} time to display
 */
const _life = 5 * 1000;

/**
 * Initialize component
 */
ItemObtain.init = function init() {
	// this._host.style.zIndex = '45'; // Between Interface and Game Announce
};

/**
 * Once append to body
 */
ItemObtain.onAppend = function onAppend() {
	_positionToast(this);
};

/**
 * Once removed from HTML, clean timer
 */
ItemObtain.onRemove = function onRemove() {
	if (_timer) {
		Events.clearTimeout(_timer);
		_timer = 0;
	}
};

/**
 * Timer end, cleaning box
 */
ItemObtain.timeEnd = function timeEnd() {
	this.remove();
};

/**
 * Add item informations
 *
 * @param {object} item
 */
ItemObtain.set = function set(item) {
	const root = this.getRoot();
	const it = DB.getItemInfo(item.ITID);
	const display = DB.getItemName(item, { showItemSlots: false, showItemOptions: false });
	const resource = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;

	this.placeOnTop();

	const content = root.querySelector('.content');
	if (content) {
		content.innerHTML =
			`<img src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" class="item-${item.ITID}" width="24" height="24" />` +
			`<span>${_sanitizeHtml(`${display} ${DB.getMessage(696).replace('%d', item.count || 1)}`)}</span>`;
	}

	_positionToast(this);
	requestAnimationFrame(() => _positionToast(this));

	Client.loadFile(DB.INTERFACE_PATH + 'item/' + resource + '.bmp', url => {
		const img = root.querySelector(`img.item-${item.ITID}`);
		if (img) {
			img.src = url;
		}
	});

	// Start timer
	if (_timer) {
		Events.clearTimeout(_timer);
	}

	_timer = Events.setTimeout(this.timeEnd.bind(this), _life);
};

/**
 * Create component and return it
 */
export default UIManager.addComponent(ItemObtain);