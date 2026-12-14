/**
 * Renderer/Effects/Skill/SkillActionShinkiroShiranui.js
 *
 * The Shinkiro's and Shiranui's skill actions (the client's Contents/Skills/SkillActionShinkiroShiranui.cpp); the
 * spells cast with motion 55 and strike with 56 or 57, the kunai thrown with 9:
 * - Reiketsuhou (ground): its floor, then 5 to 7 shards by level at random round the cell, 80 ms apart;
 * - Raidenpou: its floor and effect on the target, a hit on each damage; Kinryuuhou: its effect on the map at the
 *   caster, turned toward the target, a hit on each damage; Antenpou: its effect on the map at the caster;
 *   Sekienhou: EF_TETRA_VORTEX_FIRE_GROUND and its effect (turned 270°) on the map at the target;
 * - Kageakumu, Ankokuryuuakumu (hit): their effects on the target; Akumukesu, Kagenomai: theirs on the target;
 * - Hitouakumu: its effect on the map at the caster, then three rings of 15 to 19 blades round it (each turned
 *   to its own slice, at a random place of it, shown in a shuffled order);
 * - Four Charm: the floor and effect of the caster's charm (ice, earth, fire, wind);
 * - Kagegissen: its effect and floor on the caster, the moon floor and hit on the target;
 * - Tokedasu (ground): its effect on the cell, and on the shadow (the caster) its own; Kagegari: its effect on
 *   the cell;
 * - Fuuma Kouchiku (ground): its effect on the cell; Fuuma Shouaku's hit: the blast where the shuriken is;
 * - Kunai Waikyoku (ground): the kunai from the shadow (the caster) turned toward the cell; Kunai Kaiten: four
 *   waves of its four effects at the caster, 480 ms apart; Kunai Kussetsu: its effects on the target, and its
 *   floors unless effects are minimised.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsShinkiroShiranuiDiff.test.js).
 */

import { CSkillAction, RandomBelow, SpawnAt } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vcopy } from '../RagEffect/CppRuntime.js';
import { ez2str, minimizedEffects, screenAngle, spawnOn } from './SkillActionHelpers.js';

const f32 = Math.fround;

/** the actor's animations for the spells' cast and strike, and the kunai's throw */
const CAST_MOTION_SPELL = 55;
const ATTACK_MOTION_STRIKE = 56;
const ATTACK_MOTION_SPELL = 57;
const ATTACK_MOTION_SWING = 2;
const ATTACK_MOTION_THROW = 9;

/** Reiketsuhou's shards by level (1 to 10; a higher level counts as 10) */
const REIKETSUHOU_SHARDS = [5, 5, 5, 5, 5, 6, 6, 6, 7, 7];
/** the shards fall within count × 50 tenths (count × 5) of the cell, centred on it */
const REIKETSUHOU_SPREAD = 50;
const REIKETSUHOU_INTERVAL = 80;

/** Hitouakumu's rings: how many, their blades (15 + a random 0 to 4), the delay unit (ms) */
const HITOUAKUMU_RINGS = 3;
const HITOUAKUMU_MIN_BLADES = 15;
const HITOUAKUMU_DELAY = 32;

/** Four Charm's effects by the caster's charm (charmType 1 to 4) */
const FOUR_CHARM_KINDS = [null, 'ice', 'earth', 'fire', 'wind'];

/** Kunai Kaiten's effects, all four in each wave, and the waves */
const KUNAIKAITEN_NAMES = ['kunaikaiten_bottom', 'kunaikaiten_00', 'kunaikaiten_01', 'kunaikaiten_02'];
const KUNAIKAITEN_WAVES = 4;
const KUNAIKAITEN_INTERVAL = 480;

/** a ground effect on the map at the cell */
function spawnOnGround(effectId, position) {
	return rt.g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
}

class CSkillAction_SS_REIKETSUHOU extends CSkillAction {
	/**
	 * the floor, then the shards: each at a random point (x drawn first, then z) of a square count × 5 wide round the
	 * cell, in tenths. The client reads its table before the first row for level 0 (out of bounds); here, as in the
	 * port, no shard.
	 */
	OnGroundSkillEffect(position, level, actor) {
		SpawnAt(rt.g_effectMgr, ez2str.EffectId('reiketsuhou_bottom'), position);
		const count = REIKETSUHOU_SHARDS[Math.min(level >>> 0, 10) - 1];
		const width = count * REIKETSUHOU_SPREAD;
		const half = f32(width * 0.5);
		const tenth = f32(0.1);
		for (let index = 0; index < count; ++index) {
			const spot = vcopy(position);
			const rollX = Math.max(rt.rand() % (width + 1), 0);
			spot.x = f32(spot.x + f32(f32(rollX - half) * tenth));
			const rollZ = Math.max(rt.rand() % (width + 1), 0);
			spot.z = f32(spot.z + f32(f32(rollZ - half) * tenth));
			const effect = rt.g_effectMgr.Spawn(0, ez2str.EffectId('reiketsuhou'), spot, 0, -1, 0, 0);
			if (effect) {
				effect.SetDelay(index * REIKETSUHOU_INTERVAL);
			}
		}
	}

	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}
}

