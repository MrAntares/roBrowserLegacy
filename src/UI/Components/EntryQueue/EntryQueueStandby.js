/**
 * UI/Components/EntryQueue/EntryQueueStandby.js
 *
 * The queue's waiting window (UIEntryQueueStandByWnd,
 * WID_ENTRYQUEUESTANDBYWND): which battleground, how many it needs, how many
 * are queued, and a button to leave the queue.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { MSI, format } from './EntryQueueData.js';
import { commonCss, frameHtml, bindFrame, setViewerText, queueWindowPosition } from './EntryQueueFrame.js';
import 'UI/Elements/Elements.js';

const css = `
/* UITextViewer at (10, 22), 260x65 */
#EntryQueueStandby .viewer {
	left: 10px;
	top: 22px;
	width: 260px;
	height: 65px;
}
/* cancel_waiting at (159, 96), btn_close at (234, 96) */
#EntryQueueStandby .cancel {
	left: 159px;
	top: 96px;
	width: 68px;
	height: 20px;
}
#EntryQueueStandby .close-button {
	left: 234px;
	top: 96px;
	width: 42px;
	height: 20px;
}
`;

const EntryQueueStandby = new GUIComponent('EntryQueueStandby', commonCss + css);

EntryQueueStandby.render = () =>
	frameHtml(
		'EntryQueueStandby',
		{ width: 280, height: 120, closeButton: false },
		`<div class="viewer"></div>
	<ui-button class="cancel" bg="cancel_waiting.bmp" hover="cancel_waiting_a.bmp" down="cancel_waiting_b.bmp"></ui-button>
	<ui-button class="close-button" bg="btn_close.bmp" hover="btn_close_a.bmp" down="btn_close_b.bmp"></ui-button>`
	);

EntryQueueStandby.init = function init() {
	const root = this.getRoot();
	bindFrame(this, () => this.remove());
	root.querySelector('.title').textContent = DB.getMessage(MSI.STATE_JOINWAIT);
	root.querySelector('.cancel').addEventListener('click', () => this.onCancel());
	root.querySelector('.close-button').addEventListener('click', () => this.remove());
};

EntryQueueStandby.onAppend = function onAppend() {
	const { left, top } = queueWindowPosition();
	this._host.style.left = left + 'px';
	this._host.style.top = top + 'px';
};

/**
 * SetInfo: the battleground, the players it needs and the players queued
 *
 * @param {string} name - the queue's BattleFieldName
 * @param {number} waiting - AllianceNum + EnemyNum
 * @param {number} ranking - from ZC_NOTIFY_ENTRY_QUEUE_APPLY
 */
EntryQueueStandby.setInfo = function setInfo(name, waiting, ranking) {
	if (!this.__active) {
		return;
	}
	setViewerText(this.getRoot().querySelector('.viewer'), [
		format(MSI.NAME_S, name),
		format(MSI.MEMBER_D, waiting),
		format(MSI.MYRANK_D, ranking)
	]);
};

/**
 * Callbacks, set by the engine: CEntryQueueMgr::SendCancel
 */
EntryQueueStandby.onCancel = function onCancel() {};

export default UIManager.addComponent(EntryQueueStandby);
