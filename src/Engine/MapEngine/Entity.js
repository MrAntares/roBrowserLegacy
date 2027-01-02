/**
 * Engine/MapEngine/Entity.js
 *
 * Manage Entity based on received packets from server
 *
 * @author Vincent Thibault
 */

/**
 * Load dependencies
 */
import DB from 'DB/DBManager.js';
import { tipTagText } from 'DB/TipBox/TipTag.js';
import SkillId from 'DB/Skills/SkillConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import StatusConst from 'DB/Status/StatusConst.js';
import StatusState from 'DB/Status/StatusState.js';
import Emotions from 'DB/Emotions.js';
import SkillEffect from 'DB/Skills/SkillEffect.js';
import { castAuraId } from 'DB/Skills/CastAuraTable.js';
import { serviceOption } from 'Renderer/Effects/RagEffect/ServiceOptions.js';
import SkillActionTable from 'DB/Skills/SkillAction.js';
import EffectConst from 'DB/Effects/EffectConst.js';
import PetMessageConst from 'DB/Pets/PetMessageConst.js';
import JobId from 'DB/Jobs/JobConst.js';
import { resolveEntityWeapons } from 'Engine/MapEngine/OffhandWeapon.js';
import AttackEffect from 'DB/Monsters/AttackEffectTable.js';
import Sound from 'Audio/SoundManager.js';
import Guild from 'Engine/MapEngine/Guild.js';
import MovementController from 'Engine/MapEngine/MovementController.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import Altitude from 'Renderer/Map/Altitude.js';
import Renderer from 'Renderer/Renderer.js';
import Events from 'Core/Events.js';
import EntityManager from 'Renderer/EntityManager.js';
import Entity from 'Renderer/Entity/Entity.js';
import EffectManager from 'Renderer/EffectManager.js';
import Damage from 'Renderer/Effects/Damage.js';
import MagicTarget from 'Renderer/Effects/MagicTarget.js';
import LockOnTarget from 'Renderer/Effects/LockOnTarget.js';
import MagicRing from 'Renderer/Effects/MagicRing.js';
import BasicInfo from 'UI/Components/BasicInfo/BasicInfo.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import ChatRoom from 'UI/Components/ChatRoom/ChatRoom.js';
import Escape from 'UI/Components/Escape/Escape.js';
import HomunInformations from 'UI/Components/HomunInformations/HomunInformations.js';
import MercenaryInformations from 'UI/Components/MercenaryInformations/MercenaryInformations.js';
import Inventory from 'UI/Components/Inventory/Inventory.js';
import ShortCut from 'UI/Components/ShortCut/ShortCut.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import MiniMap from 'UI/Components/MiniMap/MiniMap.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import Equipment from 'UI/Components/Equipment/Equipment.js';
import CartItems from 'UI/Components/CartItems/CartItems.js';
import ScreenEffectManager from 'Renderer/ScreenEffectManager.js';
import { updateStatusEffects } from 'Engine/MapEngine/StatusEffects.js';
import { canResurrect } from 'Engine/MapEngine/Resurrection.js';
import { sendPetAct } from 'Engine/MapEngine/Pet.js';
import { arrowFlightBetween, bowAttackTiming } from 'Renderer/Effects/ArrowFlight.js';

const MER_TALK_STATUS = {
	[StatusConst.MER_FLEE]: 'FLEE UP!',
	[StatusConst.MER_ATK]: 'ATK UP!',
	[StatusConst.MER_HIT]: 'DEX UP!',
	[StatusConst.MER_HP]: 'HP UP!',
	[StatusConst.MER_SP]: 'SP UP!'
};

function maybeTriggerPetHuntingTalk(srcEntity) {
	if (
		Session.Entity &&
		srcEntity.GID === Session.Entity.GID &&
		Session.petId &&
		EntityManager.get(Session.petId) &&
		(Session.pet.lastTalk || 0) + 60000 < Date.now() &&
		Math.random() * 100 < 25
	) {
		sendPetAct(PetMessageConst.PM_HUNTING);
		Session.pet.lastTalk = Date.now();
	}
}
import StatusEffectTable from 'DB/Status/StatusEffectTable.js';
import {
	clientStatusChange,
	droppedByExtended,
	equipmentEffect,
	setRoBrowserStatusIds
} from 'Renderer/Effects/RagEffect/StatusChange.js';
import { hasEfstAction } from 'Renderer/Effects/RagEffect/EfstActions.js';
import { bindRagEffects } from 'Renderer/Effects/RagEffect/RagEffectEngine.js';
import { g_effectMgr } from 'Renderer/Effects/RagEffect/CppRuntime.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';
import MapPreferences from 'Preferences/Map.js';

/** the Rolling Cutter counts over an actor (EFST_ROLLINGCUTTER): 10 of each */
const EF_NEW_ROLLINGCUTTER_COUNT_01 = 1300;
const EF_MINEFFECT_ROLLINGCUTTER_01 = 1467;
import { fastMoveEffects } from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';
import { whenHatScriptLoaded } from 'DB/Effects/HatEffectLoader.js';
import * as SkillActions from 'Renderer/Effects/RagEffect/SkillActions.js';
import * as SkillDamage from 'Renderer/Effects/RagEffect/SkillDamage.js';
import { statePose, skillClassPose, skillActionBase } from 'DB/Skills/StatePose.js';
import { showPartyMemberEffect } from 'Engine/MapEngine/PartyMemberEffect.js';
import { setElementalId } from './Elemental.js';
import MonsterSizeEffect from 'DB/Monsters/MonsterSizeEffect.js';
import { onEmotionShown } from './CashEmotion.js';

/** The skills whose cast freezes the caster's motion (KN_BRANDISHSPEAR, KN_BOWLINGBASH,
 * HN_DOUBLEBOWLINGBASH) */
const FREEZE_ON_CAST = new Set([SkillId.KN_BRANDISHSPEAR, SkillId.KN_BOWLINGBASH, SkillId.HN_DOUBLEBOWLINGBASH]);

/** Casts that hold a sprite action's first frame (SetFrameSequence(88, 0, 0, ...): ATTACK2,
 * roBrowser's ATTACK3, the drawn bow) */
const CAST_FRAME_SEQUENCE = { [SkillId.ABC_CHAIN_REACTION_SHOT]: 'ATTACK3' };

// Excludes for skill name display
const SkillNameDisplayExclude = [
	//Hiding skills
	SkillId.TF_HIDING,
	SkillId.AS_CLOAKING,
	SkillId.ST_CHASEWALK,
	SkillId.GC_CLOAKINGEXCEED,
	SkillId.RA_CAMOUFLAGE,
	SkillId.NC_STEALTHFIELD,
	SkillId.SC_SHADOWFORM,
	SkillId.SC_INVISIBILITY,
	SkillId.KO_YAMIKUMO,

	//Talking
	SkillId.BA_FROSTJOKE,
	SkillId.DC_SCREAM,

	//3rd job extra skills
	SkillId.LG_OVERBRAND_BRANDISH,
	SkillId.LG_OVERBRAND_PLUSATK,
	SkillId.WM_REVERBERATION_MELEE,
	SkillId.WM_REVERBERATION_MAGIC,
	SkillId.WL_TETRAVORTEX_FIRE,
	SkillId.WL_TETRAVORTEX_WATER,
	SkillId.WL_TETRAVORTEX_WIND,
	SkillId.WL_TETRAVORTEX_GROUND,
	SkillId.WL_SUMMON_ATK_FIRE,
	SkillId.WL_SUMMON_ATK_WIND,
	SkillId.WL_SUMMON_ATK_WATER,
	SkillId.WL_SUMMON_ATK_GROUND
];

// Skills that display blue crit like combo damage
const SkillBlueCombo = [
	SkillId.TK_STORMKICK,
	SkillId.TK_DOWNKICK,
	SkillId.TK_TURNKICK,
	SkillId.TK_COUNTER,
	SkillId.TK_JUMPKICK,
	SkillId.SR_RAMPAGEBLASTER
];

const C_MULTIHIT_DELAY = 200; // PLUSATTACKED_MOTIONTIME (the client's multi-hit interval)

// Skills that keep their base ACT speed instead of scaling by attackMT
// (as the client keeps them)
const KEEP_SKILL_ATTACK_SPEED = new Set(
	[
		SkillId.NC_BOOSTKNUCKLE,
		SkillId.NC_PILEBUNKER,
		SkillId.CR_ACIDDEMONSTRATION,
		SkillId.KO_HUUMARANKA,
		SkillId.MT_MIGHTY_SMASH,
		SkillId.SKE_TWINKLING_GALAXY,
		SkillId.SKE_STAR_CANNON,
		SkillId.BO_EXPLOSIVE_POWDER
	].filter(id => typeof id === 'number')
);
const AVG_ATTACK_SPEED = 432;
const AVG_ATTACKED_SPEED = 288;
const DEFAULT_ZERO_MT = 0x5a0; // 1440 (the client's fallback for an actor action)
const ACT_TICK_MS = 24.0;
/** ST_DANCE and ST_SING : the skill action's motion for the songs and dances */
const ST_DANCE = 16;
const ST_SING = 17;

/**
 * Monster-specific attack impact delay bonuses in ms
 * (as the client does).
 *
 * @param {number} job
 * @param {boolean} [isSkill=false]
 * @returns {number}
 */
function getMonsterAttackDelayBonus(job, isSkill = false) {
	// JT_ARCHER_SKELETON (1016), JT_G_ARCHER_SKELETON (1420)
	if (job === 1016 || job === 1420) {
		return 0xc0; // 192ms
	}
	if (!isSkill) {
		// JT_ARCHER_GUARDIAN (1285), JT_BOW_GUARDIAN (1830)
		if (job === 1285 || job === 1830) {
			return 0x390; // 912ms
		}
		// JT_KNIGHT_GUARDIAN (1286), JT_SOLDIER_GUARDIAN (1287), JT_SWORD_GUARDIAN (1829)
		if (job === 1286 || job === 1287 || job === 1829) {
			return 0x198; // 408ms
		}
	}
	return 0;
}

/**
 * List of players and the respective clan emblem
 */
const clanEmblems = {};

/**
 * Spawn or update an entity's companion (Falcon/Owl/Hawk or Wug/Wolf),
 * placing newly created companions 1.0 cell behind owner (as the client does).
 */
function ensureCompanionEntity(entity, kind) {
	const isFalcon = kind === 'falcon';
	const prop = isFalcon ? 'falcon' : 'wug';
	const suffix = isFalcon ? '_FALCON' : '_WUG';
	const objType = isFalcon ? Entity.TYPE_FALCON : Entity.TYPE_WUG;
	const existed = !!entity[prop];
	const jobKey = (entity.body || entity._job) + suffix;
	const walkSpeed = Math.max(entity.walk.speed - 50, 1);

	if (existed) {
		if (entity[prop].job !== jobKey) {
			entity[prop].job = jobKey;
		}
		entity[prop].walk.speed = walkSpeed;
		entity[prop].owner = entity;
		return;
	}

	entity[prop] = new Entity();

	const angle = (6 - entity.direction) * (Math.PI / 4);
	const spawnX = entity.position[0] - Math.cos(angle);
	const spawnY = entity.position[1] - Math.sin(angle);

	entity[prop].set({
		objecttype: objType,
		GID: entity.GID + suffix,
		PosDir: [spawnX, spawnY, 0],
		job: jobKey,
		speed: walkSpeed,
		name: '',
		hp: -1,
		maxhp: -1,
		...(isFalcon ? { hideShadow: true } : {})
	});
	entity[prop].owner = entity;
	EntityManager.add(entity[prop]);
}

/**
 * Spam an entity on the map
 * Generic packet handler
 */
function onEntitySpam(pkt) {
	if (pkt.MoveData && pkt.moveStartTime) {
		Session.syncServerTime(pkt.moveStartTime);
	}

	let entity = EntityManager.get(pkt.GID);

	if (entity) {
		entity.set(pkt, true);
	} else {
		entity = new Entity();
		entity.set(pkt, false);
		if (pkt.job == 45) {
			const EF_Init_Par = {
				ownerAID: entity.GID,
				position: entity.position
			};

			if (PACKETVER.value < 20030715) {
				EF_Init_Par.effectId = EffectConst.EF_WARPZONE;
				EffectManager.spam(EF_Init_Par);
			} else {
				EF_Init_Par.effectId = EffectConst.EF_WARPZONE2;
				EffectManager.spam(EF_Init_Par);
			}
		}
		EntityManager.add(entity);
		const cachedLife = EntityManager.getLife(entity.GID);
		if (cachedLife && entity.life.hp <= -1) {
			if (cachedLife.hp !== undefined) entity.life.hp = cachedLife.hp;
			if (cachedLife.hp_max !== undefined) entity.life.hp_max = cachedLife.hp_max;
			if (cachedLife.sp !== undefined) entity.life.sp = cachedLife.sp;
			if (cachedLife.sp_max !== undefined) entity.life.sp_max = cachedLife.sp_max;
			if (cachedLife.hunger !== undefined) entity.life.hunger = cachedLife.hunger;
			if (cachedLife.hunger_max !== undefined) entity.life.hunger_max = cachedLife.hunger_max;
			if (entity.life.hp > -1 && entity.life.hp_max > -1) {
				entity.life.update();
				entity.life.display = true;
			}
		}
	}

	if (pkt.effectState & StatusState.EffectState.FALCON && DB.isHunter(pkt.job)) {
		ensureCompanionEntity(entity, 'falcon');
	}
	if (pkt.effectState & StatusState.EffectState.WUG) {
		ensureCompanionEntity(entity, 'wug');
	}

	let cartNum = 0;
	if (pkt.effectState & StatusState.EffectState.CART1) {
		cartNum = 1;
	} else if (pkt.effectState & StatusState.EffectState.CART2) {
		cartNum = 2;
	} else if (pkt.effectState & StatusState.EffectState.CART3) {
		cartNum = 3;
	} else if (pkt.effectState & StatusState.EffectState.CART4) {
		cartNum = 4;
	} else if (pkt.effectState & StatusState.EffectState.CART5) {
		cartNum = 5;
	}

	if (cartNum > 0 || entity.hasCart || (Session.Entity && entity.GID === Session.Entity.GID && Session.hasCart)) {
		const realCartNum = DB.isSuperNovice(entity._job) ? 0 : cartNum || entity.CartNum || Session.CartNum || 1;
		entity.setCart(true, realCartNum);
	}

	if (entity.objecttype === Entity.TYPE_PC) {
		const resolved = resolveEntityWeapons(pkt.weapon, pkt.shield, entity, Session.Entity, Inventory, Equipment);
		entity.weapon = resolved.weapon;
		entity.shield = resolved.shield;
		if (PACKETVER.value > 20150513) {
			if (entity.body !== pkt.body) {
				entity.body = pkt.body;
			}
		}
	}

	if (
		entity.objecttype === Entity.TYPE_PC &&
		!(entity._effectState & StatusState.EffectState.INVISIBLE) &&
		(pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY2 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY3 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY4 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY5 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY6 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY7 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY10 ||
			pkt instanceof PACKET.ZC.NOTIFY_NEWENTRY11)
	) {
		const EF_Init_Par = {
			ownerAID: entity.GID,
			position: entity.position
		};

		if (PACKETVER.value < 20090922) {
			EF_Init_Par.effectId = EffectConst.EF_ENTRY;
			EffectManager.spam(EF_Init_Par);
		} else {
			EF_Init_Par.effectId = EffectConst.EF_ENTRY2;
			EffectManager.spam(EF_Init_Par);
		}
	}

	if (entity.objecttype === Entity.TYPE_HOM && pkt.GID === Session.homunId) {
		HomunInformations.startAI();
	}

	if (entity.objecttype === Entity.TYPE_MERC && pkt.GID === Session.mercId) {
		MercenaryInformations.startAI();
	}

	if (entity.objecttype === Entity.TYPE_MOB && pkt.isBoss) {
		entity.mobtype = pkt.isBoss;
	}

	// if it is listed in clanEmblems set emblem
	if (entity.GID in clanEmblems) {
		const clanId = clanEmblems[entity.GID];
		DB.loadClanEmblem(clanId, image => {
			entity.clanId = clanId;
			entity.setEntityGuildEmblem(image);
			updateEntityStyle(entity);
		});

		// remove from clanEmblems
		delete clanEmblems[entity.GID];
	}

	if (entity.GUID) {
		Guild.requestGuildEmblem(entity.GUID, entity.GEmblemVer, (image, gif) => {
			entity.setEntityGuildEmblem(image, gif);
			if (Session.mapState.isSiege && entity.GUID !== Session.Entity.GUID) {
				entity.emblem.display = true;
			}
		});
	}

	// load others aura
	entity.aura.load(EffectManager);

	// The champion monster's effects, on every entry packet: the packet's job
	MonsterSizeEffect.applyEffects(pkt.job, entity, EffectManager, entity.isVisible());

	// A party member coming into view on a PK map gets its ring
	if (entity.objecttype === Entity.TYPE_PC) {
		showPartyMemberEffect(entity.GID);
	}
}

/**
 * Remove an entity from the map
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_VANISH
 */
