/**
 * Renderer/Effects/Skill/GroundSkillEffect.js
 *
 * A ground skill's effects (ZC_NOTIFY_GROUNDSKILL), as the official client plays them:
 *   - CGameActor::PlayGroundSkillEffect (RenderObject.cpp), the caster's AM_GROUNDSKILL: its motion toward the
 *     cell (or the last frame of its second attack), then the skill's effect at the cell;
 *   - CGameMode::ReceiveNotifyGroundSkill's effect switch (GameModeNotices.cpp), which roBrowser runs as
 *     CGameMode::GroundSkillEffect: the sounds and effects the game mode adds, for a caster that is not a monster,
 *     its default the skill's CSkillAction::OnGroundSkillEffect.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port of
 * both (tests/reference/gen/GroundSkillActor.gen.js, tests/reference/gen/GroundSkillMode.gen.js) in tests/renderer/GroundSkillEffectDiff.test.js.
 */

import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, vec3 } from '../RagEffect/CppRuntime.js';
import SK from 'DB/Skills/SkillConst.js';

const f32 = Math.fround;

/** ActorEnums.h: the sprite actions */
const SPRITE_ACTION_PICKUP = 0x18;
const SPRITE_ACTION_ATTACK2 = 0x58;
const SPRITE_ACTION_SKILL = 0x60;
/** ActorEnums.h: the messages an effect or actor takes */
const AM_SETPOS = 14;
const AM_REQ_ATTACK = 29;
/** ModeMessage.h, Camera.h: the game mode's camera shake */
const MM_QUAKE = 122;
const CAMERA_SHAKE_DEFAULT = 0;
/** TalkType.h: the "minimize effects" option (/mineffect) */
const TT_MIN_EFFECT_ON_OFF = 229;
/** pi as the client's float holds it */
const PI = 3.141592025756836;

/** the client's sound call for an effect sound: at the listener, volume 250, 40, 1.0 */
function playWave(name) {
	rt.g_soundMgr.PlayWave(name, 0.0, 0.0, 0.0, 250, 40, 1.0, 0);
}

/** g_effectMgr->Spawn(0, id, position, 0, -1, 0, 0): an effect of the map's own at a point */
function spawnAt(id, position) {
	return rt.g_effectMgr.Spawn(0, id, position, 0, -1, 0, 0);
}

/** LaunchDummyEffect at a point for its effect type's lifetime and 10 more ticks (EffectLifetime(type) + 10) */
function launchDummy(mode, position, effectId, lifetimeOf = effectId) {
	mode.LaunchDummyEffect(position, effectId, rt.EffectLifetime(lifetimeOf) + 10, 0);
}

/** a cell's centre on the ground, as CGameMode::CellCenter and the terrain's Height place it */
export function cellPoint(mode, cellX, cellY) {
	const x = rt.CellCenterX(cellX);
	const z = rt.CellCenterZ(cellY);
	return vec3(x, mode.scene.terrain.Height(x, z), z);
}

/**
 * (radius, 0, 0) turned about the y axis by a matrix's MakeYRotation and moved to center, with the client's float
 * arithmetic (the matrix product written out, its zero terms included)
 *
 * @param {number} radians
 * @param {number} radius
 * @param {object} center vec3
 * @return {object} vec3
 */
export function pointAroundY(radians, radius, center) {
	const m = new Matrix().MakeYRotation(radians).values;
	const axis = (row, column) =>
		f32(f32(f32(f32(f32(m[row] * radius) + f32(m[row + 3] * 0.0)) + f32(m[row + 6] * 0.0)) + m[row + 9]) + column);
	return vec3(axis(0, center.x), axis(1, center.y), axis(2, center.z));
}

/**
 * The heading of an actor on the screen in eight 45° sectors (CameraDesiredYaw plus its angle), the sector names
 * of the client's 12-hour effect sets: 0-23 and 337-360 the 6 o'clock one, then 5, 3, 1, 12, 11, 9 and 7. An
 * angle outside every sector (below 0) gives 0.
 *
 * @param {number} angle degrees, below 720
 * @param {number[]} effects the effects for 6, 5, 3, 1, 12, 11, 9 and 7 o'clock
 */
