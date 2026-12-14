/**
 * Renderer/Effects/RagEffect/SkillActions.js
 *
 * The client's CSkillActionMgr handlers that pick or turn a skill's effect by where the target is on
 * screen from the caster (ScreenAngle): Sonic Claw's wave, Radiant Spear's side, Dragonic Pierce's
 * horizontal or vertical stroke, the shots turned toward the target. Ported by hand from
 * Contents/Skills/SkillAction*.cpp and SkillInfo.cpp (Ragexe 2026-02-19, rodecomp); every function
 * names its source.
 *
 * The client calls them from four places, which roBrowser's packet handlers call here:
 *   OnSkillEffect      CGameMode::ReceiveSkillUse (ZC_USE_SKILL / ZC_USE_SKILL2), its default case
 *   OnSkillHit         CGameMode::ReceiveNotifySkill (ZC_NOTIFY_SKILL), as the packet arrives
 *   OnSkillDamage      CGameActor's AM_ATTACKED handler, for each hit of a skill's damage
 *   OnGroundSkillEffect ZC_NOTIFY_GROUNDSKILL's default case, the caster as its actor
 *
 * The effects are ez2streffect.bson's named .str (CEZ2STREffectEx). Without that file (older client
 * data) no name resolves and the skill keeps the SkillEffect rows roBrowser drew before
 * (replacesField).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from './CppRuntime.js';
import { vec3, vcopy, toInt } from './CppRuntime.js';
import { EF } from './RagEffectData.js';
import { ScreenAngle } from '../Client/Ez2NamedEffect.js';
import { actorFor, toClientUnits } from './RagEffectRenderer.js';
import { effectLists } from './ClientEffect.js';
import SK from 'DB/Skills/SkillConst.js';
import Camera from 'Renderer/Camera.js';
import { SkillActionMethods, SKILL_ACTION_BASES, SKILL_ACTION_REGISTRY } from '../Skill/SkillActionClasses.js';
import { SkillUseEffectMethods, SKILL_USE_EFFECT_IDS } from '../Skill/SkillUseEffect.js';
import { NotifySkillEffectMethods, NOTIFY_SKILL_EFFECT_IDS } from '../Skill/NotifySkillEffect.js';

/** the 4th jobs' skills (their names' prefixes): their effects are the client's own code throughout */
const PREFIX_4TH = /^(ABC|AG|BO|CD|DK|EM|IG|IQ|MT|SHC|TR|WH|SKE|SOA|NW|SS|HN|SH|DR|AT|KR|ABR)_/;
const FOURTH_JOB_SKILLS = new Set(
	Object.entries(SK)
		.filter(([name, id]) => typeof id === 'number' && PREFIX_4TH.test(name))
		.map(([, id]) => id)
);

/**
 * @param {number} skillId
 * @return {boolean} a 4th job's skill
 */
export function isFourthJobSkill(skillId) {
	return FOURTH_JOB_SKILLS.has(skillId);
}

/** ServiceOptions' TT_MIN_EFFECT_ON_OFF ("minimise effects") */
const TT_MIN_EFFECT_ON_OFF = 229;
/** ActorEnums.h AM_SETPOS */
const AM_SETPOS = 14;

/** CGameActor::shapeShift (SHAPESHIFT_*): set by EFST_WEREWOLF / EFST_WERERAPTOR (CEfstAction_AnimalForm) */
export const SHAPESHIFT_NONE = 0;
export const SHAPESHIFT_WEREWOLF = 1;
export const SHAPESHIFT_WERERAPTOR = 2;
export const EFST_WEREWOLF = 1675;
export const EFST_WERERAPTOR = 1680;

/** SkillActionAlitea.cpp g_featherOffsets */
const FEATHER_OFFSETS = [0, 0.1, -0.1];

/** SH_CHUL_HO_SONIC_CLAW's wave by 30 degree sector of (angle + 105) */
const SONIC_CLAW_WAVES = [12, 1, 1, 3, 5, 5, 6, 7, 7, 9, 11, 11];

// ---------------------------------------------------------------- direction helpers

/**
 * CSkillAction_Direction::GetDirection (SkillActionAlitea.cpp) and SkillInfo.cpp's ScreenDirection:
 * 0 down (60, 120], 1 left (120, 240], 2 up (240, 300], 3 right (300, 360] or [0, 60]; -1 otherwise
 *
 * @param {number} angle screen degrees, 0 to the right, growing downward
 * @return {number}
 */
export function getDirection(angle) {
	if (angle > 60 && angle <= 120) {
		return 0;
	}
	if (angle > 120 && angle <= 240) {
		return 1;
	}
	if (angle > 240 && angle <= 300) {
		return 2;
	}
	if ((angle > 300 && angle <= 360) || (angle >= 0 && angle <= 60)) {
		return 3;
	}
	return -1;
}

/** CSkillAction_Direction::IsValidDirection */
export function isValidDirection(direction) {
	return direction >>> 0 <= 3;
}

/** (int(angle + offset) + 360) % 360, as the handlers turn a flipped stroke */
export function rotated(angle, offset) {
	return (toInt(angle + offset) + 360) % 360;
}

/** CSkillAction_SH_CHUL_HO_SONIC_CLAW::OnSkillEffect: the wave's number, or -1 */
export function sonicClawWave(angle) {
	const index = toInt((toInt(angle + 105) % 360) / 30);
	return index >= 0 && index < SONIC_CLAW_WAVES.length ? SONIC_CLAW_WAVES[index] : -1;
}

/**
 * The stroke of Dragonic Pierce (DR_LOW_FLIGHT the same, with flip as its flag): the effect name's
 * suffix, the flip and the angle it is turned to
 *
 * @param {number} angle
 * @return {object|null} { horizontal, flip, rotation }
 */
export function pierceStroke(angle) {
	const direction = getDirection(angle);
	if (direction === -1) {
		return null;
	}
	const flip = !(direction === 1 || direction === 2);
	const horizontal = (direction & 1) !== 0;
	const offset = horizontal ? (flip ? 0 : -180) : flip ? -90 : -270;
	return { horizontal, flip, rotation: rotated(angle, offset) };
}

// ---------------------------------------------------------------- spawning

/** ClientSin (AffineMatrix.h): sin of a float angle, in float */
function clientSin(radians) {
	return Math.fround(Math.sin(Math.fround(radians)));
}

/**
 * DustExplosionSpawner::operator() (SkillInfo.cpp, by hand: cpp2js does not convert operator()): "dust_explosion"
 * 10 to 19 units from the position, at a random angle in the quadrant (x and z drawn apart)
 */
rt.registerFunctor('DustExplosionSpawner', (quadrant, position) => {
	let distance = rt.rand() % 20;
	if (distance < 10) {
		distance = 10;
	}
	const start = quadrant * 90;
	const end = start + 90;
	let angle = randomInRange(start, end);
	const offsetX = Math.fround(clientSin(Math.fround(Math.fround(angle / 180) * 3.141592)) * distance);
	distance = rt.rand() % 20;
	if (distance < 10) {
		distance = 10;
	}
	angle = randomInRange(start, end);
	const offsetZ = Math.fround(Math.fround(Math.cos(Math.fround(Math.fround(angle / 180) * 3.141592))) * distance);
	const at = vec3(Math.fround(offsetX + position.x), position.y, Math.fround(offsetZ + position.z));
	return rt.g_effectMgr.Spawn(0, effectId('dust_explosion'), at, 0, -1, 0, 0);
});

/** RandomInRange (SkillInfo.cpp): rand() % high, at least low; 0 when high is 0 */
function randomInRange(low, high) {
	if (high === 0) {
		return 0;
	}
	const value = rt.rand() % high;
	return value >= low ? value : low;
}

/** CEZ2STREffectMgr::EffectId */
function effectId(name) {
	return rt.g_ez2strEffectMgr.EffectId(name);
}

/** g_effectMgr->Spawn(actor, EffectId(name), {0, 0, 0}): the named effect on the actor */
function spawnOn(actor, name) {
	const id = effectId(name);
	if (id < 0 || !actor) {
		return null;
	}
	return rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0, 0, 0), 0, -1, 0, 0);
}

/** g_effectMgr->Spawn(0, EffectId(name), position): the named effect at a point of the map */
function spawnAt(position, name) {
	const id = effectId(name);
	if (id < 0) {
		return null;
	}
	return rt.g_effectMgr.Spawn(0, id, vcopy(position), 0, -1, 0, 0);
}

/**
 * EZ2STREffectEx.cpp's ScreenAngle(from, to, view): the screen direction (degrees, 0 to the right,
 * growing downward) from one point to another, 0 when they meet
 */
function screenAngle(from, to) {
	return ScreenAngle(from, to, rt.g_modeMgr.GetGameMode().camera.frame.view.values);
}

/** ScreenAngle(&from->render.position, &to->render.position, view) */
function angleOf(from, to) {
	return screenAngle(from.render.position, to.render.position);
}

/**
 * source->attackMotion * source->render.speed * 16: the attack's hit frame in ms. roBrowser keeps
 * the attack's whole motion (attackMT); its hit lands two thirds in.
 */
function hitDelay(entity) {
	const motion = typeof entity.attack_speed === 'number' && entity.attack_speed > 0 ? entity.attack_speed : 300;
	return toInt((motion * 2) / 3);
}

/** CGameActor::GetShapeShift */
function shapeShift(entity) {
	return entity.shapeShift | 0;
}

/** CSkillAction_Damage*Form::CanUse: the actor in that form (HasShapeShift && IsInForm) */
function inForm(entity, form) {
	return !!entity && shapeShift(entity) !== SHAPESHIFT_NONE && shapeShift(entity) === form;
}

/** CSkillAction_DamageWere*Form::SpawnDirectionalEffect: attack_00 / attack_01 on the target */
function spawnDirectionalEffect(source, target, name) {
	const angle = angleOf(source, target);
	const direction = getDirection(angle);
	if (!isValidDirection(direction)) {
		return;
	}
	const flipped = direction === 1 || direction === 2;
	const effect = spawnOn(target, name);
	if (effect) {
		effect.SetFlipX(flipped);
		effect.SetAngle(rotated(angle, flipped ? -180 : 0));
	}
}

/**
 * CSkillAction_DamageWereRaptorForm::SpawnAttack02Effect: a fan of feathers from the caster toward
 * the target, three rows of 1, 3 and 5, each feather left out at random
 */
function spawnAttack02Effect(source, target) {
	const from = source.render.position;
	const to = target.render.position;
	const angle = screenAngle(from, to);
	const direction = getDirection(angle);
	if (!isValidDirection(direction)) {
		return;
	}
	const id = effectId('attack_02');
	if (id < 0) {
		return;
	}
	const f = Math.fround;
	const flipped = direction === 1 || direction === 2;
	const dx = f(to.x - from.x);
	const dy = f(to.y - from.y);
	const dz = f(to.z - from.z);
	const inverse = f(1 / f(Math.sqrt(f(f(f(dy * dy) + f(dx * dx)) + f(dz * dz)))));
	const forwardX = f(f(inverse * dx) * 35);
	const forwardY = f(f(inverse * dy) * 35);
	const forwardZ = f(f(inverse * dz) * 35);
	// forward x (0, 1, 0)
	const sideX = f(f(forwardY * 0) - forwardZ);
	const sideY = f(f(forwardZ * 0) - f(forwardX * 0));
	const sideZ = f(forwardX - f(forwardY * 0));
	const inverseSide = f(1 / f(Math.sqrt(f(f(f(sideY * sideY) + f(sideX * sideX)) + f(sideZ * sideZ)))));
	const rightX = f(f(inverseSide * sideX) * 7.5);
	const rightY = f(f(inverseSide * sideY) * 7.5);
	const rightZ = f(f(inverseSide * sideZ) * 7.5);

	let count = 1;
	let row = 0;
	for (let alpha = 150; alpha < 525; alpha += 125) {
		const advance = f((row + 1) / 3);
		const baseX = f(f(f(forwardX * advance) + from.x) - f(rightX * row));
		const baseY = f(f(f(forwardY * advance) + from.y) - f(rightY * row));
		const baseZ = f(f(f(forwardZ * advance) + from.z) - f(rightZ * row));
		for (let column = 0; column < count; ++column) {
			if (Math.max(rt.rand() % 2, 0) !== 0) {
				continue;
			}
			const offset = FEATHER_OFFSETS[Math.max(rt.rand() % 3, 0)];
			const position = vec3(
				f(f(f(rightX * column) + baseX) + f(offset * forwardX)),
				f(f(f(rightY * column) + baseY) + f(offset * forwardY)),
				f(f(f(rightZ * column) + baseZ) + f(offset * forwardZ))
			);
			const fade = Math.max(rt.rand() % 101, 0) + alpha;
			const scale = Math.max(rt.rand() % 11, 7);
			const effect = rt.g_effectMgr.Spawn(0, id, position, 0, -1, 0, 0);
			if (effect) {
				effect.SetFlipX(flipped);
				effect.SetDelay(fade);
				effect.SetScale(f(scale * 0.1));
			}
		}
		count += 2;
		++row;
	}
}

// ---------------------------------------------------------------- the handlers

/**
 * The skills' OnSkillEffect (ZC_USE_SKILL), by skill id: (level, source, target, sourceEntity)
 */
