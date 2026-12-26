/**
 * UI/Components/Emoticons/Emoticons.js
 *
 * Emoticons Interface
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault, AoShinHo
 */

import EmoticonsDB from 'DB/Emotions.js';
import Client from 'Core/Client.js';
import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import Entity from 'Renderer/Entity/Entity.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import htmlText from './Emoticons.html?raw';
import cssText from './Emoticons.css?raw';
import ShortCuts from 'UI/Components/ShortCuts/ShortCuts.js';
import whenDrawn from 'UI/WhenDrawn.js';

/**
 * Create Component
 */
const Emoticons = new GUIComponent('Emoticons', cssText);

/**
 * Render HTML
 */
Emoticons.render = () => htmlText;

/**
 * @var {number} page index
 */
let _page = 0;

/**
 * @var {number} emoticons per page
 */
const EMOTICONS_PER_PAGE = 30;

/**
 * @var {number} total pages
 */
let TOTAL_PAGES = 0;

/**
 * @var {number} emoticons count
 */
const EMOTICONS_COUNT = Object.keys(EmoticonsDB.order).length;

/**
 * @var {object} emoticons action file
 */
let _action = null;

/**
 * @var {object} emoticons sprite
 */
let _sprite = null;

/**
 * @var {boolean} load in flight guard
 */
let _loading = false;

/**
 * @var {Entity} Helper to render sprites
 */
const _entity = new Entity();

/**
 * @var {Preference} structure to save
 */
const _preferences = Preferences.get(
	'Emoticons',
	{
		x: 600,
		y: 200,
		show: false
	},
	1.0
);

function clampPosition() {
	if (!Emoticons._host) {
		return;
	}
	const width = Emoticons._host.offsetWidth || 250;
	const height = Emoticons._host.offsetHeight || 330;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const maxX = Math.max(0, viewW - width);
	const maxY = Math.max(0, viewH - height);

	const prefX = Number.isFinite(_preferences.x) ? _preferences.x : Math.round(maxX / 2);
	const prefY = Number.isFinite(_preferences.y) ? _preferences.y : Math.round(maxY / 2);

	Emoticons._host.style.left = Math.min(Math.max(0, prefX), maxX) + 'px';
	Emoticons._host.style.top = Math.min(Math.max(0, prefY), maxY) + 'px';
}

function ensureEmoticonsLoaded() {
	const root = Emoticons.getRoot();
	if (_action && _sprite) {
		const contentEl = root && root.querySelector('.content');
		if (contentEl && contentEl.childElementCount === 0) {
			Emoticons.movePage(0);
		}
		return;
	}
	if (_loading) {
		return;
	}
	_loading = true;

	Client.loadFiles(
		['data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/emotion.act', 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/emotion.spr'],
		(act, spr) => {
			_loading = false;
			if (!act || !spr) {
				return;
			}
			_action = act;
			_sprite = spr;
			TOTAL_PAGES = Math.max(0, Math.ceil(EMOTICONS_COUNT / EMOTICONS_PER_PAGE) - 1);

			const curRoot = Emoticons.getRoot();
			if (curRoot) {
				const totalEl = curRoot.querySelector('.total');
				if (totalEl) {
					totalEl.textContent = TOTAL_PAGES + 1;
				}
				Emoticons.movePage(0);
			}
		}
	);
}

function showWindow() {
	if (!Emoticons._host || !Emoticons._host.isConnected) {
		Emoticons.append();
	}
	if (!Emoticons._host) {
		return;
	}
	Emoticons._host.style.display = 'block';
	clampPosition();
	if (typeof Emoticons.focus === 'function') {
		Emoticons.focus();
	}
	ensureEmoticonsLoaded();
}

function hideWindow() {
	if (Emoticons._host) {
		Emoticons._host.style.display = 'none';
	}
}

/**
 * Initialize UI
 */
Emoticons.init = function init() {
	const root = this.getRoot();
	const contentEl = root.querySelector('.content');

	// Load on first draw, and also safely triggered whenever showWindow() is called
	whenDrawn(this._host, () => ensureEmoticonsLoaded());

	// Desktop: double-click plays, single-click selects
	contentEl.addEventListener('click', event => {
		const canvas = event.target.closest('canvas');
		if (!canvas) return;
		if (!tryInsertIntoShortCuts(canvas)) {
			onPlayEmoticon(canvas);
		}
	});

	contentEl.addEventListener('mousedown', event => {
		const canvas = event.target.closest('canvas');
		if (!canvas) return;
		onSelectEmoticon(canvas);
	});

	// Mobile touch: single tap plays (or fills ShortCuts macro if open)
	let touchStartX = 0;
	let touchStartY = 0;
	contentEl.addEventListener(
		'touchstart',
		event => {
			if (event.touches && event.touches.length === 1) {
				touchStartX = event.touches[0].clientX;
				touchStartY = event.touches[0].clientY;
			}
		},
		{ passive: true }
	);
	contentEl.addEventListener(
		'touchend',
		event => {
			const canvas = event.target.closest('canvas');
			const touch = event.changedTouches && event.changedTouches[0];
			if (!canvas || !touch) return;
			if (Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY) > 10) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			if (!tryInsertIntoShortCuts(canvas)) {
				onPlayEmoticon(canvas);
			}
		},
		{ passive: false }
	);

	root.querySelector('.prev')?.classList.add('disabled');
	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
		closeBtn.addEventListener('click', () => hideWindow());
	}
	const baseButtons = root.querySelectorAll('.base');
	baseButtons.forEach(btn => {
		if (btn !== closeBtn) {
			btn.addEventListener('mousedown', e => e.stopImmediatePropagation());
		}
	});
	root.querySelector('.prev')?.addEventListener('click', getMovePageHandler(-1));
	root.querySelector('.next')?.addEventListener('click', getMovePageHandler(+1));

	this.draggable('.titlebar');
};

