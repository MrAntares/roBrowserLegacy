/**
 * Renderer/Effects/Sky.js
 *
 * Rendering blue sky effects
 * TODO: Create a particle class to manage the process
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import WebGL from 'Utils/WebGL.js';
import WeatherTable from 'DB/Effects/WeatherEffect.js';
import MapSkyData from 'DB/Effects/MapSkyData.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import EffectManager from 'Renderer/EffectManager.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Renderer from 'Renderer/Renderer.js';
import { createClouds } from 'Renderer/Effects/RagEffect/ClientEffect.js';
import { ClientEffectGroupRenderer } from 'Renderer/Effects/RagEffect/ClientEffectRenderer.js';
import { bindRagEffects } from 'Renderer/Effects/RagEffect/RagEffectEngine.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';

import { vec3 } from 'Utils/gl-matrix.js';

/**
 * @var {number} number of clouds to render
 */
const MAX_CLOUDS = 150;

/**
 * @var {Array} clouds particles
 */
const _clouds = new Array(MAX_CLOUDS);

/**
 * @var {Array} textures list
 */
const _textures = [];

/**
 * @var {vec4} RGBA color
 */
let _color = null;

/**
 * @var {boolean} display clouds ?
 */
let _display = true;

/**
 * @var {number} weather effect the map starts, 0 for none
 */
let _weatherEffect = 0;

/**
 * @var {Array<object>} the map's new cloud types (from the map sky data), spawned as clouds
 */
let _cloudTypes = [];

/**
 * @var {object|null} the map's MapSkyData entry, null for a map the lua does not cover
 */
let _sky = null;

/**
 * @var {Array<number>} clear colour of a map without sky data (WeatherTable, or black)
 */
const _clearColor = [0, 0, 0, 1];

/**
 * Weather kinds and the effect each launches on the player
 */
export const WEATHER_EFFECTS = {
	0: 229, // EF_CLOUD
	1: 230, // EF_CLOUD2
	2: 233, // EF_CLOUD3
	3: 515, // EF_CLOUD4
	4: 516, // EF_CLOUD5
	5: 592, // EF_CLOUD6
	7: 697, // EF_CLOUD7
	8: 698, // EF_CLOUD8
	9: 945, // EF_CLOUD9, the stars
	10: 1045, // EF_CLOUD10
	11: 1115, // EF_SU_CN_METEOR
	15: 1145 // EF_RL_HAMMER_OF_GOD
};

/**
 * The weather effect a map starts: the stars first, then its old cloud effects.
 * Playing the weather does nothing while an effect it started still plays, so only the first one counts.
 *
 * @param {object} sky - MapSkyData entry
 * @returns {number} effect id, 0 for none
 */
export function weatherEffect(sky) {
	if (!sky.exists) {
		return 0;
	}
	const kinds = (sky.stars ? [9] : []).concat(sky.oldClouds);
	for (const kind of kinds) {
		if (WEATHER_EFFECTS[kind]) {
			return WEATHER_EFFECTS[kind];
		}
	}
	return 0;
}

/**
 * Prepare cloud data
 *
 * @param {object} gl context
 * @param {string} mapname
 */
function init(gl, mapname, fog) {
	let i;

	// The client's sky data, when its lua is loaded
	const sky = MapSkyData.get(mapname);
	_sky = sky || null;
	if (sky) {
		const color = backgroundColor(sky, fog);
		gl.clearColor(color[0], color[1], color[2], 1.0);

		// The stars and old clouds are the client's effects, launched once the player is on the map
		_weatherEffect = weatherEffect(sky);
		_cloudTypes = sky.exists ? sky.clouds : [];
		_display = false;
		return;
	}

	_weatherEffect = 0;
	_cloudTypes = [];

	// Not found on weather, black sky, no cloud.
	const entry = WeatherTable.sky[mapname];
	if (!entry || !entry.skyColor) {
		_clearColor.splice(0, 4, 0, 0, 0, 1);
		gl.clearColor(0.0, 0.0, 0.0, 1.0);
		_display = false;
		return;
	}

	// Save color
	_color = entry.cloudColor;
	const color = entry.skyColor;
	if (_color) {
		_display = true;
	} else {
		_display = false;
	}

	_clearColor.splice(0, 4, color[0], color[1], color[2], color[3]);
	gl.clearColor(color[0], color[1], color[2], color[3]);

	// Add images to GPU
	if (!_textures.length && _display) {
		_textures.length = 8;

		for (i = 0; i < 7; i++) {
			loadCloudTexture(gl, i);
		}
	}
}

