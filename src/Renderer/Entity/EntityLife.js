/**
 * Renderer/EntityLife.js
 *
 * Manage Entity Life GUI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import glMatrix from 'Utils/gl-matrix.js';
import { isTreeGroupThree } from 'DB/Jobs/JobClassification.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';
import Mouse from 'Controls/MouseEventHandler.js';

/**
 * Global methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);

/**
 * Life class — HP / SP / AP health bar rendering above entity
 *
 * @class Life
 * @property {number} hp Current health points
 * @property {number} sp Current spell points
 * @property {number} ap Current action points
 * @property {number} hp_max Maximum health points
 * @property {number} sp_max Maximum spell points
 * @property {number} ap_max Maximum action points
 * @property {number} hunger Current companion hunger
 * @property {number} hunger_max Max companion hunger
 * @property {boolean} display Whether health bar is visible
 * @property {HTMLCanvasElement} canvas Health bar canvas element
 * @property {CanvasRenderingContext2D} ctx 2d context for health bar
 * @property {Entity|null} entity Attached entity reference
 */
class Life {
	constructor() {
		this.hp = -1;
		this.sp = -1;
		this.ap = -1;
		this.hp_max = -1;
		this.sp_max = -1;
		this.ap_max = -1;
		this.display = false;
		this._canvas = null;
		this._ctx = null;
		this.entity = null;
		this.hunger = -1;
		this.hunger_max = -1;
		this._lastX = NaN;
		this._lastY = NaN;
	}

	_ensureCanvas() {
		if (!this._canvas) {
			const canvas = document.createElement('canvas');
			canvas.className = 'entity-life';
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
	 * Remove Life GUI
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
	 * Clean Up Life
	 */
	clean() {
		this.remove();
	}

	/**
	 * Update life
	 */
	update() {
		const width = 60;
		let height = 5;
		const Entity = this.entity.constructor;

		// Don't display it, if negatives values.
		if (this.hp < 0 || this.hp_max < 0) {
			this.remove();
			return;
		}

		// Init variables
		this.display = true;
		const ctx = this.ctx;
		const hp_per = this.hp / this.hp_max;
		const sp = this.sp > -1 && this.sp_max > -1;
		const sp_per = this.sp / this.sp_max;
		// CGameMode MM_TOGGLE_PLAYERGAGE: only the player's own gauge gets the fourth (AP) row, and
		// only for a 4th class (IsTreeGroupThree); it is then 13 high even while Max AP is 0
		const ap = this.ap > -1 && this.ap_max > -1 && isTreeGroupThree(this.entity._job);

		const hunger = this.hunger > -1 && this.hunger_max > -1;
		const hunger_per = this.hunger / this.hunger_max;

		if (sp) {
			height += 4;
		}

		if (ap) {
			height += 4;
		}

		if (hunger) {
			height += 4;
		}

		// Draw life
		ctx.canvas.width = width;
		ctx.canvas.height = height;

		// border
		ctx.fillStyle = '#10189c';
		ctx.fillRect(0, 0, width, height);

		// empty
		ctx.fillStyle = '#424242';
		ctx.fillRect(1, 1, width - 2, height - 2);

		//zIndex
		this.canvas.style.zIndex = this.entity.objecttype === Entity.TYPE_PC ? 2 : 1;

		// Display HP
		if (
			this.entity.objecttype === Entity.TYPE_MOB ||
			this.entity.objecttype === Entity.TYPE_NPC_ABR ||
			this.entity.objecttype === Entity.TYPE_NPC_BIONIC
		) {
			ctx.fillStyle = hp_per < 0.25 ? '#FFFF00' : '#FF00E7';
		} else if (this.entity.objecttype === Entity.TYPE_PET) {
			ctx.fillStyle = hp_per < 0.25 ? '#FFFF00' : '#FFE7E7';
		} else {
			ctx.fillStyle = hp_per < 0.25 ? '#FF0000' : '#10ef21';
		}

		ctx.fillRect(1, 1, Math.round((width - 2) * hp_per), 3);

		// Display SP
		if (sp) {
			ctx.fillStyle = '#10189c';
			ctx.fillRect(0, 4, width, 1);
			ctx.fillStyle = '#1863de';
			ctx.fillRect(1, 5, Math.round((width - 2) * sp_per), 3);
		}

		if (ap) {
			// UIPlayerGage::Paint, fourth values: row 8 keeps the border colour, row 9..11 is the
			// AP bar in colors[7] (0x60C0FF BGR). ratio = ap / max(max(1, maxAp), ap) as a float,
			// width truncated, so 0 / 0 draws an empty row and AP above max stays full.
			const ratio = Math.fround(this.ap / Math.max(1, this.ap_max, this.ap));
			ctx.fillStyle = '#10189c';
			ctx.fillRect(0, 8, width, 1);
			ctx.fillStyle = '#ffc060';
			ctx.fillRect(1, 9, Math.trunc(Math.fround((width - 2) * ratio)), 3);
		}

		if (hunger) {
			ctx.fillStyle = '#424242';
			ctx.fillRect(1, 9, width, 1);
			ctx.fillStyle = hunger_per < 0.25 ? '#FFFF00' : '#FFE7E7';
			ctx.fillRect(1, 9, Math.round((width - 2) * hunger_per), 3);
		}
	}

	/**
	 * Rendering life
	 *
	 * @param {mat4} matrix
	 */
	render(matrix) {
		const canvas = this._ensureCanvas();

		// The actor's place on screen (render.screenX / screenY, truncated)
		_pos[0] = 0.0;
		_pos[1] = 0.0;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		// Set the viewport
		const vw = Mouse.screen.width || window.innerWidth;
		const rows = Mouse.screen.height || window.innerHeight;
		_size[0] = vw * 0.5;
		_size[1] = rows * 0.5;

		// Project point to scene
		vec4.transformMat4(_pos, _pos, matrix);

		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		const px = Math.trunc(_size[0] + _size[0] * (_pos[0] * z));
		let py = Math.trunc(_size[1] - _size[1] * (_pos[1] * z));

		// Below it as the client moves its gauge (CGameActor monster gauge, CPc gaugeWindow):
		// int(rows * 12 / 480) times render.distanceScale, truncated. distanceScale is ScaleDistance(rhw) over
		// g_heightScale (rows * 1.34 / 768); ScaleDistance is scaleY * rhw / 7, with scaleY = rows / 2 / tan 7.5°
		// and rhw = 1 / the depth in client units (5 a cell).
		const distanceScale = ((_size[1] / Math.tan((7.5 * Math.PI) / 180)) * (z / 5 / 7)) / ((rows * 1.34) / 768);
		py = Math.trunc(Math.trunc((rows * 12) / 480) * distanceScale + py);

		// Check if the Vertical Flip (Illusion effect) is active
		// If true, invert the Y coordinate relative to the renderer height
		// Using a dynamic check or window access to avoid cycle if possible,
		// but usually Shaders don't import Renderer.
		if (window.VerticalFlip && window.VerticalFlip.isActive()) {
			py = rows - py;
		}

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
	this.life = new Life();
	this.life.entity = this;
}
