/**
 * UI/Components/GraphicsOption/GraphicsOption.js
 *
 * Manage Graphics details
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault, AoShinHo
 */

import FPS from 'UI/Components/FPS/FPS.js';
import Configs from 'Core/Configs.js';
import Context from 'Core/Context.js';
import Preferences from 'Core/Preferences.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './GraphicsOption.html?raw';
import cssText from './GraphicsOption.css?raw';
import MemoryManager from 'Core/MemoryManager.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';
import ThemeManager from 'UI/ThemeManager.js';

/**
 * Create Component
 */
const GraphicsOption = new GUIComponent('GraphicsOption', cssText);

/**
 * @var {Preferences} Graphics
 */
const _preferences = Preferences.get(
	'GraphicsOption',
	{
		x: 300,
		y: 120
	},
	1.1
);

/**
 * Fallback preferences for Greymap (works even on Login Screen before plugin hooks run)
 */
const _greyMapFallback = Preferences.get(
	'GreyMap',
	{
		enabled: false,
		hideProps: true,
		showGrid: true
	},
	1.0
);

function getGreyMapState() {
	if (window.ROGreyMap && typeof window.ROGreyMap.getState === 'function') {
		return window.ROGreyMap.getState();
	}
	return {
		enabled: !!_greyMapFallback.enabled,
		hideProps: !!_greyMapFallback.hideProps,
		showGrid: !!_greyMapFallback.showGrid
	};
}

function updateGreyMapState(patch) {
	if (typeof patch.enabled === 'boolean' && typeof SafariSafeMode.syncGreyMapFlag === 'function') {
		SafariSafeMode.syncGreyMapFlag(patch.enabled);
	}
	if (window.ROGreyMap && typeof window.ROGreyMap.setState === 'function') {
		return window.ROGreyMap.setState(patch);
	}
	Object.assign(_greyMapFallback, patch);
	_greyMapFallback.save();
	return getGreyMapState();
}

/**
 * Built-in quick presets
 */
const PRESETS = {
	classic: {
		quality: 100,
		fpslimit: 60,
		pixelPerfectSprites: true,
		performanceMode: false,
		bloom: false,
		blur: false,
		casEnabled: false,
		fxaaEnabled: false,
		cartoonEnabled: false,
		vibranceEnabled: false,
		occluderFade: 'alpha'
	},
	vivid: {
		quality: 100,
		fpslimit: 60,
		pixelPerfectSprites: true,
		performanceMode: false,
		bloom: false,
		blur: false,
		casEnabled: false,
		fxaaEnabled: false,
		cartoonEnabled: false,
		vibranceEnabled: true,
		vibrance: 0.2,
		occluderFade: 'alpha'
	},
	performance: {
		quality: 75,
		fpslimit: 60,
		pixelPerfectSprites: true,
		performanceMode: true,
		viewArea: 10,
		bloom: false,
		blur: false,
		casEnabled: false,
		fxaaEnabled: false,
		cartoonEnabled: false,
		vibranceEnabled: false,
		occluderFade: 'dither'
	},
	verylow: {
		quality: 25,
		fpslimit: 30,
		pixelPerfectSprites: true,
		performanceMode: true,
		viewArea: 6,
		bloom: false,
		blur: false,
		casEnabled: false,
		fxaaEnabled: false,
		cartoonEnabled: false,
		vibranceEnabled: false,
		occluderFade: 'dither'
	}
};

/**
 * Render HTML
 */
GraphicsOption.render = () => htmlText;

/**
 * Reload cached .spr textures safely (no-op if WebGL context isn't initialized yet)
 */
function reloadSpriteTextures() {
	const gl = Renderer.getContext();
	if (!gl) {
		return;
	}
	const sprFiles = MemoryManager.search(/\.spr$/i);
	for (let i = 0; i < sprFiles.length; i++) {
		MemoryManager.remove(gl, sprFiles[i]);
	}
}

