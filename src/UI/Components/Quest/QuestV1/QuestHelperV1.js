/**
 * UI/Components/Quest/QuestV1/QuestHelperV1.js
 *
 * Quest information window (classic layout).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import Renderer from 'Renderer/Renderer.js';
import { createQuestHelper } from '../QuestHelperCommon.js';
import htmlText from './QuestHelperV1.html?raw';
import cssText from './QuestHelperV1.css?raw';

const QuestHelperV1 = createQuestHelper({
	name: 'QuestHelperV1',
	htmlText,
	cssText,
	preferencesKey: 'QuestHelperV1',
	renewLayout: false
});

function clampToViewport(host) {
	if (!host) {
		return;
	}
	const rect = host.getBoundingClientRect();
	const width = rect.width || 370;
	const height = rect.height || 360;
	const viewW = Renderer.width || window.innerWidth;
	const viewH = Renderer.height || window.innerHeight;
	const curLeft = parseInt(host.style.left, 10);
	const curTop = parseInt(host.style.top, 10);

	const left = isNaN(curLeft) ? Math.round((viewW - width) * 0.5) : curLeft;
	const top = isNaN(curTop) ? Math.round((viewH - height) * 0.4) : curTop;

	host.style.left = Math.min(Math.max(10, left), Math.max(10, viewW - width - 10)) + 'px';
	host.style.top = Math.min(Math.max(10, top), Math.max(10, viewH - height - 10)) + 'px';
}

const _origInit = QuestHelperV1.init;
QuestHelperV1.init = function init() {
	if (_origInit) {
		_origInit.apply(this, arguments);
	}

	const root = this.getRoot();
	if (!root) {
		return;
	}

	// Keep body scrolling, links, dropdowns, and close button from triggering drag
	root.querySelectorAll('.quest-info-close-btn, .info-body').forEach(function (el) {
		el.addEventListener('mousedown', function (event) {
			event.stopPropagation();
		});
	});
};

const _origOnAppend = QuestHelperV1.onAppend;
QuestHelperV1.onAppend = function onAppend() {
	if (_origOnAppend) {
		_origOnAppend.apply(this, arguments);
	}
	clampToViewport(this._host);
};

export default QuestHelperV1;