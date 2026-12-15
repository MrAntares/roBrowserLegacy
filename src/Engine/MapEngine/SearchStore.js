/**
 * Engine/MapEngine/SearchStore.js
 *
 * The vendor search (Universal / Limited Catalog): ZC_OPEN_SEARCH_STORE_INFO
 * opens the window, ZC_SEARCH_STORE_INFO_ACK(2) bring a page of results,
 * ZC_SEARCH_STORE_INFO_FAILED a reason, and ZC_SSILIST_ITEM_CLICK_ACK the
 * cell of the shop a double-click asked for, which the minimap marks
 * (CGameMode::ReceiveSearchStore*).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import { Room } from 'Renderer/Entity/EntityRoom.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import SearchStoreInfo, { SSI_REFRESH } from 'UI/Components/SearchStoreInfo/SearchStoreInfo.js';

/**
 * The window opens (CGameMode::ReceiveSearchStoreOpen)
 *
 * @param {object} pkt - PACKET.ZC.OPEN_SEARCH_STORE_INFO
 */
function onOpen(pkt) {
	SearchStoreInfo.state.count = pkt.SearchCntMax;
	SearchStoreInfo.state.effect = pkt.openType;
	SearchStoreInfo.open();
	SearchStoreInfo.refresh(0);
}

/**
 * A page of results (CGameMode::ReceiveSearchStoreItems / ...Old)
 *
 * @param {object} pkt - PACKET.ZC.SEARCH_STORE_INFO_ACK / ACK2
 */
function onResults(pkt) {
	const state = SearchStoreInfo.state;

	if (pkt.IsFirstPage) {
		SearchStoreInfo.refresh(1, SSI_REFRESH.FIRST_PAGE);
		state.results.length = 0;
	}

	state.hasNext = !!pkt.IsNexPage;
	state.count = pkt.RemainedSearchCnt;
	state.results.push(...pkt.SSI_List);

	SearchStoreInfo.refresh(1, SSI_REFRESH.RESULTS);
}

/**
 * The search failed (CGameMode::ReceiveWindow181Message)
 *
 * @param {object} pkt - PACKET.ZC.SEARCH_STORE_INFO_FAILED
 */
function onFailed(pkt) {
	SearchStoreInfo.refresh(1, pkt.Reason);
}

/**
 * Where the shop asked for is
 *
 * @param {object} pkt - PACKET.ZC.SSILIST_ITEM_CLICK_ACK
 */
function onClickAck(pkt) {
	SearchStoreInfo.setTarget(pkt.x, pkt.y);
}

/**
 * The minimap mark and the vendor's title follow the shop pointed to
 */
function onTargetChange() {
	const state = SearchStoreInfo.state;
	MiniMap.setSearchStoreMark(state.x, state.y);

	if (Room.highlightedAID !== state.ownerAID) {
		Room.highlightedAID = state.ownerAID;
		EntityManager.forEach(entity => {
			if (entity.room) {
				entity.room.updateHighlight();
			}
		});
	}
}

/**
 * The window closes on a map change, and the server forgets the search
 * when the player leaves the map (searchstore_close)
 */
function close() {
	if (SearchStoreInfo.__active) {
		SearchStoreInfo.remove();
	}
	SearchStoreInfo.clearState();
}

/**
 * Initialize
 */
function init() {
	SearchStoreInfo.onTargetChange = onTargetChange;

	Network.hookPacket(PACKET.ZC.OPEN_SEARCH_STORE_INFO, onOpen);
	Network.hookPacket(PACKET.ZC.SEARCH_STORE_INFO_ACK, onResults);
	Network.hookPacket(PACKET.ZC.SEARCH_STORE_INFO_ACK2, onResults);
	Network.hookPacket(PACKET.ZC.SEARCH_STORE_INFO_FAILED, onFailed);
	Network.hookPacket(PACKET.ZC.SSILIST_ITEM_CLICK_ACK, onClickAck);
}

export default { init, close };
