/**
 * Renderer/Effects/RagEffect/SkillDamage.js
 *
 * The client's effects of a skill's damage (ZC_NOTIFY_SKILL), run from its own code:
 *   - CGameActor::ProcessSkillMessage (RenderObject.cpp, by hand: Skill/SkillMessage.js), the caster's
 *     AM_SKILL. It launches the skill's effect from the caster toward the target (CSession::FindSkillEffectId)
 *     and sends the target one ActorDamageMessage per hit: when it lands, its hit effect and follow effect
 *     (FindSkillFollowEffect, the multi-hit and per-skill overrides).
 *   - CGameActor's AM_ATTACKED (GameObject.cpp), as each message's time comes: the hit effect, then the follow
 *     effect unless the skill's CSkillAction draws its own (CSkillActionMgr::OnSkillDamage).
 *
 * roBrowser keeps the damage numbers, the sounds and the actions; for a skill run here its SkillEffect rows'
 * beforeHit / hit / effectId effects are left out (EffectManager, replacesField).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from './CppRuntime.js';
import { vec3 } from './CppRuntime.js';
import { SkillMessageMethods } from '../Skill/SkillMessage.js';
import { GroundSkillActorMethods, GroundSkillModeMethods } from '../Skill/GroundSkillEffect.js';
import { PlaySkillEffectMethods } from '../Skill/PlaySkillEffect.js';
import { SkillActionInfoMethods } from '../Skill/SkillActionInfo.js';
import { actorFor } from './RagEffectRenderer.js';
import { EF } from './RagEffectData.js';
import * as SkillActions from './SkillActions.js';
import SK from 'DB/Skills/SkillConst.js';
import Damage from 'Renderer/Effects/Damage.js';
import Renderer from 'Renderer/Renderer.js';
import Client from 'Core/Client.js';
import WeaponType from 'DB/Items/WeaponType.js';
import { getWeaponType } from 'DB/Items/WeaponQueries.js';
import { castMotion } from 'DB/Skills/CastAuraTable.js';
import { skillActionBase } from 'DB/Skills/StatePose.js';

/** ActorEnums.h: CGameActor states */
const ST_MOVE = 1;
const ST_ATTACK = 2;
const ST_SKILL = 7;
const ST_ATTACK2 = 9;
/** CPc::SetState(ST_ATTACK): the weapons IsItemUsingArrow takes, whose hit lands 8 more frames later */
const BOW_TYPES = new Set([
	WeaponType.BOW,
	WeaponType.CrossBow,
	WeaponType.Arbalest,
	WeaponType.Kakkung,
	WeaponType.Hunter_Bow,
	WeaponType.Bow_Of_Rudra
]);
/** CPc::SetState(ST_ATTACK2): W_WHIP and W_MUSICAL, the same 8 frames */
const STRING_TYPES = new Set([WeaponType.WHIP, WeaponType.INSTRUMENT]);
/**
 * CGameActor::SetState's states that set attackMotion 6 with a frame sequence (ST_UNKNOWN_62, 64, 67, 70, 73, 78,
 * 79: the skill classes' attack motions) and that sequence's deadline (ms)
 */
const SIX_FRAME_STATES = new Set([62, 64, 67, 70, 73, 78, 79]);
const FRAME_SEQUENCE_MS = 500;

// CSession::GetSkillActionInfo2 (SkillActionInfo.cpp), converted: the motion ProcessSkillMessage sets on the caster
rt.g_session.GetSkillActionInfo2 = function (skillId, effectId, motion) {
	return SkillActionInfoMethods.GetSkillActionInfo2.call(this, skillId, effectId, motion);
};
// CSession::GetBeginEffectId: skilleffectinfo's beginEffectID (Kagerou/Oboro, ECLAGE_RECALL) is not read. It only
// changes the cast effect, which roBrowser draws itself (ShowsCastEffect); those skills' motion is the same either way.
rt.g_session.GetBeginEffectId = () => -1;

