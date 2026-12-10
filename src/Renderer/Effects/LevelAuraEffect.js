/**
 * Renderer/Effects/LevelAuraEffect.js
 *
 * Official max-level primary aura effect (CLevel150Effect):
 *   - EF_LEVEL150 (978): Blue bubble rings + ground shocks
 *   - EF_LEVEL160 (1022): Yellow bubble rings + ground shocks
 *   - EF_LEVEL185 (1226): Red-pink bubble rings + ground shocks
 *   - EF_LEVEL4TH (2275): Gold bubble rings + ground shocks
 *
 * Ported from CLevel150Effect (60 Hz tick clock, 5 units/cell).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import WebGL from 'Utils/WebGL.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Camera from 'Renderer/Camera.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import EffectTextureCache from 'Renderer/Effects/EffectTextureCache.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import _vertexShader from './EffectPrim.vs?raw';
import _fragmentShader from './LevelAura.fs?raw';

const DEG_TO_RAD = Math.PI / 180;
const TICK_MS = 1000 / 60;
const UNITS_PER_CELL = 5;
const BUBBLE_FRAMES = 27;
const BUBBLE_SEGMENTS = 21; // segments 1..21
const BAND_VERTS = BUBBLE_SEGMENTS * 6;
const SHOCK_VERTS = 6;
const SHOCK_LIFT = 0.05;

const SIN_80 = Math.sin(80 * DEG_TO_RAD);
const COS_80 = Math.cos(80 * DEG_TO_RAD);

const TIER_PALETTES = {
	[EffectConst.EF_LEVEL150]: {
		bubble: [100 / 255, 100 / 255, 1.0],
		shock2: [105 / 255, 105 / 255, 1.0],
		shock3: [35 / 255, 35 / 255, 1.0]
	},
	[EffectConst.EF_LEVEL160]: {
		bubble: [1.0, 1.0, 100 / 255],
		shock2: [1.0, 1.0, 105 / 255],
		shock3: [1.0, 1.0, 35 / 255]
	},
	[EffectConst.EF_LEVEL185]: {
		bubble: [1.0, 155 / 255, 155 / 255],
		shock2: [1.0, 155 / 255, 155 / 255],
		shock3: [1.0, 55 / 255, 55 / 255]
	},
	[EffectConst.EF_LEVEL4TH]: {
		bubble: [1.0, 155 / 255, 0],
		shock2: [1.0, 155 / 255, 0],
		shock3: [1.0, 155 / 255, 0]
	}
};

let _program = null;

function bubbleTexturePath(frame) {
	return `data/texture/effect/w_bubble${String(frame + 1).padStart(2, '0')}.tga`;
}

function writeVertex(out, offset, x, y, z, u, v) {
	out[offset + 0] = x;
	out[offset + 1] = y;
	out[offset + 2] = z;
	out[offset + 3] = u;
	out[offset + 4] = v;
	return offset + 5;
}

class LevelAuraEffect {
	/**
	 * @param {Float32Array|number[]} position owner entity position
	 * @param {number} startTick
	 * @param {number} effectId EF_LEVEL150 | EF_LEVEL160 | EF_LEVEL185 | EF_LEVEL4TH
	 */
	constructor(position, startTick, effectId) {
		this.position = position;
		this.startTick = startTick || 0;
		this.effectId = effectId || EffectConst.EF_LEVEL150;
		this.palette = TIER_PALETTES[this.effectId] || TIER_PALETTES[EffectConst.EF_LEVEL150];

		this.bands = [];
		const alphaOffsets = [45, 25];
		for (let setIdx = 0; setIdx < alphaOffsets.length; setIdx++) {
			const alphaOffset = alphaOffsets[setIdx];
			for (let ring = 0; ring < 4; ring++) {
				this.bands.push({
					ring,
					startAngle: ((ring + 2) * 90) % 360,
					speedParam: 30 - ring,
					tilt: 80,
					scale: 3.5,
					alpha: alphaOffset + (3 - ring) * 45,
					elapsedFrames: 0
				});
			}
		}

		this.shocks = [
			{ kind: 2, segment: 0, phase: 0, size: 11.0, rgb: this.palette.shock2 },
			{ kind: 2, segment: 1, phase: 180, size: 11.0, rgb: this.palette.shock2 },
			{ kind: 3, segment: 0, phase: 0, size: 18.0, rgb: this.palette.shock3 },
			{ kind: 3, segment: 1, phase: 180, size: 18.0, rgb: this.palette.shock3 }
		];

		this._ticks = 0;
		this._freed = false;
		this.buffer = null;
		this.bubbleTextures = new Array(BUBBLE_FRAMES).fill(null);
		this._fallbackBubbleTex = null;
		this.shock2Texture = null;
		this.shock3Texture = null;
		this.bandVertices = new Float32Array(BAND_VERTS * 5);
		this.shockVertices = new Float32Array(SHOCK_VERTS * 5);
		this.color = new Float32Array(4);
	}

	init(gl) {
		this._freed = false;
		this.buffer = gl.createBuffer();
		this.ready = true;

		const texOptions = { preserveZeroAlphaRgb: true };

		for (let i = 0; i < BUBBLE_FRAMES; i++) {
			EffectTextureCache.getTexture(
				gl,
				bubbleTexturePath(i),
				tex => {
					if (this._freed) {
						return;
					}
					this.bubbleTextures[i] = tex;
					if (!this._fallbackBubbleTex) {
						this._fallbackBubbleTex = tex;
					}
				},
				undefined,
				undefined,
				texOptions
			);
		}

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
				this.shock2Texture = tex;
			},
			() => this._freed,
			texOptions
		);

		EffectTextureCache.getTextureWithFallback(
			gl,
			['data/texture/effect/cir0002.tga', 'data/texture/effect/cir0002.bmp', 'data/texture/effect/ring_blue.tga'],
			tex => {
				this.shock3Texture = tex;
			},
			() => this._freed,
			texOptions
		);
	}

	reset() {
		this.ready = false;
		this.needInit = true;
		this.buffer = null;
		this.bubbleTextures.fill(null);
		this._fallbackBubbleTex = null;
		this.shock2Texture = null;
		this.shock3Texture = null;
	}

	free(gl) {
		this._freed = true;
		this.ready = false;
		if (this.buffer && gl) {
			gl.deleteBuffer(this.buffer);
		}
		this.buffer = null;
		this.bubbleTextures.fill(null);
		this._fallbackBubbleTex = null;
		this.shock2Texture = null;
		this.shock3Texture = null;
	}

	stepTick() {
		for (let i = 0; i < this.bands.length; i++) {
			const band = this.bands[i];
			band.tilt -= 1;
			band.scale += 0.07;
			if (band.tilt < 10) {
				band.tilt = 10;
				band.alpha = 0;
			}
			if (band.scale >= 3.5) {
				band.alpha -= 3;
				if (band.alpha <= 0) {
					band.tilt = 74;
					band.scale = 2.87;
				}
				if (band.alpha < 0) {
					band.alpha = 0;
				}
			} else {
				band.alpha += 10;
			}
			band.elapsedFrames++;
		}

		for (let i = 0; i < this.shocks.length; i++) {
			this.shocks[i].phase = (this.shocks[i].phase + 3) % 360;
		}
	}

	buildBandGeometry(band, groundZ) {
		const out = this.bandVertices;
		const cx = this.position[0] + 0.5;
		const cy = -groundZ;
		const cz = this.position[1] + 0.5;
		const scaleXZ = band.scale * 0.5;
		const sinTilt = Math.sin(band.tilt * DEG_TO_RAD);

		let prevInnerX = 0;
		let prevInnerZ = 0;
		let prevOuterX = 0;
		let prevOuterY = 0;
		let prevOuterZ = 0;
		let o = 0;

		for (let seg = 0; seg <= BUBBLE_SEGMENTS; seg++) {
			const dirRad = ((18 * seg + band.startAngle) % 360) * DEG_TO_RAD;
			const cosDir = Math.cos(dirRad);
			const sinDir = Math.sin(dirRad);
			const mod = 1.0 + 0.15 * Math.sin(seg * 9 * DEG_TO_RAD);
			const baseRadius = band.speedParam * mod;
			const spread = baseRadius * COS_80;
			const height = baseRadius * SIN_80;
			const scaleY = sinTilt / mod;

			const innerX = cx + (cosDir * 3.5 * scaleXZ) / UNITS_PER_CELL;
			const innerZ = cz + (sinDir * 3.5 * scaleXZ) / UNITS_PER_CELL;
			const outerX = cx + ((cosDir * 3.5 + spread * cosDir) * scaleXZ) / UNITS_PER_CELL;
			const outerZ = cz + ((sinDir * 3.5 + spread * sinDir) * scaleXZ) / UNITS_PER_CELL;
			const outerY = cy - (height * scaleY) / UNITS_PER_CELL;

			if (seg > 0) {
				const u0 = seg / BUBBLE_SEGMENTS;
				const u1 = (seg + 1) / BUBBLE_SEGMENTS;

				o = writeVertex(out, o, prevOuterX, prevOuterY, prevOuterZ, u0, 0.0);
				o = writeVertex(out, o, outerX, outerY, outerZ, u1, 0.0);
				o = writeVertex(out, o, prevInnerX, cy, prevInnerZ, u0, 1.0);

				o = writeVertex(out, o, outerX, outerY, outerZ, u1, 0.0);
				o = writeVertex(out, o, innerX, cy, innerZ, u1, 1.0);
				o = writeVertex(out, o, prevInnerX, cy, prevInnerZ, u0, 1.0);
			}

			prevInnerX = innerX;
			prevInnerZ = innerZ;
			prevOuterX = outerX;
			prevOuterY = outerY;
			prevOuterZ = outerZ;
		}
	}

	buildShockGeometry(shock, groundZ, yawDeg) {
		const out = this.shockVertices;
		const s = (shock.size * 0.1 * Math.sin(shock.phase * DEG_TO_RAD) + 1.0 + shock.size * 0.8) / UNITS_PER_CELL;
		const angleRad = (shock.segment * 23 - 160 - yawDeg) * DEG_TO_RAD;
		const cosA = Math.cos(angleRad);
		const sinA = Math.sin(angleRad);
		const cx = this.position[0] + 0.5;
		const cy = -groundZ - SHOCK_LIFT;
		const cz = this.position[1] + 0.5;

		const rx = cosA * s;
		const rz = sinA * s;
		const ux = -sinA * s;
		const uz = cosA * s;

		const x0 = cx - rx - ux;
		const z0 = cz - rz - uz;
		const x1 = cx + rx - ux;
		const z1 = cz + rz - uz;
		const x2 = cx - rx + ux;
		const z2 = cz - rz + uz;
		const x3 = cx + rx + ux;
		const z3 = cz + rz + uz;

		let o = 0;
		o = writeVertex(out, o, x0, cy, z0, 0.0, 0.0);
		o = writeVertex(out, o, x1, cy, z1, 1.0, 0.0);
		o = writeVertex(out, o, x2, cy, z2, 0.0, 1.0);
		o = writeVertex(out, o, x1, cy, z1, 1.0, 0.0);
		o = writeVertex(out, o, x3, cy, z3, 1.0, 1.0);
		writeVertex(out, o, x2, cy, z2, 0.0, 1.0);
	}

	render(gl, tick) {
		if (!this.ready || !this.buffer) {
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
		const yawDeg = Camera.angle[1];
		const self = this;

		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

		SpriteRenderer.runWithDepth(true, false, false, function () {
			gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

			// Bubble rings
			self.color[0] = self.palette.bubble[0];
			self.color[1] = self.palette.bubble[1];
			self.color[2] = self.palette.bubble[2];

			for (let i = 0; i < self.bands.length; i++) {
				const band = self.bands[i];
				const alpha = Math.min(255, band.alpha);
				if (alpha <= 0) {
					continue;
				}
				const tex = self.bubbleTextures[band.elapsedFrames % BUBBLE_FRAMES] || self._fallbackBubbleTex;
				if (!tex) {
					continue;
				}
				self.buildBandGeometry(band, groundZ);
				gl.bufferData(gl.ARRAY_BUFFER, self.bandVertices, gl.DYNAMIC_DRAW);
				gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 4 * 5, 0);
				gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 5, 3 * 4);
				gl.bindTexture(gl.TEXTURE_2D, tex);
				self.color[3] = alpha / 255;
				gl.uniform4fv(colorUniform, self.color);
				gl.drawArrays(gl.TRIANGLES, 0, BAND_VERTS);
			}

			// Ground shock pulses
			for (let i = 0; i < self.shocks.length; i++) {
				const shock = self.shocks[i];
				const tex = shock.kind === 3 ? self.shock3Texture : self.shock2Texture;
				if (!tex) {
					continue;
				}
				self.buildShockGeometry(shock, groundZ, yawDeg);
				gl.bufferData(gl.ARRAY_BUFFER, self.shockVertices, gl.DYNAMIC_DRAW);
				gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 4 * 5, 0);
				gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 4 * 5, 3 * 4);
				gl.bindTexture(gl.TEXTURE_2D, tex);
				self.color[0] = shock.rgb[0];
				self.color[1] = shock.rgb[1];
				self.color[2] = shock.rgb[2];
				self.color[3] = 200 / 255;
				gl.uniform4fv(colorUniform, self.color);
				gl.drawArrays(gl.TRIANGLES, 0, SHOCK_VERTS);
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

export default LevelAuraEffect;
