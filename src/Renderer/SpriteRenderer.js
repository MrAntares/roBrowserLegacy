/**
 * Renderer/SpriteRenderer.js
 *
 * Rendering sprite in 2D or 3D context
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import WebGL from 'Utils/WebGL.js';
import glMatrix from 'Utils/gl-matrix.js';
import Configs from 'Core/Configs.js';
import Camera from './Camera.js';
import SpriteBatch from './SpriteBatch.js';
import _vertexShader from './SpriteRenderer.vs?raw';
import _fragmentShader from './SpriteRenderer.fs?raw';

/**
 * Import
 */
const mat4 = glMatrix.mat4;

const MAX_COLORS_PER_PALETTE = 8;

/**
 * Render in 3D mode
 */
function RenderCanvas3D(isBlendModeOne) {
	// Nothing to render ?
	if (!this.color[3]) {
		return;
	}

	// Inside a batch (the entity pass): record it, SpriteBatch draws it later.
	// Allow texture === null when image.frame && image.spr are provided so
	// SpriteAtlas can pack the frame without triggering lazy standalone GL uploads.
	if (SpriteBatch.active) {
		if (!this.image.texture && !(this.image.frame && this.image.spr)) {
			return;
		}
		RecordCanvas3D.call(this, isBlendModeOne);
		return;
	}

	if (!this.image.texture) {
		return;
	}

	// gl.uniform* seems to be expensive
	// cache values to avoid flooding the GPU and reducing perf.

	const uniform = _program.uniform;
	const gl = _gl;
	const use_pal = this.image.palette !== null;

	if (isBlendModeOne) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
	} else if (isBlendModeOne === false) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	}

	if (this.shadow !== _shadow) {
		gl.uniform1f(uniform.uShadow, (_shadow = this.shadow));
	}
	gl.uniform3fv(uniform.uSpriteRendererPosition, this.position);

	// Palette
	if (use_pal) {
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, this.image.palette);
		gl.uniform2fv(uniform.uTextSize, this.image.size);
		gl.activeTexture(gl.TEXTURE0);
	}

	if (_usepal !== use_pal) {
		gl.uniform1i(uniform.uUsePal, (_usepal = use_pal));
	}

	if (this.depth !== _depth) {
		gl.uniform1f(uniform.uSpriteRendererDepth, (_depth = this.depth));
	}

	const disableDepthCorrection = !!this.disableDepthCorrection;
	if (_disableDepthCorrection !== disableDepthCorrection) {
		_disableDepthCorrection = disableDepthCorrection;
		gl.uniform1i(uniform.uDisableDepthCorrection, disableDepthCorrection);
	}

	gl.uniform1f(uniform.uSpriteRendererZindex, this.zIndex++);

	// Rotate
	if (this.angle !== _angle) {
		_angle = this.angle;

		mat4.identity(_matrix);
		if (_angle) {
			mat4.rotateZ(_matrix, _matrix, (-_angle / 180) * Math.PI);
		}

		gl.uniformMatrix4fv(uniform.uSpriteRendererAngle, false, _matrix);
	}

	_offset[0] = (this.offset[0] / 175.0) * this.xSize;
	_offset[1] = (this.offset[1] / 175.0) * this.ySize - 0.5;
	_size[0] = (this.size[0] / 175.0) * this.xSize;
	_size[1] = (this.size[1] / 175.0) * this.ySize;

	_litColor[0] = this.color[0] * this.light[0];
	_litColor[1] = this.color[1] * this.light[1];
	_litColor[2] = this.color[2] * this.light[2];
	_litColor[3] = this.color[3];
	gl.uniform4fv(uniform.uSpriteRendererColor, _litColor);
	gl.uniform2fv(uniform.uSpriteRendererSize, _size);
	gl.uniform2fv(uniform.uSpriteRendererOffset, _offset);
	gl.uniform1i(uniform.uIsRGBA, this.sprite ? this.sprite.type : 1);

	// Avoid binding the new texture 150 times if it's the same.
	if (_groupId !== _lastGroupId || _texture !== this.image.texture) {
		_lastGroupId = _groupId;
		gl.bindTexture(gl.TEXTURE_2D, (_texture = this.image.texture));
	}
	gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/**
 * Record a sprite into the open batch: the same values RenderCanvas3D
 * uploads as uniforms, and the state it would have drawn with.
 */
