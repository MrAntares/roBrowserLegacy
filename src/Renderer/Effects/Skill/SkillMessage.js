/**
 * Renderer/Effects/Skill/SkillMessage.js
 *
 * A skill's damage (ZC_NOTIFY_SKILL) on its caster, as the official client plays it (RenderObject.cpp):
 *   - CGameActor::IsSkillWithoutAction: the skills whose caster takes no motion for their splash;
 *   - CGameActor::ProcessSkillMessage, the caster's AM_SKILL: its motion, its effects toward the target
 *     (CSession::PlaySkillEffect, the skill's hit effect) and one ActorDamageMessage a hit sent to the target, timed
 *     from the caster's attack motion, with the hit and follow effects the target plays as it lands.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port
 * (tests/reference/gen/SkillMessage.gen.js) in tests/renderer/SkillMessageDiff.test.js.
 */

import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toInt, toUint32, vcopy, vec3 } from '../RagEffect/CppRuntime.js';
import SK from 'DB/Skills/SkillConst.js';

const f32 = Math.fround;

/** CombatTypes.h: the damage types */
const DMG_ENDURE = 4;
const DMG_SPLASH = 5;
const DMG_SINGLE = 6;
const DMG_MULTI_HIT = 8;
const DMG_MULTI_HIT_ENDURE = 9;
const DMG_CRITICAL = 10;
const DMG_MULTI_HIT_CRITICAL = 13;
const DMG_SPLASH_ENDURE = 14;
/** the damage types ProcessSkillMessage plays */
const PLAYED_TYPES = new Set([
	DMG_ENDURE,
	DMG_SPLASH,
	DMG_SINGLE,
	DMG_MULTI_HIT,
	DMG_MULTI_HIT_ENDURE,
	DMG_MULTI_HIT_CRITICAL,
	DMG_SPLASH_ENDURE
]);
/** ... those that keep their hit count (any other is one hit) */
const MULTI_HIT_TYPES = new Set([DMG_MULTI_HIT, DMG_MULTI_HIT_ENDURE, DMG_MULTI_HIT_CRITICAL]);
/** ... and those whose further hits are sent */
const REPEATED_TYPES = new Set([DMG_SINGLE, DMG_MULTI_HIT, DMG_MULTI_HIT_ENDURE, DMG_MULTI_HIT_CRITICAL]);

/** ActorEnums.h: the messages */
const AM_SETPOS = 14;
const AM_WILL_BE_ATTACKED = 27;
const AM_SETCOUNT = 44;
const AM_WILL_BE_ATTACK = 108;
const AM_WILL_BE_ATTACKED2 = 130;
const AM_WILL_BE_ATTACKED2DASH = 133;
/** ... and the damage messages' actions */
const AM_ATTACKEDNOMOTION = 39;
const AM_ATTACKED_CRITICAL = 93;
const AM_ATTACKED_SKILL = 96;
const AM_ATTACKEDNOMOTION_SKILL = 97;
const AM_ATTACKED_MANYTIMES_CRITICAL = 148;
/** ActorEnums.h: the states and sprite actions */
const ST_ATTACK = 2;
const ST_ATTACK2 = 9;
const SPRITE_ACTION_ATTACK2 = 0x58;
const SPRITE_ACTION_SKILL = 0x60;
/** ModeMessage.h, Camera.h: the game mode's camera shake */
const MM_QUAKE = 122;
const CAMERA_SHAKE_DEFAULT = 0;
/** TalkType.h: the "minimize effects" option (/mineffect) */
const TT_MIN_EFFECT_ON_OFF = 229;
/** NoticeEnums.h: a monster's object type */
const NPC_MOB_TYPE = 5;
/** JobId.h: the archer skeletons, whose hits land 192 ms later */
const JT_ARCHER_SKELETON = 1016;
const JT_G_ARCHER_SKELETON = 1420;
/** the most hits a message keeps (more are one) */
const MAX_HIT_COUNT = 36;

/** the skills whose caster takes no motion for their splash */
const SKILLS_WITHOUT_ACTION = new Set([
	SK.MG_NAPALMBEAT,
	SK.AC_SHOWER,
	SK.MO_COMBOFINISH,
	SK.TK_STORMKICK,
	SK.NPC_FATALMENACE,
	SK.NC_VULCANARM,
	SK.SC_STARTMARK,
	SK.LG_CANNONSPEAR,
	SK.LG_OVERBRAND,
	SK.SR_EARTHSHAKER,
	SK.SR_FALLENEMPIRE,
	SK.SR_RAMPAGEBLASTER,
	SK.SR_WINDMILL,
	SK.GN_CART_TORNADO,
	SK.LG_OVERBRAND_BRANDISH,
	SK.SJ_FULLMOONKICK,
	SK.KO_BAKURETSU,
	SK.KO_HAPPOKUNAI,
	SK.SU_SV_STEMSPEAR,
	SK.SU_SVG_SPIRIT,
	SK.AG_ASTRAL_STRIKE,
	SK.AG_CRIMSON_ARROW,
	SK.IQ_MASSIVE_F_BLASTER,
	SK.IQ_EXPOSION_BLASTER,
	SK.IQ_FIRST_BRAND,
	SK.IQ_SECOND_FLAME,
	SK.IQ_THIRD_FLAME_BOMB,
	SK.CD_PETITIO,
	SK.CD_FRAMEN,
	SK.ABC_CHAIN_REACTION_SHOT
]);