/**
 * Update all value badges and disabled sub-control states
 */
function syncVisualState(root) {
	if (!root) {
		return;
	}

	const setText = (selector, text) => {
		const el = root.querySelector(selector);
		if (el) el.textContent = text;
	};

	const numVal = (selector, fallback) => {
		const el = root.querySelector(selector);
		return el ? parseFloat(el.value) : fallback;
	};

	setText('.val-details', `${Math.round(numVal('.details', GraphicsSettings.quality))}%`);
	setText('.val-view-area', `${Math.round(numVal('.view-area', GraphicsSettings.viewArea))}`);
	setText('.val-occluder-opacity', numVal('.occluderFadeOpacity', GraphicsSettings.occluderFadeOpacity).toFixed(2));
	setText('.val-occluder-radius', numVal('.occluderFadeRadius', GraphicsSettings.occluderFadeRadius).toFixed(1));
	setText('.val-vibrance', numVal('.vibrance', GraphicsSettings.vibrance).toFixed(2));
	setText('.val-bloom', numVal('.bloom-intensity', GraphicsSettings.bloomIntensity).toFixed(2));
	setText('.val-cas-contrast', numVal('.casContrast', GraphicsSettings.casContrast).toFixed(2));
	setText('.val-cas-sharpening', numVal('.casSharpening', GraphicsSettings.casSharpening).toFixed(2));
	setText('.val-fxaa-subpix', numVal('.fxaaSubpix', GraphicsSettings.fxaaSubpix).toFixed(2));
	setText('.val-fxaa-edge', numVal('.fxaaEdgeThreshold', GraphicsSettings.fxaaEdgeThreshold).toFixed(2));
	setText('.val-blur-intensity', numVal('.blur-intensity', GraphicsSettings.blurIntensity).toFixed(1));
	setText('.val-blur-area', `${Math.round(numVal('.blur-area', GraphicsSettings.blurArea))}`);
	setText('.val-cartoon-power', numVal('.cartoonPower', GraphicsSettings.cartoonPower).toFixed(1));
	setText('.val-cartoon-slope', numVal('.cartoonEdgeSlope', GraphicsSettings.cartoonEdgeSlope).toFixed(1));

	const toggleGroup = (groupName, isEnabled) => {
		const card = root.querySelector(`[data-group="${groupName}"]`);
		if (card) {
			card.classList.toggle('is-disabled', !isEnabled);
		}
	};

	toggleGroup('greymap', getGreyMapState().enabled);
	toggleGroup('performanceMode', !!GraphicsSettings.performanceMode);
	toggleGroup('occluderFade', GraphicsSettings.occluderFade !== 'off');
	toggleGroup('vibrance', !!GraphicsSettings.vibranceEnabled);
	toggleGroup('bloom', !!GraphicsSettings.bloom);
	toggleGroup('cas', !!GraphicsSettings.casEnabled);
	toggleGroup('fxaa', !!GraphicsSettings.fxaaEnabled);
	toggleGroup('blur', !!GraphicsSettings.blur);
	toggleGroup('cartoon', !!GraphicsSettings.cartoonEnabled);

	// Highlight matching preset pill
	root.querySelectorAll('.preset-btn').forEach(btn => {
		const preset = PRESETS[btn.dataset.preset];
		const matches =
			preset &&
			Object.keys(preset).every(key => GraphicsSettings[key] === preset[key]);
		btn.classList.toggle('active', !!matches);
	});
}

/**
 * Clamp window inside current viewport (important on mobile / login screen)
 */
function clampWindowToViewport(host) {
	if (!host) {
		return;
	}
	requestAnimationFrame(() => {
		const rect = host.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) {
			return;
		}
		let left = parseInt(host.style.left, 10);
		let top = parseInt(host.style.top, 10);
		if (Number.isNaN(left)) left = (window.innerWidth - rect.width) / 2;
		if (Number.isNaN(top)) top = (window.innerHeight - rect.height) / 2;

		left = Math.max(8, Math.min(left, window.innerWidth - rect.width - 8));
		top = Math.max(8, Math.min(top, window.innerHeight - rect.height - 8));

		host.style.left = `${left}px`;
		host.style.top = `${top}px`;
	});
}

