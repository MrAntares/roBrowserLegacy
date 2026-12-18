/**
 * Engine/MapEngine/Resurrection.js
 *
 * Whether the death menu offers to stand up where you fell (CZ_STANDING_RESURRECTION), as
 * UIEscOptionWnd picks ESC_OPTION_DEAD_CAN_REBIRTH in the 2026-02-19 client.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import StatusConst from 'DB/Status/StatusConst.js';

/**
 * CGameMode::HasResurrectionItem: the Tokens of Siegfried the client looks for
 * (Token_Of_Siegfried, F_, E_, LI_ and DF_Token_Of_Siegfried)
 */
export const RESURRECTION_ITEMS = [7621, 6833, 6316, 6293, 25310];

/**
 * A token counts outside PK, siege and event PvP maps; Light of Regene counts everywhere
 *
 * @param {function(number): number} itemCount how many of an item id the inventory holds
 * @param {boolean} pvpMap PK zone, siege or event PvP
 * @param {Array<number>} statuses the player's active status ids
 * @return {boolean}
 */
export function canResurrect(itemCount, pvpMap, statuses) {
	if (!pvpMap && RESURRECTION_ITEMS.some(id => itemCount(id) > 0)) {
		return true;
	}
	return statuses.includes(StatusConst.LIGHT_OF_REGENE);
}
