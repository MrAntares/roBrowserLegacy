/**
 * UI/Components/NpcBox/NpcBox.js
 *
 * NPC Box windows (Dark-Glass + Mobile Tap-to-Continue, Color Reset & Cutin Landscape Fix)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import KEYS from 'Controls/KeyEventHandler.js';
import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import 'UI/Elements/Elements.js';
import ItemInfo from 'UI/Components/ItemInfo/ItemInfo.js';
import Navigation from 'UI/Components/Navigation/Navigation.js';
import htmlText from './NpcBox.html?raw';
import cssText from './NpcBox.css?raw';
import NpcMenu from 'UI/Components/NpcMenu/NpcMenu.js';
import InputBox from 'UI/Components/InputBox/InputBox.js';
import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';

const NpcBox = new GUIComponent('NpcBox', cssText);

NpcBox.render = () => htmlText;

/**
 * Freeze mouse — NPC dialog blocks interaction
 */
NpcBox.mouseMode = GUIComponent.MouseMode.FREEZE;

let _needCleanUp = false;
let _isMobile = false;
let _resizeBound = false;

NpcBox.ownerID = 0;

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

/**
 * Inject global CSS for #cutin (appended to document.body outside Shadow DOM)
 * so cutin artwork stays scaled and non-blocking on mobile landscape screens.
 */
function injectCutinLandscapeFix() {
	if (typeof document === 'undefined' || !document.head) {
		return;
	}
	if (document.getElementById('cutin-mobile-landscape-fix')) {
		return;
	}
	const style = document.createElement('style');
	style.id = 'cutin-mobile-landscape-fix';
	style.textContent = `
		#cutin {
			pointer-events: none !important;
			z-index: 900 !important;
		}
		@media (orientation: landscape) and (max-height: 600px) {
			#cutin {
				max-height: 54vh !important;
				max-width: 36vw !important;
				bottom: 14px !important;
				background-size: contain !important;
				background-repeat: no-repeat !important;
				background-position: bottom center !important;
			}
			#cutin[style*="right: 0"],
			#cutin[style*="right:0"] {
				background-position: bottom right !important;
			}
			#cutin[style*="left: 0"],
			#cutin[style*="left:0"] {
				background-position: bottom left !important;
			}
			img#cutin,
			#cutin img,
			#cutin canvas {
				max-height: 54vh !important;
				max-width: 36vw !important;
				width: auto !important;
				height: auto !important;
				object-fit: contain !important;
			}
		}
	`;
	document.head.appendChild(style);
}

function bringPopupAboveDialog(component) {
	if (component && component._host) {
		component._host.style.zIndex = '1030';
	}
}

function syncFooterVisibility(root) {
	if (!root) {
		return;
	}
	const btns = root.querySelector('.btns');
	const nextBtn = root.querySelector('.next');
	const closeBtn = root.querySelector('.close');
	if (!btns) {
		return;
	}
	const hasNext = !!nextBtn && nextBtn.style.display !== 'none' && nextBtn.style.display !== '';
	const hasClose = !!closeBtn && closeBtn.style.display !== 'none' && closeBtn.style.display !== '';
	btns.classList.toggle('has-actions', hasNext || hasClose);
}

function positionDialog() {
	const host = NpcBox._host;
	const root = NpcBox.getRoot();
	const container = root && root.querySelector('#NpcBox');
	if (!host || !container) {
		return;
	}

	_isMobile = detectMobile();
	container.classList.toggle('is-mobile', _isMobile);
	// z-index managed by GUIComponent.focus() (above MobileUI z-index 35)

	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;

	if (_isMobile) {
		if (NpcBox._userDragged) {
			const rect = host.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				host.style.transform = 'none';
				host.style.left = `${Math.round(Math.min(Math.max(4, rect.left), Math.max(4, viewW - rect.width - 4)))}px`;
				host.style.top = `${Math.round(Math.min(Math.max(4, rect.top), Math.max(4, viewH - Math.min(rect.height, 44))))}px`;
			}
			return;
		}
		const topY = Math.max(44, Math.round(viewH * 0.11));
		host.style.top = `${topY}px`;
		host.style.left = '50%';
		host.style.transform = 'translateX(-50%)';
		return;
	}

	host.style.transform = '';
	const boxW = host.offsetWidth || 320;
	const left = Math.max(20, Math.round((viewW - boxW) * 0.5));
	const top = Math.max(80, Math.round(viewH * 0.22));
	host.style.left = `${left}px`;
	host.style.top = `${top}px`;
}

