/**
 * Renderer/Effects/Sky.js
 *
 * Rendering desktop-accurate map sky effects (BG_Color, BG_Fog, Cloud_Effect,
 * Star_Effect, and Old_Cloud_Effect via MapSkyData).
 * TODO: Create a particle class to manage the process
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import WebGL from 'Utils/WebGL.js';
import WeatherTable, { WEATHER_EFFECT } from 'DB/Effects/WeatherEffect.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import Altitude from 'Renderer/Map/Altitude.js';
import {
	SKY_TICK_MS,
	UNITS_PER_CELL,
	scriptMapName,
	blendBackgroundColor,
	createMapClouds,
	stepMapCloud,
	isMapCloudInRange,
	createSkyCloudParticles,
	stepSkyCloudParticle
} from './SkySim.js';
import _vertexShader from './Sky.vs?raw';
import _fragmentShader from './Sky.fs?raw';

const STRIDE_FLOATS = 11;
const STRIDE_BYTES = STRIDE_FLOATS * 4;
const INITIAL_QUAD_CAPACITY = 2048;
const MAX_STEPS_PER_FRAME = 15;

const TEXTURE_NAMES = [
	'cloud1',
	'cloud2',
	'cloud3',
	'cloud4',
	'fog1',
	'fog2',
	'fog3',
	'star01',
	'star02',
	'star03',
	'star04',
	'star05',
	'star06'
];

const TEXTURE_PATHS = {
	cloud1: 'data/texture/effect/cloud1.tga',
	cloud2: 'data/texture/effect/cloud2.tga',
	cloud3: 'data/texture/effect/cloud3.tga',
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

const TEXTURE_INDEX = Object.create(null);
TEXTURE_NAMES.forEach((name, index) => {
	TEXTURE_INDEX[name] = index;
});

// Preallocated reusable render buckets:
// 0..12   = Map clouds (CCloud, alpha blend, fog enabled)
// 13..25  = Old clouds / stars (PP_CLOUD, alpha blend, no fog)
// 26..38  = Old clouds / stars (PP_CLOUD, additive blend, no fog)
const BUCKET_MAP_BASE = 0;
const BUCKET_SKY_ALPHA_BASE = TEXTURE_NAMES.length;
const BUCKET_SKY_ADD_BASE = TEXTURE_NAMES.length * 2;
const BUCKET_COUNT = TEXTURE_NAMES.length * 3;
const _buckets = Array.from({ length: BUCKET_COUNT }, () => []);

// GPU handles & scratch buffers
let _gl = null;
let _gpuGen = 0;
let _program = null;
let _vbo = null;
let _ibo = null;
let _quadCapacity = 0;
let _vertexData = new Float32Array(INITIAL_QUAD_CAPACITY * 4 * STRIDE_FLOATS);
const _textures = new Array(TEXTURE_NAMES.length).fill(null);
const _textureRequested = new Uint8Array(TEXTURE_NAMES.length);

// Active map sky state
let _currentSkyEntry = null;
let _currentMapName = '';
let _isEclFild01 = false;
let _mapClouds = [];
let _skyClouds = [];
let _backgroundFog = false;
const _baseBgColor = new Float32Array([0, 0, 0, 1]);
const _effectiveBgColor = new Float32Array([0, 0, 0, 1]);
const _appliedClearColor = new Float32Array([-1, -1, -1, -1]);

// Fixed 60 Hz step state
let _lastTick = 0;
let _accumulator = 0;

// Reusable scratch object for PP_CLOUD step options
const _skyStepOpts = {
	playerClientX: 0,
	playerClientY: 0,
	playerClientZ: 0,
	isEclFild01: false,
	getTerrainClientY: getTerrainClientY
};

/**
 * Convert GAT cell height to desktop client world Y (units, +Y down).
 *
 * @param {number} clientX
 * @param {number} clientZ
 * @returns {number}
 */
function getTerrainClientY(clientX, clientZ) {
	const cellX = clientX / UNITS_PER_CELL + (Altitude.width || 0) * 0.5 - 0.5;
	const cellZ = clientZ / UNITS_PER_CELL + (Altitude.height || 0) * 0.5 - 0.5;
	return -Altitude.getCellHeight(cellX, cellZ) * UNITS_PER_CELL;
}

