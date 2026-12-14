/**
 * Renderer/Effects/Skill/SkillActionTroubadour.js
 *
 * The Troubadour's and Trouvere's skill actions (the client's Contents/Skills/SkillActionTroubadour.cpp): what
 * each skill draws when it is used, hits and damages.
 * - the songs (Kvasir Sonata, Pron March, Jawaii Serenade, Ain Rhapsody, Gef Nocturn, Mystic Symphony, Roki
 *   Capriccio): the singer's pose and the song's effect on the singer;
 * - Rhythmical Wave: its wave and floor on the target, a hit on each damage; Metallic Fury: its effect on the target;
 * - Rhythm Shooting and Rose Blossom: a shot from the caster turned toward the target, a hit on the target
 *   (Rose Blossom's attack: its rose).
 *
 * The classes' OnSkillCast (the cast effects) is SkillActions.js's (CLASS_SKILL_CAST), as for every class.
 * Checked call by call against the reference port (tests/renderer/SkillActionsTroubadourDiff.test.js).
 */

import { CSkillAction } from './SkillActionCommon.js';
import { ez2str, playSongPose, spawnOn, spawnShot } from './SkillActionHelpers.js';

/** GetSkillAttackMotion's answers here: the actor's animation for the skill's attack */
const ATTACK_MOTION_SWING = 2;
const ATTACK_MOTION_SHOOT = 9;

/** a song's OnSkillEffect: the singer's pose, then the song on the singer */
function sing(source, songEffectId) {
	if (source) {
		playSongPose(source);
		spawnOn(source, songEffectId);
	}
}

class CSkillAction_TR_KVASIR_SONATA extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('kvasirsonata'));
	}
}

class CSkillAction_TR_PRON_MARCH extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('pronmarch'));
	}
}

class CSkillAction_TR_JAWAII_SERENADE extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('jawaii_serenade'));
	}
}

class CSkillAction_TR_AIN_RHAPSODY extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('ain_rhapsody'));
	}
}

class CSkillAction_TR_GEF_NOCTURN extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('gef_nocturn'));
	}
}

class CSkillAction_TR_MYSTIC_SYMPHONY extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('mysticsymphony'));
	}
}

class CSkillAction_TR_ROKI_CAPRICCIO extends CSkillAction {
	OnSkillEffect(level, source, target) {
		sing(source, ez2str.EffectId('roki_capriccio'));
	}
}

class CSkillAction_TR_RHYTHMICAL_WAVE extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('rhythmical_wave_bottom'));
			spawnOn(target, ez2str.EffectId('rhythmical_wave'));
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('rhythmical_wave_hit'));
		}
	}
}

class CSkillAction_TR_METALIC_FURY extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SWING;
	}

	OnSkillEffect(level, source, target) {
		if (target) {
			spawnOn(target, ez2str.EffectId('metalic_fury'));
		}
	}
}

class CSkillAction_TR_RHYTHMSHOOTING extends CSkillAction {
	GetSkillAttackMotion() {
		return ATTACK_MOTION_SHOOT;
	}

	OnSkillEffect(level, source, target) {
		if (source && target) {
			spawnShot(source, target, ez2str.EffectId('rhythmshooting_shot'));
		}
	}

	OnSkillHit(source, target, targetSkill) {
		if (target) {
			spawnOn(target, ez2str.EffectId('rhythmshooting_hit'));
		}
	}
}

class CSkillAction_TR_ROSEBLOSSOM extends CSkillAction {
	OnSkillEffect(level, source, target) {
		if (source && target) {
			spawnShot(source, target, ez2str.EffectId('roseblossom_shot'));
		}
	}

	/** the hit sets the caster's song pose again */
	OnSkillHit(source, target, targetSkill) {
		if (source) {
			playSongPose(source);
		}
	}

	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('roseblossom_hit'));
		}
	}
}

class CSkillAction_TR_ROSEBLOSSOM_ATK extends CSkillAction {
	OnSkillDamage(source, target, hitIndex) {
		if (target) {
			spawnOn(target, ez2str.EffectId('roseblossom_rose'));
		}
	}
}

/** the classes, by their client names */
export const classes = {
	CSkillAction_TR_AIN_RHAPSODY,
	CSkillAction_TR_GEF_NOCTURN,
	CSkillAction_TR_JAWAII_SERENADE,
	CSkillAction_TR_KVASIR_SONATA,
	CSkillAction_TR_METALIC_FURY,
	CSkillAction_TR_MYSTIC_SYMPHONY,
	CSkillAction_TR_PRON_MARCH,
	CSkillAction_TR_RHYTHMICAL_WAVE,
	CSkillAction_TR_RHYTHMSHOOTING,
	CSkillAction_TR_ROKI_CAPRICCIO,
	CSkillAction_TR_ROSEBLOSSOM,
	CSkillAction_TR_ROSEBLOSSOM_ATK
};

/** SkillActionRegistrar (SkillActionTroubadour.cpp's end): skill id -> class */
export const registry = {
	5351: 'CSkillAction_TR_MYSTIC_SYMPHONY',
	5352: 'CSkillAction_TR_KVASIR_SONATA',
	5353: 'CSkillAction_TR_ROSEBLOSSOM',
	5354: 'CSkillAction_TR_ROSEBLOSSOM_ATK',
	5355: 'CSkillAction_TR_RHYTHMSHOOTING',
	5356: 'CSkillAction_TR_METALIC_FURY',
	5358: 'CSkillAction_TR_GEF_NOCTURN',
	5359: 'CSkillAction_TR_ROKI_CAPRICCIO',
	5360: 'CSkillAction_TR_AIN_RHAPSODY',
	5362: 'CSkillAction_TR_JAWAII_SERENADE',
	5364: 'CSkillAction_TR_PRON_MARCH',
	6521: 'CSkillAction_TR_RHYTHMICAL_WAVE'
};
