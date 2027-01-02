/**
 * Engine/MapEngine/Pet.js
 *
 * Manage Pets
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

/**
 * Load dependencies
 */
import DB from 'DB/DBManager.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import UIManager from 'UI/UIManager.js';
import SlotMachine from 'UI/Components/SlotMachine/SlotMachine.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import ItemSelection from 'UI/Components/ItemSelection/ItemSelection.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import PetInformations from 'UI/Components/PetInformations/PetInformations.js';
import Emotions from 'DB/Emotions.js';
import PetMessageConst from 'DB/Pets/PetMessageConst.js';
import PetEvolution from 'UI/Components/PetEvolution/PetEvolution.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import EquipmentPropertiesManager from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';

/** The egg picked in the egg list, hatched when the server says so */
let _selectedEgg = 0;

/**
 * Last name request sent for a talking pet, by GID
 */
const _nameRequestTick = {};
const NAME_REQUEST_DELAY = 2500;

/**
 * Server ask to select a monster
 *
 * @param {object} pkt - PACKET.ZC.START_CAPTURE
 */
function onStartCapture(pkt) {
	const fakeSkill = { SKID: -10, level: 0 };

	SkillTargetSelection.append();
	SkillTargetSelection.set(fakeSkill, SkillTargetSelection.TYPE.PET, 'Capture Monster');
	SkillTargetSelection.onPetSelected = function onPetSelected(gid) {
		SlotMachine.append();
		SlotMachine.onTry = function onTry() {
			const _pkt = new PACKET.CZ.TRYCAPTURE_MONSTER();
			_pkt.targetAID = gid;
			Network.sendPacket(_pkt);
		};
	};
}

/**
 * Received capture result from server
 *
 * @param {object} pkt - PACKET.ZC.TRYCAPTURE_MONSTER
 */
function onCaptureResult(pkt) {
	SlotMachine.setResult(pkt.result);
}

/**
 * Get pet list from server
 *
 * @param {object} pkt - PACKET.ZC.PETEGG_LIST
 */
