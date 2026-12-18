/**
 * Engine/MapEngine/CashEmotion.js
 *
 * The emotion packs' packets (clients from 2023-07-05): owned packs
 * (ZC_CASH_EMOTION_LIST), buying (CZ_REQ_BUY_EMOTION_EXPANSION and its
 * answers), and playing an emotion of a pack (CZ_REQ_EMOTION_EXPANSION,
 * CGameMode::SendMsg MM_REQ_EMOTION).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Emotions from 'DB/Emotions.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import CashEmotionManager, { BASE_PACK } from 'DB/CashEmotion/CashEmotionManager.js';
import { setEmotionShortcut } from 'Controls/ProcessCommand.js';

/** The client date of CZ_REQ_EMOTION_EXPANSION and the emotion list window */
export const MIN_PACKETVER = 20230705;

/** NV_BASIC, and the Doram's SU_BASIC_SKILL */
const NV_BASIC = 1;
const SU_BASIC_SKILL = 5018;

/** MM_REQ_EMOTION: one request at a time, 2.5 s apart */
const REQUEST_DELAY = 2500;

/** CashEmotionUseResult */
const USE_EXPIRED = 0;
const USE_NOT_PURCHASED = 1;
const USE_SKILL_LEVEL_TOO_LOW = 2;

/** CashEmotionPurchaseResult and the message of each */
const PURCHASE_MESSAGES = {
	0: 'EMSG_EMOTION_EXPANTION_NOT_ENOUGH_NYANGVINE',
	1: 'EMSG_EMOTION_EXPANTION_FAIL_DATE',
	2: 'EMSG_EMOTION_EXPANTION_FAIL_ALREADY_BUY',
	3: 'EMSG_EMOTION_EXPANTION_FAIL_ANOTHER_SALE_BUY',
	4: 'EMSG_EMOTION_EXPANTION_NOT_ENOUGH_BASICSKILL_LEVEL',
	5: 'EMSG_NOT_YET_SALE_START_TIME'
};

/** The window, set by it: refresh(kind) after a change of the owned packs */
let _window = null;

const state = {
	requested: false,
	requestTick: -Infinity
};

/** CEmotionSaleExpireSchedule: the timer for the next sale start or end */
let _saleTimer = null;

/** setTimeout's longest delay */
const MAX_TIMEOUT = 0x7fffffff;

/**
 * msg_emotion.csv by key, else msgstringtable by name; a basic emotion's
 * name falls back to roBrowser's own command list
 *
 * @param {string} key
 * @param {?object} emotion
 * @return {?string}
 */
export function lookupMessage(key, emotion) {
	const text = DB.getMessageEmotionCSV(key);
	if (text) {
		return text;
	}
	const message = DB.getClientMessage(key, -1, null);
	if (message) {
		return message;
	}
	// Emotions.names is keyed by sprite index, the emotion id (ET_*) maps to it through Emotions.indexes
	const sprite = emotion && emotion.packId === BASE_PACK ? Emotions.indexes[emotion.emotionId] : undefined;
	if (sprite !== undefined && Emotions.names[sprite]) {
		return '/' + Emotions.names[sprite];
	}
	return null;
}

CashEmotionManager.lookupMessage = lookupMessage;

/** UIM_PUSHINTOCHATHISTORY with a msg_emotion.csv text */
function notice(key, color = '#FF0000') {
	const text = CashEmotionManager.getString(key);
	if (text) {
		ChatBox.addText(text, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG, color);
	}
}

/**
 * Whether this client uses the emotion packs (else the old emotion window)
 *
 * @return {boolean}
 */
export function isSupported() {
	return PACKETVER.value >= MIN_PACKETVER;
}

/**
 * The window registers itself to hear of owned pack changes
 *
 * @param {?object} window
 */
export function setWindow(window) {
	_window = window;
}

/**
 * The basic skill level emotions need (also checked before buying)
 *
 * @return {boolean}
 */
