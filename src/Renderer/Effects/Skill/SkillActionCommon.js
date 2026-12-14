/**
 * Renderer/Effects/Skill/SkillActionCommon.js
 *
 * What the client's CSkillAction family shares (Contents/Skills/SkillInfo.h, SkillInfo.cpp and the SkillAction*.cpp
 * files' little helpers):
 * - the three action base classes, CSkillAction, CEfstAction and CSkillObjectAction, with their virtual defaults
 *   (all empty, or a fixed answer);
 * - the class tree of the converted actions (which class each one derives from), as C++ resolves their virtual calls;
 * - SkillInfo.cpp's skill lists (IsSupportSkill, IsOptionalSelfTargetSkill, ShowsCastEffect,
 *   HidesUseFailureMessage) and the manager's lookups (GetSkillActionMgr, CreateSkillAction...);
 * - the helpers the action classes call: CellWorldPosition, ScreenDirection, RandomInRange, RandomBelow,
 *   ClampedRandom, SpawnAt, Add.
 *
 * Written for roBrowser to do what the official client does, checked against the reference port of the client
 * (tests/reference/gen/SkillActionHandlers.gen.js, tests/reference/gen/EfstActionHandlers.gen.js, tests/reference/gen/SkillObjectActionHandlers.gen.js, which all
 * begin with the same free functions) by tests/renderer/SkillActionCommonDiff.test.js.
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import SK from 'DB/Skills/SkillConst.js';

// ---------------------------------------------------------------- the base classes (SkillInfo.h)

/** CSkillAction's motions (SkillInfo.h): the cast and attack motions an action does not choose itself */
export const DEFAULT_SKILL_CAST_MOTION = 8;
export const DEFAULT_SKILL_ATTACK_MOTION = 7;

/** CEfstAction::GetEfstBeginMessage / GetEfstEndMessage's colours (SkillActionAlitea.cpp:1702, 1708) */
export const EFST_BEGIN_MESSAGE_COLOR = 0xffff00;
export const EFST_END_MESSAGE_COLOR = 0xff;

/**
 * CSkillAction (SkillInfo.h): a skill's handlers, made by CSkillActionMgr for each call. Every virtual does nothing
 * or answers no, except the motions: cast motion 8, attack motion 7.
 */
export class CSkillAction {
	IsSupport() {
		return false;
	}
	GetSkillCastMotion() {
		return DEFAULT_SKILL_CAST_MOTION;
	}
	GetSkillAttackMotion() {
		return DEFAULT_SKILL_ATTACK_MOTION;
	}
	KeepSkillAttackMotion(skillMessageType) {
		return false;
	}
	IsSkillWithoutMotion() {
		return false;
	}
	KeepSkillAttackSpeed() {
		return false;
	}
	SuppressSupportSkillArrow() {
		return false;
	}
	SuppressAttackSkillArrow() {
		return false;
	}
	OnSkillCast(level, source) {}
	OnTargetSkillCast(source, target, delay) {}
	OnGroundSkillCast(level, source, position) {}
	OnSkillEffect(level, source, target) {}
	OnGroundSkillEffect(position, level, actor) {}
	UseGroundSkillLastFrame() {
		return false;
	}
	GetSkillScopeType() {
		return 0;
	}
	OnSkillHit(source, target, targetSkill) {}
	OnSkillDamage(source, target, hitIndex) {}
}

/** CEfstAction (SkillInfo.h): a status's handlers; begin and end messages with no text */
export class CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {}
	OnEfstEnd(efstId, value, value2, value3, actor) {}
	OnEfstUpdate(efstId, value, value2, value3, actor) {}
	/** EfstActionMessage { text, color } */
	GetEfstBeginMessage() {
		return { text: null, color: EFST_BEGIN_MESSAGE_COLOR };
	}
	GetEfstEndMessage() {
		return { text: null, color: EFST_END_MESSAGE_COLOR };
	}
}

/** CSkillObjectAction (SkillInfo.h): a skill unit's handlers as it appears and goes */
export class CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {}
	OnSkillObjectRemove(object) {}
}

// ---------------------------------------------------------------- the class tree

/**
 * The converted action classes that derive from another action class than their family's root (the class
 * declarations in SkillAction*.cpp); CSkillAction_DamageWereRaptorForm has two bases, AnimalForm first.
 */
