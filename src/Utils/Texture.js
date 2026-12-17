/**
 * Utils/Texture.js
 *
 * WebGL Helper function
 *
 * Trying to define here some functions related to textures.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Targa from 'Loaders/Targa.js';
import GIF from 'Vendors/libgif.js';

/**
 * Namespace
 */
const Texture = {};

/**
 * Blob URLs owned by MemoryManager (must not be auto-revoked by Texture.load
 * when a consumer passes a cached BMP URL back into Texture.load).
 */
const _retainedBlobs = new Set();

Texture.retainBlob = function retainBlob(url) {
	if (typeof url === 'string' && url.startsWith('blob:')) {
		_retainedBlobs.add(url);
	}
};

Texture.releaseBlob = function releaseBlob(url) {
	if (typeof url === 'string' && _retainedBlobs.delete(url)) {
		URL.revokeObjectURL(url);
		return true;
	}
	return false;
};

/**
 * Texture Constructor
 *
 * @param {string|object} data
 * @param {function} oncomplete callback
 */
Texture.load = function load(data, oncomplete) {
	const args = Array.prototype.slice.call(arguments, 2);

	// Possible missing textures on loaders
	if (!data) {
		args.unshift(false);
		oncomplete.apply(null, args);
		return;
	}

	// TGA Support
	if (data instanceof ArrayBuffer) {
		try {
			const tga = new Targa();
			tga.load(new Uint8Array(data));
			args.unshift(true);
			oncomplete.apply(tga.getCanvas(), args);
		} catch (e) {
			console.error(e.message);
			args.unshift(false);
			oncomplete.apply(null, args);
		}
		return;
	}

	// Regular images
	const img = new Image();
	img.decoding = 'async';
	img.src = data;
	img.onload = function OnLoadClosure() {
		// Clean up transient worker blob (keep MemoryManager-retained blobs intact)
		if (typeof data === 'string' && data.startsWith('blob:') && !_retainedBlobs.has(data)) {
			URL.revokeObjectURL(data);
		}

		const canvas = document.createElement('canvas');
		const ctx = canvas.getContext('2d', { willReadFrequently: true });

		canvas.width = this.width;
		canvas.height = this.height;

		ctx.drawImage(this, 0, 0, this.width, this.height);
		Texture.removeMagenta(canvas);

		args.unshift(true);
		oncomplete.apply(canvas, args);
	};
	img.onerror = function OnErrorClosure() {
		if (typeof data === 'string' && data.startsWith('blob:') && !_retainedBlobs.has(data)) {
			URL.revokeObjectURL(data);
		}

		args.unshift(false);
		oncomplete.apply(null, args);
	};
};

// Creates a canvas spritesheet with gif metadata to animate in guild display
Texture.processGifToSpriteSheet = function processGifToSpriteSheet(buffer, callback) {
	const args = Array.prototype.slice.call(arguments, 2);
	const dummyParent = document.createElement('div');
	const img = new Image();
	dummyParent.appendChild(img);

	img.onload = function () {
		try {
			const gif = new GIF({
				gif: img,
				auto_play: false,
				vp_w: img.width,
				vp_h: img.height
			});

			gif.load(function () {
				const frameCount = gif.get_length();
				const frameWidth = img.width;
				const frameHeight = img.height;

				const framesData = gif.get_frames();
				const frameDelays = [];

				const fLineCount = Math.ceil(Math.sqrt((frameCount * frameWidth) / frameHeight));
				const spriteSheetWidth = fLineCount * frameWidth;
				const spriteSheetHeight = Math.ceil(frameCount / fLineCount) * frameHeight;

				const canvas = document.createElement('canvas');
				canvas.width = spriteSheetWidth;
				canvas.height = spriteSheetHeight;
				const ctx = canvas.getContext('2d', {
					willReadFrequently: true
				});

				for (let i = 0; i < frameCount; i++) {
					const delay = framesData[i] && framesData[i].delay ? framesData[i].delay : 10;
					frameDelays.push(delay * 10);

					gif.move_to(i);
					const frameCanvas = gif.get_canvas();
					const row = Math.floor(i / fLineCount);
					const col = i % fLineCount;
					ctx.drawImage(frameCanvas, col * frameWidth, row * frameHeight);
				}

				Texture.removeMagenta(canvas);

				canvas.isAnimated = true;
				canvas.frameDelays = frameDelays;
				canvas.frameWidth = frameWidth;
				canvas.frameHeight = frameHeight;
				canvas.frameCount = frameCount;
				canvas.framesPerRow = fLineCount;
				canvas.currentFrame = 0;
				canvas.lastFrameChange = Date.now();

				args.unshift(true);
				callback.apply(canvas, args);
			});
		} catch (_e) {
			args.unshift(false);
			callback.apply(null, args);
		}
	};

	const blob = new Blob([buffer], {
		type: 'image/gif'
	});
	img.src = URL.createObjectURL(blob);
};

