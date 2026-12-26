/**
 * UI/SafariSafeMode.js
 *
 * Safari / iOS WebKit Low-Memory & Combat Crash-Prevention Manager (v6.6.2)
 * - Detects Safari (iOS/iPadOS WebKit & macOS Safari; NEVER triggers on Android APK)
 * - Replaces MP4 background videos & animated particle canvases with static images
 * - Auto-applies Ultra-Low graphics on EVERY load (25% quality, 30 FPS cap, culling 6, shaders OFF)
 * - Auto-enables Greymap Mode (flat grey ground, hides heavy trees/props/water)
 * - Blocks MP3 BGM (AudioManager.play) AND WAV combat SFX (SoundManager.play) by default on Safari
 * - Blocks heavy combat visual effects (EffectManager.spam / EffectManager.add) by default on Safari
 * - Runs a periodic 20s MemoryManager sweep on Safari to prevent Jetsam crashes during auto-attack
 */

import Configs from 'Core/Configs.js';
import Preferences from 'Core/Preferences.js';
import MemoryManager from 'Core/MemoryManager.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import AudioSettings from 'Preferences/Audio.js';
import AudioManager from 'Audio/BGM.js';
import SoundManager from 'Audio/SoundManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import Renderer from 'Renderer/Renderer.js';

const STORAGE_KEY = 'ro_safari_safe_v1';
const SAFE_SCHEMA_VER = 2;

const VERY_LOW_GRAPHICS = {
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
};

const NORMAL_MOBILE_GRAPHICS = {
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
};

const _greyMapPrefs = Preferences.get(
	'GreyMap',
	{
		enabled: false,
		hideProps: true,
		showGrid: true
	},
	1.0
);

function detectSafari() {
	try {
		if (typeof navigator === 'undefined') return false;
		const ua = String(navigator.userAgent || '');
		const platform = String(navigator.platform || '');
		const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

		// Never treat official Android APK or Android browsers as Safari
		if (/MobileRAGNAPH-APK|Android/i.test(ua)) {
			return false;
		}
		// All iOS / iPadOS browsers use Apple WebKit (strict Jetsam RAM cap)
		if (/iPhone|iPad|iPod/i.test(ua)) {
			return true;
		}
		// iPadOS 13+ desktop-class Safari reports Macintosh / MacIntel + multi-touch
		if ((platform === 'MacIntel' || /Macintosh/i.test(ua)) && maxTouch > 1) {
			return true;
		}
		// macOS Safari (exclude Chromium/Firefox/Edge/Opera)
		if (/Safari/i.test(ua) && /AppleWebKit/i.test(ua) && !/(Chrome|Chromium|Edg|Firefox|OPR|CriOS|FxiOS)/i.test(ua)) {
			return true;
		}
		return false;
	} catch (_e) {
		return false;
	}
}

const _isSafari = detectSafari();

function loadState() {
	const defaults = {
		initialized: false,
		schemaVer: SAFE_SCHEMA_VER,
		noVideo: _isSafari,
		veryLowGraphics: _isSafari,
		greyMap: _isSafari,
		noMp3: _isSafari,
		noSfx: _isSafari,
		noEffects: _isSafari
	};
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return defaults;
		const parsed = JSON.parse(raw);
		if (!parsed || typeof parsed !== 'object') return defaults;
		const upgraded = (parsed.schemaVer || 1) < SAFE_SCHEMA_VER;
		return {
			initialized: !!parsed.initialized,
			schemaVer: SAFE_SCHEMA_VER,
			noVideo: typeof parsed.noVideo === 'boolean' ? parsed.noVideo : defaults.noVideo,
			veryLowGraphics: typeof parsed.veryLowGraphics === 'boolean' ? parsed.veryLowGraphics : defaults.veryLowGraphics,
			greyMap: typeof parsed.greyMap === 'boolean' ? parsed.greyMap : defaults.greyMap,
			noMp3: typeof parsed.noMp3 === 'boolean' ? parsed.noMp3 : defaults.noMp3,
			// Auto-enable combat SFX & FX guards on Safari when upgrading from v6.6.1 -> v6.6.2
			noSfx: upgraded && _isSafari ? true : typeof parsed.noSfx === 'boolean' ? parsed.noSfx : defaults.noSfx,
			noEffects: upgraded && _isSafari ? true : typeof parsed.noEffects === 'boolean' ? parsed.noEffects : defaults.noEffects
		};
	} catch (_e) {
		return defaults;
	}
}

