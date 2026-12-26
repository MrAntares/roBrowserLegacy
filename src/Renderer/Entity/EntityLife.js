/**
 * Renderer/EntityLife.js
 *
 * Manage Entity Life GUI (High-DPI Separated Rounded Pill Bars)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import glMatrix from 'Utils/gl-matrix.js';
import DB from 'DB/DBManager.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';

/**
 * Global methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);
const dpr = Math.min(window.devicePixelRatio || 1, 3);

function roundedRectPath(ctx, x, y, w, h, r) {
	const radius = Math.max(0, Math.min(r, w / 2, h / 2));
	ctx.beginPath();
	ctx.moveTo(x + radius, y);
	ctx.lineTo(x + w - radius, y);
	ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
	ctx.lineTo(x + w, y + h - radius);
	ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
	ctx.lineTo(x + radius, y + h);
	ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
	ctx.lineTo(x, y + radius);
	ctx.quadraticCurveTo(x, y, x + radius, y);
	ctx.closePath();
}

function drawPillBar(ctx, x, y, w, h, pct, fillStart, fillEnd, borderColor, gloss = false) {
	const r = h / 2;
	const clamped = Math.max(0, Math.min(1, pct));

	// Dark translucent track
	roundedRectPath(ctx, x, y, w, h, r);
	ctx.fillStyle = 'rgba(15, 23, 36, 0.78)';
	ctx.fill();

	// Clipped gradient fill
	if (clamped > 0) {
		const fillW = Math.max(h * 0.6, w * clamped);
		ctx.save();
		roundedRectPath(ctx, x, y, w, h, r);
		ctx.clip();

		const grad = ctx.createLinearGradient(x, y, x + w, y);
		grad.addColorStop(0, fillStart);
		grad.addColorStop(1, fillEnd);
		ctx.fillStyle = grad;
		ctx.fillRect(x, y, Math.min(w, fillW), h);

		if (gloss) {
			ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
			ctx.fillRect(x, y, Math.min(w, fillW), h * 0.42);
		}
		ctx.restore();
	}

	// Crisp rounded border
	roundedRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0, r - 0.5));
	ctx.strokeStyle = borderColor;
	ctx.lineWidth = 1;
	ctx.stroke();
}

/**
 * Life class — HP / SP / AP health bar rendering below entity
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
		this.canvas = document.createElement('canvas');
		this.canvas.className = 'entity-life';
		this.ctx = this.canvas.getContext('2d');
		this.canvas.style.position = 'absolute';
		this.canvas.style.zIndex = 1;
		this.entity = null;
		this.hunger = -1;
		this.hunger_max = -1;
		this.width = 76;
		this.height = 10;
	}

	/**
	 * Remove Life GUI
	 */
	remove() {
		this.display = false;
		this.canvas.remove();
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
		const pad = 1;
		const barW = 74;
		const hpH = 8;
		const spH = 5.5;
		const extraH = 4.5;
		const gap = 3;
		const Entity = this.entity.constructor;

		// Don't display if invalid values
		if (this.hp < 0 || this.hp_max <= 0) {
			this.remove();
			return;
		}

		this.display = true;
		const ctx = this.ctx;
		const hpPer = Math.max(0, Math.min(1, this.hp / this.hp_max));
		const hasSp = this.sp > -1 && this.sp_max > 0;
		const spPer = hasSp ? Math.max(0, Math.min(1, this.sp / this.sp_max)) : 0;
		const hasAp = DB.getJobClass(this.entity._job) === 'Fourth_Class' && this.ap > -1 && this.ap_max > 0;
		const apPer = hasAp ? Math.max(0, Math.min(1, this.ap / this.ap_max)) : 0;
		const hasHunger = this.hunger > -1 && this.hunger_max > 0;
		const hungerPer = hasHunger ? Math.max(0, Math.min(1, this.hunger / this.hunger_max)) : 0;

		let totalH = pad * 2 + hpH;
		if (hasSp) totalH += gap + spH;
		if (hasAp) totalH += gap + extraH;
		if (hasHunger) totalH += gap + extraH;

		const totalW = barW + pad * 2;
		this.width = totalW;
		this.height = Math.ceil(totalH);

		ctx.canvas.width = Math.ceil(totalW * dpr);
		ctx.canvas.height = Math.ceil(this.height * dpr);
		ctx.canvas.style.width = totalW + 'px';
		ctx.canvas.style.height = this.height + 'px';

		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, totalW, this.height);

		// Keep player bars above monsters
		this.canvas.style.zIndex = this.entity.objecttype === Entity.TYPE_PC ? 2 : 1;

		// HP bar colors by entity type
		let hpStart = '#9be820';
		let hpEnd = '#d6fb3e';
		let hpBorder = 'rgba(240, 253, 210, 0.72)';

		if (
			this.entity.objecttype === Entity.TYPE_MOB ||
			this.entity.objecttype === Entity.TYPE_NPC_ABR ||
			this.entity.objecttype === Entity.TYPE_NPC_BIONIC
		) {
			if (hpPer < 0.25) {
				hpStart = '#f59e0b';
				hpEnd = '#fde047';
				hpBorder = 'rgba(254, 240, 138, 0.75)';
			} else {
				hpStart = '#e11d48';
				hpEnd = '#fb7185';
				hpBorder = 'rgba(255, 228, 230, 0.65)';
			}
		} else if (this.entity.objecttype === Entity.TYPE_PET) {
			if (hpPer < 0.25) {
				hpStart = '#f59e0b';
				hpEnd = '#fde047';
				hpBorder = 'rgba(254, 240, 138, 0.75)';
			} else {
				hpStart = '#f472b6';
				hpEnd = '#fbcfe8';
				hpBorder = 'rgba(252, 231, 243, 0.7)';
			}
		} else if (hpPer < 0.25) {
			hpStart = '#dc2626';
			hpEnd = '#f87171';
			hpBorder = 'rgba(254, 202, 202, 0.75)';
		}

		let curY = pad;
		drawPillBar(ctx, pad, curY, barW, hpH, hpPer, hpStart, hpEnd, hpBorder, true);
		curY += hpH;

		// SP bar (cyan fill + crisp slate outline)
		if (hasSp) {
			curY += gap;
			drawPillBar(ctx, pad, curY, barW, spH, spPer, '#38d9ff', '#8af3ff', 'rgba(205, 220, 238, 0.58)', false);
			curY += spH;
		}

		// AP bar (4th job gold pill)
		if (hasAp) {
			curY += gap;
			drawPillBar(ctx, pad, curY, barW, extraH, apPer, '#f59e0b', '#fde047', 'rgba(254, 243, 199, 0.6)', false);
			curY += extraH;
		}

		// Pet / Homunculus hunger bar
		if (hasHunger) {
			curY += gap;
			const hStart = hungerPer < 0.25 ? '#f59e0b' : '#f472b6';
			const hEnd = hungerPer < 0.25 ? '#fde047' : '#fbcfe8';
			drawPillBar(ctx, pad, curY, barW, extraH, hungerPer, hStart, hEnd, 'rgba(241, 245, 249, 0.5)', false);
		}
	}

	/**
	 * Rendering life
	 *
	 * @param {mat4} matrix
	 */
	render(matrix) {
		const canvas = this.canvas;

		// Cast position
		_pos[0] = 0.0;
		_pos[1] = -0.5;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		// Set the viewport
		_size[0] = window.innerWidth / 2;
		_size[1] = window.innerHeight / 2;

		// Project point to scene
		vec4.transformMat4(_pos, _pos, matrix);

		// Calculate position
		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		_pos[0] = _size[0] + Math.round(_size[0] * (_pos[0] * z));
		_pos[1] = _size[1] - Math.round(_size[1] * (_pos[1] * z));

		if (window.VerticalFlip && window.VerticalFlip.isActive()) {
			_pos[1] = window.innerHeight - _pos[1];
		}

		canvas.style.top = (_pos[1] | 0) + 'px';
		canvas.style.left = ((_pos[0] - this.width / 2) | 0) + 'px';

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