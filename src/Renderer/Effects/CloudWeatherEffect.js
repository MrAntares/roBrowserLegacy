/**
 * Renderer/Effects/CloudWeatherEffect.js
 *
 * Weather clouds & stars effect (packet / GM weather triggers using desktop PP_CLOUD profiles)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault(original), adapted by AoShinHo
 */

import WebGL from 'Utils/WebGL.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Renderer from 'Renderer/Renderer.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import Altitude from 'Renderer/Map/Altitude.js';
import { WEATHER_EFFECT } from 'DB/Effects/WeatherEffect.js';
import { SKY_TICK_MS, UNITS_PER_CELL, createSkyCloudParticles, stepSkyCloudParticle } from './SkySim.js';

const FADEOUT_TAIL_MS = 2000;
const MAX_STEPS_PER_FRAME = 15;

// SINGLETON STATE
let _instance = null;
let _mapName = '';

const EFFECT_TO_WEATHER_KIND = {
	229: WEATHER_EFFECT.CLOUD, // EF_CLOUD
	230: WEATHER_EFFECT.CLOUD2, // EF_CLOUD2
	233: WEATHER_EFFECT.CLOUD3, // EF_CLOUD3
	515: WEATHER_EFFECT.CLOUD4, // EF_CLOUD4
	516: WEATHER_EFFECT.CLOUD5, // EF_CLOUD5
	592: WEATHER_EFFECT.CLOUD6, // EF_CLOUD6
	697: WEATHER_EFFECT.CLOUD7, // EF_CLOUD7
	698: WEATHER_EFFECT.CLOUD8, // EF_CLOUD8
	945: WEATHER_EFFECT.STARS, // EF_CLOUD9
	1045: WEATHER_EFFECT.CLOUD10, // EF_CLOUD10
	1115: WEATHER_EFFECT.CN_METEOR, // EF_SU_CN_METEOR
	1145: WEATHER_EFFECT.HAMMER_OF_GOD // EF_RL_HAMMER_OF_GOD
};

export const CLOUD_WEATHER_EFFECT_IDS = new Set(Object.keys(EFFECT_TO_WEATHER_KIND).map(Number));

const TEXTURE_PATHS = {
	cloud1: 'data/texture/effect/cloud1.tga',
	cloud2: 'data/texture/effect/cloud2.tga',
	cloud4: 'data/texture/effect/cloud4.tga',
	fog1: 'data/texture/effect/fog1.tga',
	fog2: 'data/texture/effect/fog2.tga',
	fog3: 'data/texture/effect/fog3.tga',
	star01: 'data/texture/effect/star01.bmp',
	star02: 'data/texture/effect/star02.bmp',
	star03: 'data/texture/effect/star03.bmp',
	star04: 'data/texture/effect/star04.bmp',
	star05: 'data/texture/effect/star05.bmp',
	star06: 'data/texture/effect/star06.bmp'
};

function getTerrainClientY(clientX, clientZ) {
	const cellX = clientX / UNITS_PER_CELL + (Altitude.width || 0) * 0.5 - 0.5;
	const cellZ = clientZ / UNITS_PER_CELL + (Altitude.height || 0) * 0.5 - 0.5;
	return -Altitude.getCellHeight(cellX, cellZ) * UNITS_PER_CELL;
}

function getPlayerClientPos() {
	const pos = Session.Entity && Session.Entity.position;
	const halfW = (Altitude.width || 0) * 0.5;
	const halfH = (Altitude.height || 0) * 0.5;
	if (!pos) {
		return [0, 0, 0];
	}
	return [(pos[0] + 0.5 - halfW) * UNITS_PER_CELL, -pos[2] * UNITS_PER_CELL, (pos[1] + 0.5 - halfH) * UNITS_PER_CELL];
}

function resolveEffectId(params) {
	const inst = params && params.Inst;
	if (!inst) {
		return undefined;
	}
	return inst.effectID ?? inst.effectId;
}

