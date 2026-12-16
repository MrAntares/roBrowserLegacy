/**
 * UI/Components/EntryQueue/EntryQueueRequest.js
 *
 * The call to the battle (UIEntryQueueRequestWnd, WID_ENTRYQUEUEREQUESTWND):
 * the battleground is ready, go now or decline; 20 seconds to answer.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { MSI, format, queueState } from './EntryQueueData.js';
import { commonCss, frameHtml, bindFrame, setViewerText, queueWindowPosition } from './EntryQueueFrame.js';
import 'UI/Elements/Elements.js';

const css = `
/* UITextViewer at (10, 22), 280 wide; the client makes it 305 high, past
   the window and under its buttons, so it stops above them here */
#EntryQueueRequest .viewer {
	left: 10px;
	top: 22px;
	width: 280px;
	height: 200px;
}
/* btn_ok at (209, 226), btn_cancel at (254, 226) */
#EntryQueueRequest .ok {
	left: 209px;
	top: 226px;
	width: 42px;
	height: 20px;
}
#EntryQueueRequest .cancel {
	left: 254px;
	top: 226px;
	width: 42px;
	height: 20px;
}
/* The countdown, a UIStaticText at (10, height - 20) */
#EntryQueueRequest .countdown {
	position: absolute;
	left: 10px;
	top: 230px;
	width: 150px;
	height: 20px;
	line-height: 16px;
	white-space: nowrap;
}
`;

/**
 * Seconds to answer (Paint: 20 - elapsed seconds)
 */
const WAIT_SECONDS = 20;

const EntryQueueRequest = new GUIComponent('EntryQueueRequest', commonCss + css);

EntryQueueRequest.render = () =>
	frameHtml(
		'EntryQueueRequest',
		{ width: 300, height: 250, closeButton: true },
		`<div class="viewer"></div>
	<ui-button class="ok" bg="btn_ok.bmp" hover="btn_ok_a.bmp" down="btn_ok_b.bmp"></ui-button>
	<ui-button class="cancel" bg="btn_cancel.bmp" hover="btn_cancel_a.bmp" down="btn_cancel_b.bmp"></ui-button>
	<div class="countdown"></div>`
	);

let _timer = null;
let _start = 0;

EntryQueueRequest.init = function init() {
	const root = this.getRoot();
	// The close button sends no answer, as in the client
	bindFrame(this, () => this.remove());
	root.querySelector('.title').textContent = DB.getMessage(MSI.REQUEST_JOIN);
	root.querySelector('.ok').addEventListener('click', () => this.answer(true));
	root.querySelector('.cancel').addEventListener('click', () => this.answer(false));
};

EntryQueueRequest.onAppend = function onAppend() {
	const { left, top } = queueWindowPosition();
	this._host.style.left = left + 'px';
	this._host.style.top = top + 'px';

	const current = queueState.current;
	setViewerText(this.getRoot().querySelector('.viewer'), [
		current ? format(MSI.START, current.displayName) : '',
		DB.getMessage(MSI.DOYOU_MOVE),
		// The client sets an empty text here too, which adds no line
		'',
		DB.getMessage(MSI.WARNINGMSG1),
		DB.getMessage(MSI.WARNINGMSG1 + 1),
		DB.getMessage(MSI.WARNINGMSG1 + 2),
		DB.getMessage(MSI.WARNINGMSG1 + 3)
	]);

	_start = Date.now();
	this.tick();
	clearInterval(_timer);
	_timer = setInterval(() => this.tick(), 250);
};

/**
 * Paint: the seconds left, and decline at 0
 */
EntryQueueRequest.tick = function tick() {
	const remaining = WAIT_SECONDS - Math.floor((Date.now() - _start) / 1000);
	if (remaining <= 0) {
		this.answer(false);
		return;
	}
	this.getRoot().querySelector('.countdown').textContent = format(MSI.WAITTIME_D, remaining);
};

/**
 * OK goes to the battle, cancel declines; both close the waiting window too
 *
 * @param {boolean} accept
 */
EntryQueueRequest.answer = function answer(accept) {
	if (!this.__active) {
		return;
	}
	this.remove();
	this.onAnswer(accept);
};

EntryQueueRequest.onRemove = function onRemove() {
	clearInterval(_timer);
	_timer = null;
};

/**
 * Callbacks, set by the engine: CEntryQueueMgr::SendAdmissionReply
 *
 * @param {boolean} accept
 */
EntryQueueRequest.onAnswer = function onAnswer(accept) {};

export default UIManager.addComponent(EntryQueueRequest);
