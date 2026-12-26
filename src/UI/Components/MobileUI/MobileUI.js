/**
 * UI/Components/MobileUI/MobileUI.js
 *
 * Mobile/Touchscreen assist UI (RO Mobile-style 2x4 Deck + Nearby Target Radar + Target HUD + Power Saving)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 */

import Context from 'Core/Context.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import Network from 'Network/NetworkManager.js';
import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Events from 'Core/Events.js';
import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import ItemType from 'DB/Items/ItemType.js';
import htmlText from './MobileUI.html?raw';
import cssText from './MobileUI.css?raw';
import defaultTexts from './robrowser_mobileui.txt?raw';
import glMatrix from 'Vendors/gl-matrix.js';
import Camera from 'Renderer/Camera.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import BattleMode from 'Controls/BattleMode.js';
import ProcessCommand from 'Controls/ProcessCommand.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import AutoHunt from './AutoHunt.js';
import ExpPopup from './ExpPopup.js';
import AutoSupport from './AutoSupport.js';
import EmoticonShortcut from './EmoticonShortcut.js';
import AutoPotBar from './AutoPotBar.js';
import SafariSafeMode from 'UI/SafariSafeMode.js';

const vec2 = glMatrix.vec2;
const mat2 = glMatrix.mat2;

const direction = vec2.create();
const rotate = mat2.create();
const targetPos = [0, 0];

let movementTimer = null;
let _joystickPointerId = null;
let _lastMoveSentTime = 0;

// MOBA Skill Aiming (Ground + Single-Target Enemy / Support)
const C_AIM_DRAG_THRESHOLD = 12;
const C_AIM_MAX_DRAG_PX = 80;
const SKID_BODY_RELOCATION = 264;
const RESURRECT_SKIDS = new Set([54, 247]); // ALL_RESURRECTION, AM_RESURRECTHOMUN
let _aimState = null;

// AFK Power Saving + Wake Lock
let _powerSaveActive = false;
let _wakeLockSentinel = null;
let _powerSaveTimer = null;
let _burnInShiftCounter = 0;
let _wakeListenersBound = false;
let _wakeStatusMsg = 'Screen Awake: Checking...';

// Top-Center Target Info HUD + Nearby Target Radar
const ELEMENT_COLORS = {
	neutral: '#64748b',
	water: '#2563eb',
	earth: '#92400e',
	fire: '#dc2626',
	wind: '#16a34a',
	poison: '#059669',
	holy: '#d97706',
	shadow: '#6d28d9',
	dark: '#6d28d9',
	ghost: '#4f46e5',
	undead: '#475569'
};

let _mobStatsDb = null;
let _targetHudTimer = null;
let _nearbyRadarTimer = null;
let _lastHudGid = -1;
let _lastHudHp = -1;
let _lastHudMaxHp = -1;
let _lastHudName = '';
let _lastHudSpr = '';
let _hudSprDrawn = false;
const C_MAX_SPRITE_CACHE = 40;
const _targetSpriteCache = {};
const _targetSpriteCacheOrder = [];
let _sharedFrameOffCanvas = null;
let _sharedPlayerOffCanvas = null;
let _hudDom = null;

let _radarFilter = 'mobs'; // 'mobs' | 'players' | 'loot'
let _lastRadarSig = '';
let _radarDom = null;
const _radarEntities = [null, null, null];
const _deckButtonRefs = [];
let _lastCooldownUpdateMs = 0;
const C_COOLDOWN_TICK_MS = 80; // ~12.5 FPS overlay updates (reduces WebView conic-gradient repaints)
const _occupiedTiles = new Set();

/**
 * Create Component
 */
const MobileUI = new GUIComponent('MobileUI', cssText);

MobileUI.render = () => htmlText;
MobileUI.needFocus = false;

/**
 * @var {Preferences} window preferences
 */
const _preferences = Preferences.get(
	'MobileUI',
	{
		x: 0,
		y: 0,
		zIndex: 35,
		width: window.innerWidth,
		height: window.innerHeight,
		show: true,
		guideNeverShow: false,
		layouts: {},
		joystickScale: 1,
		padScale: 1,
		joystickX: null,
		joystickY: null,
		padX: null,
		padY: null,
		sideBarsScale: 1,
		leftBarX: null,
		leftBarY: null,
		rightBarX: null,
		rightBarY: null
	},
	1.0
);

let _layoutResizeBound = false;

const DEFAULT_ORIENTATION_LAYOUT = {
	joystickScale: 1,
	padScale: 1,
	sideBarsScale: 1,
	joystickX: null,
	joystickY: null,
	padX: null,
	padY: null,
	leftBarX: null,
	leftBarY: null,
	rightBarX: null,
	rightBarY: null,
	targetHudX: null,
	targetHudY: null
};

function getOrientationKey() {
	return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
}

function getOrientationLayout() {
	if (!_preferences.layouts || typeof _preferences.layouts !== 'object') {
		_preferences.layouts = {};
	}
	const key = getOrientationKey();
	if (!_preferences.layouts[key] || typeof _preferences.layouts[key] !== 'object') {
		_preferences.layouts[key] = Object.assign({}, DEFAULT_ORIENTATION_LAYOUT);
	}
	const layout = _preferences.layouts[key];
	Object.keys(DEFAULT_ORIENTATION_LAYOUT).forEach(k => {
		if (layout[k] === undefined) {
			layout[k] = DEFAULT_ORIENTATION_LAYOUT[k];
		}
	});
	return layout;
}

function clampElementToViewport(el, layout, prefXKey, prefYKey) {
	if (!el || el.classList.contains('disabled')) {
		return;
	}
	const rect = el.getBoundingClientRect();
	if (rect.width <= 0 || rect.height <= 0) {
		return;
	}

	const margin = 4;
	let adjustX = 0;
	let adjustY = 0;

	if (rect.left < margin) {
		adjustX = margin - rect.left;
	} else if (rect.right > window.innerWidth - margin) {
		adjustX = window.innerWidth - margin - rect.right;
	}

	if (rect.top < margin) {
		adjustY = margin - rect.top;
	} else if (rect.bottom > window.innerHeight - margin) {
		adjustY = window.innerHeight - margin - rect.bottom;
	}

	if (adjustX !== 0 || adjustY !== 0) {
		const curLeftPct = parseFloat(el.style.left);
		const curTopPct = parseFloat(el.style.top);
		if (!isNaN(curLeftPct)) {
			const nextX = (((curLeftPct / 100) * window.innerWidth + adjustX) / window.innerWidth) * 100;
			el.style.left = `${nextX}%`;
			if (layout && prefXKey) layout[prefXKey] = nextX;
		}
		if (!isNaN(curTopPct)) {
			const nextY = (((curTopPct / 100) * window.innerHeight + adjustY) / window.innerHeight) * 100;
			el.style.top = `${nextY}%`;
			if (layout && prefYKey) layout[prefYKey] = nextY;
		}
	}
}

const C_LANG_FILE = 'data/robrowser_mobileui.txt';
const _texts = parseTexts(defaultTexts);
let guideShownThisSession = false;
let isEditMode = false;
let _lastEditToggleAt = 0;

const PLUS_ICON_SVG =
	'<span class="hotkey-plus"><svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg></span>';

// Full 36-slot ShortCut metadata (F1-F9, 1-9, Q-O, A-L)
const SHORTCUT_LABELS = [
	'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9',
	'1', '2', '3', '4', '5', '6', '7', '8', '9',
	'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O',
	'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'
];

const SHORTCUT_KEYCODES = [
	112, 113, 114, 115, 116, 117, 118, 119, 120,
	49, 50, 51, 52, 53, 54, 55, 56, 57,
	81, 87, 69, 82, 84, 89, 85, 73, 79,
	65, 83, 68, 70, 71, 72, 74, 75, 76
];

// Dual independent 3-page x 4-slot decks (matches the 1/3 + 1/3 mobile layout)
const TOP_ROW_PAGES = [
	[0, 1, 2, 3],     // Page 1/3: F1, F2, F3, F4
	[9, 10, 11, 12],  // Page 2/3: 1, 2, 3, 4
	[18, 19, 20, 21]  // Page 3/3: Q, W, E, R
];

const BOT_ROW_PAGES = [
	[4, 5, 6, 7],     // Page 1/3: F5, F6, F7, F8
	[13, 14, 15, 16], // Page 2/3: 5, 6, 7, 8
	[22, 23, 24, 25]  // Page 3/3: T, Y, U, I
];

const TOP_ROW_SELECTORS = ['#mobSlotTop0', '#mobSlotTop1', '#mobSlotTop2', '#mobSlotTop3'];
const BOT_ROW_SELECTORS = ['#mobSlotBot0', '#mobSlotBot1', '#mobSlotBot2', '#mobSlotBot3'];

let _topRowPage = 0;
let _botRowPage = 0;

const _shortcutIconCache = {};
const _shortcutCooldowns = {};
let _cooldownRafId = null;
const _pickerIconUrlCache = {};

// Hotkey Picker State
let _pickerOpen = false;
let _pickerSlotIndex = 0;
let _pickerTab = 'skills';
let _pickerSearch = '';

const GUIDE_SECTIONS = [
	{
		title: 'GUIDE_SECTION_GENERAL',
		entries: [
			{ button: '#toggleUIButton', key: 'toggleUIButton' },
			{ button: '#fullscreenButton', key: 'fullscreenButton' },
			{ button: '#editLayoutButton', key: 'editLayoutButton' },
			{ button: '#powerSaveButton', key: 'powerSaveButton' },
			{ icon: '🕹️', label: 'GUIDE_JOYSTICK_LABEL', desc: 'GUIDE_JOYSTICK' }
		]
	},
	{
		title: 'GUIDE_SECTION_SKILLBAR',
		entries: [
			{ icon: '+', label: 'GUIDE_SKILLROWS_LABEL', desc: 'GUIDE_SKILLROWS' },
			{ button: '#topRowSwitch', key: 'switchshorcutButton' }
		]
	},
	{
		title: 'GUIDE_SECTION_ACTIONS',
		entries: [
			{ button: '#attackButton', key: 'attackButton' },
			{ icon: 'LOOT', label: 'TIP_pickupButton', desc: 'DESC_pickupButton' },
			{ button: '#talktonpcButton', key: 'talktonpcButton' }
		]
	},
	{
		title: 'GUIDE_SECTION_LEFT',
		entries: [
			{ button: '#f10Button', key: 'f10Button' },
			{ button: '#f12Button', key: 'f12Button' },
			{ button: '#insButton', key: 'insButton' }
		]
	},
	{
		title: 'GUIDE_SECTION_RIGHT',
		entries: [
			{ button: '#toggleStatusButton', key: 'toggleStatusButton' },
			{ button: '#toggleTargetingButton', key: 'toggleTargetingButton' },
			{ button: '#toggleAutoFollowButton', key: 'toggleAutoFollowButton' },
			{ button: '#toggleAutoTargetButton', key: 'toggleAutoTargetButton' }
		]
	}
];

function findTouchById(touchList, id) {
	if (!touchList || id === null) {
		return null;
	}
	for (let i = 0; i < touchList.length; i++) {
		if (touchList[i].identifier === id) {
			return touchList[i];
		}
	}
	return null;
}

function lockViewportTouchAction() {
	if (document.documentElement) {
		document.documentElement.style.touchAction = 'none';
	}
	if (document.body) {
		document.body.style.touchAction = 'none';
	}
	if (Renderer.canvas) {
		Renderer.canvas.style.touchAction = 'none';
	}
}

function syncHostZIndex() {
	if (!MobileUI._host) {
		return;
	}
	const root = MobileUI.getRoot();
	const guideOpen = !!(root && !root.querySelector('#guideWindow')?.classList.contains('disabled'));
	const ahOpen = !!(AutoHunt && typeof AutoHunt.isConfigOpen === 'function' && AutoHunt.isConfigOpen());
	const asOpen = !!(AutoSupport && typeof AutoSupport.isConfigOpen === 'function' && AutoSupport.isConfigOpen());
	const apOpen = !!(AutoPotBar && typeof AutoPotBar.isConfigOpen === 'function' && AutoPotBar.isConfigOpen());

	if (_powerSaveActive) {
		MobileUI._host.style.zIndex = '2147483000';
	} else if (_pickerOpen || ahOpen || asOpen || apOpen || guideOpen || isEditMode) {
		MobileUI._host.style.zIndex = '1060';
	} else {
		MobileUI._host.style.zIndex = '35';
	}
}

/* =========================================================================
 * AFK Power Saving Mode (Wake Lock + OLED Blackout + Slide-to-Unlock)
 * ========================================================================= */
let _resumePowerSaveUntil = 0;
async function acquireWakeLock() {
	if (window.AndroidPowerSave && typeof window.AndroidPowerSave.setKeepScreenOn === 'function') {
		try {
			window.AndroidPowerSave.setKeepScreenOn(true);
			_wakeStatusMsg = 'Screen Awake: ON (App)';
			updatePowerSaveReadout();
			return true;
		} catch (_e) {}
	}

	if (!window.isSecureContext) {
		_wakeStatusMsg = 'Screen Awake: Needs HTTPS';
		updatePowerSaveReadout();
		return false;
	}
	if (!('wakeLock' in navigator)) {
		_wakeStatusMsg = 'Screen Awake: Browser unsupported';
		updatePowerSaveReadout();
		return false;
	}
	if (document.visibilityState !== 'visible') {
		return false;
	}
	if (_wakeLockSentinel && !_wakeLockSentinel.released) {
		_wakeStatusMsg = 'Screen Awake: ON';
		updatePowerSaveReadout();
		return true;
	}

	try {
		_wakeLockSentinel = await navigator.wakeLock.request('screen');
		_wakeStatusMsg = 'Screen Awake: ON';
		_wakeLockSentinel.addEventListener('release', () => {
			_wakeLockSentinel = null;
			if (_powerSaveActive) {
				_wakeStatusMsg = 'Screen Awake: Released';
				updatePowerSaveReadout();
			}
		});
		updatePowerSaveReadout();
		return true;
	} catch (err) {
		_wakeStatusMsg = `Screen Awake: Blocked (${err && err.name ? err.name : 'denied'})`;
		updatePowerSaveReadout();
		return false;
	}
}

function releaseWakeLock() {
	if (_wakeLockSentinel) {
		try {
			_wakeLockSentinel.release();
		} catch (_e) {}
		_wakeLockSentinel = null;
	}
	if (window.AndroidPowerSave && typeof window.AndroidPowerSave.setKeepScreenOn === 'function') {
		try {
			window.AndroidPowerSave.setKeepScreenOn(false);
		} catch (_e) {}
	}
}

function updatePowerSaveReadout() {
	if (!_powerSaveActive) {
		return;
	}
	const root = MobileUI.getRoot();
	if (!root) {
		return;
	}

	const clockEl = root.querySelector('#powerSaveClock');
	const hpEl = root.querySelector('#powerSaveHp');
	const spEl = root.querySelector('#powerSaveSp');
	const wakeEl = root.querySelector('#powerSaveWakeStatus');
	const cardEl = root.querySelector('#powerSaveCard');
	const badgeEl = root.querySelector('.powerSaveBadge');
	const farmEl = root.querySelector('#powerSaveFarmStats');
	const supEl = root.querySelector('#powerSaveSupplies');

	if (farmEl && supEl) {
		if (AutoHunt.isRunning()) {
			const s = AutoHunt.getFarmStats();
			farmEl.textContent = `${s.runtimeStr} · Kills ${s.kills} · EXP ${s.expPerHourStr}`;
			supEl.textContent = `HP Pots ${s.hpPots} · SP Pots ${s.spPots} · Wings ${s.wings}`;
		} else {
			farmEl.textContent = '';
			supEl.textContent = '';
		}
	}
	if (badgeEl) {
		badgeEl.textContent = AutoHunt.isRunning()
			? `POWER SAVING · AUTO-HUNT: ${AutoHunt.getStatusText().toUpperCase()}`
			: 'POWER SAVING MODE';
	}

	if (clockEl) {
		const now = new Date();
		const hh = String(now.getHours()).padStart(2, '0');
		const mm = String(now.getMinutes()).padStart(2, '0');
		clockEl.textContent = `${hh}:${mm}`;
	}

	const life = Session.Entity && Session.Entity.life;
	if (hpEl) {
		const hpPct = life && life.hp_max > 0 ? Math.round((life.hp / life.hp_max) * 100) : null;
		hpEl.textContent = hpPct !== null ? `HP ${hpPct}%` : 'HP --%';
	}
	if (spEl) {
		const spPct = life && life.sp_max > 0 ? Math.round((life.sp / life.sp_max) * 100) : null;
		spEl.textContent = spPct !== null ? `SP ${spPct}%` : 'SP --%';
	}
	if (wakeEl) {
		wakeEl.textContent = _wakeStatusMsg;
	}

	_burnInShiftCounter++;
	if (cardEl && _burnInShiftCounter % 30 === 0) {
		const ox = Math.round((Math.random() - 0.5) * 32);
		const oy = Math.round((Math.random() - 0.5) * 36);
		cardEl.style.transform = `translate(${ox}px, ${oy}px)`;
	}
}

function setPowerSavingMode(enabled, preserveForReload = false) {
	const root = MobileUI.getRoot();
	if (!root) {
		return;
	}

	_powerSaveActive = !!enabled;
	if (_powerSaveActive) {
		_resumePowerSaveUntil = 0;
	} else if (preserveForReload) {
		_resumePowerSaveUntil = Date.now() + 30000;
	} else {
		_resumePowerSaveUntil = 0;
	}

	const overlay = root.querySelector('#powerSaveOverlay');
	const btn = root.querySelector('#powerSaveButton');
	const thumb = root.querySelector('#powerSaveSliderThumb');
	const card = root.querySelector('#powerSaveCard');

	if (_powerSaveActive) {
		stopDrag();
		finishSkillAim(false);
		if (isEditMode) {
			setEditMode(false);
		}
		if (_pickerOpen) {
			closeHotkeyPicker();
		}
		if (AutoHunt && typeof AutoHunt.closeConfig === 'function') {
			AutoHunt.closeConfig();
		}
	}

	if (overlay) {
		overlay.classList.toggle('disabled', !_powerSaveActive);
	}
	if (btn) {
		btn.classList.toggle('active', _powerSaveActive);
	}
	if (thumb) {
		thumb.style.transition = 'none';
		thumb.style.transform = 'translateX(0px)';
	}
	if (card && !_powerSaveActive) {
		card.style.transform = 'translate(0px, 0px)';
	}

	if (window.AndroidPowerSave && typeof window.AndroidPowerSave.setDim === 'function') {
		try {
			window.AndroidPowerSave.setDim(_powerSaveActive);
		} catch (_e) {}
	}

	if (_powerSaveActive) {
		_burnInShiftCounter = 0;
		acquireWakeLock();
		updatePowerSaveReadout();
		if (!_powerSaveTimer) {
			_powerSaveTimer = setInterval(updatePowerSaveReadout, 2000);
		}
	} else {
		if (_powerSaveTimer) {
			clearInterval(_powerSaveTimer);
			_powerSaveTimer = null;
		}
		updateTargetHud();
		updateNearbyRadar(true);
	}

	syncHostZIndex();
}