const DERIVED_FROM = {
	CEfstAction_ChangeSize: ['CEfstAction_ChangeSizeMonster', 'CEfstAction_ChangeSizeNPC'],
	CEfstAction_BasicAction: [
		'CEfstAction_GROUND_GROW',
		'CEfstAction_NATURE_PROTECTION',
		'CEfstAction_THUNDERING_ROD',
		'CEfstAction_THUNDERING_ROD_MAX'
	],
	CEfstAction_INSANE: ['CEfstAction_INSANE2', 'CEfstAction_INSANE3'],
	CEfstAction_ShowEffect: ['CEfstAction_ShowEffect1', 'CEfstAction_ShowEffect2', 'CEfstAction_ShowEffect3'],
	CEfstAction_AnimalForm: ['CEfstAction_WERERAPTOR', 'CEfstAction_WEREWOLF'],
	CSkillAction_AnimalForm: ['CSkillAction_DamageWereWolfForm'],
	CSkillAction_DamageWereWolfForm: [
		'CSkillAction_AT_ALPHA_CLAW',
		'CSkillAction_AT_FERAL_CLAW',
		'CSkillAction_AT_FRENZY_FANG',
		'CSkillAction_AT_PRIMAL_CLAW',
		'CSkillAction_AT_PULSE_OF_MADNESS',
		'CSkillAction_AT_SAVAGE_LUNGE',
		'CSkillAction_DR_BLOOD_HOWLING',
		'CSkillAction_DR_CRUEL_BITE',
		'CSkillAction_DR_ENRAGE_WOLF',
		'CSkillAction_DR_HUNGER',
		'CSkillAction_DR_NOMERCY_CLAW',
		'CSkillAction_DR_WEREWOLF',
		'CSkillAction_KR_CLAW_WAVE',
		'CSkillAction_KR_DOUBLE_SLASH',
		'CSkillAction_KR_IRON_HOWLING',
		'CSkillAction_KR_NASTY_SLASH',
		'CSkillAction_SKID_KR_CHOP_CHOP'
	],
	CSkillAction_DamageWereRaptorForm: [
		'CSkillAction_AT_PINION_SHOT',
		'CSkillAction_AT_QUILL_SPEAR',
		'CSkillAction_AT_QUILL_SPEAR_S',
		'CSkillAction_AT_TEMPEST_FLAP',
		'CSkillAction_DR_ENRAGE_RAPTOR',
		'CSkillAction_DR_FLICKING_TONADO',
		'CSkillAction_DR_LOW_FLIGHT',
		'CSkillAction_DR_PREENING',
		'CSkillAction_DR_SHOOTING_FEATHER',
		'CSkillAction_DR_WERERAPTOR',
		'CSkillAction_KR_FEATHER_SPRINKLE',
		'CSkillAction_KR_SHARPEN_GUST',
		'CSkillAction_KR_SHARPEN_HAIL',
		'CSkillAction_KR_TYPHOON_WING',
		'CSkillAction_KR_WIND_VEIL'
	],
	CSkillAction_Icing: [
		'CSkillAction_AT_CHILLING_BLAST',
		'CSkillAction_AT_GLACIER_MONOLITH',
		'CSkillAction_AT_GLACIER_NOVA',
		'CSkillAction_AT_GLACIER_SHARD',
		'CSkillAction_AT_GLACIER_STOMP',
		'CSkillAction_DR_ICE_CLOUD',
		'CSkillAction_DR_ICE_TOTEM',
		'CSkillAction_KR_ICE_PILLAR',
		'CSkillAction_KR_ICE_SPLASH'
	],
	CSkillAction_Earthing: [
		'CSkillAction_AT_SOLID_STOMP',
		'CSkillAction_AT_TERRA_HARVEST',
		'CSkillAction_AT_TERRA_WAVE',
		'CSkillAction_DR_AROUND_FLOWER',
		'CSkillAction_DR_EARTH_FLOWER',
		'CSkillAction_KR_EARTH_DRILL',
		'CSkillAction_KR_EARTH_STAMP'
	],
	CSkillAction_Thundering: [
		'CSkillAction_AT_FURIOS_STORM',
		'CSkillAction_ThunderingBasic',
		'CSkillAction_ThunderingExpand'
	],
	CSkillAction_ThunderingBasic: [
		'CSkillAction_AT_ROARING_CHARGE',
		'CSkillAction_AT_ROARING_PIERCER',
		'CSkillAction_KR_THUNDERING_CALL',
		'CSkillAction_KR_THUNDERING_FOCUS',
		'CSkillAction_KR_THUNDERING_ORB'
	],
	CSkillAction_ThunderingExpand: [
		'CSkillAction_AT_ROARING_CHARGE_S',
		'CSkillAction_AT_ROARING_PIERCER_S',
		'CSkillAction_KR_THUNDERING_CALL_S',
		'CSkillAction_KR_THUNDERING_FOCUS_S',
		'CSkillAction_KR_THUNDERING_ORB_S'
	]
};

