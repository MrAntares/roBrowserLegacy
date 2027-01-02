/**
 * UI/Components/Navigation/Navigation.js
 *
 * Navigation window for NAVI links
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';

import Renderer from 'Renderer/Renderer.js';

import EffectManager from 'Renderer/EffectManager.js';

import NavigationFootstep from 'Renderer/Effects/NavigationFootstep.js';

import {
	routeMarks,
	routeCellVisible,
	LOCATION_COLOR_FINAL,
	LOCATION_COLOR_ROUTE
} from 'Renderer/Effects/NavigationFootstepDirection.js';

import MapRenderer from 'Renderer/MapRenderer.js';

import UIManager from 'UI/UIManager.js';

import GUIComponent from 'UI/GUIComponent.js';

import 'UI/Elements/Elements.js';

import Altitude from 'Renderer/Map/Altitude.js';

import Session from 'Engine/SessionStorage.js';

import Client from 'Core/Client.js';

import DB from 'DB/DBManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import { attachNaviScrollBar } from './NaviScrollBar.js';

import Entity from 'Renderer/Entity/Entity.js';

import SpriteRenderer from 'Renderer/SpriteRenderer.js';

import htmlText from './Navigation.html?raw';

import cssText from './Navigation.css?raw';

import MapPathFinder from './MapPathFinder.js';

import PrivateAirship from 'UI/Components/PrivateAirship/PrivateAirship.js';

import PACKETVER from 'Network/PacketVerManager.js';

import { getNavigationRoute, setNavigationRoute } from './NavigationRouteState.js';

import NavigationHelp from 'UI/Components/NavigationHelp/NavigationHelp.js';

import NavigationRoadIcon from 'UI/Components/NavigationRoadIcon/NavigationRoadIcon.js';

import NavigationRouteList from 'UI/Components/NavigationRouteList/NavigationRouteList.js';
import {
	TARGET,
	SEARCH,
	MSI,
	MAP_X,
	MAP_Y,
	MAP_SIZE,
	ROUTE_RESULT,
	ROUTE_SCALE,
	arrivalCell,
	buildNaviInfos,
	buildNodePaths,
	fitSpriteFrame,
	formatNumber,
	isAtCell,
	isMapCentreRequest,
	mapCellToView,
	mobCount,
	mobJob,
	naviCommand,
	pathRows,
	previewMapBox,
	routeDotPosition,
	routeGroupRows,
	routeTexts,
	routeViewCells,
	sameMapRouteResult,
	searchStates,
	selectNodePath,
	targetLines
} from './NavigationWindowModel.js';

/**
 * First client date with the Private Airship request (CZ_PRIVATE_AIRSHIP_REQUEST)
 */
const PRIVATE_AIRSHIP_PACKETVER = 20180321;

/**
 * Create Navigation component
 */
const Navigation = new GUIComponent('Navigation', cssText);

Navigation.render = () => htmlText;

/**
 * Async image create helper
 */
function createAsyncImage() {
	const img = new Image();
	img.decoding = 'async';
	return img;
}

const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

/** The window: 272x338, 134x61 minimized */
const NAV_WINDOW_WIDTH = 272;
const NAV_WINDOW_HEIGHT = 338;
const NAV_MINIMIZED_WIDTH = 134;
const NAV_MINIMIZED_HEIGHT = 61;

/** The saved position keeps x within the screen less 228 (minimized) or 272, y less 338 */
const NAV_CLAMP_MINIMIZED_WIDTH = 228;

/** NAVIGATION_DISPLAY_*: what the window shows */
const DISPLAY = { ROUTE: 0, SEARCH: 1 };

/** Messages the window reads (MSGSTRINGID) */
const MSI_WINDOW = {
	SEARCH: 2196,
	TARGETGO: 2197,
	LIGHTCHANGE: 2201,
	BASE: 2203,
	MINI: 2204,
	HELP: 2205,
	ICONTIP: 3211,
	ROADLISTVIEW: 3205,
	SHARETIP: 3206,
	SEARCHTORUITE: 3208,
	SERVICETIP: 3212
};

const NAVI_ICON_FILES = {
	1: 'navigation_interface3/icon_list_map.bmp',
	2: 'navigation_interface3/icon_list_npc.bmp',
	3: 'navigation_interface3/icon_list_mob.bmp'
};

const _spritePreviewCache = {};

function normalizeGrfPath(path) {
	return String(path || '')
		.replace(/\\/g, '/')
		.replace(/^\/+/, '');
}

function uniqueList(list) {
	const seen = {};
	const out = [];
	for (let i = 0; i < list.length; i++) {
		const item = normalizeGrfPath(list[i]);
		if (!item || seen[item]) {
			continue;
		}
		seen[item] = true;
		out.push(item);
	}
	return out;
}

function getMonsterBasePreviewPath(result) {
	const id = Number(result && result.id);
	if (Number.isFinite(id) && id > 0) {
		try {
			const bodyPath = DB.getBodyPath(id, 0);
			if (bodyPath) {
				return bodyPath;
			}
		} catch (_e) {
			// Continue with Navi_Mob sprite fallback below.
		}
	}

	if (result && result.sprite) {
		const spriteName = String(result.sprite).toLowerCase();
		return 'data/sprite/monster/' + spriteName;
	}

	return '';
}

function getMonsterSpriteCandidatePaths(result) {
	const basePath = getMonsterBasePreviewPath(result);
	const paths = [];
	if (basePath) {
		paths.push(basePath);
	}

	if (result && result.sprite) {
		const spriteName = String(result.sprite).toLowerCase();
		paths.push('data/sprite/¸ó½ºÅÍ/' + spriteName);
		paths.push('data/sprite/monster/' + spriteName);
	}

	return uniqueList(paths);
}

function getNpcSpriteCandidatePaths(result) {
	const ids = [result && result.classId, result && result.npcClassId, result && result.jobId, result && result.id];
	const paths = [];

	for (let i = 0; i < ids.length; i++) {
		const id = Number(ids[i]);
		if (!Number.isFinite(id) || !id) {
			continue;
		}
		try {
			const bodyPath = DB.getBodyPath(id, 0);
			if (bodyPath) {
				paths.push(bodyPath);
			}
		} catch (_e) {
			// Try the next id.
		}
	}

	return uniqueList(paths);
}

function getActorSpriteCandidatePaths(result) {
	if (result && result.type === 'NPC') {
		return getNpcSpriteCandidatePaths(result);
	}
	return getMonsterSpriteCandidatePaths(result);
}

function getActorPreviewCacheKey(result) {
	if (!result) {
		return '';
	}
	if (result.type === 'NPC') {
		return 'NPC:' + (Number(result.classId || result.npcClassId || result.jobId || result.id) || result.name || '');
	}
	return 'MOB:' + (Number(result.id) || result.sprite || result.name || '');
}

/**
 * The sprite shown for an npc or a mob:
 * action 0 cycled over 1500 ms, frame 0's box fitted in the 116x116 square,
 * centred, scaled down only, on Anibackground.bmp centred on the sprite's origin
 */
const SPRITE_BOX = 116;
const SPRITE_INTERVAL = 1500;
const SPRITE_ORIGIN_X = 200;
const SPRITE_ORIGIN_Y = 260;
// SpriteRenderer's RenderCanvas2D lift (translate ... - 17.5)
const SPRITE_2D_LIFT = 17.5;

function stopAnimatedSpritePreview(holder) {
	if (!holder) {
		return;
	}
	const state = holder._navSpriteState;
	if (state) {
		state.stopped = true;
		if (state.timer) {
			clearInterval(state.timer);
		}
	}
	holder._navSpriteState = null;
}

function buildSpritePreviewRuntime(sprData, actData) {
	const entity = new Entity();
	entity.effectColor.set([1, 1, 1, 1]);
	return {
		sprite: sprData,
		action: actData,
		entity,
		position: new Uint16Array([0, 0]),
		offscreen: null,
		fits: {}
	};
}

function renderActorPreviewFrame(runtime, animation, offscreen, offCtx, originX, originY) {
	offCtx.setTransform(1, 0, 0, 1, 0, 0);
	offCtx.clearRect(0, 0, offscreen.width, offscreen.height);
	offCtx.imageSmoothingEnabled = false;
	// RenderCanvas2D draws 17.5px above the point it is given: give it the point below, so the
	// sprite's origin is (originX, originY), where the client centres Anibackground
	SpriteRenderer.bind2DContext(offCtx, originX, originY + SPRITE_2D_LIFT);
	for (let i = 0; i < animation.layers.length; i++) {
		runtime.entity.renderLayer(animation.layers[i], runtime.sprite, runtime.sprite, 1.0, runtime.position, false);
	}
}

/**
 * The ink box of what was drawn, against the origin
 */
function spriteInkBox(ctx, width, height, originX, originY) {
	const pixels = ctx.getImageData(0, 0, width, height).data;
	let minX = width;
	let minY = height;
	let maxX = -1;
	let maxY = -1;
	for (let y = 0; y < height; y++) {
		const row = y * width * 4;
		for (let x = 0; x < width; x++) {
			if (pixels[row + x * 4 + 3]) {
				minX = Math.min(minX, x);
				maxX = Math.max(maxX, x);
				minY = Math.min(minY, y);
				maxY = Math.max(maxY, y);
			}
		}
	}
	if (maxX < 0) {
		return null;
	}
	return { left: minX - originX, top: minY - originY, right: maxX + 1 - originX, bottom: maxY + 1 - originY };
}

function drawSpritePreview(canvas, runtime, elapsed, background, size = SPRITE_BOX) {
	const action = runtime.action.actions[0];
	if (!action || !action.animations || !action.animations.length) {
		return;
	}
	if (!runtime.offscreen) {
		runtime.offscreen = document.createElement('canvas');
		runtime.offscreen.width = SPRITE_ORIGIN_X * 2;
		runtime.offscreen.height = SPRITE_ORIGIN_Y + 140;
		runtime.offCtx = runtime.offscreen.getContext('2d', { willReadFrequently: true });
	}
	const offscreen = runtime.offscreen;
	const offCtx = runtime.offCtx;
	if (!runtime.fits[size]) {
		renderActorPreviewFrame(runtime, action.animations[0], offscreen, offCtx, SPRITE_ORIGIN_X, SPRITE_ORIGIN_Y);
		const box = spriteInkBox(offCtx, offscreen.width, offscreen.height, SPRITE_ORIGIN_X, SPRITE_ORIGIN_Y);
		if (!box) {
			return;
		}
		runtime.fits[size] = fitSpriteFrame(box, size, size);
	}

	const count = action.animations.length;
	const index = Math.min(count - 1, Math.max(0, Math.trunc((elapsed % SPRITE_INTERVAL) * (count / SPRITE_INTERVAL))));
	renderActorPreviewFrame(runtime, action.animations[index], offscreen, offCtx, SPRITE_ORIGIN_X, SPRITE_ORIGIN_Y);

	const fit = runtime.fits[size];
	const ctx = canvas.getContext('2d');
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.imageSmoothingEnabled = false;
	if (imageReady(background)) {
		ctx.drawImage(
			background,
			fit.x - Math.trunc(background.naturalWidth / 2),
			fit.y - Math.trunc(background.naturalHeight / 2)
		);
	}
	ctx.drawImage(
		offscreen,
		fit.x - SPRITE_ORIGIN_X * fit.scale,
		fit.y - SPRITE_ORIGIN_Y * fit.scale,
		offscreen.width * fit.scale,
		offscreen.height * fit.scale
	);
}

