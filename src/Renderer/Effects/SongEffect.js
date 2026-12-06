/**
 * Renderer/Effects/SongEffect.js
 *
 * Batched WebGL renderer for Bard/Dancer ground song effects (Bottom_Music,
 * Bottom_Out, TexturedMagicRing / RenderColorPlane, and TexturedGlow / PP_GI_5).
 *
 * All SongEffect instances share one EffectManager bucket, one dynamic VBO,
 * and are drawn in batches grouped by (texture, blendMode, tint color).
 */

import WebGL from 'Utils/WebGL.js';
import Client from 'Core/Client.js';
import {
	PRIM_TICK_MS,
	VERTEX_STRIDE,
	createSongState,
	advanceSongState,
	songVertexCount,
	buildSongGeometry
} from './SongEffectSim.js';
import _vertexShader from './SongEffect.vs?raw';
import _fragmentShader from './SongEffect.fs?raw';

let _program = null;
let _batchBuffer = null;
const _textureCache = new Map();
const _pendingTextures = new Map();
const _batches = new Map();

const INITIAL_BATCH_FLOATS = 49 * 6 * VERTEX_STRIDE; // 1 full 7x7 song

function toTextureSource(filename, buffer) {
	if (typeof buffer === 'string') {
		return buffer;
	}
	const extMatch = filename.match(/\.([^.]+)$/);
	const ext = extMatch ? extMatch[1].toLowerCase() : '';
	if (ext === 'tga') {
		return buffer;
	}
	// Create a fresh object URL per decode because Texture.load revokes blob URLs after decoding.
	return URL.createObjectURL(new Blob([buffer], { type: 'image/' + ext }));
}

function loadSharedTexture(gl, filename, onReady) {
	if (_textureCache.has(filename)) {
		onReady(_textureCache.get(filename));
		return;
	}

	if (_pendingTextures.has(filename)) {
		_pendingTextures.get(filename).push(onReady);
		return;
	}

	const waiters = [onReady];
	_pendingTextures.set(filename, waiters);

	const failPending = () => {
		if (_pendingTextures.get(filename) === waiters) {
			_pendingTextures.delete(filename);
		}
		waiters.forEach(cb => cb(null));
	};

	Client.getRawFile(
		filename,
		buffer => {
			if (!buffer || !_program) {
				failPending();
				return;
			}
			const source = toTextureSource(filename, buffer);
			WebGL.loadTexture(
				gl,
				source,
				texture => {
					if (!_program) {
						if (!gl.isContextLost || !gl.isContextLost()) {
							gl.deleteTexture(texture);
						}
						failPending();
						return;
					}
					_textureCache.set(filename, texture);
					if (_pendingTextures.get(filename) === waiters) {
						_pendingTextures.delete(filename);
					}
					waiters.forEach(cb => cb(texture));
				},
				failPending
			);
		},
		failPending
	);
}

function getOrCreateBatch(key, texture, additive, isBmp, color) {
	let batch = _batches.get(key);
	if (!batch) {
		batch = {
			texture,
			additive,
			isBmp,
			color,
			data: new Float32Array(INITIAL_BATCH_FLOATS),
			floatCount: 0
		};
		_batches.set(key, batch);
	}
	return batch;
}

class SongEffect {
	/**
	 * @param {object} spec song effect specification
	 * @param {Array} position [x, y, z] in map cells
	 * @param {number} startTick
	 */
	constructor(spec, position, startTick) {
		this.spec = spec;
		this.position = position;
		this.startTick = startTick;
		this.texturePath =
			typeof spec.texture === 'function' ? spec.texture() : spec.texture;
		this.isBmp = this.texturePath.toLowerCase().endsWith('.bmp');
		this.state = createSongState(spec);
		this.vertexCount = songVertexCount(this.state);
		this.vertices = new Float32Array(this.vertexCount * VERTEX_STRIDE);
		const color = spec.color || [255, 255, 255];
		this.color = new Float32Array([color[0] / 255, color[1] / 255, color[2] / 255]);
		this.additive = spec.blendMode !== 'alpha';
		this.batchKey = `${this.texturePath}|${this.additive ? 1 : 0}|${color[0]},${color[1]},${color[2]}`;
		this.batch = null;
		this.dirty = true;
		this.texture = null;
		this.freed = false;
	}

