/**
 * @module Renderer/Map/Models
 *
 * Rendering Models
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import _vertexShader from 'Renderer/Effects/Shaders/GLSL/Models.vs?raw';
import _fragmentShader from 'Renderer/Effects/Shaders/GLSL/Models.fs?raw';
import WebGL from 'Utils/WebGL.js';
import OccluderFade from 'Renderer/Map/OccluderFade.js';
import { OPAQUE_REF, isAlphaTexture, setAlphaTest, viewDepth, drawSortedAlphaQueue } from 'Renderer/Map/ModelAlpha.js';

/**
 * @let {WebGLProgram}
 */
let _program = null;

/**
 * @let {WebGLBuffer}
 */
let _buffer = null;

/**
 * @let {Array} list of meshes
 */
const _objects = [];

/**
 * @let {Array} batched draw calls (grouped by texture)
 */
const _batches = [];

/**
 * @let {boolean} whether all textures are loaded and batches are built
 */
let _batchesReady = false;

/**
 * @let {number} count of textures still loading
 */
let _pendingTextures = 0;

/**
 * Build batched draw calls by merging consecutive objects with the same texture.
 * Objects sharing the same texture with contiguous vertex ranges are merged
 * into a single draw call, reducing GPU state changes.
 */
function buildBatches() {
	_batches.length = 0;
	let current = null;

	for (let i = 0, count = _objects.length; i < count; ++i) {
		if (!_objects[i].complete) {
			continue;
		}

		// Can merge if same texture, same queue and contiguous vertex range; an alpha part stays alone, to be sorted
		if (
			current &&
			!_objects[i].alphaTexture &&
			current.texture === _objects[i].texture &&
			current.flag === _objects[i].flag &&
			current.vertOffset + current.vertCount === _objects[i].vertOffset
		) {
			current.vertCount += _objects[i].vertCount;
		} else {
			current = {
				texture: _objects[i].texture,
				alphaTexture: _objects[i].alphaTexture,
				flag: _objects[i].flag,
				sortPos: _objects[i].sortPos,
				vertOffset: _objects[i].vertOffset,
				vertCount: _objects[i].vertCount
			};
			_batches.push(current);
		}
	}

	_batchesReady = true;
}

/**
 * Initialize models
 *
 * @param {object} gl context
 * @param {object} data ( models )
 */
function init(gl, data) {
	const objects = data.infos;
	const count = objects.length;
	_objects.length = count;
	_batchesReady = false;
	_pendingTextures = count;

	// Bind buffer
	if (!_buffer) {
		_buffer = gl.createBuffer();
	}

	if (!_program) {
		_program = WebGL.createShaderProgram(gl, _vertexShader, OccluderFade.injectShader(_fragmentShader));
	}

	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
	gl.bufferData(gl.ARRAY_BUFFER, data.buffer, gl.STATIC_DRAW);

	// the draws using each texture: a texture is uploaded once for all of them
	const users = new Map();

	function onTextureLoaded(texture, key) {
		for (const index of users.get(key)) {
			_objects[index].texture = texture;
			_objects[index].complete = true;
			_pendingTextures--;
		}

		// Rebuild batches when all textures are loaded
		if (_pendingTextures <= 0) {
			buildBatches();
		}
	}

	// Fetch all images, and draw them in a mega-texture
	for (let i = 0; i < count; ++i) {
		if (!_objects[i]) {
			_objects[i] = {};
		}

		_objects[i].vertCount = data.infos[i].vertCount;
		_objects[i].vertOffset = data.infos[i].vertOffset;
		// the client's queue: a TGA/PNG texture is drawn in the alpha queue, the placement's RSW flag picks its
		// depth writes there (ModelAlpha.js)
		_objects[i].alphaTexture = isAlphaTexture(data.infos[i].filename);
		_objects[i].flag = data.infos[i].flag | 0;
		_objects[i].sortPos = data.infos[i].sortPos || null;
		_objects[i].alphaEntry = null;
		_objects[i].complete = false;

		// one draw per texture and placement flag, or per TGA/PNG part (MapLoader.mergeMeshes): those share the
		// texture. Without a file name (the model viewer) each draw has its own.
		const key = data.infos[i].filename ?? i;
		if (users.has(key)) {
			users.get(key).push(i);
		} else {
			users.set(key, [i]);
		}
	}

	// Uploaded once every draw is listed: a TGA loads at once, calling back before the loop above would end
	for (const [key, indices] of users) {
		const first = indices[0];
		// in the client's 16-bit format
		WebGL.worldTexture(gl, data.infos[first].texture, _objects[first].alphaTexture, onTextureLoaded, key);
	}
}

