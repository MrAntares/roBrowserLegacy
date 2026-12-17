/**
 * Renderer/SpriteAtlas.js
 *
 * The textures SpriteBatch draws entity sprites from, shared by every sprite
 * file, so that the layers of a player (body, head, headgear, weapon, each
 * its own file with its own palette) and the next player all draw from the
 * same textures and can share one instanced draw.
 *
 * - Palette frames go into one texture array, RGBA frames into another. A
 *   sprite file is packed the first time one of its frames is drawn, and its
 *   space is given back when MemoryManager frees the file: a layer whose
 *   files are all gone is reused. The arrays grow (and copy what they hold)
 *   when they are full, up to a limit; a frame that does not fit keeps its
 *   own texture, as it does when batching is off.
 * - Palettes go into one texture, a row each, filled as they are first used.
 *   When it is full, it starts over at the next frame.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import GraphicsSettings from 'Preferences/Graphics.js';
import PerfProbe from 'Core/PerfProbe.js';

/**
 * Rows of the palette texture.
 */
const PALETTE_ROWS = 1024;

/**
 * Texture units SpriteBatch binds the atlas to, clear of the ones other
 * passes use (0-2).
 */
const UNIT_INDEX = 5;
const UNIT_RGBA = 6;
const UNIT_PALETTES = 7;

/**
 * Height buckets for shelf packing (px). Keeps small frames and tall frames on
 * separate shelves so on-demand per-frame packing does not waste vertical space.
 */
const SHELF_BUCKETS = [32, 64, 128, 256, 512, 2048];

/** Reusable scratch buffers for single-frame atlas uploads (avoids per-pack allocations) */
let _uploadIndexBuf = new Uint8Array(256 * 256);
let _uploadRgbaBuf = new Uint32Array(256 * 256);

/**
 * One texture array, its layers packed in height-bucketed shelves.
 */
class ArrayAtlas {
	/**
	 * @param {WebGL2RenderingContext} gl
	 * @param {boolean} rgba - RGBA frames, or palette indices
	 * @param {number} size - width and height of a layer
	 * @param {number} layers - layers to start with
	 * @param {number} maxLayers - layers it may grow to
	 */
	constructor(gl, rgba, size, layers, maxLayers) {
		this.gl = gl;
		this.rgba = rgba;
		this.size = Math.min(size, gl.getParameter(gl.MAX_TEXTURE_SIZE) || size);
		this.maxLayers = Math.min(maxLayers, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) || maxLayers);
		this.capacity = 0;
		this.texture = null;
		this.filter = null;

		// Sprite files living on each layer
		this.use = [];

		// Where the next new shelf strip goes on the active layer
		this.layer = -1;
		this.y = 0;

		// Active open shelf per height bucket: { layer, x, y, height } | null
		this.shelves = new Array(SHELF_BUCKETS.length).fill(null);