const ON_SKILL_EFFECT = {
	// CGameMode::ReceiveSkillUse's DK_DRAGONIC_AURA case: the aura and its bottom on the caster, the hit and its
	// bottom on the target 100 ms later (their sounds are the effects' own, CEZ2STRScreenEffect::Open)
	[SK.DK_DRAGONIC_AURA](level, source, target) {
		if (!source || !target) {
			return;
		}
		const caster = source.render.accountId;
		rt.g_effectMgr.Spawn(caster, EF.EF_DRAGONIC_AURA, vec3(0, 0, 0), 0, -1, 0, 0);
		rt.g_effectMgr.Spawn(caster, EF.EF_DRAGONIC_AURA_BOTTOM, vec3(0, 0, 0), 0, -1, 0, 0);
		for (const id of [EF.EF_DRAGONIC_AURA_HIT, EF.EF_DRAGONIC_AURA_HIT_BOTTOM]) {
			const effect = rt.g_effectMgr.Spawn(target.render.accountId, id, vec3(0, 0, 0), 0, -1, 0, 0);
			if (effect) {
				effect.SetDelay(100);
			}
		}
	},
	// CGameMode::ReceiveSkillUse's GN_CARTCANNON case (ZC_USE_SKILL, before the hits): the cannon on the target,
	// starting from the caster's position, held 200 ms, and "effect\mon_침투경.wav" (CP949)
	[SK.GN_CARTCANNON](level, source, target) {
		if (!source || !target) {
			return;
		}
		const aid = target.render.accountId;
		const effect = rt.g_effectMgr.Spawn(aid, EF.EF_NEW_CART_CANNON, vcopy(source.render.position), aid, -1, 0, 0);
		if (effect) {
			effect.SetDelay(200);
		}
		rt.g_soundMgr.PlayWave('effect\\mon_\u00c4\u00a7\u00c5\u00f5\u00b0\u00e6.wav', 0, 0, 0, 250, 40, 1.0, 0);
	},
	// CSkillAction_HN_HELLS_DRIVE (SkillInfo.cpp, by hand: cpp2js does not read its lambda): count x count cells
	// around the caster, in two shuffled orders (std::mt19937: not rand()), a bottom and one of three bursts
	// each, 32 ms apart
	[SK.HN_HELLS_DRIVE](level, source) {
		if (!source) {
			return;
		}
		const count = toInt((level - 1) / 3) * 2 + 3;
		const columns = rt.ShuffledSequence(count);
		const rows = rt.ShuffledSequence(count);
		const half = toInt(count / 2);
		for (let index = 0; index < count; ++index) {
			const offsetZ = rows.length ? (rows.shift() - half) * 5 : 0;
			const offsetX = columns.length ? (columns.shift() - half) * 5 : 0;
			const place = effect => {
				if (effect) {
					effect.position[0] = Math.fround(offsetX + source.render.position.x);
					effect.position[1] = source.render.position.y;
					effect.position[2] = Math.fround(offsetZ + source.render.position.z);
					effect.SetDelay(index * 32);
				}
			};
			place(rt.g_effectMgr.Spawn(0, effectId('hells_drive_bottom'), vcopy(source.render.position), 0, -1, 0, 0));
			const burst = 'hells_drive_' + String(randomInRange(0, 3)).padStart(2, '0');
			place(rt.g_effectMgr.Spawn(0, effectId(burst), vcopy(source.render.position), 0, -1, 0, 0));
		}
	},
	// CSkillAction_AT_FRENZY_FANG (SkillActionAlitea.cpp): were-wolf form, flipped unless the target is left
	6582(level, source, target, entity) {
		if (!inForm(entity, SHAPESHIFT_WEREWOLF) || !target) {
			return;
		}
		const effect = spawnOn(source, 'frenzy_fang');
		if (effect) {
			const angle = angleOf(source, target);
			effect.SetFlipX(!(angle >= 90 && angle <= 270));
		}
	},
	// CSkillAction_AT_PINION_SHOT: were-raptor form
	6586(level, source, target, entity) {
		if (!target || !inForm(entity, SHAPESHIFT_WERERAPTOR)) {
			return;
		}
		const effect = spawnOn(source, 'pinion_shot');
		if (effect) {
			effect.SetAngle(angleOf(source, target));
		}
	},
	// CSkillAction_AT_QUILL_SPEAR / _S: were-raptor form, and the quill line to the target
	6588: (level, source, target, entity) => quillSpear(source, target, entity, 'quill_spear_3x7'),
	6589: (level, source, target, entity) => quillSpear(source, target, entity, 'quill_spear_5x7'),
	// CSkillAction_AT_ROARING_PIERCER / _S: turned from the target to the caster
	6597: (level, source, target) => roaringPiercer(source, target, 'roaring_piercer_g'),
	6598: (level, source, target) => roaringPiercer(source, target, 'roaring_piercer_y'),
	// CSkillAction_DR_LOW_FLIGHT (SkillActionDruid.cpp): were-raptor form, Dragonic Pierce's strokes
	6535(level, source, target, entity) {
		if (!target || !inForm(entity, SHAPESHIFT_WERERAPTOR)) {
			return;
		}
		const angle = angleOf(source, target);
		if (!isValidDirection(getDirection(angle))) {
			return;
		}
		strokes(source, target, angle, 'low_flight', entity);
	},
	// CSkillAction_DR_CUTTING_WIND: turned from the target to the caster
	6542(level, source, target) {
		if (!target || !source) {
			return;
		}
		const effect = spawnOn(source, 'cutting_wind');
		if (effect) {
			effect.SetAngle(angleOf(target, source));
		}
	},
	// CSkillAction_DR_SHOOTING_FEATHER: were-raptor form
	6533(level, source, target, entity) {
		if (!target || !inForm(entity, SHAPESHIFT_WERERAPTOR)) {
			return;
		}
		const effect = spawnOn(source, 'shooting_feather');
		if (effect) {
			effect.SetAngle(angleOf(source, target));
		}
	},
	// CSkillAction_KR_NASTY_SLASH (SkillActionKarnos.cpp): were-wolf form
	6549(level, source, target, entity) {
		if (!inForm(entity, SHAPESHIFT_WEREWOLF) || !target) {
			return;
		}
		const angle = angleOf(source, target);
		const effect = spawnOn(target, 'nasty_slash');
		if (effect) {
			effect.SetAngle(angle);
			effect.SetPitch(25);
		}
	},
	// CSkillAction_KR_SHARPEN_GUST: were-raptor form
	6555(level, source, target, entity) {
		if (!inForm(entity, SHAPESHIFT_WERERAPTOR) || !target) {
			return;
		}
		const angle = angleOf(source, target);
		for (const name of ['sharpen_gust', 'sharpen_gust_bottom']) {
			const effect = spawnOn(source, name);
			if (effect) {
				effect.SetAngle(angle);
				effect.SetPitch(30);
			}
		}
	},
	// CSkillAction_MT_ENERGY_CANNONADE (SkillActionMeister.cpp): at the caster, turned away from the target
	6508(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = angleOf(source, target);
		const effect = spawnAt(source.render.position, 'energy_cannonade');
		if (effect) {
			effect.SetAngle(angle + 180);
		}
	},
	// CSkillAction_MT_POWERFUL_SWING: the swing's ground under the caster, the swing on the target
	// flipped as the caster's sprite faces (previousAnimation % 8 >= 4)
	6507(level, source, target, entity) {
		if (!source || !target) {
			return;
		}
		if (!rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
			const effect = spawnOn(source, 'powerful_swing_bottom');
			if (effect) {
				effect.SetAngle(angleOf(source, target) + 180);
			}
		}
		const effect = spawnOn(target, 'powerful_swing');
		if (effect) {
			effect.SetFlipX(spriteDirection(entity) >= 4);
		}
	},
	// CSkillAction_SS_KINRYUUHOU (SkillActionShinkiro.cpp): at the caster, toward the target
	5491(level, source, target) {
		if (source && target) {
			const angle = angleOf(source, target);
			const effect = spawnAt(source.render.position, 'kinryuuhou');
			if (effect) {
				effect.SetAngle(angle);
			}
		}
	},
	// CSkillAction_SH_CHUL_HO_SONIC_CLAW (SkillActionSpiritHandler.cpp): the claw, and the wave of the
	// target's 30 degree sector
	5435(level, source, target) {
		if (!source) {
			return;
		}
		spawnOn(source, 'chul_ho_sonic_claw');
		if (!target) {
			return;
		}
		const wave = sonicClawWave(angleOf(source, target));
		if (wave !== -1) {
			spawnOn(source, `chul_ho_sonic_claw_wave_${wave}`);
		}
	},
	// CSkillAction_SH_HYUN_ROK_CANNON: at the caster, toward the target
	5446(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = angleOf(source, target);
		const effect = spawnAt(source.render.position, 'hyun_rok_cannon');
		if (effect) {
			effect.SetAngle(angle);
		}
	},
	// CSkillAction_TR_RHYTHMSHOOTING (SkillActionTroubadour.cpp): the shot on the caster, turned away
	5355(level, source, target) {
		if (!source || !target) {
			return;
		}
		const effect = spawnOn(source, 'rhythmshooting_shot');
		if (effect) {
			effect.SetAngle(angleOf(source, target) + 180);
		}
	},
	// CSkillAction_TR_ROSEBLOSSOM
	5353(level, source, target) {
		if (source && target) {
			const effect = spawnOn(source, 'roseblossom_shot');
			if (effect) {
				effect.SetAngle(angleOf(source, target) + 180);
			}
		}
	},
	// CSkillAction_SHC_SHADOW_STAB (SkillActionShadowCross.cpp): on the caster, toward the target
	5291(level, source, target) {
		if (!source || !target) {
			return;
		}
		const angle = angleOf(source, target);
		const effect = spawnOn(source, 'shadow_stab');
		if (effect) {
			effect.SetAngle(angle);
		}
	},
	// CSkillAction_DK_DRAGONIC_PIERCE (SkillInfo.cpp): the stroke and its ground on the target
	6502(level, source, target, entity) {
		if (!source || !target) {
			return;
		}
		strokes(source, target, angleOf(source, target), 'dragonic_pierce', entity);
	},
	// CSkillAction_HN_SPIRAL_PIERCE_MAX (SkillActionHyperNovice.cpp): the auras on the caster, the spear
	// at the caster toward the target
	5454(level, source, target) {
		if (!source || !target) {
			return;
		}
		if (!rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
			spawnOn(source, 'spiral_pierce_max_aura_bottom');
		}
		spawnOn(source, 'spiral_pierce_max_aura');
		const angle = angleOf(source, target);
		const effect = spawnAt(source.render.position, 'spiral_pierce_max');
		if (effect) {
			effect.SetAngle(angle);
		}
	}
};

/** CSkillAction_AT_QUILL_SPEAR(_S)::OnSkillEffect */
function quillSpear(source, target, entity, name) {
	if (!target || !inForm(entity, SHAPESHIFT_WERERAPTOR)) {
		return;
	}
	const effect = spawnOn(source, name);
	if (effect) {
		effect.SetAngle(angleOf(source, target));
		const line = source.LaunchEffect(EF.EF_QUILL_SPEAR_LINE, vec3(0, 0, 0), 0);
		if (line && line.SendMsg) {
			line.SendMsg(null, AM_SETPOS, 0, target.render.position, 0, 0, 0, 0);
		}
	}
}

/** CSkillAction_AT_ROARING_PIERCER(_S)::OnSkillEffect */
function roaringPiercer(source, target, name) {
	if (!source || !target) {
		return;
	}
	const effect = spawnOn(source, name);
	if (effect) {
		effect.SetAngle(angleOf(target, source));
	}
}

/**
 * DK_DRAGONIC_PIERCE's and DR_LOW_FLIGHT's OnSkillEffect: `${prefix}_horizon` (flipped in x) or
 * `${prefix}_vertical` (flipped in y) on the target, held to the caster's hit, then `${prefix}_bottom`
 */
function strokes(source, target, angle, prefix, entity) {
	const stroke = pierceStroke(angle);
	if (!stroke) {
		return;
	}
	const delay = hitDelay(entity);
	const effect = spawnOn(target, `${prefix}_${stroke.horizontal ? 'horizon' : 'vertical'}`);
	if (effect) {
		effect.SetDelay(delay);
		if (stroke.horizontal) {
			effect.SetFlipX(stroke.flip);
		} else {
			effect.SetFlipY(stroke.flip);
		}
		effect.SetAngle(stroke.rotation);
	}
	const bottom = spawnOn(target, `${prefix}_bottom`);
	if (bottom) {
		bottom.SetDelay(delay);
	}
}

/**
 * render.previousAnimation % 8: the direction the sprite was drawn in, the camera's turn and the
 * entity's (EntityAttachments' screen direction)
 */
function spriteDirection(entity) {
	return ((((Camera.direction | 0) + (entity.direction | 0)) % 8) + 8) % 8;
}

/** The skills' OnSkillHit (ZC_NOTIFY_SKILL): (source, target, sourceEntity) */
const ON_SKILL_HIT = {
	// CSkillAction_AT_PINION_SHOT::OnSkillHit
	6586: (source, target) => source && target && spawnDirectionalEffect(source, target, 'attack_01'),
	// CSkillAction_DR_SHOOTING_FEATHER::OnSkillHit
	6533: (source, target) => source && target && spawnDirectionalEffect(source, target, 'attack_00'),
	// CSkillAction_KR_FEATHER_SPRINKLE::OnSkillHit
	6558: (source, target) => source && target && spawnDirectionalEffect(source, target, 'attack_01'),
	// CSkillAction_KR_SHARPEN_GUST::OnSkillHit
	6555(source, target) {
		if (source && target) {
			spawnDirectionalEffect(source, target, 'attack_01');
			spawnAttack02Effect(source, target);
		}
	},
	// CSkillAction_KR_SHARPEN_HAIL::OnSkillHit
	6556: (source, target) => source && target && spawnDirectionalEffect(source, target, 'attack_01'),
	// CSkillAction_WH_CRESCIVE_BOLT::OnSkillHit (SkillActionWindHawk.cpp): on the caster, turned away,
	// held to its hit
	5334(source, target, entity) {
		if (source && target) {
			const effect = spawnOn(source, 'crescivebolt');
			if (effect) {
				effect.SetAngle(angleOf(source, target) + 180);
				effect.SetDelay(hitDelay(entity));
			}
		}
	}
};

/** The skills' OnSkillDamage (each hit): (source, target, hitIndex) */
const ON_SKILL_DAMAGE = {
	// CSkillAction_NW_ONLY_ONE_BULLET::OnSkillDamage (SkillActionNightWatch.cpp)
	5406(source, target) {
		if (!source || !target) {
			return;
		}
		const angle = angleOf(source, target);
		const effect = spawnOn(target, 'only_one_bullet_hit');
		if (effect) {
			effect.SetAngle(angle);
		}
	},
	// CSkillAction_WH_WILD_WALK::OnSkillDamage
	6520(source, target) {
		if (source && target) {
			const effect = spawnOn(target, 'wild_walk_hit');
			if (effect) {
				effect.SetAngle(angleOf(source, target));
			}
		}
	}
};

