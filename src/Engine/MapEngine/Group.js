/**
 * Engine/MapEngine/Group.js
 *
 * Manage group/party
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
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import UIManager from 'UI/UIManager.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import WorldMap from 'UI/Components/WorldMap/WorldMap.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import AgencyJoinRequest from 'UI/Components/AdventurerAgency/AgencyJoinRequest.js';
import AgencyService from 'UI/Components/AdventurerAgency/AgencyService.js';
import { addPartyMemberEffect, removePartyMemberEffects } from 'Engine/MapEngine/PartyMemberEffect.js';

/**
 * @var {string} temporary variable to store party name
 */
let _partyName = '';

/**
 * Party namespace
 */
class GroupEngine {
	/**
	 * Initialize engine
	 */
	static init() {
		Network.hookPacket(PACKET.ZC.NOTIFY_HP_TO_GROUPM, onMemberLifeUpdate);
		Network.hookPacket(PACKET.ZC.NOTIFY_HP_TO_GROUPM_R2, onMemberLifeUpdate);
		Network.hookPacket(PACKET.ZC.NOTIFY_CHAT_PARTY, onMemberTalk);
		Network.hookPacket(PACKET.ZC.GROUPINFO_CHANGE, onPartyOption);
		Network.hookPacket(PACKET.ZC.REQ_GROUPINFO_CHANGE_V2, onPartyOption);
		Network.hookPacket(PACKET.ZC.PARTY_CONFIG, onPartyConfig);
		Network.hookPacket(PACKET.ZC.NOTIFY_POSITION_TO_GROUPM, onMemberMove);
		Network.hookPacket(PACKET.ZC.PARTY_JOIN_REQ, onPartyInvitationRequest);
		Network.hookPacket(PACKET.ZC.PARTY_JOIN_REQ_ACK, onPartyInvitationAnswer);
		Network.hookPacket(PACKET.ZC.ACK_REQ_JOIN_GROUP, onPartyInvitationAnswer);
		Network.hookPacket(PACKET.ZC.GROUP_LIST, onPartyList);
		Network.hookPacket(PACKET.ZC.GROUP_LIST2, onPartyList);
		Network.hookPacket(PACKET.ZC.GROUP_LIST3, onPartyList);
		Network.hookPacket(PACKET.ZC.ADD_MEMBER_TO_GROUP, onPartyMemberJoin);
		Network.hookPacket(PACKET.ZC.ADD_MEMBER_TO_GROUP2, onPartyMemberJoin);
		Network.hookPacket(PACKET.ZC.ADD_MEMBER_TO_GROUP3, onPartyMemberJoin);
		Network.hookPacket(PACKET.ZC.ADD_MEMBER_TO_GROUP4, onPartyMemberJoin);
		Network.hookPacket(PACKET.ZC.DELETE_MEMBER_FROM_GROUP, onPartyMemberLeave);
		Network.hookPacket(PACKET.ZC.ACK_MAKE_GROUP, onPartyCreate);
		Network.hookPacket(PACKET.ZC.PARTY_REQ_MASTER_TO_JOIN, onAgencyJoinRequest);
		Network.hookPacket(PACKET.ZC.PARTY_JOIN_REQ_ACK_FROM_MASTER, onAgencyJoinResult);
		Network.hookPacket(PACKET.ZC.GROUP_ISALIVE, onPartyIsAlive);
		Network.hookPacket(PACKET.ZC.ITEM_PICKUP_PARTY, onPartyMemberPickup);
		Network.hookPacket(PACKET.ZC.ITEM_PICKUP_PARTY2, onPartyMemberPickup);
		Network.hookPacket(PACKET.ZC.NOTIFY_MEMBERINFO_TO_GROUPM, onMemberInfoUpdate);

		const PartyUI = PartyFriends;

		PartyUI.onExpelMember = GroupEngine.onRequestExpel;
		PartyUI.onRequestChangeLeader = GroupEngine.onRequestChangeLeader;
		PartyUI.onRequestLeave = GroupEngine.onRequestLeave;
		PartyUI.onRequestPartyCreation = GroupEngine.onRequestCreation;
		PartyUI.onRequestAddingMember = GroupEngine.onRequestInvitation;
		PartyUI.onRequestSettingUpdate = GroupEngine.onRequestInfoUpdate;
	}

	/**
	 * Create a group (/organize)
	 *
	 * @param {string} party name
	 */
	static onRequestCreationEasy(name) {
		if (Session.hasParty) {
			return;
		}

		_partyName = name;

		const pkt = new PACKET.CZ.MAKE_GROUP();
		pkt.groupName = name;
		Network.sendPacket(pkt);
	}