export function hasBasicSkill() {
	const job = Session.Entity ? Session.Entity._job : 0;
	const doram = DB.isDoram(job);
	const skill = SkillList.getSkillById ? SkillList.getSkillById(doram ? SU_BASIC_SKILL : NV_BASIC) : null;
	const level = skill ? skill.level | 0 : 0;
	return doram ? level > 0 : level > 1;
}

/**
 * CCashEmotionAction_Play::Execute: the dice and yut emotions roll one of
 * their faces, then MM_REQ_EMOTION
 *
 * @param {number} packId
 * @param {number} emotionId
 * @param {number} [now]
 * @return {boolean} whether it went out
 */
export function playEmotion(packId, emotionId, now = Date.now()) {
	if (packId < 0 || emotionId < 0) {
		return false;
	}
	const ids = CashEmotionManager.tables.emotionIds;
	const dice = ids.has('ET_DICE1') ? ids.get('ET_DICE1') : -1;
	const yut = ids.has('ET_YUT1') ? ids.get('ET_YUT1') : -1;
	if (emotionId === dice) {
		emotionId = dice + Math.floor(Math.random() * 6);
	} else if (emotionId === yut) {
		emotionId = yut + Math.floor(Math.random() * 7);
	}
	return requestEmotion(packId, emotionId, now);
}

/**
 * CGameMode::SendMsg(MM_REQ_EMOTION)
 *
 * @param {number} packId
 * @param {number} emotionId
 * @param {number} [now]
 * @return {boolean} whether the request went out
 */
export function requestEmotion(packId, emotionId, now = Date.now()) {
	if (state.requested || now <= state.requestTick + REQUEST_DELAY) {
		return false;
	}
	if (!hasBasicSkill()) {
		notice('EMSG_EMOTION_USE_FAIL_SKILL_LEVEL');
		return false;
	}
	if (packId !== BASE_PACK && !CashEmotionManager.isOwnedPack(packId)) {
		notice('EMSG_EMOTION_EXPANTION_USE_FAIL_UNPURCHASED');
		return false;
	}
	if (!CashEmotionManager.getEmotion(packId, emotionId)) {
		return false;
	}
	// as the client (CGameMode MM_REQ_EMOTION, GameMode.cpp:2046): the basic pack goes through this request
	// too, never the old CZ_REQ_EMOTION, and so do typed emotion names (/heart..., playSearchedEmotion): a
	// server without the expansion packet plays none on such a client, as with Ragexe
	const pkt = new PACKET.CZ.REQ_EMOTION_EXPANSION();
	pkt.packId = packId;
	pkt.emotionId = emotionId;
	state.requestTick = now;
	state.requested = true;
	Network.sendPacket(pkt);
	return true;
}

/**
 * MM_PLAYER_EMOTION_END: an emotion was drawn, so another may be asked for
 */
export function onEmotionShown() {
	state.requested = false;
}

/** For tests and a new login */
export function resetRequest() {
	state.requested = false;
	state.requestTick = -Infinity;
}

/**
 * The buy button (ID_CASHEMOTION_BUY) once its question was answered yes
 *
 * @param {number} packId
 */
export function sendBuyRequest(packId) {
	const pkt = new PACKET.CZ.REQ_BUY_EMOTION_EXPANSION();
	pkt.packId = packId;
	pkt.itemId = CashEmotionManager.purchaseItemId;
	pkt.price = CashEmotionManager.getPackPrice(packId) & 0xff;
	Network.sendPacket(pkt);
}

/**
 * ZC_CASH_EMOTION: an emotion of a pack over an actor (AM_CASH_EMOTION)
 *
 * @param {object} pkt - PACKET.ZC.EMOTION_SUCCESS
 */
function onCashEmotion(pkt) {
	onEmotionShown();
	const entity = EntityManager.get(pkt.GID);
	if (!entity) {
		return;
	}
	if (pkt.packID === BASE_PACK && pkt.emoteID in Emotions.indexes) {
		entity.attachments.add({
			frame: Emotions.indexes[pkt.emoteID],
			file: 'emotion',
			play: true,
			worldOffset: [0, 0, 4],
			depth: 5.0
		});
		return;
	}
	if (!CashEmotionManager.loaded) {
		// the packs' files load with the emotion list: the first one waits for them
		CashEmotionManager.load().then(ok => ok && showPackEmotion(entity, pkt.packID, pkt.emoteID));
		return;
	}
	showPackEmotion(entity, pkt.packID, pkt.emoteID);
}

