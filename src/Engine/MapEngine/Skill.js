/**
 * Engine/MapEngine/Skill.js
 *
 * Manage skills
 *
 * @author Vincent Thibault
 */

/**
 * Load dependencies
 */
import DB from 'DB/DBManager.js';
import UIManager from 'UI/UIManager.js';
import SkillId from 'DB/Skills/SkillConst.js';
import JobId from 'DB/Jobs/JobConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import PathFinding from 'Utils/PathFinding.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import EntityManager from 'Renderer/EntityManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import { bindRagEffects } from 'Renderer/Effects/RagEffect/RagEffectEngine.js';
import RagEffectRenderer from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';
import EffectRegistry from 'DB/Effects/EffectRegistry.js';
import { g_effectMgr, g_modeMgr, timeGetTime } from 'Renderer/Effects/RagEffect/CppRuntime.js';
import { CellCenterX, CellCenterZ } from 'Renderer/Effects/RagEffect/CppRuntime.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';
import { getSkillScale, skillScaleCells } from 'DB/Skills/SkillScale.js';
import StatusState from 'DB/Status/StatusState.js';
import * as SkillActions from 'Renderer/Effects/RagEffect/SkillActions.js';
import { preloadSkills } from 'Renderer/Effects/EffectPreload.js';
import * as SkillDamage from 'Renderer/Effects/RagEffect/SkillDamage.js';
import Altitude from 'Renderer/Map/Altitude.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import QuickSlot from 'UI/Components/QuickSlot/QuickSlot.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import GraffitiInput from 'UI/Components/GraffitiInput/GraffitiInput.js';
import Guild from 'UI/Components/Guild/Guild.js';
import SkillListMH from 'UI/Components/SkillListMH/SkillListMH.js';
import MovementController from 'Engine/MapEngine/MovementController.js';
import ItemSelection from 'UI/Components/ItemSelection/ItemSelection.js';
import MakeArrowSelection from 'UI/Components/MakeArrowSelection/MakeArrowSelection.js';
import RefineWeaponSelection from 'UI/Components/RefineWeaponSelection/RefineWeaponSelection.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import NpcMenu from 'UI/Components/NpcMenu/NpcMenu.js';
import Sense from 'UI/Components/Sense/Sense.js';
import Announce from 'UI/Components/Announce/Announce.js';
import Renderer from 'Renderer/Renderer.js';
import Damage from 'Renderer/Effects/Damage.js';
import SkillWindow from 'UI/Components/SkillList/SkillList.js';
import CartDecoration from 'UI/Components/CartDecoration/CartDecoration.js';

import SnowWeatherEffect from 'Renderer/Effects/SnowWeather.js';
import RainWeatherEffect from 'Renderer/Effects/RainWeather.js';
import PokJukWeatherEffect from 'Renderer/Effects/PokJukWeatherEffect.js';
import SakuraWeatherEffect from 'Renderer/Effects/SakuraWeatherEffect.js';
import CloudWeatherEffect from 'Renderer/Effects/CloudWeatherEffect.js';
import EquipmentPropertiesManager from 'DB/EquipmentProperties/EquipmentPropertiesManager.js';
import { onEmotionShown } from './CashEmotion.js';

/**
 * Spam an effect
 *
 * 0 = base level up
 * 1 = job level up
 * 2 = refine failure
 * 3 = refine success
 * 4 = game over
 * 5 = pharmacy success
 * 6 = pharmacy failure
 * 7 = base level up (super novice)
 * 8 = job level up (super novice)
 * 9 = base level up (taekwon)
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_EFFECT
 */
function onSpecialEffect(pkt) {
	const EnumEffect = [
		EffectConst.EF_ANGEL,
		EffectConst.EF_JOBLVUP,
		EffectConst.EF_REFINEFAIL,
		EffectConst.EF_REFINEOK,
		EffectConst.NONE, // game over
		EffectConst.EF_PHARMACY_OK,
		EffectConst.EF_PHARMACY_FAIL,
		EffectConst.EF_ANGEL2,
		EffectConst.EF_JOBLVUP2,
		EffectConst.EF_ANGEL3
	];

	if (EnumEffect[pkt.effectID] > -1) {
		const EF_Init_Par = {
			effectId: EnumEffect[pkt.effectID],
			ownerAID: pkt.AID
		};

		EffectManager.spam(EF_Init_Par);
	}
}

/**
 * Spam an effect
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_EFFECT2
 */
/**
 * ZC_NOTIFY_EFFECT3: the numbers some effect ids draw on the
 * actor, as MET_NUMBER_HEAL in their colour (0xAARRGGBB)
 */
const NUMBER_COLORS = {
	[EffectConst.EF_HPTIME]: 0xff00ff00,
	[EffectConst.EF_SPTIME]: 0xff0000ff,
	[EffectConst.EF_GREEN_NUMBER]: 0xff00ff00,
	[EffectConst.EF_BLUE_NUMBER]: 0xff0000ff,
	[EffectConst.EF_RED_NUMBER]: 0xffff0000,
	[EffectConst.EF_PURPLE_NUMBER]: 0xffff00ff,
	[EffectConst.EF_BLACK_NUMBER]: 0xff000000,
	[EffectConst.EF_WHITE_NUMBER]: 0xffffffff,
	[EffectConst.EF_YELLOW_NUMBER]: 0xffffff00,
	[EffectConst.EF_PINK_NUMBER]: 0xffff55b1
};

function getSceneTick() {
	return Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick || Date.now();
}