	/**
	 * Create a group (from interface)
	 *
	 * @param {string} party name
	 * @param {number} option 1
	 * @param {number} option 2
	 */
	static onRequestCreation(name, pickupRule, divisionRule) {
		if (Session.hasParty) {
			return;
		}

		_partyName = name;
		const pkt = new PACKET.CZ.MAKE_GROUP2();
		pkt.groupName = name;
		pkt.ItemPickupRule = pickupRule;
		pkt.ItemDivisionRule = divisionRule;
		Network.sendPacket(pkt);
	}

	/**
	 * Request to invite someone in your party
	 *
	 * @param {number} account id
	 * @param {string} pseudo
	 */
	static onRequestInvitation(AID, pseudo) {
		if (!Session.hasParty || !Session.isPartyLeader) {
			return;
		}

		ChatBox.addText(
			pseudo + ' ' + DB.getMessage(2059, ' has recieved an invitation to join your party.'),
			ChatBox.TYPE.BLUE,
			ChatBox.FILTER.PARTY_SETUP
		);

		if (PACKETVER.value >= 20130529) {
			const pkt = new PACKET.CZ.PARTY_JOIN_REQ();
			pkt.characterName = pseudo;
			Network.sendPacket(pkt);
		} else {
			const pkt = new PACKET.CZ.REQ_JOIN_GROUP();
			pkt.AID = AID;
			pkt.CharName = pseudo;
			Network.sendPacket(pkt);
		}
	}

	/**
	 * Ask to leave a party (/leave)
	 */
	static onRequestLeave() {
		if (!Session.hasParty) {
			return;
		}

		const pkt = new PACKET.CZ.REQ_LEAVE_GROUP();
		Network.sendPacket(pkt);
	}

	/**
	 * Request to expel someone in your party
	 *
	 * @param {number} account id
	 * @param {string} pseudo
	 */
	static onRequestExpel(AID, pseudo) {
		if (!Session.hasParty || !Session.isPartyLeader) {
			return;
		}

		const pkt = new PACKET.CZ.REQ_EXPEL_GROUP_MEMBER();
		pkt.AID = AID;
		pkt.characterName = pseudo;
		Network.sendPacket(pkt);
	}

	/**
	 * Request to change party option
	 *
	 * @param {number} exp option
	 * @param {number} pickup item option
	 * @param {number} dision item option
	 */
	static onRequestInfoUpdate(expOption, pickupRule, divisionRule) {
		if (!Session.hasParty || !Session.isPartyLeader) {
			return;
		}

		const pkt = new PACKET.CZ.GROUPINFO_CHANGE_V2();
		pkt.expOption = expOption;
		pkt.ItemPickupRule = pickupRule;
		pkt.ItemDivisionRule = divisionRule;
		Network.sendPacket(pkt);
	}

	/**
	 * Request to change party leader
	 *
	 * @param {number} AID
	 */
	static onRequestChangeLeader(AID) {
		if (!Session.hasParty || !Session.isPartyLeader) {
			return;
		}

		const pkt = new PACKET.CZ.CHANGE_GROUP_MASTER();
		pkt.AID = AID;
		Network.sendPacket(pkt);
	}
}
/**
 * Get answer from party creation
 *
 * @param {object} pkt - PACKET.ZC.ACK_MAKE_GROUP
 */
function onPartyCreate(pkt) {
	switch (pkt.result) {
		case 0: {
			// Ok, process
			ChatBox.addText(DB.getMessage(77), ChatBox.TYPE.BLUE, ChatBox.FILTER.PARTY_SETUP);

			// Fallback: If party UI was already initialized by other packets (GROUP_LIST, ADD_MEMBER), skip this.
			if (Session.hasParty) {
				return;
			}

			// Otherwise, perform conditional initialization (e.g. on server versions where this arrives first)
			Session.hasParty = true;

			const entity = Session.Entity;
			const memberData = {
				AID: Session.AID,
				characterName: entity.display.name,
				role: 0, // leader
				state: 0, // online
				mapName: MapRenderer.currentMap
			};

			// Enrich mock member with actual level/class/life info immediately
			if (entity) {
				if (entity.display && entity.display.lvl) {
					memberData.baseLevel = entity.display.lvl;
				}
				if (entity.job !== undefined) {
					memberData.class_ = entity.job;
				}
				if (entity.life && entity.life.display) {
					memberData.life = entity.life;
				}
			}

			PartyFriends.setParty(_partyName, [memberData]);
			break;
		}
		case 1: // party name already exists
			ChatBox.addText(DB.getMessage(78), ChatBox.TYPE.ERROR, ChatBox.FILTER.PARTY_SETUP);
			break;

		case 2: // already in a party
			ChatBox.addText(DB.getMessage(79), ChatBox.TYPE.ERROR, ChatBox.FILTER.PARTY_SETUP);
			break;

		case 3: // cannot organize parties on this map
			ChatBox.addText(DB.getMessage(1387), ChatBox.TYPE.ERROR, ChatBox.FILTER.PARTY_SETUP);
			break;
	}
}

