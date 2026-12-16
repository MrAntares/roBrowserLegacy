/**
 * Engine/MapEngine/EntryQueue.js
 *
 * Battleground queue (CEntryQueueMgr): applying to a battleground, the
 * waiting window, and the call to the battle.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Sound from 'Audio/SoundManager.js';
import UIManager from 'UI/UIManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import EntryQueue from 'UI/Components/EntryQueue/EntryQueue.js';
import EntryQueueStandby from 'UI/Components/EntryQueue/EntryQueueStandby.js';
import EntryQueueRequest from 'UI/Components/EntryQueue/EntryQueueRequest.js';
import EntryQueueHelp from 'UI/Components/EntryQueue/EntryQueueHelp.js';
import { MSI, queueState, loadQueues } from 'UI/Components/EntryQueue/EntryQueueData.js';

/**
 * ZC_ACK_ENTRY_QUEUE_APPLY results (e_bg_queue_apply_ack) and their messages
 */
const APPLY_ACCEPT = 1;
const APPLY_ERRORS = {
	2: MSI.MSG_FULL,
	3: MSI.MSG_UNKNOWN_NAME,
	4: MSI.MSG_UNKNOWN_TYPE,
	5: MSI.MSG_MAXOVER,
	6: MSI.MSG_JOIN_NOTLEVEL,
	7: MSI.MSG_JOIN_OVERLAP,
	8: MSI.MSG_RESTART,
	9: MSI.MSG_JOIN_ONLYBOSS,
	10: MSI.MSG_NOTJOB,
	15: MSI.MSG_BUSY_PARTYMEMBER
};

/**
 * ENTRYQUEUE_NOTICE_* of ZC_ACK_ENTRY_QUEUE_CANCEL and
 * ZC_REPLY_ACK_ENTRY_QUEUE_ADMISSION
 */
const NOTICE = { CANCELLED: 1, WRONG_NAME: 3, NOT_RANKED: 11, FAIL_CHOICE: 14 };

/**
 * CZ_REPLY_LOBBY_ADMISSION answers, and the ZC_REPLY_ACK_LOBBY_ADMISSION
 * result for an accepted one
 */
const LOBBY_ACCEPT = 1;
const LOBBY_DECLINE = 2;

/**
 * Chat colours (COLORREF 0x4763FF, 0x64FFFF and 0xFF)
 */
const COLOR_QUEUE = '#FF6347';
const COLOR_WAIT = '#FFFF64';
const COLOR_CANCEL = '#FF0000';

/**
 * "[battleground]" and a message, in the chat
 *
 * @param {number} id - message
 * @param {string} color
 */
function queueNotice(id, color) {
	const name = queueState.current ? queueState.current.displayName : '';
	ChatBox.addText(`[${name}]${DB.getMessage(id)}`, ChatBox.TYPE.INFO, ChatBox.FILTER.BATTLEFIELD, color);
}

/**
 * @param {number} id - message
 */
function messageBox(id) {
	UIManager.showMessageBox(DB.getMessage(id), 'ok');
}

/**
 * The battleground a packet names, when none is current (logged in queued)
 *
 * @param {string} name - BattleFieldName
 * @return {Promise}
 */
function findCurrent(name) {
	if (queueState.current) {
		return Promise.resolve(queueState.current);
	}
	return loadQueues().then(queues => {
		if (!queueState.current) {
			queueState.current = queues.find(queue => queue.name === name) || null;
		}
		return queueState.current;
	});
}

/**
 * OnApplyResult: waiting, or why not
 *
 * @param {object} pkt - PACKET.ZC.ACK_ENTRY_QUEUE_APPLY
 */
function onApplyResult(pkt) {
	if (pkt.result === APPLY_ACCEPT) {
		queueState.queueName = pkt.name;
		queueState.ready = 1;
		if (!EntryQueueStandby.__active) {
			EntryQueueStandby.append();
		}
		Sound.play('se_btg_request.wav');
		queueNotice(MSI.MSG_REQUEST_JOINWAIT, COLOR_QUEUE);
		return;
	}
	if (APPLY_ERRORS[pkt.result]) {
		messageBox(APPLY_ERRORS[pkt.result]);
	}
}

/**
 * OnStatus: the waiting window with the queue's count; the list closes
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY
 */
function onStatus(pkt) {
	queueState.ready = 1;
	if (!EntryQueueStandby.__active) {
		EntryQueueStandby.append();
	}
	findCurrent(pkt.name).then(current => {
		if (current) {
			EntryQueueStandby.setInfo(pkt.name, current.alliance + current.enemy, pkt.ranking);
		}
	});
	if (EntryQueue.__active) {
		EntryQueue.remove();
	}
}

/**
 * OnCancelResult
 *
 * @param {object} pkt - PACKET.ZC.ACK_ENTRY_QUEUE_CANCEL
 */
