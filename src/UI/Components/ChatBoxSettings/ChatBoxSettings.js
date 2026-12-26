/**
 * UI/Components/ChatBoxSettings/ChatBoxSettings.js
 *
 * Chat Box Settings (Dark-Glass & Mobile-Responsive)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Preferences from 'Core/Preferences.js';
import Renderer from 'Renderer/Renderer.js';
import Mouse from 'Controls/MouseEventHandler.js';
import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import htmlText from './ChatBoxSettings.html?raw';
import cssText from './ChatBoxSettings.css?raw';

const ChatBoxSettings = new GUIComponent('ChatBoxSettings', cssText);

ChatBoxSettings.render = () => htmlText;

ChatBoxSettings.isOpen = false;
ChatBoxSettings.tabOption = [];
ChatBoxSettings.activeTab = 0;

let _isMobile = false;

const _preferences = Preferences.get(
	'ChatBoxSettings',
	{
		x: 480,
		y: 200,
		width: 7,
		height: 6
	},
	1.0
);

function detectMobile() {
	return !!(
		Session.isTouchDevice ||
		'ontouchstart' in window ||
		navigator.maxTouchPoints > 0 ||
		window.innerWidth <= 1024
	);
}

function positionWindow() {
	const host = ChatBoxSettings._host;
	const root = ChatBoxSettings.getRoot();
	const inner = root && root.querySelector('#ChatBoxSettings');
	if (!host || !inner) {
		return;
	}

	_isMobile = detectMobile();
	inner.classList.toggle('is-mobile', _isMobile);

	if (_isMobile) {
		host.style.width = 'min(92vw, 310px)';
		host.style.height = 'auto';
		if (ChatBoxSettings._userDragged) {
			const rect = host.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				const maxW = window.innerWidth || Renderer.width;
				const maxH = window.innerHeight || Renderer.height;
				host.style.transform = 'none';
				host.style.left = `${Math.round(Math.min(Math.max(4, rect.left), Math.max(4, maxW - rect.width - 4)))}px`;
				host.style.top = `${Math.round(Math.min(Math.max(4, rect.top), Math.max(4, maxH - Math.min(rect.height, 44))))}px`;
			}
			return;
		}
		host.style.top = '50%';
		host.style.left = '50%';
		host.style.transform = 'translate(-50%, -50%)';
	} else {
		host.style.width = '290px';
		host.style.transform = '';
		resize(_preferences.height);
		const rect = host.getBoundingClientRect();
		const maxW = Renderer.width || window.innerWidth;
		const maxH = Renderer.height || window.innerHeight;
		host.style.top = `${Math.min(Math.max(8, _preferences.y), Math.max(8, maxH - rect.height - 8))}px`;
		host.style.left = `${Math.min(Math.max(8, _preferences.x), Math.max(8, maxW - rect.width - 8))}px`;
	}
}

function hideWindow() {
	if (ChatBoxSettings._host) {
		ChatBoxSettings._host.style.display = 'none';
	}
	ChatBoxSettings.isOpen = false;
}

ChatBoxSettings.init = function init() {
	const root = this.getRoot();
	const container = root.querySelector('#ChatBoxSettings');

	// Prevent touches inside the modal from moving the character or rotating the camera
	if (container) {
		['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'click'].forEach(type => {
			container.addEventListener(type, e => e.stopPropagation());
		});
	}

	const extendBtn = root.querySelector('.extend');
	if (extendBtn) {
		extendBtn.addEventListener('mousedown', onResize);
	}

	const closeBtn = root.querySelector('.close');
	if (closeBtn) {
		closeBtn.addEventListener('click', e => {
			e.stopPropagation();
			hideWindow();
		});
	}

	const doneBtn = root.querySelector('.done-btn');
	if (doneBtn) {
		doneBtn.addEventListener('click', e => {
			e.stopPropagation();
			hideWindow();
		});
	}

	// Event delegation for filter pills
	const listOption = root.querySelector('.listoption');
	if (listOption) {
		listOption.addEventListener('click', event => {
			const btn = event.target.closest('button.filter-btn');
			if (btn) {
				onClickOption(btn);
			}
		});
	}

	// "Enable All Filters" toggles every filter on/off (ignoring Done button clicks)
	const allOn = root.querySelector('.footer-opt');
	if (allOn) {
		allOn.addEventListener('click', event => {
			if (event.target.closest('.done-btn')) {
				return;
			}
			ChatBoxSettings.tabOption[ChatBoxSettings.activeTab] = isAllOn() ? [] : filterIds();
			const tabNameEl = root.querySelector('.tabname');
			ChatBoxSettings.updateTab(ChatBoxSettings.activeTab, tabNameEl ? tabNameEl.textContent : '');
		});
	}

	this.draggable('.titlebar');
};

function filterIds() {
	const buttons = ChatBoxSettings.getRoot().querySelectorAll('.listoption button.filter-btn');
	return Array.from(buttons, btn => parseInt(btn.getAttribute('data-id'), 10));
}

function isAllOn() {
	const optList = ChatBoxSettings.tabOption[ChatBoxSettings.activeTab] || [];
	const ids = filterIds();
	return ids.length > 0 && ids.every(id => optList.includes(id));
}

function updateAllOn() {
	const box = ChatBoxSettings.getRoot().querySelector('.footer-opt .allon');
	if (!box) {
		return;
	}
	box.classList.toggle('is-checked', isAllOn());
}

ChatBoxSettings.onAppend = function onAppend() {
	positionWindow();
	hideWindow();
};

ChatBoxSettings.onKeyDown = function onKeyDown() {};

function onClickOption(btn) {
	const dataId = parseInt(btn.getAttribute('data-id'), 10);
	const isOn = btn.classList.toggle('on');

	if (!Array.isArray(ChatBoxSettings.tabOption[ChatBoxSettings.activeTab])) {
		ChatBoxSettings.tabOption[ChatBoxSettings.activeTab] = [];
	}

	if (!isNaN(dataId)) {
		const list = ChatBoxSettings.tabOption[ChatBoxSettings.activeTab];
		const idx = list.indexOf(dataId);

		if (isOn && idx === -1) {
			list.push(dataId);
		} else if (!isOn && idx > -1) {
			list.splice(idx, 1);
		}
	}

	updateAllOn();
}

function onResize(event) {
	if (_isMobile) {
		return;
	}
	event.preventDefault();
	event.stopPropagation();

	const rect = ChatBoxSettings._host.getBoundingClientRect();
	const top = rect.top;
	let lastHeight = 0;

	function resizeProcess() {
		const extraY = 36 + 40;
		let h = Math.floor((Mouse.screen.y - top - extraY) / 36);
		h = Math.min(Math.max(h, 4), 10);
		if (h === lastHeight) {
			return;
		}
		resize(h);
		lastHeight = h;
	}

	const interval = setInterval(resizeProcess, 30);

	const onMouseUp = e => {
		if (e.which === 1) {
			clearInterval(interval);
			window.removeEventListener('mouseup', onMouseUp);
		}
	};
	window.addEventListener('mouseup', onMouseUp);
}

ChatBoxSettings.toggle = function toggle() {
	if (!this._host) {
		return;
	}
	const isHidden = this._host.style.display === 'none';
	if (isHidden) {
		this._host.style.display = 'block';
		this.isOpen = true;
		positionWindow();
	} else {
		hideWindow();
	}
};

ChatBoxSettings.updateTab = function updateTab(tabID, tabName) {
	const root = this.getRoot();
	if (!root) {
		return;
	}

	const optList = ChatBoxSettings.tabOption[tabID] || [];
	const buttons = root.querySelectorAll('.content .listoption button.filter-btn');

	this.activeTab = tabID;

	const tabNameEl = root.querySelector('.tabname');
	if (tabNameEl) {
		tabNameEl.textContent = tabName || '';
	}

	buttons.forEach(btn => {
		const id = parseInt(btn.getAttribute('data-id'), 10);
		btn.classList.toggle('on', optList.includes(id));
	});

	updateAllOn();
};

function resize(height) {
	if (_isMobile) {
		return;
	}
	height = Math.min(Math.max(height, 4), 10);
	const root = ChatBoxSettings.getRoot();
	const content = root.querySelector('.content');
	const list = root.querySelector('.listoption');

	if (content) {
		content.style.height = `${height * 36 + 40}px`;
	}
	if (list) {
		list.style.height = `${height * 36}px`;
	}
	const inner = root.querySelector('#ChatBoxSettings');
	if (inner && ChatBoxSettings._host) {
		ChatBoxSettings._host.style.height = `${inner.offsetHeight}px`;
	}
	_preferences.height = height;
	_preferences.save();
}

ChatBoxSettings.onRemove = function onRemove() {
	if (!_isMobile && this._host) {
		_preferences.y = parseInt(this._host.style.top, 10) || 0;
		_preferences.x = parseInt(this._host.style.left, 10) || 0;
		_preferences.save();
	}
};

ChatBoxSettings.mouseMode = GUIComponent.MouseMode.STOP;

export default UIManager.addComponent(ChatBoxSettings);