/** the skills whose caster's arrow is not drawn (with those its CSkillAction says) */
const NO_ARROW_SKILLS = new Set([SK.SC_TRIANGLESHOT, SK.ABC_CHAIN_REACTION_SHOT, SK.ABC_FRENZY_SHOT]);

/** the splash skills whose message carries the skill's hit and follow effects (FindSkillEffectId, ...FollowEffect) */
const SPLASH_EFFECT_SKILLS = new Set([
	SK.AG_DESTRUCTIVE_HURRICANE,
	SK.AG_CRYSTAL_IMPACT,
	SK.AG_CRYSTAL_IMPACT_ATK,
	SK.AG_STORM_CANNON,
	SK.AG_CRIMSON_ARROW,
	SK.AG_CRIMSON_ARROW_ATK,
	SK.AG_FROZEN_SLASH,
	SK.IQ_OLEUM_SANCTUM,
	SK.IQ_EXPOSION_BLASTER,
	SK.IQ_FIRST_BRAND,
	SK.SHC_FATAL_SHADOW_CROW,
	SK.MT_AXE_STOMP,
	SK.MT_RUSH_QUAKE,
	SK.MT_A_MACHINE,
	SK.ABC_ABYSS_DAGGER,
	SK.ABC_ABYSS_STRIKE,
	SK.WH_HAWKBOOMERANG,
	SK.ABC_FROM_THE_ABYSS_ATK,
	SK.NPC_BO_THROWROCK,
	SK.NPC_BO_WOODEN_ATTACK
]);

/** the splash skills that play nothing more without a target, endured or not */
const CLOUD_KILLS = new Set([SK.SO_CLOUD_KILL, SK.NPC_CLOUD_KILL]);
/** ... and those that do not when not endured */
const SPLASHES_WITHOUT_TARGET = new Set([SK.SU_SV_ROOTTWIST_ATK, SK.GN_CARTCANNON]);

/** the skills that keep the caster's attack speed */
const KEEP_SPEED_SKILLS = new Set([SK.NC_BOOSTKNUCKLE, SK.NC_PILEBUNKER, SK.CR_ACIDDEMONSTRATION, SK.KO_HUUMARANKA]);

/** the skills that keep the caster's motion */
const KEEP_MOTION_SKILLS = new Set([
	SK.NV_TRICKDEAD,
	SK.MO_TRIPLEATTACK,
	SK.MO_EXTREMITYFIST,
	SK.MO_CHAINCOMBO,
	SK.MO_COMBOFINISH,
	SK.CH_TIGERFIST,
	SK.LG_OVERBRAND,
	SK.SR_DRAGONCOMBO,
	SK.SR_EARTHSHAKER,
	SK.SR_FALLENEMPIRE,
	SK.LG_OVERBRAND_BRANDISH,
	SK.SJ_NEWMOONKICK,
	SK.ABC_CHAIN_REACTION_SHOT_ATK
]);

/** the summoned machines' attack sounds, placed at the caster */
const SUMMON_SOUNDS = {
	[SK.ABR_BATTLE_BUSTER]: 'effect\\MT_SUMMON_ABR_BATTLE_WARIOR.wav',
	[SK.ABR_DUAL_CANNON_FIRE]: 'effect\\MT_SUMMON_ABR_DUAL_CANNON.wav',
	[SK.ABR_INFINITY_BUSTER]: 'effect\\MT_SUMMON_ABR_INFINITY.wav'
};

/** the combo's follow effect by level, from the first */
const COMBO_FOLLOWS = {
	2: EF.EF_COMBOATTACK2,
	3: EF.EF_COMBOATTACK3,
	4: EF.EF_COMBOATTACK4,
	5: EF.EF_COMBOATTACK5
};

