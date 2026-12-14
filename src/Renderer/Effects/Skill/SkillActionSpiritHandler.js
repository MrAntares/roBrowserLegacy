/**
 * Renderer/Effects/Skill/SkillActionSpiritHandler.js
 *
 * The Spirit Handler's skill actions (the client's Contents/Skills/SkillActionSpiritHandler.cpp); Chul Ho's
 * attacks use attack motion 54:
 * - Chul Ho Sonic Claw: the claw on the caster, and toward the target the wave of the screen direction it faces
 *   (twelve 30° sectors, each with its wave's .str);
 * - Howling of Chul Ho, the Ki Sul skills and Temporary Communion: their effect (and floor) on the caster;
 * - Hogogong Strike: its effect on the target on the hit;
 * - Colors of Hyun Rok: the effect of the element chosen (the level: water, wind, earth, fire, darkness, holy,
 *   reset);
 * - Hyun Rok's Breeze: keeps the attack motion, ground scope 9; Hyun Rok Cannon: the cannon on the map at the
 *   caster, turned toward the target;
 * - Blessing of Mystical Creatures (support): its effect on the target;
 * - Chul Ho Battering: the battering and its floor on the target when the caster's attack lands, each damage's hit
 *   mirrored every other hit;
 * - Hyun Rok Spirit Power: its effect and floor on the target, a hit on each damage.
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSpiritHandlerDiff.test.js; the port lost Sonic Claw's table of waves).
 */

import { CSkillAction } from './SkillActionCommon.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt } from '../RagEffect/CppRuntime.js';
import { attackHitDelay, ez2str, screenAngle, skillElementName, spawnOn } from './SkillActionHelpers.js';

/** the actor's animation for Chul Ho's attacks */
const ATTACK_MOTION_CHUL_HO = 54;

/** GetSkillScopeType's answer for Hyun Rok's Breeze */
const SCOPE_HYUN_ROKS_BREEZE = 9;

/**
 * Sonic Claw's wave by the screen sector toward the target: sector (angle + 105°) / 30° (0 to 11), its wave's
 * number in chul_ho_sonic_claw_wave_<n>
 */
const SONIC_CLAW_WAVES = [12, 1, 1, 3, 5, 5, 6, 7, 7, 9, 11, 11];

class CSkillAction_SH_CHUL_HO_SONIC_CLAW extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_CHUL_HO;
	}

	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		spawnOn(source, ez2str.EffectId('chul_ho_sonic_claw'));
		if (!target) {
			return;
		}
		const angle = screenAngle(source, target);
		const sector = toInt((toInt(Math.fround(angle + 105.0)) % 360) / 30);
		if (sector >= 0 && sector < SONIC_CLAW_WAVES.length) {
			spawnOn(source, ez2str.EffectId(`chul_ho_sonic_claw_wave_${SONIC_CLAW_WAVES[sector]}`));
		}
	}
}

class CSkillAction_SH_HOWLING_OF_CHUL_HO extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_CHUL_HO;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('howling_of_chul_ho'));
		}
	}
}

class CSkillAction_SH_HOGOGONG_STRIKE extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_CHUL_HO;
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hogogong_strike'));
		}
	}
}

class CSkillAction_SH_KI_SUL_WATER_SPRAYING extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ki_sul_water_spraying'));
		}
	}
}

class CSkillAction_SH_MARINE_FESTIVAL_OF_KI_SUL extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('marine_festival_of_ki_sul_bottom'));
		}
	}
}

class CSkillAction_SH_SANDY_FESTIVAL_OF_KI_SUL extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('sandy_festival_of_ki_sul_bottom'));
		}
	}
}

class CSkillAction_SH_KI_SUL_RAMPAGE extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('ki_sul_rampage_bottom'));
			spawnOn(source, ez2str.EffectId('ki_sul_rampage'));
		}
	}
}

class CSkillAction_SH_COLORS_OF_HYUN_ROK extends CSkillAction {
	/** the level is the element chosen; another draws nothing */
	OnSkillEffect(level, source, target) {
		if (!source) {
			return;
		}
		const element = skillElementName(level);
		if (element) {
			spawnOn(source, ez2str.EffectId(`colors_of_hyun_rok_${element}`));
		}
	}
}

class CSkillAction_SH_HYUN_ROKS_BREEZE extends CSkillAction {
	KeepSkillAttackMotion(skillMessageType) {
		return true;
	}

	GetSkillScopeType() {
		return SCOPE_HYUN_ROKS_BREEZE;
	}
}

