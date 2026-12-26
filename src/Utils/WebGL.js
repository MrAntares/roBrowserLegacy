/**
 * Utils/WebGL.js
 *
 * WebGL Helper function
 *
 * Trying to define here some functions related to webgl.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Texture from 'Utils/Texture.js';
import Configs from 'Core/Configs.js';
import PerfProbe from 'Core/PerfProbe.js';

/**
 * Get WebGL Context
 *
 * @param {object} canvas element
 * @param {object} parameters
 *
 * @return {object} webgl context
 */
export function getContext(canvas, parameters) {
	let gl = null;
	let i;

	// Default options
	if (!parameters) {
		parameters = {
			alpha: false,
			depth: true,
			stencil: false,
			antialias: true,
			premultipliedAlpha: false,
			preserveDrawingBuffer: true
		};
	}

	// Prefer a high-performance context when available
	if (parameters.powerPreference === undefined) {
		parameters.powerPreference = 'high-performance';
	}

	// WebGL2 only (fallback to experimental-webgl2 name if needed)
	const names = ['webgl2', 'experimental-webgl2'];
	const count = names.length;

	// Find the context
	if (canvas.getContext) {
		for (i = 0; i < count; ++i) {
			try {
				gl = canvas.getContext(names[i], parameters);
				if (gl) {
					break;
				}
			} catch (e) {
				console.error(e);
			}
		}
	}

	// :(
	if (!gl) {
		throw new Error('WebGL::getContext() - WebGL2 is required but not available.');
	}

	return gl;
}

/**
 * Compile Webgl shader (fragment and vertex)
 *
 * @param {object} gl context
 * @param {string} source
 * @param {number} type (fragment or shader constant)
 */
export function compileShader(gl, source, type) {
	let error;

	// Ensure #version is first token by trimming leading whitespace/BOM
	if (source && source.charCodeAt(0) === 0xfeff) {
		source = source.slice(1);
	}
	source = source.replace(/^\s+/, '');

	// Compile shader
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);

	// Is there an error ?
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
		error = gl.getShaderInfoLog(shader);
		gl.deleteShader(shader);

		// More descriptive error
		const typeStr = type === gl.VERTEX_SHADER ? 'Vertex' : 'Fragment';
		throw new Error('WebGL::CompileShader() - Fail to compile ' + typeStr + ' shader: ' + error);
	}

	return shader;
}

/**
 * Create a Program from a webgl shader
 *
 * @param {object} gl context
 * @param {string} vertexShader
 * @param {string} fragmentShader
 */
export function createShaderProgram(gl, vertexShader, fragmentShader) {
	let shaderProgram, vs, fs, attrib, uniform, i, count, error;

	// Compile shader and attach them
	try {
		shaderProgram = gl.createProgram();
		vs = compileShader(gl, vertexShader, gl.VERTEX_SHADER);
		fs = compileShader(gl, fragmentShader, gl.FRAGMENT_SHADER);

		gl.attachShader(shaderProgram, vs);
		gl.attachShader(shaderProgram, fs);
		gl.linkProgram(shaderProgram);

		// Is there an error
		if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
			error = gl.getProgramInfoLog(shaderProgram);
			gl.deleteProgram(shaderProgram);
			gl.deleteShader(vs);
			gl.deleteShader(fs);

			throw new Error('WebGL::CreateShaderProgram() - Fail to link shaders : ' + error);
		}
	} catch (e) {
		console.error('Critical WebGL Shader Error:', e);
		// Clean up if partial
		if (shaderProgram) {
			gl.deleteProgram(shaderProgram);
		}
		if (vs) {
			gl.deleteShader(vs);
		}
		if (fs) {
			gl.deleteShader(fs);
		}
		throw e;
	}

	// Get back attributes
	count = gl.getProgramParameter(shaderProgram, gl.ACTIVE_ATTRIBUTES);
	shaderProgram.attribute = {};

	for (i = 0; i < count; i++) {
		attrib = gl.getActiveAttrib(shaderProgram, i);
		shaderProgram.attribute[attrib.name] = gl.getAttribLocation(shaderProgram, attrib.name);
	}

	// Get back uniforms
	count = gl.getProgramParameter(shaderProgram, gl.ACTIVE_UNIFORMS);
	shaderProgram.uniform = {};

	for (i = 0; i < count; i++) {
		uniform = gl.getActiveUniform(shaderProgram, i);
		shaderProgram.uniform[uniform.name] = gl.getUniformLocation(shaderProgram, uniform.name);
	}

	return shaderProgram;
}

/**
 * Webgl Require textures to be power of two size
 *
 * @param {number} num
 * @return {number}
 */