function onCancelResult(pkt) {
	switch (pkt.result) {
		case NOTICE.CANCELLED:
			messageBox(MSI.MSG_CANCEL_JOINWAIT);
			EntryQueueStandby.remove();
			queueState.ready = 0;
			break;
		case NOTICE.WRONG_NAME:
			messageBox(MSI.MSG_WRONG_NAME);
			break;
		case NOTICE.NOT_RANKED:
			messageBox(MSI.MSG_NOTRANK);
			break;
		case NOTICE.FAIL_CHOICE:
			messageBox(MSI.MSG_FAIL_CHOICE);
			EntryQueueStandby.remove();
			queueState.ready = 0;
			break;
	}
	queueNotice(MSI.MSG_CANCEL_JOIN, COLOR_CANCEL);
	queueState.current = null;
}

/**
 * OnResultNotice
 *
 * @param {object} pkt - PACKET.ZC.REPLY_ACK_ENTRY_QUEUE_ADMISSION
 */
function onResultNotice(pkt) {
	if (pkt.result === NOTICE.WRONG_NAME) {
		messageBox(MSI.MSG_WRONG_NAME);
	} else if (pkt.result === NOTICE.NOT_RANKED) {
		messageBox(MSI.MSG_NOTRANK);
	}
}

/**
 * OnReady: the battleground is ready, go now?
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_LOBBY_ADMISSION
 */
function onReady(pkt) {
	queueState.queueName = pkt.name;
	queueState.lobbyName = pkt.lobbyName;
	findCurrent(pkt.name).then(() => {
		if (EntryQueueRequest.__active) {
			return;
		}
		EntryQueueRequest.append();
		Sound.play('se_btg_ready.wav');
		queueNotice(MSI.MSG_DOYOU_JOIN, COLOR_QUEUE);
	});
}

/**
 * OnNotify: someone accepted, the gong
 *
 * @param {object} pkt - PACKET.ZC.REPLY_ACK_LOBBY_ADMISSION
 */
function onNotify(pkt) {
	if (pkt.result === LOBBY_ACCEPT) {
		Sound.play('se_btg_forward.wav');
	}
}

/**
 * ResetCurrent: the queue is over (in the battleground, or declined)
 */
function onReset() {
	queueState.current = null;
	queueState.ready = 0;
}

/**
 * SendApply
 *
 * @param {number} type - 1 alone, 2 party, 4 guild
 * @param {string} name - BattleFieldName
 */
function sendApply(type, name) {
	const pkt = new PACKET.CZ.REQ_ENTRY_QUEUE_APPLY();
	pkt.type = type;
	pkt.name = name;
	Network.sendPacket(pkt);
}

/**
 * SendCancel: leave the current queue
 */
function sendCancel() {
	if (!queueState.current) {
		return;
	}
	const pkt = new PACKET.CZ.REQ_ENTRY_QUEUE_CANCEL();
	pkt.name = queueState.current.name;
	Network.sendPacket(pkt);
}

/**
 * The request window's answer; both close the waiting window
 *
 * @param {boolean} accept
 */
function sendAdmissionReply(accept) {
	EntryQueueStandby.remove();
	if (accept) {
		ChatBox.addText(DB.getMessage(MSI.WAIT_PLAYER), ChatBox.TYPE.INFO, ChatBox.FILTER.BATTLEFIELD, COLOR_WAIT);
	} else {
		queueState.ready = 0;
	}
	if (!queueState.current) {
		return;
	}
	const pkt = new PACKET.CZ.REPLY_LOBBY_ADMISSION();
	pkt.result = accept ? LOBBY_ACCEPT : LOBBY_DECLINE;
	pkt.name = queueState.current.name;
	pkt.lobbyName = queueState.lobbyName;
	Network.sendPacket(pkt);
}

/**
 * Close the queue windows (map server left)
 */
function clean() {
	EntryQueue.remove();
	EntryQueueStandby.remove();
	EntryQueueRequest.remove();
	EntryQueueHelp.remove();
	onReset();
}

export default class EntryQueueEngine {
	static init() {
		Network.hookPacket(PACKET.ZC.ACK_ENTRY_QUEUE_APPLY, onApplyResult);
		Network.hookPacket(PACKET.ZC.NOTIFY_ENTRY_QUEUE_APPLY, onStatus);
		Network.hookPacket(PACKET.ZC.ACK_ENTRY_QUEUE_CANCEL, onCancelResult);
		Network.hookPacket(PACKET.ZC.REPLY_ACK_ENTRY_QUEUE_ADMISSION, onResultNotice);
		Network.hookPacket(PACKET.ZC.NOTIFY_LOBBY_ADMISSION, onReady);
		Network.hookPacket(PACKET.ZC.REPLY_ACK_LOBBY_ADMISSION, onNotify);
		Network.hookPacket(PACKET.ZC.ENTRY_QUEUE_INIT, onReset);
		// ZC_NOTIFY_ENTRY_QUEUE_ADMISSION: the client ignores it

		EntryQueue.onApply = sendApply;
		EntryQueueStandby.onCancel = sendCancel;
		EntryQueueRequest.onAnswer = sendAdmissionReply;
	}

	static clean() {
		clean();
	}
}
