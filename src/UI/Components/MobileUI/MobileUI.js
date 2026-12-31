/**
 * UI/Components/MobileUI/MobileUI.js
 *
 * Mobile/Touchscreen assist UI
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
+ */

import Context from 'Core/Context.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import MovementController from 'Engine/MapEngine/MovementController.js';
import Renderer from 'Renderer/Renderer.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import Network from 'Network/NetworkManager.js';
import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Events from 'Core/Events.js';
import Client from 'Core/Client.js';
import htmlText from './MobileUI.html?raw';
import cssText from './MobileUI.css?raw';
import defaultTexts from './robrowser_mobileui.txt?raw';
import glMatrix from 'Vendors/gl-matrix.js';
import Camera from 'Renderer/Camera.js';
import KEYS from 'Controls/KeyEventHandler.js';
import BattleMode from 'Controls/BattleMode.js';
import ProcessCommand from 'Controls/ProcessCommand.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import arrowLeftIcon from './assets/arrow-left.png';
import arrowRightIcon from './assets/arrow-right.png';
import attackIcon from './assets/attack.png';
import chatIcon from './assets/chat.png';
import doubleRingIcon from './assets/double-ring.png';
import followIcon from './assets/follow.png';
import hotkeyIcon from './assets/hotkey.png';
import pickupIcon from './assets/pickup.png';
import ringIcon from './assets/ring.png';
import settingsIcon from './assets/settings.png';
import sitIcon from './assets/sit.png';
import switchIcon from './assets/switch.png';
import targetIcon from './assets/target.png';
import toggleOffIcon from './assets/toggle-off.png';
import toggleOnIcon from './assets/toggle-on.png';

const ICONS = {
	'arrow-left': arrowLeftIcon,
	'arrow-right': arrowRightIcon,
	attack: attackIcon,
	chat: chatIcon,
	'double-ring': doubleRingIcon,
	follow: followIcon,
	hotkey: hotkeyIcon,
	pickup: pickupIcon,
	ring: ringIcon,
	settings: settingsIcon,
	sit: sitIcon,
	switch: switchIcon,
	target: targetIcon,
	'toggle-off': toggleOffIcon,
	'toggle-on': toggleOnIcon
};

const vec2 = glMatrix.vec2;
const mat2 = glMatrix.mat2;

// Object to initialize
const direction = vec2.create();
const rotate = mat2.create();

//Memory
const targetPos = [0, 0];

let movementTimer = null; // Timer for continuous joystick movement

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
		zIndex: 1000,
		width: window.innerWidth,
		height: window.innerHeight,
		show: false,
		guideNeverShow: false
	},
	1.0
);

/**
 * Language file: bundled English defaults, optionally overridden by
 * data/robrowser_mobileui.txt from the remote client.
 */
const C_LANG_FILE = 'data/robrowser_mobileui.txt';
const _texts = parseTexts(defaultTexts);
let guideShownThisSession = false;

/**
 * Guide layout: sections and the buttons they describe.
 * `key` is the suffix of the TIP_/DESC_ ids in the language file.
 */
