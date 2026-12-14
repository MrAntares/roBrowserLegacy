/**
 * Renderer/Effects/Skill/SkillActionSoulAscetic.js
 *
 * The Soul Ascetic's skill actions (the client's Contents/Skills/SkillActionSoulAscetic.cpp): most draw the
 * talisman's effect on its target (a few with a floor first or after), the support ones say so (IsSupport);
 * - Soul of Heaven and Earth: its effect on the caster;
 * - Talisman of Soul Stealing: EF_ABSORBSPIRITS on the target and the level shown over it as a heal number in
 *   red; on the hit, its effect on the caster and Talisman of Magician's on the target;
 * - Talisman of Black Tortoise: its floor and effect on the ground cell, ground scope 9;
 * - Totem of Tutelary: only its scope (7).
 *
 * OnSkillCast is SkillActions.js's (CLASS_SKILL_CAST). Checked call by call against the reference port
 * (tests/renderer/SkillActionsSoulAsceticDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { ez2str, launchEffect, spawnOn } from './SkillActionHelpers.js';

/** GetSkillScopeType's answers here (the ground area the skill's cursor shows) */
const SCOPE_BLACK_TORTOISE = 9;
const SCOPE_TOTEM_OF_TUTELARY = 7;

/** CGameActor::SendMsg's AM_MAKE_NUMBER: a number over the actor, of the kind MET_NUMBER_HEAL, in a colour */
const AM_MAKE_NUMBER = 88;
const MET_NUMBER_HEAL = 114;
/** 0xAARRGGBB: opaque red */
const NUMBER_RED = 0xff0000ff;

class CSkillAction_SOA_TALISMAN_OF_FIVE_ELEMENTS extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_the_five_elements'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_SOUL_STEALING extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			launchEffect(target, EF.EF_ABSORBSPIRITS);
			target.SendMsg(null, AM_MAKE_NUMBER, level, NUMBER_RED, MET_NUMBER_HEAL, 0, 0, 0);
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (source) {
			spawnOn(source, ez2str.EffectId('talisman_of_soul_stealing'));
		}
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_magician'));
		}
	}
}

class CSkillAction_SOA_EXORCISM_OF_MALICIOUS_SOUL extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			// (the client's name has the typo)
			spawnOn(target, ez2str.EffectId('exorcism_of_malicuous_soul'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_BLUE_DRAGON extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_blue_dragon'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_WHITE_TIGER extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_white_tiger'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_RED_PHOENIX extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_red_phoenix_bottom'));
			spawnOn(target, ez2str.EffectId('talisman_of_red_phoenix'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_BLACK_TORTOISE extends CSkillAction {
	/** on the map at the cell: the floor, then the talisman */
	OnGroundSkillEffect(position, level, actor) {
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('talisman_of_black_tortoise_bottom'), position, 0, -1, 0, 0);
		rt.g_effectMgr.Spawn(0, ez2str.EffectId('talisman_of_black_tortoise'), position, 0, -1, 0, 0);
	}

	GetSkillScopeType() {
		return SCOPE_BLACK_TORTOISE;
	}
}

class CSkillAction_SOA_TALISMAN_OF_FOUR_BEARING_GOD extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_four_bearing_god'));
		}
	}
}

class CSkillAction_SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('circle_directions_elements'));
		}
	}
}

class CSkillAction_SOA_SOUL_OF_HEAVEN_AND_EARTH extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (source) {
			spawnOn(source, ez2str.EffectId('soul_of_heaven_and_earth'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_PROTECTION extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_protection'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_WARRIOR extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_warrior'));
		}
	}
}

class CSkillAction_SOA_TALISMAN_OF_MAGICIAN extends CSkillAction {
	IsSupport() {
		return true;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('talisman_of_magician'));
			spawnOn(target, ez2str.EffectId('talisman_of_magician_bottom'));
		}
	}
}

class CSkillAction_SOA_SOUL_GATHERING extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('soul_gathering'));
		}
	}
}

class CSkillAction_SOA_TOTEM_OF_TUTELARY extends CSkillAction {
	GetSkillScopeType() {
		return SCOPE_TOTEM_OF_TUTELARY;
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS,
	CSkillAction_SOA_EXORCISM_OF_MALICIOUS_SOUL,
	CSkillAction_SOA_SOUL_GATHERING,
	CSkillAction_SOA_SOUL_OF_HEAVEN_AND_EARTH,
	CSkillAction_SOA_TALISMAN_OF_BLACK_TORTOISE,
	CSkillAction_SOA_TALISMAN_OF_BLUE_DRAGON,
	CSkillAction_SOA_TALISMAN_OF_FIVE_ELEMENTS,
	CSkillAction_SOA_TALISMAN_OF_FOUR_BEARING_GOD,
	CSkillAction_SOA_TALISMAN_OF_MAGICIAN,
	CSkillAction_SOA_TALISMAN_OF_PROTECTION,
	CSkillAction_SOA_TALISMAN_OF_RED_PHOENIX,
	CSkillAction_SOA_TALISMAN_OF_SOUL_STEALING,
	CSkillAction_SOA_TALISMAN_OF_WARRIOR,
	CSkillAction_SOA_TALISMAN_OF_WHITE_TIGER,
	CSkillAction_SOA_TOTEM_OF_TUTELARY
};

/** SkillActionRegistrar (SkillActionSoulAscetic.cpp's end): skill id -> class */
export const registry = {
	5418: 'CSkillAction_SOA_TALISMAN_OF_PROTECTION', // SOA_TALISMAN_OF_PROTECTION
	5419: 'CSkillAction_SOA_TALISMAN_OF_WARRIOR', // SOA_TALISMAN_OF_WARRIOR
	5420: 'CSkillAction_SOA_TALISMAN_OF_MAGICIAN', // SOA_TALISMAN_OF_MAGICIAN
	5421: 'CSkillAction_SOA_SOUL_GATHERING', // SOA_SOUL_GATHERING
	5422: 'CSkillAction_SOA_TOTEM_OF_TUTELARY', // SOA_TOTEM_OF_TUTELARY
	5423: 'CSkillAction_SOA_TALISMAN_OF_FIVE_ELEMENTS', // SOA_TALISMAN_OF_FIVE_ELEMENTS
	5424: 'CSkillAction_SOA_TALISMAN_OF_SOUL_STEALING', // SOA_TALISMAN_OF_SOUL_STEALING
	5425: 'CSkillAction_SOA_EXORCISM_OF_MALICIOUS_SOUL', // SOA_EXORCISM_OF_MALICIOUS_SOUL
	5426: 'CSkillAction_SOA_TALISMAN_OF_BLUE_DRAGON', // SOA_TALISMAN_OF_BLUE_DRAGON
	5427: 'CSkillAction_SOA_TALISMAN_OF_WHITE_TIGER', // SOA_TALISMAN_OF_WHITE_TIGER
	5428: 'CSkillAction_SOA_TALISMAN_OF_RED_PHOENIX', // SOA_TALISMAN_OF_RED_PHOENIX
	5429: 'CSkillAction_SOA_TALISMAN_OF_BLACK_TORTOISE', // SOA_TALISMAN_OF_BLACK_TORTOISE
	5430: 'CSkillAction_SOA_TALISMAN_OF_FOUR_BEARING_GOD', // SOA_TALISMAN_OF_FOUR_BEARING_GOD
	5431: 'CSkillAction_SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS', // SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS
	5432: 'CSkillAction_SOA_SOUL_OF_HEAVEN_AND_EARTH' // SOA_SOUL_OF_HEAVEN_AND_EARTH
};