function onEntityVanish(pkt) {
	// On the actor disappearing: our elemental is gone
	if (pkt.GID === Session.elementalId) {
		setElementalId(-1);
	}

	const entity = EntityManager.get(pkt.GID);
	if (entity) {
		if (entity.objecttype === Entity.TYPE_PC && pkt.GID === Session.Entity.GID) {
			//death animation only for myself
			const EF_Init_Par = {
				effectId: EffectConst.EF_DEVIL,
				ownerAID: entity.GID
			};

			EffectManager.spam(EF_Init_Par);
		}

		if (entity.objecttype === Entity.TYPE_HOM && pkt.GID === Session.homunId) {
			HomunInformations.stopAI();
		}

		if (entity.objecttype === Entity.TYPE_MERC && pkt.GID === Session.mercId) {
			MercenaryInformations.stopAI();
		}

		EffectManager.remove(null, pkt.GID, [
			EffectConst.EF_CHOOKGI,
			EffectConst.EF_CHOOKGI2,
			EffectConst.EF_CHOOKGI3,
			EffectConst.EF_CHOOKGI_N
		]); // Spirit spheres
		EffectManager.remove(null, pkt.GID, [
			EffectConst.EF_CHOOKGI_FIRE,
			EffectConst.EF_CHOOKGI_WIND,
			EffectConst.EF_CHOOKGI_WATER,
			EffectConst.EF_CHOOKGI_GROUND,
			'temporary_warlock_sphere'
		]); // Elemental spheres (Warlock)

		switch (pkt.type) {
			case Entity.VT.EXIT:
			case Entity.VT.TELEPORT:
				if (!(entity._effectState & StatusState.EffectState.INVISIBLE)) {
					const EF_Init_Par = { position: entity.position };

					if (PACKETVER.value < 20030715) {
						EF_Init_Par.effectId = EffectConst.EF_TELEPORTATION;
					} else {
						EF_Init_Par.effectId = EffectConst.EF_TELEPORTATION2;
					}
					EffectManager.spam(EF_Init_Par);
				}
				if (entity.falcon) {
					EntityManager.removeGID(entity.falcon.GID);
					entity.falcon.remove(pkt.type);
					entity.falcon = null;
				}
				if (entity.wug) {
					EntityManager.removeGID(entity.wug.GID);
					entity.wug.remove(pkt.type);
					entity.wug = null;
				}

			case Entity.VT.OUTOFSIGHT:
				entity.aura.remove(EffectManager);
				EffectManager.remove(null, pkt.GID, null);
				if (entity.falcon) {
					EntityManager.removeGID(entity.falcon.GID);
					entity.falcon.remove(pkt.type);
					entity.falcon = null;
				}
				if (entity.wug) {
					EntityManager.removeGID(entity.wug.GID);
					entity.wug.remove(pkt.type);
					entity.wug = null;
				}

			case Entity.VT.DEAD:
				// remove aura on non-PC death
				if (entity.objecttype !== Entity.TYPE_PC) {
					entity.aura.remove(EffectManager);
					// and a champion's effects, which would stay where it fell
					MonsterSizeEffect.removeEffects(entity._effectiveJob || entity._job, pkt.GID, EffectManager);
				}
				if (pkt.type === Entity.VT.DEAD) {
					EntityManager.removeLife(pkt.GID);
				}
		}

		// Show escape menu and trigger pet death reaction
		if (Session.Entity && pkt.GID === Session.Entity.GID && pkt.type === Entity.VT.DEAD) {
			Escape.showDeathMenu(haveSiegfriedItem());

			if (Session.petId && EntityManager.get(Session.petId)) {
				sendPetAct(PetMessageConst.PM_DEAD);
				Session.pet.lastTalk = Date.now();
			}
		}

		// Free the GID immediately so it can be reused; removeGID only drops the
		// lookup entry and keeps the entity in the render list, so the death /
		// fade-out animation continues independently. Deferring removeGID would
		// leave the GID mapped to a dying entity and let a reused GID collide.
		// The actor disappearing (CLR_DEAD) only sends a player AM_WILL_BE_DEAD: its corpse
		// stays an actor (its account id is its own), which ZC_RESURRECTION and the skills cast on it
		// still find, until it goes out of sight.
		if (!(pkt.type === Entity.VT.DEAD && entity.objecttype === Entity.TYPE_PC)) {
			EntityManager.removeGID(pkt.GID);
		}
		MovementController.clearCompanionMoveAction(pkt.GID);

		// As the client does:
		// For non-PC death while queued damage impacts are still pending, defer ST_DEAD
		// until the last queued hit lands (0ms extra offset).
		if (
			pkt.type === Entity.VT.DEAD &&
			entity.objecttype !== Entity.TYPE_PC &&
			entity.damageQueue &&
			entity.damageQueue.length > 0
		) {
			entity.willBeDead = true;
		} else {
			entity.remove(pkt.type);
		}
	}
}

/**
 * An entity start walking
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_MOVE
 */
function onEntityMove(pkt) {
	Session.syncServerTime(pkt.moveStartTime);
	const entity = EntityManager.get(pkt.GID);
	if (entity) {
		entity.walkTo(
			pkt.MoveData[0],
			pkt.MoveData[1],
			pkt.MoveData[2],
			pkt.MoveData[3],
			undefined,
			pkt.moveStartTime,
			pkt.moveServerEndTime || pkt.moveEndTime,
			false,
			undefined,
			pkt.MoveData[4],
			pkt.MoveData[5],
			false
		);
	}
}

/**
 * Stop actor move helper (as the client does)
 *
 * @param {number} aid
 * @param {number} xPos
 * @param {number} yPos
 * @param {boolean} isForce True for ID_ZC_STOPMOVE_FORCE (0x8cd), false for ID_ZC_STOPMOVE (0x88)
 */
function stopActorMove(aid, xPos, yPos, isForce) {
	const entity = EntityManager.get(aid);
	if (entity) {
		entity.stopMove(xPos, yPos, 0, isForce);
	}
}

/**
 * Entity stop walking
 *
 * @param {object} pkt - PACKET.ZC.STOPMOVE
 */
function onEntityStopMove(pkt) {
	stopActorMove(pkt.AID, pkt.xPos, pkt.yPos, false);
}

/**
 * Entity forced stop walking (does not snap ST_DAMAGE damageDest)
 *
 * @param {object} pkt - PACKET.ZC.STOPMOVE_FORCE
 */
function onEntityStopMoveForce(pkt) {
	stopActorMove(pkt.AID, pkt.xPos, pkt.yPos, true);
}

/**
 * Move entity to a point (as the client does for ID_ZC_HIGHJUMP)
 *
 * @param {object} pkt - PACKET_ZC_HIGHJUMP
 */
function onEntityJump(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		const height = Altitude.getCellHeight(pkt.xPos, pkt.yPos);
		entity.damageDestX = pkt.xPos;
		entity.damageDestY = pkt.yPos;
		entity._knockbackDestX = null;
		entity._knockbackDestY = null;
		entity.position[0] = pkt.xPos;
		entity.position[1] = pkt.yPos;
		entity.position[2] = height;
		if (entity.walk && entity.walk.count > 0) {
			entity.resetRoute();
		}
		if (entity.action !== entity.ACTION.WALK && entity.action !== entity.ACTION.DIE) {
			entity.registerPos();
		}
	}
}

/**
 * Fast relocation packet support (as the client does: AM_FASTMOVE)
 *
 * @param {object} pkt - PACKET.ZC.FASTMOVE
 */
function onEntityFastMove(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		// the client's AM_FASTMOVE: a player's Fallen Angel follows it, from where it stands
		bindRagEffects(EffectManager);
		fastMoveEffects(entity, pkt.targetXpos, pkt.targetYpos);
		entity.fastMove(pkt.targetXpos, pkt.targetYpos);
	}
}

/**
 * Perform Entity Action with forced position relocation (knockback / slide)
 * As the client does for ID_ZC_NOTIFY_ACT_POSITION:
 * passes target cell into the queued damage message so knockback runs at hit impact via ST_DAMAGE.
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_ACT_POSITION
 */
function onEntityActionPosition(pkt) {
	// As the client does for ID_ZC_NOTIFY_ACT_POSITION:
	// Desktop hardcodes attackMT = 432 and attackedMT = 288 while cellX/cellY come from packet.
	const normalizedPkt = {
		...pkt,
		attackMT: AVG_ATTACK_SPEED,
		attackedMT: AVG_ATTACKED_SPEED,
		leftDamage: typeof pkt.leftDamage === 'number' ? pkt.leftDamage : 0,
		count: typeof pkt.count === 'number' && pkt.count > 0 ? pkt.count : 1
	};

	onEntityAction(normalizedPkt);
}

/**
 * Display entity's emotion
 *
 * @param {object} pkt - PACKET.ZC.EMOTION
 */
function onEntityEmotion(pkt) {
	// MM_PLAYER_EMOTION_END: the emotion list may ask for another
	onEmotionShown();
	const entity = EntityManager.get(pkt.GID);
	if (entity && pkt.type in Emotions.indexes) {
		entity.attachments.add({
			frame: Emotions.indexes[pkt.type],
			file: 'emotion',
			play: true,
			// MET_EMOTION: 20 client units over the owner
			worldOffset: [0, 0, 4],
			depth: 5.0
		});
	}
}

/**
 * Resurect an entity
 *
 * @param {object} pkt - PACKET_ZC_RESURRECTION
 */
function onEntityResurect(pkt) {
	const entity = EntityManager.get(pkt.AID);

	if (!entity) {
		return;
	}

	// There is always a packet to use the skill "Resurection"
	// on yourself after, but what if this packet isn't here ?
	// The entity will stay die ? So update the action just in case
	entity.setAction({
		action: entity.ACTION.IDLE,
		frame: 0,
		repeat: true,
		play: true
	});
	entity.registerPos();

	if (entity.wug) {
		entity.wug.setAction({
			action: entity.ACTION.IDLE,
			frame: 0,
			repeat: true,
			play: true
		});
	}

	// If it's our main character update Escape ui
	if (entity === Session.Entity) {
		Escape.resetMenu();
	}
}

/**
 * Perform Entity Action
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_ACT
 */
/**
 * An actor entering ST_DAMAGE (its attack or skill motion): AM_DELETE_MAGIC_TARGET to the actor its cast
 * aimed at (hitTargetAid, set when the cast starts), so the lock-on circle goes as the skill is released
 *
 * @param {Entity} srcEntity
 */
function deleteMagicTarget(srcEntity) {
	if (srcEntity && srcEntity._hitTargetAid) {
		EffectManager.remove(null, srcEntity._hitTargetAid, SkillActions.MAGIC_TARGET_IDS);
		srcEntity._hitTargetAid = 0;
	}
}

/**
 * The state set from the skill action's motion for a skill class's state 60-81 (the Druids', the Alitea's...): its
 * frame sequence (StatePose's skillClassPose), no SetAction, then the ready-to-fight stand when the sequence's
 * deadline passes (isMotionFinished; Ragexe cycles ATTACKWAIT after Flip Flap, 2026-12-15)
 *
 * @param {Entity} entity a player
 * @param {number} skillId
 * @return {boolean} the skill's state is one of those, its pose set
 */
function playSkillClassPose(entity, skillId) {
	if (entity.objecttype !== Entity.TYPE_PC) {
		return false;
	}
	const state = SkillDamage.skillUseState(skillId);
	const pose = typeof state === 'number' ? skillClassPose(state) : undefined;
	if (!pose) {
		return false;
	}
	entity.setAction({
		action: poseAction(entity, pose),
		frame: pose.frames[0],
		repeat: false,
		play: true,
		next: false,
		sequence: { frames: pose.frames, interval: pose.interval, loop: pose.loop }
	});
	readyAtDeadline(entity, pose);
	return true;
}

/**
 * A pose's sprite action: Entity.ACTION's name, or the action's index (StatePose's SPRITE_ACTION 104)
 *
 * @param {Entity} entity
 * @param {{action: string|number}} pose
 * @return {number}
 */
function poseAction(entity, pose) {
	return typeof pose.action === 'number' ? pose.action : entity.ACTION[pose.action];
}

/**
 * A skill class's frame sequence ends at its deadline (frameSequenceActive 0,
 * isMotionFinished), cast or use alike: the actor then stands ready to fight. A pose without a deadline, or with
 * none (the tree's), keeps its last frame. setAction drops this follow-up when another action comes first.
 *
 * @param {Entity} entity
 * @param {{duration?: number}} pose
 */
function readyAtDeadline(entity, pose) {
	if (!Number.isFinite(pose.duration)) {
		return;
	}
	entity.setAction({
		delay: pose.duration,
		action: entity.ACTION.READYFIGHT,
		frame: 0,
		repeat: true,
		play: true,
		next: false
	});
}

function getSceneTick() {
	return Session.isReplay ? Renderer.sceneTick || Session.getReplayNow() : Renderer.tick || Date.now();
}

/**
 * The skill's default action: the attack action for the Doram and the Druids, the
 * Monk's stand, else the skill action
 *
 * @param {Entity} entity
 * @param {object} pkt
 * @return {object} the action option
 */
function defaultSkillAction(entity, pkt) {
	const sceneTick = getSceneTick();
	if (DB.isDoram(entity.job) || skillActionBase(entity._job) === 'ATTACK2') {
		return SkillActionTable['DEFAULT_DORAM'](entity, sceneTick, pkt);
	}
	if (DB.isMonk(entity.job)) {
		return SkillActionTable['DEFAULT_MONK'](entity, sceneTick, pkt);
	}
	return SkillActionTable['DEFAULT'](entity, sceneTick, pkt);
}