export function sectorEffect(angle, effects) {
	const bounds = [0.0, 23.0, 67.0, 112.0, 157.0, 202.0, 247.0, 292.0, 337.0];
	for (let index = 0; index < 8; index++) {
		if (angle >= bounds[index] && angle < bounds[index + 1]) {
			return effects[index];
		}
	}
	return angle >= 337.0 && angle <= 360.0 ? effects[0] : 0;
}

// ---------------------------------------------------------------- CGameActor::PlayGroundSkillEffect

/** the skills whose caster stops on the last frame of its second attack rather than taking the skill's motion */
const LAST_FRAME_SKILLS = new Set([
	SK.WZ_METEOR,
	SK.NPC_RAINOFMETEOR,
	SK.NPC_LOCKON_LASER_ATK,
	SK.SU_CN_METEOR,
	SK.SU_CN_METEOR2,
	SK.AG_VIOLENT_QUAKE_ATK,
	SK.AG_ALL_BLOOM_ATK,
	SK.AG_ALL_BLOOM_ATK2,
	SK.AG_ASTRAL_STRIKE_ATK,
	SK.AG_CRIMSON_ARROW_ATK
]);

/** the skills that leave a dummy effect at the cell for its lifetime (and 10 ticks) */
const CELL_DUMMY_EFFECTS = {
	[SK.PR_MAGNUS]: EF.EF_MAGNUS,
	[SK.PR_SANCTUARY]: EF.EF_SANCTUARY,
	[SK.WZ_HEAVENDRIVE]: EF.EF_HEAVENSDRIVE,
	[SK.HT_SKIDTRAP]: EF.EF_SKIDTRAP,
	[SK.AS_VENOMDUST]: EF.EF_VENOMDUST,
	[SK.BS_HAMMERFALL]: EF.EF_CRASHEARTH,
	[SK.WZ_ICEWALL]: EF.EF_ICEWALL,
	[SK.MG_THUNDERSTORM]: EF.EF_THUNDERSTORM,
	[SK.PR_BENEDICTIO]: EF.EF_BENEDICTIO,
	[SK.ALL_ANGEL_PROTECT]: EF.EF_BENEDICTIO,
	[SK.BS_ADRENALINE]: EF.EF_HASTEUP,
	[SK.BS_ADRENALINE2]: EF.EF_HASTEUP,
	[SK.SA_VOLCANO]: EF.EF_VOLCANO,
	[SK.SA_DELUGE]: EF.EF_DELUGE,
	[SK.SA_VIOLENTGALE]: EF.EF_VIOLENTGALE,
	[SK.SA_LANDPROTECTOR]: EF.EF_LANDPROTECTOR,
	// the client's numbers: 0x66, 0x577
	[SK.NPC_MAGMA_ERUPTION]: EF.EF_CRASHEARTH,
	[SK.NC_MAGMA_ERUPTION]: EF.EF_CRASHEARTH,
	[SK.NPC_GROUNDDRIVE]: EF.EF_NEW_HEAVENS_DRIVE
};

/** ... and those that, with effects minimized, spawn a lighter visual there instead: [visual, dummy] */
const MINIMIZED_CELL_EFFECTS = {
	[SK.WZ_QUAGMIRE]: [EF.EF_QUAGMIRE_VISUAL, EF.EF_QUAGMIRE],
	[SK.WZ_VERMILION]: [EF.EF_LORD_OF_VERMILLION_VISUAL, EF.EF_LORD],
	[SK.WZ_METEOR]: [EF.EF_METEOR_STORM_VISUAL, EF.EF_METEORSTORM]
};