/**
 * Remove magenta pixels from image
 *
 * @param {HTMLElement} canvas
 */
Texture.removeMagenta = function removeMagenta(canvas) {
	const w = canvas.width;
	const h = canvas.height;
	if (!w || !h) {
		return;
	}

	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	const imageData = ctx.getImageData(0, 0, w, h);
	const data = imageData.data;

	// the client's key (CTextureDX9 / CTextureDX12::UploadCopy): the colour packed to 5 bits a channel is
	// magenta, 0x7C1F
	for (let i = 0; i < data.length; i += 4) {
		if (data[i] >= 248 && data[i + 1] < 8 && data[i + 2] >= 248) {
			data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
		}
	}

	ctx.putImageData(imageData, 0, 0);
};

/**
 * A world texture's pixels as the client keeps them (TextureCache::Create, CTextureDX12::UploadCopy): a texture
 * with an alpha channel (TGA, PNG) in A4R4G4B4, any other in A1R5G5B5. Each channel loses its low bits and the
 * shader reads it back with the bits repeated (5 bits: v << 3 | v >> 2; 4 bits: v * 17). The pixels whose packed
 * colour is magenta (0x7C1F, 0xF0F) are cleared.
 *
 * @param {Uint8ClampedArray|Uint8Array} data RGBA pixels, changed in place
 * @param {boolean} alpha A4R4G4B4
 */
Texture.quantize16 = function quantize16(data, alpha) {
	const n = data.length;
	if (alpha) {
		for (let i = 0; i < n; i += 4) {
			const r = data[i] >> 4;
			const g = data[i + 1] >> 4;
			const b = data[i + 2] >> 4;
			if (r === 15 && g === 0 && b === 15) {
				data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
				continue;
			}
			data[i] = r * 17;
			data[i + 1] = g * 17;
			data[i + 2] = b * 17;
			data[i + 3] = (data[i + 3] >> 4) * 17;
		}
		return;
	}
	for (let i = 0; i < n; i += 4) {
		const r = data[i] >> 3;
		const g = data[i + 1] >> 3;
		const b = data[i + 2] >> 3;
		if (r === 31 && g === 0 && b === 31) {
			data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
			continue;
		}
		data[i] = (r << 3) | (r >> 2);
		data[i + 1] = (g << 3) | (g >> 2);
		data[i + 2] = (b << 3) | (b >> 2);
		data[i + 3] = data[i + 3] & 0x80 ? 255 : 0;
	}
};

/**
 * Texture.quantize16 on a canvas
 *
 * @param {HTMLCanvasElement} canvas
 * @param {boolean} alpha A4R4G4B4
 */
Texture.toClientFormat = function toClientFormat(canvas, alpha) {
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
	Texture.quantize16(imageData.data, alpha);
	ctx.putImageData(imageData, 0, 0);
};

/**
 * Promote RGB glow intensity to opaque alpha on 32-bit additive TGA buffers
 * whose entire alpha channel is 0, while leaving alpha-masked images intact.
 *
 * @param {Uint8ClampedArray|Uint8Array} pixels RGBA byte buffer
 * @return {boolean} True if zero-alpha pixels were promoted
 */
export function promoteZeroAlphaRgbToAlpha(pixels) {
	if (!pixels || pixels.length < 4) {
		return false;
	}
	for (let i = 3; i < pixels.length; i += 4) {
		if (pixels[i] !== 0) {
			return false;
		}
	}
	for (let i = 0; i < pixels.length; i += 4) {
		if (pixels[i] !== 0 || pixels[i + 1] !== 0 || pixels[i + 2] !== 0) {
			pixels[i + 3] = 255;
		}
	}
	return true;
}

/**
 * Load a texture with explicit decoding options (opt-in extensions over Texture.load).
 *
 * @param {string|ArrayBuffer} data
 * @param {object} options
 * @param {function} oncomplete callback(success) with `this` bound to CanvasElement on success
 */
Texture.loadWithOptions = function loadWithOptions(data, options, oncomplete) {
	if (options && options.preserveZeroAlphaRgb && data instanceof ArrayBuffer) {
		try {
			const tga = new Targa();
			tga.load(new Uint8Array(data));
			const canvas = document.createElement('canvas');
			canvas.width = tga.header.width;
			canvas.height = tga.header.height;
			const ctx = canvas.getContext('2d', { willReadFrequently: true });
			const imageData = tga.getImageData(ctx.createImageData(canvas.width, canvas.height));
			promoteZeroAlphaRgbToAlpha(imageData.data);
			ctx.putImageData(imageData, 0, 0);
			oncomplete.call(canvas, true);
		} catch (e) {
			console.error(e.message);
			oncomplete.call(null, false);
		}
		return;
	}
	Texture.load(data, oncomplete);
};

/**
 * Export
 */
export default Texture;
