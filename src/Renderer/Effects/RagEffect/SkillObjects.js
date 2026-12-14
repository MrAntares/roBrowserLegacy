/**
 * @module Renderer/Effects/RagEffect/SkillObjects
 *
 * CSkill (Skill.cpp), the skill unit's actor, for the effects it starts and ends:
 * - SendMsg(AM_SKILLSTANDENTRY): the unit's own case in the switch (the 4th job zones' g_effectMgr effects: Abyss
 *   Square, Lightning Land, Venom Swamp, Conflagration, the acidified zones, Stratum Tremor...), else the default's
 *   CSkillActionMgr::OnSkillObjectCreate, the unit's CSkillObjectAction (Skill/SkillObjectActions.js, checked
 *   against the converted tests/reference/gen/SkillObjectActionHandlers.gen.js: Glacier Monolith, Cross Rain, Mission Bombard, the totems...);
 * - SendMsg(AM_DISAPPEAR): CSkillObjectAction::OnSkillObjectRemove (Cane of Evil Eye's Finish is not ported).
 * The cases that only set the trap model, a sound or the trap's trigger effect (m_effectId) are left to roBrowser's
 * SkillUnit rows, as before.
 */

import * as rt from './CppRuntime.js';
import { EF } from './RagEffectData.js';
import { createSkillObjectAction, registry as SKILL_OBJECT_ACTION_REGISTRY } from '../Skill/SkillObjectActions.js';

// Skill.cpp's unit ids (SkillUnitId.h; rAthena sends the same)
const UNT = {
	PNEUMA: 133,
	POISON_MIST: 245,
	LAVA_SLIDE: 246,
	VOLCANIC_ASH: 247,
	ZENKAI_WATER: 248,
	ZENKAI_LAND: 249,
	ZENKAI_FIRE: 250,
	ZENKAI_WIND: 251,
	MAKIBISHI: 252,
	VENOMFOG: 253,
	SEVERE_RAINSTORM: 219,
	ICEMINE: 254,
	MAGMA_ERUPTION: 257,
	FIRE_RAIN: 261,
	B_TRAP: 260,
	CATNIPPOWDER: 262,
	NYANGGRASS: 263,
	CREATINGSTAR: 265,
	RAIN_OF_CRYSTAL: 266,
	MYSTERY_ILLUSION: 267,
	STRANTUM_TREMOR: 269,
	VIOLENT_QUAKE: 270,
	ALL_BLOOM: 271,
	TORNADO_STORM: 272,
	FLORAL_FLARE_ROAD: 273,
	ASTRAL_STRIKE: 274,
	PNEUMATICUS_PROCELLA: 276,
	ABYSS_SQUARE: 277,
	ACIDIFIED_ZONE_WATER: 278,
	ACIDIFIED_ZONE_GROUND: 279,
	ACIDIFIED_ZONE_WIND: 280,
	ACIDIFIED_ZONE_FIRE: 281,
	LIGHTNING_LAND: 282,
	VENOM_SWAMP: 283,
	CONFLAGRATION: 284,
	CANE_OF_EVIL_EYE: 285,
	DEEPBLINDTRAP: 20852,
	SOLIDTRAP: 20853,
	SWIFTTRAP: 20854,
	FLAMETRAP: 20855,
	// JobId.h: an NPC "unit" of episode 18
	JT_EP18_ARMED_VILLAGER01: 21292
};

/** g_effectMgr->Spawn(aid, id, position, 0, frame, 0, 0) */
function spawn(aid, id, position, frame = -1) {
	return rt.g_effectMgr.Spawn(aid, id, position, 0, frame, 0, 0);
}

/**
 * The switch's `if (!Has(aid, id)) Retire(aid, id);` then Spawn: the Retire does nothing when there is none, and
 * EffectLists::Spawn hands back a retained effect already running
 */
function respawn(aid, id, position, frame = -1) {
	if (!rt.g_effectMgr.Has(aid, id)) {
		rt.g_effectMgr.Retire(aid, id);
	}
	return spawn(aid, id, position, frame);
}