/**
 * Initialize UI
 */
GraphicsOption.init = function init() {
	const root = this.getRoot();

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => {
			e.stopImmediatePropagation();
		});
		closeBtn.addEventListener('pointerdown', e => {
			e.stopImmediatePropagation();
		});
		closeBtn.addEventListener('click', () => {
			GraphicsOption.remove();
		});
	}

	root.querySelectorAll('.tab-button').forEach(btn => {
		btn.addEventListener('click', onTabSwitch);
	});

	root.querySelectorAll('.preset-btn').forEach(btn => {
		btn.addEventListener('click', onApplyPreset);
	});

	const syncThemeButtons = r => {
		if (!r) return;
		const cur = ThemeManager.getTheme();
		r.querySelectorAll('.theme-opt-btn').forEach(b => {
			b.classList.toggle('is-active', b.dataset.theme === cur);
		});
		const badge = r.querySelector('.val-ui-theme');
		if (badge) {
			badge.textContent = cur === ThemeManager.THEMES.MINIMAL_SVG ? 'Minimal SVG' : 'Light Blue';
		}
	};
	GraphicsOption._syncThemeButtons = syncThemeButtons;

	root.querySelectorAll('.theme-opt-btn').forEach(btn => {
		btn.addEventListener('click', () => {
			ThemeManager.setTheme(btn.dataset.theme);
			syncThemeButtons(root);
		});
	});

	window.addEventListener('ro:theme-changed', () => {
		syncThemeButtons(GraphicsOption.getRoot());
	});

	const resetBtn = root.querySelector('.reset-button');
	if (resetBtn) {
		resetBtn.addEventListener('click', onResetToDefaults.bind(this));
	}

	const bindChange = (selector, handler) => {
		const el = root.querySelector(selector);
		if (el) el.addEventListener('change', handler);
	};

	const bindLiveSlider = (selector, onInput, onCommit) => {
		const el = root.querySelector(selector);
		if (!el) return;
		el.addEventListener('input', function () {
			if (onInput) onInput.call(this);
			syncVisualState(root);
		});
		el.addEventListener('change', function () {
			if (onCommit) onCommit.call(this);
			syncVisualState(root);
		});
	};

	// Quality slider: live % readout on drag, resize WebGL buffer on release
	bindLiveSlider('.details', null, onUpdateQualityDetails);

	bindChange('.cursor-option', onToggleGameCursor);
	bindChange('.screensize', onUpdateScreenSize);
	bindChange('.fpslimit', onUpdateFPSLimit);
	bindChange('.fps', onToggleFPSDisplay);
	bindChange('.pixel-perfect', onTogglePixelPerfect);

	// Post-Processing toggles
	bindChange('.bloom', onToggleBloom);
	bindChange('.blur', onToggleBlur);
	bindChange('.casEnabled', oncasEnabled);
	bindChange('.fxaaEnabled', onfxaaEnabled);
	bindChange('.vibranceEnabled', onvibranceEnabled);
	bindChange('.cartoonEnabled', oncartoonEnabled);

	// Post-Processing sliders (live preview on drag, save on release)
	bindLiveSlider('.bloom-intensity', onPreviewFloat('bloomIntensity'), onUpdateBloomIntensity);
	bindLiveSlider('.blur-intensity', onPreviewFloat('blurIntensity'), onUpdateBlurIntensity);
	bindLiveSlider('.blur-area', onPreviewFloat('blurArea'), onUpdateBlurArea);
	bindLiveSlider('.casContrast', onPreviewFloat('casContrast'), oncasContrast);
	bindLiveSlider('.casSharpening', onPreviewFloat('casSharpening'), oncasSharpening);
	bindLiveSlider('.fxaaSubpix', onPreviewFloat('fxaaSubpix'), onfxaaSubpix);
	bindLiveSlider('.fxaaEdgeThreshold', onPreviewFloat('fxaaEdgeThreshold'), onfxaaEdgeThreshold);
	bindLiveSlider('.vibrance', onPreviewFloat('vibrance'), onvibrance);
	bindLiveSlider('.cartoonPower', onPreviewFloat('cartoonPower'), oncartoonPower);
	bindLiveSlider('.cartoonEdgeSlope', onPreviewFloat('cartoonEdgeSlope'), oncartoonEdgeSlope);

	// Performance Mode
	bindChange('.performanceMode', onTogglePerformanceMode);
	bindLiveSlider('.view-area', onPreviewInt('viewArea'), onUpdateAreaView);

	// See-through occluders
	bindChange('.occluderFade', onUpdateOccluderFade);
	bindLiveSlider('.occluderFadeOpacity', onPreviewFloat('occluderFadeOpacity'), onUpdateOccluderFadeOpacity);
	bindLiveSlider('.occluderFadeRadius', onPreviewFloat('occluderFadeRadius'), onUpdateOccluderFadeRadius);

	// Greymap Mode
	bindChange('.greymap-enabled', function () {
		updateGreyMapState({ enabled: !!this.checked });
		syncVisualState(root);
	});

	// Safari / Low-Memory toggles
	bindChange('.safari-novideo', function () {
		SafariSafeMode.setNoVideo(!!this.checked);
	});
	bindChange('.safari-nomp3', function () {
		SafariSafeMode.setNoMp3(!!this.checked);
	});
	window.addEventListener('ro:safari-safemode-updated', () => {
		const r = GraphicsOption.getRoot();
		if (!r) return;
		const nv = r.querySelector('.safari-novideo');
		const nm = r.querySelector('.safari-nomp3');
		if (nv) nv.checked = SafariSafeMode.isNoVideoActive();
		if (nm) nm.checked = SafariSafeMode.isNoMp3Active();
	});
	bindChange('.greymap-props', function () {
		updateGreyMapState({ hideProps: !!this.checked });
	});
	bindChange('.greymap-grid', function () {
		updateGreyMapState({ showGrid: !!this.checked });
	});

	window.addEventListener('ro:greymap-updated', () => {
		const r = GraphicsOption.getRoot();
		if (!r) return;
		const gm = getGreyMapState();
		const elEnabled = r.querySelector('.greymap-enabled');
		const elProps = r.querySelector('.greymap-props');
		const elGrid = r.querySelector('.greymap-grid');
		if (elEnabled) elEnabled.checked = gm.enabled;
		if (elProps) elProps.checked = gm.hideProps;
		if (elGrid) elGrid.checked = gm.showGrid;
		syncVisualState(r);
	});

	this.draggable('.titlebar');
};