function setupPowerSaving(root) {
	bindButton(root, '#powerSaveButton', e => {
		setPowerSavingMode(!_powerSaveActive);
		stopPropagation(e);
	});

	const overlay = root.querySelector('#powerSaveOverlay');
	const track = root.querySelector('#powerSaveSliderTrack');
	const thumb = root.querySelector('#powerSaveSliderThumb');

	let dragging = false;
	let activeTouchId = null;
	let startX = 0;
	let maxSlide = 1;
	let currentX = 0;

	const startSlide = (clientX, touchId = null) => {
		if (!track || !thumb) {
			return;
		}
		dragging = true;
		activeTouchId = touchId;
		startX = clientX;
		maxSlide = Math.max(1, track.clientWidth - thumb.offsetWidth - 8);
		currentX = 0;
		thumb.style.transition = 'none';
	};

	const moveSlide = clientX => {
		if (!dragging || !thumb) {
			return;
		}
		currentX = Math.max(0, Math.min(maxSlide, clientX - startX));
		thumb.style.transform = `translateX(${currentX}px)`;
	};

	const endSlide = () => {
		if (!dragging || !thumb) {
			return;
		}
		dragging = false;
		activeTouchId = null;

		if (currentX >= maxSlide * 0.72) {
			setPowerSavingMode(false);
		} else {
			thumb.style.transition = 'transform 0.18s ease';
			thumb.style.transform = 'translateX(0px)';
		}
	};

	if (overlay) {
		overlay.addEventListener(
			'touchstart',
			e => {
				e.preventDefault();
				e.stopPropagation();
				if (!dragging && e.target.closest('#powerSaveSliderTrack')) {
					const touch = e.changedTouches && e.changedTouches[0];
					if (touch) {
						startSlide(touch.clientX, touch.identifier);
					}
				}
			},
			{ passive: false }
		);

		overlay.addEventListener(
			'touchmove',
			e => {
				e.preventDefault();
				e.stopPropagation();
				if (!dragging) {
					return;
				}
				const touch = findTouchById(e.changedTouches, activeTouchId) || findTouchById(e.touches, activeTouchId);
				if (touch) {
					moveSlide(touch.clientX);
				}
			},
			{ passive: false }
		);

		const onOverlayTouchEnd = e => {
			e.preventDefault();
			e.stopPropagation();
			if (!dragging) {
				return;
			}
			const touch = findTouchById(e.changedTouches, activeTouchId);
			if (touch) {
				endSlide();
			}
		};
		overlay.addEventListener('touchend', onOverlayTouchEnd, { passive: false });
		overlay.addEventListener('touchcancel', onOverlayTouchEnd, { passive: false });

		overlay.addEventListener('mousedown', e => {
			e.preventDefault();
			e.stopPropagation();
			if (!dragging && e.target.closest('#powerSaveSliderTrack')) {
				startSlide(e.clientX, null);
			}
		});

		overlay.addEventListener('mousemove', e => {
			e.stopPropagation();
			if (dragging && activeTouchId === null) {
				e.preventDefault();
				moveSlide(e.clientX);
			}
		});

		overlay.addEventListener('mouseup', e => {
			e.stopPropagation();
			if (dragging && activeTouchId === null) {
				endSlide();
			}
		});

		overlay.addEventListener('click', e => {
			e.preventDefault();
			e.stopPropagation();
		});
	}

	if (!_wakeListenersBound) {
		_wakeListenersBound = true;

		window.addEventListener('mouseup', () => {
			if (dragging && activeTouchId === null) {
				endSlide();
			}
		});

		const ensureAwakeOnGesture = () => {
			if (Session.Playing && (!_wakeLockSentinel || _wakeLockSentinel.released)) {
				acquireWakeLock();
			}
		};
		window.addEventListener('touchstart', ensureAwakeOnGesture, { passive: true });

		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible' && (Session.Playing || _powerSaveActive)) {
				acquireWakeLock();
			}
		});
	}
}

/* =========================================================================
 * 2x4 Skill Deck Rendering & Row Switching (1/3)
 * ========================================================================= */

function renderDeckButton(btn, slotIndex, deckPos) {
	if (!btn) {
		return;
	}
	const label = SHORTCUT_LABELS[slotIndex] || '';
	const cached = _shortcutIconCache[slotIndex];

	btn.dataset.slotIndex = String(slotIndex);
	btn.dataset.tip = getText('TIP_skillKey', label);

	let overlay = null;
	let textEl = null;

	if (cached && cached.iconUrl) {
		btn.classList.remove('is-empty');
		btn.classList.add('has-icon');
		btn.style.backgroundImage = `url("${cached.iconUrl}")`;
		btn.innerHTML =
			'<span class="hotkey-cooldown" style="display:none"></span>' +
			'<span class="hotkey-cd-text" style="display:none"></span>' +
			`<span class="hotkey-tag">${label}</span>` +
			(cached.count > 1 ? `<span class="hotkey-count">${cached.count}</span>` : '');
		overlay = btn.querySelector('.hotkey-cooldown');
		textEl = btn.querySelector('.hotkey-cd-text');
	} else {
		btn.classList.remove('has-icon');
		btn.classList.add('is-empty');
		btn.style.backgroundImage = '';
		btn.innerHTML = `<span class="hotkey-tag">${label}</span>${PLUS_ICON_SVG}`;
	}

	if (deckPos !== undefined) {
		_deckButtonRefs[deckPos] = {
			btn,
			slotIdx: slotIndex,
			overlay,
			textEl,
			active: false,
			lastDeg: -1,
			lastText: ''
		};
	}
}

function refreshSkillDeck() {
	const root = MobileUI.getRoot();
	if (!root) {
		return;
	}

	const topSlots = TOP_ROW_PAGES[_topRowPage];
	const botSlots = BOT_ROW_PAGES[_botRowPage];

	for (let i = 0; i < 4; i++) {
		renderDeckButton(root.querySelector(TOP_ROW_SELECTORS[i]), topSlots[i], i);
		renderDeckButton(root.querySelector(BOT_ROW_SELECTORS[i]), botSlots[i], i + 4);
	}

	const topLabel = root.querySelector('#topRowSwitch #topRowSwitchLabel');
	const botLabel = root.querySelector('#botRowSwitch #botRowSwitchLabel');
	if (topLabel) {
		topLabel.textContent = `${_topRowPage + 1}/${TOP_ROW_PAGES.length}`;
	}
	if (botLabel) {
		botLabel.textContent = `${_botRowPage + 1}/${BOT_ROW_PAGES.length}`;
	}

	syncVisibleDeckCooldowns(true);
}

function syncVisibleDeckCooldowns(force = false) {
	const nowTick = Renderer.tick || Date.now();
	let hasActive = false;

	const keys = Object.keys(_shortcutCooldowns);
	for (let i = 0; i < keys.length; i++) {
		const slotIdx = Number(keys[i]);
		const entry = _shortcutCooldowns[slotIdx];
		if (!entry || entry.duration <= 0 || entry.endTick - nowTick <= 0) {
			delete _shortcutCooldowns[slotIdx];
		} else {
			hasActive = true;
		}
	}

	if (!force && _deckButtonRefs.length === 0) {
		return hasActive;
	}

	for (let i = 0; i < _deckButtonRefs.length; i++) {
		const ref = _deckButtonRefs[i];
		if (!ref || !ref.btn) continue;

		const entry = _shortcutCooldowns[ref.slotIdx];
		if (entry && entry.endTick > nowTick && entry.duration > 0) {
			const remaining = entry.endTick - nowTick;
			const pct = Math.max(0, Math.min(1, remaining / entry.duration));
			const degrees = Math.round((1 - pct) * 360);
			const labelText = remaining >= 1000 ? String(Math.ceil(remaining / 1000)) : (remaining / 1000).toFixed(1);

			if (ref.overlay && (force || !ref.active || degrees !== ref.lastDeg)) {
				if (!ref.active) {
					ref.overlay.style.display = 'block';
				}
				ref.overlay.style.background = `conic-gradient(transparent 0deg, transparent ${degrees}deg, rgba(8, 47, 73, 0.72) ${degrees}deg)`;
				ref.lastDeg = degrees;
			}
			if (ref.textEl && (force || !ref.active || labelText !== ref.lastText)) {
				if (!ref.active) {
					ref.textEl.style.display = 'flex';
				}
				ref.textEl.textContent = labelText;
				ref.lastText = labelText;
			}
			if (!ref.active) {
				ref.btn.classList.add('on-cooldown');
				ref.active = true;
			}
		} else if (ref.active) {
			if (ref.overlay) {
				ref.overlay.style.display = 'none';
				ref.overlay.style.background = '';
			}
			if (ref.textEl) {
				ref.textEl.style.display = 'none';
				ref.textEl.textContent = '';
			}
			ref.btn.classList.remove('on-cooldown');
			ref.active = false;
			ref.lastDeg = -1;
			ref.lastText = '';
		}
	}

	return hasActive;
}

function updateMobileCooldowns(ts) {
	_cooldownRafId = null;
	const nowMs = typeof ts === 'number' ? ts : performance.now();
	if (nowMs - _lastCooldownUpdateMs < C_COOLDOWN_TICK_MS) {
		_cooldownRafId = requestAnimationFrame(updateMobileCooldowns);
		return;
	}
	_lastCooldownUpdateMs = nowMs;
	if (syncVisibleDeckCooldowns(false)) {
		_cooldownRafId = requestAnimationFrame(updateMobileCooldowns);
	}
}

function startMobileCooldownLoop() {
	_lastCooldownUpdateMs = 0;
	syncVisibleDeckCooldowns(true);
	if (_cooldownRafId === null) {
		_cooldownRafId = requestAnimationFrame(updateMobileCooldowns);
	}
}

function stopMobileCooldownLoop() {
	if (_cooldownRafId !== null) {
		cancelAnimationFrame(_cooldownRafId);
		_cooldownRafId = null;
	}
}

/* =========================================================================
 * Nearby Target Radar (MOBS / PLAYERS + Quick LOOT)
 * ========================================================================= */

function focusTargetEntity(target) {
	if (!target || !EntityManager.get(target.GID)) {
		return;
	}
	const current = EntityManager.getFocusEntity();
	if (current && current.GID === target.GID) {
		if (target.objecttype === target.constructor.TYPE_MOB) {
			attackTargeted();
		}
		return;
	}
	if (current) {
		current.onFocusEnd();
		EntityManager.setFocusEntity(null);
	}
	target.onFocus();
	EntityManager.setFocusEntity(target);
	updateTargetHud();
	updateNearbyRadar(true);
}

function getLootDisplayName(entity) {
	if (entity.display && entity.display.name) {
		return entity.display.name;
	}
	const itid = entity.ITID || entity.job || entity._job;
	if (itid) {
		const it = DB.getItemInfo(itid);
		if (it && it.identifiedDisplayName) {
			return it.identifiedDisplayName;
		}
	}
	return 'Item';
}

function ensureRadarDom(root) {
	if (_radarDom && _radarDom.listEl && _radarDom.listEl.isConnected) {
		return _radarDom;
	}
	const listEl = root.querySelector('#nearbyList');
	if (!listEl) {
		return null;
	}

	listEl.innerHTML = '';

	const emptyEl = document.createElement('div');
	emptyEl.className = 'nearbyEmpty';
	listEl.appendChild(emptyEl);

	const rows = [];
	for (let idx = 0; idx < 3; idx++) {
		const row = document.createElement('button');
		row.type = 'button';
		row.className = 'nearbyItem';
		row.style.display = 'none';

		const dot = document.createElement('span');
		dot.className = 'nearbyDot';

		const nameEl = document.createElement('span');
		nameEl.className = 'nearbyName';

		const distEl = document.createElement('span');
		distEl.className = 'nearbyDist';

		row.appendChild(dot);
		row.appendChild(nameEl);
		row.appendChild(distEl);

		const onSelect = e => {
			const target = _radarEntities[idx];
			if (target) {
				if (_radarFilter === 'loot') {
					pickUpItem(target);
				} else {
					focusTargetEntity(target);
				}
			}
			stopPropagation(e);
		};

		row.addEventListener(
			'touchstart',
			e => {
				row.classList.add('pressed');
				stopPropagation(e);
			},
			{ passive: false }
		);
		row.addEventListener(
			'touchend',
			e => {
				row.classList.remove('pressed');
				onSelect(e);
			},
			{ passive: false }
		);
		row.addEventListener('touchcancel', () => row.classList.remove('pressed'));
		row.addEventListener('click', onSelect);

		listEl.appendChild(row);
		rows.push({
			row,
			dot,
			nameEl,
			distEl,
			lastName: '',
			lastDist: '',
			lastFocused: false,
			lastFilter: ''
		});
	}

	_radarDom = {
		listEl,
		lootBtn: root.querySelector('#floatingLootBtn'),
		lootCountEl: root.querySelector('#floatingLootCount'),
		lootDot: root.querySelector('#radarLootDot'),
		emptyEl,
		rows,
		lastHasLoot: null,
		lastLootCountText: null,
		lastEmptyText: ''
	};
	return _radarDom;
}

function updateNearbyRadar(force = false) {
	const root = MobileUI.getRoot();
	if (!root || !showButtons || _powerSaveActive || !Session.Playing || !Session.Entity) {
		return;
	}

	const dom = ensureRadarDom(root);
	if (!dom) {
		return;
	}

	const player = Session.Entity;
	const px = player.position[0];
	const py = player.position[1];
	const Ctor = player.constructor;
	const filter = _radarFilter;
	const wantType =
		filter === 'players'
			? Ctor.TYPE_PC
			: filter === 'loot'
				? Ctor.TYPE_ITEM
				: Ctor.TYPE_MOB;

	const candidates = [];
	let lootCount = 0;

	EntityManager.forEach(entity => {
		if (!entity || entity === player) {
			return;
		}
		const dx = entity.position[0] - px;
		const dy = entity.position[1] - py;
		const distSq = dx * dx + dy * dy;
		if (distSq > 484) {
			return;
		}

		if (entity.objecttype === Ctor.TYPE_ITEM) {
			lootCount++;
		}

		if (
			entity.objecttype === wantType &&
			(wantType === Ctor.TYPE_ITEM || entity.action !== entity.ACTION.DIE)
		) {
			candidates.push({ entity, distSq });
		}
	});

	const hasLoot = lootCount > 0;
	const lootCountText = lootCount > 1 ? String(lootCount) : '';

	if (force || hasLoot !== dom.lastHasLoot) {
		dom.lastHasLoot = hasLoot;
		if (dom.lootBtn) dom.lootBtn.classList.toggle('disabled', !hasLoot);
		if (dom.lootDot) dom.lootDot.classList.toggle('disabled', !hasLoot);
	}
	if (force || lootCountText !== dom.lastLootCountText) {
		dom.lastLootCountText = lootCountText;
		if (dom.lootCountEl) dom.lootCountEl.textContent = lootCountText;
	}

	candidates.sort((a, b) => a.distSq - b.distSq);
	const topLen = Math.min(3, candidates.length);
	const focused = EntityManager.getFocusEntity();
	const focusGid = focused ? focused.GID : -1;

	let sig = `${filter}|${focusGid}|${lootCount}|`;
	const resolvedNames = ['', '', ''];
	const resolvedDists = ['', '', ''];

	for (let i = 0; i < topLen; i++) {
		const c = candidates[i];
		const ent = c.entity;
		const distStr = `${Math.round(Math.sqrt(c.distSq))}m`;
		let name;
		if (filter === 'loot') {
			name = getLootDisplayName(ent);
		} else {
			const mobId = ent.job || ent._job;
			const dbInfo = (_mobStatsDb && mobId && _mobStatsDb[mobId]) || null;
			name =
				(ent.display && ent.display.name) ||
				(dbInfo && dbInfo.name) ||
				(filter === 'players' ? 'Player' : 'Monster');
		}
		resolvedNames[i] = name;
		resolvedDists[i] = distStr;
		sig += `${ent.GID}:${name}:${distStr},`;
	}

	if (!force && sig === _lastRadarSig) {
		// Refresh object references in case entity wrapper changed without GID change
		for (let i = 0; i < 3; i++) {
			_radarEntities[i] = i < topLen ? candidates[i].entity : null;
		}
		return;
	}
	_lastRadarSig = sig;

	if (topLen === 0) {
		const emptyText =
			filter === 'loot'
				? 'No loot nearby'
				: filter === 'players'
					? 'No players nearby'
					: 'No mobs nearby';
		if (dom.lastEmptyText !== emptyText) {
			dom.emptyEl.textContent = emptyText;
			dom.lastEmptyText = emptyText;
		}
		if (dom.emptyEl.style.display !== 'flex') {
			dom.emptyEl.style.display = 'flex';
		}
		for (let i = 0; i < 3; i++) {
			_radarEntities[i] = null;
			if (dom.rows[i].row.style.display !== 'none') {
				dom.rows[i].row.style.display = 'none';
			}
		}
		return;
	}

	if (dom.emptyEl.style.display !== 'none') {
		dom.emptyEl.style.display = 'none';
	}

	for (let i = 0; i < 3; i++) {
		const r = dom.rows[i];
		if (i >= topLen) {
			_radarEntities[i] = null;
			if (r.row.style.display !== 'none') {
				r.row.style.display = 'none';
			}
			continue;
		}
		const ent = candidates[i].entity;
		_radarEntities[i] = ent;
		if (r.row.style.display !== 'flex') {
			r.row.style.display = 'flex';
		}
		const isFocused = filter !== 'loot' && ent.GID === focusGid;
		if (r.lastFocused !== isFocused) {
			r.row.classList.toggle('is-focused', isFocused);
			r.lastFocused = isFocused;
		}
		if (r.lastFilter !== filter) {
			r.dot.className = 'nearbyDot' + (filter === 'loot' ? ' is-loot' : filter === 'players' ? ' is-player' : '');
			r.lastFilter = filter;
		}
		if (r.lastName !== resolvedNames[i]) {
			r.nameEl.textContent = resolvedNames[i];
			r.lastName = resolvedNames[i];
		}
		if (r.lastDist !== resolvedDists[i]) {
			r.distEl.textContent = resolvedDists[i];
			r.lastDist = resolvedDists[i];
		}
	}
}

