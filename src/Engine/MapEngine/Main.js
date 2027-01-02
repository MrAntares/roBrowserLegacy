/**
 * Engine/MapEngine/Main.js
 *
 * Manage Entity based on received packets from server
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * Load dependencies
 */
import DB from 'DB/DBManager.js';
import { tipTagText } from 'DB/TipBox/TipTag.js';
import StatusProperty from 'DB/Status/StatusProperty.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import EntityManager from 'Renderer/EntityManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import Renderer from 'Renderer/Renderer.js';
import Damage from 'Renderer/Effects/Damage.js';
import Altitude from 'Renderer/Map/Altitude.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import Announce from 'UI/Components/Announce/Announce.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import ChangeCart from 'UI/Components/ChangeCart/ChangeCart.js';
import PartyUI from 'UI/Components/PartyFriends/PartyFriends.js';
import PetMessageConst from 'DB/Pets/PetMessageConst.js';
import { sendPetAct } from 'Engine/MapEngine/Pet.js';
import uint32ToRGB from 'Utils/colors.js';
import BasicInfo from 'UI/Components/BasicInfo/BasicInfo.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import WinStats from 'UI/Components/WinStats/WinStats.js';
import RankingTypes from 'DB/Jobs/RankingTypes.js';
import EquipmentPropertiesManager from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';

/**
 * Move main player to the position specify
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_PLAYERMOVE
 */
function onPlayerMove(pkt) {
	Session.syncServerTime(pkt.moveStartTime);
	Session.Entity.walkTo(
		pkt.MoveData[0],
		pkt.MoveData[1],
		pkt.MoveData[2],
		pkt.MoveData[3],
		undefined,
		pkt.moveStartTime,
		pkt.moveEndTime || pkt.moveServerEndTime,
		false,
		undefined,
		pkt.MoveData[4],
		pkt.MoveData[5],
		false
	);
}

/**
 * Our player just talk
 *
 * @param {object} pkt - PACKET_ZC_NOTIFY_PLAYERCHAT
 */
function onPlayerMessage(pkt) {
	const msg = DB.translate(pkt.msg);

	if (ChatRoom.isOpen) {
		ChatRoom.message(msg);
		return;
	}

	ChatBox.addText(msg, ChatBox.TYPE.PUBLIC | ChatBox.TYPE.SELF, ChatBox.FILTER.PUBLIC_CHAT, null, false);

	if (Session.Entity) {
		const dialogMsg = msg.replace(
			/<ITEMLINK>.*?<\/ITEMLINK>|<ITEML>.*?<\/ITEML>|<ITEM>.*?<\/ITEM>/gi,
			function (match) {
				const tip = tipTagText(match);
				if (tip !== null) {
					return tip;
				}
				return '<' + DB.getItemNameFromLink(match) + '>';
			}
		);

		Session.Entity.dialog.set(dialogMsg);
	}
}

/**
 * Target too far to attack it
 *
 * @param {object} pkt - PACKET.ZC.ATTACK_FAILURE_FOR_DISTANCE
 */
function onPlayerTooFarToAttack(pkt) {
	const entity = EntityManager.get(pkt.targetAID);
	if (entity) {
		entity.onFocus();
	}
}

/**
 * Get player attack range
 *
 * @param {object} pkt - PACKET.ZC.ATTACK_RANGE
 */
function onAttackRangeUpdate(pkt) {
	Session.Entity.attack_range = pkt.currentAttRange;
}

/**
 * Update status parameters
 *
 * @param {object} pkt - PACKET.ZC.STATUS
 */
function onStatusParameterChange(pkt) {
	// get(32..37) of the equipment property scripts
	[pkt.str, pkt.agi, pkt.vit, pkt.Int, pkt.dex, pkt.luk].forEach((value, index) =>
		EquipmentPropertiesManager.setStat(index, value, false, false)
	);
	WinStats.update('str', pkt.str);
	WinStats.update('agi', pkt.agi);
	WinStats.update('vit', pkt.vit);
	WinStats.update('int', pkt.Int);
	WinStats.update('dex', pkt.dex);
	WinStats.update('luk', pkt.luk);
	WinStats.update('str3', pkt.standardStr);
	WinStats.update('agi3', pkt.standardAgi);
	WinStats.update('vit3', pkt.standardVit);
	WinStats.update('int3', pkt.standardInt);
	WinStats.update('dex3', pkt.standardDex);
	WinStats.update('luk3', pkt.standardLuk);
	WinStats.update('aspd', pkt.ASPD);
	WinStats.update('atak', pkt.attPower);
	WinStats.update('atak2', pkt.refiningPower);
	WinStats.update('matak', pkt.min_mattPower);
	WinStats.update('matak2', pkt.max_mattPower);
	WinStats.update('flee', pkt.avoidSuccessValue);
	WinStats.update('flee2', pkt.plusAvoidSuccessValue);
	WinStats.update('critical', pkt.criticalSuccessValue);
	WinStats.update('hit', pkt.hitSuccessValue);
	WinStats.update('def', pkt.itemdefPower);
	WinStats.update('def2', pkt.plusdefPower);
	WinStats.update('mdef', pkt.mdefPower);
	WinStats.update('mdef2', pkt.plusmdefPower);
	WinStats.update('statuspoint', pkt.point);
}