function processNAVITags(text) {
	if (!text) {
		return '';
	}
	text = String(text);
	return text.replace(/<NAVI>([^<]+)<INFO>([^<]+)<\/INFO><\/NAVI>/g, (_match, displayName, naviInfo) => {
		return `<span class="navi-link" data-navi-info="${naviInfo}" data-navi-name="${displayName}">${displayName}</span>`;
	});
}

function processItemTags(text) {
	if (!text) {
		return '';
	}
	text = String(text);
	return text.replace(
		/<(ITEMLINK|ITEM)>([\s\S]*?)<INFO>([\s\S]*?)<\/INFO><\/\1>/g,
		(_match, _tag, itemName, itemId) => {
			return `<span class="item-link" data-item-id="${itemId}">${itemName}</span>`;
		}
	);
}

/**
 * Process rAthena color codes (^RRGGBB), treating ^000000 as a reset to default text color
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

function processColorCodes(text) {
	if (!text) {
		return '';
	}
	let open = false;
	let result = String(text).replace(/\^([0-9A-Fa-f]{6})/g, (_match, hex) => {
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
		result += '</span>';
	}
	return result;
}

function processItemIconTags(text) {
	if (!text) {
		return '';
	}
	text = String(text);
	return text.replace(/\^i\[(\d+)\]/gi, '<span class="npc-item-icon" data-item-id="$1"></span>');
}

function loadItemIcons(container) {
	container.querySelectorAll('.npc-item-icon[data-item-id]').forEach(el => {
		const itemId = parseInt(el.dataset.itemId, 10);
		if (!itemId) {
			return;
		}

		const item = DB.getItemInfo(itemId);
		const resourceName = item && (item.identifiedResourceName || item.unidentifiedResourceName);
		if (!resourceName) {
			return;
		}

		Client.loadFile(`${DB.INTERFACE_PATH}item/${resourceName}.bmp`, data => {
			el.style.backgroundImage = `url(${data})`;
		});
	});
}

function processText(text) {
	if (!text) {
		return '';
	}
	text = processItemTags(text);
	text = processItemIconTags(text);
	text = processNAVITags(text);
	text = processColorCodes(text);
	return text;
}

NpcBox.init = function init() {
	injectCutinLandscapeFix();

	const root = NpcBox.getRoot();
	const container = root.querySelector('#NpcBox');

	_isMobile = detectMobile();
	if (container) {
		container.classList.toggle('is-mobile', _isMobile);

		// Isolate touch & wheel scrolling from the game canvas
		container.addEventListener('wheel', e => e.stopPropagation());
		['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(evt => {
			container.addEventListener(evt, e => e.stopPropagation(), { passive: true });
		});
	}

	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
		nextBtn.addEventListener('click', e => {
			e.stopPropagation();
			if (_isVisible(nextBtn)) {
				NpcBox.next();
			}
		});
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('mousedown', e => e.stopImmediatePropagation());
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			if (_isVisible(closeBtn)) {
				NpcBox.close();
			}
		});
	}

	const content = root.querySelector('.content');
	if (content) {
		let touchStartX = 0;
		let touchStartY = 0;
		let touchMoved = false;

		content.addEventListener('mousedown', e => e.stopImmediatePropagation());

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

		// Mobile tap-anywhere-to-advance (ignored while scrolling or tapping links)
		content.addEventListener('click', e => {
			if (!_isMobile || touchMoved) {
				touchMoved = false;
				return;
			}
			if (e.target.closest('.item-link, .navi-link')) {
				return;
			}
			if (_isVisible(nextBtn)) {
				e.stopPropagation();
				NpcBox.next();
			} else if (_isVisible(closeBtn)) {
				e.stopPropagation();
				NpcBox.close();
			}
		});
	}

	// Event delegation for item & navigation links inside shadow DOM
	root.addEventListener('click', e => {
		const itemLink = e.target.closest('.item-link');
		if (itemLink) {
			e.stopPropagation();
			const itemId = parseInt(itemLink.dataset.itemId, 10);
			if (!itemId) {
				return;
			}
			if (ItemInfo.uid === itemId) {
				ItemInfo.remove();
				return;
			}
			ItemInfo.append();
			bringPopupAboveDialog(ItemInfo);
			ItemInfo.uid = itemId;
			ItemInfo.setItem({ ITID: itemId, IsIdentified: true });
			return;
		}

		const naviLink = e.target.closest('.navi-link');
		if (naviLink) {
			e.stopPropagation();
			const naviInfo = naviLink.dataset.naviInfo;
			const displayName = naviLink.dataset.naviName;
			if (!naviInfo) {
				return;
			}
			if (Navigation.uid === naviInfo && Navigation._host && Navigation._host.style.display !== 'none') {
				Navigation.hide();
				return;
			}
			Navigation.show();
			bringPopupAboveDialog(Navigation);
			Navigation.uid = naviInfo;
			Navigation.setNaviInfo(naviInfo, displayName);
		}
	});

	this.draggable();

	if (!_resizeBound) {
		_resizeBound = true;
		window.addEventListener('resize', () => {
			if (NpcBox._host && NpcBox._host.style.display !== 'none') {
				positionDialog();
			}
		});
	}

	positionDialog();
};

NpcBox.onAppend = function onAppend() {
	injectCutinLandscapeFix();
	positionDialog();
	syncFooterVisibility(NpcBox.getRoot());
};

NpcBox.onRemove = function onRemove() {
	const root = NpcBox.getRoot();

	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'none';
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'none';
	}

	syncFooterVisibility(root);

	const content = root.querySelector('.content');
	if (content) {
		content.textContent = '';
	}

	_needCleanUp = false;
	NpcBox.ownerID = 0;

	const cutin = document.getElementById('cutin');
	if (cutin) {
		document.body.removeChild(cutin);
	}
};

function _isVisible(el) {
	return !!el && el.style.display !== 'none' && getComputedStyle(el).display !== 'none';
}

NpcBox.onKeyDown = function onKeyDown(event) {
	if (NpcMenu._host && NpcMenu._host.style.display !== 'none' && NpcMenu.__active) {
		return true;
	}

	if (InputBox._host && InputBox._host.style.display !== 'none' && InputBox.__active) {
		return true;
	}

	if (this._host.style.display === 'none') {
		return true;
	}

	const root = NpcBox.getRoot();

	switch (event.which) {
		case KEYS.SPACE:
		case KEYS.ENTER: {
			const nextBtn = root.querySelector('.next');
			if (_isVisible(nextBtn)) {
				this.next();
				break;
			}
			const closeBtn = root.querySelector('.close');
			if (_isVisible(closeBtn)) {
				this.close();
				break;
			}
			return true;
		}

		case KEYS.ESCAPE: {
			const closeBtn = root.querySelector('.close');
			if (_isVisible(closeBtn)) {
				this.close();
				break;
			}
			return true;
		}

		default:
			return true;
	}

	event.stopImmediatePropagation();
	return false;
};

NpcBox.setText = function setText(text, gid) {
	const root = NpcBox.getRoot();
	const content = root.querySelector('.content');
	NpcBox.ownerID = gid;

	if (_needCleanUp) {
		_needCleanUp = false;
		content.textContent = '';
		content.scrollTop = 0;
	}

	const div = document.createElement('div');
	div.innerHTML = processText(text);
	loadItemIcons(div);
	content.appendChild(div);
};

NpcBox.addNext = function addNext(gid) {
	NpcBox.ownerID = gid;
	const root = NpcBox.getRoot();
	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'inline-flex';
	}
	syncFooterVisibility(root);
};

NpcBox.addClose = function addClose(gid) {
	NpcBox.ownerID = gid;
	const root = NpcBox.getRoot();
	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'inline-flex';
	}
	syncFooterVisibility(root);
};

NpcBox.next = function next() {
	_needCleanUp = true;
	const root = NpcBox.getRoot();
	const nextBtn = root.querySelector('.next');
	if (nextBtn) {
		nextBtn.style.display = 'none';
	}
	syncFooterVisibility(root);
	this.onNextPressed(NpcBox.ownerID);
};

NpcBox.close = function close() {
	_needCleanUp = true;
	const root = NpcBox.getRoot();
	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.style.display = 'none';
	}
	syncFooterVisibility(root);
	this.onClosePressed(NpcBox.ownerID);
};

NpcBox.onClosePressed = function onClosePressed() {};
NpcBox.onNextPressed = function onNextPressed() {};

export default UIManager.addComponent(NpcBox);