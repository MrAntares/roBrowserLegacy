/**
 * Renderer/EntityDisplay.js
 *
 * Manage Entity Display (pseudo + guild + party)
 * High-DPI crisp outlined modern nameplate.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import glMatrix from 'Utils/gl-matrix.js';
import MapPreferences from 'Preferences/Map.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';

/**
 * Global methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);
const dpr = Math.min(window.devicePixelRatio || 1, 3);

const FONT_FAMILY = "'Inter', 'Segoe UI', 'Roboto', Arial, sans-serif";

function drawOutlinedText(ctx, text, x, y, fillColor, strokeWidth) {
	if (!text) return;
	ctx.lineJoin = 'round';
	ctx.miterLimit = 2;
	ctx.lineWidth = strokeWidth;
	ctx.strokeStyle = 'rgba(0, 0, 0, 0.94)';
	ctx.strokeText(text, x, y);
	ctx.fillStyle = fillColor;
	ctx.fillText(text, x, y);
}

/**
 * Display class — renders entity nameplate (name, party, guild, title, emblem)
 */
class Display {
	constructor() {
		this.TYPE = {
			NONE: 0,
			LOADING: 1,
			COMPLETE: 2
		};

		this.STYLE = {
			DEFAULT: 0,
			MOB: 1,
			NPC: 2,
			ITEM: 3,
			ADMIN: 4
		};

		this.load = this.TYPE.NONE;
		this.name = '';
		this.fakename = '';
		this.party_name = '';
		this.guild_name = '';
		this.guild_rank = '';
		this.title_name = '';
		this.emblem = null;
		this.gifEmblem = null;
		this.emblemX = 0;
		this.emblemY = 0;
		this.display = false;
		this.canvas = document.createElement('canvas');
		this.canvas.className = 'entity-display';
		this.ctx = this.canvas.getContext('2d');
		this.canvas.style.position = 'absolute';
		this.canvas.style.zIndex = 1;
	}

	/**
	 * Set emblem image and optional animated canvas (GIF)
	 */
	setEmblem(image, animatedCanvas) {
		this.emblem = image;
		this.gifEmblem = animatedCanvas || null;
	}

	/**
	 * Add GUI to html
	 */
	add() {
		this.display = true;
	}

	/**
	 * Remove GUI from html
	 */
	remove() {
		this.canvas.remove();
		this.display = false;
	}

	/**
	 * Clean it (remove informations)
	 */
	clean() {
		this.remove();
	}

	/**
	 * Update the display
	 * @param {number} style
	 */
	update(style) {
		style = style || this.STYLE.DEFAULT;

		const canShowMeta =
			style === this.STYLE.DEFAULT ||
			style === this.STYLE.ADMIN ||
			style === this.STYLE.MOB ||
			style === this.STYLE.NPC;

		const lines = new Array(2);
		const fontSize = 13 * dpr;
		const subFontSize = 11 * dpr;
		const lineGap = 3 * dpr;
		const padX = 6 * dpr;
		const padTop = 3 * dpr;
		const padBottom = 4 * dpr;
		const emblemSize = 24 * dpr;
		const hasEmblem = !!(this.emblem && canShowMeta);
		const ctx = this.ctx;

		// Skip the "#" in the pseudo
		lines[0] = this.fakename ? this.fakename.split('#')[0] : this.name.split('#')[0];
		lines[1] = '';

		// Add party name
		if (this.party_name.length && canShowMeta) {
			lines[0] += ' (' + this.party_name + ')';
		}

		// Add guild name & rank
		if (this.guild_name.length && canShowMeta) {
			lines[1] = this.guild_name;
			if (this.guild_rank.length && MapPreferences.showname) {
				lines[1] += ' [' + this.guild_rank + ']';
			}
		} else if (this.guild_rank.length && canShowMeta) {
			lines[1] = this.guild_rank;
		}

		// Add title name
		if (MapPreferences.showname && this.title_name.length && canShowMeta) {
			lines[0] = '[' + this.title_name + '] ' + lines[0];
		}

		const mainFont = `700 ${fontSize}px ${FONT_FAMILY}`;
		const subFont = `600 ${subFontSize}px ${FONT_FAMILY}`;

		ctx.font = mainFont;
		const w0 = ctx.measureText(lines[0]).width;
		ctx.font = subFont;
		const w1 = lines[1].length ? ctx.measureText(lines[1]).width : 0;

		const textBlockW = Math.max(w0, w1);
		const textBlockH = lines[1].length ? fontSize + lineGap + subFontSize : fontSize;
		const contentH = hasEmblem ? Math.max(textBlockH, emblemSize) : textBlockH;

		const width = Math.ceil(padX * 2 + (hasEmblem ? emblemSize + 5 * dpr : 0) + textBlockW);
		const height = Math.ceil(padTop + contentH + padBottom);

		ctx.canvas.width = Math.max(2, width);
		ctx.canvas.height = Math.max(2, height);

		// Draw guild emblem
		if (hasEmblem) {
			this.emblemX = padX;
			this.emblemY = Math.round(padTop + (contentH - emblemSize) / 2);

			if (this.gifEmblem) {
				const fw = this.gifEmblem.frameWidth;
				const fh = this.gifEmblem.frameHeight;
				ctx.drawImage(this.gifEmblem, 0, 0, fw, fh, this.emblemX, this.emblemY, emblemSize, emblemSize);
			} else {
				ctx.drawImage(this.emblem, this.emblemX, this.emblemY, emblemSize, emblemSize);
			}
		}

		// Nameplate color by entity style
		let color = '#ffffff';
		switch (style) {
			case this.STYLE.MOB:
				color = '#ffd0d6';
				break;
			case this.STYLE.NPC:
				color = '#93c5fd';
				break;
			case this.STYLE.ITEM:
				color = '#fef08a';
				break;
			case this.STYLE.ADMIN:
				color = '#fde047';
				break;
		}

		const textStartY = padTop + (contentH - textBlockH) / 2;
		const textX = hasEmblem ? padX + emblemSize + 5 * dpr : width / 2;

		ctx.textBaseline = 'top';
		ctx.textAlign = hasEmblem ? 'left' : 'center';

		// Line 0: Name
		ctx.font = mainFont;
		drawOutlinedText(ctx, lines[0], textX, textStartY, color, 3.2 * dpr);

		// Line 1: Guild / Rank
		if (lines[1].length) {
			ctx.font = subFont;
			const subColor = style === this.STYLE.DEFAULT ? '#dbeafe' : color;
			drawOutlinedText(ctx, lines[1], textX, textStartY + fontSize + lineGap, subColor, 2.8 * dpr);
		}
	}

