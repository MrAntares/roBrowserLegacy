/**
 * UI/Components/ItemCompare/ItemCompare.js
 *
 * Item Comparison Information
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import Client from 'Core/Client.js';
import CardIllustration from 'UI/Components/CardIllustration/CardIllustration.js';
import UIManager from 'UI/UIManager.js';
import Mouse from 'Controls/MouseEventHandler.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import MakeReadBook from 'UI/Components/MakeReadBook/MakeReadBook.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import htmlText from './ItemCompare.html?raw';
import cssText from './ItemCompare.css?raw';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Entity from 'Renderer/Entity/Entity.js';

/**
 * @let {Sprite,Action} objects
 */
let _sprite, _action;

/**
 * @let {CanvasRenderingContext2D}
 */
let _ctx;

/**
 * @let {number} type
 */
const _type = 0;

/**
 * @let {number} start tick
 */
const _start = 0;

/**
 * Enchant Grade labels
 */
const GRADE_LABELS = {
	1: 'Grade D',
	2: 'Grade C',
	3: 'Grade B',
	4: 'Grade A'
};

/**
 * Helper: escape HTML
 */
function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text || '';
	return div.innerHTML;
}

/**
 * Parse hex or rgb() color strings into [r, g, b]
 */
function parseRgb(colorStr) {
	if (!colorStr) {
		return null;
	}
	const hexMatch = colorStr.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
	if (hexMatch) {
		let h = hexMatch[1];
		if (h.length === 3) {
			h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
		}
		return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
	}
	const rgbMatch = colorStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
	if (rgbMatch) {
		return [parseInt(rgbMatch[1], 10), parseInt(rgbMatch[2], 10), parseInt(rgbMatch[3], 10)];
	}
	return null;
}

/**
 * Brighten dark RO color tags (^000000, ^000088, etc.) for readability on dark glass
 */
function adaptDescriptionColors(containerEl) {
	if (!containerEl) {
		return;
	}
	const coloredNodes = containerEl.querySelectorAll('[style*="color"], font[color]');
	coloredNodes.forEach(node => {
		const raw = node.style.color || node.getAttribute('color');
		const rgb = parseRgb(raw);
		if (!rgb) {
			return;
		}
		const [r, g, b] = rgb;
		if (r < 25 && g < 25 && b < 25) {
			node.style.color = '#082f49';
			return;
		}
		const lum = 0.299 * r + 0.587 * g + 0.114 * b;
		if (lum > 180) {
			// Darken overly pale RO color codes (yellow/white/cyan) for crisp legibility on light-blue/white
			const factor = Math.max(0.42, 145 / Math.max(181, lum));
			const nr = Math.round(r * factor);
			const ng = Math.round(g * factor);
			const nb = Math.round(b * factor);
			node.style.color = `rgb(${nr}, ${ng}, ${nb})`;
		}
	});
}

/**
 * Position cleanly beside ItemInfo and clamp inside viewport bounds
 */
function positionNextToItemInfo() {
	if (!ItemCompare._host) {
		return;
	}

	const hostRect = ItemCompare._host.getBoundingClientRect();
	const width = hostRect.width || 344;
	const height = hostRect.height || 260;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const gap = 10;

	let top = 180;
	let left = 86;

	if (ItemInfo && ItemInfo._host) {
		const infoRect = ItemInfo._host.getBoundingClientRect();
		const infoTop = infoRect.top || parseInt(ItemInfo._host.style.top, 10) || 180;
		const infoLeft = infoRect.left || parseInt(ItemInfo._host.style.left, 10) || 440;
		const infoWidth = infoRect.width || 344;

		top = infoTop;
		left = infoLeft - width - gap;

		// Flip to the right of ItemInfo if there is not enough room on the left
		if (left < 10 && infoLeft + infoWidth + gap + width + 10 <= viewW) {
			left = infoLeft + infoWidth + gap;
		}
	}

	left = Math.min(Math.max(10, left), Math.max(10, viewW - width - 10));
	top = Math.min(Math.max(10, top), Math.max(10, viewH - height - 10));

	ItemCompare._host.style.top = `${Math.round(top)}px`;
	ItemCompare._host.style.left = `${Math.round(left)}px`;
}