const _state = loadState();
let _bgmHooked = false;
let _origBgmPlay = null;
let _sfxHooked = false;
let _origSfxPlay = null;
let _fxHooked = false;
let _origFxSpam = null;
let _origFxAdd = null;
let _sweepTimer = null;

function saveState() {
	try {
		_state.schemaVer = SAFE_SCHEMA_VER;
		localStorage.setItem(STORAGE_KEY, JSON.stringify(_state));
	} catch (_e) {}
}

function emitUpdated() {
	try {
		window.dispatchEvent(new CustomEvent('ro:safari-safemode-updated', { detail: getState() }));
	} catch (_e) {}
}

function syncBodyClass() {
	try {
		if (typeof document !== 'undefined' && document.body) {
			document.body.classList.toggle('ro-safari', !!_isSafari);
			document.body.classList.toggle('ro-safari-lowmem', !!(_state.noVideo || _isSafari));
		}
	} catch (_e) {}
}

/**
 * Safari does not support CSS :host-context(), so toggle .is-safari / .is-safari-lowmem
 * directly on the Shadow DOM root wrapper and host element. Never sets .is-safari on Android.
 */
function applyShadowClasses(root) {
	syncBodyClass();
	if (!root) return;
	try {
		const lowMem = !!(_state.noVideo || _isSafari);
		const container =
			(typeof root.querySelector === 'function' &&
				(root.querySelector('#MobileUI') ||
					root.querySelector('#WinLogin') ||
					root.querySelector('#CharSelectV4') ||
					root.querySelector('#MiniMapV2, #minimap, #CashShopIcon, #RodexIcon, #PCGoldTimer, #StatusIcons') ||
					root.querySelector('div[id]') ||
					root.firstElementChild)) ||
			null;
		if (container && container.classList) {
			container.classList.toggle('is-safari', !!_isSafari);
			container.classList.toggle('is-safari-lowmem', lowMem);
		}
		if (root.host && root.host.classList) {
			root.host.classList.toggle('ro-safari', !!_isSafari);
			root.host.classList.toggle('ro-safari-lowmem', lowMem);
		}
	} catch (_e) {}
}

function safeApplyFpsLimit(limit) {
	try {
		if (Renderer && typeof Renderer === 'object') {
			if (Renderer.frameLimit > 0 && Renderer.updateId) {
				clearInterval(Renderer.updateId);
			}
			Renderer.frameLimit = limit;
			if (Renderer.rendering && typeof Renderer.render === 'function') {
				Renderer.rendering = false;
				Renderer.render(null);
			}
		}
	} catch (_e) {}
}

function safeResizeRenderer() {
	try {
		if (Renderer && typeof Renderer.resize === 'function' && Renderer.getContext && Renderer.getContext()) {
			Renderer.resize();
		}
	} catch (_e) {}
}

function applyGraphicsPreset(presetObj) {
	try {
		Object.keys(presetObj).forEach(key => {
			GraphicsSettings[key] = presetObj[key];
		});
		if (typeof GraphicsSettings.save === 'function') {
			GraphicsSettings.save();
		}
		if (typeof Configs.set === 'function') {
			Configs.set('quality', presetObj.quality);
		}
		safeResizeRenderer();
		safeApplyFpsLimit(presetObj.fpslimit);
	} catch (_e) {}
}

function writeIOSGreyMapWorkerFlag(enabled, hideProps = true) {
	if (!_isSafari || typeof indexedDB === 'undefined') return;
	try {
		const req = indexedDB.open('ro_safari_flags', 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains('kv')) {
				db.createObjectStore('kv');
			}
		};
		req.onsuccess = () => {
			try {
				const db = req.result;
				const tx = db.transaction('kv', 'readwrite');
				tx.objectStore('kv').put({ enabled: !!enabled, hideProps: !!hideProps }, 'greymap');
				tx.oncomplete = () => db.close();
				tx.onerror = () => db.close();
			} catch (_err) {}
		};
	} catch (_e) {}
}