/**
 * CPc/CGameActor::SetState's states that call SetAction, which leaves attackMotion -1 (CGameActor::SetAction), with
 * the sprite action they play (CGameActor::WeaponActionBase, CPc::JobActionBase): its speed sets render.speed
 */
const SET_ACTION_STATES = new Map([
	[0, 32], // ST_STAND (JobActionBase)
	[1, 0],
	[3, 0],
	[4, 48], // ST_DAMAGE: SPRITE_ACTION_DAMAGE
	[5, 24], // ST_PICKUP
	[6, 16], // ST_SIT (JobActionBase)
	[8, 96], // ST_BEGIN_SKILL (JobActionBase)
	[11, 0],
	[12, 40], // ST_THROW: SPRITE_ACTION_THROW
	[13, 80], // ST_AUTOCOUNTER: SPRITE_ACTION_ATTACK
	[45, 0],
	[52, 80],
	[53, 88],
	[54, 88],
	[58, 40],
	[59, 88]
]);

/**
 * The attackMotion CPc::SetState(state) leaves on a player: -1 for a state that calls SetAction, 6 for ST_SKILL and
 * the six-frame states, null for an attack (its AttackMotionLength), undefined for a state that only sets a frame
 * sequence (Thundering Cannon's 57, the Shinkiro casts' 55), which keeps the one before
 *
 * @param {number} state
 * @return {number|null|undefined}
 */
export function stateAttackMotion(state) {
	if (state === ST_ATTACK || state === ST_ATTACK2) {
		return null;
	}
	if (state === ST_SKILL || SIX_FRAME_STATES.has(state)) {
		return 6;
	}
	return SET_ACTION_STATES.has(state) ? -1 : undefined;
}

/**
 * The state a cast (ZC_USESKILL_ACK) sets on its caster: CSession::GetSkillActionInfo's motion (CAST_MOTION) or, for
 * a skill its switches do not name, the CSkillAction class's GetSkillCastMotion (ST_BEGIN_SKILL, 8, without one).
 * -1 leaves the caster's state as it is.
 *
 * @param {number} skillId
 * @return {number}
 */
export function castState(skillId) {
	const motion = castMotion(skillId);
	return motion !== undefined ? motion : SkillActions.skillActionMgr.GetSkillCastMotion(skillId).second;
}

/**
 * The attackMotion a cast leaves on its caster: the state castState gives
 *
 * @param {number} skillId
 * @return {number|null|undefined} as stateAttackMotion
 */
export function castAttackMotion(skillId) {
	return stateAttackMotion(castState(skillId));
}

/** CGameMode::ReceiveSkillUse: the skills whose use leaves the caster's state alone (their combo motions) */
const SKILL_USE_KEEPS_STATE = new Set([
	SK.MO_TRIPLEATTACK,
	SK.MO_CHAINCOMBO,
	SK.MO_COMBOFINISH,
	SK.CH_TIGERFIST,
	SK.SR_SKYNETBLOW,
	SK.SR_EARTHSHAKER,
	SK.SR_FALLENEMPIRE,
	SK.SJ_NEWMOONKICK,
	SK.ABC_CHAIN_REACTION_SHOT,
	SK.ABC_FRENZY_SHOT,
	SK.WH_HAWK_M
]);

/**
 * The state CGameMode::ReceiveSkillUse leaves a player caster in, for its action: GetSkillActionInfo2's motion
 * (ST_STAND for Reflect Shield, Defender, Steel Body, True Sight...; -1 changes nothing), or undefined for the
 * skills its switch leaves the state of (the combos).
 *
 * @param {number} skillId
 * @returns {number|undefined}
 */
export function skillUseState(skillId) {
	if (SKILL_USE_KEEPS_STATE.has(skillId)) {
		return undefined;
	}
	const effectId = { v: 0 };
	const motion = { v: 0 };
	rt.g_session.GetSkillActionInfo2(skillId, effectId, motion);
	return motion.v;
}