/**
 * Create Component
 */
const ItemCompare = new GUIComponent('ItemCompare', cssText);

ItemCompare.render = () => htmlText;

/**
 * @let {number} ItemCompare unique id
 */
ItemCompare.uid = -1;

/**
 * Once append
 */
ItemCompare.onAppend = function onAppend() {
	const root = ItemCompare.getRoot();
	const descInner = root.querySelector('.description-inner');
	if (descInner) {
		resize(descInner.offsetHeight + 24);
	}
	positionNextToItemInfo();
};

/**
 * Once removed from html
 */
ItemCompare.onRemove = function onRemove() {
	this.uid = -1;
	Renderer.stop(rendering);
};

/**
 * Initialize UI
 */
ItemCompare.init = function init() {
	const root = ItemCompare.getRoot();

	this._host.style.top = '180px';
	this._host.style.left = '86px';

	// Keep scrollable areas and buttons from accidentally dragging the window
	root.querySelectorAll('button, .description, .cardlist, .option-container').forEach(el => {
		el.addEventListener('mousedown', e => {
			e.stopPropagation();
		});
	});

	const extendBtn = root.querySelector('.extend');
	if (extendBtn) {
		extendBtn.addEventListener('mousedown', onResize);
	}

	// Ask to see card illustration
	const viewBtn = root.querySelector('.view');
	if (viewBtn) {
		viewBtn.addEventListener('click', () => {
			CardIllustration.append();
			CardIllustration.setCard(this.item);
		});
	}

	// Link drag handle to ItemInfo's titlebar so both panels move together
	const itemInfoRoot = ItemInfo.getRoot();
	const itemInfoHandle = itemInfoRoot
		? itemInfoRoot.querySelector('.titlebar') || itemInfoRoot.querySelector('.title')
		: null;
	this.draggable(itemInfoHandle || '.titlebar');
};

/**
 * Bind component
 *
 * @param {object} item
 */
