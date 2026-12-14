/**
 * Renderer/Effects/Skill/SkillObjectActions.js
 *
 * The client's CSkillObjectAction classes (Contents/Skills/SkillAction*.cpp, SkillInfo.cpp): what a 4th job's skill
 * unit draws as it appears (OnSkillObjectCreate, from CSkill's AM_SKILLSTANDENTRY default case) and as it goes
 * (OnSkillObjectRemove, from AM_DISAPPEAR), registered by unit id (CSkillObjectActionRegistration).
 *
 * Most draw named ez2streffect.bson effects (CEZ2STREffectMgr::EffectId) on the unit: a start, a loop, and on removal
 * the loop retired and an end on the unit's position. A loop the client delays (SetDelay(990)) waits out its start.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port
 * (tests/reference/gen/SkillObjectActionHandlers.gen.js) by tests/renderer/SkillObjectActionsDiff.test.js.
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { CSkillObjectAction } from './SkillActionCommon.js';

/** the frames a unit's loop waits for its start (SetDelay(990): Glacier Monolith's, Ice Pillar's) */
const LOOP_DELAY = 990;

/** CEZ2STREffectMgr::EffectId: a named effect's id, -1 when ez2streffect.bson has none */
function effectId(name) {
	return rt.g_state.g_ez2strEffectMgr.EffectId(name);
}

/** g_effectMgr->Spawn(aid, id, position, 0, frame, 0, 0): a new effect */
function spawn(aid, id, position, frame = -1) {
	return rt.g_effectMgr.Spawn(aid, id, position, 0, frame, 0, 0);
}

/** a named effect on the unit (it follows the unit's actor), its delay set when it starts later */
function spawnOn(object, name, delay = 0) {
	const effect = spawn(object.render.accountId, effectId(name), vec3(0.0, 0.0, 0.0));
	if (effect && delay) {
		effect.SetDelay(delay);
	}
	return effect;
}

/** each named effect on the unit, in turn */
function spawnAllOn(object, names) {
	for (const name of names) {
		spawnOn(object, name);
	}
}

/** a named effect of no actor where the unit stands (its end, playing on after the unit has gone) */
function spawnAtObject(object, name) {
	return spawn(0, effectId(name), object.render.position);
}

/** the unit's named effect taken off (EffectLists::Retire) */
function retire(object, name) {
	rt.g_effectMgr.Retire(object.render.accountId, effectId(name));
}

/** the unit's effect (EffectLists::Find), or null; a name's id is asked after the unit's (as the client's calls) */
function find(object, id) {
	const aid = object.render.accountId;
	return rt.g_effectMgr.Find(aid, typeof id === 'string' ? effectId(id) : id);
}

/**
 * A unit's removal: each [loop, end] in turn, the loop retired, then the end played where the unit stood (either may
 * be absent)
 */
function removeNamed(object, removal) {
	for (const [loop, end] of removal) {
		if (loop) {
			retire(object, loop);
		}
		if (end) {
			spawnAtObject(object, end);
		}
	}
}

/** a unit's one CEffect where it stands, from the frame the unit gives (its level argument) */
function spawnAtUnit(object, id, frame) {
	spawn(object.render.accountId, id, object.render.position, frame);
}

/** Glacier Monolith (SkillActionAlitea.cpp:979, 1001): its start, then its loop 990 frames on; the end on removal */
export class CSkillObjectAction_AT_GLACIER_MONOLITH extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (!object) {
			return;
		}
		spawnAllOn(object, ['glacier_monolith_start', 'glacier_monolith_start_bottom']);
		spawnOn(object, 'glacier_monolith_loop', LOOP_DELAY);
		spawnOn(object, 'glacier_monolith_loop_bottom', LOOP_DELAY);
	}

	OnSkillObjectRemove(object) {
		if (!object) {
			return;
		}
		retire(object, 'glacier_monolith_loop');
		retire(object, 'glacier_monolith_loop_bottom');
		spawnAtObject(object, 'glacier_monolith_end');
		spawnAtObject(object, 'glacier_monolith_end_bottom');
	}
}

/**
 * Ground Gravitation (SkillInfo.cpp:3325, 3338): its start and loop; on removal the loops end when their time is up
 * (EnableTimeLimit). The client does not check the unit here (a null one would crash; here it throws).
 */
export class CSkillObjectAction_HN_GROUND_GRAVITATION extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		spawnAllOn(object, [
			'ground_gravitation_bottom_start',
			'ground_gravitation_start',
			'ground_gravitation_bottom_loop',
			'ground_gravitation_loop'
		]);
	}

	OnSkillObjectRemove(object) {
		for (const name of ['ground_gravitation_bottom_loop', 'ground_gravitation_loop']) {
			const effect = find(object, name);
			if (effect) {
				effect.EnableTimeLimit();
			}
		}
	}
}