class CloudWeatherEffect {
	constructor(Params) {
		this.effectID = resolveEffectId(Params);
		this.ownerAID = Params.Init.ownerAID;
		this.startTick = Params.Inst.startTick;
		this.endTick = Params.Inst.endTick ?? -1;
		this._weatherKind = EFFECT_TO_WEATHER_KIND[this.effectID] ?? WEATHER_EFFECT.CLOUD;
		this._particles = [];
		this._textures = Object.create(null);
		this._texGen = 0;
		this._lastTick = 0;
		this._accumulator = 0;
		this._stepOpts = {
			playerClientX: 0,
			playerClientY: 0,
			playerClientZ: 0,
			isEclFild01: false,
			getTerrainClientY: getTerrainClientY
		};
		this.needCleanUp = false;
	}

	static isActive() {
		return _instance;
	}

	static supportsEffect(effectId) {
		return CLOUD_WEATHER_EFFECT_IDS.has(effectId);
	}

	static reset(gl) {
		if (!_instance) {
			return;
		}
		_instance._texGen++;
		_instance._textures = Object.create(null);
		if (gl) {
			_instance.loadNeededTextures(gl);
		}
	}

	static beforeRender() {
		SpriteRenderer.shadow = 1;
		SpriteRenderer.angle = 0;
		SpriteRenderer.offset[0] = 0;
		SpriteRenderer.offset[1] = 0;
		SpriteRenderer.image.palette = null;
		SpriteRenderer.color.set([1, 1, 1, 1]);
		SpriteRenderer.depth = 0;
		SpriteRenderer.zIndex = 0;
	}