ItemCompare.setItem = function setItem(item) {
	const it = DB.getItemInfo(item.ITID);
	const root = ItemCompare.getRoot();
	const wrapper = root.querySelector('.ItemCompare');
	const cardList = root.querySelector('.cardlist .border');
	const optionContainer = root.querySelector('.option-container');
	const collection = root.querySelector('.collection');

	this.item = it;

	if (collection) {
		collection.style.backgroundImage = '';
	}

	Client.loadFile(
		DB.INTERFACE_PATH +
			'collection/' +
			(item.IsIdentified ? it.identifiedResourceName : it.unidentifiedResourceName) +
			'.bmp',
		data => {
			if (collection) {
				collection.style.backgroundImage = `url(${data})`;
			}
		}
	);

	const itemName = DB.getItemName(item, { showItemOptions: false });

	// Damaged status
	const title = root.querySelector('.title');
	if (title) {
		title.classList.toggle('damaged', !!item.IsDamaged);
		title.textContent = itemName;
		title.title = itemName;
	}

	// Enchant Grade badge & border accent
	const gradeBadge = root.querySelector('.grade-badge');
	const grade = item.enchantgrade || 0;
	if (wrapper) {
		if (grade > 0) {
			wrapper.setAttribute('data-grade', String(grade));
		} else {
			wrapper.removeAttribute('data-grade');
		}
	}
	if (gradeBadge) {
		gradeBadge.textContent = GRADE_LABELS[grade] || '';
	}

	// Random Options
	if (item.Options && item.IsIdentified && optionContainer) {
		optionContainer.innerHTML = '';
		let optCount = 0;

		for (let i = 1; i <= 5; i++) {
			if (item.Options[i] && item.Options[i].index > 0) {
				const randomOptionName = DB.getOptionName(item.Options[i].index);
				const formattedOpt = _escapeHTML(
					randomOptionName.replace('%d', item.Options[i].value).replace('%%', '%')
				);
				optionContainer.insertAdjacentHTML(
					'beforeend',
					`<div class="optionlist"><div class="border">${formattedOpt}</div></div>`
				);
				optCount++;
			}
		}
		optionContainer.style.display = optCount > 0 ? 'flex' : 'none';
	} else if (optionContainer) {
		optionContainer.innerHTML = '';
		optionContainer.style.display = 'none';
	}

	// Description (supports both eager Lua descriptions and low-RAM lazy JSON shards)
	const descInner = root.querySelector('.description-inner');
	this._descReqId = (this._descReqId || 0) + 1;
	const descReqId = this._descReqId;

	const renderCompareDesc = rawText => {
		if (!descInner) return;
		descInner.innerHTML = DB.formatMsgToHtml(_escapeHTML(rawText || ''));
		adaptDescriptionColors(descInner);

		if (item.HireExpireDate) {
			const dateText = DB.formatUnixDate(item.HireExpireDate);
			let msg = DB.getMessage(1255).replace('%s', dateText);
			msg = DB.formatMsgToHtml(msg);

			const div = document.createElement('div');
			div.className = 'hire-expire';
			div.innerHTML = msg;
			adaptDescriptionColors(div);
			descInner.insertBefore(div, descInner.firstChild);
		}
	};

	if (descInner) {
		if (it._lazyDesc && typeof DB.loadItemDescription === 'function') {
			renderCompareDesc('Loading description...');
			DB.loadItemDescription(item.ITID, !!item.IsIdentified).then(loadedDesc => {
				if (this._descReqId !== descReqId) return;
				renderCompareDesc(loadedDesc || '...');
			});
		} else {
			const rawDesc = item.IsIdentified ? it.identifiedDescriptionName : it.unidentifiedDescriptionName;
			renderCompareDesc(rawDesc);
		}
	}

	// Add view button (for cards) / book controls
	addEvent(item);

	// Card Slots
	let hideslots = false;
	if (item.slot) {
		switch (item.slot['card1']) {
			case 0x00ff: // FORGE
			case 0x00fe: // CREATE
			case 0xff00: // PET
				hideslots = true;
				break;
		}
		if (item.slot['card4'] === 0x1) {
			// BELOVED PET
			hideslots = true;
		}
	}

	const cardListParent = cardList ? cardList.parentElement : null;

	switch (item.type) {
		default:
			if (cardListParent) {
				cardListParent.style.display = 'none';
			}
			break;

		case ItemType.WEAPON:
		case ItemType.ARMOR:
		case ItemType.SHADOWGEAR: {
			if (hideslots || !item.IsIdentified || (item.type === ItemType.ARMOR && item.location === 0)) {
				if (cardListParent) {
					cardListParent.style.display = 'none';
				}
				break;
			}
			const slotCount = it.slotCount || 0;

			if (cardListParent) {
				cardListParent.style.display = 'block';
			}
			if (cardList) {
				cardList.innerHTML = '';
			}

			for (let i = 0; i < 4; ++i) {
				addCard(cardList, (item.slot && item.slot['card' + (i + 1)]) || 0, i, slotCount);
			}
			break;
		}

		case ItemType.PETEGG:
			if (cardListParent) {
				cardListParent.style.display = 'none';
			}
			break;
	}

	if (descInner) {
		resize(descInner.offsetHeight + 24);
	}
	positionNextToItemInfo();
};

/**
 * Add a card into a slot
 *
 * @param {Element} cardList DOM element
 * @param {number} itemId
 * @param {number} index
 * @param {number} slotCount
 */
function addCard(cardList, itemId, index, slotCount) {
	if (!cardList) {
		return;
	}

	const card = DB.getItemInfo(itemId);
	let slotClass = 'slot-disabled';
	let name = '';

	if (itemId && card) {
		slotClass = 'slot-filled';
		name = `<div class="name">${_escapeHTML(card.identifiedDisplayName)}</div>`;
	} else if (index < slotCount) {
		slotClass = 'slot-empty';
	}

	cardList.insertAdjacentHTML(
		'beforeend',
		`<div class="item ${slotClass}" data-index="${index}"><div class="icon"></div>${name}</div>`
	);

	if (itemId && card) {
		const file = 'item/' + card.identifiedResourceName + '.bmp';
		Client.loadFile(DB.INTERFACE_PATH + file, data => {
			const root = ItemCompare.getRoot();
			const slotEl = root.querySelector(`.cardlist .item[data-index="${index}"]`);
			const iconEl = slotEl ? slotEl.querySelector('.icon') : null;
			if (iconEl) {
				iconEl.style.backgroundImage = `url(${data})`;
			}
			if (slotEl) {
				slotEl.addEventListener('contextmenu', e => {
					e.preventDefault();
					e.stopImmediatePropagation();
					ItemCompare.setItem({
						ITID: itemId,
						IsIdentified: true,
						type: 6
					});
				});
			}
		});
	}
}