/**
 * Issue the draw calls for every loaded mesh
 *
 * @param {object} gl context
 * @param {function(object): boolean} [filter] which batches/meshes to draw, all by default
 */
function drawMeshes(gl, filter) {
	let i, count;

	if (_batchesReady) {
		// Optimized path: use pre-built batches with conditional texture binding
		let lastTexture = null;
		for (i = 0, count = _batches.length; i < count; ++i) {
			if (filter && !filter(_batches[i])) {
				continue;
			}
			if (_batches[i].texture !== lastTexture) {
				gl.bindTexture(gl.TEXTURE_2D, _batches[i].texture);
				lastTexture = _batches[i].texture;
			}
			gl.drawArrays(gl.TRIANGLES, _batches[i].vertOffset, _batches[i].vertCount);
		}
	} else {
		// Fallback: render individually while textures are still loading
		for (i = 0, count = _objects.length; i < count; ++i) {
			if (_objects[i].complete && (!filter || filter(_objects[i]))) {
				gl.bindTexture(gl.TEXTURE_2D, _objects[i].texture);
				gl.drawArrays(gl.TRIANGLES, _objects[i].vertOffset, _objects[i].vertCount);
			}
		}
	}
}

/**
 * Bind program, uniforms and vertex layout shared by both model passes
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {object} fog structure
 * @param {object} light structure
 */
function bind(gl, modelView, projection, fog, light) {
	const uniform = _program.uniform;
	const attribute = _program.attribute;

	gl.useProgram(_program);

	// Bind matrix
	gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
	gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

	// The map's diffuse and ambient are baked into the vertices (ModelLighting.js); the weather colour stays live
	gl.uniform3fv(uniform.uLightEnv, light.env);

	// Fog settings
	gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
	gl.uniform1f(uniform.uFogNear, fog.near);
	gl.uniform1f(uniform.uFogFar, fog.far);
	gl.uniform3fv(uniform.uFogColor, fog.color);

	// Enable all attributes
	gl.enableVertexAttribArray(attribute.aPosition);
	gl.enableVertexAttribArray(attribute.aVertexNormal);
	gl.enableVertexAttribArray(attribute.aTextureCoord);

	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);

	// Link attribute
	gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 9 * 4, 0);
	gl.vertexAttribPointer(attribute.aVertexNormal, 3, gl.FLOAT, false, 9 * 4, 3 * 4);
	// the ninth float (the RSM alpha) is left unread: the client draws a model with its actor's alpha
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 9 * 4, 6 * 4);

	// Textures
	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);
}

/**
 * Release the vertex layout
 *
 * @param {object} gl context
 */
function unbind(gl) {
	const attribute = _program.attribute;

	// Is it needed ?
	gl.disableVertexAttribArray(attribute.aPosition);
	gl.disableVertexAttribArray(attribute.aVertexNormal);
	gl.disableVertexAttribArray(attribute.aTextureCoord);
}

/**
 * Render models (opaque pass)
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {mat3} normalMat
 * @param {object} fog structure
 * @param {object} light structure
 */
function render(gl, modelView, projection, normalMat, fog, light) {
	const uniform = _program.uniform;
	bind(gl, modelView, projection, fog, light);
	// the client's opaque queue: BMP/JPG textures, alpha tested at 207, not blended
	setAlphaTest(gl, uniform, OPAQUE_REF, false, true);
	OccluderFade.renderOpaque(gl, uniform, () => drawMeshes(gl, isOpaque));
	setAlphaTest(gl, uniform, 1, false, false);
	OccluderFade.renderQuery(gl, uniform, () => drawMeshes(gl), OccluderFade.QUERY.MODELS);
	unbind(gl);
}

/**
 * Render the models' alpha queue (TGA/PNG textures), after the sprites as the client draws it
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {mat3} normalMat
 * @param {object} fog structure
 * @param {object} light structure
 * @param {boolean} twoPass the RSW flag
 */
