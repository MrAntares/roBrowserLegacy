/**
 * Renderer/Entity/EntityBattleMark.js
 *
 * The mark over a player of the other battleground team (OpenWordDisplay, UIWordDisplayWnd):
 * 유저인터페이스\전장적표시.bmp, 24x24, its top at
 *   y = screenY - int(H * 100 / 480) * distanceScale
 * where screenY is the actor's place on screen (UIWordDisplayWnd::OnProcess).
 *
 * Not copied from the client: it puts the left edge at screenX - int(W * 5 / 640) * distanceScale, about
 * 6 pixels left of the actor for a 24 pixel mark, so the mark leans to the right. Here it is centred.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import glMatrix from 'Utils/gl-matrix.js';
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';
import Mouse from 'Controls/MouseEventHandler.js';

const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);

/** 전장적표시.bmp */
const MARK = '\xc0\xfc\xc0\xe5\xc0\xfb\xc7\xa5\xbd\xc3.bmp';
const SIZE = 24;

let _url = null;
const _waiting = [];

/**
 * The image, loaded once for every mark
 *
 * @param {function} callback url
 */
function loadMark(callback) {
	if (_url) {
		callback(_url);
		return;
	}
	_waiting.push(callback);
	if (_waiting.length === 1) {
		Client.loadFile(DB.INTERFACE_PATH + MARK, url => {
			_url = url;
			_waiting.splice(0).forEach(cb => cb(url));
		});
	}
}

/**
 * Enemy mark of an entity
 */
class BattleMark {
	constructor() {
		this.display = false;
		this._canvas = null;
		this.entity = null;
		this._lastX = NaN;
		this._lastY = NaN;
	}

	_ensureCanvas() {
		if (!this._canvas) {
			const img = document.createElement('img');
			img.className = 'entity-battlemark';
			Object.assign(img.style, {
				position: 'absolute',
				top: '0px',
				left: '0px',
				width: SIZE + 'px',
				height: SIZE + 'px',
				zIndex: 1
			});
			img.width = SIZE;
			img.height = SIZE;
			this._canvas = img;
		}
		return this._canvas;
	}

	get canvas() {
		return this._ensureCanvas();
	}

	/**
	 * Show it (another team) or take it away (our team)
	 *
	 * @param {boolean} enemy
	 */
	setEnemy(enemy) {
		if (!enemy) {
			this.remove();
			return;
		}
		if (this.display) {
			return;
		}
		this.display = true;
		loadMark(url => {
			if (this.display) {
				this._ensureCanvas().src = url;
			}
		});
	}

	/**
	 * Remove the mark
	 */
	remove() {
		this.display = false;
		this._lastX = NaN;
		this._lastY = NaN;
		if (this._canvas) {
			this._canvas.remove();
		}
	}

	/**
	 * Clean up (the entity leaves)
	 */
	clean() {
		this.remove();
	}

	/**
	 * Place it over the actor
	 *
	 * @param {mat4} matrix
	 */
	render(matrix) {
		const canvas = this._ensureCanvas();

		_pos[0] = 0.0;
		_pos[1] = 0.0;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		const vw = Mouse.screen.width || window.innerWidth;
		const rows = Mouse.screen.height || window.innerHeight;
		const halfWidth = vw * 0.5;
		const halfHeight = rows * 0.5;

		vec4.transformMat4(_pos, _pos, matrix);

		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		const screenX = Math.trunc(halfWidth + halfWidth * (_pos[0] * z));
		const screenY = Math.trunc(halfHeight - halfHeight * (_pos[1] * z));

		// render.distanceScale, as EntityLife works it out
		const distanceScale = ((halfHeight / Math.tan((7.5 * Math.PI) / 180)) * (z / 5 / 7)) / ((rows * 1.34) / 768);

		const x = (screenX - SIZE / 2) | 0;
		let y = Math.trunc(screenY - Math.trunc((rows * 100) / 480) * distanceScale);

		if (window.VerticalFlip && window.VerticalFlip.isActive()) {
			y = rows - y - SIZE;
		}

		if (x !== this._lastX || y !== this._lastY) {
			this._lastX = x;
			this._lastY = y;
			canvas.style.transform = `translate3d(${x}px,${y}px,0)`;
		}

		EntityOverlay.append(canvas);
	}
}

/**
 * Export
 */
export default function Init() {
	this.battleMark = new BattleMark();
	this.battleMark.entity = this;
}