/**
 * A party member picked up an item
 *
 * @param {object} pkt - PACKET.ZC.ITEM_PICKUP_PARTY | PACKET.ZC.ITEM_PICKUP_PARTY2
 */
function onPartyMemberPickup(pkt) {
	const AID = pkt.AID ?? pkt.accountID;
	if (AID === Session.AID) {
		return;
	}

	const member = PartyFriends.getPartyMember(AID);
	if (!member) {
		return;
	}

	const item = DB.getItemName({
		ITID: pkt.ITID,
		IsIdentified: pkt.IsIdentified,
		RefiningLevel: pkt.RefiningLevel,
		enchantgrade: pkt.grade,
		slot: pkt.slot
	});
	const text = DB.getMessage(1276).replace('%s', member.characterName).replace('%s', item);

	ChatBox.addText(text, ChatBox.TYPE.INFO, ChatBox.FILTER.PARTY_ITEM, '#00FFFF');
}

/**
 * Receive dead/alive status update for a party member
 *
 * @param {object} pkt - PACKET.ZC.GROUP_ISALIVE
 */
function onPartyIsAlive(pkt) {
	PartyFriends.updateMemberDead(pkt.AID, pkt.isDead);
}

/**
 * Update a member's job and base level
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_MEMBERINFO_TO_GROUPM
 */
function onMemberInfoUpdate(pkt) {
	PartyFriends.updateMemberInfo(pkt.AID, pkt.job, pkt.level);
}

/**
 * Get list of party members
 *
 * @param {object} pkt - PACKET.ZC.GROUP_LIST
 */
function onPartyList(pkt) {
	let entity;
	// Adding a party member: the members new to the list get the PK map's party ring
	const added = pkt.groupInfo.map(member => member.AID).filter(aid => !PartyFriends.isPartyAccount(aid, false));

	Session.hasParty = true;
	const count = pkt.groupInfo.length;
	const groupName = DB.translate(pkt.groupName, { preserveOnMissing: true });

	for (let i = 0; i < count; ++i) {
		pkt.groupInfo[i].characterName = DB.translate(pkt.groupInfo[i].characterName, { preserveOnMissing: true });
		entity = EntityManager.get(pkt.groupInfo[i].AID);
		if (entity) {
			// Enrich life data if available
			if (entity.life.display) {
				pkt.groupInfo[i].life = entity.life;
			}
			// Enrich level/class when the packet variant doesn't include them (e.g. GROUP_LIST 0xfb)
			if (!pkt.groupInfo[i].baseLevel && entity.display && entity.display.lvl) {
				pkt.groupInfo[i].baseLevel = entity.display.lvl;
			}
			if (!pkt.groupInfo[i].class_ && entity.job !== undefined) {
				pkt.groupInfo[i].class_ = entity.job;
			}
		}
	}

	PartyFriends.setParty(groupName, pkt.groupInfo);
	WorldMap.updatePartyMembers(pkt);
	added.forEach(addPartyMemberEffect);
}

/**
 * Update a member in party
 *
 * @param {object} pkt - PACKET.ZC.ADD_MEMBER_TO_GROUP
 */
function onPartyMemberJoin(pkt) {
	pkt.groupName = DB.translate(pkt.groupName, { preserveOnMissing: true });
	pkt.characterName = DB.translate(pkt.characterName, { preserveOnMissing: true });
	const entity = EntityManager.get(pkt.AID);

	if (entity) {
		if (entity.life.display) {
			pkt.life = entity.life;
		}
		// Enrich level/class when the packet variant doesn't include them
		if (!pkt.baseLevel && entity.display && entity.display.lvl) {
			pkt.baseLevel = entity.display.lvl;
		}
		if (!pkt.class_ && entity.job !== undefined) {
			pkt.class_ = entity.job;
		}
	}

	if (pkt.AID === Session.AID) {
		Session.hasParty = true;
	}
	const isNew = !PartyFriends.isPartyAccount(pkt.AID, false);
	PartyFriends.setOptions(pkt.expOption, pkt.ItemPickupRule, pkt.ItemDivisionRule);
	PartyFriends.addPartyMember(pkt);
	if (isNew) {
		addPartyMemberEffect(pkt.AID);
	}
}