/**
 * Extend ItemCompare description height smoothly via drag
 */
function onResize(event) {
	event.preventDefault();
	event.stopPropagation();

	const root = ItemCompare.getRoot();
	const desc = root.querySelector('.description');
	if (!desc) {
		return;
	}

	const startY = event.clientY || Mouse.screen.y;
	const startH = desc.offsetHeight;

	const onMouseMove = moveEvt => {
		const curY = moveEvt.clientY || Mouse.screen.y;
		resize(startH + (curY - startY), true);
	};

	const onMouseUp = () => {
		window.removeEventListener('mousemove', onMouseMove);
		window.removeEventListener('mouseup', onMouseUp);
	};

	window.addEventListener('mousemove', onMouseMove);
	window.addEventListener('mouseup', onMouseUp);
}

/**
 * Resize the description box height cleanly
 *
 * @param {number} targetDescHeight
 * @param {boolean} [isManual=false]
 */
function resize(targetDescHeight, isManual = false) {
	const root = ItemCompare.getRoot();
	const description = root.querySelector('.description');
	const descriptionInner = root.querySelector('.description-inner');
	if (!description) {
		return;
	}

	const minHeight = 128;
	const innerH = descriptionInner ? descriptionInner.offsetHeight + 22 : minHeight;
	const cap = isManual ? 460 : 320;
	const maxHeight = Math.max(minHeight, Math.min(innerH, cap));

	let nextHeight = targetDescHeight;
	if (nextHeight < minHeight) {
		nextHeight = minHeight;
	}
	if (nextHeight > maxHeight) {
		nextHeight = maxHeight;
	}

	description.style.height = `${Math.round(nextHeight)}px`;
}

function addEvent(item) {
	const root = ItemCompare.getRoot();
	let event = root.querySelector('.event_view');
	if (!event) {
		validateFieldsExist(event);
		event = root.querySelector('.event_view');
	}
	if (!event) {
		return;
	}

	const viewBtn = event.querySelector('.view');
	if (viewBtn) {
		viewBtn.style.display = 'none';
	}
	event.querySelectorAll('canvas').forEach(c => c.remove());

	Renderer.stop(rendering);

	switch (item.type) {
		case ItemType.CARD:
			if (viewBtn) {
				viewBtn.style.display = 'inline-flex';
			}
			break;
		case ItemType.ETC: {
			const filenameBook = `data/book/${item.ITID}.txt`;
			Client.loadFile(filenameBook, data => {
				try {
					MakeReadBook.startBook(data, item);
				} catch (e) {
					console.error('ItemCompare::addEvent() - startBook failed:', e.message);
				}
				eventsBooks();
			});
			break;
		}
		default:
			if (viewBtn) {
				viewBtn.style.display = 'none';
			}
			break;
	}
}