/**
 * CGameMode::ReceiveSkillUse (ZC_USE_SKILL) sets a player caster's state: ST_ATTACK for Auto Guard, then
 * GetSkillActionInfo2's motion (ST_SKILL for motion 1 unless it walks). The hits sent after it (a self skill's
 * splash: Ignition Break's) are timed from that state's attackMotion, as ProcessSkillMessage reads it before
 * setting its own. Kept on the entity as a skill message's state is (playerSkillMotion).
 *
 * @param {number} skillId
 * @param {Entity} srcEntity
 */
export function skillUseMotion(skillId, srcEntity) {
	if (skillId === SK.MG_SRECOVERY || SKILL_USE_KEEPS_STATE.has(skillId)) {
		return;
	}
	const source = srcEntity ? actorFor(srcEntity) : null;
	const undoMotion = source ? playerSkillMotion(source, srcEntity) : null;
	if (!undoMotion) {
		return;
	}
	try {
		if (skillId === SK.CR_AUTOGUARD || skillId === SK.ML_AUTOGUARD) {
			source.SetState(ST_ATTACK, 1);
		}
		const effectId = { v: 0 };
		const motion = { v: 0 };
		rt.g_session.GetSkillActionInfo2(skillId, effectId, motion);
		const moving = srcEntity.ACTION && srcEntity.action === srcEntity.ACTION.WALK;
		source.SetState(motion.v === ST_MOVE && !moving ? ST_SKILL : motion.v, 1);
	} catch (error) {
		console.warn('[SkillDamage] skill use', skillId, error);
	} finally {
		undoMotion();
	}
}

/**
 * CPc::SetState(motion) inside ProcessSkillMessage, motion being GetSkillActionInfo2's. The hit lands
 * attackMotion × render.speed × 24 ms later (an unsigned delay):
 * - ST_SKILL: the player plays its skill action (CPc::JobActionBase: the attack-wait or attack action for some jobs) at that action's
 *   CActRes::Speed, attackMotion 6, scaled by SetModifyFactorOfmotionSpeed's attackMT / 432. rAthena sends attackMT 0
 *   for some skills' hits (Fire Dance, Hasty Fire in the Hole), which SetAction skips: those land a full attack motion
 *   later. Solar Burst at 200 AGI (attackMT 70) lands its hits ~180 ms after the packet, plus its 300 (2026-12-07).
 *   ST_ATTACK/ST_ATTACK2 (Savage Impact, Eternal Slash…) are timed the same way: the attack's AttackMotionLength
 *   is 6 frames for nearly every job.
 * - the skill classes' states that set 6 with a frame sequence (SIX_FRAME_STATES: Ice Totem, Cruel Bite...): no
 *   SetAction, so the speed is the actor's own action's, not scaled by attackMT (Ragexe 2026-12-15).
 * - a state that calls SetAction (ST_THROW: Acidified Zone…): attackMotion -1, so the delay wraps and the hit lands
 *   at once, as Ragexe shows.
 * - -1 (CPc::SetState returns) and the states that only set a frame sequence: attackMotion as it was.
 * roBrowser's actor stand-in has no states, so ProcessSkillMessage's SetModifyFactorOfmotionSpeed and SetState are
 * given these values for the call.
 *
 * @param {object} source the caster's actor
 * @param {Entity} entity
 * @return {function|null} undoes the overrides; null for a caster that is not a player
 */