/** the hit effects the client sets by skill, and the follow effects it changes ({ hit, follow }) */
const HIT_EFFECTS = {
	[SK.SM_MAGNUM]: { hit: EF.EF_FIREHIT },
	[SK.MG_FIREBALL]: { hit: EF.EF_FIREHIT },
	[SK.MG_FIREBOLT]: { hit: EF.EF_FIREHIT },
	[SK.MS_MAGNUM]: { hit: EF.EF_FIREHIT },
	[SK.MG_COLDBOLT]: { hit: EF.EF_COLDHIT },
	[SK.MG_FROSTDIVER]: { hit: EF.EF_COLDHIT },
	[SK.MG_LIGHTNINGBOLT]: { hit: EF.EF_WINDHIT },
	[SK.KN_PIERCE]: { hit: -1 },
	[SK.KN_BRANDISHSPEAR]: { hit: -1 },
	[SK.KN_SPEARSTAB]: { hit: -1 },
	[SK.KN_SPEARBOOMERANG]: { hit: -1 },
	[SK.HT_BLITZBEAT]: { hit: -1 },
	[SK.NPC_WATERATTACK]: { hit: -1 },
	[SK.NPC_GROUNDATTACK]: { hit: -1 },
	[SK.NPC_FIREATTACK]: { hit: -1 },
	[SK.NPC_WINDATTACK]: { hit: -1 },
	[SK.NPC_POISONATTACK]: { hit: -1 },
	[SK.NPC_HOLYATTACK]: { hit: -1 },
	[SK.NPC_UNDEADATTACK]: { hit: -1 },
	[SK.LK_SPIRALPIERCE]: { hit: -1 },
	[SK.NPC_FIREBREATH]: { hit: -1 },
	// the client's numbers from here: 0x93, 0x0, 0xB4, 0x225, 0x61F, ...
	[SK.WZ_EARTHSPIKE]: { hit: EF.EF_EARTHHIT },
	[SK.WZ_HEAVENDRIVE]: { hit: EF.EF_EARTHHIT },
	[SK.NPC_GROUNDDRIVE]: { hit: EF.EF_EARTHHIT },
	[SK.AS_SONICBLOW]: { hit: 0 },
	[SK.NPC_DARKNESSATTACK]: { hit: EF.EF_HITDARK },
	[SK.SP_CURSEEXPLOSION]: { hit: EF.EF_HITDARK },
	[SK.SP_SPA]: { hit: EF.EF_HITDARK },
	[SK.SL_STIN]: { hit: EF.EF_BLUE_HIT },
	[SK.SL_STUN]: { hit: EF.EF_BLUE_HIT },
	[SK.GC_CROSSIMPACT]: { hit: EF.EF_NEW_CROSSIMPACT_TARGET },
	[SK.WL_SOULEXPANSION]: { hit: EF.EF_NEW_SOULEXPANSION_HIT, follow: EF.EF_NEW_SOULEXPANSION_HIT_BOTTOM },
	[SK.LG_CANNONSPEAR]: { follow: EF.EF_NEW_CRITICALATTACK },
	[SK.LG_OVERBRAND]: { hit: EF.EF_NEW_OVERBRAND_HIT },
	[SK.LG_OVERBRAND_BRANDISH]: { hit: EF.EF_NEW_OVERBRAND_HIT },
	[SK.WM_REVERBERATION]: { hit: EF.EF_NEW_REVERBERATION_HIT },
	[SK.SO_EARTHGRAVE]: { hit: EF.EF_NEW_EARTHGRAVE_HIT },
	[SK.IQ_MASSIVE_F_BLASTER]: {
		hit: EF.EF_MASSIVE_FLAME_BLASTER_HIT,
		follow: EF.EF_MASSIVE_FLAME_BLASTER_HIT_BOTTOM
	},
	[SK.CD_ARBITRIUM_ATK]: { hit: EF.EF_ARBITRIUM_HIT },
	[SK.ABC_DEFT_STAB]: { hit: EF.EF_DEFT_STAB },
	[SK.ABC_FRENZY_SHOT]: { hit: EF.EF_FRENZY_SHOT_HIT }
};

/** the damage messages' actions by damage type, AM_ATTACKED_SKILL for the others */
const DAMAGE_ACTIONS = {
	[DMG_ENDURE]: AM_ATTACKEDNOMOTION,
	[DMG_MULTI_HIT_ENDURE]: AM_ATTACKEDNOMOTION,
	[DMG_SINGLE]: AM_ATTACKEDNOMOTION_SKILL,
	[DMG_CRITICAL]: AM_ATTACKED_CRITICAL,
	[DMG_MULTI_HIT_CRITICAL]: AM_ATTACKED_MANYTIMES_CRITICAL
};

/**
 * the skills whose first message goes with its damage as the value (a total shown at once): [message, ms later].
 * The kicks (AM_WILL_BE_ATTACKED2) send their further hits as AM_WILL_BE_ATTACKED2DASH.
 */
