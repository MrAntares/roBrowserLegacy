/**
 * Engine/MapEngine/RuneSystemRequest.js
 *
 * The rune tablet's requests (CRuneSystemMgr::SendRequest and the window's
 * own packets) and its messages, shared by the window and the packet
 * handlers.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import UIManager from 'UI/UIManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import RuneSystemManager, { getSetGradeList } from 'DB/RuneSystem/RuneSystemManager.js';

/** The client date of the rune tablet packets and UIRuneSystemWnd */
export const MIN_PACKETVER = 20230802;

/** The client date of the collection rewards (ZC_RUNESET_REWARD_STEPS, CZ_RUNESET_REQ_REWARD) */
export const REWARD_PACKETVER = 20241016;

/** The requests SendRequest knows (packet ids) */
export const REQUEST = Object.freeze({
	TAG_INFO: 0xbcb,
	RUNE_ACTIVATE: 0xbce,
	RUNESET_ACTIVATE: 0xbd0,
	RUNESET_UPGRADE: 0xbd2,
	RUNESET_EQUIP: 0xbd6,
	RUNESET_REWARD: 0xc16
});

/** The ids of the messages (MSGSTRINGID.h), for clients with msgstringtable.txt */
export const MSI = Object.freeze({
	MSI_CLOSE: 3045,
	MSI_RUNESYSTEM_EQUIP_OUT: 4040,
	MSI_RUNESYSTEM_EQUIP_NOTPUT: 4041,
	MSI_RUNESYSTEM_RUNESET_TITLE: 4042,
	MSI_RUNESYSTEM_RUNE_TITLE: 4043,
	MSI_RUNESYSTEM_RUNE_UPGRADEPER: 4044,
	MSI_RUNESYSTEM_RUNE_FAILDESC: 4045,
	MSI_RUNESYSTEM_RUNE_UPGRADEMAXDESC: 4046,
	MSI_RUNESYSTEM_RUNE_UNACTIVEDESC: 4047,
	MSI_RUNESYSTEM_RUNE_RUNE_NULL: 4048,
	MSI_RUNESYSTEM_RUNESET_DESC: 4049,
	MSI_RUNESYSTEM_TITLE: 4050,
	MSI_RUNESYSTEM_EQUIP_NOT: 4051,
	MSI_RUNESYSTEM_EQUIP_PUTERR: 4052,
	MSI_RUNESYSTEM_DURING_CANNOT_OPEN_RODEX: 4054,
	MSI_RUNESYSTEM_DURING_CANNOT_OPEN_BANKING: 4055,
	MSI_RUNESYSTEM_CLOSE_RODEX: 4056,
	MSI_RUNESYSTEM_CLOSE_BANKING: 4057,
	MSI_RUNESYSTEM_FAILED_ITEMCREATE: 4064,
	MSI_DECOM_NUM: 4074,
	MSI_DECOM_FAIL: 4075,
	MSI_DECOM_CANNOT_FIND_ITEM: 4076,
	MSI_DECOM_NOT_ENOUGH_INVENTORY: 4077,
	MSI_DECOM_HEAVY_INVENTORY: 4078,
	MSI_DECOM_OVER_ITEM_COUNT: 4079,
	MSI_DECOM_RUNE_UI_NOT_OPENED: 4080,
	MSI_DECOM_TABLE_NOT_EXIT: 4081,
	MSI_DECOM_NOT_ENOUGH_ITEM_COUNT: 4082,
	MSI_RUNESYSTEM_ALREADY_EXIST: 4084,
	MSI_RUNESYSTEM_NOT_EXIST: 4085,
	MSI_RUNESYSTEM_LACK_OF_ITEM: 4086,
	MSI_RUNESYSTEM_ALREADY_EQUIPED: 4087,
	MSI_RUNESYSTEM_NOTHING_EQUIPED: 4088,
	MSI_RUNESYSTEM_INVALID_ID: 4089,
	MSI_RUNESYSTEM_MAX_LEVEL: 4090,
	MSI_RUNESYSTEM_INVALID_OWNER: 4091,
	MSI_RUNESYSTEM_TABLE_NOT_EXIT: 4092,
	MSI_RUNESYSTEM_DB_LOAD_NOT_YET: 4093,
	MSI_RUNESYSTEM_INVALID_TABLE_DATA: 4094,
	MSI_RUNESYSTEM_REWARD_NOTMET: 4199,
	MSI_RUNESYSTEM_REWARD_COMPLETE: 4200,
	MSI_RUNESYSTEM_REWARD_EMPTY: 4201,
	MSI_RUNESYSTEM_REWARD_FAIL: 4202,
	MSI_RUNESYSTEM_REWARD_TITLE: 4203,
	MSI_RUNESYSTEM_REWARD_CANNOT_FIND_ITEM: 4210,
	MSI_RUNESYSTEM_REWARD_MAX_INVENTORY: 4211,
	MSI_RUNESYSTEM_REWARD_HEAVY_INVENTORY: 4212,
	MSI_RUNESYSTEM_REWARD_OVER_ITEM_COUNT: 4213,
	MSI_RUNESYSTEM_REWARD_RUNE_UI_NOT_OPENED: 4214,
	MSI_RUNESYSTEM_REWARD_TABLE_NOT_EXIT: 4215,
	MSI_RUNESYSTEM_RUNETITLE: 4239
});