/**
 * Read player position in desktop client world units.
 *
 * @returns {[number, number, number]}
 */
function getPlayerClientPos() {
	const pos = Session.Entity && Session.Entity.position;
	const halfW = (Altitude.width || 0) * 0.5;
	const halfH = (Altitude.height || 0) * 0.5;
	if (!pos) {
		return [0, 0, 0];
	}
	return [(pos[0] + 0.5 - halfW) * UNITS_PER_CELL, -pos[2] * UNITS_PER_CELL, (pos[1] + 0.5 - halfH) * UNITS_PER_CELL];
}

/**
 * Ensure GPU shader program and dynamic quad buffers match the active gl context.
 *
 * @param {WebGLRenderingContext} gl
 */
function ensureGpuResources(gl) {
	if (_gl !== gl) {
		invalidateGpuState();
		_gl = gl;
	}

	if (!_program) {
		_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
	}

	if (!_vbo) {
		_vbo = gl.createBuffer();
	}

	if (!_ibo || _quadCapacity === 0) {
		ensureQuadCapacity(gl, INITIAL_QUAD_CAPACITY);
	}
}

/**
 * Drop GPU handles and texture cache without deleting them (for context loss / GL switch).
 */
function invalidateGpuState() {
	_gpuGen++;
	_gl = null;
	_program = null;
	_vbo = null;
	_ibo = null;
	_quadCapacity = 0;
	_textures.fill(null);
	_textureRequested.fill(0);
	_appliedClearColor.fill(-1);
}

/**
 * Ensure vertex scratch buffer and index buffer can hold `neededQuads` quads.
 *
 * @param {WebGLRenderingContext} gl
 * @param {number} neededQuads
 */
function ensureQuadCapacity(gl, neededQuads) {
	if (neededQuads <= _quadCapacity && _ibo) {
		return;
	}

	let nextCapacity = Math.max(INITIAL_QUAD_CAPACITY, _quadCapacity || INITIAL_QUAD_CAPACITY);
	while (nextCapacity < neededQuads) {
		nextCapacity *= 2;
	}

	if (_vertexData.length < nextCapacity * 4 * STRIDE_FLOATS) {
		_vertexData = new Float32Array(nextCapacity * 4 * STRIDE_FLOATS);
	}

	const indices = new Uint16Array(nextCapacity * 6);
	for (let i = 0; i < nextCapacity; i++) {
		const v = i * 4;
		const k = i * 6;
		indices[k + 0] = v + 0;
		indices[k + 1] = v + 1;
		indices[k + 2] = v + 2;
		indices[k + 3] = v + 2;
		indices[k + 4] = v + 1;
		indices[k + 5] = v + 3;
	}

	if (!_ibo) {
		_ibo = gl.createBuffer();
	}
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, _ibo);
	gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
	_quadCapacity = nextCapacity;
}

/**
 * Request upload of a single sky/star texture by name.
 *
 * @param {WebGLRenderingContext} gl
 * @param {string} name
 */
function requestTexture(gl, name) {
	const idx = TEXTURE_INDEX[name];
	if (idx === undefined || _textureRequested[idx]) {
		return;
	}
	_textureRequested[idx] = 1;
	const gen = _gpuGen;

	Client.loadFile(TEXTURE_PATHS[name], function (buffer) {
		WebGL.texture(gl, buffer, function (texture) {
			if (_gl !== gl || gen !== _gpuGen) {
				if (!gl.isContextLost()) {
					gl.deleteTexture(texture);
				}
				return;
			}
			_textures[idx] = texture;
		});
	});
}

function entryNeedsRenderer(entry) {
	if (!entry) {
		return false;
	}
	return (
		Boolean(entry.Star_Effect) ||
		(Array.isArray(entry.Cloud_Effect) && entry.Cloud_Effect.length > 0) ||
		(Array.isArray(entry.Old_Cloud_Effect) && entry.Old_Cloud_Effect.length > 0)
	);
}

