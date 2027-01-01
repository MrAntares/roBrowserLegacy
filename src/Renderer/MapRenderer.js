/**
 * Renderer/MapRenderer.js
 *
 * Rendering sprite in 2D or 3D context
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Thread from 'Core/Thread.js';
import SoundManager from 'Audio/SoundManager.js';
import BGM from 'Audio/BGM.js';
import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import Background from 'UI/Background.js';
import Cursor from 'UI/CursorManager.js';
import Session from 'Engine/SessionStorage.js';
import MemoryManager from 'Core/MemoryManager.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Renderer from 'Renderer/Renderer.js';
import Camera from 'Renderer/Camera.js';
import EntityManager from 'Renderer/EntityManager.js';
import GridSelector from 'Renderer/Map/GridSelector.js';
import Ground from 'Renderer/Map/Ground.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Water from 'Renderer/Map/Water.js';
import Models from 'Renderer/Map/Models.js';
import AnimatedModels from 'Renderer/Map/AnimatedModels.js';
import OccluderFade from 'Renderer/Map/OccluderFade.js';
import { drawSortedAlphaQueue } from 'Renderer/Map/ModelAlpha.js';
import GR2ModelRenderer from 'Renderer/GR2/GR2ModelRenderer.js';
import Sounds from 'Renderer/Map/Sounds.js';
import Effects from 'Renderer/Map/Effects.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import EffectManager from 'Renderer/EffectManager.js';
import RagEffectRenderer from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';
import SignboardManager from 'Renderer/SignboardManager.js';
import ScreenEffectManager from 'Renderer/ScreenEffectManager.js';
import Sky from 'Renderer/Effects/Sky.js';
import Damage from 'Renderer/Effects/Damage.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import MapPreferences from 'Preferences/Map.js';
import glMatrix from 'Utils/gl-matrix.js';
import PACKETVER from 'Network/PacketVerManager.js';
import JoystickUI from 'UI/Components/JoystickUI/JoystickUI.js';

import PostProcess from 'Renderer/Effects/PostProcess.js';
import Bloom from 'Renderer/Effects/Shaders/Bloom.js';
import VerticalFlip from 'Renderer/Effects/Shaders/VerticalFlip.js';
import GaussianBlur from 'Renderer/Effects/Shaders/GaussianBlur.js';
import CAS from 'Renderer/Effects/Shaders/CAS.js';
import FXAA from 'Renderer/Effects/Shaders/FXAA.js';
import Vibrance from 'Renderer/Effects/Shaders/Vibrance.js';
import Cartoon from 'Renderer/Effects/Shaders/Cartoon.js';
import Blind from 'Renderer/Effects/Shaders/Blind.js';
import RainOverlay from 'Renderer/Effects/Shaders/RainOverlay.js';
import RainLightning from 'Renderer/Effects/Shaders/RainLightning.js';

import Upsampling from 'Renderer/Effects/Shaders/Upsampling.js';
import WebGL from 'Utils/WebGL.js';
import PerfProbe from 'Core/PerfProbe.js';

const mat4 = glMatrix.mat4;

/** The ground cursor's cell and whether it is drawn */
const _gridCursor = { x: 0, y: 0, shown: false };
/** This frame's model alpha queue (ModelAlpha.drawSortedAlphaQueue), reused */
const _alphaQueue = [];
const _pos = new Uint16Array(2);

/**
 * Set while a loaded map's loading image fades out (onMapComplete). A map
 * asked for meanwhile waits in _nextMap until the image is gone.
 */
let _revealing = false;
let _nextMap = null;

/**
 * @param {string} mapname
 * @returns {string} map name without its extension
 */
function stripMapExtension(mapname) {
	return (mapname || '').replace(/\.[^.]*$/, '');
}

/**
 * Renderer Namespace
 */
class MapRenderer {
	/**
	 * @var {string} current map's name
	 */
	static currentMap = '';

	/**
	 * @var {object} Global Light Structure
	 */
	static light = null;

	/**
	 * @var {object} Water Structure
	 */
	static water = null;

	/**
	 * @var {array} Sounds object list
	 */
	static sounds = null;

	/**
	 * @var {array} Effects object list
	 */
	static effects = null;

	/**
	 * @var {array} is loading a map ?
	 */
	static loading = false;