/**
 * Load an npc's or mob's sprite and animate it in `canvas` (held by `holder`)
 */
function loadSpritePreview(holder, canvas, result, background, size = SPRITE_BOX) {
	stopAnimatedSpritePreview(holder);
	canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
	const cacheKey = getActorPreviewCacheKey(result);
	if (!cacheKey) {
		return;
	}
	const state = { stopped: false, timer: null };
	holder._navSpriteState = state;

	const start = runtime => {
		if (state.stopped) {
			return;
		}
		const startedAt = Date.now();
		const draw = () => drawSpritePreview(canvas, runtime, Date.now() - startedAt, background, size);
		draw();
		state.timer = setInterval(draw, 50);
	};

	if (_spritePreviewCache[cacheKey]) {
		start(_spritePreviewCache[cacheKey]);
		return;
	}

	const candidates = getActorSpriteCandidatePaths(result);
	let index = 0;
	const tryNext = () => {
		if (state.stopped || index >= candidates.length) {
			return;
		}
		const basePath = candidates[index++].replace(/\.(spr|act)$/i, '');
		Client.loadFile(
			basePath + '.spr',
			sprData => {
				if (!sprData || !sprData.frames) {
					tryNext();
					return;
				}
				Client.loadFile(
					basePath + '.act',
					actData => {
						if (!actData || !actData.actions) {
							tryNext();
							return;
						}
						const runtime = buildSpritePreviewRuntime(sprData, actData);
						_spritePreviewCache[cacheKey] = runtime;
						start(runtime);
					},
					tryNext
				);
			},
			tryNext,
			{ to_rgba: true }
		);
	};
	tryNext();
}

function setSelectedRoadIcon(index) {
	index = Math.max(1, Math.min(8, Number(index) || 1));
	_selectedRoadIconIndex = index;

	if (NavigationFootstep && typeof NavigationFootstep.setRoadIcon === 'function') {
		NavigationFootstep.setRoadIcon(index);
	}

	const root = Navigation.getRoot && Navigation.getRoot();
	updateSelectedRoadIconButton(root);

	// Rebuild floor markers so the currently active route switches to the new
	// selected official navi_grid texture right away.
	if (_path && _path.length > 1) {
		clearWorldFootsteps();
		resetFootstepProgress();
	}
}

/**
 * @var {Image} minimap image
 */
const _map = createAsyncImage();

/**
 * @var {CanvasRenderingContext2D} canvas context
 */
let _ctx = null;

/**
 * @var {Array} path points
 */
let _path = [];

/**
 * @var {number} Last time the path was recalculated
 */
let _lastPathUpdate = 0;

/**
 * @var {number} Minimum time between path recalculations (in ms)
 */
const _pathUpdateThrottle = 500;

/**
 * @var {boolean} Lock for path update
 */
let _pathUpdateLock = false;

/**
 * @var {Worker} pathfinding worker
 */
let _pathFindingWorker = null;

/**
 * @var {Object} map data
 */
let _mapData = null;

/**
 * @var {Object} target data
 */
let _targetData = null;

/**
 * @var {Object} final target data
 */
let _finalTargetData = null;

/**
 * @var {?boolean} a new guide on the player's map waits for its walk before it
 * says how it went (the route request finds the walk first): whether it is to an npc
 */
let _pendingSameMapResult = null;

/**
 * @var {?{x: number, y: number}} the destination a replay shows, without a guide
 */
let _replayTarget = null;

/**
 * @var {number} selected official road/footprint icon style (1-8)
 */
let _selectedRoadIconIndex = 1;

/**
 * Document click handler reference for cleanup
 */
let _documentClickHandler = null;

/**
 * @var {boolean} true when the Navigation window is reduced to the small status panel.
 * Minimized is not the same as closed: route effects remain active while minimized.
 */
let _isMinimized = false;

/**
 * @var {string} map currently being loaded into the navigation canvas
 */
let _loadingMapName = null;

/**
 * @var {string} owner id used to remove all navigation floor footsteps at once
 */
const _navigationFootstepOwnerAID = 'navigation-footsteps';

/**
 * @var {number} local-only effect id for navigation floor footsteps
 */
const _navigationFootstepEffectID = 990001;

/**
 * @var {string} last generated floor-footstep signature
 */
let _navigationFootstepKey = '';

/**
 * @var {string} map currently represented by floor footsteps
 */
let _navigationFootstepMap = '';

/**
 * @var {Array} generated floor-footstep marker metadata for the active route
 */
let _navigationFootstepMarkers = [];

/**
 * @var {string} last route signature sent to the world map overlay
 */
let _lastPublishedNavigationRouteKey = '';

/**
 * @var {string} current same-map navigation segment that has already been calculated
 */
let _currentSegmentRequestKey = '';

/**
 * @var {string} same-map navigation segment currently waiting for pathfinding result
 */
let _pendingSegmentRequestKey = '';

/**
 * @var {number} last time a route recalculation was requested because the
 * player walked backward/off-route on the same map.
 */
let _navigationBacktrackRecalculateTick = 0;

/**
 * @var {number} throttle for same-map backtrack/off-route recalculation.
 */
const _navigationBacktrackRecalculateThrottle = 1000;

/**
 * Local utility functions
 */

/**
 * @var {number} NAVIGATION_DISPLAY_*: the route, or the search
 */
let _displayMode = DISPLAY.SEARCH;

/**
 * @var {number} the combo's search type (SEARCH.*)
 */
let _searchType = SEARCH.ALL;

/**
 * @var {string} the last text searched
 */
let _searchText = '';

/**
 * @var {Array} the Navi_* tables by map (buildNaviInfos), and what they were built from
 */
let _naviInfos = null;
let _naviInfosKey = '';

/**
 * @var {Array} what the search found (the client's search states), its groups
 * (nodePaths) and the chosen group and entry
 */
let _states = [];
let _paths = [];
let _selectedPath = -1;
let _selectedPathNode = -1;

/**
 * @var {Object} the entry shown on the right (currentTarget)
 */
let _currentState = null;

/**
 * @var {CanvasRenderingContext2D} the route and icons over the route view's texts
 */
let _routeCtx = null;

/**
 * @var {Object} the MSI_NAVIGATION_GOEXIT question while it is open
 */
let _closePrompt = null;

/**
 * The route result shown in the chat: MSI_NAVIGATION_PRINT_S in the chat, 0x62B0FF
 */
function printRouteResult(messageId) {
	const text = getWindowMessage(2315, '%s').replace('%s', getWindowMessage(messageId));
	ChatBox.addText(text, ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG, '#FFB062');
}

/**
 * Whether a cell of the loaded map can be walked on
 */
function isLoadedCellWalkable(mapName, x, y) {
	if (!_mapData || _mapData.map !== mapName || !_mapData.cellTypes) {
		return true;
	}
	if (x < 0 || y < 0 || x >= _mapData.width || y >= _mapData.height) {
		return false;
	}
	return !!(_mapData.cellTypes[x + y * _mapData.width] & _mapData.walkableType);
}

/**
 * @var {boolean} the "service" check (allowGates): routes may take service links
 */
let _allowServices = false;

/**
 * @var {Object} interface images drawn on the canvases, by path
 */
const _interfaceImages = {};

/**
 * @var {Object} the map image shown in the search view, and for which map
 */
let _previewMapImage = null;
let _previewMapName = '';

/**
 * Normalize a map name (remove .gat extension)
 */
function normalizeMapName(mapName) {
	mapName = String(mapName || '')
		.replace(/\.gat$/, '')
		.toLowerCase();
	mapName = mapName.replace(/^(.+)_[a-d]$/, '$1');
	return mapName;
}

/**
 * Get the current map name
 */
function getCurrentMap() {
	if (MapRenderer && MapRenderer.currentMap) {
		return normalizeMapName(MapRenderer.currentMap);
	}
}

/**
 * Get the current player position
 */
function getPlayerPosition() {
	if (!Session.Entity || !Session.Entity.position) {
		return { x: 0, y: 0 };
	}
	const currentX = Math.ceil(Session.Entity.position[0]);
	const currentY = Math.ceil(Session.Entity.position[1]);

	return { x: currentX, y: currentY };
}

/**
 * The cell the player stands in, for what the floor route draws
 */
function getPlayerCell() {
	if (!Session.Entity || !Session.Entity.position) {
		return null;
	}
	return { x: Math.round(Session.Entity.position[0]), y: Math.round(Session.Entity.position[1]) };
}

NavigationFootstep.playerCell = getPlayerCell;

/**
 * Remove all navigation route footsteps from the 3D floor.
 */
function clearWorldFootsteps() {
	if (_navigationFootstepMarkers.length > 0) {
		EffectManager.remove(null, _navigationFootstepOwnerAID);
	}
	_navigationFootstepKey = '';
	_navigationFootstepMap = '';
	_navigationFootstepMarkers = [];
}

/**
 * Build a stable signature for the current floor route.
 */
function getFootstepPathKey(mapName, path) {
	if (!mapName || !path || !path.length) {
		return '';
	}

	const first = path[0];
	const last = path[path.length - 1];
	const middle = path[Math.floor(path.length / 2)] || first;

	return [mapName, path.length, first.x, first.y, middle.x, middle.y, last.x, last.y].join(':');
}

/**
 * Build a stable key for the current navigation segment. It intentionally does
 * not include the player's X/Y position, otherwise the route would recalculate
 * every time the player walks one cell. The segment is recalculated only when
 * the current map, final target, or Services mode changes.
 */
function getSegmentRequestKey(currentMap, finalTargetData) {
	if (!currentMap || !finalTargetData) {
		return '';
	}

	return [
		normalizeMapName(currentMap),
		normalizeMapName(finalTargetData.map),
		Math.floor(Number(finalTargetData.x) || 0),
		Math.floor(Number(finalTargetData.y) || 0),
		getAllowedWarpTypes().join('-')
	].join(':');
}

/**
 * Reset only the current calculated segment markers, not the final target.
 */
function resetFootstepProgress() {
	_navigationFootstepKey = '';
}

function resetSegmentTracking() {
	_currentSegmentRequestKey = '';
	_pendingSegmentRequestKey = '';
	resetFootstepProgress();
}

function getNavigationTick() {
	return Renderer && Number.isFinite(Renderer.tick) ? Renderer.tick : Date.now();
}

function requestNavigationRecalculateFromPlayer(reason) {
	if (!_finalTargetData || _pathUpdateLock) {
		return false;
	}

	const currentMap = getCurrentMap();
	const currentPos = getPlayerPosition();
	if (!currentMap || !currentPos) {
		return false;
	}

	const now = getNavigationTick();
	if (
		_navigationBacktrackRecalculateTick &&
		now - _navigationBacktrackRecalculateTick < _navigationBacktrackRecalculateThrottle
	) {
		return false;
	}

	_navigationBacktrackRecalculateTick = now;
	_currentSegmentRequestKey = '';
	_pendingSegmentRequestKey = '';
	resetFootstepProgress();

	Navigation.navigateTo({
		startMap: currentMap,
		startX: currentPos.x,
		startY: currentPos.y,
		endMap: _finalTargetData.airshipMap || _finalTargetData.map,
		endX: _finalTargetData.x,
		endY: _finalTargetData.y,
		displayName: _finalTargetData.displayName,
		isNpc: _finalTargetData.isNpc,
		mapOnly: _finalTargetData.mapOnly,
		force: true,
		resumeSegment: true,
		silentRecalculate: true,
		recalculateReason: reason || 'backtrack'
	});

	return true;
}

