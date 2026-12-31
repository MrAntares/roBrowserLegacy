/**
 * Engine/MapEngine/Store.js
 *
 * Manage npc store (buy/sell items)
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * Load dependencies
 */
import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import EntityManager from 'Renderer/EntityManager.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import NpcStore from 'UI/Components/NpcStore/NpcStore.js';
import Vending from 'UI/Components/Vending/Vending.js';
import VendingReport from 'UI/Components/VendingReport/VendingReport.js';
import VendingShop from 'UI/Components/VendingShop/VendingShop.js';
import VendingConfirm from 'UI/Components/NpcStore/VendingConfirm.js';
import ExpandedBarter from 'UI/Components/NpcStore/ExpandedBarter.js';
import Barter from 'UI/Components/NpcStore/Barter.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ItemParamChange from 'UI/Components/ItemParamChange/ItemParamChange.js';
import {
	formatMessage,
	purchaseResultMessage,
	sellResultMessage,
	vendingResultMessage
} from 'UI/Components/NpcStore/NpcStoreDeals.js';
import UIManager from 'UI/UIManager.js';

/**
 * Received items list to buy from cash npc
 *
 * @param {object} pkt - PACKET.ZC.ZC_PC_CASH_POINT_ITEMLIST
 */
function onBuyCashList(pkt) {
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.CASH_SHOP);
	NpcStore.setList(pkt.itemList);

	const entity = Session.Entity;
	NpcStore.ui.find('.cashuser .buyer').text(entity ? entity.display.name : '');
	NpcStore.ui.find('.cashuser .cashpoints').text(pkt.KafraPoint);

	NpcStore.onSubmit = itemList => {
		// add prompt confirmation first later...
		const _pkt = new PACKET.CZ.PC_BUY_CASH_POINT_ITEM();
		const count = itemList.length;
		_pkt.kafrapts = 0;

		for (let i = 0; i < count; ++i) {
			_pkt.list.push({
				count: itemList[i].count,
				ITID: itemList[i].ITID,
				price: itemList[i].discountprice || itemList[i].price
			});
			//pkt.kafrapts += (itemList[i].discountprice || itemList[i].price) * itemList[i].count;
		}

		Network.sendPacket(_pkt);
	};
}

/**
 * Received items list to sell
 *
 * @param {object} pkt - PACKET.ZC.ZC_PC_CASH_POINT_ITEMLIST
 */
function onBuyVendingList(pkt) {
	VendingShop.append();
	VendingShop.setType(VendingShop.Type.VENDING_LIST);
	VendingShop.setItems(pkt.itemList);
}

/**
 * Received items list to buy
 *
 * @param {object} pkt - PACKET.ZC.ZC_PC_CASH_POINT_ITEMLIST
 */
function onBuyingList(pkt) {
	VendingShop.append();
	VendingShop.setType(VendingShop.Type.BUYING_LIST);
	VendingShop.setItems(pkt.itemList);
}

function onDeleteVendingItem(pkt) {
	// Vending Report
	if (PACKETVER.value >= 20141016) {
		VendingReport.add(pkt);
	}

	VendingShop.removeItem(pkt.index, pkt.count);
}

/**
 * Received items list to buy from npc
 *
 * @param {object} pkt - PACKET.ZC.PC_PURCHASE_ITEMLIST
 */
function onBuyList(pkt) {
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.BUY);
	NpcStore.setList(pkt.itemList);
	// EnsureWindow(WID_ITEMPURCHASEWND) brings the stat change popup
	ItemParamChange.open(NpcStore.getRoot().querySelector('.OutputWindow'));
	NpcStore.onSubmit = itemList => {
		const _pkt = new PACKET.CZ.PC_PURCHASE_ITEMLIST();
		const count = itemList.length;

		for (let i = 0; i < count; ++i) {
			_pkt.itemList.push({
				ITID: itemList[i].ITID,
				count: itemList[i].count
			});
		}

		Network.sendPacket(_pkt);
	};
}

/**
 * Received items list to from barter NPC
 *
 * @param {object} pkt - PACKET.ZC.NPC_BARTER_MARKET_ITEMINFO
 */
function onBarterBuyList(pkt) {
	// The client's barter list and exchange windows
	Barter.onClose = () => {
		Network.sendPacket(new PACKET.CZ.NPC_BARTER_MARKET_CLOSE());
	};
	Barter.open(pkt.itemList, list => {
		const _pkt = new PACKET.CZ.NPC_BARTER_MARKET_PURCHASE();
		list.forEach(entry => {
			// the currency's stack
			const item = Inventory.getItemById(entry.currency);
			_pkt.itemList.push({
				itemId: entry.ITID,
				amount: entry.count,
				invIndex: item ? item.index : -1,
				shopIndex: entry.index
			});
		});
		Network.sendPacket(_pkt);
	});
}