function setupNearbyRadar(root) {
	const radar = root.querySelector('#nearbyRadar');
	if (!radar) {
		return;
	}

	const setFilter = mode => {
		_radarFilter = mode;
		root.querySelector('#radarLootBtn')?.classList.toggle('is-active', mode === 'loot');
		root.querySelector('#radarMobsBtn')?.classList.toggle('is-active', mode === 'mobs');
		root.querySelector('#radarPlayersBtn')?.classList.toggle('is-active', mode === 'players');
		updateNearbyRadar(true);
	};

	bindButton(root, '#floatingLootBtn', e => {
		pickUpItem();
		stopPropagation(e);
	});
	bindButton(root, '#radarLootBtn', e => {
		setFilter('loot');
		stopPropagation(e);
	});
	bindButton(root, '#radarMobsBtn', e => {
		setFilter('mobs');
		stopPropagation(e);
	});
	bindButton(root, '#radarPlayersBtn', e => {
		setFilter('players');
		stopPropagation(e);
	});
}

/* =========================================================================
 * MOBA Drag-to-Aim Targeting (Ground AoE/Traps + Single-Target Enemy/Ally)
 * ========================================================================= */

function getAimSkillMeta(slotIndex) {
	const entry = _shortcutIconCache[slotIndex];
	if (!entry || !entry.isSkill || !entry.id) {
		return null;
	}

	const skillListComp =
		UIManager.getComponent('SkillList') ||
		UIManager.getComponent('SkillListV0') ||
		UIManager.getComponent('SkillListMER');

	let sk = null;
	if (skillListComp) {
		if (typeof skillListComp.getSkillById === 'function') {
			sk = skillListComp.getSkillById(entry.id);
		} else if (Array.isArray(skillListComp.list)) {
			sk = skillListComp.list.find(s => s && s.SKID === entry.id) || null;
		}
	}

	const typeFlags = (sk && Number(sk.type)) || 0;
	const isGround =
		entry.id === SKID_BODY_RELOCATION ||
		(typeFlags & 2) !== 0 ||
		(typeFlags & 32) !== 0;
	const isEnemy = (typeFlags & 1) !== 0;
	const isFriend = (typeFlags & 16) !== 0;
	const isHomun = (typeFlags & 128) !== 0;
	const isEntityTarget = !isGround && (isEnemy || isFriend || isHomun);

	if (!isGround && !isEntityTarget) {
		return null;
	}

	const info = SkillInfo[entry.id] || {};
	const rawRange =
		(sk && sk.attackRange > 0 ? sk.attackRange : 0) ||
		(entry.id === SKID_BODY_RELOCATION ? 14 : 9);
	// For melee single-target skills (e.g. Bash/Sonic Blow), allow aiming up to 11 cells so the
	// character smoothly walks into range and casts on release.
	const aimRange = isEntityTarget
		? Math.max(11, Math.min(rawRange, 16))
		: Math.min(rawRange, 16);

	return {
		mode: isGround ? 'ground' : 'entity',
		skid: entry.id,
		level: entry.level || (sk && sk.level) || 1,
		range: aimRange,
		isEnemy,
		isFriend,
		isHomun,
		allowDead: RESURRECT_SKIDS.has(entry.id),
		name: info.SkillName || (sk && sk.skillName) || `Skill #${entry.id}`
	};
}

function getAimEntityDisplayName(entity) {
	if (!entity) {
		return '';
	}
	if (entity === Session.Entity) {
		return 'Self';
	}
	const mobId = entity.job || entity._job;
	const dbInfo = (_mobStatsDb && mobId && _mobStatsDb[mobId]) || null;
	return (
		(entity.display && entity.display.name) ||
		(dbInfo && dbInfo.name) ||
		(entity.objecttype === entity.constructor.TYPE_PC ? 'Player' : 'Target')
	);
}

function isValidSingleTargetEntity(entity, meta, player, SkillTargetSelection) {
	if (!entity || !entity.position) {
		return false;
	}
	const Ctor = player.constructor;
	const isDead = !!(entity.ACTION && entity.action === entity.ACTION.DIE);

	if (meta.allowDead) {
		// Resurrection skills specifically target dead players/homunculus
		if (!isDead) {
			return false;
		}
	} else if (isDead) {
		return false;
	}

	if (entity === player) {
		return !!(meta.isFriend && !meta.isEnemy && !meta.allowDead);
	}

	switch (entity.objecttype) {
		case Ctor.TYPE_MOB:
		case Ctor.TYPE_UNIT:
			return !!meta.isEnemy;

		case Ctor.TYPE_PC:
			if (meta.isFriend) {
				return true;
			}
			if (
				meta.isEnemy &&
				SkillTargetSelection &&
				typeof SkillTargetSelection.checkMapState === 'function' &&
				SkillTargetSelection.checkMapState(entity)
			) {
				return true;
			}
			return false;

		case Ctor.TYPE_HOM:
		case Ctor.TYPE_MERC:
			return !!(meta.isFriend || meta.isHomun);

		case Ctor.TYPE_ELEM:
			return !!meta.isFriend;

		default:
			return false;
	}
}

function findBestAimEntity(player, meta, aimTileX, aimTileY, mapDx, mapDy, dragRatio) {
	const px = player.position[0];
	const py = player.position[1];
	const SkillTargetSelection = UIManager.getComponent('SkillTargetSelection');

	// Support skills: short drag near center snaps cleanly to Self
	if (meta.isFriend && !meta.isEnemy && !meta.allowDead && dragRatio < 0.24) {
		return player;
	}

	const dirLen = Math.hypot(mapDx, mapDy);
	const dirX = dirLen > 0.001 ? mapDx / dirLen : 0;
	const dirY = dirLen > 0.001 ? mapDy / dirLen : 0;
	const maxRange = meta.range + 4;
	const maxRangeSq = maxRange * maxRange;

	let bestEntity = null;
	let bestScore = Infinity;

	const evaluateCandidate = entity => {
		if (!isValidSingleTargetEntity(entity, meta, player, SkillTargetSelection)) {
			return;
		}

		const ex = entity.position[0];
		const ey = entity.position[1];
		const relX = ex - px;
		const relY = ey - py;
		const distSq = relX * relX + relY * relY;
		if (distSq > maxRangeSq) {
			return;
		}

		const cursorDist = Math.hypot(ex - aimTileX, ey - aimTileY);
		let perpDist = cursorDist;
		let proj = 0;

		if (dirLen > 0.001) {
			proj = relX * dirX + relY * dirY;
			// Ignore entities strictly behind the dragged aim direction
			if (proj < -1.0 && entity !== player) {
				return;
			}
			perpDist = Math.abs(relX * dirY - relY * dirX);
		}

		// Generous magnetic snap either near the aim reticle OR along the aim ray cone
		const nearCursor = cursorDist <= 4.6;
		const alongRay = dirLen > 0.001 && proj >= -0.5 && proj <= maxRange && perpDist <= 2.6;
		if (!nearCursor && !alongRay) {
			return;
		}

		// Combine cursor proximity (allows picking front vs back mob) with ray alignment
		let score = cursorDist + perpDist * 1.25;
		if (entity === player) {
			score += 1.6;
		}
		if (score < bestScore) {
			bestScore = score;
			bestEntity = entity;
		}
	};

	EntityManager.forEach(evaluateCandidate);
	if (meta.isFriend && !meta.isEnemy && !meta.allowDead) {
		evaluateCandidate(player);
	}

	return bestEntity;
}

function projectWorldToScreen(mapX, mapY, mapZ) {
	const mv = Camera.modelView;
	const pr = Camera.projection;
	if (!mv || !pr) {
		return null;
	}

	const wx = mapX + 0.5;
	const wy = -mapZ;
	const wz = mapY + 0.5;

	const vx = mv[0] * wx + mv[4] * wy + mv[8] * wz + mv[12];
	const vy = mv[1] * wx + mv[5] * wy + mv[9] * wz + mv[13];
	const vz = mv[2] * wx + mv[6] * wy + mv[10] * wz + mv[14];
	const vw = mv[3] * wx + mv[7] * wy + mv[11] * wz + mv[15];

	const cx = pr[0] * vx + pr[4] * vy + pr[8] * vz + pr[12] * vw;
	const cy = pr[1] * vx + pr[5] * vy + pr[9] * vz + pr[13] * vw;
	const cw = pr[3] * vx + pr[7] * vy + pr[11] * vz + pr[15] * vw;

	if (cw <= 0.0001) {
		return null;
	}

	const width = Renderer.width || window.innerWidth;
	const height = Renderer.height || window.innerHeight;

	return {
		x: ((cx / cw) * 0.5 + 0.5) * width,
		y: (0.5 - (cy / cw) * 0.5) * height
	};
}

function updateSkillAim(clientX, clientY) {
	if (!_aimState || !Session.Entity) {
		return;
	}

	const root = MobileUI.getRoot();
	const overlay = root.querySelector('#skillAimOverlay');
	const line = root.querySelector('#skillAimLine');
	const outer = root.querySelector('#skillAimRingOuter');
	const inner = root.querySelector('#skillAimRingInner');
	const label = root.querySelector('#skillAimLabel');
	const cancelZone = root.querySelector('#skillCancelZone');

	const cRect = cancelZone.getBoundingClientRect();
	const overCancel =
		clientX >= cRect.left - 12 &&
		clientX <= cRect.right + 12 &&
		clientY >= cRect.top - 12 &&
		clientY <= cRect.bottom + 12;

	_aimState.canceled = overCancel;
	cancelZone.classList.toggle('is-hovered', overCancel);

	const dx = clientX - _aimState.originX;
	const dy = clientY - _aimState.originY;
	const dragDist = Math.min(Math.hypot(dx, dy), C_AIM_MAX_DRAG_PX);
	const ratio = dragDist / C_AIM_MAX_DRAG_PX;
	const angle = Math.atan2(dy, dx);

	const sx = Math.cos(angle) * ratio;
	const sy = -Math.sin(angle) * ratio;

	let mapDx = 0;
	let mapDy = 0;
	const mv = Camera.modelView;

	if (mv) {
		const rLen = Math.hypot(mv[0], mv[8]) || 1;
		const uLen = Math.hypot(mv[1], mv[9]) || 1;
		mapDx = (mv[0] / rLen) * sx + (mv[1] / uLen) * sy;
		mapDy = (mv[8] / rLen) * sx + (mv[9] / uLen) * sy;
	} else {
		const aimVec = vec2.fromValues(sx, sy);
		mat2.identity(rotate);
		mat2.rotate(rotate, rotate, ((-Camera.direction * 45) / 180) * Math.PI);
		vec2.transformMat2(aimVec, aimVec, rotate);
		mapDx = aimVec[0];
		mapDy = aimVec[1];
	}

	const player = Session.Entity;
	const meta = _aimState.meta;
	const aimTileX = player.position[0] + mapDx * meta.range;
	const aimTileY = player.position[1] + mapDy * meta.range;
	const startPt = projectWorldToScreen(player.position[0], player.position[1], player.position[2]);

	if (meta.mode === 'entity') {
		const locked = overCancel
			? null
			: findBestAimEntity(player, meta, aimTileX, aimTileY, mapDx, mapDy, ratio);
		_aimState.targetEntity = locked;

		let endPt;
		if (locked && locked.position) {
			const ez = Number.isFinite(locked.position[2])
				? locked.position[2]
				: Altitude.getCellHeight(Math.round(locked.position[0]), Math.round(locked.position[1]));
			endPt = projectWorldToScreen(locked.position[0], locked.position[1], ez);
		} else {
			const tx = Math.round(aimTileX);
			const ty = Math.round(aimTileY);
			endPt = projectWorldToScreen(tx, ty, Altitude.getCellHeight(tx, ty));
		}

		if (startPt && endPt) {
			const isAlly = !!(locked && meta.isFriend && !meta.isEnemy);
			const isEnemy = !!(locked && !isAlly);
			const isBlocked = overCancel || !locked;

			overlay.classList.remove('disabled');
			overlay.classList.toggle('is-blocked', isBlocked);
			overlay.classList.toggle('is-enemy-lock', isEnemy);
			overlay.classList.toggle('is-ally-lock', isAlly);

			line.setAttribute('x1', startPt.x);
			line.setAttribute('y1', startPt.y);
			line.setAttribute('x2', endPt.x);
			line.setAttribute('y2', endPt.y);

			outer.setAttribute('cx', endPt.x);
			outer.setAttribute('cy', endPt.y);
			inner.setAttribute('cx', endPt.x);
			inner.setAttribute('cy', endPt.y);

			label.classList.toggle('is-enemy-lock', isEnemy);
			label.classList.toggle('is-ally-lock', isAlly);
			label.classList.toggle('is-blocked', isBlocked);
			if (overCancel) {
				label.textContent = 'Release to Cancel';
			} else if (locked) {
				label.textContent = `${meta.name} Lv.${meta.level} → ${getAimEntityDisplayName(locked)}`;
			} else {
				label.textContent = `${meta.name} Lv.${meta.level} (No Target)`;
			}
			label.style.left = `${endPt.x}px`;
			label.style.top = `${endPt.y}px`;
			label.classList.remove('disabled');
		}
		return;
	}

	// Ground-targeted skill (Body Relocation, AoE, Traps)
	const tileX = Math.round(aimTileX);
	const tileY = Math.round(aimTileY);
	const tileZ = Altitude.getCellHeight(tileX, tileY);
	const walkable = !!(Altitude.getCellType(tileX, tileY) & Altitude.TYPE.WALKABLE);

	_aimState.tileX = tileX;
	_aimState.tileY = tileY;
	_aimState.walkable = walkable;
	_aimState.targetEntity = null;

	const endPt = projectWorldToScreen(tileX, tileY, tileZ);

	if (startPt && endPt) {
		overlay.classList.remove('disabled', 'is-enemy-lock', 'is-ally-lock');
		overlay.classList.toggle('is-blocked', !walkable || overCancel);

		line.setAttribute('x1', startPt.x);
		line.setAttribute('y1', startPt.y);
		line.setAttribute('x2', endPt.x);
		line.setAttribute('y2', endPt.y);

		outer.setAttribute('cx', endPt.x);
		outer.setAttribute('cy', endPt.y);
		inner.setAttribute('cx', endPt.x);
		inner.setAttribute('cy', endPt.y);

		label.classList.remove('is-enemy-lock', 'is-ally-lock');
		label.classList.toggle('is-blocked', !walkable || overCancel);
		label.textContent = overCancel ? 'Release to Cancel' : `${meta.name} Lv.${meta.level}`;
		label.style.left = `${endPt.x}px`;
		label.style.top = `${endPt.y}px`;
		label.classList.remove('disabled');
	}
}

function finishSkillAim(shouldCast) {
	const root = MobileUI.getRoot();
	if (root) {
		const overlay = root.querySelector('#skillAimOverlay');
		const label = root.querySelector('#skillAimLabel');
		const cancelZone = root.querySelector('#skillCancelZone');
		if (overlay) {
			overlay.classList.add('disabled');
			overlay.classList.remove('is-blocked', 'is-enemy-lock', 'is-ally-lock');
		}
		if (label) {
			label.classList.add('disabled');
			label.classList.remove('is-blocked', 'is-enemy-lock', 'is-ally-lock');
		}
		if (cancelZone) {
			cancelZone.classList.add('disabled');
			cancelZone.classList.remove('is-hovered');
		}
	}

	const state = _aimState;
	_aimState = null;

	if (!state || !shouldCast || state.canceled) {
		return;
	}

	const SkillTargetSelection = UIManager.getComponent('SkillTargetSelection');

	if (state.meta.mode === 'entity') {
		const target = state.targetEntity;
		if (!target || !target.GID) {
			return;
		}
		// Keep enemy Target HUD synced to the mob/enemy you just aimed at
		if (target !== Session.Entity && state.meta.isEnemy) {
			EntityManager.setFocusEntity(target);
		}
		if (SkillTargetSelection && typeof SkillTargetSelection.onUseSkillToId === 'function') {
			SkillTargetSelection.onUseSkillToId(state.meta.skid, state.meta.level, target.GID);
		} else {
			const pkt =
				PACKET.CZ.USE_SKILL2 && PACKETVER.value >= 20190904
					? new PACKET.CZ.USE_SKILL2()
					: new PACKET.CZ.USE_SKILL();
			pkt.SKID = state.meta.skid;
			pkt.selectedLevel = state.meta.level;
			pkt.targetID = target.GID;
			Network.sendPacket(pkt);
		}
		targetPos[0] = -1;
		targetPos[1] = -1;
		return;
	}

	if (SkillTargetSelection && typeof SkillTargetSelection.onUseSkillToPos === 'function') {
		SkillTargetSelection.onUseSkillToPos(state.meta.skid, state.meta.level, state.tileX, state.tileY);
	} else {
		const pkt =
			PACKET.CZ.USE_SKILL_TOGROUND2 && PACKETVER.value >= 20190904
				? new PACKET.CZ.USE_SKILL_TOGROUND2()
				: new PACKET.CZ.USE_SKILL_TOGROUND();
		pkt.SKID = state.meta.skid;
		pkt.selectedLevel = state.meta.level;
		pkt.xPos = state.tileX;
		pkt.yPos = state.tileY;
		Network.sendPacket(pkt);
	}

	targetPos[0] = -1;
	targetPos[1] = -1;
}

/* =========================================================================
 * Top-Center Target Info HUD
 * ========================================================================= */

function loadMobStatsDb() {
	if (_mobStatsDb !== null) {
		return;
	}
	_mobStatsDb = {};
	Client.loadFile(
		'data/mob_stats.json',
		buffer => {
			try {
				const text =
					typeof buffer === 'string'
						? buffer
						: new TextDecoder('utf-8').decode(buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer);
				_mobStatsDb = JSON.parse(text) || {};
			} catch (_e) {
				_mobStatsDb = {};
			}
		},
		() => {}
	);
}

function getTargetTypeLabel(entity) {
	const Ctor = entity.constructor;
	switch (entity.objecttype) {
		case Ctor.TYPE_MOB:
			return 'Monster';
		case Ctor.TYPE_PC:
			return 'Player';
		case Ctor.TYPE_NPC:
			return 'NPC';
		case Ctor.TYPE_HOM:
			return 'Homunculus';
		case Ctor.TYPE_MERC:
			return 'Mercenary';
		case Ctor.TYPE_ELEM:
			return 'Elemental';
		case Ctor.TYPE_PET:
			return 'Pet';
		default:
			return 'Target';
	}
}