function requestSkyTextures(gl, entry) {
	if (!entry) {
		return;
	}
	if (Array.isArray(entry.Cloud_Effect) && entry.Cloud_Effect.length > 0) {
		requestTexture(gl, 'cloud1');
		requestTexture(gl, 'cloud2');
		requestTexture(gl, 'cloud3');
		requestTexture(gl, 'cloud4');
	}

	if (entry.Star_Effect) {
		requestTexture(gl, 'star01');
		requestTexture(gl, 'star02');
		requestTexture(gl, 'star03');
		requestTexture(gl, 'star04');
		requestTexture(gl, 'star05');
		requestTexture(gl, 'star06');
	}

	if (Array.isArray(entry.Old_Cloud_Effect)) {
		for (let i = 0; i < entry.Old_Cloud_Effect.length; i++) {
			const kind = entry.Old_Cloud_Effect[i];
			if (kind === WEATHER_EFFECT.CLOUD4) {
				requestTexture(gl, 'fog1');
				requestTexture(gl, 'fog2');
				requestTexture(gl, 'fog3');
			} else if (kind === WEATHER_EFFECT.STARS || kind === WEATHER_EFFECT.HAMMER_OF_GOD) {
				requestTexture(gl, 'star01');
				requestTexture(gl, 'star02');
				requestTexture(gl, 'star03');
				requestTexture(gl, 'star04');
				requestTexture(gl, 'star05');
				requestTexture(gl, 'star06');
			} else {
				requestTexture(gl, 'cloud1');
				requestTexture(gl, 'cloud2');
				requestTexture(gl, 'cloud4');
			}
		}
	}
}

/**
 * Set gl.clearColor if the effective background color changed.
 *
 * @param {WebGLRenderingContext} gl
 * @param {Float32Array} color
 */
function syncClearColor(gl, color) {
	if (
		color[0] === _appliedClearColor[0] &&
		color[1] === _appliedClearColor[1] &&
		color[2] === _appliedClearColor[2] &&
		color[3] === _appliedClearColor[3]
	) {
		return;
	}
	_appliedClearColor.set(color);
	gl.clearColor(color[0], color[1], color[2], color[3]);
}

/**
 * Prepare map sky data (CMapSkyMgr::Apply).
 *
 * @param {WebGLRenderingContext} gl context
 * @param {string} mapname
 */
function init(gl, mapname) {
	const skyKey = scriptMapName(mapname);
	const entry = WeatherTable.sky[skyKey] || null;

	_currentMapName = skyKey;
	_isEclFild01 = skyKey === 'ecl_fild01.rsw';
	_currentSkyEntry = entry;
	_mapClouds = [];
	_skyClouds = [];
	_lastTick = 0;
	_accumulator = 0;
	_appliedClearColor.fill(-1);

	if (!entry) {
		_baseBgColor[0] = 0;
		_baseBgColor[1] = 0;
		_baseBgColor[2] = 0;
		_baseBgColor[3] = 1;
		_backgroundFog = false;
		syncClearColor(gl, _baseBgColor);
		return;
	}

	const bg = entry.BG_Color;
	if (bg) {
		_baseBgColor[0] = bg[0] / 255;
		_baseBgColor[1] = bg[1] / 255;
		_baseBgColor[2] = bg[2] / 255;
		_baseBgColor[3] = 1;
	} else {
		_baseBgColor[0] = 0;
		_baseBgColor[1] = 0;
		_baseBgColor[2] = 0;
		_baseBgColor[3] = 1;
	}

	_backgroundFog = Boolean(entry.BG_Fog);
	syncClearColor(gl, _baseBgColor);

	if (!entryNeedsRenderer(entry)) {
		return;
	}

	ensureGpuResources(gl);
	requestSkyTextures(gl, entry);
}

/**
 * Invalidate dead GPU resources on WebGL context loss/restoration while keeping
 * active map sky state intact, and immediately rebuild for the restored context.
 *
 * @param {WebGLRenderingContext} [gl]
 */
function reset(gl) {
	invalidateGpuState();

	if (gl && !gl.isContextLost() && entryNeedsRenderer(_currentSkyEntry)) {
		ensureGpuResources(gl);
		requestSkyTextures(gl, _currentSkyEntry);
	}
}

/**
 * Apply per-frame background color with optional BG_Fog blending (CRendererDX9::ClearWorld).
 *
 * @param {WebGLRenderingContext} gl
 * @param {object} fog
 */
