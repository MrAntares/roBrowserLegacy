/**
 * UI/Components/EntryQueue/EntryQueueFrame.js
 *
 * The frame every battleground queue window draws (a frame window with
 * a title bar and a panel background of 17), and their text boxes.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Renderer from 'Renderer/Renderer.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import { wrapRichText } from './EntryQueueData.js';
import commonCss from './EntryQueueCommon.css?raw';

export { commonCss };

/**
 * @param {string} id - the window's element id
 * @param {object} options - width, height, closeButton (the title bar's close button)
 * @param {string} inner - the window's own children
 * @return {string} html
 */
export function frameHtml(id, { width, height, closeButton }, inner) {
	const close = closeButton
		? `<ui-button class="close" bg="basic_interface/sys_close_off.bmp" hover="basic_interface/sys_close_on.bmp" down="basic_interface/sys_close_on.bmp"></ui-button>`
		: '';
	return `<div id="${id}" class="window" style="width:${width}px;height:${height}px">
	<div class="body"></div>
	<div class="titlebar">
		<div class="piece left"><ui-image src="basic_interface/titlebar_left.bmp"></ui-image></div>
		<div class="piece mid"><ui-image src="basic_interface/titlebar_mid.bmp"></ui-image></div>
		<div class="piece right"><ui-image src="basic_interface/titlebar_right.bmp"></ui-image></div>
		<div class="base"><ui-image src="basic_interface/sys_base_off.bmp"></ui-image></div>
		<div class="title"></div>
		${close}
	</div>
	${inner}
</div>`;
}

/**
 * Fill a text box as UM_SETTEXT does with 38: each text wrapped at 38
 * characters, one line per row (an empty text adds none)
 *
 * @param {HTMLElement} viewer
 * @param {Array<string>} texts
 */
export function setViewerText(viewer, texts) {
	const lines = [];
	texts.forEach(text => lines.push(...wrapRichText(String(text || ''), 38)));
	viewer.innerHTML = lines.map(line => `<div class="line">${escapeHtml(line)}</div>`).join('');
	viewer.scrollTop = 0;
	// Lines start 4px down and are 18px apart
	viewer.style.setProperty('--rows', 4 + Math.floor((viewer.clientHeight - 4) / 18) * 18 + 'px');
}

/**
 * Bind the title bar: dragging, and the close button if any
 *
 * @param {GUIComponent} component
 * @param {function} onClose
 */
export function bindFrame(component, onClose) {
	const root = component.getRoot();
	component.draggable(root.querySelector('.titlebar'));
	const close = root.querySelector('.titlebar .close');
	if (close) {
		close.addEventListener('click', onClose);
	}
	// Clicks stay in the window
	root.querySelector('.window').addEventListener('mousedown', event => event.stopPropagation());
}

/**
 * The client's queue windows open at (W - 640) / 2 + 185, (H - 480) / 2 + 180
 *
 * @return {{left: number, top: number}}
 */
export function queueWindowPosition() {
	return {
		left: Math.trunc((Renderer.width - 640) / 2) + 185,
		top: Math.trunc((Renderer.height - 480) / 2) + 180
	};
}
