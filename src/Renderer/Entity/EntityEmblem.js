/**
 * Renderer/EntityEmblem.js
 *
 * Manage Emblem GUI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Alison Serafim
 */

import glMatrix from 'Utils/gl-matrix.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';
import Mouse from 'Controls/MouseEventHandler.js';

/**
 * Global methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);

/**
 * Emblem class — standalone guild / siege emblem rendering
 *
 * @class Emblem
 * @property {Image|null} emblem Guild emblem image element
 * @property {boolean} display Whether emblem GUI is visible
 * @property {HTMLCanvasElement} canvas Emblem canvas element
 * @property {CanvasRenderingContext2D} ctx 2d context for emblem
 * @property {Entity|null} entity Target entity
 */
class Emblem {
	constructor() {
		this.emblem = null;
		this.display = false;
		this._canvas = null;
		this._ctx = null;
		this.entity = null;
		this._lastX = NaN;
		this._lastY = NaN;
	}

	_ensureCanvas() {
		if (!this._canvas) {
			const canvas = document.createElement('canvas');
			canvas.className = 'entity-emblem';
			canvas.style.position = 'absolute';
			canvas.style.top = '0px';
			canvas.style.left = '0px';
			canvas.style.zIndex = 1;
			this._canvas = canvas;
			this._ctx = canvas.getContext('2d');
		}
		return this._canvas;
	}

	get canvas() {
		return this._ensureCanvas();
	}

	get ctx() {
		this._ensureCanvas();
		return this._ctx;
	}

	/**
	 * Remove Emblem GUI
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
	 * Clean Up Emblem
	 */
	clean() {
		this.remove();
		//this.ctx    = null;
		//this.canvas = null;
	}

	/**
	 * Update Emblem
	 */
	update() {
		const width = 24,
			height = 24;

		// Init variables
		const ctx = this.ctx;

		// Set size
		ctx.canvas.width = width;
		ctx.canvas.height = height;

		// Draw Emblem
		if (this.emblem !== null) {
			ctx.drawImage(this.emblem, 0, 0);
		}
	}

	/**
	 * Rendering Emblem
	 *
	 * @param {mat4} matrix
	 */
	render(matrix) {
		const canvas = this._ensureCanvas();

		// Cast position
		_pos[0] = 0.0;
		_pos[1] = 140 / 35;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		// Set the viewport
		_size[0] = (Mouse.screen.width || window.innerWidth) * 0.5;
		_size[1] = (Mouse.screen.height || window.innerHeight) * 0.5;

		// Project point to scene
		vec4.transformMat4(_pos, _pos, matrix);

		// Calculate position
		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		const px = _size[0] + Math.round(_size[0] * (_pos[0] * z));
		const py = _size[1] - Math.round(_size[1] * (_pos[1] * z));

		const x = (px - canvas.width / 2) | 0;
		const y = py | 0;
		if (x !== this._lastX || y !== this._lastY) {
			this._lastX = x;
			this._lastY = y;
			canvas.style.transform = `translate3d(${x}px,${y}px,0)`;
		}

		// Append to the clipped overlay layer
		EntityOverlay.append(canvas);
	}
}
/**
 * Export
 */
export default function Init() {
	this.emblem = new Emblem();
	this.emblem.entity = this;
}
