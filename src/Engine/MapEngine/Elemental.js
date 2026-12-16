/**
 * Engine/MapEngine/Elemental.js
 *
 * The player's summoned elemental, as the client keeps it in
 * CSession::elementalGid: set by ZC_EL_INIT, cleared when that actor
 * vanishes. Windows that depend on it (the casting info window shows
 * Elemental Action's cooldown from the elemental's size) refresh on change.
 */

import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import Session from 'Engine/SessionStorage.js';
import SkillDelayInfo from 'UI/Components/SkillDelayInfo/SkillDelayInfo.js';

/**
 * CSession::SetElementalGid
 *
 * @param {number} id - the elemental's GID, -1 for none
 */
export function setElementalId(id) {
	Session.elementalId = id;
	if (SkillDelayInfo.__active) {
		SkillDelayInfo.refresh();
	}
}

/**
 * @param {object} pkt - PACKET.ZC.EL_INIT
 */
function onElementalInit(pkt) {
	setElementalId(pkt.AID);
}

/**
 * Initialize
 */
export default function ElementalEngine() {
	Network.hookPacket(PACKET.ZC.EL_INIT, onElementalInit);
}