function extractPaletteBytes(pal) {
	if (!pal) {
		return null;
	}
	if (pal instanceof Uint8Array && pal.length >= 1024) {
		return pal;
	}
	if (pal.palette instanceof Uint8Array && pal.palette.length >= 1024) {
		return pal.palette;
	}
	if (pal instanceof ArrayBuffer && pal.byteLength >= 1024) {
		return new Uint8Array(pal);
	}
	return null;
}

function decodeRawSprFrame(buffer, customPal) {
	if (!buffer) {
		return null;
	}
	const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
	if (bytes.length < 12 || bytes[0] !== 0x53 || bytes[1] !== 0x50) {
		return null;
	}

	const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const vMinor = bytes[2];
	const vMajor = bytes[3];
	const indexedCount = dv.getUint16(4, true);
	const hasRgbaHeader = vMajor > 1 || (vMajor === 1 && vMinor > 1);
	const rgbaCount = hasRgbaHeader ? dv.getUint16(6, true) : 0;
	let pos = hasRgbaHeader ? 8 : 6;

	if (indexedCount > 0 && bytes.length >= pos + 1024) {
		const isRle = vMajor > 2 || (vMajor === 2 && vMinor >= 1);
		const pal = extractPaletteBytes(customPal) || bytes.subarray(bytes.length - 1024);
		const maxTry = Math.min(indexedCount, 5);

		for (let f = 0; f < maxTry && pos + 4 < bytes.length - 1024; f++) {
			const w = dv.getUint16(pos, true);
			const h = dv.getUint16(pos + 2, true);
			pos += 4;
			if (w <= 0 || h <= 0 || w > 1024 || h > 1024) {
				break;
			}

			const out = new Uint8Array(w * h);
			if (isRle) {
				const rleSize = dv.getUint16(pos, true);
				pos += 2;
				const end = Math.min(pos + rleSize, bytes.length - 1024);
				let j = 0;
				while (pos < end && j < out.length) {
					const c = bytes[pos++];
					if (c === 0) {
						const count = pos < end ? bytes[pos++] : 1;
						j += count === 0 ? 1 : count;
					} else {
						out[j++] = c;
					}
				}
				pos = end;
			} else {
				const len = Math.min(w * h, bytes.length - 1024 - pos);
				out.set(bytes.subarray(pos, pos + len));
				pos += len;
			}

			if (w > 1 || h > 1) {
				for (let k = 0; k < out.length; k++) {
					if (out[k] !== 0) {
						return { frame: { type: 0, width: w, height: h, data: out }, palette: pal };
					}
				}
			}
		}
	}

	if (rgbaCount > 0 && bytes.length >= pos + 4) {
		const w = dv.getUint16(pos, true);
		const h = dv.getUint16(pos + 2, true);
		pos += 4;
		if (w > 0 && h > 0 && w <= 1024 && h <= 1024 && bytes.length >= pos + w * h * 4) {
			const rgba = new Uint8Array(w * h * 4);
			for (let y = 0; y < h; y++) {
				const srcRow = (h - 1 - y) * w * 4;
				const dstRow = y * w * 4;
				for (let x = 0; x < w; x++) {
					const s = pos + srcRow + x * 4;
					const d = dstRow + x * 4;
					rgba[d] = bytes[s + 3];
					rgba[d + 1] = bytes[s + 2];
					rgba[d + 2] = bytes[s + 1];
					rgba[d + 3] = bytes[s];
				}
			}
			return { frame: { type: 1, width: w, height: h, data: rgba }, palette: null };
		}
	}

	return null;
}

function renderSpriteFrameToCanvas(canvas, frame, palette, preRendered) {
	const ctx = canvas.getContext('2d');
	ctx.clearRect(0, 0, canvas.width, canvas.height);

	let srcCanvas = preRendered || null;
	let minX = 0;
	let minY = 0;
	let cropW = 0;
	let cropH = 0;

	if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
		cropW = srcCanvas.width;
		cropH = srcCanvas.height;
	} else if (frame && frame.data && frame.width > 0 && frame.height > 0) {
		const data = frame.data;
		const isRgba =
			frame.type === 1 ||
			data.length === frame.width * frame.height * 4 ||
			(frame.originalWidth &&
				frame.originalHeight &&
				data.length === frame.originalWidth * frame.originalHeight * 4);

		let bufW = frame.width;
		let bufH = frame.height;
		if (frame.originalWidth && frame.originalHeight) {
			const expectedOrig = frame.originalWidth * frame.originalHeight * (isRgba ? 4 : 1);
			const expectedCur = frame.width * frame.height * (isRgba ? 4 : 1);
			if (data.length === expectedOrig && data.length !== expectedCur) {
				bufW = frame.originalWidth;
				bufH = frame.originalHeight;
			}
		}

		const palBytes = extractPaletteBytes(palette);
		if ((!isRgba && !palBytes) || data.length < bufW * bufH * (isRgba ? 4 : 1)) {
			return false;
		}

		if (!_sharedFrameOffCanvas) {
			_sharedFrameOffCanvas = document.createElement('canvas');
		}
		const off = _sharedFrameOffCanvas;
		if (off.width !== bufW) off.width = bufW;
		if (off.height !== bufH) off.height = bufH;
		const offCtx = off.getContext('2d');
		offCtx.clearRect(0, 0, bufW, bufH);
		const img = offCtx.createImageData(bufW, bufH);
		const out = img.data;

		let x0 = bufW;
		let y0 = bufH;
		let x1 = -1;
		let y1 = -1;

		if (isRgba) {
			for (let y = 0; y < bufH; y++) {
				for (let x = 0; x < bufW; x++) {
					const i = (y * bufW + x) * 4;
					const a = data[i + 3];
					if (a > 0) {
						out[i] = data[i];
						out[i + 1] = data[i + 1];
						out[i + 2] = data[i + 2];
						out[i + 3] = a;
						if (x < x0) x0 = x;
						if (y < y0) y0 = y;
						if (x > x1) x1 = x;
						if (y > y1) y1 = y;
					}
				}
			}
		} else {
			for (let y = 0; y < bufH; y++) {
				for (let x = 0; x < bufW; x++) {
					const idx = data[y * bufW + x];
					if (idx !== 0) {
						const p = idx * 4;
						const o = (y * bufW + x) * 4;
						out[o] = palBytes[p];
						out[o + 1] = palBytes[p + 1];
						out[o + 2] = palBytes[p + 2];
						out[o + 3] = 255;
						if (x < x0) x0 = x;
						if (y < y0) y0 = y;
						if (x > x1) x1 = x;
						if (y > y1) y1 = y;
					}
				}
			}
		}

		if (x1 < x0 || y1 < y0) {
			return false;
		}

		offCtx.putImageData(img, 0, 0);
		srcCanvas = off;
		minX = x0;
		minY = y0;
		cropW = x1 - x0 + 1;
		cropH = y1 - y0 + 1;
	} else {
		return false;
	}

	ctx.imageSmoothingEnabled = false;
	const scale = Math.min((canvas.width - 6) / cropW, (canvas.height - 6) / cropH, 2);
	const dw = cropW * scale;
	const dh = cropH * scale;
	const dx = (canvas.width - dw) / 2;
	const dy = (canvas.height - dh) / 2;
	ctx.drawImage(srcCanvas, minX, minY, cropW, cropH, dx, dy, dw, dh);
	return true;
}

function cachePortraitFromCanvas(sprKey, canvas) {
	if (SafariSafeMode.isLowMemoryActive()) {
		return;
	}
	if (_targetSpriteCache[sprKey]) {
		return;
	}
	while (_targetSpriteCacheOrder.length >= C_MAX_SPRITE_CACHE) {
		const oldKey = _targetSpriteCacheOrder.shift();
		const oldCanvas = _targetSpriteCache[oldKey];
		if (oldCanvas) {
			oldCanvas.width = 0;
			oldCanvas.height = 0;
		}
		delete _targetSpriteCache[oldKey];
	}
	const snap = document.createElement('canvas');
	snap.width = canvas.width;
	snap.height = canvas.height;
	snap.getContext('2d').drawImage(canvas, 0, 0);
	_targetSpriteCache[sprKey] = snap;
	_targetSpriteCacheOrder.push(sprKey);
}

let _loadingHudSpr = '';

function buildTargetSpriteKey(entity) {
	const files = entity && entity.files;
	if (!files || !files.body || !files.body.spr) {
		return '';
	}
	const isPc = entity.objecttype === entity.constructor.TYPE_PC && !!(files.head && files.head.spr);
	if (!isPc) {
		return `${files.body.spr}|${files.body.pal || ''}`;
	}
	const parts = ['body', 'head', 'accessory', 'accessory2', 'accessory3'];
	return (
		'pc|' +
		parts
			.map(k => {
				const f = files[k];
				return f ? `${f.spr || ''}:${f.pal || ''}` : '';
			})
			.join('|')
	);
}

function collectPlayerAssetPaths(entity) {
	const files = entity && entity.files;
	if (!files) {
		return [];
	}
	const paths = [];
	['body', 'head', 'accessory', 'accessory2', 'accessory3'].forEach(part => {
		const f = files[part];
		if (!f) {
			return;
		}
		if (f.spr) paths.push(f.spr);
		if (f.act) paths.push(f.act);
		if (f.pal) paths.push(f.pal);
	});
	return paths;
}

function preloadFiles(paths, onDone) {
	if (!paths.length) {
		onDone();
		return;
	}
	let remaining = paths.length;
	let finished = false;
	const step = () => {
		if (finished) {
			return;
		}
		remaining--;
		if (remaining <= 0) {
			finished = true;
			onDone();
		}
	};
	for (let i = 0; i < paths.length; i++) {
		Client.loadFile(paths[i], step, step);
	}
}

function renderPlayerPortraitToCanvas(canvas, entity) {
	if (
		!SpriteRenderer ||
		typeof SpriteRenderer.bind2DContext !== 'function' ||
		typeof entity.renderEntity !== 'function'
	) {
		return false;
	}

	if (!_sharedPlayerOffCanvas) {
		_sharedPlayerOffCanvas = document.createElement('canvas');
		_sharedPlayerOffCanvas.width = 160;
		_sharedPlayerOffCanvas.height = 180;
	}
	const off = _sharedPlayerOffCanvas;
	const offCtx = off.getContext('2d');
	offCtx.clearRect(0, 0, off.width, off.height);

	// Save live entity & camera state so rendering the portrait never affects the in-world player
	const savedDir = entity.direction;
	const savedHeadDir = entity.headDir;
	const savedAction = entity.action;
	const savedHideShadow = entity.hideShadow;
	const savedCamDir = Camera.direction;
	const savedAnim = entity.animation
		? {
				tick: entity.animation.tick,
				frame: entity.animation.frame,
				play: entity.animation.play
			}
		: null;
	const savedWeaponSpr = entity.files && entity.files.weapon ? entity.files.weapon.spr : undefined;
	const savedShieldSpr = entity.files && entity.files.shield ? entity.files.shield.spr : undefined;
	const savedRobeSpr = entity.files && entity.files.robe ? entity.files.robe.spr : undefined;

	try {
		entity.direction = 0;
		entity.headDir = 0;
		entity.action = entity.ACTION ? entity.ACTION.IDLE : 0;
		entity.hideShadow = true;
		Camera.direction = 0;
		if (entity.animation) {
			entity.animation.tick = Renderer.tick;
			entity.animation.frame = 0;
			entity.animation.play = false;
		}
		// Hide weapons/shields/wings so oversized gear doesn't shrink the portrait
		if (entity.files && entity.files.weapon) entity.files.weapon.spr = null;
		if (entity.files && entity.files.shield) entity.files.shield.spr = null;
		if (entity.files && entity.files.robe) entity.files.robe.spr = null;

		SpriteRenderer.bind2DContext(offCtx, Math.floor(off.width / 2), Math.floor(off.height * 0.82));
		SpriteRenderer.shadow = 1;
		SpriteRenderer.angle = 0;
		if (SpriteRenderer.size) {
			SpriteRenderer.size[0] = 100;
			SpriteRenderer.size[1] = 100;
		}
		if (SpriteRenderer.offset) {
			SpriteRenderer.offset[0] = 0;
			SpriteRenderer.offset[1] = 0;
		}
		if (SpriteRenderer.image) {
			SpriteRenderer.image.palette = null;
		}
		if (SpriteRenderer.color) {
			SpriteRenderer.color[0] = 1;
			SpriteRenderer.color[1] = 1;
			SpriteRenderer.color[2] = 1;
			SpriteRenderer.color[3] = 1;
		}
		SpriteRenderer.depth = 0;
		SpriteRenderer.zIndex = 0;

		entity.renderEntity();
	} catch (_e) {
		return false;
	} finally {
		entity.direction = savedDir;
		entity.headDir = savedHeadDir;
		entity.action = savedAction;
		entity.hideShadow = savedHideShadow;
		Camera.direction = savedCamDir;
		if (entity.animation && savedAnim) {
			entity.animation.tick = savedAnim.tick;
			entity.animation.frame = savedAnim.frame;
			entity.animation.play = savedAnim.play;
		}
		if (entity.files && entity.files.weapon && savedWeaponSpr !== undefined) {
			entity.files.weapon.spr = savedWeaponSpr;
		}
		if (entity.files && entity.files.shield && savedShieldSpr !== undefined) {
			entity.files.shield.spr = savedShieldSpr;
		}
		if (entity.files && entity.files.robe && savedRobeSpr !== undefined) {
			entity.files.robe.spr = savedRobeSpr;
		}
	}

	// Auto-crop the composited body + head + headgear silhouette
	const imgData = offCtx.getImageData(0, 0, off.width, off.height).data;
	let x0 = off.width;
	let y0 = off.height;
	let x1 = -1;
	let y1 = -1;

	for (let y = 0; y < off.height; y++) {
		const row = y * off.width * 4;
		for (let x = 0; x < off.width; x++) {
			if (imgData[row + x * 4 + 3] > 10) {
				if (x < x0) x0 = x;
				if (y < y0) y0 = y;
				if (x > x1) x1 = x;
				if (y > y1) y1 = y;
			}
		}
	}

	if (x1 < x0 || y1 < y0) {
		return false;
	}

	const cropW = x1 - x0 + 1;
	const cropH = y1 - y0 + 1;

	const ctx = canvas.getContext('2d');
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.imageSmoothingEnabled = false;

	const scale = Math.min((canvas.width - 4) / cropW, (canvas.height - 4) / cropH, 2);
	const dw = cropW * scale;
	const dh = cropH * scale;
	const dx = (canvas.width - dw) / 2;
	const dy = (canvas.height - dh) / 2;
	ctx.drawImage(off, x0, y0, cropW, cropH, dx, dy, dw, dh);
	return true;
}

function drawTargetSprite(canvas, entity) {
	try {
		if (!canvas || !entity) {
			return;
		}
		// On Safari Low-Memory, skip 2D offscreen sprite compositing on every target swap during combat
		if (SafariSafeMode.isLowMemoryActive()) {
			return;
		}
		const sprKey = buildTargetSpriteKey(entity);
		if (!sprKey) {
			return;
		}
		if (sprKey === _lastHudSpr && (_hudSprDrawn || _loadingHudSpr === sprKey)) {
			return;
		}
		_lastHudSpr = sprKey;
		_hudSprDrawn = false;

		const ctx = canvas.getContext('2d');
		ctx.clearRect(0, 0, canvas.width, canvas.height);

		if (_targetSpriteCache[sprKey]) {
			ctx.imageSmoothingEnabled = false;
			ctx.drawImage(_targetSpriteCache[sprKey], 0, 0, canvas.width, canvas.height);
			_hudSprDrawn = true;
			return;
		}

		// Players: preload body + head + headgears and composite full front-facing character
		const isPc =
			entity.objecttype === entity.constructor.TYPE_PC &&
			!!(entity.files && entity.files.head && entity.files.head.spr);

		if (isPc) {
			_loadingHudSpr = sprKey;
			preloadFiles(collectPlayerAssetPaths(entity), () => {
				if (_loadingHudSpr === sprKey) {
					_loadingHudSpr = '';
				}
				if (_lastHudSpr !== sprKey) {
					return;
				}
				if (renderPlayerPortraitToCanvas(canvas, entity)) {
					cachePortraitFromCanvas(sprKey, canvas);
					_hudSprDrawn = true;
				}
			});
			return;
		}

		// Monsters, NPCs, Pets, Homunculi: existing single-sprite path
		const sprPath = entity.files.body.spr;
		const palPath = entity.files.body.pal;

		const tryRawFallback = customPal => {
			if (typeof Client.getFile !== 'function') {
				return;
			}
			Client.getFile(
				sprPath,
				buffer => {
					try {
						if (!buffer || _lastHudSpr !== sprKey || _hudSprDrawn) {
							return;
						}
						const decoded = decodeRawSprFrame(buffer, customPal);
						if (decoded && renderSpriteFrameToCanvas(canvas, decoded.frame, decoded.palette, null)) {
							cachePortraitFromCanvas(sprKey, canvas);
							_hudSprDrawn = true;
						}
					} catch (_e) {}
				},
				() => {}
			);
		};

		const loadAndDraw = customPal => {
			Client.loadFile(
				sprPath,
				spr => {
					try {
						if (!spr || _lastHudSpr !== sprKey) {
							return;
						}

						if (typeof spr.getCanvasFromFrame === 'function') {
							try {
								const frameCanvas = spr.getCanvasFromFrame(0);
								if (renderSpriteFrameToCanvas(canvas, null, null, frameCanvas)) {
									cachePortraitFromCanvas(sprKey, canvas);
									_hudSprDrawn = true;
									return;
								}
							} catch (_e) {}
						}

						const pal = extractPaletteBytes(customPal) || extractPaletteBytes(spr.palette);
						const frames = spr.frames || [];
						for (let i = 0; i < frames.length; i++) {
							if (renderSpriteFrameToCanvas(canvas, frames[i], pal, null)) {
								cachePortraitFromCanvas(sprKey, canvas);
								_hudSprDrawn = true;
								return;
							}
						}

						tryRawFallback(customPal);
					} catch (_e) {
						tryRawFallback(customPal);
					}
				},
				() => {
					tryRawFallback(customPal);
				}
			);
		};

		if (palPath) {
			Client.loadFile(
				palPath,
				pal => loadAndDraw(pal),
				() => loadAndDraw(null)
			);
		} else {
			loadAndDraw(null);
		}
	} catch (_e) {}
}