function applyClearColor(gl, fog) {
	if (_backgroundFog && fog && fog.use && fog.exist) {
		blendBackgroundColor(_baseBgColor, fog.color, fog.alpha, _effectiveBgColor);
		syncClearColor(gl, _effectiveBgColor);
	} else {
		syncClearColor(gl, _baseBgColor);
	}
}

/**
 * Set up Cloud_Effect, Star_Effect, and Old_Cloud_Effect particle pools.
 */
function setUpCloudData() {
	if (!_currentSkyEntry) {
		_mapClouds = [];
		_skyClouds = [];
		return;
	}

	_lastTick = 0;
	_accumulator = 0;

	if (Array.isArray(_currentSkyEntry.Cloud_Effect) && _currentSkyEntry.Cloud_Effect.length > 0) {
		_mapClouds = createMapClouds(_currentSkyEntry.Cloud_Effect, Altitude.width || 100, Altitude.height || 100);
	} else {
		_mapClouds = [];
	}

	const skyKinds = [];
	if (_currentSkyEntry.Star_Effect) {
		skyKinds.push(WEATHER_EFFECT.STARS);
	}
	if (Array.isArray(_currentSkyEntry.Old_Cloud_Effect)) {
		for (let i = 0; i < _currentSkyEntry.Old_Cloud_Effect.length; i++) {
			skyKinds.push(_currentSkyEntry.Old_Cloud_Effect[i]);
		}
	}

	if (skyKinds.length > 0) {
		const [px, py, pz] = getPlayerClientPos();
		_skyClouds = createSkyCloudParticles(skyKinds, {
			playerClientX: px,
			playerClientY: py,
			playerClientZ: pz,
			mapName: _currentMapName,
			getTerrainClientY: getTerrainClientY
		});
	} else {
		_skyClouds = [];
	}
}

/**
 * Write one billboard quad into the vertex buffer.
 *
 * @param {number} quadIndex
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} halfSize
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} a
 */
function writeQuad(quadIndex, x, y, z, halfSize, r, g, b, a) {
	let o = quadIndex * 4 * STRIDE_FLOATS;
	const data = _vertexData;

	// Corner 0: top-left (-halfSize, +halfSize), uv (0, 0)
	data[o + 0] = x;
	data[o + 1] = y;
	data[o + 2] = z;
	data[o + 3] = -halfSize;
	data[o + 4] = halfSize;
	data[o + 5] = 0;
	data[o + 6] = 0;
	data[o + 7] = r;
	data[o + 8] = g;
	data[o + 9] = b;
	data[o + 10] = a;
	o += STRIDE_FLOATS;

	// Corner 1: top-right (+halfSize, +halfSize), uv (1, 0)
	data[o + 0] = x;
	data[o + 1] = y;
	data[o + 2] = z;
	data[o + 3] = halfSize;
	data[o + 4] = halfSize;
	data[o + 5] = 1;
	data[o + 6] = 0;
	data[o + 7] = r;
	data[o + 8] = g;
	data[o + 9] = b;
	data[o + 10] = a;
	o += STRIDE_FLOATS;

	// Corner 2: bottom-left (-halfSize, -halfSize), uv (0, 1)
	data[o + 0] = x;
	data[o + 1] = y;
	data[o + 2] = z;
	data[o + 3] = -halfSize;
	data[o + 4] = -halfSize;
	data[o + 5] = 0;
	data[o + 6] = 1;
	data[o + 7] = r;
	data[o + 8] = g;
	data[o + 9] = b;
	data[o + 10] = a;
	o += STRIDE_FLOATS;

	// Corner 3: bottom-right (+halfSize, -halfSize), uv (1, 1)
	data[o + 0] = x;
	data[o + 1] = y;
	data[o + 2] = z;
	data[o + 3] = halfSize;
	data[o + 4] = -halfSize;
	data[o + 5] = 1;
	data[o + 6] = 1;
	data[o + 7] = r;
	data[o + 8] = g;
	data[o + 9] = b;
	data[o + 10] = a;
}

/**
 * Step simulation and render all active map sky layers.
 *
 * @param {WebGLRenderingContext} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {object} fog structure
 * @param {number} tick - game tick (ms)
 */