	static afterRender(gl) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	}

	static startOrRestart(Params) {
		const now = Params.Inst.startTick || Renderer.sceneTick || Renderer.tick;
		const currentMap = MapRenderer.currentMap;
		const effectId = resolveEffectId(Params);

		if (_mapName !== currentMap) {
			if (_instance) {
				_instance.free();
			}
			_instance = null;
			_mapName = currentMap;
		}
		if (_instance && !_instance.needCleanUp) {
			if (_instance.effectID !== effectId) {
				_instance.free();
				_instance = null;
			} else {
				if (_instance.endTick > 0) {
					_instance.endTick = -1;
				}
				return _instance;
			}
		}

		_instance = new CloudWeatherEffect(Params);
		_mapName = currentMap;
		_instance.init(now);
		return _instance;
	}

	static renderAll(gl, modelView, projection, fog, tick) {
		if (!_instance) {
			return;
		}

		if (_mapName !== MapRenderer.currentMap) {
			_instance.free();
			_instance = null;
			return;
		}

		this.beforeRender(gl, modelView, projection, fog);
		_instance.render(gl, tick);
		if (_instance.needCleanUp) {
			_instance.free();
			_instance = null;
		}
		this.afterRender(gl);
	}

	static stop(ownerAID, tick, effectId = null) {
		if (!_instance) {
			return;
		}
		if (effectId !== null && effectId !== undefined && _instance.effectID !== effectId) {
			return;
		}
		const now = tick || Renderer.sceneTick || Renderer.tick;
		if (_instance.endTick === -1) {
			_instance.endTick = now + FADEOUT_TAIL_MS;
		}
	}

	init(now) {
		const gl = Renderer.getContext();
		const [px, py, pz] = getPlayerClientPos();

		this._lastTick = now || 0;
		this._accumulator = 0;
		this._particles = createSkyCloudParticles([this._weatherKind], {
			playerClientX: px,
			playerClientY: py,
			playerClientZ: pz,
			mapName: _mapName,
			getTerrainClientY: getTerrainClientY
		});

		this.loadNeededTextures(gl);
	}

	loadNeededTextures(gl) {
		if (!gl || !this._particles.length) {
			return;
		}
		const gen = this._texGen;
		const neededTextures = new Set();
		for (let i = 0; i < this._particles.length; i++) {
			const texList = this._particles[i].textures;
			for (let t = 0; t < texList.length; t++) {
				neededTextures.add(texList[t]);
			}
		}

		neededTextures.forEach(name => {
			if (TEXTURE_PATHS[name]) {
				this.loadCloudTexture(gl, name, TEXTURE_PATHS[name], gen);
			}
		});
	}

	loadCloudTexture(gl, name, path, gen) {
		Client.loadFile(path, buffer => {
			WebGL.texture(gl, buffer, texture => {
				if (!this._textures || gen !== this._texGen) {
					if (!gl.isContextLost()) {
						gl.deleteTexture(texture);
					}
					return;
				}
				this._textures[name] = texture;
			});
		});
	}

	render(gl, tick) {
		if (!this._particles.length) {
			return;
		}

		if (this.endTick > 0 && tick >= this.endTick) {
			this.needCleanUp = true;
			return;
		}

		let fadeFactor = 1.0;
		if (this.endTick > 0) {
			fadeFactor = Math.max(0, (this.endTick - tick) / FADEOUT_TAIL_MS);
		}

		const [px, py, pz] = getPlayerClientPos();
		if (this._lastTick === 0) {
			this._lastTick = tick;
		}
		const dt = Math.min(Math.max(tick - this._lastTick, 0), 250);
		this._lastTick = tick;
		this._accumulator += dt;

		let steps = 0;
		while (this._accumulator >= SKY_TICK_MS && steps < MAX_STEPS_PER_FRAME) {
			this._accumulator -= SKY_TICK_MS;
			steps++;
			this._stepOpts.playerClientX = px;
			this._stepOpts.playerClientY = py;
			this._stepOpts.playerClientZ = pz;
			this._stepOpts.isEclFild01 = _mapName.toLowerCase().endsWith('ecl_fild01.rsw');
			for (let i = 0; i < this._particles.length; i++) {
				stepSkyCloudParticle(this._particles[i], this._stepOpts);
			}
		}
		if (steps === MAX_STEPS_PER_FRAME) {
			this._accumulator = 0;
		}

		const halfW = (Altitude.width || 0) * 0.5;
		const halfH = (Altitude.height || 0) * 0.5;

		SpriteRenderer.shadow = 1.0;
		SpriteRenderer.angle = 0;
		SpriteRenderer.offset[0] = 0;
		SpriteRenderer.offset[1] = 0;
		SpriteRenderer.image.palette = null;
		SpriteRenderer.depth = 0;
		SpriteRenderer.zIndex = 0;

		for (let i = 0; i < this._particles.length; i++) {
			const p = this._particles[i];
			if (p.alpha <= 0) {
				continue;
			}
			const texture = this._textures[p.texture];
			if (!texture) {
				continue;
			}

			const wx = p.x / UNITS_PER_CELL + halfW;
			const wy = (p.y + p.yOffset) / UNITS_PER_CELL;
			const wz = p.z / UNITS_PER_CELL + halfH;
			const spriteSize = p.scale * Math.SQRT2 * 7;

			SpriteRenderer.color[0] = p.r;
			SpriteRenderer.color[1] = p.g;
			SpriteRenderer.color[2] = p.b;
			SpriteRenderer.color[3] = Math.min(1, p.alpha / 255) * fadeFactor;
			SpriteRenderer.size[0] = spriteSize;
			SpriteRenderer.size[1] = spriteSize;
			SpriteRenderer.image.texture = texture;
			SpriteRenderer.position[0] = wx - 0.5;
			SpriteRenderer.position[1] = wz - 0.5;
			SpriteRenderer.position[2] = -wy;

			SpriteRenderer.runWithDepth(true, false, true, () => {
				SpriteRenderer.render(p.additive);
			});
		}
	}

	/**
	 * Cleanup
	 */
	free() {
		const gl = Renderer.getContext();
		if (gl && this._textures && !gl.isContextLost()) {
			const keys = Object.keys(this._textures);
			for (let i = 0; i < keys.length; i++) {
				const tex = this._textures[keys[i]];
				if (tex) {
					gl.deleteTexture(tex);
				}
			}
		}
		this._particles = [];
		this._textures = null;
	}
}
export default CloudWeatherEffect;
