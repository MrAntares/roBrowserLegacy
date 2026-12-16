/**
 * Engine/MapEngine/Battleground.js
 *
 * What the client does inside a battleground (CGameMode::OnPacket, ZC_BATTLEFIELD_*):
 * the score, the team of each player, the team chat, and the teammates' places and HP.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import BattleFieldScore from 'UI/Components/BattleFieldScore/BattleFieldScore.js';

/** The colour the client gives team chat (UIM_PUSHINTOCHATHISTORY 0x9B00FF, a COLORREF) */
const CHAT_COLOR = '#FF009B';

/**
 * CSession::GetBattleFieldMode: CWorld::isBattleFieldMode, set by the battlefield map flag
 * (ZC_NOTIFY_MAPPROPERTY2) or the battlefield map type
 *
 * @return {boolean}
 */
function isBattleFieldMode() {
	return !!(Session.mapState && (Session.mapState.showBFCounter || Session.mapState.isBattleField));
}

/**
 * Show or hide an actor's enemy mark (OpenWordDisplay / UIWordDisplayWnd)
 *
 * @param {Entity} entity
 */
function updateMark(entity) {
	if (!entity || entity === Session.Entity || entity.battleTeam === undefined) {
		return;
	}
	entity.battleMark.setEnemy(entity.battleTeam !== Session.battleTeam);
}

/**
 * ZC_BATTLEFIELD_NOTIFY_CAMPINFO: a player's team. Our own sets Session.battleTeam; any other player on
 * another team gets the enemy mark, and a teammate loses it.
 *
 * @param {object} pkt
 */
function onCampInfo(pkt) {
	if (pkt.accountID === Session.AID) {
		Session.battleTeam = pkt.camp;
		// The client only checks a player when its packet comes; ours can come after theirs, so check again
		EntityManager.forEach(updateMark);
		return;
	}

	const entity = EntityManager.get(pkt.accountID);
	if (entity) {
		entity.battleTeam = pkt.camp;
		updateMark(entity);
	}
}

/**
 * ZC_BATTLEFIELD_NOTIFY_POINT: the two teams' scores (CSession::m_score1 / m_score2)
 *
 * @param {object} pkt
 */
function onScore(pkt) {
	BattleFieldScore.set(pkt.pointCampA, pkt.pointCampB, isBattleFieldMode());
}

/**
 * ZC_BATTLEFIELD_NOTIFY_POSITION: a teammate on the minimap (MM_ADDPARTYPOS); the server sends -1, -1
 * when one leaves
 *
 * @param {object} pkt
 */
function onPosition(pkt) {
	if (pkt.accountID === Session.AID) {
		return;
	}
	if (pkt.x < 0 || pkt.y < 0) {
		MiniMap.removePartyMemberMark(pkt.accountID);
	} else {
		MiniMap.addPartyMemberMark(pkt.accountID, pkt.x, pkt.y);
	}
}

/**
 * ZC_BATTLEFIELD_NOTIFY_HP / HP2: a teammate's HP bar (AM_UPDATEGAGE)
 *
 * @param {object} pkt
 */
function onLife(pkt) {
	EntityManager.storeLife(pkt.accountID, { hp: pkt.hp, hp_max: pkt.maxHp });

	const entity = EntityManager.get(pkt.accountID);
	if (entity) {
		entity.life.hp = pkt.hp;
		entity.life.hp_max = pkt.maxHp;
		entity.life.update();
		entity.life.display = true;
	}
}

/**
 * ZC_BATTLEFIELD_CHAT (CGameMode::ReceiveActorBroadcastText): "name : message" in the chat, and over the
 * speaker's head
 *
 * @param {object} pkt
 */
function onChat(pkt) {
	const text = pkt.msg.replace(/\0+$/, '');
	if (!text.length) {
		return;
	}

	ChatBox.addText(text, ChatBox.TYPE.PUBLIC, ChatBox.FILTER.BATTLEFIELD, CHAT_COLOR);

	const entity = EntityManager.get(pkt.accountID);
	if (entity) {
		entity.dialog.set(text);
	}
}

/**
 * Send what was typed to the team (MM_CHAT_BATTLEFIELD)
 *
 * @param {string} text
 */
function sendChat(text) {
	const pkt = new PACKET.CZ.BATTLEFIELD_CHAT();
	pkt.msg = Session.Entity.display.name + ' : ' + text;
	Network.sendPacket(pkt);
}

/**
 * A new map: no score until the server sends one (CWorld's constructor sets m_score1/2 to -1)
 */
function onMapChange() {
	BattleFieldScore.clear();
}

/**
 * Logout / character change
 */
function clean() {
	BattleFieldScore.clear();
	Session.battleTeam = 0;
	Session.battleChat = false;
}

/**
 * Hook the packets
 */
function init() {
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_NOTIFY_CAMPINFO, onCampInfo);
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_NOTIFY_POINT, onScore);
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_NOTIFY_POSITION, onPosition);
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_NOTIFY_HP, onLife);
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_NOTIFY_HP2, onLife);
	Network.hookPacket(PACKET.ZC.BATTLEFIELD_CHAT, onChat);
}

/**
 * Export
 */
export default {
	init,
	clean,
	onMapChange,
	sendChat,
	isBattleFieldMode
};