function render(gl, modelView, projection, fog, tick) {
	if (!_mapClouds.length && !_skyClouds.length) {
		return;
	}

	ensureGpuResources(gl);

	const [px, py, pz] = getPlayerClientPos();

	if (_lastTick === 0) {
		_lastTick = tick;
	}
	const dt = Math.min(Math.max(tick - _lastTick, 0), 250);
	_lastTick = tick;
	_accumulator += dt;

	let steps = 0;
	while (_accumulator >= SKY_TICK_MS && steps < MAX_STEPS_PER_FRAME) {
		_accumulator -= SKY_TICK_MS;
		steps++;

		for (let i = 0; i < _mapClouds.length; i++) {
			stepMapCloud(_mapClouds[i]);
		}

		if (_skyClouds.length > 0) {
			_skyStepOpts.playerClientX = px;
			_skyStepOpts.playerClientY = py;
			_skyStepOpts.playerClientZ = pz;
			_skyStepOpts.isEclFild01 = _isEclFild01;
			for (let i = 0; i < _skyClouds.length; i++) {
				stepSkyCloudParticle(_skyClouds[i], _skyStepOpts);
			}
		}
	}
	if (steps === MAX_STEPS_PER_FRAME) {
		_accumulator = 0;
	}

	// Bucket visible particles by (pass, texture)
	for (let i = 0; i < BUCKET_COUNT; i++) {
		_buckets[i].length = 0;
	}

	let visibleQuads = 0;
	for (let i = 0; i < _mapClouds.length; i++) {
		const c = _mapClouds[i];
		if (c.alpha <= 0 || !isMapCloudInRange(c, px, py, pz)) {
			continue;
		}
		const texIdx = TEXTURE_INDEX[c.texture];
		if (!_textures[texIdx]) {
			continue;
		}
		_buckets[BUCKET_MAP_BASE + texIdx].push(c);
		visibleQuads++;
	}

	for (let i = 0; i < _skyClouds.length; i++) {
		const p = _skyClouds[i];
		if (p.alpha <= 0) {
			continue;
		}
		const texIdx = TEXTURE_INDEX[p.texture];
		if (!_textures[texIdx]) {
			continue;
		}
		const base = p.additive ? BUCKET_SKY_ADD_BASE : BUCKET_SKY_ALPHA_BASE;
		_buckets[base + texIdx].push(p);
		visibleQuads++;
	}

	if (visibleQuads === 0) {
		return;
	}

	ensureQuadCapacity(gl, visibleQuads);

	const halfW = (Altitude.width || 0) * 0.5;
	const halfH = (Altitude.height || 0) * 0.5;
	let quadCursor = 0;

	// Pack vertices into _vertexData in bucket order
	for (let b = 0; b < BUCKET_COUNT; b++) {
		const list = _buckets[b];
		if (!list.length) {
			continue;
		}

		if (b < BUCKET_SKY_ALPHA_BASE) {
			for (let i = 0; i < list.length; i++) {
				const c = list[i];
				const wx = (c.baseX + c.offsetX) / UNITS_PER_CELL + halfW;
				const wy = (c.baseY + c.offsetY) / UNITS_PER_CELL;
				const wz = (c.baseZ + c.offsetZ) / UNITS_PER_CELL + halfH;
				const halfSize = c.scale / UNITS_PER_CELL;
				const alpha = Math.min(1, c.alpha / 255);
				writeQuad(quadCursor++, wx, wy, wz, halfSize, c.r, c.g, c.b, alpha);
			}
		} else {
			for (let i = 0; i < list.length; i++) {
				const p = list[i];
				const wx = p.x / UNITS_PER_CELL + halfW;
				const wy = (p.y + p.yOffset) / UNITS_PER_CELL;
				const wz = p.z / UNITS_PER_CELL + halfH;
				const halfSize = (p.scale * Math.SQRT1_2) / UNITS_PER_CELL;
				const alpha = Math.min(1, p.alpha / 255);
				writeQuad(quadCursor++, wx, wy, wz, halfSize, p.r, p.g, p.b, alpha);
			}
		}
	}

	const uniform = _program.uniform;
	const attribute = _program.attribute;

	gl.useProgram(_program);
	gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
	gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

	const fogActive = Boolean(fog && fog.use && fog.exist);
	if (fogActive) {
		gl.uniform1f(uniform.uFogNear, fog.near);
		gl.uniform1f(uniform.uFogFar, fog.far);
		gl.uniform3fv(uniform.uFogColor, fog.color);
	}

	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);

	gl.bindBuffer(gl.ARRAY_BUFFER, _vbo);
	gl.bufferData(gl.ARRAY_BUFFER, _vertexData.subarray(0, quadCursor * 4 * STRIDE_FLOATS), gl.DYNAMIC_DRAW);
	gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, _ibo);

	gl.enableVertexAttribArray(attribute.aPosition);
	gl.enableVertexAttribArray(attribute.aOffset);
	gl.enableVertexAttribArray(attribute.aTextureCoord);
	gl.enableVertexAttribArray(attribute.aColor);

	gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, STRIDE_BYTES, 0);
	gl.vertexAttribPointer(attribute.aOffset, 2, gl.FLOAT, false, STRIDE_BYTES, 3 * 4);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, STRIDE_BYTES, 5 * 4);
	gl.vertexAttribPointer(attribute.aColor, 4, gl.FLOAT, false, STRIDE_BYTES, 7 * 4);

	gl.enable(gl.DEPTH_TEST);
	gl.depthMask(false);

	let drawnQuads = 0;
	let currentFogState = null;
	let currentBlendAdd = null;

	for (let b = 0; b < BUCKET_COUNT; b++) {
		const list = _buckets[b];
		if (!list.length) {
			continue;
		}

		const isMapCloud = b < BUCKET_SKY_ALPHA_BASE;
		const isAdditive = b >= BUCKET_SKY_ADD_BASE;
		const texIdx = b % TEXTURE_NAMES.length;
		const useFog = isMapCloud && fogActive;

		if (currentFogState !== useFog) {
			currentFogState = useFog;
			gl.uniform1i(uniform.uFogUse, useFog);
		}

		if (currentBlendAdd !== isAdditive) {
			currentBlendAdd = isAdditive;
			if (isAdditive) {
				gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
			} else {
				gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
			}
		}

		gl.bindTexture(gl.TEXTURE_2D, _textures[texIdx]);
		gl.drawElements(gl.TRIANGLES, list.length * 6, gl.UNSIGNED_SHORT, drawnQuads * 6 * 2);
		drawnQuads += list.length;
	}

	gl.depthMask(true);
	if (currentBlendAdd) {
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	}

	gl.disableVertexAttribArray(attribute.aPosition);
	gl.disableVertexAttribArray(attribute.aOffset);
	gl.disableVertexAttribArray(attribute.aTextureCoord);
	gl.disableVertexAttribArray(attribute.aColor);
}

