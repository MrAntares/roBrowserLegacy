/**
 * Renderer/EntityDisplay.js
 *
 * Manage Entity Display (pseudo + guild + party)
 * Writing to canvas is very ugly, this file contain some hack to get some best results on Firefox and Chrome.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import glMatrix from 'Utils/gl-matrix.js';
import MapPreferences from 'Preferences/Map.js';
import EntityOverlay from 'Renderer/Entity/EntityOverlay.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Configs from 'Core/Configs.js';

/**
 * Global methods
 */
const vec4 = glMatrix.vec4;
const _pos = new Float32Array(4);
const _size = new Float32Array(2);
const dpr = window.devicePixelRatio || 1;

const procCanvas = document.createElement('canvas');
const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

// Some helper for Firefox to render text-border
if (typeof CanvasRenderingContext2D !== 'undefined') {
	CanvasRenderingContext2D.prototype.outlineText = function outlineText(txt, x, y) {
		this.fillText(txt, x - 1, y);
		this.fillText(txt, x, y - 1);
		this.fillText(txt, x + 1, y);
		this.fillText(txt, x, y + 1);
	};
}

// Some helper for Chrome to render text-border
function multiShadow(ctx, text, x, y, offsetX, offsetY, blur) {
	ctx.textBaseline = 'top';
	ctx.lineWidth = 1;
	ctx.shadowColor = '#000';
	ctx.shadowBlur = blur;
	ctx.shadowOffsetX = offsetX;
	ctx.shadowOffsetY = offsetY;
	ctx.fillStyle = 'black';
	ctx.fillText(text, x, y);
}

// The client's outlined text (UIWindow::DrawOutlinedText): the text in the outline colour one pixel left, right,
// up and down, then in its colour, all with a GDI font made NONANTIALIASED_QUALITY (FontEntry::CreateSystemFont).
// The canvas only draws smoothed text, so the glyphs are taken back to one bit (half coverage) first.
const CRISP_THRESHOLD = 160;
const _crispCanvas = document.createElement('canvas');
const _crispCtx = _crispCanvas.getContext('2d', { willReadFrequently: true });
const _colorCtx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

const _colorCache = new Map();

function cssColor(color) {
	const cached = _colorCache.get(color);
	if (cached) {
		return cached;
	}
	_colorCtx.clearRect(0, 0, 1, 1);
	_colorCtx.fillStyle = color;
	_colorCtx.fillRect(0, 0, 1, 1);
	const rgba = new Uint8ClampedArray(_colorCtx.getImageData(0, 0, 1, 1).data);
	_colorCache.set(color, rgba);
	return rgba;
}

const _segmenter =
	typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
		? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
		: null;

/**
 * @param {string} text
 * @returns {string[]} the text's grapheme clusters (its code points where Intl.Segmenter is missing)
 */
export function graphemes(text) {
	if (!_segmenter) {
		return Array.from(text);
	}
	return Array.from(_segmenter.segment(text), part => part.segment);
}

/**
 * @param {CanvasRenderingContext2D} ctx target, its font set
 * @param {string} text
 * @param {number} x left
 * @param {number} y top
 * @param {string} color
 * @param {string} outline
 */