/** Jack Frost Nova (SkillInfo.cpp:3204, 3219): its start and loop; its end where it stood, the loops left to run out */
export class CSkillObjectAction_HN_JACK_FROST_NOVA extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, [
				'jack_frost_nova_start_bottom',
				'jack_frost_nova_start',
				'jack_frost_nova_loop_bottom',
				'jack_frost_nova_loop'
			]);
		}
	}

	OnSkillObjectRemove(object) {
		if (object) {
			removeNamed(object, [[null, 'jack_frost_nova_end']]);
		}
	}
}

/** Cross Rain (SkillActionImperialGuard.cpp:815): its floor, and the rain from the frame the unit gives (level) */
export class CSkillObjectAction_IG_CROSS_RAIN extends CSkillObjectAction {
	OnSkillObjectCreate(frame, object, source) {
		if (object && source) {
			spawnOn(object, 'new_cross_rain_bottom');
			spawnAtUnit(object, EF.EF_IG_CROSS_RAIN, frame);
		}
	}
}

/**
 * Ice Pillar (SkillActionKarnos.cpp:554, 578): its start, then two CEZ2STRLoopEffect (their loop and end names), 990
 * frames on; on removal each loop goes on to its end (Start)
 */
export class CSkillObjectAction_KR_ICE_PILLAR extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (!object) {
			return;
		}
		spawnAllOn(object, ['ice_pillar_start', 'ice_pillar_start_bottom']);
		const loops = [
			[EF.EF_KR_ICE_PILLAR_LOOP, 'ice_pillar_loop', 'ice_pillar_end'],
			[EF.EF_KR_ICE_PILLAR_LOOP_BOTTOM, 'ice_pillar_loop_bottom', 'ice_pillar_end_bottom']
		];
		for (const [id, loop, end] of loops) {
			const effect = spawn(object.render.accountId, id, vec3(0.0, 0.0, 0.0));
			if (effect) {
				effect.SetNames(loop, end);
				effect.SetDelay(LOOP_DELAY);
			}
		}
	}

	OnSkillObjectRemove(object) {
		if (!object) {
			return;
		}
		for (const id of [EF.EF_KR_ICE_PILLAR_LOOP, EF.EF_KR_ICE_PILLAR_LOOP_BOTTOM]) {
			const effect = find(object, id);
			if (effect) {
				effect.Start();
			}
		}
	}
}

/** the NPC's Fuuma Shuriken (SkillActionShinkiroShiranui.cpp:790): thrown from its source, the unit as the target */
export class CSkillObjectAction_NPC_FUUMA extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object && source) {
			const aid = object.render.accountId;
			rt.g_effectMgr.Spawn(aid, EF.EF_SS_FUUMASHOUAKU, source.render.position, aid, -1, 0, 0);
		}
	}
}

/** Grenades Dropping (SkillActionNightWatch.cpp:598): from the frame the unit gives */
export class CSkillObjectAction_NW_GRENADES_DROPPING extends CSkillObjectAction {
	OnSkillObjectCreate(frame, object, source) {
		if (object) {
			spawnAtUnit(object, EF.EF_NW_GRENADES_DROPPING, frame);
		}
	}
}

/** Mission Bombard (SkillActionNightWatch.cpp:704): its named marks, then the bombard (from its first frame) */
export class CSkillObjectAction_NW_MISSION_BOMBARD extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, ['mission_bombard', 'mission_bombard_fire', 'mission_bombard_fire_bottom']);
			spawnAtUnit(object, EF.EF_NW_MISSION_BOMBARD, -1);
		}
	}
}

/** Hyun Rok's Breeze (SkillActionSpiritHandler.cpp:396) */
export class CSkillObjectAction_SH_HYUN_ROKS_BREEZE extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, ['hyun_roks_breeze_bottom', 'hyun_roks_breeze']);
		}
	}
}

/** Star Cannon (SkillActionSkyEmperor.cpp:171): from the frame the unit gives */
export class CSkillObjectAction_SKE_STAR_CANNON extends CSkillObjectAction {
	OnSkillObjectCreate(frame, object, source) {
		if (object) {
			spawnAtUnit(object, EF.EF_SKE_STAR_CANNON, frame);
		}
	}
}

/** Twinkling Galaxy (SkillActionSkyEmperor.cpp:653): its stars, from the frame the unit gives */
export class CSkillObjectAction_SKE_TWINKLING_GALAXY extends CSkillObjectAction {
	OnSkillObjectCreate(frame, object, source) {
		if (object) {
			spawnAtUnit(object, EF.EF_SKE_TWINKLING_GALAXY_STAR, frame);
		}
	}
}