	/**
	 * @var {number} id of the latest map load, bumped to cancel the one in progress
	 */
	static _loadId = 0;

	/**
	 * @var {number} worker request of the map load in progress, 0 when none
	 */
	static _loadRequest = 0;

	/**
	 * @var {Array<function>} worker results of the map load in progress, held until the fade is over
	 */
	static _fadeQueue = [];

	/**
	 * @var {Float32Array} diffuse Modified diffuse color
	 */
	static diffuse = null;

	/**
	 * @var {Object} Fog structure
	 */
	static fog = {
		use: MapPreferences.useFog,
		exist: true,
		far: 30,
		near: 180,
		factor: 1.0,
		color: new Float32Array([1, 1, 1]),
		alpha: 0
	};

	/**
	 * Load a map
	 *
	 * @param {string} mapname to load
	 */
	static setMap(mapname) {
		// TODO: stop the map loading, and start to load the new map.
		if (this.loading) {
			return;
		}

		// The server can move us as soon as the last map has sent
		// NOTIFY_ACTORINIT, which is before its loading image is gone.
		if (_revealing) {
			_nextMap = mapname;
			return;
		}

		// Support for instance map
		// Is it always 3 digits ?
		mapname = mapname
			.replace(/^(\w{3})(\d@)/, '$2') // 0061@tower   -> 1@tower
			.replace(/^\w{3}#/, ''); // 003#prontera -> prontera

		const loadId = ++this._loadId;

		// Clean objects
		SoundManager.stop();
		Renderer.stop();
		UIManager.removeComponents();
		Cursor.setType(Cursor.ACTION.DEFAULT);

		// The server may address the same map with different extensions (.gat/.rsw)
		const oldMap = stripMapExtension(this.currentMap);
		const newMap = stripMapExtension(mapname);

		// Don't reload a map when it's just a local teleportation
		if (oldMap !== newMap) {
			this.loading = true;
			BGM.stop();

			if (PerfProbe.enabled) {
				PerfProbe.mapStart(mapname);
			}
			this.currentMap = mapname;

			// Parse the filename (ugly RO)
			const filename = mapname.replace(/\.gat$/i, '.rsw');

			// The worker starts on the map now, while the screen fades to the
			// loading image, rather than after the fade. What it sends back
			// waits until the fade is done and the old map is freed, and is
			// dropped if the load is cancelled meanwhile (loadStep, loadEvent).
			// A cancelled load queues nothing more, and cancelLoad empties the queue.
			let faded = false;
			const waiting = [];
			this._fadeQueue = waiting;
			const afterFade =
				fn =>
				(...args) => {
					if (faded) {
						fn(...args);
					} else if (loadId === MapRenderer._loadId) {
						waiting.push(() => fn(...args));
					}
				};

			// Hooking Thread
			Thread.hook('MAP_PROGRESS', afterFade(loadEvent(onProgressUpdate)));
			Thread.hook('MAP_WORLD', afterFade(loadEvent(onWorldComplete)));
			Thread.hook('MAP_GROUND', afterFade(loadEvent(onGroundComplete)));
			Thread.hook('MAP_ALTITUDE', afterFade(loadEvent(onAltitudeComplete)));
			Thread.hook('MAP_MODELS', afterFade(loadEvent(onModelsComplete)));
			Thread.hook('MAP_ANIMATED_MODEL', afterFade(loadEvent(onAnimatedModelComplete)));

			// Start Loading
			Thread.send('CLIENT_FILES_ALIAS', DB.mapalias);
			MapRenderer._loadRequest = Thread.send('LOAD_MAP', filename, afterFade(loadStep(loadId, onMapComplete)));

			Background.setLoading(() => {
				// Cancelled while the loading screen was coming up
				if (loadId !== MapRenderer._loadId) {
					return;
				}

				MapRenderer.free(true);
				Renderer.remove();
				faded = true;
				waiting.splice(0).forEach(fn => fn());
			});

			return;
		}

		const gl = Renderer.getContext();
		EntityManager.free();
		Damage.free(gl);
		// the map's own effects come back (the client keeps them through a teleport)
		Effects.relaunch();
		EffectManager.free(gl);
		SignboardManager.free();
		JoystickUI.onRestore();

		// Basic TP
		Mouse.intersect = false;
		Background.remove(() => {
			if (loadId !== MapRenderer._loadId) {
				return;
			}

			MapRenderer.onLoad();
			Sky.setUpCloudData();

			Renderer.render(MapRenderer.onRender);
			Mouse.intersect = true;
		});
	}

	/**
	 * Cancel the map load in progress, if any: its remaining steps do nothing
	 */
	static cancelLoad() {
		this._loadId++;
		this._loadRequest = 0;
		this._fadeQueue.length = 0;
		this.loading = false;
		_revealing = false;
		_nextMap = null;
	}

	/**
	 * Clean up data
	 *
	 * @param {boolean} [keepPostProcess=false] - keep post-processing buffers/passes across map-to-map warps
	 */
	static free(keepPostProcess = false) {
		const gl = Renderer.getContext();

		EntityManager.free();
		EntityManager.clearLifeCache();
		GridSelector.free(gl);
		Sounds.free();
		Effects.free();
		Ground.free(gl);
		Water.free(gl);
		Models.free(gl);
		AnimatedModels.free(gl);
		OccluderFade.free(gl);
		GR2ModelRenderer.free(gl);
		Damage.free(gl);
		EffectManager.free(gl);
		SignboardManager.free();
		Sky.free(gl);
		SoundManager.stop();
		BGM.stop();

		if (keepPostProcess) {
			// Post-processing is kept for the next map (PostProcess.clean frees it on exit).
			// The illusion flip ends with the map, as cleaning it used to do.
			VerticalFlip.setActive(false);
		} else {
			// Release WebGL resources for post-processing effects
			PostProcess.clean(gl);
		}

		Mouse.intersect = false;
		Cursor.setType(Cursor.ACTION.DEFAULT);

		this.light = null;
		this.water = null;
		this.sounds = null;
		this.effects = null;
	}

	/**
	 * Rendering world
	 *
	 * @param {number} tick - game tick
	 * @param {object} gl context
	 */
	static onRender(tick, gl) {
		const perfOn = PerfProbe.enabled;
		let perfT0 = perfOn ? performance.now() : 0;

		const fog = MapRenderer.fog;
		fog.use = MapPreferences.fog;
		Sky.applyClearColor(gl, fog);

		PostProcess.prepare(gl);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_CLEAR_PREPARE, perfT0);
			perfT0 = performance.now();
		}