/** an acidified zone: its start and start bottom, then its loops 10 frames later (SetDelay(10)) */
function acidifiedZone(aid, ids) {
	const origin = rt.vec3(0, 0, 0);
	spawn(aid, ids[0], origin);
	spawn(aid, ids[1], origin);
	for (const id of ids.slice(2)) {
		const effect = spawn(aid, id, origin);
		if (effect) {
			effect.SetDelay(10);
		}
	}
}

/**
 * The unit's own case of AM_SKILLSTANDENTRY's switch that spawns effects
 * @return {boolean} true when the switch has such a case for the unit
 */
function standEntryCase(unitId, level, object) {
	const aid = object.render.accountId;
	const at = object.render.position;
	const origin = rt.vec3(0, 0, 0);
	switch (unitId) {
		case UNT.PNEUMA:
			spawn(aid, EF.EF_PNEUMA, at);
			return true;
		case UNT.B_TRAP:
			if (level === 1) {
				spawn(aid, EF.EF_BIND_TRAP1, at);
			} else if (level === 2 || level === 3) {
				spawn(aid, EF.EF_BIND_TRAP2, at);
			} else if (level === 4 || level === 5) {
				spawn(aid, EF.EF_BIND_TRAP3, at);
			}
			return true;
		case UNT.CATNIPPOWDER:
			spawn(aid, EF.EF_SU_CN_POWDERING, at, level);
			return true;
		case UNT.NYANGGRASS:
			spawn(aid, EF.EF_SU_LOPE, at, level);
			return true;
		case UNT.CREATINGSTAR:
			spawn(aid, EF.EF_THUNDER_PLAZMA_BLAST, at);
			return true;
		case UNT.PNEUMATICUS_PROCELLA:
			spawn(aid, EF.EF_PNEUMATICUS_PROCELLA, at, level);
			return true;
		case UNT.RAIN_OF_CRYSTAL:
			respawn(aid, EF.EF_RAIN_OF_CRYSTAL_PARTICLES, at, level);
			return true;
		case UNT.VIOLENT_QUAKE:
			rt.g_effectMgr.Retire(aid, EF.EF_VIOLENT_QUAKE_BOTTOM);
			spawn(aid, EF.EF_VIOLENT_QUAKE_BOTTOM, at, level);
			return true;
		case UNT.ASTRAL_STRIKE:
			respawn(aid, EF.EF_ASTRAL_STRIKE, at, level);
			return true;
		case UNT.MYSTERY_ILLUSION:
			respawn(aid, EF.EF_MYSTERY_ILLUSION_BOTTOM, at, level);
			return true;
		case UNT.TORNADO_STORM:
			respawn(aid, EF.EF_TORNADO_STORM, at, level);
			respawn(aid, EF.EF_TORNADO_STORM_BOTTOM, at, level);
			return true;
		case UNT.ALL_BLOOM:
			rt.g_effectMgr.Retire(aid, EF.EF_ALL_BLOOM);
			spawn(aid, EF.EF_ALL_BLOOM, at, level);
			rt.g_effectMgr.Retire(aid, EF.EF_ALL_BLOOM_BOTTOM);
			spawn(aid, EF.EF_ALL_BLOOM_BOTTOM, at, level);
			return true;
		case UNT.FLORAL_FLARE_ROAD:
			rt.g_effectMgr.Retire(aid, EF.EF_FLORAL_FLARE_ROAD);
			spawn(aid, EF.EF_FLORAL_FLARE_ROAD, at, level);
			return true;
		case UNT.STRANTUM_TREMOR:
			for (let id = EF.EF_STRATUM_TREMOR; id <= EF.EF_STRATUM_TREMOR_BOTTOM; ++id) {
				const effect = respawn(aid, id, at, level);
				if (effect) {
					effect.SetAngle(90.0);
					effect.followCamera = 1;
				}
			}
			return true;
		case UNT.VENOM_SWAMP:
			respawn(aid, EF.EF_VENOM_SWAMP_BOTTOM, origin);
			return true;
		case UNT.LIGHTNING_LAND:
			respawn(aid, EF.EF_LIGHTNING_LAND_BOTTOM, origin);
			respawn(aid, EF.EF_LIGHTNING_LAND, origin);
			return true;
		case UNT.CONFLAGRATION:
			respawn(aid, EF.EF_CONFLAGRATION_BOTTOM, origin);
			respawn(aid, EF.EF_CONFLAGRATION, origin);
			return true;
		case UNT.ABYSS_SQUARE:
			spawn(aid, EF.EF_ABYSS_SQUARE_BOTTOM, origin);
			spawn(aid, EF.EF_ABYSS_SQUARE, origin);
			return true;
		case UNT.ACIDIFIED_ZONE_FIRE:
			acidifiedZone(aid, [
				EF.EF_ACIDIFIED_ZONE_FIRE_START,
				EF.EF_ACIDIFIED_ZONE_FIRE_START_BOTTOM,
				EF.EF_ACIDIFIED_ZONE_FIRE_LOOP,
				EF.EF_ACIDIFIED_ZONE_FIRE_LOOP_BOTTOM
			]);
			return true;
		case UNT.ACIDIFIED_ZONE_WATER:
			acidifiedZone(aid, [
				EF.EF_ACIDIFIED_ZONE_WATER_START,
				EF.EF_ACIDIFIED_ZONE_WATER_START_BOTTOM,
				EF.EF_ACIDIFIED_ZONE_WATER_LOOP,
				EF.EF_ACIDIFIED_ZONE_WATER_LOOP_BOTTOM
			]);
			return true;
		case UNT.ACIDIFIED_ZONE_WIND:
			acidifiedZone(aid, [
				EF.EF_ACIDIFIED_ZONE_WIND_START,
				EF.EF_ACIDIFIED_ZONE_WIND_START_BOTTOM,
				EF.EF_ACIDIFIED_ZONE_WIND_LOOP,
				EF.EF_ACIDIFIED_ZONE_WIND_LOOP_BOTTOM
			]);
			return true;
		case UNT.ACIDIFIED_ZONE_GROUND:
			acidifiedZone(aid, [
				EF.EF_ACIDIFIED_ZONE_GROUND_START,
				EF.EF_ACIDIFIED_ZONE_GROUND_START_BOTTOM,
				EF.EF_ACIDIFIED_ZONE_GROUND_LOOP,
				EF.EF_ACIDIFIED_ZONE_GROUND_LOOP_BOTTOM
			]);
			return true;
		case UNT.CANE_OF_EVIL_EYE:
			spawn(aid, EF.EF_CANE_OF_EVIL_EYE, origin);
			return true;
		// the Windhawk traps: drawn only when the unit is visible to the player (render.enabled)
		case UNT.DEEPBLINDTRAP:
			spawn(aid, EF.EF_DEEP_BLIND_TRAP, at);
			return true;
		case UNT.SOLIDTRAP:
			spawn(aid, EF.EF_SOLID_TRAP, at);
			return true;
		case UNT.SWIFTTRAP:
			spawn(aid, EF.EF_SWIFT_TRAP, at);
			return true;
		case UNT.FLAMETRAP:
			spawn(aid, EF.EF_FLAME_TRAP, at);
			return true;
		case UNT.JT_EP18_ARMED_VILLAGER01:
			spawn(aid, EF.EF_BLAST_FORGE, origin);
			return true;
	}
	return false;
}