/** RuneSystemResult and its message (CGameMode::HandleRuneResult) */
export const RESULT_MESSAGES = {
	1: 'MSI_RUNESYSTEM_ALREADY_EXIST',
	2: 'MSI_RUNESYSTEM_NOT_EXIST',
	3: 'MSI_RUNESYSTEM_LACK_OF_ITEM',
	4: 'MSI_RUNESYSTEM_ALREADY_EQUIPED',
	5: 'MSI_RUNESYSTEM_NOTHING_EQUIPED',
	6: 'MSI_RUNESYSTEM_INVALID_ID',
	7: 'MSI_RUNESYSTEM_MAX_LEVEL',
	8: 'MSI_RUNESYSTEM_INVALID_OWNER',
	10: 'MSI_RUNESYSTEM_TABLE_NOT_EXIT',
	11: 'MSI_RUNESYSTEM_DB_LOAD_NOT_YET',
	12: 'MSI_RUNESYSTEM_INVALID_TABLE_DATA',
	13: 'MSI_RUNESYSTEM_INVALID_TABLE_DATA'
};

/** The decomposition results (RuneDecomposeResult) and their message */
export const DECOMPOSE_MESSAGES = {
	1: 'MSI_DECOM_FAIL',
	2: 'MSI_DECOM_CANNOT_FIND_ITEM',
	3: 'MSI_DECOM_NOT_ENOUGH_INVENTORY',
	4: 'MSI_DECOM_HEAVY_INVENTORY',
	5: 'MSI_DECOM_OVER_ITEM_COUNT',
	6: 'MSI_DECOM_RUNE_UI_NOT_OPENED',
	7: 'MSI_DECOM_TABLE_NOT_EXIT',
	8: 'MSI_DECOM_NOT_ENOUGH_ITEM_COUNT'
};

/** The reward results (RuneRewardResult) and their message */
export const REWARD_MESSAGES = {
	1: 'MSI_RUNESYSTEM_REWARD_FAIL',
	2: 'MSI_RUNESYSTEM_REWARD_CANNOT_FIND_ITEM',
	3: 'MSI_RUNESYSTEM_REWARD_MAX_INVENTORY',
	4: 'MSI_RUNESYSTEM_REWARD_HEAVY_INVENTORY',
	5: 'MSI_RUNESYSTEM_REWARD_OVER_ITEM_COUNT',
	6: 'MSI_RUNESYSTEM_REWARD_RUNE_UI_NOT_OPENED',
	7: 'MSI_RUNESYSTEM_REWARD_TABLE_NOT_EXIT'
};

/** UIM_PUSHINTOCHATHISTORY colours: 0xFF red, 0x64FFFF yellow */
export const RED = '#FF0000';
export const YELLOW = '#FFFF64';

/**
 * A client message by its name (msgstringtable.csv rows drift from the ids)
 *
 * @param {string} name
 * @return {string}
 */
export function message(name) {
	return DB.getClientMessage(name, MSI[name] || 0, '') || '';
}

/** UIM_PUSHINTOCHATHISTORY */
export function notice(name, color = RED) {
	const text = message(name);
	if (text) {
		ChatBox.addText(text, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG, color);
	}
}

/** UIWindowMgr::Confirm with an OK button */
export function confirm(name) {
	const text = message(name);
	if (text) {
		UIManager.showMessageBox(text, 'ok', null, true);
	}
}

