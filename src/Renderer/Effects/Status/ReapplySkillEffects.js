/**
 * Renderer/Effects/Status/ReapplySkillEffects.js
 *
 * Reapplying the player's skill effects on each map: the effects of the player's
 * statuses launched again, the darkness and level aura set again, a status with no case of
 * its own given to its efst action.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the client.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import SkillList from 'UI/Components/SkillList/SkillList.js';
import { toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { EFST } from './StatusIds.js';
import {
	AM_SETPOS,
	AM_CHANGE_COLOR,
	AM_MAKE_LASSITUDE_EFFECT,
	AM_MAKE_MISFORTUNE_EFFECT,
	AM_MAKE_DEEPSILENCE_EFFECT,
	TT_MIN_EFFECT_ON_OFF,
	launch,
	deleteEffect,
	deleteAll,
	deleteOne,
	launchTinted,
	spawn,
	retire,
	playAt,
	SOUND_CASTING,
	SOUND_WIND_RELEASE,
	immunePropertyEffect,
	rollingCutterCount
} from './ActorEffects.js';
import { findTetraBall, addTetraBall } from './EffectStates.js';

/** the skills the darkness of Devil reads the level of: SG_DEVIL, and SJ_PURIFY, which makes it level 5 */
const SKID_SG_DEVIL = 0x1b9;
const SKID_SJ_PURIFY = 0xa1d;

/**
 * The level the player has of a skill: reads from CSession's skill bundle if present, otherwise from
 * roBrowser's SkillList UI model (getSkillById). Returns 0 when not learned or unavailable, so map
 * loading never throws on a missing skill bundle.
 *
 * @param {number} skillId
 * @return {number}
 */
function sessionSkillLevel(skillId) {
	const bundle = rt.g_session && rt.g_session.m_skillBundle;
	if (bundle && typeof bundle.Lookup === 'function') {
		const skill = bundle.Lookup(skillId);
		return (skill && skill.level) | 0;
	}
	const ui = SkillList && typeof SkillList.getUI === 'function' ? SkillList.getUI() : null;
	if (ui && typeof ui.getSkillById === 'function') {
		const skill = ui.getSkillById(skillId);
		return (skill && skill.level) | 0;
	}
	return 0;
}

/** WID_DEBUFFREMOVEWND (EFST_BLOCK) */
const WID_DEBUFFREMOVEWND = 10032;

/** The render object's ST_SU_HIDE */
const ST_SU_HIDE = 48;

/** the stacked effects' statuses, sent to the player's AM_STATUS_CHANGE again */
const STACKED = new Set([
	EFST.HAT_EFFECT,
	EFST.MOONSTAR,
	EFST.STRANGELIGHTS,
	EFST.SUPER_STAR,
	EFST.DECORATION_OF_MUSIC,
	EFST.FLOWERSMOKE,
	EFST.FSTONE,
	EFST.QSCARABA,
	EFST.LJOSALFAR,
	EFST.HAPPINESS_STAR,
	EFST.MAPLE_FALLS,
	EFST.MERMAID_LONGING,
	EFST.MAGICAL_FEATHER,
	EFST.TIME_ACCESSORY
]);

/** the case of each status: handler(player, value1, value2, value3, type, tetraBall) */
const REAPPLY = new Map();

function reapply(types, handler) {
	for (const type of [].concat(types)) {
		REAPPLY.set(type, handler);
	}
}

function table(entries, makeHandler) {
	for (const [type, value] of Object.entries(entries)) {
		reapply(Number(type), makeHandler(value));
	}
}