		const light = MapRenderer.light;
		const sceneTick = Session.isReplay ? Renderer.sceneTick || Session.getReplayNow(tick) : tick;

		let x, y;

		// Clean mouse position in world
		Mouse.world.x = -1;
		Mouse.world.y = -1;
		Mouse.world.z = -1;

		// Update camera
		Camera.update(tick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_CAMERA, perfT0);
			perfT0 = performance.now();
		}

		const modelView = Camera.modelView;
		const projection = Camera.projection;
		const normalMat = Camera.normalMat;

		// Render Ground
		Ground.render(gl, modelView, projection, normalMat, fog, light);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_GROUND, perfT0);
			perfT0 = performance.now();
		}

		// Spam map effects
		Effects.spam(Session.Entity.position, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_EFFECTS_SPAM, perfT0);
			perfT0 = performance.now();
		}

		if (Mouse.intersect && Altitude.intersect(modelView, projection, _pos)) {
			x = _pos[0];
			y = _pos[1];
			const isWalkable = Altitude.getCellType(x, y) & Altitude.TYPE.WALKABLE;

			Mouse.world.x = x;
			Mouse.world.y = y;
			Mouse.world.z = Altitude.getCellHeight(x, y);

			if (isWalkable) {
				if (Session.captchaGetIdOnFloorClick) {
					// render Grid Selector on floor range
					const range = Session.captchaGetIdOnFloorRange;

					// render on range
					const cells = Altitude.getCellsInSquareRange(x, y, range);
					cells.forEach(cell => {
						GridSelector.render(gl, modelView, projection, fog, cell.x, cell.y);
					});
				}
			}
			// The input sets the ground cursor's cell, drawn only on a walkable one
			_gridCursor.x = x;
			_gridCursor.y = y;
			_gridCursor.shown = !!isWalkable;

			// NO walk cursor
			// TODO: Know the packet version for this feature
			if (PACKETVER.value >= 20200101) {
				if (Cursor.getActualType() === Cursor.ACTION.NOWALK && isWalkable) {
					Cursor.setType(Cursor.ACTION.DEFAULT, false);
				}
				if (Cursor.getActualType() === Cursor.ACTION.DEFAULT && !isWalkable) {
					Cursor.setType(Cursor.ACTION.NOWALK, false);
				}
			}
		}

		// The client keeps drawing the cursor at the last cell it set, with the mouse over the interface too
		// (the ground overlay is drawn each frame)
		if (_gridCursor.shown) {
			GridSelector.render(gl, modelView, projection, fog, _gridCursor.x, _gridCursor.y);
		}
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_PICK_GROUND, perfT0);
			perfT0 = performance.now();
		}

		// Display zone effects and entities
		OccluderFade.beginFrame(gl, modelView, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_OCCLUDER, perfT0);
			perfT0 = performance.now();
		}
		Models.render(gl, modelView, projection, normalMat, fog, light);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_MODELS, perfT0);
			perfT0 = performance.now();
		}
		AnimatedModels.render(gl, modelView, projection, normalMat, fog, light, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_ANIM_MODELS, perfT0);
			perfT0 = performance.now();
		}
		// Entities out of the view area, decided once for both the GR2 and the entity passes
		EntityManager.cull();
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_ENTITY_CULL, perfT0);
			perfT0 = performance.now();
		}

		// GR2 mobs render here with the opaque world models, before EntityManager.render below
		// -- hence the 1-frame lag documented in GR2ModelRenderer.render (syncFromEntity reads the
		// entity pose one frame stale). Ordering is intentional (opaque geometry pass).
		GR2ModelRenderer.render(gl, modelView, projection, normalMat, fog, light, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_GR2, perfT0);
			perfT0 = performance.now();
		}

		// Render transparent elements before ground
		ScreenEffectManager.render(gl, modelView, projection, fog, sceneTick, true);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_SCREEN_FX_BEFORE, perfT0);
			perfT0 = performance.now();
		}

		EffectManager.render(gl, modelView, projection, fog, sceneTick, true);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_EFFECTS_BEFORE, perfT0);
			perfT0 = performance.now();
		}

		//Render Entities (no effects)
		EntityManager.render(gl, modelView, projection, fog, false);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_ENTITIES, perfT0);
			perfT0 = performance.now();
		}

		// The models' alpha queue (TGA/PNG textures), after the sprites as the client draws it, in two passes on a
		// map whose RSW flag says so (Renderer/Map/ModelAlpha.js)
		const twoPass = MapRenderer.renderFlag === 1;
		// one queue for the static and the animated models, sorted far to near (queue_018C)
		_alphaQueue.length = 0;
		Models.collectAlpha(gl, modelView, projection, normalMat, fog, light, _alphaQueue);
		AnimatedModels.collectAlpha(gl, modelView, projection, normalMat, fog, light, _alphaQueue);
		drawSortedAlphaQueue(gl, twoPass, _alphaQueue);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_MODELS_ALPHA, perfT0);
			perfT0 = performance.now();
		}

		// Rendering water (after sprites, billboard projection pushes it to back)
		Water.render(gl, modelView, projection, fog, light, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_WATER, perfT0);
			perfT0 = performance.now();
		}

		// Third person see-through: translucent part of the models blocking
		// the player, drawn over the entities so they stay visible through it
		Models.renderFaded(gl, modelView, projection, normalMat, fog, light);
		AnimatedModels.renderFaded(gl, modelView, projection, normalMat, fog, light);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_MODELS_FADED, perfT0);
			perfT0 = performance.now();
		}

		EffectManager.render(gl, modelView, projection, fog, sceneTick, false);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_EFFECTS_AFTER, perfT0);
			perfT0 = performance.now();
		}
		// the converted effects' queues the client draws after the actors' sprites (RagEffectRenderer)
		RagEffectRenderer.flushLate(gl);
		RagEffectRenderer.flushOverUI(gl);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_RAG_FLUSH_LATE, perfT0);
			perfT0 = performance.now();
		}
		EntityManager.render(gl, modelView, projection, fog, true);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_EFFECT_ENTITIES, perfT0);
			perfT0 = performance.now();
		}

		Damage.render(gl, modelView, projection, fog, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_DAMAGE, perfT0);
			perfT0 = performance.now();
		}

		// Render signboards
		SignboardManager.render(gl, modelView, projection);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_SIGNBOARDS, perfT0);
			perfT0 = performance.now();
		}

		// Map sky clouds and stars (depth-tested against world geometry, before screen effects)
		Sky.render(gl, modelView, projection, fog, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_SKY, perfT0);
			perfT0 = performance.now();
		}

		// Screen overlayed Effects
		ScreenEffectManager.render(gl, modelView, projection, fog, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_SCREEN_FX_AFTER, perfT0);
			perfT0 = performance.now();
		}

		// Play sounds
		Sounds.render(Session.Entity.position, sceneTick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_SOUNDS, perfT0);
			perfT0 = performance.now();
		}

		// Find entity over the cursor
		if (Mouse.intersect) {
			const entity = EntityManager.intersect();
			EntityManager.setOverEntity(entity);
		}
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_ENTITY_PICK, perfT0);
			perfT0 = performance.now();
		}

		// Clean up
		MemoryManager.clean(gl, tick);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_MEMORY_CLEAN, perfT0);
			perfT0 = performance.now();
		}

		// Finalize frame with post-processing effects
		PostProcess.render(gl);
		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.MAP_POST_PROCESS, perfT0);
		}
	}

	/**
	 * Callback to execute once the map is loaded
	 */
	static onLoad() {}
}