function onEffect(pkt) {
	const sceneTick = getSceneTick();
	// (Damage draws 0 as a miss: the client would draw a 0)
	if (pkt.numdata > 0 && pkt.effectID in NUMBER_COLORS) {
		const actor = EntityManager.get(pkt.AID);
		if (actor) {
			Damage.add(pkt.numdata, actor, sceneTick, null, Damage.TYPE.HEAL, NUMBER_COLORS[pkt.effectID]);
		}
	}

	// Weather toggles: some servers use NOTIFY_EFFECT3 with numdata=0 to stop. rAthena don't send it as default.
	if (typeof pkt.numdata !== 'undefined') {
		if (pkt.effectID === EffectConst.EF_SNOW) {
			if (pkt.numdata <= 0) {
				SnowWeatherEffect.stop(pkt.AID, sceneTick);
				EffectManager.remove(null, pkt.AID, pkt.effectID);
				return;
			}
		} else if (pkt.effectID === EffectConst.EF_RAIN) {
			if (pkt.numdata <= 0) {
				RainWeatherEffect.stop(pkt.AID, sceneTick);
				EffectManager.remove(null, pkt.AID, pkt.effectID);
				return;
			}
		} else if (pkt.effectID === EffectConst.EF_POKJUK) {
			if (pkt.numdata <= 0) {
				PokJukWeatherEffect.stop(pkt.AID, sceneTick);
				EffectManager.remove(null, pkt.AID, pkt.effectID);
				return;
			}
		} else if (pkt.effectID === EffectConst.EF_MAPLE || pkt.effectID === EffectConst.EF_SAKURA) {
			if (pkt.numdata <= 0) {
				SakuraWeatherEffect.stop(pkt.AID, sceneTick);
				EffectManager.remove(null, pkt.AID, pkt.effectID);
				return;
			}
		} else if (CloudWeatherEffect.supportsEffect(pkt.effectID)) {
			if (pkt.numdata <= 0) {
				CloudWeatherEffect.stop(pkt.AID, sceneTick, pkt.effectID);
				EffectManager.remove(null, pkt.AID, pkt.effectID);
				return;
			}
		}
	}

	const EF_Init_Par = {
		effectId: pkt.effectID,
		ownerAID: pkt.AID
	};

	EffectManager.spam(EF_Init_Par);
}

/**
 * Display an effect to the scene
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_GROUNDSKILL
 */
function onSkillToGround(pkt) {
	const position = new Array(3);
	position[0] = pkt.xPos;
	position[1] = pkt.yPos;
	position[2] = Altitude.getCellHeight(pkt.xPos, pkt.yPos);

	if (SkillDamage.handlesSkill(pkt.SKID)) {
		// the client's own code: the caster's PlayGroundSkillEffect and the packet's effect switch, its
		// default the skill's OnGroundSkillEffect (SkillDamage.groundSkill), in place of the SkillEffect rows
		const caster = EntityManager.get(pkt.AID);
		bindRagEffects(EffectManager);
		SkillDamage.groundSkill(pkt, caster || null, !!caster && caster.objecttype === caster.constructor.TYPE_MOB);
	} else {
		EffectManager.spamSkill(pkt.SKID, pkt.AID, position, null, pkt.AID, pkt.level);
	}

	// ZC_NOTIFY_GROUNDSKILL's default case: the ground skill effect (the caster its actor)
	if (!SkillDamage.handlesSkill(pkt.SKID) && SkillActions.HANDLED.ground.includes(pkt.SKID)) {
		bindRagEffects(EffectManager);
		SkillActions.onGroundSkillEffect(
			pkt.SKID,
			pkt.xPos,
			pkt.yPos,
			position[2],
			pkt.level,
			EntityManager.get(pkt.AID)
		);
	}

	// As the client does: caster faces ground skill target cell
	const caster = EntityManager.get(pkt.AID);
	if (caster) {
		caster.faceTo(pkt.xPos, pkt.yPos);
	}

	// As the client does:
	// Relocation skills on ground: SKID_MO_BODYRELOCATION, SKID_NJ_SHADOWJUMP, SKID_RL_FALLEN_ANGEL, SKID_SU_LOPE
	switch (pkt.SKID) {
		case SkillId.HT_DETECTING: {
			const entity = EntityManager.get(pkt.AID);
			if (entity && entity.falcon) {
				entity.falcon.triggerCompanionAttack(pkt.xPos, pkt.yPos, position[2]);
			}
			break;
		}
		case SkillId.MO_BODYRELOCATION: {
			const entity = EntityManager.get(pkt.AID);
			if (entity && entity.fastMoveTo(pkt.xPos, pkt.yPos, 15, null, false)) {
				entity._fastMoveTrail = true;
				if (entity.objecttype === entity.constructor.TYPE_PC) {
					entity.setAction({
						action: entity.ACTION.ATTACK,
						frame: 0,
						repeat: false,
						play: false
					});
				}
			}
			break;
		}
		case SkillId.NJ_SHADOWJUMP: {
			const entity = EntityManager.get(pkt.AID);
			if (entity && entity.fastMoveTo(pkt.xPos, pkt.yPos, 15, null, false)) {
				entity._fastMoveTrail = true;
				entity.setAction({
					action: entity.ACTION.SKILL,
					frame: 0,
					repeat: false,
					play: false
				});
			}
			break;
		}
		case SkillId.RL_FALLEN_ANGEL: {
			const entity = EntityManager.get(pkt.AID);
			if (entity && entity.fastMoveTo(pkt.xPos, pkt.yPos, 15, null, false)) {
				entity._fastMoveTrail = true;
				entity.setAction({
					action: entity.ACTION.SKILL,
					frame: 0,
					repeat: false,
					play: false
				});
			}
			break;
		}
		case SkillId.SU_LOPE: {
			const entity = EntityManager.get(pkt.AID);
			if (entity && entity.fastMoveTo(pkt.xPos, pkt.yPos, 15, null, false)) {
				entity.setAction({
					action: entity.ACTION.SKILL,
					frame: 0,
					repeat: false,
					play: true
				});
			}
			break;
		}
	}
}

/**
 * Failed to cast a skill
 *
 * @param {object} pkt - PACKET.ZC.ACK_TOUSESKILL
 */
