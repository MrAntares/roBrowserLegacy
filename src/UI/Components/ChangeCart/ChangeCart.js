/**
 * UI/Components/ChangeCart/ChangeCart.js
 *
 * Change Cart UI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault, AoShinHo
 */

import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import Entity from 'Renderer/Entity/Entity.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import KEYS from 'Controls/KeyEventHandler.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import htmlText from './ChangeCart.html?raw';
import cssText from './ChangeCart.css?raw';
import whenDrawn from 'UI/WhenDrawn.js';

// Selectable Change Cart IDs (1..9)
const MAX_SELECTABLE_CART = 9;

// Base level thresholds matching official Change Cart unlock rules
const CART_LEVEL_THRESHOLDS = [
	{ id: 1, minLevel: 0 },
	{ id: 2, minLevel: 40 },
	{ id: 3, minLevel: 65 },
	{ id: 4, minLevel: 80 },
	{ id: 5, minLevel: 90 },
	{ id: 6, minLevel: 100 },
	{ id: 7, minLevel: 111 },
	{ id: 8, minLevel: 121 },
	{ id: 9, minLevel: 131 }
];

/**
 * Create Component
 */
const ChangeCart = new GUIComponent('ChangeCart', cssText);

/**
 * Render HTML
 */
ChangeCart.render = () => htmlText;

/**
 * Cached cart sprite/action assets & render helpers
 */
const _carts = {};
const _layerEntity = new Entity();
const _zeroPos = new Uint16Array([0, 0]);
const _canvasEntries = [];
const _drawnIds = new Set();
let _cartDataLoaded = false;

/**
 * Center and clamp the window inside the viewport
 */
function centerWindow() {
	if (!ChangeCart._host) {
		return;
	}
	const rect = ChangeCart._host.getBoundingClientRect();
	const width = rect.width || 348;
	const height = rect.height || 260;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	const left = Math.max(10, Math.round((viewW - width) * 0.5));
	const top = Math.max(10, Math.round((viewH - height) * 0.45));

	ChangeCart._host.style.left = `${left}px`;
	ChangeCart._host.style.top = `${top}px`;
}

/**
 * Start drawing unlocked cart previews cleanly without duplicate loops
 */
function startRender() {
	_drawnIds.clear();
	Renderer.stop(render);
	Renderer.render(render);
}

/**
 * Hide window and stop render loop
 */
function closeWindow() {
	if (ChangeCart._host) {
		ChangeCart._host.style.display = 'none';
	}
	Renderer.stop(render);
}

/**
 * Initialize UI
 */
ChangeCart.init = function init() {
	const root = this.getRoot();
	const carts = root.querySelectorAll('.cart');

	_canvasEntries.length = 0;
	root.querySelectorAll('.canvas').forEach(canvas => {
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.imageSmoothingEnabled = false;
		}
		_canvasEntries.push({
			id: parseInt(canvas.getAttribute('data-id'), 10),
			canvas,
			ctx
		});
	});

	centerWindow();

	const closeBtn = root.querySelector('.titlebar .close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => e.stopPropagation());
		closeBtn.addEventListener('click', closeWindow);
	}

	const cartsContainer = root.querySelector('.carts');
	if (cartsContainer) {
		cartsContainer.addEventListener('mousedown', e => e.stopPropagation());
	}

	this.draggable('.titlebar');

	carts.forEach(el => {
		el.style.display = 'none';
		el.classList.add('event_add_cursor');
		el.addEventListener('click', event => {
			onCart(parseInt(event.currentTarget.getAttribute('data-id'), 10));
		});
	});

	// Fetch cart sprites lazily when first drawn rather than on map load
	whenDrawn(this._host, loadCartData);
};

/**
 * Load Carts assets once
 */
function loadCartData() {
	if (_cartDataLoaded) {
		return;
	}
	_cartDataLoaded = true;

	for (let i = 1; i <= MAX_SELECTABLE_CART; ++i) {
		const path = DB.getCartPath(i);
		if (!path) {
			continue;
		}
		Client.loadFiles([path + '.spr', path + '.act'], (spr, act) => {
			_carts[i] = { spr: spr, act: act };
		});
	}
}

/**
 * Change cart (Change cart packet IDs are not the same as global cart IDs!!)
 */