/**
 * Answer from server for updating parameter
 *
 * @param {object} pkt - PACKET.ZC.STATUS_CHANGE_ACK
 */
function onStatusParameterUpdateAnswer(pkt) {
	// Fail
	if (!pkt.result) {
		return;
	}

	trackEquipmentProperties(pkt.statusID, pkt.value, false);

	switch (pkt.statusID) {
		case StatusProperty.STR:
			WinStats.update('str', pkt.value);
			break;

		case StatusProperty.AGI:
			WinStats.update('agi', pkt.value);
			break;

		case StatusProperty.VIT:
			WinStats.update('vit', pkt.value);
			break;

		case StatusProperty.INT:
			WinStats.update('int', pkt.value);
			break;

		case StatusProperty.DEX:
			WinStats.update('dex', pkt.value);
			break;

		case StatusProperty.LUK:
			WinStats.update('luk', pkt.value);
			break;

		case StatusProperty.VAR_SP_POW:
			WinStats.update('pow', pkt.value);
			break;

		case StatusProperty.VAR_SP_STA:
			WinStats.update('sta', pkt.value);
			break;

		case StatusProperty.VAR_SP_WIS:
			WinStats.update('wis', pkt.value);
			break;

		case StatusProperty.VAR_SP_SPL:
			WinStats.update('spl', pkt.value);
			break;

		case StatusProperty.VAR_SP_CON:
			WinStats.update('con', pkt.value);
			break;

		case StatusProperty.VAR_SP_CRT:
			WinStats.update('crt', pkt.value);
			break;
	}
}

/** Base stats and traits in the order of get(32..37) and get(255..260) */
const BASE_STATS = [
	StatusProperty.STR,
	StatusProperty.AGI,
	StatusProperty.VIT,
	StatusProperty.INT,
	StatusProperty.DEX,
	StatusProperty.LUK
];
const TRAITS = [
	StatusProperty.VAR_SP_POW,
	StatusProperty.VAR_SP_STA,
	StatusProperty.VAR_SP_WIS,
	StatusProperty.VAR_SP_SPL,
	StatusProperty.VAR_SP_CON,
	StatusProperty.VAR_SP_CRT
];

/**
 * What equipment property scripts read: a stat bonus or a parameter change
 * runs them again
 *
 * @param {number} type - status property
 * @param {number} value
 * @param {boolean} refresh
 */
function trackEquipmentProperties(type, value, refresh) {
	if (BASE_STATS.includes(type)) {
		EquipmentPropertiesManager.setStat(BASE_STATS.indexOf(type), value, false, refresh);
	} else if (TRAITS.includes(type)) {
		EquipmentPropertiesManager.setStat(TRAITS.indexOf(type), value, true, refresh);
	} else if (refresh && (type === StatusProperty.CLEVEL || type === StatusProperty.JOBLEVEL)) {
		EquipmentPropertiesManager.refreshPretend();
	}
}

/**
 * Modify main players parameters
 * Generic function
 */
