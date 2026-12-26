/**
 * UI/Components/WorldMap/WorldMap.js
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author IssID
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import Preferences from 'Core/Preferences.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Renderer from 'Renderer/Renderer.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Session from 'Engine/SessionStorage.js';
import MAPS from 'DB/Map/WorldMap.js';
import { isEpisodeInRange } from 'DB/Map/NavigationEra.js';
import htmlText from './WorldMap.html?raw';
import cssText from './WorldMap.css?raw';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import {
	renderWorldMapMonsterPanel,
	createWorldMapRecommendedLevelBadge,
	createWorldMapMonsterLevelRange
} from './WorldMapMonsterTooltip.js';
import { renderWorldMapServiceOverlay, clearWorldMapServiceOverlay } from './WorldMapServiceOverlay.js';
import { getNavigationRoute } from '../Navigation/NavigationRouteState.js';

const PLAYER_PIN_CSS = `
.worldmap .section.currentmap {
	box-shadow: inset 0 0 0 2px #facc15, 0 0 14px rgba(239, 68, 68, 0.75) !important;
	background: rgba(239, 68, 68, 0.22) !important;
	z-index: 60 !important;
}

.wm-player-pin {
	position: absolute;
	z-index: 9999;
	pointer-events: none;
	transform: translate(-50%, -50%);
	display: flex;
	align-items: center;
	justify-content: center;
}

.wm-player-pulse {
	position: absolute;
	width: 24px;
	height: 24px;
	border-radius: 50%;
	background: rgba(239, 68, 68, 0.35);
	border: 2px solid #f87171;
	animation: wmPlayerRadar 1.35s ease-out infinite;
}

.wm-player-dot {
	position: relative;
	width: 14px;
	height: 14px;
	border-radius: 50%;
	background: radial-gradient(circle at 35% 35%, #fef08a 0%, #ef4444 65%, #b91c1c 100%);
	border: 2.5px solid #ffffff;
	box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.55), 0 2px 10px rgba(0, 0, 0, 0.9);
}

.wm-player-tag {
	position: absolute;
	bottom: calc(100% + 9px);
	left: 50%;
	transform: translateX(-50%) scale(var(--wm-label-scale, 1));
	transform-origin: bottom center;
	padding: 3px 8px;
	border-radius: 999px;
	background: rgba(15, 23, 42, 0.95);
	border: 1.5px solid #facc15;
	color: #fef08a;
	font-size: 11px;
	font-weight: 800;
	letter-spacing: 0.4px;
	white-space: nowrap;
	box-shadow: 0 4px 14px rgba(0, 0, 0, 0.85);
	text-shadow: 0 1px 2px rgba(0, 0, 0, 0.95);
}

.wm-player-tag::after {
	content: '';
	position: absolute;
	top: 100%;
	left: 50%;
	transform: translateX(-50%);
	border-width: 5px 5px 0 5px;
	border-style: solid;
	border-color: #facc15 transparent transparent transparent;
}

@keyframes wmPlayerRadar {
	0% {
		transform: scale(0.7);
		opacity: 0.95;
	}
	100% {
		transform: scale(2.6);
		opacity: 0;
	}
}
`;

// Fallback mapping for indoor maps and multi-named dungeons to their WorldMap tile/entrance
const MAP_PREFIX_FALLBACKS = [
	['in_sphinx', ['in_sphinx1', 'moc_fild19']],
	['moc_pryd', ['moc_pryd01', 'moc_ruins']],
	['anthell', ['anthell01', 'moc_fild20']],
	['prt_sewb', ['prt_sewb1', 'prt_fild05']],
	['prt_maze', ['prt_maze01', 'prt_fild01']],
	['prt_in', ['prontera']],
	['prt_church', ['prontera']],
	['prt_castle', ['prontera']],
	['prt_monk', ['prt_monk', 'prontera']],
	['morocc_in', ['morocc']],
	['moc_castle', ['morocc']],
	['pay_dun', ['pay_dun00', 'pay_arche']],
	['payon_in', ['payon']],
	['pay_arche', ['pay_arche', 'payon']],
	['iz_dun', ['iz_dun00', 'izlu2dun']],
	['izlude_in', ['izlude']],
	['gef_dun', ['gef_dun00', 'geffen']],
	['geffen_in', ['geffen']],
	['gef_tower', ['geffen']],
	['orcsdun', ['orcsdun01', 'gef_fild10']],
	['mjo_dun', ['mjo_dun01', 'mjolnir_02']],
	['gl_', ['gl_cas01', 'glast_01']],
	['c_tower', ['c_tower1', 'aldebaran']],
	['alde_dun', ['alde_dun01', 'aldebaran']],
	['aldeba_in', ['aldebaran']],
	['alberta_in', ['alberta']],
	['treasure', ['treasure01', 'alb2trea']],
	['tur_dun', ['tur_dun01', 'tur_dun02']],
	['mag_dun', ['mag_dun01', 'yuno_fild03']],
	['jupe_', ['juperos_01', 'yuno_fild07']],
	['kh_dun', ['kh_dun01', 'yuno_fild08']],
	['kh_kiehl', ['kh_dun01', 'yuno_fild08']],
	['kh_mansion', ['kh_dun01', 'yuno_fild08']],
	['yuno_in', ['yuno']],
	['ein_dun', ['ein_dun01', 'einbech']],
	['ein_in', ['einbroch', 'einbech']],
	['lhz_dun', ['lhz_dun01', 'lighthalzen']],
	['lhz_in', ['lighthalzen']],
	['ra_san', ['ra_san01', 'ra_temple', 'rachel']],
	['ra_in', ['rachel']],
	['ice_dun', ['ice_dun01', 'ra_fild01']],
	['thor_v', ['thor_v01', 've_fild03']],
	['ve_in', ['veins']],
	['abyss_', ['abyss_01', 'hu_fild05']],
	['tha_t', ['tha_t01', 'hu_fild01']],
	['thana_', ['tha_t01', 'hu_fild01']],
	['hu_in', ['hugel']],
	['beach_dun', ['beach_dun', 'beach_dun2', 'comodo']],
	['cmd_in', ['comodo']],
	['abbey', ['abbey01', 'nameless_n']],
	['nameless_', ['nameless_n', 'abbey01']],
	['nif_in', ['niflheim']],
	['um_dun', ['um_dun01', 'umbala']],
	['um_in', ['umbala']],
	['xmas_dun', ['xmas_dun01', 'xmas']],
	['xmas_in', ['xmas']],
	['ama_dun', ['ama_dun01', 'amatsu']],
	['ama_in', ['amatsu']],
	['gon_dun', ['gon_dun01', 'gonryun']],
	['gon_in', ['gonryun']],
	['lou_dun', ['lou_dun01', 'louyang']],
	['lou_in', ['louyang']],
	['ayo_dun', ['ayo_dun01', 'ayothaya']],
	['ayo_in', ['ayothaya']],
	['mosk_dun', ['mosk_dun01', 'moscovia']],
	['mosk_in', ['moscovia']],
	['bra_dun', ['bra_dun01', 'brasilis']],
	['bra_in', ['brasilis']],
	['dew_dun', ['dew_dun01', 'dewata']],
	['dew_in', ['dewata']],
	['mal_dun', ['mal_dun01', 'malangdo']],
	['mal_in', ['malangdo']]
];

/**
 * Create Component
 */
const WorldMap = new GUIComponent('WorldMap', cssText + PLAYER_PIN_CSS);
WorldMap.responsiveMode = 'fixed';

WorldMap.render = () => htmlText;

/**
 * @type {Preferences} window preferences
 */
const _preferences = Preferences.get(
	'WorldMap',
	{
		x: 0,
		y: 0,
		width: window.innerWidth,
		height: window.innerHeight,
		show: false
	},
	1.0
);

