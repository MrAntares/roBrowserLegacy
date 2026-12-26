/**
 * UI/Components/ItemPreview/ItemPreview.js
 *
 * Item preview window (costume/hat/garment)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import EquipLocation from 'DB/Items/EquipmentLocation.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Camera from 'Renderer/Camera.js';
import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './ItemPreview.html?raw';
import cssText from './ItemPreview.css?raw';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Entity from 'Renderer/Entity/Entity.js';

/**
 * Create Component
 */
const ItemPreview = new GUIComponent('ItemPreview', cssText);

/**
 * Render HTML
 */
ItemPreview.render = () => htmlText;

/**
 * @var {CanvasRenderingContext2D}
 */
let _ctx;

/**
 * @var {number} direction
 */
let _direction = 0;

/**
 * @var {number} preview location bitmask
 */
let _previewLocation = 0;

/**
 * @var {number} preview sprite id
 */
let _previewSpriteId = 0;

/**
 * @var {boolean} render state
 */
let _rendering = false;

/**
 * @var {boolean} whether preview item is temporarily unequipped
 */
let _remove = false;

/**
 * @var {Entity|null} cached preview entity to avoid 60 FPS reallocations
 */
let _previewEntity = null;

/**
 * @var {string} last synced appearance key
 */
let _lastAppearanceKey = '';

/**
 * @var {boolean} forces preview entity sync on next frame
 */
let _dirty = true;

/**
 * @var {number} ItemPreview unique id
 */
ItemPreview.uid = -1;

/**
 * Sync toggle button visual state
 */
function syncToggleButton() {
	const root = ItemPreview.getRoot();
	if (!root) {
		return;
	}
	const resetBtn = root.querySelector('.reset');
	if (resetBtn) {
		resetBtn.classList.toggle('is-removed', _remove);
	}
}

/**
 * Position cleanly beside ItemInfo and clamp inside viewport
 */
function positionWindow() {
	if (!ItemPreview._host) {
		return;
	}

	const hostRect = ItemPreview._host.getBoundingClientRect();
	const hostWidth = hostRect.width || 216;
	const hostHeight = hostRect.height || 276;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	let left = Math.round((viewW - hostWidth) * 0.5);
	let top = Math.round((viewH - hostHeight) * 0.4);

	if (ItemInfo && ItemInfo._host) {
		const infoRect = ItemInfo._host.getBoundingClientRect();
		if (infoRect.width > 0) {
			left = infoRect.left + infoRect.width + 10;
			top = infoRect.top;
			if (left + hostWidth + 10 > viewW) {
				left = infoRect.left - hostWidth - 10;
			}
		}
	} else if (ItemInfo && ItemInfo.ui) {
		const itemInfoPosition = ItemInfo.ui.offset();
		const itemInfoWidth = ItemInfo.ui.width();
		left = itemInfoPosition.left + itemInfoWidth + 10;
		top = itemInfoPosition.top;
		if (left + hostWidth + 10 > viewW) {
			left = itemInfoPosition.left - hostWidth - 10;
		}
	}

	left = Math.min(Math.max(10, left), Math.max(10, viewW - hostWidth - 10));
	top = Math.min(Math.max(10, top), Math.max(10, viewH - hostHeight - 10));

	ItemPreview._host.style.top = `${Math.round(top)}px`;
	ItemPreview._host.style.left = `${Math.round(left)}px`;
}

/**
 * Initialize UI
 */