/** The skills' OnGroundSkillEffect: (position, level, caster) */
const ON_GROUND_SKILL_EFFECT = {
	// CSkillAction_SS_KUNAIWAIKYOKU::OnGroundSkillEffect: at the caster, toward the cell
	5485(position, level, shadow) {
		if (shadow) {
			const angle = screenAngle(shadow.render.position, position);
			const effect = spawnAt(shadow.render.position, 'kunaiwaikyoku');
			if (effect) {
				effect.SetAngle(angle);
			}
		}
	}
};

// ---------------------------------------------------------------- helpers

/**
 * Dragon Breath's breath by the caster's heading on screen (CameraDesiredYaw + render.angle, below 360):
 * the four ids are the _05, _01, _11 and _07 of the clock
 *
 * @param {number} angle
 * @param {Array<number>} ids [05, 01, 11, 07]
 * @return {number}
 */
export function breathDirection(angle, ids) {
	if (angle > 0 && angle < 90) {
		return ids[0];
	}
	if (angle >= 90 && angle < 180) {
		return ids[1];
	}
	if (angle >= 180 && angle < 270) {
		return ids[2];
	}
	return ids[3];
}

/** g_effectMgr->Spawn(actor, id, {0, 0, 0}), held delay ms when one is given */
function spawnIdOn(actor, id, delay = 0) {
	if (!actor) {
		return null;
	}
	const effect = rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0, 0, 0), 0, -1, 0, 0);
	if (effect && delay) {
		effect.SetDelay(delay);
	}
	return effect;
}

/** TT_MIN_EFFECT_ON_OFF: the "minimise effects" ids */
function minimised() {
	return !!rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
}

/** CRenderObject's render.speed: the body action's CActRes::Speed, at least 1 (EntityRender's calcAnimation) */
function renderSpeed(actor) {
	const speed = actor && actor.entity && actor.entity._renderSpeed;
	return speed > 0 ? speed : 1;
}

/** a cast effect: its id, and how long it lasts (SetLifeTime; false: its own length) */
function castId(id, life = 0, delay = 0) {
	return { id, life, delay };
}

/** the pairs most cases spawn: the effect and its bottom, both for the cast time */
function castPair(name) {
	return [castId(EF[name]), castId(EF[name + '_BOTTOM'])];
}

/**
 * LaunchSkillActorEffect's cases: the effects on the caster for the cast time (g_effectMgr->Spawn on the
 * actor, then SetLifeTime(delay)), [normal, minimised] when "minimise effects" picks others. The element
 * aura (AM_MAKE_BEGIN_SPELL) is roBrowser's cast aura. Left out: Poison Smoke, Recognized Spell,
 * Maelstrom and El Cure (CRagEffects on the actor). Competentia's CCompetentia is onSkillCast's own case.
 */
const ON_SKILL_CAST = {
	[SK.RK_IGNITIONBREAK]: [[castId(EF.EF_NEW_IGNITIONBREAK_CAST)]],
	[SK.WL_TETRAVORTEX]: [
		[castId(EF.EF_TETRA_VORTEX_CORE_GROUND), castId(EF.EF_TETRA_VORTEX_CORE)],
		[castId(EF.EF_MINEFFECT_TETRA_CORE_BOTTOM), castId(EF.EF_MINEFFECT_TETRA_CORE)]
	],
	[SK.WL_COMET]: [
		[castId(EF.EF_NEW_COMET_CAST_BOTTOM), castId(EF.EF_NEW_COMET_CAST)],
		[castId(EF.EF_MINEFFECT_COMET_CAST_BOTTOM), castId(EF.EF_MINEFFECT_COMET_CAST)]
	],
	[SK.WL_JACKFROST]: [[castId(EF.EF_NEW_JACKFROST_CAST)], [castId(EF.EF_MINEFFECT_JACKFROST_CAST)]],
	[SK.WL_HELLINFERNO]: [[castId(EF.EF_NEW_HELLINFERNO_CAST_BOTTOM)]],
	[SK.AB_CLEARANCE]: [[castId(EF.EF_NEW_CLEARANCE_CAST)]],
	[SK.WL_SOULEXPANSION]: [castPair('EF_NEW_SOULEXPANSION_CAST')],
	[SK.AB_JUDEX]: [castPair('EF_NEW_JUDEX_CAST_LOOP')],
	[SK.WL_CHAINLIGHTNING]: [
		[castId(EF.EF_NEW_CHAINLIGHTNING_CAST, false), castId(EF.EF_NEW_CHAINLIGHTNING_CAST_BOTTOM)]
	],
	[SK.RA_AIMEDBOLT]: [[castId(EF.EF_NEW_AIMEDBOLT_CAST_BOTTOM)]],
	[SK.GN_CARTCANNON]: [
		castPair('EF_NEW_CART_CANNON_CAST'),
		[castId(EF.EF_MINEFFECT_CART_CANNON_CAST), castId(EF.EF_MINEFFECT_CART_CANNON_CAST_BOTTOM)]
	],
	[SK.NPC_RAYOFGENESIS]: [castPair('EF_NEW_RAYOFGENESIS_CAST')],
	[SK.LG_RAYOFGENESIS]: [castPair('EF_NEW_RAYOFGENESIS_CAST')],
	[SK.SO_VARETYR_SPEAR]: [castPair('EF_NEW_VARETYRSPEAR_CAST'), [castId(EF.EF_NEW_VARETYRSPEAR_CAST_BOTTOM)]],
	[SK.SR_GATEOFHELL]: [[castId(EF.EF_NEW_GATEOFHELL_CAST)]],
	[SK.SR_HOWLINGOFLION]: [castPair('EF_NEW_HOWLINGOFLION_CAST')],
	[SK.WM_METALICSOUND]: [castPair('EF_NEW_METALLICSOUND')],
	[SK.GN_WALLOFTHORN]: [castPair('EF_NEW_WALLOFTHORN_CAST'), [castId(EF.EF_NEW_WALLOFTHORN_CAST)]],
	[SK.GN_MANDRAGORA]: [[castId(EF.EF_NEW_MANDRAGORA_CAST)]],
	[SK.WM_SOUND_OF_DESTRUCTION]: [castPair('EF_NEW_SOUNDOFDESTRUCTION_CAST')],
	[SK.LG_OVERBRAND]: [castPair('EF_NEW_OVERBRAND_CAST'), [castId(EF.EF_NEW_OVERBRAND_CAST)]],
	[SK.AG_DEADLY_PROJECTION]: [castPair('EF_DEADLY_PROJECTION_CAST')],
	[SK.AG_DESTRUCTIVE_HURRICANE]: [castPair('EF_DESTRUCTIVE_HURRICANE_CAST')],
	[SK.AG_STORM_CANNON]: [castPair('EF_DESTRUCTIVE_HURRICANE_CAST')],
	[SK.AG_SOUL_VC_STRIKE]: [castPair('EF_SOUL_VC_STRIKE_CAST')],
	[SK.AG_ROCK_DOWN]: [castPair('EF_ROCKDOWN_CAST')],
	[SK.AG_RAIN_OF_CRYSTAL]: [castPair('EF_RAIN_OF_CRYSTAL')],
	[SK.AG_CRIMSON_ARROW]: [castPair('EF_CRIMSON_ARROW_CAST')],
	[SK.AG_VIOLENT_QUAKE]: [castPair('EF_VIOLENT_QUAKE_CAST')],
	[SK.AG_ASTRAL_STRIKE]: [castPair('EF_ASTRAL_STRIKE_CAST')],
	[SK.AG_MYSTERY_ILLUSION]: [castPair('EF_MYSTERY_ILLUSION_CAST')],
	[SK.AG_TORNADO_STORM]: [castPair('EF_TORNADO_STORM_CAST')],
	[SK.AG_FROZEN_SLASH]: [castPair('EF_FROZEN_SLASH_CAST')],
	// AG_CLIMAX: the loop starts 200 ms in and ends with the cast
	[SK.AG_CLIMAX]: [[castId(EF.EF_CLIMAX_CAST, false), castId(EF.EF_CLIMAX_CAST_LOOP, -200, 200)]],
	[SK.AG_FLORAL_FLARE_ROAD]: [castPair('EF_FLORAL_FLARE_ROAD_CAST')],
	[SK.AG_ALL_BLOOM]: [castPair('EF_ALL_BLOOM_CAST')],
	[SK.IQ_FIRST_FAITH_POWER]: [[castId(EF.EF_FIRST_FAITH_POWER_CAST)]],
	[SK.IQ_JUDGE]: [[castId(EF.EF_JUDGE_CAST)]],
	[SK.IQ_THIRD_EXOR_FLAME]: [[castId(EF.EF_THIRD_EXOR_FLAME_CAST)]],
	[SK.CD_MEDIALE_VOTUM]: [[castId(EF.EF_MEDIALE_VOTUM_CAST)]],
	[SK.CD_ARGUTUS_VITA]: [[castId(EF.EF_ARGUTUS_VITA_CAST)]],
	[SK.CD_ARGUTUS_TELUM]: [[castId(EF.EF_ARGUTUS_TELUM_CAST)]],
	[SK.CD_PRESENS_ACIES]: [[castId(EF.EF_PRESENS_ACIES_CAST)]],
	[SK.CD_ARBITRIUM]: [
		[castId(EF.EF_ARBITRIUM_CAST_BOTTOM), castId(EF.EF_ARBITRIUM_CAST)],
		[castId(EF.EF_ARBITRIUM_CAST_BOTTOM)]
	],
	[SK.AG_CRYSTAL_IMPACT]: [castPair('EF_CRYSTAL_IMPACT_CAST')],
	[SK.MT_SUMMON_ABR_MOTHER_NET]: [[castId(EF.EF_ABR_MOTHER_CAST)]],
	[SK.CD_RELIGIO]: [[castId(EF.EF_RELIGIO_CAST)]],
	[SK.WH_FLAMETRAP]: [[castId(EF.EF_FLAME_TRAP_CAST)]],
	[SK.WH_DEEPBLINDTRAP]: [[castId(EF.EF_DEEP_BLIND_TRAP_CAST)]],
	[SK.WH_SWIFTTRAP]: [[castId(EF.EF_SWIFT_TRAP_CAST)]],
	[SK.WH_SOLIDTRAP]: [castPair('EF_SOLID_TRAP_CAST')],
	[SK.ABC_ABYSS_SLAYER]: [castPair('EF_ABYSS_SLAYER_CAST')],
	[SK.CD_BENEDICTUM]: [castPair('EF_BENEDICTUM_CAST'), [castId(EF.EF_BENEDICTUM_CAST_BOTTOM)]],
	[SK.CD_PNEUMATICUS_PROCELLA]: [[castId(EF.EF_PNEUMATICUS_PROCELLA_CAST)]],
	[SK.CD_DILECTIO_HEAL]: [castPair('EF_NEW_DILECTIO_HEAL_CAST'), [castId(EF.EF_NEW_DILECTIO_HEAL_CAST_BOTTOM)]],
	[SK.AG_STRANTUM_TREMOR]: [castPair('EF_STRATUM_TREMOR_CAST')],
	[SK.MT_SUMMON_ABR_INFINITY]: [[castId(EF.EF_ABR_INFINITY_CAST)]],
	[SK.MT_SUMMON_ABR_BATTLE_WARIOR]: [[castId(EF.EF_NEW_BATTLE_W_CAST)]],
	[SK.MT_SUMMON_ABR_DUAL_CANNON]: [[castId(EF.EF_NEW_D_CANNON_CAST)]],
	[SK.WH_HAWKBOOMERANG]: [[castId(EF.EF_HAWK_BOOMERANG_CAST)]],
	[SK.EM_INCREASING_ACTIVITY]: [castPair('EF_INCREASING_ACTIVITY_CAST')],
	[SK.EM_ACTIVITY_BURN]: [castPair('EF_ACTIVITY_BURN_CAST')],
	[SK.EM_SUMMON_ELEMENTAL_SERPENS]: [castPair('EF_SERPENS_CAST')],
	[SK.ABC_CHAIN_REACTION_SHOT]: [castPair('EF_CHAIN_REACTION_SHOT_CAST')],
	[SK.EM_SUMMON_ELEMENTAL_DILUVIO]: [castPair('EF_DILUVIO_CAST')],
	// TR_NIPELHEIM_REQUIEM: the cylinder's effectLifetime is the cast time too
	[SK.TR_NIPELHEIM_REQUIEM]: [[castId(EF.EF_NIFLHEIM_CAST), castId(EF.EF_NIFLHEIM_CAST_CYLINDER, 'frames')]],
	[SK.TR_MUSICAL_INTERLUDE]: [[castId(EF.EF_MUSICAL_INTERLUDE_CAST, 50)]],
	[SK.MH_HEILIGE_PFERD]: [[castId(EF.EF_HEILIGE_PFERD_CAST, 50)]]
};

/**
 * LaunchSkillActorEffect's default case, for a skill with no CSkillAction (CSkillActionMgr::OnSkillCast false):
 * its primaryEffects / secondaryEffects maps
 */
const CAST_DEFAULT_MAP = {
	0x14f9: [castPair('EF_DIAMOND_STORM_CAST')],
	0x14fb: [castPair('EF_VENOM_SWAMP_CAST')],
	0x14ff: [castPair('EF_ARDOR_CAST')],
	0x14fa: [castPair('EF_LIGHTNING_LAND_CAST')],
	0x14fc: [castPair('EF_CONFLAGRATION_CAST')],
	0x14ed: [castPair('EF_SOUND_BLEND_CAST')],
	0x1501: [castPair('EF_PROCELLA_CAST')],
	0x1502: [castPair('EF_TERREMOTUS_CAST')],
	0x14c7: [castPair('EF_ABYSS_STRIKE_CAST')],
	0x14fd: [castPair('EF_TERRA_DRIVE_CAST')],
	0x1504: [[castId(EF.EF_ELEMENTAL_BUSTER_CAST)]],
	0x14c3: [[castId(EF.EF_UNLUCKY_RUSH_CAST)]],
	0x14c9: [[castId(EF.EF_UNLUCKY_RUSH_CAST)]],
	0x14db: [castPair('EF_ADVANCED_PROTECTION_CAST')],
	0x14da: [[castId(EF.EF_THE_W_PROTECTION_CAST)]],
	0x14e4: [castPair('EF_HELLTREE_CAST')],
	0x14df: [castPair('EF_ACIDIFIED_ZONE_FIRE_CAST')],
	0x14dc: [castPair('EF_ACIDIFIED_ZONE_WATER_CAST')],
	0x14de: [castPair('EF_ACIDIFIED_ZONE_WIND_CAST')],
	0x14dd: [castPair('EF_ACIDIFIED_ZONE_GROUND_CAST')],
	0x14e3: [castPair('EF_RESEARCH_REPORT_CAST')],
	0x14e0: [castPair('EF_WOODEN_WARRIOR_CAST')],
	0x14e1: [castPair('EF_WOODEN_FAIRY_CAST')],
	0x14e2: [castPair('EF_WOODEN_WARRIOR_CAST')]
};