function RecordCanvas3D(isBlendModeOne) {
	// Blend follows the same rule as RenderCanvas3D: a boolean sets it,
	// undefined keeps what the previous sprite used.
	if (isBlendModeOne === true || isBlendModeOne === false) {
		_blendOne = isBlendModeOne;
	}

	const image = this.image;
	let texture = image.texture;
	let palette = image.palette;
	let source = SpriteBatch.SOURCE_OWN;
	let paletteRow = palette ? SpriteBatch.PALETTE_OWN : SpriteBatch.PALETTE_NONE;
	let layer = 0;
	let u0 = 0,
		v0 = 0,
		u1 = 1,
		v1 = 1;

	// A frame of a sprite file (set by Entity.renderLayer) is drawn from the
	// shared atlas, and its palette from the palette atlas, so the next layer
	// and the next entity, whatever files they use, can share the run.
	if (
		image.frame &&
		image.spr &&
		(texture === null || image.frame._texture === texture || image.frame.texture === texture)
	) {
		const rect = SpriteBatch.atlasFor(image.spr, image.frame);

		// RGBA frames have no palette, palette frames always have one
		if (rect && rect.rgba === !palette) {
			source = rect.rgba ? SpriteBatch.SOURCE_RGBA : SpriteBatch.SOURCE_INDEX;
			texture = null;
			layer = rect.layer;
			u0 = rect.u0;
			v0 = rect.v0;
			u1 = rect.u1;
			v1 = rect.v1;

			if (palette) {
				const row = SpriteBatch.paletteRow(palette, this.palette);
				if (row >= 0) {
					paletteRow = row;
					palette = null;
				}
			}
		} else if (texture === null && image.frame.width > 0 && image.frame.height > 0) {
			// Fallback outside the atlas: trigger lazy per-frame WebGLTexture upload
			texture = image.frame.texture;
		}
	}
	image.frame = null;
	image.spr = null;

	if (source === SpriteBatch.SOURCE_OWN && !texture) {
		return;
	}

	const data = SpriteBatch.record(
		this.shadowQueue ? SpriteBatch.SHADOW : SpriteBatch.MAIN,
		texture,
		palette,
		image.size[0],
		image.size[1],
		_blendOne,
		_depthTest,
		_depthMask,
		!!this.disableDepthCorrection
	);
	let o = SpriteBatch.offset;

	data[o++] = this.position[0];
	data[o++] = this.position[1];
	data[o++] = this.position[2];
	data[o++] = this.zIndex++;
	data[o++] = (this.offset[0] / 175.0) * this.xSize;
	data[o++] = (this.offset[1] / 175.0) * this.ySize - 0.5;
	data[o++] = (this.size[0] / 175.0) * this.xSize;
	data[o++] = (this.size[1] / 175.0) * this.ySize;
	// the client colours the shadow with its cell alone, unlit
	const light = this.shadowQueue ? _unlit : this.light;
	data[o++] = this.color[0] * light[0];
	data[o++] = this.color[1] * light[1];
	data[o++] = this.color[2] * light[2];
	data[o++] = this.color[3];
	data[o++] = u0;
	data[o++] = v0;
	data[o++] = u1;
	data[o++] = v1;
	data[o++] = this.angle;
	data[o++] = this.depth;
	data[o++] = this.shadow;
	data[o++] = 0;
	data[o++] = source;
	data[o++] = layer;
	data[o] = paletteRow;
}

/**
 * Convert a sprite frame (RGBA or palette-indexed) into canvas ImageData,
 * applying the layer color modulation.
 */