/**
 * Bind a map load step to its load, so that it does nothing once the load is cancelled
 *
 * @param {number} loadId
 * @param {function} step
 */
function loadStep(loadId, step) {
	return (...args) => {
		if (loadId === MapRenderer._loadId) {
			step.apply(MapRenderer, args);
		}
	};
}

/**
 * Bind a worker event of map loading, so that it only reaches the load whose request sent it
 *
 * @param {function} step
 */
function loadEvent(step) {
	return (data, request) => {
		if (request === MapRenderer._loadRequest) {
			step.call(MapRenderer, data);
		}
	};
}

/**
 * Received progress from Thread
 *
 * @param {number} percent (progress)
 */
function onProgressUpdate(percent) {
	Background.setPercent(percent);
}

/**
 * Received parsed world
 */
function onWorldComplete(data) {
	this.light = data.light;
	this.renderFlag = data.renderFlag || 0;
	this.water = data.water;
	this.sounds = data.sound;
	this.effects = data.effect;
	// The client's weather light colour (1 - (1 - fog) * (1 - color) with fog 0): white
	// until darkening takes it down; the colour is the session's, not the map's. The map's diffuse and ambient already light the ground and models.
	this.light.env = new Float32Array(ScreenEffectManager.weatherColor);

	// Calculate light direction
	this.light.direction = new Float32Array(3);
	const longitude = (this.light.longitude * Math.PI) / 180;
	const latitude = (this.light.latitude * Math.PI) / 180;

	const dirMat4 = mat4.create();
	// Original client first rotates around X then Y, but then multiplies matrixes in reverse order
	// Which means we have to rotate Y first then X
	mat4.rotateY(dirMat4, dirMat4, longitude);
	mat4.rotateX(dirMat4, dirMat4, latitude);
	const dirVec = mat4.multiplyVec3([0, 1, 0], dirMat4);

	this.light.direction[0] = -dirVec[0];
	this.light.direction[1] = -dirVec[1];
	this.light.direction[2] = -dirVec[2];
}