function eventsBooks() {
	const root = ItemCompare.getRoot();
	const event = root.querySelector('.event_view');
	if (!event) {
		return;
	}

	Client.getFiles(
		['data/sprite/book/\xc3\xa5\xc0\xd0\xb1\xe2.spr', 'data/sprite/book/\xc3\xa5\xc0\xd0\xb1\xe2.act'],
		function (spr, act) {
			try {
				_sprite = new Sprite(spr);
				_action = new Action(act);
			} catch (e) {
				console.error('Book::init() - ' + e.message);
				return;
			}
			const canvas = _sprite.getCanvasFromFrame(0);
			canvas.className = 'book_open event_add_cursor';
			event.appendChild(canvas);

			const bookOpen = root.querySelector('.book_open');
			if (bookOpen) {
				bookOpen.addEventListener('mouseover', e => {
					e.stopImmediatePropagation();
					const overlayOpen = root.querySelector('.overlay_open');
					if (overlayOpen) {
						overlayOpen.style.display = 'block';
					}
				});
				bookOpen.addEventListener('mouseout', e => {
					e.stopImmediatePropagation();
					const overlayOpen = root.querySelector('.overlay_open');
					if (overlayOpen) {
						overlayOpen.style.display = 'none';
					}
				});
				bookOpen.addEventListener('click', e => {
					e.stopImmediatePropagation();
					MakeReadBook.openBook();
				});
			}

			// icon read book
			const readCanvas = document.createElement('canvas');
			readCanvas.width = 21;
			readCanvas.height = 15;
			readCanvas.className = 'book_read event_add_cursor';
			event.appendChild(readCanvas);
			_ctx = readCanvas.getContext('2d');

			const bookRead = root.querySelector('.book_read');
			if (bookRead) {
				bookRead.addEventListener('mouseover', e => {
					e.stopImmediatePropagation();
					const overlayRead = root.querySelector('.overlay_read');
					if (overlayRead) {
						overlayRead.style.display = 'block';
					}
				});
				bookRead.addEventListener('mouseout', e => {
					e.stopImmediatePropagation();
					const overlayRead = root.querySelector('.overlay_read');
					if (overlayRead) {
						overlayRead.style.display = 'none';
					}
				});
				bookRead.addEventListener('click', e => {
					e.stopImmediatePropagation();
					MakeReadBook.highlighter();
				});
			}
			Renderer.render(rendering);
		}
	);
}

/**
 * Rendering animation (reuses single Entity instance to prevent 60 FPS allocations)
 */
const rendering = (function renderingClosure() {
	const position = new Uint16Array([0, 0]);
	let _bookEntity = null;

	return function render() {
		if (!_ctx || !_action || !_sprite) {
			return;
		}
		if (!_bookEntity) {
			_bookEntity = new Entity();
		}

		const action = _action.actions[_type];
		if (!action || !action.animations || !action.animations.length) {
			return;
		}

		const anim = Math.floor((Renderer.tick - _start) / action.delay);
		const animation = action.animations[anim % action.animations.length];

		SpriteRenderer.bind2DContext(_ctx, 10, 25);
		_ctx.clearRect(0, 0, _ctx.canvas.width, _ctx.canvas.height);

		for (let i = 0, count = animation.layers.length; i < count; ++i) {
			_bookEntity.renderLayer(animation.layers[i], _sprite, _sprite, 1.0, position, false);
		}
	};
})();

function validateFieldsExist(event) {
	const root = ItemCompare.getRoot();

	if (!event) {
		const validExitElement =
			'<div class="event_view">' +
			'<button class="view" type="button"><span class="btn-label">Card Art</span></button>' +
			'<span class="overlay_open">' +
			_escapeHTML(DB.getMessage(1294) || 'Read') +
			'</span>' +
			'<span class="overlay_read">' +
			_escapeHTML(DB.getMessage(1295) || 'Auto Read') +
			'</span>' +
			'</div>';
		const frame = root.querySelector('.collection-frame');
		if (frame) {
			frame.insertAdjacentHTML('afterend', validExitElement);
		}
		return false;
	}

	if (!root.querySelector('.overlay_open') && !root.querySelector('.overlay_read')) {
		event.insertAdjacentHTML(
			'beforeend',
			'<span class="overlay_open">' +
				_escapeHTML(DB.getMessage(1294) || 'Read') +
				'</span>' +
				'<span class="overlay_read">' +
				_escapeHTML(DB.getMessage(1295) || 'Auto Read') +
				'</span>'
		);
	}

	if (!event.querySelector('button')) {
		event.insertAdjacentHTML(
			'beforeend',
			'<button class="view" type="button"><span class="btn-label">Card Art</span></button>'
		);
	}

	return true;
}

ItemCompare.mouseMode = GUIComponent.MouseMode.STOP;

/**
 * Create component and export it
 */
export default UIManager.addComponent(ItemCompare);