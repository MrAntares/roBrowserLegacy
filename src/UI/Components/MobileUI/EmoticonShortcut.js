/**
 * UI/Components/MobileUI/EmoticonShortcut.js
 *
 * MobileUI Quick Emoticon Shortcut:
 * - Single tap: opens Dark-Glass + Gold quick emote popover (Recents + 20 RO emotes + All)
 * - Long press: replays last used emoticon immediately
 */

import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Session from 'Engine/SessionStorage.js';
import Preferences from 'Core/Preferences.js';
import UIManager from 'UI/UIManager.js';

const SEND_COOLDOWN_MS = 450;

// Standard rAthena / RO emotion IDs (ET_SURPRISE .. ET_OK)
const QUICK_EMOTES = [
	{ id: 0, cmd: '/!', icon: '❗', label: 'Gasp' },
	{ id: 1, cmd: '/?', icon: '❓', label: 'What' },
	{ id: 2, cmd: '/ho', icon: '🎵', label: 'Ho' },
	{ id: 3, cmd: '/lv', icon: '❤️', label: 'Love' },
	{ id: 4, cmd: '/swt', icon: '💧', label: 'Sweat' },
	{ id: 5, cmd: '/ic', icon: '💡', label: 'Aha' },
	{ id: 7, cmd: '/ag', icon: '💢', label: 'Anger' },
	{ id: 8, cmd: '/$', icon: '💰', label: 'Zeny' },
	{ id: 9, cmd: '/...', icon: '💬', label: 'Dots' },
	{ id: 15, cmd: '/thx', icon: '🙏', label: 'Thanks' },
	{ id: 17, cmd: '/sry', icon: '🙇', label: 'Sorry' },
	{ id: 18, cmd: '/heh', icon: '😏', label: 'Heh' },
	{ id: 20, cmd: '/hmm', icon: '🤔', label: 'Hmm' },
	{ id: 21, cmd: '/no1', icon: '👍', label: 'No.1' },
	{ id: 23, cmd: '/omg', icon: '😱', label: 'OMG' },
	{ id: 26, cmd: '/hlp', icon: '🆘', label: 'Help' },
	{ id: 27, cmd: '/go', icon: '👉', label: 'Go' },
	{ id: 28, cmd: '/sob', icon: '😭', label: 'Sob' },
	{ id: 29, cmd: '/gg', icon: '😆', label: 'GG' },
	{ id: 30, cmd: '/kis', icon: '😘', label: 'Kiss' },
	{ id: 32, cmd: '/pif', icon: '😤', label: 'Pif' },
	{ id: 33, cmd: '/ok', icon: '👌', label: 'OK' }
];

const _prefs = Preferences.get(
	'MobileEmoticons',
	{
		lastId: 29, // /gg
		recents: [29, 33, 15, 3, 28]
	},
	1.0
);

let _root = null;
let _hooks = null;
let _isOpen = false;
let _lastSentAt = 0;
let _outsideBound = false;

function findEmote(id) {
	return QUICK_EMOTES.find(e => e.id === id) || QUICK_EMOTES[0];
}

function sendEmotion(typeId) {
	const now = Date.now();
	if (!Session.Playing || now - _lastSentAt < SEND_COOLDOWN_MS) {
		return false;
	}
	if (!PACKET.CZ || !PACKET.CZ.REQ_EMOTION) {
		return false;
	}

	const pkt = new PACKET.CZ.REQ_EMOTION();
	pkt.type = typeId;
	Network.sendPacket(pkt);
	_lastSentAt = now;

	// Save to recents + last used
	_prefs.lastId = typeId;
	const recents = Array.isArray(_prefs.recents) ? _prefs.recents.filter(x => x !== typeId) : [];
	recents.unshift(typeId);
	_prefs.recents = recents.slice(0, 5);
	_prefs.save();

	renderPopover();
	return true;
}

function openFullEmoticonsWindow() {
	if (!UIManager || typeof UIManager.getComponent !== 'function') {
		return;
	}
	const comp = UIManager.getComponent('Emoticons');
	if (!comp) {
		return;
	}
	const ui = typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
	if (typeof ui.toggle === 'function') {
		ui.toggle();
	} else if (typeof ui.onShortCut === 'function') {
		ui.onShortCut({ cmd: 'TOGGLE' });
	} else if (typeof ui.append === 'function') {
		ui.append();
	}
}