function fillImageData(imageData, frame, pal, color) {
	let x, y, r, g, b, a, inRow, outRow;
	const width = frame.width;
	const height = frame.height;
	const input = frame.data; // color: [r, g, b, a] as floats 0..1
	const outputWidth = width;

	// Use 32-bit view for the output buffer (ImageData)
	// WHY: Writing a single 32-bit value per pixel is faster than 4 separate byte writes.
	const output32 = new Uint32Array(imageData.data.buffer);

	// Pre-calculate color multipliers for 32-bit assembly
	// Avoid repeated array lookups inside the inner loop.
	const r_mul = color[0],
		g_mul = color[1],
		b_mul = color[2],
		a_mul = color[3];

	// Fast path: no color modulation (identity)
	const isColorIdentity = r_mul === 1 && g_mul === 1 && b_mul === 1 && a_mul === 1;

	// RGBA images
	if (frame.type === 1) {
		/**
		 * OLD LOGIC: Per-channel RGBA modulation using byte array access.
		 *            4 loads + 4 stores + multiplications per pixel.
		 * NEW LOGIC: Reads and writes pixels as a single 32-bit integer.
		 *            Uses bitwise extraction and assembly with optional color modulation.
		 *            1 load + 1 store per pixel in the fast path.
		 * Reduces memory writes and bounds checks inside the inner loop.
		 */
		const input32 = new Uint32Array(input.buffer);

		for (y = 0; y < height; ++y) {
			outRow = y * outputWidth;
			inRow = y * width;

			for (x = 0; x < width; ++x) {
				const pixel = input32[inRow + x];
				if (pixel === 0) {
					// Transparent skip behavior due n*0 = 0
					output32[outRow + x] = 0;
					continue;
				}

				if (isColorIdentity) {
					// Fast path: no color modulation.
					// Copy the precompiled RGBA pixel directly due n*1 = n.
					output32[outRow + x] = pixel;
				} else {
					// Extract RGBA components from packed 32-bit pixel.
					// Note: In Little Endian, 0xAABBGGRR is stored as [R, G, B, A] in memory.
					r = (pixel & 0xff) * r_mul;
					g = ((pixel >> 8) & 0xff) * g_mul;
					b = ((pixel >> 16) & 0xff) * b_mul;
					a = ((pixel >> 24) & 0xff) * a_mul;
					output32[outRow + x] = (a << 24) | (b << 16) | (g << 8) | r;
				}
			}
		}
	}

	// Palettes
	else {
		// Pre-calculate a color-modulated 32-bit palette for this frame.
		// WHY: Avoid per-pixel palette lookups and color multiplications.
		// Cost: O(256) setup, O(pixels) usage.
		const pal32 = new Uint32Array(256);
		for (let i = 0; i < 256; i++) {
			if (i === 0) {
				// Transparent skip behavior due n*0 = 0
				pal32[i] = 0;
				continue;
			}
			const pIdx = i * 4;
			r = (pal[pIdx + 0] * r_mul) | 0;
			g = (pal[pIdx + 1] * g_mul) | 0;
			b = (pal[pIdx + 2] * b_mul) | 0;
			a = (255 * a_mul) | 0;
			// Store in LE format [R, G, B, A] -> 0xAABBGGRR
			pal32[i] = (a << 24) | (b << 16) | (g << 8) | r;
		}

		for (y = 0; y < height; ++y) {
			outRow = y * outputWidth;
			inRow = y * width;
			for (x = 0; x < width; ++x) {
				// Fast palette lookup: single array access and single 32-bit write.
				// OLD: Per-channel palette reads and multiplications per pixel.
				// NEW: O(1) lookup using precomputed 32-bit palette.
				output32[outRow + x] = pal32[input[inRow + x]];
			}
		}
	}
}

/**
 * How much further a sprite point lies for each NDC unit it is below its actor on screen (SpriteRenderer.vs).
 * The client's camera tangent: 0.16 * tan(-pitch) * 480 / rows client units a pixel, with
 * rows / 2 pixels an NDC unit and 5 client units a world unit.
 *
 * @param {number} latitude the camera's -pitch (Camera.getLatitude), in degrees
 * @returns {number} world units
 */
export function spriteDepthSlope(latitude) {
	// ClientSine / ClientCosine of the truncated degrees
	const degrees = Math.min(Math.max(Math.trunc(latitude), 0), 89);
	return 7.68 * Math.tan((degrees * Math.PI) / 180);
}