function applyGreyMap(enabled) {
	const patch = enabled
		? { enabled: true, hideProps: true, showGrid: true }
		: { enabled: false };
	writeIOSGreyMapWorkerFlag(!!enabled, true);
	try {
		if (window.ROGreyMap && typeof window.ROGreyMap.setState === 'function') {
			window.ROGreyMap.setState(patch);
		} else {
			Object.assign(_greyMapPrefs, patch);
			if (typeof _greyMapPrefs.save === 'function') {
				_greyMapPrefs.save();
			}
			window.dispatchEvent(new CustomEvent('ro:greymap-updated'));
		}
	} catch (_e) {}
}

function syncGreyMapFlag(enabled) {
	const next = !!enabled;
	if (_state.greyMap !== next) {
		_state.greyMap = next;
		_state.initialized = true;
		saveState();
		emitUpdated();
	}
	writeIOSGreyMapWorkerFlag(next, true);
}

function installBgmMp3Guard() {
	if (_bgmHooked || !AudioManager) return;
	try {
		if (typeof AudioManager.play === 'function') {
			_origBgmPlay = AudioManager.play.bind(AudioManager);
			AudioManager.play = function guardedBgmPlay(filename, stop) {
				if (_state.noMp3) {
					if (filename) {
						AudioManager.filename = filename;
					}
					return;
				}
				return _origBgmPlay(filename, stop);
			};
			_bgmHooked = true;
		}
	} catch (_e) {}
}

function installSfxWavGuard() {
	if (_sfxHooked || !SoundManager) return;
	try {
		if (typeof SoundManager.play === 'function') {
			_origSfxPlay = SoundManager.play.bind(SoundManager);
			SoundManager.play = function guardedSfxPlay() {
				if (_state.noSfx) {
					return;
				}
				return _origSfxPlay.apply(SoundManager, arguments);
			};
			_sfxHooked = true;
		}
	} catch (_e) {}
}

function installCombatEffectsGuard() {
	if (_fxHooked || !EffectManager) return;
	try {
		if (typeof EffectManager.spam === 'function') {
			_origFxSpam = EffectManager.spam.bind(EffectManager);
			EffectManager.spam = function guardedEffectSpam() {
				if (_state.noEffects) {
					return;
				}
				return _origFxSpam.apply(EffectManager, arguments);
			};
		}
		if (typeof EffectManager.add === 'function') {
			_origFxAdd = EffectManager.add.bind(EffectManager);
			EffectManager.add = function guardedEffectAdd() {
				if (_state.noEffects) {
					return;
				}
				return _origFxAdd.apply(EffectManager, arguments);
			};
		}
		_fxHooked = true;
	} catch (_e) {}
}

function applyNoMp3(disabled, resumeIfEnabled = false) {
	installBgmMp3Guard();
	try {
		if (AudioSettings && AudioSettings.BGM) {
			AudioSettings.BGM.play = !disabled;
			if (typeof AudioSettings.save === 'function') {
				AudioSettings.save();
			}
		}
		if (disabled) {
			if (AudioManager && typeof AudioManager.stop === 'function') {
				AudioManager.stop();
			}
		} else if (resumeIfEnabled && AudioManager && AudioManager.filename && typeof AudioManager.play === 'function') {
			AudioManager.play(AudioManager.filename);
			if (typeof AudioManager.setVolume === 'function' && AudioSettings && AudioSettings.BGM) {
				AudioManager.setVolume(AudioSettings.BGM.volume);
			}
		}
	} catch (_e) {}
}

function applyNoSfx(disabled) {
	installSfxWavGuard();
	try {
		if (AudioSettings && AudioSettings.Sound) {
			AudioSettings.Sound.play = !disabled;
			if (typeof AudioSettings.save === 'function') {
				AudioSettings.save();
			}
		}
		if (disabled && SoundManager && typeof SoundManager.stop === 'function') {
			SoundManager.stop();
		}
	} catch (_e) {}
}

function applyNoEffects(disabled) {
	installCombatEffectsGuard();
	try {
		if (disabled) {
			const gl = Renderer && typeof Renderer.getContext === 'function' ? Renderer.getContext() : null;
			if (gl && EffectManager && typeof EffectManager.free === 'function') {
				EffectManager.free(gl);
			}
		}
	} catch (_e) {}
}