/** class -> its bases, from DERIVED_FROM */
const BASES = new Map([['CSkillAction_DamageWereRaptorForm', ['CSkillAction_AnimalForm', 'CSkillAction_Direction']]]);
for (const [base, classes] of Object.entries(DERIVED_FROM)) {
	for (const cls of classes) {
		BASES.set(cls, [base]);
	}
}

/** the three families' roots: a class derives from the one its name begins with (and a root from none) */
const ROOTS = ['CSkillObjectAction', 'CSkillAction', 'CEfstAction'];

/**
 * @param {string} cls a converted action class (CSkillAction_DK_STORMSLASH, CEfstAction_INSANE2...)
 * @return {string[]} its base classes, first base first (the converted ports' *_BASES[cls]); a family's root has none
 */
export function baseClassesOf(cls) {
	const bases = BASES.get(cls);
	if (bases) {
		return bases;
	}
	const root = ROOTS.find(name => cls.startsWith(name + '_'));
	return root ? [root] : [];
}

/**
 * The methods of an action class with its bases', as C++ resolves a virtual call: the first base's chain under the
 * other bases', the class's own over all (what the wrappers SkillActions.js, EfstActions.js and SkillObjects.js do
 * with a converted *_BASES table). The roots' defaults are not in it: a class "has" a handler only if it or one of
 * its bases overrides it.
 *
 * @param {object} methods class name -> its own methods (the converted ports' SkillActionMethods...)
 * @param {string} cls
 * @param {Map} [cache]
 * @return {object}
 */
export function resolveActionMethods(methods, cls, cache = null) {
	let resolved = cache && cache.get(cls);
	if (!resolved) {
		const [first, ...others] = baseClassesOf(cls);
		resolved = Object.assign(
			{},
			...others.reverse().map(base => resolveActionMethods(methods, base, cache)),
			first ? resolveActionMethods(methods, first, cache) : {},
			methods[cls] || {}
		);
		if (cache) {
			cache.set(cls, resolved);
		}
	}
	return resolved;
}

// ---------------------------------------------------------------- the manager (SkillInfo.cpp)

/**
 * GetSkillActionMgr (SkillInfo.cpp:420): the one CSkillActionMgr, made on first use
 */
export function GetSkillActionMgr() {
	if (!rt.g_state.g_skillActionMgr) {
		rt.g_state.g_skillActionMgr = rt.newObject('CSkillActionMgr');
	}
	return rt.g_state.g_skillActionMgr;
}

/** a new action from a manager's registrar map (id -> factory), or null (SkillInfo.cpp:396-414) */
function createAction(factories, id) {
	const factory = factories && factories.get(id);
	return factory ? factory() : null;
}

/** CreateSkillAction: mgr->m_skillActions' factory for the skill, called; null when it has none */
export function CreateSkillAction(mgr, skillId) {
	return createAction(mgr.m_skillActions, skillId);
}

/** CreateEfstAction: mgr->m_efstActions' factory for the status, called; null when it has none */
export function CreateEfstAction(mgr, efstId) {
	return createAction(mgr.m_efstActions, efstId);
}

/** CreateSkillObjectAction: mgr->m_skillObjectActions' factory for the unit, called; null when it has none */
export function CreateSkillObjectAction(mgr, skillId) {
	return createAction(mgr.m_skillObjectActions, skillId);
}

// ---------------------------------------------------------------- SkillInfo.cpp's skill lists

/** the 4th jobs' ids SkillConst.js has no name for (SkillId.h) */
const KR_CHOP_CHOP = 6552;
const AT_FURIOS_STORM = 6601;