/**
 * When append the element to html
 */
GraphicsOption.onAppend = function onAppend() {
	this._host.style.top = `${_preferences.y}px`;
	this._host.style.left = `${_preferences.x}px`;

	const root = this.getRoot();

	root.querySelector('.details').value = GraphicsSettings.quality;
	root.querySelector('.screensize').value = GraphicsSettings.screensize;
	root.querySelector('.cursor-option').checked = GraphicsSettings.cursor;
	root.querySelector('.fpslimit').value = GraphicsSettings.fpslimit;
	root.querySelector('.fps').checked =
		typeof FPS.isVisible === 'function'
			? FPS.isVisible()
			: FPS._host
				? FPS._host.style.display !== 'none'
				: false;
	root.querySelector('.pixel-perfect').checked = GraphicsSettings.pixelPerfectSprites;

	// Post-Processing
	root.querySelector('.bloom').checked = GraphicsSettings.bloom;
	root.querySelector('.bloom-intensity').value = GraphicsSettings.bloomIntensity;
	root.querySelector('.blur').checked = GraphicsSettings.blur;
	root.querySelector('.blur-area').value = GraphicsSettings.blurArea;
	root.querySelector('.blur-intensity').value = GraphicsSettings.blurIntensity;
	root.querySelector('.fxaaEnabled').checked = GraphicsSettings.fxaaEnabled;
	root.querySelector('.fxaaSubpix').value = GraphicsSettings.fxaaSubpix;
	root.querySelector('.fxaaEdgeThreshold').value = GraphicsSettings.fxaaEdgeThreshold;
	root.querySelector('.vibranceEnabled').checked = GraphicsSettings.vibranceEnabled;
	root.querySelector('.vibrance').value = GraphicsSettings.vibrance;
	root.querySelector('.casEnabled').checked = GraphicsSettings.casEnabled;
	root.querySelector('.casContrast').value = GraphicsSettings.casContrast;
	root.querySelector('.casSharpening').value = GraphicsSettings.casSharpening;
	root.querySelector('.cartoonEnabled').checked = GraphicsSettings.cartoonEnabled;
	root.querySelector('.cartoonEdgeSlope').value = GraphicsSettings.cartoonEdgeSlope;
	root.querySelector('.cartoonPower').value = GraphicsSettings.cartoonPower;

	// Performance Mode
	root.querySelector('.performanceMode').checked = GraphicsSettings.performanceMode;
	root.querySelector('.view-area').value = GraphicsSettings.viewArea;

	// See-through occluders
	root.querySelector('.occluderFade').value = GraphicsSettings.occluderFade;
	root.querySelector('.occluderFadeOpacity').value = GraphicsSettings.occluderFadeOpacity;
	root.querySelector('.occluderFadeRadius').value = GraphicsSettings.occluderFadeRadius;

	// Greymap Mode
	const gm = getGreyMapState();
	const gmEnabled = root.querySelector('.greymap-enabled');
	const gmProps = root.querySelector('.greymap-props');
	const gmGrid = root.querySelector('.greymap-grid');
	if (gmEnabled) gmEnabled.checked = gm.enabled;
	if (gmProps) gmProps.checked = gm.hideProps;
	if (gmGrid) gmGrid.checked = gm.showGrid;

	const nvEl = root.querySelector('.safari-novideo');
	const nmEl = root.querySelector('.safari-nomp3');
	if (nvEl) nvEl.checked = SafariSafeMode.isNoVideoActive();
	if (nmEl) nmEl.checked = SafariSafeMode.isNoMp3Active();

	if (typeof GraphicsOption._syncThemeButtons === 'function') {
		GraphicsOption._syncThemeButtons(root);
	}
	syncVisualState(root);
	clampWindowToViewport(this._host);
};