/**
 * An interface bitmap as an Image, loaded once
 */
function getInterfaceImage(path) {
	if (_interfaceImages[path]) {
		return _interfaceImages[path];
	}
	const image = createAsyncImage();
	_interfaceImages[path] = image;
	Client.loadFile(DB.INTERFACE_PATH + path, dataURI => {
		if (typeof dataURI === 'string') {
			image.src = dataURI;
		}
	});
	return image;
}

function imageReady(image) {
	return !!(image && image.complete && image.naturalWidth);
}

/**
 * The Navi_* tables by map, built again when they change
 */
function getNaviInfos() {
	const tables = DB.getNaviTables();
	const names = tables.names;
	const key = [
		tables.revision,
		tables.maps.length,
		tables.npcs.length,
		tables.mobs.length,
		Object.keys(names.npc).length,
		Object.keys(names.map).length,
		Object.keys(names.mob).length
	].join(':');
	if (!_naviInfos || key !== _naviInfosKey) {
		// The translation file's English names, as its navi_f.lub gives them to the client
		const translate = (rows, table) =>
			rows.map(row => {
				const translated = row && table[row[4]];
				if (!translated) {
					return row;
				}
				const copy = Array.from(row);
				copy[4] = translated;
				return copy;
			});
		_naviInfos = buildNaviInfos(
			tables.maps,
			translate(tables.npcs, names.npc),
			translate(tables.mobs, names.mob),
			(name, title) => {
				if (title && names.map[title]) {
					return names.map[title];
				}
				const displayName = DB.getNaviMapDisplayName(name);
				return displayName && displayName !== name ? displayName : String(title || name);
			}
		);
		_naviInfosKey = key;
	}
	return _naviInfos;
}

/**
 * A map's Navi_Map entry
 */
function getNaviInfo(mapName) {
	mapName = normalizeMapName(mapName);
	return getNaviInfos().find(info => info.name === mapName) || null;
}

/**
 * The size the route is fitted with: Navi_Map's, else the map's own
 */
function getNaviMapSize(mapName) {
	const info = getNaviInfo(mapName);
	if (info && info.width > 0 && info.height > 0) {
		return { width: info.width, height: info.height };
	}
	if (_mapData && _mapData.map === normalizeMapName(mapName) && _mapData.width) {
		return { width: _mapData.width, height: _mapData.height };
	}
	return null;
}

function getMapTitle(mapName) {
	const info = getNaviInfo(mapName);
	return info ? info.title : DB.getNaviMapDisplayName(mapName) || mapName;
}

function getWindowMessage(id, fallback) {
	return DB.getMessage(id, fallback || '');
}

/**
 * The route's texts for the window (the destination title and the others)
 */
function getRouteTexts() {
	if (!_finalTargetData || !_finalTargetData.map) {
		if (_replayTarget) {
			const target = { map: getCurrentMap(), x: _replayTarget.x, y: _replayTarget.y };
			return routeTexts({ target, title: getMapTitle, getMessage: id => getWindowMessage(id) });
		}
		return routeTexts({});
	}
	const currentMap = getCurrentMap();
	const finalMap = normalizeMapName(_finalTargetData.map);
	let node = null;
	if (_targetData && finalMap !== currentMap) {
		node = { map: currentMap, x: Math.floor(_targetData.x), y: Math.floor(_targetData.y) };
	}
	const target = {
		map: finalMap,
		x: _finalTargetData.mapOnly ? 0 : Math.floor(Number(_finalTargetData.x) || 0),
		y: Math.floor(Number(_finalTargetData.y) || 0)
	};
	return routeTexts({ node, target, title: getMapTitle, getMessage: id => getWindowMessage(id) });
}

/**
 * Put the route's texts in the route view and the minimized window
 */
function refreshRouteTexts() {
	const root = Navigation.getRoot && Navigation.getRoot();
	if (!root) {
		return;
	}
	const texts = getRouteTexts();
	root.querySelector('.destination-title').textContent = texts.destinationTitle;
	root.querySelector('.destination-text').textContent = texts.destinationText;
	root.querySelector('.route-text').textContent = texts.routeText;

	const mini = root.querySelector('.mini');
	mini.classList.toggle('has-route', !!texts.destinationText);
	root.querySelector('.mini-current').textContent = texts.destinationText ? texts.selectedNodeText : '';
	root.querySelector('.mini-target').textContent = texts.destinationText ? texts.subDestinationText : '';
}

/**
 * Routes take the walking links, and the service ones while "service" is checked
 */
const WALK_NAV_LINK_TYPES = [200];
const SERVICE_NAV_LINK_TYPES = [201, 202, 203, 204, 205];

function getAllowedWarpTypes() {
	if (_allowServices) {
		return WALK_NAV_LINK_TYPES.concat(SERVICE_NAV_LINK_TYPES);
	}
	return WALK_NAV_LINK_TYPES.slice();
}

function updateSelectedRoadIconButton(root) {
	if (!root) {
		return;
	}
	const button = root.querySelector('.roadicon-button');
	if (!button) {
		return;
	}
	const index = Math.max(1, Math.min(8, Number(_selectedRoadIconIndex) || 1));
	button.setAttribute('bg', 'navigation_interface3/btn_roadiocn_select' + index + '_normal.bmp');
	button.setAttribute('hover', 'navigation_interface3/btn_roadiocn_select' + index + '_over.bmp');
	button.setAttribute('down', 'navigation_interface3/btn_roadiocn_select' + index + '_press.bmp');
}

/**
 * The client's check box: checkbox_1 when checked, checkbox_0 when not
 */
function setCheck(element, checked) {
	element.classList.toggle('checked', !!checked);
	const box = element.querySelector('.box');
	const path = checked ? 'checkbox_1.bmp' : 'checkbox_0.bmp';
	if (box.getAttribute('data-src') !== path) {
		box.setAttribute('data-src', path);
		box.innerHTML = '<ui-image src="' + path + '"></ui-image>';
	}
}

/**
 * The search result in the shape the world map and the route overlay read
 */
function legacyResultOf(state) {
	if (!state || !state.object) {
		return null;
	}
	if (state.type === TARGET.NPC) {
		const npc = state.object;
		return {
			type: 'NPC',
			id: npc.index,
			classId: npc.index,
			name: npc.name,
			mapName: npc.info.name,
			x: npc.x,
			y: npc.y,
			spawns: [{ mapName: npc.info.name, x: npc.x, y: npc.y }]
		};
	}
	if (state.type === TARGET.MOB) {
		const mob = state.object;
		const count = mobCount(mob);
		return {
			type: 'MOB',
			id: mobJob(mob),
			sprite: mob.title,
			name: mob.name,
			mapName: mob.info.name,
			spawns: [{ mapName: mob.info.name, amount: count, rateLabel: getSpawnRateLabel(count) }]
		};
	}
	return { type: 'MAP', id: state.object.name, name: state.object.title, mapName: state.object.name };
}

/**
 * The map picture for a map: the map's bmp, Interior.bmp
 * for an indoor map, NoImage.bmp when there is none
 */
function getMapPreviewPath(mapName) {
	const info = getNaviInfo(mapName);
	if (info && info.type !== 5001 && info.type !== 5005) {
		return DB.INTERFACE_PATH + 'navigation_interface/interior.bmp';
	}
	return getNavigationMapPreviewPath(mapName);
}

function loadPreviewMap(mapName) {
	if (_previewMapName === mapName && _previewMapImage) {
		return;
	}
	_previewMapName = mapName;
	const image = createAsyncImage();
	_previewMapImage = image;
	const noImage = () => {
		Client.loadFile(DB.INTERFACE_PATH + 'navigation_interface/noimage.bmp', dataURI => {
			if (typeof dataURI === 'string') {
				image.src = dataURI;
			}
		});
	};
	Client.loadFile(
		getMapPreviewPath(mapName),
		dataURI => {
			if (typeof dataURI === 'string') {
				image.src = dataURI;
			} else {
				noImage();
			}
		},
		noImage
	);
}

/**
 * Black, then the picture scaled to `size` by its width
 */
function drawMapTexture(ctx, image, x, y, size) {
	ctx.fillStyle = 'black';
	ctx.fillRect(x, y, size, size);
	if (imageReady(image)) {
		const scale = size / image.naturalWidth;
		ctx.drawImage(image, x, y, image.naturalWidth * scale, image.naturalHeight * scale);
	}
}

/**
 * The search view's lists, picture and lines
 */
function renderSearchView() {
	const root = Navigation.getRoot && Navigation.getRoot();
	if (!root) {
		return;
	}

	const summary = root.querySelector('.summary');
	summary.textContent = _searchText
		? formatNumber(getWindowMessage(MSI.SEARCH_02, 'Search result[%d]'), _paths.length)
		: getWindowMessage(MSI.SEARCH_01, 'Search result');

	fillNaviList(root.querySelector('.road-list'), routeGroupRows(_paths, _states), _selectedPath, index => {
		selectRoute(index);
	});
	const path = _selectedPath >= 0 ? _paths[_selectedPath] : null;
	fillNaviList(
		root.querySelector('.search-list'),
		pathRows(path, _states, id => getWindowMessage(id)),
		_selectedPathNode,
		index => {
			selectRouteNode(index);
		}
	);
	renderTargetPreview(root);
	// Move follows the entry shown: chosen, cleared or changed
	Navigation.updateAirshipButton();
}

/**
 * The client's search list rows: the icon, then the text
 */
function fillNaviList(list, rows, selected, onSelect) {
	// other rows: clear the list, back to the top
	const key = rows.map(row => row.icon + ':' + row.text).join('\n');
	const changed = list._naviRowsKey !== key;
	list._naviRowsKey = key;
	list.textContent = '';
	rows.forEach((row, index) => {
		const element = document.createElement('div');
		element.className = 'row' + (index === selected ? ' selected' : '');
		if (NAVI_ICON_FILES[row.icon]) {
			const icon = document.createElement('span');
			icon.className = 'icon';
			icon.innerHTML = '<ui-image src="' + NAVI_ICON_FILES[row.icon] + '"></ui-image>';
			element.appendChild(icon);
		}
		element.appendChild(document.createTextNode(row.text));
		element.addEventListener('mousedown', event => event.stopPropagation());
		element.addEventListener('click', () => onSelect(index));
		list.appendChild(element);
	});
	if (!list._naviScroll) {
		list._naviScroll = attachNaviScrollBar(list);
	}
	if (changed) {
		list._naviScroll.scrollTo(0);
	} else {
		list._naviScroll.refresh();
	}
}

/**
 * The chosen entry: its sprite (npc, mob), its map and its lines (Paint)
 */