/**
 * The client's rhw bias of a sprite point, as SpriteRenderer.vs adds it:
 * (depthLayer + 3 + layer) * the vertical camera scale + distanceScale * the horizontal camera scale. The client
 * scales both by 300 / the camera distance, the vertical one also by sin(-pitch) / sin 45; distanceScale is the
 * actor's rhw times viewport.scaleX / 7 / the height scale, which is 384 / (1.34 * 7 * tan 7.5deg) at any window size.
 *
 * @param {number} latitude the camera's -pitch (Camera.getLatitude), in degrees
 * @param {number} zoom Camera.zoom: the client's camera distance / 2.5
 * @returns {Array<number>} [per sprite, per layer, per actor rhw] (client units)
 */
export function spriteRhwBias(latitude, zoom) {
	const degrees = Math.min(Math.max(Math.trunc(latitude), 0), 89);
	const ratio = 300 / Math.max(zoom * 2.5, 1);
	const scaleY = ((ratio * Math.sin((degrees * Math.PI) / 180)) / Math.sin(Math.PI / 4)) * 0.000009;
	const scaleX = ratio * 0.000036;
	const distanceScale = 384 / (1.34 * 7 * Math.tan(0.13089966773986816));
	return [3 * scaleY, scaleY, distanceScale * scaleX];
}

export function getFrameCanvas(_cache, frame, pal, color) {
	let entry = _cache.get(frame);

	if (!entry) {
		entry = { rgba: new Map(), byPalette: new WeakMap() };
		_cache.set(frame, entry);
	}
	let byColor;
	if (frame.type === 1 || !pal) {
		byColor = entry.rgba;
	} else {
		byColor = entry.byPalette.get(pal);
		if (!byColor) {
			byColor = new Map();
			entry.byPalette.set(pal, byColor);
		}
	}
	const colorKey = `${color[0]},${color[1]},${color[2]},${color[3]}`;
	let canvas = byColor.get(colorKey);
	if (!canvas) {
		// Fading/tinted sprites produce many colors: keep only the most recent few
		if (byColor.size >= MAX_COLORS_PER_PALETTE) {
			byColor.delete(byColor.keys().next().value);
		}
		canvas = document.createElement('canvas');
		canvas.width = frame.width;
		canvas.height = frame.height;
		const ctx = canvas.getContext('2d');
		const imageData = ctx.createImageData(frame.width, frame.height);
		fillImageData(imageData, frame, pal, color);
		ctx.putImageData(imageData, 0, 0);
		byColor.set(colorKey, canvas);
	}
	return canvas;
}

/**
 * Render in 2D
 */
const RenderCanvas2D = (function RenderCanvas2DClosure() {
	// One canvas per (frame, palette, color) instead of a single shared scratch canvas.
	// WHY: Safari defers drawImage() from a canvas source, so reusing one scratch canvas for
	// every layer of a frame made layers pick up each other's pixels (duplicated heads, grey
	// boxes in the character previews). Caching also avoids re-converting pixels every frame.
	// frame -> { rgba: Map(colorKey -> canvas), byPalette: WeakMap(palette -> Map(colorKey -> canvas)) }
	const _cache = new WeakMap();

	return function () {
		// Nothing to render
		if (this.sprite.width <= 0 || this.sprite.height <= 0) {
			return;
		}

		let scale_x, scale_y;

		scale_x = 1.0;
		scale_y = 1.0;
		const _x = _pos[0] + this.offset[0];
		const _y = _pos[1] + this.offset[1] - 0.5 * 35; // middle of cell
		const pal = this.palette;
		const frame = this.sprite;
		const width = frame.width;
		const height = frame.height;

		_size.set(this.size);

		// Mirror feature
		if (_size[0] < 0) {
			scale_x *= -1;
			_size[0] *= -1;
		}

		if (_size[1] < 0) {
			scale_y *= -1;
			_size[1] *= -1;
		}

		const canvas = getFrameCanvas(_cache, frame, pal, this.color);

		// Render sprite in context
		_ctx.save();
		_ctx.translate(_x | 0, _y | 0);
		_ctx.rotate((this.angle / 180) * Math.PI);
		_ctx.scale(scale_x, scale_y);
		_ctx.drawImage(canvas, 0, 0, width, height, -_size[0] >> 1, -_size[1] >> 1, _size[0] | 0, _size[1] | 0);
		_ctx.restore();
	};
})();

/**
 * @type {WebGLProgram}
 */
let _program = null;

/**
 * @type {WebGLBuffer}
 */
