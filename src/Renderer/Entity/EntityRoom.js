/**
 * Renderer/Entity/EntityRoom.js
 *
 * Shop / Chat room above entity's head
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import glMatrix from 'Utils/gl-matrix.js';
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import Mouse from 'Controls/MouseEventHandler.js';
import EntityRoom from 'UI/Components/EntityRoom/EntityRoom.js';

/**
 * Private methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);

/** Fixed width of .EntityRoom host in EntityRoom.css (:host { width: 140px }) */
const ROOM_HALF_WIDTH = 70;

/** Bounded pool of detached EntityRoom GUIComponent nodes to avoid repeated Shadow DOM creation */
const MAX_NODE_POOL = 128;
const _nodePool = [];

/**
 * Room class — vending shop / buying store / chatroom icon & title above entity head
 *
 * @class Room
 * @property {Entity} owner Owner entity reference
 * @property {string} text Room text content
 * @property {boolean} display Whether room sign is visible
 * @property {HTMLElement|null} node DOM element node for the sign
 * @property {number} type Room type (SELL_SHOP, BUY_SHOP, PUBLIC_CHAT, PRIVATE_CHAT)
 * @property {number} id Room ID / GID
 * @property {string} title Room title text
 * @property {number} count Member / item count
 * @property {number} maxcount Maximum allowed members / items
 */
export class Room {
	/**
	 * Constants
	 */
	static Type = {
		SELL_SHOP: 0,
		BUY_SHOP: 1,
		PUBLIC_CHAT: 2,
		PRIVATE_CHAT: 3
	};

	/**
	 * g_session.storeSearchOwnerAid: the vendor the store search pointed
	 * to, whose shop title is drawn yellow (UIMerchantShopTitle::Paint)
	 */
	static highlightedAID = -1;

	/**
	 * @Constructor Room
	 */
	constructor(owner) {
		this.owner = owner;
		this.text = '';
		this.display = false;
		this.node = null;
		this.type = Room.Type.BUY_SHOP;
		this.id = 0;
		this.title = '';
		this.count = 0;
		this.limit = 0;
		this._lastX = NaN;
		this._lastY = NaN;
		this._gen = 0;
	}

	/**
	 * Create a room
	 *
	 * @param {string} room title
	 * @param {id} target id
	 * @param {const} Room.Type constant
	 * @param {bool} is clickable ?
	 */
	create(title, id, type, clickable) {
		const self = this;
		const gen = ++this._gen;
		this._lastX = NaN;
		this._lastY = NaN;

		function init() {
			let filename = 'chat_open';

			switch (type) {
				case Room.Type.PUBLIC_CHAT:
					filename = 'chat_open';
					break;
				case Room.Type.SELL_SHOP:
					filename = 'buyingshop';
					break;
				case Room.Type.BUY_SHOP:
					filename = 'shop';
					break;
				case Room.Type.PRIVATE_CHAT:
					filename = 'chat_close';
					break;
			}

			self.type = type;
			self.id = id;
			self.node.onEnter = clickable ? self.owner.onRoomEnter.bind(self.owner) : null;

			Client.loadFile(DB.INTERFACE_PATH + filename + '.bmp', function (url) {
				if (self._gen !== gen || !self.node) {
					return;
				}
				self.display = true;
				self.node.setTitle(title, url);
				self.updateHighlight();
			});
		}

		// Reuse existing node on this Room or pop a detached node from the pool
		if (!this.node && _nodePool.length > 0) {
			this.node = _nodePool.pop();
		}

		if (this.node) {
			init();
			this.node.append();
			const ui = this.node.ui[0];
			ui.style.top = '0px';
			ui.style.left = '0px';
			ui.style.display = this.owner.culled ? 'none' : '';
			return;
		}

		this.node = EntityRoom.clone('EntityRoom', true);
		this.node.init = init;
		this.node.append();

		const ui = this.node.ui[0];
		ui.style.top = '0px';
		ui.style.left = '0px';

		// Out of the view area: hidden until the entity is drawn again
		if (this.owner.culled) {
			ui.style.display = 'none';
		}
	}

	/**
	 * Draw a shop's title yellow while the store search points to its vendor
	 */
	updateHighlight() {
		if (this.node) {
			const shop = this.type === Room.Type.SELL_SHOP || this.type === Room.Type.BUY_SHOP;
			this.node.setHighlight(shop && this.id === Room.highlightedAID);
		}
	}

	/**
	 * Remove Room
	 */
	remove() {
		this._gen++;
		this.display = false;
		this._lastX = NaN;
		this._lastY = NaN;
		if (this.node) {
			this.node.remove();
		}
	}

	/**
	 * Clean Room
	 */
	clean() {
		const node = this.node;
		this.remove();
		this.node = null;
		if (node && node.__loaded && _nodePool.length < MAX_NODE_POOL) {
			node.onEnter = null;
			node.init = null;
			node.setHighlight(false);
			_nodePool.push(node);
		}
	}

	/**
	 * Rendering Room
	 *
	 * @param {mat4} matrix
	 */
	render(matrix) {
		const ui = this.node.ui[0];

		// Cast position
		_pos[0] = 0.0;
		_pos[1] = 120 / 35;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		// Set the viewport (cached by Renderer.resize to avoid layout queries)
		_size[0] = (Mouse.screen.width || window.innerWidth) * 0.5;
		_size[1] = (Mouse.screen.height || window.innerHeight) * 0.5;

		// Project point to scene
		vec4.transformMat4(_pos, _pos, matrix);

		// Calculate position
		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		const px = _size[0] + Math.round(_size[0] * (_pos[0] * z));
		const py = _size[1] - Math.round(_size[1] * (_pos[1] * z));

		// Use fixed half-width (EntityRoom.css :host width = 140px) and GPU-composited
		// translate3d instead of writing style.top + reading clientWidth (forced layout).
		const x = (px - ROOM_HALF_WIDTH) | 0;
		const y = py | 0;
		if (x !== this._lastX || y !== this._lastY) {
			this._lastX = x;
			this._lastY = y;
			ui.style.transform = `translate3d(${x}px,${y}px,0)`;
		}
	}
}

/**
 * Export
 */
export default function Init() {
	this.room = new Room(this);
}