function playerSkillMotion(source, entity) {
	if (!entity || entity.objecttype !== entity.constructor.TYPE_PC) {
		return null;
	}
	const files = entity.files && entity.files.body;
	const act = files && files.act ? Client.loadFile(files.act) : null;
	if (!act || !act.actions || !act.actions.length || !entity.ACTION) {
		return null;
	}
	// CPc::JobActionBase(ST_SKILL)
	const index = entity.ACTION[skillActionBase(entity._job)];
	const action = act.actions[(index * 8) % act.actions.length];
	const actSpeed = Math.max(Math.fround(((action && action.delay) || 150) / 25), 1);
	// CActRes::Speed of a sprite action (CRenderObject::SetAction: 1 at least)
	const speedOf = animation => {
		const played = act.actions[animation % act.actions.length];
		return Math.max(Math.fround(((played && played.delay) || 100) / 25), 1);
	};
	// the played action's length: CPc::ProcessState ends ST_SKILL and ST_ATTACK once the motion finishes
	// (isMotionFinished: SetState(ST_STAND), whose SetAction leaves attackMotion -1)
	const lengthOf = (animation, actionSpeed) => {
		const played = act.actions[animation % act.actions.length];
		const frames = (played && played.animations && played.animations.length) || 1;
		return frames * actionSpeed * 24;
	};
	// CPc::SetModifyFactorOfmotionSpeed: render.motionSpeedScale = attackMT / 432 (at most 432 but with a bow), which
	// ProcessSkillMessage sets before SetState unless the skill keeps its attack speed. CRenderObject::SetAction
	// multiplies the action's speed by it and keeps the product only when it is positive: an attackMT of 0 (rAthena's
	// ground skills) leaves the action's own speed. 1 until it is set.
	let factor = 1;
	const scaled = actionSpeed => {
		const product = Math.fround(actionSpeed * factor);
		return product > 0 ? product : actionSpeed;
	};
	// the attackMotion the state set: null while it is the actor's own
	let stateMotion = null;
	const speed = source.render.speed;
	// a kept state whose motion has finished: the actor stands again
	const now = Date.now();
	const finished = entity.attackMotionUntil !== undefined && now >= entity.attackMotionUntil;
	// a kept motion plays at the speed its state set
	if (!finished && entity.attackMotionSpeed !== undefined && typeof entity.attackMotionState === 'number') {
		source.render.speed = entity.attackMotionSpeed;
	}
	let stateSpeed;
	let stateUntil;
	// keeps syncActor from setting render.speed back to the entity's until the undo
	source.skillMotionActive = true;
	const had = {};
	for (const name of ['SetModifyFactorOfmotionSpeed', 'SetState', 'attackMotion']) {
		had[name] = Object.getOwnPropertyDescriptor(source, name);
	}
	source.SetModifyFactorOfmotionSpeed = value => {
		const bow = getWeaponType(entity.weapon, true) === WeaponType.BOW;
		factor = Math.fround((bow ? value : Math.min(value, 432)) / 432);
	};
	source.SetState = state => {
		if (state === ST_ATTACK || state === ST_ATTACK2) {
			// CPc::SetState(ST_ATTACK): the attack action (WeaponActionBase: SPRITE_ACTION_ATTACK2 with a weapon the
			// job may hold), attackMotion AttackMotionLength: 6 (3 for a Shadow Cross's katar), plus 8 / speed for
			// the BowTypeList weapons (IsItemUsingArrow: bows only); ST_ATTACK2 adds it for a whip or an instrument
			stateMotion = 6;
			const animation = entity._weapon ? 88 : 80;
			source.render.speed = scaled(speedOf(animation));
			stateUntil = now + lengthOf(animation, source.render.speed);
			const weaponType = getWeaponType(entity.weapon, true);
			if (state === ST_ATTACK ? BOW_TYPES.has(weaponType) : STRING_TYPES.has(weaponType)) {
				stateMotion += 8 / source.render.speed;
			}
		} else if (state === ST_SKILL) {
			stateMotion = 6;
			source.render.speed = scaled(actSpeed);
			stateUntil = now + lengthOf(index * 8, source.render.speed);
		} else if (SIX_FRAME_STATES.has(state)) {
			// a skill class's attack motion (the Druids', the Alitea's...): a frame sequence, no SetAction, so
			// render.speed stays the last action's, unscaled (the factor waits for the next SetAction); the
			// sequence's 500 ms deadline ends it (isMotionFinished)
			stateMotion = 6;
			stateUntil = now + FRAME_SEQUENCE_MS;
		} else if (SET_ACTION_STATES.has(state)) {
			stateMotion = -1;
			source.render.speed = scaled(speedOf(SET_ACTION_STATES.get(state)));
			stateUntil = undefined;
		} else {
			// a state that only sets a frame sequence: no SetAction, the factor stays
			return;
		}
		stateSpeed = source.render.speed;
	};
	let motion = null;
	for (let proto = Object.getPrototypeOf(source); proto && !motion; proto = Object.getPrototypeOf(proto)) {
		motion = Object.getOwnPropertyDescriptor(proto, 'attackMotion');
	}
	Object.defineProperty(source, 'attackMotion', {
		configurable: true,
		get() {
			if (stateMotion !== null) {
				return stateMotion;
			}
			// a state that only sets a frame sequence keeps the attackMotion the last state left (Entity.js keeps
			// it: -1 after a SetAction (standing, walking, an ST_BEGIN_SKILL cast), 6 after ST_SKILL, null after an
			// attack). An actor with none yet stands: -1, the hit lands at once
			const kept = entity.attackMotionState;
			if (kept === undefined || finished) {
				return -1;
			}
			if (kept !== null) {
				return kept;
			}
			return motion && motion.get ? motion.get.call(source) : motion ? motion.value : 0;
		}
	});
	return () => {
		if (stateMotion !== null) {
			entity.attackMotionState = stateMotion;
			entity.attackMotionSpeed = stateSpeed;
			entity.attackMotionUntil = stateUntil;
		}
		source.skillMotionActive = false;
		for (const [name, descriptor] of Object.entries(had)) {
			if (descriptor) {
				Object.defineProperty(source, name, descriptor);
			} else {
				delete source[name];
			}
		}
		source.render.speed = speed;
	};
}