let _buffer = null;

/**
 * @type {CanvasRenderingContext2D} canvas context
 */
let _ctx = null;

/**
 * @type {WebGLRenderingContext} 3d context
 */
let _gl = null;

/**
 * @type {number} group id
 */
let _groupId = 0;

/**
 * @type {number} last group id
 */
let _lastGroupId = 0;

/**
 * @type {number} last shadow used
 */
let _shadow = null;

/**
 * @type {Float32Array} sprite colour times its light
 */
const _unlit = [1, 1, 1];
const _litColor = new Float32Array(4);

/**
 * @type {number} last rotation angle used
 */
let _angle = null;

/**
 * @type {number} last depth operation
 */
let _depth = null;

/**
 * @type {boolean} cached disable depth correction state
 */
let _disableDepthCorrection = false;

/**
 * @type {boolean} cached depth mask state
 */
let _depthMask = true;

/**
 * @type {boolean} cached depth test state
 */
let _depthTest = true;

/**
 * @type {boolean|null} blend of the last sprite recorded in a batch (null: not set yet)
 */
let _blendOne = null;

/**
 * @type {object} last texture used
 */
let _texture = null;

/**
 * @type {boolean} do we use palette ?
 */
let _usepal = null;

/**
 * @const {Int16Array} position in 2D canvas
 */
const _pos = new Int16Array(2);

/**
 * @const {Float32Array} last generated matrix (used for rotation)
 */
const _matrix = new Float32Array(4 * 4);

/**
 * @const {Float32Array} sprite size
 */
const _size = new Float32Array(2);

/**
 * @const {Float32Array} sprite offset position
 */
const _offset = new Float32Array(2);

/**
 * Set the depth test and depth write. Inside a batch only the state is kept:
 * each recorded sprite carries it, and SpriteBatch sets it when it draws.
 *
 * @param {boolean} depthTest
 * @param {boolean} depthMask
 */
function setDepth(depthTest, depthMask) {
	const direct = !SpriteBatch.active;

	if (_depthTest !== depthTest) {
		_depthTest = depthTest;

		if (direct) {
			if (depthTest) {
				_gl.enable(_gl.DEPTH_TEST);
			} else {
				_gl.disable(_gl.DEPTH_TEST);
			}
		}
	}

	if (_depthMask !== depthMask) {
		_depthMask = depthMask;

		if (direct) {
			_gl.depthMask(depthMask);
		}
	}
}

/**
 * After a batch drew with its own program: put this program back and forget
 * the bound texture.
 */
function syncAfterBatch() {
	_gl.useProgram(_program);
	_gl.activeTexture(_gl.TEXTURE0);
	_texture = null;
	_groupId++;
}

/**
 * Sprite Renderer NameSpace
 */
class SpriteRenderer {
	static get gl() {
		return _gl;
	}

	static get is2D() {
		return this.render === RenderCanvas2D;
	}

	static renderCanvas(canvas) {
		if (this.render !== RenderCanvas2D) {
			return false;
		}

		_ctx.save();
		_ctx.translate(_pos[0] + this.offset[0], _pos[1] + this.offset[1] - 17.5);
		_ctx.rotate((this.angle / 180) * Math.PI);
		_ctx.scale(Math.sign(this.size[0]) || 1, Math.sign(this.size[1]) || 1);
		_ctx.drawImage(
			canvas,
			-Math.abs(this.size[0]) / 2,
			-Math.abs(this.size[1]) / 2,
			Math.abs(this.size[0]),
			Math.abs(this.size[1])
		);
		_ctx.restore();
		return true;
	}

	/**
	 * @type {function} functions to use to render
	 */
	static render = null;

	/**
	 * @type {Float32Array} light the sprite colour is multiplied by: the ground's RGB light under an
	 * actor, else white
	 */
	static light = new Float32Array([1, 1, 1]);

	/**
	 * Grey light, kept for the callers that set a shadow (mult * color)
	 *
	 * @type {number}
	 */
	static get shadow() {
		return 1.0;
	}

	static set shadow(value) {
		this.light[0] = this.light[1] = this.light[2] = value;
	}