const _failed = new Set();

/** CreateSkillObjectAction, then action->method(...args): a new action each call, none keeps state */
function run(unitId, method, args) {
	const action = createSkillObjectAction(unitId);
	if (!action) {
		return false;
	}
	try {
		action[method](...args);
	} catch (error) {
		// a client member the runtime lacks: reported once
		const key = SKILL_OBJECT_ACTION_REGISTRY[unitId] + ':' + method;
		if (!_failed.has(key)) {
			_failed.add(key);
			console.warn(`[SkillObjects] ${key.replace(':', '::')}`, error);
		}
	}
	return true;
}

/**
 * @param {number} unitId the unit's job (ZC_SKILL_ENTRY)
 * @return {boolean} the client's code starts the unit's effects: its own case, or a CSkillObjectAction
 */
export function drawsSkillObject(unitId) {
	return (
		Object.values(UNT).includes(unitId) ||
		Object.prototype.hasOwnProperty.call(SKILL_OBJECT_ACTION_REGISTRY, unitId)
	);
}

/**
 * CSkill::SendMsg(AM_SKILLSTANDENTRY): the unit's effects as it appears
 * @param {number} unitId
 * @param {number} level the unit's skill level
 * @param {object} object the unit's actor (RagEffectRenderer actorFor)
 * @param {object|null} source the creator's actor (GetGameActorByAidIncludeMe)
 * @return {boolean} it drew the unit
 */