/**
 * Appending to html
 */
Emoticons.onAppend = function onAppend() {
	if (!_preferences.show) {
		this._host.style.display = 'none';
	} else {
		this._host.style.display = 'block';
		ensureEmoticonsLoaded();
	}

	clampPosition();
};

/**
 * Once removed from DOM, save preferences
 */
Emoticons.onRemove = function onRemove() {
	_preferences.show = this._host.style.display !== 'none';
	_preferences.y = parseInt(this._host.style.top, 10) || 0;
	_preferences.x = parseInt(this._host.style.left, 10) || 0;
	_preferences.save();
};

/**
 * Public visibility helpers
 */
Emoticons.show = function show() {
	showWindow();
};

Emoticons.hide = function hide() {
	hideWindow();
};

Emoticons.toggle = function toggle() {
	if (!this._host || this._host.style.display === 'none' || !this._host.isConnected) {
		showWindow();
	} else {
		hideWindow();
	}
};

/**
 * Update page
 *
 * @param {number} direction
 */
Emoticons.movePage = function movePage(direction) {
	const root = this.getRoot();
	if (!root) {
		return;
	}
	const prevBtn = root.querySelector('.prev');
	const nextBtn = root.querySelector('.next');

	prevBtn?.classList.remove('disabled');
	nextBtn?.classList.remove('disabled');

	_page += direction;

	if (_page <= 0) {
		prevBtn?.classList.add('disabled');
		_page = 0;
	}

	if (_page >= TOTAL_PAGES) {
		nextBtn?.classList.add('disabled');
		_page = TOTAL_PAGES;
	}

	const currentEl = root.querySelector('.current');
	if (currentEl) {
		currentEl.textContent = _page + 1;
	}

	refreshList(root.querySelector('.content'));
};

/**
 * Process shortcut
 *
 * @param {object} key
 */
Emoticons.onShortCut = function onShortCut(key) {
	switch (key.cmd) {
		case 'TOGGLE':
			this.toggle();
			break;
	}
};

/**
 * Generic move page function
 *
 * @param {number} index
 * @return {function}
 */
function getMovePageHandler(index) {
	return function movePageClosure() {
		if (!this.classList.contains('disabled')) {
			Emoticons.movePage(index);
		}
	};
}

function tryInsertIntoShortCuts(canvas) {
	const idx = canvas.getAttribute('data-index');
	const cmd = EmoticonsDB.names[idx];
	if (!cmd || !ShortCuts) {
		return false;
	}

	// Legacy jQuery ShortCuts
	if (ShortCuts.ui && typeof ShortCuts.ui.is === 'function' && ShortCuts.ui.is(':visible')) {
		const focusEl = ShortCuts.ui.find('.input_macro_focus');
		if (focusEl.length) {
			focusEl.val('/' + cmd).select();
			return true;
		}
	}

	// Shadow DOM GUIComponent ShortCuts
	const scHost = ShortCuts._host;
	if (scHost && scHost.isConnected && scHost.style.display !== 'none') {
		const scRoot = typeof ShortCuts.getRoot === 'function' ? ShortCuts.getRoot() : ShortCuts._shadow || scHost;
		const input = scRoot && scRoot.querySelector('.input_macro_focus');
		if (input) {
			input.value = '/' + cmd;
			if (typeof input.select === 'function') {
				input.select();
			}
			return true;
		}
	}

	return false;
}

