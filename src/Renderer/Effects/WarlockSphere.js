import WebGL from 'Utils/WebGL.js';
import Texture from 'Utils/Texture.js';
import glMatrix from 'Utils/gl-matrix.js';
import Client from 'Core/Client.js';
import Camera from 'Renderer/Camera.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Configs from 'Core/Configs.js';
import _vertexShader from './WarlockSphere.vs?raw';
import _fragmentShader from './WarlockSphere.fs?raw';

// Load dependencies
/**
 * @var {WebGLTexture}
 */
let _texture;

/**
 * @var {WebGLProgram}
 */
let _program;

/**
 * @var {WebGLBuffer}
 */
let _buffer;

const INSTANCE_FLOATS = 10;
const INSTANCE_STRIDE = INSTANCE_FLOATS * 4;
let _instanceBuffer = null;
let _instanceData = new Float32Array(256 * INSTANCE_FLOATS);
let _batchCount = 0;
const _texRotFlat = new Float32Array(5 * 16);
const _posRotFlat = new Float32Array(5 * 16);

function pushSphereQuad(pos, size, r, g, b, a, zIndex, rotIdx) {
	const needed = (_batchCount + 1) * INSTANCE_FLOATS;
	if (needed > _instanceData.length) {
		const next = new Float32Array(_instanceData.length * 2);
		next.set(_instanceData);
		_instanceData = next;
	}
	let o = _batchCount * INSTANCE_FLOATS;
	_instanceData[o++] = pos[0];
	_instanceData[o++] = pos[1];
	_instanceData[o++] = pos[2];
	_instanceData[o++] = size;
	_instanceData[o++] = r;
	_instanceData[o++] = g;
	_instanceData[o++] = b;
	_instanceData[o++] = a;
	_instanceData[o++] = zIndex;
	_instanceData[o] = rotIdx;
	_batchCount++;
}

/**
 * @var {mat4}
 */
const mat4 = glMatrix.mat4;

const _rotationMatrices = (function () {
	const matrices = [];
	for (let i = 0; i < 5; i++) {
		matrices.push({
			posMat: mat4.create(),
			texMat: mat4.create()
		});
	}
	return matrices;
})();

const _textureMatrix = mat4.create();

const WLS = {
	FIRE: 68, // WLS_FIRE
	WIND: 69, // WLS_WIND
	WATER: 70, // WLS_WATER
	STONE: 71 // WLS_STONE
};

const SphereFiles = [];
SphereFiles[WLS.FIRE] = 'fireorb.bmp';
SphereFiles[WLS.WIND] = 'lightningorb.bmp';
SphereFiles[WLS.WATER] = 'waterorb.bmp';
SphereFiles[WLS.STONE] = 'stoneorb.bmp';

class WarlockSphere {
	constructor(entity, spheres) {
		this.position = entity.position;
		this.spheres = spheres ? spheres : [];

		this.initialAlpha = 0;
	}

	init(gl) {
		this.ready = true;
	}

	free(gl) {
		this.ready = false;
	}

	static init(gl) {
		_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
		_buffer = gl.createBuffer();
		_instanceBuffer = gl.createBuffer();

		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			new Float32Array([
				-1.0, -1.0, 0.0, 0.0, +1.0, -1.0, 1.0, 0.0, +1.0, +1.0, 1.0, 1.0, +1.0, +1.0, 1.0, 1.0, -1.0, +1.0, 0.0,
				1.0, -1.0, -1.0, 0.0, 0.0
			]),
			gl.STATIC_DRAW
		);