function onParameterChange(pkt) {
	let amount = 0,
		type;

	if (pkt.hasOwnProperty('varID')) {
		type = pkt.varID;
	} else if (pkt.hasOwnProperty('statusType')) {
		type = pkt.statusType;
	} else if (pkt.hasOwnProperty('statusID')) {
		type = pkt.statusID;
	} else if (pkt.hasOwnProperty('type')) {
		type = pkt.type;
	} else {
		type = -1; // goto "default".
	}

	if (pkt.hasOwnProperty('amount')) {
		amount = pkt.amount;
	} else if (pkt.hasOwnProperty('count')) {
		amount = pkt.count;
	} else if (pkt.hasOwnProperty('value')) {
		amount = pkt.value;
	}

	switch (type) {
		case StatusProperty.SPEED:
			Session.Entity.walk.speed = amount;
			break;

		case StatusProperty.EXP:
			BasicInfo.base_exp = amount;
			if (BasicInfo.base_exp_next) {
				BasicInfo.update('bexp', BasicInfo.base_exp, BasicInfo.base_exp_next);
			}
			break;

		case StatusProperty.JOBEXP:
			BasicInfo.job_exp = amount;
			if (BasicInfo.job_exp_next) {
				BasicInfo.update('jexp', BasicInfo.job_exp, BasicInfo.job_exp_next);
			}
			break;

		// (not used ?)
		case StatusProperty.VIRTUE:
		case StatusProperty.HONOR:
			break;

		case StatusProperty.HP:
			Session.Entity.life.hp = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.hp_max > -1) {
				BasicInfo.update('hp', Session.Entity.life.hp, Session.Entity.life.hp_max);

				if (Session.hasParty) {
					PartyUI.updateMemberLife(
						Session.AID,
						Session.Entity.life.canvas,
						Session.Entity.life.hp,
						Session.Entity.life.hp_max
					);
				}
			}
			//Danger
			if (Session.Entity.life.hp <= (25 / 100) * Session.Entity.life.hp_max) {
				//Pet Talk
				if (
					Session.petId &&
					EntityManager.get(Session.petId) &&
					(Session.pet.lastTalk || 0) + 5000 < Date.now() &&
					Math.random() * 100 < 50
				) {
					sendPetAct(PetMessageConst.PM_DANGER);
					Session.pet.lastTalk = Date.now();
				}
			}
			break;

		case StatusProperty.MAXHP:
			Session.Entity.life.hp_max = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.hp > -1) {
				BasicInfo.update('hp', Session.Entity.life.hp, Session.Entity.life.hp_max);

				if (Session.hasParty) {
					PartyUI.updateMemberLife(
						Session.AID,
						Session.Entity.life.canvas,
						Session.Entity.life.hp,
						Session.Entity.life.hp_max
					);
				}
			}
			break;

		case StatusProperty.SP:
			Session.Entity.life.sp = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.sp_max > -1) {
				BasicInfo.update('sp', Session.Entity.life.sp, Session.Entity.life.sp_max);
			}
			break;

		case StatusProperty.MAXSP:
			Session.Entity.life.sp_max = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.sp > -1) {
				BasicInfo.update('sp', Session.Entity.life.sp, Session.Entity.life.sp_max);
			}
			break;

		case StatusProperty.POINT:
			WinStats.update('statuspoint', amount);
			break;

		case StatusProperty.CLEVEL:
			Session.Entity.clevel = amount;
			// load aura on levelup
			Session.Entity.aura.load(EffectManager);
			BasicInfo.update('blvl', amount);
			Equipment.onLevelUp();
			ChangeCart.onLevelUp(amount);

			//Pet Talk
			if (Session.petId && EntityManager.get(Session.petId)) {
				sendPetAct(PetMessageConst.PM_LEVELUP);
				Session.pet.lastTalk = Date.now();
			}
			break;

		case StatusProperty.SKPOINT:
			SkillList.setPoints(amount);
			break;

		case StatusProperty.STR:
			WinStats.update('str', pkt.defaultStatus);
			WinStats.update('str2', pkt.plusStatus);
			break;

		case StatusProperty.AGI:
			WinStats.update('agi', pkt.defaultStatus);
			WinStats.update('agi2', pkt.plusStatus);
			break;

		case StatusProperty.VIT:
			WinStats.update('vit', pkt.defaultStatus);
			WinStats.update('vit2', pkt.plusStatus);
			break;

		case StatusProperty.INT:
			WinStats.update('int', pkt.defaultStatus);
			WinStats.update('int2', pkt.plusStatus);
			break;

		case StatusProperty.DEX:
			WinStats.update('dex', pkt.defaultStatus);
			WinStats.update('dex2', pkt.plusStatus);
			break;

		case StatusProperty.LUK:
			WinStats.update('luk', pkt.defaultStatus);
			WinStats.update('luk2', pkt.plusStatus);
			break;

		case StatusProperty.MONEY:
			BasicInfo.update('zeny', amount);
			break;

		case StatusProperty.MAXEXP:
			BasicInfo.base_exp_next = amount;
			if (BasicInfo.base_exp > -1) {
				BasicInfo.update('bexp', BasicInfo.base_exp, BasicInfo.base_exp_next);
			}
			break;

		case StatusProperty.MAXJOBEXP:
			BasicInfo.job_exp_next = amount;
			if (BasicInfo.job_exp > -1) {
				BasicInfo.update('jexp', BasicInfo.job_exp, BasicInfo.job_exp_next);
			}
			break;

		case StatusProperty.WEIGHT:
			Session.Entity.weight = amount; // Save weight in Session instead of UI
			if (BasicInfo.weight_max > -1) {
				BasicInfo.update('weight', Session.Entity.weight, BasicInfo.weight_max);
			}
			break;

		case StatusProperty.MAXWEIGHT:
			Session.Entity.max_weight = amount; // Save max weight in Session instead of UI only
			BasicInfo.weight_max = amount;
			if (BasicInfo.weight > -1) {
				BasicInfo.update('weight', Session.Entity.weight, BasicInfo.weight_max);
			}
			break;

		case StatusProperty.STANDARD_STR:
			WinStats.update('str3', amount);
			break;

		case StatusProperty.STANDARD_AGI:
			WinStats.update('agi3', amount);
			break;

		case StatusProperty.STANDARD_VIT:
			WinStats.update('vit3', amount);
			break;

		case StatusProperty.STANDARD_INT:
			WinStats.update('int3', amount);
			break;

		case StatusProperty.STANDARD_DEX:
			WinStats.update('dex3', amount);
			break;

		case StatusProperty.STANDARD_LUK:
			WinStats.update('luk3', amount);
			break;

		case StatusProperty.ATTPOWER:
			WinStats.update('atak', amount);
			break;

		case StatusProperty.REFININGPOWER:
			WinStats.update('atak2', amount);
			break;

		case StatusProperty.MAX_MATTPOWER:
			WinStats.update('matak2', amount);
			break;

		case StatusProperty.MIN_MATTPOWER:
			WinStats.update('matak', amount);
			break;

		case StatusProperty.ITEMDEFPOWER:
			WinStats.update('def', amount);
			break;

		case StatusProperty.PLUSDEFPOWER:
			WinStats.update('def2', amount);
			break;

		case StatusProperty.MDEFPOWER:
			WinStats.update('mdef', amount);
			break;

		case StatusProperty.PLUSMDEFPOWER:
			WinStats.update('mdef2', amount);
			break;

		case StatusProperty.HITSUCCESSVALUE:
			WinStats.update('hit', amount);
			break;

		case StatusProperty.AVOIDSUCCESSVALUE:
			WinStats.update('flee', amount);
			break;

		case StatusProperty.PLUSAVOIDSUCCESSVALUE:
			WinStats.update('flee2', amount);
			break;

		case StatusProperty.CRITICALSUCCESSVALUE:
			WinStats.update('critical', amount);
			break;

		case StatusProperty.ASPD:
			WinStats.update('aspd', amount);
			break;

		case StatusProperty.JOBLEVEL:
			// Keep the session in sync like CLEVEL does: BasicInfo is rebuilt from Session.Entity.joblevel
			// on job change (sprite change) and map load, which otherwise shows the old job level.
			Session.Entity.joblevel = amount;
			BasicInfo.update('jlvl', amount);
			SkillList.onLevelUp();
			break;

		case StatusProperty.VAR_SP_POW:
			WinStats.update('pow', pkt.defaultStatus);
			WinStats.update('pow2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_STA:
			WinStats.update('sta', pkt.defaultStatus);
			WinStats.update('sta2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_WIS:
			WinStats.update('wis', pkt.defaultStatus);
			WinStats.update('wis2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_SPL:
			WinStats.update('spl', pkt.defaultStatus);
			WinStats.update('spl2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_CON:
			WinStats.update('con', pkt.defaultStatus);
			WinStats.update('con2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_CRT:
			WinStats.update('crt', pkt.defaultStatus);
			WinStats.update('crt2', pkt.plusStatus);
			break;

		case StatusProperty.VAR_SP_PATK:
			WinStats.update('patk', amount);
			break;

		case StatusProperty.VAR_SP_SMATK:
			WinStats.update('smatk', amount);
			break;

		case StatusProperty.VAR_SP_RES:
			WinStats.update('res', amount);
			break;

		case StatusProperty.VAR_SP_MRES:
			WinStats.update('mres', amount);
			break;

		case StatusProperty.VAR_SP_HPLUS:
			WinStats.update('hplus', amount);
			break;

		case StatusProperty.VAR_SP_CRATE:
			WinStats.update('crate', amount);
			break;

		case StatusProperty.VAR_SP_TRAITPOINT:
			WinStats.update('trait_point', amount);
			break;

		case StatusProperty.VAR_SP_AP:
			Session.Entity.life.ap = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.ap_max > -1) {
				BasicInfo.update('ap', Session.Entity.life.ap, Session.Entity.life.ap_max);
			}
			break;

		case StatusProperty.VAR_SP_MAXAP:
			Session.Entity.life.ap_max = amount;
			Session.Entity.life.update();

			if (Session.Entity.life.ap > -1) {
				BasicInfo.update('ap', Session.Entity.life.ap, Session.Entity.life.ap_max);
			}
			break;

		case StatusProperty.VAR_SP_UPOW:
			WinStats.update('pow3', amount);
			break;

		case StatusProperty.VAR_SP_USTA:
			WinStats.update('sta3', amount);
			break;

		case StatusProperty.VAR_SP_UWIS:
			WinStats.update('wis3', amount);
			break;

		case StatusProperty.VAR_SP_USPL:
			WinStats.update('spl3', amount);
			break;

		case StatusProperty.VAR_SP_UCON:
			WinStats.update('con3', amount);
			break;

		case StatusProperty.VAR_SP_UCRT:
			WinStats.update('crt3', amount);
			break;

		default:
			console.error('Main::onParameterChange() - Unsupported type', pkt);
	}

	trackEquipmentProperties(type, 'defaultStatus' in pkt ? pkt.defaultStatus : amount, true);
}

/**
 * Received announce from server
 *
 * @param {object} pkt - PACKET.ZC.BROADCAST
 */
function onGlobalAnnounce(pkt) {
	let color;
	let msg = pkt.msg;

	if (pkt.fontColor) {
		color =
			'rgb(' +
			[(pkt.fontColor & 0x00ff0000) >> 16, (pkt.fontColor & 0x0000ff00) >> 8, pkt.fontColor & 0x000000ff].join(
				','
			) +
			')';
	} else if (msg.match(/^blue/)) {
		color = '#00FFFF';
		msg = msg.substr(4);
	} else if (msg.match(/^ssss/)) {
		color = '#FFFF00';
		msg = msg.substr(4);
	} else {
		color = '#FFFF00';
	}

	msg = DB.translate(msg);

	ChatBox.addText(msg, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_CHAT, color);
	Announce.append();
	Announce.set(msg, color);
}

/**
 * Someone obtained a rare item: from a box, a monster or an NPC
 *
 * @param {object} pkt - PACKET.ZC.BROADCASTING_SPECIAL_ITEM_OBTAIN
 */
function onSpecialItemObtain(pkt) {
	const item = DB.getItemInfo(pkt.ITID).identifiedDisplayName;
	const name = DB.translate(pkt.Name, { preserveOnMissing: true });
	let text;

	if (pkt.type === 2) {
		text = DB.getMessage(1868).replace('%s', name).replace('%s', item);
	} else {
		const source =
			pkt.type === 0
				? DB.getItemInfo(pkt.boxITID).identifiedDisplayName
				: DB.translateTokenOrText(pkt.monsterName);
		text = DB.getMessage(1628).replace('%s', name).replace('%s', source).replace('%s', item);
	}

	ChatBox.addText(text, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_CHAT, '#FFFF00');
	Announce.append();
	Announce.set(text, '#FFB062');
}

/**
 * Receive player count in server
 * @param {object} pkt - PACKET.ZC.USER_COUNT
 */
function onPlayerCountAnswer(pkt) {
	ChatBox.addText(DB.getMessage(178).replace('%d', pkt.count), ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG);
}

/**
 * Despite the name, it give information about item equipped
 *
 * @param {object} pkt - PACKET_ZC_ACTION_FAILURE
 */
function onActionFailure(pkt) {
	switch (pkt.errorCode) {
		case 0: // Please equip the proper amnution first
			ChatBox.addText(DB.getMessage(242), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;

		case 1: // You can't Attack or use Skills because your Weight Limit has been exceeded.
			ChatBox.addText(DB.getMessage(243), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;

		case 2: // You can't use Skills because Weight Limit has been exceeded.
			ChatBox.addText(DB.getMessage(244), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;

		case 3: // Ammunition has been equipped.
			// TODO: check the class - assassin: 1040 | gunslinger: 1175 | default: 245
			ChatBox.addText(DB.getMessage(245), ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);
			break;
	}
}

/**
 * Server message using msgstringtable
 *
 * @param {object} pkt - PACKET_ZC_MSG & PACKET_ZC_MSG_COLOR
 */
function onMessage(pkt) {
	if (pkt.color) {
		ChatBox.addText(DB.getMessage(pkt.msg), ChatBox.TYPE.PUBLIC, ChatBox.FILTER.PUBLIC_LOG, uint32ToRGB(pkt.color));
	} else {
		ChatBox.addText(DB.getMessage(pkt.msg), ChatBox.TYPE.PUBLIC, ChatBox.FILTER.PUBLIC_LOG);
	}
}

/**
 * Server message using msgstringtable, formatted with a value
 *
 * @param {object} pkt - PACKET.ZC.MSG_VALUE
 */
function onMessageValue(pkt) {
	let value = pkt.value;

	// msgstringtable 3278 takes an item name, and the value is the item id
	if (pkt.msg === 3278) {
		value = DB.getItemInfo(pkt.value).identifiedDisplayName;
	}

	const text = DB.getMessage(pkt.msg).replace(/%[dsiu]/, value);

	ChatBox.addText(text, ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG, '#FFFF00');
}

/**
 * Recovery of a status
 *
 * @param {object} pkt - PACKET.ZC.RECOVERY
 */
function onRecovery(pkt) {
	switch (pkt.varID) {
		case StatusProperty.HP: {
			Damage.add(
				pkt.amount,
				Session.Entity,
				Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick,
				null,
				Damage.TYPE.HEAL
			);

			const EF_Init_Par = {
				effectId: EffectConst.EF_HPTIME,
				ownerAID: Session.Entity.GID
			};

			EffectManager.spam(EF_Init_Par);

			Session.Entity.life.hp += pkt.amount;
			Session.Entity.life.update();

			if (Session.Entity.life.hp_max > -1) {
				BasicInfo.update('hp', Session.Entity.life.hp, Session.Entity.life.hp_max);
			}
			break;
		}

		case StatusProperty.SP: {
			Damage.add(
				pkt.amount,
				Session.Entity,
				Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick,
				null,
				Damage.TYPE.HEAL | Damage.TYPE.SP
			);
			const EF_Init_Par = {
				effectId: EffectConst.EF_SPTIME,
				ownerAID: Session.Entity.GID
			};

			EffectManager.spam(EF_Init_Par);

			Session.Entity.life.sp += pkt.amount;
			Session.Entity.life.update();

			if (Session.Entity.life.sp_max > -1) {
				BasicInfo.update('sp', Session.Entity.life.sp, Session.Entity.life.sp_max);
			}
			break;
		}
	}
}

function onRank(pkt) {
	// ACK_RANKING2 (0x0af6) sends char IDs instead of names.
	// Request names from the server and wait for all responses before displaying.
	if (pkt instanceof PACKET.ZC.ACK_RANKING2) {
		const namePromises = [];
		for (let j = 0; j < 10; ++j) {
			const cid = pkt?.CharID?.[j];
			if (cid && cid > 0 && (!DB.CNameTable[cid] || DB.CNameTable[cid] === 'Unknown')) {
				namePromises.push(DB.getNameByGID(cid));
			}
		}
		if (namePromises.length > 0) {
			// Wait for all names to resolve, with a timeout fallback
			const timeout = new Promise(resolve => setTimeout(resolve, 5000));
			Promise.race([Promise.all(namePromises), timeout]).then(() => {
				onRankDisplay(pkt);
			});
			return;
		}
	}
	onRankDisplay(pkt);
}

function onRankDisplay(pkt) {
	let message = '';

	//Header
	message += '=========== ';
	// New unified ranking packets (ACK_RANKING / ACK_RANKING2) use rankType field
	if (typeof pkt.rankType !== 'undefined') {
		if (pkt.rankType === RankingTypes.BLACKSMITH) {
			message += DB.getMessage(2386);
		} // "BlackSmith"
		else if (pkt.rankType === RankingTypes.ALCHEMIST) {
			message += DB.getMessage(2387);
		} // "Alchemist"
		else if (pkt.rankType === RankingTypes.TAEKWON) {
			message += DB.getMessage(2388);
		} // "Taekwon"
		else if (pkt.rankType === RankingTypes.KILLER) {
			message += DB.getMessage(2389);
		} // "PK"
		else {
			message += 'Unknown';
		}
	} else {
		// Old per-type ranking packets
		if (pkt instanceof PACKET.ZC.BLACKSMITH_RANK) {
			message += DB.getMessage(2386);
		} // "BlackSmith"
		else if (pkt instanceof PACKET.ZC.ALCHEMIST_RANK) {
			message += DB.getMessage(2387);
		} // "Alchemist"
		else if (pkt instanceof PACKET.ZC.TAEKWON_RANK) {
			message += DB.getMessage(2388);
		} // "Taekwon"
		//else if(pkt instanceof PACKET.ZC.KILLER_RANK) { message += DB.getMessage(2389); } //PK currently unsupported
		else {
			message += 'Unknown';
		}
	}
	message += ' ';
	message += DB.getMessage(2383); // "Rank"
	message += ' ===========';
	ChatBox.addText(message, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_LOG);

	//List
	for (let i = 0; i < 10; ++i) {
		let name;
		// ACK_RANKING2 (0x0af6) has CharID instead of Name - resolve from cache
		if (pkt instanceof PACKET.ZC.ACK_RANKING2) {
			const cid = pkt?.CharID?.[i];
			if (cid && cid > 0) {
				const cached = DB.CNameTable[cid];
				name = cached && cached !== 'Unknown' ? cached : 'None';
			} else {
				name = 'None';
			}
		} else {
			name = pkt?.Name?.[i] ? DB.translate(pkt.Name[i], { preserveOnMissing: true }) : 'None';
		}
		const point = pkt?.Point?.[i] ?? 0;

		message = '[%rank%] %name% : %point% ' + DB.getMessage(2385); // [x] name : y Points
		message = message.replace('%rank%', i + 1);
		message = message.replace('%name%', name);
		message = message.replace('%point%', point);
		ChatBox.addText(message, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_LOG);
	}
}

function onUpdateMapInfo(pkt) {
	Altitude.setCellType(pkt.xPos, pkt.yPos, pkt.type);
}

/**
 * Received server rates information packet
 * @param {object} pkt - PACKET.ZC.PERSONAL_INFORMATION|PACKET.ZC.PERSONAL_INFORMATION2
 * Notes:
 * DB.getMessage(3032) - used for newer clients (tested on PACKETVER > 20220406)
 */
function onRatesInfo(pkt) {
	const serverName = Session.ServerName || 'Unknown Server';
	let message = '';

	// Header
	ChatBox.addText(
		'=====================================================================',
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		'#ffb563'
	);
	message += DB.getMessage(1933) + formatRate(DB.getMessage(3032), pkt.total_exp, pkt.info, 'exp', serverName) + '\n';
	message +=
		DB.getMessage(1934) + formatRate(DB.getMessage(3032), pkt.total_drop, pkt.info, 'drop', serverName) + '\n';
	message +=
		DB.getMessage(1935) + formatRate(DB.getMessage(3032), pkt.total_death, pkt.info, 'death', serverName) + '\n';
	ChatBox.addText(message, ChatBox.TYPE.SELF, ChatBox.FILTER.PUBLIC_LOG, '#ffb563');
	ChatBox.addText(
		'=====================================================================',
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		'#ffb563'
	);
	Session.ratesInfo = message;
}

/**
 * Formats the rate values into a given string format.
 *
 * @param {string} format - The format string containing placeholders for rate values.
 * @param {number} total - The total value used to calculate the total rate.
 * @param {object} info - An object containing rate information for various sources.
 * @param {string} key - The key used to access rate information from the info object.
 * @param {string} serverName - The name of the server used in the formatted string.
 * @returns {string} - The formatted string with rate values and server name.
 */
function formatRate(format, total, info, key, serverName) {
	const totalRate = (total / 1000).toFixed(1);
	const pcCafeRate = (info[0]?.[key] / 1000).toFixed(1) || '0.0';
	const tplusRate = (info[3]?.[key] / 1000).toFixed(1) || '0.0'; // TPLUS fallback
	const serverRate = (info[2]?.[key] / 1000).toFixed(1) || '0.0'; // Server fallback

	// Replace placeholders in the format string
	return format
		.replace('%.1f%%', `${totalRate}%`)
		.replace('%.1f%%', `${pcCafeRate}%`)
		.replace('%.1f%%', `${tplusRate}%`)
		.replace('%s', serverName)
		.replace('%.1f%%', `${serverRate}%`);
}

/**
 * GM /check command response - shows detailed stats for a target character
 * Format matches original client CGameMode::Zc_Ack_Status_GM
 *
 * @param {object} pkt - PACKET.ZC.ACK_STATUS_GM
 */
function onGMCheckStatus(pkt) {
	const yellow = '#ffff00';
	const green = '#00ff17';
	const sp = function (n) {
		return '\u00A0'.repeat(n);
	};
	const pad = function (n, w) {
		return String(n).padStart(w || 3, '\u00A0');
	};

	const targetName = Session.gmCheckTarget || 'Unknown';
	ChatBox.addText('[ ' + targetName + ' ]', ChatBox.TYPE.INFO, ChatBox.FILTER.PUBLIC_LOG, green);
	ChatBox.addText(
		sp(13) +
			'STR=' +
			pad(pkt.str) +
			sp(6) +
			'AGI=' +
			pad(pkt.agi) +
			sp(6) +
			'VIT=' +
			pad(pkt.vit) +
			sp(6) +
			'INT=' +
			pad(pkt.Int) +
			sp(6) +
			'DEX=' +
			pad(pkt.dex) +
			sp(6) +
			'LUK=' +
			pkt.luk,
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		yellow
	);
	ChatBox.addText(
		'standard STR=' +
			pad(pkt.standardStr) +
			sp(6) +
			'AGI=' +
			pad(pkt.standardAgi) +
			sp(6) +
			'VIT=' +
			pad(pkt.standardVit) +
			sp(6) +
			'INT=' +
			pad(pkt.standardInt) +
			sp(6) +
			'DEX=' +
			pad(pkt.standardDex) +
			sp(6) +
			'LUK=' +
			pad(pkt.standardLuk, 2),
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		green
	);
	ChatBox.addText(
		sp(4) +
			'attPower=' +
			pad(pkt.attPower) +
			sp(4) +
			'refiningPow=' +
			pad(pkt.refiningPower) +
			sp(4) +
			'MAXmatPow=' +
			pad(pkt.max_mattPower) +
			sp(4) +
			'MINmatPower=' +
			pad(pkt.min_mattPower) +
			sp(7) +
			'ASPD=' +
			pad(pkt.ASPD),
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		yellow
	);
	ChatBox.addText(
		'itemdefPow=' +
			pad(pkt.itemdefPower) +
			sp(5) +
			'plusdefPow=' +
			pad(pkt.plusdefPower) +
			sp(4) +
			'mdefPower=' +
			pad(pkt.mdefPower) +
			sp(4) +
			'plusmdefPow=' +
			pad(pkt.plusmdefPower) +
			sp(4) +
			'plusASPD=' +
			pad(pkt.plusASPD),
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		green
	);
	ChatBox.addText(
		'hitSuccessVal=' +
			pad(pkt.hitSuccessValue) +
			sp(4) +
			'avoidSuccessVal=' +
			pad(pkt.avoidSuccessValue) +
			sp(4) +
			'plusAvoidSuccessValue=' +
			pad(pkt.plusAvoidSuccessValue),
		ChatBox.TYPE.INFO,
		ChatBox.FILTER.PUBLIC_LOG,
		yellow
	);

	Session.gmCheckTarget = null;
}

/**
 * Initialize
 */
export default function MainEngine() {
	Network.hookPacket(PACKET.ZC.NOTIFY_PLAYERMOVE, onPlayerMove);
	Network.hookPacket(PACKET.ZC.PAR_CHANGE, onParameterChange);
	Network.hookPacket(PACKET.ZC.LONGPAR_CHANGE, onParameterChange);
	Network.hookPacket(PACKET.ZC.LONGLONGPAR_CHANGE, onParameterChange);
	Network.hookPacket(PACKET.ZC.STATUS_CHANGE, onParameterChange);
	Network.hookPacket(PACKET.ZC.NOTIFY_CARTITEM_COUNTINFO, onParameterChange);
	Network.hookPacket(PACKET.ZC.COUPLESTATUS, onParameterChange);
	Network.hookPacket(PACKET.ZC.STATUS, onStatusParameterChange);
	Network.hookPacket(PACKET.ZC.STATUS_CHANGE_ACK, onStatusParameterUpdateAnswer);
	Network.hookPacket(PACKET.ZC.ATTACK_RANGE, onAttackRangeUpdate);
	Network.hookPacket(PACKET.ZC.BROADCAST, onGlobalAnnounce);
	Network.hookPacket(PACKET.ZC.BROADCASTING_SPECIAL_ITEM_OBTAIN, onSpecialItemObtain);
	Network.hookPacket(PACKET.ZC.BROADCASTING_SPECIAL_ITEM_OBTAIN2, onSpecialItemObtain);
	Network.hookPacket(PACKET.ZC.BROADCAST2, onGlobalAnnounce);
	Network.hookPacket(PACKET.ZC.USER_COUNT, onPlayerCountAnswer);
	Network.hookPacket(PACKET.ZC.NOTIFY_PLAYERCHAT, onPlayerMessage);
	Network.hookPacket(PACKET.ZC.ATTACK_FAILURE_FOR_DISTANCE, onPlayerTooFarToAttack);
	Network.hookPacket(PACKET.ZC.ACTION_FAILURE, onActionFailure);
	Network.hookPacket(PACKET.ZC.MSG, onMessage);
	Network.hookPacket(PACKET.ZC.MSG_COLOR, onMessage);
	Network.hookPacket(PACKET.ZC.MSG_VALUE, onMessageValue);
	if (PACKETVER.value < 20141022) {
		Network.hookPacket(PACKET.ZC.RECOVERY, onRecovery);
	} else {
		Network.hookPacket(PACKET.ZC.RECOVERY2, onRecovery);
	}
	Network.hookPacket(PACKET.ZC.BLACKSMITH_RANK, onRank);
	Network.hookPacket(PACKET.ZC.ALCHEMIST_RANK, onRank);
	Network.hookPacket(PACKET.ZC.TAEKWON_RANK, onRank);
	//Network.hookPacket( PACKET.ZC.KILLER_RANK,                 onRank ); //PK currently unsupported
	Network.hookPacket(PACKET.ZC.ACK_RANKING, onRank); // unified ranking (20130605-20190730)
	Network.hookPacket(PACKET.ZC.ACK_RANKING2, onRank); // unified ranking (20190731+)
	Network.hookPacket(PACKET.ZC.UPDATE_MAPINFO, onUpdateMapInfo);
	Network.hookPacket(PACKET.ZC.PERSONAL_INFORMATION, onRatesInfo);
	Network.hookPacket(PACKET.ZC.PERSONAL_INFORMATION2, onRatesInfo);
	Network.hookPacket(PACKET.ZC.ACK_STATUS_GM, onGMCheckStatus);
}