function onEntityAction(pkt) {
	// As the client does for the actor action and ID_ZC_NOTIFY_ACT_POSITION packets
	if (pkt.damage === -30000) {
		return;
	}
	const srcEntity = EntityManager.get(pkt.GID);
	// Entity out of the screen ?
	if (!srcEntity) {
		return;
	}
	const dstEntity = EntityManager.get(pkt.targetGID);
	let target;
	const srcWeapon = srcEntity.weapon ? srcEntity.weapon : 0;
	const srcWeaponLeft = srcEntity.shield ? srcEntity.shield : 0;

	srcEntity.targetGID = pkt.targetGID;

	switch (pkt.action) {
		// Damage
		case 0: // regular [DMG_NORMAL]
		//case 1: // [DMG_PICKUP_ITEM]
		//case 2: // [DMG_SIT_DOWN]
		//case 3: // [DMG_STAND_UP]
		case 4: // absorbed [DMG_ENDURE]
		//case 5: [DMG_SPLASH]
		//case 5: [DMG_SKILL]
		//case 7: [DMG_REPEAT]
		//case 11: [DMG_TOUCH] probably something new.
		case 8: // double attack [DMG_MULTI_HIT]
		case 9: // endure [DMG_MULTI_HIT_ENDURE]
		case 10: // critital [DMG_CRITICAL]
		case 11: // lucky
		case 13: {
			deleteMagicTarget(srcEntity);
			// As the client does for the actor action packet:
			// attackMT == 0 -> 0x5A0 (1440); attackedMT == 0 && !IsType0Or4(type) -> 0x5A0 (1440).
			const rawAttackMT = typeof pkt.attackMT === 'number' && pkt.attackMT !== 0 ? pkt.attackMT : DEFAULT_ZERO_MT;
			const isType0Or4 = pkt.action === 0 || pkt.action === 4;
			const rawAttackedMT =
				typeof pkt.attackedMT === 'number' && pkt.attackedMT !== 0
					? pkt.attackedMT
					: isType0Or4
						? 0
						: DEFAULT_ZERO_MT;
			pkt.attackedMT = rawAttackedMT;
			pkt.leftDamage = typeof pkt.leftDamage === 'number' ? pkt.leftDamage : 0;
			const isMultiHit = pkt.action === 8 || pkt.action === 9 || pkt.action === 13;
			const clampedCount = typeof pkt.count === 'number' && pkt.count > 0 && pkt.count <= 36 ? pkt.count : 1;
			pkt.count = isMultiHit ? clampedCount : 1;

			srcEntity.attack_speed = rawAttackMT;

			const _WSnd = DB.getWeaponSound(srcWeapon);
			/*var weaponSound = WSnd ? WSnd[0] : false;
				let weaponSoundRelease = WSnd ? WSnd[1] : false;*/ // UNUSED

			const _WSndL = DB.getWeaponSound(srcWeaponLeft);
			/*var weaponSoundLeft = WSndL ? WSndL[0] : false;
				let weaponSoundReleaseLeft = WSndL ? WSndL[1] : false;*/ // UNUSED

			// ST_ATTACK: attackMotion is the attack's own again
			srcEntity.attackMotionState = null;
			srcEntity.attackMotionSpeed = undefined;
			srcEntity.attackMotionUntil = undefined;
			// As the client does for the hit message:
			// 1) SetModifyFactorOfmotionSpeed(attackSpeed)
			// 2) SetState(ST_ATTACK, 1) -> consumes motionSpeedScale into render.speed
			// 3) delay = floor(attackMotion * render.speed * 24.0) + monster bonuses
			const isPC = srcEntity.objecttype === Entity.TYPE_PC;
			const isSecondary = isPC
				? DB.isSecondaryAttackMode(srcEntity._job, srcEntity._sex, srcEntity.weapon)
				: false;

			// Guard against self-target or dead actor so motionSpeedScale never leaks into a later action
			let startedAttackAction = false;
			if (pkt.targetGID !== srcEntity.GID && srcEntity.action !== srcEntity.ACTION.DIE) {
				if (typeof srcEntity.setModifyFactorOfMotionSpeed === 'function') {
					srcEntity.setModifyFactorOfMotionSpeed(rawAttackMT);
				}
				const standNextAction =
					isPC && srcEntity.ACTION.READYFIGHT !== -1 ? srcEntity.ACTION.READYFIGHT : srcEntity.ACTION.IDLE;
				let attackAction = srcEntity.ACTION.ATTACK;
				if (pkt.leftDamage) {
					// KAGEROU, OBORO does not use ATTACK3 for left
					const useATTACK =
						srcEntity.job == JobId.KAGEROU ||
						srcEntity.job == JobId.KAGEROU_B ||
						srcEntity.job == JobId.OBORO ||
						srcEntity.job == JobId.OBORO_B;
					attackAction = useATTACK ? srcEntity.ACTION.ATTACK : srcEntity.ACTION.ATTACK3;
				}
				srcEntity.setAction({
					action: attackAction,
					frame: 0,
					repeat: false,
					play: true,
					next: {
						action: standNextAction,
						frame: 0,
						repeat: true,
						play: true,
						next: false
					}
				});
				startedAttackAction = true;
			}

			const renderSpeed =
				typeof srcEntity.getActiveRenderSpeed === 'function'
					? srcEntity.getActiveRenderSpeed()
					: Math.min(rawAttackMT, AVG_ATTACK_SPEED) / AVG_ATTACK_SPEED;
			let hitDelayMs = rawAttackMT;

			if (isPC) {
				let attackMotion = DB.getPCAttackMotion(srcEntity._job, srcEntity._sex, srcEntity.weapon, isSecondary);
				const sliceLength =
					srcEntity.animation &&
					typeof srcEntity.animation.length === 'number' &&
					srcEntity.animation.length > 0
						? srcEntity.animation.length
						: 0;
				if (sliceLength > 0) {
					attackMotion = Math.min(attackMotion, Math.max(sliceLength - 1, 0));
				}
				hitDelayMs = Math.floor(attackMotion * renderSpeed * ACT_TICK_MS);

				// Bows: as in the official client , the arrow leaves at
				// attackMotion * render.speed * 24ms and the hit lands 8 arrow frames (192ms) later.
				if (DB.isBow(DB.getWeaponType(srcEntity.weapon, true))) {
					const bow = bowAttackTiming(attackMotion, renderSpeed);
					hitDelayMs = Math.floor(bow.hitMs);
					if (dstEntity) {
						const EF_Init_Par = {
							effectId: 'ef_arrow_projectile',
							ownerAID: dstEntity.GID,
							otherAID: srcEntity.GID,
							startTick: getSceneTick() + bow.releaseMs,
							otherPosition: srcEntity.position
						};
						EffectManager.spam(EF_Init_Par);
					}
				}
			} else {
				const A = srcEntity.ACTION;
				const isSupportedAttack =
					startedAttackAction &&
					srcEntity.action !== -1 &&
					(srcEntity.action === A.ATTACK ||
						srcEntity.action === A.ATTACK1 ||
						srcEntity.action === A.ATTACK2 ||
						srcEntity.action === A.ATTACK3);
				const mobAttackMotion =
					isSupportedAttack && typeof srcEntity.getAttackMotionFrame === 'function'
						? srcEntity.getAttackMotionFrame()
						: -1;
				const releaseDelayMs =
					mobAttackMotion >= 0
						? Math.floor(mobAttackMotion * renderSpeed * ACT_TICK_MS)
						: Math.min(rawAttackMT, AVG_ATTACK_SPEED);
				hitDelayMs = releaseDelayMs + getMonsterAttackDelayBonus(srcEntity.job, false);

				if (dstEntity && srcEntity.job in AttackEffect.PROJECTILE) {
					// Launch one flight duration before impact so arrival matches hitDelayMs
					const flightMs = arrowFlightBetween(srcEntity.position, dstEntity.position);
					const launchDelayMs = Math.max(releaseDelayMs, hitDelayMs - flightMs);
					const EF_Init_Par = {
						effectId: AttackEffect.PROJECTILE[srcEntity.job],
						ownerAID: dstEntity.GID,
						otherAID: srcEntity.GID,
						startTick: getSceneTick() + launchDelayMs,
						otherPosition: srcEntity.position
					};
					EffectManager.spam(EF_Init_Par);
				} else if (dstEntity && srcEntity.job in AttackEffect.SPAWN) {
					// Non player special ranged attack
					const EF_Init_Par = {
						effectId: AttackEffect.SPAWN[srcEntity.job],
						ownerAID: dstEntity.GID,
						otherAID: srcEntity.GID,
						startTick: getSceneTick() + hitDelayMs,
						otherPosition: srcEntity.position
					};
					EffectManager.spam(EF_Init_Par);
				}
			}

			pkt.attackMT = hitDelayMs;

			if (dstEntity) {
				// only if damage and do not have endure
				// and damage isn't absorbed (healing)

				// Update entity direction directly toward target (as the client does)
				srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);

				// Will be hit actions
				onEntityWillBeHitSub(pkt, dstEntity);

				const sceneTick = getSceneTick();

				// damage blocking status effect display
				if (pkt.action == 0 && pkt.damage == 0 && pkt.leftDamage == 0 && dstEntity.isGuard) {
					// Show guard effect (Kyrie Eleison, Auto Guard, Parrying, etc.)
					const EF_Init_Par = {
						effectId: EffectConst.EF_GUARD,
						ownerAID: pkt.targetGID,
						startTick: sceneTick + pkt.attackMT
					};
					EffectManager.spam(EF_Init_Par);
				}

				target = pkt.damage ? dstEntity : srcEntity;

				// damage or miss display
				if (srcEntity.GID !== dstEntity.GID) {
					const baseTick = sceneTick + pkt.attackMT;
					const isCrit = pkt.action === 10 || pkt.action === 13;
					const count = pkt.count || 1;
					const spawnAttackHit = startTick => {
						EffectManager.spam({
							effectId: EffectConst.EF_HIT1,
							ownerAID: pkt.targetGID,
							startTick
						});
						if (isCrit) {
							EffectManager.spam({
								effectId: EffectConst.EF_HIT2,
								ownerAID: pkt.targetGID,
								startTick
							});
						}
					};

					// As the client does for the hit message
					if (pkt.leftDamage > 0) {
						if (pkt.damage > 0) {
							spawnAttackHit(baseTick);
							for (let i = 1; i < count; i++) {
								spawnAttackHit(baseTick + C_MULTIHIT_DELAY / 2);
							}
						}
						spawnAttackHit(baseTick + C_MULTIHIT_DELAY * 1.75);
					} else if (pkt.damage > 0) {
						for (let i = 0; i < count; i++) {
							spawnAttackHit(baseTick + C_MULTIHIT_DELAY * i);
						}
					}
				}

				let type = null;
				// ZC_NOTIFY_ACT3's isSPDamage: every number of the hit in 0xFF1E90FF
				const spColor = pkt.isSPDamage ? 0xff1e90ff : undefined;
				switch (pkt.action) {
					// Single damage
					case 10: // critical
						type = Damage.TYPE.CRIT;
					case 0: // regular damage
					case 4: // regular damage (endure)
						Damage.add(pkt.damage, target, sceneTick + pkt.attackMT, srcWeapon, type, spColor);
						if (pkt.leftDamage) {
							Damage.add(
								pkt.leftDamage,
								target,
								sceneTick + pkt.attackMT + C_MULTIHIT_DELAY * 1.75,
								srcWeapon,
								type,
								spColor
							);
						}
						break;

					// Combo
					case 13: //multi-hit critical
						type = Damage.TYPE.CRIT;
					case 8: // multi-hit damage
					case 9: {
						// multi-hit damage (endure)
						const isMobTarget =
							dstEntity.objecttype === Entity.TYPE_MOB ||
							dstEntity.objecttype === Entity.TYPE_NPC_ABR ||
							dstEntity.objecttype === Entity.TYPE_NPC_BIONIC;

						// DMG_MULTI_HIT*: count hits (1..36) of damage / count
						// each, the client's multi-hit interval (200 ms) apart. On a monster each hit after the first is
						// AM_ATTACKED_MANYTIMES: its own number (MET_NUMBER_HALF) and the running total
						// (MET_NUMBER_TOTAL, the hits so far times the per-hit damage).
						const hits = pkt.count > 0 && pkt.count <= 36 ? pkt.count : 1;
						const perHit = Math.trunc(pkt.damage / hits);
						if (!pkt.leftDamage && perHit > 0) {
							for (let hit = 0; hit < hits; ++hit) {
								const tick = sceneTick + pkt.attackMT + hit * C_MULTIHIT_DELAY;
								if (isMobTarget && hits > 1) {
									Damage.add(
										perHit * (hit + 1),
										dstEntity,
										tick,
										srcWeapon,
										Damage.TYPE.COMBO | (hit + 1 === hits ? Damage.TYPE.COMBO_FINAL : 0),
										spColor
									);
								}
								Damage.add(perHit, target, tick, srcWeapon, type, spColor);
							}
							break;
						}

						// Display combo only if entity is mob and the attack don't miss
						if (
							(dstEntity.objecttype === Entity.TYPE_MOB ||
								dstEntity.objecttype === Entity.TYPE_NPC_ABR ||
								dstEntity.objecttype === Entity.TYPE_NPC_BIONIC) &&
							pkt.damage > 0
						) {
							if (pkt.damage > 1) {
								// Can't divide 1 damage
								Damage.add(
									pkt.damage / 2,
									dstEntity,
									sceneTick + pkt.attackMT,
									srcWeapon,
									Damage.TYPE.COMBO,
									spColor
								);
							}
							if (pkt.leftDamage) {
								Damage.add(
									pkt.damage,
									dstEntity,
									sceneTick + pkt.attackMT + C_MULTIHIT_DELAY / 2,
									srcWeapon,
									Damage.TYPE.COMBO,
									spColor
								);
								Damage.add(
									pkt.damage + pkt.leftDamage,
									dstEntity,
									sceneTick + pkt.attackMT + C_MULTIHIT_DELAY * 1.75,
									srcWeapon,
									Damage.TYPE.COMBO | Damage.TYPE.COMBO_FINAL,
									spColor
								);
							} else {
								Damage.add(
									pkt.damage,
									dstEntity,
									sceneTick + pkt.attackMT + C_MULTIHIT_DELAY,
									srcWeapon,
									Damage.TYPE.COMBO | Damage.TYPE.COMBO_FINAL,
									spColor
								);
							}
						}

						let div = 1;
						if (pkt.damage > 1) {
							// Can't divide 1 damage
							div = 2;
							Damage.add(pkt.damage / div, target, sceneTick + pkt.attackMT, srcWeapon, type, spColor);
						}
						if (pkt.leftDamage) {
							Damage.add(
								pkt.damage / div,
								target,
								sceneTick + pkt.attackMT + C_MULTIHIT_DELAY / 2,
								srcWeapon,
								type,
								spColor
							);
							Damage.add(
								pkt.leftDamage,
								target,
								sceneTick + pkt.attackMT + C_MULTIHIT_DELAY * 1.75,
								srcWeapon,
								type,
								spColor
							);
						} else {
							Damage.add(
								pkt.damage / div,
								target,
								sceneTick + pkt.attackMT + C_MULTIHIT_DELAY,
								srcWeapon,
								type,
								spColor
							);
						}
						break;
					}
					// TODO: lucky miss
					case 11:
						dstEntity.attachments.add({
							frame: 3,
							file: 'msg',
							uid: 'lucky',
							play: true,
							head: true,
							repeat: false
						});
						break;
				}
			}

			// Talk sometime
			maybeTriggerPetHuntingTalk(srcEntity);

			break;
		}
		// Pickup item
		case 1:
			srcEntity.setAction({
				action: srcEntity.ACTION.PICKUP,
				frame: 0,
				repeat: false,
				play: true,
				next: {
					action: srcEntity.ACTION.IDLE,
					frame: 0,
					repeat: true,
					play: true,
					next: false
				}
			});
			if (dstEntity) {
				srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);
			}
			break;

		// Sit Down
		case 2:
			srcEntity.setAction({
				action: srcEntity.ACTION.SIT,
				frame: 0,
				repeat: true,
				play: true
			});
			break;

		// Stand up
		case 3:
			srcEntity.setAction({
				action: srcEntity.ACTION.IDLE,
				frame: 0,
				repeat: true,
				play: true
			});
			break;
	}

	if (pkt?.damage > 0) {
		if (Session.Entity && srcEntity.GID === Session.Entity.GID) {
			// I deal damage
			ChatBox.addText(
				DB.getMessage(1607).replace('%s', dstEntity.display.name).replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.BATTLE
			);
		} else if (Session.Entity && dstEntity.GID === Session.Entity.GID) {
			// I receive damage
			ChatBox.addText(
				DB.getMessage(1605).replace('%s', srcEntity.display.name).replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.BATTLE
			);
		} else if (
			srcEntity.GID === Session.homunId ||
			srcEntity.GID === Session.merId ||
			srcEntity.GID === Session.petId ||
			srcEntity.GID === Session.elemId
		) {
			// My buddy deals damage
			ChatBox.addText(
				DB.getMessage(1608)
					.replace('%s', srcEntity.display.name)
					.replace('%s', dstEntity.display.name)
					.replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.BATTLE
			);
		} else if (
			dstEntity.GID === Session.homunId ||
			dstEntity.GID === Session.merId ||
			dstEntity.GID === Session.petId ||
			dstEntity.GID === Session.elemId
		) {
			// My buddy receives damage
			ChatBox.addText(
				DB.getMessage(1606)
					.replace('%s', dstEntity.display.name)
					.replace('%s', srcEntity.display.name)
					.replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.BATTLE
			);
		} else if (PartyFriends.isGroupMember(srcEntity.display?.name)) {
			// Party member deals damage
			ChatBox.addText(
				DB.getMessage(1608)
					.replace('%s', srcEntity.display.name)
					.replace('%s', dstEntity.display.name)
					.replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.PARTY_BATTLE
			);
		} else if (PartyFriends.isGroupMember(dstEntity.display?.name)) {
			// Party member receives damage
			ChatBox.addText(
				DB.getMessage(1606)
					.replace('%s', dstEntity.display.name)
					.replace('%s', srcEntity.display.name)
					.replace('%d', pkt.damage),
				ChatBox.TYPE.INFO,
				ChatBox.FILTER.PARTY_BATTLE
			);
		}
	}
}

/**
 * Entity say something
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_CHAT
 */
function onEntityTalk(pkt) {
	let type;

	// Remove "pseudo : |00Dialogue
	pkt.msg = DB.translate(pkt.msg.replace(/\: \|\d{2}/, ': '));

	if (ChatRoom.isOpen) {
		ChatRoom.message(pkt.msg);
		return;
	}

	type = ChatBox.TYPE.PUBLIC;
	const entity = EntityManager.get(pkt.GID);

	ChatBox.addText(pkt.msg, type, ChatBox.FILTER.PUBLIC_CHAT, null, false);

	if (entity) {
		pkt.msg = pkt.msg.replace(
			/<ITEMLINK>.*?<\/ITEMLINK>|<ITEML>.*?<\/ITEML>|<ITEM>.*?<\/ITEM>/gi,
			function (match) {
				const tip = tipTagText(match);
				if (tip !== null) {
					return tip;
				}
				return '<' + DB.getItemNameFromLink(match) + '>';
			}
		);

		entity.dialog.set(pkt.msg);

		// Should not happen
		if (entity === Session.Entity) {
			type |= ChatBox.TYPE.SELF;
		} else if (entity.isAdmin) {
			type |= ChatBox.TYPE.ADMIN;
		}
	}
}

/**
 * Entity say something in color (channel system)
 *
 * @param {object} pkt - PACKET.ZC.NPC_CHAT
 */
function onEntityTalkColor(pkt) {
	const color =
		'rgb(' +
		[pkt.color & 0x000000ff, (pkt.color & 0x0000ff00) >> 8, (pkt.color & 0x00ff0000) >> 16].join(',') +
		')'; // bgr to rgb.

	// Remove "pseudo : |00Dialogue"
	pkt.msg = DB.translate(pkt.msg.replace(/\: \|\d{2}/, ': '));

	const entity = EntityManager.get(pkt.accountID);
	if (entity) {
		entity.dialog.set(pkt.msg);
	}
	ChatBox.addText(pkt.msg, ChatBox.TYPE.PUBLIC, ChatBox.FILTER.PUBLIC_CHAT, color);
}

/**
 * Display entity's name
 *
 * @param {object} pkt - PACKET.ZC.ACK_REQNAME
 */
function onEntityIdentity(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		const cName = DB.translate(pkt.CName, { preserveOnMissing: true });
		if (entity.display.name) {
			entity.display.fakename = cName;
		} else {
			entity.display.rawName = pkt.CName;
			entity.display.name = cName;
		}

		if (PACKETVER.value >= 20170208 && pkt.TitleID > 0) {
			const titleText = DB.getTitleString(pkt.TitleID);
			entity.display.title_name = titleText;
		} else {
			entity.display.title_name = '';
		}

		entity.display.party_name = DB.translate(pkt.PName || '', { preserveOnMissing: true });
		entity.display.guild_name = DB.translate(pkt.GName || '', { preserveOnMissing: true });
		entity.display.guild_rank = DB.translate(pkt.RName || '', { preserveOnMissing: true });

		entity.display.load = entity.display.TYPE.COMPLETE;

		if (entity.GUID) {
			Guild.requestGuildEmblem(entity.GUID, entity.GEmblemVer, (image, gif) => {
				entity.setEntityGuildEmblem(image, gif);
				if (Session.mapState.isSiege && entity.GUID !== Session.Entity.GUID) {
					entity.emblem.display = true;
				}
			});
		} else if (pkt.GID) {
			DB.loadGroupEmblem(pkt.GID, image => {
				entity.setEntityGuildEmblem(image);
			});
		} else if (entity.mobtype) {
			DB.loadMobEmblem(entity.mobtype, image => {
				entity.setEntityGuildEmblem(image);
			});
		} else if (entity.clanId) {
			DB.loadClanEmblem(entity.clanId, image => {
				entity.setEntityGuildEmblem(image);
			});
		} else {
			entity.setEntityGuildEmblem(null, null);
		}

		// Update display
		updateEntityStyle(entity);

		if (EntityManager.getOverEntity() === entity) {
			entity.display.add();
		}
	}
}

function updateEntityStyle(entity) {
	entity.display.update(
		entity.objecttype === Entity.TYPE_MOB
			? entity.display.STYLE.MOB
			: entity.objecttype === Entity.TYPE_NPC_ABR
				? entity.display.STYLE.MOB
				: entity.objecttype === Entity.TYPE_NPC_BIONIC
					? entity.display.STYLE.MOB
					: entity.objecttype === Entity.TYPE_DISGUISED
						? entity.display.STYLE.MOB
						: entity.objecttype === Entity.TYPE_NPC
							? entity.display.STYLE.NPC
							: entity.objecttype === Entity.TYPE_NPC2
								? entity.display.STYLE.NPC
								: entity.objecttype === Entity.TYPE_PC && entity.isAdmin
									? entity.display.STYLE.ADMIN
									: entity.display.STYLE.DEFAULT
	);
}

function onTitleChangeAck(pkt) {
	if (pkt.result === 0) {
		const comp = Equipment;
		if (comp && typeof comp.setTitle === 'function') {
			comp.setTitle(pkt.title_id);
		}
	}
}

/**
 * Update entity's life
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_MONSTER_HP
 */
function onEntityLifeUpdate(pkt) {
	EntityManager.storeLife(pkt.AID, { hp: pkt.hp, hp_max: pkt.maxhp });

	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		entity.life.hp = pkt.hp;
		entity.life.hp_max = pkt.maxhp;
		entity.life.update();
		entity.life.display = true;
	}
}

/**
 * Update entity's life (Tiny)
 *
 * @param {object} pkt - PACKET.ZC.HP_INFO_TINY
 */
function onEntityLifeUpdateTiny(pkt) {
	const hp = pkt.hp * 5;
	EntityManager.storeLife(pkt.GID, { hp: hp, hp_max: 100 });

	const entity = EntityManager.get(pkt.GID);
	if (entity) {
		entity.life.hp = hp;
		entity.life.hp_max = 100;
		entity.life.update();
		entity.life.display = true;
	}
}

/**
 * Shows notification effect for quests and events
 *
 * @param {object} pkt - PACKET.ZC.QUEST_NOTIFY_EFFECT
 */