export function onSkillStandEntry(unitId, level, object, source) {
	if (standEntryCase(unitId, level | 0, object)) {
		return true;
	}
	return run(unitId, 'OnSkillObjectCreate', [level | 0, object, source]);
}

/**
 * CSkill::SendMsg(AM_DISAPPEAR): CSkillActionMgr::OnSkillObjectRemove
 * @param {number} unitId
 * @param {object} object the unit's actor
 */
export function onSkillObjectRemove(unitId, object) {
	return run(unitId, 'OnSkillObjectRemove', [object]);
}

/** the client's process tick: an effect frame (RagEffectRenderer's RAG_TICK_MS) */
const PROCESS_TICK_MS = 1000 / 60;

/** CSkill::CSkill: m_effectTimer starts at 36000, so a loop below plays on the unit's first frame */
const EFFECT_TIMER_START = 36000;

/**
 * CSkill::LaunchGroundEffects (Skill.cpp): an effect with a CEffect class on the unit (spawned once, `reuse`), then
 * each time the unit's m_effectTimer passes the effect's lifetime - 20 frames, the effect again on every cell of
 * the unit's range (6 client units apart, jittered by up to 1 unit and sunk by up to 4), each a CDummyEffectLauncher
 * that lasts that long. Poison Mist's and Volcanic Ash's float 20 units over the ground.
 */
function launchGroundEffects(skill, effectId, duration) {
	const object = skill.object;
	const aid = skill.entity.GID;
	if (rt.g_effectMgr.HasAllocator(effectId) && !rt.g_effectMgr.Has(aid, effectId)) {
		rt.g_effectMgr.Spawn(aid, effectId, rt.vec3(0, 0, 0), 0, -1, 1, 0);
	}
	let interval = (rt.EffectLifetime(effectId) - 20) >>> 0;
	if (duration > 0) {
		interval = (duration - 20) >>> 0;
	}
	if (skill.effectTimer < interval) {
		return;
	}
	skill.effectTimer = 0;
	const mode = rt.g_modeMgr.GetGameMode();
	const range = Math.max(skill.entity.range | 0, 0);
	const origin = object.render.position;
	for (let column = -range; column <= range; ++column) {
		for (let row = -range; row <= range; ++row) {
			const x = Math.fround(Math.fround(column * 6 + origin.x) + Math.fround((rt.rand() % 11) * 0.2) - 1);
			const z = Math.fround(Math.fround(row * 6 + origin.z) + Math.fround((rt.rand() % 11) * 0.2) - 1);
			let y = mode.scene.terrain.Height(x, z);
			if (effectId === EF.EF_POISON_MIST || effectId === EF.EF_VOLCANIC_ASH) {
				y += 20;
			}
			y = Math.fround(y - Math.fround((rt.rand() % 11) * 0.4));
			mode.LaunchDummyEffect(rt.vec3(x, y, z), effectId, interval + 20, 0);
		}
	}
}

/** CSkill::OnProcess's LaunchGroundEffects cases: the unit and its effect */
const GROUND_EFFECTS = new Map([
	[UNT.POISON_MIST, EF.EF_POISON_MIST],
	[UNT.LAVA_SLIDE, EF.EF_LAVA_SLIDE],
	[UNT.VOLCANIC_ASH, EF.EF_VOLCANIC_ASH],
	[UNT.ZENKAI_WATER, EF.EF_KO_ZENKAI_WATER],
	[UNT.ZENKAI_LAND, EF.EF_KO_ZENKAI_LAND],
	[UNT.ZENKAI_FIRE, EF.EF_KO_ZENKAI_FIRE],
	[UNT.ZENKAI_WIND, EF.EF_KO_ZENKAI_WIND],
	[UNT.MAKIBISHI, EF.EF_KO_MAKIBISHI],
	[UNT.VENOMFOG, EF.EF_VENOMFOG]
]);

