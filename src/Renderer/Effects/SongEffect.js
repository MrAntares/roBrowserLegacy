/**
 * Renderer/Effects/SongEffect.js
 *
 * WebGL renderer for Bard/Dancer ground song effects (Bottom_Music, Bottom_Out,
 * TexturedMagicRing / RenderColorPlane, and TexturedGlow / PP_GI_5).
 */

import WebGL from 'Utils/WebGL.js';
import Client from 'Core/Client.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import {
	PRIM_TICK_MS,
	createSongState,
	advanceSongState,
	songVertexCount,
	buildSongGeometry
} from './SongEffectSim.js';
import _vertexShader from './SongEffect.vs?raw';
import _fragmentShader from './SongEffect.fs?raw';

let _program = null;
const _textureCache = new Map();
const _pendingTextures = new Map();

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

	Client.loadFile(
		filename,
		buffer => {
			WebGL.texture(gl, buffer, texture => {
				if (!_program) {
					gl.deleteTexture(texture);
					_pendingTextures.delete(filename);
					return;
				}
				_textureCache.set(filename, texture);
				_pendingTextures.delete(filename);
				waiters.forEach(cb => cb(texture));
			});
		},
		() => {
			_pendingTextures.delete(filename);
			waiters.forEach(cb => cb(null));
		}
	);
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
		this.vertices = new Float32Array(this.vertexCount * 5);
		const color = spec.color || [255, 255, 255];
		this.color = new Float32Array([color[0] / 255, color[1] / 255, color[2] / 255, 1]);
		this.additive = spec.blendMode !== 'alpha';
		this.dirty = true;
		this.texture = null;
		this.buffer = null;
		this.freed = false;
	}

	init(gl) {
		this.buffer = gl.createBuffer();
		this.dirty = true;

		loadSharedTexture(gl, this.texturePath, texture => {
			if (this.freed || !texture) {
				if (!texture) {
					this.needCleanUp = true;
				}
				return;
			}
			this.texture = texture;
			this.ready = true;
		});
	}

	reset() {
		this.ready = false;
		this.needInit = true;
		this.dirty = true;
		this.buffer = null;
		this.texture = null;
	}

	free(gl) {
		this.freed = true;
		this.ready = false;

		if (this.buffer) {
			gl.deleteBuffer(this.buffer);
			this.buffer = null;
		}
		// Shared textures are freed in static SongEffect.free(gl)
		this.texture = null;
	}

	render(gl, tick) {
		if (!this.texture || !this.buffer || !_program) {
			return;
		}

		const frame = Math.max(0, Math.floor((tick - this.startTick) / PRIM_TICK_MS));
		const attribute = _program.attribute;
		const uniform = _program.uniform;

		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

		if (advanceSongState(this.state, frame) || this.dirty) {
			buildSongGeometry(this.vertices, this.state, this.position);
			gl.bufferData(gl.ARRAY_BUFFER, this.vertices, gl.DYNAMIC_DRAW);
			this.dirty = false;
		}

		gl.bindTexture(gl.TEXTURE_2D, this.texture);
		gl.uniform1i(uniform.uKeyBlack, this.isBmp ? 1 : 0);

		gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 4 * 5, 0);
		gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 5, 3 * 4);

		gl.blendFunc(gl.SRC_ALPHA, this.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);

		if (this.state.mode === 'bottom_out') {
			SpriteRenderer.runWithDepth(true, false, true, () => {
				for (let i = 0; i < this.state.slots.length; i++) {
					const alpha = this.state.slots[i].alpha / 255;
					if (alpha <= 0) {
						continue;
					}
					this.color[3] = alpha;
					gl.uniform4fv(uniform.uColor, this.color);
					gl.drawArrays(gl.TRIANGLES, i * 6, 6);
				}
			});
			return;
		}

		const alpha =
			this.state.mode === 'color_plane'
				? this.state.slots[0].alpha / 255
				: this.state.alpha / 255;

		if (alpha <= 0) {
			return;
		}

		this.color[3] = alpha;
		gl.uniform4fv(uniform.uColor, this.color);

		SpriteRenderer.runWithDepth(true, false, true, () => {
			gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
		});
	}

	static init(gl) {
		if (!_program) {
			_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
		}
		this.ready = true;
		this.renderBeforeEntities = false;
	}

	static free(gl) {
		if (_program) {
			gl.deleteProgram(_program);
			_program = null;
		}

		_textureCache.forEach(texture => gl.deleteTexture(texture));
		_textureCache.clear();
		_pendingTextures.clear();

		this.ready = false;
	}

	static beforeRender(gl, modelView, projection, fog) {
		const uniform = _program.uniform;
		const attribute = _program.attribute;

		gl.useProgram(_program);
		gl.enable(gl.BLEND);

		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(uniform.uDiffuse, 0);

		gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
		gl.uniform1f(uniform.uFogNear, fog.near);
		gl.uniform1f(uniform.uFogFar, fog.far);
		gl.uniform3fv(uniform.uFogColor, fog.color);

		gl.enableVertexAttribArray(attribute.aPosition);
		gl.enableVertexAttribArray(attribute.aTextureCoord);
	}

	static afterRender(gl) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.disableVertexAttribArray(_program.attribute.aPosition);
		gl.disableVertexAttribArray(_program.attribute.aTextureCoord);
	}
}

export default SongEffect;