/** IsOptionalSelfTargetSkill (SkillInfo.cpp:625): the skills a player may aim at themself */
const OPTIONAL_SELF_TARGET_SKILLS = new Set([
	SK.AL_HEAL, SK.AL_INCAGI, SK.AL_DECAGI, SK.AL_BLESSING, SK.AL_CURE, SK.TF_DETOXIFY, SK.ALL_RESURRECTION,
	SK.PR_IMPOSITIO, SK.PR_SUFFRAGIUM, SK.PR_ASPERSIO, SK.PR_SLOWPOISON, SK.PR_STRECOVERY, SK.PR_KYRIE,
	SK.PR_TURNUNDEAD, SK.PR_LEXAETERNA, SK.AS_ENCHANTPOISON, SK.AS_POISONREACT, SK.AM_POTIONPITCHER, SK.AM_CP_WEAPON,
	SK.AM_CP_SHIELD, SK.AM_CP_ARMOR, SK.AM_CP_HELM, SK.CR_DEVOTION, SK.SA_FLAMELAUNCHER, SK.SA_FROSTWEAPON,
	SK.SA_LIGHTNINGLOADER, SK.SA_SEISMICWEAPON, SK.SA_DELUGE, SK.SA_DISPELL, SK.PF_SOULCHANGE, SK.PF_MINDBREAKER,
	SK.SL_KAAHI, SK.SL_KAUPE, SK.SL_KAITE, SK.SL_KAINA, SK.SL_STIN, SK.SL_STUN, SK.SL_SMA, SK.SL_SWOO, SK.SL_SKE,
	SK.SL_SKA, SK.CR_FULLPROTECTION, SK.MO_KITRANSLATION, SK.RK_ENCHANTBLADE, SK.RK_PHANTOMTHRUST, SK.GC_ANTIDOTE,
	SK.GC_POISONINGWEAPON, SK.AB_RENOVATIO, SK.AB_HIGHNESSHEAL, SK.AB_CLEARANCE, SK.AB_EXPIATIO, SK.SR_POWERVELOCITY,
	SK.SR_GENTLETOUCH_QUIET, SK.SR_GENTLETOUCH_CURE, SK.SR_GENTLETOUCH_ENERGYGAIN, SK.SR_GENTLETOUCH_CHANGE,
	SK.SR_GENTLETOUCH_REVITALIZE, SK.SO_STRIKING, SK.AB_SECRAMENT, SK.ML_DEVOTION
]); // prettier-ignore