function onEntityQuestNotifyEffect(pkt) {
	const entity = EntityManager.get(pkt.npcID);
	let color = 0;

	// The NPC's minimap marker: one marker an NPC, replaced by the next; quest
	// type n is MAKETYPE_QUEST_MARKER_n, emotion.act action 80 + n (types 0-5) or 93 + n - 6 (6-10)
	if (entity) {
		entity.attachments.remove('quest-marker');
	}
	if (pkt.effect !== 9999 && pkt.effect >= 0 && pkt.effect <= 10) {
		if (entity) {
			entity.attachments.add({
				uid: 'quest-marker',
				frame: pkt.effect < 6 ? 80 + pkt.effect : 93 + pkt.effect - 6,
				file: 'emotion',
				play: true,
				repeat: true,
				depth: 5.0,
				// MET_QUEST_MARKER_*: the owner's position, x - 3 and
				// 20 client units up (a cell is 5 units)
				worldOffset: [-0.6, 0, 4]
			});
		}
	}

	if (pkt.xPos < 0 || pkt.yPos < 0) {
		MiniMap.removeNpcMark(pkt.npcID);
		return;
	}

	switch (pkt.color) {
		case 1:
			// yellow
			color = 0xffff00;
			break;
		case 2:
			// green
			color = 0x00e16a;
			break;
		case 3:
			// purple
			color = 0x800080;
			break;
		case 0:
		default:
			MiniMap.removeNpcMark(pkt.npcID);
			return;
	}

	MiniMap.addNpcMark(pkt.npcID, pkt.xPos, pkt.yPos, color, Infinity);
}

/**
 * Updating entity direction
 *
 * @param {object} pkt - PACKET.ZC.CHANGE_DIRECTION
 */
function onEntityDirectionChange(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		entity.direction = [4, 3, 2, 1, 0, 7, 6, 5][pkt.dir];
		// the client's render.angle, 45 * (dir + 4), not wrapped (Damage.numberDrift)
		entity._facingFromPacket = true;
		entity.headDir = pkt.headDir;
	}
}

/**
 * Update Entity's visual look
 *
 * @param {object} pkt - PACKET.ZC.SPRITE_CHANGE2
 */
function onEntityViewChange(pkt) {
	const entity = EntityManager.get(pkt.GID);

	if (!entity) {
		return;
	}

	switch (pkt.type) {
		case 0:
			if (
				entity.objecttype === Entity.TYPE_EFFECT ||
				entity.objecttype === Entity.TYPE_UNIT ||
				entity.objecttype === Entity.TYPE_TRAP
			) {
				// the same unit again (a snared Ankle Snare): keep it, a new one would undo onSkillUnitUpdate
				if (entity.skillUnitId === pkt.value) {
					break;
				}
				EffectManager.spamSkillZone(
					pkt.value,
					entity.position[0],
					entity.position[1],
					pkt.GID,
					entity.creatorGID
				);
			} else {
				// Don't override job visuals if transformation is active
				if (entity._job_transform || entity._monster_transform || entity._active_monster_transform) {
					entity._job = pkt.value;
				} else {
					entity.job = pkt.value;
				}
				if (entity === Session.Entity) {
					//Interchange UI depending on Job
					if (PACKETVER.value >= 20200520) {
						BasicInfo.remove();
						BasicInfo.selectUIVersionWithJob(DB.getJobClass(entity._job));
						BasicInfo.prepare();
						BasicInfo.update('blvl', Session.Entity.clevel);
						BasicInfo.update('jlvl', Session.Entity.joblevel);
						BasicInfo.update('zeny', Session.Entity.money);
						BasicInfo.update('name', Session.Entity.display.name);
						BasicInfo.update('bexp', BasicInfo.base_exp, BasicInfo.base_exp_next);
						BasicInfo.append();
					}
					// Update UI for all client versions: the character's own job, not a mount's look (the job setter maps
					// MountTable / AllMountTable looks back to it), as the client reads the job it displays
					BasicInfo.update('job', entity._job);
				}
				entity.aura.load(EffectManager);
			}
			break;

		case 1:
			entity.head = pkt.value;
			break;

		case 2:
			// In packet PACKET.ZC.SPRITE_CHANGE2, weapon and shield values are
			// stored in a long value (uint16 and uint16 in uint32)
			// source: https://github.com/rathena/rathena/blob/master/src/map/clif.c#L3162
			if (pkt instanceof PACKET.ZC.SPRITE_CHANGE2) {
				const resolved = resolveEntityWeapons(
					pkt.value,
					pkt.value2,
					entity,
					Session.Entity,
					Inventory,
					Equipment
				);
				entity.weapon = resolved.weapon;
				entity.shield = resolved.shield;
			} else {
				const resolved = resolveEntityWeapons(
					pkt.value,
					pkt.value2 !== undefined ? pkt.value2 : entity.shield,
					entity,
					Session.Entity,
					Inventory,
					Equipment
				);
				entity.weapon = resolved.weapon;
				entity.shield = resolved.shield;
			}

			// load self aura
			entity.aura.load(EffectManager);

			if (entity.falcon) {
				ensureCompanionEntity(entity, 'falcon');
			}
			if (entity.wug) {
				ensureCompanionEntity(entity, 'wug');
			}
			break;

		case 3:
			entity.accessory = pkt.value;
			break;
		case 4:
			entity.accessory2 = pkt.value;
			break;
		case 5:
			entity.accessory3 = pkt.value;
			break;
		case 6:
			entity.headpalette = pkt.value;
			break;
		case 7:
			entity.bodypalette = pkt.value;
			break;
		case 8:
			{
				const resolved = resolveEntityWeapons(
					entity.weapon,
					pkt.value,
					entity,
					Session.Entity,
					Inventory,
					Equipment
				);
				entity.weapon = resolved.weapon;
				entity.shield = resolved.shield;
			}
			break;
		case 9:
			break; // LOOK_SHOES ??
		case 10:
			break; // LOOK_BODY ??
		case 11:
			break; // LOOK_RESET_COSTUMES (Makes all headgear sprites on player vanish when activated.)
		case 12:
			entity.robe = pkt.value;
			break;
		case 13:
			entity.body = pkt.value;
			// Refresh bird/wolf sprites on costume body change (as the client does)
			if (entity.falcon && entity.effectState & StatusState.EffectState.FALCON) {
				ensureCompanionEntity(entity, 'falcon');
			}
			if (entity.wug && entity.effectState & StatusState.EffectState.WUG) {
				ensureCompanionEntity(entity, 'wug');
			}
			break; // LOOK_BODY2
		case 14:
			break; // LOOK_FLOOR ??
	}
}

/**
 * Update NPC's visual look
 *
 * @param {object} pkt - PACKET.ZC.NPCSPRITE_CHANGE
 */
function onNPCViewChange(pkt) {
	const entity = EntityManager.get(pkt.GID);

	// Type is fixed 1 and no other values. No need to do anything with it
	if (entity) {
		entity.job = pkt.value;
	}
}

/**
 * Entity use skill on another entity (no damage : heal, boost, etc.)
 *
 * @param {object} pkt - PACKET.ZC.USE_SKILL
 */
function onEntityUseSkill(pkt) {
	const srcEntity = EntityManager.get(pkt.srcAID);
	const dstEntity = EntityManager.get(pkt.targetAID);

	// Don't display skill names for mobs and hiding skills
	if (
		srcEntity &&
		(srcEntity.objecttype === Entity.TYPE_PC ||
			srcEntity.objecttype === Entity.TYPE_DISGUISED ||
			srcEntity.objecttype === Entity.TYPE_PET ||
			srcEntity.objecttype === Entity.TYPE_HOM ||
			srcEntity.objecttype === Entity.TYPE_MERC ||
			srcEntity.objecttype === Entity.TYPE_ELEM)
	) {
		if (!SkillNameDisplayExclude.includes(pkt.SKID)) {
			srcEntity.dialog.set(
				((SkillInfo[pkt.SKID] && SkillInfo[pkt.SKID].SkillName) || 'Unknown Skill') + ' !!',
				'white'
			);
		}
	}

	//Action handling
	if (srcEntity) {
		// the skill's motion: the cast's lock-on circle goes (deleteMagicTarget)
		deleteMagicTarget(srcEntity);
		// ZC_USE_SKILL sets the caster's state: the hits that follow (a self skill's splash) wait for its motion
		SkillDamage.skillUseMotion(pkt.SKID, srcEntity);
		// a player's state from it: ST_STAND (0) stands the caster (Reflect Shield, Defender, Steel Body...), -1
		// leaves its action alone; the others play roBrowser's skill actions
		const useState = srcEntity.objecttype === Entity.TYPE_PC ? SkillDamage.skillUseState(pkt.SKID) : undefined;
		if (srcEntity.action === srcEntity.ACTION.DIE || srcEntity.action === srcEntity.ACTION.SIT || useState === -1) {
			// nothing
		} else if (useState === 0) {
			// ST_STAND: out of an attack, a hit or a cast, the ready-to-fight action; a
			// standing caster stays as it is and a walking one walks on
			if (srcEntity.action !== srcEntity.ACTION.WALK && srcEntity.action !== srcEntity.ACTION.IDLE) {
				srcEntity.setAction({ action: srcEntity.ACTION.READYFIGHT, frame: 0, repeat: true, play: true });
			}
		} else if (useState === ST_DANCE || useState === ST_SING) {
			// the songs and dances: the frame sequence (SKILL 1-3 every 10 ticks, a dance back and
			// forth), not an action played at its own speed
			const pose = statePose(useState, srcEntity._job);
			srcEntity.setAction({
				action: srcEntity.ACTION[pose.action],
				frame: pose.frames[0],
				repeat: false,
				play: true,
				next: false,
				sequence: { frames: pose.frames, interval: pose.interval, loop: pose.loop }
			});
		} else {
			if (pkt.SKID in SkillActionTable) {
				const action = SkillActionTable[pkt.SKID];
				if (action) {
					srcEntity.setAction(action(srcEntity, getSceneTick(), pkt));
				}
			} else if (!playSkillClassPose(srcEntity, pkt.SKID)) {
				srcEntity.setAction(defaultSkillAction(srcEntity, pkt));
			}
		}
	}

	if (dstEntity) {
		if (srcEntity && dstEntity !== srcEntity) {
			srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);
		}

		// As the client does for HT_SPRINGTRAP
		if (pkt.SKID === SkillId.HT_SPRINGTRAP && srcEntity && srcEntity.falcon) {
			srcEntity.falcon.triggerCompanionAttack(
				dstEntity.position[0],
				dstEntity.position[1],
				dstEntity.position[2]
			);
		}

		// In healing skill, the level parameter stored the healed value
		if (pkt.SKID === SkillId.AL_HEAL || pkt.SKID === SkillId.AB_HIGHNESSHEAL || pkt.SKID === SkillId.AB_CHEAL) {
			Damage.add(pkt.level, dstEntity, getSceneTick(), null, Damage.TYPE.HEAL);
			// the client's heal effect plays its own wave (a RagEffect); this one is the SkillEffect rows'
			if (!SkillDamage.handlesSkill(pkt.SKID)) {
				Sound.playPosition('_heal_effect.wav', dstEntity.position);
			}
		}

		// Steal Coin zeny
		if (pkt.SKID === SkillId.RG_STEALCOIN) {
			ChatBox.addText('You got ' + pkt.level + ' zeny.', ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);
		}

		// ZC_USE_SKILL's TK_SEVENWIND case draws it when the client's code does (SkillDamage.handlesSkill)
		if (pkt.SKID === SkillId.TK_SEVENWIND && !SkillDamage.handlesSkill(pkt.SKID)) {
			if (pkt.level) {
				const EF_Init_Par = {
					effectId: EffectConst.EF_BEGINASURA1 + pkt.level - 1,
					ownerAID: dstEntity.GID
				};

				EffectManager.spam(EF_Init_Par);
			}
		}

		// a skill whose effects are the client's own code (SkillDamage.handlesSkill): the client's case or
		// its skill action draws them below, not the SkillEffect rows
		if (!SkillDamage.handlesSkill(pkt.SKID)) {
			EffectManager.spamSkill(pkt.SKID, pkt.targetAID, null, null, pkt.srcAID);

			if (pkt.result == 1) {
				EffectManager.spamSkillSuccess(pkt.SKID, pkt.targetAID, null, pkt.srcAID, pkt.level);
			}
		}
	}

	// The client's effect switch for a skill use: its own cases, else LaunchLuaSkillEffect and
	// the skill effect handler, the effects the client turns toward the target on screen (Sonic Claw's wave,
	// Dragonic Pierce's stroke; SkillActions.receiveSkillUse). The whole switch
	// follows the client's `if (!result) return;`: a failed use (Strip Shadow on a target with nothing to
	// strip) draws nothing
	if (pkt.result) {
		bindRagEffects(EffectManager);
		SkillActions.receiveSkillUse(pkt.SKID, pkt.level, srcEntity, dstEntity || null, pkt.targetAID);
	}
}

/**
 * Entity just finish casting a skill to position
 *
 * @param {object} pkt - PACKET.ZC.SKILL_ENTRY
 */
function onSkillAppear(pkt) {
	// ZC_SKILL_ENTRY2 (Graffiti) carries the caster's text
	EffectManager.spamSkillZone(pkt.job, pkt.xPos, pkt.yPos, pkt.AID, pkt.creatorAID, pkt.level, pkt.range, pkt.msg);
}

/**
 * A trap caught something (Ankle Snare): its model plays once
 *
 * @param {object} pkt - PACKET.ZC.SKILL_UPDATE
 */
function onSkillUnitUpdate(pkt) {
	EffectManager.playUnitModel(pkt.AID, getSceneTick());
}

/**
 * Remove a skill from screen
 *
 * @param {object} pkt - PACKET.ZC.SKILL_DISAPPEAR
 */
function onSkillDisapear(pkt) {
	EffectManager.spamSkillZoneEnd(pkt.AID);
	EffectManager.releaseClientEffects(pkt.AID);
	EffectManager.remove(null, pkt.AID);
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		entity.remove();
	}
}

/**
 * Entity use skill on another entity with damage
 *
 * @param {object} pkt - PACKET.ZC.NOTIFY_SKILL
 */