function onCart(num) {
	if (!Session.Entity || Session.Entity.hasCart == false || num < 1 || num > MAX_SELECTABLE_CART) {
		return;
	}

	const pkt = new PACKET.CZ.REQ_CHANGECART();
	pkt.num = num;
	Network.sendPacket(pkt);
	closeWindow();
}

/**
 * Append to body
 */
ChangeCart.onAppend = function onAppend() {
	this._host.style.display = 'none';
	whenDrawn(this._host, loadCartData);
};

ChangeCart.onChangeCartSkill = function onChangeCartSkill() {
	if (!Session.Entity || Session.Entity.hasCart == false) {
		return;
	}
	let msg = 'Change Cart!!';
	if (ChatRoom.isOpen) {
		msg = 'Close your Room first!!';
		ChatRoom.message(msg);
		return;
	}
	ChatBox.addText(msg, ChatBox.TYPE.PUBLIC | ChatBox.TYPE.SELF, ChatBox.FILTER.PUBLIC_LOG);
	if (Session.Entity) {
		Session.Entity.dialog.set(msg);
	}

	loadCartData();
	this._host.style.display = '';
	updateList(Session.Entity.clevel);
	centerWindow();
	this.focus();
	startRender();
};

ChangeCart.onLevelUp = function onLevelUp(blvl) {
	updateList(blvl);
	if (this._host && this._host.style.display !== 'none') {
		startRender();
	}
};

function updateList(blvl) {
	if (!Session.Entity || Session.Entity.hasCart == false) {
		return;
	}

	const root = ChangeCart.getRoot();
	let unlocked = 0;

	for (let i = 0; i < CART_LEVEL_THRESHOLDS.length; i++) {
		const { id, minLevel } = CART_LEVEL_THRESHOLDS[i];
		const el = root.querySelector(`.cart[data-id='${id}']`);
		const isUnlocked = minLevel === 0 || blvl > minLevel;
		if (el) {
			el.style.display = isUnlocked ? '' : 'none';
		}
		if (isUnlocked) {
			unlocked++;
		}
	}

	const badge = root.querySelector('.unlock-count');
	if (badge) {
		badge.textContent = `${unlocked} / ${MAX_SELECTABLE_CART}`;
	}
}

/**
 * Remove component from HTML and stop rendering
 */
ChangeCart.onRemove = function onRemove() {
	Renderer.stop(render);
	_drawnIds.clear();
};

ChangeCart.onKeyDown = function onKeyDown(event) {
	if (!this._host || this._host.style.display === 'none') {
		return true;
	}
	if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
		closeWindow();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Pick middle idle frame layers from act
 */
function pickLayers(act, actionId) {
	const a = act.actions[actionId];
	if (!a || !a.animations || !a.animations.length) {
		return null;
	}
	return a.animations[(a.animations.length / 2) | 0].layers;
}

/**
 * Draw action to canvas
 */
function drawActionToCanvas(ctx, act, spr, actionId, x, y) {
	const layers = pickLayers(act, actionId);
	if (!layers) {
		return;
	}
	SpriteRenderer.bind2DContext(ctx, x, y);
	for (let i = 0; i < layers.length; i++) {
		_layerEntity.renderLayer(layers[i], spr, spr, 1.0, _zeroPos, false);
	}
}

/**
 * Render visible unlocked carts once their sprite/action assets finish loading,
 * then automatically stop the loop to save CPU/GPU.
 */
function render() {
	let pending = 0;

	for (let i = 0; i < _canvasEntries.length; i++) {
		const entry = _canvasEntries[i];
		const { id, canvas, ctx } = entry;

		// Skip hidden carts
		if (!ctx || canvas.offsetParent === null) {
			continue;
		}

		if (_drawnIds.has(id)) {
			continue;
		}

		const data = _carts[id];
		if (!data || !data.spr || !data.act) {
			pending++;
			continue;
		}

		ctx.clearRect(0, 0, canvas.width, canvas.height);
		drawActionToCanvas(ctx, data.act, data.spr, 0, Math.floor(canvas.width / 2), canvas.height + 10);
		_drawnIds.add(id);
	}

	if (pending === 0) {
		Renderer.stop(render);
	}
}

ChangeCart.mouseMode = GUIComponent.MouseMode.STOP;
ChangeCart.needFocus = true;

/**
 * Create component and export it
 */
export default UIManager.addComponent(ChangeCart);