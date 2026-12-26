/**
 * UI/Components/ItemInfo/ItemInfo.js
 *
 * Item Information
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import DB from 'DB/DBManager.js';
import ItemType from 'DB/Items/ItemType.js';
import EquipLocation from 'DB/Items/EquipmentLocation.js';
import Client from 'Core/Client.js';
import KEYS from 'Controls/KeyEventHandler.js';
import CardIllustration from 'UI/Components/CardIllustration/CardIllustration.js';
import UIManager from 'UI/UIManager.js';
import Mouse from 'Controls/MouseEventHandler.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import Cursor from 'UI/CursorManager.js';
import ItemCompare from 'UI/Components/ItemCompare/ItemCompare.js';
import ItemPreview from 'UI/Components/ItemPreview/ItemPreview.js';
import MakeReadBook from 'UI/Components/MakeReadBook/MakeReadBook.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import htmlText from './ItemInfo.html?raw';
import cssText from './ItemInfo.css?raw';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Entity from 'Renderer/Entity/Entity.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';

/**
 * Create Component
 */
const ItemInfo = new GUIComponent('ItemInfo', cssText);

ItemInfo.render = () => htmlText;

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
 * @let {number} ItemInfo unique id
 */
ItemInfo.uid = -1;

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
 * ItemMoveInfo messages mapping
 */
const MOVE_INFO_MESSAGES = [
	{ key: 'Drop', msgId: 2788 },
	{ key: 'Storage', msgId: 2789 },
	{ key: 'Cart', msgId: 2790 },
	{ key: 'Mail', msgId: 2791 },
	{ key: 'Exchange', msgId: 2792 },
	// 2793 Auction → intentionally skipped
	{ key: 'GuildStorage', msgId: 2794 },
	{ key: 'NPCSale', msgId: 2795 }
];

/**
 * Helper: escape HTML
 */
function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text || '';
	return div.innerHTML;
}

/**
 * Parse a hex or rgb() string to [r, g, b]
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
 * Brighten dark RO color codes (^000000, ^000088, etc.) for high contrast on dark glass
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
 * Apply dark-glass & gold theme to the light-DOM MoveInfo tooltip
 */
function getMoveInfoTooltip() {
	let tooltip = document.getElementById('moveinfo-tooltip');
	if (!tooltip) {
		tooltip = document.createElement('div');
		tooltip.id = 'moveinfo-tooltip';
		document.body.appendChild(tooltip);
	}
	Object.assign(tooltip.style, {
		position: 'fixed',
		pointerEvents: 'none',
		zIndex: '9999',
		padding: '8px 11px',
		borderRadius: '10px',
		background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.97) 0%, rgba(232, 246, 255, 0.96) 100%)',
		backdropFilter: 'none',
		webkitBackdropFilter: 'none',
		border: '1.5px solid #38bdf8',
		boxShadow: '0 10px 24px rgba(8, 47, 73, 0.22)',
		color: '#082f49',
		fontFamily: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
		fontSize: '12.5px',
		lineHeight: '1.5',
		whiteSpace: 'nowrap'
	});
	return tooltip;
}

/**
 * Close any open child comparison / preview windows safely
 */
function closeLinkedWindows() {
	if (ItemCompare && (ItemCompare.__active || ItemCompare.ui)) {
		ItemCompare.remove();
	}
	if (ItemPreview && (ItemPreview.__active || ItemPreview.ui)) {
		ItemPreview.remove();
	}
}

/**
 * Clamp ItemInfo cleanly inside viewport bounds
 */
function clampToViewport() {
	if (!ItemInfo._host) {
		return;
	}
	const rect = ItemInfo._host.getBoundingClientRect();
	const width = rect.width || 344;
	const height = rect.height || 260;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const curLeft = parseInt(ItemInfo._host.style.left, 10);
	const curTop = parseInt(ItemInfo._host.style.top, 10);

	const left = isNaN(curLeft) ? Math.round((viewW - width) * 0.5) : curLeft;
	const top = isNaN(curTop) ? Math.round((viewH - height) * 0.35) : curTop;

	ItemInfo._host.style.left = `${Math.min(Math.max(10, left), Math.max(10, viewW - width - 10))}px`;
	ItemInfo._host.style.top = `${Math.min(Math.max(10, top), Math.max(10, viewH - height - 10))}px`;
}

/**
 * Once append to the DOM
 */
ItemInfo.onKeyDown = function onKeyDown(event) {
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host.style.display !== 'none') {
		ItemInfo.hideMoveInfoTooltip();
		ItemInfo.remove();
		closeLinkedWindows();
	}
};

/**
 * Once append
 */
ItemInfo.onAppend = function onAppend() {
	const root = ItemInfo.getRoot();
	const descInner = root.querySelector('.description-inner');
	if (descInner) {
		resize(descInner.offsetHeight + 24);
	}
	clampToViewport();
};

/**
 * Once removed from html
 */