/**
 * CSkillActionMgr::OnSkillCast (LaunchSkillActorEffect's default case): the skill's CSkillAction*::OnSkillCast
 * (Contents/Skills/SkillAction*.cpp, generated: a class without its own takes its base's), in order: ['launch', id,
 * withDuration] (EffectActor::LaunchEffect, held for the cast time in frames), ['spawn', name or id, lifeOffset]
 * (g_effectMgr->Spawn on the caster, SetLifeTime(delay + offset) unless null), ['sound', file]; ['guard', 'raptor']
 * first: only in the were-raptor form (CanUse)
 */
const CLASS_SKILL_CAST = {
	[6577 /* AT_ALPHA_PHASE */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6596 /* AT_CHILLING_BLAST */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6601 /* AT_FURIOS_STORM */]: [['spawn', 'thundering_cast', 0]],
	[6592 /* AT_GLACIER_MONOLITH */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6593 /* AT_GLACIER_NOVA */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6594 /* AT_GLACIER_SHARD */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6595 /* AT_GLACIER_STOMP */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6605 /* AT_GRAVITY_HOLE */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[6607 /* AT_NATURE_HARMONY */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[6586 /* AT_PINION_SHOT */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6576 /* AT_PULSE_OF_MADNESS */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6588 /* AT_QUILL_SPEAR */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6599 /* AT_ROARING_CHARGE */]: [['spawn', 'thundering_cast', 0]],
	[6600 /* AT_ROARING_CHARGE_S */]: [['spawn', 'thundering_cast', 0]],
	[6597 /* AT_ROARING_PIERCER */]: [['spawn', 'thundering_cast', 0]],
	[6598 /* AT_ROARING_PIERCER_S */]: [['spawn', 'thundering_cast', 0]],
	[6604 /* AT_SOLID_STOMP */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6590 /* AT_TEMPEST_FLAP */]: [
		['guard', 'raptor'],
		['spawn', 'tempest_flap_cast', 0]
	],
	[6603 /* AT_TERRA_HARVEST */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6602 /* AT_TERRA_WAVE */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6546 /* DR_AROUND_FLOWER */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6529 /* DR_BLOOD_HOWLING */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6542 /* DR_CUTTING_WIND */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6545 /* DR_EARTH_FLOWER */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6532 /* DR_ENRAGE_RAPTOR */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6525 /* DR_ENRAGE_WOLF */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6540 /* DR_ICE_CLOUD */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6539 /* DR_ICE_TOTEM */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6547 /* DR_NATURE_SHIELD */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[6536 /* DR_PREENING */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6544 /* DR_TRUTH_OF_EARTH */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6538 /* DR_TRUTH_OF_ICE */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6541 /* DR_TRUTH_OF_WIND */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6543 /* DR_WIND_BOMB */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[SK.IG_ATTACK_STANCE]: [
		['spawn', 'new_attack_stance_cast_start', null],
		['spawn', 'new_attack_stance_cast', -100],
		['spawn', 'new_attack_stance_cast_bottom', -100]
	],
	[SK.IG_CROSS_RAIN]: [
		['spawn', 'new_cross_rain_cast', 0],
		['spawn', 'new_cross_rain_cast_bottom', 0]
	],
	[SK.IG_GRAND_JUDGEMENT]: [
		['spawn', 'new_grand_judgement_cast', 0],
		['spawn', 'new_grand_judgement_cast_bottom', 0]
	],
	[SK.IG_GUARDIAN_SHIELD]: [
		['launch', EF.EF_BEGINSPELL6, 1],
		['sound', 'effect\\EF_BeginSpell.wav']
	],
	[SK.IG_GUARD_STANCE]: [
		['spawn', 'new_guard_stance_cast_start', null],
		['spawn', 'new_guard_stance_cast', -100],
		['spawn', 'new_guard_stance_cast_bottom', -100]
	],
	[SK.IG_HOLY_SHIELD]: [
		['spawn', 'new_holy_shield_cast', 0],
		['spawn', 'new_holy_shield_cast_bottom', 0]
	],
	[SK.IG_IMPERIAL_PRESSURE]: [['spawn', 'imperal_pressure_cast', 0]],
	[SK.IG_JUDGEMENT_CROSS]: [
		['spawn', 'new_judgement_cross_cast', 0],
		['spawn', 'new_judgement_cross_cast_bottom', 0]
	],
	[SK.IG_OVERSLASH]: [['spawn', 'new_overslash_cast', 0]],
	[SK.IG_RADIANT_SPEAR]: [['spawn', 'radiant_spear_cast', 0]],
	[SK.IG_REBOUND_SHIELD]: [
		['spawn', 'new_rebound_shield_cast', 0],
		['spawn', 'new_rebound_shield_cast_bottom', 0]
	],
	[SK.IG_SHIELD_SHOOTING]: [['spawn', 'shield_shooting_cast', 0]],
	[SK.IG_ULTIMATE_SACRIFICE]: [
		['launch', EF.EF_BEGINSPELL6, 1],
		['sound', 'effect\\EF_BeginSpell.wav']
	],
	[6551 /* KR_CLAW_WAVE */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6569 /* KR_EARTH_DRILL */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6570 /* KR_EARTH_STAMP */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[6561 /* KR_ICE_PILLAR */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6562 /* KR_ICE_SPLASH */]: [
		['spawn', 'ice_cast', 0],
		['spawn', 'ice_cast_bottom', 0]
	],
	[6553 /* KR_IRON_HOWLING */]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[6555 /* KR_SHARPEN_GUST */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6556 /* KR_SHARPEN_HAIL */]: [
		['launch', EF.EF_BEGINSPELL4, 1],
		['spawn', 'sharpen_hail', 0],
		['spawn', 'sharpen_hail_bottom', 0]
	],
	[6567 /* KR_THUNDERING_CALL */]: [['spawn', 'thundering_cast', 0]],
	[6568 /* KR_THUNDERING_CALL_S */]: [['spawn', 'thundering_cast', 0]],
	[6563 /* KR_THUNDERING_FOCUS */]: [['spawn', 'thundering_cast', 0]],
	[6564 /* KR_THUNDERING_FOCUS_S */]: [['spawn', 'thundering_cast', 0]],
	[6565 /* KR_THUNDERING_ORB */]: [['spawn', 'thundering_cast', 0]],
	[6566 /* KR_THUNDERING_ORB_S */]: [['spawn', 'thundering_cast', 0]],
	[6557 /* KR_TYPHOON_WING */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[6559 /* KR_WIND_VEIL */]: [['launch', EF.EF_BEGINSPELL4, 1]],
	[SK.MT_ENERGY_CANNONADE]: [
		['spawn', 'energy_cannonade_cast_bottom', 0],
		['spawn', 'energy_cannonade_cast', 0]
	],
	[SK.MT_SPARK_BLASTER]: [['launch', EF.EF_NEW_BATTLE_W_ENTITY, 1]],
	[SK.MT_TRIPLE_LASER]: [['launch', EF.EF_NEW_BATTLE_W_ENTITY, 1]],
	[SK.NW_AUTO_FIRING_LAUNCHER]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.NW_BASIC_GRENADE]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.NW_GRENADES_DROPPING]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.NW_HASTY_FIRE_IN_THE_HOLE]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.NW_HIDDEN_CARD]: [['launch', EF.EF_BEGINSPELL_N3, 1]],
	[SK.NW_MAGAZINE_FOR_ONE]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.NW_MIDNIGHT_FALLEN]: [['spawn', 'midnight_fallen_cast_bottom', 0]],
	[SK.NW_MISSION_BOMBARD]: [['launch', EF.EF_BEGINSPELL_N3, 1]],
	[SK.NW_ONLY_ONE_BULLET]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.NW_SPIRAL_SHOOTING]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.NW_THE_VIGILANTE_AT_NIGHT]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.NW_WILD_FIRE]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.NW_WILD_SHOT]: [['spawn', 'wild_shot_cast', 0]],
	[SK.SS_AKUMUKESU]: [
		['launch', EF.EF_GUMGANG6, 0],
		['launch', EF.EF_BEGINSPELL, 1]
	],
	[SK.SS_ANKOKURYUUAKUMU]: [
		['launch', EF.EF_BLACKBODY, 0],
		['launch', EF.EF_NEW_EPICLESIS_CAST, 1]
	],
	[SK.SS_ANTENPOU]: [['launch', EF.EF_BEGINSPELL7, 1]],
	[SK.SS_FUUMAKOUCHIKU]: [
		['spawn', EF.EF_ROTATE_LINE_GRAY, null],
		['launch', EF.EF_DARKCASTING, 1]
	],
	[SK.SS_FUUMASHOUAKU]: [
		['spawn', EF.EF_ROTATE_LINE_GRAY, null],
		['launch', EF.EF_DARKCASTING, 1]
	],
	[SK.SS_HITOUAKUMU]: [
		['launch', EF.EF_BLACKBODY, 0],
		['launch', EF.EF_NEW_EPICLESIS_CAST, 1]
	],
	[SK.SS_KAGEAKUMU]: [
		['launch', EF.EF_BLACKBODY, 0],
		['launch', EF.EF_NEW_EPICLESIS_CAST, 1]
	],
	[SK.SS_KAGEGISSEN]: [['launch', EF.EF_DARKCASTING, 1]],
	[SK.SS_KAGENOMAI]: [['launch', EF.EF_DARKCASTING, 1]],
	[SK.SS_KINRYUUHOU]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[SK.SS_KUNAIKUSSETSU]: [
		['spawn', EF.EF_ROTATE_LINE_GRAY, null],
		['launch', EF.EF_DARKCASTING, 1]
	],
	[SK.SS_KUNAIWAIKYOKU]: [
		['spawn', EF.EF_ROTATE_LINE_GRAY, null],
		['launch', EF.EF_DARKCASTING, 1]
	],
	[SK.SS_RAIDENPOU]: [['spawn', 'new_raidenpou_cast', 0]],
	[SK.SS_REIKETSUHOU]: [['launch', EF.EF_BEGINSPELL2, 1]],
	[SK.SS_SEKIENHOU]: [['launch', EF.EF_BEGINSPELL3, 1]],
	[SK.SS_SHINKIROU]: [
		['launch', EF.EF_VOLCANO_BLACK, 1],
		['spawn', EF.EF_MYSTERY_ILLUSION_CAST_BOTTOM, 0]
	],
	[SK.SKE_ALL_IN_THE_SKY]: [['launch', EF.EF_BEGINSPELL_N8, 1]],
	[SK.SKE_DAWN_BREAK]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[SK.SKE_ENCHANTING_SKY]: [['launch', EF.EF_BEGINSPELL_N2, 1]],
	[SK.SKE_MIDNIGHT_KICK]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[SK.SKE_SKY_MOON]: [
		['spawn', 'sky_moon_cast', 0],
		['spawn', 'sky_moon_cast_bottom', 0]
	],
	[SK.SKE_STAR_BURST]: [['launch', EF.EF_BLUECASTING, 1]],
	[SK.SKE_STAR_CANNON]: [['launch', EF.EF_BLUECASTING, 1]],
	[SK.SKE_TWINKLING_GALAXY]: [['launch', EF.EF_BLUECASTING, 1]],
	[SK.SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS]: [['launch', EF.EF_NEW_HEAL_YELLOW, 1]],
	[SK.SOA_EXORCISM_OF_MALICIOUS_SOUL]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.SOA_SOUL_GATHERING]: [['launch', EF.EF_DARKCASTING, 1]],
	[SK.SOA_SOUL_OF_HEAVEN_AND_EARTH]: [['launch', EF.EF_NEW_HEAL_BLUE, 1]],
	[SK.SOA_TALISMAN_OF_BLACK_TORTOISE]: [['launch', EF.EF_BEGINSPELL_SWIRL, 1]],
	[SK.SOA_TALISMAN_OF_BLUE_DRAGON]: [['launch', EF.EF_BEGINSPELL_N8, 1]],
	[SK.SOA_TALISMAN_OF_FIVE_ELEMENTS]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.SOA_TALISMAN_OF_FOUR_BEARING_GOD]: [['launch', EF.EF_BEGINSPELL_RING_WHITE, 1]],
	[SK.SOA_TALISMAN_OF_MAGICIAN]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.SOA_TALISMAN_OF_PROTECTION]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.SOA_TALISMAN_OF_RED_PHOENIX]: [['launch', EF.EF_BEGINSPELL_N3, 1]],
	[SK.SOA_TALISMAN_OF_SOUL_STEALING]: [['launch', EF.EF_BLUECASTING, 1]],
	[SK.SOA_TALISMAN_OF_WARRIOR]: [['launch', EF.EF_BEGINSPELL_N1, 1]],
	[SK.SOA_TALISMAN_OF_WHITE_TIGER]: [['launch', EF.EF_BEGINSPELL_N6, 1]],
	[SK.SOA_TOTEM_OF_TUTELARY]: [['launch', EF.EF_GREENCASTING, 1]],
	[SK.SH_BLESSING_OF_MYSTICAL_CREATURES]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.SH_CHUL_HO_BATTERING]: [['spawn', 'chul_ho_battering_cast', 0]],
	[SK.SH_COLORS_OF_HYUN_ROK]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[SK.SH_HOGOGONG_STRIKE]: [['launch', EF.EF_BEGINSPELL_N3, 1]],
	[SK.SH_HOWLING_OF_CHUL_HO]: [['launch', EF.EF_BEGINSPELL_N3, 1]],
	[SK.SH_HYUN_ROKS_BREEZE]: [['launch', EF.EF_BEGINSPELL_N4, 1]],
	[SK.SH_HYUN_ROK_CANNON]: [['launch', EF.EF_BEGINSPELL_N4, 1]],
	[SK.SH_HYUN_ROK_SPIRIT_POWER]: [
		['spawn', 'hyun_rok_spirit_power_cast', 0],
		['spawn', 'hyun_rok_spirit_power_cast_bottom', 0]
	],
	[SK.SH_KI_SUL_RAMPAGE]: [['launch', EF.EF_BEGINSPELL_N2, 1]],
	[SK.SH_KI_SUL_WATER_SPRAYING]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[SK.SH_MARINE_FESTIVAL_OF_KI_SUL]: [['launch', EF.EF_BEGINSPELL_N8, 1]],
	[SK.SH_SANDY_FESTIVAL_OF_KI_SUL]: [['launch', EF.EF_BEGINSPELL_N5, 1]],
	[SK.SH_TEMPORARY_COMMUNION]: [['launch', EF.EF_BEGINSPELL_RING_YELLOW, 1]],
	[SK.TR_AIN_RHAPSODY]: [['spawn', 'ain_rhapsody_cast', 0]],
	[SK.TR_GEF_NOCTURN]: [
		['spawn', 'gef_nocturn_cast_bottom', 0],
		['spawn', 'gef_nocturn_cast', 0]
	],
	[SK.TR_JAWAII_SERENADE]: [
		['spawn', 'jawaii_serenade_cast_bottom', 0],
		['spawn', 'jawaii_serenade_cast', 0]
	],
	[SK.TR_KVASIR_SONATA]: [
		['spawn', 'kvasirsonata_cast_bottom', 0],
		['spawn', 'kvasirsonata_cast', 0]
	],
	[SK.TR_MYSTIC_SYMPHONY]: [['spawn', 'mysticsymphony_cast', 0]],
	[SK.TR_PRON_MARCH]: [
		['spawn', 'pronmarch_cast_bottom', 0],
		['spawn', 'pronmarch_cast', 0]
	],
	[SK.TR_RHYTHMICAL_WAVE]: [
		['spawn', 'rhythmical_wave_cast_bottom', 0],
		['spawn', 'rhythmical_wave_cast', 0]
	],
	[SK.TR_RHYTHMSHOOTING]: [
		['spawn', 'rhythmshooting_cast_bottom', 0],
		['spawn', 'rhythmshooting_cast', 0]
	],
	[SK.TR_ROKI_CAPRICCIO]: [
		['spawn', 'roki_capriccio_cast_bottom', 0],
		['spawn', 'roki_capriccio_cast', 0]
	],
	[SK.TR_ROSEBLOSSOM]: [
		['spawn', 'roseblossom_cast_bottom', 0],
		['spawn', 'roseblossom_cast', 0]
	],
	[SK.WH_CALAMITYGALE]: [['spawn', 'calumitygale_cast', 0]],
	[SK.WH_CRESCIVE_BOLT]: [['spawn', 'crescivebolt_cast', 0]],
	[SK.WH_GALESTORM]: [['spawn', 'galestorm_cast', 0]],
	[SK.WH_WILD_WALK]: [
		['spawn', 'wild_walk_cast', 0],
		['spawn', 'wild_walk_cast_bottom', 0]
	],
	// SkillInfo.cpp's CSkillAction classes (Dragon Knight, Shadow Cross, Abyss Chaser, Hyper Novice, ...):
	// their OnSkillCast. HN_JACK_FROST_NOVA's minimised EF_MINEFFECT_JACKFROST_CAST is not taken
	[6516 /* AG_ENERGY_CONVERSION */]: [
		['spawn', 'energy_conversion_cast', 0],
		['spawn', 'energy_conversion_cast_bottom', 0]
	],
	[6518 /* CD_DIVINUS_FLOS */]: [
		['spawn', 'divinus_flos_cast', 0],
		['spawn', 'divinus_flos_cast_bottom', 0]
	],
	[5286 /* SHC_DANCING_KNIFE */]: [
		['spawn', 'dancing_knife_cast_bottom', 0],
		['spawn', 'dancing_knife_cast', 0]
	],
	[5293 /* SHC_ENCHANTING_SHADOW */]: [
		['spawn', 'enchanting_shadow_bottom', null],
		['spawn', 'enchanting_shadow', null]
	],
	[5285 /* SHC_SHADOW_EXCEED */]: [['spawn', 'shadow_exceed_cast', 0]],
	[6515 /* ABC_ABYSS_FLAME */]: [
		['spawn', 'abyss_flame_cast_bottom', 0],
		['spawn', 'abyss_flame_cast', 0]
	],
	[6514 /* ABC_CHASING_SHOT */]: [
		['spawn', 'chasing_shot_cast_bottom', 0],
		['spawn', 'chasing_shot_cast', 0]
	],
	[6517 /* EM_PSYCHIC_STREAM */]: [['spawn', 'psychic_stream_cast', 0]],
	[6519 /* IQ_BLAZING_FLAME_BLAST */]: [
		['spawn', 'blazing_flame_blast_cast', 0],
		['spawn', 'blazing_flame_blast_cast_bottom', 0]
	],
	[6006 /* BO_MAYHEMIC_THORNS */]: [
		['spawn', EF.EF_ACIDIFIED_ZONE_GROUND_CAST, 0],
		['spawn', EF.EF_ACIDIFIED_ZONE_GROUND_CAST_BOTTOM, 0]
	],
	[5206 /* DK_CHARGINGPIERCE */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[6001 /* DK_DRAGONIC_BREATH */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[6502 /* DK_DRAGONIC_PIERCE */]: [['spawn', 'dragonic_pierce_cast', 0]],
	[5211 /* DK_MADNESS_CRUSHER */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[5204 /* DK_SERVANT_W_PHANTOM */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[786 /* NPC_AIMED_SHOWER */]: [['launch', EF.EF_BLUECASTING, 1]],
	[787 /* NPC_BLAZING_ERUPTION */]: [['launch', EF.EF_BLUECASTING, 1]],
	[789 /* NPC_BLOCK_EXPLOSION */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[788 /* NPC_BLOCK_SEAL */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[790 /* NPC_FROST_FIELD */]: [['launch', EF.EF_BLUECASTING, 1]],
	[791 /* NPC_LIGHTNING_JUDGEMENT */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[5461 /* HN_BREAKINGLIMIT */]: [['launch', EF.EF_BEGINSPELL_RING_WHITE, 1]],
	[5451 /* HN_DOUBLEBOWLINGBASH */]: [['launch', EF.EF_BEGINSPELL, 1]],
	[5459 /* HN_GROUND_GRAVITATION */]: [
		['launch', EF.EF_ENHANCE, 1],
		['launch', EF.EF_BEGINSPELL, 1]
	],
	[5458 /* HN_HELLS_DRIVE */]: [['launch', EF.EF_NEW_EARTHDRIVE_CAST, 1]],
	[5457 /* HN_JACK_FROST_NOVA */]: [
		['launch', EF.EF_NEW_FROSTMISTY, 1],
		['spawn', EF.EF_NEW_JACKFROST_CAST, 0]
	],
	[5456 /* HN_JUPITEL_THUNDER_STORM */]: [['launch', EF.EF_BEGINSPELL5, 1]],
	[5455 /* HN_METEOR_STORM_BUSTER */]: [['launch', EF.EF_BEGINSPELL3, 1]],
	[5460 /* HN_NAPALM_VULCAN_STRIKE */]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[5462 /* HN_RULEBREAK */]: [['launch', EF.EF_BEGINSPELL_RING_WHITE, 1]],
	[5453 /* HN_SHIELD_CHAIN_RUSH */]: [['launch', EF.EF_BEGINSPELL6, 1]],
	[5454 /* HN_SPIRAL_PIERCE_MAX */]: [['launch', EF.EF_PIERCEBODY, 1]]
};

/** the skills with a CSkillAction (SkillActionRegistrar): their OnSkillCast answers true, so the default maps go */
const SKILL_ACTION_IDS = new Set([
	// SkillInfo.cpp's registrars
	6516 /* AG_ENERGY_CONVERSION */,
	6518 /* CD_DIVINUS_FLOS */,
	6511 /* SHC_CROSS_SLASH */,
	5286 /* SHC_DANCING_KNIFE */,
	5293 /* SHC_ENCHANTING_SHADOW */,
	5292 /* SHC_IMPACT_CRATER */,
	5285 /* SHC_SHADOW_EXCEED */,
	5291 /* SHC_SHADOW_STAB */,
	6515 /* ABC_ABYSS_FLAME */,
	6522 /* ABC_ABYSS_FLAME_ATK */,
	6513 /* ABC_CHASING_BREAK */,
	6514 /* ABC_CHASING_SHOT */,
	6512 /* ABC_HIT_AND_SLIDING */,
	6517 /* EM_PSYCHIC_STREAM */,
	6519 /* IQ_BLAZING_FLAME_BLAST */,
	6510 /* BO_DUST_EXPLOSION */,
	6005 /* BO_EXPLOSIVE_POWDER */,
	6006 /* BO_MAYHEMIC_THORNS */,
	6509 /* BO_MYSTERY_POWDER */,
	5206 /* DK_CHARGINGPIERCE */,
	6001 /* DK_DRAGONIC_BREATH */,
	6502 /* DK_DRAGONIC_PIERCE */,
	5208 /* DK_HACKANDSLASHER */,
	5209 /* DK_HACKANDSLASHER_ATK */,
	5211 /* DK_MADNESS_CRUSHER */,
	5202 /* DK_SERVANTWEAPON_ATK */,
	5205 /* DK_SERVANT_W_DEMOL */,
	5204 /* DK_SERVANT_W_PHANTOM */,
	5203 /* DK_SERVANT_W_SIGN */,
	5213 /* DK_STORMSLASH */,
	5212 /* DK_VIGOR */,
	786 /* NPC_AIMED_SHOWER */,
	787 /* NPC_BLAZING_ERUPTION */,
	789 /* NPC_BLOCK_EXPLOSION */,
	788 /* NPC_BLOCK_SEAL */,
	790 /* NPC_FROST_FIELD */,
	791 /* NPC_LIGHTNING_JUDGEMENT */,
	793 /* NPC_RESET_EFST */,
	5461 /* HN_BREAKINGLIMIT */,
	5451 /* HN_DOUBLEBOWLINGBASH */,
	5459 /* HN_GROUND_GRAVITATION */,
	5458 /* HN_HELLS_DRIVE */,
	5457 /* HN_JACK_FROST_NOVA */,
	5456 /* HN_JUPITEL_THUNDER_STORM */,
	5452 /* HN_MEGA_SONIC_BLOW */,
	5455 /* HN_METEOR_STORM_BUSTER */,
	5460 /* HN_NAPALM_VULCAN_STRIKE */,
	5505 /* HN_OVERCOMING_CRISIS */,
	5462 /* HN_RULEBREAK */,
	5453 /* HN_SHIELD_CHAIN_RUSH */,
	5454 /* HN_SPIRAL_PIERCE_MAX */,
	6591 /* AT_AERO_SYNC */,
	6580 /* AT_ALPHA_CLAW */,
	6577 /* AT_ALPHA_PHASE */,
	6585 /* AT_APEX_PHASE */,
	6596 /* AT_CHILLING_BLAST */,
	6579 /* AT_FERAL_CLAW */,
	6583 /* AT_FLIP_FLAP */,
	6582 /* AT_FRENZY_FANG */,
	6601 /* AT_FURIOS_STORM */,
	6592 /* AT_GLACIER_MONOLITH */,
	6593 /* AT_GLACIER_NOVA */,
	6594 /* AT_GLACIER_SHARD */,
	6595 /* AT_GLACIER_STOMP */,
	6605 /* AT_GRAVITY_HOLE */,
	6607 /* AT_NATURE_HARMONY */,
	6586 /* AT_PINION_SHOT */,
	6578 /* AT_PRIMAL_CLAW */,
	6576 /* AT_PULSE_OF_MADNESS */,
	6588 /* AT_QUILL_SPEAR */,
	6589 /* AT_QUILL_SPEAR_S */,
	6599 /* AT_ROARING_CHARGE */,
	6600 /* AT_ROARING_CHARGE_S */,
	6597 /* AT_ROARING_PIERCER */,
	6598 /* AT_ROARING_PIERCER_S */,
	6581 /* AT_SAVAGE_LUNGE */,
	6604 /* AT_SOLID_STOMP */,
	6590 /* AT_TEMPEST_FLAP */,
	6603 /* AT_TERRA_HARVEST */,
	6602 /* AT_TERRA_WAVE */,
	6587 /* AT_ZEPHYR_LINK */,
	6546 /* DR_AROUND_FLOWER */,
	6529 /* DR_BLOOD_HOWLING */,
	6527 /* DR_CRUEL_BITE */,
	6542 /* DR_CUTTING_WIND */,
	6545 /* DR_EARTH_FLOWER */,
	6532 /* DR_ENRAGE_RAPTOR */,
	6525 /* DR_ENRAGE_WOLF */,
	6534 /* DR_FLICKING_TONADO */,
	6528 /* DR_HUNGER */,
	6540 /* DR_ICE_CLOUD */,
	6539 /* DR_ICE_TOTEM */,
	6535 /* DR_LOW_FLIGHT */,
	6547 /* DR_NATURE_SHIELD */,
	6526 /* DR_NOMERCY_CLAW */,
	6536 /* DR_PREENING */,
	6533 /* DR_SHOOTING_FEATHER */,
	6544 /* DR_TRUTH_OF_EARTH */,
	6538 /* DR_TRUTH_OF_ICE */,
	6541 /* DR_TRUTH_OF_WIND */,
	6531 /* DR_WERERAPTOR */,
	6524 /* DR_WEREWOLF */,
	6543 /* DR_WIND_BOMB */,
	SK.IG_ATTACK_STANCE,
	SK.IG_CROSS_RAIN,
	SK.IG_GRAND_JUDGEMENT,
	SK.IG_GUARDIAN_SHIELD,
	SK.IG_GUARD_STANCE,
	SK.IG_HOLY_SHIELD,
	SK.IG_IMPERIAL_CROSS,
	SK.IG_IMPERIAL_PRESSURE,
	SK.IG_JUDGEMENT_CROSS,
	SK.IG_OVERSLASH,
	SK.IG_RADIANT_SPEAR,
	SK.IG_REBOUND_SHIELD,
	SK.IG_SHIELD_SHOOTING,
	SK.IG_ULTIMATE_SACRIFICE,
	6552 /* KR_CHOP_CHOP */,
	6551 /* KR_CLAW_WAVE */,
	6550 /* KR_DOUBLE_SLASH */,
	6569 /* KR_EARTH_DRILL */,
	6570 /* KR_EARTH_STAMP */,
	6558 /* KR_FEATHER_SPRINKLE */,
	6574 /* KR_GROUND_BLOOM */,
	6561 /* KR_ICE_PILLAR */,
	6562 /* KR_ICE_SPLASH */,
	6553 /* KR_IRON_HOWLING */,
	6549 /* KR_NASTY_SLASH */,
	6555 /* KR_SHARPEN_GUST */,
	6556 /* KR_SHARPEN_HAIL */,
	6567 /* KR_THUNDERING_CALL */,
	6568 /* KR_THUNDERING_CALL_S */,
	6563 /* KR_THUNDERING_FOCUS */,
	6564 /* KR_THUNDERING_FOCUS_S */,
	6565 /* KR_THUNDERING_ORB */,
	6566 /* KR_THUNDERING_ORB_S */,
	6557 /* KR_TYPHOON_WING */,
	6559 /* KR_WIND_VEIL */,
	SK.MT_ENERGY_CANNONADE,
	SK.MT_MIGHTY_SMASH,
	SK.MT_POWERFUL_SWING,
	SK.MT_RUSH_STRIKE,
	SK.MT_SPARK_BLASTER,
	SK.MT_TRIPLE_LASER,
	SK.NW_AUTO_FIRING_LAUNCHER,
	SK.NW_BASIC_GRENADE,
	SK.NW_GRENADES_DROPPING,
	SK.NW_GRENADE_FRAGMENT,
	SK.NW_HASTY_FIRE_IN_THE_HOLE,
	SK.NW_HIDDEN_CARD,
	SK.NW_INTENSIVE_AIM,
	SK.NW_MAGAZINE_FOR_ONE,
	SK.NW_MIDNIGHT_FALLEN,
	SK.NW_MISSION_BOMBARD,
	SK.NW_ONLY_ONE_BULLET,
	SK.NW_SPIRAL_SHOOTING,
	SK.NW_THE_VIGILANTE_AT_NIGHT,
	SK.NW_THE_VIGILANTE_AT_NIGHT_GUN_GATLING,
	SK.NW_THE_VIGILANTE_AT_NIGHT_GUN_SHOTGUN,
	SK.NW_WILD_FIRE,
	SK.NW_WILD_SHOT,
	SK.SH_BLESSING_OF_MYSTICAL_CREATURES,
	SK.SH_CHUL_HO_BATTERING,
	SK.SH_CHUL_HO_SONIC_CLAW,
	SK.SH_COLORS_OF_HYUN_ROK,
	SK.SH_HOGOGONG_STRIKE,
	SK.SH_HOWLING_OF_CHUL_HO,
	SK.SH_HYUN_ROKS_BREEZE,
	SK.SH_HYUN_ROK_CANNON,
	SK.SH_HYUN_ROK_SPIRIT_POWER,
	SK.SH_KI_SUL_RAMPAGE,
	SK.SH_KI_SUL_WATER_SPRAYING,
	SK.SH_MARINE_FESTIVAL_OF_KI_SUL,
	SK.SH_SANDY_FESTIVAL_OF_KI_SUL,
	SK.SH_TEMPORARY_COMMUNION,
	SK.SKE_ALL_IN_THE_SKY,
	SK.SKE_DAWN_BREAK,
	SK.SKE_ENCHANTING_SKY,
	SK.SKE_MIDNIGHT_KICK,
	SK.SKE_NOON_BLAST,
	SK.SKE_RISING_MOON,
	SK.SKE_RISING_SUN,
	SK.SKE_SKY_MOON,
	SK.SKE_SKY_SUN,
	SK.SKE_STAR_BURST,
	SK.SKE_STAR_CANNON,
	SK.SKE_STAR_LIGHT_KICK,
	SK.SKE_SUNSET_BLAST,
	SK.SKE_TWINKLING_GALAXY,
	SK.SOA_CIRCLE_OF_DIRECTIONS_AND_ELEMENTALS,
	SK.SOA_EXORCISM_OF_MALICIOUS_SOUL,
	SK.SOA_SOUL_GATHERING,
	SK.SOA_SOUL_OF_HEAVEN_AND_EARTH,
	SK.SOA_TALISMAN_OF_BLACK_TORTOISE,
	SK.SOA_TALISMAN_OF_BLUE_DRAGON,
	SK.SOA_TALISMAN_OF_FIVE_ELEMENTS,
	SK.SOA_TALISMAN_OF_FOUR_BEARING_GOD,
	SK.SOA_TALISMAN_OF_MAGICIAN,
	SK.SOA_TALISMAN_OF_PROTECTION,
	SK.SOA_TALISMAN_OF_RED_PHOENIX,
	SK.SOA_TALISMAN_OF_SOUL_STEALING,
	SK.SOA_TALISMAN_OF_WARRIOR,
	SK.SOA_TALISMAN_OF_WHITE_TIGER,
	SK.SOA_TOTEM_OF_TUTELARY,
	SK.SS_AKUMUKESU,
	SK.SS_ANKOKURYUUAKUMU,
	SK.SS_ANTENPOU,
	SK.SS_FOUR_CHARM,
	SK.SS_FUUMAKOUCHIKU,
	SK.SS_FUUMASHOUAKU,
	SK.SS_HITOUAKUMU,
	SK.SS_KAGEAKUMU,
	SK.SS_KAGEGARI,
	SK.SS_KAGEGISSEN,
	SK.SS_KAGENOMAI,
	SK.SS_KINRYUUHOU,
	SK.SS_KUNAIKAITEN,
	SK.SS_KUNAIKUSSETSU,
	SK.SS_KUNAIWAIKYOKU,
	SK.SS_RAIDENPOU,
	SK.SS_REIKETSUHOU,
	SK.SS_SEKIENHOU,
	SK.SS_SHINKIROU,
	SK.SS_TOKEDASU,
	SK.TR_AIN_RHAPSODY,
	SK.TR_GEF_NOCTURN,
	SK.TR_JAWAII_SERENADE,
	SK.TR_KVASIR_SONATA,
	SK.TR_METALIC_FURY,
	SK.TR_MYSTIC_SYMPHONY,
	SK.TR_PRON_MARCH,
	SK.TR_RHYTHMICAL_WAVE,
	SK.TR_RHYTHMSHOOTING,
	SK.TR_ROKI_CAPRICCIO,
	SK.TR_ROSEBLOSSOM,
	SK.TR_ROSEBLOSSOM_ATK,
	SK.WH_CALAMITYGALE,
	SK.WH_CRESCIVE_BOLT,
	SK.WH_GALESTORM,
	SK.WH_WILD_WALK
]);

/** AG_DESTRUCTIVE_HURRICANE and AG_STORM_CANNON: the bottom says EF_BeginSpell.wav as it starts */
const CAST_SOUND = {
	[SK.AG_DESTRUCTIVE_HURRICANE]: EF.EF_DESTRUCTIVE_HURRICANE_CAST_BOTTOM,
	[SK.AG_STORM_CANNON]: EF.EF_DESTRUCTIVE_HURRICANE_CAST_BOTTOM
};

/**
 * NC_ARMSCANNON's cast: the cannon turned by the caster's heading on screen (as Dragon Breath's),
 * its cast and bottom, on the caster for their own length
 */
function armsCannonCast(actor) {
	let angle = rt.g_modeMgr.GetGameMode().CameraDesiredYaw() + actor.render.angle;
	if (angle >= 360) {
		angle -= 360;
	}
	const up = breathDirection(angle, [
		EF.EF_NEW_ARMSCANNON_05_UP,
		EF.EF_NEW_ARMSCANNON_01_UP,
		EF.EF_NEW_ARMSCANNON_11_UP,
		EF.EF_NEW_ARMSCANNON_07_UP
	]);
	if (minimised()) {
		const min = {
			[EF.EF_NEW_ARMSCANNON_05_UP]: EF.EF_MINEFFECT_ARMSCANNON_05,
			[EF.EF_NEW_ARMSCANNON_01_UP]: EF.EF_MINEFFECT_ARMSCANNON_01,
			[EF.EF_NEW_ARMSCANNON_11_UP]: EF.EF_MINEFFECT_ARMSCANNON_11,
			[EF.EF_NEW_ARMSCANNON_07_UP]: EF.EF_MINEFFECT_ARMSCANNON_07
		};
		for (const id of [min[up], EF.EF_MINEFFECT_ARMSCANNON_CAST, EF.EF_MINEFFECT_ARMSCANNON_CAST_BOTTOM]) {
			spawnIdOn(actor, id);
		}
	} else {
		for (const id of [up, up + 1, EF.EF_NEW_ARMSCANNON_CAST, EF.EF_NEW_ARMSCANNON_CAST_BOTTOM]) {
			spawnIdOn(actor, id);
		}
	}
}

/** SO_DIAMONDDUST and SO_PSYCHIC_WAVE: on the target cell, for the cast time */
const CAST_ON_CELL = {
	[SK.SO_DIAMONDDUST]: [EF.EF_NEW_DIAMONDDUST_CAST, EF.EF_MINEFFECT_DIAMONDDUST_CAST],
	[SK.SO_PSYCHIC_WAVE]: [EF.EF_NEW_PSYCHICWAVE_CAST, EF.EF_MINEFFECT_PSYCHICWAVE_CAST],
	[SK.NPC_PSYCHIC_WAVE]: [EF.EF_NEW_PSYCHICWAVE_CAST, EF.EF_MINEFFECT_PSYCHICWAVE_CAST]
};

/**
 * The SkillEffect fields a handler draws instead (by skill id): the row's effect is the same file
 * without the turn. Each is left out only while the handler's first effect has a name to spawn.
 */
const REPLACED = {
	6508: { fields: ['effectId'], name: 'energy_cannonade' },
	6507: { fields: ['effectId'], name: 'powerful_swing' },
	5406: { fields: ['hitEffectId'], name: 'only_one_bullet_hit' },
	5491: { fields: ['effectId'], name: 'kinryuuhou' },
	5485: { fields: ['effectId'], name: 'kunaiwaikyoku' },
	5435: { fields: ['effectId'], name: 'chul_ho_sonic_claw' },
	5446: { fields: ['effectId'], name: 'hyun_rok_cannon' },
	5334: { fields: ['effectId'], name: 'crescivebolt' },
	6520: { fields: ['hitEffectId'], name: 'wild_walk_hit' },
	5291: { fields: ['effectId'], name: 'shadow_stab' },
	6502: { fields: ['effectId'], name: 'dragonic_pierce_bottom' },
	5454: { fields: ['effectId'], name: 'spiral_pierce_max' },
	// ReceiveNotifySkill draws the breath and its bomb, not the row's flame (EF_M05) or water
	2008: { fields: ['hitEffectId'], id: EF.EF_NEW_DRAGONBREATH_BOMB },
	// DK_DRAGONIC_AURA: ReceiveSkillUse's case (ON_SKILL_EFFECT) draws it, its sounds the effects' own
	5210: { fields: ['effectIdOnCaster'], id: EF.EF_DRAGONIC_AURA },
	5004: { fields: ['hitEffectId'], id: EF.EF_NEW_DRAGONBREATH_WATER_BOMB },
	// ReceiveNotifySkill puts the comet on each target only; its cast is LaunchSkillActorEffect's
	[SK.WL_COMET]: { fields: ['effectId', 'effectIdOnCaster'], id: EF.EF_NEW_COMET },
	[SK.SO_VARETYR_SPEAR]: { fields: ['beforeHitEffectId'], id: EF.EF_NEW_VARETYRSPEAR },
	// the cannon is ReceiveSkillUse's (from the caster toward the target), not the row's on the target
	[SK.GN_CARTCANNON]: { fields: ['effectId', 'effectIdOnCaster'], id: EF.EF_NEW_CART_CANNON },
	[SK.NC_ARMSCANNON]: { fields: ['effectIdOnCaster'], id: EF.EF_NEW_ARMSCANNON_CAST },
	[SK.WL_JACKFROST]: { fields: ['hitEffectId'], id: EF.EF_NEW_JACKFROST_00 },
	[SK.SR_FALLENEMPIRE]: { fields: ['effectId', 'hitEffectId'], id: EF.EF_NEW_FALLENEMPIRE },
	[SK.SR_HOWLINGOFLION]: { fields: ['effectIdOnCaster', 'hitEffectId'], id: EF.EF_NEW_HOWLINGOFLION_HIT },
	// Ray of Genesis's burst is PlayGroundSkillEffect's (on the ground skill packet), its hit ReceiveNotifySkill's
	[SK.LG_RAYOFGENESIS]: { fields: ['effectId', 'effectIdOnCaster', 'hitEffectId'], id: EF.EF_NEW_RAYOFGENESIS_HIT },
	// the client draws Metallic Sound's circle for the cast time, not on use
	[SK.WM_METALICSOUND]: { fields: ['effectId', 'hitEffectId'], id: EF.EF_NEW_METALLICSOUND_HIT }
};

/**
 * @param {number} skillId
 * @param {string} field SkillEffect field (effectId, effectIdOnCaster, beforeHitEffectId, hitEffectId)
 * @return {boolean} the client's handler draws that field's effect
 */
export function replacesField(skillId, field) {
	const entry = REPLACED[skillId];
	if (!entry) {
		// ZC_USE_SKILL draws a skill with a case of its own in ReceiveSkillUse (Skill/SkillUseEffect.js): the row's
		// effects on use, on the target and the caster, are that case's
		if (SKILL_USE.has(skillId) && (field === 'effectId' || field === 'effectIdOnCaster')) {
			return true;
		}
		// the client draws a skill with a CSkillAction class through its handlers only (GameObject.cpp's
		// damage falls back to the skill's hit effect when there is no class), a part ported by hand included
		return classReplaces(skillId, field);
	}
	if (!entry.fields.includes(field)) {
		return classReplaces(skillId, field);
	}
	return entry.name ? effectId(entry.name) >= 0 : effectLists.HasAllocator(entry.id);
}

// ---------------------------------------------------------------- the converted classes

/**
 * The methods of a CSkillAction class with its bases' (tests/reference/gen/SkillActionHandlers.gen.js, converted by cpp2js):
 * the first base's chain under the others', the class's own over all, as C++ resolves a virtual call
 */
const _classMethods = new Map();
function classMethods(cls) {
	let methods = _classMethods.get(cls);
	if (!methods) {
		const bases = SKILL_ACTION_BASES[cls] || [];
		methods = Object.assign(
			{},
			...bases.slice(1).reverse().map(classMethods),
			bases.length ? classMethods(bases[0]) : {},
			SkillActionMethods[cls] || {}
		);
		_classMethods.set(cls, methods);
	}
	return methods;
}

/**
 * @param {number} skillId
 * @param {string} method OnSkillEffect, OnSkillHit, OnSkillDamage, OnGroundSkillEffect, OnTargetSkillCast, OnGroundSkillCast
 * @return {object|null} the skill's action, if its class (or a base) overrides the method
 */
function classAction(skillId, method) {
	const cls = SKILL_ACTION_REGISTRY[skillId];
	if (!cls) {
		return null;
	}
	// CreateSkillAction: a new action for each call (SkillInfo.cpp's std::unique_ptr), so none keeps state
	const action = Object.create(classMethods(cls));
	return typeof action[method] === 'function' ? action : null;
}

/** the skills whose converted class has the method */
function classSkills(method) {
	return Object.keys(SKILL_ACTION_REGISTRY)
		.map(Number)
		.filter(skillId => classAction(skillId, method));
}

const _failed = new Set();

/** action[method](...args): a converted handler that throws (a client member the runtime lacks) is reported once */
function runClassAction(skillId, method, ...args) {
	const action = classAction(skillId, method);
	if (!action) {
		return false;
	}
	try {
		action[method](...args);
	} catch (error) {
		const key = skillId + ':' + method;
		if (!_failed.has(key)) {
			_failed.add(key);
			console.warn(`[SkillActions] ${SKILL_ACTION_REGISTRY[skillId]}::${method}`, error);
		}
	}
	return true;
}

/**
 * whether a converted class's handlers draw the field: the first named effect they spawn (its EffectId('...')),
 * to know whether ez2streffect.bson has it, an EF id's allocator, or true for a handler that spawns none
 */
function classEffectReady(skillId, methods) {
	// CreateSkillAction: any class takes the field over, its handler drawing nothing included (CSkillAction's
	// own are empty; GameObject.cpp draws the skill's follow effect only for a skill with no class)
	const action = classAction(skillId, methods[0]) || classAction(skillId, methods[1]);
	if (!action) {
		return methods[0] === 'OnSkillDamage' && !!SKILL_ACTION_REGISTRY[skillId];
	}
	for (const method of methods) {
		if (typeof action[method] !== 'function') {
			continue;
		}
		const source = action[method].toString();
		// EffectId('name') or EffectId(cond ? 'a' : 'b'): that name; std::format or a variable: the table
		const name = source.match(/EffectId\(([\w$.]*formatBraces\()?\(?'([^']+)'/);
		if (name && !name[1]) {
			return effectId(name[2]) >= 0;
		}
		if (/EffectId\(/.test(source)) {
			return rt.g_ez2strEffectMgr.EffectIds().length > 0;
		}
		const id = source.match(/\bEF\.(EF_\w+)/);
		if (id && EF[id[1]] !== undefined) {
			return effectLists.HasAllocator(EF[id[1]]);
		}
	}
	// the handler draws no effect of its own there (an empty override)
	return true;
}

/**
 * the SkillEffect fields a converted class's handlers draw instead: OnSkillEffect the effects on use (effectId,
 * effectIdOnCaster, beforeHitEffectId), OnSkillHit / OnSkillDamage the hit (hitEffectId)
 */
function classReplaces(skillId, field) {
	if (field === 'hitEffectId') {
		return classEffectReady(skillId, ['OnSkillDamage', 'OnSkillHit']);
	}
	return classEffectReady(skillId, ['OnSkillEffect', 'OnTargetSkillCast']);
}

/** @return {object|null} the entity's effect actor */
function actorOf(entity) {
	return entity ? actorFor(entity) : null;
}

/**
 * CGameMode::ReceiveSkillUse's effect switch (GameModePackets.cpp), after its `if (!result) return;`: a case of its own
 * (Skill/SkillUseEffect.js), else the default's LaunchLuaSkillEffect (SkillEffectInfoList.lub's source effects:
 * Espa's dark smoke) and CSkillActionMgr::OnSkillEffect
 *
 * @param {number} skillId
 * @param {number} level
 * @param {Entity|null} srcEntity
 * @param {Entity|null} dstEntity
 * @param {number} targetAid
 */
export function receiveSkillUse(skillId, level, srcEntity, dstEntity, targetAid = 0) {
	if (!SKILL_USE.has(skillId)) {
		rt.g_session.LaunchLuaSkillEffect(skillId, level, actorOf(srcEntity), actorOf(dstEntity));
	}
	if (HANDLED.effect.includes(skillId)) {
		onSkillEffect(skillId, level, srcEntity, dstEntity, targetAid);
	}
}

/**
 * CSkillActionMgr::OnSkillEffect
 *
 * @param {number} skillId
 * @param {number} level
 * @param {Entity|null} srcEntity
 * @param {Entity|null} dstEntity
 * @return {boolean} a handler ran
 */
export function onSkillEffect(skillId, level, srcEntity, dstEntity, targetAid = 0) {
	const handler = ON_SKILL_EFFECT[skillId];
	// ReceiveSkillUse's switch runs without a source actor too (srcAID 0: rAthena's clif_skill_nodamage with no
	// source, Mediale Votum's heal ticks); its cases check the source themselves. CSkillActionMgr's need one
	if (!handler && SKILL_USE.has(skillId)) {
		return skillUseEffect(skillId, level, srcEntity, dstEntity, targetAid);
	}
	if (!srcEntity) {
		return false;
	}
	if (!handler) {
		return runClassAction(skillId, 'OnSkillEffect', level, actorOf(srcEntity), actorOf(dstEntity));
	}
	handler(level, actorOf(srcEntity), actorOf(dstEntity), srcEntity);
	return true;
}

/**
 * CSkillActionMgr's questions about a skill's motion (SkillInfo.cpp): each asks the skill's CSkillAction class,
 * false without one or when the class does not override it
 */
export const skillActionMgr = {};
for (const method of [
	'IsSkillWithoutMotion',
	'KeepSkillAttackMotion',
	'KeepSkillAttackSpeed',
	'SuppressAttackSkillArrow',
	'SuppressSupportSkillArrow',
	'UseGroundSkillLastFrame'
]) {
	skillActionMgr[method] = (skillId, ...args) => {
		const action = classAction(skillId, method);
		return action ? !!action[method](...args) : false;
	};
}
/**
 * CSkillActionMgr::GetSkillCastMotion / GetSkillAttackMotion (SkillInfo.cpp), for GetSkillActionInfo2: the pair
 * {has a class, its motion}; a class that does not override the method gives CSkillAction's 8 or 7
 */
for (const [method, base] of [
	['GetSkillCastMotion', 8],
	['GetSkillAttackMotion', 7]
]) {
	skillActionMgr[method] = skillId => {
		if (!SKILL_ACTION_REGISTRY[skillId]) {
			return { first: false, second: base };
		}
		const action = classAction(skillId, method);
		return { first: true, second: action ? action[method]() | 0 : base };
	};
}
/**
 * CSkillActionMgr::OnGroundSkillEffect (ReceiveNotifyGroundSkill's default): the skill's class on the cell's centre
 * (CellWorldPosition), with the caster's actor
 */
skillActionMgr.OnGroundSkillEffect = (skillId, column, row, level, actor) => {
	const x = rt.CellCenterX(column);
	const z = rt.CellCenterZ(row);
	const position = vec3(x, rt.g_modeMgr.GetGameMode().scene.terrain.Height(x, z), z);
	const handler = ON_GROUND_SKILL_EFFECT[skillId];
	if (handler) {
		handler(position, level, actor);
		return true;
	}
	return runClassAction(skillId, 'OnGroundSkillEffect', position, level, actor);
};

// the client's one manager (g_skillActionMgr) answers these too; its status side is EfstActions.js's
Object.assign(rt.g_skillActionMgr, skillActionMgr);

// CGameMode::LaunchTargetEffect (WorldObjects.cpp), converted with ReceiveSkillUse's cases: on the runtime's game
// mode, for PlaySkillEffect too
rt.g_modeMgr.GetGameMode().LaunchTargetEffect = SkillUseEffectMethods.LaunchTargetEffect;

/** the cases of ReceiveSkillUse's effect switch, hand-written (Skill/SkillUseEffect.js) */
const SKILL_USE = new Set(SKILL_USE_EFFECT_IDS);

/**
 * CGameMode::ReceiveSkillUse's effect switch, a case of its own (after the actors are found and turned)
 *
 * @return {boolean} the case ran
 */
function skillUseEffect(skillId, level, srcEntity, dstEntity, targetAid) {
	const source = actorOf(srcEntity);
	const target = actorOf(dstEntity);
	const effectLevel = level < 1 ? 1 : level > 10 ? 10 : level;
	const sourceAid = source ? source.render.accountId : 0;
	const aid = target ? target.render.accountId : targetAid >>> 0;
	const mode = rt.g_modeMgr.GetGameMode();
	// CGameMode::LaunchTargetEffect (WorldObjects.cpp), converted with the cases
	if (!mode.LaunchTargetEffect) {
		mode.LaunchTargetEffect = SkillUseEffectMethods.LaunchTargetEffect;
	}
	try {
		SkillUseEffectMethods.SkillUseEffect.call(mode, skillId, level, effectLevel, sourceAid, aid, source, target);
	} catch (error) {
		// a case that reads the target without checking it (the elementals' summoner) when it is out of sight
		console.warn('[SkillActions] skill use effect', skillId, error);
		return false;
	}
	return true;
}

/** CSkillActionMgr::OnSkillHit */
export function onSkillHit(skillId, srcEntity, dstEntity) {
	const handler = ON_SKILL_HIT[skillId];
	if (!srcEntity) {
		return false;
	}
	if (!handler) {
		return runClassAction(skillId, 'OnSkillHit', actorOf(srcEntity), actorOf(dstEntity), null);
	}
	handler(actorOf(srcEntity), actorOf(dstEntity), srcEntity);
	return true;
}

/**
 * CGameMode::ReceiveNotifySkill's switch, for a target in view
 *
 * @param {number} skillId
 * @param {number} level
 * @param {Entity|null} srcEntity
 * @param {Entity|null} dstEntity
 * @return {boolean} a case ran
 */
export function onNotifySkill(skillId, level, srcEntity, dstEntity) {
	if (!dstEntity) {
		return false;
	}
	if (!NOTIFY.has(skillId)) {
		return false;
	}
	try {
		NotifySkillEffectMethods.NotifySkillEffect.call(
			rt.g_modeMgr.GetGameMode(),
			skillId,
			level,
			actorOf(srcEntity),
			actorOf(dstEntity)
		);
	} catch (error) {
		console.warn('[SkillActions] notify skill', skillId, error);
		return false;
	}
	return true;
}

/** ReceiveNotifySkill's switches, hand-written (Skill/NotifySkillEffect.js): the skills with a case there */
const NOTIFY = new Set(NOTIFY_SKILL_EFFECT_IDS);

/** CSkillActionMgr::OnSkillDamage */
export function onSkillDamage(skillId, srcEntity, dstEntity, hitIndex = 0) {
	const handler = ON_SKILL_DAMAGE[skillId];
	if (!srcEntity || !dstEntity) {
		return false;
	}
	if (!handler) {
		return runClassAction(skillId, 'OnSkillDamage', actorOf(srcEntity), actorOf(dstEntity), hitIndex);
	}
	handler(actorOf(srcEntity), actorOf(dstEntity), hitIndex);
	return true;
}

/**
 * CSkillActionMgr::OnGroundSkillEffect: the cell's centre on the ground (CGameMode::CellCenter)
 *
 * @param {number} skillId
 * @param {number} x cell
 * @param {number} y cell
 * @param {number} height the cell's height (roBrowser units, up)
 * @param {number} level
 * @param {Entity|null} srcEntity
 */
export function onGroundSkillEffect(skillId, x, y, height, level, srcEntity) {
	const handler = ON_GROUND_SKILL_EFFECT[skillId];
	if (!srcEntity) {
		return false;
	}
	const point = toClientUnits([x, y, height]);
	if (!handler) {
		return runClassAction(
			skillId,
			'OnGroundSkillEffect',
			vec3(point.x, point.y, point.z),
			level,
			actorOf(srcEntity)
		);
	}
	handler(vec3(point.x, point.y, point.z), level, actorOf(srcEntity));
	return true;
}

/**
 * CSkillActionMgr::OnGroundSkillCast, which LaunchSkillCastEffect calls first for every cast (ZC_USESKILL_ACK)
 * with the cast's target actor (none for a cell) and the cell's point (CellWorldPosition): Glacier Shard's mark
 * on its target for the cast time
 *
 * @param {number} skillId
 * @param {number} delay cast time, ms
 * @param {Entity|null} dstEntity the target, null for a cast on a cell
 * @param {Array<number>} cell [x, y, height] of the packet's cell
 * @return {boolean} a handler ran
 */
export function onGroundSkillCast(skillId, delay, dstEntity, cell) {
	const point = toClientUnits(cell);
	return runClassAction(skillId, 'OnGroundSkillCast', delay, actorOf(dstEntity), vec3(point.x, point.y, point.z));
}

/**
 * CEfstAction_AnimalForm::ApplyAnimalForm / ResetAnimalForm: the form a status puts the actor in.
 * The form's sprite (SetSprJob) is not ported: roBrowser draws the job it is sent.
 *
 * @param {Entity} entity
 * @param {number} status EFST id
 * @param {boolean} on
 */
export function applyAnimalForm(entity, status, on) {
	if (!entity || (status !== EFST_WEREWOLF && status !== EFST_WERERAPTOR)) {
		return;
	}
	entity.shapeShift = on ? (status === EFST_WEREWOLF ? SHAPESHIFT_WEREWOLF : SHAPESHIFT_WERERAPTOR) : SHAPESHIFT_NONE;
}

/**
 * A status's ez2streffect.bson effect on the actor, as the client's CEfstAction classes draw them
 * (CEfstAction_VIGOR::OnEfstBegin: g_effectMgr->Spawn(actor, EffectId(name))). An endless (infinite)
 * one is retained, so a status sent again finds the running one instead of starting another.
 *
 * @param {Entity} entity
 * @param {string} name the bson name
 * @return {boolean} the client effect manager knows the name
 */
export function spawnStatusEffect(entity, name) {
	const id = effectId(name);
	if (!entity || id < 0) {
		return false;
	}
	const actor = actorOf(entity);
	rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0, 0, 0), 0, -1, 0, 0);
	return true;
}

/** OnEfstEnd: g_effectMgr->Retire(actor, EffectId(name)) */
export function retireStatusEffect(entity, name) {
	const id = effectId(name);
	if (!entity || id < 0) {
		return false;
	}
	rt.g_effectMgr.Retire(actorOf(entity).render.accountId, id);
	return true;
}

// CGameMode::UpdateActorSpiritCount: the jobs whose spirit count is not spirit spheres (JobId.h)
const JT_DRAGON_KNIGHTS = [4252, 4265, 4280]; // JT_DRAGON_KNIGHT, _RIDING, _CHICKEN
const JT_ABYSS_CHASER = 4260;
const JT_COIN_JOBS = [4215, 4229, 4306]; // JT_REBELLION, JT_REBELLION_B, JT_NIGHT_WATCH

/**
 * CGameMode::UpdateActorSpiritCount (ZC_SPIRITS) for the jobs whose count is a CEffect of their own:
 * the Dragon Knight's servant weapons (CServantWeaponNewEffect, a weapon added per count, shot away
 * when the count drops), the Abyss Chaser's From the Abyss (its level) and the Rebellion/Night Watch
 * coins (CRichsCoinEffect). The other jobs draw spirit spheres (EF_CHOOKGI…), left to the caller.
 *
 * @param {Entity} entity
 * @param {number} count
 * @return {boolean} the job is one of these, its count drawn here
 */
export function updateSpiritCount(entity, count) {
	const job = entity && entity._job;
	const knight = JT_DRAGON_KNIGHTS.includes(job);
	const coins = JT_COIN_JOBS.includes(job);
	if (!knight && !coins && job !== JT_ABYSS_CHASER) {
		return false;
	}
	const actor = actorOf(entity);
	const aid = actor.render.accountId;
	count = (count << 16) >> 16; // std::int16_t
	if (job === JT_ABYSS_CHASER && count === 0) {
		rt.g_effectMgr.Retire(aid, EF.EF_FROM_THE_ABYSS_EFFECT);
		return true;
	}
	if (coins) {
		rt.g_effectMgr.Retire(aid, EF.EF_RL_B_TRAP);
		if (count === 0) {
			return true;
		}
	}
	// IsHiding (state bit 1) or IsCloaking (bit 2)
	if ((entity._effectState | 0) & 0x6) {
		if (knight) {
			const weapons = rt.g_effectMgr.Find(aid, EF.EF_DK_SERVANTWEAPON);
			if (weapons) {
				effectLists.Retire(weapons);
			}
			return true;
		}
		if (job === JT_ABYSS_CHASER) {
			rt.g_effectMgr.Retire(aid, EF.EF_FROM_THE_ABYSS_EFFECT);
		}
	}
	if (knight) {
		const weapons = rt.g_effectMgr.Spawn(aid, EF.EF_DK_SERVANTWEAPON, 0, 0, 0, 0, -1, 0, 0);
		if (!weapons) {
			return true;
		}
		const current = weapons.emitters.length;
		for (let index = current; index < count; index++) {
			weapons.AddWeapon();
		}
		for (let index = count; index < current; index++) {
			weapons.Shoot(5202);
		}
		return true;
	}
	if (coins) {
		const effect = rt.g_effectMgr.Spawn(aid, EF.EF_RL_B_TRAP, vcopy(actor.render.position), 0, -1, 0, 0);
		if (effect) {
			effect.coinCount = count;
			effect.Open();
		}
		return true;
	}
	const abyss =
		rt.g_effectMgr.Find(aid, EF.EF_FROM_THE_ABYSS_EFFECT) ||
		rt.g_effectMgr.Spawn(aid, EF.EF_FROM_THE_ABYSS_EFFECT, 0, 0, 0, 0, -1, 0, 0);
	if (abyss) {
		abyss.SetLevel(count);
	}
	return true;
}

/**
 * LaunchSkillActorEffect (CGameMode::NotifySkillCasting, for a cast with a cast time): the skill's own
 * effects on the caster, or on the target cell, for the cast time
 *
 * @param {number} skillId
 * @param {number} delay cast time, ms
 * @param {Entity} srcEntity
 * @param {Array<number>} [cell] the target cell [x, y, height], for the ground skills
 * @return {boolean} the skill has its own cast effects
 */
export function onSkillCast(skillId, delay, srcEntity, cell) {
	const actor = actorOf(srcEntity);
	if (!actor || !delay) {
		return false;
	}
	if (skillId === SK.NC_ARMSCANNON) {
		armsCannonCast(actor);
		return true;
	}
	if (skillId === SK.CD_COMPETENTIA) {
		// CCompetentia at the caster's position (its particles scattered around it there), unless effects are
		// minimised; the client's ground scope (CGroundScope) is a targeting overlay, left out
		if (!minimised()) {
			const effect = rt.g_effectMgr.Spawn(
				actor.render.accountId,
				EF.EF_COMPETENTIA_EFFECT,
				vcopy(actor.render.position),
				0,
				-1,
				0,
				0
			);
			if (effect) {
				effect.SetLifeTime(delay);
			}
		}
		return true;
	}
	if (CAST_ON_CELL[skillId]) {
		if (!cell) {
			return false;
		}
		const id = CAST_ON_CELL[skillId][minimised() ? 1 : 0];
		const effect = rt.g_effectMgr.Spawn(0, id, toClientUnits(cell), 0, -1, 0, 0);
		if (effect) {
			effect.SetLifeTime(delay);
		}
		return true;
	}
	let cases = ON_SKILL_CAST[skillId];
	if (!cases) {
		// the default case: the skill's CSkillAction if it has one, else the default maps
		if (SKILL_ACTION_IDS.has(skillId)) {
			return classSkillCast(skillId, delay, actor, srcEntity);
		}
		cases = CAST_DEFAULT_MAP[skillId];
		if (!cases) {
			return false;
		}
	}
	const ids = (minimised() && cases[1]) || cases[0];
	for (const cast of ids) {
		const effect = spawnIdOn(actor, cast.id, cast.delay);
		if (!effect) {
			continue;
		}
		if (cast.life === 'frames') {
			effect.effectLifetime = delay;
		} else if (cast.life !== false) {
			effect.SetLifeTime(delay + cast.life);
		}
		if (CAST_SOUND[skillId] === cast.id && typeof effect.AddEvent === 'function') {
			effect.AddEvent(0, 'effect\\EF_BeginSpell.wav', 0, 0);
		}
	}
	return true;
}

/** AM_SET_DURATION: how many frames a launched CRagEffect lasts */
const AM_SET_DURATION = 80;

/** CSkillAction*::OnSkillCast's steps (CLASS_SKILL_CAST) on the caster, for a cast of delay ms */
function classSkillCast(skillId, delay, actor, entity) {
	const steps = CLASS_SKILL_CAST[skillId];
	if (!steps) {
		return false;
	}
	for (const [kind, what, extra] of steps) {
		if (kind === 'guard') {
			if (!inForm(entity, SHAPESHIFT_WERERAPTOR)) {
				return true;
			}
		} else if (kind === 'launch') {
			// EffectActor::LaunchEffect(id, delay / 16): the CRagEffect, then AM_SET_DURATION
			const effect = actor.LaunchEffect(what, vec3(0, 0, 0), 0);
			if (effect && extra && effect.SendMsg) {
				effect.SendMsg(null, AM_SET_DURATION, 0, toInt(delay / 16), 0, 0, 0, 0);
			}
		} else if (kind === 'spawn') {
			const effect = typeof what === 'string' ? spawnOn(actor, what) : spawnIdOn(actor, what);
			if (effect && extra !== null) {
				effect.SetLifeTime(delay + extra);
			}
		} else if (kind === 'sound') {
			rt.g_soundMgr.PlayWave(what, 0, 0, 0, 250, 40, 1.0, 0);
		}
	}
	return true;
}

/** EF_LOCKON (0x3C): the lock-on circle LaunchSkillCastEffect puts on a skill's target (AM_MAKE_MAGIC_TARGET) */
export const EF_LOCKON = 0x3c;

/** the magic targets LaunchSkillCastEffect makes (AM_DELETE_MAGIC_TARGET removes the one there is) */
export const MAGIC_TARGET_IDS = [EF_LOCKON, EF.EF_NEW_JACKFROST_ART];

/**
 * LaunchSkillCastEffect for a cast on an actor other than the caster: its effects on the target for the
 * cast time, and the CRagEffect it makes the target's magic target (AM_MAKE_MAGIC_TARGET, 0 for none)
 *
 * @param {number} skillId
 * @param {number} delay cast time, ms
 * @param {Entity|null} srcEntity
 * @param {Entity} dstEntity
 * @return {number} the magic target's effect id, 0 for none
 */
export function onTargetSkillCast(skillId, delay, srcEntity, dstEntity) {
	const target = actorOf(dstEntity);
	if (!target) {
		return EF_LOCKON;
	}
	// CSkillActionMgr::OnTargetSkillCast: the skill's own effect on the target (Only One Bullet, All in the Sky)
	runClassAction(skillId, 'OnTargetSkillCast', actorOf(srcEntity), target, delay);
	const lasting = (id, life) => {
		const effect = spawnIdOn(target, id);
		if (effect) {
			effect.SetLifeTime(life);
		}
	};
	switch (skillId) {
		case SK.CD_FRAMEN:
			lasting(EF.EF_NEW_PRAMEN_CAST, delay);
			return 0;
		case SK.WL_SOULEXPANSION: {
			// the loop outlasts the cast by the target's motion: render.speed * 150 + 200 ms
			const life = toInt(Math.fround(Math.fround(renderSpeed(target) * 150) + 200)) + delay;
			lasting(EF.EF_NEW_SOULEXPANSION_LOOP, life);
			lasting(EF.EF_NEW_SOULEXPANSION_LOOP_BOTTOM, life);
			return EF_LOCKON;
		}
		case SK.WL_JACKFROST:
			return EF.EF_NEW_JACKFROST_ART;
		case SK.WL_CHAINLIGHTNING:
			spawnIdOn(target, EF.EF_NEW_CHAINLIGHTNING_LOCKON);
			return 0;
		case SK.RA_AIMEDBOLT:
			lasting(EF.EF_NEW_AIMEDBOLT_TARGET_LOOP, delay);
			return 0;
		default:
			return EF_LOCKON;
	}
}

/**
 * The skill's cast effects are LaunchSkillActorEffect's, drawn during the cast (onSkillCast): its rows'
 * "_cast" effects on use and its beginCastEffectId are left out, while its first effect can be spawned
 *
 * @param {number} skillId
 * @return {boolean}
 */
export function drawsCastEffects(skillId) {
	let id;
	if (skillId === SK.NC_ARMSCANNON) {
		id = EF.EF_NEW_ARMSCANNON_CAST;
	} else if (CAST_ON_CELL[skillId]) {
		id = CAST_ON_CELL[skillId][0];
	} else if (ON_SKILL_CAST[skillId]) {
		id = ON_SKILL_CAST[skillId][0][0].id;
	} else if (SKILL_ACTION_IDS.has(skillId)) {
		const steps = CLASS_SKILL_CAST[skillId];
		const first = steps && steps.find(step => step[0] === 'spawn' || step[0] === 'launch');
		if (!first) {
			return false;
		}
		if (first[0] === 'launch') {
			return true;
		}
		return typeof first[1] === 'string' ? effectId(first[1]) >= 0 : effectLists.HasAllocator(first[1]);
	} else if (CAST_DEFAULT_MAP[skillId]) {
		id = CAST_DEFAULT_MAP[skillId][0][0].id;
	} else {
		return false;
	}
	return effectLists.HasAllocator(id);
}

/** the handled skill ids, by hook (tests) */
export const HANDLED = {
	effect: [
		...new Set([
			...Object.keys(ON_SKILL_EFFECT).map(Number),
			...SKILL_USE_EFFECT_IDS,
			...classSkills('OnSkillEffect')
		])
	],
	hit: [...new Set([...Object.keys(ON_SKILL_HIT).map(Number), ...classSkills('OnSkillHit')])],
	damage: [...new Set([...Object.keys(ON_SKILL_DAMAGE).map(Number), ...classSkills('OnSkillDamage')])],
	ground: [...new Set([...Object.keys(ON_GROUND_SKILL_EFFECT).map(Number), ...classSkills('OnGroundSkillEffect')])],
	groundCast: classSkills('OnGroundSkillCast'),
	notify: [...NOTIFY],
	cast: [
		...Object.keys(ON_SKILL_CAST).map(Number),
		SK.NC_ARMSCANNON,
		SK.CD_COMPETENTIA,
		...Object.keys(CAST_ON_CELL).map(Number),
		...Object.keys(CLASS_SKILL_CAST).map(Number),
		...Object.keys(CAST_DEFAULT_MAP).map(Number)
	]
};