/**
 * An emotion of a pack over an actor: its own .act's action
 *
 * @param {Entity} entity
 * @param {number} packId
 * @param {number} emotionId
 */
function showPackEmotion(entity, packId, emotionId) {
	const emotion = CashEmotionManager.getEmotion(packId, emotionId);
	if (!emotion || !emotion.act) {
		return;
	}
	entity.attachments.add({
		frame: emotion.actionIndex,
		completeFile: 'data/sprite/' + emotion.act.replace(/\\/g, '/').replace(/\.act$/i, ''),
		play: true,
		worldOffset: [0, 0, 4],
		depth: 5.0
	});
}

/**
 * ZC_CASH_EMOTION_USE_RESULT
 *
 * @param {object} pkt - PACKET.ZC.EMOTION_FAIL
 */
function onUseResult(pkt) {
	switch (pkt.result) {
		case USE_EXPIRED:
			notice('EMSG_EMOTION_EXPANTION_USE_FAIL_DATE');
			CashEmotionManager.removeOwnedPack(pkt.packID, true);
			_window?.refreshPackLists();
			break;
		case USE_NOT_PURCHASED:
			notice('EMSG_EMOTION_EXPANTION_USE_FAIL_UNPURCHASED');
			break;
		case USE_SKILL_LEVEL_TOO_LOW:
			notice('EMSG_EMOTION_USE_FAIL_SKILL_LEVEL');
			break;
		default:
			notice('EMSG_EMOTION_EXPANTION_USE_FAIL_UNKNOWN');
			break;
	}
	onEmotionShown();
}

/**
 * ZC_CASH_EMOTION_ACQUIRE: a pack was bought (CCashEmotionMgr::AcquirePack)
 *
 * @param {object} pkt - PACKET.ZC.EMOTION_ACQUIRE
 */
function onAcquire(pkt) {
	if (pkt.packID > 0) {
		CashEmotionManager.setOwnedPack(pkt.packID, pkt.hasExpireTime ? pkt.expireTime : 0);
		CashEmotionManager.selectedPackId = -1;
		_window?.resetLists();
	}
	notice('EMSG_EMOTION_EXPANTION_BUY_SUCCESS', '#FFFF00');
}

/**
 * ZC_CASH_EMOTION_PURCHASE_RESULT: a purchase that failed
 *
 * @param {object} pkt - PACKET.ZC.EMOTION_PURCHASE_RESULT
 */
function onPurchaseResult(pkt) {
	notice(PURCHASE_MESSAGES[pkt.result] || 'EMSG_EMOTION_EXPANTION_FAIL_UNKNOWN');
	if (pkt.result === 1 || pkt.result === 5) {
		refreshSaleSchedule();
		_window?.refreshPackLists();
	}
}

/**
 * ZC_CASH_EMOTION_LIST: the server's clock and the packs owned
 *
 * @param {object} pkt - PACKET.ZC.EMOTION_LIST
 */
function onEmotionList(pkt) {
	CashEmotionManager.setServerTime(pkt.serverTime);
	CashEmotionManager.setServerTimeZone(pkt.timeZone);
	// the list is the character's whole set of packs, not additions to the last one
	CashEmotionManager.ownedPacks = [];
	CashEmotionManager.expiry = new Map();
	pkt.packList.forEach(entry => {
		CashEmotionManager.setOwnedPack(entry.packID, entry.hasExpireTime ? entry.expireTime : 0);
	});
	CashEmotionManager.listReceived = true;
	CashEmotionManager.removeExpiredPacks();
	refreshSaleSchedule();
	_window?.refreshPackLists();
}

/**
 * Arm the timer for a sale boundary in server seconds (none for Infinity or a past one)
 *
 * @param {number} nextTime
 */