/** ActorEnums.h: the messages ProcessSkillMessage queues on the target */
const AM_WILL_BE_ATTACKED = 27;
const AM_WILL_BE_ATTACKED2 = 130;
const AM_WILL_BE_ATTACKED2DASH = 133;
const AM_SETCOUNT = 44;
const AM_SETPOS = 14;

/**
 * @param {number} skillId
 * @return {boolean} the skill's effects are the client's own code (ReceiveSkillUse's cases, ProcessSkillMessage,
 * PlayGroundSkillEffect, ReceiveNotifySkill's switches, the CSkillAction classes), not the SkillEffect rows: every
 * skill
 */
export function handlesSkill(skillId) {
	return skillId > 0;
}

// CSession::PlaySkillEffect, by hand (Skill/PlaySkillEffect.js), on the runtime's session
rt.g_session.PlaySkillEffect = function (skillId, level, source, target) {
	return PlaySkillEffectMethods.PlaySkillEffect.call(this, skillId, level, source, target);
};

/** CSkill::SendMsg's AM_SKILL (Skill.cpp): a skill unit's hit effect on its target, by skill */
const UNIT_HIT_EFFECT = {
	[SK.MG_FIREWALL]: EF.EF_FIREHIT,
	[SK.PR_MAGNUS]: EF.EF_HOLYHIT,
	[SK.WZ_VERMILION]: EF.EF_WINDHIT,
	[SK.SJ_BOOKOFCREATINGSTAR]: EF.EF_WINDHIT,
	[SK.WZ_STORMGUST]: EF.EF_COLDHIT,
	[SK.NPC_STORMGUST2]: EF.EF_COLDHIT,
	[SK.SG_SUN_WARM]: EF.EF_M01,
	[SK.SG_MOON_WARM]: EF.EF_M01,
	[SK.SG_STAR_WARM]: EF.EF_M01,
	[SK.AG_MYSTERY_ILLUSION]: EF.EF_MYSTERY_ILLUSION_HIT,
	[SK.AG_VIOLENT_QUAKE_ATK]: EF.EF_STRATUM_TREMOR_HIT,
	[SK.AG_STRANTUM_TREMOR]: EF.EF_STRATUM_TREMOR_HIT,
	[SK.AG_TORNADO_STORM]: EF.EF_TORNADO_STORM_HIT,
	[SK.AG_ALL_BLOOM_ATK]: EF.EF_ALL_BLOOM_HIT,
	[SK.AG_ALL_BLOOM_ATK2]: EF.EF_ALL_BLOOM_HIT,
	[SK.AG_FLORAL_FLARE_ROAD]: EF.EF_FLORAL_FLARE_ROAD_HIT,
	[SK.WH_DEEPBLINDTRAP]: EF.EF_DEEP_BLIND_TRAP_HIT,
	[SK.WH_SWIFTTRAP]: EF.EF_SWIFT_TRAP_HIT,
	[SK.WH_SOLIDTRAP]: EF.EF_SOLID_TRAP_HIT,
	[SK.WH_FLAMETRAP]: EF.EF_FLAME_TRAP_HIT
};
/** ... and the skills whose unit hits with their follow effect (CSession::FindSkillFollowEffect) */
const UNIT_FOLLOW_HIT = new Set([
	SK.ABC_ABYSS_SQUARE,
	SK.EM_LIGHTNING_LAND,
	SK.EM_VENOM_SWAMP,
	SK.EM_CONFLAGRATION,
	SK.MH_BLAST_FORGE
]);
/** RenderObject.cpp's g_multiHitInterval: ms between a unit's hits */
const MULTI_HIT_INTERVAL = 200;