export function drawCrispOutlinedText(ctx, text, x, y, color, outline) {
	if (!text) {
		return;
	}
	const pad = 2;
	_crispCtx.font = ctx.font;
	const size = parseFloat((/(\d+(?:\.\d+)?)px/.exec(ctx.font) || [0, 12])[1]);
	// GDI places each glyph on a whole pixel and advances by a whole number of pixels; a letter keeps its
	// combining marks (Thai vowels and tones, accents), so the text is cut into grapheme clusters
	const chars = graphemes(text);
	const advances = chars.map(ch => Math.round(_crispCtx.measureText(ch).width));
	const w = advances.reduce((a, b) => a + b, 0) + pad * 2;
	const h = Math.ceil(size * 1.4) + pad * 2;
	_crispCanvas.width = w;
	_crispCanvas.height = h;
	_crispCtx.font = ctx.font;
	_crispCtx.textBaseline = 'top';
	_crispCtx.fillStyle = '#fff';
	for (let i = 0, pen = pad; i < chars.length; pen += advances[i], ++i) {
		_crispCtx.fillText(chars[i], pen, pad);
	}
	const coverage = _crispCtx.getImageData(0, 0, w, h).data;
	const glyph = new Uint8Array(w * h);
	for (let i = 0; i < glyph.length; ++i) {
		glyph[i] = coverage[i * 4 + 3] >= CRISP_THRESHOLD ? 1 : 0;
	}
	const fill = cssColor(color);
	const edge = cssColor(outline);
	const image = _crispCtx.createImageData(w, h);
	const out = image.data;
	for (let py = 0; py < h; ++py) {
		for (let px = 0; px < w; ++px) {
			const i = px + py * w;
			let c = null;
			if (glyph[i]) {
				c = fill;
			} else if (
				(px > 0 && glyph[i - 1]) ||
				(px < w - 1 && glyph[i + 1]) ||
				(py > 0 && glyph[i - w]) ||
				(py < h - 1 && glyph[i + w])
			) {
				c = edge;
			}
			if (c) {
				out[i * 4] = c[0];
				out[i * 4 + 1] = c[1];
				out[i * 4 + 2] = c[2];
				out[i * 4 + 3] = 255;
			}
		}
	}
	_crispCtx.putImageData(image, 0, 0);
	ctx.drawImage(_crispCanvas, Math.round(x) - pad, Math.round(y) - pad);
}

/**
 * @var {boolean} is the shadow ugly in the GPU ?
 * Used to fallback to another renderer.
 *
 * For more informations, check :
 * http://forum.robrowser.com/index.php?topic=32200
 */
const _isUglyShadow = (function isUglyGPUShadow() {
	const fontSize = 12 * dpr;
	const text = 'Testing';

	// Create canvas
	procCtx.font = fontSize + 'px Arial';

	const width = procCtx.measureText(text).width + 10;
	const height = fontSize * 3 * (text.length ? 2 : 1);

	procCanvas.width = width;
	procCanvas.height = height;

	procCtx.font = fontSize + 'px Arial';
	procCtx.textBaseline = 'top';

	// Render text and shadows
	multiShadow(procCtx, text, 5, 0, 0, -1, 0);
	multiShadow(procCtx, text, 5, 0, 0, 1, 0);
	multiShadow(procCtx, text, 5, 0, -1, 0, 0);
	multiShadow(procCtx, text, 5, 0, 1, 0, 0);
	procCtx.fillStyle = 'white';
	procCtx.strokeStyle = 'black';
	procCtx.strokeText(text, 5, 0);
	procCtx.fillText(text, 5, 0);

	// Read canvas pixels and get the average black
	const imageData = procCtx.getImageData(0, 0, width, height);
	const pixels = imageData.data;
	let total = 0;

	for (let i = 0; i < pixels.length; i += 4) {
		total += ((255 - pixels[i]) / 255) * pixels[i + 3];
	}

	const percent = total / (pixels.length / 4) / 2.55;

	procCanvas.width = procCanvas.height = 0;

	// 6.1% seems for the moment a good value
	// to check if there is too much black.
	return !window.chrome || percent > 6.15;
})();