		Client.loadFile('data/texture/effect/thunder_center.bmp', buffer => {
			Texture.load(buffer, function () {
				const enableMipmap = Configs.get('enableMipmap');
				const ctx = this.getContext('2d');
				ctx.save();
				ctx.translate(this.width / 2, this.height / 2);
				// ctx.rotate( 45 / 180 * Math.PI);
				ctx.translate(-this.width / 2, -this.height / 2);
				ctx.drawImage(this, 0, 0);
				ctx.restore();

				_texture = gl.createTexture();
				gl.bindTexture(gl.TEXTURE_2D, _texture);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				if (enableMipmap) {
					gl.generateMipmap(gl.TEXTURE_2D);
				}

				WarlockSphere.ready = true;
			});
		});
	}

	static free(gl) {
		if (_texture) {
			gl.deleteTexture(_texture);
			_texture = null;
		}

		if (_program) {
			gl.deleteProgram(_program);
			_program = null;
		}

		if (_buffer) {
			gl.deleteBuffer(_buffer);
			_buffer = null;
		}

		if (_instanceBuffer) {
			gl.deleteBuffer(_instanceBuffer);
			_instanceBuffer = null;
		}

		this.ready = false;
	}

	static beforeRender(gl, modelView, projection, fog, tick) {
		const uniform = _program.uniform;
		const attribute = _program.attribute;
		gl.useProgram(_program);
		_batchCount = 0;

		let _matrix, offset;
		for (let i = 0, _len = _rotationMatrices.length; i < _len; i++) {
			const vcRad = ((Camera.angle[0] - 90) * Math.PI) / 180;
			const hcRad = (Camera.angle[1] * Math.PI) / 180;
			offset = (i * 2 * Math.PI) / _rotationMatrices.length;
			const rotRad = offset - (tick / 64 / 180) * Math.PI;

			mat4.identity(_textureMatrix);
			mat4.rotateX(_rotationMatrices[i].texMat, _textureMatrix, vcRad);
			mat4.rotateY(_rotationMatrices[i].texMat, _rotationMatrices[i].texMat, hcRad - rotRad);

			_matrix = _rotationMatrices[i].posMat;
			mat4.identity(_matrix);
			mat4.rotateY(_matrix, _matrix, rotRad);

			_texRotFlat.set(_rotationMatrices[i].texMat, i * 16);
			_posRotFlat.set(_matrix, i * 16);
		}

		// Bind matrix
		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);
		gl.uniformMatrix4fv(uniform['uTextureRotMats[0]'], false, _texRotFlat);
		gl.uniformMatrix4fv(uniform['uRotationMats[0]'], false, _posRotFlat);
		gl.uniform1f(uniform.uCameraZoom, Camera.zoom);

		// Texture
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, _texture);
		gl.uniform1i(uniform.uDiffuse, 0);

		// Enable all attributes
		gl.enableVertexAttribArray(attribute.aPosition);
		gl.enableVertexAttribArray(attribute.aTextureCoord);

		gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);

		gl.vertexAttribPointer(attribute.aPosition, 2, gl.FLOAT, false, 4 * 4, 0);
		gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 4, 2 * 4);

		gl.bindBuffer(gl.ARRAY_BUFFER, _instanceBuffer);
		if (attribute.aPosSize !== undefined) {
			gl.enableVertexAttribArray(attribute.aPosSize);
			gl.vertexAttribPointer(attribute.aPosSize, 4, gl.FLOAT, false, INSTANCE_STRIDE, 0);
			gl.vertexAttribDivisor(attribute.aPosSize, 1);
		}
		if (attribute.aColor !== undefined) {
			gl.enableVertexAttribArray(attribute.aColor);
			gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, INSTANCE_STRIDE, 16);
			gl.vertexAttribDivisor(attribute.aColor, 1);
		}
		if (attribute.aExtra !== undefined) {
			gl.enableVertexAttribArray(attribute.aExtra);
			gl.vertexAttribPointer(attribute.aExtra, 2, gl.FLOAT, false, INSTANCE_STRIDE, 32);
			gl.vertexAttribDivisor(attribute.aExtra, 1);
		}
	}

	render(gl, tick) {
		const alpha = this.initialAlpha;
		const pos = this.position;

		for (let i = this.spheres.length; i > 0; i--) {
			const rotIdx = i % _rotationMatrices.length;

			if (i > 10) {
				if (this.isCoin) {
					pushSphereQuad(pos, 0.3, 1.0, 0.9, 0.4, 0.2 * alpha, 0.0, rotIdx);
				} else {
					pushSphereQuad(pos, 0.55, 0.0, 0.0, 1.0, 0.2 * alpha, 0.0, rotIdx);
				}
			} else if (i > 5) {
				if (this.isCoin) {
					pushSphereQuad(pos, 0.2, 1.0, 0.9, 0.4, 0.4 * alpha, 0.01, rotIdx);
				} else {
					pushSphereQuad(pos, 0.35, 0.0, 0.0, 1.0, 0.6 * alpha, 0.01, rotIdx);
				}
			} else {
				if (this.isCoin) {
					pushSphereQuad(pos, 0.1, 1.0, 0.9, 0.4, 0.6 * alpha, 0.02, rotIdx);
					pushSphereQuad(pos, 0.05, 1.0, 1.0, 0.7, 1.0 * alpha, 0.03, rotIdx);
				} else {
					pushSphereQuad(pos, 0.25, 0.0, 0.0, 1.0, 1.0 * alpha, 0.02, rotIdx);
					pushSphereQuad(pos, 0.15, 0.8, 0.8, 1.0, 1.0 * alpha, 0.03, rotIdx);
				}
			}
		}

		if (this.initialAlpha < 1) {
			this.initialAlpha = Math.min(this.initialAlpha + 0.005, 1);
		}
	}

	static afterRender(gl) {
		if (_batchCount > 0) {
			gl.bindBuffer(gl.ARRAY_BUFFER, _instanceBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, _instanceData.subarray(0, _batchCount * INSTANCE_FLOATS), gl.DYNAMIC_DRAW);
			gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
			SpriteRenderer.runWithDepth(false, true, false, () => {
				gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, _batchCount);
			});
			_batchCount = 0;
		}

		const attribute = _program.attribute;
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.disableVertexAttribArray(attribute.aPosition);
		gl.disableVertexAttribArray(attribute.aTextureCoord);
		if (attribute.aPosSize !== undefined) {
			gl.vertexAttribDivisor(attribute.aPosSize, 0);
			gl.disableVertexAttribArray(attribute.aPosSize);
		}
		if (attribute.aColor !== undefined) {
			gl.vertexAttribDivisor(attribute.aColor, 0);
			gl.disableVertexAttribArray(attribute.aColor);
		}
		if (attribute.aExtra !== undefined) {
			gl.vertexAttribDivisor(attribute.aExtra, 0);
			gl.disableVertexAttribArray(attribute.aExtra);
		}
	}
}

WarlockSphere.renderBeforeEntities = false;
/**
 * Export
 */
export default WarlockSphere;