/**
 * Once remove, save preferences
 */
GraphicsOption.onRemove = function onRemove() {
	const x = parseInt(this._host.style.left, 10);
	const y = parseInt(this._host.style.top, 10);
	if (!Number.isNaN(x)) _preferences.x = x;
	if (!Number.isNaN(y)) _preferences.y = y;
	_preferences.save();
};

/**
 * Live preview helpers (update shader uniforms without spamming storage)
 */
function onPreviewFloat(prop) {
	return function () {
		GraphicsSettings[prop] = parseFloat(this.value);
	};
}

function onPreviewInt(prop) {
	return function () {
		GraphicsSettings[prop] = parseInt(this.value, 10);
	};
}

/**
 * Apply one-click preset
 */
function onApplyPreset(event) {
	const presetName = event.currentTarget.dataset.preset;
	const preset = PRESETS[presetName];
	if (!preset) {
		return;
	}

	const prevPixelPerfect = GraphicsSettings.pixelPerfectSprites;
	const prevQuality = GraphicsSettings.quality;
	const prevFpsLimit = GraphicsSettings.fpslimit;

	Object.keys(preset).forEach(key => {
		GraphicsSettings[key] = preset[key];
	});
	GraphicsSettings.save();

	if (GraphicsSettings.quality !== prevQuality) {
		Configs.set('quality', GraphicsSettings.quality);
		Renderer.resize();
	}

	if (GraphicsSettings.fpslimit !== prevFpsLimit) {
		applyFPSLimit(GraphicsSettings.fpslimit);
	}

	if (GraphicsSettings.pixelPerfectSprites !== prevPixelPerfect) {
		reloadSpriteTextures();
	}

	if (presetName === 'verylow') {
		updateGreyMapState({ enabled: true, hideProps: true, showGrid: true });
		SafariSafeMode.setNoVideo(true);
		SafariSafeMode.setNoMp3(true);
		SafariSafeMode.setNoSfx(true);
		SafariSafeMode.setNoEffects(true);
	}

	GraphicsOption.onAppend();
}