function onEntityUseSkillToAttack(pkt) {
	const SkillAction = {}; //Corresponds to e_damage_type in clif.hpp
	SkillAction.NORMAL = 0; /// damage [ damage: total damage, div: amount of hits, damage2: assassin dual-wield damage ]
	SkillAction.PICKUP_ITEM = 1; /// pick up item
	SkillAction.SIT_DOWN = 2; /// sit down
	SkillAction.STAND_UP = 3; /// stand up
	SkillAction.ENDURE = 4; /// damage (endure)
	SkillAction.SPLASH = 5; /// (splash?)
	SkillAction.SKILL = 6; /// (skill?)
	SkillAction.REPEAT = 7; /// (repeat damage?)
	SkillAction.MULTI_HIT = 8; /// multi-hit damage
	SkillAction.MULTI_HIT_ENDURE = 9; /// multi-hit damage (endure)
	SkillAction.CRITICAL = 10; /// critical hit
	SkillAction.LUCY_DODGE = 11; /// lucky dodge
	SkillAction.TOUCH = 12; /// (touch skill?)
	SkillAction.MULTI_HIT_CRITICAL = 13; /// multi-hit critical

	// a skill unit's entity (EffectManager.spamSkillZone) is no actor: the client finds no source actor for it
	// (GetGameActorByAID) and sends the unit its AM_SKILL (GetSkillByAID, SkillDamage.unitSkillMessage)
	const sourceEntity = EntityManager.get(pkt.AID);
	const srcEntity = sourceEntity && sourceEntity.skillUnitId === undefined ? sourceEntity : null;
	const dstEntity = EntityManager.get(pkt.targetID);
	let srcWeapon;

	// As the client does for the skill message
	if (typeof pkt.count !== 'number' || pkt.count <= 0 || pkt.count > 36) {
		pkt.count = 1;
	}
	// the packet's own attackMT for the client's ProcessSkillMessage: 0 leaves the caster's motion unscaled
	// (setting an action skips a 0 product)
	const packetAttackMT = pkt.attackMT;

	if (srcEntity) {
		const rawAttackMT = typeof pkt.attackMT === 'number' && pkt.attackMT > 0 ? pkt.attackMT : AVG_ATTACK_SPEED;
		srcEntity.attack_speed = rawAttackMT;

		srcWeapon = 0;
		if (srcEntity.weapon) {
			srcWeapon = srcEntity.weapon;
		}

		// Don't display skill names for
		//  - hiding skills
		//  - non-player or player owned entity
		//  - skill level < 0
		//  - skill ID < 0
		if (
			!SkillNameDisplayExclude.includes(pkt.SKID) &&
			(srcEntity.objecttype === Entity.TYPE_PC ||
				srcEntity.objecttype === Entity.TYPE_DISGUISED ||
				srcEntity.objecttype === Entity.TYPE_PET ||
				srcEntity.objecttype === Entity.TYPE_HOM ||
				srcEntity.objecttype === Entity.TYPE_MERC ||
				srcEntity.objecttype === Entity.TYPE_ELEM) &&
			!(pkt.level < 0) &&
			!(pkt.SKID < 0)
		) {
			srcEntity.dialog.set(((SkillInfo[pkt.SKID] && SkillInfo[pkt.SKID].SkillName) || 'Unknown Skill') + ' !!');
		}

		//Action handling (the skill's motion: the cast's lock-on circle goes, deleteMagicTarget)
		deleteMagicTarget(srcEntity);
		if (dstEntity && dstEntity !== srcEntity) {
			srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);
		} else if (typeof pkt.xPos === 'number' && typeof pkt.yPos === 'number' && (pkt.xPos || pkt.yPos)) {
			srcEntity.faceTo(pkt.xPos, pkt.yPos);
		}

		// As the client does for the skill message:
		// Apply attackMT motion scaling only when we actually invoke setAction (avoiding leaks on DIE/SIT/null action).
		const isSplashStartMark =
			pkt.action === SkillAction.SPLASH &&
			(pkt.SKID === SkillId.SC_STARTMARK || pkt.SKID === SkillId.NPC_FATALMENACE);

		let startedSkillAction = false;
		if (srcEntity.action !== srcEntity.ACTION.DIE && srcEntity.action !== srcEntity.ACTION.SIT) {
			let actionOption = null;
			if (pkt.SKID in SkillActionTable) {
				const action = SkillActionTable[pkt.SKID];
				if (action) {
					actionOption = action(srcEntity, getSceneTick(), pkt);
				}
			} else if (playSkillClassPose(srcEntity, pkt.SKID)) {
				startedSkillAction = true;
			} else {
				actionOption = defaultSkillAction(srcEntity, pkt);
			}

			if (actionOption) {
				if (!isSplashStartMark && !KEEP_SKILL_ATTACK_SPEED.has(pkt.SKID) && !actionOption.delay) {
					if (typeof srcEntity.setModifyFactorOfMotionSpeed === 'function') {
						srcEntity.setModifyFactorOfMotionSpeed(rawAttackMT);
					}
				}
				srcEntity.setAction(actionOption);
				startedSkillAction = true;
			}

			if (isSplashStartMark && typeof srcEntity.setAnimationSpeed === 'function') {
				srcEntity.setAnimationSpeed((rawAttackMT / AVG_ATTACK_SPEED) * 4.0);
			}

			//Pet Talk
			maybeTriggerPetHuntingTalk(srcEntity);
		}

		// Compute hit impact delay as the desktop client does:
		// delay = floor(attackMotion * render.speed * 24.0) + arrow flight (for bow attack-pose skills) + monster bonus
		const renderSpeed =
			typeof srcEntity.getActiveRenderSpeed === 'function'
				? srcEntity.getActiveRenderSpeed()
				: Math.min(rawAttackMT, AVG_ATTACK_SPEED) / AVG_ATTACK_SPEED;
		if (srcEntity.objecttype === Entity.TYPE_PC) {
			const isAttackPose =
				srcEntity.action === srcEntity.ACTION.ATTACK ||
				srcEntity.action === srcEntity.ACTION.ATTACK1 ||
				srcEntity.action === srcEntity.ACTION.ATTACK2 ||
				srcEntity.action === srcEntity.ACTION.ATTACK3;
			let attackMotion = isAttackPose
				? DB.getPCAttackMotion(
						srcEntity._job,
						srcEntity._sex,
						srcEntity.weapon,
						DB.isSecondaryAttackMode(srcEntity._job, srcEntity._sex, srcEntity.weapon)
					)
				: 6.0; // ST_SKILL sets attackMotion = 6.0f , as the client does
			if (isAttackPose) {
				// Clamp impact frame within sliced attack poses (e.g. Monk/Champion/Sura/Doram combos)
				// so the first hit always lands before the slice finishes and returns to READYFIGHT.
				const sliceLength =
					srcEntity.animation &&
					typeof srcEntity.animation.length === 'number' &&
					srcEntity.animation.length > 0
						? srcEntity.animation.length
						: 0;
				if (sliceLength > 0) {
					attackMotion = Math.min(attackMotion, Math.max(sliceLength - 1, 0));
				}
			}
			if (isAttackPose && DB.isBow(DB.getWeaponType(srcEntity.weapon, true))) {
				// As ST_ATTACK does in the client: adds 8.0f / render.speed (+192ms)
				// even when arrow visual is suppressed (e.g. SC_TRIANGLESHOT).
				pkt.attackMT = Math.floor(bowAttackTiming(attackMotion, renderSpeed).hitMs);
			} else {
				pkt.attackMT = Math.floor(attackMotion * renderSpeed * ACT_TICK_MS);
			}
		} else {
			// Only derive ACT hit timing when the packet actually started a supported attack/skill action;
			// unmapped monster skills whose ACTION.SKILL === -1 fall back to IDLE must preserve rawAttackMT.
			const A = srcEntity.ACTION;
			const isSupportedAttackOrSkill =
				startedSkillAction &&
				srcEntity.action !== -1 &&
				(srcEntity.action === A.ATTACK ||
					srcEntity.action === A.ATTACK1 ||
					srcEntity.action === A.ATTACK2 ||
					srcEntity.action === A.ATTACK3 ||
					srcEntity.action === A.SKILL);
			const mobMotion =
				isSupportedAttackOrSkill && typeof srcEntity.getAttackMotionFrame === 'function'
					? srcEntity.getAttackMotionFrame()
					: -1;
			pkt.attackMT =
				mobMotion >= 0
					? Math.floor(mobMotion * renderSpeed * ACT_TICK_MS) +
						getMonsterAttackDelayBonus(srcEntity.job, true)
					: rawAttackMT + getMonsterAttackDelayBonus(srcEntity.job, true);
		}

		if (srcEntity.falcon && dstEntity) {
			// As the client's falcon attack skill check does
			if (
				pkt.SKID == SkillId.HT_BLITZBEAT ||
				pkt.SKID == SkillId.SN_FALCONASSAULT ||
				pkt.SKID == SkillId.WH_HAWKRUSH ||
				pkt.SKID == SkillId.WH_HAWKBOOMERANG ||
				pkt.SKID == SkillId.WH_WILD_WALK
			) {
				srcEntity.falcon.triggerCompanionAttack(
					dstEntity.position[0],
					dstEntity.position[1],
					dstEntity.position[2]
				);
			}
		}

		if (srcEntity.wug && dstEntity) {
			// As the client's wug attack skill check does
			if (pkt.SKID == SkillId.RA_WUGSTRIKE || pkt.SKID == SkillId.RA_WUGBITE) {
				srcEntity.wug.triggerCompanionAttack(dstEntity.position[0], dstEntity.position[1]);
			}
		}
	}

	// the damage numbers of a skill the client's own code plays: shown as its damage messages land (below)
	let clientDamage = null;
	// the hits the client sends as AM_WILL_BE_ATTACKED2 (ProcessSkillMessage: Knuckle Arrow...): the blue burst, below
	let clientBlue = false;

	if (dstEntity) {
		const target = pkt.damage ? dstEntity : srcEntity;

		if (pkt.damage && target && !(srcEntity == dstEntity && pkt.action == SkillAction.SKILL)) {
			// Will be hit actions
			onEntityWillBeHitSub(pkt, dstEntity);

			// a skill unit's hits (no actor has the source's AID: the client sends them itself) always carry the running
			// total (AM_WILL_BE_ATTACKED with it: AM_ATTACKED_MANYTIMES), one hit included; an actor's only past one hit
			const isCombo =
				target.objecttype !== Entity.TYPE_PC &&
				(pkt.count > 1 || (!srcEntity && SkillDamage.handlesSkill(pkt.SKID)));
			const isBlueCombo = SkillBlueCombo.includes(pkt.SKID);

			// the client's own code draws the skill's hits (the actor's skill message, or a skill unit's
			// message when no actor has the source's AID, below)
			const clientHits = SkillDamage.handlesSkill(pkt.SKID);

			const addDamage = function (i, startTick) {
				if (pkt.damage && !clientHits) {
					// Only if hits
					EffectManager.spamSkillHit(pkt.SKID, pkt.targetID, startTick, pkt.AID, i);
				}

				if (!isCombo && (isBlueCombo || clientBlue)) {
					// Blue 'crit' non-combo EG: Rampage Blaster that hits
					Damage.add(
						pkt.damage / pkt.count,
						target,
						startTick,
						srcWeapon,
						Damage.TYPE.COMBO_B | (i + 1 === pkt.count ? Damage.TYPE.COMBO_FINAL : 0)
					);
				} else if (!(isCombo && clientBlue)) {
					// AM_ATTACKED_MANYTIMES2 over a monster-class target is the blue burst and the running
					// total only: no number of its own for each hit (Solar Burst)
					Damage.add(pkt.damage / pkt.count, target, startTick, srcWeapon); // Normal
				}

				// Only display combo if the target is not entity and
				// there are multiple attacks and actually hits
				if (isCombo) {
					Damage.add(
						(pkt.damage / pkt.count) * (i + 1),
						target,
						startTick,
						srcWeapon,
						(isBlueCombo || clientBlue ? Damage.TYPE.COMBO_B : Damage.TYPE.COMBO) |
							(i + 1 === pkt.count ? Damage.TYPE.COMBO_FINAL : 0)
					);
				}
			};

			const sceneTick = getSceneTick();
			for (let i = 0; i < pkt.count; ++i) {
				if (!clientHits) {
					EffectManager.spamSkillBeforeHit(pkt.SKID, pkt.targetID, sceneTick + C_MULTIHIT_DELAY * i, pkt.AID);
				}
			}
			if (clientHits) {
				clientDamage = addDamage;
			} else {
				for (let i = 0; i < pkt.count; ++i) {
					addDamage(i, sceneTick + pkt.attackMT + C_MULTIHIT_DELAY * i);
				}
			}

			// An actor's AM_ATTACKED: the skill's damage handling as each hit lands
			if (srcEntity && !clientHits && SkillActions.HANDLED.damage.includes(pkt.SKID)) {
				const scheduleDamage = (callback, delay) =>
					Session.isReplay ? Events.setSceneTimeout(callback, delay) : Events.setTimeout(callback, delay);
				for (let i = 0; i < pkt.count; ++i) {
					scheduleDamage(
						() => {
							bindRagEffects(EffectManager);
							SkillActions.onSkillDamage(pkt.SKID, srcEntity, dstEntity, i);
						},
						pkt.attackMT + C_MULTIHIT_DELAY * i
					);
				}
			}
		} else if (typeof pkt.xPos === 'number' && typeof pkt.yPos === 'number' && (pkt.xPos !== 0 || pkt.yPos !== 0)) {
			// Knockback with 0 damage: still queue position destination on impact
			const pushedEntity = dstEntity || srcEntity;
			if (pushedEntity) {
				pushedEntity.queueDamage({
					time: Session.getReplayNow() + (pkt.attackMT || 0),
					damage: 0,
					isEndure: true,
					cellX: pkt.xPos,
					cellY: pkt.yPos
				});
			}
		}
	}

	// The skill notify packet: the skill's hit handling as the packet arrives
	if (srcEntity && SkillActions.HANDLED.hit.includes(pkt.SKID)) {
		bindRagEffects(EffectManager);
		SkillActions.onSkillHit(pkt.SKID, srcEntity, dstEntity || null);
	}
	// then its own switch, for a target in view
	if (dstEntity && SkillActions.HANDLED.notify.includes(pkt.SKID)) {
		bindRagEffects(EffectManager);
		SkillActions.onNotifySkill(pkt.SKID, pkt.level, srcEntity || null, dstEntity);
	}

	// The skill message (the caster's AM_SKILL), converted: the effect launched toward the target and
	// each hit's effects as it lands (OnSkillDamage included), in place of the rows below
	const clientSkill = SkillDamage.handlesSkill(pkt.SKID);
	const skillSceneTick = getSceneTick();
	if (clientSkill) {
		bindRagEffects(EffectManager);
		const schedule = (callback, delay) =>
			Session.isReplay ? Events.setSceneTimeout(callback, delay) : Events.setTimeout(callback, delay);
		let hitDelays = null;
		if (srcEntity) {
			hitDelays = SkillDamage.processSkillMessage(
				{ ...pkt, attackMT: packetAttackMT },
				srcEntity,
				dstEntity || null,
				schedule
			);
			// AM_ATTACKED_MANYTIMES2's blue burst: a monster-class target only (a player's is a plain number)
			if (hitDelays && hitDelays.blue && dstEntity && dstEntity.objecttype !== Entity.TYPE_PC) {
				clientBlue = true;
			}
		} else {
			// the source is a skill unit (the client looks it up by its AID): its AM_SKILL
			SkillDamage.unitSkillMessage(pkt, dstEntity || null, schedule);
			// ... which plays the unit's trap model once
			EffectManager.playUnitModel(pkt.AID, skillSceneTick);
		}
		// The client shows a hit's number as its damage message lands (attackMotion × render.speed × 24 ms after,
		// not the packet's attackMT); hits past the messages keep roBrowser's spacing
		if (clientDamage) {
			const first = hitDelays && hitDelays.length ? hitDelays : [pkt.attackMT];
			for (let i = 0; i < pkt.count; ++i) {
				const delay =
					i < first.length ? first[i] : first[first.length - 1] + C_MULTIHIT_DELAY * (i - first.length + 1);
				clientDamage(i, skillSceneTick + delay);
			}
		}
	}

	// Effects the official client plays as each damage packet arrives
	if (!clientSkill) {
		EffectManager.spamSkillDamage(pkt.SKID, pkt.targetID, skillSceneTick, pkt.AID, undefined, pkt.count);
	}
	// the caster's own effect (the skill action's effect): an actor's AM_SKILL, none for a skill unit's
	if (srcEntity) {
		EffectManager.spamSkillMotion(
			pkt.SKID,
			pkt.AID,
			pkt.targetID,
			Renderer.tick,
			pkt.action,
			pkt.level,
			!!dstEntity
		);
	}

	if (srcEntity && dstEntity && pkt.action != SkillAction.SPLASH && !clientSkill) {
		// && pkt.action != SkillAction.MULTI_HIT
		EffectManager.spamSkillRelease(pkt.SKID, pkt.targetID, skillSceneTick, pkt.AID);
		EffectManager.spamSkill(pkt.SKID, pkt.targetID, null, skillSceneTick + pkt.attackMT, pkt.AID);
	}
}

/**
 * Cast a skill to someone
 * @param {object} pkt - pkt PACKET.ZC.USESKILL_ACK
 */