ItemInfo.onRemove = function onRemove() {
	this.uid = -1;
	Renderer.stop(rendering);
	ItemInfo.hideMoveInfoTooltip();
	closeLinkedWindows();
};

/**
 * Initialize UI
 */
ItemInfo.init = function init() {
	const root = ItemInfo.getRoot();

	this._host.style.top = '180px';
	this._host.style.left = '440px';

	// Keep interactive controls and scrollable areas from dragging the window
	root.querySelectorAll('button, .description, .cardlist, .option-container').forEach(el => {
		el.addEventListener('mousedown', e => {
			e.stopPropagation();
		});
	});

	const extendBtn = root.querySelector('.extend');
	if (extendBtn) {
		extendBtn.addEventListener('mousedown', onResize);
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => {
			e.stopImmediatePropagation();
		});
		closeBtn.addEventListener('click', () => {
			this.remove();
			closeLinkedWindows();
		});
	}

	// Ask to see card illustration
	const viewBtn = root.querySelector('.view');
	if (viewBtn) {
		viewBtn.addEventListener('click', () => {
			CardIllustration.append();
			CardIllustration.setCard(this.item);
		});
	}

	this.draggable('.titlebar');
};

/**
 * Bind component
 *
 * @param {object} item
 */
ItemInfo.setItem = function setItem(item) {
	const it = DB.getItemInfo(item.ITID);
	const root = ItemInfo.getRoot();
	const wrapper = root.querySelector('.ItemInfo');
	const cardList = root.querySelector('.cardlist .border');
	const optionContainer = root.querySelector('.option-container');
	const collection = root.querySelector('.collection');

	this.item = it;
	ItemInfo.hideMoveInfoTooltip();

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

	// Grade System badge & accent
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

	const renderDescriptionContent = rawText => {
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

		if (it.moveInfo) {
			const tooltipHtml = buildMoveInfoTooltip(it.moveInfo);
			if (tooltipHtml) {
				const label = document.createElement('span');
				label.textContent = DB.getMessage(2796) || 'Item Restrictions';
				label.className = 'moveinfo-label';
				descInner.appendChild(label);

				const tooltip = getMoveInfoTooltip();

				const positionTooltip = e => {
					const pad = 12;
					const viewW = window.innerWidth;
					const viewH = window.innerHeight;
					let left = e.clientX + 16;
					let top = e.clientY + 6;
					const tw = tooltip.offsetWidth || 180;
					const th = tooltip.offsetHeight || 80;
					if (left + tw + pad > viewW) {
						left = Math.max(pad, e.clientX - tw - 12);
					}
					if (top + th + pad > viewH) {
						top = Math.max(pad, viewH - th - pad);
					}
					tooltip.style.left = `${left}px`;
					tooltip.style.top = `${top}px`;
				};

				label.addEventListener('mouseenter', e => {
					Cursor.setType(Cursor.ACTION.CLICK);
					tooltip.innerHTML = tooltipHtml;
					tooltip.style.display = 'block';
					positionTooltip(e);
				});

				label.addEventListener('mouseleave', () => {
					tooltip.style.display = 'none';
					Cursor.setType(Cursor.ACTION.DEFAULT);
				});

				label.addEventListener('mousemove', positionTooltip);
			}
		}
	};

	if (descInner) {
		if (it._lazyDesc && typeof DB.loadItemDescription === 'function') {
			renderDescriptionContent('Loading description...');
			DB.loadItemDescription(item.ITID, !!item.IsIdentified).then(loadedDesc => {
				if (this._descReqId !== descReqId) return;
				renderDescriptionContent(loadedDesc || '...');
			});
		} else {
			const rawDesc = item.IsIdentified ? it.identifiedDescriptionName : it.unidentifiedDescriptionName;
			renderDescriptionContent(rawDesc);
		}
	}

	updatePreviewButton(item);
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

		case ItemType.ARMOR:
			if (DB.isPetEgg(item.ITID)) {
				hideslots = true;
			}
		// falls through
		case ItemType.WEAPON:
		case ItemType.SHADOWGEAR: {
			if (hideslots || !item.IsIdentified) {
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
	clampToViewport();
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
			const root = ItemInfo.getRoot();
			const slotEl = root.querySelector(`.cardlist .item[data-index="${index}"]`);
			const iconEl = slotEl ? slotEl.querySelector('.icon') : null;
			if (iconEl) {
				iconEl.style.backgroundImage = `url(${data})`;
			}
			if (slotEl) {
				slotEl.addEventListener('contextmenu', e => {
					e.preventDefault();
					e.stopImmediatePropagation();
					ItemInfo.setItem({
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
 * Extend ItemInfo description height smoothly via drag
 */
function onResize(event) {
	event.preventDefault();
	event.stopPropagation();

	const root = ItemInfo.getRoot();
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
	const root = ItemInfo.getRoot();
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
	const root = ItemInfo.getRoot();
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
					console.error('ItemInfo::addEvent() - startBook failed:', e.message);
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

function updatePreviewButton(item) {
	const root = ItemInfo.getRoot();
	const previewAction = root.querySelector('.preview-action');
	const previewButton = root.querySelector('.btn_mounting');
	if (!previewButton) {
		return;
	}

	if (!canPreviewItem(item)) {
		previewButton.style.display = 'none';
		if (previewAction) {
			previewAction.style.display = 'none';
		}
		return;
	}

	if (previewAction) {
		previewAction.style.display = 'block';
	}
	previewButton.style.display = 'inline-flex';

	// Replace listener cleanly without cloning issues
	const newBtn = previewButton.cloneNode(true);
	previewButton.parentNode.replaceChild(newBtn, previewButton);
	newBtn.addEventListener('mousedown', e => e.stopPropagation());
	newBtn.addEventListener('click', e => {
		e.stopImmediatePropagation();
		toggleItemPreview(item);
	});
}

function canPreviewItem(item) {
	if (!item) {
		return false;
	}

	const location = getPreviewLocation(item);
	const previewLocations =
		EquipLocation.HEAD_BOTTOM |
		EquipLocation.HEAD_MID |
		EquipLocation.HEAD_TOP |
		EquipLocation.COSTUME_HEAD_BOTTOM |
		EquipLocation.COSTUME_HEAD_MID |
		EquipLocation.COSTUME_HEAD_TOP |
		EquipLocation.COSTUME_ROBE |
		(EquipLocation.GARMENT || 0);

	if (!(location & previewLocations)) {
		return false;
	}

	const it = DB.getItemInfo(item.ITID);
	return getPreviewSpriteId(item, it) > 0;
}

function getPreviewLocation(item) {
	if ('location' in item) {
		return item.location;
	}

	if ('WearState' in item) {
		return item.WearState;
	}

	if ('WearLocation' in item) {
		return item.WearLocation;
	}

	return 0;
}

function getPreviewSpriteId(item, it) {
	if (item && item.wItemSpriteNumber) {
		return item.wItemSpriteNumber;
	}

	if (it && it.ClassNum) {
		return it.ClassNum;
	}

	return 0;
}

function toggleItemPreview(item) {
	if (
		(ItemPreview.__active || ItemPreview.ui) &&
		ItemPreview._host &&
		ItemPreview._host.style.display !== 'none' &&
		ItemPreview.uid === item.ITID
	) {
		ItemPreview.remove();
		return;
	}

	ItemPreview.append();
	ItemPreview.uid = item.ITID;
	ItemPreview.setItem(item);
}

function eventsBooks() {
	const root = ItemInfo.getRoot();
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
	const root = ItemInfo.getRoot();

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
		const previewAction = root.querySelector('.preview-action');
		if (previewAction) {
			previewAction.insertAdjacentHTML('afterend', validExitElement);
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

/**
 * A function that handles previewing an item.
 *
 * @param {object} pkt - The packet containing information about the item
 * @return {boolean} Indicates success or failure of the preview action
 */
function onItemPreview(pkt) {
	if (pkt) {
		const item = Inventory.getItemByIndex(pkt.index);

		if (!item) {
			return false;
		}

		if (ItemCompare && (ItemCompare.__active || ItemCompare.ui)) {
			ItemCompare.remove();
		}

		if (ItemInfo.uid === item.ITID) {
			ItemInfo.remove();
			closeLinkedWindows();
			return false;
		}

		ItemInfo.append();
		ItemInfo.uid = item.ITID;
		ItemInfo.setItem(item);

		const compareItem = Equipment.isInEquipList(item.location);

		if (compareItem && Inventory.itemcomp) {
			ItemCompare.prepare();
			ItemCompare.append();
			ItemCompare.uid = compareItem.ITID;
			ItemCompare.setItem(compareItem);
		}
	}
}

/**
 * Build moveInfo tooltip html content
 * @param {object} moveInfo
 * @returns {string} html content
 */
function buildMoveInfoTooltip(moveInfo) {
	const lines = [];

	for (const entry of MOVE_INFO_MESSAGES) {
		if (moveInfo[entry.key] === true) {
			lines.push(DB.getMessage(entry.msgId));
		}
	}
	return lines.map(l => `<div>${_escapeHTML(l)}</div>`).join('');
}

/**
 * Cleanup moveInfo tooltip and restore cursor state.
 */
ItemInfo.hideMoveInfoTooltip = function hideMoveInfoTooltip() {
	const tooltip = document.getElementById('moveinfo-tooltip');
	if (tooltip) {
		tooltip.style.display = 'none';
	}
	Cursor.setType(Cursor.ACTION.DEFAULT);
};

ItemInfo.mouseMode = GUIComponent.MouseMode.STOP;
ItemInfo.needFocus = true;

/**
 * Packet Hooks to functions
 */
Network.hookPacket(PACKET.ZC.CHANGE_ITEM_OPTION, onItemPreview);

/**
 * Create component and export it
 */
export default UIManager.addComponent(ItemInfo);