function ensureHudDom(root) {
	if (_hudDom && _hudDom.hud && _hudDom.hud.isConnected) {
		return _hudDom;
	}
	const hud = root.querySelector('#targetHud');
	if (!hud) {
		return null;
	}
	_hudDom = {
		hud,
		nameEl: root.querySelector('#targetHudName'),
		typeEl: root.querySelector('#targetHudType'),
		lvEl: root.querySelector('#targetHudLevel'),
		eleEl: root.querySelector('#targetHudElement'),
		fillEl: root.querySelector('#targetHudHpFill'),
		textEl: root.querySelector('#targetHudHpText'),
		canvas: root.querySelector('#targetHudCanvas')
	};
	return _hudDom;
}

function hideTargetHud() {
	const root = MobileUI.getRoot();
	if (!root) {
		return;
	}
	const hud = (_hudDom && _hudDom.hud) || root.querySelector('#targetHud');
	if (hud && !hud.classList.contains('disabled')) {
		hud.classList.add('disabled');
	}
	_lastHudGid = -1;
	_lastHudHp = -1;
	_lastHudMaxHp = -1;
	_lastHudName = '';
	_lastHudSpr = '';
	_hudSprDrawn = false;
}

function updateTargetHud() {
	const root = MobileUI.getRoot();
	if (!root || !Session.Playing) {
		hideTargetHud();
		return;
	}
	if (_powerSaveActive) {
		return;
	}

	const entity = EntityManager.getFocusEntity();
	if (
		!entity ||
		entity === Session.Entity ||
		entity.action === entity.ACTION.DIE ||
		!EntityManager.get(entity.GID)
	) {
		hideTargetHud();
		return;
	}

	const Ctor = entity.constructor;
	if (entity.objecttype === Ctor.TYPE_ITEM || entity.objecttype === Ctor.TYPE_WARP) {
		hideTargetHud();
		return;
	}

	const dom = ensureHudDom(root);
	if (!dom) {
		return;
	}

	const mobId = entity.job || entity._job;
	const dbInfo = (_mobStatsDb && mobId && _mobStatsDb[mobId]) || null;
	const name =
		(entity.display && entity.display.name) ||
		(dbInfo && dbInfo.name) ||
		getTargetTypeLabel(entity);

	const rawHp = entity.life ? entity.life.hp : -1;
	const rawMax = entity.life ? entity.life.hp_max : -1;
	const hpMax = rawMax > 0 ? rawMax : dbInfo && dbInfo.hp > 0 ? dbInfo.hp : -1;
	const hp = rawHp >= 0 && rawMax > 0 ? rawHp : hpMax;

	const isNewTarget = entity.GID !== _lastHudGid;
	if (!isNewTarget && _hudSprDrawn && hp === _lastHudHp && hpMax === _lastHudMaxHp && name === _lastHudName) {
		return;
	}

	if (dom.hud.classList.contains('disabled')) {
		dom.hud.classList.remove('disabled');
	}

	if (isNewTarget || name !== _lastHudName) {
		if (dom.nameEl) dom.nameEl.textContent = name;
		if (dom.typeEl) dom.typeEl.textContent = getTargetTypeLabel(entity);
	}

	if (isNewTarget) {
		const lv = entity.level || (dbInfo && dbInfo.lv) || 0;
		if (dom.lvEl) {
			if (lv > 0) {
				dom.lvEl.textContent = `Lv ${lv}`;
				dom.lvEl.classList.remove('disabled');
			} else {
				dom.lvEl.classList.add('disabled');
			}
		}

		const ele = entity.element || (dbInfo && dbInfo.ele) || '';
		if (dom.eleEl) {
			if (ele) {
				const baseEle = String(ele).split(/\s+/)[0].toLowerCase();
				dom.eleEl.textContent = ele;
				dom.eleEl.style.backgroundColor = ELEMENT_COLORS[baseEle] || '#475569';
				dom.eleEl.classList.remove('disabled');
			} else {
				dom.eleEl.classList.add('disabled');
			}
		}
	}

	if (isNewTarget || hp !== _lastHudHp || hpMax !== _lastHudMaxHp) {
		if (hpMax > 0) {
			const clampedHp = Math.max(0, Math.min(hp, hpMax));
			const ratio = Math.max(0, Math.min(1, clampedHp / hpMax));
			if (dom.fillEl) dom.fillEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
			if (dom.textEl) dom.textEl.textContent = `${clampedHp} / ${hpMax}`;
		} else {
			if (dom.fillEl) dom.fillEl.style.transform = 'scaleX(1)';
			if (dom.textEl) dom.textEl.textContent = 'HP ???';
		}
	}

	_lastHudGid = entity.GID;
	_lastHudHp = hp;
	_lastHudMaxHp = hpMax;
	_lastHudName = name;

	if (isNewTarget || !_hudSprDrawn) {
		drawTargetSprite(dom.canvas, entity);
	}
}

function startHudTimers() {
	if (!_targetHudTimer) {
		_targetHudTimer = setInterval(updateTargetHud, 150);
	}
	if (!_nearbyRadarTimer) {
		_nearbyRadarTimer = setInterval(() => updateNearbyRadar(false), 350);
	}
}

function stopHudTimers() {
	if (_targetHudTimer) {
		clearInterval(_targetHudTimer);
		_targetHudTimer = null;
	}
	if (_nearbyRadarTimer) {
		clearInterval(_nearbyRadarTimer);
		_nearbyRadarTimer = null;
	}
	_lastRadarSig = '';
}