function onEntityCastSkill(pkt) {
	// property:
	//     0 = Yellow cast aura
	//     1 = Water elemental cast aura
	//     2 = Earth elemental cast aura
	//     3 = Fire elemental cast aura
	//     4 = Wind elemental cast aura
	//     5 = Poison elemental cast aura
	//     6 = Holy elemental cast aura
	//     7 = Shadow/Dark elemental cast aura
	//     8 = Ghost elemental cast aura (same as 6?)
	//     9 = Undead elemental cast aura
	// is disposable:
	//     0 = yellow chat text "[src name] will use skill [skill name]."
	//     1 = no text

	const srcEntity = EntityManager.get(pkt.AID);
	const dstEntity = EntityManager.get(pkt.targetID);

	if (!srcEntity) {
		return;
	}

	let hideCastBar = false;
	let hideCastAura = false;
	let isPlay = true;
	let next = {
		action: srcEntity.ACTION.READYFIGHT,
		frame: 0,
		repeat: true,
		play: true,
		next: false
	};

	if (pkt.delayTime) {
		// the cast's state: ST_BEGIN_SKILL plays it as an action, which leaves attackMotion -1, so a skill
		// whose state only sets a frame sequence (Thundering Cannon's 57) then hits at once; a class's own cast motion
		// (the Shinkiro casts' 55) keeps the one before (SkillDamage.playerSkillMotion)
		const castMotion = SkillDamage.castAttackMotion(pkt.SKID);
		if (castMotion !== undefined) {
			srcEntity.attackMotionState = castMotion;
			srcEntity.attackMotionSpeed = undefined;
			srcEntity.attackMotionUntil = undefined;
		}
		// Check if cast bar needs to be hidden
		hideCastBar = pkt.SKID in SkillEffect && SkillEffect[pkt.SKID].hideCastBar;

		if (!hideCastBar) {
			srcEntity.cast.set(pkt.delayTime);
		}
		isPlay = false;
		next = false;
	}

	// the cast's state (SetState to the skill action's motion): ST_STAND (0) keeps the
	// caster standing (Chase Walk, Preserve, Blessing...), -1 leaves its action alone
	const castState = pkt.delayTime ? SkillDamage.castState(pkt.SKID) : 8;

	if (srcEntity.objecttype === Entity.TYPE_PC && castState !== -1) {
		//monsters don't use ACTION.SKILL animation

		// the other states' pose (ST_ATTACK, ST_PICKUP, ST_THROW2's crouch, ST_READYSHOT's
		// drawn bow, ST_DANCE...): their sprite action and frame schedule (StatePose)
		const pose = castState !== 0 && castState !== 8 ? statePose(castState, srcEntity._job) : undefined;

		// The actor's skill state: Brandish Spear and the Bowling Bashes freeze the caster's motion
		// for the cast (isMotionFreezed until freezeEndTick), so the attack's first frame holds until it lands
		const freeze = pkt.delayTime > 0 && FREEZE_ON_CAST.has(pkt.SKID);

		if (pose) {
			srcEntity.setAction({
				action: poseAction(srcEntity, pose),
				frame: pose.frames ? pose.frames[0] : 0,
				repeat: false,
				play: !freeze,
				next: false,
				sequence: pose.frames ? { frames: pose.frames, interval: pose.interval, loop: pose.loop } : false
			});
			// a skill class's cast pose (states 60-81) ends at its deadline too; the cast bar runs on
			readyAtDeadline(srcEntity, pose);
			if (freeze) {
				const frozenAction = srcEntity.action;
				const frozenTick = srcEntity.animation.tick;
				setTimeout(() => {
					if (srcEntity.action === frozenAction && srcEntity.animation.tick === frozenTick) {
						srcEntity.animation.play = true;
					}
				}, pkt.delayTime);
			}
		} else {
			const action =
				castState === 0 ? 'READYFIGHT' : (SkillInfo[pkt.SKID] && SkillInfo[pkt.SKID].ActionType) || 'SKILL';

			srcEntity.setAction({
				action: srcEntity.ACTION[action],
				frame: 0,
				repeat: castState === 0,
				play: castState === 0 ? true : isPlay,
				next: castState === 0 ? false : next
			});
		}

		if (pkt.delayTime && CAST_FRAME_SEQUENCE[pkt.SKID]) {
			srcEntity.setAction({
				action: srcEntity.ACTION[CAST_FRAME_SEQUENCE[pkt.SKID]],
				frame: 0,
				repeat: false,
				play: false,
				next: false
			});
		}

		// Record the active cast pose so failure (ZC_ACK_TOUSESKILL) and cancel (ZC_DISPEL) can reset
		// non-SKILL cast poses such as ST_PICKUP for Hunter traps (HT_LANDMINE, HT_BLASTMINE, etc.).
		if (castState !== 0 && pkt.delayTime) {
			srcEntity._castPose = {
				action: srcEntity.action,
				tick: srcEntity.animation.tick
			};
		} else {
			srcEntity._castPose = null;
		}

		// ST_BEGIN_SKILL (and other cast poses such as ST_PICKUP) ends in ST_STAND when the cast gauge runs out
		// or the cast is dispelled with no result to take over (AM_DELETE_SKILL_RECHARGEGAGE, then the dispel received):
		// a cast the server answers with nothing (a failed Tarot Card or trap) does not hold the pose
		const cast = srcEntity.cast;
		if (castState !== 0 && pkt.delayTime && !hideCastBar && (!cast.onComplete || cast.onComplete.castStand)) {
			const castAction = srcEntity.action;
			const castTick = srcEntity.animation.tick;
			const castStand = function () {
				if (srcEntity.action === castAction && srcEntity.animation.tick === castTick) {
					srcEntity._castPose = null;
					// ST_STAND out of ST_BEGIN_SKILL: the stand, the ready-to-fight action
					srcEntity.setAction({ action: srcEntity.ACTION.READYFIGHT, frame: 0, repeat: true, play: true });
				}
			};
			castStand.castStand = true;
			cast.onComplete = castStand;
		}
	}

	if (srcEntity === Session.Entity) {
		Session.Entity.isCastingSkill = true;
		Session.Entity.lastSKID = pkt.SKID;
	}

	// Hardcoded version of Auto Counter casting bar
	// It's dont gey any delayTime so we need to handle it diffrent:
	// if the monster hit us then PACKET_ZC_DISPEL is received (to force cast bar to cancel)
	// if not it's end by itself (on kRO Renewal you can move during AC to cancel it but it's not implemented on privates yet)
	if (pkt.SKID == SkillId.KN_AUTOCOUNTER) {
		srcEntity.cast.set(1000);
		if (srcEntity === Session.Entity) {
			Session.underAutoCounter = true;
		}
	}

	// Only mob to don't display skill name ?
	if (
		srcEntity.objecttype === Entity.TYPE_PC ||
		srcEntity.objecttype === Entity.TYPE_DISGUISED ||
		srcEntity.objecttype === Entity.TYPE_PET ||
		srcEntity.objecttype === Entity.TYPE_HOM ||
		srcEntity.objecttype === Entity.TYPE_MERC ||
		srcEntity.objecttype === Entity.TYPE_ELEM
	) {
		if (!SkillNameDisplayExclude.includes(pkt.SKID)) {
			srcEntity.dialog.set(
				((SkillInfo[pkt.SKID] && SkillInfo[pkt.SKID].SkillName) || 'Unknown Skill') + ' !!',
				'white'
			);
		}
	}

	//Spells like Bash, Hide, Double Strafe etc. has special casting effect
	EffectManager.spamSkillCast(pkt.SKID, pkt.AID, null, pkt.targetID, pkt.delayTime);

	// The skill's own effects on the caster (or the target cell) for the cast time
	if (pkt.delayTime && SkillActions.HANDLED.cast.includes(pkt.SKID)) {
		bindRagEffects(EffectManager);
		const cell = pkt.xPos || pkt.yPos ? [pkt.xPos, pkt.yPos, Altitude.getCellHeight(pkt.xPos, pkt.yPos)] : null;
		SkillActions.onSkillCast(pkt.SKID, pkt.delayTime, srcEntity, cell);
	}

	// the cast effects' first step, for any cast with a cast time: the ground skill cast with the
	// target actor (Glacier Shard's mark on it); on a cell there is none and it draws nothing
	if (pkt.delayTime && SkillActions.HANDLED.groundCast.includes(pkt.SKID)) {
		bindRagEffects(EffectManager);
		SkillActions.onGroundSkillCast(pkt.SKID, pkt.delayTime, dstEntity || null, [
			pkt.xPos,
			pkt.yPos,
			Altitude.getCellHeight(pkt.xPos, pkt.yPos)
		]);
	}

	if (dstEntity && dstEntity !== srcEntity) {
		srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);
		// the source keeps the target as hitTargetAid
		srcEntity._hitTargetAid = dstEntity.GID;
		if (pkt.delayTime) {
			// the skill's own effects on the target, and its magic target (EF_LOCKON unless the skill has its own)
			bindRagEffects(EffectManager);
			const magicTarget = SkillActions.onTargetSkillCast(pkt.SKID, pkt.delayTime, srcEntity, dstEntity);
			if (magicTarget) {
				EffectManager.spam({
					effectId: magicTarget,
					ownerAID: dstEntity.GID,
					position: dstEntity.position,
					duration: pkt.delayTime,
					// AM_MAKE_MAGIC_TARGET: AM_SET_DURATION delay / 16, so the circle lasts the cast
					castDuration: pkt.delayTime
				});
			}
		}
	} else if (pkt.xPos && pkt.yPos) {
		srcEntity.faceTo(pkt.xPos, pkt.yPos);
		if (pkt.delayTime) {
			const EF_Init_Par = {
				// The ground scope, ended at the cast's end (AM_SETTIME timeGetTime() + delay) or with the cast
				effectId: 'ground_scope',
				ownerAID: srcEntity.GID,
				skillId: pkt.SKID,
				position: [pkt.xPos, pkt.yPos, Altitude.getCellHeight(pkt.xPos, pkt.yPos)],
				duration: pkt.delayTime,
				otherAID: srcEntity.GID
			};

			EffectManager.spam(EF_Init_Par);
		}
	}

	// The cast aura: the skill action's effect id (DB/Skills/CastAuraTable.js: by skill, EF_BEGINSPELL
	// turned by the cast's element for most spells, none for some), launched on the caster for the cast time
	// (AM_MAKE_BEGIN_SPELL). A SkillEffect castAuraEffectId row still takes its place.
	const castSkill = pkt.SKID in SkillEffect ? SkillEffect[pkt.SKID] : null;
	const auraId = castAuraId(pkt.SKID, pkt.property, srcEntity._job, !!serviceOption(229));
	// roBrowser's own cast aura row, unless the client's cast effects are drawn instead (SkillActions.onSkillCast)
	const auraRow =
		castSkill && castSkill.castAuraEffectId && !SkillActions.drawsCastEffects(pkt.SKID)
			? castSkill.castAuraEffectId
			: null;
	hideCastAura = (castSkill && castSkill.hideCastAura) || (auraId < 0 && !auraRow);

	// Cast aura
	if (pkt.delayTime && !hideCastAura) {
		const EF_Init_Par = {
			effectId: auraId,
			ownerAID: srcEntity.GID,
			position: srcEntity.position,
			duration: pkt.delayTime,
			// AM_MAKE_BEGIN_SPELL: AM_SET_DURATION delay / 16, so the aura lasts the cast
			castDuration: pkt.delayTime
		};
		// AM_DELETE_BEGIN_SPELL takes it away with the cast
		srcEntity._castAuraIds = auraRow ? [auraRow].flat() : [auraId];

		// Some skills always use the same cast aura, whatever the packet's element.
		// A list plays each of its effects for the cast time.
		if (auraRow) {
			[auraRow].flat().forEach(effectId => {
				EffectManager.spam({ ...EF_Init_Par, effectId });
			});
		} else {
			EffectManager.spam(EF_Init_Par);
		}
	}
}

/**
 * A cast from an entity just canceled
 *
 * @param {object} pkt - PACKET.ZC.DISPEL
 */
function onEntityCastCancel(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (entity) {
		entity.cast.clean();
		entity.isCastingSkill = false;
		entity.isMotionFreezed = false;
		const inCastPose =
			entity._castPose &&
			entity.action === entity._castPose.action &&
			entity.animation.tick === entity._castPose.tick;
		entity._castPose = null;
		if (inCastPose || (entity.action === entity.ACTION.SKILL && !entity.animation.play)) {
			entity.setState(entity.ACTION.IDLE, false);
		}

		// Cancel effects
		EffectManager.remove(
			null,
			entity.GID,
			[12, 1709, 54, 55, 56, 57, 58, 59, 830, 2368, 454, 60, 513, 831, 840, 841, 842, 843, 845]
		);
		EffectManager.removeCastLoops(entity.GID);
		if (entity._castAuraIds) {
			EffectManager.remove(null, entity.GID, entity._castAuraIds);
			entity._castAuraIds = null;
		}
		EffectManager.remove(LockOnTarget, entity.GID);
		EffectManager.remove(MagicTarget, entity.GID);
		EffectManager.remove(MagicRing, entity.GID);
		// the cast's warning squares (ZC_SKILL_SCALE) go with it
		g_effectMgr.Retire(pkt.AID, EF.EF_WARNING_PLANE);

		if (entity === Session.Entity) {
			// Autocounter hardcoded animation (any better place to put this?)
			if (Session.underAutoCounter) {
				if (Session.Entity.life.hp > 0) {
					const EF_Init_Par = {
						effectId: EffectConst.EF_AUTOCOUNTER,
						ownerAID: pkt.AID
					};
					EffectManager.spam(EF_Init_Par);
				}
				Session.underAutoCounter = false;
			}
		}
	}
}

/**
 * Update Player status
 *
 * @param {object} pkt - PACKET.ZC.MSG_STATE_CHANGE
 */
/**
 * the statuses onEntityStatusChange draws itself: its cases, and the rows of StatusEffectTable whose status has no
 * a skill status action (a status with one is the client's: EfstActions.js)
 */
setRoBrowserStatusIds([
	StatusConst.CLAIRVOYANCE,
	StatusConst.ON_PUSH_CART,
	StatusConst.HIDING,
	StatusConst.FALCON,
	StatusConst.EXPLOSIONSPIRITS,
	StatusConst.MARIONETTE_MASTER,
	StatusConst.MARIONETTE,
	StatusConst.TWOHANDQUICKEN,
	StatusConst.ONEHANDQUICKEN,
	StatusConst.SPEARQUICKEN,
	StatusConst.LKCONCENTRATION,
	StatusConst.BERSERK,
	StatusConst.ENERGYCOAT,
	StatusConst.OVERTHRUST,
	StatusConst.OVERTHRUSTMAX,
	StatusConst.SWOO,
	StatusConst.SKE,
	StatusConst.NJ_BUNSINJYUTSU,
	StatusConst.STEELBODY,
	StatusConst.AURABLADE,
	StatusConst.ASSUMPTIO,
	StatusConst.ASSUMPTIO2,
	StatusConst.SG_WARM,
	StatusConst.SG_SUN_WARM,
	StatusConst.SG_MOON_WARM,
	StatusConst.SG_STAR_WARM,
	StatusConst.KAITE,
	StatusConst.SOULLINK,
	StatusConst.PROPERTYUNDEAD,
	StatusConst.DA_CONTRACT,
	StatusConst.SOULSHADOW,
	StatusConst.SOULFAIRY,
	StatusConst.SOULFALCON,
	StatusConst.SOULGOLEM,
	StatusConst.RUN,
	StatusConst.TING,
	StatusConst.STORMKICK_ON,
	StatusConst.STORMKICK_READY,
	StatusConst.DOWNKICK_ON,
	StatusConst.DOWNKICK_READY,
	StatusConst.TURNKICK_ON,
	StatusConst.TURNKICK_READY,
	StatusConst.TRUESIGHT,
	StatusConst.COUNTER_ON,
	StatusConst.COUNTER_READY,
	StatusConst.DODGE_ON,
	StatusConst.DODGE_READY,
	StatusConst.ROLLINGCUTTER,
	StatusConst.CAMOUFLAGE,
	StatusConst.SUMMON1,
	StatusConst.SUMMON2,
	StatusConst.SUMMON3,
	StatusConst.SUMMON4,
	StatusConst.SUMMON5,
	StatusConst.STEALTHFIELD,
	StatusConst.SHADOWFORM,
	StatusConst.TRICKDEAD,
	StatusConst.MONSTER_TRANSFORM,
	StatusConst.ACTIVE_MONSTER_TRANSFORM,
	StatusConst.WEREWOLF,
	StatusConst.WERERAPTOR,
	StatusConst.ILLUSION,
	StatusConst.STOP,
	StatusConst.C_MARKER,
	StatusConst.SUHIDE,
	StatusConst.SU_STOOP,
	StatusConst.GROUNDMAGIC,
	StatusConst.POSTDELAY,
	StatusConst.ALL_RIDING,
	StatusConst.WEIGHTOVER90,
	StatusConst.SWORDCLAN,
	StatusConst.ARCWANDCLAN,
	StatusConst.GOLDENMACECLAN,
	StatusConst.CROSSBOWCLAN,
	StatusConst.CLAN_INFO,
	...Object.keys(StatusEffectTable)
		.map(Number)
		.filter(id => !hasEfstAction(id))
]);

