/**
 * UI/Components/Quest/Quest/Quest.js
 *
 * Quest List window (renewal layout).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Renderer from 'Renderer/Renderer.js';
import { createQuest } from '../QuestCommon.js';
import QuestHelper from './QuestHelper.js';
import QuestWindow from './QuestWindow.js';
import htmlText from './Quest.html?raw';
import cssText from './Quest.css?raw';

const Quest = createQuest({
	name: 'Quest',
	htmlText,
	cssText,
	questHelper: QuestHelper,
	questWindow: QuestWindow,
	renewLayout: true
});

function syncActiveTab(root) {
	if (!root) {
		return;
	}
	const tabMap = [
		{ tab: '#active', list: '#active-quest-list' },
		{ tab: '#feature', list: '#feature-quest-list' },
		{ tab: '#inactive', list: '#inactive-quest-list' },
		{ tab: '#cooldown', list: '#cooldown-quest-list' }
	];

	let matched = false;
	for (let i = 0; i < tabMap.length; i++) {
		const listEl = root.querySelector(tabMap[i].list);
		const tabEl = root.querySelector(tabMap[i].tab);
		const visible = listEl && listEl.style.display !== 'none';
		if (tabEl) {
			tabEl.classList.toggle('is-selected', !!visible);
		}
		if (visible) {
			matched = true;
		}
	}

	if (!matched) {
		const activeTab = root.querySelector('#active');
		if (activeTab) {
			activeTab.classList.add('is-selected');
		}
	}
}

function clampToViewport(host) {
	if (!host) {
		return;
	}
	const rect = host.getBoundingClientRect();
	const width = rect.width || 410;
	const height = rect.height || 460;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const curLeft = parseInt(host.style.left, 10);
	const curTop = parseInt(host.style.top, 10);

	const left = isNaN(curLeft) ? Math.round((viewW - width) * 0.5) : curLeft;
	const top = isNaN(curTop) ? Math.round((viewH - height) * 0.38) : curTop;

	host.style.left = Math.min(Math.max(10, left), Math.max(10, viewW - width - 10)) + 'px';
	host.style.top = Math.min(Math.max(10, top), Math.max(10, viewH - height - 10)) + 'px';
}

const _origInit = Quest.init;
Quest.init = function init() {
	if (_origInit) {
		_origInit.apply(this, arguments);
	}

	const root = this.getRoot();
	if (!root) {
		return;
	}

	// Keep interactive areas and scroll container from dragging the window
	root.querySelectorAll('.quest-header-close, .quest-left-panel, .quest-right-panel, .quest-bottom-panel').forEach(
		function (el) {
			el.addEventListener('mousedown', function (event) {
				event.stopPropagation();
			});
		}
	);

	// Header X button delegates to existing close button handler
	const headerClose = root.querySelector('.quest-header-close');
	const footerClose = root.querySelector('.close-quest-container-btn');
	if (headerClose) {
		headerClose.addEventListener('click', function () {
			if (footerClose) {
				footerClose.click();
			} else {
				Quest.remove();
			}
		});
	}

	// Clicking the "Show Quest Tracker" label toggles the checkbox button
	const toggleText = root.querySelector('.toggle-quest-text');
	const toggleBtn = root.querySelector('.toggle-quest-image');
	if (toggleText && toggleBtn) {
		toggleText.addEventListener('click', function () {
			toggleBtn.click();
		});
	}

	// Sync pill tab state on click
	root.querySelectorAll('.quest-menu-item').forEach(function (item) {
		item.addEventListener('click', function () {
			root.querySelectorAll('.quest-menu-item').forEach(function (t) {
				t.classList.toggle('is-selected', t === item);
			});
		});
	});

	// Highlight selected quest row
	const rightPanel = root.querySelector('.quest-right-panel');
	if (rightPanel) {
		rightPanel.addEventListener('click', function (event) {
			const row = event.target.closest('.quest-item');
			if (!row) {
				return;
			}
			root.querySelectorAll('.quest-item.is-selected').forEach(function (el) {
				el.classList.remove('is-selected');
			});
			row.classList.add('is-selected');
		});
	}
};

const _origOnAppend = Quest.onAppend;
Quest.onAppend = function onAppend() {
	if (_origOnAppend) {
		_origOnAppend.apply(this, arguments);
	}
	syncActiveTab(this.getRoot());
	clampToViewport(this._host);
};

export default Quest;