function renderAlpha(gl, modelView, projection, normalMat, fog, light, twoPass) {
	const entries = [];
	collectAlpha(gl, modelView, projection, normalMat, fog, light, entries);
	drawSortedAlphaQueue(gl, twoPass, entries);
}

/**
 * The binding the shared alpha queue switches to for a static model part (ModelAlpha.drawSortedAlphaQueue)
 */
const _alphaFrame = { modelView: null, projection: null, fog: null, light: null };

const _alphaOwner = {
	gl: null,
	uniform: null,
	frame: _alphaFrame,
	lastTexture: null,
	begin() {
		const { gl, frame } = this;
		// drawn after the sprites: leave their vertex array alone
		gl.bindVertexArray(null);
		this.lastTexture = null;
		bind(gl, frame.modelView, frame.projection, frame.fog, frame.light);
		OccluderFade.setUniforms(gl, this.uniform, OccluderFade.opaqueMode());
	},
	draw(part) {
		if (part.texture !== this.lastTexture) {
			this.lastTexture = part.texture;
			this.gl.bindTexture(this.gl.TEXTURE_2D, part.texture);
		}
		this.gl.drawArrays(this.gl.TRIANGLES, part.vertOffset, part.vertCount);
	},
	end() {
		this.lastTexture = null;
		unbind(this.gl);
	}
};

/**
 * Add the models' alpha parts (TGA/PNG textures) to this frame's alpha queue, each keyed on its view depth
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {mat3} normalMat
 * @param {object} fog structure
 * @param {object} light structure
 * @param {Array<object>} out the queue
 */
function collectAlpha(gl, modelView, projection, normalMat, fog, light, out) {
	if (!_program) {
		return;
	}
	const parts = _batchesReady ? _batches : _objects;
	_alphaOwner.gl = gl;
	_alphaOwner.uniform = _program.uniform;
	_alphaFrame.modelView = modelView;
	_alphaFrame.projection = projection;
	_alphaFrame.fog = fog;
	_alphaFrame.light = light;
	for (let i = 0, count = parts.length; i < count; ++i) {
		const part = parts[i];
		if (!part.alphaTexture || (!_batchesReady && !part.complete)) {
			continue;
		}
		const p = part.sortPos;
		if (!part.alphaEntry) {
			part.alphaEntry = { depth: 0, flag: part.flag, owner: _alphaOwner, part };
		}
		part.alphaEntry.depth = p ? viewDepth(modelView, p[0], p[1], p[2]) : 0;
		out.push(part.alphaEntry);
	}
}

function isOpaque(part) {
	return !part.alphaTexture;
}

function isAlpha(part) {
	return part.alphaTexture;
}

/**
 * Render the faded (see-through) part of the models, translucent.
 * Call after opaque scene elements so they remain visible behind it.
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {mat3} normalMat
 * @param {object} fog structure
 * @param {object} light structure
 */
function renderFaded(gl, modelView, projection, normalMat, fog, light) {
	if (!OccluderFade.needsBlendPass()) {
		return;
	}

	const uniform = _program.uniform;
	bind(gl, modelView, projection, fog, light);
	OccluderFade.renderBlend(gl, uniform, () => {
		setAlphaTest(gl, uniform, OPAQUE_REF, false, true);
		drawMeshes(gl, isOpaque);
		setAlphaTest(gl, uniform, 1, false, false);
		drawMeshes(gl, isAlpha);
	});
	unbind(gl);
}

/**
 * Clean textures/buffer from memory
 *
 * @param {object} gl context
 */
function free(gl) {
	let i, count;

	if (_buffer) {
		gl.deleteBuffer(_buffer);
		_buffer = null;
	}

	if (_program) {
		gl.deleteProgram(_program);
		_program = null;
	}

	for (i = 0, count = _objects.length; i < count; ++i) {
		gl.deleteTexture(_objects[i].texture);
	}

	_objects.length = 0;
	_batches.length = 0;
	_batchesReady = false;
}

/**
 * Export
 */
export default {
	init: init,
	render: render,
	renderAlpha: renderAlpha,
	collectAlpha: collectAlpha,
	renderFaded: renderFaded,
	free: free
};