/**
 * Whether this client has the rune tablet
 *
 * @return {boolean}
 */
export function isSupported() {
	return PACKETVER.value >= MIN_PACKETVER;
}

/**
 * Whether this client has the collection rewards
 *
 * @return {boolean}
 */
export function hasRewards() {
	return PACKETVER.value >= REWARD_PACKETVER;
}

/** LookupClientItem(itemId).quantity: the first stack's */
function countItem(itemId) {
	const item = Inventory.getItemById ? Inventory.getItemById(itemId) : null;
	return item ? item.count || 1 : 0;
}

/** GetInventoryItemAt(i) for every item: each stack with its inventory index */
function inventoryStacks() {
	return (Inventory.list || []).map(item => ({ itemId: item.ITID, index: item.index, count: item.count || 1 }));
}

RuneSystemManager.countItem = countItem;
RuneSystemManager.inventoryStacks = inventoryStacks;

/**
 * CRuneSystemMgr::SendRequest
 *
 * @param {number} id - REQUEST
 * @param {?object} rune - the rune or set, unused for TAG_INFO
 * @param {number} value - the tag for TAG_INFO (-1 the selected one), the step for a reward
 * @return {number} 0 not sent, 1 sent, 4 no such tag
 */
export function sendRequest(id, rune, value = -1) {
	const mgr = RuneSystemManager;
	if (mgr.requestPending) {
		return 0;
	}
	let pkt;
	switch (id) {
		case REQUEST.RUNESET_REWARD:
			if (!hasRewards()) {
				return 0;
			}
			pkt = new PACKET.CZ.RUNESET_REQ_REWARD();
			pkt.tagId = rune.tagId;
			pkt.runeId = rune.id;
			pkt.step = value;
			break;
		case REQUEST.TAG_INFO: {
			const tag = mgr.getTag(value);
			if (!tag) {
				return 4;
			}
			if (tag.locked) {
				return 0;
			}
			pkt = new PACKET.CZ.RUNE_REQ_TAG_INFO();
			pkt.tagId = tag.id;
			break;
		}
		case REQUEST.RUNE_ACTIVATE:
		case REQUEST.RUNESET_ACTIVATE:
			if (!mgr.hasRequiredItems(rune.activeType)) {
				return 0;
			}
			pkt = new (id === REQUEST.RUNE_ACTIVATE ? PACKET.CZ.RUNE_REQ_ACTIVATE : PACKET.CZ.RUNESET_REQ_ACTIVATE)();
			pkt.tagId = rune.tagId;
			pkt.runeId = rune.id;
			mgr.requestPending = true;
			break;
		case REQUEST.RUNESET_UPGRADE:
			if (!mgr.hasRequiredItems(getSetGradeList(rune))) {
				return 0;
			}
			pkt = new PACKET.CZ.RUNESET_REQ_UPGRADE();
			pkt.tagId = rune.tagId;
			pkt.runeId = rune.id;
			mgr.requestPending = true;
			break;
		default:
			return 1;
	}
	Network.sendPacket(pkt);
	return 1;
}

/**
 * CZ_RUNESET_REQ_EQUIP: put a set on, or (no set) take the tag's set off
 *
 * @param {number} tagId
 * @param {number} runeId - 0 to take it off
 */
export function sendEquip(tagId, runeId) {
	const pkt = new PACKET.CZ.RUNESET_REQ_EQUIP();
	pkt.tagId = tagId;
	pkt.runeId = runeId;
	Network.sendPacket(pkt);
}

/**
 * CZ_RUNE_REQ_DECOMPOSE (UIRune_Decom::SendMsg)
 *
 * @param {object} item - the inventory item
 * @param {number} type - 1 or 2
 */
export function sendDecompose(item, type) {
	const pkt = new PACKET.CZ.RUNE_REQ_DECOMPOSE();
	pkt.itemId = item.ITID;
	pkt.index = item.index;
	pkt.type = type;
	Network.sendPacket(pkt);
	RuneSystemManager.requestPending = true;
}

/**
 * CZ_RUNE_UI_OPEN
 *
 * @param {number} open
 */
export function sendWindowState(open) {
	const pkt = new PACKET.CZ.RUNE_UI_OPEN();
	pkt.open = open;
	Network.sendPacket(pkt);
}