// body effects launched again (on top of what is there)
table(
	{
		[EFST.EXPLOSIONSPIRITS]: [EF.EF_GUMGANG],
		[EFST.STEELBODY]: [EF.EF_STEELBODY, EF.EF_SU_STOOP],
		[EFST.DBARRIER]: [EF.EF_STEELBODY, EF.EF_SU_STOOP],
		[EFST.SG_SUN_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.SG_MOON_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.SG_STAR_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.DAURA]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.ASSUMPTIO]: [EF.EF_ASSUMPTIO],
		[EFST.ASSUMPTIO2]: [EF.EF_ASSUMPTIO],
		[EFST.ASSUMPTIO_BUFF]: [EF.EF_ASSUMPTIO],
		[EFST.KAITE]: [EF.EF_REFLECTBODY],
		[EFST.AURABLADE]: [EF.EF_AURABLADE2],
		[EFST.BERSERK]: [EF.EF_REDBODY],
		[EFST.LKCONCENTRATION]: [EF.EF_LKCONCENTRATION],
		[EFST.MAGICPOWER]: [EF.EF_LIGHTBLADE],
		[EFST.MOON]: [EF.EF_SPHEREWIND2],
		[EFST.PROPERTYUNDEAD]: [EF.EF_UNDEADBODY],
		[EFST.DA_CONTRACT]: [EF.EF_M04],
		[EFST.ORATIO]: [EF.EF_ORATIO],
		[EFST.BLOOD_SUCKER]: [EF.EF_REDBODY],
		[EFST.VENOMIMPRESS]: [EF.EF_VENOMIMPRESS],
		[EFST.FROSTMISTY]: [EF.EF_FROSTMISTY],
		[EFST.COLD]: [EF.EF_COLDSTATUS],
		[EFST.CAMOUFLAGE]: [EF.EF_CLOAKING2],
		[EFST.SHADOWFORM]: [EF.EF_CLOAKING3],
		[EFST.STEALTHFIELD]: [EF.EF_CLOAKING2],
		[EFST.CRYSTAL]: [EF.EF_CRYSTAL_BLUE]
	},
	ids => player => {
		for (const id of ids) {
			launch(player, id);
		}
	}
);

// the afterimages, tinted (AM_SETCOUNT), launched again
table(
	{
		[EFST.TWOHANDQUICKEN]: [EF.EF_MAKEBLUR, EF.EF_TWOHANDQUICKEN],
		[EFST.ONEHANDQUICKEN]: [EF.EF_MAKEBLUR, EF.EF_TWOHANDQUICKEN],
		[EFST.NJ_BUNSINJYUTSU]: [EF.EF_BUNSINJYUTSU, EF.EF_BUNSINJYUTSU],
		[EFST.OVERTHRUST]: [EF.EF_MAKEBLUR, EF.EF_OVERTHRUST],
		[EFST.OVERTHRUSTMAX]: [EF.EF_MAKEBLUR, EF.EF_OVERTHRUST],
		[EFST.ENERGYCOAT]: [EF.EF_MAKEBLUR, EF.EF_ENERGYCOAT],
		[EFST.SPEARQUICKEN]: [EF.EF_MAKEBLUR, EF.EF_SPEARQUICKEN]
	},
	([id, colorId]) =>
		player =>
			launchTinted(player, id, colorId)
);

// deleted first, then launched again; the player's own deletes for the newer statuses (AM_DELETE_EFFECT from itself)
table(
	{
		[EFST.TELEKINESIS_INTENSE]: { id: EF.EF_WL_TELEKINESIS_INTENSE, own: true },
		[EFST.WIDEWEB]: { id: EF.EF_BOTTOM_SPIDER, own: true },
		[EFST.BURNT]: { id: EF.EF_NPC_BURNT, own: true },
		[EFST.CHILL]: { id: EF.EF_NPC_CHILL, own: true },
		[EFST.OFFERTORIUM]: { id: EF.EF_AB_OFFERTORIUM_RING, own: true },
		[EFST.ZANGETSU]: { id: EF.EF_BLUELIGHTBODY, own: true },
		[EFST.KAGEMUSYA]: { id: EF.EF_KAGEMUSYA },
		[EFST.DARKCROW]: { id: EF.EF_GC_DARKCROW, count: 3 }
	},
	({ id, own, count = 1 }) =>
		player => {
			deleteAll(player, id, own ? player : null);
			for (let n = 0; n < count; n++) {
				launch(player, id);
			}
		}
);