/**
 * Remove a player from the group
 *
 * @param {object} pkt - PACKET.ZC.DELETE_MEMBER_FROM_GROUP
 */
function onPartyMemberLeave(pkt) {
	switch (pkt.result) {
		case 0: // leave
		case 1: // expel
			break;

		case 2:
			// Cannot leave a party in this map
			ChatBox.addText(DB.getMessage(1872), ChatBox.TYPE.ERROR, ChatBox.FILTER.PARTY_SETUP);
			return;

		case 3:
			// Cannot withdraw/break the party in this map
			ChatBox.addText(DB.getMessage(1873), ChatBox.TYPE.ERROR, ChatBox.FILTER.PARTY_SETUP);
			return;
	}

	// AM_DELETE_EFFECT EF_PARTY: the member's ring, or every member's when the player leaves
	if (Session.AID === pkt.AID) {
		removePartyMemberEffects(PartyFriends.getPartyAccounts());
	} else {
		removePartyMemberEffects([pkt.AID]);
	}

	if (Session.AID === pkt.AID) {
		Session.hasParty = false;
	}

	PartyFriends.removePartyMember(pkt.AID, DB.translate(pkt.characterName, { preserveOnMissing: true }));
	WorldMap.removePartyMember(pkt.AID);
}

/**
 * Display entity life
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_HP_TO_GROUPM
 */
function onMemberLifeUpdate(pkt) {
	EntityManager.storeLife(pkt.AID, { hp: pkt.hp, hp_max: pkt.maxhp });
	const entity = EntityManager.get(pkt.AID);

	if (entity) {
		entity.life.hp = pkt.hp;
		entity.life.hp_max = pkt.maxhp;
		entity.life.update();

		if (entity && entity.life && entity.life.canvas) {
			PartyFriends.updateMemberLife(pkt.AID, entity.life.canvas, pkt.hp, pkt.maxhp);
		}
	}
}

/**
 * Display player message
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_CHAT_PARTY
 */
function onMemberTalk(pkt) {
	const entity = EntityManager.get(pkt.AID);
	const msg = DB.translate(pkt.msg);

	if (entity) {
		entity.dialog.set(msg);
	}

	ChatBox.addText(msg, ChatBox.TYPE.PARTY, ChatBox.FILTER.PARTY);
}

/**
 * Move minimap viewpoint
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_POSITION_TO_GROUPM
 */
function onMemberMove(pkt) {
	// Server remove mark with "-1" as position
	if (pkt.xPos < 0 || pkt.yPos < 0) {
		MiniMap.removePartyMemberMark(pkt.AID);
	} else {
		MiniMap.addPartyMemberMark(pkt.AID, pkt.xPos, pkt.yPos);
	}
}

/**
 * Get party information
 *
 * @param {object} pkt - PACKET.ZC.GROUPINFO_CHANGE
 */
function onPartyOption(pkt) {
	PartyFriends.setOptions(pkt.expOption, pkt.ItemPickupRule, pkt.ItemDivisionRule);

	ChatBox.addText(
		DB.getMessage(291) + '  - ' + DB.getMessage(292) + '  : ' + DB.getMessage(287 + pkt.expOption),
		ChatBox.TYPE.PRIVATE,
		ChatBox.FILTER.PARTY_SETUP
	);

	// Some packets don't have ItemPickupRule and ItemDivisionRule so we need to check if they exist
	if (pkt.ItemPickupRule !== undefined) {
		ChatBox.addText(
			DB.getMessage(291) + '  - ' + DB.getMessage(293) + '  : ' + DB.getMessage(289 + pkt.ItemPickupRule),
			ChatBox.TYPE.PRIVATE,
			ChatBox.FILTER.PARTY_SETUP
		);
	}
	if (pkt.ItemDivisionRule !== undefined) {
		ChatBox.addText(
			DB.getMessage(291) + '  - ' + DB.getMessage(738) + '  : ' + DB.getMessage(287 + pkt.ItemDivisionRule),
			ChatBox.TYPE.PRIVATE,
			ChatBox.FILTER.PARTY_SETUP
		);
	}
}

/**
 * Get party configs
 *
 * @param {object} pkt - PACKET.ZC.PARTY_CONFIG
 */
function onPartyConfig(pkt) {
	ChatBox.addText(DB.getMessage(pkt.bRefuseJoinMsg ? 1325 : 1326), ChatBox.TYPE.INFO, ChatBox.FILTER.PARTY_SETUP);
}

/**
 * Get a request from someone to join a team
 *
 * @param {object} pkt - PACKET.ZC.PARTY_JOIN_REQ
 */