function renderPopover() {
	if (!_root) {
		return;
	}
	const recentRow = _root.querySelector('#emoRecentRow');
	const grid = _root.querySelector('#emoGrid');
	if (!recentRow || !grid) {
		return;
	}

	const recents = (Array.isArray(_prefs.recents) && _prefs.recents.length ? _prefs.recents : [29, 33, 15, 3, 28])
		.map(findEmote)
		.slice(0, 5);

	recentRow.innerHTML = recents
		.map(
			e => `
			<button class="emoQuickChip" type="button" data-id="${e.id}" title="${e.label} (${e.cmd})">
				<span class="emoIcon">${e.icon}</span>
				<span class="emoCmd">${e.cmd}</span>
			</button>`
		)
		.join('');

	grid.innerHTML = QUICK_EMOTES.map(
		e => `
		<button class="emoCell${_prefs.lastId === e.id ? ' is-last' : ''}" type="button" data-id="${e.id}" title="${e.label} (${e.cmd})">
			<span class="emoIcon">${e.icon}</span>
			<span class="emoCmd">${e.cmd}</span>
		</button>`
	).join('');
}

function setOpen(open) {
	if (!_root) {
		return;
	}
	if (open && _hooks && typeof _hooks.isEditMode === 'function' && _hooks.isEditMode()) {
		return;
	}
	_isOpen = !!open;
	const panel = _root.querySelector('#emoticonPopover');
	const btn = _root.querySelector('#emoticonShortcutBtn');
	if (panel) {
		panel.classList.toggle('is-open', _isOpen);
	}
	if (btn) {
		btn.classList.toggle('is-active', _isOpen);
	}
	if (_isOpen) {
		renderPopover();
		_hooks?.syncHostZIndex?.();
	}
}

function onOutsidePointerDown(e) {
	if (!_isOpen || !_root) {
		return;
	}
	const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
	const panel = _root.querySelector('#emoticonPopover');
	const btn = _root.querySelector('#emoticonShortcutBtn');
	if ((panel && path.includes(panel)) || (btn && path.includes(btn))) {
		return;
	}
	setOpen(false);
}

const EmoticonShortcut = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks || null;

		const panel = root.querySelector('#emoticonPopover');
		if (panel && !panel.__emoBound) {
			panel.__emoBound = true;

			// Block map click-through inside the popover
			['touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'click', 'wheel'].forEach(evt => {
				panel.addEventListener(evt, e => e.stopPropagation());
			});

			// Delegate clicks for recent chips and grid buttons
			panel.addEventListener('click', e => {
				const cell = e.target.closest('[data-id]');
				if (cell) {
					const id = parseInt(cell.dataset.id, 10);
					if (Number.isFinite(id)) {
						sendEmotion(id);
						setOpen(false);
					}
					return;
				}
				if (e.target.closest('#emoAllBtn')) {
					setOpen(false);
					openFullEmoticonsWindow();
					return;
				}
				if (e.target.closest('#emoCloseBtn')) {
					setOpen(false);
				}
			});
		}

		// Single tap = toggle drawer, long press = quick replay last emoticon
		if (hooks && typeof hooks.bindButton === 'function') {
			hooks.bindButton(
				root,
				'#emoticonShortcutBtn',
				e => {
					setOpen(!_isOpen);
					hooks.stopPropagation(e);
				},
				() => {
					setOpen(false);
					sendEmotion(Number.isFinite(_prefs.lastId) ? _prefs.lastId : 29);
				},
				450
			);
		} else {
			root.querySelector('#emoticonShortcutBtn')?.addEventListener('click', e => {
				e.stopPropagation();
				setOpen(!_isOpen);
			});
		}

		if (!_outsideBound) {
			_outsideBound = true;
			window.addEventListener('pointerdown', onOutsidePointerDown, true);
		}

		renderPopover();
	},

	onAppend() {
		if (!_outsideBound) {
			_outsideBound = true;
			window.addEventListener('pointerdown', onOutsidePointerDown, true);
		}
	},

	close() {
		setOpen(false);
	},

	destroy() {
		setOpen(false);
		if (_outsideBound) {
			_outsideBound = false;
			window.removeEventListener('pointerdown', onOutsidePointerDown, true);
		}
	}
};

export default EmoticonShortcut;