/**
 * Modify game details to perform faster
 */
function onUpdateQualityDetails() {
	GraphicsSettings.quality = parseInt(this.value, 10);
	GraphicsSettings.save();

	Configs.set('quality', GraphicsSettings.quality);
	Renderer.resize();
}

/**
 * Toggle game cursor
 */
function onToggleGameCursor() {
	GraphicsSettings.cursor = !!this.checked;
	GraphicsSettings.save();

	if (!GraphicsSettings.cursor) {
		document.body.classList.remove('custom-cursor');
	} else {
		document.body.classList.add('custom-cursor');
	}
}

/**
 * Apply FPS limit cleanly
 */
function applyFPSLimit(limit) {
	if (Renderer.frameLimit > 0) {
		clearInterval(Renderer.updateId);
	}

	Renderer.frameLimit = limit;
	Renderer.rendering = false;
	Renderer.render(null);
}

/**
 * Update the fps limit
 */
function onUpdateFPSLimit() {
	GraphicsSettings.fpslimit = parseInt(this.value, 10);
	GraphicsSettings.save();
	applyFPSLimit(GraphicsSettings.fpslimit);
	syncVisualState(GraphicsOption.getRoot());
}

/**
 * Toggle the fps display
 */
function onToggleFPSDisplay() {
	FPS.toggle(!!this.checked);
}

function onTogglePixelPerfect() {
	GraphicsSettings.pixelPerfectSprites = !!this.checked;
	GraphicsSettings.save();
	reloadSpriteTextures();
	syncVisualState(GraphicsOption.getRoot());
}

/**
 * Post-Processing
 */