function onEntityStatusChange(pkt) {
	// The extended status change (0x43f) goes no further for the songs: no icon, effect or line
	if (pkt instanceof PACKET.ZC.MSG_STATE_CHANGE2 && droppedByExtended(pkt.index)) {
		return;
	}
	const entity = EntityManager.get(pkt.AID);

	// Monster/Active monster transformations - special handling
	if (pkt.index === StatusConst.MONSTER_TRANSFORM || pkt.index === StatusConst.ACTIVE_MONSTER_TRANSFORM) {
		if (!entity) {
			const isActive = pkt.state == 1 || (pkt.val && pkt.val[0] == 1);
			const key = pkt.index === StatusConst.MONSTER_TRANSFORM ? 'monster_transform' : 'active_monster_transform';
			EntityManager.storePendingTransform(pkt.AID, key, isActive ? (pkt.val ? pkt.val[0] : 0) : null);
			return;
		}
	}
	// Job form transformations (WEREWOLF, WERERAPTOR)
	else if (pkt.index === StatusConst.WEREWOLF || pkt.index === StatusConst.WERERAPTOR) {
		if (!entity) {
			const isActive = pkt.state == 1 || (pkt.val && pkt.val[0] == 1);
			EntityManager.storePendingTransform(
				pkt.AID,
				'job_transform',
				isActive ? (pkt.index === StatusConst.WEREWOLF ? JobId.WEREWOLF : JobId.WERERAPTOR) : null
			);
			return;
		}
	}

	if (!entity) {
		if (pkt.index >= StatusConst.SWORDCLAN && pkt.index <= StatusConst.CROSSBOWCLAN) {
			// EFST CLAN - save it to when actor spawn, why server sometimes send this packet before entity spawn?
			clanEmblems[pkt.AID] = pkt.index - StatusConst.SWORDCLAN + 1;
		}
		return;
	}

	// TODO: add other status
	switch (pkt.index) {
		// Maya purple card
		case StatusConst.CLAIRVOYANCE:
			if (entity === Session.Entity) {
				Session.Entity.intravision = pkt.state;
				EntityManager.forEach(_entity => {
					/** @type {*} Intentional self-assignment to trigger effectState updates. */
					// eslint-disable-next-line no-self-assign
					_entity.effectState = _entity.effectState;
				});
			}
			break;

		// Show cart
		case StatusConst.ON_PUSH_CART:
			entity.hasCart = pkt.state || !pkt.hasOwnProperty('state');
			if (pkt.val && (pkt.state || !pkt.hasOwnProperty('state'))) {
				entity.CartNum = pkt.val[0];
			}
			if (Session.Entity && entity.GID === Session.Entity.GID) {
				Session.hasCart = entity.hasCart;
				Session.CartNum = entity.CartNum;
			}
			entity._statusCart = !!entity.hasCart;
			if (
				entity._statusCart ||
				!(
					entity.effectState &
					(StatusState.EffectState.CART1 |
						StatusState.EffectState.CART2 |
						StatusState.EffectState.CART3 |
						StatusState.EffectState.CART4 |
						StatusState.EffectState.CART5)
				)
			) {
				entity.setCart(entity._statusCart, entity.CartNum);
			} else {
				// Option-derived cart still present; keep it
				entity.hasCart = true;
			}
			// CARTOFF removes CartItems from the DOM; mount it again when a cart is re-acquired
			if (
				Session.Entity &&
				entity.GID === Session.Entity.GID &&
				entity.hasCart &&
				!CartItems._host?.isConnected
			) {
				CartItems.append();
			}
			break;

		case StatusConst.HIDING: {
			// The status states: a puff of smoke on hiding and unhiding
			// (AM_MAKE_SMOKE_FFECT), and EF_BASH on hiding for any job but the Ninja's
			EffectManager.spam({
				effectId: 'msg_smoke',
				ownerAID: pkt.AID,
				position: [entity.position[0], entity.position[1], entity.position[2]]
			});
			const ninja = [JobId.NINJA, JobId.NINJA_B].includes(entity._job);
			if (pkt.state == 1 && !ninja) {
				EffectManager.spam({ effectId: EffectConst.EF_BASH, ownerAID: pkt.AID });
			}
			break;
		}

		case StatusConst.FALCON:
			if (pkt.state || !pkt.hasOwnProperty('state')) {
				ensureCompanionEntity(entity, 'falcon');
			}

			break;

		case StatusConst.EXPLOSIONSPIRITS: //state: 1 ON  0 OFF
		case StatusConst.MARIONETTE_MASTER:
		case StatusConst.MARIONETTE:
		case StatusConst.TWOHANDQUICKEN:
		case StatusConst.ONEHANDQUICKEN:
		case StatusConst.SPEARQUICKEN:
		case StatusConst.LKCONCENTRATION:
		case StatusConst.BERSERK:
		case StatusConst.ENERGYCOAT:
		case StatusConst.OVERTHRUST:
		case StatusConst.OVERTHRUSTMAX:
		case StatusConst.SWOO:
		case StatusConst.SKE:
		case StatusConst.NJ_BUNSINJYUTSU:
		case StatusConst.STEELBODY:
		case StatusConst.AURABLADE:
		case StatusConst.ASSUMPTIO:
		case StatusConst.ASSUMPTIO2:
		case StatusConst.SG_WARM:
		case StatusConst.SG_SUN_WARM:
		case StatusConst.SG_MOON_WARM:
		case StatusConst.SG_STAR_WARM:
		case StatusConst.KAITE:
		case StatusConst.SOULLINK:
		case StatusConst.PROPERTYUNDEAD:
		case StatusConst.DA_CONTRACT:
			//CG_MOONLIT Moonlit Water Mill
			//SC_MERC_QUICKEN
			//SC_SKA
			//SC_INCATKRATE
			entity.toggleOpt3(pkt.index, pkt.state);
			if (pkt.index === StatusConst.SOULLINK) {
				setSoulLink(entity, pkt.state === 1);
			} else if (entity === Session.Entity && pkt.index === StatusConst.SKE) {
				ScreenEffectManager.setNight(pkt.state === 1);
			}
			break;

		// Soul Reaper's souls: as soul link
		case StatusConst.SOULSHADOW:
		case StatusConst.SOULFAIRY:
		case StatusConst.SOULFALCON:
		case StatusConst.SOULGOLEM:
			setSoulLink(entity, pkt.state === 1);
			break;

		case StatusConst.RUN: {
			//state: 1 ON  0 OFF
			const EF_Init_Par = {
				effectId: EffectConst.EF_STOPEFFECT,
				ownerAID: pkt.AID
			};

			if (pkt.state == 1) {
				EF_Init_Par.effectId = EffectConst.EF_RUN;
				//todo: draw footprints on the floor
			}

			EffectManager.spam(EF_Init_Par);
			break;
		}

		case StatusConst.TING: {
			const EF_Init_Par = {
				effectId: EffectConst.EF_QUAKEBODY,
				ownerAID: pkt.AID
			};

			EffectManager.spam(EF_Init_Par);
			break;
		}

		case StatusConst.STORMKICK_ON:
		case StatusConst.STORMKICK_READY:
			entity.setAction({
				action: entity.ACTION.SKILL,
				frame: 0,
				repeat: false,
				play: false,
				next: false
			});
			break;

		case StatusConst.DOWNKICK_ON:
		case StatusConst.DOWNKICK_READY:
			entity.setAction({
				action: entity.ACTION.SKILL,
				frame: 2,
				repeat: false,
				play: false,
				next: false
			});
			break;

		case StatusConst.TURNKICK_ON:
		case StatusConst.TURNKICK_READY:
			entity.setAction({
				action: entity.ACTION.SKILL,
				frame: 3,
				repeat: false,
				play: false,
				next: false
			});
			break;
		case StatusConst.TRUESIGHT:
			entity.setAction({
				action: entity.ACTION.IDLE,
				frame: 3,
				repeat: true,
				play: true,
				next: false
			});
			break;

		case StatusConst.COUNTER_ON:
		case StatusConst.COUNTER_READY:
			entity.setAction({
				action: entity.ACTION.SKILL,
				frame: 4,
				repeat: false,
				play: false,
				next: false
			});
			break;

		case StatusConst.DODGE_ON:
		case StatusConst.DODGE_READY:
			entity.setAction({
				action: entity.ACTION.PICKUP,
				frame: 1,
				repeat: false,
				play: false,
				next: false
			});
			break;

		case StatusConst.ROLLINGCUTTER: {
			// The EFST_ROLLINGCUTTER status: the count over the actor, EF_NEW_ROLLINGCUTTER_COUNT_<n>
			// (EF_MINEFFECT_ROLLINGCUTTER_<n> with the lighter effects), the last count's taken away first; all of
			// them when the status ends
			const count = pkt.state == 1 ? pkt.val[0] : 0;
			entity.RollCounter = count;
			if (pkt.state == 1 && !(count > 0 && count <= 10)) {
				break;
			}
			bindRagEffects(EffectManager);
			for (let i = 0; i < 10; ++i) {
				g_effectMgr.Retire(entity.GID, EF_NEW_ROLLINGCUTTER_COUNT_01 + i);
				g_effectMgr.Retire(entity.GID, EF_MINEFFECT_ROLLINGCUTTER_01 + i);
			}
			// /effect off: no new count, as EffectManager.spam does (the old one still goes)
			if (count > 0 && MapPreferences.effect) {
				const first = serviceOption(229) ? EF_MINEFFECT_ROLLINGCUTTER_01 : EF_NEW_ROLLINGCUTTER_COUNT_01;
				g_effectMgr.Spawn(entity.GID, first + count - 1, 0.0, 0.0, 0.0, 0, -1, 0, 0);
			}
			break;
		}

		case StatusConst.CAMOUFLAGE:
			if (pkt.state == 1) {
				entity.Camouflage = pkt.val[0];
			} else {
				entity.Camouflage = 0;
			}
			// eslint-disable-next-line no-self-assign
			entity.effectState = entity.effectState;
			entity.aura.load(EffectManager);
			break;

		case StatusConst.SUMMON1:
			if (pkt.state == 1) {
				entity.Summon1 = pkt.val[0];
			} else {
				entity.Summon1 = 0;
			}
			updateWarlockSpheres(entity);
			break;

		case StatusConst.SUMMON2:
			if (pkt.state == 1) {
				entity.Summon2 = pkt.val[0];
			} else {
				entity.Summon2 = 0;
			}
			updateWarlockSpheres(entity);
			break;

		case StatusConst.SUMMON3:
			if (pkt.state == 1) {
				entity.Summon3 = pkt.val[0];
			} else {
				entity.Summon3 = 0;
			}
			updateWarlockSpheres(entity);
			break;

		case StatusConst.SUMMON4:
			if (pkt.state == 1) {
				entity.Summon4 = pkt.val[0];
			} else {
				entity.Summon4 = 0;
			}
			updateWarlockSpheres(entity);
			break;

		case StatusConst.SUMMON5:
			if (pkt.state == 1) {
				entity.Summon5 = pkt.val[0];
			} else {
				entity.Summon5 = 0;
			}
			updateWarlockSpheres(entity);
			break;

		case StatusConst.STEALTHFIELD:
			if (pkt.state == 1) {
				entity.Stealthfield = pkt.val[0];
			} else {
				entity.Stealthfield = 0;
			}
			// eslint-disable-next-line no-self-assign
			entity.effectState = entity.effectState;
			entity.aura.load(EffectManager);
			break;

		case StatusConst.SHADOWFORM:
			if (pkt.state == 1) {
				entity.Shadowform = pkt.val[0];
			} else {
				entity.Shadowform = 0;
			}
			// eslint-disable-next-line no-self-assign
			entity.effectState = entity.effectState;
			entity.aura.load(EffectManager);
			break;

		case StatusConst.TRICKDEAD:
			if (pkt.state == 1) {
				entity.setAction({
					action: entity.ACTION.DIE,
					frame: 0,
					repeat: false,
					play: true,
					next: false
				});
			}
			if (pkt.state == 0) {
				entity.setAction({
					action: entity.ACTION.IDLE,
					frame: 0,
					repeat: false,
					play: true,
					next: false
				});
			}
			break;

		// Monster transformations (generic)
		case StatusConst.MONSTER_TRANSFORM:
			if (pkt.state == 1 || (pkt.val && pkt.val[0] == 1)) {
				// Transform into monster
				const monsterId = pkt.val ? pkt.val[0] : 0;
				entity.monster_transform = monsterId;
			} else {
				// Remove monster transformation
				entity.monster_transform = null;
			}
			entity.aura.load(EffectManager);
			break;

		// Active monster transformations (higher priority)
		case StatusConst.ACTIVE_MONSTER_TRANSFORM:
			if (pkt.state == 1 || (pkt.val && pkt.val[0] == 1)) {
				// Active transform into monster
				const monsterId = pkt.val ? pkt.val[0] : 0;
				entity.active_monster_transform = monsterId;
			} else {
				// Remove active monster transformation
				entity.active_monster_transform = null;
			}
			entity.aura.load(EffectManager);
			break;

		// Job form transformations (WEREWOLF, WERERAPTOR)
		case StatusConst.WEREWOLF: // Werewolf transformation
			if (pkt.state == 1 || (pkt.val && pkt.val[0] == 1)) {
				entity.job_transform = JobId.WEREWOLF;
			} else {
				entity.job_transform = null;
			}
			break;

		case StatusConst.WERERAPTOR: // Wereraptor transformation
			if (pkt.state == 1 || (pkt.val && pkt.val[0] == 1)) {
				entity.job_transform = JobId.WERERAPTOR;
			} else {
				entity.job_transform = null;
			}
			break;

		case StatusConst.ILLUSION:
			if (pkt.state == 1) {
				entity.isHallucinating = true;
			} else {
				entity.isHallucinating = false;
			}
			break;

		case StatusConst.STOP:
			if (pkt.state == 1) {
				entity.attachments.add({
					repeat: true,
					uid: 'status-stop',
					file: '\xbd\xba\xc5\xe9'
				});
			} else {
				entity.attachments.remove('status-stop');
			}
			break;

		case StatusConst.C_MARKER:
			if (pkt.state == 1) {
				const EF_Init_Par = {
					effectId: 'ef_c_marker2',
					ownerAID: pkt.AID
				};

				EffectManager.spam(EF_Init_Par);
			}
			break;

		case StatusConst.SUHIDE:
			if (pkt.state == 1) {
				entity.setAction({
					action: entity.ACTION.SKILL,
					frame: 4,
					repeat: false,
					play: false,
					next: false
				});
			} else if (pkt.state == 0) {
				entity.setAction({
					action: entity.ACTION.IDLE,
					frame: 0,
					repeat: false,
					play: true,
					next: false
				});
			}
			break;

		case StatusConst.SU_STOOP:
			if (pkt.state == 1) {
				entity.setAction({
					action: entity.ACTION.SKILL,
					frame: 1,
					length: 3,
					repeat: true,
					play: true,
					next: false
				});
			} else if (pkt.state == 0) {
				entity.setAction({
					action: entity.ACTION.IDLE,
					frame: 0,
					repeat: false,
					play: true,
					next: false
				});
			}
			break;

		// Cast a skill, TODO: add progressbar in shortcut
		case StatusConst.GROUNDMAGIC:
		case StatusConst.POSTDELAY:
			if (entity == Session.Entity) {
				if (pkt.hasOwnProperty('state') && !pkt.state) {
					Session.clearGlobalSkillDelay();
				} else if (pkt.RemainMS) {
					ShortCut.setGlobalSkillDelay(pkt.RemainMS);
				}
			}
			break;

		case StatusConst.ALL_RIDING:
			if (pkt.hasOwnProperty('state')) {
				entity.allRidingState = pkt.state;
			} else if (pkt.hasOwnProperty('val')) {
				entity.allRidingState = pkt.val[0];
			}
			break;

		case StatusConst.WEIGHTOVER90:
			entity.isOverWeight = pkt.state;
			break;

		case StatusConst.SWORDCLAN:
		case StatusConst.ARCWANDCLAN:
		case StatusConst.GOLDENMACECLAN:
		case StatusConst.CROSSBOWCLAN: {
			const clanId = pkt.index - StatusConst.SWORDCLAN + 1;
			DB.loadClanEmblem(clanId, image => {
				entity.clanId = clanId;
				entity.setEntityGuildEmblem(image);
				updateEntityStyle(entity);
			});
			break;
		}
		case StatusConst.CLAN_INFO:
			DB.loadClanEmblem(pkt.val[1], image => {
				entity.clanId = pkt.val[1];
				entity.setEntityGuildEmblem(image);
				updateEntityStyle(entity);
			});
			break;
	}

	// MSG_STATE_CHANGE3 and MSG_STATE_CHANGE5 (0x8ff, 0x984) carry no state: the
	// server sends them for statuses already on when an actor comes into view.
	const statusOn = Object.prototype.hasOwnProperty.call(pkt, 'state') ? pkt.state : 1;
	const merTalk = MER_TALK_STATUS[pkt.index];
	if (merTalk && statusOn) {
		entity.dialog.set(merTalk);
		EffectManager.spam({
			effectId: EffectConst.EF_AGIUP,
			ownerAID: entity.GID
		});
	}
	// the client effect runtime's session and actors: the player's statuses at login can come before
	// anything else has bound it, and the converted code would take the player for another actor
	bindRagEffects(EffectManager);
	updateStatusEffects(pkt.AID, pkt.index, statusOn);
	// the client's AM_STATUS_CHANGE for the statuses the cases above do not draw
	// the client's flag is 1 for those (ZC_EFST_SET_ENTER); ZC_MSG_STATE_CHANGE
	// (0x196, no values) goes through its own handler, as a status's end does
	const entering = !Object.prototype.hasOwnProperty.call(pkt, 'state');
	const notice = !entering && !Object.prototype.hasOwnProperty.call(pkt, 'val');
	clientStatusChange(entity, pkt.index, statusOn, pkt.val || [], entering ? 1 : 0, notice);
	processBlockStatus(entity, pkt);

	// Modify icon
	if (entity === Session.Entity) {
		StatusIcons.update(pkt.index, pkt.state, pkt.RemainMS, pkt.TotalMS);
	}
}

//Warlock sphere summons update
function updateWarlockSpheres(entity) {
	if (entity.Summon1 || entity.Summon2 || entity.Summon3 || entity.Summon4 || entity.Summon5) {
		const EF_Init_Par = {
			effectId: 'temporary_warlock_sphere',
			ownerAID: entity.GID,
			persistent: false
		};

		EffectManager.spam(EF_Init_Par);

		entity.WarlockSpheres = true;
	} else if (entity.WarlockSpheres) {
		EffectManager.remove(null, entity.GID, 'temporary_warlock_sphere');
		entity.WarlockSpheres = false;
	}
}

/**
 * Update a monster's or NPC's option and status effects
 *
 * @param {object} pkt - PACKET.ZC.NPC_SHOWEFST_UPDATE
 */
function onEntityShowEfstUpdate(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (!entity) {
		return;
	}

	// The packet carries no body or health state: keep the ones the entity has
	onEntityOptionChange({
		AID: pkt.AID,
		bodyState: entity.bodyState,
		healthState: entity.healthState,
		effectState: pkt.effectState,
		isPKModeON: entity.isPKModeON
	});
	entity.virtue = pkt.showEFST;
	entity.clevel = pkt.clevel;
}

/**
 * Wedding effect on an entity
 *
 * @param {object} pkt - PACKET.ZC.CONGRATULATION
 */
function onCongratulation(pkt) {
	if (pkt.AID && EntityManager.get(pkt.AID)) {
		EffectManager.spam({ effectId: EffectConst.EF_COLORPAPER, ownerAID: pkt.AID });
	}
}

/**
 * A script removed an effect from an entity (removespecialeffect)
 *
 * @param {object} pkt - PACKET.ZC.REMOVE_EFFECT
 */
function onRemoveEffect(pkt) {
	EffectManager.remove(null, pkt.AID, [pkt.effectID]);
}

/**
 * Crimson Marker: show the marked target on the caster's mini map, or remove it (-1, -1)
 *
 * @param {object} pkt - PACKET.ZC.C_MARKERINFO
 */
function onCrimsonMarker(pkt) {
	const key = 'crimson_marker_' + pkt.AID;

	if (pkt.xPos < 0 || pkt.yPos < 0) {
		MiniMap.removeNpcMark(key);
	} else {
		MiniMap.addNpcMark(key, pkt.xPos, pkt.yPos, 0xff0000, Infinity);
	}
}

/**
 * Update player option
 *
 * @param {object} pkt - PACKET.ZC.STATE_CHANGE
 */
function onEntityOptionChange(pkt) {
	const entity = EntityManager.get(pkt.AID);
	if (!entity) {
		return;
	}

	//display/remove special effects on state change
	addStateEffect(pkt.AID, entity._effectState, pkt.effectState, StatusState.EffectState.SIGHT, EffectConst.EF_SIGHT);
	addStateEffect(
		pkt.AID,
		entity._effectState,
		pkt.effectState,
		StatusState.EffectState.RUWACH,
		EffectConst.EF_RUWACH
	);

	entity.bodyState = pkt.bodyState;
	entity.healthState = pkt.healthState;
	entity.effectState = pkt.effectState;
	entity.isPKModeON = pkt.isPKModeON;

	// for changes in effectState (HIDING, CLOAK)
	entity.aura.load(EffectManager);
	// The status states: the champion's effects go while hidden or cloaked, and come back
	MonsterSizeEffect.applyEffects(entity._effectiveJob || entity._job, entity, EffectManager, entity.isVisible());

	if (!entity.falcon && entity.effectState & StatusState.EffectState.FALCON) {
		ensureCompanionEntity(entity, 'falcon');
	} else if (entity.falcon && !(entity.effectState & StatusState.EffectState.FALCON)) {
		EntityManager.remove(entity.falcon.GID);
		entity.falcon = null;
	}

	if (!entity.wug && entity.effectState & StatusState.EffectState.WUG) {
		ensureCompanionEntity(entity, 'wug');
	} else if (entity.wug && !(entity.effectState & StatusState.EffectState.WUG)) {
		EntityManager.remove(entity.wug.GID);
		entity.wug = null;
	}

	let statusCartNum = 0;
	if (entity.effectState & StatusState.EffectState.CART1) {
		statusCartNum = 1;
	} else if (entity.effectState & StatusState.EffectState.CART2) {
		statusCartNum = 2;
	} else if (entity.effectState & StatusState.EffectState.CART3) {
		statusCartNum = 3;
	} else if (entity.effectState & StatusState.EffectState.CART4) {
		statusCartNum = 4;
	} else if (entity.effectState & StatusState.EffectState.CART5) {
		statusCartNum = 5;
	}

	// Keep the cart while the ON_PUSH_CART status is active (tracked separately from option bits)
	const keepViaFlag = !!entity._statusCart || (entity === Session.Entity && entity.hasCart);
	if (statusCartNum > 0 || keepViaFlag) {
		const realCartNum = DB.isSuperNovice(entity._job) ? 0 : statusCartNum || entity.CartNum || 1;
		entity.setCart(true, realCartNum);
	} else if (entity.cart) {
		entity.setCart(false);
	}
}

/**
 * Display a shop above entity's head
 *
 * @param {object} pkt - PACKET.ZC.STORE_ENTRY / PACKET.ZC.DISAPPEAR_BUYING_STORE_ENTRY
 */
function onEntityCreateRoom(pkt) {
	let entity;

	if (pkt instanceof PACKET.ZC.STORE_ENTRY) {
		entity = EntityManager.get(pkt.makerAID);
		if (entity) {
			entity.room.create(DB.translate(pkt.storeName), pkt.makerAID, entity.room.constructor.Type.BUY_SHOP, true);
		}
		return;
	}

	if (pkt instanceof PACKET.ZC.BUYING_STORE_ENTRY) {
		entity = EntityManager.get(pkt.makerAID);
		if (entity) {
			entity.room.create(DB.translate(pkt.storeName), pkt.makerAID, entity.room.constructor.Type.SELL_SHOP, true);
		}
		return;
	}

	if (pkt instanceof PACKET.ZC.ROOM_NEWENTRY) {
		entity = EntityManager.get(pkt.AID);
		if (entity) {
			const roomTitle = DB.translate(pkt.title);
			let type = entity.room.constructor.Type.PUBLIC_CHAT;
			let title = roomTitle + ' (' + pkt.curcount + '/' + pkt.maxcount + ')';

			switch (pkt.type) {
				case 0: // password
					type = entity.room.constructor.Type.PRIVATE_CHAT;
					break;

				case 1:
					break; // public
				case 2:
					break; // arena (npc waiting room)

				case 3: // PK zone - non clickable ???
					title = roomTitle; // no user limit
					break;
			}

			entity.room.title = roomTitle;
			entity.room.limit = pkt.maxcount;
			entity.room.count = pkt.curcount;

			entity.room.create(title, pkt.roomID, type, true);
		}
	}
}

/**
 * Remove entity room
 *
 * @param {object} pkt - PACKET.ZC.DISAPPEAR_ENTRY
 */
function onEntityDestroyRoom(pkt) {
	if ('roomID' in pkt) {
		EntityManager.forEach(function (entity) {
			if (entity.room.id === pkt.roomID) {
				entity.room.remove();
				return false;
			}
			return true;
		});
		return;
	}

	const entity = EntityManager.get(pkt.makerAID);
	if (entity) {
		entity.room.remove();
	}
}