/**
 * Background colour of a map: black without sky data, else its colour, blended with the fog
 * colour by the fog's alpha when the map asks for background fog and has fog
 *
 * @param {object} sky - MapSkyData entry
 * @param {object} [fog] - MapRenderer.fog
 * @returns {Array<number>} red, green, blue in 0..1
 */
export function backgroundColor(sky, fog) {
	if (!sky.exists) {
		return [0, 0, 0];
	}

	let color = sky.backgroundColor.map(value => value & 255);
	if (sky.backgroundFog && fog && fog.exist && fog.use !== false) {
		const alpha = fog.alpha || 0;
		color = color.map(
			(value, i) => Math.trunc(value * (1 - alpha) + Math.trunc(fog.color[i] * 255 + 0.5) * alpha) & 255
		);
	}
	return color.map(value => value / 255);
}

/**
 * Loading cloud texture index
 *
 * @param {object} gl context
 * @param {number} cloud texture index
 */
function loadCloudTexture(gl, i) {
	Client.loadFile('data/texture/effect/cloud' + (i + 1) + '.tga', function (buffer) {
		WebGL.texture(gl, buffer, function (texture) {
			_textures[i] = texture;
		});
	});
}

/**
 * Set up cloud data
 */
function setUpCloudData() {
	let i;

	if (_weatherEffect && Session.Entity) {
		EffectManager.spam({
			effectId: _weatherEffect,
			ownerAID: Session.Entity.GID || Session.GID || Session.AID
		});
	}
	if (_cloudTypes.length && Altitude.width) {
		const cloudResolved = EffectRegistry.resolve(1146);
		if (cloudResolved.rows && cloudResolved.rows.length > 0 && !cloudResolved.isClientEffect) {
			EffectManager.spam({
				effectId: 1146,
				ownerAID: Session.Entity ? Session.Entity.GID || Session.GID || Session.AID : 0,
				position: Session.Entity ? Session.Entity.position : [0, 0, 0]
			});
		} else {
			// the map's clouds
			bindRagEffects(EffectManager);
			const effects = createClouds(_cloudTypes, Altitude.width, Altitude.height);
			const Params = {
				effect: { type: 'CEFFECT', fallback: cloudResolved.fallback },
				Inst: {
					effectID: 1146,
					effects,
					position: null,
					startTick: Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick
				},
				Init: { ownerAID: 0 }
			};
			EffectManager.add(new ClientEffectGroupRenderer(Params), Params);
		}
	}
	if (!_display) {
		return;
	}

	// Add sprites to scene
	for (i = 0; i < MAX_CLOUDS; i++) {
		if (!_clouds[i]) {
			_clouds[i] = {
				position: vec3.create(),
				direction: vec3.create(),
				born_tick: 0,
				death_tick: 0
			};
		}
		cloudInit(_clouds[i]);
		_clouds[i].sprite = (Math.random() * (_textures.length - 1)) | 0;
		_clouds[i].death_tick = _clouds[i].born_tick + Math.random() * 8000;
		_clouds[i].born_tick -= 2000;
	}

	// Sort by textures
	_clouds.sort(function (a, b) {
		return a.sprite - b.sprite;
	});
}

/**
 * Initialize cloud element
 */