function renderTargetPreview(root) {
	const preview = root.querySelector('.preview');
	const lines = root.querySelector('.preview-lines');
	const mapCanvas = root.querySelector('.preview-map');
	const state = _currentState;

	lines.textContent = '';
	preview.classList.toggle('has-map', !!state);
	const isObject = !!state && (state.type === TARGET.NPC || state.type === TARGET.MOB);
	preview.classList.toggle('object', isObject);

	if (!state) {
		stopAnimatedSpritePreview(preview);
		return;
	}

	for (const line of targetLines(state, id => getWindowMessage(id))) {
		const element = document.createElement('div');
		element.className = 'preview-line' + (line.boss ? ' boss' : '');
		element.style.position = 'absolute';
		element.style.left = line.x - 139 + 'px';
		element.style.top = line.y - 44 + 'px';
		element.textContent = line.text;
		lines.appendChild(element);
	}

	const box = previewMapBox(state);
	mapCanvas.style.left = box.x - 139 + 'px';
	mapCanvas.style.top = box.y - 44 + 'px';
	mapCanvas.style.width = box.size + 'px';
	mapCanvas.style.height = box.size + 'px';
	mapCanvas.width = box.size;
	mapCanvas.height = box.size;
	const mapName =
		state.type === TARGET.MAP || state.type === TARGET.CELL ? state.object.name : state.object.info.name;
	loadPreviewMap(mapName);
	const drawPreviewMap = () => {
		if (_currentState !== state) {
			return;
		}
		drawMapTexture(mapCanvas.getContext('2d'), _previewMapImage, 0, 0, box.size);
	};
	drawPreviewMap();
	if (!imageReady(_previewMapImage)) {
		_previewMapImage.addEventListener('load', drawPreviewMap, { once: true });
	}

	if (isObject) {
		const canvas = root.querySelector('.preview-sprite');
		loadSpritePreview(preview, canvas, legacyResultOf(state), getInterfaceImage('Anibackground.bmp'));
	} else {
		stopAnimatedSpritePreview(preview);
	}
}

/**
 * ID_SELECT_ITEM: a group is chosen, its first entry shown
 */
function selectRoute(index) {
	_selectedPath = index;
	_selectedPathNode = 0;
	selectNodeState();
	renderSearchView();
}

/**
 * NAVI_SEARCH_LIST: an entry of the group is chosen
 */
function selectRouteNode(index) {
	_selectedPathNode = index;
	if (!selectNodeState()) {
		_selectedPathNode = 0;
		selectNodeState();
	}
	renderSearchView();
}

/**
 * The chosen entry becomes the one shown
 */
function selectNodeState() {
	const path = _paths[_selectedPath];
	if (path && _selectedPathNode >= 0 && _selectedPathNode < path.length) {
		_currentState = _states[path[_selectedPathNode]];
		// The world map marks every entry of the group, not only the one shown
		publishWorldMapSearchResult(
			legacyResultOf(_currentState),
			path.map(index => legacyResultOf(_states[index])).filter(Boolean)
		);
		return true;
	}
	_currentState = null;
	return false;
}

/**
 * Where an entry leads: an npc's cell, else its map
 */
function stateDestination(state) {
	if (!state || !state.object) {
		return null;
	}
	if (state.type === TARGET.NPC) {
		const npc = state.object;
		return { map: npc.info.name, x: npc.x, y: npc.y, isNpc: true, name: npc.name };
	}
	if (state.type === TARGET.CELL) {
		return { map: state.object.name, x: state.cellX, y: state.cellY, name: state.object.name };
	}
	const map = state.type === TARGET.MAP ? state.object.name : state.object.info.name;
	const point = DB.getNaviMapPoint(map) || { x: -1, y: -1 };
	return { map, x: point.x, y: point.y, mapOnly: true, name: state.type === TARGET.MOB ? state.object.name : map };
}

/**
 * The minimized window, or the route view or the search view
 */
function applyLayout() {
	const root = Navigation.getRoot && Navigation.getRoot();
	if (!root) {
		return;
	}
	const inner = root.querySelector('.Navigation');
	inner.classList.toggle('mini-mode', !!_isMinimized);
	inner.classList.toggle('route-mode', !_isMinimized && _displayMode === DISPLAY.ROUTE);
	inner.classList.toggle('search-mode', !_isMinimized && _displayMode === DISPLAY.SEARCH);

	const width = _isMinimized ? NAV_MINIMIZED_WIDTH : NAV_WINDOW_WIDTH;
	const height = _isMinimized ? NAV_MINIMIZED_HEIGHT : NAV_WINDOW_HEIGHT;
	if (Navigation._host) {
		Navigation._host.style.width = width + 'px';
		Navigation._host.style.height = height + 'px';
	}

	refreshRouteTexts();
	if (_displayMode === DISPLAY.SEARCH) {
		renderSearchView();
	}
	Navigation.updateAirshipButton();
}

/**
 * Keep the window on the screen
 */
function clampWindowPosition() {
	const host = Navigation._host;
	if (!host) {
		return;
	}
	const margin = _isMinimized ? NAV_CLAMP_MINIMIZED_WIDTH : NAV_WINDOW_WIDTH;
	const x = Math.max(0, Math.min(Renderer.width - margin, parseInt(host.style.left, 10) || 0));
	const y = Math.max(0, Math.min(Renderer.height - NAV_WINDOW_HEIGHT, parseInt(host.style.top, 10) || 0));
	host.style.left = x + 'px';
	host.style.top = y + 'px';
}

/**
 * The combo box with the four search types
 */
function initSearchType(root) {
	const combo = root.querySelector('.search-type');
	const label = combo.querySelector('.combo-label');
	const list = combo.querySelector('.combo-list');
	const options = [MSI.ALL, MSI.MAP, MSI.NPC, MSI.MOB].map(id => getWindowMessage(id));

	list.textContent = '';
	options.forEach((text, index) => {
		const row = document.createElement('div');
		row.className = 'combo-row';
		row.style.top = 1 + index * 16 + 'px';
		row.textContent = text;
		row.addEventListener('mouseenter', () => setComboHover(index));
		row.addEventListener('mousedown', event => event.stopPropagation());
		row.addEventListener('click', event => {
			event.stopPropagation();
			combo.classList.remove('open');
			selectSearchType(index);
		});
		list.appendChild(row);
	});
	const setComboHover = index => {
		list.querySelectorAll('.combo-row').forEach((row, i) => row.classList.toggle('hover', i === index));
	};

	label.textContent = options[_searchType] || '';
	const toggle = event => {
		event.stopPropagation();
		const open = !combo.classList.contains('open');
		combo.classList.toggle('open', open);
		if (open) {
			setComboHover(_searchType);
		}
	};
	combo.querySelector('.combo-button').addEventListener('click', toggle);
	combo.addEventListener('mousedown', event => event.stopPropagation());

	function selectSearchType(index) {
		_searchType = index;
		label.textContent = options[index] || '';
		// UM_COMBOBOX_SELECTED: the groups are made again for the type
		_paths = selectNodePath(buildNodePaths(_states, _searchType), _states, _searchText);
		_selectedPath = -1;
		_selectedPathNode = -1;
		// Nothing is chosen any more, so Find, Share and Move have no entry
		// left to use (the client keeps its last one, which may no longer be listed)
		_currentState = null;
		publishWorldMapSearchResult(null);
		renderSearchView();
	}
}

function getSpawnRateLabel(amount) {
	amount = Number(amount) || 0;

	if (amount >= 60) {
		return 'Very High';
	}
	if (amount >= 25) {
		return 'High';
	}
	if (amount >= 10) {
		return 'Average';
	}
	if (amount >= 3) {
		return 'Low';
	}
	return 'Very Low';
}