/** IsSupportSkill (SkillInfo.cpp:707): the skills listed as support; any other asks its action (IsSupportAction) */
const SUPPORT_SKILLS = new Set([
	SK.SM_RECOVERY, SK.AL_HEAL, SK.AL_INCAGI, SK.AL_BLESSING, SK.AL_CURE, SK.TF_DETOXIFY, SK.ALL_RESURRECTION,
	SK.PR_IMPOSITIO, SK.PR_SUFFRAGIUM, SK.PR_ASPERSIO, SK.PR_SLOWPOISON, SK.PR_STRECOVERY, SK.PR_KYRIE,
	SK.BS_REPAIRWEAPON, SK.AS_ENCHANTPOISON, SK.AS_POISONREACT, SK.AM_POTIONPITCHER, SK.AM_CP_WEAPON, SK.AM_CP_SHIELD,
	SK.AM_CP_ARMOR, SK.AM_CP_HELM, SK.CR_DEVOTION, SK.CR_PROVIDENCE, SK.MO_ABSORBSPIRITS, SK.SA_FLAMELAUNCHER,
	SK.SA_FROSTWEAPON, SK.SA_LIGHTNINGLOADER, SK.SA_SEISMICWEAPON, SK.HP_ASSUMPTIO, SK.SL_ALCHEMIST,
	SK.AM_BERSERKPITCHER, SK.SL_MONK, SK.SL_STAR, SK.SL_SAGE, SK.SL_CRUSADER, SK.SL_SUPERNOVICE, SK.SL_KNIGHT,
	SK.SL_WIZARD, SK.SL_PRIEST, SK.SL_BARDDANCER, SK.SL_ROGUE, SK.SL_ASSASIN, SK.SL_BLACKSMITH, SK.SL_HUNTER,
	SK.SL_SOULLINKER, SK.SL_KAIZEL, SK.SL_KAAHI, SK.SL_KAUPE, SK.SL_KAITE, SK.CR_FULLPROTECTION, SK.SL_HIGH,
	SK.MB_B_EXCLUDE, SK.SL_DEATHKNIGHT, SK.SL_COLLECTOR, SK.SL_NINJA, SK.SL_GUNNER, SK.DA_RESET, SK.DE_COIL,
	SK.DA_FIRSTSLOT, SK.DA_HEADDEF, SK.DA_REWARD, SK.DA_EARPLUG, SK.DA_CONTRACT, SK.DA_COPY, SK.DA_CRYSTAL, SK.DA_EXP,
	SK.DA_REBUILD, SK.DA_JOBCHANGE, SK.GM_SANDMAN, SK.CASH_BLESSING, SK.CASH_INCAGI, SK.CASH_ASSUMPTIO,
	SK.ALL_ANGEL_PROTECT, SK.NPC_CHEAL, SK.MO_KITRANSLATION, SK.RK_ENCHANTBLADE, SK.RK_CRUSHSTRIKE, SK.GC_ANTIDOTE,
	SK.AB_CLEMENTIA, SK.AB_CANTO, SK.AB_CHEAL, SK.AB_RENOVATIO, SK.AB_HIGHNESSHEAL, SK.AB_CLEARANCE, SK.AB_EXPIATIO,
	SK.NC_REPAIR, SK.SC_SHADOWFORM, SK.LG_PIETY, SK.SR_POWERVELOCITY, SK.SR_GENTLETOUCH_CURE, SK.SR_GENTLETOUCH_CHANGE,
	SK.SR_GENTLETOUCH_REVITALIZE, SK.MI_HARMONIZE, SK.WM_DEADHILLHERE, SK.WM_GLOOMYDAY, SK.SO_STRIKING,
	SK.GN_BLOOD_SUCKER, SK.GN_WALLOFTHORN, SK.AB_SECRAMENT, SK.ALL_ODINS_POWER, SK.SP_SOULGOLEM, SK.SP_SOULSHADOW,
	SK.SP_SOULFALCON, SK.SP_SOULFAIRY, SK.SP_SOULREVOLVE, SK.SP_KAUTE, SK.KG_KAGEMUSYA, SK.OB_ZANGETSU,
	SK.OB_OBOROGENSOU, SK.ECL_SNOWFLIP, SK.ECL_PEONYMAMY, SK.ECL_SADAGUI, SK.ECL_SEQUOIADUST, SK.SU_ARCLOUSEDASH,
	SK.SU_TUNABELLY, SK.SU_TUNAPARTY, SK.SU_BUNCHOFSHRIMP, SK.SU_FRESHSHRIMP, SK.WE_ONEFOREVER, SK.CD_REPARATIO,
	SK.CD_MEDIALE_VOTUM, SK.CD_ARGUTUS_VITA, SK.CD_ARGUTUS_TELUM, SK.CD_PRESENS_ACIES, SK.CD_DILECTIO_HEAL,
	SK.CD_RELIGIO, SK.CD_BENEDICTUM, SK.MT_A_MACHINE, SK.MT_D_MACHINE, SK.BO_ADVANCE_PROTECTION, SK.EM_SPELL_ENCHANTING,
	SK.EM_INCREASING_ACTIVITY, SK.MH_PAIN_KILLER, SK.MER_REGAIN, SK.MER_TENDER, SK.MER_BENEDICTION, SK.MER_RECUPERATE,
	SK.MER_MENTALCURE, SK.MER_COMPRESS, SK.MER_KYRIE, SK.MER_BLESSING, SK.MER_INCAGI
]); // prettier-ignore

/** ShowsCastEffect (SkillInfo.cpp:890): the skills whose cast shows no cast effect */
const NO_CAST_EFFECT_SKILLS = new Set([
	SK.MG_NAPALMBEAT, SK.MG_SAFETYWALL, SK.MG_SOULSTRIKE, SK.MG_COLDBOLT, SK.MG_FROSTDIVER, SK.MG_STONECURSE,
	SK.MG_FIREBALL, SK.MG_FIREWALL, SK.MG_FIREBOLT, SK.MG_LIGHTNINGBOLT, SK.MG_THUNDERSTORM, SK.AL_WARP, SK.AL_INCAGI,
	SK.AL_DECAGI, SK.AL_CRUCIS, SK.AL_ANGELUS, SK.PR_TURNUNDEAD, SK.WZ_WATERBALL, SK.NPC_DARKSTRIKE, SK.CASH_INCAGI,
	SK.NPC_DRAGONBREATH, SK.RK_DRAGONBREATH, SK.ALL_ODINS_RECALL, SK.RETURN_TO_ELDICASTES, SK.ALL_GUARDIAN_RECALL,
	SK.RK_DRAGONBREATH_WATER
]); // prettier-ignore

/** IsOptionalSelfTargetSkill (SkillInfo.cpp:625) */
export function IsOptionalSelfTargetSkill(skillId) {
	return OPTIONAL_SELF_TARGET_SKILLS.has(skillId);
}