function cloudInit(cloud) {
	const pos = Session.Entity.position;

	cloud.position[0] = pos[0] + ((Math.random() * 35) | 0) * (Math.random() > 0.5 ? 1 : -1);
	cloud.position[1] = pos[1] + ((Math.random() * 35) | 0) * (Math.random() > 0.5 ? 1 : -1);
	cloud.position[2] = -10.0;

	cloud.direction[0] = Math.random() * 0.02 - 0.01;
	cloud.direction[1] = Math.random() * 0.02 - 0.01;
	cloud.direction[2] = Math.random() * 0.002 - 0.001;

	cloud.born_tick = cloud.death_tick ? cloud.death_tick + 2000 : Date.now();
	cloud.death_tick = cloud.born_tick + 6000;
	cloud._lastTick = cloud.born_tick;
}

/**
 * Rendering clouds on maps
 *
 * @param {object} gl context
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {object} fog structure
 * @param {number} tick - game tick
 */
function render(gl, modelView, projection, fog, tick) {
	if (!_display) {
		return;
	}

	let i, cloud, opacity;

	// Init program - interact with environment (use depth test + ray-plane)
	SpriteRenderer.bind3DContext(gl, modelView, projection, fog);

	// Base parameters
	SpriteRenderer.color.set(_color);
	SpriteRenderer.shadow = 1.0;
	SpriteRenderer.angle = 0;
	SpriteRenderer.size[0] = 500;
	SpriteRenderer.size[1] = 500;
	SpriteRenderer.offset[0] = 0;
	SpriteRenderer.offset[1] = 0;
	SpriteRenderer.image.palette = null;
	SpriteRenderer.depth = 0;

	for (i = 0; i < MAX_CLOUDS; i++) {
		cloud = _clouds[i];

		// Appear
		if (cloud.born_tick + 1000 > tick) {
			opacity = (tick - cloud.born_tick) / 1000;
		}

		// Remove
		else if (cloud.death_tick + 2000 < tick) {
			cloudInit(cloud);
			opacity = 0.0;
		}

		// Disapear
		else if (cloud.death_tick < tick) {
			opacity = 1.0 - (tick - cloud.death_tick) / 2000;
		}

		// Default
		else {
			opacity = 1.0;
		}

		SpriteRenderer.zIndex = 0;
		SpriteRenderer.color[3] = opacity;
		SpriteRenderer.image.texture = _textures[cloud.sprite];

		// Calculate position scaled by delta time
		const dt = Math.min(tick - (cloud._lastTick || cloud.born_tick), 250);
		cloud._lastTick = tick;
		vec3.scaleAndAdd(cloud.position, cloud.position, cloud.direction, dt / 25);
		SpriteRenderer.position.set(cloud.position);
		SpriteRenderer.runWithDepth(true, false, true, function () {
			SpriteRenderer.render();
		});
	}

	// Clean up
	SpriteRenderer.unbind(gl);
}

/**
 * The clear colour of each frame: the client blends the map's background with the fog as it is
 * now, so /fog shows at once
 *
 * @param {object} gl context
 * @param {object} fog - MapRenderer.fog
 */
function applyClearColor(gl, fog) {
	if (_sky) {
		const color = backgroundColor(_sky, fog);
		gl.clearColor(color[0], color[1], color[2], 1.0);
	} else {
		gl.clearColor(_clearColor[0], _clearColor[1], _clearColor[2], _clearColor[3]);
	}
}

/**
 * The WebGL context came back: the old cloud textures are gone, load them again
 *
 * @param {object} gl context
 */
function reset(gl) {
	if (!_textures.length) {
		return;
	}
	_textures.length = 0;
	if (_display && gl && !gl.isContextLost()) {
		_textures.length = 8;
		for (let i = 0; i < 7; i++) {
			loadCloudTexture(gl, i);
		}
	}
}

/**
 * Leaving the map: forget its sky (the cloud and star effects go with the EffectManager)
 */
function free() {
	_sky = null;
	_weatherEffect = 0;
	_cloudTypes = [];
	_display = false;
	_clearColor.splice(0, 4, 0, 0, 0, 1);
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