	init(gl) {
		this.dirty = true;

		loadSharedTexture(gl, this.texturePath, texture => {
			if (this.freed || !texture) {
				if (!texture) {
					this.needCleanUp = true;
				}
				return;
			}
			this.texture = texture;
			this.batch = getOrCreateBatch(this.batchKey, texture, this.additive, this.isBmp, this.color);
			this.ready = true;
		});
	}

	reset() {
		this.ready = false;
		this.needInit = true;
		this.dirty = true;
		this.texture = null;
		this.batch = null;
	}

	free() {
		this.freed = true;
		this.ready = false;
		this.texture = null;
		this.batch = null;
	}

	render(gl, tick) {
		if (!this.batch || !_program) {
			return;
		}

		const frame = Math.max(0, Math.floor((tick - this.startTick) / PRIM_TICK_MS));
		if (advanceSongState(this.state, frame) || this.dirty) {
			buildSongGeometry(this.vertices, this.state, this.position);
			this.dirty = false;
		}

		const batch = this.batch;
		const needed = batch.floatCount + this.vertices.length;
		if (needed > batch.data.length) {
			const next = new Float32Array(Math.max(needed, batch.data.length * 2));
			next.set(batch.data.subarray(0, batch.floatCount));
			batch.data = next;
		}
		batch.data.set(this.vertices, batch.floatCount);
		batch.floatCount = needed;
	}

	static init(gl) {
		if (!_program) {
			_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
			_batchBuffer = gl.createBuffer();
		}
		this.ready = true;
		this.renderBeforeEntities = false;
	}

	static free(gl) {
		if (_program) {
			gl.deleteProgram(_program);
			_program = null;
		}

		if (_batchBuffer) {
			gl.deleteBuffer(_batchBuffer);
			_batchBuffer = null;
		}

		_textureCache.forEach(texture => gl.deleteTexture(texture));
		_textureCache.clear();
		_pendingTextures.clear();
		_batches.clear();

		this.ready = false;
	}

	static beforeRender(gl, modelView, projection, fog) {
		const uniform = _program.uniform;
		const attribute = _program.attribute;

		_batches.forEach(batch => {
			batch.floatCount = 0;
		});

		gl.useProgram(_program);
		gl.enable(gl.BLEND);
		gl.enable(gl.DEPTH_TEST);
		gl.depthMask(false);

		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(uniform.uDiffuse, 0);

		gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
		gl.uniform1f(uniform.uFogNear, fog.near);
		gl.uniform1f(uniform.uFogFar, fog.far);
		gl.uniform3fv(uniform.uFogColor, fog.color);

		gl.bindBuffer(gl.ARRAY_BUFFER, _batchBuffer);
		const strideBytes = VERTEX_STRIDE * 4;
		gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, strideBytes, 0);
		gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, strideBytes, 3 * 4);
		gl.vertexAttribPointer(attribute.aAlpha, 1, gl.FLOAT, false, strideBytes, 5 * 4);

		gl.enableVertexAttribArray(attribute.aPosition);
		gl.enableVertexAttribArray(attribute.aTextureCoord);
		gl.enableVertexAttribArray(attribute.aAlpha);
	}

	static afterRender(gl) {
		if (!_program || !_batchBuffer) {
			return;
		}

		const uniform = _program.uniform;
		const attribute = _program.attribute;

		gl.bindBuffer(gl.ARRAY_BUFFER, _batchBuffer);

		_batches.forEach(batch => {
			if (batch.floatCount === 0) {
				return;
			}

			gl.bindTexture(gl.TEXTURE_2D, batch.texture);
			gl.uniform1i(uniform.uKeyBlack, batch.isBmp ? 1 : 0);
			gl.uniform3fv(uniform.uColor, batch.color);
			gl.blendFunc(gl.SRC_ALPHA, batch.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);

			gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.floatCount), gl.DYNAMIC_DRAW);
			gl.drawArrays(gl.TRIANGLES, 0, batch.floatCount / VERTEX_STRIDE);
		});

		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.depthMask(true);
		gl.disableVertexAttribArray(attribute.aPosition);
		gl.disableVertexAttribArray(attribute.aTextureCoord);
		gl.disableVertexAttribArray(attribute.aAlpha);
	}
}

export default SongEffect;
