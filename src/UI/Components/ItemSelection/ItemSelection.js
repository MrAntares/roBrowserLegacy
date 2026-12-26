/**
 * UI/Components/ItemSelection/ItemSelection.js
 *
 * ItemSelection windows
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Client from 'Core/Client.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import 'UI/Elements/Elements.js';
import htmlText from './ItemSelection.html?raw';
import cssText from './ItemSelection.css?raw';

/**
 * Create ItemSelection namespace
 */
const ItemSelection = new GUIComponent('ItemSelection', cssText);

ItemSelection.render = () => htmlText;

/**
 * Sanitize HTML, allowing only whitelisted tags (font, i, b)
 */
function _sanitizeHtml(str) {
	const whitelist = ['font', 'i', 'b'];
	const div = document.createElement('div');
	div.innerHTML = str || '';
	div.querySelectorAll('*').forEach(el => {
		if (!whitelist.includes(el.tagName.toLowerCase())) {
			el.replaceWith(...el.childNodes);
		}
	});
	return div.innerHTML;
}

/**
 * Extract plain text for tooltip display
 */
function _stripHtml(str) {
	const div = document.createElement('div');
	div.innerHTML = str || '';
	return div.textContent || '';
}

/**
 * Center the selection window safely within the viewport
 */
function centerWindow() {
	if (!ItemSelection._host) {
		return;
	}
	const rect = ItemSelection._host.getBoundingClientRect();
	const width = rect.width || 304;
	const height = rect.height || 260;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const left = Math.max(10, Math.round((viewW - width) * 0.5));
	const top = Math.max(10, Math.round((viewH - height) * 0.45));

	ItemSelection._host.style.left = `${left}px`;
	ItemSelection._host.style.top = `${top}px`;
}

/**
 * Cancel selection and close window
 */
function cancelSelection() {
	ItemSelection.index = -1;
	ItemSelection.selectIndex();
}

/**
 * Initialize UI
 */
ItemSelection.init = function init() {
	const root = ItemSelection.getRoot();

	this.list = root.querySelector('.list');
	this.index = -1;

	this.draggable(root.querySelector('.head'));

	// Prevent interactive controls and list scroll from dragging the window
	root.querySelectorAll('button, .list, .bottom').forEach(el => {
		el.addEventListener('mousedown', e => {
			e.stopPropagation();
		});
	});

	// Click Events
	root.querySelector('.ok').addEventListener('click', () => {
		if (ItemSelection.index !== -1) {
			ItemSelection.selectIndex();
		}
	});
	root.querySelector('.cancel').addEventListener('click', cancelSelection);
	root.querySelector('.close-btn').addEventListener('click', cancelSelection);

	// List Events
	const listEl = root.querySelector('.list');
	listEl.addEventListener('dblclick', e => {
		const item = e.target.closest('.item');
		if (item) {
			ItemSelection.setIndex(Math.floor(Number(item.getAttribute('data-index'))));
			ItemSelection.selectIndex();
		}
	});
	listEl.addEventListener('mousedown', e => {
		const item = e.target.closest('.item');
		if (item) {
			ItemSelection.setIndex(Math.floor(Number(item.getAttribute('data-index'))));
		}
	});
};

/**
 * Once append to body
 */
ItemSelection.onAppend = function onAppend() {
	centerWindow();
	this.focus();
};

/**
 * Keyboard navigation (Up/Down to browse, Enter to confirm, Escape to cancel)
 */