class CSkillAction_SS_RAIDENPOU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('new_raidenpou_bottom'));
			spawnOn(target, ez2str.EffectId('new_raidenpou'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('new_raidenpou_hit'));
		}
	}
}

class CSkillAction_SS_KINRYUUHOU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the angle taken before the effect is spawned */
	OnSkillEffect(level, source, target) {
		if (source && target) {
			const angle = screenAngle(source, target);
			const effect = spawnOnGround(ez2str.EffectId('kinryuuhou'), source.render.position);
			if (effect) {
				effect.SetAngle(angle);
			}
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('kinryuuhou_hit'));
		}
	}
}

class CSkillAction_SS_ANTENPOU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOnGround(ez2str.EffectId('antenpou'), source.render.position);
		}
	}
}

class CSkillAction_SS_KAGEAKUMU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('kageakumu'));
		}
	}
}

class CSkillAction_SS_HITOUAKUMU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/**
	 * the rings: each of `count` blades turned to its slice of the circle plus a random part of it, delayed by its
	 * place in a shuffled order (ShuffledSequence, not rand()) and 10 places more each ring
	 */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		spawnOnGround(ez2str.EffectId('hitouakumu'), source.render.position);
		for (let ring = 0; ring < HITOUAKUMU_RINGS; ++ring) {
			const count = Math.max(rt.rand() % 5, 0) + HITOUAKUMU_MIN_BLADES;
			const step = f32(360.0 / count);
			const order = rt.ShuffledSequence(count);
			for (let index = 0; index < count; ++index) {
				const effect = spawnOnGround(ez2str.EffectId(`hitouakumu_0${ring}`), source.render.position);
				if (effect) {
					effect.SetAngle(f32(f32(index * step) + RandomBelow(toInt(step))));
					effect.SetDelay((order[index] + ring * 10) * HITOUAKUMU_DELAY);
				}
			}
		}
	}
}

class CSkillAction_SS_ANKOKURYUUAKUMU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ankokuryuuakumu_00'));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('ankokuryuuakumu_01'));
		}
	}
}

class CSkillAction_SS_FOUR_CHARM extends CSkillAction {
	/** the caster's charm's floor and effect; no charm, nothing */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const kind = FOUR_CHARM_KINDS[source.charmType];
		if (kind) {
			spawnOn(source, ez2str.EffectId(`four_charm_${kind}_bottom`));
			spawnOn(source, ez2str.EffectId(`four_charm_${kind}`));
		}
	}
}

class CSkillAction_SS_KAGENOMAI extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('kagenomai'));
		}
	}
}

class CSkillAction_SS_KAGEGISSEN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (source && target) {
			spawnOn(source, ez2str.EffectId('new_kagegissen'));
			spawnOn(source, ez2str.EffectId('new_kagegissen_bottom'));
			spawnOn(target, ez2str.EffectId('new_kagegissen_moon_bottom'));
			spawnOn(target, ez2str.EffectId('new_kagegissen_hit'));
		}
	}
}

class CSkillAction_SS_TOKEDASU extends CSkillAction {
	/** the actor given is the shadow (the caster) */
	OnGroundSkillEffect(position, level, shadow) {
		spawnOnGround(ez2str.EffectId('tokedasu'), position);
		if (shadow) {
			spawnOn(shadow, ez2str.EffectId('tokedasu_shadow'));
		}
	}
}

class CSkillAction_SS_AKUMUKESU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('akumukesu'));
		}
	}
}

class CSkillAction_SS_SHINKIROU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}
}

class CSkillAction_SS_KAGEGARI extends CSkillAction {
	OnGroundSkillEffect(position, level, actor) {
		spawnOnGround(ez2str.EffectId('kagegari'), position);
	}
}

class CSkillAction_SS_FUUMASHOUAKU extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_THROW;
	}
}

class CSkillAction_SS_FUUMAKOUCHIKU extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_THROW;
	}

	OnGroundSkillEffect(position, level, actor) {
		spawnOnGround(ez2str.EffectId('new_fuumakouchiku'), position);
	}
}

class CSkillAction_SS_FUUMASHOUAKU_HIT extends CSkillAction {
	/** the blast on the map where the shuriken (the target skill's object) is */
	OnSkillHit(source, target, targetSkill) {
		if (targetSkill) {
			spawnOnGround(ez2str.EffectId('fuumakouchiku_blasting'), targetSkill.render.position);
		}
	}
}

class CSkillAction_SS_KUNAIWAIKYOKU extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_THROW;
	}

	/** the actor given is the shadow (the caster): the kunai at it, turned toward the cell (passed by value) */
	OnGroundSkillEffect(position, level, shadow) {
		if (shadow) {
			const angle = f32(rt.ScreenAngle(shadow.render.position, vcopy(position)));
			const effect = spawnOnGround(ez2str.EffectId('kunaiwaikyoku'), vcopy(shadow.render.position));
			if (effect) {
				effect.SetAngle(angle);
			}
		}
	}
}