function onToggleBloom() {
	GraphicsSettings.bloom = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function onUpdateBloomIntensity() {
	GraphicsSettings.bloomIntensity = parseFloat(this.value);
	GraphicsSettings.save();
}

function onToggleBlur() {
	GraphicsSettings.blur = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function onUpdateBlurIntensity() {
	GraphicsSettings.blurIntensity = parseFloat(this.value);
	GraphicsSettings.save();
}

function onUpdateBlurArea() {
	GraphicsSettings.blurArea = parseFloat(this.value);
	GraphicsSettings.save();
}

function oncasEnabled() {
	GraphicsSettings.casEnabled = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function oncasContrast() {
	GraphicsSettings.casContrast = parseFloat(this.value);
	GraphicsSettings.save();
}

function oncasSharpening() {
	GraphicsSettings.casSharpening = parseFloat(this.value);
	GraphicsSettings.save();
}

function onvibranceEnabled() {
	GraphicsSettings.vibranceEnabled = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function onvibrance() {
	GraphicsSettings.vibrance = parseFloat(this.value);
	GraphicsSettings.save();
}

function onfxaaEnabled() {
	GraphicsSettings.fxaaEnabled = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function onfxaaSubpix() {
	GraphicsSettings.fxaaSubpix = parseFloat(this.value);
	GraphicsSettings.save();
}

function onfxaaEdgeThreshold() {
	GraphicsSettings.fxaaEdgeThreshold = parseFloat(this.value);
	GraphicsSettings.save();
}

function oncartoonEnabled() {
	GraphicsSettings.cartoonEnabled = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function oncartoonPower() {
	GraphicsSettings.cartoonPower = parseFloat(this.value);
	GraphicsSettings.save();
}

function oncartoonEdgeSlope() {
	GraphicsSettings.cartoonEdgeSlope = parseFloat(this.value);
	GraphicsSettings.save();
}

/**
 * Performance Mode
 */
function onTogglePerformanceMode() {
	GraphicsSettings.performanceMode = !!this.checked;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

function onUpdateAreaView() {
	GraphicsSettings.viewArea = parseInt(this.value, 10);
	GraphicsSettings.save();
}

/**
 * Resizing window size
 */
function onUpdateScreenSize() {
	const isFullScreen = Context.isFullScreen();

	GraphicsSettings.screensize = this.value;
	GraphicsSettings.save();

	if (GraphicsSettings.screensize === 'full') {
		if (!isFullScreen) {
			Context.requestFullScreen();
		}
		return;
	}

	if (isFullScreen) {
		Context.cancelFullScreen();
	}

	if (Context.Is.POPUP) {
		const size = GraphicsSettings.screensize.split('x');

		if (size[0] != window.innerWidth && size[1] != window.innerHeight) {
			window.resizeTo(size[0], size[1]);
			window.moveTo((screen.availWidth - size[0]) / 2, (screen.availHeight - size[1]) / 2);
		}
	}
}

function onTabSwitch(event) {
	const btn = event.currentTarget;
	const tabName = btn.dataset.tab;
	const root = GraphicsOption.getRoot();

	root.querySelectorAll('.tab-button').forEach(b => {
		b.classList.remove('selected');
	});
	btn.classList.add('selected');

	root.querySelectorAll('.tab-content').forEach(tc => {
		tc.classList.remove('selected');
	});
	const targetTab = root.querySelector('#' + tabName);
	if (targetTab) targetTab.classList.add('selected');

	const panel = root.querySelector('.panel');
	if (panel) panel.scrollTop = 0;
}

/**
 * Select how geometry blocking the view of the player is faded
 */
function onUpdateOccluderFade() {
	GraphicsSettings.occluderFade = this.value;
	GraphicsSettings.save();
	syncVisualState(GraphicsOption.getRoot());
}

/**
 * Remaining opacity of faded geometry
 */
function onUpdateOccluderFadeOpacity() {
	GraphicsSettings.occluderFadeOpacity = parseFloat(this.value);
	GraphicsSettings.save();
}

/**
 * Size (cells) of the faded area around the line of sight
 */
function onUpdateOccluderFadeRadius() {
	GraphicsSettings.occluderFadeRadius = parseFloat(this.value);
	GraphicsSettings.save();
}

function onResetToDefaults() {
	const defaultSettings = GraphicsSettings.defaults;

	Object.keys(defaultSettings).forEach(key => {
		if (Object.prototype.hasOwnProperty.call(defaultSettings, key)) {
			GraphicsSettings[key] = defaultSettings[key];
		}
	});
	GraphicsSettings.save();

	Configs.set('quality', GraphicsSettings.quality);
	Renderer.resize();
	applyFPSLimit(GraphicsSettings.fpslimit);
	document.body.classList.toggle('custom-cursor', !!GraphicsSettings.cursor);
	reloadSpriteTextures();
	updateGreyMapState({ enabled: false, hideProps: true, showGrid: true });

	GraphicsOption.onAppend();
}

GraphicsOption.needFocus = true;
GraphicsOption.mouseMode = GUIComponent.MouseMode.STOP;

/**
 * Create component and export it
 */
export default UIManager.addComponent(GraphicsOption);