/** HidesUseFailureMessage (SkillInfo.cpp:695): Chop Chop and Furious Storm fail without a message */
export function HidesUseFailureMessage(skillId) {
	return skillId === KR_CHOP_CHOP || skillId === AT_FURIOS_STORM;
}

/** IsSupportSkill (SkillInfo.cpp:707): listed, else the skill's action says (CSkillActionMgr::IsSupportAction) */
export function IsSupportSkill(skillId) {
	return SUPPORT_SKILLS.has(skillId) || GetSkillActionMgr().IsSupportAction(skillId);
}

/** ShowsCastEffect (SkillInfo.cpp:890) */
export function ShowsCastEffect(skillId) {
	return !NO_CAST_EFFECT_SKILLS.has(skillId);
}

// ---------------------------------------------------------------- the actions' helpers

/** a cell's size in effect units (C3dAttr::cellSize) */
const CELL_SIZE = 5;

/**
 * CWorld::CellOrigin (TerrainCoordinates.cpp:18): a cell's corner. roBrowser's effect space puts cell (0, 0)'s
 * corner at the origin (CppRuntime's CellCenterX), where the client's puts the map's centre.
 */
function cellOrigin(column, row) {
	return { x: Math.fround(column * CELL_SIZE), z: Math.fround(row * CELL_SIZE) };
}

/**
 * CellWorldPosition (SkillInfo.cpp:1138): a cell's centre, on the ground's height at its corner (the client asks
 * the height before it moves half a cell); the origin when there is no game mode, scene or terrain
 */
export function CellWorldPosition(column, row) {
	const mode = rt.g_modeMgr.GetGameMode();
	if (!mode || !mode.scene || !mode.scene.terrain) {
		return vec3(0.0, 0.0, 0.0);
	}
	const { x, z } = cellOrigin(column, row);
	const y = mode.scene.terrain.Height(x, z);
	const half = CELL_SIZE / 2;
	return vec3(Math.fround(x + half), Math.fround(y + 0.0), Math.fround(z + half));
}

/** ScreenDirection's answers: the side of the screen a target is on, seen from its caster */
export const SCREEN_UP = 0;
export const SCREEN_LEFT = 1;
export const SCREEN_DOWN = 2;
export const SCREEN_RIGHT = 3;

/**
 * ScreenDirection (SkillInfo.cpp:2354): a ScreenAngle (degrees) as one of four sides, 120 degrees wide for left and
 * right, 60 for up and down; -1 outside 0..360 (or NaN)
 */
export function ScreenDirection(angle) {
	if (angle > 60.0 && angle <= 120.0) {
		return SCREEN_UP;
	}
	if (angle > 120.0 && angle <= 240.0) {
		return SCREEN_LEFT;
	}
	if (angle > 240.0 && angle <= 300.0) {
		return SCREEN_DOWN;
	}
	if ((angle > 300.0 && angle <= 360.0) || (angle >= 0.0 && angle <= 60.0)) {
		return SCREEN_RIGHT;
	}
	return -1;
}

/** rand() % range, as C's % (its sign the dividend's): 0..range-1, or a NaN for range 0 */
function randomModulo(range) {
	return rt.rand() % range;
}

/** RandomInRange (SkillActionImperialGuard.cpp:843): rand() % high, raised to low; 0 for high 0 */
export function RandomInRange(low, high) {
	if (high === 0) {
		return 0;
	}
	const value = randomModulo(high);
	return value >= low ? value : low;
}

/** RandomBelow (SkillActionShinkiroShiranui.cpp:115): rand() % range, at least 0; 0 for range 0 */
export function RandomBelow(range) {
	return range === 0 ? 0 : RandomInRange(0, range);
}

/**
 * ClampedRandom (SkillActionNightWatch.cpp:25): rand() % range, at least 0. Its range is never 0 in the client
 * (C's % by 0 is undefined); here that gives the 0 `NaN >= 0 ? NaN : 0` does.
 */
export function ClampedRandom(range) {
	const value = randomModulo(range);
	return value >= 0 ? value : 0;
}

/** SpawnAt (SkillActionImperialGuard.cpp:853): an effect of no actor at a position, its own (not reused) */
export function SpawnAt(effects, id, position) {
	return effects.Spawn(0, id, position, 0, -1, 0, 0);
}

/** Add (SkillActionNightWatch.cpp:31): two vectors' float sum */
export function Add(left, right) {
	return vec3(Math.fround(left.x + right.x), Math.fround(left.y + right.y), Math.fround(left.z + right.z));
}