/** the skills that spawn one effect at the cell */
const CELL_SPAWNS = {
	[SK.RL_HAMMER_OF_GOD]: EF.EF_HAMMER_OF_GOD,
	[SK.SU_CN_METEOR]: EF.EF_SU_CN_METEOR_FALL,
	[SK.SU_CN_METEOR2]: EF.EF_SU_CN_METEOR_FALL2,
	[SK.AG_VIOLENT_QUAKE_ATK]: EF.EF_VIOLENTQUAKE,
	[SK.AG_ALL_BLOOM_ATK]: EF.EF_ALL_BLOOM_GROUND
};

/** the skills that only play their caster's frames: SetFrameSequence(action, first, last, action, last, 1, 500) */
const FRAME_SEQUENCES = {
	[SK.AG_STRANTUM_TREMOR]: [SPRITE_ACTION_SKILL, 1, 3],
	[SK.AG_TORNADO_STORM]: [SPRITE_ACTION_SKILL, 1, 3],
	[SK.AG_FLORAL_FLARE_ROAD]: [SPRITE_ACTION_SKILL, 1, 3],
	[SK.WH_DEEPBLINDTRAP]: [SPRITE_ACTION_PICKUP, 0, 2],
	[SK.WH_SOLIDTRAP]: [SPRITE_ACTION_PICKUP, 0, 2],
	[SK.WH_SWIFTTRAP]: [SPRITE_ACTION_PICKUP, 0, 2],
	[SK.WH_FLAMETRAP]: [SPRITE_ACTION_PICKUP, 0, 2],
	[SK.ABC_ABYSS_SQUARE]: [SPRITE_ACTION_SKILL, 0, 0]
};

/** the skills that only play a sound */
const SOUNDS = {
	[SK.NJ_SUITON]: 'effect\\\xbc\xf6\xb5\xd0.wav', // 수둔
	[SK.GS_GROUNDDRIFT]: 'effect\\\xb1\xd7\xb6\xf3\xbf\xee\xb5\xe5.wav' // 그라운드
};

/** Slim Pitcher's potion by level: below 6, below 10, else */
function slimPitcherEffect(level) {
	return level < 6 ? EF.EF_SLIM : level < 10 ? EF.EF_SLIM2 : EF.EF_SLIM3;
}