function setupTargetHud(root) {
	loadMobStatsDb();

	bindButton(root, '#targetHudClose', e => {
		const focus = EntityManager.getFocusEntity();
		if (focus) {
			focus.onFocusEnd();
			EntityManager.setFocusEntity(null);
		}
		hideTargetHud();
		updateNearbyRadar(true);
		stopPropagation(e);
	});

	const hudEl = root.querySelector('#targetHud');
	if (hudEl && !hudEl.__targetDragBound) {
		hudEl.__targetDragBound = true;
		['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown'].forEach(evt => {
			hudEl.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
		let activeId = null;
		let startX = 0;
		let startY = 0;
		let origLeft = 0;
		let origTop = 0;
		let moved = false;

		hudEl.addEventListener('pointerdown', e => {
			if (e.button !== undefined && e.button !== 0) return;
			if (e.target && e.target.closest('#targetHudClose, button')) return;
			activeId = e.pointerId;
			moved = false;
			const rect = hudEl.getBoundingClientRect();
			origLeft = rect.left;
			origTop = rect.top;
			startX = e.clientX;
			startY = e.clientY;
			hudEl.classList.add('is-dragging');
			try { hudEl.setPointerCapture(e.pointerId); } catch (_err) {}
			e.stopPropagation();
		});

		hudEl.addEventListener('pointermove', e => {
			if (activeId !== e.pointerId) return;
			const dx = e.clientX - startX;
			const dy = e.clientY - startY;
			if (!moved && Math.hypot(dx, dy) < 5) return;
			moved = true;
			const viewW = Renderer.width || window.innerWidth;
			const viewH = Renderer.height || window.innerHeight;
			const tw = hudEl.offsetWidth || 184;
			const th = hudEl.offsetHeight || 62;
			const nextLeft = Math.max(4, Math.min(viewW - tw - 4, origLeft + dx));
			const nextTop = Math.max(4, Math.min(viewH - th - 4, origTop + dy));
			hudEl.style.left = `${Math.round(nextLeft)}px`;
			hudEl.style.top = `${Math.round(nextTop)}px`;
			hudEl.style.right = 'auto';
			hudEl.style.bottom = 'auto';
			hudEl.style.transform = 'none';
			e.stopPropagation();
		});

		const finishTargetDrag = e => {
			if (activeId !== e.pointerId) return;
			activeId = null;
			hudEl.classList.remove('is-dragging');
			try { hudEl.releasePointerCapture(e.pointerId); } catch (_err) {}
			if (moved) {
				const rect = hudEl.getBoundingClientRect();
				const layout = getOrientationLayout();
				layout.targetHudX = Math.round(rect.left);
				layout.targetHudY = Math.round(rect.top);
				_preferences.save();
			}
		};
		hudEl.addEventListener('pointerup', finishTargetDrag);
		hudEl.addEventListener('pointercancel', finishTargetDrag);
	}

	startHudTimers();
}

function parseTexts(content, out = {}) {
	content.split(/\r?\n/).forEach(line => {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('//')) {
			return;
		}
		const separator = trimmed.indexOf('=');
		if (separator < 1) {
			return;
		}
		const id = trimmed.slice(0, separator).trim();
		const text = trimmed
			.slice(separator + 1)
			.trim()
			.replace(/\\n/g, '\n');
		if (id) {
			out[id] = text;
		}
	});
	return out;
}

function getText(id, arg) {
	const text = _texts[id] ?? id;
	return arg === undefined ? text : text.replace('%s', arg);
}

function loadTexts() {
	Client.loadFile(
		C_LANG_FILE,
		buffer => {
			const data = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer;
			parseTexts(new TextDecoder('utf-8').decode(data), _texts);
			applyTexts();
		},
		() => {}
	);
}

function applyTexts() {
	const root = MobileUI.getRoot();

	root.querySelectorAll('button[id]').forEach(button => {
		const arg = button.dataset.tipArg;
		const id = arg !== undefined ? 'TIP_skillKey' : `TIP_${button.id}`;
		if (id in _texts) {
			button.dataset.tip = getText(id, arg);
		}
	});

	root.querySelector('#guideTitle').textContent = getText('GUIDE_TITLE');
	root.querySelector('#guideNeverLabel').textContent = getText('GUIDE_NEVER_SHOW');
	root.querySelector('#guideCloseButton').title = getText('GUIDE_CLOSE');
	buildGuide(root);
	refreshSkillDeck();
}

function buildGuide(root) {
	const body = root.querySelector('#guideBody');
	body.textContent = '';

	const addParagraph = id => {
		const p = document.createElement('p');
		p.textContent = getText(id);
		body.appendChild(p);
	};

	addParagraph('GUIDE_INTRO');
	addParagraph('GUIDE_COMMAND');

	GUIDE_SECTIONS.forEach(section => {
		const title = document.createElement('div');
		title.className = 'guideSection';
		title.textContent = getText(section.title);
		body.appendChild(title);

		section.entries.forEach(entry => {
			const button = entry.button ? root.querySelector(entry.button) : null;

			const row = document.createElement('div');
			row.className = 'guideEntry';

			const icon = document.createElement('span');
			icon.className = 'guideIcon';
			if (button && button.querySelector('svg')) {
				icon.innerHTML = button.innerHTML;
				icon.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
			} else {
				icon.textContent = button ? button.textContent.trim() : entry.icon;
			}

			const text = document.createElement('div');
			text.className = 'guideText';

			const label = document.createElement('div');
			label.className = 'guideLabel';
			label.textContent = getText(entry.key ? `TIP_${entry.key}` : entry.label);

			const desc = document.createElement('div');
			desc.textContent = getText(entry.key ? `DESC_${entry.key}` : entry.desc);

			text.appendChild(label);
			text.appendChild(desc);
			row.appendChild(icon);
			row.appendChild(text);
			body.appendChild(row);
		});
	});
}

function showGuide() {
	const root = MobileUI.getRoot();
	const guide = root.querySelector('#guideWindow');

	if (MobileUI._host.style.display === 'none') {
		MobileUI._host.style.display = 'block';
		root.querySelector('#MobileUI').classList.add('guideOnly');
	}

	root.querySelector('#guideNeverShow').checked = _preferences.guideNeverShow;
	root.querySelector('#guideBody').scrollTop = 0;
	guide.classList.remove('disabled');
	guideShownThisSession = true;
	syncHostZIndex();
}

function hideGuide() {
	const root = MobileUI.getRoot();
	const container = root.querySelector('#MobileUI');

	root.querySelector('#guideWindow').classList.add('disabled');

	if (container.classList.contains('guideOnly')) {
		container.classList.remove('guideOnly');
		MobileUI._host.style.display = 'none';
	}
	syncHostZIndex();
}

function showGuideOnActivate() {
	if (guideShownThisSession || _preferences.guideNeverShow) {
		return false;
	}
	showGuide();
	return true;
}

function setupGuide(root) {
	const guide = root.querySelector('#guideWindow');

	['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click'].forEach(type => {
		guide.addEventListener(type, event => event.stopPropagation());
	});

	const body = root.querySelector('#guideBody');
	let lastY = 0;
	body.addEventListener(
		'touchstart',
		event => {
			lastY = event.touches[0].clientY;
		},
		{ passive: true }
	);
	body.addEventListener(
		'touchmove',
		event => {
			const y = event.touches[0].clientY;
			body.scrollTop += lastY - y;
			lastY = y;
			event.preventDefault();
		},
		{ passive: false }
	);

	root.querySelector('#guideNeverShow').addEventListener('change', event => {
		_preferences.guideNeverShow = event.target.checked;
		_preferences.save();
	});

	bindButton(root, '#guideCloseButton', e => {
		hideGuide();
		stopPropagation(e);
	});

	ProcessCommand.add('mobileguide', getText('GUIDE_TITLE'), showGuide, [], false);
}

/* =========================================================================
 * Hotkey Picker Modal (Tap "+" slot or long-press filled slot to bind)
 * ========================================================================= */

function getLearnedSkills() {
	const results = [];
	const seen = new Set();
	const skillListComp =
		UIManager.getComponent('SkillList') ||
		UIManager.getComponent('SkillListV0') ||
		UIManager.getComponent('SkillListMER');

	const pushSkill = sk => {
		if (!sk || !sk.SKID || seen.has(sk.SKID)) {
			return;
		}
		const lvl = Number(sk.level) || 0;
		if (lvl <= 0) {
			return;
		}
		if (typeof sk.type === 'number' && sk.type === 0) {
			return;
		}
		const info = SkillInfo[sk.SKID];
		if (!info) {
			return;
		}
		seen.add(sk.SKID);
		results.push({
			SKID: sk.SKID,
			level: lvl,
			selectedLevel: lvl,
			name: info.SkillName || sk.skillName || `Skill #${sk.SKID}`,
			resName: info.Name || ''
		});
	};

	if (skillListComp) {
		if (typeof skillListComp.getSkills === 'function') {
			const list = skillListComp.getSkills();
			if (Array.isArray(list)) {
				list.forEach(pushSkill);
			}
		}
		if (results.length === 0 && Array.isArray(skillListComp.list)) {
			skillListComp.list.forEach(pushSkill);
		}
		if (results.length === 0 && typeof skillListComp.getSkillById === 'function') {
			const keys = Object.keys(SkillInfo);
			for (let i = 0; i < keys.length; i++) {
				const skid = parseInt(keys[i], 10);
				if (!isNaN(skid)) {
					const sk = skillListComp.getSkillById(skid);
					if (sk) {
						pushSkill(sk);
					}
				}
			}
		}
	}

	results.sort((a, b) => a.name.localeCompare(b.name));
	return results;
}

function getInventoryEntries(tab) {
	const invComp = UIManager.getComponent('Inventory');
	let rawList = [];

	if (invComp) {
		if (Array.isArray(invComp.list)) {
			rawList = invComp.list;
		} else if (typeof invComp.getUI === 'function' && invComp.getUI() && Array.isArray(invComp.getUI().list)) {
			rawList = invComp.getUI().list;
		}
	}

	const equipTypes = new Set(
		[ItemType.WEAPON, ItemType.ARMOR, ItemType.SHADOWGEAR, ItemType.EQUIP, ItemType.PETEQUIP].filter(
			v => v !== undefined
		)
	);
	const usableTypes = new Set(
		[
			ItemType.HEALING,
			ItemType.USABLE,
			ItemType.DELAYCONSUME,
			ItemType.CASH,
			ItemType.AMMO,
			ItemType.THROWWEAPON
		].filter(v => v !== undefined)
	);

	const byId = new Map();

	for (let i = 0; i < rawList.length; i++) {
		const item = rawList[i];
		if (!item || !item.ITID) {
			continue;
		}
		const isEquip = equipTypes.has(item.type);
		const isUsable = usableTypes.has(item.type);

		if (tab === 'equip' && !isEquip) {
			continue;
		}
		if (tab === 'items' && !isUsable) {
			continue;
		}

		const it = DB.getItemInfo(item.ITID);
		if (!it) {
			continue;
		}

		const existing = byId.get(item.ITID);
		if (existing) {
			existing.count += item.count || 1;
		} else {
			byId.set(item.ITID, {
				ITID: item.ITID,
				count: item.count || 1,
				name: DB.getItemName(item, { showItemOptions: false }) || it.identifiedDisplayName || `Item #${item.ITID}`,
				resName: item.IsIdentified !== false ? it.identifiedResourceName : it.unidentifiedResourceName,
				rawItem: item
			});
		}
	}

	return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function loadPickerIcon(resName, targetEl) {
	if (!resName || !targetEl) {
		return;
	}
	const path = `${DB.INTERFACE_PATH}item/${resName}.bmp`;
	targetEl.dataset.roIconKey = resName;
	Client.loadFile(path, url => {
		if (!url || !targetEl || targetEl.dataset.roIconKey !== resName) {
			return;
		}
		_pickerIconUrlCache[resName] = url;
		targetEl.style.backgroundImage = `url("${url}")`;
	});
}

function assignSlotToShortCut(slotIndex, isSkill, id, count, rawItem, resName) {
	const ShortCut = UIManager.getComponent('ShortCut');
	const meta = id > 0 ? { isSkill: !!isSkill, id, level: isSkill ? count : 0 } : null;

	if (meta) {
		_shortcutIconCache[slotIndex] = Object.assign(_shortcutIconCache[slotIndex] || {}, meta);
	}

	if (ShortCut && typeof ShortCut.assignSlot === 'function') {
		ShortCut.assignSlot(slotIndex, isSkill, id, count);
		return;
	}

	let appliedToShortCut = false;
	if (ShortCut && id > 0) {
		const scRoot = ShortCut.getRoot ? ShortCut.getRoot() : ShortCut._shadow || ShortCut._host;
		if (scRoot) {
			const containers = scRoot.querySelectorAll('.container');
			const targetSlot = containers[slotIndex];
			if (targetSlot && typeof DataTransfer !== 'undefined') {
				try {
					const dt = new DataTransfer();
					const payload = isSkill
						? { type: 'skill', from: 'SkillList', data: { SKID: id, level: count } }
						: {
								type: 'item',
								from: 'Inventory',
								data: rawItem || { ITID: id, count: count || 1, IsIdentified: true }
							};
					dt.setData('Text', JSON.stringify(payload));
					const dropEvt = new DragEvent('drop', {
						bubbles: true,
						cancelable: true,
						dataTransfer: dt
					});
					targetSlot.dispatchEvent(dropEvt);
					appliedToShortCut = true;
				} catch (_e) {
					appliedToShortCut = false;
				}
			}
		}
	}

	if (!appliedToShortCut) {
		if (ShortCut && typeof ShortCut.onChange === 'function') {
			ShortCut.onChange(slotIndex, isSkill ? 1 : 0, id, count);
		}
		if (id === 0) {
			MobileUI.updateShortcutIcon(slotIndex, null, 0, null);
		} else if (resName) {
			Client.loadFile(`${DB.INTERFACE_PATH}item/${resName}.bmp`, url => {
				MobileUI.updateShortcutIcon(slotIndex, url, isSkill ? 0 : count, meta);
			});
		}
	}
}

function renderPickerSlotStrip(root) {
	const strip = root.querySelector('#pickerSlotStrip');
	if (!strip) {
		return;
	}
	strip.innerHTML = '';

	const rowStart = Math.floor(_pickerSlotIndex / 9) * 9;
	for (let i = 0; i < 9; i++) {
		const idx = rowStart + i;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className =
			'pickerSlotBtn' +
			(idx === _pickerSlotIndex ? ' is-selected' : '') +
			(_shortcutIconCache[idx] && _shortcutIconCache[idx].iconUrl ? ' has-binding' : '');
		btn.textContent = SHORTCUT_LABELS[idx] || String(i + 1);
		btn.addEventListener('click', e => {
			e.stopPropagation();
			_pickerSlotIndex = idx;
			updatePickerHeaderAndStrip(root);
		});
		strip.appendChild(btn);
	}
}

function updatePickerHeaderAndStrip(root) {
	const badge = root.querySelector('#pickerSlotBadge');
	if (badge) {
		badge.textContent = SHORTCUT_LABELS[_pickerSlotIndex] || '';
	}
	const clearBtn = root.querySelector('#pickerClearButton');
	if (clearBtn) {
		clearBtn.disabled = !(_shortcutIconCache[_pickerSlotIndex] && _shortcutIconCache[_pickerSlotIndex].iconUrl);
	}
	renderPickerSlotStrip(root);
}

function renderPickerGrid(root) {
	const grid = root.querySelector('#pickerGrid');
	if (!grid) {
		return;
	}
	grid.innerHTML = '';

	const query = _pickerSearch.trim().toLowerCase();

	if (_pickerTab === 'skills') {
		const skills = getLearnedSkills().filter(sk => !query || sk.name.toLowerCase().includes(query));
		if (skills.length === 0) {
			grid.innerHTML = '<div class="pickerEmpty">No active skills found</div>';
			return;
		}

		skills.forEach(sk => {
			const card = document.createElement('div');
			card.className = 'pickerCard';

			const iconEl = document.createElement('div');
			iconEl.className = 'pickerCardIcon';
			loadPickerIcon(sk.resName, iconEl);

			const infoEl = document.createElement('div');
			infoEl.className = 'pickerCardInfo';
			infoEl.innerHTML =
				`<div class="pickerCardName" title="${sk.name.replace(/"/g, '&quot;')}">${sk.name}</div>` +
				`<div class="pickerCardSub">Skill</div>`;

			card.appendChild(iconEl);
			card.appendChild(infoEl);

			const stepper = document.createElement('div');
			stepper.className = 'pickerLvlStepper';

			const lvlVal = document.createElement('span');
			lvlVal.className = 'pickerLvlVal';
			lvlVal.textContent = `Lv.${sk.selectedLevel}`;

			if (sk.level > 1) {
				const minusBtn = document.createElement('button');
				minusBtn.type = 'button';
				minusBtn.className = 'pickerLvlBtn';
				minusBtn.textContent = '-';
				minusBtn.addEventListener('click', e => {
					e.stopPropagation();
					sk.selectedLevel = Math.max(1, sk.selectedLevel - 1);
					lvlVal.textContent = `Lv.${sk.selectedLevel}`;
				});

				const plusBtn = document.createElement('button');
				plusBtn.type = 'button';
				plusBtn.className = 'pickerLvlBtn';
				plusBtn.textContent = '+';
				plusBtn.addEventListener('click', e => {
					e.stopPropagation();
					sk.selectedLevel = Math.min(sk.level, sk.selectedLevel + 1);
					lvlVal.textContent = `Lv.${sk.selectedLevel}`;
				});

				stepper.appendChild(minusBtn);
				stepper.appendChild(lvlVal);
				stepper.appendChild(plusBtn);
			} else {
				stepper.appendChild(lvlVal);
			}

			card.appendChild(stepper);

			card.addEventListener('click', e => {
				e.stopPropagation();
				assignSlotToShortCut(_pickerSlotIndex, true, sk.SKID, sk.selectedLevel, null, sk.resName);
				const status = root.querySelector('#pickerStatusText');
				if (status) {
					status.textContent = `Assigned ${sk.name} (Lv.${sk.selectedLevel}) to ${SHORTCUT_LABELS[_pickerSlotIndex]}`;
				}
				updatePickerHeaderAndStrip(root);
			});

			grid.appendChild(card);
		});
		return;
	}

	const items = getInventoryEntries(_pickerTab).filter(it => !query || it.name.toLowerCase().includes(query));
	if (items.length === 0) {
		grid.innerHTML = `<div class="pickerEmpty">No ${_pickerTab === 'equip' ? 'equipment' : 'usable items'} in inventory</div>`;
		return;
	}

	items.forEach(it => {
		const card = document.createElement('div');
		card.className = 'pickerCard';

		const iconEl = document.createElement('div');
		iconEl.className = 'pickerCardIcon';
		loadPickerIcon(it.resName, iconEl);

		const infoEl = document.createElement('div');
		infoEl.className = 'pickerCardInfo';
		infoEl.innerHTML =
			`<div class="pickerCardName" title="${it.name.replace(/"/g, '&quot;')}">${it.name}</div>` +
			`<div class="pickerCardSub">${_pickerTab === 'equip' ? 'Equip Swap' : `Qty: ${it.count}`}</div>`;

		card.appendChild(iconEl);
		card.appendChild(infoEl);

		card.addEventListener('click', e => {
			e.stopPropagation();
			assignSlotToShortCut(_pickerSlotIndex, false, it.ITID, it.count, it.rawItem, it.resName);
			const status = root.querySelector('#pickerStatusText');
			if (status) {
				status.textContent = `Assigned ${it.name} to ${SHORTCUT_LABELS[_pickerSlotIndex]}`;
			}
			updatePickerHeaderAndStrip(root);
		});

		grid.appendChild(card);
	});
}

function openHotkeyPicker(slotIndex) {
	const root = MobileUI.getRoot();
	if (!root || isEditMode) {
		return;
	}

	_pickerOpen = true;
	_pickerSlotIndex = slotIndex;
	_pickerSearch = '';

	const searchInput = root.querySelector('#pickerSearchInput');
	if (searchInput) {
		searchInput.value = '';
	}

	const status = root.querySelector('#pickerStatusText');
	if (status) {
		status.textContent =
			_shortcutIconCache[slotIndex] && _shortcutIconCache[slotIndex].iconUrl
				? `Select replacement or Clear ${SHORTCUT_LABELS[slotIndex]}`
				: `Tap a skill or item for ${SHORTCUT_LABELS[slotIndex]}`;
	}

	root.querySelectorAll('.pickerTab').forEach(btn => {
		btn.classList.toggle('is-active', btn.dataset.tab === _pickerTab);
	});

	updatePickerHeaderAndStrip(root);
	renderPickerGrid(root);

	const overlay = root.querySelector('#hotkeyPickerOverlay');
	if (overlay) {
		overlay.classList.remove('disabled');
	}
	syncHostZIndex();
}

function closeHotkeyPicker() {
	const root = MobileUI.getRoot();
	_pickerOpen = false;
	if (!root) {
		return;
	}
	const overlay = root.querySelector('#hotkeyPickerOverlay');
	if (overlay) {
		overlay.classList.add('disabled');
	}
	syncHostZIndex();
}

function setupHotkeyPicker(root) {
	const overlay = root.querySelector('#hotkeyPickerOverlay');
	const modal = root.querySelector('#hotkeyPickerModal');
	if (!overlay || !modal) {
		return;
	}

	['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown'].forEach(
		type => {
			overlay.addEventListener(type, e => e.stopPropagation());
		}
	);

	overlay.addEventListener('click', e => {
		if (e.target === overlay) {
			closeHotkeyPicker();
		}
	});

	root.querySelector('#pickerCloseButton')?.addEventListener('click', () => closeHotkeyPicker());
	root.querySelector('#pickerDoneButton')?.addEventListener('click', () => closeHotkeyPicker());

	root.querySelector('#pickerClearButton')?.addEventListener('click', () => {
		assignSlotToShortCut(_pickerSlotIndex, false, 0, 0, null, null);
		const status = root.querySelector('#pickerStatusText');
		if (status) {
			status.textContent = `Cleared ${SHORTCUT_LABELS[_pickerSlotIndex]}`;
		}
		updatePickerHeaderAndStrip(root);
	});

	root.querySelectorAll('.pickerTab').forEach(tabBtn => {
		tabBtn.addEventListener('click', () => {
			_pickerTab = tabBtn.dataset.tab;
			root.querySelectorAll('.pickerTab').forEach(b => b.classList.toggle('is-active', b === tabBtn));
			renderPickerGrid(root);
		});
	});

	const searchInput = root.querySelector('#pickerSearchInput');
	if (searchInput) {
		searchInput.addEventListener('input', e => {
			_pickerSearch = e.target.value || '';
			renderPickerGrid(root);
		});
	}

	const grid = root.querySelector('#pickerGrid');
	if (grid) {
		let lastY = 0;
		grid.addEventListener(
			'touchstart',
			e => {
				if (e.touches && e.touches.length === 1) {
					lastY = e.touches[0].clientY;
				}
			},
			{ passive: true }
		);
		grid.addEventListener(
			'touchmove',
			e => {
				if (e.touches && e.touches.length === 1) {
					const y = e.touches[0].clientY;
					grid.scrollTop += lastY - y;
					lastY = y;
				}
			},
			{ passive: true }
		);
	}
}

/* --- Layout Editor (Move & Resize Controls) --- */
function applyControllerLayout() {
	const root = MobileUI.getRoot();
	if (!root) {
		return;
	}

	const key = getOrientationKey();
	const layout = getOrientationLayout();

	const titleEl = root.querySelector('.editorTitle');
	if (titleEl) {
		titleEl.textContent = `EDIT CONTROLS · ${key.toUpperCase()}`;
	}

	const joystick = root.querySelector('#joystickContainer');
	const pad = root.querySelector('#buttonContainer');
	const leftBar = root.querySelector('#leftBar');
	const rightBar = root.querySelector('#rightBar');

	const jScale = layout.joystickScale || 1;
	const pScale = layout.padScale || 1;
	const sScale = layout.sideBarsScale || 1;

	if (joystick) {
		joystick.style.transform = `scale(${jScale})`;
		if (layout.joystickX !== null && layout.joystickY !== null) {
			joystick.style.left = `${layout.joystickX}%`;
			joystick.style.top = `${layout.joystickY}%`;
			joystick.style.bottom = 'auto';
			joystick.style.right = 'auto';
			clampElementToViewport(joystick, layout, 'joystickX', 'joystickY');
		} else {
			joystick.style.left = '';
			joystick.style.top = '';
			joystick.style.bottom = '';
			joystick.style.right = '';
		}
	}

	if (pad) {
		pad.style.transform = `scale(${pScale})`;
		if (layout.padX !== null && layout.padY !== null) {
			pad.style.left = `${layout.padX}%`;
			pad.style.top = `${layout.padY}%`;
			pad.style.bottom = 'auto';
			pad.style.right = 'auto';
			clampElementToViewport(pad, layout, 'padX', 'padY');
		} else {
			pad.style.left = '';
			pad.style.top = '';
			pad.style.bottom = '';
			pad.style.right = '';
		}
	}

	if (leftBar) {
		if (layout.leftBarX !== null && layout.leftBarY !== null) {
			leftBar.style.left = `${layout.leftBarX}%`;
			leftBar.style.top = `${layout.leftBarY}%`;
			leftBar.style.bottom = 'auto';
			leftBar.style.right = 'auto';
			leftBar.style.transform = `scale(${sScale})`;
			clampElementToViewport(leftBar, layout, 'leftBarX', 'leftBarY');
		} else {
			leftBar.style.left = '';
			leftBar.style.top = '';
			leftBar.style.bottom = '';
			leftBar.style.right = '';
			leftBar.style.transform =
				key === 'landscape' && window.innerHeight <= 600
					? `translateY(-50%) scale(${sScale})`
					: `translate(0, 50%) scale(${sScale})`;
		}
	}

	if (rightBar) {
		if (layout.rightBarX !== null && layout.rightBarY !== null) {
			rightBar.style.left = `${layout.rightBarX}%`;
			rightBar.style.top = `${layout.rightBarY}%`;
			rightBar.style.bottom = 'auto';
			rightBar.style.right = 'auto';
			rightBar.style.transform = `scale(${sScale})`;
			clampElementToViewport(rightBar, layout, 'rightBarX', 'rightBarY');
		} else {
			rightBar.style.left = '';
			rightBar.style.top = '';
			rightBar.style.bottom = '';
			rightBar.style.right = '';
			rightBar.style.transform = `scale(${sScale})`;
		}
	}

	const targetHudEl = root.querySelector('#targetHud');
	if (targetHudEl) {
		if (layout.targetHudX !== null && layout.targetHudY !== null) {
			const viewW = Renderer.width || window.innerWidth;
			const viewH = Renderer.height || window.innerHeight;
			const tw = targetHudEl.offsetWidth || 184;
			const th = targetHudEl.offsetHeight || 62;
			const tx = Math.max(4, Math.min(viewW - tw - 4, Number(layout.targetHudX) || 8));
			const ty = Math.max(4, Math.min(viewH - th - 4, Number(layout.targetHudY) || 56));
			targetHudEl.style.left = `${Math.round(tx)}px`;
			targetHudEl.style.top = `${Math.round(ty)}px`;
			targetHudEl.style.right = 'auto';
			targetHudEl.style.bottom = 'auto';
			targetHudEl.style.transform = 'none';
		} else {
			targetHudEl.style.left = '';
			targetHudEl.style.top = '';
			targetHudEl.style.right = '';
			targetHudEl.style.bottom = '';
			targetHudEl.style.transform = '';
		}
	}

	const jSlider = root.querySelector('#joystickSizeSlider');
	const jVal = root.querySelector('#joystickSizeVal');
	if (jSlider && jVal) {
		jSlider.value = jScale;
		jVal.textContent = `${Math.round(jScale * 100)}%`;
	}

	const pSlider = root.querySelector('#padSizeSlider');
	const pVal = root.querySelector('#padSizeVal');
	if (pSlider && pVal) {
		pSlider.value = pScale;
		pVal.textContent = `${Math.round(pScale * 100)}%`;
	}

	const sSlider = root.querySelector('#sideBarsSizeSlider');
	const sVal = root.querySelector('#sideBarsSizeVal');
	if (sSlider && sVal) {
		sSlider.value = sScale;
		sVal.textContent = `${Math.round(sScale * 100)}%`;
	}
}

function toggleEditMode(event) {
	const now = Date.now();
	if (now - _lastEditToggleAt < 280) {
		return;
	}
	_lastEditToggleAt = now;
	setEditMode(!isEditMode);
	if (event) {
		stopPropagation(event);
	}
}

function setEditMode(enabled) {
	const root = MobileUI.getRoot();
	isEditMode = !!enabled;

	if (isEditMode) {
		stopDrag();
		finishSkillAim(false);
		if (_pickerOpen) {
			closeHotkeyPicker();
		}
		if (AutoHunt && typeof AutoHunt.closeConfig === 'function') {
			AutoHunt.closeConfig();
		}
	}

	if (root) {
		const container = root.querySelector('#MobileUI');
		const editorBar = root.querySelector('#layoutEditorBar');
		const editBtn = root.querySelector('#editLayoutButton');

		if (container) {
			container.classList.toggle('edit-mode', isEditMode);
		}
		if (editorBar) {
			editorBar.classList.toggle('disabled', !isEditMode);
			editorBar.style.display = isEditMode ? 'flex' : '';
		}
		if (editBtn) {
			editBtn.classList.toggle('active', isEditMode);
		}
	}

	syncHostZIndex();

	if (!isEditMode) {
		_preferences.save();
	}
}

function makeControllerDraggable(el, prefXKey, prefYKey, scaleKey) {
	if (!el) {
		return;
	}

	let dragging = false;
	let startClientX = 0;
	let startClientY = 0;
	let startLeftPx = 0;
	let startTopPx = 0;

	const onStart = event => {
		if (!isEditMode) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();

		const pt = event.touches ? event.touches[0] : event;
		const layout = getOrientationLayout();
		const beforeRect = el.getBoundingClientRect();

		// Lock element onto explicit % coordinates without visual jump on first drag
		if (layout[prefXKey] === null || layout[prefYKey] === null) {
			const curScale = layout[scaleKey] || 1;
			el.style.transform = `scale(${curScale})`;
			el.style.right = 'auto';
			el.style.bottom = 'auto';
			el.style.left = `${(beforeRect.left / window.innerWidth) * 100}%`;
			el.style.top = `${(beforeRect.top / window.innerHeight) * 100}%`;

			const afterRect = el.getBoundingClientRect();
			const fixedLeft = beforeRect.left + (beforeRect.left - afterRect.left);
			const fixedTop = beforeRect.top + (beforeRect.top - afterRect.top);
			layout[prefXKey] = (fixedLeft / window.innerWidth) * 100;
			layout[prefYKey] = (fixedTop / window.innerHeight) * 100;
			el.style.left = `${layout[prefXKey]}%`;
			el.style.top = `${layout[prefYKey]}%`;
		}

		dragging = true;
		startClientX = pt.clientX;
		startClientY = pt.clientY;
		startLeftPx = (layout[prefXKey] / 100) * window.innerWidth;
		startTopPx = (layout[prefYKey] / 100) * window.innerHeight;

		document.addEventListener('mousemove', onMove);
		document.addEventListener('mouseup', onEnd);
		document.addEventListener('touchmove', onMove, { passive: false });
		document.addEventListener('touchend', onEnd);
		document.addEventListener('touchcancel', onEnd);
	};

	const onMove = event => {
		if (!dragging) {
			return;
		}
		event.preventDefault();
		const pt = event.touches ? event.touches[0] : event;
		const layout = getOrientationLayout();

		const pctX = ((startLeftPx + (pt.clientX - startClientX)) / window.innerWidth) * 100;
		const pctY = ((startTopPx + (pt.clientY - startClientY)) / window.innerHeight) * 100;

		el.style.left = `${pctX}%`;
		el.style.top = `${pctY}%`;
		el.style.right = 'auto';
		el.style.bottom = 'auto';
		layout[prefXKey] = pctX;
		layout[prefYKey] = pctY;

		clampElementToViewport(el, layout, prefXKey, prefYKey);
	};

	const onEnd = () => {
		if (!dragging) {
			return;
		}
		dragging = false;
		_preferences.save();
		document.removeEventListener('mousemove', onMove);
		document.removeEventListener('mouseup', onEnd);
		document.removeEventListener('touchmove', onMove);
		document.removeEventListener('touchend', onEnd);
		document.removeEventListener('touchcancel', onEnd);
	};

	el.addEventListener('mousedown', onStart);
	el.addEventListener('touchstart', onStart, { passive: false });
}

function setupLayoutEditor(root) {
	const editorBar = root.querySelector('#layoutEditorBar');
	if (editorBar) {
		['touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'click'].forEach(type => {
			editorBar.addEventListener(type, e => e.stopPropagation());
		});
	}

	bindButton(root, '#editLayoutButton', toggleEditMode);

	root.querySelector('#joystickSizeSlider')?.addEventListener('input', e => {
		getOrientationLayout().joystickScale = parseFloat(e.target.value);
		applyControllerLayout();
	});

	root.querySelector('#padSizeSlider')?.addEventListener('input', e => {
		getOrientationLayout().padScale = parseFloat(e.target.value);
		applyControllerLayout();
	});

	root.querySelector('#sideBarsSizeSlider')?.addEventListener('input', e => {
		getOrientationLayout().sideBarsScale = parseFloat(e.target.value);
		applyControllerLayout();
	});

	root.querySelector('#layoutResetButton')?.addEventListener('click', e => {
		if (!_preferences.layouts || typeof _preferences.layouts !== 'object') {
			_preferences.layouts = {};
		}
		_preferences.layouts[getOrientationKey()] = Object.assign({}, DEFAULT_ORIENTATION_LAYOUT);
		_preferences.save();
		applyControllerLayout();
		e.stopPropagation();
	});

	root.querySelector('#layoutDoneButton')?.addEventListener('click', e => {
		setEditMode(false);
		e.stopPropagation();
	});

	makeControllerDraggable(root.querySelector('#joystickContainer'), 'joystickX', 'joystickY', 'joystickScale');
	makeControllerDraggable(root.querySelector('#buttonContainer'), 'padX', 'padY', 'padScale');
	makeControllerDraggable(root.querySelector('#leftBar'), 'leftBarX', 'leftBarY', 'sideBarsScale');
	makeControllerDraggable(root.querySelector('#rightBar'), 'rightBarX', 'rightBarY', 'sideBarsScale');

	if (!_layoutResizeBound) {
		_layoutResizeBound = true;
		const onViewportChange = () => {
			requestAnimationFrame(() => applyControllerLayout());
		};
		window.addEventListener('resize', onViewportChange);
		window.addEventListener('orientationchange', onViewportChange);
	}

	applyControllerLayout();
}

let showButtons = false;
let autoTargetTimer;
let _autoTargetWanted = true;
const C_AUTOTARGET_DELAY = 500;
const C_TOUCH_CLICK_GUARD = 750;
const C_LONG_PRESS_DELAY = 1000;
const C_HOTKEY_HOLD_DELAY = 650;
const C_TOUCH_MOVE_TOLERANCE = 10;

let centerX, centerY;
let maxDistance = 0;
let normalizedX = 0;
let normalizedY = 0;

let _joystickBase = null;
let _joystickThumb = null;
let _activeJoystickScale = 1;

function showTip(button) {
	const root = MobileUI.getRoot();
	const tip = root.querySelector('#buttonTip');
	const text = button.dataset.tip;

	if (!tip || !text) {
		return;
	}

	tip.textContent = text;
	tip.classList.remove('disabled');

	const rect = button.getBoundingClientRect();
	const width = tip.offsetWidth;
	const height = tip.offsetHeight;
	const margin = 8;

	let left = rect.left + rect.width / 2 - width / 2;
	left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));

	let top = rect.top - height - margin;
	if (top < margin) {
		top = rect.bottom + margin;
	}

	tip.style.left = `${left}px`;
	tip.style.top = `${top}px`;
}