/**
 * "Blade Stop" / "Root" visual
 */

function onBladeStopVisual(srcEntity, dstEntity, state) {
	srcEntity.faceTo(dstEntity.position[0], dstEntity.position[1]);
	srcEntity.toggleOpt3(StatusConst.BLADESTOP, state);
	if (state == 1) {
		srcEntity.setAction({
			action: srcEntity.ACTION.READYFIGHT,
			frame: 0,
			repeat: false,
			play: true,
			next: false
		});
	}
	if (state == 0) {
		srcEntity.setAction({
			action: srcEntity.ACTION.IDLE,
			frame: 0,
			repeat: false,
			play: true,
			next: false
		});
	}
}

/**
 * "Blade Stop" / "Root" skill status
 *
 * @param {object} pkt - PACKET.ZC.BLADESTOP
 */
function onBladeStopPacket(pkt) {
	const srcEntity = EntityManager.get(pkt.srcAID);
	const dstEntity = EntityManager.get(pkt.destAID);
	if (srcEntity && dstEntity) {
		onBladeStopVisual(srcEntity, dstEntity, pkt.flag);
		onBladeStopVisual(dstEntity, srcEntity, pkt.flag);
	}
}

/**
 * Notify experience gained
 *
 * @param {object} pkt - PACKET_ZC_NOTIFY_EXP
 */

function onNotifyExp(pkt) {
	switch (pkt.expType) {
		case 0:
			if (pkt.varID === 1) {
				ChatBox.addText(DB.getMessage(1613).replace('%d', pkt.amount), ChatBox.TYPE.INFO, ChatBox.FILTER.EXP);
			} else if (pkt.varID === 2) {
				ChatBox.addText(DB.getMessage(1614).replace('%d', pkt.amount), ChatBox.TYPE.INFO, ChatBox.FILTER.EXP);
			}
			break;
		case 1:
			if (pkt.varID === 1) {
				ChatBox.addText(
					'Experience gained from Quest, Base:' + pkt.amount,
					null,
					ChatBox.FILTER.EXP,
					'#A442DC'
				);
			} else if (pkt.varID === 2) {
				ChatBox.addText('Experience gained from Quest, Job:' + pkt.amount, null, ChatBox.FILTER.EXP, '#A442DC');
			}
			break;
	}
}

/**
 * Mark MVP position on map (Convex Mirror item)
 * it's show small icon  at minimap when MVP is spawned (but I will use cross, it's more accurate)
 * @param {object} pkt - PACKET_ZC_BOSS_INFO
 *
 *   probably it's not updated with Tombstone system, but Tombstones are fail...
 */

function onMarkMvp(pkt) {
	MiniMap.removeNpcMark('mvp'); //hack for mark system (todo: debug this)
	if (pkt.infoType == 1) {
		MiniMap.addNpcMark('mvp', pkt.xPos, pkt.yPos, 0x0ff0000, Infinity);
		/**if(!MiniMap.isNpcMarkExist('mvp')) {    // wtf marker is pushed with delay??
				ChatBox.addText( pkt.name+' is already spawned at ('+pkt.xPos+','+pkt.yPos+')', null, ChatBox.FILTER.PUBLIC_LOG, '#FFFF63');
			}*/
	}
	if (pkt.infoType == 0) {
		ChatBox.addText('Boss monster not found.', ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}
}

/**
 * Show MvP reward Effect
 *
 * @param {object} pkt - PACKET.ZC.MVP
 */
function onEntityMvpReward(pkt) {
	const EF_Init_Par = {
		effectId: EffectConst.EF_MVP,
		ownerAID: pkt.AID
	};
	EffectManager.spam(EF_Init_Par);
}

/**
 * Show MvP item message
 *
 * @param {object} pkt - PACKET.ZC.MVP_GETTING_ITEM
 */
function onEntityMvpRewardItemMessage(pkt) {
	const item = DB.getItemInfo(pkt.ITID);
	ChatBox.addText(DB.getMessage(143), ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);
	ChatBox.addText(item.identifiedDisplayName, ChatBox.TYPE.BLUE, ChatBox.FILTER.ITEM);
}

/**
 * Entity will be hit, handle getting hit and after actions
 *
 * @param pkt - packet PACKET.ZC.NOTIFY_ACT or PACKET.ZC.NOTIFY_SKILL
 * @param dstEntity - Reveiver entity
 */
function onEntityWillBeHitSub(pkt, dstEntity) {
	const hasDamage = pkt.damage > 0 || pkt.leftDamage > 0;
	const isEndure = pkt.action === 4 || pkt.action === 9;
	const isLucky = pkt.action === 11;
	const hasKnockback =
		typeof pkt.xPos === 'number' && typeof pkt.yPos === 'number' && (pkt.xPos !== 0 || pkt.yPos !== 0);

	if ((hasDamage || hasKnockback) && !isLucky) {
		const count = pkt.count || 1;
		const baseNow = Session.getReplayNow();
		const attackMT = pkt.attackMT || 0;
		const attackedMT = typeof pkt.attackedMT === 'number' ? pkt.attackedMT : AVG_ATTACKED_SPEED;
		const cellX = hasKnockback ? pkt.xPos : -1;
		const cellY = hasKnockback ? pkt.yPos : -1;

		// As the client does for the hit message:
		// - Without leftDamage: hits at delay + 200 * i
		// - With leftDamage: main-hand hit 0 at delay, remaining main-hand hits at delay + 100,
		//   off-hand (leftDamage) hit at delay + 350 (C_MULTIHIT_DELAY * 1.75)
		if (pkt.leftDamage) {
			if (pkt.damage || hasKnockback) {
				dstEntity.queueDamage({
					time: baseNow + attackMT,
					damage: pkt.damage || 0,
					attackedMT: attackedMT,
					isEndure: isEndure,
					cellX: cellX,
					cellY: cellY
				});
				for (let i = 1; i < count; i++) {
					dstEntity.queueDamage({
						time: baseNow + attackMT + C_MULTIHIT_DELAY / 2,
						damage: pkt.damage || 0,
						attackedMT: attackedMT,
						isEndure: isEndure,
						cellX: cellX,
						cellY: cellY
					});
				}
			}
			dstEntity.queueDamage({
				time: baseNow + attackMT + C_MULTIHIT_DELAY * 1.75,
				damage: pkt.leftDamage,
				attackedMT: attackedMT,
				isEndure: isEndure,
				cellX: cellX,
				cellY: cellY
			});
		} else {
			for (let i = 0; i < count; i++) {
				if (pkt.damage || (i === 0 && hasKnockback)) {
					dstEntity.queueDamage({
						time: baseNow + attackMT + C_MULTIHIT_DELAY * i,
						damage: pkt.damage || 0,
						attackedMT: attackedMT,
						isEndure: isEndure,
						cellX: cellX,
						cellY: cellY
					});
				}
			}
		}
	}
}

/**
 * Can the player stand up where they fell? (a Token of Siegfried or Light of Regene)
 */
function haveSiegfriedItem() {
	return canResurrect(
		id => {
			const item = Inventory.getItemById(id);
			return item ? item.count : 0;
		},
		// The PK zone, siege mode and event PvP flags (MapState.js keeps them on Session.mapState). As in
		// the client, a later MAPPROPERTY_NOTHING (PvP turned off) leaves them set until the next map
		// (the resurrection item check reads the same flags)
		!!(
			Session.mapState &&
			(Session.mapState.isPKZone || Session.mapState.isSiegeMode || Session.mapState.isEventPVPMode)
		),
		StatusIcons.getActive().map(status => status.id)
	);
}

/**
 * Add/remove effect when state changes
 */
function addStateEffect(AID, OldState, NewState, Status, EffectId) {
	// Kinda weird logic, but it is what it is... always remove if present in OldState, and add/re-add if present in NewState

	// Remove
	if (OldState & Status) {
		EffectManager.remove(null, AID, EffectId);
	}

	// Apply
	if (NewState & Status) {
		const EF_Init_Par = {
			effectId: EffectId,
			ownerAID: AID
		};
		EffectManager.spam(EF_Init_Par);
	}
}

/**
 * ZC_EQUIPMENT_EFFECT: a unit's hat effects and costume footprints (PCs, monsters, NPCs, any unit
 * rAthena's hateffect gives them to). The client takes each as
 * EFST_HEAD_EQUIPMENT_EFFECT: SetStackedEffect(id + EF_HAT_EFFECT_BASE), with HatEffect_F's answers.
 */
function onHatEffects(pkt) {
	const entity = EntityManager.get(pkt.GID);
	const ids = pkt.hatEffectIDs;
	if (!entity || !ids || !ids.length) {
		return;
	}

	// the client effect runtime (and its HatEffect_F calls): at login this packet can come before
	// anything else has bound it
	bindRagEffects(EffectManager);

	const on = pkt.enabled === 1;
	whenHatScriptLoaded(() => {
		if (EntityManager.get(pkt.GID) !== entity) {
			return;
		}
		for (let i = 0; i < ids.length; ++i) {
			equipmentEffect(entity, Number(ids[i]), on);
		}
	});
}

function processBlockStatus(entity, pkt) {
	const guardStatuses = [StatusConst.KYRIE, StatusConst.AUTOGUARD, StatusConst.PARRYING];

	if (guardStatuses.includes(pkt.index)) {
		if (!entity._guardStatuses) entity._guardStatuses = new Set();
		if (pkt.state && !entity._guardStatuses.has(pkt.index)) {
			entity._guardStatuses.add(pkt.index);
		} else if (!pkt.state) {
			entity._guardStatuses.delete(pkt.index);
		}
		entity.isGuard = entity._guardStatuses.size > 0;
	}
}
/**
 * Initialize
 */
/**
 * Soul link and the soul statuses (EFST_SOULLINK..EFST_SOULGOLEM): on the player, the world
 * darkens and stops darkening when it ends. Every actor linked glows (EF_ASURABODY,
 * launched when the link lands) until it ends.
 *
 * @param {Entity} entity
 * @param {boolean} on
 */
function setSoulLink(entity, on) {
	if (entity === Session.Entity) {
		ScreenEffectManager.setNight(on);
	}
	entity._asuraStart = on ? Session.getReplayNow() : null;
}

export default function EntityEngine() {
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_ACTENTRY, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY_NPC, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY2, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY2, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY2, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY3, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY3, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY3, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY4, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY4, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY4, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY5, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY5, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY5, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY6, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY6, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY6, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY7, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY8, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY9, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY10, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY10, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY10, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_NEWENTRY11, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVEENTRY11, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_STANDENTRY11, onEntitySpam);
	Network.hookPacket(PACKET.ZC.STORE_ASSISTANT_ENTRY, onEntitySpam);
	Network.hookPacket(PACKET.ZC.STORE_ASSISTANT_ENTRY_V2, onEntitySpam);
	Network.hookPacket(PACKET.ZC.NOTIFY_VANISH, onEntityVanish);
	Network.hookPacket(PACKET.ZC.STORE_ASSISTANT_DISAPPEAR, onEntityVanish);
	Network.hookPacket(PACKET.ZC.NOTIFY_MOVE, onEntityMove);
	Network.hookPacket(PACKET.ZC.STOPMOVE, onEntityStopMove);
	Network.hookPacket(PACKET.ZC.STOPMOVE_FORCE, onEntityStopMoveForce);
	Network.hookPacket(PACKET.ZC.NOTIFY_ACT, onEntityAction);
	Network.hookPacket(PACKET.ZC.NOTIFY_ACT2, onEntityAction);
	Network.hookPacket(PACKET.ZC.NOTIFY_ACT3, onEntityAction);
	Network.hookPacket(PACKET.ZC.NOTIFY_ACT_POSITION, onEntityActionPosition);
	Network.hookPacket(PACKET.ZC.NOTIFY_CHAT, onEntityTalk);
	Network.hookPacket(PACKET.ZC.SHOWSCRIPT, onEntityTalk);
	Network.hookPacket(PACKET.ZC.NPC_CHAT, onEntityTalkColor);
	Network.hookPacket(PACKET.ZC.ACK_REQNAME, onEntityIdentity);
	Network.hookPacket(PACKET.ZC.ACK_REQNAMEALL, onEntityIdentity);
	Network.hookPacket(PACKET.ZC.ACK_REQNAMEALL2, onEntityIdentity);
	Network.hookPacket(PACKET.ZC.ACK_REQNAMEALL3, onEntityIdentity);
	Network.hookPacket(PACKET.ZC.CHANGE_DIRECTION, onEntityDirectionChange);
	Network.hookPacket(PACKET.ZC.SPRITE_CHANGE, onEntityViewChange);
	Network.hookPacket(PACKET.ZC.SPRITE_CHANGE2, onEntityViewChange);
	Network.hookPacket(PACKET.ZC.NPCSPRITE_CHANGE, onNPCViewChange);
	Network.hookPacket(PACKET.ZC.USE_SKILL, onEntityUseSkill);
	Network.hookPacket(PACKET.ZC.USE_SKILL2, onEntityUseSkill);
	Network.hookPacket(PACKET.ZC.NOTIFY_SKILL, onEntityUseSkillToAttack);
	Network.hookPacket(PACKET.ZC.NOTIFY_SKILL2, onEntityUseSkillToAttack);
	Network.hookPacket(PACKET.ZC.NOTIFY_SKILL_POSITION, onEntityUseSkillToAttack);
	Network.hookPacket(PACKET.ZC.USESKILL_ACK, onEntityCastSkill);
	Network.hookPacket(PACKET.ZC.USESKILL_ACK2, onEntityCastSkill);
	Network.hookPacket(PACKET.ZC.USESKILL_ACK3, onEntityCastSkill); // New "Use Skill" packet. Fixes issues with Casting.
	Network.hookPacket(PACKET.ZC.STATE_CHANGE, onEntityOptionChange);
	Network.hookPacket(PACKET.ZC.STATE_CHANGE3, onEntityOptionChange);
	Network.hookPacket(PACKET.ZC.NPC_SHOWEFST_UPDATE, onEntityShowEfstUpdate);
	Network.hookPacket(PACKET.ZC.CONGRATULATION, onCongratulation);
	Network.hookPacket(PACKET.ZC.REMOVE_EFFECT, onRemoveEffect);
	Network.hookPacket(PACKET.ZC.C_MARKERINFO, onCrimsonMarker);
	Network.hookPacket(PACKET.ZC.MSG_STATE_CHANGE, onEntityStatusChange);
	Network.hookPacket(PACKET.ZC.MSG_STATE_CHANGE2, onEntityStatusChange);
	Network.hookPacket(PACKET.ZC.MSG_STATE_CHANGE3, onEntityStatusChange);
	Network.hookPacket(PACKET.ZC.MSG_STATE_CHANGE4, onEntityStatusChange);
	Network.hookPacket(PACKET.ZC.MSG_STATE_CHANGE5, onEntityStatusChange);
	Network.hookPacket(PACKET.ZC.STORE_ENTRY, onEntityCreateRoom);
	Network.hookPacket(PACKET.ZC.DISAPPEAR_ENTRY, onEntityDestroyRoom);
	Network.hookPacket(PACKET.ZC.BUYING_STORE_ENTRY, onEntityCreateRoom);
	Network.hookPacket(PACKET.ZC.DISAPPEAR_BUYING_STORE_ENTRY, onEntityDestroyRoom);
	Network.hookPacket(PACKET.ZC.ROOM_NEWENTRY, onEntityCreateRoom);
	Network.hookPacket(PACKET.ZC.DESTROY_ROOM, onEntityDestroyRoom);
	Network.hookPacket(PACKET.ZC.SKILL_ENTRY, onSkillAppear);
	Network.hookPacket(PACKET.ZC.SKILL_ENTRY2, onSkillAppear);
	Network.hookPacket(PACKET.ZC.SKILL_ENTRY3, onSkillAppear);
	Network.hookPacket(PACKET.ZC.SKILL_ENTRY4, onSkillAppear);
	Network.hookPacket(PACKET.ZC.SKILL_ENTRY5, onSkillAppear);
	Network.hookPacket(PACKET.ZC.SKILL_DISAPPEAR, onSkillDisapear);
	Network.hookPacket(PACKET.ZC.SKILL_UPDATE, onSkillUnitUpdate);
	Network.hookPacket(PACKET.ZC.DISPEL, onEntityCastCancel);
	Network.hookPacket(PACKET.ZC.HIGHJUMP, onEntityJump);
	Network.hookPacket(PACKET.ZC.FASTMOVE, onEntityFastMove);
	Network.hookPacket(PACKET.ZC.RESURRECTION, onEntityResurect);
	Network.hookPacket(PACKET.ZC.EMOTION, onEntityEmotion);
	Network.hookPacket(PACKET.ZC.NOTIFY_MONSTER_HP, onEntityLifeUpdate);
	Network.hookPacket(PACKET.ZC.HP_INFO_TINY, onEntityLifeUpdateTiny);
	Network.hookPacket(PACKET.ZC.QUEST_NOTIFY_EFFECT, onEntityQuestNotifyEffect);
	Network.hookPacket(PACKET.ZC.BLADESTOP, onBladeStopPacket);
	Network.hookPacket(PACKET.ZC.NOTIFY_EXP, onNotifyExp);
	Network.hookPacket(PACKET.ZC.NOTIFY_EXP2, onNotifyExp);
	Network.hookPacket(PACKET.ZC.BOSS_INFO, onMarkMvp);
	Network.hookPacket(PACKET.ZC.MVP, onEntityMvpReward);
	Network.hookPacket(PACKET.ZC.MVP_GETTING_ITEM, onEntityMvpRewardItemMessage);
	Network.hookPacket(PACKET.ZC.ACK_CHANGE_TITLE, onTitleChangeAck);
	Network.hookPacket(PACKET.ZC.HAT_EFFECT, onHatEffects);
}

/**
 * Clear per-session entity caches (clan emblems, pending transformations, life cache).
 */
function clearEntitySessionState() {
	for (const aid of Object.keys(clanEmblems)) {
		delete clanEmblems[aid];
	}
	EntityManager.clearSessionCaches();
}

export {
	clearEntitySessionState,
	onEntityActionPosition,
	onEntityAction,
	onEntitySpam,
	onEntityViewChange,
	onEntityMove,
	onEntityStopMove,
	onEntityStopMoveForce,
	onEntityJump,
	onEntityFastMove
};