		this.allocate(Math.min(layers, this.maxLayers));
	}

	/**
	 * Make the texture hold `layers` layers, keeping what the old one held.
	 *
	 * @param {number} layers
	 * @returns {boolean} true if the texture array was allocated
	 */
	allocate(layers) {
		const gl = this.gl;
		if (!layers || layers <= 0 || (gl.isContextLost && gl.isContextLost())) {
			return false;
		}

		const old = this.texture;
		const texture = gl.createTexture();
		if (!texture) {
			return false;
		}

		let errGuard = 0;
		while (gl.getError() !== gl.NO_ERROR && ++errGuard < 16) {
			// Drain pre-existing GL errors before checking texStorage3D.
		}

		gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
		gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, this.rgba ? gl.RGBA8 : gl.R8, this.size, this.size, layers);
		if (gl.getError() !== gl.NO_ERROR) {
			gl.deleteTexture(texture);
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, old);
			return false;
		}

		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		this.texture = texture;
		this.filter = null;
		this.updateFilter();

		if (old) {
			const growT0 = PerfProbe.enabled ? performance.now() : 0;
			const framebuffer = gl.createFramebuffer();
			const previous = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
			for (let i = 0; i < this.capacity; i++) {
				gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, old, 0, i);
				gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, 0, 0, this.size, this.size);
			}
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, previous);
			gl.deleteFramebuffer(framebuffer);
			gl.deleteTexture(old);
			if (PerfProbe.enabled) {
				PerfProbe.endPhase(PerfProbe.PHASE.ATLAS_GROW, growT0);
				PerfProbe.inc(PerfProbe.COUNTER.ATLAS_GROWS);
			}
		}

		for (let i = this.capacity; i < layers; i++) {
			this.use[i] = 0;
		}
		this.capacity = layers;
		return true;
	}

	/**
	 * RGBA frames are smoothed unless pixel perfect sprites are on; palette
	 * frames are read texel by texel.
	 */
	updateFilter() {
		if (!this.texture) {
			return;
		}
		const gl = this.gl;
		const filter = this.rgba && !GraphicsSettings.pixelPerfectSprites ? gl.LINEAR : gl.NEAREST;
		if (filter !== this.filter) {
			this.filter = filter;
			gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, filter);
			gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, filter);
		}
	}

	/**
	 * Move to an empty layer: one no file lives on any more, or a new one.
	 *
	 * @returns {boolean} false when it cannot grow any more
	 */
	nextLayer() {
		let layer = -1;
		for (let i = 0; i < this.capacity; i++) {
			if (i !== this.layer && this.use[i] === 0) {
				layer = i;
				break;
			}
		}
		if (layer < 0) {
			if (this.capacity === 0 || this.capacity >= this.maxLayers) {
				return false;
			}
			const newLayer = this.capacity;
			if (!this.allocate(Math.min(this.capacity * 2, this.maxLayers))) {
				this.maxLayers = this.capacity;
				return false;
			}
			layer = newLayer;
		}
		this.layer = layer;
		this.y = 0;
		return true;
	}

	/**
	 * Find room for a w x h rectangle using height-bucketed shelves.
	 *
	 * @param {Set} layers - the layers the file being packed is on; a layer
	 *   joins it (and is counted as used) as soon as the file has a frame on it
	 * @returns {object|null} { layer, x, y }
	 */
	place(w, h, layers) {
		if (w > this.size || h > this.size) {
			return null;
		}

		// Pick smallest height bucket >= h
		let bucket = SHELF_BUCKETS.length - 1;
		for (let i = 0; i < SHELF_BUCKETS.length; ++i) {
			if (h <= SHELF_BUCKETS[i]) {
				bucket = i;
				break;
			}
		}
		const stripH = Math.min(this.size, Math.max(h, Math.min(SHELF_BUCKETS[bucket], this.size)));

		let shelf = this.shelves[bucket];
		if (shelf && shelf.x + w <= this.size && h <= shelf.height) {
			const spotLayer = shelf.layer;
			const spotX = shelf.x;
			const spotY = shelf.y;
			shelf.x += w;
			if (!layers.has(spotLayer)) {
				layers.add(spotLayer);
				this.use[spotLayer]++;
			}
			return { layer: spotLayer, x: spotX, y: spotY };
		}

		// Need a new shelf strip of height stripH
		if (this.layer < 0 || this.y + stripH > this.size) {
			if (!this.nextLayer()) {
				return null;
			}
		}

		shelf = { layer: this.layer, x: w, y: this.y, height: stripH };
		this.y += stripH;
		this.shelves[bucket] = shelf;

		if (!layers.has(shelf.layer)) {
			layers.add(shelf.layer);
			this.use[shelf.layer]++;
		}

		return { layer: shelf.layer, x: 0, y: shelf.y };
	}

	/**
	 * A file on these layers was freed.
	 */
	release(layers) {
		for (const layer of layers) {
			if (--this.use[layer] === 0) {
				for (let i = 0; i < this.shelves.length; ++i) {
					if (this.shelves[i] && this.shelves[i].layer === layer) {
						this.shelves[i] = null;
					}
				}
				if (layer === this.layer) {
					// Nothing left on the layer being filled: start it over
					this.y = 0;
				}
			}
		}
	}

	/**
	 * Copy one frame to the GPU with a 1-px clamped border around it so sampling
	 * past its edge reads what CLAMP_TO_EDGE read on its own texture.
	 *
	 * @param {object} frame
	 * @param {number} layer
	 * @param {number} x
	 * @param {number} y
	 */
	uploadFrame(frame, layer, x, y) {
		const gl = this.gl;
		const fw = frame.width;
		const fh = frame.height;
		const width = fw + 2;
		const height = fh + 2;
		const needed = width * height;

		let pixels;
		if (this.rgba) {
			if (_uploadRgbaBuf.length < needed) {
				let cap = _uploadRgbaBuf.length;
				while (cap < needed) {
					cap *= 2;
				}
				_uploadRgbaBuf = new Uint32Array(cap);
			}
			pixels = _uploadRgbaBuf;
		} else {
			if (_uploadIndexBuf.length < needed) {
				let cap = _uploadIndexBuf.length;
				while (cap < needed) {
					cap *= 2;
				}
				_uploadIndexBuf = new Uint8Array(cap);
			}
			pixels = _uploadIndexBuf;
		}

		const src = this.rgba ? new Uint32Array(frame.data.buffer, frame.data.byteOffset, fw * fh) : frame.data;

		for (let row = -1; row <= fh; row++) {
			const srcRow = Math.min(Math.max(row, 0), fh - 1) * fw;
			const dst = (row + 1) * width + 1;
			pixels[dst - 1] = src[srcRow];
			pixels.set(src.subarray(srcRow, srcRow + fw), dst);
			pixels[dst + fw] = src[srcRow + fw - 1];
		}

		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
		gl.texSubImage3D(
			gl.TEXTURE_2D_ARRAY,
			0,
			x,
			y,
			layer,
			width,
			height,
			1,
			this.rgba ? gl.RGBA : gl.RED,
			gl.UNSIGNED_BYTE,
			this.rgba ? new Uint8Array(pixels.buffer, 0, needed * 4) : pixels.subarray(0, needed)
		);
	}

	destroy() {
		if (this.texture) {
			this.gl.deleteTexture(this.texture);
			this.texture = null;
		}
	}
}