/**
 * Aggressively evict idle audio/effect/old sprite assets from MemoryManager on Safari
 * so 4 GB iOS devices do not accumulate RAM during prolonged auto-attack sessions.
 */
function sweepMemoryNow() {
	if (!_isSafari && !_state.veryLowGraphics) return;
	try {
		const gl = Renderer && typeof Renderer.getContext === 'function' ? Renderer.getContext() : null;
		if (!MemoryManager) return;

		if (typeof MemoryManager.prune === 'function') {
			// Evict resources idle > 25s and cap cache at 160 entries without corrupting _lastCheckTick
			MemoryManager.prune(gl, 25000, 160);
		}

		if (typeof MemoryManager.search === 'function' && typeof MemoryManager.remove === 'function') {
			if (_state.noSfx) {
				const wavs = MemoryManager.search(/\.wav$/i);
				for (let i = 0; i < wavs.length; i++) {
					MemoryManager.remove(gl, wavs[i]);
				}
			}
			if (_state.noMp3) {
				const mp3s = MemoryManager.search(/\.mp3$/i);
				for (let i = 0; i < mp3s.length; i++) {
					MemoryManager.remove(gl, mp3s[i]);
				}
			}
			if (_state.noEffects) {
				const strs = MemoryManager.search(/\.str$/i);
				for (let i = 0; i < strs.length; i++) {
					MemoryManager.remove(gl, strs[i]);
				}
			}
		}
	} catch (_e) {}
}

function startMemorySweeper() {
	if (!_isSafari || _sweepTimer !== null) return;
	_sweepTimer = setInterval(sweepMemoryNow, 15000);
}

function getState() {
	return {
		isSafari: _isSafari,
		noVideo: !!_state.noVideo,
		veryLowGraphics: !!_state.veryLowGraphics,
		greyMap: !!_state.greyMap,
		noMp3: !!_state.noMp3,
		noSfx: !!_state.noSfx,
		noEffects: !!_state.noEffects
	};
}

/**
 * Strip <video ...>...</video> tags before DOM parse when No Video / Static mode is active
 * so Safari WebKit NEVER fetches login_bg.mp4 or allocates hardware video decoder buffers.
 */
function stripVideosFromHtml(html) {
	if (!_state.noVideo || typeof html !== 'string') {
		return html;
	}
	return html.replace(/<video([^>]*)>[\s\S]*?<\/video>/gi, (_match, attrs) => {
		const clsMatch = attrs.match(/class\s*=\s*["']([^"']*)["']/i);
		const posterMatch = attrs.match(/poster\s*=\s*["']([^"']*)["']/i);
		const cls = clsMatch ? `${clsMatch[1]} safari-static-bg` : 'safari-static-bg';
		const poster = posterMatch ? posterMatch[1] : './login_bg.jpg';
		return `<div class="${cls}" style="background-image:url('${poster}')" aria-hidden="true"></div>`;
	});
}

/**
 * Safety net for already-mounted roots: stops & releases any <video> if No Video is toggled on live.
 */
function applyBackgroundMode(root) {
	applyShadowClasses(root);
	if (!root || !_state.noVideo) return;
	const videos = root.querySelectorAll('video');
	videos.forEach(video => {
		try {
			const cls = `${video.className || ''} safari-static-bg`.trim();
			const poster = video.getAttribute('poster') || './login_bg.jpg';
			video.pause();
			video.querySelectorAll('source').forEach(src => src.remove());
			video.removeAttribute('src');
			video.load();
			const fallback = document.createElement('div');
			fallback.className = cls;
			fallback.style.backgroundImage = `url('${poster}')`;
			fallback.setAttribute('aria-hidden', 'true');
			if (video.parentNode) {
				video.parentNode.replaceChild(fallback, video);
			}
		} catch (_e) {}
	});
}

function setNoVideo(enabled) {
	_state.noVideo = !!enabled;
	_state.initialized = true;
	saveState();
	syncBodyClass();
	emitUpdated();
	return getState();
}