/**
 * Clean up map sky state and GPU resources.
 *
 * @param {WebGLRenderingContext} [gl]
 */
function free(gl) {
	_currentSkyEntry = null;
	_currentMapName = '';
	_isEclFild01 = false;
	_mapClouds = [];
	_skyClouds = [];
	_backgroundFog = false;
	_baseBgColor[0] = 0;
	_baseBgColor[1] = 0;
	_baseBgColor[2] = 0;
	_baseBgColor[3] = 1;
	_appliedClearColor.fill(-1);
	_lastTick = 0;
	_accumulator = 0;

	for (let i = 0; i < BUCKET_COUNT; i++) {
		_buckets[i].length = 0;
	}

	if (gl && _gl === gl && !gl.isContextLost()) {
		if (_vbo) {
			gl.deleteBuffer(_vbo);
		}
		if (_ibo) {
			gl.deleteBuffer(_ibo);
		}
		if (_program) {
			gl.deleteProgram(_program);
		}
		for (let i = 0; i < _textures.length; i++) {
			if (_textures[i]) {
				gl.deleteTexture(_textures[i]);
			}
		}
	}

	invalidateGpuState();
}

/**
 * Export
 */
export default {
	init: init,
	applyClearColor: applyClearColor,
	setUpCloudData: setUpCloudData,
	render: render,
	reset: reset,
	free: free
};