/** Totem of Tutelary (SkillActionSoulAscetic.cpp:631, 646): each loop retired, then its end */
export class CSkillObjectAction_SOA_TOTEM_OF_TUTELARY extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, [
				'totem_of_tutelary_bottom_start',
				'totem_of_tutelary_bottom_loop',
				'totem_of_tutelary_start',
				'totem_of_tutelary_loop'
			]);
		}
	}

	OnSkillObjectRemove(object) {
		if (object) {
			removeNamed(object, [
				['totem_of_tutelary_bottom_loop', 'totem_of_tutelary_bottom_end'],
				['totem_of_tutelary_loop', 'totem_of_tutelary_end']
			]);
		}
	}
}

/** Kunai trap (SkillActionShinkiroShiranui.cpp:633, 644) */
export class CSkillObjectAction_SS_KUNAITRAP extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, ['kunaiarea_01_start', 'kunaiarea_01_loop']);
		}
	}

	OnSkillObjectRemove(object) {
		if (object) {
			removeNamed(object, [['kunaiarea_01_loop', 'kunaiarea_01_end']]);
		}
	}
}

/** Shinkirou's shadow clone (SkillActionShinkiroShiranui.cpp:609, 620): its start and loop retired, then its end */
export class CSkillObjectAction_SS_SBUNSHIN extends CSkillObjectAction {
	OnSkillObjectCreate(level, object, source) {
		if (object) {
			spawnAllOn(object, ['shinkirou_idle_start', 'shinkirou_idle_loop']);
		}
	}

	OnSkillObjectRemove(object) {
		if (object) {
			removeNamed(object, [
				['shinkirou_idle_start', null],
				['shinkirou_idle_loop', 'shinkirou_idle_end']
			]);
		}
	}
}

/** the classes, by name */
export const classes = {
	CSkillObjectAction_AT_GLACIER_MONOLITH,
	CSkillObjectAction_HN_GROUND_GRAVITATION,
	CSkillObjectAction_HN_JACK_FROST_NOVA,
	CSkillObjectAction_IG_CROSS_RAIN,
	CSkillObjectAction_KR_ICE_PILLAR,
	CSkillObjectAction_NPC_FUUMA,
	CSkillObjectAction_NW_GRENADES_DROPPING,
	CSkillObjectAction_NW_MISSION_BOMBARD,
	CSkillObjectAction_SH_HYUN_ROKS_BREEZE,
	CSkillObjectAction_SKE_STAR_CANNON,
	CSkillObjectAction_SKE_TWINKLING_GALAXY,
	CSkillObjectAction_SOA_TOTEM_OF_TUTELARY,
	CSkillObjectAction_SS_KUNAITRAP,
	CSkillObjectAction_SS_SBUNSHIN
};

/**
 * CSkillObjectActionRegistration: a unit id (the unit's job in ZC_SKILL_ENTRY; the client names none of them) -> its
 * class's name (as the converted SKILL_OBJECT_ACTION_REGISTRY)
 */
export const registry = {
	275: 'CSkillObjectAction_IG_CROSS_RAIN',
	286: 'CSkillObjectAction_SKE_TWINKLING_GALAXY',
	287: 'CSkillObjectAction_SKE_STAR_CANNON',
	288: 'CSkillObjectAction_NW_GRENADES_DROPPING',
	290: 'CSkillObjectAction_NPC_FUUMA',
	291: 'CSkillObjectAction_NW_MISSION_BOMBARD',
	292: 'CSkillObjectAction_SOA_TOTEM_OF_TUTELARY',
	293: 'CSkillObjectAction_SH_HYUN_ROKS_BREEZE',
	294: 'CSkillObjectAction_SS_SBUNSHIN',
	295: 'CSkillObjectAction_HN_JACK_FROST_NOVA',
	296: 'CSkillObjectAction_HN_GROUND_GRAVITATION',
	298: 'CSkillObjectAction_SS_KUNAITRAP',
	313: 'CSkillObjectAction_KR_ICE_PILLAR',
	314: 'CSkillObjectAction_AT_GLACIER_MONOLITH'
};

/**
 * CreateSkillObjectAction: a new action for the unit (each call its own, as the client's std::unique_ptr), or null
 * @param {number} unitId
 * @return {CSkillObjectAction|null}
 */
export function createSkillObjectAction(unitId) {
	const name = Object.prototype.hasOwnProperty.call(registry, unitId) ? registry[unitId] : null;
	return name ? new classes[name]() : null;
}