/**
 * A ZC_NOTIFY_SKILL from a skill unit (its AID no actor's: roBrowser keeps units as effects), as the client's
 * CSkill::SendMsg(AM_SKILL) plays it: one damage message a hit on the target, g_multiHitInterval apart, with the
 * unit's hit effect (no follow effect), then the target's AM_ATTACKED effects as each lands
 *
 * @param {object} pkt ZC_NOTIFY_SKILL
 * @param {Entity} dstEntity
 * @param {function} schedule (callback, delay ms)
 * @return {boolean} it ran
 */
export function unitSkillMessage(pkt, dstEntity, schedule) {
	if (!dstEntity) {
		return false;
	}
	const skillId = pkt.SKID;
	let hitEffect = skillId < SK.TK_MISSION ? 0 : -1;
	if (skillId in UNIT_HIT_EFFECT) {
		hitEffect = UNIT_HIT_EFFECT[skillId];
	} else if (UNIT_FOLLOW_HIT.has(skillId)) {
		hitEffect = rt.g_session.FindSkillFollowEffect(skillId);
	}
	const hitCount = pkt.count || 1;
	const damage = Math.trunc(pkt.damage / hitCount);
	const target = actorFor(dstEntity);
	for (let index = 0; index < hitCount; index++) {
		const message = { damage, hitEffect, effectId: -1, skillId, skillTarget: index };
		schedule(() => attacked(target, message, damage * (index + 1), null, dstEntity), index * MULTI_HIT_INTERVAL);
	}
	return true;
}

/**
 * The client's ProcessSkillMessage for a ZC_NOTIFY_SKILL, then each damage message's effects as it lands.
 *
 * @param {object} pkt ZC_NOTIFY_SKILL (SKID, AID, targetID, damage, level, count, action, attackMT, attackedMT)
 * @param {Entity} srcEntity
 * @param {Entity|null} dstEntity
 * @param {function} schedule (callback, delay ms): roBrowser's timer, so the effects keep to the game's clock
 * @return {number[]|false} false when it did not run, else when each of the target's damage messages lands (ms from
 *   now): the client shows a hit's damage number as its message lands
 */