export function toPowerOfTwo(num) {
	return Math.pow(2, Math.ceil(Math.log(num) / Math.log(2)));
}

/**
 * Load an image and push it to GPU, with optional error callback and decode options
 *
 * @param {object} gl context
 * @param {string|ArrayBuffer} url
 * @param {function} onload called with WebGLTexture on success
 * @param {function} [onerror] called when loading or GPU upload fails
 * @param {object} [options] optional decode options forwarded to Texture.loadWithOptions
 */
export function loadTexture(gl, url, onload, onerror, options) {
	uploadTexture(gl, url, null, onload && (_texture => onload(_texture)), onerror, options);
}

const UPLOAD_BUDGET_MS = 4;
const UPLOAD_BUDGET_MAX_COUNT = 12;
const UPLOAD_WINDOW_MS = 12;
const _uploadQueue = [];
let _uploadQueueHead = 0;
let _uploadScheduled = 0;
let _budgetWindowStart = 0;
let _budgetSpentMs = 0;
let _budgetCount = 0;

function scheduleUploadDrain() {
	if (_uploadScheduled) {
		return;
	}
	const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
	if (raf && (typeof document === 'undefined' || !document.hidden)) {
		_uploadScheduled = raf(drainUploadQueue);
	} else {
		_uploadScheduled = setTimeout(drainUploadQueue, 16);
	}
}

function drainUploadQueue() {
	_uploadScheduled = 0;
	const start = performance.now();
	_budgetWindowStart = start;
	_budgetSpentMs = 0;
	_budgetCount = 0;

	while (_uploadQueueHead < _uploadQueue.length) {
		const job = _uploadQueue[_uploadQueueHead++];
		job();
		_budgetCount++;
		if (performance.now() - start >= UPLOAD_BUDGET_MS || _budgetCount >= UPLOAD_BUDGET_MAX_COUNT) {
			break;
		}
	}

	_budgetSpentMs = performance.now() - start;

	if (_uploadQueueHead >= _uploadQueue.length) {
		_uploadQueue.length = 0;
		_uploadQueueHead = 0;
	} else {
		if (_uploadQueueHead > 64) {
			_uploadQueue.splice(0, _uploadQueueHead);
			_uploadQueueHead = 0;
		}
		scheduleUploadDrain();
	}
}

/**
 * @param {object} gl
 * @param {string|ArrayBuffer} url
 * @param {boolean|null} alpha the client's 16-bit format to convert to, null to keep the pixels
 * @param {function} onload called with the WebGLTexture, the image's width and height
 * @param {function} [onerror]
 * @param {object} [options]
 * @param {boolean} [pad] keep the image at its size in the top-left corner of the power-of-two texture, the
 *   rest transparent black, as the client's textures are (the client's texture upload
 *   size), instead of stretching it over the whole texture
 */
function uploadTexture(gl, url, alpha, onload, onerror, options, pad = false) {
	function executeUpload(img) {
		const perfOn = PerfProbe.enabled;
		const texT0 = perfOn ? performance.now() : 0;
		if (alpha !== null) {
			Texture.toClientFormat(img, alpha);
		}

		// Defensive: Check if context is lost before trying to create textures
		if (gl.isContextLost()) {
			console.warn('WebGL::texture - context lost, skipping texture creation');
			if (typeof onerror === 'function') {
				onerror();
			}
			return;
		}
		try {
			const enableMipmap = Configs.get('enableMipmap');
			const potWidth = toPowerOfTwo(img.width);
			const potHeight = toPowerOfTwo(img.height);
			let source = img;

			if (
				pad ||
				!options ||
				!options.preserveZeroAlphaRgb ||
				potWidth !== img.width ||
				potHeight !== img.height
			) {
				const canvas = document.createElement('canvas');
				canvas.width = potWidth;
				canvas.height = potHeight;
				const ctx = canvas.getContext('2d');
				if (pad) {
					ctx.drawImage(img, 0, 0);
				} else {
					ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
				}
				source = canvas;
			}

			const _texture = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, _texture);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			if (enableMipmap) {
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
				gl.generateMipmap(gl.TEXTURE_2D);
			} else {
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			}

			if (perfOn) {
				PerfProbe.endPhase(PerfProbe.PHASE.ASSET_UPLOAD_TEX, texT0);
				PerfProbe.inc(PerfProbe.COUNTER.ASSET_TEX_UPLOADS);
			}

			if (typeof onload === 'function') {
				onload(_texture, img.width, img.height);
			}
		} catch (e) {
			console.error('WebGL::texture creation error:', e);
			if (typeof onerror === 'function') {
				onerror();
			}
		}
	}

	function onTextureLoaded(success) {
		if (!success) {
			if (typeof onerror === 'function') {
				onerror();
			}
			return;
		}
		if (gl.isContextLost()) {
			console.warn('WebGL::texture - context lost, skipping texture creation');
			if (typeof onerror === 'function') {
				onerror();
			}
			return;
		}

		const now = performance.now();
		if (now - _budgetWindowStart >= UPLOAD_WINDOW_MS) {
			_budgetWindowStart = now;
			_budgetSpentMs = 0;
			_budgetCount = 0;
		}

		if (
			_uploadQueueHead === _uploadQueue.length &&
			(_budgetCount === 0 || (_budgetSpentMs < UPLOAD_BUDGET_MS && _budgetCount < UPLOAD_BUDGET_MAX_COUNT))
		) {
			const t0 = now;
			executeUpload(this);
			_budgetSpentMs += performance.now() - t0;
			_budgetCount++;
			return;
		}

		const img = this;
		_uploadQueue.push(() => executeUpload(img));
		scheduleUploadDrain();
	}

	if (options) {
		Texture.loadWithOptions(url, options, onTextureLoaded);
	} else {
		Texture.load(url, onTextureLoaded);
	}
}