/**
 * Received ground data from Thread
 */
function onGroundComplete(data) {
	const gl = Renderer.getContext();

	this.water.mesh = data.waterMesh;
	this.water.vertCount = data.waterVertCount;
	this.water.ranges = data.waterRanges;

	Ground.init(gl, data);
	Water.init(gl, this.water);

	// Initialize sounds
	this.sounds.forEach(sound => {
		const tmp = -sound.pos[1];
		sound.pos[0] += data.width;
		sound.pos[1] = sound.pos[2] + data.height;
		sound.pos[2] = tmp;
		sound.range *= 0.2;
		sound.tick = 0;
		sound.cycle = !sound.cycle ? 7 : sound.cycle;
		Sounds.add(sound);
	});

	Effects.setOrigin(data.width, data.height);
	this.effects.forEach(effect => {
		// Note: effects objects do not need to be centered in a cell
		// as we apply +0.5 in the shader, we have to revert it.
		const tmp = -effect.pos[1] + 1; //WTF????????
		effect.pos[0] += data.width - 0.5;
		effect.pos[1] = effect.pos[2] + data.height - 0.5;
		effect.pos[2] = tmp;

		effect.tick = 0;

		Effects.add(effect);
	});

	this.effects.length = 0;
	this.sounds.length = 0;
}

