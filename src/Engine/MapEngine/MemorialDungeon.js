/**
 * Engine/MapEngine/MemorialDungeon.js
 *
 * The memorial dungeon (instance) packets, as CGameMode handles them: they
 * keep the dungeon's state and open, refresh or close its window.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import MemorialDungeon, { MEMORIAL_STATE } from 'UI/Components/MemorialDungeon/MemorialDungeon.js';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	CANCEL: ['MSI_MEMORIAL_DUN_CANCEL', 1345],
	LIVE_TIME_OUT: ['MSI_MEMORIAL_DUN_LIVE_TIME_OUT', 1346],
	ENTER_TIME_OUT: ['MSI_MEMORIAL_DUN_ENTER_TIME_OUT', 1347],
	DESTROY_REQUEST: ['MSI_MEMORIAL_DUN_DESTROY_REQUEST', 1348]
};

/**
 * ZC_MEMORIALDUNGEON_NOTIFY types (GameModeEnums.h)
 */
const NOTIFY = {
	NOTIFY: 0,
	LIVE_TIMEOUT: 1,
	ENTER_TIMEOUT: 2,
	DESTROY_REQUEST: 3
};

/**
 * UIM_PUSHINTOCHATHISTORY with 0x64FFFF
 */
function notice([name, id]) {
	ChatBox.addText(DB.getClientMessage(name, id, ''), null, ChatBox.FILTER.PUBLIC_LOG, '#FFFF64');
}

function refresh() {
	if (MemorialDungeon.ensure()) {
		MemorialDungeon.refresh();
	}
}

/**
 * CGameMode::ReceiveMemorialDungeonSubscriptionInfo: queued
 *
 * @param {object} pkt - PACKET.ZC.MEMORIALDUNGEON_SUBSCRIPTION_INFO
 */
export function onSubscriptionInfo(pkt) {
	const info = MemorialDungeon.info;
	info.name = pkt.MemorialDungeonName;
	info.queue = pkt.PriorityOrderNum;
	info.state = MEMORIAL_STATE.WAITING;
	refresh();
}

/**
 * CGameMode::ReceiveMemorialDungeonSubscriptionNotify: a new place in the
 * queue, or the reservation cancelled (below 0)
 *
 * @param {object} pkt - PACKET.ZC.MEMORIALDUNGEON_SUBSCRIPTION_NOTIFY
 */
export function onSubscriptionNotify(pkt) {
	const info = MemorialDungeon.info;
	info.queue = pkt.PriorityOrderNum;
	if (!MemorialDungeon.ensure()) {
		return;
	}
	if (pkt.PriorityOrderNum > -1) {
		info.state = MEMORIAL_STATE.WAITING;
		MemorialDungeon.refresh();
		return;
	}
	MemorialDungeon.close();
	notice(MSI.CANCEL);
}

/**
 * CGameMode::ReceiveMemorialDungeonInfo: ready to enter until the entry
 * deadline, or running until it is destroyed
 *
 * @param {object} pkt - PACKET.ZC.MEMORIALDUNGEON_INFO
 */
export function onInfo(pkt) {
	const info = MemorialDungeon.info;
	info.name = pkt.MemorialDungeonName;
	info.destroyTime = pkt.DestroyDate;
	info.enterLimitTime = pkt.EnterTimeOutDate;
	const previous = info.state;
	info.state = pkt.EnterTimeOutDate ? MEMORIAL_STATE.READY : MEMORIAL_STATE.IN_PROGRESS;
	if (info.state !== previous || previous !== MEMORIAL_STATE.IN_PROGRESS || MemorialDungeon.windowOpen) {
		refresh();
	}
}

/**
 * CGameMode::ReceiveMemorialDungeonNotify: a new entry deadline, or the end
 * of the dungeon
 *
 * @param {object} pkt - PACKET.ZC.MEMORIALDUNGEON_NOTIFY
 */
export function onNotify(pkt) {
	const info = MemorialDungeon.info;
	const previous = info.state;
	const time = pkt.EnterLimitDate;
	info.enterLimitTime = time;
	info.state = time ? MEMORIAL_STATE.READY : MEMORIAL_STATE.IN_PROGRESS;

	if (pkt.Type === NOTIFY.NOTIFY) {
		if (previous !== info.state || time || MemorialDungeon.windowOpen) {
			refresh();
		}
		return;
	}

	MemorialDungeon.close();
	if (pkt.Type === NOTIFY.LIVE_TIMEOUT) {
		notice(MSI.LIVE_TIME_OUT);
	} else if (pkt.Type === NOTIFY.ENTER_TIMEOUT) {
		notice(MSI.ENTER_TIME_OUT);
	} else if (pkt.Type === NOTIFY.DESTROY_REQUEST) {
		notice(MSI.DESTROY_REQUEST);
	}
}

/**
 * Initialize
 */
export default function MemorialDungeonEngine() {
	Network.hookPacket(PACKET.ZC.MEMORIALDUNGEON_SUBSCRIPTION_INFO, onSubscriptionInfo);
	Network.hookPacket(PACKET.ZC.MEMORIALDUNGEON_SUBSCRIPTION_NOTIFY, onSubscriptionNotify);
	Network.hookPacket(PACKET.ZC.MEMORIALDUNGEON_INFO, onInfo);
	Network.hookPacket(PACKET.ZC.MEMORIALDUNGEON_NOTIFY, onNotify);
}