/**
 * Load an image and push it to GPU
 *
 * @param {object} gl context
 * @param {string} url
 * @param {function} callback once the image is on gpu
 */
export function texture(gl, url, callback) {
	const args = Array.prototype.slice.call(arguments, 3);
	// the image's own size follows the caller's arguments
	uploadTexture(gl, url, null, (_texture, width, height) => callback(_texture, ...args, width, height));
}

/**
 * Load an image and push it to GPU as the client does: in the top-left corner of a power-of-two
 * texture, the rest transparent black, texture coordinates spanning the whole texture
 *
 * @param {object} gl context
 * @param {string|ArrayBuffer} url
 * @param {function} callback (WebGLTexture, image width, image height) once the image is on gpu
 * @param {function} [onerror]
 */
export function paddedTexture(gl, url, callback, onerror) {
	uploadTexture(gl, url, null, callback, onerror, null, true);
}

/**
 * Load a world texture (ground, model, water) and push it to GPU, in the client's 16-bit format
 * (Texture.quantize16)
 *
 * @param {object} gl context
 * @param {string|ArrayBuffer} url
 * @param {boolean} alpha the file has an alpha channel (TGA, PNG): A4R4G4B4, else A1R5G5B5
 * @param {function} callback once the image is on gpu
 */
export function worldTexture(gl, url, alpha, callback) {
	const args = Array.prototype.slice.call(arguments, 4);
	uploadTexture(gl, url, !!alpha, (_texture, width, height) => callback(_texture, ...args, width, height));
}

/**
 * Detect Post-Processing can be Enabled (Bad Combination of Chrome+SoftwareOnly+IntelXE(block-listed by WebGL- crbug.com/41479539))
 * @param {object} gl context
 * @returns {boolean}
 */
export function detectBadWebGL(gl) {
	const renderer = gl.getParameter(gl.RENDERER) || '';
	const vendor = gl.getParameter(gl.VENDOR) || '';
	const ua = navigator.userAgent;

	const isSwiftShader = renderer.toLowerCase().includes('swiftshader');
	const isIntel = vendor.toLowerCase().includes('intel');
	const isChrome = /chrome|chromium/i.test(ua) && !/edg|opr/i.test(ua);

	if (isSwiftShader && isIntel && isChrome) {
		console.warn('[WebGL] PostProcessing disabled due to WebGL compatibility issue:', {
			reason: 'Intel + Chrome + SwiftShader',
			vendor: gl.getParameter(gl.VENDOR),
			renderer: gl.getParameter(gl.RENDERER),
			version: gl.getParameter(gl.VERSION)
		});
	}

	return isSwiftShader && isIntel && isChrome;
}

/**
 * Check if the context is a WebGL2 context
 *
 * @param {object} gl context
 * @return {boolean}
 */
export function isWebGL2(gl) {
	return gl && window['WebGL2RenderingContext'] !== undefined && gl instanceof WebGL2RenderingContext;
}

/**
 * Export
 */
export default {
	getContext: getContext,
	compileShader: compileShader,
	createShaderProgram: createShaderProgram,
	detectBadWebGL: detectBadWebGL,
	toPowerOfTwo: toPowerOfTwo,
	loadTexture: loadTexture,
	texture: texture,
	paddedTexture: paddedTexture,
	worldTexture: worldTexture,
	isWebGL2: isWebGL2
};