const FIRST_MESSAGES = {
	[SK.MO_COMBOFINISH]: [AM_WILL_BE_ATTACKED, 0],
	[SK.CH_TIGERFIST]: [AM_WILL_BE_ATTACKED, 0],
	[SK.WL_TETRAVORTEX_FIRE]: [AM_WILL_BE_ATTACKED, 0],
	[SK.SR_EARTHSHAKER]: [AM_WILL_BE_ATTACKED, 0],
	[SK.SR_FALLENEMPIRE]: [AM_WILL_BE_ATTACKED, 0],
	[SK.SR_TIGERCANNON]: [AM_WILL_BE_ATTACKED, 0],
	[SK.WL_TETRAVORTEX_WATER]: [AM_WILL_BE_ATTACKED, 500],
	[SK.WL_TETRAVORTEX_WIND]: [AM_WILL_BE_ATTACKED, 1000],
	[SK.WL_TETRAVORTEX_GROUND]: [AM_WILL_BE_ATTACKED, 1500],
	[SK.TK_DOWNKICK]: [AM_WILL_BE_ATTACKED2, 300],
	[SK.TK_TURNKICK]: [AM_WILL_BE_ATTACKED2, 300],
	[SK.SJ_SOLARBURST]: [AM_WILL_BE_ATTACKED2, 300],
	[SK.SJ_PROMINENCEKICK]: [AM_WILL_BE_ATTACKED2, 300],
	[SK.TK_STORMKICK]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.TK_COUNTER]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.TK_JUMPKICK]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.SR_RAMPAGEBLASTER]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.SR_KNUCKLEARROW]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.SR_CRESCENTELBOW_AUTOSPELL]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.SJ_FULLMOONKICK]: [AM_WILL_BE_ATTACKED2, 0],
	[SK.SJ_FLASHKICK]: [AM_WILL_BE_ATTACKED2, 0]
};

/** the skills whose further hits each carry the skill's follow effect */
const FOLLOW_EACH_HIT = new Set([
	SK.AG_SOUL_VC_STRIKE,
	SK.IQ_SECOND_FAITH,
	SK.IQ_SECOND_JUDGEMENT,
	SK.CD_EFFLIGO,
	SK.SHC_SAVAGE_IMPACT,
	SK.SHC_ETERNAL_SLASH,
	SK.BO_ACIDIFIED_ZONE_WATER,
	SK.BO_ACIDIFIED_ZONE_GROUND,
	SK.BO_ACIDIFIED_ZONE_WIND,
	SK.BO_ACIDIFIED_ZONE_FIRE,
	SK.EM_DIAMOND_STORM,
	SK.EM_TERRA_DRIVE,
	SK.ABC_CHAIN_REACTION_SHOT_ATK,
	SK.EM_ELEMENTAL_BUSTER_FIRE,
	SK.EM_ELEMENTAL_BUSTER_WATER,
	SK.EM_ELEMENTAL_BUSTER_WIND,
	SK.EM_ELEMENTAL_BUSTER_GROUND,
	SK.EM_ELEMENTAL_BUSTER_POISON,
	SK.MH_TWISTER_CUTTER,
	SK.MH_ABSOLUTE_ZEPHYR,
	SK.MH_BLAZING_AND_FURIOUS
]);

/** a frame sequence's duration that is the actor's skill animation value (CSession::FindActorSkillAnimationValue) */
const SKILL_ANIMATION = 'skill animation';

/**
 * The caster's frames after the hit: [sequence interval (0: none set), action, first frame, last frame, duration]
 * (SetFrameSequence(action, first, last, action, last, 1, duration))
 */
const CASTER_FRAMES = {
	[SK.MO_TRIPLEATTACK]: [4, SPRITE_ACTION_ATTACK2, 0, 7, SKILL_ANIMATION],
	[SK.MO_CHAINCOMBO]: [0, SPRITE_ACTION_SKILL, 5, 5, SKILL_ANIMATION],
	[SK.MO_COMBOFINISH]: [6, SPRITE_ACTION_SKILL, 1, 2, SKILL_ANIMATION],
	[SK.CH_PALMSTRIKE]: [0, SPRITE_ACTION_SKILL, 3, 4, 1],
	[SK.CH_TIGERFIST]: [6, SPRITE_ACTION_SKILL, 4, 4, SKILL_ANIMATION],
	[SK.SR_DRAGONCOMBO]: [6, SPRITE_ACTION_SKILL, 4, 4, SKILL_ANIMATION],
	[SK.SR_SKYNETBLOW]: [6, SPRITE_ACTION_SKILL, 5, 5, SKILL_ANIMATION],
	[SK.SR_TIGERCANNON]: [6, SPRITE_ACTION_SKILL, 5, 5, SKILL_ANIMATION],
	[SK.SR_EARTHSHAKER]: [6, SPRITE_ACTION_SKILL, 1, 2, SKILL_ANIMATION],
	[SK.SR_FALLENEMPIRE]: [6, SPRITE_ACTION_SKILL, 3, 3, SKILL_ANIMATION],
	[SK.RL_FALLEN_ANGEL]: [4, SPRITE_ACTION_ATTACK2, 0, 7, 3500],
	[SK.AG_DEADLY_PROJECTION]: [0, SPRITE_ACTION_SKILL, 1, 3, 500],
	[SK.AG_SOUL_VC_STRIKE]: [0, SPRITE_ACTION_SKILL, 1, 3, 500],
	[SK.AG_ASTRAL_STRIKE]: [0, SPRITE_ACTION_SKILL, 1, 3, 500],
	[SK.TR_RETROSPECTION]: [0, SPRITE_ACTION_SKILL, 1, 3, 500],
	[SK.TR_SOUNDBLEND]: [0, SPRITE_ACTION_SKILL, 1, 3, 500],
	[SK.IQ_THIRD_PUNISH]: [4, SPRITE_ACTION_SKILL, 2, 2, 500],
	[SK.IQ_THIRD_FLAME_BOMB]: [4, SPRITE_ACTION_SKILL, 2, 2, 500],
	[SK.IQ_THIRD_CONSECRATION]: [4, SPRITE_ACTION_SKILL, 2, 2, 500]
};