/** the effects at the cell the switch below does not table */
function playCellEffect(actor, mode, skillId, level, position) {
	switch (skillId) {
		case SK.HT_DETECTING:
			launchDummy(mode, position, EF.EF_DETECTING);
			// the falcon flies there
			if (actor.statusEffects[0] !== 0) {
				actor.statusEffects[0].SendMsg(null, AM_REQ_ATTACK, position, 0, 0, 0, 0, 0);
			}
			return;
		case SK.WZ_STORMGUST:
		case SK.NPC_STORMGUST2:
			// the client's numbers: 0x2C4 minimized, else 0x59; the lifetime is Storm Gust's either way
			launchDummy(
				mode,
				position,
				rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF) == false ? EF.EF_STORMGUST : EF.EF_STORM_MIN,
				EF.EF_STORMGUST
			);
			return;
		case SK.CR_SLIMPITCHER:
			rt.g_soundMgr.PlayWave('assulter_attack.wav', 0.0, -150.0, 0.0, 250, 40, 1.0, 0);
			launchDummy(mode, position, slimPitcherEffect(level));
			return;
		case SK.HW_GANBANTEIN:
			playWave('effect\\EF_FireWall.wav');
			launchDummy(mode, position, EF.EF_GANBANTEIN);
			return;
		case SK.HW_GRAVITATION:
			mode.LaunchDummyEffect(position, EF.EF_GRAVITATION, 0x104, 0);
			playWave('effect\\wizard_earthspike.wav');
			return;
		case SK.CR_CULTIVATION:
			actor.LaunchEffect(EF.EF_BEGINSPELL6, vec3(0.0, 0.0, 0.0), 0.0);
			return;
		case SK.NPC_ICEEXPLO:
			actor.LaunchEffect(EF.EF_ICECRASH, vec3(0.0, 0.0, 0.0), 0.0);
			playWave('effect\\ef_frostdiver.wav');
			return;
		case SK.NPC_MAXPAIN_ATK:
			actor.LaunchEffect(EF.EF_MAXPAIN, vec3(0.0, 0.0, 0.0), 0.0);
			return;
		case SK.NPC_RAYOFGENESIS:
		case SK.LG_RAYOFGENESIS:
			spawnAt(EF.EF_NEW_RAYOFGENESIS, position);
			playWave('effect\\LG_RAYOFGENESIS.wav');
			return;
		case SK.NPC_RAINOFMETEOR: {
			const raised = vec3(position.x, f32(position.y + 25.0), position.z);
			spawnAt(EF.EF_NEW_METEORSTORM_BOTTOM, raised);
			spawnAt(EF.EF_NEW_METEORSTORM, raised);
			playWave('effect\\wizard_meteor.wav');
			return;
		}
		case SK.NPC_LOCKON_LASER_ATK: {
			const effect = spawnAt(EF.EF_HAMMER_OF_GOD, position);
			if (effect !== null) {
				effect.AdvanceFrame(f32(0.4));
			}
			return;
		}
		case SK.NC_COLDSLOWER: {
			const effect = actor.LaunchEffect(EF.EF_COLDTHROW, vec3(0.0, 0.0, 0.0), 0.0);
			if (effect !== null) {
				effect.SendMsg(null, AM_SETPOS, 0, position, 0, 0, 0, 0);
			}
			return;
		}
		case SK.SO_DIAMONDDUST: {
			playWave('effect\\wl_jackfrost.wav');
			const minimized = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
			const [dust, bottom] = minimized
				? [EF.EF_MINEFFECT_DIAMONDDUST, EF.EF_MINEFFECT_DIAMONDDUST_BOTTOM]
				: [EF.EF_NEW_DIAMONDDUST, EF.EF_NEW_DIAMONDDUST_BOTTOM];
			rt.g_effectMgr.Spawn(0, dust, position, 0, level, 0, 0);
			rt.g_effectMgr.Spawn(0, bottom, position, 0, level, 0, 0);
			return;
		}
		case SK.ABC_ABYSS_STRIKE: {
			spawnAt(EF.EF_ABYSS_STRIKE, vec3(position.x, position.y, position.z));
			spawnAt(EF.EF_ABYSS_STRIKE_BOTTOM, vec3(position.x, position.y, position.z));
			// the ground's crack 880 ms later
			for (const id of [EF.EF_ABYSS_STRIKE_GROUND, EF.EF_ABYSS_STRIKE_GROUND_BOTTOM]) {
				const effect = spawnAt(id, vec3(position.x, position.y, position.z));
				if (effect !== null) {
					effect.SetDelay(0x370);
				}
			}
			return;
		}
	}
}