	/**
	 * Light the next sprites with an RGB colour
	 */
	static setLight(red, green, blue) {
		this.light[0] = red;
		this.light[1] = green;
		this.light[2] = blue;
	}

	/**
	 * @type {number} sprite angle rotation
	 */
	static angle = 0;

	/**
	 * @type {number} depth
	 */
	static depth = 0.0;

	/**
	 * @type {Float32Array} sprite position in 3D world
	 */
	static position = new Float32Array(3);

	/**
	 * @type {Float32Array} sprite color (color * color)
	 */
	static color = new Float32Array(4);

	/**
	 * @type {Float32Array} sprite size
	 */
	static size = new Float32Array(2);

	/**
	 * @type {Float32Array} sprite offset position
	 */
	static offset = new Float32Array(2);

	/**
	 * @type {object} sprite image information
	 */
	static image = {
		texture: null,
		palette: null,
		size: new Float32Array(2),
		// The sprite file and frame the texture belongs to, when known; lets a
		// batch draw it from the file's atlas. Cleared by every draw.
		spr: null,
		frame: null
	};

	/**
	 * @type {boolean} the sprite is a shadow: a batch draws it before the other sprites
	 */
	static shadowQueue = false;

	/**
	 * @type {object} sprite imageData (for 2D context)
	 */
	static sprite = null;

	/**
	 * @type {object} sprite palette (for 2D context)
	 */
	static palette = null;

	/**
	 * @type {number} groupid used (avoid draw call)
	 */
	static groupId = 0;

	/**
	 * @type {boolean} disable the client's sprite depth (clientSpriteDepth in SpriteRenderer.vs) for current draw
	 */
	static disableDepthCorrection = false;

	/**
	 * @type {number} width unity
	 */
	static xSize = 5;

	/**
	 * @type {number} height unity
	 */
	static ySize = 5;

	/**
	 * Initialize SpriteRenderer Renderer
	 *
	 * @param {object} gl context
	 */
	static init(gl) {
		if (!_buffer) {
			_buffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
			gl.bufferData(
				gl.ARRAY_BUFFER,
				new Float32Array([
					-0.5, +0.5, 0.0, 0.0, +0.5, +0.5, 1.0, 0.0, -0.5, -0.5, 0.0, 1.0, +0.5, -0.5, 1.0, 1.0
				]),
				gl.STATIC_DRAW
			);
		}

		if (!_program) {
			_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
		}

		// `spriteBatching: false` draws every sprite on its own, as before
		SpriteBatch.enabled = Configs.get('spriteBatching', true) !== false;
	}