/** the client's sound call for an effect sound: at the listener, volume 250, 40, 1.0 */
function playWave(name) {
	rt.g_soundMgr.PlayWave(name, 0.0, 0.0, 0.0, 250, 40, 1.0, 0);
}

/** the game mode's camera shake */
function quake() {
	rt.g_modeMgr.GetGameMode().SendMsg(MM_QUAKE, CAMERA_SHAKE_DEFAULT, 0, 0, 0);
}

/** LaunchEffect on an actor at its own place */
function launch(actor, effectId) {
	return actor.LaunchEffect(effectId, vec3(0.0, 0.0, 0.0), 0.0);
}

/** an effect launched from the caster that flies to the target */
function launchToward(caster, target, effectId) {
	const effect = launch(caster, effectId);
	if (effect !== null) {
		const position = vcopy(target.render.position);
		effect.SendMsg(null, AM_SETPOS, 0, position, 0, 0, 0, 0);
	}
}

/** the delay (ms) before a hit lands: the caster's attack motion at its speed, as the client's unsigned */
function attackDelay(actor) {
	return toUint32(f32(f32(actor.attackMotion * actor.render.speed) * 24.0));
}

/** a damage message's fields, all of them (ActorDamageMessage) */
function fillMessage(message, caster, fields) {
	message.targetAid = caster.hitTargetAid;
	message.action = fields.action;
	message.damage = fields.damage;
	message.time = (rt.timeGetTime() + fields.delay) >>> 0;
	message.attackerAid = caster.render.accountId;
	message.cellX = fields.cellX;
	message.cellY = fields.cellY;
	message.hitEffect = fields.hitEffect;
	message.effectId = fields.followEffect;
	message.monsterValue = fields.level;
	message.motionSpeed = fields.motionSpeed;
	message.blueDamage = 0;
	message.skillId = fields.skillId;
	message.skillTarget = 0;
}