export const GroundSkillActorMethods = {
	/**
	 * CGameActor::PlayGroundSkillEffect: the caster's AM_GROUNDSKILL
	 *
	 * @param {number} sender
	 * @param {number[]} skill the message: skill id, start time, cell x, cell y, level
	 */
	PlayGroundSkillEffect(sender, skill, argument3, argument4) {
		const mode = rt.g_modeMgr.GetGameMode();
		const level = skill[4];
		const skillId = skill[0];
		const effectId = { v: 0 };
		const motion = { v: 0 };
		rt.g_session.GetSkillActionInfo2(skillId, effectId, motion);
		const x = rt.CellCenterX(skill[2]);
		const z = rt.CellCenterZ(skill[3]);
		const height = mode.scene.terrain.Height(x, z);
		this.hitTargetAid = 0;

		// the caster: the last frame of its second attack, else its skill motion facing the cell
		if (LAST_FRAME_SKILLS.has(skillId)) {
			const action = this.GetActRes();
			this.render.previousAnimation = SPRITE_ACTION_ATTACK2;
			this.render.curMotion = (action.FrameCount(SPRITE_ACTION_ATTACK2) - 1) | 0;
		} else if (rt.g_skillActionMgr.UseGroundSkillLastFrame(skillId) == true) {
			this.render.previousAnimation = SPRITE_ACTION_ATTACK2;
			const action = this.GetActRes();
			if (action !== null) {
				this.render.curMotion = (action.FrameCount(SPRITE_ACTION_ATTACK2) - 1) | 0;
			}
		} else {
			this.Face(x, z);
			this.SetState(motion.v, 1);
		}

		// skilleffectinfo's ground effects come first
		if (rt.g_session.PlaySkillGroundEffect(skillId, vec3(x, height, z)) == true) {
			return;
		}

		const position = vec3(x, height, z);
		if (skillId in CELL_DUMMY_EFFECTS) {
			launchDummy(mode, position, CELL_DUMMY_EFFECTS[skillId]);
		} else if (skillId in MINIMIZED_CELL_EFFECTS) {
			const [visual, dummy] = MINIMIZED_CELL_EFFECTS[skillId];
			if (rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
				spawnAt(visual, position);
			} else {
				launchDummy(mode, position, dummy);
			}
		} else if (skillId in CELL_SPAWNS) {
			spawnAt(CELL_SPAWNS[skillId], position);
		} else if (skillId in FRAME_SEQUENCES) {
			const [action, first, last] = FRAME_SEQUENCES[skillId];
			this.SetFrameSequence(action, first, last, SPRITE_ACTION_SKILL, last, 1, 500, 0);
		} else if (skillId in SOUNDS) {
			playWave(SOUNDS[skillId]);
		} else {
			playCellEffect(this, mode, skillId, level, position);
		}
	}
};

// ---------------------------------------------------------------- CGameMode::GroundSkillEffect

/** AC_SHOWER's arrows: the caster's own cell, then the eight around the target cell */
export const SHOWER_OFFSETS = [
	[1, 0],
	[1, 1],
	[1, -1],
	[-1, 0],
	[-1, 1],
	[-1, -1],
	[0, 1],
	[0, -1]
];

/** the skills whose ground effect is a sound */
const MODE_SOUNDS = {
	[SK.PA_GOSPEL]: 'effect\\\xb0\xa1\xbd\xba\xc6\xe7.wav', // 가스펠
	[SK.HP_BASILICA]: 'effect\\\xb9\xd9\xbd\xc7\xb8\xae\xc4\xab.wav', // 바실리카
	[SK.SC_CHAOSPANIC]: 'effect\\chaospanic.wav',
	[SK.SC_MAELSTROM]: 'effect\\maelstrom.wav',
	[SK.SC_BLOODYLUST]: 'effect\\bloodylust.wav'
};

/** 사이킥웨이브, 가시나무덫 */
const PSYCHIC_WAVE_SOUND = 'effect\\S\xbb\xe7\xc0\xcc\xc5\xb1\xbf\xfe\xc0\xcc\xba\xea.wav';
const THORN_TRAP_SOUND = 'effect\\G\xb0\xa1\xbd\xc3\xb3\xaa\xb9\xab\xb5\xa3.wav';

/** Overbrand's swing by the caster's heading on the screen */
const OVERBRAND_SWINGS = [
	EF.EF_NEW_OVERBRAND_06,
	EF.EF_NEW_OVERBRAND_05,
	EF.EF_NEW_OVERBRAND_03,
	EF.EF_NEW_OVERBRAND_01,
	EF.EF_NEW_OVERBRAND_12,
	EF.EF_NEW_OVERBRAND_11,
	EF.EF_NEW_OVERBRAND_09,
	EF.EF_NEW_OVERBRAND_07
];

/** Psychic Wave: level + 2 waves (at most 7), 500 ms apart, each with its bottom */
function psychicWaves(position, level) {
	let count = level + 2;
	if (count > 7) {
		count = 7;
	} else if (count < 1) {
		return;
	}
	for (let index = 0; index < count; ++index) {
		const minimized = rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
		const ids = minimized
			? [EF.EF_MINEFFECT_PSYCHICWAVE, EF.EF_MINEFFECT_PSYCHICWAVE_BOTTOM]
			: [EF.EF_NEW_PSYCHICWAVE, EF.EF_NEW_PSYCHICWAVE_BOTTOM];
		for (const id of ids) {
			const effect = rt.g_effectMgr.Spawn(0, id, position.x, position.y, position.z, 0, -1, 0, 0);
			if (effect) {
				effect.SetDelay(Math.imul(index, 500));
			}
		}
	}
}