function hideTip() {
	const tip = MobileUI.getRoot().querySelector('#buttonTip');
	if (tip) {
		tip.classList.add('disabled');
	}
}

function bindButton(root, selector, handler, onLongPress = null, holdDelay = C_LONG_PRESS_DELAY, getSlotIndex = null) {
	const el = root.querySelector(selector);
	if (el) {
		let touchHandled = false;
		let releaseTimer = null;
		let longPressTimer = null;
		let longPressed = false;
		let activeTouchId = null;
		let tapCanceled = false;
		let startX = 0;
		let startY = 0;

		const clearGuard = () => {
			if (releaseTimer !== null) {
				clearTimeout(releaseTimer);
				releaseTimer = null;
			}
		};

		const releaseGuard = () => {
			clearGuard();
			releaseTimer = setTimeout(() => {
				releaseTimer = null;
				touchHandled = false;
			}, C_TOUCH_CLICK_GUARD);
		};

		const clearLongPress = () => {
			if (longPressTimer !== null) {
				clearTimeout(longPressTimer);
				longPressTimer = null;
			}
		};

		const endTouch = event => {
			const endedTouch = findTouchById(event.changedTouches, activeTouchId);
			if (!endedTouch) {
				return;
			}
			const endedId = activeTouchId;
			activeTouchId = null;
			el.classList.remove('pressed');
			clearLongPress();

			if (_aimState && _aimState.touchId === endedId) {
				finishSkillAim(event.type === 'touchend');
				longPressed = false;
				tapCanceled = false;
				releaseGuard();
				stopPropagation(event);
				return;
			}

			if (longPressed) {
				longPressed = false;
				if (!onLongPress) {
					hideTip();
				}
			} else if (!tapCanceled && event.type === 'touchend') {
				handler(event);
			}

			tapCanceled = false;
			if (event.type === 'touchcancel') {
				touchHandled = false;
				clearGuard();
			} else {
				releaseGuard();
			}
			stopPropagation(event);
		};

		el.addEventListener('click', event => {
			if (touchHandled) {
				touchHandled = false;
				clearGuard();
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
			handler(event);
		});
		el.addEventListener(
			'touchstart',
			event => {
				if (activeTouchId !== null) {
					return;
				}
				const touch = event.changedTouches[0];
				if (!touch) {
					return;
				}
				activeTouchId = touch.identifier;
				startX = touch.clientX;
				startY = touch.clientY;
				touchHandled = true;
				longPressed = false;
				tapCanceled = false;
				el.classList.add('pressed');
				clearGuard();
				clearLongPress();
				longPressTimer = setTimeout(() => {
					longPressTimer = null;
					longPressed = true;
					if (onLongPress) {
						onLongPress(event);
					} else {
						showTip(el);
					}
				}, holdDelay);
				stopPropagation(event);
			},
			{ passive: false }
		);
		el.addEventListener(
			'touchmove',
			event => {
				const touch = findTouchById(event.changedTouches, activeTouchId);
				if (!touch) {
					return;
				}

				if (_aimState && _aimState.touchId === activeTouchId) {
					updateSkillAim(touch.clientX, touch.clientY);
					event.preventDefault();
					event.stopPropagation();
					return;
				}

				const dist = Math.hypot(touch.clientX - startX, touch.clientY - startY);
				if (dist > C_TOUCH_MOVE_TOLERANCE) {
					clearLongPress();
				}

				const activeSlot = typeof getSlotIndex === 'function' ? getSlotIndex() : -1;
				if (activeSlot >= 0 && !_aimState && !isEditMode && dist > C_AIM_DRAG_THRESHOLD) {
					const meta = getAimSkillMeta(activeSlot);
					if (meta) {
						clearLongPress();
						_aimState = {
							touchId: activeTouchId,
							originX: startX,
							originY: startY,
							meta,
							tileX: 0,
							tileY: 0,
							walkable: true,
							targetEntity: null,
							canceled: false
						};
						const cancelZone = root.querySelector('#skillCancelZone');
						if (cancelZone) {
							cancelZone.classList.remove('disabled');
						}
						updateSkillAim(touch.clientX, touch.clientY);
						event.preventDefault();
						event.stopPropagation();
						return;
					}
				}

				if (dist > 32) {
					tapCanceled = true;
				}
				event.stopPropagation();
			},
			{ passive: false }
		);
		el.addEventListener('touchend', endTouch, { passive: false });
		el.addEventListener('touchcancel', endTouch, { passive: false });
	}
}

MobileUI.init = function init() {
	const root = MobileUI.getRoot();

	SafariSafeMode.applyShadowClasses(root);
	lockViewportTouchAction();

	// Hide MobileUI action pad while BasicInfoV4 Menu Drawer is open (zero overlap)
	if (!window.__roMenuDrawerListenerBound) {
		window.__roMenuDrawerListenerBound = true;
		window.addEventListener('ro:menu-drawer', e => {
			const r = MobileUI.getRoot();
			const wrap = r && r.querySelector('#MobileUI');
			if (wrap) {
				wrap.classList.toggle('menu-drawer-open', !!(e && e.detail && e.detail.open));
			}
		});
	}

	// Detect mobile soft keyboard resize via visualViewport (for Inventory search bar shift)
	if (window.visualViewport && !window.__roKeyboardViewportBound) {
		window.__roKeyboardViewportBound = true;
		let _lastKbOpen = false;
		const checkKeyboard = () => {
			const vv = window.visualViewport;
			const open = vv.height < window.innerHeight * 0.78;
			if (open !== _lastKbOpen) {
				_lastKbOpen = open;
				document.body.classList.toggle('ro-keyboard-open', open);
				window.dispatchEvent(new CustomEvent('ro:keyboard-toggle', { detail: { open, height: vv.height } }));
			}
		};
		window.visualViewport.addEventListener('resize', checkKeyboard);
	}

	bindButton(root, '#toggleUIButton', e => {
		toggleButtons();
		stopPropagation(e);
	});
	bindButton(root, '#fullscreenButton', e => {
		toggleFullScreen();
		stopPropagation(e);
	});

	const bindDeckSlot = (selector, getSlotFn) => {
		const btn = root.querySelector(selector);
		if (btn) {
			btn.addEventListener('contextmenu', e => {
				e.preventDefault();
				e.stopImmediatePropagation();
				openHotkeyPicker(getSlotFn());
			});
		}

		bindButton(
			root,
			selector,
			e => {
				const slotIndex = getSlotFn();
				if (!(_shortcutIconCache[slotIndex] && _shortcutIconCache[slotIndex].iconUrl)) {
					openHotkeyPicker(slotIndex);
				} else {
					skillKeyPress(SHORTCUT_KEYCODES[slotIndex]);
				}
				stopPropagation(e);
			},
			() => {
				openHotkeyPicker(getSlotFn());
			},
			C_HOTKEY_HOLD_DELAY,
			getSlotFn
		);
	};

	for (let i = 0; i < 4; i++) {
		bindDeckSlot(TOP_ROW_SELECTORS[i], () => TOP_ROW_PAGES[_topRowPage][i]);
		bindDeckSlot(BOT_ROW_SELECTORS[i], () => BOT_ROW_PAGES[_botRowPage][i]);
	}

	bindButton(root, '#topRowSwitch', e => {
		_topRowPage = (_topRowPage + 1) % TOP_ROW_PAGES.length;
		refreshSkillDeck();
		stopPropagation(e);
	});
	bindButton(root, '#botRowSwitch', e => {
		_botRowPage = (_botRowPage + 1) % BOT_ROW_PAGES.length;
		refreshSkillDeck();
		stopPropagation(e);
	});

	bindButton(root, '#f10Button', e => {
		logKeyPress(121);
		stopPropagation(e);
	});
	bindButton(root, '#f12Button', e => {
		logKeyPress(123);
		stopPropagation(e);
	});
	bindButton(root, '#insButton', e => {
		ProcessCommand.processCommand('sit');
		stopPropagation(e);
	});

	bindButton(root, '#toggleStatusButton', e => {
		toggleStatus();
		stopPropagation(e);
	});
	bindButton(root, '#toggleTargetingButton', e => {
		toggleTouchTargeting();
		stopPropagation(e);
	});
	bindButton(root, '#toggleAutoFollowButton', e => {
		toggleAutoFollow();
		stopPropagation(e);
	});
	bindButton(root, '#toggleAutoTargetButton', e => {
		toggleAutoTargeting();
		stopPropagation(e);
	});

	bindButton(root, '#attackButton', e => {
		attackTargeted();
		stopPropagation(e);
	});

	root.querySelectorAll('.buttons, .FButton, .rowSwitchBtn, .atkButton, .floatingLootBtn').forEach(btn => {
		btn.addEventListener('mousedown', () => btn.classList.add('pressed'));
		btn.addEventListener('mouseup', () => btn.classList.remove('pressed'));
		btn.addEventListener('mouseleave', () => btn.classList.remove('pressed'));
	});

	setupJoystick();
	setupTalkToNpcButton();
	setupNearbyRadar(root);
	setupPowerSaving(root);
	setupLayoutEditor(root);
	setupHotkeyPicker(root);
	setupGuide(root);
	setupTargetHud(root);
	ExpPopup.init();
	const autoHooks = {
		bindButton,
		getLearnedSkills,
		getInventoryEntries,
		loadPickerIcon,
		pickUpItem,
		stopPropagation,
		syncHostZIndex,
		getMobInfo: id => (_mobStatsDb && id ? _mobStatsDb[id] : null),
		isEditMode: () => isEditMode
	};
	AutoHunt.init(root, autoHooks);
	AutoSupport.init(root, autoHooks);
	EmoticonShortcut.init(root, autoHooks);
	AutoPotBar.init(root, autoHooks);
	applyTexts();
	loadTexts();
	refreshSkillDeck();
};

function logKeyPress(keyCode) {
	keyPress(keyCode);
}

function skillKeyPress(keyCode) {
	if (!BattleMode.process(keyCode)) {
		keyPress(keyCode);
	}
	targetPos[0] = -1;
	targetPos[1] = -1;
}

function toggleFullScreen() {
	if (!Context.isFullScreen()) {
		Context.requestFullScreen();
	} else {
		Context.cancelFullScreen();
	}
}

function keyPress(k) {
	const roWindow = window;
	const body = roWindow.document.getElementsByTagName('body')[0];
	if (body && roWindow.document.activeElement !== body) {
		body.focus();
	}
	roWindow.dispatchEvent(
		new KeyboardEvent('keydown', {
			keyCode: k,
			which: k
		})
	);
}

function toggleButtons() {
	const root = MobileUI.getRoot();
	const panels = [
		'#fullscreenButton',
		'#editLayoutButton',
		'#powerSaveButton',
		'#leftBar',
		'#rightBar',
		'#joystickContainer',
		'#buttonContainer'
	];

	if (showButtons) {
		stopDrag();
		finishSkillAim(false);
		if (_powerSaveActive) {
			setPowerSavingMode(false);
		}
		if (isEditMode) {
			setEditMode(false);
		}
		if (_pickerOpen) {
			closeHotkeyPicker();
		}

		panels.forEach(sel => {
			root.querySelector(sel)?.classList.add('disabled');
		});

		if (Session.TouchTargeting) {
			toggleTouchTargeting();
		}

		showButtons = false;
	} else {
		panels.forEach(sel => {
			root.querySelector(sel)?.classList.remove('disabled');
		});

		applyControllerLayout();
		refreshSkillDeck();
		showButtons = true;
		updateNearbyRadar(true);
		ensureAutoTargetActive();
	}
}

function toggleStatus() {
	const button = MobileUI.getRoot().querySelector('#toggleStatusButton');
	const host = StatusIcons.getRoot().host;
	const show = host.style.display === 'none';

	host.style.display = show ? '' : 'none';
	button.classList.toggle('active', show);
}

function ensureAutoTargetActive() {
	const root = MobileUI.getRoot();
	if (!root || !_autoTargetWanted) {
		return;
	}
	Session.TouchTargeting = true;
	root.querySelector('#toggleTargetingButton')?.classList.add('active');
	root.querySelector('#toggleAutoFollowButton')?.classList.remove('disabled');
	root.querySelector('#toggleAutoTargetButton')?.classList.remove('disabled');
	root.querySelector('#toggleAutoTargetButton')?.classList.add('active');
	Session.AutoTargeting = true;
	autoTarget();
}

function toggleTouchTargeting() {
	const root = MobileUI.getRoot();

	if (Session.TouchTargeting) {
		root.querySelector('#toggleTargetingButton')?.classList.remove('active');
		root.querySelector('#toggleAutoFollowButton')?.classList.add('disabled');
		root.querySelector('#toggleAutoTargetButton')?.classList.add('disabled');

		if (Session.AutoTargeting) {
			_stopAutoTarget();
			root.querySelector('#toggleAutoTargetButton')?.classList.remove('active');
			Session.AutoTargeting = false;
		}

		Session.TouchTargeting = false;
	} else {
		root.querySelector('#toggleTargetingButton')?.classList.add('active');
		root.querySelector('#toggleAutoFollowButton')?.classList.remove('disabled');
		root.querySelector('#toggleAutoTargetButton')?.classList.remove('disabled');

		Session.TouchTargeting = true;
		if (_autoTargetWanted) {
			Session.AutoTargeting = true;
			root.querySelector('#toggleAutoTargetButton')?.classList.add('active');
			autoTarget();
		}
	}
}

function toggleAutoTargeting() {
	const root = MobileUI.getRoot();

	if (Session.AutoTargeting) {
		_stopAutoTarget();
		root.querySelector('#toggleAutoTargetButton')?.classList.remove('active');
		Session.AutoTargeting = false;
		_autoTargetWanted = false;
	} else {
		_autoTargetWanted = true;
		Session.TouchTargeting = true;
		root.querySelector('#toggleTargetingButton')?.classList.add('active');
		root.querySelector('#toggleAutoFollowButton')?.classList.remove('disabled');
		root.querySelector('#toggleAutoTargetButton')?.classList.remove('disabled');
		root.querySelector('#toggleAutoTargetButton')?.classList.add('active');
		Session.AutoTargeting = true;
		autoTarget();
	}
}

function toggleAutoFollow() {
	const root = MobileUI.getRoot();

	if (Session.autoFollow) {
		root.querySelector('#toggleAutoFollowButton').classList.remove('active');
		Session.autoFollow = false;
	} else {
		const entityFocus = EntityManager.getFocusEntity();
		if (entityFocus) {
			root.querySelector('#toggleAutoFollowButton').classList.add('active');
			Session.autoFollow = true;
			Session.autoFollowTarget = entityFocus;
			onAutoFollow();
		}
	}
}

function attackTargeted() {
	const main = Session.Entity;
	let pkt;

	let entityFocus = EntityManager.getFocusEntity();

	if (!entityFocus || entityFocus.action === entityFocus.ACTION.DIE) {
		autoTarget();
		entityFocus = EntityManager.getFocusEntity();
	}

	if (entityFocus) {
		targetPos[0] = -1;
		targetPos[1] = -1;

		const out = [];
		const count = PathFinding.search(
			main.position[0] | 0,
			main.position[1] | 0,
			entityFocus.position[0] | 0,
			entityFocus.position[1] | 0,
			main.attack_range + 1,
			out
		);

		if (!count) {
			return true;
		}

		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQUEST_ACT2();
		} else {
			pkt = new PACKET.CZ.REQUEST_ACT();
		}
		pkt.action = 7;
		pkt.targetGID = entityFocus.GID;

		if (count < 2) {
			Network.sendPacket(pkt);
			return true;
		}

		Session.moveAction = pkt;

		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQUEST_MOVE2();
		} else {
			pkt = new PACKET.CZ.REQUEST_MOVE();
		}
		pkt.dest[0] = out[(count - 1) * 2 + 0];
		pkt.dest[1] = out[(count - 1) * 2 + 1];
		Network.sendPacket(pkt);
	}
}