class CSkillAction_SS_KUNAIKAITEN extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_THROW;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			for (let wave = 0; wave < KUNAIKAITEN_WAVES; ++wave) {
				for (const name of KUNAIKAITEN_NAMES) {
					const effect = spawnOnGround(ez2str.EffectId(name), source.render.position);
					if (effect) {
						effect.SetDelay(wave * KUNAIKAITEN_INTERVAL);
					}
				}
			}
		}
	}
}

class CSkillAction_SS_KUNAIKUSSETSU extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_STRIKE;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('kunaikussetsu'));
			spawnOn(target, ez2str.EffectId('kunaikussetsu_end'));
			if (!minimizedEffects()) {
				spawnOn(target, ez2str.EffectId('kunaikussetsu_bottom'));
				spawnOn(target, ez2str.EffectId('kunaikussetsu_bottom_end'));
			}
		}
	}
}

class CSkillAction_SS_SEKIENHOU extends CSkillAction {
	GetSkillCastMotion() {
		return CAST_MOTION_SPELL;
	}

	GetSkillAttackMotion() {
		return ATTACK_MOTION_SPELL;
	}

	/** the fire ground at the target, then the effect from a copy of its position, turned 270° */
	OnSkillEffect(level, source, target) {
		if (target) {
			rt.g_effectMgr.Spawn(0, EF.EF_TETRA_VORTEX_FIRE_GROUND, target.render.position, 0, -1, 0, 0);
			const effect = spawnOnGround(ez2str.EffectId('new_sekienhou'), vcopy(target.render.position));
			if (effect) {
				effect.SetAngle(270.0);
			}
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_SS_AKUMUKESU,
	CSkillAction_SS_ANKOKURYUUAKUMU,
	CSkillAction_SS_ANTENPOU,
	CSkillAction_SS_FOUR_CHARM,
	CSkillAction_SS_FUUMAKOUCHIKU,
	CSkillAction_SS_FUUMASHOUAKU,
	CSkillAction_SS_FUUMASHOUAKU_HIT,
	CSkillAction_SS_HITOUAKUMU,
	CSkillAction_SS_KAGEAKUMU,
	CSkillAction_SS_KAGEGARI,
	CSkillAction_SS_KAGEGISSEN,
	CSkillAction_SS_KAGENOMAI,
	CSkillAction_SS_KINRYUUHOU,
	CSkillAction_SS_KUNAIKAITEN,
	CSkillAction_SS_KUNAIKUSSETSU,
	CSkillAction_SS_KUNAIWAIKYOKU,
	CSkillAction_SS_RAIDENPOU,
	CSkillAction_SS_REIKETSUHOU,
	CSkillAction_SS_SEKIENHOU,
	CSkillAction_SS_SHINKIROU,
	CSkillAction_SS_TOKEDASU
};

/** SkillActionRegistrar (SkillActionShinkiroShiranui.cpp's end): skill id -> class */
export const registry = {
	5476: 'CSkillAction_SS_TOKEDASU', // SS_TOKEDASU
	5478: 'CSkillAction_SS_AKUMUKESU', // SS_AKUMUKESU
	5479: 'CSkillAction_SS_SHINKIROU', // SS_SHINKIROU
	5480: 'CSkillAction_SS_KAGEGARI', // SS_KAGEGARI
	5481: 'CSkillAction_SS_KAGENOMAI', // SS_KAGENOMAI
	5482: 'CSkillAction_SS_KAGEGISSEN', // SS_KAGEGISSEN
	5483: 'CSkillAction_SS_FUUMASHOUAKU', // SS_FUUMASHOUAKU
	5484: 'CSkillAction_SS_FUUMAKOUCHIKU', // SS_FUUMAKOUCHIKU
	5485: 'CSkillAction_SS_KUNAIWAIKYOKU', // SS_KUNAIWAIKYOKU
	5486: 'CSkillAction_SS_KUNAIKAITEN', // SS_KUNAIKAITEN
	5487: 'CSkillAction_SS_KUNAIKUSSETSU', // SS_KUNAIKUSSETSU
	5488: 'CSkillAction_SS_SEKIENHOU', // SS_SEKIENHOU
	5489: 'CSkillAction_SS_REIKETSUHOU', // SS_REIKETSUHOU
	5490: 'CSkillAction_SS_RAIDENPOU', // SS_RAIDENPOU
	5491: 'CSkillAction_SS_KINRYUUHOU', // SS_KINRYUUHOU
	5492: 'CSkillAction_SS_ANTENPOU', // SS_ANTENPOU
	5493: 'CSkillAction_SS_KAGEAKUMU', // SS_KAGEAKUMU
	5494: 'CSkillAction_SS_HITOUAKUMU', // SS_HITOUAKUMU
	5495: 'CSkillAction_SS_ANKOKURYUUAKUMU', // SS_ANKOKURYUUAKUMU
	5499: 'CSkillAction_SS_FOUR_CHARM' // SS_FOUR_CHARM
};