function setChatBoxCommand(cmd, focusInput) {
	if (!cmd || !ChatBox) {
		return false;
	}

	if (ChatBox.ui && typeof ChatBox.ui.find === 'function') {
		const msg = ChatBox.ui.find('.input .message');
		if (msg.length) {
			msg.html('/' + cmd);
			if (focusInput) msg.focus();
			return true;
		}
	}

	const cbRoot = typeof ChatBox.getRoot === 'function' ? ChatBox.getRoot() : ChatBox._shadow || ChatBox._host;
	if (cbRoot) {
		const msg = cbRoot.querySelector('.input .message, input.message, input[type="text"]');
		if (msg) {
			if ('value' in msg) {
				msg.value = '/' + cmd;
			} else {
				msg.textContent = '/' + cmd;
			}
			if (focusInput && typeof msg.focus === 'function') {
				msg.focus();
			}
			return true;
		}
	}

	return false;
}

/**
 * Select an emoticon
 *
 * @param {HTMLCanvasElement} canvas
 */
function onSelectEmoticon(canvas) {
	if (tryInsertIntoShortCuts(canvas)) {
		return;
	}
	const idx = canvas.getAttribute('data-index');
	const cmd = EmoticonsDB.names[idx];
	if (cmd) {
		setChatBoxCommand(cmd, true);
	}
}

/**
 * Play an emoticon directly
 *
 * @param {HTMLCanvasElement} canvas
 */
function onPlayEmoticon(canvas) {
	const idx = parseInt(canvas.getAttribute('data-index'), 10);
	if (!isNaN(idx) && PACKET.CZ && PACKET.CZ.REQ_EMOTION) {
		const pkt = new PACKET.CZ.REQ_EMOTION();
		pkt.type = idx;
		Network.sendPacket(pkt);
		return;
	}

	const cmd = EmoticonsDB.names[idx];
	if (cmd && setChatBoxCommand(cmd, false) && typeof ChatBox.submit === 'function') {
		ChatBox.submit();
	}
}

function pickAnimationFrame(action) {
	if (!action || !Array.isArray(action.animations) || !action.animations.length) {
		return null;
	}
	const preferred = action.animations[Math.floor(action.animations.length / 5)];
	if (preferred && Array.isArray(preferred.layers) && preferred.layers.length > 0) {
		return preferred;
	}
	for (let i = 0; i < action.animations.length; i++) {
		const anim = action.animations[i];
		if (anim && Array.isArray(anim.layers) && anim.layers.length > 0) {
			return anim;
		}
	}
	return null;
}

/**
 * Refresh emoticons list
 *
 * @param {HTMLElement} contentEl
 */
function refreshList(contentEl) {
	if (!contentEl) {
		return;
	}

	let index = EMOTICONS_PER_PAGE * _page;
	const end = Math.min(EMOTICONS_COUNT, index + EMOTICONS_PER_PAGE);
	const pos = [0, 0];

	contentEl.innerHTML = '';
	if (!_action || !_sprite) {
		return;
	}

	while (index < end) {
		const emo = EmoticonsDB.order[index];
		const action = _action.actions && _action.actions[emo];
		const animation = pickAnimationFrame(action);

		if (animation) {
			const canvas = document.createElement('canvas');
			const ctx = canvas.getContext('2d');
			canvas.width = 40;
			canvas.height = 40;
			canvas.setAttribute('data-index', emo);
			canvas.title = '/' + EmoticonsDB.names[emo];

			const layers = animation.layers;
			const count = layers.length;
			const baseX = layers[0] && layers[0].pos ? layers[0].pos[0] : 0;
			const baseY = layers[0] && layers[0].pos ? layers[0].pos[1] : 0;

			SpriteRenderer.bind2DContext(ctx, 20 - baseX, 40 - baseY);
			SpriteRenderer.shadow = 1;
			SpriteRenderer.angle = 0;
			SpriteRenderer.depth = 0;
			SpriteRenderer.zIndex = 0;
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

			for (let i = 0; i < count; ++i) {
				_entity.renderLayer(layers[i], _sprite, _sprite, 1.0, pos, false);
			}

			contentEl.appendChild(canvas);
		}
		index++;
	}
}

Emoticons.mouseMode = GUIComponent.MouseMode.STOP;

/**
 * Export
 */
export default UIManager.addComponent(Emoticons);