function autoTarget() {
	if (!Session.AutoTargeting) {
		_stopAutoTarget();
		return;
	}

	const Player = Session.Entity;
	if (Session.Playing && Player && Player.constructor) {
		const entityFocus = EntityManager.getFocusEntity();
		const hasValidFocus = !!(
			entityFocus &&
			entityFocus !== Player &&
			entityFocus.action !== entityFocus.ACTION.DIE &&
			EntityManager.get(entityFocus.GID)
		);

		if (!hasValidFocus) {
			const closestEntity = EntityManager.getClosestEntity(Player, Player.constructor.TYPE_MOB);
			if (closestEntity) {
				if (entityFocus) {
					entityFocus.onFocusEnd();
					EntityManager.setFocusEntity(null);
				}
				closestEntity.onFocus();
				EntityManager.setFocusEntity(closestEntity);
			}
		}
	}

	if (Session.AutoTargeting) {
		startAutoTarget();
	}
}

function startAutoTarget() {
	window.clearTimeout(autoTargetTimer);
	autoTargetTimer = window.setTimeout(autoTarget, C_AUTOTARGET_DELAY);
}

function _stopAutoTarget() {
	window.clearTimeout(autoTargetTimer);
	autoTargetTimer = null;
}

function stopPropagation(event) {
	if (event && typeof event.preventDefault === 'function') {
		event.preventDefault();
	}
	event.stopImmediatePropagation();
	return false;
}

function onAutoFollow() {
	const root = MobileUI.getRoot();

	if (Session.autoFollow) {
		const player = Session.Entity;
		const target = Session.autoFollowTarget;

		const dx = Math.abs(player.position[0] - target.position[0]);
		const dy = Math.abs(player.position[1] - target.position[1]);

		if (dx > 1 || dy > 1) {
			const dest = [0, 0];

			if (checkFreeCell(Math.round(target.position[0]), Math.round(target.position[1]), 1, dest)) {
				let pkt;
				if (PACKETVER.value >= 20180307) {
					pkt = new PACKET.CZ.REQUEST_MOVE2();
				} else {
					pkt = new PACKET.CZ.REQUEST_MOVE();
				}
				pkt.dest = dest;
				Network.sendPacket(pkt);
			}
		}

		Events.setTimeout(onAutoFollow, 500);
	} else {
		root.querySelector('#toggleAutoFollowButton').classList.remove('active');
	}
}

function pickUpItem(specificItem = null) {
	const player = Session.Entity;
	if (!player) {
		return;
	}

	const targetItem =
		specificItem && EntityManager.get(specificItem.GID)
			? specificItem
			: EntityManager.getClosestEntity(player, Session.Entity.constructor.TYPE_ITEM);
	if (!targetItem) {
		return;
	}

	let pickUpPacket;
	if (PACKETVER.value >= 20180307) {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP2();
	} else {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP();
	}
	pickUpPacket.ITAID = targetItem.GID;

	const dx = Math.abs(player.position[0] - targetItem.position[0]);
	const dy = Math.abs(player.position[1] - targetItem.position[1]);

	if ((dx < dy ? dy : dx) > 2) {
		const dest = [0, 0];
		if (checkFreeCell(Math.round(targetItem.position[0]), Math.round(targetItem.position[1]), 1, dest)) {
			Session.moveAction = pickUpPacket;

			let pkt;
			if (PACKETVER.value >= 20180307) {
				pkt = new PACKET.CZ.REQUEST_MOVE2();
			} else {
				pkt = new PACKET.CZ.REQUEST_MOVE();
			}
			pkt.dest = dest;
			Network.sendPacket(pkt);
			return;
		}
	}

	Network.sendPacket(pickUpPacket);
}

/**
 * Joystick handling via Pointer Events + pointer capture (multi-touch isolated)
 */
function setupJoystick() {
	const root = MobileUI.getRoot();
	_joystickBase = root.querySelector('#joystickBase');
	_joystickThumb = root.querySelector('#joystickThumb');

	_joystickBase.addEventListener('pointerdown', startDrag);
	_joystickBase.addEventListener('pointermove', moveJoystick);
	_joystickBase.addEventListener('pointerup', stopDrag);
	_joystickBase.addEventListener('pointercancel', stopDrag);
	_joystickBase.addEventListener('lostpointercapture', stopDrag);

	['touchstart', 'touchmove', 'touchend'].forEach(type => {
		_joystickBase.addEventListener(
			type,
			e => {
				if (!isEditMode) {
					e.stopPropagation();
				}
			},
			{ passive: true }
		);
	});
}

function updateJoystickBounds() {
	const rect = _joystickBase.getBoundingClientRect();
	centerX = rect.left + rect.width / 2;
	centerY = rect.top + rect.height / 2;
	maxDistance = rect.width / 2;
}

function updateJoystickPosition(clientX, clientY) {
	const deadZone = 12;
	const scale = _activeJoystickScale || 1;

	const deltaX = clientX - centerX;
	const deltaY = clientY - centerY;

	const distance = Math.min(Math.sqrt(deltaX ** 2 + deltaY ** 2), maxDistance);
	const angle = Math.atan2(deltaY, deltaX);

	const offsetX = Math.cos(angle) * distance;
	const offsetY = Math.sin(angle) * distance;

	_joystickThumb.style.transform = `translate(${offsetX / scale}px, ${offsetY / scale}px)`;

	if (distance < deadZone) {
		normalizedX = 0;
		normalizedY = 0;
		return;
	}

	normalizedX = offsetX / maxDistance;
	normalizedY = -offsetY / maxDistance;
}

function startDrag(event) {
	if (isEditMode || _joystickPointerId !== null) {
		return;
	}

	_joystickPointerId = event.pointerId;
	event.preventDefault();
	event.stopPropagation();

	if (_joystickBase) {
		_joystickBase.classList.add('is-active');
		if (_joystickBase.setPointerCapture) {
			try {
				_joystickBase.setPointerCapture(event.pointerId);
			} catch (_e) {}
		}
	}

	_activeJoystickScale = getOrientationLayout().joystickScale || 1;
	updateJoystickBounds();
	updateJoystickPosition(event.clientX, event.clientY);

	targetPos[0] = -1;
	targetPos[1] = -1;
	startMovement();
}

function moveJoystick(event) {
	if (event.pointerId !== _joystickPointerId) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();
	updateJoystickPosition(event.clientX, event.clientY);
}

function stopDrag(event) {
	if (event) {
		if (_joystickPointerId === null || event.pointerId !== _joystickPointerId) {
			return;
		}
	}

	if (
		_joystickBase &&
		_joystickPointerId !== null &&
		typeof _joystickBase.hasPointerCapture === 'function' &&
		_joystickBase.hasPointerCapture(_joystickPointerId)
	) {
		try {
			_joystickBase.releasePointerCapture(_joystickPointerId);
		} catch (_e) {}
	}

	_joystickPointerId = null;

	if (_joystickBase) {
		_joystickBase.classList.remove('is-active');
	}
	if (_joystickThumb) {
		_joystickThumb.style.transform = 'translate(0, 0)';
	}
	normalizedX = 0;
	normalizedY = 0;
	targetPos[0] = -1;
	targetPos[1] = -1;

	stopMovement();
}

function startMovement() {
	const tileSize = 3;

	if (movementTimer) {
		clearInterval(movementTimer);
	}

	const executeMove = () => {
		if (normalizedX !== 0 || normalizedY !== 0) {
			moveCharacter(normalizedX, normalizedY, tileSize);
		}
	};

	executeMove();
	movementTimer = setInterval(executeMove, 100);
}

function stopMovement() {
	if (movementTimer) {
		clearInterval(movementTimer);
		movementTimer = null;
	}
}

function moveCharacter(x, y, tileSize) {
	const player = Session.Entity;
	if (!player) {
		return;
	}

	AutoHunt.notifyManualMove();

	direction[0] = x;
	direction[1] = y;

	mat2.identity(rotate);
	mat2.rotate(rotate, rotate, ((-Camera.direction * 45) / 180) * Math.PI);

	vec2.transformMat2(direction, direction, rotate);

	const curX = Math.round(player.position[0]);
	const curY = Math.round(player.position[1]);
	const newPos = [
		Math.round(player.position[0] + direction[0] * tileSize),
		Math.round(player.position[1] + direction[1] * tileSize)
	];

	const dest = [0, 0];

	if (checkFreeCell(newPos[0], newPos[1], 5, dest)) {
		const isSameDest = targetPos[0] === dest[0] && targetPos[1] === dest[1];
		const isWalking = player.action === player.ACTION.WALK;
		const now = Date.now();

		const shouldResumeWalk =
			!isWalking && (dest[0] !== curX || dest[1] !== curY) && now - _lastMoveSentTime >= 200;

		if (!isSameDest || shouldResumeWalk) {
			targetPos[0] = dest[0];
			targetPos[1] = dest[1];
			_lastMoveSentTime = now;

			let movePacket;
			if (PACKETVER.value >= 20180307) {
				movePacket = new PACKET.CZ.REQUEST_MOVE2();
			} else {
				movePacket = new PACKET.CZ.REQUEST_MOVE();
			}

			movePacket.dest[0] = dest[0];
			movePacket.dest[1] = dest[1];

			Network.sendPacket(movePacket);
		}
	}
}

function setupTalkToNpcButton() {
	const root = MobileUI.getRoot();

	function findNearestNpc() {
		const player = Session.Entity;
		if (!player) {
			return null;
		}

		let nearestNpc = null;
		let minDistance = 3;

		EntityManager.forEach(entity => {
			if (entity.objecttype === entity.constructor.TYPE_NPC) {
				const dx = entity.position[0] - player.position[0];
				const dy = entity.position[1] - player.position[1];
				const distance = Math.sqrt(dx ** 2 + dy ** 2);

				if (distance <= minDistance) {
					minDistance = distance;
					nearestNpc = entity;
				}
			}
		});

		return nearestNpc;
	}

	function talkToNearestNpc() {
		const nearestNpc = findNearestNpc();
		if (!nearestNpc) {
			return;
		}

		const talkPacket = new PACKET.CZ.CONTACTNPC();
		talkPacket.NAID = nearestNpc.GID;

		Network.sendPacket(talkPacket);
	}

	bindButton(root, '#talktonpcButton', e => {
		talkToNearestNpc();
		stopPropagation(e);
	});
}

function populateOccupiedTiles() {
	_occupiedTiles.clear();
	const self = Session.Entity;
	EntityManager.forEach(entity => {
		if (
			entity &&
			entity !== self &&
			entity.objecttype !== entity.constructor.TYPE_EFFECT &&
			entity.objecttype !== entity.constructor.TYPE_UNIT &&
			entity.objecttype !== entity.constructor.TYPE_TRAP &&
			entity.objecttype !== entity.constructor.TYPE_CART &&
			entity.objecttype !== entity.constructor.TYPE_FALCON &&
			entity.objecttype !== entity.constructor.TYPE_WUG
		) {
			_occupiedTiles.add(Math.round(entity.position[0]) * 10000 + Math.round(entity.position[1]));
		}
		return true;
	});
}

function checkFreeCell(x, y, range, out) {
	const d_x = Session.Entity.position[0] < x ? -1 : 1;
	const d_y = Session.Entity.position[1] < y ? -1 : 1;
	let occupiedLoaded = false;

	for (let r = 0; r <= range; ++r) {
		for (let _x = -r; _x <= r; ++_x) {
			for (let _y = -r; _y <= r; ++_y) {
				// Only check the outer perimeter of each ring (avoid re-scanning inner squares)
				if (r > 0 && Math.abs(_x) < r && Math.abs(_y) < r) {
					continue;
				}
				const tx = x + _x * d_x;
				const ty = y + _y * d_y;
				if (!(Altitude.getCellType(tx, ty) & Altitude.TYPE.WALKABLE)) {
					continue;
				}
				if (!occupiedLoaded) {
					populateOccupiedTiles();
					occupiedLoaded = true;
				}
				if (!_occupiedTiles.has(tx * 10000 + ty)) {
					out[0] = tx;
					out[1] = ty;
					return true;
				}
			}
		}
	}

	return false;
}

MobileUI.onAppend = function onAppend() {
	SafariSafeMode.applyShadowClasses(this.getRoot());
	try {
		if (window.ROThemeManager && typeof window.ROThemeManager.markInGame === 'function') {
			window.ROThemeManager.markInGame();
		}
		import('UI/NpcDialogTheme.js').then(m => m && m.default && m.default.init && m.default.init()).catch(() => {});
	} catch (_e) {}
	lockViewportTouchAction();
	startHudTimers();

	const hasTouchHardware =
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		(typeof navigator !== 'undefined' &&
			(navigator.maxTouchPoints > 0 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')));

	if (hasTouchHardware) {
		Session.isTouchDevice = true;
		this._host.style.display = 'block';
		showGuideOnActivate();
	} else {
		this._host.style.display = 'none';
	}

	this._host.style.top = '0px';
	this._host.style.left = '0px';
	syncHostZIndex();
	applyControllerLayout();
	refreshSkillDeck();
	ExpPopup.onAppend?.();
	AutoHunt.onAppend?.();
	AutoSupport.onAppend?.();
	EmoticonShortcut.onAppend?.();
	AutoPotBar.onAppend?.();
	_lastRadarSig = '';
	if (Object.keys(_shortcutCooldowns).length > 0) {
		startMobileCooldownLoop();
	}
	ensureAutoTargetActive();
	if (!window.__roMobileUiV64Logged) {
		window.__roMobileUiV64Logged = true;
		console.info('[MobileUI] v6.4 FPS build active');
	}

	if (_resumePowerSaveUntil && Date.now() < _resumePowerSaveUntil) {
		_resumePowerSaveUntil = 0;
		setPowerSavingMode(true);
	}
};

MobileUI.onShortCut = function onShortCut(key) {
	switch (key.cmd) {
		case 'SHOW':
			Session.isTouchDevice = true;
			this.show();
			break;
		case 'TOGGLE':
			toggleButtons();
			break;
		case 'TG':
			toggleTouchTargeting();
			break;
		case 'AT':
			toggleAutoTargeting();
			break;
		case 'ATK':
			attackTargeted();
			break;
	}
};

MobileUI.onRemove = function onRemove() {
	const preservePowerSave = !!_powerSaveActive;

	stopDrag();
	finishSkillAim(false);
	setPowerSavingMode(false, preservePowerSave);
	if (!preservePowerSave) {
		releaseWakeLock();
	}
	closeHotkeyPicker();
	setEditMode(false);
	ExpPopup.destroy();
	AutoHunt.destroy();
	AutoSupport.destroy();
	EmoticonShortcut.destroy();
	AutoPotBar.destroy();
	stopHudTimers();
	stopMobileCooldownLoop();
	hideTargetHud();
	_lastRadarSig = '';
	if (_radarDom) {
		_radarDom.lastHasLoot = null;
		_radarDom.lastLootCountText = null;
	}

	_preferences.y = 0;
	_preferences.x = 0;
	_preferences.zIndex = 35;
	_preferences.width = Renderer.width;
	_preferences.height = Renderer.height;
	_preferences.save();

	_stopAutoTarget();
	if (SafariSafeMode.isLowMemoryActive()) {
		SafariSafeMode.sweepMemoryNow();
	}
};
MobileUI.show = function show() {
	startHudTimers();
	this.getRoot().querySelector('#MobileUI').classList.remove('guideOnly');
	this._host.style.display = 'block';
	ensureAutoTargetActive();
	return showGuideOnActivate();
};

MobileUI.updateShortcutIcon = function updateShortcutIcon(index, iconUrl, count, meta = null) {
	if (index < 0 || index >= SHORTCUT_LABELS.length) {
		return;
	}

	if (iconUrl) {
		const prev = _shortcutIconCache[index] || {};
		_shortcutIconCache[index] = {
			iconUrl,
			count,
			isSkill: meta ? !!meta.isSkill : !!prev.isSkill,
			id: meta ? meta.id || 0 : prev.id || 0,
			level: meta ? meta.level || 0 : prev.level || 0
		};
	} else {
		delete _shortcutIconCache[index];
		delete _shortcutCooldowns[index];
	}

	refreshSkillDeck();

	const root = MobileUI.getRoot();
	if (root && _pickerOpen) {
		updatePickerHeaderAndStrip(root);
	}
};

MobileUI.setShortcutDelay = function setShortcutDelay(index, delay) {
	if (index < 0 || index >= SHORTCUT_LABELS.length) {
		return;
	}
	const dur = Number(delay) || 0;
	if (dur <= 0) {
		delete _shortcutCooldowns[index];
		syncVisibleDeckCooldowns();
		return;
	}
	const now = Renderer.tick || Date.now();
	const endTick = now + dur;
	const prev = _shortcutCooldowns[index];
	if (prev && prev.endTick >= endTick) {
		return;
	}
	_shortcutCooldowns[index] = {
		endTick,
		duration: dur
	};
	startMobileCooldownLoop();
};

MobileUI.clearAllShortcutIcons = function clearAllShortcutIcons() {
	for (let i = 0; i < SHORTCUT_LABELS.length; i++) {
		delete _shortcutIconCache[i];
		delete _shortcutCooldowns[i];
	}
	stopMobileCooldownLoop();
	refreshSkillDeck();
};

export default UIManager.addComponent(MobileUI);