/**
 * CSkill::OnProcess (MsgEffect.cpp): the cases that play an effect again each time the unit's m_effectTimer passes
 * the effect's lifetime (the units roBrowser had no row for)
 * @return {boolean} the switch has a case for the unit
 */
function processCase(unitId, skill) {
	const object = skill.object;
	const due = id => skill.effectTimer >= (rt.EffectLifetime(id) - 1) >>> 0;
	if (GROUND_EFFECTS.has(unitId)) {
		launchGroundEffects(skill, GROUND_EFFECTS.get(unitId), 0);
		return true;
	}
	switch (unitId) {
		case UNT.SEVERE_RAINSTORM:
			if (skill.effectTimer >= (rt.EffectLifetime(EF.EF_RAIN_PARTICLE) - 8) >>> 0) {
				skill.effectTimer = 0;
				spawn(0, EF.EF_NEW_SEVERERAINSTORM, object.render.position);
				rt.g_soundMgr.PlayWave('effect\\rainstorm.wav', 0, 0, 0, 250, 40, 1, 0);
			}
			return true;
		case UNT.ICEMINE:
			if (due(EF.EF_ICEMINE)) {
				skill.effectTimer = 0;
				object.LaunchEffect(EF.EF_ICEMINE, rt.vec3(0, 0, 0), 0);
			}
			return true;
		case UNT.MAGMA_ERUPTION:
			if (due(EF.EF_NC_MAGMA_ERUPTION)) {
				skill.effectTimer = 0;
				object.LaunchEffect(EF.EF_NC_MAGMA_ERUPTION, rt.vec3(0, 0, 0), 0);
			}
			return true;
		case UNT.FIRE_RAIN:
			if (due(EF.EF_FIRE_RAIN)) {
				skill.effectTimer = 0;
				spawn(0, EF.EF_FIRE_RAIN, object.render.position);
			}
			return true;
	}
	return false;
}

/**
 * @param {number} unitId
 * @return {boolean} CSkill::OnProcess loops an effect on the unit (SkillObjectProcess)
 */
export function processesSkillObject(unitId) {
	return PROCESS_UNITS.has(unitId);
}

/** processCase's units */
const PROCESS_UNITS = new Set([
	UNT.SEVERE_RAINSTORM,
	UNT.ICEMINE,
	UNT.MAGMA_ERUPTION,
	UNT.FIRE_RAIN,
	...GROUND_EFFECTS.keys()
]);

/**
 * A skill unit's CSkill::OnProcess, run once per client frame while the unit stands. EffectManager keeps it with
 * the unit's effects (ownerAID: the unit's id), so the unit's removal ends it.
 */
export class SkillObjectProcess {
	/**
	 * @param {number} unitId
	 * @param {Entity} entity the unit's entity
	 * @param {function} actor the entity's actor (RagEffectRenderer actorFor)
	 * @param {number} startTick
	 */
	constructor(unitId, entity, actor, startTick) {
		this.unitId = unitId;
		this.entity = entity;
		this.actor = actor;
		this.startTick = startTick;
		this.frames = 0;
		this.effectTimer = EFFECT_TIMER_START;
		this.ready = true;
	}

	render(gl, tick) {
		this.object = this.actor(this.entity);
		const due = Math.floor((tick - this.startTick) / PROCESS_TICK_MS) + 1;
		for (; this.frames < due; ++this.frames) {
			processCase(this.unitId, this);
			this.effectTimer = (this.effectTimer + 1) >>> 0;
		}
	}

	static ready = true;
	static beforeRender() {}
	static afterRender() {}
}

/** CSkillActionMgr: the converted code reaches it as g_skillActionMgr (SkillActions.js, EfstActions.js) */
Object.assign(rt.g_skillActionMgr, {
	OnSkillObjectCreate(unitId, level, object, source) {
		return run(unitId, 'OnSkillObjectCreate', [level, object, source]);
	},
	OnSkillObjectRemove(unitId, object) {
		return run(unitId, 'OnSkillObjectRemove', [object]);
	}
});