table(
	{
		[EFST.STRIKING]: EF.EF_MAKEHALLU2,
		[EFST.HALLUCINATIONWALK]: EF.EF_MAKEHALLU,
		[EFST.NPC_HALLUCINATIONWALK]: EF.EF_MAKEHALLU
	},
	id => player => {
		deleteAll(player, id);
		launchTinted(player, id, id);
	}
);

reapply(EFST.DUPLELIGHT, player => {
	deleteAll(player, EF.EF_CHOOKGI_N);
	const effect = launch(player, EF.EF_CHOOKGI_N);
	if (effect) {
		effect.SendMsg(null, AM_SETPOS, 0, vec3(2.0, 0.0, 0.0), 0, 0, 0, 0);
	}
});

// one deleted if there, then launched again
table(
	{
		[EFST.MELODYOFSINK]: EF.EF_LEXDIVINA,
		[EFST.BEYOND_OF_WARCRY]: EF.EF_STASIS,
		[EFST.SATURDAY_NIGHT_FEVER]: EF.EF_ENERVATION7
	},
	id => player => {
		deleteOne(player, id);
		launch(player, id);
	}
);

// launched unless there
table(
	{
		[EFST.HELLS_PLANT_ARMOR]: EF.EF_POK_MAGIC,
		[EFST.CLOUD_POISON]: EF.EF_CLOUD_POISON_BODY,
		[EFST.SPORE_EXPLOSION_DEBUFF]: EF.EF_SPORE_EXPLOSION_DEBUFF_BODY
	},
	id => player => {
		if (!player.HasId(id)) {
			launch(player, id);
		}
	}
);

// the player's screen darkened again
reapply(EFST.SKE, () => rt.g_weatherEffect.StartDarken());
reapply([EFST.SOULLINK, EFST.SOULSHADOW, EFST.SOULFAIRY, EFST.SOULFALCON, EFST.SOULGOLEM], player => {
	rt.g_weatherEffect.StartDarken();
	launch(player, EF.EF_ASURABODY);
});

reapply(EFST.MANHOLE, player => {
	playAt('effect\\manhole.wav');
	launch(player, EF.EF_MANHOLE);
});

// Devil: the darkness of the skill's level (5 with its upgrade learned)
reapply(EFST.DEVIL1, player => {
	let level = sessionSkillLevel(SKID_SG_DEVIL);
	if (level > 0) {
		if (sessionSkillLevel(SKID_SJ_PURIFY) > 0) {
			level = 5;
		}
		const effectId = level + EF.EF_DEVIL1 - 1;
		if (!player.HasId(effectId)) {
			launch(player, EF.EF_BLACKDEVIL);
			playAt('effect\\_blind.wav', 0.0, -100.0, 0.0);
		}
		for (let i = 0; i < 10; ++i) {
			deleteOne(player, EF.EF_DEVIL1 + i);
		}
		launch(player, effectId);
	}
	deleteEffect(player, EF.EF_STATUS_STATE);
	player.skillEffect = launch(player, EF.EF_STATUS_STATE);
});

reapply(EFST.HANDICAPSTATE_DEEPBLIND, player => {
	deleteOne(player, EF.EF_BLIND);
	launch(player, EF.EF_BLIND);
	rt.g_state.g_overrideColor = 1;
	deleteEffect(player, EF.EF_STATUS_STATE);
	player.skillEffect = launch(player, EF.EF_STATUS_STATE);
});

reapply(EFST.ALL_RIDING, player => {
	player.SetRiding(1);
	player.SetSprJob(player.GetEffectiveJob(-1));
	player.SetBodyPalette(player.render.bodyPalette);
});

reapply(EFST.SUHIDE, player => {
	player.SetState(ST_SU_HIDE, 1);
	player.render.isMotionFreezed = true;
});

reapply(EFST.SOULATTACK, player => {
	player.alternateDoramAppearance[0] = 1;
});