	/**
	 * Initialize 3D Context
	 *
	 * @param {object} gl context
	 * @param {mat4} modelView
	 * @param {mat4} projection
	 * @param {object} fog structure
	 */
	static bind3DContext(gl, modelView, projection, fog) {
		const attribute = _program.attribute;
		const uniform = _program.uniform;

		// Rebinding inside a batch (after an STR attachment drew): what was
		// recorded so far was meant for the previous uniforms.
		if (SpriteBatch.active) {
			this.flushBatch();
			SpriteBatch.invalidate();
		}
		const rhwBias = spriteRhwBias(Camera.getLatitude(), Camera.zoom);
		SpriteBatch.setFrame(modelView, projection, fog, Camera.zoom, spriteDepthSlope(Camera.getLatitude()), rhwBias);

		gl.useProgram(_program);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);
		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uViewModelMat, false, mat4.invert(_matrix, modelView));

		// Fog settings
		gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
		gl.uniform1f(uniform.uFogNear, fog.near);
		gl.uniform1f(uniform.uFogFar, fog.far);
		gl.uniform3fv(uniform.uFogColor, fog.color);

		// Textures. Select unit 0 explicitly: uDiffuse samples it, but a previous
		// pass may have left the active unit elsewhere, and only the palette path
		// below happens to reset it - so palette-less sprites (clouds) would bind
		// their texture to whatever unit was current.
		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(uniform.uDiffuse, 0);
		gl.uniform1i(uniform.uPalette, 1);

		// Camera position for billboarding
		gl.uniform1f(uniform.uCameraZoom, Camera.zoom);
		gl.uniform1f(uniform.uCameraLatitude, Camera.getLatitude());
		gl.uniform1f(uniform.uSpriteDepthSlope, spriteDepthSlope(Camera.getLatitude()));
		gl.uniform3fv(uniform.uSpriteRhwBias, rhwBias);
		gl.uniform1i(uniform.uDisableDepthCorrection, (_disableDepthCorrection = false));

		// Enable all attributes
		gl.enableVertexAttribArray(attribute.aPosition);
		gl.enableVertexAttribArray(attribute.aTextureCoord);
		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);

		// Link attribute
		gl.vertexAttribPointer(attribute.aPosition, 2, gl.FLOAT, false, 4 * 4, 0);
		gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 4, 2 * 4);

		// Binding 3D context
		this.render = RenderCanvas3D;
		this.xSize = 5;
		this.ySize = 5;

		_gl = gl;
		_depthMask = true;
		_groupId++;
	}

	/**
	 * Unbind 3D Context
	 *
	 * @param {object} gl context
	 */
	static unbind(gl) {
		const attribute = _program.attribute;

		gl.disableVertexAttribArray(attribute.aPosition);
		gl.disableVertexAttribArray(attribute.aTextureCoord);
	}

	/**
	 * Prepare to render on 2D context.
	 *
	 * @param {object} ctx canvas context
	 * @param {number} x position
	 * @param {number} y position
	 */
	static bind2DContext(ctx, x, y) {
		_ctx = ctx;
		_pos[0] = x;
		_pos[1] = y;

		this.render = RenderCanvas2D;
		this.xSize = 5;
		this.ySize = 5;
	}

	/**
	 * Executes a render block with an isolated depth state.
	 *
	 * Temporarily overrides depth test, depth write mask, and depth correction
	 * flags, executes the given function, then restores the previous GL state.
	 *
	 * This prevents depth state leakage between render passes and ensures
	 * deterministic layered rendering.
	 *
	 * @param {boolean} use depthTest enable.
	 * @param {boolean} use depthMask enable.
	 * @param {boolean} use disableDepthCorrection enable.
	 * @param {function} execute function with this parameters before restore gl state.
	 */
	/**
	 * Update cached depth test and depth write mask when GL context is bound.
	 *
	 * @param {boolean} depthTest
	 * @param {boolean} depthMask
	 */
	static setDepthState(depthTest, depthMask) {
		if (_gl) {
			setDepth(depthTest, depthMask);
		}
	}

	static runWithDepth(depthTest, depthMask, depthCorrection, fn) {
		if (!_gl) {
			fn();
			return;
		}

		const prevDepthTest = _depthTest;
		const prevDepthMask = _depthMask;
		const prevDepthCorrection = this.disableDepthCorrection;

		setDepth(depthTest, depthMask);

		if (this.disableDepthCorrection !== depthCorrection) {
			this.disableDepthCorrection = depthCorrection;
		}

		try {
			fn();
		} finally {
			setDepth(prevDepthTest, prevDepthMask);

			if (this.disableDepthCorrection !== prevDepthCorrection) {
				this.disableDepthCorrection = prevDepthCorrection;
			}
		}
	}

	/**
	 * Record the sprites drawn from here to endBatch() and draw them in a few
	 * instanced calls (see SpriteBatch.js). Call after bind3DContext.
	 *
	 * @param {WebGL2RenderingContext} gl
	 */
	static beginBatch(gl) {
		if (SpriteBatch.open(gl, { depthTest: _depthTest, depthMask: _depthMask })) {
			_blendOne = null;
		}
	}

	/**
	 * Draw what the batch recorded so far. Anything that draws with another
	 * program in the middle of a batch calls this first, to keep the order.
	 */
	static flushBatch() {
		if (!SpriteBatch.active) {
			return;
		}
		SpriteBatch.flush({ depthTest: _depthTest, depthMask: _depthMask, blendOne: _blendOne });
		syncAfterBatch();
	}

	/**
	 * Draw what the batch recorded and go back to drawing sprites one by one.
	 */
	static endBatch() {
		if (!SpriteBatch.active) {
			return;
		}
		SpriteBatch.close({ depthTest: _depthTest, depthMask: _depthMask, blendOne: _blendOne });
		syncAfterBatch();
	}
}

/**
 * Export
 */
export default SpriteRenderer;
