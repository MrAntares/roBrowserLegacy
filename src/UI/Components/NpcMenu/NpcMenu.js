/**
 * UI/Components/NpcMenu/NpcMenu.js
 *
 * Display npc menu (Dark-Glass + Mobile One-Tap Selection)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import htmlText from './NpcMenu.html?raw';
import cssText from './NpcMenu.css?raw';
import InputBox from 'UI/Components/InputBox/InputBox.js';

const NpcMenu = new GUIComponent('NpcMenu', cssText);

NpcMenu.render = () => htmlText;

/**
 * Freeze mouse — NPC menu blocks interaction
 */
NpcMenu.mouseMode = GUIComponent.MouseMode.FREEZE;

let _index = 0;
let _ownerID = 0;
let _isMobile = false;
let _submitted = false;
let _resizeBound = false;

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

function _escapeHTML(text) {
	const div = document.createElement('div');
	div.textContent = text;
	return div.innerHTML;
}

/**
 * Parse rAthena ^RRGGBB codes for dark-glass UI:
 * - Treats ^000000 as a reset (inherits crisp light text instead of black)
 * - Brightens dark colors like ^0000FF (e.g. zeny/links) so they stay legible
 */
function adjustHexForLightUI(hex) {
	const lower = hex.toLowerCase();
	if (lower === '0000ff') {
		return '1d4ed8';
	}
	const r = parseInt(lower.slice(0, 2), 16);
	const g = parseInt(lower.slice(2, 4), 16);
	const b = parseInt(lower.slice(4, 6), 16);
	// Perceived luminance (0..255); darken overly bright yellows/cyans/greens on light background
	const lum = 0.299 * r + 0.587 * g + 0.114 * b;
	if (lum > 148) {
		const scale = 132 / lum;
		const nr = Math.max(0, Math.min(255, Math.round(r * scale)));
		const ng = Math.max(0, Math.min(255, Math.round(g * scale)));
		const nb = Math.max(0, Math.min(255, Math.round(b * scale)));
		return [nr, ng, nb].map(v => v.toString(16).padStart(2, '0')).join('');
	}
	return hex;
}

function formatMenuText(text) {
	let open = false;
	let html = _escapeHTML(text).replace(/\^([0-9A-Fa-f]{6})/g, (_match, hex) => {
		const closeTag = open ? '</span>' : '';
		const lower = hex.toLowerCase();
		if (lower === '000000') {
			open = false;
			return closeTag;
		}
		open = true;
		const color = adjustHexForLightUI(hex);
		return `${closeTag}<span style="color:#${color}">`;
	});
	if (open) {
		html += '</span>';
	}
	return html;
}
/**
 * Position cleanly inside viewport (anchors beneath NpcBox when room permits, otherwise centers)
 */
function positionMenu() {
	const host = NpcMenu._host;
	const root = NpcMenu.getRoot();
	const container = root && root.querySelector('#NpcMenu');
	if (!host || !container) {
		return;
	}

	_isMobile = detectMobile();
	container.classList.toggle('is-mobile', _isMobile);
	// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const menuH = container.offsetHeight || 190;
	const menuW = host.offsetWidth || Math.min(viewW - 24, 320);

	// Check if NpcBox is currently visible so we can dock cleanly underneath it
	let npcBoxRect = null;
	const npcBox = UIManager.getComponent('NpcBox');
	if (npcBox && npcBox._host && npcBox._host.style.display !== 'none') {
		const rect = npcBox._host.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			npcBoxRect = rect;
		}
	}

	if (_isMobile) {
		if (NpcMenu._userDragged) {
			const rect = host.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				host.style.transform = 'none';
				host.style.left = `${Math.round(Math.min(Math.max(4, rect.left), Math.max(4, viewW - rect.width - 4)))}px`;
				host.style.top = `${Math.round(Math.min(Math.max(4, rect.top), Math.max(4, viewH - Math.min(rect.height, 44))))}px`;
			}
			return;
		}
		host.style.left = '50%';
		if (npcBoxRect && viewH - npcBoxRect.bottom >= menuH + 26) {
			host.style.top = `${Math.round(npcBoxRect.bottom + 8)}px`;
			host.style.transform = 'translateX(-50%)';
		} else {
			host.style.top = '50%';
			host.style.transform = 'translate(-50%, -50%)';
		}
		return;
	}

	host.style.transform = '';
	let left = Math.round((viewW - menuW) * 0.5);
	let top = Math.max(80, Math.round(viewH * 0.44));

	if (npcBoxRect) {
		left = Math.round(npcBoxRect.left + (npcBoxRect.width - menuW) * 0.5);
		top = Math.round(npcBoxRect.bottom + 10);
	}

	left = Math.min(Math.max(12, left), Math.max(12, viewW - menuW - 12));
	top = Math.min(Math.max(12, top), Math.max(12, viewH - menuH - 22));

	host.style.left = `${left}px`;
	host.style.top = `${top}px`;
}