ItemPreview.init = function init() {
	const root = this.getRoot();
	const canvas = root.querySelector('canvas');

	_ctx = canvas.getContext('2d');
	if (_ctx) {
		_ctx.imageSmoothingEnabled = false;
	}

	// Prevent controls and stage from triggering window drag
	root.querySelectorAll('button, .preview-stage').forEach(el => {
		el.addEventListener('mousedown', event => {
			event.stopPropagation();
		});
	});

	root.querySelector('.close').addEventListener('click', () => {
		ItemPreview.remove();
	});

	root.querySelector('.rot_left').addEventListener('click', event => {
		event.stopImmediatePropagation();
		rotatePreview(1);
	});

	root.querySelector('.rot_right').addEventListener('click', event => {
		event.stopImmediatePropagation();
		rotatePreview(-1);
	});

	root.querySelector('.reset').addEventListener('click', event => {
		event.stopImmediatePropagation();
		resetPreview();
	});

	// Drag horizontally on the preview stage to rotate character (mouse & touch)
	const stage = root.querySelector('.preview-stage');
	if (stage) {
		let dragActive = false;
		let lastX = 0;

		const onPointerDown = clientX => {
			dragActive = true;
			lastX = clientX;
			stage.classList.add('is-dragging');
		};

		const onPointerMove = clientX => {
			if (!dragActive) {
				return;
			}
			const dx = clientX - lastX;
			if (Math.abs(dx) >= 22) {
				rotatePreview(dx > 0 ? -1 : 1);
				lastX = clientX;
			}
		};

		const onPointerEnd = () => {
			if (!dragActive) {
				return;
			}
			dragActive = false;
			stage.classList.remove('is-dragging');
		};

		stage.addEventListener('mousedown', e => {
			if (e.button === 0) {
				onPointerDown(e.clientX);
			}
		});
		window.addEventListener('mousemove', e => onPointerMove(e.clientX));
		window.addEventListener('mouseup', onPointerEnd);

		stage.addEventListener(
			'touchstart',
			e => {
				if (e.touches && e.touches.length === 1) {
					onPointerDown(e.touches[0].clientX);
				}
			},
			{ passive: true }
		);
		stage.addEventListener(
			'touchmove',
			e => {
				if (e.touches && e.touches.length === 1) {
					onPointerMove(e.touches[0].clientX);
				}
			},
			{ passive: true }
		);
		stage.addEventListener('touchend', onPointerEnd);
		stage.addEventListener('touchcancel', onPointerEnd);
	}

	this.draggable('.titlebar');
};

/**
 * Once append
 */
ItemPreview.onAppend = function onAppend() {
	positionWindow();
	syncToggleButton();

	if (!_rendering) {
		Renderer.render(renderPreview);
		_rendering = true;
	}
};

/**
 * Once removed from html
 */
ItemPreview.onRemove = function onRemove() {
	this.uid = -1;
	_previewLocation = 0;
	_previewSpriteId = 0;
	_direction = 0;
	_remove = false;
	_dirty = true;
	_lastAppearanceKey = '';
	syncToggleButton();

	if (_rendering) {
		Renderer.stop(renderPreview);
		_rendering = false;
	}
};

/**
 * Bind component
 *
 * @param {object} item
 */
ItemPreview.setItem = function setItem(item) {
	const it = DB.getItemInfo(item.ITID);

	this.item = item;
	_previewLocation = getItemLocation(item);
	_previewSpriteId = getPreviewSpriteId(item, it);
	_direction = 0;
	_remove = false;
	_dirty = true;

	const root = this.getRoot();
	if (root) {
		const nameEl = root.querySelector('.item-name');
		if (nameEl) {
			nameEl.textContent = (it && it.identifiedDisplayName) || '';
		}
	}
	syncToggleButton();
};

/**
 * Rotate preview direction
 *
 * @param {number} delta
 */
function rotatePreview(delta) {
	_direction = (_direction + delta + 8) % 8;
}

/**
 * Toggle preview item on/off and reset direction
 */
function resetPreview() {
	_remove = !_remove;
	_direction = 0;
	_dirty = true;
	syncToggleButton();
}

/**
 * Get preview item location
 *
 * @param {object} item
 * @returns {number}
 */