// Party member store
let _partyMembersByMap = {};

let _hoveredSection = null;

let _activeWorldMapData = null;
let _navigationRoute = null;
let _routeListenerAttached = false;
const _worldRouteIconURI = {};

// Sizing params
const C_TITLEBARHEIGHT = 34;
const C_BASEWIDTH = 1280;
const C_BASEHEIGHT = 1024;
const C_ASPECTX = 5;
const C_ASPECTY = 4;

// v5 Zoom & Pan state (16:9 compatible, coordinate-safe)
const WM_MIN_ZOOM = 1;
const WM_MAX_ZOOM = 3.5;
let _wmZoom = 1;
let _wmPanX = 0;
let _wmPanY = 0;
let _wmBaseWidth = 0;
let _wmBaseHeight = 0;
let _wmBaseLabelScale = 0.72;
let _wmSuppressClickUntil = 0;
let _wmPanZoomBound = false;

/**
 * Initialize UI
 */
WorldMap.init = function init() {
	const root = this.getRoot();

	const wrapper = root.querySelector('#WorldMap');
	if (wrapper) {
		wrapper.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			wrapper.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const bases = root.querySelectorAll('.titlebar .base');
	bases.forEach(el => el.addEventListener('mousedown', stopPropagation));

	const selectEl = root.querySelector('.titlebar select');
	if (selectEl) selectEl.addEventListener('change', onSelect);

	const toggleBtn = root.querySelector('.titlebar .togglemaps');
	if (toggleBtn) toggleBtn.addEventListener('click', onToggleMaps);

	const showLvlBtn = root.querySelector('.titlebar .showlvl');
	if (showLvlBtn) showLvlBtn.addEventListener('click', onShowLVL);

	const closeBtn = root.querySelector('.titlebar .close');
	if (closeBtn) closeBtn.addEventListener('click', onClose);

	const content = root.querySelector('.map .content');
	if (content) {
		content.addEventListener('click', onWorldMapSectionClick);
		content.addEventListener('mouseover', onWorldMapMouseOver);
		content.addEventListener('mouseout', onWorldMapMouseOut);
	}

	const zoomInBtn = root.querySelector('.wm-zoom-in');
	if (zoomInBtn) {
		zoomInBtn.addEventListener('mousedown', stopPropagation);
		zoomInBtn.addEventListener('click', e => {
			e.stopPropagation();
			zoomAtCenter(_wmZoom + 0.5);
		});
	}
	const zoomOutBtn = root.querySelector('.wm-zoom-out');
	if (zoomOutBtn) {
		zoomOutBtn.addEventListener('mousedown', stopPropagation);
		zoomOutBtn.addEventListener('click', e => {
			e.stopPropagation();
			zoomAtCenter(_wmZoom - 0.5);
		});
	}
	const zoomResetBtn = root.querySelector('.wm-zoom-reset');
	if (zoomResetBtn) {
		zoomResetBtn.addEventListener('mousedown', stopPropagation);
		zoomResetBtn.addEventListener('click', e => {
			e.stopPropagation();
			resetWorldMapZoom();
		});
	}

	bindWorldMapZoomPan(root);

	WorldMap.showLVLMode = false;
};

function getWorldMapViewport(root) {
	return root && (root.querySelector('.map .content') || root.querySelector('.map'));
}

function clampWorldMapPan(root) {
	const viewport = getWorldMapViewport(root);
	if (!viewport || !_wmBaseWidth || !_wmBaseHeight) return;
	const vw = viewport.clientWidth || window.innerWidth;
	const vh = viewport.clientHeight || (window.innerHeight - C_TITLEBARHEIGHT);
	const sw = _wmBaseWidth * _wmZoom;
	const sh = _wmBaseHeight * _wmZoom;

	if (sw <= vw) {
		_wmPanX = (vw - sw) / 2;
	} else {
		_wmPanX = Math.max(vw - sw, Math.min(0, _wmPanX));
	}

	if (sh <= vh) {
		_wmPanY = (vh - sh) / 2;
	} else {
		_wmPanY = Math.max(vh - sh, Math.min(0, _wmPanY));
	}
}

function applyWorldMapTransform() {
	const root = WorldMap.getRoot();
	if (!root) return;
	const mapContainer = root.querySelector('.map-view');
	const worldmapEl = root.querySelector('.worldmap');
	if (!mapContainer) return;

	clampWorldMapPan(root);
	mapContainer.style.transform = `translate3d(${_wmPanX.toFixed(1)}px, ${_wmPanY.toFixed(1)}px, 0) scale(${_wmZoom.toFixed(4)})`;

	// Counter-scale pills cleanly as zoom increases so overlapping Mob labels separate
	const effectiveScale = Math.max(0.42, Math.min(1.0, _wmBaseLabelScale / Math.pow(_wmZoom, 0.45)));
	mapContainer.style.setProperty('--wm-label-scale', effectiveScale.toFixed(3));
	mapContainer.style.setProperty('--wm-zoom', _wmZoom.toFixed(3));

	if (worldmapEl) {
		worldmapEl.classList.toggle('is-zoomed-in', _wmZoom >= 1.45);
	}

	const label = root.querySelector('.wm-zoom-label');
	if (label) {
		label.textContent = `${Math.round(_wmZoom * 100)}%`;
	}
}

function zoomWorldMapAt(targetZoom, clientX, clientY) {
	const root = WorldMap.getRoot();
	const viewport = getWorldMapViewport(root);
	if (!viewport || !_wmBaseWidth || !_wmBaseHeight) return;

	const nextZoom = Math.max(WM_MIN_ZOOM, Math.min(WM_MAX_ZOOM, targetZoom));
	const rect = viewport.getBoundingClientRect();
	const cx = clientX - rect.left;
	const cy = clientY - rect.top;

	const ratio = nextZoom / _wmZoom;
	_wmPanX = cx - (cx - _wmPanX) * ratio;
	_wmPanY = cy - (cy - _wmPanY) * ratio;
	_wmZoom = nextZoom;
	applyWorldMapTransform();
}

function zoomAtCenter(targetZoom) {
	const root = WorldMap.getRoot();
	const viewport = getWorldMapViewport(root);
	if (!viewport) return;
	const rect = viewport.getBoundingClientRect();
	zoomWorldMapAt(targetZoom, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function resetWorldMapZoom() {
	_wmZoom = 1;
	_wmPanX = 0;
	_wmPanY = 0;
	applyWorldMapTransform();
}

function bindWorldMapZoomPan(root) {
	if (_wmPanZoomBound) return;
	const viewport = getWorldMapViewport(root);
	if (!viewport) return;
	_wmPanZoomBound = true;

	let isTouchDragging = false;
	let touchStartX = 0;
	let touchStartY = 0;
	let touchOrigPanX = 0;
	let touchOrigPanY = 0;
	let pinchStartDist = 0;
	let pinchStartZoom = 1;
	let lastTapTime = 0;
	let lastTapX = 0;
	let lastTapY = 0;

	viewport.addEventListener(
		'touchstart',
		e => {
			if (e.touches.length === 2) {
				isTouchDragging = false;
				const dx = e.touches[0].clientX - e.touches[1].clientX;
				const dy = e.touches[0].clientY - e.touches[1].clientY;
				pinchStartDist = Math.hypot(dx, dy) || 1;
				pinchStartZoom = _wmZoom;
				_wmSuppressClickUntil = Date.now() + 350;
			} else if (e.touches.length === 1) {
				const t = e.touches[0];
				const now = Date.now();
				if (now - lastTapTime < 280 && Math.hypot(t.clientX - lastTapX, t.clientY - lastTapY) < 36) {
					e.preventDefault();
					_wmSuppressClickUntil = now + 380;
					if (_wmZoom > 1.2) {
						resetWorldMapZoom();
					} else {
						zoomWorldMapAt(2.2, t.clientX, t.clientY);
					}
					lastTapTime = 0;
					isTouchDragging = false;
					return;
				}
				lastTapTime = now;
				lastTapX = t.clientX;
				lastTapY = t.clientY;
				isTouchDragging = true;
				touchStartX = t.clientX;
				touchStartY = t.clientY;
				touchOrigPanX = _wmPanX;
				touchOrigPanY = _wmPanY;
			}
		},
		{ passive: false }
	);

	viewport.addEventListener(
		'touchmove',
		e => {
			if (e.touches.length === 2 && pinchStartDist > 0) {
				e.preventDefault();
				const dx = e.touches[0].clientX - e.touches[1].clientX;
				const dy = e.touches[0].clientY - e.touches[1].clientY;
				const dist = Math.hypot(dx, dy);
				const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
				const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
				zoomWorldMapAt(pinchStartZoom * (dist / pinchStartDist), midX, midY);
				_wmSuppressClickUntil = Date.now() + 350;
			} else if (e.touches.length === 1 && isTouchDragging && _wmZoom > 1.01) {
				const dx = e.touches[0].clientX - touchStartX;
				const dy = e.touches[0].clientY - touchStartY;
				if (Math.hypot(dx, dy) > 6) {
					e.preventDefault();
					_wmPanX = touchOrigPanX + dx;
					_wmPanY = touchOrigPanY + dy;
					applyWorldMapTransform();
					_wmSuppressClickUntil = Date.now() + 350;
				}
			}
		},
		{ passive: false }
	);

	viewport.addEventListener('touchend', e => {
		if (e.touches.length < 2) {
			pinchStartDist = 0;
		}
		if (e.touches.length === 0) {
			isTouchDragging = false;
		}
	});
	viewport.addEventListener('touchcancel', () => {
		isTouchDragging = false;
		pinchStartDist = 0;
	});

	// Mouse wheel zoom & drag pan (PC / hybrid)
	viewport.addEventListener(
		'wheel',
		e => {
			e.preventDefault();
			e.stopPropagation();
			const delta = e.deltaY < 0 ? 0.3 : -0.3;
			zoomWorldMapAt(_wmZoom + delta, e.clientX, e.clientY);
		},
		{ passive: false }
	);

	let mouseDragging = false;
	let mouseStartX = 0;
	let mouseStartY = 0;
	let mouseOrigPanX = 0;
	let mouseOrigPanY = 0;

	viewport.addEventListener('mousedown', e => {
		if (e.button !== 0 || _wmZoom <= 1.01) return;
		mouseDragging = true;
		mouseStartX = e.clientX;
		mouseStartY = e.clientY;
		mouseOrigPanX = _wmPanX;
		mouseOrigPanY = _wmPanY;
	});

	window.addEventListener('mousemove', e => {
		if (!mouseDragging) return;
		const dx = e.clientX - mouseStartX;
		const dy = e.clientY - mouseStartY;
		if (Math.hypot(dx, dy) > 6) {
			_wmPanX = mouseOrigPanX + dx;
			_wmPanY = mouseOrigPanY + dy;
			applyWorldMapTransform();
			_wmSuppressClickUntil = Date.now() + 250;
		}
	});

	window.addEventListener('mouseup', () => {
		mouseDragging = false;
	});
}

function isSectionEnabled(section) {
	if (!section) return false;
	const settings = WorldMap.settings || { episode: 98, add: [], remove: [] };
	return (
		(isEpisodeInRange(section, settings.episode) || settings.add.includes(section.id)) &&
		!settings.remove.includes(section.id)
	);
}

/**
 * Resolve which section on a given WorldMap corresponds to the player's current map.
 * Supports exact matches, dungeon floors (e.g. in_sphinx3 -> in_sphinx1), and indoor maps.
 */
function findCurrentMapSection(worldMapData, rawMapName) {
	const clean = normalizeWorldMapName(rawMapName);
	if (!worldMapData || !Array.isArray(worldMapData.maps) || !clean) {
		return null;
	}

	const enabledSections = worldMapData.maps.filter(isSectionEnabled);

	// 1. Exact ID match
	for (let i = 0; i < enabledSections.length; i++) {
		if (normalizeWorldMapName(enabledSections[i].id) === clean) {
			return { section: enabledSections[i], exact: true, rawMap: clean };
		}
	}

	// 2. Explicit indoor/dungeon alias lookup
	for (let i = 0; i < MAP_PREFIX_FALLBACKS.length; i++) {
		const [prefix, targets] = MAP_PREFIX_FALLBACKS[i];
		if (clean.startsWith(prefix)) {
			for (let t = 0; t < targets.length; t++) {
				const targetId = targets[t];
				const found = enabledSections.find(s => normalizeWorldMapName(s.id) === targetId);
				if (found) {
					return { section: found, exact: false, rawMap: clean };
				}
			}
		}
	}

	// 3. Generic floor-strip fallback (e.g. "pay_dun04" -> matches "pay_dun00" / "pay_dun01")
	const stem = clean.replace(/\d+$/, '');
	if (stem && stem !== clean && stem.length >= 4) {
		const prefixMatches = enabledSections.filter(s => normalizeWorldMapName(s.id).startsWith(stem));
		if (prefixMatches.length) {
			prefixMatches.sort((a, b) => normalizeWorldMapName(a.id).localeCompare(normalizeWorldMapName(b.id)));
			return { section: prefixMatches[0], exact: false, rawMap: clean };
		}
	}

	return null;
}

/**
 * Find the world map in MAPS that contains the player's current location.
 */
function findBestWorldMapForCurrentLocation() {
	const curMap = normalizeWorldMapName(MapRenderer && MapRenderer.currentMap);
	const settings = WorldMap.settings || { episode: 98, add: [], remove: [] };

	if (curMap) {
		for (const map of MAPS) {
			if (!isEpisodeInRange(map, settings.episode)) continue;
			if (findCurrentMapSection(map, curMap)) {
				return map.id;
			}
		}
	}

	if (MAPS.length > 0 && MAPS[0].id) {
		return MAPS[0].id;
	}
	return 'worldmap.jpg';
}

/**
 * Create WorldMap list of maps (select Element)
 */
function setMapList() {
	const root = WorldMap.getRoot();
	const selectEl = root.querySelector('#WorldMaps');
	if (!selectEl) return;
	let list = '';
	for (const map of MAPS) {
		if (isEpisodeInRange(map, WorldMap.settings.episode)) {
			list += `<option value="${map.id}">${map.name}</option>`;
		}
	}
	selectEl.innerHTML = list;
}

function onSelect() {
	const root = WorldMap.getRoot();
	selectMap(root.querySelector('.titlebar select').value);
}

/**
 * Select world map
 *
 * @param {string} name eg. `"worldmap_localizing1"`
 */
function selectMap(name = null) {
	clearWorldMapServiceState();

	// If no name provided, auto-select the world map containing the player's current location
	if (!name || name === null || name === '') {
		name = findBestWorldMapForCurrentLocation();
	}

	const root = WorldMap.getRoot();
	const selectEl = root && root.querySelector('#WorldMaps');
	if (selectEl && Array.from(selectEl.options).some(opt => opt.value === name)) {
		selectEl.value = name;
	}

	const wmEl = root && root.querySelector('#WorldMap');
	if (wmEl) {
		wmEl.classList.remove('is-loaded');
	}
	_wmZoom = 1;
	_wmPanX = 0;
	_wmPanY = 0;

	// load map image asset and render it
	Client.loadFile(DB.INTERFACE_PATH + name, data => {
		// find map data by name and render it
		for (const map of MAPS) {
			if (map.id === name) {
				createWorldMapView(map, data);
				resizeMap();
				if (wmEl) {
					wmEl.classList.add('is-loaded');
				}
				break;
			}
		}
	});
}

/**
 * Resize world map
 */
function resizeMap() {
	const root = WorldMap.getRoot();
	clearWorldMapServiceState();
	const mapContainer = root.querySelector('.map-view');
	if (!mapContainer) return;

	const viewport = getWorldMapViewport(root);
	const titlebar = root.querySelector('.titlebar');
	const tbHeight = (titlebar && titlebar.offsetHeight) || C_TITLEBARHEIGHT;
	const currentwidth =
		(viewport && viewport.clientWidth) || (typeof Renderer !== 'undefined' && Renderer.width) || window.innerWidth;
	const currentheight =
		(viewport && viewport.clientHeight) ||
		(((typeof Renderer !== 'undefined' && Renderer.height) || window.innerHeight) - tbHeight);

	const xmult = currentwidth / C_BASEWIDTH;
	const ymult = currentheight / C_BASEHEIGHT;

	// Fit cleanly inside 16:9 / 20:9 / 4:3 viewports without stretching map coordinates
	const mult = Math.min(xmult, ymult);

	_wmBaseWidth = Math.max(1, C_BASEWIDTH * mult);
	_wmBaseHeight = Math.max(1, C_BASEHEIGHT * mult);

	mapContainer.style.width = _wmBaseWidth + 'px';
	mapContainer.style.height = _wmBaseHeight + 'px';

	// Scale map pills proportionally on compact viewports so they don't pile up
	_wmBaseLabelScale = Math.max(0.58, Math.min(1, mult * 1.45));
	applyWorldMapTransform();
}

/**
 * When worldmap container is clicked
 * @param {*} e
 */
function onWorldMapSectionClick(e) {
	if (Date.now() < _wmSuppressClickUntil) return;
	const section = e.target.closest('.section');
	if (!section) return;

	const displayName = section.getAttribute('data-displayname') || '';
	const mapId = section.id;

	Navigation.show();
	if (Navigation._host) {
		Navigation._host.style.zIndex = '1030';
	}
	const input = Navigation.getRoot().querySelector('.search-input');
	if (input) input.value = displayName || mapId;

	// Do not rely on NPC/MOB text search here. The large world map gives us
	// the actual map id, so navigate to that map directly. This also fixes
	// custom display names that do not exist in the navigation NPC/MOB tables.
	if (Navigation.navigateToMap) {
		Navigation.navigateToMap(mapId, displayName || mapId);
	} else {
		Navigation.onSearch(true);
	}

	Navigation.focus();
}

function normalizeWorldMapName(mapName) {
	return String(mapName || '')
		.replace(/\.(gat|rsw)$/i, '')
		.toLowerCase();
}

function onNavigationRouteChanged(event) {
	const detail = event.detail || {};
	_navigationRoute = detail.active ? detail : null;
	renderNavigationRouteOverlay();
}

function getWorldMapSectionById(worldMapData, mapId) {
	mapId = normalizeWorldMapName(mapId);
	if (!worldMapData || !worldMapData.maps || !mapId) {
		return null;
	}

	for (let i = 0; i < worldMapData.maps.length; i++) {
		const section = worldMapData.maps[i];
		if (section && normalizeWorldMapName(section.id) === mapId) {
			return section;
		}
	}

	return null;
}

function getSectionCenter(section) {
	return {
		x: section.left + section.width / 2,
		y: section.top + section.height / 2
	};
}

function createRouteSvgElement(name) {
	return document.createElementNS('http://www.w3.org/2000/svg', name);
}

function setRouteOverlayBaseRect(element, section) {
	element.style.left = (section.left / C_BASEWIDTH) * 100 + '%';
	element.style.top = (section.top / C_BASEHEIGHT) * 100 + '%';
	element.style.width = (section.width / C_BASEWIDTH) * 100 + '%';
	element.style.height = (section.height / C_BASEHEIGHT) * 100 + '%';
}

function getRouteCellCenterPercent(section) {
	return {
		x: ((section.left + section.width / 2) / C_BASEWIDTH) * 100,
		y: ((section.top + section.height / 2) / C_BASEHEIGHT) * 100
	};
}

function setRouteTileRectByCenter(element, center, size) {
	size = size || 64;
	element.style.left = ((center.x - size / 2) / C_BASEWIDTH) * 100 + '%';
	element.style.top = ((center.y - size / 2) / C_BASEHEIGHT) * 100 + '%';
	element.style.width = (size / C_BASEWIDTH) * 100 + '%';
	element.style.height = (size / C_BASEHEIGHT) * 100 + '%';
}

function getRouteTargetType() {
	return String((_navigationRoute && _navigationRoute.targetType) || '').toUpperCase();
}

function getRouteCellClassName(index, total, item) {
	let className = 'navigation-route-cell';
	if (index === 0) {
		className += ' route-start';
	}
	if (index === total - 1) {
		className += ' route-end';
	}
	if (item && item.section && Number(item.section.type) === 1) {
		className += ' route-dungeon';
	}
	return className;
}

function createRouteRunLineLayer(visibleRoute) {
	const layer = document.createElement('div');
	layer.className = 'navigation-route-runline-layer';

	for (let i = 1; i < visibleRoute.length; i++) {
		const from = visibleRoute[i - 1].center;
		const to = visibleRoute[i].center;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const length = Math.sqrt(dx * dx + dy * dy);
		if (!length) {
			continue;
		}

		const segment = document.createElement('div');
		segment.className = 'navigation-route-runline-segment';
		segment.style.left = (from.x / C_BASEWIDTH) * 100 + '%';
		segment.style.top = (from.y / C_BASEHEIGHT) * 100 + '%';
		segment.style.width = (length / C_BASEWIDTH) * 100 + '%';
		segment.style.transform = 'rotate(' + (Math.atan2(dy, dx) * 180) / Math.PI + 'deg) translateY(-50%)';
		layer.appendChild(segment);
	}

	return layer;
}

function applyWorldRouteIconVariables(overlay) {
	if (!overlay || !overlay.style) {
		return;
	}

	if (_worldRouteIconURI.cell) {
		overlay.style.setProperty('--world-route-cell-icon', 'url(' + _worldRouteIconURI.cell + ')');
		overlay.classList.add('has-cell-icon');
	}
	if (_worldRouteIconURI.selectedCell) {
		overlay.style.setProperty('--world-route-selected-cell-icon', 'url(' + _worldRouteIconURI.selectedCell + ')');
		overlay.classList.add('has-selected-cell-icon');
	}
	if (_worldRouteIconURI.mapCell) {
		overlay.style.setProperty('--world-route-map-cell-icon', 'url(' + _worldRouteIconURI.mapCell + ')');
		overlay.classList.add('has-map-cell-icon');
	}
	if (_worldRouteIconURI.mobNpcCell) {
		overlay.style.setProperty('--world-route-mobnpc-cell-icon', 'url(' + _worldRouteIconURI.mobNpcCell + ')');
		overlay.classList.add('has-mobnpc-cell-icon');
	}
	if (_worldRouteIconURI.dungeonCell) {
		overlay.style.setProperty('--world-route-dungeon-cell-icon', 'url(' + _worldRouteIconURI.dungeonCell + ')');
		overlay.classList.add('has-dungeon-cell-icon');
	}
	if (_worldRouteIconURI.runLine) {
		overlay.style.setProperty('--world-route-runline-icon', 'url(' + _worldRouteIconURI.runLine + ')');
		overlay.classList.add('has-runline-icon');
	}
	if (_worldRouteIconURI.start) {
		overlay.style.setProperty('--world-route-start-icon', 'url(' + _worldRouteIconURI.start + ')');
		overlay.classList.add('has-start-icon');
	}
	if (_worldRouteIconURI.end) {
		overlay.style.setProperty('--world-route-end-icon', 'url(' + _worldRouteIconURI.end + ')');
		overlay.classList.add('has-end-icon');
	}
	if (_worldRouteIconURI.npcSearch) {
		overlay.style.setProperty('--world-route-npc-search-icon', 'url(' + _worldRouteIconURI.npcSearch + ')');
		overlay.classList.add('has-npc-search-icon');
	}
	for (let i = 1; i <= 5; i++) {
		const key = 'mob' + i;
		if (_worldRouteIconURI[key]) {
			overlay.style.setProperty('--world-monster-density-' + i + '-icon', 'url(' + _worldRouteIconURI[key] + ')');
			overlay.classList.add('has-monster-density-icons');
		}
	}
}

function makeMagentaTransparent(dataURI, callback) {
	if (!dataURI || dataURI instanceof ArrayBuffer) {
		callback(dataURI);
		return;
	}

	const img = new Image();
	img.onload = () => {
		try {
			const width = img.naturalWidth || img.width;
			const height = img.naturalHeight || img.height;
			if (!width || !height) {
				callback(dataURI);
				return;
			}

			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d');
			ctx.drawImage(img, 0, 0);

			const imageData = ctx.getImageData(0, 0, width, height);
			const pixels = imageData.data;
			for (let i = 0; i < pixels.length; i += 4) {
				if (pixels[i] >= 245 && pixels[i + 1] <= 10 && pixels[i + 2] >= 245) {
					pixels[i + 3] = 0;
				}
			}
			ctx.putImageData(imageData, 0, 0);
			callback(canvas.toDataURL('image/png'));
		} catch (_e) {
			callback(dataURI);
		}
	};
	img.onerror = () => callback(dataURI);
	img.decoding = 'async';
	img.src = dataURI;
}

function requestWorldRouteIcon(key, relativePath, overlay, makeTransparent) {
	if (_worldRouteIconURI[key]) {
		applyWorldRouteIconVariables(overlay);
		return;
	}

	Client.loadFile(
		DB.INTERFACE_PATH + relativePath,
		dataURI => {
			if (!dataURI || dataURI instanceof ArrayBuffer) {
				return;
			}

			const finish = convertedURI => {
				_worldRouteIconURI[key] = convertedURI || dataURI;
				applyWorldRouteIconVariables(overlay);
			};

			if (makeTransparent !== false) {
				makeMagentaTransparent(dataURI, finish);
			} else {
				finish(dataURI);
			}
		},
		() => {}
	);
}

function requestWorldRouteIcons(overlay) {
	requestWorldRouteIcon('cell', 'worldview_interface/wv_dunselect.bmp', overlay);
	requestWorldRouteIcon('selectedCell', 'worldview_interface/wv_select.bmp', overlay);
	requestWorldRouteIcon('start', 'worldview_interface/wv_face1.bmp', overlay);
	requestWorldRouteIcon('end', 'worldview_interface/wv_end.bmp', overlay);
	requestWorldRouteIcon('npcSearch', 'worldview_interface/wv_sreachnpc.bmp', overlay);
}

function requestWorldMonsterDensityIcons(overlay) {
	for (let i = 1; i <= 5; i++) {
		requestWorldRouteIcon('mob' + i, 'worldview_interface/wv_sreachmob' + i + '.bmp', overlay);
	}
}

function getMonsterDensityIndex(amount, rateLabel) {
	const label = String(rateLabel || '').toLowerCase();
	amount = Number(amount) || 0;

	if (label.indexOf('very high') !== -1 || amount >= 60) {
		return 5;
	}
	if (label === 'high' || amount >= 25) {
		return 4;
	}
	if (label === 'average' || amount >= 10) {
		return 3;
	}
	if (label === 'low' || amount >= 3) {
		return 2;
	}
	return 1;
}

function createMonsterDensityMarkerLayer(worldMapData) {
	const markerLayer = document.createElement('div');
	markerLayer.className = 'navigation-monster-density-layer';

	if (getRouteTargetType() !== 'MOB' || !_navigationRoute || !_navigationRoute.targetSpawns) {
		return markerLayer;
	}

	const bestByMap = {};
	for (let i = 0; i < _navigationRoute.targetSpawns.length; i++) {
		const spawn = _navigationRoute.targetSpawns[i];
		const mapId = normalizeWorldMapName(spawn && spawn.mapName);
		if (!mapId) {
			continue;
		}

		const amount = Number(spawn.amount) || 0;
		if (!bestByMap[mapId] || amount > bestByMap[mapId].amount) {
			bestByMap[mapId] = {
				mapName: mapId,
				amount: amount,
				rateLabel: spawn.rateLabel || ''
			};
		}
	}

	const mapIds = Object.keys(bestByMap);
	for (let i = 0; i < mapIds.length; i++) {
		const spawn = bestByMap[mapIds[i]];
		const section = getWorldMapSectionById(worldMapData, spawn.mapName);
		if (!section) {
			continue;
		}

		const marker = document.createElement('div');
		const density = getMonsterDensityIndex(spawn.amount, spawn.rateLabel);
		marker.className = 'navigation-monster-density-marker density-' + density;
		marker.title = (spawn.rateLabel || '') + (spawn.amount ? ' [' + spawn.amount + ']' : '');
		setRouteTileRectByCenter(marker, getSectionCenter(section), 64);
		markerLayer.appendChild(marker);
	}

	return markerLayer;
}

function createNpcSearchMarkerLayer(worldMapData) {
	const markerLayer = document.createElement('div');
	markerLayer.className = 'navigation-npc-search-layer';

	if (
		getRouteTargetType() !== 'NPC' ||
		!_navigationRoute ||
		!Array.isArray(_navigationRoute.targetEntries) ||
		!_navigationRoute.targetEntries.length
	) {
		return markerLayer;
	}

	const seen = {};
	for (let i = 0; i < _navigationRoute.targetEntries.length; i++) {
		const entry = _navigationRoute.targetEntries[i];
		const mapId = normalizeWorldMapName(entry && entry.mapName);
		if (!mapId || seen[mapId]) {
			continue;
		}
		seen[mapId] = true;
		const section = getWorldMapSectionById(worldMapData, mapId);
		if (!section) {
			continue;
		}
		const marker = document.createElement('div');
		marker.className = 'navigation-npc-search-marker';
		marker.title = _navigationRoute.targetName || mapId;
		setRouteTileRectByCenter(marker, getSectionCenter(section), 64);
		markerLayer.appendChild(marker);
	}

	return markerLayer;
}

function createRouteMarkerLayer(visibleRoute) {
	const markerLayer = document.createElement('div');
	markerLayer.className = 'navigation-route-marker-layer';

	if (!visibleRoute.length) {
		return markerLayer;
	}

	const startItem = visibleRoute[0];
	const endItem = visibleRoute[visibleRoute.length - 1];

	if (startItem && startItem.section) {
		const startMarker = document.createElement('div');
		startMarker.className = 'navigation-route-start-marker';
		setRouteTileRectByCenter(startMarker, startItem.center, 64);

		const startIcon = document.createElement('span');
		startIcon.className = 'navigation-route-start-icon';
		startMarker.appendChild(startIcon);
		markerLayer.appendChild(startMarker);
	}

	if (endItem && endItem.section) {
		const endMarker = document.createElement('div');
		endMarker.className = 'navigation-route-end-marker';
		setRouteTileRectByCenter(endMarker, endItem.center, 64);

		const endIcon = document.createElement('span');
		endIcon.className = 'navigation-route-end-icon';
		endMarker.appendChild(endIcon);

		const endCheck = document.createElement('span');
		endCheck.className = 'navigation-route-end-check';
		endMarker.appendChild(endCheck);

		markerLayer.appendChild(endMarker);
	}

	return markerLayer;
}

/**
 * Draw the official-style route overlay on the large world map.
 */
function renderNavigationRouteOverlay(mapView, worldMapData) {
	const root = WorldMap.getRoot();
	mapView = mapView || root.querySelector('.worldmap .map-view');
	worldMapData = worldMapData || _activeWorldMapData;

	if (!_navigationRoute && getNavigationRoute()) {
		const savedRoute = getNavigationRoute();
		_navigationRoute = savedRoute.active ? savedRoute : null;
	}

	if (!mapView) {
		return;
	}

	const oldOverlay = mapView.querySelector('.navigation-route-overlay');
	if (oldOverlay) {
		oldOverlay.remove();
	}

	const hasMonsterMarkers = !!(
		_navigationRoute &&
		getRouteTargetType() === 'MOB' &&
		Array.isArray(_navigationRoute.targetSpawns) &&
		_navigationRoute.targetSpawns.length
	);
	const hasNpcMarkers = !!(
		_navigationRoute &&
		getRouteTargetType() === 'NPC' &&
		Array.isArray(_navigationRoute.targetEntries) &&
		_navigationRoute.targetEntries.length
	);
	const hasRouteMaps = !!(
		_navigationRoute &&
		Array.isArray(_navigationRoute.routeMaps) &&
		_navigationRoute.routeMaps.length
	);

	if (!_navigationRoute || !worldMapData || (!hasRouteMaps && !hasMonsterMarkers && !hasNpcMarkers)) {
		return;
	}

	const visibleRoute = [];
	const seen = {};
	for (let i = 0; i < _navigationRoute.routeMaps.length; i++) {
		const mapId = normalizeWorldMapName(_navigationRoute.routeMaps[i]);
		if (seen[mapId]) {
			continue;
		}
		seen[mapId] = true;

		const section = getWorldMapSectionById(worldMapData, mapId);
		if (!section) {
			continue;
		}

		visibleRoute.push({
			mapId: mapId,
			section: section,
			center: getSectionCenter(section)
		});
	}

	if (!visibleRoute.length && !hasMonsterMarkers && !hasNpcMarkers) {
		return;
	}

	const overlay = document.createElement('div');
	overlay.className = 'navigation-route-overlay official-route-style';
	applyWorldRouteIconVariables(overlay);
	requestWorldRouteIcons(overlay);
	requestWorldMonsterDensityIcons(overlay);

	const cellLayer = document.createElement('div');
	cellLayer.className = 'navigation-route-cell-layer';
	overlay.appendChild(cellLayer);

	for (let i = 0; i < visibleRoute.length; i++) {
		const item = visibleRoute[i];
		const cell = document.createElement('div');
		cell.className = getRouteCellClassName(i, visibleRoute.length, item);
		setRouteTileRectByCenter(cell, item.center, 64);
		cellLayer.appendChild(cell);
	}

	if (visibleRoute.length >= 2) {
		const svg = createRouteSvgElement('svg');
		svg.setAttribute('viewBox', `0 0 ${C_BASEWIDTH} ${C_BASEHEIGHT}`);
		svg.setAttribute('preserveAspectRatio', 'none');
		svg.classList.add('navigation-route-svg');

		const points = visibleRoute.map(item => `${item.center.x},${item.center.y}`).join(' ');

		const pathShadow = createRouteSvgElement('polyline');
		pathShadow.setAttribute('points', points);
		pathShadow.classList.add('navigation-route-line-shadow');
		svg.appendChild(pathShadow);

		const pathLine = createRouteSvgElement('polyline');
		pathLine.setAttribute('points', points);
		pathLine.classList.add('navigation-route-line');
		svg.appendChild(pathLine);

		overlay.appendChild(svg);
	}

	overlay.appendChild(createMonsterDensityMarkerLayer(worldMapData));
	overlay.appendChild(createNpcSearchMarkerLayer(worldMapData));
	if (visibleRoute.length) {
		overlay.appendChild(createRouteMarkerLayer(visibleRoute));
	}
	mapView.appendChild(overlay);
}

/**
 * Render a pulsing "YOU" location marker above all dungeon badges and overlays.
 */
function renderPlayerLocationPin(mapView, matched) {
	if (!mapView) return;
	const existing = mapView.querySelector('.wm-player-pin');
	if (existing) existing.remove();
	if (!matched || !matched.section) return;

	const center = getSectionCenter(matched.section);
	const pin = document.createElement('div');
	pin.className = 'wm-player-pin';
	pin.style.left = `${(center.x / C_BASEWIDTH) * 100}%`;
	pin.style.top = `${(center.y / C_BASEHEIGHT) * 100}%`;

	const pulse = document.createElement('span');
	pulse.className = 'wm-player-pulse';

	const dot = document.createElement('span');
	dot.className = 'wm-player-dot';

	const tag = document.createElement('span');
	tag.className = 'wm-player-tag';
	const mapInfo = DB.getMapInfo(matched.rawMap + '.rsw');
	const shortLabel = matched.exact
		? 'YOU'
		: `YOU · ${(mapInfo && mapInfo.displayName) || matched.rawMap}`;
	tag.textContent = shortLabel;

	pin.appendChild(pulse);
	pin.appendChild(dot);
	pin.appendChild(tag);
	mapView.appendChild(pin);
}

/**
 * When worldmap container is mouse over
 * @param {*} e
 */
function onWorldMapMouseOver(e) {
	const section = e.target.closest('.section');
	if (!section || section === _hoveredSection) return;
	_hoveredSection = section;
	showTooltip(section);
	const mapView = section.closest('.map-view');
	if (mapView) {
		renderWorldMapServiceOverlay({
			mapView,
			hoveredMapId: section.id,
			sections: _activeWorldMapData?.maps || [],
			getTownInfo: mapId => DB.getTownInfo(mapId),
			isVisible: mapSection => isSectionEnabled(mapSection),
			renderKafraSprite: canvas => Navigation.renderNpcSprite(canvas, 117),
			airplaneSrc: `${DB.INTERFACE_PATH}worldview_interface/wv_airplen32.bmp`,
			loadAsset: (path, onLoad) => Client.loadFile(path, onLoad)
		});
	}
}

/**
 * When worldmap container is mouse out
 * @param {*} e
 */
function onWorldMapMouseOut(e) {
	if (!_hoveredSection) return;
	if (_hoveredSection.contains(e.relatedTarget)) return;
	clearWorldMapServiceState();
	hideTooltip();
}

/**
 * Show tooltip
 * @param {*} section
 */
function showTooltip(section) {
	const root = WorldMap.getRoot();
	const tooltip = root.querySelector('#map-tooltip');
	if (!tooltip) return;

	const displayName = section.getAttribute('data-displayname') || '';
	tooltip.querySelector('.tooltip-mapname').textContent = displayName;
	tooltip.querySelector('.tooltip-mapid').textContent = section.id;

	const tooltipImg = tooltip.querySelector('.tooltip-img');
	tooltipImg.style.backgroundImage = '';

	const monsters = WorldMap.showLVLMode ? DB.getNavigationMapMonsters(section.id) : [];
	renderWorldMapMonsterPanel(tooltip, monsters, WorldMap.showLVLMode);

	// position tooltip
	const rect = section.getBoundingClientRect();
	tooltip.style.display = 'flex';
	tooltip.style.left = rect.right + 10 + 'px';
	tooltip.style.top = rect.top + 'px';

	// adjust if tooltip is out of screen
	const tooltipRect = tooltip.getBoundingClientRect();
	if (tooltipRect.right > window.innerWidth) {
		tooltip.style.left = rect.left - tooltipRect.width - 10 + 'px';
	}
	if (tooltipRect.bottom > window.innerHeight) {
		tooltip.style.top = Math.max(5, window.innerHeight - tooltipRect.height - 10) + 'px';
	}
	if (tooltip.getBoundingClientRect().left < 0) {
		tooltip.style.left = '5px';
	}

	// load map image asset and render it
	Client.loadFile(`${DB.INTERFACE_PATH}map/${section.id}.bmp`, data => {
		if (_hoveredSection === section) {
			tooltipImg.style.backgroundImage = `url(${data})`;
		}
	});
}

/**
 * Hide tooltip
 */
function hideTooltip() {
	const root = WorldMap.getRoot();
	const tooltip = root.querySelector('#map-tooltip');
	if (tooltip) {
		tooltip.style.display = 'none';
	}
}

/**
 * Remove all hover-only service visuals and reset delegated hover state.
 */
function clearWorldMapServiceState() {
	const root = WorldMap.getRoot();
	const mapView = root?.querySelector?.('.map-view');
	_hoveredSection = null;
	clearWorldMapServiceOverlay(mapView);
}

/**
 * Create the .worldmap container and loop through all the maps
 * and render them to the container.
 *
 * @param {WorldMap} map world map data
 * @param {string} imgData world map image data as a base64
 */
function createWorldMapView(map, imgData) {
	clearWorldMapServiceState();
	_activeWorldMapData = map;
	const root = WorldMap.getRoot();
	const container = root.querySelector('.map .content');
	const worldmap = document.createElement('div');
	const currentMapRaw = String((MapRenderer && MapRenderer.currentMap) || '');
	const matchedCurrent = findCurrentMapSection(map, currentMapRaw);
	const matchedSectionId = matchedCurrent && matchedCurrent.section ? normalizeWorldMapName(matchedCurrent.section.id) : '';

	worldmap.className = 'worldmap' + (WorldMap.showLVLMode ? ' show-lvls' : '');

	// set loaded worldmap background image
	const mapView = document.createElement('div');
	mapView.id = map.id;
	mapView.className = 'map-view';
	mapView.style.backgroundImage = `url(${imgData})`;
	mapView.setAttribute('data-name', map.name);
	worldmap.appendChild(mapView);

	const dgMapPositions = {};
	for (const section of map.maps) {
		if (section.type !== undefined && section.type === 1) {
			dgMapPositions[section.index] = {
				W: section.width,
				H: section.height,
				x: section.left + section.width / 2,
				y: section.top + section.height / 2
			};
		}
	}
	const renderedDungeonPos = new Set();

	for (const section of map.maps) {
		if (isSectionEnabled(section)) {
			const el = document.createElement('div');
			const el_mapid = document.createElement('div');
			const el_mapname = document.createElement('div');

			el.id = section.id;

			let sectionType = section.type !== undefined ? section.type : 0;

			// connected dungeons logic
			if (sectionType === 0 && dgMapPositions[section.index]) {
				const parentPos = dgMapPositions[section.index];

				const childW = section.width;
				const childH = section.height;
				const childPos = {
					x: section.left + childW / 2,
					y: section.top + childH / 2
				};

				const parentW = parentPos.W;
				const parentH = parentPos.H;

				const deltaX = childPos.x - parentPos.x;
				const deltaY = childPos.y - parentPos.y;
				const fullLength = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
				const angleRad = Math.atan2(deltaY, deltaX);

				const getRadius = (w, h, rad) => {
					const absCos = Math.abs(Math.cos(rad));
					const absSin = Math.abs(Math.sin(rad));
					return w * absSin <= h * absCos ? w / (2 * absCos) : h / (2 * absSin);
				};

				const startOffset = getRadius(parentW, parentH, angleRad);
				const endOffset = getRadius(childW, childH, angleRad);

				if (fullLength > startOffset + endOffset) {
					const newLength = fullLength - startOffset - endOffset;

					const startX = parentPos.x + Math.cos(angleRad) * startOffset;
					const startY = parentPos.y + Math.sin(angleRad) * startOffset;

					const line = document.createElement('div');
					line.className = 'connector-line';

					line.style.left = `${(startX / C_BASEWIDTH) * 100}%`;
					line.style.top = `${(startY / C_BASEHEIGHT) * 100}%`;
					line.style.width = `${(newLength / C_BASEWIDTH) * 100}%`;

					const angleDeg = (angleRad * 180) / Math.PI;
					line.style.transform = `rotate(${angleDeg}deg)`;
					line.style.transformOrigin = '0% 50%';

					mapView.appendChild(line);
				}
				sectionType = 1;
			}
			// -----------------------

			let className = 'section';
			const normSecId = normalizeWorldMapName(section.id);
			if (matchedSectionId && normSecId === matchedSectionId) {
				className += ' currentmap';
			}
			if (_partyMembersByMap[section.id] || _partyMembersByMap[normSecId]) {
				className += ' membersonmap';
			}

			if (sectionType === 1) {
				const posKey = section.left + '_' + section.top;

				if (renderedDungeonPos.has(posKey)) {
					className += ' is-dungeon-stacked';
				} else {
					className += ' is-dungeon';
					renderedDungeonPos.add(posKey);
				}
			}

			el.className = className;

			el.style.top = `${(section.top / C_BASEHEIGHT) * 100}%`;
			el.style.left = `${(section.left / C_BASEWIDTH) * 100}%`;
			el.style.width = `${(section.width / C_BASEWIDTH) * 100}%`;
			el.style.height = `${(section.height / C_BASEHEIGHT) * 100}%`;

			el_mapname.className = 'mapname';
			el_mapname.innerHTML = section.name;

			const el_displayname = document.createElement('div');
			el_displayname.className = 'displayname';
			if (sectionType === 1) {
				const name = section.name.replace(' 1', '').trim();
				el_displayname.innerHTML = name;
				el.setAttribute('data-displayname', name);
			} else {
				const mapInfo = DB.getMapInfo(section.id + '.rsw');
				const mapName = mapInfo ? mapInfo.displayName : '';
				el_displayname.innerHTML = mapName;
				el.setAttribute('data-displayname', mapName);
			}

			el_mapid.className = 'mapid';
			el_mapid.innerHTML = section.id;

			const monsterLevelRange = createWorldMapMonsterLevelRange(DB.getNavigationMapMonsters(section.id));
			if (monsterLevelRange) {
				el_displayname.appendChild(monsterLevelRange);
			}
			el.appendChild(el_displayname);
			el.appendChild(el_mapname);
			el.appendChild(el_mapid);

			const recommendedLevelBadge = createWorldMapRecommendedLevelBadge(section);
			if (recommendedLevelBadge) el.appendChild(recommendedLevelBadge);

			mapView.appendChild(el);
		}
	}

	worldmap.appendChild(mapView);
	renderNavigationRouteOverlay(mapView, map);
	renderPlayerLocationPin(mapView, matchedCurrent);
	container.innerHTML = '';
	container.appendChild(worldmap);
}

/**
 * Load airplane image and append it to the DOM (.map-view element)
 *
 * @param {HTMLElement} mapView target where to append to
 */
function loadAirplane(mapView) {
	Client.loadFile(DB.INTERFACE_PATH + 'worldview_interface/wv_airplen32.bmp', data => {
		const airplane = document.createElement('img');
		airplane.id = 'midgard-airplane';
		airplane.className = 'airplane';
		airplane.decoding = 'async';
		airplane.src = data;
		setAirplanePosition(airplane);
		mapView.appendChild(airplane);
	});
}

/**
 * Refresh airplane position
 *
 * @param {HTMLElement} airplane optional. if not provided, will use .worldmap #midgard-airplane
 */
function setAirplanePosition(airplane) {
	const root = WorldMap.getRoot();
	const el = airplane || root.querySelector('.worldmap #midgard-airplane');
	if (!el) return;
	el.style.top = '35%';
	el.style.left = '35%';
	el.style.transform = 'rotate(75deg)';
}

function _adjustImageTransparency(img) {
	const canvas = document.createElement('canvas');
	canvas.width = img.width || img.clientWidth;
	canvas.height = img.height || img.clientHeight;

	const ctx = canvas.getContext('2d');
	ctx.drawImage(img, 0, 0);

	const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const n = imgData.data.length;

	for (let i = 0; i < n; i += 4) {
		const red = imgData.data[i];
		const green = imgData.data[i + 1];
		const blue = imgData.data[i + 2];
		if (red === 255 && blue === 255 && green === 0) {
			imgData.data[i + 3] = 0;
		}
	}
	ctx.putImageData(imgData, 0, 0);

	img.decoding = 'async';
	img.src = canvas.toDataURL();
}

/**
 * Apply preferences once append to body
 */
WorldMap.onAppend = function onAppend() {
	if (!_routeListenerAttached) {
		document.addEventListener('roBrowserNavigationRouteChanged', onNavigationRouteChanged);
		_routeListenerAttached = true;
	}

	if (!_preferences.show) {
		this._host.style.display = 'none';
	}

	this.settings = { episode: 98, add: [], remove: [] };
	const conf = Configs.get('worldMapSettings', { episode: 98, add: [], remove: [] });

	if ('episode' in conf) {
		this.settings.episode = conf.episode;
	}

	if ('add' in conf && Array.isArray(conf.add)) {
		this.settings.add = conf.add;
	}

	if ('remove' in conf && Array.isArray(conf.remove)) {
		this.settings.remove = conf.remove;
	}

	console.log('%c[WoldMap] Episode: ', 'color:#007000', this.settings.episode);
	if (this.settings.add.length > 0) {
		console.log('%c[WoldMap] Add Maps: ', 'color:#007000', this.settings.add);
	}
	if (this.settings.remove.length > 0) {
		console.log('%c[WoldMap] Remove Maps: ', 'color:#007000', this.settings.remove);
	}

	setMapList();

	if (this._host.style.display !== 'none') selectMap();

	this._host.style.top = '0px';
	this._host.style.left = '0px';
	this._host.style.zIndex = '1025';
};

WorldMap.onRemove = function onRemove() {
	if (_routeListenerAttached) {
		document.removeEventListener('roBrowserNavigationRouteChanged', onNavigationRouteChanged);
		_routeListenerAttached = false;
	}
	_navigationRoute = null;
	clearWorldMapServiceState();
	hideTooltip();

	_preferences.show = this._host.style.display !== 'none';
	_preferences.y = 0;
	_preferences.x = 0;
	_preferences.width = 0;
	_preferences.height = 0;
	_preferences.save();
};

/**
 * Show/Hide UI
 */
WorldMap.toggle = function toggle() {
	const isVisible = this._host.style.display !== 'none';
	if (isVisible) {
		clearWorldMapServiceState();
		this._host.style.display = 'none';
		hideTooltip();
	} else {
		this._host.style.display = '';
		this._host.style.zIndex = '1025';
		selectMap();
		this.focus();
	}
};

WorldMap.captureKeyEvents = true;

WorldMap.onKeyDown = function onKeyDown(event) {
	if (this.isEditableFocused()) {
		if (event.which === KEYS.ESCAPE || event.key === 'Escape') {
			this.toggle();
			event.stopImmediatePropagation();
			return false;
		}
		event.stopImmediatePropagation();
		return true;
	}

	if ((event.which === KEYS.ESCAPE || event.key === 'Escape') && this._host.style.display !== 'none') {
		this.toggle();
	}
};

/**
 * Process shortcut
 *
 * @param {object} key
 */
WorldMap.onShortCut = function onShortCut(key) {
	switch (key.cmd) {
		case 'TOGGLE':
			this.toggle();
			break;
	}
};

/**
 * Resize UI
 */
WorldMap.onResize = function () {
	resizeMap();
};

/**
 * Update party members on map
 *
 * @param {object} pkt
 */
WorldMap.updatePartyMembers = function updatePartyMembers(pkt) {
	_partyMembersByMap = {};
	pkt.groupInfo.forEach(member => {
		if (member.AID !== Session.AID && member.state === 0) {
			const mapId = normalizeWorldMapName(member.mapName);
			if (!_partyMembersByMap[mapId]) {
				_partyMembersByMap[mapId] = [];
			}
			_partyMembersByMap[mapId].push({ AID: member.AID, Name: member.characterName });
		}
	});

	showPartyMembers();
};

/**
 * Forget a member who left the party, or the whole party when it is us
 *
 * @param {number} AID
 */
WorldMap.removePartyMember = function removePartyMember(AID) {
	if (AID === Session.AID) {
		_partyMembersByMap = {};
	} else {
		for (const mapId of Object.keys(_partyMembersByMap)) {
			_partyMembersByMap[mapId] = _partyMembersByMap[mapId].filter(member => member.AID !== AID);
			if (!_partyMembersByMap[mapId].length) {
				delete _partyMembersByMap[mapId];
			}
		}
	}
	showPartyMembers();
};

/**
 * Mark the built sections that have party members on them
 */
function showPartyMembers() {
	const root = WorldMap.getRoot();
	root.querySelectorAll('.worldmap .section').forEach(el => el.classList.remove('membersonmap'));
	for (const mapId of Object.keys(_partyMembersByMap)) {
		const el = root.querySelector('.worldmap .section#' + CSS.escape(mapId));
		if (el) el.classList.add('membersonmap');
	}
}

/**
 * Toggle all maps
 */
function onToggleMaps() {
	const root = WorldMap.getRoot();
	if (WorldMap.showAllMaps) {
		root.querySelectorAll('.worldmap .section').forEach(el => el.classList.remove('allmapvisible'));
		WorldMap.showAllMaps = false;
	} else {
		root.querySelectorAll('.worldmap .section').forEach(el => el.classList.add('allmapvisible'));
		WorldMap.showAllMaps = true;
	}
}

/**
 * Show Monster level range
 */
function onShowLVL() {
	WorldMap.showLVLMode = !WorldMap.showLVLMode;
	const root = WorldMap.getRoot();

	Client.loadFile(DB.INTERFACE_PATH + 'checkbox_' + (WorldMap.showLVLMode ? '1' : '0') + '.bmp', function (data) {
		const btn = root.querySelector('.showlvl');
		if (btn) btn.style.backgroundImage = 'url(' + data + ')';
	});

	const worldmapEl = root.querySelector('.worldmap');
	if (worldmapEl) {
		if (!WorldMap.showLVLMode) {
			worldmapEl.classList.remove('show-lvls');
		} else {
			worldmapEl.classList.add('show-lvls');
		}
	}

	if (_hoveredSection) {
		showTooltip(_hoveredSection);
	}
}

/**
 * Stop event propagation
 * @param {object} event
 */
function stopPropagation(event) {
	event.stopImmediatePropagation();
	return false;
}

/**
 * Closing window
 */
function onClose() {
	clearWorldMapServiceState();
	hideTooltip();
	WorldMap._host.style.display = 'none';
}

WorldMap.mouseMode = GUIComponent.MouseMode.STOP;

/**
 * Create component and export it
 */
export default UIManager.addComponent(WorldMap);