// AM_STATUS_CHANGE to the player again: the cart (with the replay's mode), the floor's aura, the armours
reapply([EFST.EQUIPPED_DIVINE_ARMOR, EFST.EQUIPPED_HOLY_ARMOR], (player, value, argument3, argument4, type) =>
	player.StatusChange(type, 1, 0, 0, 0, 0)
);
reapply(EFST.ON_PUSH_CART, (player, value, argument3, argument4, type) =>
	player.StatusChange(type, 1, rt.g_session.replayPacketMode, 0, 0, 0)
);
reapply(EFST.EQUIPED_FLOOR, (player, value) => player.StatusChange(EFST.EQUIPED_FLOOR, 1, value, 0, 0, 0));

// the client's effect family: retired and spawned again where the player is, if there is such an effect
table(
	{
		[EFST.ANTI_M_BLAST]: EF.EF_RL_ANTI_MATERIAL_BLAST,
		[EFST.FLOWER_LEAF]: EF.EF_CHERRYBLOSSOM,
		[EFST.SPRITEMABLE]: EF.EF_SPRITEMABLE,
		[EFST.TUNAPARTY]: EF.EF_TUNAPARTY,
		[EFST.SV_ROOTTWIST]: EF.EF_SU_SV_ROOTTWIST,
		[EFST.BITESCAR]: EF.EF_BITE_SCAR
	},
	id => player => {
		retire(player.render.accountId, id);
		if (rt.g_effectMgr.HasAllocator(id)) {
			spawn(player.render.accountId, id, player.render.position);
		}
	}
);

reapply(EFST.GENSOU, player => {
	const aid = player.render.accountId;
	retire(aid, EF.EF_OB_GENSOU);
	if (rt.g_effectMgr.HasAllocator(EF.EF_OB_GENSOU)) {
		const orb = spawn(aid, EF.EF_OB_GENSOU);
		if (orb) {
			orb.SetCount(10);
		}
	}
	deleteAll(player, EF.EF_GRAYBODY);
	launch(player, EF.EF_GRAYBODY);
});

reapply(
	[
		EFST.IMMUNE_PROPERTY_NOTHING,
		EFST.IMMUNE_PROPERTY_WATER,
		EFST.IMMUNE_PROPERTY_GROUND,
		EFST.IMMUNE_PROPERTY_FIRE,
		EFST.IMMUNE_PROPERTY_WIND,
		EFST.IMMUNE_PROPERTY_POISON,
		EFST.IMMUNE_PROPERTY_SAINT,
		EFST.IMMUNE_PROPERTY_DARKNESS,
		EFST.IMMUNE_PROPERTY_TELEKINESIS,
		EFST.IMMUNE_PROPERTY_UNDEAD
	],
	(player, value, argument3, argument4, type) => spawn(player.render.accountId, immunePropertyEffect(type))
);

// retired if there, spawned again (Gravity Control and Soul Unity with their sound)
table(
	{
		[EFST.GRAVITYCONTROL]: { id: EF.EF_GRAVITY_CONTROL, sound: SOUND_CASTING },
		[EFST.SUNSTANCE]: { id: EF.EF_SUN_STANCE },
		[EFST.LUNARSTANCE]: { id: EF.EF_LUNAR_STANCE },
		[EFST.STARSTANCE]: { id: EF.EF_STAR_STANCE },
		[EFST.UNIVERSESTANCE]: { id: EF.EF_UNIVERSE_STANCE },
		[EFST.FLASHKICK]: { id: EF.EF_FLASH_KICK },
		[EFST.SOULUNITY]: { id: EF.EF_SOUL_UNITY, sound: SOUND_WIND_RELEASE }
	},
	({ id, sound }) =>
		player => {
			const aid = player.render.accountId;
			if (rt.g_effectMgr.Has(aid, id)) {
				retire(aid, id);
			}
			spawn(aid, id);
			if (sound) {
				playAt(sound);
			}
		}
);