export function processSkillMessage(pkt, srcEntity, dstEntity, schedule) {
	const source = srcEntity ? actorFor(srcEntity) : null;
	if (!source) {
		return false;
	}
	const target = dstEntity ? actorFor(dstEntity) : null;
	const messages = [];
	const record = (actor, id, message, value) => {
		if (id !== AM_WILL_BE_ATTACKED && id !== AM_WILL_BE_ATTACKED2 && id !== AM_WILL_BE_ATTACKED2DASH) {
			return 0;
		}
		// the target keeps a copy (willBeAttackedList.push_back(*damage)): the sender changes the struct next hit
		messages.push({ actor, message: { ...message }, value, id });
		return 0;
	};
	const restore = [];
	for (const actor of new Set([source, target].filter(Boolean))) {
		const own = Object.prototype.hasOwnProperty.call(actor, 'SendMsg') ? actor.SendMsg : undefined;
		restore.push([actor, own]);
		actor.SendMsg = (sender, id, message, value) => record(actor, id, message, value);
	}
	// the hit lands attackMotion * render.speed * 24 ms after: the actor's attackMotion makes that the packet's
	// attackMT (Entity.js keeps it as the entity's attack_speed)
	const now = rt.timeGetTime();
	const undoMotion = playerSkillMotion(source, srcEntity);
	try {
		SkillMessageMethods.ProcessSkillMessage.call(
			source,
			null,
			{
				skillId: pkt.SKID,
				damage: pkt.damage,
				type: pkt.action,
				targetAid: pkt.targetID >>> 0,
				startTime: pkt.startTime | 0,
				level: pkt.level,
				hitCount: pkt.count,
				cellX: -1,
				cellY: -1,
				attackSpeed: pkt.attackMT,
				motionSpeed: pkt.attackedMT
			},
			0,
			0
		);
	} catch (error) {
		console.warn('[SkillDamage] ProcessSkillMessage', pkt.SKID, error);
	} finally {
		if (undoMotion) {
			undoMotion();
		}
		for (const [actor, own] of restore) {
			if (own === undefined) {
				delete actor.SendMsg;
			} else {
				actor.SendMsg = own;
			}
		}
	}
	const hitDelays = [];
	for (const { actor, message, value, id } of messages) {
		const delay = Math.max(0, message.time - now);
		if (actor === target) {
			hitDelays.push(delay);
			// AM_WILL_BE_ATTACKED2 with a total: AM_ATTACKED_MANYTIMES2, the blue burst behind the total
			// (AM_MAKE_BLUE_EFFECT, MET_NUMBER_TOTAL) over a monster-class target
			if (id === AM_WILL_BE_ATTACKED2 && value) {
				hitDelays.blue = true;
			}
		}
		schedule(() => attacked(actor, message, value, srcEntity, actor === target ? dstEntity : srcEntity), delay);
	}
	return hitDelays;
}

/**
 * ZC_NOTIFY_GROUNDSKILL as the client plays it: the caster's AM_GROUNDSKILL (CGameActor::PlayGroundSkillEffect),
 * then, for a caster that is not a monster, ReceiveNotifyGroundSkill's effect switch (its default the skill's
 * CSkillAction::OnGroundSkillEffect)
 *
 * @param {object} pkt ZC_NOTIFY_GROUNDSKILL (SKID, AID, level, xPos, yPos, startTime)
 * @param {Entity|null} srcEntity
 * @param {boolean} monster the caster is a monster (the client's IsMonsterActor)
 * @return {boolean} it ran
 */
export function groundSkill(pkt, srcEntity, monster) {
	const actor = srcEntity ? actorFor(srcEntity) : null;
	// PlayGroundSkillEffect sets the caster's state (GetSkillActionInfo2's motion): a skill that keeps its attack
	// motion (Hasty Fire in the Hole) times its hits from it
	const undoMotion = actor ? playerSkillMotion(actor, srcEntity) : null;
	try {
		if (actor) {
			GroundSkillActorMethods.PlayGroundSkillEffect.call(
				actor,
				0,
				[pkt.SKID, pkt.startTime | 0, pkt.xPos, pkt.yPos, pkt.level],
				0,
				0
			);
		}
		if (!monster) {
			GroundSkillModeMethods.GroundSkillEffect.call(
				rt.g_modeMgr.GetGameMode(),
				pkt.SKID,
				pkt.xPos,
				pkt.yPos,
				pkt.level,
				actor
			);
		}
	} catch (error) {
		console.warn('[SkillDamage] ground skill', pkt.SKID, error);
		return false;
	} finally {
		if (undoMotion) {
			undoMotion();
		}
	}
	return true;
}

