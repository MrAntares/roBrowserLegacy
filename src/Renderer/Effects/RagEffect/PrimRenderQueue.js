/**
 * @module Renderer/Effects/RagEffect/PrimRenderQueue
 *
 * The official client's triangle submission for its effect primitives.
 *
 * Effect code builds triangles in the client's world units and hands them to
 * submitTriangle(triangle, flags), as it calls the client's renderer. The
 * flags pick one of the client's queues as the client's renderer does, and flush()
 * draws them in the client's queue order, each with the client's blend,
 * fog, depth test, depth writes, alpha test and sorting (see QUEUES). The alpha
 * queue draws in two passes on maps whose RSW sets it (the client's two-pass flag):
 * first what passes alpha ref 240 with depth writes, then the rest.
 *
 * Vertices are the client's screen points (D3DFVF_XYZRHW): pixels x, y, the
 * client's depth z and rhw, as its renderer's projection gives them (CppRuntime). The
 * vertex shader turns them back into clip space, with the depth roBrowser's
 * projection gives the same point, so the map hides them as it hides its own.
 */

import WebGL from 'Utils/WebGL.js';
import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import { hideOverlay, overlayTarget, presentOverlay } from './UiOverlay.js';

export const RSF_ALPHA = 0x1;
export const RSF_ADDITIVE = 0x2;
export const RSF_CUSTOM_BLEND = 0x4;
export const RSF_TOPMOST = 0x8;
export const RSF_ALPHA_REF_HIGH = 0x10;
export const RSF_SECONDARY = 0x20;
export const RSF_DEPTH_SORTED = 0x100;
export const RSF_NO_DEPTH = 0x200;

/** D3DBLEND codes the client stores on a triangle */
export const D3DBLEND = Object.freeze({
	ZERO: 1,
	ONE: 2,
	SRCCOLOR: 3,
	INVSRCCOLOR: 4,
	SRCALPHA: 5,
	INVSRCALPHA: 6,
	DESTALPHA: 7,
	INVDESTALPHA: 8,
	DESTCOLOR: 9,
	INVDESTCOLOR: 10
});

const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec4 aPosition;
in vec2 aTextureCoord;
in vec4 aColor;
in vec2 aLightCoord;

out vec2 vTextureCoord;
out vec4 vColor;
out vec2 vLightCoord;
out float vFogDepth;

uniform vec2  uViewport;
uniform float uDepthScale;
uniform float uDepthOffset;

