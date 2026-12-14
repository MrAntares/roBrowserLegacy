/**
 * Engine/MapEngine/MapState.js
 *
 * Manage Map State based on received packets from server
 *
 * @author Alison Serafim
 */

/**
 * Load dependencies
 */
import MapState from 'DB/Map/MapState.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PvPTimer from 'UI/Components/PvPTimer/PvPTimer.js';
import PvPCount from 'UI/Components/PvPCount/PvPCount.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import EntityManager from 'Renderer/EntityManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import StatusState from 'DB/Status/StatusState.js';
import { applyMapMinEffect } from 'Renderer/Effects/RagEffect/ServiceOptions.js';

const MapProperty = MapState.MapProperty;
const MapType = MapState.MapType;
const MapFlag = MapState.MapFlag;

/**
 * Define Map Properties
 *
 * @param {object} pkt
 */
function onMapProperty(pkt) {
	Session.mapState.property = pkt.type;
	Session.mapState.flag = pkt.flag ? pkt.flag : 0;

	Session.mapState.isPVPZone = pkt.type == MapProperty.FREEPVPZONE ? true : false;
	// CWorld::isPKZone / isEventPVPMode: set here, cleared only by a new map (MapEngine resets mapState)
	if (pkt.type == MapProperty.FREEPVPZONE || pkt.type == MapProperty.PVPSERVERZONE) {
		Session.mapState.isPKZone = true;
	} else if (pkt.type == MapProperty.EVENTPVPZONE) {
		Session.mapState.isEventPVPMode = true;
	}
	Session.mapState.isAgitZone = pkt.type == MapProperty.AGITZONE ? true : false;
	// CWorld::isSiegeMode (kept until a new map, like isPKZone); a siege map forces "minimise effects"
	if (pkt.type == MapProperty.AGITZONE) {
		Session.mapState.isSiegeMode = true;
	}
	applyMapMinEffect(pkt.type == MapProperty.AGITZONE);

	if (pkt.flag) {
		Session.mapState.isPVP = (pkt.flag & MapFlag.PVP) != 0 ? true : false; // Show attack cursor on non-party members (PvP)
		Session.mapState.isGVG = (pkt.flag & MapFlag.GVG) != 0 ? true : false; // Show attack cursor on non-guild members (GvG)
		Session.mapState.isSiege = (pkt.flag & MapFlag.GVG) != 0 ? true : false; // Show emblem over characters heads when in GvG (WoE castle)
		Session.mapState.isNoLockOn = (pkt.flag & MapFlag.DISABLE_LOCKON) != 0 ? true : false; // Only allow attacks on other players with shift key or /ns active
		Session.mapState.showPVPCounter = (pkt.flag & MapFlag.COUNT_PK) != 0 ? true : false; // Show the PvP counter
		Session.mapState.showBFCounter = (pkt.flag & MapFlag.BATTLEFIELD) != 0 ? true : false; // Show the battlegrounds counter

		if (Session.mapState.isPVP) {
			PvPTimer.append();
		}
	}
}

/**
 * Define Map Type
 *
 * @param {object} pkt
 */
/** ZC_NOTIFY_MAPPROPERTY2's types that make the client's world party-restricted (CWorld::partyRestricted) */
const PARTY_RESTRICTED_TYPES = new Set([5, 6, 7, 8, 9, 11, 14, 17, 18, 19, 25, 31, 32]);

function onMapType(pkt) {
	Session.mapState.type = pkt.type;
	// CSession::IsPvpMap: set by this packet, cleared with each new map (MapEngine onMapChange)
	Session.mapState.partyRestricted = PARTY_RESTRICTED_TYPES.has(pkt.type);
	Session.mapState.isBattleField = pkt.type == MapType.BATTLEFIELD ? true : false;
	// CWorld::isPKZone: the free PK maps and the battlefields
	if (
		pkt.type == MapType.PENALTY_FREEPKZONE ||
		pkt.type == MapType.NOPENALTY_FREEPKZONE ||
		pkt.type == MapType.BATTLEFIELD
	) {
		Session.mapState.isPKZone = true;
	}
	const siege = pkt.type == MapType.AGIT || pkt.type == MapType.AGIT_SIEGEV15;
	if (siege) {
		Session.mapState.isSiegeMode = true;
	}
	applyMapMinEffect(siege);
}

/**
 * CGameMode::ReceiveEffectNumber (ZC_NOTIFY_RANKING): on a PvP map, the player's rank and count (the
 * counter, the time attack from first place), and for any actor shown, its rank ring (EF_TOPRANK) while it
 * is in the top ten, red for first and whiter down to tenth (AM_SETCOUNT)
 *
 * @param {object} pkt
 */
function onNotifyRanking(pkt) {
	if (!Session.mapState.isPVPZone && !Session.mapState.isPKZone) {
		return;
	}

	if (pkt.AID === Session.AID) {
		PvPCount.append();
		PvPCount.setData(pkt);

		if (pkt.total > 0 && pkt.ranking == 1) {
			PvPTimer.show();
		} else {
			PvPTimer.hide();
		}
	}

	const entity = EntityManager.get(pkt.AID);
	if (!entity) {
		return;
	}
	// another actor hidden, cloaked or invisible gets no ring
	const hidden = StatusState.EffectState.HIDE | StatusState.EffectState.CLOAK | StatusState.EffectState.INVISIBLE;
	if (pkt.AID !== Session.AID && entity._effectState & hidden) {
		return;
	}

	EffectManager.remove(null, pkt.AID, [EffectConst.EF_TOPRANK]);
	if (pkt.ranking <= 10) {
		EffectManager.spam({
			effectId: EffectConst.EF_TOPRANK,
			ownerAID: pkt.AID,
			position: entity.position,
			count: pkt.ranking
		});
	}
}

/**
 * Initialize
 */
export default function MapStateEngine() {
	Network.hookPacket(PACKET.ZC.NOTIFY_MAPPROPERTY, onMapProperty); // map property
	Network.hookPacket(PACKET.ZC.NOTIFY_MAPPROPERTY2, onMapType); // map type
	Network.hookPacket(PACKET.ZC.MAPPROPERTY_R2, onMapProperty); // map property + flag
	Network.hookPacket(PACKET.ZC.MAPPROPERTY, onMapProperty);
	Network.hookPacket(PACKET.ZC.NOTIFY_RANKING, onNotifyRanking);
}