function getItemLocation(item) {
	if (!item) {
		return 0;
	}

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

/**
 * Get preview sprite id
 *
 * @param {object} item
 * @param {object} it
 * @returns {number}
 */
function getPreviewSpriteId(item, it) {
	if (item && item.wItemSpriteNumber) {
		return item.wItemSpriteNumber;
	}

	if (it && it.ClassNum) {
		return it.ClassNum;
	}

	return 0;
}

/**
 * Rendering character
 */
const renderPreview = (function renderPreviewClosure() {
	const _cleanColor = new Float32Array([1.0, 1.0, 1.0, 1.0]);
	const _savedColor = new Float32Array(4);
	const _animation = {
		tick: 0,
		frame: 0,
		repeat: true,
		play: true,
		next: false,
		delay: 0,
		save: false
	};

	return function render() {
		if (!_ctx) {
			return;
		}

		_ctx.clearRect(0, 0, _ctx.canvas.width, _ctx.canvas.height);

		if (!_previewSpriteId || !_previewLocation || !Session.Entity) {
			return;
		}

		const ent = Session.Entity;
		const appearanceKey = `${ent.GID}|${ent.job}|${ent.sex}|${ent.head}|${ent.headpalette}|${ent.bodypalette}|${ent.accessory}|${ent.accessory2}|${ent.accessory3}|${ent.robe}|${_previewLocation}|${_previewSpriteId}|${_remove}`;

		if (!_previewEntity) {
			_previewEntity = new Entity();
			_dirty = true;
		}

		if (_dirty || appearanceKey !== _lastAppearanceKey) {
			_previewEntity.set({
				GID: ent.GID + '_PREVIEW',
				objecttype: _previewEntity.constructor.TYPE_PC,
				job: ent.job,
				sex: ent.sex,
				name: '',
				hideShadow: true,
				head: ent.head,
				headpalette: ent.headpalette,
				bodypalette: ent.bodypalette,
				accessory: ent.accessory,
				accessory2: ent.accessory2,
				accessory3: ent.accessory3,
				robe: ent.robe
			});

			if (!_remove) {
				applyPreviewItem(_previewEntity);
			}

			_lastAppearanceKey = appearanceKey;
			_dirty = false;
		}

		_savedColor.set(_previewEntity.effectColor);
		_previewEntity.effectColor.set(_cleanColor);

		// Preserve global camera direction while drawing 2D preview
		const savedCamDir = Camera.direction;
		Camera.direction = 0;
		_previewEntity.direction = _direction;
		_previewEntity.headDir = 0;
		_previewEntity.action = _previewEntity.ACTION.IDLE;
		_previewEntity.animation = _animation;

		SpriteRenderer.bind2DContext(_ctx, Math.floor(_ctx.canvas.width / 2), _ctx.canvas.height - 22);
		_previewEntity.renderEntity(_ctx);

		Camera.direction = savedCamDir;
		_previewEntity.effectColor.set(_savedColor);
	};
})();

/**
 * Apply preview item to entity
 *
 * @param {object} entity
 */
function applyPreviewItem(entity) {
	if (_previewLocation & (EquipLocation.HEAD_BOTTOM | EquipLocation.COSTUME_HEAD_BOTTOM)) {
		entity.accessory = _previewSpriteId;
	}
	if (_previewLocation & (EquipLocation.HEAD_MID | EquipLocation.COSTUME_HEAD_MID)) {
		entity.accessory3 = _previewSpriteId;
	}
	if (_previewLocation & (EquipLocation.HEAD_TOP | EquipLocation.COSTUME_HEAD_TOP)) {
		entity.accessory2 = _previewSpriteId;
	}

	const robeMask = EquipLocation.COSTUME_ROBE | (EquipLocation.GARMENT || 0);
	if (_previewLocation & robeMask) {
		entity.robe = _previewSpriteId;
	}
}

ItemPreview.mouseMode = GUIComponent.MouseMode.STOP;
ItemPreview.needFocus = true;

/**
 * Create component and export it
 */
export default UIManager.addComponent(ItemPreview);