/**
 * Receiving parsed GAT from Thread
 */
function onAltitudeComplete(data) {
	const gl = Renderer.getContext();
	Altitude.init(data);
	GridSelector.init(gl);
}

/**
 * Receiving parsed RSMs from Thread
 */
function onModelsComplete(data) {
	Models.init(Renderer.getContext(), data);
}

/**
 * Receiving animated RSM model from Thread
 */
function onAnimatedModelComplete(data) {
	const gl = Renderer.getContext();
	AnimatedModels.add(gl, data);
}

/**
 * Register PostProcessing Modules in pass order
 */
function registerPostProcessModules(gl) {
	const badWebGL = WebGL.detectBadWebGL(gl);
	if (badWebGL) {
		GraphicsSettings.bloom = false;
	}

	// Registered once; they outlive map changes
	if (PostProcess.isRegistered()) {
		return;
	}

	if (!badWebGL) {
		PostProcess.register(Bloom, gl);
	}
	PostProcess.register(GaussianBlur, gl);
	PostProcess.register(FXAA, gl);
	PostProcess.register(CAS, gl);
	PostProcess.register(Cartoon, gl);
	PostProcess.register(Vibrance, gl);
	PostProcess.register(VerticalFlip, gl);
	PostProcess.register(RainOverlay, gl);
	PostProcess.register(RainLightning, gl);
	PostProcess.register(Blind, gl);

	// Final Pass GPU Upsampling for Performance Mode
	PostProcess.register(Upsampling, gl);
}

/**
 * Once the map finished to load
 */
function onMapComplete(success, error) {
	_gridCursor.shown = false;
	const loadId = MapRenderer._loadId;
	const worldResource = this.currentMap.replace(/\.gat$/i, '.rsw');
	const mapInfo = DB.getMap(worldResource);

	// Problem during loading ?
	if (!success) {
		UIManager.showErrorBox(error).ui.css('zIndex', 1000);
		return;
	}

	// Play BGM
	BGM.play((mapInfo && mapInfo.mp3) || '01.mp3');

	// Apply fog to map
	this.fog.exist = !!(mapInfo && mapInfo.fog);
	if (this.fog.exist) {
		// The client's linear vertex fog: from (start * 1490 + 10) to
		// (end * 1490 + 10) of view depth, in client units, five times roBrowser's. The density is unused.
		this.fog.near = (mapInfo.fog.near * 1490 + 10) / 5;
		this.fog.far = (mapInfo.fog.far * 1490 + 10) / 5;
		this.fog.factor = mapInfo.fog.factor;
		this.fog.color.set(mapInfo.fog.color);
		this.fog.alpha = mapInfo.fog.alpha || 0;
	}

	// Initialize renderers
	Renderer.init();
	const gl = Renderer.getContext();

	SpriteRenderer.init(gl);
	Sky.init(gl, worldResource, this.fog);
	Damage.init(gl);
	EffectManager.init(gl);
	ScreenEffectManager.init(gl, worldResource);
	registerPostProcessModules(gl);
	JoystickUI.onRestore();

	// Start the game now, behind the loading image, while the screen fades to
	// black: the server sends the map's actors during the fade, and the first
	// frames, with their set-up costs, are drawn before anyone can see them.
	// Background.remove keeps the image over the game and its windows until
	// the screen is black, so what the player sees is unchanged.
	MapRenderer.loading = false;
	_revealing = true;

	MapRenderer.onLoad();
	Sky.setUpCloudData();
	ScreenEffectManager.startMapflagEffect(worldResource);

	if (PerfProbe.enabled) {
		PerfProbe.mapReady();
	}

	Renderer.show();
	Renderer.render(MapRenderer.onRender);

	// Display game
	Background.remove(() => {
		// Cancelled during the fade: cancelLoad has already let go of it
		if (loadId !== MapRenderer._loadId) {
			return;
		}

		_revealing = false;

		Mouse.intersect = true;

		if (_nextMap) {
			const mapname = _nextMap;
			_nextMap = null;
			MapRenderer.setMap(mapname);
		}
	});
}

/**
 * Export
 */
export default MapRenderer;