NpcMenu.init = function init() {
	const root = NpcMenu.getRoot();
	const container = root.querySelector('#NpcMenu');

	_isMobile = detectMobile();
	if (container) {
		container.classList.toggle('is-mobile', _isMobile);

		// Keep touches & wheel scrolling inside the menu from moving the player or zooming camera
		container.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			container.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const okBtn = root.querySelector('.ok');
	if (okBtn) {
		okBtn.addEventListener('click', e => {
			e.stopPropagation();
			validate();
		});
	}

	const cancelBtn = root.querySelector('.cancel');
	if (cancelBtn) {
		cancelBtn.addEventListener('click', e => {
			e.stopPropagation();
			cancel();
		});
	}

	const closeBtn = root.querySelector('.win-close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => e.stopPropagation());
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			cancel();
		});
	}

	this.draggable('.menu-header');

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => {
			if (NpcMenu._host && NpcMenu._host.style.display !== 'none') {
				positionMenu();
			}
		});
	}

	const content = root.querySelector('.content');
	if (content) {
		let touchStartX = 0;
		let touchStartY = 0;
		let touchMoved = false;

		content.addEventListener(
			'touchstart',
			e => {
				touchMoved = false;
				const t = e.touches && e.touches[0];
				if (t) {
					touchStartX = t.clientX;
					touchStartY = t.clientY;
				}
			},
			{ passive: true }
		);

		content.addEventListener(
			'touchmove',
			e => {
				const t = e.touches && e.touches[0];
				if (t && Math.hypot(t.clientX - touchStartX, t.clientY - touchStartY) > 10) {
					touchMoved = true;
				}
			},
			{ passive: true }
		);

		content.addEventListener('mousedown', e => {
			const div = e.target.closest('div[data-index]');
			if (div && content.contains(div)) {
				selectIndex(div);
			}
			e.stopImmediatePropagation();
		});

		content.addEventListener('click', e => {
			if (touchMoved) {
				touchMoved = false;
				return;
			}
			const div = e.target.closest('div[data-index]');
			if (!div || !content.contains(div)) {
				return;
			}
			e.stopPropagation();
			selectIndex(div);

			// Single-tap submits immediately on mobile (no double-tap or OK button required)
			if (_isMobile) {
				validate();
			}
		});

		content.addEventListener('dblclick', e => {
			if (_isMobile) {
				return;
			}
			const div = e.target.closest('div[data-index]');
			if (div && content.contains(div)) {
				selectIndex(div);
				validate();
			}
		});
	}
};

NpcMenu.onAppend = function onAppend() {
	_submitted = false;
	positionMenu();
};

NpcMenu.onRemove = function onRemove() {
	_submitted = false;
	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	if (content) {
		content.innerHTML = '';
	}
};

NpcMenu.onKeyDown = function onKeyDown(event) {
	if (InputBox._host && InputBox._host.style.display !== 'none' && InputBox.__active) {
		return true;
	}

	if (this._host.style.display === 'none') {
		return true;
	}

	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');

	switch (event.which) {
		case KEYS.SPACE:
		case KEYS.ENTER:
			validate();
			break;

		case KEYS.ESCAPE:
			cancel();
			break;

		case KEYS.UP: {
			const divs = content.querySelectorAll('div[data-index]');
			_index = Math.max(_index - 1, 0);

			divs.forEach(d => d.classList.remove('selected'));
			if (divs[_index]) {
				divs[_index].classList.add('selected');
				divs[_index].scrollIntoView({ block: 'nearest' });
			}
			break;
		}

		case KEYS.DOWN: {
			const divs = content.querySelectorAll('div[data-index]');
			_index = Math.min(_index + 1, divs.length - 1);

			divs.forEach(d => d.classList.remove('selected'));
			if (divs[_index]) {
				divs[_index].classList.add('selected');
				divs[_index].scrollIntoView({ block: 'nearest' });
			}
			break;
		}

		default:
			return true;
	}

	event.stopImmediatePropagation();
	return false;
};

NpcMenu.setMenu = function setMenu(menu, gid) {
	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	const list = menu.split(':');

	_ownerID = gid;
	_index = 0;
	_submitted = false;

	content.innerHTML = '';

	let j = 0;
	for (let i = 0, count = list.length; i < count; ++i) {
		if (list[i].length) {
			const div = document.createElement('div');
			div.innerHTML = formatMenuText(list[i]);
			div.dataset.index = j++;
			content.appendChild(div);
		}
	}

	const first = content.querySelector('div[data-index]');
	if (first) {
		first.classList.add('selected');
	}

	content.scrollTop = 0;
	positionMenu();
};

function validate() {
	// The server kicks the player on choice 0 (clif_parse_NpcSelectMenu), so never send a choice that is not an item
	if (_submitted || !Number.isInteger(_index) || _index < 0) {
		return;
	}
	_submitted = true;
	NpcMenu.onSelectMenu(_ownerID, _index + 1);
}

function cancel() {
	if (_submitted) {
		return;
	}
	_submitted = true;
	NpcMenu.onSelectMenu(_ownerID, 255);
}

function selectIndex(div) {
	const root = NpcMenu.getRoot();
	const content = root.querySelector('.content');
	const divs = content.querySelectorAll('div[data-index]');
	divs.forEach(d => d.classList.remove('selected'));
	div.classList.add('selected');

	_index = parseInt(div.dataset.index, 10);
}

NpcMenu.onSelectMenu = function onSelectMenu(/* gid, index */) {};

export default UIManager.addComponent(NpcMenu);