let _gl = null;
let _generation = 0;
let _index = null;
let _rgba = null;

let _palettes = null;
let _paletteRows = new WeakMap();
let _paletteNext = 0;

/**
 * Sprite atlas namespace
 */
class SpriteAtlas {
	/**
	 * @type {number} rows of the palette texture
	 */
	static PALETTE_ROWS = PALETTE_ROWS;

	/**
	 * @type {number} texture units the atlas is bound to while drawing
	 */
	static UNIT_INDEX = UNIT_INDEX;
	static UNIT_RGBA = UNIT_RGBA;
	static UNIT_PALETTES = UNIT_PALETTES;

	/**
	 * Create the textures for a context (again, if it changed).
	 *
	 * @param {WebGL2RenderingContext} gl
	 */
	static init(gl) {
		if (_gl === gl) {
			return;
		}
		if (_index) {
			_index.destroy();
			_rgba.destroy();
		}
		if (_palettes) {
			_gl.deleteTexture(_palettes);
		}
		_gl = gl;
		_generation++;
		_index = new ArrayAtlas(gl, false, 2048, 8, 32);
		_rgba = new ArrayAtlas(gl, true, 2048, 4, 32);

		_palettes = gl.createTexture();
		gl.activeTexture(gl.TEXTURE0 + UNIT_PALETTES);
		gl.bindTexture(gl.TEXTURE_2D, _palettes);
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, PALETTE_ROWS);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.activeTexture(gl.TEXTURE0);
		_paletteRows = new WeakMap();
		_paletteNext = 0;
	}

	/**
	 * Forget the textures of a lost context, which the restored context
	 * object still matches. The next init() creates them again, and the
	 * new generation makes every sprite file pack itself again.
	 */
	static contextRestored() {
		_gl = null;
		_index = null;
		_rgba = null;
		_palettes = null;
	}

	/**
	 * @returns {object} { index, rgba, palettes, indexSize } the textures to bind
	 */
	static get textures() {
		_rgba.updateFilter();
		return {
			index: _index.texture,
			rgba: _rgba.texture,
			palettes: _palettes,
			indexSize: _index.size
		};
	}

	/**
	 * Where a frame is in the atlas, packing just this frame on first use.
	 *
	 * @param {object} spr - compiled sprite file
	 * @param {object} frame - one of spr.frames
	 * @returns {object|null} { rgba, layer, u0, v0, u1, v1 }, or null if it has no room
	 */
	static frame(spr, frame) {
		if (frame._atlasGen === _generation) {
			return frame._atlas;
		}
		const packT0 = PerfProbe.enabled ? performance.now() : 0;
		const rect = packFrame(spr, frame);
		if (PerfProbe.enabled) {
			PerfProbe.endPhase(PerfProbe.PHASE.ATLAS_PACK, packT0);
			PerfProbe.inc(PerfProbe.COUNTER.ATLAS_PACKS);
		}
		return rect;
	}

	/**
	 * The palette texture's row holding a palette, uploading it on first use.
	 *
	 * @param {WebGLTexture} texture - the palette's own texture, as a key
	 * @param {Uint8Array} data - its 256 RGBA colours
	 * @returns {number} the row, or -1 when the texture is full (or no data)
	 */
	static paletteRow(texture, data) {
		const known = _paletteRows.get(texture);
		if (known !== undefined) {
			return known;
		}
		if (_paletteNext >= PALETTE_ROWS || !data || data.length < 1024) {
			return -1;
		}

		const palT0 = PerfProbe.enabled ? performance.now() : 0;
		const gl = _gl;
		const row = _paletteNext++;
		gl.activeTexture(gl.TEXTURE0 + UNIT_PALETTES);
		gl.bindTexture(gl.TEXTURE_2D, _palettes);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			0,
			row,
			256,
			1,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			data.length === 1024 ? data : data.subarray(0, 1024)
		);
		gl.activeTexture(gl.TEXTURE0);
		_paletteRows.set(texture, row);
		if (PerfProbe.enabled) {
			PerfProbe.endPhase(PerfProbe.PHASE.ATLAS_PALETTE, palT0);
		}
		return row;
	}

	/**
	 * Start the palette texture over if it filled up. Call between frames,
	 * never while sprites using its rows wait to be drawn.
	 */
	static recyclePalettes() {
		if (_paletteNext >= PALETTE_ROWS) {
			_paletteRows = new WeakMap();
			_paletteNext = 0;
		}
	}
}