function scheduleSaleBoundary(nextTime) {
	if (!Number.isFinite(nextTime)) {
		return;
	}
	const delay = (nextTime - CashEmotionManager.getServerTime()) * 1000;
	if (delay > 0) {
		_saleTimer = setTimeout(onSaleBoundary, Math.min(delay, MAX_TIMEOUT));
	}
}

/**
 * CEmotionSaleExpireSchedule::Process: a sale started or ended, the packs on sale again, the
 * window's lists and buy button, and the timer for the next one
 */
function onSaleBoundary() {
	_saleTimer = null;
	const refresh = CashEmotionManager.refreshUnownedPacks();
	if (refresh.changed && _window) {
		_window.refreshPackLists();
	}
	scheduleSaleBoundary(refresh.nextTime);
}

/**
 * CGameMode::RefreshEmotionSaleSchedule: the packs on sale now, and a timer for the next sale
 * start or end so the Not Purchased list follows them without a new packet
 *
 * @return {{changed: boolean, nextTime: number}}
 */
export function refreshSaleSchedule() {
	clearTimeout(_saleTimer);
	_saleTimer = null;
	const refresh = CashEmotionManager.refreshUnownedPacks();
	scheduleSaleBoundary(refresh.nextTime);
	return refresh;
}

/**
 * A character enters the game: the last character's packs and request are forgotten (the
 * loaded client data stays)
 */
export function resetSession() {
	clearTimeout(_saleTimer);
	_saleTimer = null;
	CashEmotionManager.clearOwnedPacks();
	resetRequest();
	// the client loads its emotion tables at start (main_emotion): typed emotion names work before the window
	// was ever opened
	if (isSupported()) {
		CashEmotionManager.load();
	}
}

/**
 * A handler that runs only while the current server's client has the emotion packs
 *
 * @param {function} handler
 * @return {function}
 */
function whenSupported(handler) {
	return pkt => {
		if (isSupported()) {
			handler(pkt);
		}
	};
}

/**
 * Hook the packets, once per page whatever the first server's version: a later server
 * may be a newer one
 */
/**
 * CSession::ProcessEmotionShortcut: chat text that starts with an emotion's name (m_searchIndex: the
 * basic names, /ok..., and the packs' /ok_<pack>) plays it (CCashEmotionAction_Play, so MM_REQ_EMOTION and its checks); the rest of the
 * text goes nowhere. The client takes the first word, lowercased; pack titles can hold spaces and capitals
 * ("/ok_2023 Chuseok"), so here the longest name the text starts with counts, without case.
 *
 * @param {string} text - with its slash
 * @param {number} [now]
 * @return {boolean} whether the text named an emotion
 */
export function playSearchedEmotion(text, now = Date.now()) {
	if (!isSupported() || !text) {
		return false;
	}
	const line = text.trim().toLowerCase();
	let found = null;
	let length = 0;
	for (const [name, entry] of CashEmotionManager.tables.searchIndex) {
		const key = name.toLowerCase();
		if (
			key.length > length &&
			line.startsWith(key) &&
			(line.length === key.length || /\s/.test(line[key.length]))
		) {
			found = entry;
			length = key.length;
		}
	}
	if (!found) {
		return false;
	}
	playEmotion(found[0], found[1], now);
	return true;
}

export default function CashEmotionEngine() {
	resetSession();
	setEmotionShortcut(text => playSearchedEmotion(text));
	Network.hookPacket(PACKET.ZC.EMOTION_SUCCESS, whenSupported(onCashEmotion));
	Network.hookPacket(PACKET.ZC.EMOTION_FAIL, whenSupported(onUseResult));
	Network.hookPacket(PACKET.ZC.EMOTION_ACQUIRE, whenSupported(onAcquire));
	Network.hookPacket(PACKET.ZC.EMOTION_PURCHASE_RESULT, whenSupported(onPurchaseResult));
	Network.hookPacket(PACKET.ZC.EMOTION_LIST, whenSupported(onEmotionList));
}

export const _private = { onCashEmotion, onUseResult, onAcquire, onPurchaseResult, onEmotionList, state };