function onPetList(pkt) {
	if (!pkt.eggList.length) {
		return;
	}

	ItemSelection.append();
	ItemSelection.setList(pkt.eggList);
	ItemSelection.setTitle(DB.getMessage(599));
	ItemSelection.onIndexSelected = function (index) {
		if (index > -1) {
			const egg = Inventory.getItemByIndex(index);
			_selectedEgg = egg ? egg.ITID : 0;
			const _pkt = new PACKET.CZ.SELECT_PETEGG();
			_pkt.index = index;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Get own pet information from server
 *
 * @param {object} pkt - PACKET.ZC.PROPERTY_PET
 */
function onPetInformation(pkt) {
	const petName = DB.translate(pkt.szName, { preserveOnMissing: true });
	pkt.szName = petName;
	PetInformations.append();
	PetInformations.setInformations(pkt);

	if (Session.petId) {
		Session.pet.name = petName;

		const entity = EntityManager.get(Session.petId);
		if (entity) {
			const oldHungry = Session.pet.hungry || pkt.nFullness;
			Session.pet.job = pkt.job;
			Session.pet.clevel = pkt.nLevel;
			Session.pet.friendly = pkt.nRelationship;
			EquipmentPropertiesManager.onPetIntimacy(pkt.nRelationship);
			Session.pet.oldHungry = oldHungry;
			Session.pet.hungry = pkt.nFullness;

			entity.display.name = petName;
			entity.life.intimacy = pkt.nRelationship;
			entity.life.hp = pkt.nFullness;
			entity.life.hp_max = 100;
			entity.life.update();
		}
	}
}

/**
 * Send pet talk and emotion packets for an action
 *
 * @param {number} action - PetMessageConst action
 * @param {number} [hungerValue] - Override hunger value (defaults to Session.pet.hungry)
 */
export function sendPetAct(action, hungerValue = Session.pet.hungry) {
	const friendly = DB.getPetFriendlyState(Session.pet.friendly);
	const hunger = DB.getPetHungryState(hungerValue);
	const talk = DB.getPetTalkNumber(Session.pet.job, action, hunger, Session.Sex);
	const emotion = DB.getPetEmotion(hunger, friendly, action);

	if (emotion !== false) {
		const emotionPkt = new PACKET.CZ.PET_ACT();
		emotionPkt.data = emotion * 10 + 2;
		Network.sendPacket(emotionPkt);
	}
	if (talk) {
		const talkPkt = new PACKET.CZ.PET_ACT();
		talkPkt.data = talk;
		Network.sendPacket(talkPkt);
	}
}

/**
 * Result from feeding your pet
 *
 * @param {object} pkt - PACKET.ZC.FEED_PET
 */
function onFeedResult(pkt) {
	// Fail to feed
	if (!pkt.cRet) {
		ChatBox.addText(
			DB.getMessage(591).replace('%s', DB.getItemInfo(pkt.ITID).identifiedDisplayName),
			ChatBox.TYPE.ERROR,
			ChatBox.FILTER.PUBLIC_LOG
		);
		return;
	}

	sendPetAct(PetMessageConst.PM_FEEDING, Session.pet.oldHungry);
}

/**
 * Pet talk (don't know where to put this) (MrUnzO)
 *
 */
function petTalk(GID, msg) {
	const entity = EntityManager.get(GID);
	const name = getPetName(entity);

	if (!name) {
		return;
	}

	ChatBox.addText(`${name} : ${msg}`, ChatBox.TYPE.PUBLIC, ChatBox.FILTER.PUBLIC_CHAT);
	entity.dialog.set(msg);
}

/**
 * Name to print in front of a pet's talk, empty while it is still unknown
 *
 * @see docs/reference/pet/talk-name.md
 * @param {object} entity
 * @return {string}
 */
function getPetName(entity) {
	if (entity.display.name) {
		return entity.display.name;
	}

	if (entity.GID === Session.petId && Session.pet.name) {
		return Session.pet.name;
	}

	const now = Date.now();
	if (
		entity.display.load === entity.display.TYPE.NONE ||
		now - (_nameRequestTick[entity.GID] || 0) >= NAME_REQUEST_DELAY
	) {
		_nameRequestTick[entity.GID] = now;
		entity.display.load = entity.display.TYPE.LOADING;

		let pkt;
		if (PACKETVER.value >= 20180307) {
			pkt = new PACKET.CZ.REQNAME2();
		} else {
			pkt = new PACKET.CZ.REQNAME();
		}
		pkt.AID = entity.GID;
		Network.sendPacket(pkt);
	}

	return '';
}

/**
 * Update pet information
 *
 * @param {object} pkt - PACKET.ZC.CHANGESTATE_PET
 */
function onPetInformationUpdate(pkt) {
	const entity = EntityManager.get(pkt.GID);
	let path;

	// CHANGESTATEPET_UPDATE_EGG: the hatched pet's bonuses (PET_EGG_UPDATE_CLEAR 0, HATCH 1)
	if (pkt.type === 6) {
		EquipmentPropertiesManager.setPetEgg(pkt.data === 1 ? _selectedEgg : 0);
		return;
	}

	if (!entity) {
		return;
	}

	switch (pkt.type) {
		case 0: // know what our pet is //PET_PRE_INIT
			Session.petId = pkt.GID; // should we delete it later ?
			Session.pet.GID = pkt.GID;
			Session.pet.job = entity._job;
			break;

		case 1: //
			PetInformations.setIntimacy(pkt.data);
			Session.pet.friendly = pkt.data;
			EquipmentPropertiesManager.onPetIntimacy(pkt.data);
			break;

		case 2: {
			PetInformations.setHunger(pkt.data);
			entity.life.hp = pkt.data;
			entity.life.hp_max = 100;
			entity.life.update();

			const oldHungry = Session.pet.hungry;
			Session.pet.oldHungry = oldHungry;
			Session.pet.hungry = pkt.data;

			break;
		}
		case 3: /// 3 = accessory ID
			if (pkt.data) {
				path = DB.getPetEquipPath(pkt.data);
			}

			if (!path && entity.files.body.spr) {
				path = entity.files.body.spr.replace(/\.spr$/i, '.act');
			}

			if (path) {
				Client.loadFile(path, function () {
					entity.files.body.act = path;
				});
			}
			break;

		case 4: {
			/// 4 = performance (data = 1~3: normal, 4: special)
			const action = [entity.ACTION.PERF1, entity.ACTION.PERF2, entity.ACTION.PERF3, entity.ACTION.SPECIAL];
			entity.setAction({
				action: action[(pkt.data - 1 + action.length) % action.length],
				frame: 0,
				repeat: false,
				play: true,
				next: {
					action: entity.ACTION.IDLE,
					frame: 0,
					repeat: true,
					play: true,
					next: false
				}
			});
			break;
		}
		case 5: /// 5 = accessory
	}
}

/**
 * Perform a pet action
 *
 * @see docs/reference/pet/talk-wire-format.md
 * @param {object} pkt - PACKET.ZC.PET_ACT
 */
function onPetAction(pkt) {
	const entity = EntityManager.get(pkt.GID);
	if (!entity) {
		return;
	}
	const kind = pkt.data % 10;
	const value = Math.floor(pkt.data / 10);
	if (kind === 2) {
		const emotionId = value;
		if (Emotions.indexes[emotionId] !== undefined) {
			entity.attachments.add({
				frame: Emotions.indexes[emotionId],
				file: 'emotion',
				play: true,
				// MET_EMOTION: 20 client units over the owner
				worldOffset: [0, 0, 4],
				repeat: false,
				depth: 5.0
			});
		}
	} else {
		const text = DB.getPetTalk(pkt.data);
		if (text) {
			petTalk(pkt.GID, text);
		}
	}
}

/**
 * Client request to feed QPet.
 */
PetInformations.reqPetFeed = function reqPetFeed() {
	// Are you sure you want to feed your pet ?
	UIManager.showPromptBox(DB.getMessage(601), 'ok', 'cancel', () => {
		const pkt = new PACKET.CZ.COMMAND_PET();
		pkt.cSub = 1;
		Network.sendPacket(pkt);
	});
};

/**
 * Client request to do a performance
 */
PetInformations.reqPetAction = function reqPetAction() {
	const pkt = new PACKET.CZ.COMMAND_PET();
	pkt.cSub = 2;
	Network.sendPacket(pkt);
};

/**
 * Qpet -> Egg
 */
PetInformations.reqBackToEgg = function reqBackToEgg() {
	const pkt = new PACKET.CZ.COMMAND_PET();
	pkt.cSub = 3;
	Network.sendPacket(pkt);

	PetInformations.remove();
};

/**
 * UnEquip pet accessory
 */
PetInformations.reqUnEquipPet = function reqUnEquipPet() {
	const pkt = new PACKET.CZ.COMMAND_PET();
	pkt.cSub = 4;
	Network.sendPacket(pkt);
};

/** @var {GUIComponent|null} the rename question, while it is open */
let _renamePrompt = null;

/**
 * Rename QPet
 *
 * @param {string} new pet name
 */
PetInformations.reqNameEdit = function reqNameEdit(name) {
	// Enter in the name box while the question is open must not ask again.
	if (_renamePrompt?._host?.isConnected) {
		return;
	}
	// A pet is renamed once, so the official client asks first (UIPetInfoWnd, msgstringtable 2931).
	const text = DB.getMessage(2931, 'Pet name will be changed to ^0000ff%s^000000, do you want to continue?').replace(
		'%s',
		() => name
	);
	_renamePrompt = UIManager.showPromptBox(text, 'ok', 'cancel', () => {
		const pkt = new PACKET.CZ.RENAME_PET();
		pkt.szName = name;
		Network.sendPacket(pkt);
	});
};

/// PACKET.CZ.PETEGG_INFO | Not implemented client side ?
/// PACKET.CZ.COMMAND_PET | 0 = pet information ??? Already sent by server ?
/// PACKET.CZ.PET_ACT     | not needed.

/**
 * Request a pet evolution
 * @param {number} baseJobID - The Job ID of the base pet
 * @throws {Error} If the pet's friendly level is less than 1000
 */
PetInformations.reqEvolution = function reqEvolution(baseJobID) {
	if (Session.pet.friendly < 1000) {
		ChatBox.addText(DB.getMessage(2576), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	} else {
		// Call Evolution UI
		PetEvolution.prepare();
		PetEvolution.SetInfo(baseJobID);
		PetEvolution.append();
		PetEvolution.ui.show();
		if (PetInformations.ui) {
			PetInformations.ui.hide();
		}
	}
};

/**
 * Initialize
 */
export default function NPCEngine() {
	Network.hookPacket(PACKET.ZC.START_CAPTURE, onStartCapture);
	Network.hookPacket(PACKET.ZC.TRYCAPTURE_MONSTER, onCaptureResult);
	Network.hookPacket(PACKET.ZC.PETEGG_LIST, onPetList);
	Network.hookPacket(PACKET.ZC.PROPERTY_PET, onPetInformation);
	Network.hookPacket(PACKET.ZC.FEED_PET, onFeedResult);
	Network.hookPacket(PACKET.ZC.CHANGESTATE_PET, onPetInformationUpdate);
	Network.hookPacket(PACKET.ZC.PET_ACT, onPetAction);
}