ItemSelection.onKeyDown = function onKeyDown(event) {
	if (!this._host || this._host.style.display === 'none') {
		return true;
	}

	const key = event.which;

	if (key === KEYS.ESCAPE || event.key === 'Escape') {
		cancelSelection();
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}

	if (key === KEYS.ENTER || event.key === 'Enter') {
		if (this.index !== -1) {
			this.selectIndex();
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}

	if (key === KEYS.UP || key === KEYS.DOWN || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
		const root = this.getRoot();
		const items = Array.from(root.querySelectorAll('.list .item'));
		if (items.length > 0) {
			const curIdx = items.findIndex(el => Number(el.getAttribute('data-index')) === this.index);
			const dir = key === KEYS.DOWN || event.key === 'ArrowDown' ? 1 : -1;
			const nextIdx = curIdx === -1 ? 0 : (curIdx + dir + items.length) % items.length;
			const nextEl = items[nextIdx];
			if (nextEl) {
				this.setIndex(Math.floor(Number(nextEl.getAttribute('data-index'))));
				nextEl.scrollIntoView({ block: 'nearest' });
			}
		}
		event.preventDefault();
		event.stopImmediatePropagation();
		return false;
	}

	return true;
};

/**
 * Add elements to the list
 *
 * @param {Array} list object to display
 * @param {boolean} [isSkill]
 */
ItemSelection.setList = function setList(list, isSkill) {
	const root = ItemSelection.getRoot();
	const listEl = root.querySelector('.list');
	const okBtn = root.querySelector('.ok');
	listEl.innerHTML = '';

	let firstValidIndex = -1;

	for (let i = 0, count = list.length; i < count; ++i) {
		if (isSkill) {
			if (list[i] > 0 && list[i] in SkillInfo) {
				const item = SkillInfo[list[i]];
				const file = item.Name;
				const name = item.SkillName;
				addElement(DB.INTERFACE_PATH + 'item/' + file + '.bmp', list[i], name);
				if (firstValidIndex === -1) {
					firstValidIndex = list[i];
				}
			}
		} else {
			const item = Inventory.getItemByIndex(list[i]);
			if (item) {
				const it = DB.getItemInfo(item.ITID);
				if (it) {
					const file = item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName;
					const name = DB.getItemName(item, {
						showItemGrade: false,
						showItemSlots: false,
						showItemOptions: false
					});
					addElement(DB.INTERFACE_PATH + 'item/' + file + '.bmp', list[i], name);
					if (firstValidIndex === -1) {
						firstValidIndex = list[i];
					}
				}
			}
		}
	}

	this.index = -1;
	if (firstValidIndex !== -1) {
		this.setIndex(firstValidIndex);
	}
	if (okBtn) {
		okBtn.disabled = firstValidIndex === -1;
	}

	centerWindow();
};

/**
 * Add an element to the list
 *
 * @param {string} url
 * @param {number} index in list
 * @param {string} name element name
 */
function addElement(url, index, name) {
	const root = ItemSelection.getRoot();
	const listEl = root.querySelector('.list');

	const div = document.createElement('div');
	div.className = 'item';
	div.setAttribute('data-index', index);
	div.title = _stripHtml(name);
	div.innerHTML =
		'<div class="icon-slot"><div class="icon"></div></div>' +
		`<span class="name">${_sanitizeHtml(name)}</span>`;
	listEl.appendChild(div);

	const iconEl = div.querySelector('.icon');
	Client.loadFile(url, data => {
		if (iconEl) {
			iconEl.style.backgroundImage = `url(${data})`;
		}
	});
}

/**
 * Change selection
 *
 * @param {number} id in list
 */
ItemSelection.setIndex = function setIndex(id) {
	const root = ItemSelection.getRoot();
	root.querySelectorAll('.list .item.is-selected').forEach(el => {
		el.classList.remove('is-selected');
	});
	const next = root.querySelector(`.list .item[data-index="${id}"]`);
	if (next) {
		next.classList.add('is-selected');
		this.index = id;
	}
};

/**
 * Select an item/skill and fire callback
 */
ItemSelection.selectIndex = function selectIndex() {
	this.onIndexSelected(this.index);
	this.remove();
};

/**
 * Free variables once removed from HTML
 */
ItemSelection.onRemove = function onRemove() {
	this.index = -1;
};

/**
 * Set new window name
 *
 * @param {string} title
 */
ItemSelection.setTitle = function setTitle(title) {
	const root = ItemSelection.getRoot();
	const text = root.querySelector('.head .text');
	if (text) {
		text.textContent = title || 'Select Item';
	}
};

/**
 * Functions to define
 */
ItemSelection.onIndexSelected = function onIndexSelected() {};

ItemSelection.mouseMode = GUIComponent.MouseMode.STOP;
ItemSelection.captureKeyEvents = true;
ItemSelection.needFocus = true;

/**
 * Create component based on view file and export it
 */
export default UIManager.addComponent(ItemSelection);