function getNavigationMapPreviewPath(mapName) {
	const mapBaseName = normalizeMapName(mapName).replace(/\..*/, '');
	let bmpPath = DB.INTERFACE_PATH.replace('data/texture/', '') + 'map/' + mapBaseName + '.bmp';
	bmpPath = bmpPath.replace(/\//g, '\\');
	bmpPath = DB.mapalias[bmpPath] || bmpPath;
	return 'data/texture/' + bmpPath;
}

/**
 * Shows a search result's markers. A guide that is running keeps its route
 * (the route list reads it): the markers go over it instead of replacing it.
 */
function publishSearchDetail(detail) {
	const current = getNavigationRoute();
	if (current && current.active && !current.searchOnly) {
		detail = Object.assign({}, current, {
			targetType: detail.targetType,
			targetName: detail.targetName,
			targetSpawns: detail.targetSpawns,
			targetEntries: detail.targetEntries
		});
	}
	setNavigationRoute(detail);
	document.dispatchEvent(new CustomEvent('roBrowserNavigationRouteChanged', { detail }));
}

function clearWorldMapMonsterSearchMarkers() {
	if (typeof window === 'undefined') {
		return;
	}

	const current = getNavigationRoute();
	if (!current || !current.active) {
		return;
	}

	let detail;
	if (current.searchOnly) {
		detail = { active: false };
	} else if (
		(Array.isArray(current.targetSpawns) && current.targetSpawns.length) ||
		(Array.isArray(current.targetEntries) && current.targetEntries.length)
	) {
		detail = Object.assign({}, current, {
			targetType: '',
			targetName: '',
			targetSpawns: [],
			targetEntries: []
		});
	} else {
		return;
	}

	_lastPublishedNavigationRouteKey = '';
	setNavigationRoute(detail);
	document.dispatchEvent(
		new CustomEvent('roBrowserNavigationRouteChanged', {
			detail: detail
		})
	);
}

function publishWorldMapSearchResult(result, allResults) {
	if (!result) {
		clearWorldMapMonsterSearchMarkers();
		return;
	}

	if (result.type === 'MOB' && Array.isArray(result.spawns) && result.spawns.length) {
		const group = (Array.isArray(allResults) ? allResults : []).filter(
			candidate => candidate && candidate.type === 'MOB' && candidate.id === result.id
		);
		const spawns = group.length ? group.flatMap(candidate => candidate.spawns || []) : result.spawns;
		const targetSpawns = spawns.map(spawn => ({
			mapName: normalizeMapName(spawn.mapName || result.mapName || ''),
			amount: Number(spawn.amount) || 0,
			rateLabel: spawn.rateLabel || getSpawnRateLabel(spawn.amount)
		}));

		const key = [
			'search-mob',
			result.id || result.name || '',
			targetSpawns.map(spawn => [spawn.mapName, spawn.amount, spawn.rateLabel].join(',')).join('>')
		].join(':');
		if (key === _lastPublishedNavigationRouteKey) {
			return;
		}
		_lastPublishedNavigationRouteKey = key;

		const detail = {
			active: true,
			searchOnly: true,
			startMap: '',
			endMap: '',
			displayName: result.name || '',
			targetType: 'MOB',
			targetName: result.name || '',
			targetSpawns: targetSpawns,
			targetEntries: [],
			routeMaps: [],
			points: []
		};

		publishSearchDetail(detail);
		return;
	}

	if (result.type === 'NPC') {
		const groupNpcs = (Array.isArray(allResults) ? allResults : []).filter(
			candidate => candidate && candidate.type === 'NPC'
		);
		const npcEntries = groupNpcs.length
			? groupNpcs
			: Array.isArray(result.spawns) && result.spawns.length
				? result.spawns
				: [result];
		const seen = {};
		const targetEntries = [];

		for (let i = 0; i < npcEntries.length; i++) {
			const candidate = npcEntries[i];
			const mapName = normalizeMapName(
				(candidate && candidate.mapName) ||
					(candidate && candidate._selectedSpawn && candidate._selectedSpawn.mapName) ||
					''
			);
			if (!mapName || seen[mapName]) {
				continue;
			}
			seen[mapName] = true;

			targetEntries.push({
				mapName: mapName,
				x: Math.floor(
					Number(
						(candidate && candidate.x) ||
							(candidate && candidate._selectedSpawn && candidate._selectedSpawn.x) ||
							0
					)
				),
				y: Math.floor(
					Number(
						(candidate && candidate.y) ||
							(candidate && candidate._selectedSpawn && candidate._selectedSpawn.y) ||
							0
					)
				)
			});
		}

		if (!targetEntries.length) {
			clearWorldMapMonsterSearchMarkers();
			return;
		}

		const key = [
			'search-npc',
			result.id || result.name || '',
			targetEntries.map(entry => [entry.mapName, entry.x, entry.y].join(',')).join('>')
		].join(':');
		if (key === _lastPublishedNavigationRouteKey) {
			return;
		}
		_lastPublishedNavigationRouteKey = key;

		const detail = {
			active: true,
			searchOnly: true,
			startMap: '',
			endMap: '',
			displayName: result.name || '',
			targetType: 'NPC',
			targetName: result.name || '',
			targetSpawns: [],
			targetEntries: targetEntries,
			routeMaps: [],
			points: []
		};

		publishSearchDetail(detail);
		return;
	}

	clearWorldMapMonsterSearchMarkers();
}

function publishNavigationRoute(active, routePath, startMap, endMap, displayName) {
	let points = [];
	const routeMaps = [];

	function addMap(mapName) {
		mapName = normalizeMapName(mapName);
		if (mapName && routeMaps.indexOf(mapName) === -1) {
			routeMaps.push(mapName);
		}
	}

	if (active) {
		addMap(startMap);
		points = (routePath || [])
			.filter(point => point && point.map)
			.map(point => {
				const mapName = normalizeMapName(point.map);
				addMap(mapName);
				return {
					map: mapName,
					x: Math.floor(Number(point.x) || 0),
					y: Math.floor(Number(point.y) || 0),
					warpId: point.warpId || null,
					type: point.type || null,
					service: !!point.service,
					name: point.name || ''
				};
			});
		addMap(endMap);
	}

	const pointsKey = points
		.map(point =>
			[point.map, point.x, point.y, point.warpId || '', point.type || '', point.service ? 'svc' : 'walk'].join(
				','
			)
		)
		.join('>');
	// a map (or a mob's map) has no destination cell (the destination is set to -1, -1)
	const mapOnly = !!(active && _finalTargetData && _finalTargetData.mapOnly);
	const key = active
		? [
				'active',
				normalizeMapName(startMap),
				normalizeMapName(endMap),
				routeMaps.join('>'),
				pointsKey,
				mapOnly ? 'map' : 'cell'
			].join(':')
		: 'inactive';

	if (key === _lastPublishedNavigationRouteKey) {
		return;
	}

	_lastPublishedNavigationRouteKey = key;

	const targetResult = Navigation.targetResult || null;
	const targetSpawns =
		targetResult && targetResult.type === 'MOB' && Array.isArray(targetResult.spawns)
			? targetResult.spawns.map(spawn => ({
					mapName: normalizeMapName(spawn.mapName || ''),
					amount: Number(spawn.amount) || 0,
					rateLabel: spawn.rateLabel || getSpawnRateLabel(spawn.amount)
				}))
			: [];
	const targetEntries =
		targetResult && targetResult.type === 'NPC'
			? [
					{
						mapName: normalizeMapName(
							(targetResult._selectedSpawn && targetResult._selectedSpawn.mapName) ||
								targetResult.mapName ||
								endMap ||
								''
						),
						x: Math.floor(
							Number(
								(targetResult._selectedSpawn && targetResult._selectedSpawn.x) || targetResult.x || 0
							)
						),
						y: Math.floor(
							Number(
								(targetResult._selectedSpawn && targetResult._selectedSpawn.y) || targetResult.y || 0
							)
						)
					}
				]
			: [];
	const detail = {
		active: !!active,
		startMap: normalizeMapName(startMap),
		endMap: normalizeMapName(endMap),
		displayName: displayName || '',
		targetType: targetResult && targetResult.type ? String(targetResult.type).toUpperCase() : '',
		targetName: targetResult && targetResult.name ? String(targetResult.name) : '',
		targetSpawns: targetSpawns,
		targetEntries: targetEntries,
		routeMaps: routeMaps,
		points: points,
		mapOnly: mapOnly
	};

	setNavigationRoute(detail);

	document.dispatchEvent(
		new CustomEvent('roBrowserNavigationRouteChanged', {
			detail: detail
		})
	);
}

/**
 * Render yellow official-style route arrows on the actual game floor for the active route.
 */
function getFootstepEffectID(markerIndex) {
	return _navigationFootstepEffectID + markerIndex;
}

function addWorldFootstep(marker) {
	if (!marker || !marker.removed) {
		return;
	}

	const effect = new NavigationFootstep(marker.position, marker);
	EffectManager.add(effect, {
		Init: {
			ownerAID: _navigationFootstepOwnerAID,
			position: marker.position,
			startTick: Renderer.tick,
			duration: -1,
			persistent: true
		},
		Inst: {
			effectID: marker.effectID,
			duplicateID: 0,
			position: marker.position,
			startTick: Renderer.tick,
			duration: -1,
			endTick: -1,
			persistent: true,
			renderBeforeEntities: true
		}
	});

	marker.removed = false;
}

/**
 * Put the marks of the current route on the floor: every second cell and the destination
 * (each mark draws itself only near the player)
 */
function spawnWorldFootsteps(currentMap) {
	clearWorldFootsteps();

	if (!currentMap || !_path || _path.length < 2) {
		return;
	}

	const marks = routeMarks(_path).map(mark => ({ ...mark, destination: false }));
	const last = _path[_path.length - 1];
	if (last && Number.isFinite(Number(last.x)) && Number.isFinite(Number(last.y))) {
		const onDestinationMap = !!_finalTargetData && normalizeMapName(_finalTargetData.map) === currentMap;
		marks.push({
			destination: true,
			x: Math.floor(Number(last.x)),
			y: Math.floor(Number(last.y)),
			color: onDestinationMap ? LOCATION_COLOR_FINAL : LOCATION_COLOR_ROUTE
		});
	}

	marks.forEach((mark, index) => {
		const z = Altitude && typeof Altitude.getCellHeight === 'function' ? Altitude.getCellHeight(mark.x, mark.y) : 0;
		const marker = Object.assign(mark, {
			effectID: getFootstepEffectID(index),
			position: new Float32Array([mark.x, mark.y, z]),
			removed: true
		});
		_navigationFootstepMarkers.push(marker);
		addWorldFootstep(marker);
	});

	_navigationFootstepKey = getFootstepPathKey(currentMap, _path);
	_navigationFootstepMap = currentMap;
}

/**
 * Keep the floor route in step with the calculated one. When none of its marks is near the
 * player any more, build it again from the player's cell, as the client does when it draws the route.
 */
function updateWorldFootsteps() {
	const currentMap = getCurrentMap();

	if (!currentMap || !_path || _path.length < 2 || !_targetData || normalizeMapName(_targetData.map) !== currentMap) {
		clearWorldFootsteps();
		return;
	}

	const routeKey = getFootstepPathKey(currentMap, _path);
	if (routeKey && (routeKey !== _navigationFootstepKey || _navigationFootstepMap !== currentMap)) {
		spawnWorldFootsteps(currentMap);
	}

	const player = getPlayerCell();
	if (player && !_navigationFootstepMarkers.some(marker => routeCellVisible(marker, player))) {
		requestNavigationRecalculateFromPlayer('out-of-sight');
	}
}

/**
 * Terminate the pathfinding worker
 */
function terminatePathFindingWorker() {
	if (_pathFindingWorker) {
		_pathFindingWorker.terminate();
		_pathFindingWorker = null;
	}
}

/**
 * Initialize the pathfinding worker
 */
function initializePathFindingWorker() {
	if (!_pathFindingWorker) {
		_pathFindingWorker = new Worker(new URL('./PathFindingWorker.js', import.meta.url), { type: 'module' });
		_pathFindingWorker.id = new Date().getTime().toString();
		_pathFindingWorker.onmessage = function (e) {
			const data = e.data;
			switch (data.type) {
				case 'pathResult':
					_pathUpdateLock = false;
					if (data.workerId === _pathFindingWorker.id) {
						printSameMapResult(data.path);
					}
					if (_finalTargetData && data.path && data.workerId === _pathFindingWorker.id) {
						_currentSegmentRequestKey = _pendingSegmentRequestKey;
						_pendingSegmentRequestKey = '';
						resetFootstepProgress();
						_path = data.path;
						refreshRouteTexts();
						if (_path.length > 0) {
							updateWorldFootsteps();
						} else {
							clearWorldFootsteps();
						}
					}
					break;
			}
		}.bind(Navigation);
	}
}

/**
 * A new guide on the player's map: how it went, now that its walk is known
 *
 * @param {?Array} path
 */
function printSameMapResult(path) {
	if (_pendingSameMapResult === null) {
		return;
	}
	const isNpc = _pendingSameMapResult;
	_pendingSameMapResult = null;
	printRouteResult(sameMapRouteResult(path, isNpc));
}

function resetPathFindingWorker() {
	terminatePathFindingWorker();
	initializePathFindingWorker();
}

/**
 * Initialize component
 */
Navigation.init = function init() {
	const root = Navigation.getRoot();

	_mapData = {
		walkableType: Altitude.TYPE.WALKABLE
	};

	// The window's default place: the screen's centre
	this._host.style.top = `${Math.max(0, Math.trunc(Renderer.height * 0.5 - 169))}px`;
	this._host.style.left = `${Math.max(0, Math.trunc(Renderer.width * 0.5 - 136))}px`;
	this._host.style.width = NAV_WINDOW_WIDTH + 'px';
	this._host.style.height = NAV_WINDOW_HEIGHT + 'px';

	// The route view: the map under the texts, the route and icons over them (Paint)
	const mapCanvas = document.createElement('canvas');
	mapCanvas.width = MAP_SIZE;
	mapCanvas.height = MAP_SIZE;
	_ctx = mapCanvas.getContext('2d');
	root.querySelector('.map-display').appendChild(mapCanvas);
	const routeCanvas = document.createElement('canvas');
	routeCanvas.className = 'route-overlay';
	routeCanvas.width = NAV_WINDOW_WIDTH;
	routeCanvas.height = NAV_WINDOW_HEIGHT;
	_routeCtx = routeCanvas.getContext('2d');
	root.querySelector('.route-view').appendChild(routeCanvas);

	const title = getWindowMessage(MSI.NAVI, 'Navigation');
	root.querySelector('.titlebar .title').textContent = title;
	root.querySelector('.mini-title').textContent = title;

	const bind = (selector, handler, tip) => {
		const element = root.querySelector(selector);
		if (tip) {
			element.title = tip;
		}
		element.addEventListener('mousedown', e => e.stopImmediatePropagation());
		element.addEventListener('click', e => {
			e.stopPropagation();
			handler.call(this, e);
		});
		return element;
	};

	// ID_HELP: the help window
	bind('.titlebar .help', () => NavigationHelp.toggle(), getWindowMessage(MSI_WINDOW.HELP));
	// ID_MINI / ID_BASE: the small window and back
	bind('.titlebar .minimize', () => this.setMinimized(true), getWindowMessage(MSI_WINDOW.MINI));
	bind('.maximize-button', () => this.setMinimized(false), getWindowMessage(MSI_WINDOW.BASE));
	// ID_CLOSE
	bind('.titlebar .close', () => this.onClose());
	bind('.mini-close', () => this.onClose());
	// ID_CHARGE: the route and the search, while there is a route
	bind('.back-button', () => this.onBack(), getWindowMessage(MSI_WINDOW.SEARCHTORUITE));
	bind('.search-button', () => this.onSearch(), getWindowMessage(MSI_WINDOW.SEARCH));
	// The Navigationdata files: none here, so the button does nothing
	bind('.data-button', () => {});
	bind('.share-button', () => this.shareSelectedSearchResult(), getWindowMessage(MSI_WINDOW.SHARETIP));
	bind('.find-button', () => this.moveSelectedSearchResult(), getWindowMessage(MSI_WINDOW.TARGETGO));
	bind('.move-button', () => this.onAirshipMove());
	// NAVI_BUTTON_ROAD_LIST: the route list
	bind('.roadlist-button', () => NavigationRouteList.toggle(this._host), getWindowMessage(MSI_WINDOW.ROADLISTVIEW));
	// ID_BUTTON1: the road icon window
	bind(
		'.roadicon-button',
		() => NavigationRoadIcon.toggle(this._host, () => _selectedRoadIconIndex, setSelectedRoadIcon),
		getWindowMessage(MSI_WINDOW.ICONTIP)
	);
	setSelectedRoadIcon(_selectedRoadIconIndex);

	// The "Minimize" check only changes its own state in the client
	const minimizeCheck = bind('.minimize-check', () =>
		setCheck(minimizeCheck, !minimizeCheck.classList.contains('checked'))
	);
	setCheck(minimizeCheck, false);
	// ID_CHECK: routes may take the service links
	const filterCheck = bind(
		'.filter-check',
		() => {
			_allowServices = !_allowServices;
			setCheck(filterCheck, _allowServices);
			resetSegmentTracking();
			if (_finalTargetData) {
				this.ensureNavigationSegment(getCurrentMap(), getPlayerPosition());
			}
		},
		getWindowMessage(MSI_WINDOW.SERVICETIP)
	);
	setCheck(filterCheck, _allowServices);

	initSearchType(root);

	const searchInput = root.querySelector('.search-input');
	searchInput.addEventListener('mousedown', e => e.stopImmediatePropagation());
	searchInput.addEventListener('keydown', e => {
		if (e.which === KEYS.ENTER || e.key === 'Enter') {
			e.stopPropagation();
			this.onSearch();
		}
	});

	// The combo list closes on a click anywhere else
	_documentClickHandler = () => {
		root.querySelector('.search-type').classList.remove('open');
	};
	document.addEventListener('mousedown', _documentClickHandler);

	this.draggable('.titlebar');
	this.draggable('.mini');

	applyLayout();
	this.ui.hide();
};

/**
 * Once append to the DOM
 */
Navigation.onAppend = function onAppend() {
	this.clearPath();
	applyLayout();
	clampWindowPosition();

	Renderer.render(this.renderCanvas.bind(this), 'Navigation.renderCanvas');
	initializePathFindingWorker();

	const mapName = getCurrentMap();
	this.loadMap(mapName);

	if (_finalTargetData) {
		const currentPos = getPlayerPosition();
		this.navigateTo({
			startMap: mapName,
			startX: currentPos.x,
			startY: currentPos.y,
			endMap: _finalTargetData.airshipMap || _finalTargetData.map,
			endX: _finalTargetData.x,
			endY: _finalTargetData.y,
			displayName: _finalTargetData.displayName,
			isNpc: _finalTargetData.isNpc,
			mapOnly: _finalTargetData.mapOnly,
			resumeSegment: true
		});
	}
};

/**
 * Once removed from DOM
 */
Navigation.onRemove = function onRemove() {
	// MapRenderer removes every UI component while loading a new map, then
	// appends them again: the final target stays. Logout and character select
	// call resetNavigationState() from MapEngine first.
	_path = [];
	_targetData = null;
	_lastPathUpdate = 0;
	_pathUpdateLock = false;
	_loadingMapName = null;
	resetSegmentTracking();
	clearWorldFootsteps();
	stopAnimatedSpritePreview(this.getRoot && this.getRoot().querySelector('.preview'));
	terminatePathFindingWorker();
	const root = this.getRoot && this.getRoot();
	if (root) {
		root.querySelector('.search-type').classList.remove('open');
	}
};

/**
 * ID_SEARCH: search the Navi_* tables for every word of the edit
 * (the search, building the node paths and selecting one)
 */
Navigation.onSearch = function onSearch() {
	const root = Navigation.getRoot();
	const text = root.querySelector('.search-input').value.trim();
	if (!text) {
		return;
	}
	_searchText = text;
	_states = searchStates(getNaviInfos(), text);
	_paths = selectNodePath(buildNodePaths(_states, _searchType), _states, text);
	_selectedPath = -1;
	_selectedPathNode = -1;
	_currentState = null;
	publishWorldMapSearchResult(null);
	if (_paths.length) {
		selectRoute(0);
	}
	_displayMode = DISPLAY.SEARCH;
	applyLayout();
};

/**
 * Find: guide to the shown entry, and show the route
 */
Navigation.moveSelectedSearchResult = function moveSelectedSearchResult() {
	const destination = stateDestination(_currentState);
	if (!destination) {
		return;
	}
	this.targetResult = legacyResultOf(_currentState);
	const currentPos = getPlayerPosition();
	this.navigateTo({
		startMap: getCurrentMap(),
		startX: currentPos.x,
		startY: currentPos.y,
		endMap: destination.map,
		endX: destination.x,
		endY: destination.y,
		displayName: destination.name,
		isNpc: !!destination.isNpc,
		mapOnly: !!destination.mapOnly,
		force: true
	});
};

/**
 * Share: put the shown entry's /navi command on the clipboard
 */
Navigation.shareSelectedSearchResult = function shareSelectedSearchResult() {
	const destination = stateDestination(_currentState);
	if (!destination) {
		return;
	}
	const command = naviCommand(destination);
	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(command).catch(() => {});
	}
};