/**
 * Received items list to from expanded barter NPC
 *
 * @param {object} pkt - PACKET.ZC.NPC_EXPANDED_BARTER_MARKET_ITEMINFO
 */
function onExpandedBarterBuyList(pkt) {
	// the expanded barter market and its item purchase window
	ExpandedBarter.onClose = () => {
		Network.sendPacket(new PACKET.CZ.NPC_EXPANDED_BARTER_MARKET_CLOSE());
	};
	ExpandedBarter.open(pkt.itemList, itemList => {
		const _pkt = new PACKET.CZ.NPC_EXPANDED_BARTER_MARKET_PURCHASE();
		itemList.forEach(item => {
			_pkt.itemList.push({ itemId: item.ITID, shopIndex: item.index, amount: item.count });
		});
		Network.sendPacket(_pkt);
	});
}

/**
 * Print a deal result, cyan on success and red otherwise
 *
 * @param {{id: number, success: boolean}|null} message
 */
function printDealResult(message) {
	if (message) {
		ChatBox.addText(
			DB.getMessage(message.id),
			message.success ? ChatBox.TYPE.BLUE : ChatBox.TYPE.ERROR,
			ChatBox.FILTER.PUBLIC_LOG
		);
	}
}

/**
 * Received purchased informations (NPC shops, markets and barters)
 *
 * @param {object} pkt - PACKET_ZC_PC_PURCHASE_RESULT
 */
function onBuyResult(pkt) {
	NpcStore.remove();
	printDealResult(purchaseResultMessage(pkt.result));

	if (NpcStore.getCurrentType() >= 4 && NpcStore.getCurrentType() != NpcStore.Type.CASH_SHOP) {
		// Marketshop && Barter
		NpcStore.closeStore();
	}
}

/**
 * Items of the last vendor's list, which the purchase result names by index
 */
let _lastVendingItems = [];

/**
 * Received the result of a purchase from a vendor:
 * the windows already closed on Buy
 *
 * @param {object} pkt - PACKET_ZC_PC_PURCHASE_RESULT_FROMMC
 */
function onVendingBuyResult(pkt) {
	const item = _lastVendingItems.find(entry => entry.index === pkt.index);
	const message = vendingResultMessage(pkt.result, !!item, pkt.curcount);
	if (!message) {
		return;
	}

	const values = message.args.map(arg => {
		if (arg === 'name') {
			return DB.getItemName(item);
		}
		return typeof arg === 'object' ? DB.getMessage(arg.message) : arg;
	});
	ChatBox.addText(
		formatMessage(DB.getMessage(message.id), values),
		ChatBox.TYPE.ERROR,
		ChatBox.FILTER.PUBLIC_LOG,
		message.color || undefined
	);
}

/**
 * Received purchased informations
 *
 * @param {object} pkt - PACKET_ZC_PC_CASH_POINT_UPDATE
 */