	/**
	 * Refreshes the display (when player uses /showname)
	 */
	refresh(entity) {
		this.update(
			entity.objecttype === entity.constructor.TYPE_MOB
				? entity.display.STYLE.MOB
				: entity.objecttype === entity.constructor.TYPE_NPC_ABR
					? entity.display.STYLE.MOB
					: entity.objecttype === entity.constructor.TYPE_NPC_BIONIC
						? entity.display.STYLE.MOB
						: entity.objecttype === entity.constructor.TYPE_DISGUISED
							? entity.display.STYLE.MOB
							: entity.objecttype === entity.constructor.TYPE_NPC
								? entity.display.STYLE.NPC
								: entity.objecttype === entity.constructor.TYPE_NPC2
									? entity.display.STYLE.NPC
									: entity.objecttype === entity.constructor.TYPE_ITEM
										? entity.display.STYLE.ITEM
										: entity.objecttype === entity.constructor.TYPE_PC && entity.isAdmin
											? entity.display.STYLE.ADMIN
											: entity.display.STYLE.DEFAULT
		);
	}

	/**
	 * Rendering GUI
	 */
	render(matrix) {
		if (this.gifEmblem) {
			const now = Date.now();
			const currentFrameIndex = this.gifEmblem.currentFrame || 0;
			const frameDelay = this.gifEmblem.frameDelays ? this.gifEmblem.frameDelays[currentFrameIndex] : 100;

			if (now - this.gifEmblem.lastFrameChange >= frameDelay) {
				this.gifEmblem.lastFrameChange = now;

				const fw = this.gifEmblem.frameWidth;
				const fh = this.gifEmblem.frameHeight;
				const fpr = this.gifEmblem.framesPerRow || Math.floor(this.gifEmblem.width / fw);
				const total = this.gifEmblem.frameCount || fpr * Math.floor(this.gifEmblem.height / fh);

				this.gifEmblem.currentFrame = (this.gifEmblem.currentFrame + 1) % total;

				const col = this.gifEmblem.currentFrame % fpr;
				const row = Math.floor(this.gifEmblem.currentFrame / fpr);
				const emblemSize = 24 * dpr;

				this.ctx.save();
				this.ctx.setTransform(1, 0, 0, 1, 0, 0);
				this.ctx.clearRect(this.emblemX, this.emblemY, emblemSize, emblemSize);
				this.ctx.restore();

				this.ctx.drawImage(
					this.gifEmblem,
					col * fw,
					row * fh,
					fw,
					fh,
					this.emblemX,
					this.emblemY,
					emblemSize,
					emblemSize
				);
			}
		}

		const canvas = this.canvas;
		_pos[0] = 0.0;
		_pos[1] = -0.5;
		_pos[2] = 0.0;
		_pos[3] = 1.0;

		_size[0] = window.innerWidth / 2;
		_size[1] = window.innerHeight / 2;

		vec4.transformMat4(_pos, _pos, matrix);

		const z = _pos[3] === 0.0 ? 1.0 : 1.0 / _pos[3];
		_pos[0] = _size[0] + Math.round(_size[0] * (_pos[0] * z));
		_pos[1] = _size[1] - Math.round(_size[1] * (_pos[1] * z));

		// Offset right below the separated HP + SP pill bars
		canvas.style.top = ((_pos[1] + 18) | 0) + 'px';
		canvas.style.left = ((_pos[0] - canvas.width / dpr / 2) | 0) + 'px';
		canvas.style.width = canvas.width / dpr + 'px';
		canvas.style.height = canvas.height / dpr + 'px';

		EntityOverlay.append(canvas);
	}
}

/**
 * Export
 */
export default function Init() {
	this.display = new Display();
}