function onPartyInvitationRequest(packet) {
	const GRID = packet.GRID;

	function onAnswer(accept) {
		return function () {
			const pkt = new PACKET.CZ.PARTY_JOIN_REQ_ACK();
			pkt.GRID = GRID;
			pkt.bAccept = accept;
			Network.sendPacket(pkt);
		};
	}

	UIManager.showPromptBox(
		DB.translate(packet.groupName, { preserveOnMissing: true }) + ' ' + DB.getMessage(94),
		'ok',
		'cancel',
		onAnswer(1),
		onAnswer(0)
	);
}

/**
 * Answer from a player to join your group
 *
 * @param {object} pkt - PACKET.ZC.PARTY_JOIN_REQ_ACK
 */
function onPartyInvitationAnswer(pkt) {
	let id = 1,
		color = ChatBox.TYPE.ERROR;

	switch (pkt.answer) {
		case 0:
			id = 80;
			break;
		case 1:
			id = 81;
			break;

		case 2:
			id = 82;
			color = ChatBox.TYPE.BLUE;
			break;

		case 3:
			id = 83;
			break;
		case 4:
			id = 608;
			break;
		case 5:
			id = 1324;
			break;
		// no 6 ?
		case 7:
			id = 71;
			break;
		case 8:
			id = 1388;
			break;
		case 9:
			id = 1871;
			break;
	}

	ChatBox.addText(
		DB.getMessage(id).replace('%s', DB.translate(pkt.characterName, { preserveOnMissing: true })),
		color,
		ChatBox.FILTER.PARTY_SETUP
	);
}

/**
 * The Adventurer's Agency opens from 2019-12-04 (the /agency command and the
 * menu button check the same date). Older clients still register the join
 * packets so their bytes are read at the right length, but a request the
 * player could never have made, or answer, is ignored.
 */
const AGENCY_PACKETVER = 20191204;

/**
 * Someone found the party in the Adventurer's Agency and asks to join
 *
 * @param {object} pkt - PACKET.ZC.PARTY_REQ_MASTER_TO_JOIN
 */
function onAgencyJoinRequest(pkt) {
	if (pkt.legacy || PACKETVER.value < AGENCY_PACKETVER) {
		return;
	}
	AgencyJoinRequest.add({
		CID: pkt.CID,
		AID: pkt.AID,
		name: DB.translate(pkt.name, { preserveOnMissing: true }),
		level: pkt.level,
		job: pkt.job
	});
}

/**
 * What came of a request to join through the Adventurer's Agency
 * The client reads the name at byte 2
 * as the party's and the one at 26 as the player's, so a leader is told
 * about the first and the one who asked about the second.
 *
 * @param {object} pkt - PACKET.ZC.PARTY_JOIN_REQ_ACK_FROM_MASTER
 */
function onAgencyJoinResult(pkt) {
	if (pkt.legacy || PACKETVER.value < AGENCY_PACKETVER) {
		return;
	}
	const RED = ChatBox.TYPE.ERROR;
	const text = (id, name) =>
		DB.getMessage(id)
			.replace(/\\'/g, "'")
			.replace('%s', DB.translate(name || '', { preserveOnMissing: true }));
	const leader = !!Session.isPartyLeader;
	let color = RED;
	let line;

	switch (pkt.result) {
		case 0: // accepted
			color = ChatBox.TYPE.INFO;
			line = leader ? text(3501, pkt.playerName) : text(3498, pkt.partyName);
			break;
		case 1: // refused
			line = leader ? text(3502, pkt.playerName) : text(3499, pkt.partyName);
			break;
		case 2: // the party is full
			line = text(3497);
			break;
		case 3: // the leader can't be asked
			line = text(3442);
			break;
		case 4: // not on this map
			line = text(3496);
			break;
		case 5:
		case 6: // who asked is gone
			line = text(3492);
			break;
		case 7: // already in a party
			line = text(3500, pkt.playerName);
			break;
		case 8:
			line = text(3503, pkt.playerName);
			break;
		case 9: // the leader is gone: the listing goes too
			line = text(3494);
			AgencyService.requestStop(pkt.AID);
			break;
		case 10:
			line = text(3443);
			break;
		case 11:
			line = text(3495);
			break;
		case 12:
			line = text(608, pkt.playerName);
			break;
		case 13:
			line = text(1816);
			break;
		default:
			return;
	}

	ChatBox.addText(line, color, ChatBox.FILTER.PARTY_SETUP, color === RED ? undefined : '#64FFFF');
}

/**
 * Export s
 */
export default GroupEngine;