// retired and spawned again
table(
	{
		[EFST.SOUND_OF_DESTRUCTION]: [EF.EF_NEW_SOUNDOFDESTRUCTION_TARGET],
		[EFST.HANDICAPSTATE_LIGHTNINGSTRIKE]: [EF.EF_STATE_LIGHTNINGSTRIKE],
		[EFST.DRAGONIC_AURA]: [EF.EF_DRAGONIC_AURA_BUFF, EF.EF_DRAGONIC_AURA_BUFF_BOTTOM]
	},
	ids => player => {
		for (const id of ids) {
			retire(player.render.accountId, id);
		}
		for (const id of ids) {
			spawn(player.render.accountId, id);
		}
	}
);

// spawned again (no check)
table(
	{
		[EFST.HANDICAPSTATE_FROSTBITE]: [EF.EF_STATE_FROSTBITE, EF.EF_FROSTBITE_SCREEN],
		[EFST.HANDICAPSTATE_CRYSTALLIZATION]: [EF.EF_STATE_CRYSTALLIZATION],
		[EFST.FIRST_FAITH_POWER]: [EF.EF_FIRST_FAITH_POWER],
		[EFST.SECOND_JUDGE]: [EF.EF_JUDGE, EF.EF_JUDGE_AURA],
		[EFST.THIRD_EXOR_FLAME]: [EF.EF_THIRD_EXOR_FLAME, EF.EF_THIRD_EXOR_FLAME_AURA]
	},
	ids => player => {
		for (const id of ids) {
			spawn(player.render.accountId, id);
		}
	}
);

// spawned again unless there (Mediale's not with fewer effects); the counters where the player is, value in the frame
table(
	{
		[EFST.DEADLY_DEFEASANCE]: { id: EF.EF_DEADLY_PROJECTION },
		[EFST.MEDIALE]: { id: EF.EF_MEDIALE_VOTUM_LOOP, full: true },
		[EFST.WINDSIGN]: { id: EF.EF_WIND_SIGN_LOOP },
		[EFST.SOUNDBLEND]: { id: EF.EF_SOUND_BLEND },
		[EFST.CLIMAX]: { id: EF.EF_CLIMAX, counted: true },
		[EFST.ABYSS_SLAYER]: { id: EF.EF_ABYSS_SLAYER, counted: true },
		[EFST.D_MACHINE]: { id: EF.EF_NEW_D_MACHINE, counted: true },
		[EFST.E_SLASH_COUNT]: { id: EF.EF_ETERNAL_SLASH_COUNT, counted: true }
	},
	({ id, full, counted }) =>
		(player, value) => {
			const aid = player.render.accountId;
			if (full && rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
				return;
			}
			if (rt.g_effectMgr.Has(aid, id)) {
				return;
			}
			if (counted) {
				spawn(aid, id, player.render.position, value);
			} else {
				spawn(aid, id);
			}
		}
);

reapply(EFST.A_MACHINE, (player, value) => {
	spawn(player.render.accountId, EF.EF_A_MACHINE, player.render.position, value);
});

reapply(EFST.COMPETENTIA, player => {
	const aid = player.render.accountId;
	if (!rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF) && !rt.g_effectMgr.Has(aid, EF.EF_COMPETENTIA_LOOP)) {
		spawn(aid, EF.EF_COMPETENTIA_LOOP);
	}
	if (!rt.g_effectMgr.Has(aid, EF.EF_COMPETENTIA_LOOP_BOTTOM)) {
		spawn(aid, EF.EF_COMPETENTIA_LOOP_BOTTOM);
	}
});

// Abyss Force Weapon: its level
reapply(EFST.ABYSSFORCEWEAPON, (player, value) => {
	const aid = player.render.accountId;
	if (!rt.g_effectMgr.Has(aid, EF.EF_FROM_THE_ABYSS_EFFECT)) {
		const abyss = spawn(aid, EF.EF_FROM_THE_ABYSS_EFFECT);
		if (abyss) {
			abyss.SetLevel(value);
		}
	}
});

// Tetra Vortex's elements, unless the balls are there already (the element exactly 0-3; the spawn unchecked)
reapply(
	[EFST.SUMMON1, EFST.SUMMON2, EFST.SUMMON3, EFST.SUMMON4, EFST.SUMMON5],
	(player, value, a3, a4, type, tetraBall) => {
		if (tetraBall || value < 0 || value > 3) {
			return;
		}
		addTetraBall(player, findTetraBall(player), value, type - EFST.SUMMON1, false);
	}
);