/** the caster's frames and the skill's own effects once its first message is sent */
function playCasterFrames(caster, target, skillId) {
	const frames = CASTER_FRAMES[skillId];
	if (frames) {
		const [interval, action, first, last, duration] = frames;
		if (interval) {
			caster.SetSequenceInterval(interval);
		}
		const value =
			duration === SKILL_ANIMATION
				? rt.g_session.FindActorSkillAnimationValue(caster.render.accountId)
				: duration;
		caster.SetFrameSequence(action, first, last, action, last, 1, value, 0);
	}
	switch (skillId) {
		case SK.MO_INVESTIGATE:
		case SK.MO_FINGEROFFENSIVE:
		case SK.SR_RIDEINLIGHTNING:
			if (caster.objectType !== NPC_MOB_TYPE) {
				caster.SetSequenceInterval(10);
				// a Doram's 2nd attack, frames 4-5, else the skill's frames 3-4
				const doram = rt.g_session.IsDoramJob(caster.GetEffectiveJob(-1)) == true;
				const [action, first, last] = doram ? [SPRITE_ACTION_ATTACK2, 4, 5] : [SPRITE_ACTION_SKILL, 3, 4];
				caster.SetFrameSequence(action, first, last, action, last, 1, 1100, 0);
			}
			break;
		case SK.MO_EXTREMITYFIST:
			if (caster.objectType !== NPC_MOB_TYPE) {
				caster.SetSequenceInterval(4);
				caster.SetFrameSequence(SPRITE_ACTION_ATTACK2, 0, 7, SPRITE_ACTION_ATTACK2, 7, 1, 3500, 0);
				caster.isAsuraAttack = 1;
			}
			break;
		case SK.MO_CHAINCOMBO:
			launch(target, EF.EF_TEIHIT1);
			launch(caster, EF.EF_GUMGANG3);
			launch(target, EF.EF_CHAINCOMBO);
			break;
		case SK.MO_COMBOFINISH:
			quake();
			playWave('effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav'); // mon_맹룡과강
			launch(caster, EF.EF_GUMGANG3);
			launch(caster, EF.EF_HITLINE);
			break;
		case SK.CH_PALMSTRIKE:
			quake();
			playWave('effect\\\xb8\xcd\xc8\xa3\xb0\xe6\xc6\xc4\xbb\xea.wav'); // 맹호경파산
			launch(target, EF.EF_HITLINE2);
			break;
		case SK.CH_TIGERFIST:
			quake();
			launch(caster, EF.EF_BASH3D2);
			launch(caster, EF.EF_GUMGANG3);
			break;
		case SK.CH_CHAINCRUSH:
			launch(caster, EF.EF_GUMGANG3);
			launchToward(caster, target, EF.EF_CHEMICAL2DASH);
			break;
		case SK.SR_EARTHSHAKER:
			if (!caster.HasId(EF.EF_ELECTRIC4)) {
				quake();
				playWave('effect\\SR_EARTHSHAKER.wav');
				launch(caster, EF.EF_GUMGANG5);
				launch(caster, EF.EF_ELECTRIC4);
			}
			break;
		case SK.SR_FALLENEMPIRE:
			quake();
			playWave('effect\\SR_FALLENEMPIRE.wav');
			rt.g_effectMgr.Spawn(target.render.accountId, EF.EF_NEW_FALLENEMPIRE, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
			rt.g_effectMgr.Spawn(
				target.render.accountId,
				EF.EF_NEW_FALLENEMPIRE_BOTTOM,
				vec3(0.0, 0.0, 0.0),
				0,
				-1,
				0,
				0
			);
			break;
		case SK.SR_RAMPAGEBLASTER:
			if (target !== caster) {
				launch(target, EF.EF_BLUE_HIT);
				launch(target, EF.EF_QUAKEBODY3);
				launchToward(caster, target, EF.EF_FIREBALL4);
			}
			break;
		case SK.RL_QD_SHOT:
			launch(target, EF.EF_TEIHIT1);
			launch(target, EF.EF_CHAINCOMBO);
			break;
	}
}

/** a further hit's changes to the message, by skill */
function changeFurtherHit(message, skillId, previous) {
	switch (skillId) {
		case SK.MO_CHAINCOMBO:
			message.effectId = EF.EF_SONICBLOWHIT;
			break;
		case SK.WL_CRIMSONROCK:
			message.effectId = EF.EF_NEW_CRIMSONROCK_SUB;
			if (rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
				message.effectId = -1;
			}
			break;
		case SK.WL_COMET:
			// the explosion every other hit
			if (previous & 1) {
				message.hitEffect = -1;
			} else if (rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
				message.hitEffect = EF.EF_MINEFFECT_COMET_SUB_EXP;
				message.effectId = EF.EF_MINEFFECT_COMET_SUB_EXP_BOTTOM;
			} else {
				message.hitEffect = EF.EF_NEW_COMET_SUB_EXP;
				message.effectId = EF.EF_NEW_COMET_SUB_EXP_BOTTOM;
			}
			break;
		case SK.LG_RAYOFGENESIS:
		case SK.NPC_RAYOFGENESIS:
			message.effectId = EF.EF_NEW_RAYOFGENESIS_HIT;
			break;
	}
	if (FOLLOW_EACH_HIT.has(skillId)) {
		message.effectId = rt.g_session.FindSkillFollowEffect(skillId);
	} else if (skillId === SK.ABC_DEFT_STAB) {
		message.hitEffect = -1;
		message.effectId = rt.g_session.FindSkillFollowEffect(skillId);
	}
}

export const SkillMessageMethods = {
	/**
	 * CGameActor::IsSkillWithoutAction
	 *
	 * @param {number} skillId
	 * @return {boolean}
	 */
	IsSkillWithoutAction(skillId) {
		return SKILLS_WITHOUT_ACTION.has(skillId) || rt.g_skillActionMgr.IsSkillWithoutMotion(skillId);
	},

	/**
	 * CGameActor::ProcessSkillMessage, on the caster
	 *
	 * @param {object} sender
	 * @param {object} info ActorSkillInfo: type, hitCount, skillId, level, damage, targetAid, cellX, cellY,
	 *   attackSpeed, motionSpeed
	 */
	ProcessSkillMessage(sender, info, argument2, argument3) {
		const mode = rt.g_modeMgr.GetGameMode();
		let type = info.type;
		let hitCount = info.hitCount;
		const skillId = info.skillId;
		const { cellX, cellY, attackSpeed, motionSpeed } = info;
		if (hitCount <= 0 || hitCount > MAX_HIT_COUNT) {
			hitCount = 1;
		}
		// Pierce's level is its hit count (the target's size)
		const level = skillId !== SK.KN_PIERCE ? info.level : hitCount;
		const damage = toInt(info.damage / hitCount);
		this.hitTargetAid = info.targetAid;

		// the target: the player, an actor, else a skill unit (no message to it)
		let target;
		let known = false;
		if (rt.g_session.m_aid === info.targetAid) {
			target = mode.scene.player;
			known = true;
		} else {
			target = mode.scene.GetGameActorByAID(info.targetAid);
			if (target !== null) {
				known = true;
			} else {
				target = mode.scene.GetSkillByAID(this.hitTargetAid);
			}
		}

		// where the effects aim: the target, else the player's place mirrored about the caster (as the client
		// computes it; with no target nothing reads it, the effects below stop first)
		let targetPos;
		if (target !== null) {
			if (known) {
				this.SendValueMessage(target.render.position, this.GetEffectCounter(skillId));
			}
			targetPos = vcopy(target.render.position);
			target.GetEffectiveJob(-1);
		} else {
			const player = mode.scene.player.render.position;
			const own = this.render.position;
			targetPos = vec3(
				f32(own.x - f32(player.x - own.x)),
				f32(own.y - f32(player.y - own.y)),
				f32(own.z - f32(player.z - own.z))
			);
		}

		if (!MULTI_HIT_TYPES.has(type)) {
			hitCount = 1;
		}
		if (NO_ARROW_SKILLS.has(skillId) || rt.g_skillActionMgr.SuppressAttackSkillArrow(skillId)) {
			this.SetArrowEffectSuppressed(1);
		}
		if (!PLAYED_TYPES.has(type)) {
			return;
		}

		const message = makeStruct('ActorDamageMessage');
		const motionScale = f32(f32(motionSpeed) / 288.0);

		// a splash: the skill's effects, then (unless it has no action) one message to the target, and no more
		if (type === DMG_SPLASH || type === DMG_SPLASH_ENDURE) {
			const endured = type === DMG_SPLASH_ENDURE;
			if (!endured && (skillId === SK.SC_STARTMARK || skillId === SK.NPC_FATALMENACE)) {
				this.SetAnimationSpeed(f32(f32(f32(attackSpeed) / 432.0) * rt.g_effectIconRadius));
			}
			rt.g_session.PlaySkillEffect(skillId, hitCount, this, target);
			if (target !== null) {
				if (!this.IsSkillWithoutAction(skillId)) {
					const listed = !endured && SPLASH_EFFECT_SKILLS.has(skillId);
					const delay = attackDelay(this);
					fillMessage(message, this, {
						action: endured ? AM_ATTACKEDNOMOTION_SKILL : AM_ATTACKED_SKILL,
						damage,
						delay,
						cellX,
						cellY,
						hitEffect: listed ? rt.g_session.FindSkillEffectId(skillId) : -1,
						followEffect: listed ? rt.g_session.FindSkillFollowEffect(skillId) : -1,
						level,
						motionSpeed: motionScale,
						skillId
					});
					target.SendMsg(this, AM_WILL_BE_ATTACKED, message, 0, 0, 0, 0, 0);
					return;
				}
			} else if (CLOUD_KILLS.has(skillId) || (!endured && SPLASHES_WITHOUT_TARGET.has(skillId))) {
				return;
			}
		}

		// the caster's motion and cast effect
		const castEffect = { v: 0 };
		const motion = { v: 0 };
		rt.g_session.GetSkillActionInfo2(skillId, castEffect, motion);
		if (!KEEP_SPEED_SKILLS.has(skillId) && !rt.g_skillActionMgr.KeepSkillAttackSpeed(skillId)) {
			this.SetModifyFactorOfmotionSpeed(attackSpeed);
		}
		let keepMotion;
		if (KEEP_MOTION_SKILLS.has(skillId)) {
			keepMotion = true;
		} else if (skillId === SK.NC_ARMSCANNON) {
			keepMotion = type === DMG_MULTI_HIT;
		} else {
			keepMotion = rt.g_skillActionMgr.KeepSkillAttackMotion(skillId, type);
		}
		if (!keepMotion) {
			this.SetState(motion.v, 1);
		}
		if (rt.ShowsCastEffect(skillId) && level !== -2) {
			const effect = launch(this, castEffect.v);
			if (effect !== null) {
				effect.SendMsg(null, AM_SETCOUNT, 0, hitCount, 0, 0, 0, 0);
			}
		}
		if (type !== DMG_SPLASH) {
			rt.g_session.PlaySkillEffect(skillId, hitCount, this, target);
		}
		if (
			target !== null &&
			target !== this &&
			!rt.g_skillActionMgr.KeepSkillAttackMotion(skillId, type) &&
			this.render.state !== ST_ATTACK2 &&
			this.render.state !== ST_ATTACK
		) {
			this.Face(targetPos.x, targetPos.z);
		}
		const player = vcopy(mode.scene.player.render.position);
		if (skillId in SUMMON_SOUNDS) {
			const own = this.render.position;
			rt.g_soundMgr.PlayWave(
				SUMMON_SOUNDS[skillId],
				f32(own.x - player.x),
				own.y,
				f32(own.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}

		let delay = attackDelay(this);
		if (this.GetEffectiveJob(-1) === JT_ARCHER_SKELETON || this.GetEffectiveJob(-1) === JT_G_ARCHER_SKELETON) {
			delay = (delay + 0xc0) >>> 0;
		}
		if (target === null) {
			return;
		}

		// the skill's effect from the caster toward the target
		const skillEffect = rt.g_session.FindSkillEffectId(skillId);
		let followEffect = rt.g_session.FindSkillFollowEffect(skillId);
		if (followEffect === EF.EF_COMBOATTACK1 && level in COMBO_FOLLOWS) {
			followEffect = COMBO_FOLLOWS[level];
		}
		const launched = launch(this, skillEffect);
		if (launched !== null) {
			launched.SendMsg(null, AM_SETCOUNT, 0, hitCount, 0, 0, 0, 0);
			launched.SendMsg(null, AM_SETPOS, 0, targetPos, 0, 0, 0, 0);
		}

		// the hit effect: the basic one (0) for the older skills, the Taekwon and Soul Linker ones none
		let hitEffect = !(skillId >= SK.TK_RUN && skillId <= SK.SL_SKA) && skillId < SK.TK_MISSION ? 0 : -1;
		const own = HIT_EFFECTS[skillId];
		if (own) {
			if ('hit' in own) {
				hitEffect = own.hit;
			}
			if ('follow' in own) {
				followEffect = own.follow;
			}
		} else if (skillId === SK.ALL_RESURRECTION) {
			// on the undead
			if (damage !== 0) {
				hitEffect = EF.EF_HOLYHIT;
				followEffect = -1;
			}
		} else if (skillId === SK.NPC_CRITICALSLASH) {
			type = DMG_CRITICAL;
		} else if (skillId === SK.LG_EARTHDRIVE) {
			if (rt.g_session.m_aid !== this.hitTargetAid) {
				hitEffect = EF.EF_NEW_EARTHDRIVE_TARGET;
			}
		}

		const action = type in DAMAGE_ACTIONS ? DAMAGE_ACTIONS[type] : AM_ATTACKED_SKILL;
		fillMessage(message, this, {
			action,
			damage,
			delay,
			cellX,
			cellY,
			hitEffect,
			followEffect,
			level,
			motionSpeed: motionScale,
			skillId
		});
		if (skillId === SK.PR_TURNUNDEAD) {
			message.time = (message.time + 500) >>> 0;
		}
		if (skillId in FIRST_MESSAGES) {
			const [id, later] = FIRST_MESSAGES[skillId];
			message.time = (message.time + later) >>> 0;
			target.SendMsg(this, id, message, damage, 0, 0, 0, 0);
		} else {
			target.SendMsg(this, AM_WILL_BE_ATTACKED, message, hitCount === 1 ? 0 : damage, 0, 0, 0, 0);
		}

		message.effectId = -1;
		playCasterFrames(this, target, skillId);
		if (!REPEATED_TYPES.has(type)) {
			return;
		}

		// the further hits, g_multiHitInterval apart (Pierce's 80 ms more), each with the running total
		const kicks = skillId in FIRST_MESSAGES && FIRST_MESSAGES[skillId][0] === AM_WILL_BE_ATTACKED2;
		let total = damage;
		for (let hit = 1; hit < hitCount; hit++) {
			message.effectId = -1;
			message.skillTarget = hit;
			if (skillId === SK.KN_PIERCE) {
				message.time = (message.time + (rt.g_multiHitInterval + 80)) >>> 0;
				total = total + damage;
				message.action = action;
				message.damage = damage;
				target.SendMsg(this, AM_WILL_BE_ATTACKED, message, total, 0, 0, 0, 0);
				continue;
			}
			message.time = (message.time + rt.g_multiHitInterval) >>> 0;
			total = total + damage;
			message.damage = damage;
			if (skillId === SK.CH_CHAINCRUSH) {
				// the caster's own step forward
				message.action = AM_WILL_BE_ATTACK;
				this.SendMsg(this, AM_WILL_BE_ATTACKED, message, 0, 0, 0, 0, 0);
			}
			changeFurtherHit(message, skillId, hit - 1);
			message.action = action;
			target.SendMsg(this, kicks ? AM_WILL_BE_ATTACKED2DASH : AM_WILL_BE_ATTACKED, message, total, 0, 0, 0, 0);
		}
	}
};