/**
/**
 * Display class — renders entity nameplate (name, party, guild, title, emblem)
 *
 * @class Display
 * @property {string} name Entity character/monster/NPC name
 * @property {string} fakename Fake name override
 * @property {string} party_name Party name string
 * @property {string} guild_name Guild name string
 * @property {string} guild_rank Guild rank title
 * @property {string} title_name Achievement / player title
 * @property {Image|null} emblem Static guild emblem image
 * @property {HTMLCanvasElement|null} gifEmblem Animated guild emblem canvas
 * @property {number} emblemY Emblem top offset on the canvas, in backing px
 * @property {boolean} display Whether nameplate is currently visible
 * @property {HTMLCanvasElement} canvas Nameplate canvas element
 * @property {CanvasRenderingContext2D} ctx 2d context for nameplate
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
		this.emblemY = 0;
		this.display = false;
		this._canvas = null;
		this._ctx = null;
		this._dirty = false;
		this._pendingStyle = this.STYLE.DEFAULT;
		this._lastX = NaN;
		this._lastY = NaN;
		this._lastW = 0;
		this._lastH = 0;
	}

	_ensureCanvas() {
		if (!this._canvas) {
			const canvas = document.createElement('canvas');
			canvas.className = 'entity-display';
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
	 * Set emblem image and optional animated canvas (GIF)
	 * @param {Image} image - static emblem image
	 * @param {Canvas|null} animatedCanvas - GIF spritesheet with metadata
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
		if (this._dirty) {
			this._redraw(this._pendingStyle);
		}
	}

	/**
	 * Remove GUI from html
	 */
	remove() {
		if (this._canvas) {
			this._canvas.remove();
		}
		this.display = false;
		this._lastX = NaN;
		this._lastY = NaN;
	}

	/**
	 * Clean it (remove informations)
	 */
	clean() {
		this.remove();
	}

	/**
	 * Update the display (deferred when not visible to avoid rasterizing off-hover nameplates)
	 * @param {number} style
	 * @see docs/reference/guild/nameplate-emblem.md
	 */
	update(style) {
		style = style || this.STYLE.DEFAULT;
		this._pendingStyle = style;
		if (!this.display) {
			this._dirty = true;
			return;
		}
		this._redraw(style);
	}

	/**
	 * Rasterize the nameplate onto its canvas
	 * @param {number} style
	 */
	_redraw(style) {
		this._dirty = false;
		style = style || this.STYLE.DEFAULT;
		this._ensureCanvas();

		// Setup variables
		const lines = new Array(2);
		const fontSize = 12 * dpr;
		const ctx = this.ctx;
		const start_x =
			((this.emblem &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
				? 26
				: 0) +
				5) *
			dpr;
		const paddingTop = 5 * dpr;

		// Skip the "#" in the pseudo
		lines[0] = this.fakename ? this.fakename.split('#')[0] : this.name.split('#')[0];
		lines[1] = '';

		// Add the party name
		if (
			this.party_name.length &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
		) {
			lines[0] += ' (' + this.party_name + ')';
		}

		// Add guild name
		if (
			this.guild_name.length &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
		) {
			lines[1] = this.guild_name;

			// Add guild rank
			if (this.guild_rank.length && MapPreferences.showname) {
				lines[1] += ' [' + this.guild_rank + ']';
			}
		} else if (
			this.guild_rank.length &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
		) {
			// showname
			lines[1] = this.guild_rank;
		}

		// Add Title name
		// when title is set client render title in line[0] and name/fakename in line[1]
		if (
			MapPreferences.showname &&
			this.title_name.length &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
		) {
			lines[0] = '[' + this.title_name + '] ' + lines[0];
		}

		// Setup the canvas
		const fontBold = MapPreferences.showname ? 'bold ' : '';
		ctx.font = fontBold + fontSize + 'px Arial';

		const width = Math.max(ctx.measureText(lines[0]).width, ctx.measureText(lines[1]).width) + start_x + 5 * dpr;
		const height = fontSize * 3 * (lines[1].length ? 2 : 1) + paddingTop;
		ctx.canvas.width = width;
		ctx.canvas.height = height;

		// Emblem is native 24x24 for a 12px font, centred on a plate of
		// (fontHeight + 2) * lines + 6 clamped to the emblem height (client rule)
		const plateHeight = Math.max((fontSize + 2 * dpr) * (lines[1].length ? 2 : 1) + 6 * dpr, 24 * dpr);
		this.emblemY = (plateHeight - 24 * dpr) / 2 + paddingTop - 4 * dpr;

		// Draw emblem
		if (
			this.emblem &&
			(style === this.STYLE.DEFAULT ||
				style === this.STYLE.ADMIN ||
				style === this.STYLE.MOB ||
				style === this.STYLE.NPC)
		) {
			if (this.gifEmblem) {
				const fw = this.gifEmblem.frameWidth;
				const fh = this.gifEmblem.frameHeight;
				ctx.drawImage(this.gifEmblem, 0, 0, fw, fh, 0, this.emblemY, 24 * dpr, 24 * dpr);
			} else {
				ctx.drawImage(this.emblem, 0, this.emblemY, 24 * dpr, 24 * dpr);
			}
		}

		// TODO: complete the color list in the Entity display
		let color = 'white';
		switch (style) {
			case this.STYLE.MOB:
				color = '#ffc6c6';
				break;
			case this.STYLE.NPC:
				color = '#94bdf7';
				break;
			case this.STYLE.ITEM:
				color = '#FFEF94';
				break;
			case this.STYLE.ADMIN:
				color = '#ffff00';
				break;
		}

		const fontBold2 = MapPreferences.showname ? 'bold ' : '';
		ctx.font = fontBold2 + fontSize + 'px Arial';
		ctx.textBaseline = 'top';

		// The client's crisp outlined text (`ClientFonts`, on by default)
		if (Configs.get('ClientFonts', true)) {
			drawCrispOutlinedText(ctx, lines[0], start_x, paddingTop, color, 'black');
			drawCrispOutlinedText(ctx, lines[1], start_x, fontSize * 1.2 + paddingTop, color, 'black');
		}

		// Shadow renderer
		else if (!_isUglyShadow) {
			multiShadow(ctx, lines[0], start_x, paddingTop, 0, -1, 0);
			multiShadow(ctx, lines[0], start_x, paddingTop, 0, 1, 0);
			multiShadow(ctx, lines[0], start_x, paddingTop, -1, 0, 0);
			multiShadow(ctx, lines[0], start_x, paddingTop, 1, 0, 0);
			multiShadow(ctx, lines[1], start_x, fontSize * 1.2 + paddingTop, 0, -1, 0);
			multiShadow(ctx, lines[1], start_x, fontSize * 1.2 + paddingTop, 0, 1, 0);
			multiShadow(ctx, lines[1], start_x, fontSize * 1.2 + paddingTop, -1, 0, 0);
			multiShadow(ctx, lines[1], start_x, fontSize * 1.2 + paddingTop, 1, 0, 0);
			ctx.fillStyle = color;
			ctx.strokeStyle = 'black';
			ctx.strokeText(lines[0], start_x, 0 + paddingTop);
			ctx.fillText(lines[0], start_x, paddingTop);
			ctx.strokeText(lines[1], start_x, fontSize * 1.2 + paddingTop);
			ctx.fillText(lines[1], start_x, fontSize * 1.2 + paddingTop);
		}

		// fillText renderer
		else {
			ctx.translate(0.5, 0.5);
			ctx.fillStyle = 'black';
			ctx.outlineText(lines[0], start_x, paddingTop);
			ctx.outlineText(lines[1], start_x, fontSize * 1.2 + paddingTop);
			ctx.fillStyle = color;
			ctx.fillText(lines[0], start_x, paddingTop);
			ctx.fillText(lines[1], start_x, fontSize * 1.2 + paddingTop);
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
	 * @see docs/reference/guild/nameplate-emblem.md
	 */
	render(matrix) {
		if (this._dirty) {
			this._redraw(this._pendingStyle);
		}
		const canvas = this._ensureCanvas();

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

				this._ctx.save();
				this._ctx.setTransform(1, 0, 0, 1, 0, 0);
				this._ctx.clearRect(0, this.emblemY, 24 * dpr, 24 * dpr);
				this._ctx.restore();

				// updates gif image only when needed
				this._ctx.drawImage(this.gifEmblem, col * fw, row * fh, fw, fh, 0, this.emblemY, 24 * dpr, 24 * dpr);
			}
		}

		// Cast position
		_pos[0] = 0.0;
		_pos[1] = -0.5;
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

		const cssW = canvas.width / dpr;
		const cssH = canvas.height / dpr;
		if (cssW !== this._lastW || cssH !== this._lastH) {
			this._lastW = cssW;
			this._lastH = cssH;
			canvas.style.width = cssW + 'px';
			canvas.style.height = cssH + 'px';
		}

		const x = (px - cssW / 2) | 0;
		const y = (py + 13) | 0;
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
 * Export ing
 */
export default function Init() {
	this.display = new Display();
}