void main(void) {
	// distance in front of the camera (client units) from the client's depth:
	// z = (d - 10) * 1.0067114 / d
	float d  = 10.0 / max(1.0 - aPosition.z / 1.0067114, 1e-4);
	// roBrowser's camera space is the client's divided by 5, looking along -z
	float gz = -d * 0.2;
	float depth = clamp((uDepthScale * gz + uDepthOffset) / -gz, -1.0, 0.999999);
	// rhw keeps the client's perspective-correct interpolation
	float w = aPosition.w > 0.0 ? 1.0 / aPosition.w : d;
	vec2 ndc = vec2(aPosition.x / uViewport.x * 2.0 - 1.0, 1.0 - aPosition.y / uViewport.y * 2.0);
	gl_Position   = vec4(ndc * w, depth * w, w);
	vTextureCoord = aTextureCoord;
	vColor        = aColor;
	vLightCoord   = aLightCoord;
	vFogDepth     = d * 0.2;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vTextureCoord;
in vec4 vColor;
in vec2 vLightCoord;
in float vFogDepth;
out vec4 fragColor;

uniform sampler2D uDiffuse;
uniform sampler2D uLightmap;
uniform bool  uUseLightmap;
uniform float uAlphaRef;
uniform bool  uAlphaLess;
uniform bool  uFogUse;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3  uFogColor;

void main(void) {
	// TEXTURE_MODE_MODULATE_COLOR_AND_ALPHA, then the queue's alpha test
	// (D3DCMP_GREATEREQUAL, or D3DCMP_LESS for a second pass)
	// the auxiliary queue: stage 0 the texture alone, stage 1 times the second one
	fragColor = texture(uDiffuse, vTextureCoord.st) * (uUseLightmap ? texture(uLightmap, vLightCoord) : vColor);
	float alpha = floor(fragColor.a * 255.0 + 0.5);
	if (uAlphaLess ? alpha >= uAlphaRef : alpha < uAlphaRef) {
		discard;
	}
	if (uFogUse) {
		float fogFactor = clamp((vFogDepth - uFogNear) / max(uFogFar - uFogNear, 0.0001), 0.0, 1.0);
		fragColor.rgb   = mix(fragColor.rgb, uFogColor, fogFactor);
	}
}`;

/** floats per vertex: x, y, z, rhw, u, v, r, g, b, a */
export const STRIDE = 10;

/**
 * A triangle as the client fills one: three vertices with
 * x, y, z, u, v and diffuse (0xAARRGGBB), a texture name and D3D blend codes.
 */
export function createTriangle() {
	return {
		vertices: [newVertex(), newVertex(), newVertex()],
		texture: null,
		sourceBlend: 0,
		destinationBlend: 0
	};
}

function newVertex() {
	return { x: 0, y: 0, z: 0, rhw: 1, u: 0, v: 0, diffuse: 0 };
}

const MAX_ENTRY_POOL = 32768;
const _entryPool = [];

/** Reusable flat upload buffer & run list for drawQueue (avoids per-run Float32Array/string allocations) */
let _drawBuf = new Float32Array(STRIDE * 3 * 256);
const _drawRuns = [];

/**
 * One draw queue: triangles appended as flat vertex data, drawn in runs that
 * share a texture and blend.
 */
class Queue {
	constructor() {
		this.entries = [];
	}

	/**
	 * @param {object} triangle
	 * @param {number} depth sort key: the rhw the client's renderer keys it by (larger is nearer)
	 * @param {Array<object>} [v] its three vertices (default triangle.vertices)
	 */
	push(triangle, depth, v = triangle.vertices) {
		this.pushTri(triangle, depth, v[0], v[1], v[2]);
	}

	/**
	 * @param {object} triangle
	 * @param {number} depth sort key: the rhw the client's renderer keys it by (larger is nearer)
	 * @param {object} v0 first vertex
	 * @param {object} v1 second vertex
	 * @param {object} v2 third vertex
	 */
	pushTri(triangle, depth, v0, v1, v2) {
		const entry = _entryPool.length
			? _entryPool.pop()
			: {
					data: new Float32Array(STRIDE * 3),
					texture: null,
					sourceBlend: 0,
					destinationBlend: 0,
					depthFlags: 1,
					depth: 0
				};
		const data = entry.data;
		let c = v0.diffuse >>> 0;
		data[0] = v0.x;
		data[1] = v0.y;
		data[2] = v0.z;
		data[3] = v0.rhw;
		data[4] = v0.u;
		data[5] = v0.v;
		data[6] = ((c >>> 16) & 0xff) / 255;
		data[7] = ((c >>> 8) & 0xff) / 255;
		data[8] = (c & 0xff) / 255;
		data[9] = ((c >>> 24) & 0xff) / 255;

		c = v1.diffuse >>> 0;
		data[10] = v1.x;
		data[11] = v1.y;
		data[12] = v1.z;
		data[13] = v1.rhw;
		data[14] = v1.u;
		data[15] = v1.v;
		data[16] = ((c >>> 16) & 0xff) / 255;
		data[17] = ((c >>> 8) & 0xff) / 255;
		data[18] = (c & 0xff) / 255;
		data[19] = ((c >>> 24) & 0xff) / 255;

		c = v2.diffuse >>> 0;
		data[20] = v2.x;
		data[21] = v2.y;
		data[22] = v2.z;
		data[23] = v2.rhw;
		data[24] = v2.u;
		data[25] = v2.v;
		data[26] = ((c >>> 16) & 0xff) / 255;
		data[27] = ((c >>> 8) & 0xff) / 255;
		data[28] = (c & 0xff) / 255;
		data[29] = ((c >>> 24) & 0xff) / 255;

		// a texture handle (CppRuntime) is drawn by its name
		entry.texture = typeof triangle.texture === 'object' ? triangle.texture.name : triangle.texture;
		entry.sourceBlend = triangle.sourceBlend;
		entry.destinationBlend = triangle.destinationBlend;
		// The command's depth flags: depthTest (low byte), commandMode (high byte)
		entry.depthFlags = triangle.depthFlags === undefined ? 1 : triangle.depthFlags;
		entry.depth = depth;
		this.entries.push(entry);
	}

	clear() {
		const entries = this.entries;
		for (let i = 0; i < entries.length && _entryPool.length < MAX_ENTRY_POOL; ++i) {
			entries[i].texture = null;
			_entryPool.push(entries[i]);
		}
		entries.length = 0;
	}
}

/** floats per vertex of the auxiliary queue: STRIDE's, then the second texture's u, v */
const LIGHTMAP_STRIDE = 12;

/**
 * The client's lightmapped command queue (multi-texture particles), each a texture times a second one
 * @var {Array<object>} { data, texture, lightmap, count }
 */
const _auxiliary = [];

/**
 * An auxiliary primitive: a lightmapped command (vertices with u, v and lightU, lightV),
 * a triangle strip unless primitiveType says a list (D3DPT_TRIANGLELIST, 4)
 *
 * @param {object} command { vertices, vertexCount, texture, lightmap, primitiveType }
 */
export function submitAuxiliaryPrimitive(command) {
	const name = texture => (texture && typeof texture === 'object' ? texture.name : texture);
	if (!command.texture || command.vertexCount < 3) {
		return;
	}
	const v = command.vertices;
	const corners = [];
	if (command.primitiveType === 4) {
		for (let i = 0; i + 2 < command.vertexCount; i += 3) {
			corners.push(v[i], v[i + 1], v[i + 2]);
		}
	} else {
		for (let i = 0; i + 2 < command.vertexCount; i++) {
			corners.push(v[i], v[i + 1], v[i + 2]);
		}
	}
	const data = new Float32Array(corners.length * LIGHTMAP_STRIDE);
	corners.forEach((vertex, i) => {
		const o = i * LIGHTMAP_STRIDE;
		data[o] = vertex.x;
		data[o + 1] = vertex.y;
		data[o + 2] = vertex.z;
		data[o + 3] = vertex.rhw;
		data[o + 4] = vertex.u;
		data[o + 5] = vertex.v;
		data[o + 6] = data[o + 7] = data[o + 8] = data[o + 9] = 1;
		data[o + 10] = vertex.lightU;
		data[o + 11] = vertex.lightV;
	});
	_auxiliary.push({ data, texture: name(command.texture), lightmap: name(command.lightmap), count: corners.length });
}

/** the client's queues for effect triangles (the renderer's members), by the flags that pick them */
const newQueues = () => ({
	topmostCustom: new Queue(), // queue_0210: CUSTOM_BLEND | TOPMOST
	topmostAlpha: new Queue(), // queue_021C: NO_DEPTH | TOPMOST
	depthSortedAlpha: new Queue(), // queue_0180: DEPTH_SORTED
	depthSortedAdditive: new Queue(), // queue_01C8: ADDITIVE | DEPTH_SORTED
	alpha: new Queue(), // queue_018C: depthTest 1
	secondary: new Queue(), // queue_01BC: SECONDARY
	alphaNoDepthTest: new Queue(), // queue_01A4: depthTest 0, drawn only on two-pass maps
	highAlphaRef: new Queue(), // queue_0228: ALPHA_REF_HIGH
	additive: new Queue(), // queue_01D4: ADDITIVE
	custom: new Queue(), // queue_01EC: CUSTOM_BLEND
	noDepthAdditive: new Queue(), // queue_01E0: ADDITIVE | NO_DEPTH
	noDepthAlpha: new Queue(), // queue_0198: NO_DEPTH
	noDepthCustom: new Queue() // queue_0234: CUSTOM_BLEND | NO_DEPTH
});
const _queues = newQueues();
/** the same queues for what lies over roBrowser's HTML windows (submitOverUI, flushOverUI) */
const _overUIQueues = newQueues();
/** where Submit puts primitives now */
let _submitQueues = _queues;

/**
 * Submit what the callback submits over the windows: an effect a window carries and the dimming behind it,
 * which the client draws after (over) its windows (UiOverlay.js)
 *
 * @param {function} callback
 */
export function submitOverUI(callback) {
	const previous = _submitQueues;
	_submitQueues = _overUIQueues;
	try {
		callback();
	} finally {
		_submitQueues = previous;
	}
}

/**
 * The sort key the client's renderer gives: the first vertex's rhw, or the mean of
 * the first two (for depth-sorted primitives; std::sort puts the smallest rhw, the
 * farthest, first)
 */
function rhwKey(v, average) {
	return average ? (v[0].rhw - v[1].rhw) * 0.5 + v[1].rhw : v[0].rhw;
}

/**
 * The queue for the flags, and whether its key is the
 * two vertices' mean
 *
 * @return {Array} [Queue, average]
 */
const _picked = { queue: null, average: false };

function pickQueue(flags, depthFlags = 1) {
	const q = _submitQueues;
	if (flags & RSF_CUSTOM_BLEND) {
		if (flags & RSF_TOPMOST) {
			_picked.queue = q.topmostCustom;
			_picked.average = false;
			return _picked;
		}
		const noDepth = Boolean(flags & RSF_NO_DEPTH);
		_picked.queue = noDepth ? q.noDepthCustom : q.custom;
		_picked.average = noDepth;
		return _picked;
	}
	if (flags & RSF_ADDITIVE) {
		if (flags & RSF_DEPTH_SORTED) {
			_picked.queue = q.depthSortedAdditive;
			_picked.average = true;
			return _picked;
		}
		_picked.queue = flags & RSF_NO_DEPTH ? q.noDepthAdditive : q.additive;
		_picked.average = true;
		return _picked;
	}
	if (flags & RSF_ALPHA_REF_HIGH) {
		_picked.queue = q.highAlphaRef;
		_picked.average = true;
		return _picked;
	}
	if (flags & RSF_DEPTH_SORTED) {
		_picked.queue = q.depthSortedAlpha;
		_picked.average = true;
		return _picked;
	}
	if (flags & RSF_NO_DEPTH) {
		_picked.queue = flags & RSF_TOPMOST ? q.topmostAlpha : q.noDepthAlpha;
		_picked.average = true;
		return _picked;
	}
	if (flags & RSF_SECONDARY) {
		_picked.queue = q.secondary;
		_picked.average = false;
		return _picked;
	}
	_picked.queue = (depthFlags & 0xff) === 1 ? q.alpha : q.alphaNoDepthTest;
	_picked.average = false;
	return _picked;
}

/**
 * Submit a triangle
 *
 * @param {object} triangle see createTriangle; copied, so it can be reused
 * @param {number} flags RSF_*
 */
export function submitTriangle(triangle, flags) {
	if (!triangle.texture) {
		return;
	}
	const { queue, average } = pickQueue(flags, triangle.depthFlags);
	const v = triangle.vertices;
	queue.pushTri(triangle, rhwKey(v, average), v[0], v[1], v[2]);
}

/**
 * Submit a render primitive: a quad of 4 screen vertices drawn as
 * a triangle strip (0 1 2, 1 2 3), with its own blend
 *
 * @param {object} primitive { vertices, texture, sourceBlend, destinationBlend }
 * @param {number} flags RSF_*
 */
export function submitPrimitive(primitive, flags) {
	if (!primitive.texture) {
		return;
	}
	const v = primitive.vertices;
	const { queue, average } = pickQueue(flags, primitive.depthFlags);
	const key = rhwKey(v, average);
	queue.pushTri(primitive, key, v[0], v[1], v[2]);
	queue.pushTri(primitive, key, v[1], v[2], v[3]);
}

/**
 * Submit a render command: a triangle list of vertexCount vertices
 * (the cooldown overlay)
 *
 * @param {object} command { vertices, vertexCount, texture }
 * @param {number} flags RSF_*
 */
export function submitTriangleList(command, flags) {
	if (!command.texture) {
		return;
	}
	const v = command.vertices;
	const { queue, average } = pickQueue(flags, command.depthFlags);
	const key = rhwKey(v, average);
	for (let i = 0; i + 2 < command.vertexCount; i += 3) {
		queue.pushTri(command, key, v[i], v[i + 1], v[i + 2]);
	}
}

// ---------------------------------------------------------------- textures

/** a white pixel: what is drawn untextured (vertex colour only) uses it */
export const WHITE_TEXTURE = '#white';

const _textures = new Map();
/** image sizes of the loaded textures, and who waits for one */
const _sizes = new Map();
const _sizeWaiters = new Map();
let _gl = null;
let _generation = 0;
/** textures asked for while the queue had no context, loaded by initQueue */
const _deferred = new Set();

/**
 * Whether a texture's download is out (asked for, with a context, and not in yet). A texture asked for
 * before the queue had a context (tests) or never asked for is not.
 *
 * @param {string} name
 * @return {boolean}
 */
export function textureLoading(name) {
	return !!name && _textures.has(name) && _textures.get(name) === null;
}

/**
 * Start loading a texture the way the client's texture manager names it ("effect\\ring_blue.tga",
 * under data/texture/). Its name is what triangles carry.
 *
 * @param {string} name client path below data/texture/
 * @param {function(number, number)} [onSize] called with the image's size once known
 * @return {string} name
 */
export function loadTexture(name, onSize) {
	if (onSize && name) {
		const size = _sizes.get(name);
		if (size) {
			onSize(size[0], size[1]);
		} else {
			_sizeWaiters.set(name, [...(_sizeWaiters.get(name) || []), onSize]);
		}
	}
	if (!name || _textures.has(name) || _images.has(name)) {
		return name;
	}
	if (!_gl) {
		// a primitive's Init runs before EffectManager inits the queue for its first effect
		_deferred.add(name);
		return name;
	}
	const gl = _gl;
	const generation = _generation;
	_textures.set(name, null);
	Client.loadFile(
		'data/texture/' + name.replace(/\\/g, '/'),
		buffer => {
			// padded as the client's textures are: raw texture coordinates (EF_WIND_EFFECT's) reach past the image
			WebGL.paddedTexture(gl, buffer, (texture, width, height) => {
				if (generation !== _generation || !_textures.has(name)) {
					gl.deleteTexture(texture);
					return;
				}
				_sizes.set(name, [width, height]);
				for (const waiter of _sizeWaiters.get(name) || []) {
					waiter(width, height);
				}
				_sizeWaiters.delete(name);
				// The client samples effect textures with D3DTADDRESS_WRAP
				gl.bindTexture(gl.TEXTURE_2D, texture);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
				_textures.set(name, texture);
			});
		},
		() => {}
	);
	return name;
}

/** images given by the engine (sprite frames), uploaded once the queue has a context */
const _images = new Map([[WHITE_TEXTURE, { width: 1, height: 1, pixels: new Uint8Array([255, 255, 255, 255]) }]]);

/**
 * A texture drawn from an image the engine already has (a sprite frame) rather
 * than a file: triangles name it like a file texture.
 *
 * @param {string} name
 * @param {HTMLCanvasElement|ImageData} image
 */
export function registerTexture(name, image) {
	_images.set(name, image);
	_sizes.set(name, [image.width, image.height]);
	if (_gl) {
		uploadImage(name);
	}
}

/** The client's texture dimension rounding: the next power of two */
function powerOfTwo(value) {
	let size = 1;
	while (size < value) {
		size *= 2;
	}
	return size;
}

function uploadImage(name) {
	const gl = _gl;
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
	const image = _images.get(name);
	// padded as the client's textures are (the image in the top-left corner of a power-of-two texture):
	// TextureWidth / TextureHeight give that size, and what draws a sprite frame reaches ImageWidth / TextureWidth
	const width = powerOfTwo(image.width);
	const height = powerOfTwo(image.height);
	if (image.pixels) {
		const pixels = new Uint8Array(width * height * 4);
		for (let y = 0; y < image.height; ++y) {
			pixels.set(image.pixels.subarray(y * image.width * 4, (y + 1) * image.width * 4), y * width * 4);
		}
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
	} else if (width !== image.width || height !== image.height) {
		const canvas = document.createElement('canvas');
		canvas.width = width;
		canvas.height = height;
		if (typeof ImageData !== 'undefined' && image instanceof ImageData) {
			canvas.getContext('2d').putImageData(image, 0, 0);
		} else {
			canvas.getContext('2d').drawImage(image, 0, 0);
		}
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
	} else {
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
	}
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	_textures.set(name, texture);
}

// ---------------------------------------------------------------- drawing

let _program = null;
let _buffer = null;
/** D3DTADDRESS_WRAP for the queues the client wraps (the textures themselves clamp, its default) */
let _wrapSampler = null;
let _clampSampler = null;

/**
 * D3DBLEND to WebGL. The client draws into a backbuffer without alpha (its gas over the Ant Hell's craters,
 * EF_GASPUSH, shows at full strength), where D3D reads the destination's alpha as 1: so DESTALPHA is ONE and
 * INVDESTALPHA is ZERO. roBrowser's canvas keeps an alpha that the map leaves well under 1, which hid those effects.
 */
const GL_BLEND = gl => ({
	1: gl.ZERO,
	2: gl.ONE,
	3: gl.SRC_COLOR,
	4: gl.ONE_MINUS_SRC_COLOR,
	5: gl.SRC_ALPHA,
	6: gl.ONE_MINUS_SRC_ALPHA,
	7: gl.ONE,
	8: gl.ZERO,
	9: gl.DST_COLOR,
	10: gl.ONE_MINUS_DST_COLOR
});
let _blend = null;

/**
 * @param {object} gl context
 */
export function initQueue(gl) {
	if (_gl === gl && _program) {
		return;
	}
	_gl = gl;
	_program = WebGL.createShaderProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
	_buffer = gl.createBuffer();
	_blend = GL_BLEND(gl);
	const deferred = [..._deferred];
	_deferred.clear();
	deferred.forEach(name => loadTexture(name));
	for (const name of _images.keys()) {
		if (!_textures.get(name)) {
			uploadImage(name);
		}
	}
}

/**
 * @param {object} gl context
 */
export function freeQueue(gl) {
	_generation++;
	for (const texture of _textures.values()) {
		if (texture) {
			gl.deleteTexture(texture);
		}
	}
	_textures.clear();
	if (_program) {
		gl.deleteProgram(_program);
		_program = null;
	}
	if (_buffer) {
		gl.deleteBuffer(_buffer);
		_buffer = null;
	}
	if (_wrapSampler) {
		gl.deleteSampler(_wrapSampler);
		_wrapSampler = null;
	}
	if (_clampSampler) {
		gl.deleteSampler(_clampSampler);
		_clampSampler = null;
	}
	Object.values(_queues).forEach(queue => queue.clear());
	Object.values(_overUIQueues).forEach(queue => queue.clear());
	_auxiliary.length = 0;
	_gl = null;
}

/**
 * Triangles waiting in each queue (for tests and debugging)
 *
 * @return {object} queue name -> triangle entries ({ data, texture, sourceBlend, destinationBlend })
 */
export function pendingTriangles() {
	return Object.fromEntries(Object.entries(_queues).map(([name, queue]) => [name, queue.entries.slice()]));
}

/**
 * Drop every queued triangle without drawing it
 */
export function clearQueues() {
	Object.values(_queues).forEach(queue => queue.clear());
	Object.values(_overUIQueues).forEach(queue => queue.clear());
	_auxiliary.length = 0;
	hideOverlay();
}

/**
 * Draw every queued triangle in the client's queue order, then empty the queues
 *
 * @param {object} gl context
 * @param {object} screen the viewport the vertices were projected to (CppRuntime viewport)
 * @param {object} fog
 * @param {boolean} [twoPass] the map's RSW flag (the client's two-pass flag)
 */
/**
 * part: 'early' draws what the client draws before the actors' sprites (the auxiliary queue, the topmost
 * custom and alpha queues, the depth sorted alpha and additive queues), 'late' the rest after them; 'all' both.
 */
export function flush(gl, screen, fog, twoPass = false, part = 'all') {
	if (!_program) {
		return;
	}
	const total = Object.values(_queues).reduce((n, queue) => n + queue.entries.length, _auxiliary.length);
	if (!total) {
		return;
	}
	// gathered before the queues are drawn: some are drawn twice, and drawing empties them
	const outline = Configs.get('effectOutline') ? outlineLines() : null;

	const uniform = _program.uniform;
	const attribute = _program.attribute;
	gl.useProgram(_program);
	gl.uniform2f(uniform.uViewport, screen.width, screen.height);
	gl.uniform1f(uniform.uDepthScale, screen.depthScale);
	gl.uniform1f(uniform.uDepthOffset, screen.depthOffset);
	gl.uniform1f(uniform.uFogNear, fog.near);
	gl.uniform1f(uniform.uFogFar, fog.far);
	gl.uniform3fv(uniform.uFogColor, fog.color);
	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);

	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
	gl.enableVertexAttribArray(attribute.aPosition);
	gl.enableVertexAttribArray(attribute.aTextureCoord);
	gl.enableVertexAttribArray(attribute.aColor);
	gl.vertexAttribPointer(attribute.aPosition, 4, gl.FLOAT, false, STRIDE * 4, 0);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, STRIDE * 4, 4 * 4);
	gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, STRIDE * 4, 6 * 4);

	const fogOn = !!(fog.use && fog.exist);
	const alphaBlend = { src: gl.SRC_ALPHA, dst: gl.ONE_MINUS_SRC_ALPHA };
	const addBlend = { src: gl.ONE, dst: gl.ONE };
	const q = _queues;
	gl.enable(gl.BLEND);
	gl.enable(gl.DEPTH_TEST);

	const early = part !== 'late';
	const late = part !== 'early';
	// fog; alpha ref 1, depth writes on
	if (early) {
		drawAuxiliary(gl, fogOn);
		drawQueue(gl, q.topmostCustom, { fog: false, custom: true, write: false });
		gl.disable(gl.DEPTH_TEST);
		drawQueue(gl, q.topmostAlpha, { fog: fogOn, sorted: true, ...alphaBlend, write: true });
		gl.enable(gl.DEPTH_TEST);
		// the depth sorted alpha queue: what passes alpha ref 159 writes depth, then the rest
		sortQueue(q.depthSortedAlpha);
		drawQueue(gl, q.depthSortedAlpha, { fog: fogOn, ...alphaBlend, write: true, ref: 159, keep: true });
		drawQueue(gl, q.depthSortedAlpha, { fog: fogOn, ...alphaBlend, write: false, ref: 159, less: true });
		drawQueue(gl, q.depthSortedAdditive, { fog: fogOn, sorted: true, ...addBlend, write: true });
	}
	if (late) {
		// the alpha queues (depth writes off)
		sortQueue(q.alpha);
		sortQueue(q.secondary);
		if (twoPass) {
			for (const less of [false, true]) {
				const pass = {
					fog: fogOn,
					...alphaBlend,
					write: !less,
					ref: 240,
					less,
					keep: !less,
					perCommandRef: true
				};
				drawQueue(gl, q.alpha, pass);
				drawQueue(gl, q.secondary, { ...pass, wrap: true });
			}
			drawQueue(gl, q.alphaNoDepthTest, { fog: fogOn, sorted: true, ...alphaBlend, write: false });
		} else {
			drawQueue(gl, q.alpha, { fog: fogOn, ...alphaBlend, perCommandWrite: true });
			drawQueue(gl, q.secondary, { fog: fogOn, ...alphaBlend, perCommandWrite: true, wrap: true });
			q.alphaNoDepthTest.clear();
		}
		drawQueue(gl, q.highAlphaRef, { fog: fogOn, sorted: true, ...alphaBlend, write: false, ref: 207 });
		// fog off
		drawQueue(gl, q.additive, { fog: false, sorted: true, ...addBlend, write: false });
		drawQueue(gl, q.custom, { fog: false, custom: true, write: false, wrap: true });
		gl.disable(gl.DEPTH_TEST);
		drawQueue(gl, q.noDepthAdditive, { fog: false, sorted: true, ...addBlend, write: false });
		drawQueue(gl, q.noDepthAlpha, { fog: false, ...alphaBlend, write: false });
		drawQueue(gl, q.noDepthCustom, { fog: false, custom: true, write: false, nearAlpha: true });
		if (outline) {
			drawOutline(gl, outline);
		}
	}
	gl.enable(gl.DEPTH_TEST);

	gl.depthMask(true);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	gl.disableVertexAttribArray(attribute.aPosition);
	gl.disableVertexAttribArray(attribute.aTextureCoord);
	gl.disableVertexAttribArray(attribute.aColor);
}

/**
 * What lies over roBrowser's windows (submitOverUI): drawn in the client's queue order into a framebuffer of its
 * own, with no depth test (the client draws these last, on top), then shown over the windows by
 * UiOverlay. Nothing there: the overlay is hidden.
 *
 * @param {object} gl context
 * @param {object} screen the viewport the vertices were projected to (CppRuntime viewport)
 */
export function flushOverUI(gl, screen) {
	const q = _overUIQueues;
	if (!_program || !Object.values(q).some(queue => queue.entries.length)) {
		hideOverlay();
		return;
	}
	// the frame may be going to PostProcess's scene framebuffer: draw the late layers back there after
	const previousFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
	const previousViewport = gl.getParameter(gl.VIEWPORT);
	const target = overlayTarget(gl);
	gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
	gl.viewport(0, 0, target.width, target.height);
	gl.clearColor(0, 0, 0, 0);
	gl.clear(gl.COLOR_BUFFER_BIT);

	const uniform = _program.uniform;
	const attribute = _program.attribute;
	gl.useProgram(_program);
	gl.uniform2f(uniform.uViewport, screen.width, screen.height);
	gl.uniform1f(uniform.uDepthScale, screen.depthScale);
	gl.uniform1f(uniform.uDepthOffset, screen.depthOffset);
	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);
	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
	gl.enableVertexAttribArray(attribute.aPosition);
	gl.enableVertexAttribArray(attribute.aTextureCoord);
	gl.enableVertexAttribArray(attribute.aColor);
	gl.vertexAttribPointer(attribute.aPosition, 4, gl.FLOAT, false, STRIDE * 4, 0);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, STRIDE * 4, 4 * 4);
	gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, STRIDE * 4, 6 * 4);
	gl.enable(gl.BLEND);
	gl.disable(gl.DEPTH_TEST);

	const alphaBlend = { src: gl.SRC_ALPHA, dst: gl.ONE_MINUS_SRC_ALPHA, overUI: true, fog: false };
	const addBlend = { src: gl.ONE, dst: gl.ONE, overUI: true, fog: false };
	drawQueue(gl, q.topmostCustom, { custom: true, write: false, overUI: true, fog: false });
	drawQueue(gl, q.topmostAlpha, { sorted: true, ...alphaBlend, write: false });
	sortQueue(q.depthSortedAlpha);
	drawQueue(gl, q.depthSortedAlpha, { ...alphaBlend, write: false });
	drawQueue(gl, q.depthSortedAdditive, { sorted: true, ...addBlend, write: false });
	sortQueue(q.alpha);
	sortQueue(q.secondary);
	drawQueue(gl, q.alpha, { ...alphaBlend, write: false });
	drawQueue(gl, q.secondary, { ...alphaBlend, write: false, wrap: true });
	drawQueue(gl, q.alphaNoDepthTest, { sorted: true, ...alphaBlend, write: false });
	drawQueue(gl, q.highAlphaRef, { sorted: true, ...alphaBlend, write: false, ref: 207 });
	drawQueue(gl, q.additive, { sorted: true, ...addBlend, write: false });
	drawQueue(gl, q.custom, { custom: true, write: false, wrap: true, overUI: true, fog: false });
	drawQueue(gl, q.noDepthAdditive, { sorted: true, ...addBlend, write: false });
	drawQueue(gl, q.noDepthAlpha, { ...alphaBlend, write: false });
	drawQueue(gl, q.noDepthCustom, { custom: true, write: false, nearAlpha: true, overUI: true, fog: false });

	presentOverlay(gl);
	gl.bindFramebuffer(gl.FRAMEBUFFER, previousFramebuffer);
	gl.viewport(previousViewport[0], previousViewport[1], previousViewport[2], previousViewport[3]);
	gl.enable(gl.DEPTH_TEST);
	gl.depthMask(true);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	gl.disableVertexAttribArray(attribute.aPosition);
	gl.disableVertexAttribArray(attribute.aTextureCoord);
	gl.disableVertexAttribArray(attribute.aColor);
}

/**
 * The auxiliary queue: sorted by texture then second texture, alpha blend, alpha ref 1, depth writes
 * on, fog; the texture wraps, the second one clamps
 */
function drawAuxiliary(gl, fogOn) {
	if (!_auxiliary.length) {
		return;
	}
	const uniform = _program.uniform;
	const attribute = _program.attribute;
	const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
	_auxiliary.sort((a, b) => order(a.texture, b.texture) || order(a.lightmap, b.lightmap));
	if (gl.createSampler && !_wrapSampler) {
		_wrapSampler = gl.createSampler();
		gl.samplerParameteri(_wrapSampler, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.samplerParameteri(_wrapSampler, gl.TEXTURE_WRAP_T, gl.REPEAT);
		gl.samplerParameteri(_wrapSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.samplerParameteri(_wrapSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	}
	if (gl.createSampler && !_clampSampler) {
		_clampSampler = gl.createSampler();
		gl.samplerParameteri(_clampSampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.samplerParameteri(_clampSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		gl.samplerParameteri(_clampSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.samplerParameteri(_clampSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	}
	gl.uniform1i(uniform.uFogUse, fogOn);
	gl.uniform1i(uniform.uAlphaLess, false);
	gl.uniform1f(uniform.uAlphaRef, 1);
	gl.uniform1i(uniform.uUseLightmap, true);
	gl.uniform1i(uniform.uLightmap, 1);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	gl.depthMask(true);
	const bytes = LIGHTMAP_STRIDE * 4;
	gl.vertexAttribPointer(attribute.aPosition, 4, gl.FLOAT, false, bytes, 0);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, bytes, 4 * 4);
	gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, bytes, 6 * 4);
	gl.enableVertexAttribArray(attribute.aLightCoord);
	gl.vertexAttribPointer(attribute.aLightCoord, 2, gl.FLOAT, false, bytes, 10 * 4);
	for (const command of _auxiliary) {
		const texture = _textures.get(command.texture);
		const lightmap = _textures.get(command.lightmap) || _textures.get(WHITE_TEXTURE);
		if (!texture || !lightmap) {
			continue;
		}
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D, lightmap);
		if (_clampSampler) {
			gl.bindSampler(1, _clampSampler);
		}
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, texture);
		if (_wrapSampler) {
			gl.bindSampler(0, _wrapSampler);
		}
		gl.bufferData(gl.ARRAY_BUFFER, command.data, gl.STREAM_DRAW);
		gl.drawArrays(gl.TRIANGLES, 0, command.count);
	}
	_auxiliary.length = 0;
	if (gl.bindSampler) {
		gl.bindSampler(0, null);
		gl.bindSampler(1, null);
	}
	gl.disableVertexAttribArray(attribute.aLightCoord);
	gl.uniform1i(uniform.uUseLightmap, false);
	const stride = STRIDE * 4;
	gl.vertexAttribPointer(attribute.aPosition, 4, gl.FLOAT, false, stride, 0);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, stride, 4 * 4);
	gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, stride, 6 * 4);
}

/** the outline's colour (r, g, b, a): green, as the client's effect capture outline draws it */
const OUTLINE_COLOR = [0, 1, 0, 1];

/**
 * The edges of every queued triangle as line vertices (two per edge), at the
 * triangle's own screen points: where the effect draws, whatever its blend
 *
 * @return {Float32Array}
 */
function outlineLines() {
	const entries = Object.values(_queues).flatMap(queue => queue.entries);
	const lines = new Float32Array(entries.length * 6 * STRIDE);
	let o = 0;
	for (const { data } of entries) {
		for (let edge = 0; edge < 3; edge++) {
			for (const corner of [edge, (edge + 1) % 3]) {
				lines.set(data.subarray(corner * STRIDE, corner * STRIDE + 4), o);
				lines.set(OUTLINE_COLOR, o + 6);
				o += STRIDE;
			}
		}
	}
	return lines;
}

/** the outline, untextured and on top of everything (depth test off, as the caller left it) */
function drawOutline(gl, lines) {
	const texture = _textures.get(WHITE_TEXTURE);
	if (!texture) {
		return;
	}
	const uniform = _program.uniform;
	gl.uniform1i(uniform.uFogUse, false);
	gl.uniform1i(uniform.uAlphaLess, false);
	gl.uniform1f(uniform.uAlphaRef, 0);
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	gl.depthMask(false);
	gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STREAM_DRAW);
	gl.drawArrays(gl.LINES, 0, lines.length / STRIDE);
}

/** std::sort of a depth-sorted queue: smallest rhw (farthest) first, ties in submission order */
function sortQueue(queue) {
	queue.entries.sort((a, b) => a.depth - b.depth);
}

/** depthTest and commandMode both set */
function writesDepth(entry) {
	return (entry.depthFlags & 0xff) !== 0 && (entry.depthFlags & 0xff00) !== 0;
}

/**
 * @param {object} gl
 * @param {Queue} queue
 * @param {object} mode fog; sorted; custom (the triangle's blend) or src / dst;
 *   write (depth writes) or perCommandWrite (writesDepth); ref and less (alpha
 *   test, ref 1 by default) or perCommandRef (1 if it writes depth, else ref);
 *   nearAlpha (queue_0234: alpha blend from depth 0.99); keep (draw it again);
 *   wrap (D3DTADDRESS_WRAP; the client's default is clamp)
 */
function drawQueue(gl, queue, mode) {
	const entries = queue.entries;
	if (!entries.length) {
		return;
	}
	if (mode.sorted) {
		sortQueue(queue);
	}
	const uniform = _program.uniform;
	gl.uniform1i(uniform.uFogUse, mode.fog);
	if (mode.wrap && gl.createSampler) {
		if (!_wrapSampler) {
			_wrapSampler = gl.createSampler();
			gl.samplerParameteri(_wrapSampler, gl.TEXTURE_WRAP_S, gl.REPEAT);
			gl.samplerParameteri(_wrapSampler, gl.TEXTURE_WRAP_T, gl.REPEAT);
			gl.samplerParameteri(_wrapSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.samplerParameteri(_wrapSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		}
		gl.bindSampler(0, _wrapSampler);
	}
	gl.uniform1i(uniform.uAlphaLess, !!mode.less);

	// Pack all renderable triangles into a single flat upload buffer and split into contiguous runs
	// using direct field comparison (no per-entry strings, arrays, or per-run Float32Array allocations).
	const entryFloats = STRIDE * 3;
	const neededFloats = entries.length * entryFloats;
	if (_drawBuf.length < neededFloats) {
		let nextLen = _drawBuf.length || entryFloats * 256;
		while (nextLen < neededFloats) {
			nextLen *= 2;
		}
		_drawBuf = new Float32Array(nextLen);
	}

	let runCount = 0;
	let vertexOffset = 0;
	let floatOffset = 0;
	let curRun = null;

	const useNearAlpha = !!mode.nearAlpha;
	const useCustom = !!mode.custom;
	const perCommandWrite = !!mode.perCommandWrite;
	const fixedWrite = !!mode.write;
	const perCommandRef = !!mode.perCommandRef;
	const fixedRef = mode.ref || 1;
	const modeSrc = mode.src;
	const modeDst = mode.dst;

	for (let i = 0; i < entries.length; ++i) {
		const entry = entries[i];
		const texture = _textures.get(entry.texture);
		if (!texture) {
			continue;
		}

		let src, dst;
		if (useNearAlpha && entry.depth >= 0.99) {
			src = gl.SRC_ALPHA;
			dst = gl.ONE_MINUS_SRC_ALPHA;
		} else if (useCustom) {
			// gl.ZERO is 0: D3DBLEND_ZERO (1) must not fall back (Shadow Clock's kagekakusi darkens with
			// ZERO / INVSRCALPHA; with `||` its smoke drew as the texture's green)
			src = _blend[entry.sourceBlend] ?? gl.SRC_ALPHA;
			dst = _blend[entry.destinationBlend] ?? gl.ONE_MINUS_SRC_ALPHA;
		} else {
			src = modeSrc;
			dst = modeDst;
		}

		const write = perCommandWrite ? writesDepth(entry) : fixedWrite;
		const ref = perCommandRef && writesDepth(entry) ? 1 : fixedRef;

		_drawBuf.set(entry.data, floatOffset);
		floatOffset += entryFloats;

		if (
			!curRun ||
			curRun.texture !== texture ||
			curRun.src !== src ||
			curRun.dst !== dst ||
			curRun.write !== write ||
			curRun.ref !== ref
		) {
			curRun =
				_drawRuns[runCount] ||
				(_drawRuns[runCount] = { texture: null, src: 0, dst: 0, write: false, ref: 1, first: 0, count: 0 });
			runCount++;
			curRun.texture = texture;
			curRun.src = src;
			curRun.dst = dst;
			curRun.write = write;
			curRun.ref = ref;
			curRun.first = vertexOffset;
			curRun.count = 0;
		}

		curRun.count += 3;
		vertexOffset += 3;
	}

	if (runCount > 0) {
		gl.bufferData(gl.ARRAY_BUFFER, _drawBuf.subarray(0, floatOffset), gl.STREAM_DRAW);

		let lastTex = null;
		let lastSrc = -1;
		let lastDst = -1;
		let lastWrite = null;
		let lastRef = -1;

		for (let r = 0; r < runCount; ++r) {
			const run = _drawRuns[r];
			if (run.texture !== lastTex) {
				gl.bindTexture(gl.TEXTURE_2D, (lastTex = run.texture));
			}
			if (run.src !== lastSrc || run.dst !== lastDst) {
				lastSrc = run.src;
				lastDst = run.dst;
				if (mode.overUI) {
					// premultiplied colour and coverage: an additive blend lights what is beneath and covers
					// none of it, the others cover it by their alpha
					const additive = run.dst === gl.ONE;
					gl.blendFuncSeparate(
						run.src,
						run.dst,
						additive ? gl.ZERO : gl.ONE,
						additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA
					);
				} else {
					gl.blendFunc(run.src, run.dst);
				}
			}
			if (run.write !== lastWrite) {
				gl.depthMask((lastWrite = run.write));
			}
			if (run.ref !== lastRef) {
				gl.uniform1f(uniform.uAlphaRef, (lastRef = run.ref));
			}
			gl.drawArrays(gl.TRIANGLES, run.first, run.count);
			run.texture = null;
		}
	}

	if (mode.wrap && gl.bindSampler) {
		gl.bindSampler(0, null);
	}
	if (!mode.keep) {
		queue.clear();
	}
}
