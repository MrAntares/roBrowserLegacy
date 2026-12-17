/**
 * UI/Components/EntryQueue/EntryQueueHelp.js
 *
 * The battleground help (UIEntryQueueHelpWnd, WID_ENTRYQUEUEHELPWND), opened
 * by the list's help button: nine paragraphs in a text box. It has no close
 * button in its title bar, only the one under the text.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import { MSI } from './EntryQueueData.js';
import { commonCss, frameHtml, bindFrame, setViewerText } from './EntryQueueFrame.js';
import 'UI/Elements/Elements.js';

const css = `
/* UITextViewer at (10, 22), 270x225 */
#EntryQueueHelp .viewer {
	left: 10px;
	top: 22px;
	width: 270px;
	height: 225px;
}
/* btn_close at (234, 256) */
#EntryQueueHelp .close-button {
	left: 234px;
	top: 256px;
	width: 42px;
	height: 20px;
}
`;

const EntryQueueHelp = new GUIComponent('EntryQueueHelp', commonCss + css);

EntryQueueHelp.captureKeyEvents = true;

EntryQueueHelp.render = () =>
	frameHtml(
		'EntryQueueHelp',
		{ width: 280, height: 280, closeButton: false },
		`<div class="viewer"></div>
	<ui-button class="close-button" bg="btn_close.bmp" hover="btn_close_a.bmp" down="btn_close_b.bmp"></ui-button>`
	);

EntryQueueHelp.init = function init() {
	const root = this.getRoot();
	bindFrame(this, () => this.remove());
	root.querySelector('.title').textContent = DB.getMessage(MSI.HELP10);
	root.querySelector('.close-button').addEventListener('click', () => this.remove());
};

EntryQueueHelp.toggle = function toggle() {
	if (this.__active) {
		this.remove();
	} else {
		this.append();
	}
};

EntryQueueHelp.onAppend = function onAppend() {
	// UIWindowMgr makes it at (0, 0)
	this._host.style.left = '0px';
	this._host.style.top = '0px';
	const texts = [];
	for (let i = 0; i < 9; ++i) {
		texts.push(DB.getMessage(MSI.HELP1 + i));
	}
	setViewerText(this.getRoot().querySelector('.viewer'), texts);
};

EntryQueueHelp.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

export default UIManager.addComponent(EntryQueueHelp);
