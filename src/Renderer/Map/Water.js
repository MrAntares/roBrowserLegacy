/**
 * Renderer/Map/Water.js
 *
 * Rendering water
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import WebGL from 'Utils/WebGL.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import _vertexShader from './Water.vs?raw';
import _fragmentShader from './Water.fs?raw';

/**
 * @var {WebGLProgram}
 */
let _program = null;

/**
 * @var {WebGLBuffer}
 */
let _buffer = null;

/**
 * @var {number} total vertices
 */
let _vertCount = 0;

/**
 * @var {Array<object>} the zones drawn: their parameters, vertices and textures
 */
let _zones = [];

/**
 * @var {boolean} lit with the map's ambient, opaque (the default type is 4)
 */
let _ambientLit = false;

/**
 * @var {Array<WebGLTexture>} every texture made, to free them
 */
let _textures = [];

/**
 * The client's water frame and phase at a game tick (GroundGeometry::UpdateWater runs 60 times a second):
 * the phase adds the zone's speed each update and goes back by 360 above 180, the image moves on every
 * animSpeed updates
 *
 * @param {object} zone
 * @param {number} updates - the updates since the map loaded
 * @return {{image: number, phase: number}}
 */
function zoneState(zone, updates) {
	const animation = zone.animSpeed > 0 ? zone.animSpeed : 1;
	let phase = (updates * zone.waveSpeed) % 360;
	if (phase > 180) {
		phase -= 360;
	} else if (phase <= -180) {
		phase += 360;
	}
	return { image: Math.floor(updates / animation) % 32, phase };
}

/**
 * Initialize water data
 *
 * @param {object} gl context
 * @param {object} water data: zones, types, images (32 for each type), mesh, vertCount, ranges
 */
function init(gl, water) {
	_vertCount = water.vertCount;
	_ambientLit = !!water.ambientLit;

	// No water ?
	if (!_vertCount) {
		return;
	}

	// Link program	if not loaded
	if (!_program) {
		_program = WebGL.createShaderProgram(gl, _vertexShader, _fragmentShader);
	}

	// Bind mesh
	_buffer = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);
	gl.bufferData(gl.ARRAY_BUFFER, water.mesh, gl.STATIC_DRAW);

	// One texture list for each type
	const types = water.types || [water.type];
	const byType = new Map();
	_textures = [];
	types.forEach((type, t) => {
		const list = new Array(32);
		byType.set(type, list);
		for (let i = 0; i < 32; ++i) {
			// a JPG: A1R5G5B5 in the client (TextureCache::Create)
			WebGL.worldTexture(
				gl,
				water.images[t * 32 + i],
				false,
				texture => {
					list[i] = texture;
					_textures.push(texture);
				},
				i
			);
		}
	});

	const zones = water.zones && water.zones.length ? water.zones : [water];
	const ranges = water.ranges || [[0, _vertCount]];
	_zones = zones
		.map((zone, i) => ({
			level: zone.level,
			waveHeight: zone.waveHeight,
			waveSpeed: zone.waveSpeed,
			wavePitch: zone.wavePitch,
			animSpeed: zone.animSpeed,
			first: ranges[i] ? ranges[i][0] : 0,
			count: ranges[i] ? ranges[i][1] : 0,
			textures: byType.get(zone.type) || []
		}))
		.filter(zone => zone.count > 0);
}

/**
 * Render water
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {object} fog structure
 * @param {object} light structure
 * @param {number} tick (game tick)
 */
function render(gl, modelView, projection, fog, light, tick) {
	// If no water, don't need to process.
	if (!_vertCount) {
		return;
	}

	const uniform = _program.uniform;
	const attribute = _program.attribute;
	// CGameMode updates the water once a game tick, 16 ms (InitTimer(60), Timer.cpp)
	const updates = Math.floor(tick / 16);

	gl.useProgram(_program);

	// Bind matrix
	gl.uniformMatrix4fv(uniform.uModelViewMat, false, modelView);
	gl.uniformMatrix4fv(uniform.uProjectionMat, false, projection);

	// Fog settings
	gl.uniform1i(uniform.uFogUse, fog.use && fog.exist);
	gl.uniform1f(uniform.uFogNear, fog.near);
	gl.uniform1f(uniform.uFogFar, fog.far);
	gl.uniform3fv(uniform.uFogColor, fog.color);

	// GroundGeometry::DrawWaterCell's vertex colour: white at 0x90 alpha, or the map's ambient opaque
	if (_ambientLit && light && light.ambient) {
		gl.uniform4f(uniform.uColor, light.ambient[0], light.ambient[1], light.ambient[2], 1.0);
	} else {
		gl.uniform4f(uniform.uColor, 1.0, 1.0, 1.0, 0x90 / 255);
	}

	// Enable all attributes
	gl.enableVertexAttribArray(attribute.aPosition);
	gl.enableVertexAttribArray(attribute.aTextureCoord);
	gl.enableVertexAttribArray(attribute.aGround);
	gl.enableVertexAttribArray(attribute.aDiagonal);

	gl.bindBuffer(gl.ARRAY_BUFFER, _buffer);

	// Link attribute
	gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 7 * 4, 0);
	gl.vertexAttribPointer(attribute.aTextureCoord, 2, gl.FLOAT, false, 7 * 4, 3 * 4);
	gl.vertexAttribPointer(attribute.aGround, 1, gl.FLOAT, false, 7 * 4, 5 * 4);
	gl.vertexAttribPointer(attribute.aDiagonal, 1, gl.FLOAT, false, 7 * 4, 6 * 4);

	// Textures
	gl.activeTexture(gl.TEXTURE0);
	gl.uniform1i(uniform.uDiffuse, 0);

	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	//depthtest, depthmask, disabledepthcorrection(isometric draw)
	SpriteRenderer.runWithDepth(true, false, false, function () {
		for (const zone of _zones) {
			const state = zoneState(zone, updates);
			const texture = zone.textures[state.image];
			if (!texture) {
				continue;
			}
			gl.uniform1f(uniform.uWaveHeight, zone.waveHeight);
			gl.uniform1f(uniform.uWavePitch, zone.wavePitch);
			gl.uniform1f(uniform.uWavePhase, state.phase);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.drawArrays(gl.TRIANGLES, zone.first, zone.count);
		}
	});

	gl.disableVertexAttribArray(attribute.aPosition);
	gl.disableVertexAttribArray(attribute.aTextureCoord);
	gl.disableVertexAttribArray(attribute.aGround);
	gl.disableVertexAttribArray(attribute.aDiagonal);
}

/**
 * Clean texture/buffer from memory
 *
 * @param {object} gl context
 */
function free(gl) {
	if (_buffer) {
		gl.deleteBuffer(_buffer);
		_buffer = null;
	}

	if (_program) {
		gl.deleteProgram(_program);
		_program = null;
	}

	_textures.forEach(texture => gl.deleteTexture(texture));
	_textures = [];
	_zones = [];
	_vertCount = 0;
}

/**
 * Export
 */
export default {
	init: init,
	free: free,
	render: render,
	zoneState: zoneState
};