function onBuyCashResult(pkt) {
	if (NpcStore.getCurrentType() >= 4 && NpcStore.getCurrentType() != NpcStore.Type.CASH_SHOP) {
		NpcStore.setClosePacketSent(true);
		// Marketshop && Barter
		NpcStore.remove();
		NpcStore.closeStore();
	}

	switch (pkt.Error) {
		case 0:
			ChatBox.addText(DB.getMessage(54), ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG);
			break; // success
		case 1:
			ChatBox.addText(DB.getMessage(1227), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // zeny
		case 2:
			ChatBox.addText(DB.getMessage(1228), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // overweight
		case 4:
			ChatBox.addText(DB.getMessage(1229), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // out of stock
		case 5:
			ChatBox.addText(DB.getMessage(1230), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // trade
		case 6:
			ChatBox.addText(DB.getMessage(1254), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break;
		case 7:
			ChatBox.addText(DB.getMessage(1813), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // no sale information
		default:
			ChatBox.addText(DB.getMessage(1814), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			break; // deal failed
	}

	NpcStore.ui.find('.cashuser .cashpoints').text(pkt.KafraPoint);
}

/**
 * Received purchased informations
 *
 * @param {object} pkt - FAILED_TRADE_BUYING_STORE_TO_SELLER
 */

function onSellToBuyingStoreResult(pkt) {
	const text = sellToBuyingStoreMessage(pkt.Result, () => {
		const owned = Inventory.getItemById(pkt.ITID);
		return DB.getItemName(owned || { ITID: pkt.ITID, IsIdentified: true });
	});
	if (text) {
		ChatBox.addText(text, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}
}

/**
 * Buying store owner: the store closed because it bought everything it could
 *
 * @param {object} pkt - PACKET.ZC.FAILED_TRADE_BUYING_STORE_TO_BUYER
 */
function onBuyingStoreBuyerResult(pkt) {
	const msg = { 3: 1743, 4: 1744 }[pkt.Result];
	if (msg) {
		ChatBox.addText(DB.getMessage(msg), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG, '#FF0000');
	}
}

/**
 * Chat line for a failed sale to a buying store, as the client
 * prints it: nothing for results it doesn't know
 *
 * @param {number} result - 5 deal failed, 6 more than the buyer wants, 7 buyer lacks zeny
 * @param {function} itemName - name of the item the result is about
 * @return {string|null}
 */
export function sellToBuyingStoreMessage(result, itemName) {
	switch (result) {
		case 5:
			return DB.getMessage(57); // MSI_DEAL_FAIL
		case 6:
			return DB.getMessage(1747).replace('%s', itemName()); // MSI_BUYINGSTORE_TRADE_OVERCOUNT
		case 7:
			return DB.getMessage(1745); // MSI_BUYINGSTORE_TRADE_LACKBUYERZENY
		default:
			return null;
	}
}

/**
 * Received items list to buy from npc
 *
 * @param {object} pkt - PACKET.ZC.PC_SELL_ITEMLIST
 */
function onSellList(pkt) {
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.SELL);
	NpcStore.setList(pkt.itemList);
	NpcStore.onSubmit = itemList => {
		const _pkt = new PACKET.CZ.PC_SELL_ITEMLIST();
		const count = itemList.length;

		for (let i = 0; i < count; ++i) {
			_pkt.itemList.push({
				index: itemList[i].index,
				count: itemList[i].count
			});
		}

		Network.sendPacket(_pkt);
	};
}

/**
 * Receive sell list result
 *
 * @param {object} pkt - PACKET_ZC.PC.SELL_RESULT
 */
function onSellResult(pkt) {
	NpcStore.remove();
	printDealResult(sellResultMessage(pkt.result));
}

/**
 * Received items list to buy from player
 *
 * @param {object} pkt - PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC
 */
function onVendingStoreList(_pkt) {
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.VENDING_STORE);
	_lastVendingItems = _pkt.itemList.map(item => ({ ...item, IsIdentified: true }));
	NpcStore.setList(_pkt.itemList);

	// Get seller name
	const entity = EntityManager.get(_pkt.AID);
	NpcStore.ui.find('.seller').text(entity ? entity.display.name : '');

	// Bying items
	NpcStore.onSubmit = function (itemList) {
		NpcStore.setClosePacketSent(true);
		NpcStore.remove();

		// the client asks first; its buy sends nothing for an empty cart
		const total = itemList.reduce((sum, item) => sum + item.price * item.count, 0);
		VendingConfirm.open(total, () => {
			if (itemList.length) {
				sendVendingPurchase(_pkt, itemList);
			}
		});
	};
}

/**
 * Buy a vendor's items (MM_PC_PURCHASE_ITEMLIST_FROMMC)
 *
 * @param {object} _pkt - PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC the shop came with
 * @param {Array} itemList - the cart
 */
function sendVendingPurchase(_pkt, itemList) {
	let pkt;

	if (_pkt instanceof PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC3) {
		pkt = new PACKET.CZ.PC_PURCHASE_ITEMLIST_FROMMC2();
		pkt.UniqueID = _pkt.UniqueID;
	} else if (_pkt instanceof PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC2) {
		pkt = new PACKET.CZ.PC_PURCHASE_ITEMLIST_FROMMC2();
		pkt.UniqueID = _pkt.UniqueID;
	} else {
		pkt = new PACKET.CZ.PC_PURCHASE_ITEMLIST_FROMMC();
	}

	pkt.AID = _pkt.AID;
	const count = itemList.length;

	for (let i = 0; i < count; ++i) {
		pkt.itemList.push({
			index: itemList[i].index,
			count: itemList[i].count
		});
	}

	Network.sendPacket(pkt);
}

/**
 * Received items list to buy from player
 *
 * @param {object} pkt - PACKET.ZC.ACK_ITEMLIST_BUYING_STORE
 */
function onBuyingStoreList(_pkt) {
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.BUYING_STORE);
	NpcStore.setList(_pkt.itemList);
	NpcStore.setPriceLimit(_pkt.limitZeny);

	// Get seller name
	const entity = EntityManager.get(_pkt.AID);
	NpcStore.ui.find('.seller').text(entity ? entity.display.name : '');

	// Bying items
	NpcStore.onSubmit = function (itemList) {
		// More than the buyer can pay: a message box, and the windows stay
		const total = itemList.reduce((sum, item) => sum + item.price * item.count, 0);
		if (total > _pkt.limitZeny) {
			// Enter and Escape close the box only, leaving the cart as it was
			const box = UIManager.showMessageBox(DB.getMessage(1740), 'ok', undefined, true);
			// a focused button makes the chat box let Enter through to the message
			box._shadow?.querySelector('button')?.focus();
			return false;
		}

		NpcStore.setClosePacketSent(true);
		NpcStore.remove();

		// An empty cart closes the windows and sends nothing
		if (!itemList.length) {
			return true;
		}

		const pkt = new PACKET.CZ.REQ_TRADE_BUYING_STORE();
		pkt.UniqueID = _pkt.UniqueID;
		pkt.AID = _pkt.AID;

		const count = itemList.length;

		for (let i = 0; i < count; ++i) {
			pkt.itemList.push({
				index: itemList[i].index,
				ITID: itemList[i].ITID,
				count: itemList[i].count
			});
		}

		Network.sendPacket(pkt);
	};
}

/**
 * Open vending creation window with X slots
 *
 * @param {object} pkt - PACKET.ZC.PACKET_ZC_OPENSTORE
 */
function onOpenVending(pkt) {
	if (Vending.isOpen) {
		return;
	}

	// Otherwise, open another merchant's shop
	Vending.setType(Vending.Type.VENDING_STORE);
	Vending.onVendingSkill(pkt);
}

/**
 * Open Buying creation window with X slots
 *
 * @param {object} pkt - PACKET.ZC.PACKET_ZC_OPENSTORE
 */
function onOpenBuying(pkt) {
	Vending.setType(Vending.Type.BUYING_STORE);
	Vending.onBuyingSkill(pkt);
}

/**
 * Open vending creation window with X slots
 *
 * @param {object} pkt - PACKET.ZC.ACK_OPENSTORE2
 */
function onOpenVendingResult(pkt) {
	// TODO: check what it do in client
}

/**
 * Open vending creation window with X slots
 *
 * @param {object} pkt - PACKET.ZC.ACK_OPENSTORE2
 */
function onOpenBuyingResult(pkt) {
	// client use same message for all errors, i just documented it here:
	switch (pkt.Result) {
		case 1:
			ChatBox.addText(DB.getMessage(1741), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG); // "Failed to open buying store." - invalid item/amount/price
			break;
		case 2:
			ChatBox.addText(DB.getMessage(1741), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG); // "Total amount of then possessed items exceeds the weight limit by %d. Please re-enter." - not able to carry all wanted items without getting overweight (90%)
			break;
		default:
			ChatBox.addText(DB.getMessage(1741), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}
}

/**
 * Received items list to from Marketshop NPC (the client's market shop list and purchase windows)
 *
 * @param {object} pkt - PACKET.ZC.NPC_MARKET_OPEN or PACKET.ZC.NPC_MARKET_OPEN2
 */
function onMarketShop(pkt) {
	// Initialize the NPC store for Market Shop
	NpcStore.append();
	NpcStore.setType(NpcStore.Type.MARKETSHOP); // Set the type to MARKETSHOP
	// The stock: -1 is unlimited, 0 is sold out (drawn grey and not for sale)
	NpcStore.setList(
		pkt.itemList.map(item => ({
			...item,
			count: item.qty < 0 ? Infinity : item.qty,
			soldOut: item.qty === 0
		}))
	);

	// Define the submission callback
	NpcStore.onSubmit = itemList => {
		const _pkt = new PACKET.CZ.NPC_MARKET_PURCHASE(); // Use the market purchase packet
		const count = itemList.length;

		for (let i = 0; i < count; ++i) {
			_pkt.itemList.push({
				itemId: itemList[i].ITID, // Item ID
				amount: itemList[i].count // Quantity to purchase
			});
		}

		// Send the constructed packet
		Network.sendPacket(_pkt);
	};
}

/**
 * Handles marketshop purchase result packet
 *
 * @param {PACKET.ZC.NPC_MARKET_PURCHASE_RESULT|PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2} pkt
 */
function onMarketShopResult(pkt) {
	// 0x9d7 says 1 for success and 0 for a failure; 0xb4e says 0 for success, -1 (PURCHASE_FAIL_PARA_ITEM) or
	// another PURCHASE_FAIL_ code for a failure
	const result =
		pkt instanceof PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2 ? (pkt.result << 16) >> 16 : pkt.result ? 0 : -1;
	const MARKET_FAIL_MSG = {
		1: 55, // PURCHASE_FAIL_MONEY: MSI_INSUFFICIENT_MONEY
		2: 56, // PURCHASE_FAIL_WEIGHT: MSI_OVER_WEIGHT
		3: 221, // PURCHASE_FAIL_COUNT: MSI_INSUFFICIENT_OVER_COUNT
		9: 1940, // PURCHASE_FAIL_EACHITEM_COUNT: MSI_PURCHASE_FAIL_EACHITEM_COUNT
		[-1]: 3043 // PURCHASE_FAIL_PARA_ITEM: MSI_PARA_PURCHASE_ITEM_FAIL2
	};

	if (result === 0) {
		ChatBox.addText(DB.getMessage(54), ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG); // MSI_DEAL_SECCESS
	} else if (result in MARKET_FAIL_MSG) {
		ChatBox.addText(DB.getMessage(MARKET_FAIL_MSG[result]), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}

	// Nothing bought: the market closes
	if (!pkt.itemList || pkt.itemList.length === 0) {
		NpcStore.closeStore();
		return;
	}

	NpcStore.onMarketShopResultUI(pkt.itemList);
}

/**
 * Initialize
 */
export default function MainEngine() {
	Network.hookPacket(PACKET.ZC.PC_CASH_POINT_ITEMLIST, onBuyCashList);
	Network.hookPacket(PACKET.ZC.PC_CASH_POINT_UPDATE, onBuyCashResult);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST, onBuyList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST2, onBuyList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_RESULT, onBuyResult);
	Network.hookPacket(PACKET.ZC.PC_SELL_ITEMLIST, onSellList);
	Network.hookPacket(PACKET.ZC.PC_SELL_RESULT, onSellResult);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC, onVendingStoreList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC2, onVendingStoreList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC3, onVendingStoreList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_RESULT_FROMMC, onVendingBuyResult);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_MYITEMLIST, onBuyVendingList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_MYITEMLIST2, onBuyVendingList);
	Network.hookPacket(PACKET.ZC.DELETEITEM_FROM_MCSTORE, onDeleteVendingItem);
	Network.hookPacket(PACKET.ZC.DELETEITEM_FROM_MCSTORE2, onDeleteVendingItem);
	Network.hookPacket(PACKET.ZC.OPENSTORE, onOpenVending);
	Network.hookPacket(PACKET.ZC.ACK_OPENSTORE2, onOpenVendingResult);
	Network.hookPacket(PACKET.ZC.OPEN_BUYING_STORE, onOpenBuying);
	Network.hookPacket(PACKET.ZC.FAILED_OPEN_BUYING_STORE_TO_BUYER, onOpenBuyingResult);
	Network.hookPacket(PACKET.ZC.MYITEMLIST_BUYING_STORE, onBuyingList);
	Network.hookPacket(PACKET.ZC.PC_PURCHASE_ITEMLIST_FROMMC3, onVendingStoreList);
	Network.hookPacket(PACKET.ZC.ACK_ITEMLIST_BUYING_STORE, onBuyingStoreList);
	Network.hookPacket(PACKET.ZC.FAILED_TRADE_BUYING_STORE_TO_SELLER, onSellToBuyingStoreResult);
	Network.hookPacket(PACKET.ZC.FAILED_TRADE_BUYING_STORE_TO_BUYER, onBuyingStoreBuyerResult);
	Network.hookPacket(PACKET.ZC.NPC_MARKET_OPEN, onMarketShop);
	Network.hookPacket(PACKET.ZC.NPC_MARKET_OPEN2, onMarketShop);
	Network.hookPacket(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT, onMarketShopResult);
	Network.hookPacket(PACKET.ZC.NPC_MARKET_PURCHASE_RESULT2, onMarketShopResult);
	Network.hookPacket(PACKET.ZC.NPC_BARTER_MARKET_ITEMINFO, onBarterBuyList);
	Network.hookPacket(PACKET.ZC.NPC_EXPANDED_BARTER_MARKET_ITEMINFO, onExpandedBarterBuyList);
}