/** Earth Grave: fifteen spikes, three turns of 72° at 5 to 24 units, 70 ms apart, at half size */
function earthGraveSpikes(center) {
	let delay = 0;
	for (let degrees = 0; degrees < 1080; degrees += 72) {
		const radius = f32(Math.max(rt.rand() % 20, 0) + rt.g_fireflyModeFive);
		const position = pointAroundY(f32(f32(degrees / rt.g_angleDivisor) * PI), radius, center);
		for (const id of [EF.EF_NEW_EARTHGRAVE_VISUAL, EF.EF_NEW_EARTHGRAVE_BOTTOM]) {
			const effect = rt.g_effectMgr.Spawn(0, id, position.x, position.y, position.z, 0, -1, 0, 0);
			if (effect) {
				effect.SetScale(0.5);
				effect.SetDelay(delay);
			}
		}
		delay += 70;
	}
}

export const GroundSkillModeMethods = {
	/**
	 * CGameMode::ReceiveNotifyGroundSkill's effect switch, on the game mode
	 *
	 * @param {number} skillId
	 * @param {number} cellX
	 * @param {number} cellY
	 * @param {number} level
	 * @param {object|null} actor the caster
	 */
	GroundSkillEffect(skillId, cellX, cellY, level, actor) {
		if (skillId in MODE_SOUNDS) {
			playWave(MODE_SOUNDS[skillId]);
			return;
		}
		switch (skillId) {
			case SK.AC_SHOWER: {
				const mode = rt.g_modeMgr.GetGameMode();
				if (actor === null) {
					return;
				}
				const source = actor.render.position;
				mode.SpawnArrowEffectToPosition(source, source, 18.0);
				for (const [dx, dy] of SHOWER_OFFSETS) {
					mode.SpawnArrowEffectToPosition(source, cellPoint(mode, dx + cellX, dy + cellY), 18.0);
				}
				break;
			}
			case SK.NJ_RAIGEKISAI:
				this.LaunchDummyEffect(
					cellPoint(rt.g_modeMgr.GetGameMode(), cellX, cellY),
					EF.EF_THUNDERSTORM2,
					200,
					0
				);
				break;
			case SK.NPC_CLOUD_KILL:
			case SK.SO_CLOUD_KILL:
				actor.LaunchEffect(EF.EF_GUMGANG5, vec3(0.0, 0.0, 0.0), 0.0);
				playWave('effect\\S\xc5\xac\xb6\xf3\xbf\xec\xb5\xe5\xc5\xb3.wav'); // S클라우드킬
				break;
			case SK.WL_FROSTMISTY:
				launchDummy(this, cellPoint(rt.g_modeMgr.GetGameMode(), cellX, cellY), EF.EF_FROSTMYSTY);
				break;
			case SK.NPC_PSYCHIC_WAVE:
			case SK.SO_PSYCHIC_WAVE: {
				const mode = rt.g_modeMgr.GetGameMode();
				playWave(PSYCHIC_WAVE_SOUND);
				actor.LaunchEffect(EF.EF_GUMGANG5, vec3(0.0, 0.0, 0.0), 0.0);
				psychicWaves(cellPoint(mode, cellX, cellY), level);
				break;
			}
			case SK.SO_EARTHGRAVE: {
				const mode = rt.g_modeMgr.GetGameMode();
				playWave(THORN_TRAP_SOUND);
				actor.LaunchEffect(EF.EF_GUMGANG5, vec3(0.0, 0.0, 0.0), 0.0);
				earthGraveSpikes(cellPoint(mode, cellX, cellY));
				break;
			}
			case SK.GN_CRAZYWEED: {
				const mode = rt.g_modeMgr.GetGameMode();
				playWave(THORN_TRAP_SOUND);
				this.LaunchDummyEffect(cellPoint(mode, cellX, cellY), EF.EF_SPR_PLANT9, 150, 0);
				break;
			}
			case SK.LG_OVERBRAND: {
				const mode = rt.g_modeMgr.GetGameMode();
				if (actor === null) {
					return;
				}
				let angle = f32(mode.CameraDesiredYaw() + actor.render.angle);
				if (angle >= rt.g_fullCircleAngle) {
					angle = f32(angle - rt.g_fullCircleAngle);
				}
				rt.g_effectMgr.Spawn(
					actor.render.accountId,
					sectorEffect(angle, OVERBRAND_SWINGS),
					0.0,
					0.0,
					0.0,
					0,
					-1,
					0,
					0
				);
				playWave('effect\\LG_OVERBRAND.wav');
				break;
			}
			case SK.SR_RIDEINLIGHTNING: {
				const mode = rt.g_modeMgr.GetGameMode();
				actor.LaunchEffect(EF.EF_GUMGANG5, vec3(0.0, 0.0, 0.0), 0.0);
				const position = cellPoint(mode, cellX, cellY);
				this.LaunchDummyEffect(position, EF.EF_GUMGANG5, 300, 0);
				this.LaunchDummyEffect(position, EF.EF_BASH3D6, 200, 0);
				this.LaunchDummyEffect(position, EF.EF_BLUELINE, 999, 0);
				playWave('effect\\SR_RIDEINLIGHTNING.wav');
				break;
			}
			case SK.WM_DOMINION_IMPULSE: {
				const effect = actor.LaunchEffect(EF.EF_CHEMICAL_V3, vec3(0.0, 0.0, 0.0), 0.0);
				if (effect === null) {
					return;
				}
				const position = cellPoint(rt.g_modeMgr.GetGameMode(), cellX, cellY);
				effect.SendMsg(null, AM_SETPOS, 0, position, 0, 0, 0, 0);
				rt.g_modeMgr.GetGameMode().SendMsg(MM_QUAKE, CAMERA_SHAKE_DEFAULT, 0, 0, 0);
				playWave('effect\\invisibility.wav');
				break;
			}
			case SK.WM_LULLABY_DEEPSLEEP: {
				playWave('effect\\\xbe\xc8\xbd\xc4\xc0\xc7\xc0\xda\xc0\xe5\xb0\xa1.wav'); // 안식의자장가
				const effect = actor.LaunchEffect(EF.EF_CHEMICAL_V2, vec3(0.0, 0.0, 0.0), 0.0);
				if (effect === null) {
					return;
				}
				const position = cellPoint(rt.g_modeMgr.GetGameMode(), cellX, cellY);
				effect.SendMsg(null, AM_SETPOS, 0, position, 0, 0, 0, 0);
				break;
			}
			case SK.SJ_BOOKOFCREATINGSTAR:
				if (actor === null) {
					return;
				}
				rt.g_effectMgr.Spawn(
					actor.render.accountId,
					EF.EF_BOOK_OF_CREATINGSTAR,
					actor.render.position,
					0,
					-1,
					0,
					0
				);
				break;
			case SK.EM_DIAMOND_STORM:
			case SK.EM_TERRA_DRIVE: {
				// this game mode's terrain, not the mode manager's
				const position = cellPoint(this, cellX, cellY);
				const diamond = skillId === SK.EM_DIAMOND_STORM;
				spawnAt(diamond ? EF.EF_DIAMOND_STORM_BOTTOM : EF.EF_TERRA_DRIVE_BOTTOM, position);
				spawnAt(diamond ? EF.EF_DIAMOND_STORM : EF.EF_TERRA_DRIVE, position);
				break;
			}
			default:
				rt.g_skillActionMgr.OnGroundSkillEffect(skillId, cellX, cellY, level, actor);
				break;
		}
	}
};
