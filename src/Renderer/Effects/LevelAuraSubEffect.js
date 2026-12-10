/**
 * Renderer/Effects/LevelAuraSubEffect.js
 *
 * Official max-level secondary aura effect (CLevel150SubEffect):
 *   - EF_LEVEL150_SUB (979): 4 blue pulse rings
 *   - EF_LEVEL160_SUB (1023): 4 yellow pulse rings
 *   - EF_LEVEL185_SUB (1227): 4 red-pink pulse rings
 *   - EF_LEVEL4TH_SUB (2276): 4 gold pulse rings
 *
 * Ported from CLevel150SubEffect (60 Hz tick clock, 5 units/cell).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import WebGL from 'Utils/WebGL.js';
import Altitude from 'Renderer/Map/Altitude.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import EffectTextureCache from 'Renderer/Effects/EffectTextureCache.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import _vertexShader from './EffectPrim.vs?raw';
import _fragmentShader from './LevelAura.fs?raw';

const DEG_TO_RAD = Math.PI / 180;
const TICK_MS = 1000 / 60;
const UNITS_PER_CELL = 5;
const QUAD_VERTS = 6;

const RING_COLORS = {
	[EffectConst.EF_LEVEL150_SUB]: [
		[105 / 255, 105 / 255, 1.0],
		[5 / 255, 5 / 255, 1.0],
		[55 / 255, 55 / 255, 1.0],
		[155 / 255, 155 / 255, 1.0]
	],
	[EffectConst.EF_LEVEL160_SUB]: [
		[1.0, 1.0, 105 / 255],
		[1.0, 1.0, 5 / 255],
		[1.0, 1.0, 55 / 255],
		[1.0, 1.0, 155 / 255]
	],
	[EffectConst.EF_LEVEL185_SUB]: [
		[1.0, 105 / 255, 105 / 255],
		[1.0, 5 / 255, 5 / 255],
		[1.0, 55 / 255, 55 / 255],
		[1.0, 155 / 255, 155 / 255]
	],
	[EffectConst.EF_LEVEL4TH_SUB]: [
		[1.0, 155 / 255, 0],
		[1.0, 155 / 255, 0],
		[1.0, 155 / 255, 0],
		[1.0, 155 / 255, 0]
	]
};

let _program = null;

function writeVertex(out, offset, x, y, z, u, v) {
	out[offset + 0] = x;
	out[offset + 1] = y;
	out[offset + 2] = z;
	out[offset + 3] = u;
	out[offset + 4] = v;
	return offset + 5;
}

class LevelAuraSubEffect {
	/**
	 * @param {Float32Array|number[]} position owner entity position
	 * @param {number} startTick
	 * @param {number} effectId EF_LEVEL150_SUB | EF_LEVEL160_SUB | EF_LEVEL185_SUB | EF_LEVEL4TH_SUB
	 */
	constructor(position, startTick, effectId) {
		this.position = position;
		this.startTick = startTick || 0;
		this.effectId = effectId || EffectConst.EF_LEVEL150_SUB;
		const palette = RING_COLORS[this.effectId] || RING_COLORS[EffectConst.EF_LEVEL150_SUB];

		this.particles = [];
		for (let ring = 0; ring < 4; ring++) {
			for (let index = 0; index < 2; index++) {
				this.particles.push({
					ring,
					rgb: palette[ring],
					angle: Math.floor(Math.random() * 360),
					alpha: 200,
					size: 10.0,
					height: 10.0,
					elapsedFrames: ring === 0 ? 0 : -20 * ring
				});
			}
		}

		this._ticks = 0;
		this._freed = false;
		this.buffer = null;
		this.texture = null;
		this.vertices = new Float32Array(QUAD_VERTS * 5);
		this.color = new Float32Array(4);
	}

	init(gl) {
		this._freed = false;
		this.buffer = gl.createBuffer();
		EffectTextureCache.getTextureWithFallback(
			gl,
			[
				'data/texture/effect/emp shock.tga',
				'data/texture/effect/emp shock.bmp',
				'data/texture/effect/cir0002.tga',
				'data/texture/effect/cir0002.bmp',
				'data/texture/effect/ring_blue.tga'
			],
			tex => {
				this.texture = tex;
				this.ready = true;
			},
			() => this._freed,
			{ preserveZeroAlphaRgb: true }
		);
	}

	reset() {
		this.ready = false;
		this.needInit = true;
		this.buffer = null;
		this.texture = null;
	}

	free(gl) {
		this._freed = true;
		this.ready = false;
		if (this.buffer && gl) {
			gl.deleteBuffer(this.buffer);
		}
		this.buffer = null;
		this.texture = null;
	}

	stepTick() {
		for (let i = 0; i < this.particles.length; i++) {
			const p = this.particles[i];
			if (p.elapsedFrames > 0) {
				p.size *= 1.02;
				if (p.size > 20.0) {
					p.alpha -= 3;
					if (p.alpha <= 0) {
						p.alpha = 200;
						p.size = 10.0;
						p.angle = Math.floor(Math.random() * 360);
					}
				}
			}
			p.elapsedFrames++;
		}
	}

	buildParticleGeometry(p, groundZ) {
		const out = this.vertices;
		const half = (p.size * 0.5) / UNITS_PER_CELL;
		const yCenter = -groundZ - p.height / UNITS_PER_CELL;
		const angleRad = p.angle * DEG_TO_RAD;
		const cosA = Math.cos(angleRad);
		const sinA = Math.sin(angleRad);
		const cx = this.position[0] + 0.5;
		const cz = this.position[1] + 0.5;

		const rx = cosA * half;
		const rz = sinA * half;
		const yTop = yCenter - half;
		const yBot = yCenter + half;

		const xLeft = cx - rx;
		const zLeft = cz - rz;
		const xRight = cx + rx;
		const zRight = cz + rz;

		let o = 0;
		o = writeVertex(out, o, xLeft, yTop, zLeft, 0.0, 0.0);
		o = writeVertex(out, o, xRight, yTop, zRight, 1.0, 0.0);
		o = writeVertex(out, o, xLeft, yBot, zLeft, 0.0, 1.0);
		o = writeVertex(out, o, xRight, yTop, zRight, 1.0, 0.0);
		o = writeVertex(out, o, xRight, yBot, zRight, 1.0, 1.0);
		writeVertex(out, o, xLeft, yBot, zLeft, 0.0, 1.0);
	}

	render(gl, tick) {
		if (!this.ready || !this.texture || !this.buffer) {
			return;
		}

		const targetTicks = Math.max(1, Math.floor((tick - this.startTick) / TICK_MS) + 1);
		if (targetTicks - this._ticks > 60) {
			this._ticks = targetTicks - 1;
		}
		while (this._ticks < targetTicks) {
			this.stepTick();
			this._ticks++;
		}

		const groundZ = Altitude.getCellHeight(this.position[0], this.position[1]);
		const attribute = _program.attribute;
		const colorUniform = _program.uniform.uColor;
		const self = this;

		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bindTexture(gl.TEXTURE_2D, this.texture);

		SpriteRenderer.runWithDepth(true, false, false, function () {
			gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

			for (let i = 0; i < self.particles.length; i++) {
				const p = self.particles[i];
				if (p.elapsedFrames <= 0 || p.alpha <= 0) {
					continue;
				}
				self.buildParticleGeometry(p, groundZ);
				gl.bufferData(gl.ARRAY_BUFFER, self.vertices, gl.DYNAMIC_DRAW);
				gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 4 * 5, 0);
				gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 5, 3 * 4);
				self.color[0] = p.rgb[0];
				self.color[1] = p.rgb[1];
				self.color[2] = p.rgb[2];
				self.color[3] = p.alpha / 255;
				gl.uniform4fv(colorUniform, self.color);
				gl.drawArrays(gl.TRIANGLES, 0, QUAD_VERTS);
			}
		});
	}

	static init(gl) {
		_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
		this.ready = true;
		this.renderBeforeEntities = true;
	}

	static free(gl) {
		if (_program) {
			gl.deleteProgram(_program);
			_program = null;
		}
		this.ready = false;
	}

	static beforeRender(gl, modelView, projection, fog) {
		const uniform = _program.uniform;
		const attribute = _program.attribute;

		gl.useProgram(_program);
		gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
		gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

		gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
		gl.uniform1f(uniform.uFogNear, fog.near);
		gl.uniform1f(uniform.uFogFar, fog.far);
		gl.uniform3fv(uniform.uFogColor, fog.color);

		gl.activeTexture(gl.TEXTURE0);
		gl.uniform1i(uniform.uDiffuse, 0);

		gl.enableVertexAttribArray(attribute.aPosition);
		gl.enableVertexAttribArray(attribute.aTextureCoord);
	}

	static afterRender(gl) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
		gl.disableVertexAttribArray(_program.attribute.aPosition);
		gl.disableVertexAttribArray(_program.attribute.aTextureCoord);
	}
}

export default LevelAuraSubEffect;