/**
 * Guide to a map (the large World Map)
 */
Navigation.navigateToMap = function navigateToMap(mapName, displayName) {
	mapName = normalizeMapName(mapName);
	if (!mapName) {
		return;
	}

	const point = DB.getNaviMapPoint(mapName) || { x: -1, y: -1 };
	const currentPos = getPlayerPosition();

	this.targetResult = {
		type: 'MAP',
		id: mapName,
		name: displayName || DB.getNaviMapDisplayName(mapName) || mapName,
		mapName: mapName,
		x: point.x,
		y: point.y
	};

	this.navigateTo({
		startMap: getCurrentMap(),
		startX: currentPos.x,
		startY: currentPos.y,
		endMap: mapName,
		endX: point.x,
		endY: point.y,
		displayName: this.targetResult.name,
		mapOnly: true,
		force: true
	});
};

/**
 * Find the closest walkable cell to the given coordinates
 */
Navigation.findClosestWalkableCell = function findClosestWalkableCell(x, y, maxRadius) {
	if (x >= 0 && x < _mapData.width && y >= 0 && y < _mapData.height) {
		const index = x + y * _mapData.width;
		const cellType = _mapData.cellTypes[index];

		if (cellType & _mapData.walkableType) {
			return { x: x, y: y };
		}
	}

	maxRadius = maxRadius || 10;
	let radius = 1;
	let bestDistance = Infinity;
	let bestCell = null;

	while (radius <= maxRadius) {
		for (let offsetY = -radius; offsetY <= radius; offsetY++) {
			for (let offsetX = -radius; offsetX <= radius; offsetX++) {
				if (Math.abs(offsetX) !== radius && Math.abs(offsetY) !== radius) {
					continue;
				}

				const cx = x + offsetX;
				const cy = y + offsetY;

				if (cx >= 0 && cx < _mapData.width && cy >= 0 && cy < _mapData.height) {
					const index = cx + cy * _mapData.width;
					const cellType = _mapData.cellTypes[index];

					if (cellType & _mapData.walkableType) {
						const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
						if (distance < bestDistance) {
							bestDistance = distance;
							bestCell = { x: cx, y: cy };
						}
					}
				}
			}
		}

		if (bestCell) {
			return bestCell;
		}

		radius++;
	}

	return null;
};

/**
 * Load a map for display
 */