function onSkillResult(pkt) {
	// As the client does for a skill failure
	if (Session.Entity) {
		Session.Entity.isMotionFreezed = false;
	}

	// Yeah success !
	if (pkt.result) {
		return;
	}

	if (Session.Entity) {
		Session.Entity.isCastingSkill = false;
		if (Session.Entity.cast) {
			Session.Entity.cast.clean();
		}
		EffectManager.removeCastLoops(Session.Entity.GID);
		const inCastPose =
			Session.Entity._castPose &&
			Session.Entity.action === Session.Entity._castPose.action &&
			Session.Entity.animation.tick === Session.Entity._castPose.tick;
		Session.Entity._castPose = null;
		if (inCastPose || (Session.Entity.action === Session.Entity.ACTION.SKILL && !Session.Entity.animation.play)) {
			Session.Entity.setState(Session.Entity.ACTION.IDLE, false);
		}
	}

	let error = 0;
	/*var entity = Session.Entity;
		let srcEntity = EntityManager.get(entity.GID);*/
	if (pkt.NUM) {
		switch (pkt.SKID) {
			default:
				error = 204;
				break;

			case SkillId.NV_BASIC:
				error = pkt.NUM < 7 ? 159 + pkt.NUM : pkt.NUM == 7 ? 383 : 0;
				// ZCSK_EMOTION: the emotion list may ask again
				if (pkt.NUM === 1) {
					onEmotionShown();
				}
				break;

			case SkillId.AL_WARP:
				error = 214;
				break;

			case SkillId.TF_STEAL:
				error = 205;
				break;

			case SkillId.TF_POISON:
				error = 207;
				break;
		}
	}

	if (pkt.SKID == SkillId.CG_TAROTCARD) {
		error = 204;
	} else {
		switch (pkt.cause) {
			case 1:
				error = 202;
				break;
			case 2:
				error = 203;
				break;
			case 3:
				error = 808;
				break;
			case 4:
				error = 219;
				break;
			case 5:
				error = 233;
				break;
			case 6:
				error = 239;
				break;
			case 7:
				error = 246;
				break;
			case 8:
				error = 247;
				break;
			case 9:
				error = 580;
				break;
			case 10:
				error = 285;
				break;
			case 13:
				error = 1398;
				break;
			case 71:
				error = 1536;
				break;
			case 83:
				error = 661;
				break;
		}
	}

	if (error) {
		if (pkt.itemId > 0 && pkt.NUM > 0 && error === 1536) {
			// USESKILL_FAIL_NEED_ITEM — pkt.itemId + pkt.NUM
			const itemInfo = DB.getItemInfo(pkt.itemId);
			const itemName = itemInfo.identifiedDisplayName || itemInfo.unidentifiedDisplayName || `Item ${pkt.itemId}`;
			const msg = DB.getMessage(error)
				.replace('%s', itemName)
				.replace('%d', pkt.NUM || 1);
			ChatBox.addText(msg, ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
		} else ChatBox.addText(DB.getMessage(error), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);

		// all skills fails that i tested not executed skill action
		// maybe there is some edge case that i missed
		// so i'm commenting out for now
		//if (pkt.SKID in SkillActionTable) {
		//	var action = SkillActionTable[pkt.SKID];
		//	if (action) {
		//		srcEntity.setAction(action(srcEntity, Renderer.tick));
		//	}
		//} else {
		//	if(DB.isDoram(srcEntity.job)){
		//		srcEntity.setAction(SkillActionTable['DEFAULT_DORAM'](srcEntity, Renderer.tick));
		//	} else {
		//		srcEntity.setAction(SkillActionTable['DEFAULT'](srcEntity, Renderer.tick));
		//	}
		//}
	}
}

/**
 * List of skills
 *
 * @param {object} pkt - PACKET_ZC_SKILLINFO_LIST
 */
function onSkillList(pkt) {
	SkillWindow.setSkills(pkt.skillList);
	EquipmentPropertiesManager.refreshPretend();
	// the client loads an effect as it spawns it, so the skills' first casts start on time: load their
	// files now, once the map has had its turn
	setTimeout(() => preloadSkills(pkt.skillList), 2000);
}

/**
 * Update a specified skill
 *
 * @param {object} pkt - PACKET.ZC.SKILLINFO_UPDATE
 */
function onSkillUpdate(pkt) {
	SkillWindow.updateSkill(pkt);
	EquipmentPropertiesManager.refreshPretend();
}

/**
 * Message about a skill's effect on the player
 *
 * @param {object} pkt - PACKET.ZC.SKILLMSG
 */
function onSkillMessage(pkt) {
	const messages = {
		0x15: 889,
		0x16: 890,
		0x17: 891,
		0x18: 892,
		0x19: 893,
		0x1c: 894,
		0x1d: 895,
		0x1e: 896,
		0x1f: 897,
		0x20: 898,
		0x28: 915
	};
	if (pkt.MsgNo in messages) {
		ChatBox.addText(DB.getMessage(messages[pkt.MsgNo]), ChatBox.TYPE.INFO, ChatBox.FILTER.STATUS, '#FF9B9B');
	}
}

/**
 * List of skills/items in hotkey
 *
 * @param {object} pkt - PACKET_ZC_SHORTCUT_KEY_LIST_V2
 */
function onShortCutList(pkt) {
	const tab = pkt.tab === 1 ? 1 : 0;
	const tabbed = pkt instanceof PACKET.ZC.SHORTCUT_KEY_LIST_V4 || 'tab' in pkt;
	ShortCut.setList(pkt.ShortCutKey, tab, pkt.rotate || 0, tabbed);
	if (tab === 0) {
		QuickSlot.setList(pkt.ShortCutKey);
	}
}

/**
 * Add new skill to the list
 *
 * @param {object} pkt - PACKET.ZC.ADD_SKILL
 */
function onSkillAdded(pkt) {
	SkillWindow.addSkill(pkt.data);
}

// Skill ID currently triggered by ZC_AUTORUN_SKILL (item/scroll/flywing),
// matching the desktop client's ignoreSkillInterval.
let _autoCastBypassSkillId = 0;

/**
 * Server notify use that we need to cast a skill
 *
 * @param {object} pkt - PACKET.ZC.AUTORUN_SKILL
 */
function onAutoCastSkill(pkt) {
	_autoCastBypassSkillId = pkt && pkt.data ? pkt.data.SKID || 0 : 0;
	SkillWindow.useSkill(pkt.data);
}

/**
 * Get a list of item to identify
 *
 * @param {object} pkt - PACKET.ZC.ITEMIDENTIFY_LIST
 */
function onIdentifyList(pkt) {
	if (!pkt.ITIDList.length) {
		return;
	}

	ItemSelection.append();
	ItemSelection.setList(pkt.ITIDList);
	ItemSelection.setTitle(DB.getMessage(521));
	ItemSelection.onIndexSelected = function (index) {
		if (index >= -1) {
			const _pkt = new PACKET.CZ.REQ_ITEMIDENTIFY();
			_pkt.index = index;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Get the result once item identified
 *
 * @param {object} pkt - PACKET.ZC.ACK_ITEMIDENTIFY
 */
function onIdentifyResult(pkt) {
	// Self closed, no message.
	if (pkt.index < 0) {
		return;
	}

	switch (pkt.result) {
		case 0: {
			// success
			ChatBox.addText(DB.getMessage(491), ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);

			// Remove old item
			const item = Inventory.removeItem(pkt.index, 1);

			// Add new item updated
			if (item) {
				item.IsIdentified = true;
				Inventory.addItem(item);
			}
			break;
		}
		case 1: // Fail
			ChatBox.addText(DB.getMessage(492), ChatBox.TYPE.ERROR, ChatBox.FILTER.ITEM);
			break;
	}
}

/**
 * Get a list of skills to use for auto-spell
 *
 * @param {object} pkt - PACKET.ZC.AUTOSPELLLIST
 */
function onAutoSpellList(pkt) {
	if (!pkt.SKID.length) {
		return;
	}

	ItemSelection.append();
	ItemSelection.setList(pkt.SKID, true);
	ItemSelection.setTitle(DB.getMessage(697));
	ItemSelection.onIndexSelected = function (index) {
		if (index >= -1) {
			const _pkt = new PACKET.CZ.SELECTAUTOSPELL();
			_pkt.SKID = index;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Get a list of players under the effect of devotion
 *
 * @param {object} pkt - PACKET.ZC.DEVOTIONLIST
 */
function onDevotionList(pkt) {
	EffectManager.remove(null, pkt.myAID, EffectConst.EF_LINELINK);

	pkt.AID.forEach(tgtAID => {
		if (tgtAID > 0) {
			const EF_Init_Par = {
				effectId: EffectConst.EF_LINELINK,
				ownerAID: pkt.myAID,
				otherAID: tgtAID,
				persistent: true
			};

			EffectManager.spam(EF_Init_Par);
		}
	});
}

/**
 * Get a list of skills to use for auto-spell
 *
 * @param {object} pkt - PACKET.ZC.SKILL_SELECT_REQUEST
 */
function onSelectSkillList(pkt) {
	if (!pkt.SKID.length) {
		return;
	}

	ItemSelection.append();
	ItemSelection.setList(pkt.SKID, true);
	ItemSelection.setTitle(DB.getMessage(697));
	ItemSelection.onIndexSelected = index => {
		if (index >= -1) {
			const _pkt = new PACKET.CZ.SKILL_SELECT_RESPONSE();
			_pkt.SKID = index;
			_pkt.why = 0; // Currently unused on server side (clif_parse_SkillSelectMenu)
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Manage menu to select zone to warp on
 *
 * @param {object} pkt - PACKET.ZC.WARPLIST
 */
function onTeleportList(pkt) {
	// Once selected
	NpcMenu.onSelectMenu = (skillid, index) => {
		NpcMenu.remove();

		const _pkt = new PACKET.CZ.SELECT_WARPPOINT();
		_pkt.SKID = skillid;
		_pkt.mapName = pkt.mapName[index - 1] || 'cancel';
		Network.sendPacket(_pkt);
	};

	const mapNames = [];

	for (let i = 0, count = pkt.mapName.length; i < count; ++i) {
		mapNames[i] = DB.getMapName(pkt.mapName[i], pkt.mapName[i]);
	}

	NpcMenu.append();
	NpcMenu.setMenu(mapNames.join(':') + ':Cancel', pkt.SKID);
	NpcMenu.getRoot().querySelector('.title').textContent = DB.getMessage(213);
}

/**
 * Get error message from teleportation skill
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_MAPINFO
 */
function onTeleportResult(pkt) {
	switch (pkt.type) {
		case 0: //Unable to Teleport in this area
			ChatBox.addText(DB.getMessage(500), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
			break;

		case 1: //Saved point cannot be memorized.
			ChatBox.addText(DB.getMessage(501), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
			break;
	}
}

/**
 * Result of /memo command
 *
 * @param {object} pkt - PACKET.ZC.ACK_REMEMBER_WARPPOINT
 */
function onMemoResult(pkt) {
	switch (pkt.errorCode) {
		case 0: // Saved location as a Memo Point for Warp skill.
			ChatBox.addText(DB.getMessage(217), ChatBox.TYPE.BLUE, ChatBox.FILTER.PUBLIC_LOG);
			break;

		case 1: // Skill Level is not high enough.
			ChatBox.addText(DB.getMessage(214), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
			break;

		case 2: // You haven't learned Warp.
			ChatBox.addText(DB.getMessage(216), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
			break;
	}
}

/**
 * Get a list of arrows to create
 *
 * @param {object} pkt - PACKET.ZC.MAKINGARROW_LIST
 */
function onMakingarrowList(pkt) {
	if (!pkt.arrowList.length) {
		return;
	}

	MakeArrowSelection.append();
	MakeArrowSelection.setList(pkt.arrowList);
	//MakeArrowSelection.setTitle(DB.getMessage(658));
	MakeArrowSelection.setTitle('LIST');
	MakeArrowSelection.onIndexSelected = function (index) {
		if (index >= -1) {
			const _pkt = new PACKET.CZ.REQ_MAKINGARROW();
			_pkt.id = index;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Get a list of items to refine
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_WEAPONITEMLIST
 */
function onRefineList(pkt) {
	if (!pkt.itemList.length) {
		return;
	}

	RefineWeaponSelection.append();
	RefineWeaponSelection.setList(pkt.itemList);
	RefineWeaponSelection.setTitle(DB.getMessage(910));
	RefineWeaponSelection.onIndexSelected = index => {
		if (index >= -1) {
			const _pkt = new PACKET.CZ.REQ_WEAPONREFINE();
			_pkt.Index = index;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Result of a weapon refine (Upgrade Weapon)
 *
 * @param {object} pkt - PACKET.ZC.ACK_WEAPONREFINE
 */
function onRefineWeaponResult(pkt) {
	// 0: success, 1: failure, 2: skill level too low, 3: a material is missing
	const results = [
		{ message: 911, color: '#00FFFF' },
		{ message: 912, color: '#00CDCD' },
		{ message: 913, color: '#FFC8C8' },
		{ message: 914, color: '#FFC8C8' }
	];
	const result = results[pkt.msg];

	if (!result) {
		return;
	}

	ChatBox.addText(
		DB.getMessage(result.message).replace('%s', DB.getItemInfo(pkt.ITID).identifiedDisplayName),
		null,
		ChatBox.FILTER.ITEM,
		result.color
	);
}

/**
 * Get a list of items to repair
 *
 * @param {object} pkt - PACKET.ZC.REPAIRITEMLIST
 */
function onRepairList(pkt) {
	if (!pkt.itemList.length) {
		return;
	}

	RefineWeaponSelection.append();
	RefineWeaponSelection.setList(pkt.itemList);
	RefineWeaponSelection.setTitle(DB.getMessage(812));
	RefineWeaponSelection.onIndexSelected = index => {
		if (index >= -1) {
			const item = RefineWeaponSelection.getItemByIndex(index);

			const _pkt = new PACKET.CZ.REQ_ITEMREPAIR();
			_pkt.index = index;
			_pkt.itemId = item.ITID;
			_pkt.RefiningLevel = item.RefiningLevel;
			_pkt.slots = item.slot;
			Network.sendPacket(_pkt);
		}
	};
}

/**
 * Send back informations from server
 * The user want to modify the shortcut
 *
 * @param {number} shortcut index
 * @param {boolean|number} isSkill
 * @param {number} ID
 * @param {number} count / level
 */
ShortCut.onChange = function onChange(index, isSkill, ID, count, tab) {
	const hasExplicitTab = tab !== undefined;
	let pkt;
	if (ShortCut.hasTabs()) {
		pkt = new PACKET.CZ.SHORTCUT_KEY_CHANGE2();
		pkt.tab = hasExplicitTab ? tab : ShortCut.getTab();
	} else {
		pkt = new PACKET.CZ.SHORTCUT_KEY_CHANGE1();
	}
	pkt.Index = hasExplicitTab ? index : ShortCut.toServerIndex(index);
	pkt.ShortCutKey.isSkill = isSkill ? 1 : 0;
	pkt.ShortCutKey.ID = ID;
	pkt.ShortCutKey.count = count;

	Network.sendPacket(pkt);
};

/**
 * Tell the server a hotkey bar's row shift
 *
 * @param {number} tab
 * @param {number} rotate
 */
ShortCut.onRotate = function onRotate(tab, rotate) {
	let pkt;
	if (ShortCut.hasTabs()) {
		pkt = new PACKET.CZ.SHORTCUTKEYBAR_ROTATE2();
		pkt.tab = tab;
	} else if (PACKETVER.value >= 20140129) {
		pkt = new PACKET.CZ.SHORTCUTKEYBAR_ROTATE1();
	} else {
		return;
	}
	pkt.rowshift = rotate;
	Network.sendPacket(pkt);
};

function onSetSkillDelay(pkt) {
	ShortCut.setSkillDelay(pkt.SKID, pkt.DelayTM);
}

function onSetSkillDelayList(pkt) {
	if (!pkt || !Array.isArray(pkt.delayList)) {
		return;
	}
	for (let i = 0; i < pkt.delayList.length; ++i) {
		const entry = pkt.delayList[i];
		ShortCut.setSkillDelay(entry.SKID, entry.DelayTM);
	}
}

/**
 * User want to level up a skill
 *
 * @param {number} skill id
 */
function onIncreaseSkill(SKID) {
	const pkt = new PACKET.CZ.UPGRADE_SKILLLEVEL();
	pkt.SKID = SKID;

	Network.sendPacket(pkt);
}
Guild.onIncreaseSkill =
	SkillListMH.homunculus.onIncreaseSkill =
	SkillListMH.mercenary.onIncreaseSkill =
		onIncreaseSkill;

/**
 * Clear a pending moveAction only for the matching caster.
 * Player casts clear the player's queued approach; companion casts only clear
 * that companion's own queued skill without affecting the player's walk action.
 *
 * @param {boolean} isHomun
 * @param {boolean} isMerc
 */
function clearPendingMoveActionForCaster(isHomun, isMerc) {
	if (isHomun) {
		MovementController.clearCompanionMoveAction(Session.homunId);
	} else if (isMerc) {
		MovementController.clearCompanionMoveAction(Session.mercId);
	} else {
		MovementController.clearPlayerMoveAction();
	}
}

/**
 * Cast a skill on someone
 *
 * @param {number} skill id
 * @param {number} level
 * @param {optional|number} target game id
 */
function onUseSkill(id, level, targetID) {
	let entity;
	let range;

	const isHomun = id >= SkillId.HOMUN_BEGIN && id <= SkillId.HOMUN_LAST;
	const isMerc = id >= SkillId.MERCENARY_BEGIN && id <= SkillId.MERCENARY_LAST;

	// Not used so far
	//var isElem = (id > SkillId.ELEMENTAL_BEGIN && id < SkillId.ELEMENTAL_LAST);

	if (isHomun) {
		entity = EntityManager.get(Session.homunId);
	} else if (isMerc) {
		entity = EntityManager.get(Session.mercId);
	} else {
		entity = Session.Entity;
		//Fixme: this check is needed, but not here, because flywing and other AUTORUN_SKILL then doesn't work
		/*if(entity.isOverWeight){
				ChatBox.addText( DB.getMessage(243), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
				return true;
			}*/
	}

	// Server-driven cooldown & global post-delay gate with 100ms early-send tolerance
	// (as the desktop client does).
	// Bypass when triggered by ZC_AUTORUN_SKILL (ignoreSkillInterval: Fly Wing, scrolls, item skills).
	const bypassInterval = _autoCastBypassSkillId !== 0 && _autoCastBypassSkillId === id;
	if (bypassInterval) {
		_autoCastBypassSkillId = 0;
	} else if (!isHomun && !isMerc && !Session.isRequestReady(id)) {
		return;
	}

	const target = EntityManager.get(targetID) || entity;
	const skill = SkillWindow.getSkillById(id);
	const out = [];

	if (skill) {
		range = skill.attackRange + 1;
	} else if (SkillInfo[id]) {
		range = SkillInfo[id].AttackRange[level - 1] + 1;
	} else {
		range = entity.attack_range;
	}

	const count = PathFinding.search(
		entity.position[0] | 0,
		entity.position[1] | 0,
		target.position[0] | 0,
		target.position[1] | 0,
		range,
		out,
		Altitude.TYPE.WALKABLE
	);

	// Can't attack to this point
	if (!count) {
		return;
	}

	if (id === SkillId.MC_CHANGECART) {
		if (Session.Entity.hasCart == true) {
			UIManager.getComponent('ChangeCart').onChangeCartSkill();
		}
	}
	let pkt;
	if (PACKETVER.value >= 20180307) {
		pkt = new PACKET.CZ.USE_SKILL2();
	} else {
		pkt = new PACKET.CZ.USE_SKILL();
	}
	pkt.SKID = id;
	pkt.selectedLevel = level;
	pkt.targetID = targetID || Session.Entity.GID;

	// In range
	if (count < 2 || target === entity) {
		clearPendingMoveActionForCaster(isHomun, isMerc);
		Network.sendPacket(pkt);
		return;
	}

	// Move to position
	const destX = out[(count - 1) * 2 + 0];
	const destY = out[(count - 1) * 2 + 1];
	if (isHomun) {
		MovementController.setCompanionMoveAction(entity, Session.homunId, destX, destY, pkt);
		pkt = new PACKET.CZ.REQUEST_MOVENPC();
		pkt.GID = Session.homunId;
		pkt.dest[0] = destX;
		pkt.dest[1] = destY;
		Network.sendPacket(pkt);
	} else if (isMerc) {
		MovementController.setCompanionMoveAction(entity, Session.mercId, destX, destY, pkt);
		pkt = new PACKET.CZ.REQUEST_MOVENPC();
		pkt.GID = Session.mercId;
		pkt.dest[0] = destX;
		pkt.dest[1] = destY;
		Network.sendPacket(pkt);
	} else {
		MovementController.requestMoveWithAction(destX, destY, pkt);
	}
}
Guild.onUseSkill =
	SkillListMH.homunculus.onUseSkill =
	SkillListMH.mercenary.onUseSkill =
	SkillTargetSelection.onUseSkillToId =
		onUseSkill;

/**
 * Cast a skill on the ground
 *
 * @param {number} skill id
 * @param {number} level
 * @param {number} position x
 * @param {number} position y
 */
SkillTargetSelection.onUseSkillToPos = function onUseSkillToPos(id, level, x, y) {
	let entity;
	let range;

	const isHomun = id >= SkillId.HOMUN_BEGIN && id <= SkillId.HOMUN_LAST;
	const isMerc = id >= SkillId.MERCENARY_BEGIN && id <= SkillId.MERCENARY_LAST;

	if (isHomun) {
		entity = EntityManager.get(Session.homunId);
	} else if (isMerc) {
		entity = EntityManager.get(Session.mercId);
	} else {
		entity = Session.Entity;
		if (entity.isOverWeight) {
			ChatBox.addText(DB.getMessage(243), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
			return true;
		}
	}

	// Server-driven cooldown & global post-delay gate with 100ms early-send tolerance
	// (as the desktop client does).
	// Bypass when triggered by ZC_AUTORUN_SKILL (ignoreSkillInterval: Fly Wing, scrolls, item skills).
	const bypassInterval = _autoCastBypassSkillId !== 0 && _autoCastBypassSkillId === id;
	if (bypassInterval) {
		_autoCastBypassSkillId = 0;
	} else if (!isHomun && !isMerc && !Session.isRequestReady(id)) {
		return;
	}

	const pos = entity.position;
	const skill = SkillWindow.getSkillById(id);
	const out = [];

	if (skill) {
		range = skill.attackRange + 1;
	} else if (SkillInfo[id]) {
		range = SkillInfo[id].AttackRange[level - 1] + 1;
	} else {
		range = entity.attack_range;
	}

	const count = PathFinding.search(pos[0] | 0, pos[1] | 0, x | 0, y | 0, range, out, Altitude.TYPE.WALKABLE);

	// Can't attack to this point
	if (!count) {
		return;
	}

	// Graffiti (Rogue's Scribble) opens the text input window before sending the ground skill packet
	if (id === SkillId.RG_GRAFFITI) {
		GraffitiInput.open(id, level, x, y);
		return;
	}

	let pkt;
	if (PACKETVER.value >= 20190904) {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUND3();
	} else if (PACKETVER.value >= 20180307) {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUND2();
	} else {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUND();
	}
	pkt.SKID = id;
	pkt.selectedLevel = level;
	pkt.xPos = x;
	pkt.yPos = y;

	//This is how the client knows the magic ring size for self..
	Session.Entity.lastSKID = id;
	Session.Entity.lastSkLvl = level;

	// In range
	if (count < 2) {
		clearPendingMoveActionForCaster(isHomun, isMerc);
		Network.sendPacket(pkt);
		return;
	}

	// Move to the position
	const destX = out[(count - 1) * 2 + 0];
	const destY = out[(count - 1) * 2 + 1];
	if (isHomun) {
		MovementController.setCompanionMoveAction(entity, Session.homunId, destX, destY, pkt);
		pkt = new PACKET.CZ.REQUEST_MOVENPC();
		pkt.GID = Session.homunId;
		pkt.dest[0] = destX;
		pkt.dest[1] = destY;
		Network.sendPacket(pkt);
	} else if (isMerc) {
		MovementController.setCompanionMoveAction(entity, Session.mercId, destX, destY, pkt);
		pkt = new PACKET.CZ.REQUEST_MOVENPC();
		pkt.GID = Session.mercId;
		pkt.dest[0] = destX;
		pkt.dest[1] = destY;
		Network.sendPacket(pkt);
	} else {
		MovementController.requestMoveWithAction(destX, destY, pkt);
	}
};

/**
 * Send ground skill with talkbox text (Graffiti / Scribble)
 *
 * @param {number} id skill id
 * @param {number} level skill level
 * @param {number} x target cell x
 * @param {number} y target cell y
 * @param {string} text graffiti text
 */
GraffitiInput.onSubmit = function onGraffitiSubmit(id, level, x, y, text) {
	const entity = Session.Entity;
	if (!entity) {
		return;
	}

	if (entity.isOverWeight) {
		ChatBox.addText(DB.getMessage(243), ChatBox.TYPE.ERROR, ChatBox.FILTER.SKILL_FAIL);
		return;
	}

	if (!Session.isRequestReady(id)) {
		return;
	}

	const skill = SkillWindow.getSkillById(id);
	if (!level && skill) {
		level = skill.level;
	}

	let range;
	if (skill) {
		range = skill.attackRange + 1;
	} else if (SkillInfo[id]) {
		range = SkillInfo[id].AttackRange[Math.max(0, level - 1)] + 1;
	} else {
		range = entity.attack_range;
	}

	const pos = entity.position;
	const out = [];
	const count = PathFinding.search(pos[0] | 0, pos[1] | 0, x | 0, y | 0, range, out, Altitude.TYPE.WALKABLE);
	if (!count) {
		return;
	}

	let pkt;
	if (PACKETVER.value >= 20190904) {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUND_WITHTALKBOX3();
	} else if (PACKETVER.value >= 20180307) {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUND_WITHTALKBOX2();
	} else {
		pkt = new PACKET.CZ.USE_SKILL_TOGROUNDMoreInfo();
	}
	pkt.SKID = id;
	pkt.selectedLevel = level;
	pkt.xPos = x;
	pkt.yPos = y;
	pkt.contents = text || '';

	Session.Entity.lastSKID = id;
	Session.Entity.lastSkLvl = level;

	if (count < 2) {
		clearPendingMoveActionForCaster(false, false);
		Network.sendPacket(pkt);
		return;
	}

	const destX = out[(count - 1) * 2 + 0];
	const destY = out[(count - 1) * 2 + 1];
	MovementController.requestMoveWithAction(destX, destY, pkt);
};

function onSpiritSphere(pkt) {
	// The spirit count: the Dragon Knight's count is its servant weapons, the Abyss
	// Chaser's From the Abyss, the Rebellion's and Night Watch's coins; spirit spheres for the rest
	if (SkillActions.updateSpiritCount(EntityManager.get(pkt.AID), pkt.num)) {
		return;
	}
	EffectManager.remove(null, pkt.AID, [228, 504, 629, 833]);

	if (pkt.num > 0) {
		const entity = EntityManager.get(pkt.AID);
		if (entity) {
			// EF_CHOOKGI2 for the baby Monk, EF_CHOOKGI3 for the gun jobs, EF_CHOOKGI for
			// the rest (Monk, Champion and Sura too), its count sent with AM_SETPOS
			const job = entity._job;
			const gun = [JobId.GUNSLINGER, JobId.REBELLION, JobId.GUNSLINGER_B, JobId.REBELLION_B, JobId.NIGHT_WATCH];
			const effectId =
				job === JobId.MONK_B
					? EffectConst.EF_CHOOKGI2
					: gun.includes(job)
						? EffectConst.EF_CHOOKGI3
						: EffectConst.EF_CHOOKGI;
			const resolved = EffectRegistry.resolve(effectId);
			if (resolved.rows && resolved.rows.length > 0 && !resolved.isClientEffect) {
				EffectManager.spam({
					effectId,
					ownerAID: pkt.AID,
					ownerEntity: entity,
					position: entity.position,
					spiritNum: pkt.num,
					ignoreEffectPref: true
				});
				return;
			}
			// Always a client effect on the actor (EF_CHOOKGI's own effect is the charms'),
			// its count sent with AM_SETPOS (RagEffectRenderer's spiritCount)
			bindRagEffects(EffectManager);
			const Params = {
				effect: { type: 'RAG', attachedEntity: true, fallback: resolved.fallback },
				Inst: {
					effectID: effectId,
					position: entity.position,
					startTick: getSceneTick(),
					onFallback: resolved.fallback ? EffectManager.spamFallback : undefined
				},
				Init: {
					effectId,
					ownerAID: pkt.AID,
					ownerEntity: entity,
					position: entity.position,
					spiritNum: pkt.num
				}
			};
			EffectManager.add(new RagEffectRenderer(Params), Params);
		}
	}
}

/**
 * The soul spheres around a Soul Reaper or Soul Ascetic,
 * EF_SOUL_COLLECT with the count as its level, opened again on every change
 *
 * @param {object} pkt - PACKET.ZC.SOULENERGY
 */
function onSoulEnergy(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (!entity || ![JobId.SOUL_REAPER, JobId.SOUL_REAPER_B, JobId.SOUL_ASCETIC].includes(entity._job)) {
		return;
	}
	bindRagEffects(EffectManager);
	const EF_SOUL_COLLECT = 1225;
	if (entity.effectState & (StatusState.EffectState.HIDE | StatusState.EffectState.CLOAK)) {
		g_effectMgr.Retire(pkt.AID, EF_SOUL_COLLECT);
	}
	let effect = g_effectMgr.Find(pkt.AID, EF_SOUL_COLLECT);
	if (!effect) {
		effect = g_effectMgr.Spawn(pkt.AID, EF_SOUL_COLLECT, 0.0, 0.0, 0.0, 0, -1, 0, 0);
		if (!effect) {
			return;
		}
	}
	effect.effectLevel = pkt.num;
	effect.Open();
}

/**
 * ZC_SKILL_SCALE (ZC_EF_WARNING_PLANE, sent with a cast the server marks ShowScale):
 * A red warning square on every cell of the skill's
 * The skill's scale area (width x height cells centred on the packet's cell), on the caster
 * (EF_WARNING_PLANE), for the packet's duration.
 *
 * @param {object} pkt - PACKET.ZC.SKILL_SCALE
 */
function onSkillScale(pkt) {
	if (!EntityManager.get(pkt.AID)) {
		return;
	}

	const [width, height] = getSkillScale(SkillInfo, pkt.SKID, pkt.level);
	// The client spawns an effect with no square for a skill without a scale; nothing to draw
	if (width <= 0 || height <= 0) {
		return;
	}

	bindRagEffects(EffectManager);
	const effect = g_effectMgr.Spawn(pkt.AID, EF.EF_WARNING_PLANE, 0.0, 0.0, 0.0, 0, -1, 0, 0);
	if (!effect) {
		return;
	}

	const terrain = g_modeMgr.GetGameMode().scene.terrain;
	for (const [column, row] of skillScaleCells(pkt.xPos, pkt.yPos, width, height)) {
		const x = CellCenterX(column);
		const z = CellCenterZ(row);
		effect.AddPlane({ x, y: terrain.Height(x, z), z });
	}
	effect.expireTime = timeGetTime() + pkt.duration;

	// EffectManager skips render (and so IsAlive) for an effect culled by distance, and ends a culled
	// one only by its parameters' end tick: give it the same deadline
	const params = effect.ownerRenderer && effect.ownerRenderer._Params;
	if (params && params.Inst) {
		params.Inst.duration = pkt.duration;
		params.Inst.endTick = Date.now() + pkt.duration;
	}
}

/**
 * Millennium Shield visual effect
 *
 * @param {object} pkt - PACKET.ZC.MILLENNIUMSHIELD
 */
function onMillenniumShield(pkt) {
	// Remove existing millennium shield effects
	EffectManager.remove(null, pkt.AID, [749]);

	if (pkt.num > 0 && pkt.state > 0) {
		const entity = EntityManager.get(pkt.AID);
		if (entity) {
			const EF_Init_Par = {
				effectId: EffectConst.EF_MILSHIELD_STR,
				ownerAID: pkt.AID,
				spiritNum: pkt.num
			};

			EffectManager.spam(EF_Init_Par);
		}
	}
}

function onTaekwonMission(pkt) {
	const total = 100;
	let message = DB.getMessage(927);
	const percent = Math.floor((pkt.star / total) * 100);
	const color = '#F8F8FF'; //GhostWhite

	message = message.replace('%s', DB.translateTokenOrText(pkt.monsterName));
	message = message.replace('%d%', percent);

	ChatBox.addText(message, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_LOG, color);
	Announce.append();
	Announce.set(message, color);
}

function onMessageSkill(pkt) {
	let message = DB.getMessage(pkt.MSGID);
	const color = '#B8BEEB';
	const name = SkillInfo[pkt.SKID].SkillName;
	message = `[${name}] ${message}`;

	ChatBox.addText(message, ChatBox.TYPE.ANNOUNCE, ChatBox.FILTER.PUBLIC_LOG, color);
}

function onSense(pkt) {
	Sense.append();
	Sense.setWindow(pkt);
}

function hookSkillWindow() {
	SkillWindow.onIncreaseSkill = onIncreaseSkill;
	SkillWindow.onUseSkill = onUseSkill;
}

/**
 * Initialize
 */
export default function SkillEngine() {
	hookSkillWindow();

	Network.hookPacket(PACKET.ZC.SKILLINFO_LIST, onSkillList);
	Network.hookPacket(PACKET.ZC.SKILLINFO_LIST2, onSkillList);
	Network.hookPacket(PACKET.ZC.SKILLINFO_UPDATE, onSkillUpdate);
	Network.hookPacket(PACKET.ZC.SKILLINFO_UPDATE2, onSkillUpdate);
	Network.hookPacket(PACKET.ZC.SKILLINFO_UPDATE3, onSkillUpdate);
	Network.hookPacket(PACKET.ZC.ADD_SKILL, onSkillAdded);
	Network.hookPacket(PACKET.ZC.ADD_SKILL2, onSkillAdded);
	Network.hookPacket(PACKET.ZC.ADD_SKILL3, onSkillAdded);
	Network.hookPacket(PACKET.ZC.SHORTCUT_KEY_LIST, onShortCutList);
	Network.hookPacket(PACKET.ZC.SHORTCUT_KEY_LIST_V2, onShortCutList);
	Network.hookPacket(PACKET.ZC.SHORTCUT_KEY_LIST_V3, onShortCutList);
	Network.hookPacket(PACKET.ZC.SHORTCUT_KEY_LIST_V4, onShortCutList);
	Network.hookPacket(PACKET.ZC.ACK_TOUSESKILL, onSkillResult);
	Network.hookPacket(PACKET.ZC.NOTIFY_EFFECT, onSpecialEffect);
	Network.hookPacket(PACKET.ZC.NOTIFY_EFFECT2, onEffect);
	Network.hookPacket(PACKET.ZC.NOTIFY_EFFECT3, onEffect);
	Network.hookPacket(PACKET.ZC.NOTIFY_GROUNDSKILL, onSkillToGround);
	Network.hookPacket(PACKET.ZC.SKILL_SCALE, onSkillScale);
	Network.hookPacket(PACKET.ZC.AUTORUN_SKILL, onAutoCastSkill);
	Network.hookPacket(PACKET.ZC.ITEMIDENTIFY_LIST, onIdentifyList);
	Network.hookPacket(PACKET.ZC.ACK_ITEMIDENTIFY, onIdentifyResult);
	Network.hookPacket(PACKET.ZC.AUTOSPELLLIST, onAutoSpellList);
	Network.hookPacket(PACKET.ZC.AUTOSPELLLIST2, onAutoSpellList);
	Network.hookPacket(PACKET.ZC.SKILL_SELECT_REQUEST, onSelectSkillList);
	Network.hookPacket(PACKET.ZC.WARPLIST, onTeleportList);
	Network.hookPacket(PACKET.ZC.WARPLIST2, onTeleportList);
	Network.hookPacket(PACKET.ZC.NOTIFY_MAPINFO, onTeleportResult);
	Network.hookPacket(PACKET.ZC.ACK_REMEMBER_WARPPOINT, onMemoResult);
	Network.hookPacket(PACKET.ZC.MAKINGARROW_LIST, onMakingarrowList);
	Network.hookPacket(PACKET.ZC.NOTIFY_WEAPONITEMLIST, onRefineList);
	Network.hookPacket(PACKET.ZC.ACK_WEAPONREFINE, onRefineWeaponResult);
	Network.hookPacket(PACKET.ZC.REPAIRITEMLIST, onRepairList);
	Network.hookPacket(PACKET.ZC.REPAIRITEMLIST2, onRepairList);
	Network.hookPacket(PACKET.ZC.SPIRITS, onSpiritSphere);
	Network.hookPacket(PACKET.ZC.SPIRITS2, onSpiritSphere);
	Network.hookPacket(PACKET.ZC.MILLENNIUMSHIELD, onMillenniumShield);
	Network.hookPacket(PACKET.ZC.SOULENERGY, onSoulEnergy);
	Network.hookPacket(PACKET.ZC.SKILL_POSTDELAY, onSetSkillDelay);
	Network.hookPacket(PACKET.ZC.SKILL_POSTDELAY_LIST, onSetSkillDelayList);
	Network.hookPacket(PACKET.ZC.STARSKILL, onTaekwonMission);
	Network.hookPacket(PACKET.ZC.MSG_SKILL, onMessageSkill);
	Network.hookPacket(PACKET.ZC.SKILLMSG, onSkillMessage);
	Network.hookPacket(PACKET.ZC.MONSTER_INFO, onSense);
	Network.hookPacket(PACKET.ZC.DEVOTIONLIST, onDevotionList);
	Network.hookPacket(PACKET.ZC.SELECTCART, pkt => CartDecoration.onSelectCart(pkt));
}