class CSkillAction_SH_HYUN_ROK_CANNON extends CSkillAction {
	/** the cannon stays where the caster stood (owned by no actor), the angle taken before it is spawned */
	OnSkillEffect(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = screenAngle(source, target);
		const effect = rt.g_effectMgr.Spawn(0, ez2str.EffectId('hyun_rok_cannon'), source.render.position, 0, -1, 0, 0);
		if (effect) {
			effect.SetAngle(angle);
		}
	}
}

class CSkillAction_SH_TEMPORARY_COMMUNION extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('temporary_communion'));
		}
	}
}

class CSkillAction_SH_BLESSING_OF_MYSTICAL_CREATURES extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('blessing_of_mystical_creatures'));
		}
	}
}

class CSkillAction_SH_CHUL_HO_BATTERING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_CHUL_HO;
	}

	OnSkillEffect(level, source, target) {
		if (!target || !source) {
			return;
		}
		const delay = attackHitDelay(source);
		const battering = spawnOn(target, ez2str.EffectId('chul_ho_battering'));
		if (battering) {
			battering.SetDelay(delay);
		}
		const floor = spawnOn(target, ez2str.EffectId('chul_ho_battering_bottom'));
		if (floor) {
			floor.SetDelay(delay);
		}
	}

	/** every odd hit mirrored */
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			const effect = spawnOn(target, ez2str.EffectId('chul_ho_battering_hit'));
			if (effect) {
				effect.SetFlipX(hitIndex & 1);
			}
		}
	}
}

class CSkillAction_SH_HYUN_ROK_SPIRIT_POWER extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hyun_rok_spirit_power'));
			spawnOn(target, ez2str.EffectId('hyun_rok_spirit_power_bottom'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('hyun_rok_spirit_power_hit'));
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_SH_BLESSING_OF_MYSTICAL_CREATURES,
	CSkillAction_SH_CHUL_HO_BATTERING,
	CSkillAction_SH_CHUL_HO_SONIC_CLAW,
	CSkillAction_SH_COLORS_OF_HYUN_ROK,
	CSkillAction_SH_HOGOGONG_STRIKE,
	CSkillAction_SH_HOWLING_OF_CHUL_HO,
	CSkillAction_SH_HYUN_ROKS_BREEZE,
	CSkillAction_SH_HYUN_ROK_CANNON,
	CSkillAction_SH_HYUN_ROK_SPIRIT_POWER,
	CSkillAction_SH_KI_SUL_RAMPAGE,
	CSkillAction_SH_KI_SUL_WATER_SPRAYING,
	CSkillAction_SH_MARINE_FESTIVAL_OF_KI_SUL,
	CSkillAction_SH_SANDY_FESTIVAL_OF_KI_SUL,
	CSkillAction_SH_TEMPORARY_COMMUNION
};

/** SkillActionRegistrar (SkillActionSpiritHandler.cpp's end): skill id -> class */
export const registry = {
	5435: 'CSkillAction_SH_CHUL_HO_SONIC_CLAW', // SH_CHUL_HO_SONIC_CLAW
	5436: 'CSkillAction_SH_HOWLING_OF_CHUL_HO', // SH_HOWLING_OF_CHUL_HO
	5437: 'CSkillAction_SH_HOGOGONG_STRIKE', // SH_HOGOGONG_STRIKE
	5439: 'CSkillAction_SH_KI_SUL_WATER_SPRAYING', // SH_KI_SUL_WATER_SPRAYING
	5440: 'CSkillAction_SH_MARINE_FESTIVAL_OF_KI_SUL', // SH_MARINE_FESTIVAL_OF_KI_SUL
	5441: 'CSkillAction_SH_SANDY_FESTIVAL_OF_KI_SUL', // SH_SANDY_FESTIVAL_OF_KI_SUL
	5442: 'CSkillAction_SH_KI_SUL_RAMPAGE', // SH_KI_SUL_RAMPAGE
	5444: 'CSkillAction_SH_COLORS_OF_HYUN_ROK', // SH_COLORS_OF_HYUN_ROK
	5445: 'CSkillAction_SH_HYUN_ROKS_BREEZE', // SH_HYUN_ROKS_BREEZE
	5446: 'CSkillAction_SH_HYUN_ROK_CANNON', // SH_HYUN_ROK_CANNON
	5447: 'CSkillAction_SH_TEMPORARY_COMMUNION', // SH_TEMPORARY_COMMUNION
	5448: 'CSkillAction_SH_BLESSING_OF_MYSTICAL_CREATURES', // SH_BLESSING_OF_MYSTICAL_CREATURES
	5506: 'CSkillAction_SH_CHUL_HO_BATTERING', // SH_CHUL_HO_BATTERING
	5507: 'CSkillAction_SH_HYUN_ROK_SPIRIT_POWER' // SH_HYUN_ROK_SPIRIT_POWER
};