function setVeryLowGraphics(enabled) {
	_state.veryLowGraphics = !!enabled;
	_state.initialized = true;
	saveState();
	applyGraphicsPreset(_state.veryLowGraphics ? VERY_LOW_GRAPHICS : NORMAL_MOBILE_GRAPHICS);
	emitUpdated();
	return getState();
}

function setGreyMap(enabled) {
	_state.greyMap = !!enabled;
	_state.initialized = true;
	saveState();
	applyGreyMap(_state.greyMap);
	emitUpdated();
	return getState();
}

function setNoMp3(enabled) {
	_state.noMp3 = !!enabled;
	_state.initialized = true;
	saveState();
	applyNoMp3(_state.noMp3, true);
	emitUpdated();
	return getState();
}

function setNoSfx(enabled) {
	_state.noSfx = !!enabled;
	_state.initialized = true;
	saveState();
	applyNoSfx(_state.noSfx);
	if (_state.noSfx) sweepMemoryNow();
	emitUpdated();
	return getState();
}

function setNoEffects(enabled) {
	_state.noEffects = !!enabled;
	_state.initialized = true;
	saveState();
	applyNoEffects(_state.noEffects);
	if (_state.noEffects) sweepMemoryNow();
	emitUpdated();
	return getState();
}

function applyFullSafePreset() {
	_state.initialized = true;
	_state.noVideo = true;
	_state.veryLowGraphics = true;
	_state.greyMap = true;
	_state.noMp3 = true;
	_state.noSfx = true;
	_state.noEffects = true;
	saveState();
	syncBodyClass();
	applyGraphicsPreset(VERY_LOW_GRAPHICS);
	applyGreyMap(true);
	applyNoMp3(true, false);
	applyNoSfx(true);
	applyNoEffects(true);
	sweepMemoryNow();
	emitUpdated();
	return getState();
}

// Auto-initialize on EVERY module load (so reloads/refreshes never drop 25% quality, Greymap, or combat guards)
(function bootstrap() {
	installBgmMp3Guard();
	installSfxWavGuard();
	installCombatEffectsGuard();

	if (_isSafari && !_state.initialized) {
		_state.initialized = true;
		_state.noVideo = true;
		_state.veryLowGraphics = true;
		_state.greyMap = true;
		_state.noMp3 = true;
		_state.noSfx = true;
		_state.noEffects = true;
		saveState();
		console.info('[SafariSafeMode] Safari detected — Ultra-Low 25% GFX, Static UI, Greymap, No-MP3, No-SFX & No-FX active.');
	} else if (_isSafari) {
		saveState();
	}

	if (_state.veryLowGraphics) {
		applyGraphicsPreset(VERY_LOW_GRAPHICS);
	}
	if (_state.greyMap) {
		applyGreyMap(true);
	} else if (_isSafari) {
		writeIOSGreyMapWorkerFlag(false, false);
	}
	if (_state.noMp3) {
		applyNoMp3(true, false);
	}
	if (_state.noSfx) {
		applyNoSfx(true);
	}
	if (_state.noEffects) {
		applyNoEffects(true);
	}

	startMemorySweeper();

	if (typeof document !== 'undefined') {
		if (document.body) {
			syncBodyClass();
		} else {
			document.addEventListener('DOMContentLoaded', syncBodyClass, { once: true });
		}
	}
})();

const SafariSafeMode = {
	VERY_LOW_GRAPHICS,
	isSafari: () => _isSafari,
	isNoVideoActive: () => !!_state.noVideo,
	isVeryLowActive: () => !!_state.veryLowGraphics,
	isGreyMapActive: () => !!_state.greyMap,
	isNoMp3Active: () => !!_state.noMp3,
	isNoSfxActive: () => !!_state.noSfx,
	isNoEffectsActive: () => !!_state.noEffects,
	isLowMemoryActive: () => !!(_isSafari || _state.noVideo || _state.veryLowGraphics),
	getState,
	stripVideosFromHtml,
	applyShadowClasses,
	applyBackgroundMode,
	setNoVideo,
	setVeryLowGraphics,
	setGreyMap,
	syncGreyMapFlag,
	setNoMp3,
	setNoSfx,
	setNoEffects,
	sweepMemoryNow,
	applyFullSafePreset
};

if (typeof window !== 'undefined') {
	window.ROSafariSafeMode = SafariSafeMode;
}

export default SafariSafeMode;
