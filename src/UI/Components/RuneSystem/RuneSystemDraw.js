/**
 * UI/Components/RuneSystem/RuneSystemDraw.js
 *
 * What the rune tablet's windows draw with, the client's UIWindow surface
 * calls on a canvas: DrawBitmap (magenta already transparent), Dim,
 * DrawTextAt in GDI's place, FillRegion. Bitmaps load once and ask for a
 * repaint when they arrive.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Targa from 'Loaders/Targa.js';
import RuneSystemManager from 'DB/RuneSystem/RuneSystemManager.js';

/** 유저인터페이스\runesystem\ */
export const RUNE_PATH = 'runesystem/';

/** 유저인터페이스\item\사과.bmp: the icon of an item without one */
export const APPLE_ICON = 'item/\xbb\xe7\xb0\xfa.bmp';

const _images = new Map();
let _generation = 0;
const _listeners = new Set();
let _pending = false;

/**
 * Repaint once the bitmaps asked for in this frame arrive
 *
 * @param {function} listener
 * @return {function} to stop listening
 */
export function onImageLoaded(listener) {
	_listeners.add(listener);
	return () => _listeners.delete(listener);
}

function notify() {
	if (_pending) {
		return;
	}
	_pending = true;
	requestAnimationFrame(() => {
		_pending = false;
		_listeners.forEach(listener => listener());
	});
}

/**
 * The loaded bitmaps of the current client data: another archive (RuneSystemManager.reset) starts
 * again, and a load still under way fills only its own old entry, never the new cache
 *
 * @return {Map<string, object>}
 */
function images() {
	const generation = RuneSystemManager.generation || 0;
	if (generation !== _generation) {
		_generation = generation;
		_images.clear();
	}
	return _images;
}

/**
 * A bitmap under the interface folder, null until loaded (or missing)
 *
 * @param {string} path - e.g. 'runesystem/bg_main.bmp'
 * @return {?HTMLImageElement}
 */
export function image(path) {
	if (!path) {
		return null;
	}
	let entry = images().get(path);
	if (!entry) {
		entry = { img: null, missing: false };
		_images.set(path, entry);
		Client.loadFile(
			DB.INTERFACE_PATH + path,
			data => {
				let url = data;
				if (data instanceof ArrayBuffer) {
					try {
						const tga = new Targa();
						tga.load(new Uint8Array(data));
						url = tga.getDataURL();
					} catch (_error) {
						entry.missing = true;
						return;
					}
				}
				const img = new Image();
				img.onload = () => {
					entry.img = img;
					notify();
				};
				img.onerror = () => {
					entry.missing = true;
					notify();
				};
				img.src = url;
			},
			() => {
				entry.missing = true;
				notify();
			}
		);
	}
	return entry.img;
}

/** Whether a bitmap is known to be missing (ResourceMgr::Exists) */
export function isMissing(path) {
	const entry = images().get(path);
	return !!entry && entry.missing;
}

/**
 * The icon of an item (CSession::IconPath, identified)
 *
 * @param {number} itemId
 * @return {string}
 */
export function itemIconPath(itemId) {
	const info = DB.getItemInfo(itemId);
	const name = info && info.identifiedResourceName;
	return name ? 'item/' + name + '.bmp' : APPLE_ICON;
}

/**
 * The icon of an item, the apple while it is missing
 *
 * @param {number} itemId
 * @return {?HTMLImageElement}
 */
export function itemIcon(itemId) {
	const path = itemIconPath(itemId);
	const img = image(path);
	if (!img && isMissing(path)) {
		return image(APPLE_ICON);
	}
	return img;
}

/**
 * A COLORREF (0x00BBGGRR) as CSS
 *
 * @param {number} color
 * @return {string}
 */
export function colorRef(color) {
	return `rgb(${color & 0xff},${(color >> 8) & 0xff},${(color >> 16) & 0xff})`;
}

/** "Gulim", which an English client draws in Arial */
export function font(size, bold) {
	return `${bold ? 'bold ' : ''}${size}px Arial, 'Liberation Sans', Arimo, sans-serif`;
}

/**
 * UIWindow::TextWidth
 *
 * @return {number}
 */
export function textWidth(ctx, text, size, bold = false) {
	ctx.font = font(size, bold);
	return Math.round(ctx.measureText(text).width);
}

/**
 * UIWindow::DrawTextAt: GDI puts a 12px capital 3px below y
 */
export function drawText(ctx, x, y, text, size, color, bold = false) {
	if (!text) {
		return;
	}
	ctx.font = font(size, bold);
	ctx.textBaseline = 'alphabetic';
	ctx.fillStyle = colorRef(color);
	ctx.fillText(text, x, y + Math.round(size * 0.92) + 1);
}

/** UIWindow::DrawBitmap */
export function drawBitmap(ctx, x, y, path) {
	const img = typeof path === 'string' ? image(path) : path;
	if (img) {
		ctx.drawImage(img, x, y);
	}
	return img;
}

/** UIWindow::FillRegion */
export function fillRegion(ctx, x, y, w, h, color) {
	ctx.fillStyle = colorRef(color);
	ctx.fillRect(x, y, w, h);
}

/**
 * CDCBitmap::Dim: every colour times (100 - percent) / 100 in the rectangle
 * (in the canvas's own pixels: the transform is a translation)
 */
export function dim(ctx, x, y, w, h, percent = 55) {
	const transform = ctx.getTransform();
	const left = Math.round(x + transform.e);
	const top = Math.round(y + transform.f);
	const right = Math.min(ctx.canvas.width, left + w);
	const bottom = Math.min(ctx.canvas.height, top + h);
	if (left < 0 || top < 0 || right <= left || bottom <= top) {
		return;
	}
	const data = ctx.getImageData(left, top, right - left, bottom - top);
	const factor = Math.fround((100 - percent) * Math.fround(0.01));
	const pixels = data.data;
	for (let i = 0; i < pixels.length; i += 4) {
		if (pixels[i + 3] === 0) {
			continue;
		}
		pixels[i] = Math.trunc(pixels[i] * factor);
		pixels[i + 1] = Math.trunc(pixels[i + 1] * factor);
		pixels[i + 2] = Math.trunc(pixels[i + 2] * factor);
	}
	ctx.putImageData(data, left, top);
}

/**
 * DrawScaledSurface: the image at width / its width, cut to the box
 */
export function drawScaled(ctx, x, y, boxWidth, boxHeight, img) {
	if (!img) {
		return;
	}
	const scale = boxWidth / img.width;
	ctx.save();
	ctx.beginPath();
	ctx.rect(x, y, boxWidth, boxHeight);
	ctx.clip();
	ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
	ctx.restore();
}

/**
 * Draw a child window: its origin moved and its surface's edges kept
 */
export function child(ctx, x, y, w, h, paint) {
	ctx.save();
	ctx.translate(x, y);
	ctx.beginPath();
	ctx.rect(0, 0, w, h);
	ctx.clip();
	paint();
	ctx.restore();
}