Navigation.loadMap = function loadMap(mapName, displayName) {
	mapName = normalizeMapName(mapName);
	if (!mapName) {
		return;
	}

	if (_loadingMapName === mapName && (!_mapData || _mapData.map !== mapName)) {
		return;
	}

	_loadingMapName = mapName;

	const mapBaseName = mapName.replace(/\..*/, '');

	// Get the correct map path using DB.mapalias
	let bmpPath = DB.INTERFACE_PATH.replace('data/texture/', '') + 'map/' + mapBaseName + '.bmp';
	bmpPath = bmpPath.replace(/\//g, '\\');
	bmpPath = DB.mapalias[bmpPath] || bmpPath;

	// Load the map image
	Client.loadFile('data/texture/' + bmpPath, dataURI => {
		if (dataURI) {
			_map.src = dataURI;
		} else {
			_map.src = TRANSPARENT_PIXEL;
		}
	});

	// Get the correct map path using DB.mapalias
	let gatPath = mapBaseName + '.gat';
	gatPath = gatPath.replace(/\//g, '\\');
	gatPath = DB.mapalias[gatPath] || gatPath;

	// Load the GAT file for pathfinding
	Client.loadFile('data/' + gatPath, gatData => {
		if (gatData && gatData.cells && gatData.width && gatData.height) {
			_mapData.width = gatData.width;
			_mapData.height = gatData.height;
			_mapData.cells = gatData.cells;

			const cellCount = gatData.width * gatData.height;
			const cellTypes = new Uint8Array(cellCount);

			for (let i = 0; i < cellCount; i++) {
				const cellIndex = i * 5 + 4;
				cellTypes[i] = gatData.cells[cellIndex];
			}

			_mapData.cellTypes = cellTypes;
			_mapData.map = mapBaseName;
			_mapData.warps = DB.getNaviLinkTable()
				.filter(
					link =>
						normalizeMapName(link[0]) === mapBaseName &&
						normalizeMapName(link[8]) === mapBaseName &&
						getAllowedWarpTypes().includes(Number(link[2]))
				)
				.map(link => ({
					srcX: Number(link[6]),
					srcY: Number(link[7]),
					destX: Number(link[9]),
					destY: Number(link[10]),
					id: link[1]
				}));
		}

		if (_loadingMapName === mapBaseName) {
			_loadingMapName = null;
		}
	});
};

/**
 * Fully reset navigation state and visuals.
 *
 * This must be used when leaving the map server (logout / character select),
 * otherwise the previous target, floor arrows, and world-map route overlay can
 * survive into the next screen because they live outside the window.
 */
Navigation.resetNavigationState = function resetNavigationState(options) {
	options = options || {};

	_path = [];
	_lastPathUpdate = 0;
	_pathUpdateLock = false;
	_targetData = null;
	_finalTargetData = null;
	_pendingSameMapResult = null;
	_loadingMapName = null;
	resetSegmentTracking();
	this.targetResult = null;
	clearWorldFootsteps();

	// Force a route-clear event, so an open WorldMap and the route kept for it
	// lose the old route too
	_lastPublishedNavigationRouteKey = '';
	publishNavigationRoute(false);

	if (options.terminateWorker) {
		terminatePathFindingWorker();
	}

	if (options.resetMapData) {
		_mapData = {
			walkableType: Altitude.TYPE.WALKABLE
		};
		_map.src = TRANSPARENT_PIXEL;
	}

	if (options.keepSearch !== true) {
		_searchText = '';
		_states = [];
		_paths = [];
		_selectedPath = -1;
		_selectedPathNode = -1;
		_currentState = null;
		const root = Navigation.getRoot && Navigation.getRoot();
		if (root) {
			root.querySelector('.search-input').value = '';
		}
	}
	_displayMode = DISPLAY.SEARCH;
	applyLayout();
};

/**
 * Clear the current route target while keeping the window usable.
 */
Navigation.clear = function clear() {
	this.resetNavigationState();
	this.updateAirshipButton();
};

/**
 * The Move button (the Private Airship), on the search view only
 * works on the entry shown there
 */
Navigation.updateAirshipButton = function updateAirshipButton() {
	const root = Navigation.getRoot && Navigation.getRoot();
	const button = root && root.querySelector('.move-button');
	if (!button) {
		return;
	}
	const supported = PACKETVER.value >= PRIVATE_AIRSHIP_PACKETVER;
	button.style.display = supported ? '' : 'none';
	button.classList.toggle('disabled', !_currentState);
};

/**
 * Move button: fly to the shown entry's map with the Private Airship
 * (the name of the chosen target). With nothing chosen there is nowhere to fly: a
 * route already set is not the search's answer.
 */
Navigation.onAirshipMove = function onAirshipMove() {
	if (PACKETVER.value < PRIVATE_AIRSHIP_PACKETVER) {
		return;
	}
	const destination = stateDestination(_currentState);
	if (destination) {
		PrivateAirship.open({ targetMap: destination.map, toNpc: !!destination.isNpc });
	}
};

Navigation.clearPath = function clearPath() {
	_path = [];
	_lastPathUpdate = 0;
	_pathUpdateLock = false;
	resetSegmentTracking();
	clearWorldFootsteps();
};

/**
 * Every frame: follow the player, and draw the route view (Paint)
 */
Navigation.renderCanvas = function renderCanvas() {
	const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
	if (hostDisplay === 'none' && !_finalTargetData) {
		return;
	}

	const currentMap = getCurrentMap();
	const currentPos = getPlayerPosition();

	if (currentMap && (!_mapData || _mapData.map !== currentMap)) {
		this.loadMap(currentMap);
	}

	if (
		_finalTargetData &&
		!_finalTargetData.mapOnly &&
		currentMap === _finalTargetData.map &&
		isAtCell(currentPos, arrivalCell(_finalTargetData))
	) {
		this.clear();
	}

	if (_path && _path.length > 1) {
		updateWorldFootsteps();
	}

	if (_finalTargetData && !_pathUpdateLock) {
		this.ensureNavigationSegment(currentMap, currentPos);
	}

	if (hostDisplay === 'none' || _isMinimized || _displayMode !== DISPLAY.ROUTE || !_ctx) {
		return;
	}

	// the map picture at (3, 0x2e), 0x10a wide
	drawMapTexture(_ctx, _map, 0, 0, MAP_SIZE);

	const ctx = _routeCtx;
	ctx.clearRect(0, 0, NAV_WINDOW_WIDTH, NAV_WINDOW_HEIGHT);
	const size = getNaviMapSize(currentMap);
	if (!size) {
		return;
	}

	// The route's cells, a 2x2 dot each, and the destination icon on the last
	const onRouteMap = _targetData && normalizeMapName(_targetData.map) === currentMap;
	const cells = onRouteMap ? routeViewCells(_path, size.width, size.height) : [];
	if (cells.length) {
		ctx.fillStyle = '#0af0f0';
		for (const cell of cells) {
			const dot = routeDotPosition(cell);
			ctx.fillRect(dot.x, dot.y, 2, 2);
		}
		const icon = getInterfaceImage('navigation_interface3/ico_destination.bmp');
		if (imageReady(icon)) {
			const last = cells[cells.length - 1];
			const f = Math.fround;
			ctx.drawImage(
				icon,
				Math.trunc(f(f(last.x * ROUTE_SCALE) + MAP_X - 8)),
				Math.trunc(f(f(last.y * ROUTE_SCALE) + MAP_Y - 21))
			);
		}
	}

	// The player, at its map cell in the 266 view
	const player = getPlayerCell();
	const location = getInterfaceImage('navigation_interface3/ico_location.bmp');
	if (player && imageReady(location)) {
		const view = mapCellToView(player.x, player.y, size.width, size.height, MAP_SIZE);
		ctx.drawImage(location, view.x - 6, view.y + 0x1d);
	}
};

/**
 * A replay's destination: shown in the route's texts while no guide runs, without
 * a route on the floor. No cell clears it.
 *
 * @param {number} [x]
 * @param {number} [y]
 */
Navigation.setTargetCoordinatesText = function setTargetCoordinatesText(x, y) {
	_replayTarget = Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
	refreshRouteTexts();
};

/**
 * Find a path between two points using a web worker
 */
Navigation.findPath = function findPath(startX, startY, endX, endY) {
	if (_pathFindingWorker && !_pathUpdateLock) {
		_pathUpdateLock = true;

		_pathFindingWorker.postMessage({
			type: 'findPath',
			startX: startX,
			startY: startY,
			endX: endX,
			endY: endY,
			mapData: _mapData,
			workerId: _pathFindingWorker.id,
			existingPath: null
		});
	}
};

/**
 * Toggle minimized mode. Minimize keeps the active route and floor footsteps.
 */
Navigation.toggleMinimize = function toggleMinimize() {
	this.setMinimized(!_isMinimized);
};

/**
 * ID_MINI / ID_BASE: the small window keeps the route
 */
Navigation.setMinimized = function setMinimized(minimized) {
	_isMinimized = !!minimized;
	applyLayout();
	clampWindowPosition();
};

/**
 * Toggle the navigation window (show/hide)
 */
Navigation.toggle = function toggle() {
	const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
	if (hostDisplay !== 'none') {
		this.hide();
	} else {
		this.show();
	}
};

/**
 * Show the navigation window: the route while there is one, else the search
 */
Navigation.show = function show() {
	initializePathFindingWorker();

	const mapName = getCurrentMap();
	if (mapName && (!_mapData || _mapData.map !== mapName)) {
		this.loadMap(mapName);
	}

	_displayMode = _finalTargetData ? DISPLAY.ROUTE : DISPLAY.SEARCH;
	this.ui.show();
	applyLayout();
	clampWindowPosition();
	// Promote: over the window that asked for it (the adventure guide)
	this.focus();
};

/**
 * Close the window: the guide stops with it, as in the client
 */
Navigation.hide = function hide() {
	_isMinimized = false;
	stopAnimatedSpritePreview(this.getRoot && this.getRoot().querySelector('.preview'));
	this.resetNavigationState({ terminateWorker: true });
	this.ui.hide();
};

Navigation.onKeyDown = function onKeyDown(event) {
	if (this.isEditableFocused()) return;
	const hostDisplay = this._host ? getComputedStyle(this._host).display : 'none';
	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && hostDisplay !== 'none') {
		const components = this.manager?.components;
		const sts = components?.SkillTargetSelection;
		if (sts && sts.__active && sts._host && sts._host.style.display !== 'none') {
			return;
		}
		const escape = components?.Escape;
		if (escape && escape.__active && escape._host && escape._host.style.display !== 'none') {
			return;
		}
		const myZ = parseInt(this._host?.style.zIndex || 0, 10);
		const roulette = components?.Roulette;
		if (
			roulette &&
			typeof roulette.isOpen === 'function' &&
			roulette.isOpen() &&
			parseInt(roulette._host?.style.zIndex || 0, 10) > myZ
		) {
			return;
		}
		const guide = components?.HotkeyGuide;
		if (
			guide &&
			guide.__active &&
			guide._host &&
			getComputedStyle(guide._host).display !== 'none' &&
			parseInt(guide._host.style.zIndex || 0, 10) > myZ
		) {
			return;
		}
		this.hide();
		event.preventDefault();
		event.stopImmediatePropagation();
	}
};

Navigation.captureKeyEvents = true;

/**
 * Guide to a <NAVI> link's place ("map,x,y")
 */
Navigation.setNaviInfo = function setNaviInfo(naviInfo, displayName) {
	const parts = naviInfo.split(',');
	if (parts.length < 3) {
		return;
	}

	const currentPos = getPlayerPosition();
	this.navigateTo({
		startMap: getCurrentMap(),
		startX: currentPos.x,
		startY: currentPos.y,
		endMap: parts[0],
		endX: parseInt(parts[1], 10),
		endY: parseInt(parts[2], 10),
		displayName: displayName,
		force: true
	});
};

/**
 * Wait for map data to be loaded
 */
Navigation.waitForMapData = function waitForMapData(callback) {
	const currentMap = getCurrentMap();
	if (!_mapData || _mapData.map !== currentMap) {
		if (currentMap && _loadingMapName !== currentMap) {
			this.loadMap(currentMap);
		}

		setTimeout(() => {
			Navigation.waitForMapData(callback);
		}, 100);
	} else {
		callback.bind(this)();
	}
};

/**
 * Recalculate the current-map segment only when the active segment changes.
 * This is what lets navigation continue after a map change without constantly
 * rebuilding the path while the player is walking on the same map.
 */
Navigation.ensureNavigationSegment = function ensureNavigationSegment(currentMap, currentPos) {
	if (!_finalTargetData || !currentMap || !currentPos) {
		return;
	}

	const requestKey = getSegmentRequestKey(currentMap, _finalTargetData);
	if (!requestKey || requestKey === _currentSegmentRequestKey || requestKey === _pendingSegmentRequestKey) {
		return;
	}

	this.navigateTo({
		startMap: currentMap,
		startX: currentPos.x,
		startY: currentPos.y,
		endMap: _finalTargetData.airshipMap || _finalTargetData.map,
		endX: _finalTargetData.x,
		endY: _finalTargetData.y,
		displayName: _finalTargetData.displayName,
		isNpc: _finalTargetData.isNpc,
		mapOnly: _finalTargetData.mapOnly,
		force: true,
		resumeSegment: true
	});
};

/**
 * Unified navigation function that handles both same-map and cross-map navigation
 */
Navigation.navigateTo = function navigateTo(options) {
	const startMap = normalizeMapName(options.startMap);
	const endMap = normalizeMapName(options.endMap);
	const displayName = options.displayName;
	const endX = Math.floor(Number(options.endX) || 0);
	const endY = Math.floor(Number(options.endY) || 0);
	// The airship flies to the map's real name (izlude_a, not izlude). Path
	// refreshes pass the stored real name and NPC flag back in; a map click
	// passes the loaded map's own name.
	const airshipMap = String(options.airshipMap || options.endMap || '')
		.replace(/\.gat$/, '')
		.toLowerCase();
	const nextFinalTarget = {
		map: endMap,
		x: endX,
		y: endY,
		displayName: displayName,
		airshipMap: airshipMap,
		isNpc: !!options.isNpc,
		// a map or a mob found: reaching the map ends the guide. /navi map -1 -1
		// is not one: it guides to the map's centre
		mapOnly: !!options.mapOnly
	};
	const finalTargetChanged =
		!_finalTargetData ||
		_finalTargetData.map !== nextFinalTarget.map ||
		_finalTargetData.airshipMap !== nextFinalTarget.airshipMap ||
		!!_finalTargetData.isNpc !== nextFinalTarget.isNpc ||
		!!_finalTargetData.mapOnly !== nextFinalTarget.mapOnly ||
		Math.floor(Number(_finalTargetData.x) || 0) !== nextFinalTarget.x ||
		Math.floor(Number(_finalTargetData.y) || 0) !== nextFinalTarget.y;
	const requestKey = getSegmentRequestKey(startMap, nextFinalTarget);
	const isNewGuide = (options.force || finalTargetChanged) && !options.resumeSegment && !options.silentRecalculate;
	const sameMap = startMap === endMap;

	// A cell that cannot be walked on is refused, and the route stays
	if (
		isNewGuide &&
		sameMap &&
		!nextFinalTarget.mapOnly &&
		!nextFinalTarget.isNpc &&
		!isMapCentreRequest(endX, endY) &&
		!isLoadedCellWalkable(endMap, endX, endY)
	) {
		printRouteResult(ROUTE_RESULT.FAIL_TARGET);
		return;
	}

	if (!options.force && !finalTargetChanged) {
		if (requestKey && (requestKey === _currentSegmentRequestKey || requestKey === _pendingSegmentRequestKey)) {
			return;
		}
	}

	if (finalTargetChanged || options.force) {
		this.clearPath();
		resetPathFindingWorker();
		_pendingSameMapResult = null;
	}

	// Navigation intentionally only displays route markers. Official Ragnarok
	// navigation does not auto-send walk packets when selecting NPC/MOB/map
	// results, so the player must still walk manually.

	_finalTargetData = nextFinalTarget;
	_replayTarget = null;

	// A new guide shows the window on its route
	if (isNewGuide) {
		_displayMode = DISPLAY.ROUTE;
		if (this._host && getComputedStyle(this._host).display === 'none') {
			this.show();
		}
	}
	applyLayout();

	// A map (or a mob's map) the player is on needs no route
	if (nextFinalTarget.mapOnly && sameMap) {
		_currentSegmentRequestKey = requestKey;
		_pendingSegmentRequestKey = '';
		_targetData = null;
		_path = [];
		clearWorldFootsteps();
		refreshRouteTexts();
		if (isNewGuide) {
			const isMob = this.targetResult && this.targetResult.type === 'MOB';
			printRouteResult(isMob ? ROUTE_RESULT.MOB_TO_MAP_SUCCESS : ROUTE_RESULT.MAP_TO_MAP_SUCCESS);
		}
		// The map is reached, so the route ends and the search shows
		// again; leaving the map later must not guide back to it
		this.resetNavigationState({ keepSearch: true });
		this.updateAirshipButton();
		return;
	}

	if (isNewGuide) {
		const here =
			sameMap &&
			Math.abs(Math.floor(Number(options.startX)) - endX) <= 1 &&
			Math.abs(Math.floor(Number(options.startY)) - endY) <= 1;
		if (here) {
			printRouteResult(ROUTE_RESULT.HERE);
		}
	}

	// Get warp types based on Services checkbox.
	// Keep unchecked navigation to normal walking portals only. The official
	// client does not use service/teleport links unless Services is enabled.
	const warpTypes = getAllowedWarpTypes();

	const path = MapPathFinder.findPathBetweenMaps(
		startMap,
		options.startX,
		options.startY,
		endMap,
		endX,
		endY,
		warpTypes
	);

	if (
		isNewGuide &&
		!(
			sameMap &&
			Math.abs(Math.floor(Number(options.startX)) - endX) <= 1 &&
			Math.abs(Math.floor(Number(options.startY)) - endY) <= 1
		)
	) {
		if (!path || !path.length) {
			printRouteResult(ROUTE_RESULT.FAIL_ROUTE);
		} else if (!sameMap) {
			printRouteResult(ROUTE_RESULT.ROUTE_SUCCESS);
		} else {
			// the walk is found by the worker: say how it went when it answers
			_pendingSameMapResult = nextFinalTarget.isNpc;
		}
	}

	if (path && path.length > 0) {
		_pendingSegmentRequestKey = requestKey;
		publishNavigationRoute(true, path, startMap, endMap, displayName);
		const target = path[0];

		this.waitForMapData(function () {
			const useMapCenterFallback = target.x === -1 && target.y === -1;
			if (
				!useMapCenterFallback &&
				(target.x < 0 ||
					target.y < 0 ||
					(target.map === _mapData.map && (target.x >= _mapData.width || target.y >= _mapData.height)))
			) {
				printSameMapResult(null);
				this.clear();
				return;
			}

			let walkableCell;
			if (useMapCenterFallback) {
				const centerX = Math.floor(_mapData.width / 2);
				const centerY = Math.floor(_mapData.height / 2);
				let bestDistance = Infinity;
				for (let y = 0; y < _mapData.height; y++) {
					for (let x = 0; x < _mapData.width; x++) {
						if (!(_mapData.cellTypes[x + y * _mapData.width] & _mapData.walkableType)) continue;
						const distance = (x - centerX) ** 2 + (y - centerY) ** 2;
						if (distance < bestDistance) {
							bestDistance = distance;
							walkableCell = { x, y };
						}
					}
				}
				// the guide arrives there, and is already there when the player stands by it
				if (walkableCell && _finalTargetData && normalizeMapName(target.map) === _finalTargetData.map) {
					_finalTargetData.centreCell = walkableCell;
					const start = { x: Math.floor(Number(options.startX)), y: Math.floor(Number(options.startY)) };
					if (isAtCell(start, walkableCell)) {
						if (_pendingSameMapResult !== null) {
							_pendingSameMapResult = null;
							printRouteResult(ROUTE_RESULT.HERE);
						}
						this.clear();
						return;
					}
				}
			} else {
				walkableCell = this.findClosestWalkableCell(target.x, target.y);
			}

			if (walkableCell) {
				_targetData = {
					x: walkableCell.x,
					y: walkableCell.y,
					map: target.map,
					displayName: displayName
				};
				this.findPath(options.startX, options.startY, _targetData.x, _targetData.y);
			} else {
				printSameMapResult(null);
				this.clear();
			}
		});
	} else {
		_currentSegmentRequestKey = requestKey;
		_pendingSegmentRequestKey = '';
		_targetData = null;
		publishNavigationRoute(false);
		clearWorldFootsteps();
		refreshRouteTexts();
	}
};

/**
 * The world map's Kafra: an npc sprite animated in a canvas
 */
Navigation.renderNpcSprite = function renderNpcSprite(canvas, npcClassId = 117) {
	if (!canvas) {
		return null;
	}
	loadSpritePreview(canvas, canvas, { type: 'NPC', classId: npcClassId }, null);
	return () => stopAnimatedSpritePreview(canvas);
};

/**
 * The first Navi_Mob entry with that sprite name
 * (its title), its name in English when the translation has it
 *
 * @param {string} title
 * @return {?object}
 */
Navigation.findMobByTitle = function findMobByTitle(title) {
	if (!title) {
		return null;
	}
	for (const info of getNaviInfos()) {
		const mob = info.mobs.find(object => object.title === title);
		if (mob) {
			return mob;
		}
	}
	return null;
};

/**
 * The action sprite for another window: a Navi_Mob's sprite fitted in a
 * size x size square of `canvas`, animated, without a background
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} mob - from findMobByTitle
 * @param {number} size
 * @return {function} stops it
 */
Navigation.renderMobSprite = function renderMobSprite(canvas, mob, size) {
	loadSpritePreview(canvas, canvas, { type: 'MOB', id: mobJob(mob), sprite: mob.title }, null, size);
	return () => stopAnimatedSpritePreview(canvas);
};

/**
 * The search type, and the combo box showing it
 *
 * @param {number} type SEARCH.*
 */
function setSearchType(type) {
	_searchType = type;
	const root = Navigation.getRoot && Navigation.getRoot();
	const label = root && root.querySelector('.search-type .combo-label');
	if (label) {
		label.textContent = getWindowMessage([MSI.ALL, MSI.MAP, MSI.NPC, MSI.MOB][type]) || '';
	}
}

/**
 * Another window's search (the adventure guide's: searchText, then
 * the search results, the first group's first entry selected and
 * the node state), the window shown on the search
 *
 * @param {string} text
 * @param {number} [searchType] SEARCH.*: what is looked for, whatever type
 *  the player chose last (the client keeps that one, and so can find nothing)
 * @return {boolean} whether an entry was found and is shown
 */
Navigation.searchFor = function searchFor(text, searchType) {
	if (!this.__active) {
		this.append();
	}
	this.show();
	if (typeof searchType === 'number') {
		setSearchType(searchType);
	}
	this.getRoot().querySelector('.search-input').value = text;
	this.onSearch();
	const found = !!_currentState;
	_displayMode = DISPLAY.SEARCH;
	applyLayout();
	return found;
};

/**
 * ID_CHARGE: switch between the route and the search, while there is a route
 */
Navigation.onBack = function onBack() {
	if (!_finalTargetData) {
		return;
	}
	_displayMode = _displayMode === DISPLAY.ROUTE ? DISPLAY.SEARCH : DISPLAY.ROUTE;
	applyLayout();
};

/**
 * ID_CLOSE: on the route, ask (MSI_NAVIGATION_GOEXIT) and stop guiding;
 * on the search, close the window
 */
Navigation.onClose = function onClose() {
	if (_finalTargetData && _displayMode === DISPLAY.ROUTE) {
		if (_closePrompt) {
			return;
		}
		_closePrompt = UIManager.showPromptBox(
			getWindowMessage(MSI.GOEXIT, 'Do you want to end navigation?'),
			'ok',
			'cancel',
			() => {
				_closePrompt = null;
				this.resetNavigationState({ keepSearch: true });
				_displayMode = DISPLAY.SEARCH;
				applyLayout();
			},
			() => {
				_closePrompt = null;
			}
		);
		return;
	}
	this.hide();
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(Navigation);