const GUIDE_SECTIONS = [
	{
		title: 'GUIDE_SECTION_GENERAL',
		entries: [
			{ button: '#toggleUIButton', key: 'toggleUIButton' },
			{ button: '#fullscreenButton', key: 'fullscreenButton' },
			{ icon: '🕹️', label: 'GUIDE_JOYSTICK_LABEL', desc: 'GUIDE_JOYSTICK' }
		]
	},
	{
		title: 'GUIDE_SECTION_SKILLBAR',
		entries: [
			{ icon: 'F1', label: 'GUIDE_SKILLROWS_LABEL', desc: 'GUIDE_SKILLROWS' },
			{ button: '#switchshorcutButton', key: 'switchshorcutButton' }
		]
	},
	{
		title: 'GUIDE_SECTION_ACTIONS',
		entries: [
			{ button: '#attackButton', key: 'attackButton' },
			{ button: '#pickupButton', key: 'pickupButton' },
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

/**
 * Parse a "ID = text" language file into an object
 *
 * @param {string} content
 * @param {object} [out]
 * @returns {object}
 */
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

/**
 * Get a text by id, replacing %s with the given argument
 *
 * @param {string} id
 * @param {string} [arg]
 * @returns {string}
 */
function getText(id, arg) {
	const text = _texts[id] ?? id;
	return arg === undefined ? text : text.replace('%s', arg);
}

/**
 * Load the optional translation from the remote client, then apply the texts
 */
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

/**
 * Write the language texts into the button tips and the guide window
 */
function applyTexts() {
	const root = MobileUI.getRoot();

	root.querySelectorAll('button[id]').forEach(button => {
		const arg = button.dataset.tipArg;
		const id = arg !== undefined ? 'TIP_skillKey' : `TIP_${button.id}`;

		if (id in _texts) {
			const text = getText(id, arg);
			button.dataset.tip = text;
			if (button.querySelector('img')) {
				button.setAttribute('aria-label', text);
			}
		}
	});

	root.querySelector('#guideTitle').textContent = getText('GUIDE_TITLE');
	root.querySelector('#guideNeverLabel').textContent = getText('GUIDE_NEVER_SHOW');
	root.querySelector('#guideCloseButton').title = getText('GUIDE_CLOSE');
	buildGuide(root);
}

/**
 * Build the guide body from the GUIDE_SECTIONS layout
 *
 * @param {ShadowRoot} root
 */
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
			const buttonImg = button ? button.querySelector('img') : null;
			if (buttonImg) {
				icon.appendChild(buttonImg.cloneNode(true));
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

/**
 * Show the guide window
 */
function showGuide() {
	const root = MobileUI.getRoot();
	const guide = root.querySelector('#guideWindow');

	// Desktop (/mobileguide): the host is hidden, expose only the guide
	if (MobileUI._host.style.display === 'none') {
		MobileUI._host.style.display = 'block';
		root.querySelector('#MobileUI').classList.add('guideOnly');
	}

	root.querySelector('#guideNeverShow').checked = _preferences.guideNeverShow;
	root.querySelector('#guideBody').scrollTop = 0;
	guide.classList.remove('disabled');
	guideShownThisSession = true;
}

/**
 * Hide the guide window
 */
function hideGuide() {
	const root = MobileUI.getRoot();
	const container = root.querySelector('#MobileUI');

	root.querySelector('#guideWindow').classList.add('disabled');

	if (container.classList.contains('guideOnly')) {
		container.classList.remove('guideOnly');
		MobileUI._host.style.display = 'none';
	}
}

/**
 * Show the guide on the first MobileUI activation of the session,
 * unless the player asked to never see it again
 *
 * @returns {boolean} guide got opened
 */
function showGuideOnActivate() {
	if (guideShownThisSession || _preferences.guideNeverShow) {
		return false;
	}

	showGuide();
	return true;
}

/**
 * Bind the guide window controls
 *
 * @param {ShadowRoot} root
 */
function setupGuide(root) {
	const guide = root.querySelector('#guideWindow');

	// Keep touches on the guide away from the map controls, but let them
	// scroll the body and toggle the checkbox.
	['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click'].forEach(type => {
		guide.addEventListener(type, event => event.stopPropagation());
	});

	// Drag to scroll the body (native touch scrolling is unreliable inside the overlay)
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

let showButtons = false;
let autoTargetTimer;
const C_AUTOTARGET_DELAY = 500;
const C_TOUCH_CLICK_GUARD = 750;
const C_LONG_PRESS_DELAY = 1000;
const C_TOUCH_MOVE_TOLERANCE = 10;

let centerX, centerY;
let maxDistance = 0;
let normalizedX = 0;
let normalizedY = 0;

// Joystick element references (captured in setupJoystick)
let _joystickBase = null;
let _joystickThumb = null;

/**
 * Show the long-press help tip above a button
 *
 * @param {HTMLElement} button
 */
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

/**
 * Hide the long-press help tip
 */
function hideTip() {
	const tip = MobileUI.getRoot().querySelector('#buttonTip');
	if (tip) {
		tip.classList.add('disabled');
	}
}

/**
 * Helper to bind click+touch on an element.
 * A tap runs the handler on release; holding for C_LONG_PRESS_DELAY shows
 * the button's help tip instead and suppresses the handler.
 */
function bindButton(root, selector, handler) {
	const el = root.querySelector(selector);
	if (el) {
		let touchHandled = false;
		let releaseTimer = null;
		let longPressTimer = null;
		let longPressed = false;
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
			const pending = longPressTimer !== null;
			clearLongPress();

			if (longPressed) {
				longPressed = false;
				hideTip();
			} else if (pending && event.type === 'touchend') {
				handler(event);
			}

			releaseGuard();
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
		el.addEventListener('touchstart', event => {
			const touch = event.changedTouches[0];
			startX = touch.clientX;
			startY = touch.clientY;
			touchHandled = true;
			longPressed = false;
			clearGuard();
			clearLongPress();
			longPressTimer = setTimeout(() => {
				longPressTimer = null;
				longPressed = true;
				showTip(el);
			}, C_LONG_PRESS_DELAY);
			stopPropagation(event);
		});
		el.addEventListener('touchmove', event => {
			const touch = event.changedTouches[0];
			if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > C_TOUCH_MOVE_TOLERANCE) {
				clearLongPress();
			}
		});
		el.addEventListener('touchend', endTouch);
		el.addEventListener('touchcancel', endTouch);
	}
}

/**
 * Populate icon images and ring background CSS variables inside the shadow root
 *
 * @param {ShadowRoot} root
 */
function applyIcons(root) {
	const iconStyle = document.createElement('style');
	iconStyle.textContent =
		`#MobileUI {` + `--icon-ring: url(${ringIcon});` + `--icon-double-ring: url(${doubleRingIcon});` + `}`;
	root.appendChild(iconStyle);

	root.querySelectorAll('img[data-icon]').forEach(img => {
		const src = ICONS[img.dataset.icon];
		if (src) {
			img.src = src;
		}
	});
}

/**
 * Initialize UI
 */
MobileUI.init = function init() {
	const root = MobileUI.getRoot();

	applyIcons(root);

	bindButton(root, '#toggleUIButton', e => {
		toggleButtons();
		stopPropagation(e);
	});
	bindButton(root, '#fullscreenButton', e => {
		toggleFullScreen();
		stopPropagation(e);
	});

	// F-key buttons
	const fKeyMap = [
		['#f1Button', 112],
		['#f2Button', 113],
		['#f3Button', 114],
		['#f4Button', 115],
		['#f5Button', 116],
		['#f6Button', 117],
		['#f7Button', 118],
		['#f8Button', 119],
		['#f9Button', 120]
	];

	// Number key buttons
	const nKeyMap = [
		['#n1Button', 49],
		['#n2Button', 50],
		['#n3Button', 51],
		['#n4Button', 52],
		['#n5Button', 53],
		['#n6Button', 54],
		['#n7Button', 55],
		['#n8Button', 56],
		['#n9Button', 57]
	];

	// Letter key buttons
	const letterKeyMap = [
		['#qButton', 81],
		['#wButton', 87],
		['#eButton', 69],
		['#rButton', 82],
		['#tButton', 84],
		['#yButton', 89],
		['#uButton', 85],
		['#iButton', 73],
		['#oButton', 79],
		['#aButton', 65],
		['#sButton', 83],
		['#dButton', 68],
		['#fButton', 70],
		['#gButton', 71],
		['#hButton', 72],
		['#jButton', 74],
		['#kButton', 75],
		['#lButton', 76]
	];

	[...fKeyMap, ...nKeyMap, ...letterKeyMap].forEach(([selector, keyCode]) => {
		bindButton(root, selector, e => {
			skillKeyPress(keyCode);
			stopPropagation(e);
		});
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

	bindButton(root, '#pickupButton', e => {
		pickUpItem();
		stopPropagation(e);
	});

	bindButton(root, '#switchshorcutButton', e => {
		switchSkillButtons();
		stopPropagation(e);
	});

	// Press effect for all buttons (capture phase so bindButton's stopImmediatePropagation never blocks it)
	root.querySelectorAll('button').forEach(btn => {
		let releaseTimer = null;
		let pressedAt = 0;

		const press = () => {
			if (releaseTimer !== null) {
				clearTimeout(releaseTimer);
				releaseTimer = null;
			}
			pressedAt = Date.now();
			btn.classList.add('pressed');
		};

		const release = () => {
			const elapsed = Date.now() - pressedAt;
			const remaining = Math.max(0, 150 - elapsed);
			if (remaining === 0) {
				btn.classList.remove('pressed');
			} else if (releaseTimer === null) {
				releaseTimer = setTimeout(() => {
					releaseTimer = null;
					btn.classList.remove('pressed');
				}, remaining);
			}
		};

		btn.addEventListener('mousedown', press, { capture: true });
		btn.addEventListener('touchstart', press, { capture: true, passive: true });
		btn.addEventListener('mouseup', release, { capture: true });
		btn.addEventListener('mouseleave', release, { capture: true });
		btn.addEventListener('touchend', release, { capture: true });
		btn.addEventListener('touchcancel', release, { capture: true });
	});

	// Initialize the joystick - MicromeX
	setupJoystick();
	// Initialize the NPC Talk Button - MicromeX
	setupTalkToNpcButton();
	// Sync hotkey button icons with ShortCut slots
	setupShortcutSync(root);

	setupGuide(root);
	applyTexts();
	loadTexts();
};

/**
 * Logs the key press to the console and performs the key press action.
 * @param {number} keyCode - The key code of the pressed key.
 */
function logKeyPress(keyCode) {
	keyPress(keyCode);
}

/**
 * Skill bar button: run the hotkey directly, the number/letter rows are only
 * hotkeys for the keyboard while Battle Mode is on.
 *
 * @param {number} keyCode
 */
function skillKeyPress(keyCode) {
	if (!BattleMode.process(keyCode)) {
		keyPress(keyCode);
	}
}

/**
 * Toggles full screen display
 */
function toggleFullScreen() {
	if (!Context.isFullScreen()) {
		Context.requestFullScreen();
	} else {
		Context.cancelFullScreen();
	}
}

/**
 * Emulates a keypress event
 *
 * @param {number} keyId
 */
function keyPress(k) {
	const roWindow = window;
	roWindow.document.getElementsByTagName('body')[0].focus();
	roWindow.dispatchEvent(
		new KeyboardEvent('keydown', {
			keyCode: k,
			which: k
		})
	);
}

/**
 * Toggles MobileUI button bars visibility (and thus buttons)
 */
function toggleButtons() {
	const root = MobileUI.getRoot();

	if (showButtons) {
		// Hide all bars and buttons
		[
			'#topBar',
			'#leftBar',
			'#rightBar',
			'#joystickContainer',
			'#buttonContainer',
			'#attackButton',
			'#pickupButton',
			'#talktonpcButton',
			'#switchshorcutButton'
		].forEach(sel => {
			const el = root.querySelector(sel);
			if (el) {
				el.classList.add('disabled');
			}
		});

		// Hide F-key buttons
		for (let i = 1; i <= 9; i++) {
			const fBtn = root.querySelector(`#f${i}Button`);
			if (fBtn) {
				fBtn.classList.add('disabled');
			}
		}

		// Hide number, letter buttons
		['n', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'].forEach(key => {
			const btn =
				root.querySelector(`#${key}Button`) || root.querySelector(`#${key}${key === 'n' ? '' : 'B'}utton`);
			if (btn) {
				btn.classList.add('disabled');
			}
		});

		// Hide number buttons specifically
		for (let i = 1; i <= 9; i++) {
			const nBtn = root.querySelector(`#n${i}Button`);
			if (nBtn) {
				nBtn.classList.add('disabled');
			}
		}

		// Hide letter buttons
		['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'].forEach(key => {
			const btn = root.querySelector(`#${key}Button`);
			if (btn) {
				btn.classList.add('disabled');
			}
		});

		if (Session.TouchTargeting) {
			toggleTouchTargeting();
		}

		showButtons = false;
	} else {
		[
			'#topBar',
			'#leftBar',
			'#rightBar',
			'#joystickContainer',
			'#buttonContainer',
			'#attackButton',
			'#pickupButton',
			'#talktonpcButton',
			'#switchshorcutButton'
		].forEach(sel => {
			const el = root.querySelector(sel);
			if (el) {
				el.classList.remove('disabled');
			}
		});

		for (let i = 1; i <= 9; i++) {
			const fBtn = root.querySelector(`#f${i}Button`);
			if (fBtn) {
				fBtn.classList.remove('disabled');
			}
		}

		showButtons = true;
	}

	const toggleImg = root.querySelector('#toggleUIButton img');
	if (toggleImg) {
		toggleImg.src = showButtons ? ICONS['toggle-on'] : ICONS['toggle-off'];
	}
}

/**
 * Toggles switch skill
 */
function switchSkillButtons() {
	const root = MobileUI.getRoot();

	const skillSets = [
		[
			'#f1Button',
			'#f2Button',
			'#f3Button',
			'#f4Button',
			'#f5Button',
			'#f6Button',
			'#f7Button',
			'#f8Button',
			'#f9Button'
		],
		[
			'#n1Button',
			'#n2Button',
			'#n3Button',
			'#n4Button',
			'#n5Button',
			'#n6Button',
			'#n7Button',
			'#n8Button',
			'#n9Button'
		],
		['#qButton', '#wButton', '#eButton', '#rButton', '#tButton', '#yButton', '#uButton', '#iButton', '#oButton'],
		['#aButton', '#sButton', '#dButton', '#fButton', '#gButton', '#hButton', '#jButton', '#kButton', '#lButton']
	];

	const currentSetIndex = switchSkillButtons.currentSetIndex || 0;
	const nextSetIndex = (currentSetIndex + 1) % skillSets.length;

	// Hide all skill sets
	skillSets.flat().forEach(selector => {
		const el = root.querySelector(selector);
		if (el) {
			el.classList.add('disabled');
		}
	});

	// Show only the next set
	skillSets[nextSetIndex].forEach(selector => {
		const el = root.querySelector(selector);
		if (el) {
			el.classList.remove('disabled');
		}
	});

	switchSkillButtons.currentSetIndex = nextSetIndex;
}

/**
 * Toggles status view
 */
function toggleStatus() {
	const button = MobileUI.getRoot().querySelector('#toggleStatusButton');
	const host = StatusIcons.getRoot().host;
	const show = host.style.display === 'none';

	host.style.display = show ? '' : 'none';
	button.classList.toggle('active', show);
	const img = button.querySelector('img');
	if (img) {
		img.src = show ? ICONS['arrow-right'] : ICONS['arrow-left'];
	}
}

/**
 * Toggles touch targeting
 */
function toggleTouchTargeting() {
	const root = MobileUI.getRoot();

	if (Session.TouchTargeting) {
		root.querySelector('#toggleTargetingButton').classList.remove('active');
		root.querySelector('#toggleAutoFollowButton').classList.add('disabled');
		root.querySelector('#toggleAutoTargetButton').classList.add('disabled');

		if (Session.AutoTargeting) {
			toggleAutoTargeting();
		}

		Session.TouchTargeting = false;
	} else {
		root.querySelector('#toggleTargetingButton').classList.add('active');
		root.querySelector('#toggleAutoFollowButton').classList.remove('disabled');
		root.querySelector('#toggleAutoTargetButton').classList.remove('disabled');

		Session.TouchTargeting = true;
	}
}

/**
 * Toggles automatic targeting
 */
function toggleAutoTargeting() {
	const root = MobileUI.getRoot();

	if (Session.AutoTargeting) {
		root.querySelector('#toggleAutoTargetButton').classList.remove('active');
		Session.AutoTargeting = false;
	} else {
		root.querySelector('#toggleAutoTargetButton').classList.add('active');
		Session.AutoTargeting = true;
		autoTarget();
	}
}

/**
 * Toggles auto follow
 */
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

/**
 * Attacks a targeted enemy (if present)
 */
function attackTargeted() {
	const main = Session.Entity;
	let pkt;

	let entityFocus = EntityManager.getFocusEntity();

	if (!entityFocus || entityFocus.action === entityFocus.ACTION.DIE) {
		autoTarget();
		entityFocus = EntityManager.getFocusEntity();
	}

	if (entityFocus) {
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
			MovementController.clearPlayerMoveAction();
			Network.sendPacket(pkt);
			return true;
		}

		const destX = out[(count - 1) * 2 + 0];
		const destY = out[(count - 1) * 2 + 1];
		MovementController.setMoveAction(pkt, destX, destY);

		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQUEST_MOVE2();
		} else {
			pkt = new PACKET.CZ.REQUEST_MOVE();
		}
		pkt.dest[0] = destX;
		pkt.dest[1] = destY;
		Network.sendPacket(pkt);
	}
}

/**
 * Automatically targeting the closest enemy
 */
function autoTarget() {
	const Player = Session.Entity;

	const entityFocus = EntityManager.getFocusEntity();

	const closestEntity = EntityManager.getClosestEntity(Player, Session.Entity.constructor.TYPE_MOB);

	if (closestEntity) {
		if (entityFocus && closestEntity.GID !== entityFocus.GID) {
			entityFocus.onFocusEnd();
			EntityManager.setFocusEntity(null);

			closestEntity.onFocus();
			EntityManager.setFocusEntity(closestEntity);
		} else if (!entityFocus) {
			closestEntity.onFocus();
			EntityManager.setFocusEntity(closestEntity);
		}
	}

	if (Session.AutoTargeting && Session.Playing) {
		startAutoTarget();
	}
}

/**
 * Starting automatic targeting cycle
 */
function startAutoTarget() {
	autoTargetTimer = window.setTimeout(autoTarget, C_AUTOTARGET_DELAY);
}

/**
 * Stopping automatic targeting cycle
 * Currently unused, preserved for future development
 */
function _stopAutoTarget() {
	window.clearTimeout(autoTargetTimer);
}

/**
 * Stop event propagation
 */
function stopPropagation(event) {
	if (event && typeof event.preventDefault === 'function') {
		event.preventDefault();
	}
	event.stopImmediatePropagation();
	return false;
}

/**
 * Auto follow logic
 */
function onAutoFollow() {
	const root = MobileUI.getRoot();

	if (Session.autoFollow) {
		const player = Session.Entity;
		const target = Session.autoFollowTarget;

		if (player && target && !MovementController.hasPendingMoveAction(player)) {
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
		}

		Events.setTimeout(onAutoFollow, 500);
	} else {
		root.querySelector('#toggleAutoFollowButton').classList.remove('active');
	}
}

/**
 * Picks up the nearest item - MicromeX
 */
function pickUpItem() {
	const player = Session.Entity;

	if (!player) {
		return;
	}

	const closestItem = EntityManager.getClosestEntity(player, Session.Entity.constructor.TYPE_ITEM);

	if (!closestItem) {
		return;
	}

	let dx = Math.abs(player.position[0] - closestItem.position[0]);
	let dy = Math.abs(player.position[1] - closestItem.position[1]);
	if (dx < 0) {
		dx = -dx;
	}
	if (dy < 0) {
		dy = -dy;
	}

	if ((dx < dy ? dy : dx) > 2) {
		const dest = [0, 0];

		if (checkFreeCell(Math.round(closestItem.position[0]), Math.round(closestItem.position[1]), 1, dest)) {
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

	let pickUpPacket;

	if (PACKETVER.value >= 20180307) {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP2();
	} else {
		pickUpPacket = new PACKET.CZ.ITEM_PICKUP();
	}

	pickUpPacket.ITAID = closestItem.GID;

	Network.sendPacket(pickUpPacket);
}

/**
 * Joystick handling for both mouse and touch input - MicromeX
 */
function setupJoystick() {
	const root = MobileUI.getRoot();
	_joystickBase = root.querySelector('#joystickBase');
	_joystickThumb = root.querySelector('#joystickThumb');

	maxDistance = _joystickBase.offsetWidth / 2;

	_joystickThumb.addEventListener('mousedown', startDrag);
	_joystickThumb.addEventListener('touchstart', startDrag);
}

function startDrag(event) {
	event.preventDefault();

	const touch = event.touches ? event.touches[0] : event;

	const rect = _joystickBase.getBoundingClientRect();
	centerX = rect.left + rect.width / 2;
	centerY = rect.top + rect.height / 2;

	document.addEventListener('mousemove', moveJoystick);
	document.addEventListener('mouseup', stopDrag);
	document.addEventListener('touchmove', moveJoystick);
	document.addEventListener('touchend', stopDrag);

	moveJoystick(touch);
	startMovement();
}

function moveJoystick(event) {
	const deadZone = 15;

	const touch = event.touches ? event.touches[0] : event;

	const deltaX = touch.clientX - centerX;
	const deltaY = touch.clientY - centerY;

	const distance = Math.min(Math.sqrt(deltaX ** 2 + deltaY ** 2), maxDistance);
	const angle = Math.atan2(deltaY, deltaX);

	const offsetX = Math.cos(angle) * distance;
	const offsetY = Math.sin(angle) * distance;

	_joystickThumb.style.transform = `translate(${offsetX}px, ${offsetY}px)`;

	if (distance < deadZone) {
		normalizedX = 0;
		normalizedY = 0;
		return;
	}

	normalizedX = offsetX / maxDistance;
	normalizedY = -offsetY / maxDistance;
}

function stopDrag() {
	_joystickThumb.style.transform = 'translate(0, 0)';
	normalizedX = 0;
	normalizedY = 0;

	stopMovement();

	document.removeEventListener('mousemove', moveJoystick);
	document.removeEventListener('mouseup', stopDrag);
	document.removeEventListener('touchmove', moveJoystick);
	document.removeEventListener('touchend', stopDrag);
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

/**
 * Moves the character to a new tile and waits for the movement to complete.
 * @param {number} x - Normalized x-axis input (-1 to 1)
 * @param {number} y - Normalized y-axis input (-1 to 1)
 * @param {number} tileSize - The size of each tile in the game world
 */
function moveCharacter(x, y, tileSize) {
	const player = Session.Entity;

	if (!player) {
		return;
	}

	direction[0] = x;
	direction[1] = y;

	mat2.identity(rotate);
	mat2.rotate(rotate, rotate, ((-Camera.direction * 45) / 180) * Math.PI);

	vec2.transformMat2(direction, direction, rotate);

	const newPos = [
		Math.round(player.position[0] + direction[0] * tileSize),
		Math.round(player.position[1] + direction[1] * tileSize)
	];

	const dest = [0, 0];

	if (checkFreeCell(newPos[0], newPos[1], 5, dest)) {
		if (targetPos[0] !== dest[0] || targetPos[1] !== dest[1]) {
			targetPos[0] = dest[0];
			targetPos[1] = dest[1];

			let movePacket;
			if (PACKETVER.value >= 20180307) {
				movePacket = new PACKET.CZ.REQUEST_MOVE2();
			} else {
				movePacket = new PACKET.CZ.REQUEST_MOVE();
			}

			movePacket.dest[0] = dest[0];
			movePacket.dest[1] = dest[1];

			MovementController.clearPlayerMoveAction();
			Network.sendPacket(movePacket);
		}
	}
}

/**
 * Talk to NPC Button Function - MicromeX
 */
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

/**
 * Search free cells around a position
 *
 * @param {number} x
 * @param {number} y
 * @param {number} range
 * @param {array} out
 */
function checkFreeCell(x, y, range, out) {
	let _x, _y, r;
	const d_x = Session.Entity.position[0] < x ? -1 : 1;
	const d_y = Session.Entity.position[1] < y ? -1 : 1;

	for (r = 0; r <= range; ++r) {
		for (_x = -r; _x <= r; ++_x) {
			for (_y = -r; _y <= r; ++_y) {
				if (isFreeCell(x + _x * d_x, y + _y * d_y)) {
					out[0] = x + _x * d_x;
					out[1] = y + _y * d_y;
					return true;
				}
			}
		}
	}

	return false;
}

/**
 * Does a cell is free (walkable, and no entity on)
 *
 * @param {number} x
 * @param {number} y
 * @param {returns} is free
 */
function isFreeCell(x, y) {
	if (!(Altitude.getCellType(x, y) & Altitude.TYPE.WALKABLE)) {
		return false;
	}

	let free = true;

	EntityManager.forEach(entity => {
		if (
			entity !== Session.Entity &&
			entity.objecttype !== entity.constructor.TYPE_EFFECT &&
			entity.objecttype !== entity.constructor.TYPE_UNIT &&
			entity.objecttype !== entity.constructor.TYPE_TRAP &&
			entity.objecttype !== entity.constructor.TYPE_CART &&
			entity.objecttype !== entity.constructor.TYPE_FALCON &&
			entity.objecttype !== entity.constructor.TYPE_WUG &&
			Math.round(entity.position[0]) === x &&
			Math.round(entity.position[1]) === y
		) {
			free = false;
			return false;
		}

		return true;
	});

	return free;
}

const HOTKEY_BINDINGS = [
	['#f1Button', 112],
	['#f2Button', 113],
	['#f3Button', 114],
	['#f4Button', 115],
	['#f5Button', 116],
	['#f6Button', 117],
	['#f7Button', 118],
	['#f8Button', 119],
	['#f9Button', 120],
	['#n1Button', 49],
	['#n2Button', 50],
	['#n3Button', 51],
	['#n4Button', 52],
	['#n5Button', 53],
	['#n6Button', 54],
	['#n7Button', 55],
	['#n8Button', 56],
	['#n9Button', 57],
	['#qButton', 81],
	['#wButton', 87],
	['#eButton', 69],
	['#rButton', 82],
	['#tButton', 84],
	['#yButton', 89],
	['#uButton', 85],
	['#iButton', 73],
	['#oButton', 79],
	['#aButton', 65],
	['#sButton', 83],
	['#dButton', 68],
	['#fButton', 70],
	['#gButton', 71],
	['#hButton', 72],
	['#jButton', 74],
	['#kButton', 75],
	['#lButton', 76]
];

/**
 * Resolve the ShortCut slot index bound to a MobileUI hotkey keyCode, if any.
 *
 * @param {number} keyCode
 * @returns {number|null}
 */
function getBoundShortcutSlot(keyCode) {
	const binding = BattleMode.match(keyCode);
	if (!binding || binding.component !== 'ShortCut') {
		return null;
	}
	const match = /^EXECUTE(\d+)$/.exec(binding.cmd);
	return match ? parseInt(match[1], 10) : null;
}

/**
 * Sync a single MobileUI hotkey button with its bound ShortCut slot icon
 *
 * @param {ShadowRoot} mobileRoot
 * @param {ShadowRoot} shortcutRoot
 * @param {string} selector
 * @param {number} keyCode
 */
function syncShortcutButton(mobileRoot, shortcutRoot, selector, keyCode) {
	const btn = mobileRoot.querySelector(selector);
	if (!btn) {
		return;
	}

	const slotIndex = getBoundShortcutSlot(keyCode);
	const slotImg =
		slotIndex !== null ? shortcutRoot.querySelector(`.container[data-index="${slotIndex}"] .img`) : null;
	const bg = slotImg ? slotImg.style.backgroundImage : '';

	let iconEl = btn.querySelector('.hotkey-slot-icon');
	if (bg) {
		if (!iconEl) {
			iconEl = document.createElement('span');
			iconEl.className = 'hotkey-slot-icon';
			btn.appendChild(iconEl);
		}
		iconEl.style.backgroundImage = bg;
		btn.classList.add('has-slot-icon');
	} else {
		if (iconEl) {
			iconEl.remove();
		}
		btn.classList.remove('has-slot-icon');
	}
}

/**
 * Refresh all MobileUI hotkey button icons from current BattleMode bindings and ShortCut slots
 */
MobileUI.refreshShortcutIcons = function refreshShortcutIcons() {
	const mobileRoot = MobileUI.getRoot();
	const shortcutRoot = ShortCut.getRoot();
	if (!mobileRoot || !shortcutRoot) {
		return;
	}

	HOTKEY_BINDINGS.forEach(([selector, keyCode]) => {
		syncShortcutButton(mobileRoot, shortcutRoot, selector, keyCode);
	});
};

/**
 * Observe ShortCut slots and mirror their item/skill icons onto MobileUI hotkey buttons
 *
 * @param {ShadowRoot} mobileRoot
 */
function setupShortcutSync(mobileRoot) {
	const shortcutRoot = ShortCut.getRoot();
	if (!shortcutRoot) {
		return;
	}

	MobileUI.refreshShortcutIcons();

	const observer = new MutationObserver(mutations => {
		const updated = new Set();
		mutations.forEach(mutation => {
			const container =
				mutation.target instanceof Element ? mutation.target.closest('.container[data-index]') : null;
			if (container) {
				const idx = parseInt(container.getAttribute('data-index'), 10);
				if (!Number.isNaN(idx)) {
					updated.add(idx);
				}
			}
		});

		if (updated.size > 0) {
			HOTKEY_BINDINGS.forEach(([selector, keyCode]) => {
				const slotIndex = getBoundShortcutSlot(keyCode);
				if (slotIndex !== null && updated.has(slotIndex)) {
					syncShortcutButton(mobileRoot, shortcutRoot, selector, keyCode);
				}
			});
		}
	});

	observer.observe(shortcutRoot, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ['style']
	});

	let lastModifierState = `${KEYS.SHIFT}|${KEYS.ALT}|${KEYS.CTRL}`;
	const syncOnModifierChange = () => {
		const nextState = `${KEYS.SHIFT}|${KEYS.ALT}|${KEYS.CTRL}`;
		if (nextState !== lastModifierState) {
			lastModifierState = nextState;
			MobileUI.refreshShortcutIcons();
		}
	};

	window.addEventListener('keydown', syncOnModifierChange);
	window.addEventListener('keyup', syncOnModifierChange);
	window.addEventListener('focus', syncOnModifierChange);
}

/**
 * Apply preferences once append to body
 */
MobileUI.onAppend = function onAppend() {
	if (Session.isTouchDevice) {
		this._host.style.display = 'block';
		showGuideOnActivate();
	} else {
		this._host.style.display = 'none';
	}

	this._host.style.top = '0px';
	this._host.style.left = '0px';
	this._host.style.zIndex = '1000';
	// Width/height handled by CSS :host { width:100%; height:100% }
	// so the overlay always matches the viewport on resize/rotate.
};

/**
 * Process shortcut
 *
 * @param {object} key
 */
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

/**
 * Removes MobileUI
 */
MobileUI.onRemove = function onRemove() {
	_preferences.y = 0;
	_preferences.x = 0;
	_preferences.zIndex = 1000;
	_preferences.width = Renderer.width;
	_preferences.height = Renderer.height;
	_preferences.save();

	if (Session.AutoTargeting) {
		toggleAutoTargeting();
	}
};

/**
 * Shows MobileUI
 *
 * @returns {boolean} the guide popup got opened by this activation
 */
MobileUI.show = function show() {
	this.getRoot().querySelector('#MobileUI').classList.remove('guideOnly');
	this._host.style.display = 'block';
	return showGuideOnActivate();
};

/**
 * Create component and export it
 */
export default UIManager.addComponent(MobileUI);