// Rolling Cutter's count (no lower bound, as the client)
reapply(EFST.ROLLINGCUTTER, (player, value) => {
	if (value < 10) {
		spawn(player.render.accountId, rollingCutterCount(value));
	}
});

// the handicaps' icons and colours
reapply([EFST.HANDICAPSTATE_DEEPSILENCE, EFST.HANDICAPSTATE_SWOONING], player =>
	player.SendMsg(null, AM_MAKE_DEEPSILENCE_EFFECT, 0, 0, 0, 0, 0, 0)
);
reapply(EFST.HANDICAPSTATE_LASSITUDE, player => player.SendMsg(null, AM_MAKE_LASSITUDE_EFFECT, 0, 0, 0, 0, 0, 0));
reapply(EFST.HANDICAPSTATE_MISFORTUNE, player => player.SendMsg(null, AM_MAKE_MISFORTUNE_EFFECT, 0, 0, 0, 0, 0, 0));
table(
	{
		[EFST.HANDICAPSTATE_DEADLYPOISON]: [0xaa, 0, 0xaa],
		[EFST.HANDICAPSTATE_DEPRESSION]: [0, 0, 0xff],
		[EFST.HANDICAPSTATE_HOLYFLAME]: [0xff, 0, 0]
	},
	([red, green, blue]) =>
		player =>
			player.SendMsg(null, AM_CHANGE_COLOR, red, green, blue, 0, 0, 0)
);
reapply(EFST.HANDICAPSTATE_CONFLAGRATION, player => {
	player.SendMsg(null, AM_CHANGE_COLOR, 0xff, 0, 0, 0, 0, 0);
	retire(player.render.accountId, EF.EF_STATE_CONFLAGRATION);
	spawn(player.render.accountId, EF.EF_STATE_CONFLAGRATION);
});

reapply(EFST.BLOCK, () => rt.g_windowMgr.EnsureWindow(WID_DEBUFFREMOVEWND));

// nothing again: the effects play out with the status (Oleum Sanctum, the brands)
reapply([EFST.HOLY_OIL, EFST.FIRST_BRAND, EFST.SECOND_BRAND], () => {});

/**
 * The default: a headgear's effect stacked again, the stacked effects' statuses sent again, the rest given to
 * their efst action
 */
function reapplyOther(player, type, value, argument3, argument4) {
	if (type === EFST.HEAD_EQUIPMENT_EFFECT) {
		player.ApplyEffectState(value + EF.EF_HAT_EFFECT_BASE, 1);
	} else if (STACKED.has(type)) {
		player.StatusChange(type, 1, 0, 0, 0, 0);
	} else {
		if (!rt.g_state.g_skillActionMgr) {
			rt.g_state.g_skillActionMgr = rt.newObject('CSkillActionMgr');
		}
		rt.g_state.g_skillActionMgr.OnEfstUpdate(type, value, argument3, argument4, player);
	}
}

/**
 * Each of the player's active skill effects (id, value1, value2, value3) as it stands, with
 * Tetra Vortex's balls looked for once, before
 */
export function ReapplySkillEffects() {
	rt.g_weatherEffect.StopDarken();
	this.characterLevel = toUint16(rt.g_session.m_level);
	this.UpdateMaxLevelAura();
	const tetraBall = findTetraBall(this);
	for (let it = 0; it !== rt.g_activeSkillEffects.length;) {
		const status = rt.g_activeSkillEffects[it];
		const argument3 = status.value2 | 0;
		const type = status.id | 0;
		const value = status.value1 | 0;
		const argument4 = status.value3 | 0;
		++it;
		const handler = REAPPLY.get(type);
		if (handler) {
			handler(this, value, argument3, argument4, type, tetraBall);
		} else {
			reapplyOther(this, type, value, argument3, argument4);
		}
	}
	rt.g_state.g_statusRefreshSuppressed = 1;
}