/**
 * Pack a single sprite frame on demand (avoiding uploading 100-300 unused
 * animation frames when an idle merchant only renders a handful of frames).
 */
function packFrame(spr, frame) {
	const generation = _generation;
	if (!frame || !frame.data || frame.width <= 0 || frame.height <= 0) {
		if (frame) {
			frame._atlas = null;
			frame._atlasGen = generation;
		}
		return null;
	}

	let state = spr._atlasState;
	if (!state || state.generation !== generation) {
		state = {
			generation,
			indexLayers: new Set(),
			rgbaLayers: new Set(),
			frames: []
		};
		spr._atlasState = state;
		spr._atlasGeneration = generation;
		spr._atlasRelease = () => {
			spr._atlasRelease = null;
			spr._atlasState = null;
			spr._atlasGeneration = 0;
			if (generation !== _generation) {
				return;
			}
			if (state.indexLayers.size && _index) {
				_index.release(state.indexLayers);
			}
			if (state.rgbaLayers.size && _rgba) {
				_rgba.release(state.rgbaLayers);
			}
			for (let i = 0; i < state.frames.length; ++i) {
				state.frames[i]._atlas = null;
				state.frames[i]._atlasGen = 0;
			}
		};
	}

	const atlas = frame.type ? _rgba : _index;
	const layers = frame.type ? state.rgbaLayers : state.indexLayers;
	const spot = atlas.place(frame.width + 2, frame.height + 2, layers);
	if (!spot) {
		frame._atlas = null;
		frame._atlasGen = generation;
		return null;
	}

	atlas.uploadFrame(frame, spot.layer, spot.x, spot.y);

	const size = atlas.size;
	const rect = {
		rgba: atlas.rgba,
		layer: spot.layer,
		u0: (spot.x + 1) / size,
		v0: (spot.y + 1) / size,
		u1: (spot.x + 1 + frame.width) / size,
		v1: (spot.y + 1 + frame.height) / size
	};
	frame._atlas = rect;
	frame._atlasGen = generation;
	state.frames.push(frame);
	return rect;
}

/**
 * Export
 */
export default SpriteAtlas;