/** g_effectMgr->Spawn on the actor, else its CRagEffect (LaunchEffect) shown once */
function spawnOrLaunch(actor, id, attacker) {
	if (id < 0) {
		return;
	}
	if (rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0, 0, 0), 0, -1, 0, 0)) {
		return;
	}
	const effect = actor.LaunchEffect(id, vec3(0, 0, 0), 0);
	if (effect) {
		effect.SendMsg(null, AM_SETCOUNT, 0, 1, 0, 0, 0, 0);
		if ((id === 216 || id === 217) && attacker) {
			effect.SendMsg(null, AM_SETPOS, 0, attacker.render.position, 0, 0, 0, 0);
		}
	}
}

/**
 * CGameActor's AM_ATTACKED family (GameObject.cpp), the effects of one damage message
 *
 * @param {object} actor the target's effect actor
 * @param {object} message ActorDamageMessage
 * @param {number} value the AM_WILL_BE_ATTACKED argument (a multi-hit's running total)
 */
function attacked(actor, message, value, srcEntity, dstEntity) {
	let damage = message.damage | 0;
	if (damage < 0 && damage !== -29999) {
		damage = -damage;
	}
	// the lucky dodge plays no effect; effectId -2 marks a hit without them
	if (message.effectId === -2) {
		return;
	}
	// a hit with no damage: no effect, the attacker's Miss (AM_MAKE_MISS, red over a player, white over a
	// monster). A skill unit is no actor: none. Kyrie and Parrying's guard on the player is drawn by roBrowser
	if (damage === 0) {
		if (srcEntity) {
			Damage.add(0, srcEntity, Renderer.tick);
		}
		return;
	}
	const attacker = srcEntity ? actorFor(srcEntity) : null;
	const hitEffect = message.hitEffect;
	if (hitEffect === EF.EF_NEW_CROSSIMPACT_TARGET) {
		const position = vec3(actor.render.position.x, actor.render.position.y, actor.render.position.z);
		const offsetX = Math.max(rt.rand() % 10, 0);
		const offsetY = Math.max(rt.rand() % 10, 0);
		const direction = Math.max(rt.rand() % 4, 0);
		position.x += direction < 2 ? offsetX : -offsetX;
		position.y += direction % 2 === 0 ? offsetY : -offsetY;
		const effect = rt.g_effectMgr.Spawn(0, EF.EF_NEW_CROSSIMPACT_TARGET, position, 0, -1, 0, 0);
		if (effect) {
			effect.SetAngle(Math.max(rt.rand() % 360, 0));
		}
	} else if (hitEffect === EF.EF_DEFT_STAB) {
		const player = rt.g_modeMgr.GetGameMode().scene.player;
		rt.g_soundMgr.PlayWave(
			'effect\\ABC_DEFT_STAB2.wav',
			player.render.position.x - actor.render.position.x,
			0,
			player.render.position.z - actor.render.position.z,
			250,
			40,
			1.0,
			0
		);
	} else {
		spawnOrLaunch(actor, hitEffect, attacker);
	}
	const follow = message.effectId;
	if (follow === 122) {
		// EF_ICECRASH's turn of the target (render.angle += 90): roBrowser's entity keeps its own direction
		return;
	}
	if (!SkillActions.onSkillDamage(message.skillId, srcEntity, dstEntity, message.skillTarget | 0)) {
		spawnOrLaunch(actor, follow, attacker);
	}
}
