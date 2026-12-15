/**
 * Renderer/Effects/Status/StatusChangeEffects.js
 *
 * The client's AM_STATUS_CHANGE (the case of CGameActor::SendMsg in GameObject.cpp): the effects, sounds, looks
 * and screen effects an actor's status (EFST_*) starts and ends. CGameMode::ApplyStatusChange sends it for every
 * actor in sight, and for the player from its last line (PlayerStatusChangeSent); CPlayer::ReapplySkillEffects
 * relaunches the player's on each map. A status with no case of its own goes to its CEfstAction
 * (CSkillActionMgr::OnEfstBegin / OnEfstEnd, EfstActions.js).
 *
 * Most statuses only differ by the effects they keep on the actor, so they are tables here by what the client
 * does with them; the rest are written out one by one.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port
 * (tests/reference/gen/StatusChange.gen.js, tests/renderer/StatusChangeEffectsDiff.test.js).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { EFST } from './StatusIds.js';
import {
	AM_CHAT,
	AM_SETPOS,
	AM_MAKE_CART,
	AM_DELETE_CART,
	AM_MAKE_SLEEP_EFFECT,
	AM_DELETE_SLEEP_EFFECT,
	AM_MAKE_CHICKEN,
	AM_DELETE_CHICKEN,
	AM_CHANGE_COLOR,
	AM_RETURN_COLOR,
	AM_MAKE_LASSITUDE_EFFECT,
	AM_DELETE_LASSITUDE_EFFECT,
	AM_MAKE_MISFORTUNE_EFFECT,
	AM_DELETE_MISFORTUNE_EFFECT,
	AM_MAKE_DEEPSILENCE_EFFECT,
	AM_DELETE_DEEPSILENCE_EFFECT,
	SETCOUNT_EFFECT_COLOR_RESET,
	TT_MIN_EFFECT_ON_OFF,
	launch,
	deleteEffect,
	deleteAll,
	deleteOne,
	launchTinted,
	spawn,
	retire,
	retireFound,
	playNear,
	playAt,
	SOUND_CASTING,
	SOUND_WIND_RELEASE,
	immunePropertyEffect,
	rollingCutterCount
} from './ActorEffects.js';
import { SetTetraBall, ApplyEffectState, SetHatEffect, SetEffectState, SetEffectInstance } from './EffectStates.js';
import { PlayerStatusChangeSent } from './PlayerStatusLists.js';
import { ReapplySkillEffects } from './ReapplySkillEffects.js';
import { setSongGlow } from '../SongEffectMode.js';

/** CRenderObject's states (ST_*) and the monster sprite's dead action */
const ST_STAND = 0;
const ST_DEAD = 3;
const ST_R_DODGE = 25;
const ST_SU_STOOP = 47;
const ST_SU_HIDE = 48;
const MONSTER_SPRITE_ACTION_DEAD = 32;

/** g_screenShakeMode */
const SCREEN_SHAKE_DARKNESS = 1;
const SCREEN_SHAKE_ILLUSION = 2;

/** CGameActor::madogearType */
const MADOGEAR_TYPE_NONE = 0;
const MADOGEAR_TYPE_GEAR = 1;
const MADOGEAR_TYPE_ARMOR = 2;

/** UIWindowMgr's WID_DEBUFFREMOVEWND, the window EFST_BLOCK opens */
const WID_DEBUFFREMOVEWND = 10032;

/** CPc::virtue's Steel Body bit (SetHatEffect's appearanceFlags keeps the hat's) */
const STEEL_BODY_LOOK = 0x10;

/** the client's sounds (CP949 names, as the sound manager is given them) */
const SOUND_BLIND = 'effect\\_blind.wav';
const SOUND_TING = 'effect\\T_\xba\xae\xc6\xa8\xb1\xe8.wav'; // T_벽튕김
const SOUND_MANHOLE = 'effect\\manhole.wav';
const SOUND_POISON_BUSTER = 'effect\\s\xc6\xf7\xc0\xcc\xc1\xf0\xb9\xf6\xbd\xba\xc5\xcd.wav'; // s포이즌버스터

/** the actor's own or the player's: the account id the client compares with CSession::m_aid */
function isPlayer(actor) {
	return actor.render.accountId === rt.g_session.m_aid;
}

/** another actor's statuses go to the scene's actor of its account id (null if gone): the player is itself */
function sceneActor(actor) {
	return isPlayer(actor) ? actor : rt.g_modeMgr.GetGameMode().scene.GetGameActorByAID(actor.render.accountId);
}

/**
 * The handlers, by status: handler(actor, status) with status { type, c, d, e, f, g, on } (AM_STATUS_CHANGE's
 * b..g, on = c != 0).
 */
const HANDLERS = new Map();

function handle(types, handler) {
	for (const type of [].concat(types)) {
		HANDLERS.set(type, handler);
	}
}

/** each table: statuses, by what they keep (an id, or several in order), with the handler making that a case */
function table(entries, makeHandler) {
	for (const [type, value] of Object.entries(entries)) {
		handle(Number(type), makeHandler(value));
	}
}

// ---------------------------------------------------------------- statuses with nothing of their own

// cases that only break (the effects are the cast's, or roBrowser's and the server's): no CEfstAction either
handle(
	[
		EFST.PROVOKE,
		EFST.ENDURE,
		EFST.CONCENTRATION,
		EFST.HIDING,
		EFST.CLOAKING,
		EFST.ENCHANTPOISON,
		EFST.POISONREACT,
		EFST.QUAGMIRE,
		EFST.ANGELUS,
		EFST.BLESSING,
		EFST.CRUCIS,
		EFST.INC_AGI,
		EFST.DEC_AGI,
		EFST.SLOWPOISON,
		EFST.IMPOSITIO,
		EFST.SUFFRAGIUM,
		EFST.ASPERSIO,
		EFST.BENEDICTIO,
		EFST.KYRIE,
		EFST.MAGNIFICAT,
		EFST.GLORIA,
		EFST.LEXAETERNA,
		EFST.ADRENALINE,
		EFST.WEAPONPERFECT,
		EFST.MAXIMIZE,
		EFST.RIDING,
		EFST.FALCON,
		EFST.SHOUT,
		EFST.BROKENARMOR,
		EFST.BROKENWEAPON,
		EFST.WEAPONPROPERTY,
		EFST.ADRENALINE2,
		EFST.PLUSATTACKPOWER,
		EFST.PLUSMAGICPOWER,
		EFST.CRYSTAL,
		EFST.ATKER_ASPD,
		EFST.ATKER_MOVESPEED,
		EFST.ANGEL_PROTECT,
		EFST.ELECTRICSHOCKER,
		EFST.WUGRIDER,
		EFST.ADORAMUS,
		EFST.ACARAJE,
		EFST.WATER_SCREEN,
		EFST.PAIN_KILLER,
		EFST.LIGHT_OF_REGENE,
		EFST.OVERED_BOOST,
		EFST.STYLE_CHANGE,
		EFST.MAGMA_FLOW,
		EFST.PYROCLASTIC,
		EFST.VOLCANIC_ASH,
		EFST.OVERLAPEXPUP,
		EFST.EQUIPPED_DIVINE_ARMOR,
		EFST.EQUIPPED_HOLY_ARMOR
	],
	() => {}
);

// ---------------------------------------------------------------- body effects kept while on

/** every CRagEffect of the ids deleted, then launched again while on */
function relaunch(actor, on, ids) {
	for (const id of ids) {
		deleteAll(actor, id);
	}
	if (on) {
		for (const id of ids) {
			launch(actor, id);
		}
	}
}

table(
	{
		[EFST.NJ_BUNSINJYUTSU]: [EF.EF_BUNSINJYUTSU],
		[EFST.SG_SUN_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.SG_MOON_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.SG_STAR_WARM]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.DAURA]: [EF.EF_DOUBLEGUMGANG, EF.EF_REDLIGHTBODY],
		[EFST.KAITE]: [EF.EF_REFLECTBODY],
		[EFST.AURABLADE]: [EF.EF_AURABLADE, EF.EF_AURABLADE2],
		[EFST.MOON]: [EF.EF_SPHEREWIND2],
		[EFST.MARIONETTE]: [EF.EF_PINKBODY],
		[EFST.BERSERK]: [EF.EF_REDBODY],
		[EFST.RG_CCONFINE_M]: [EF.EF_NPC_STOP2],
		[EFST.RG_CCONFINE_S]: [EF.EF_NPC_STOP2],
		[EFST.WZ_SIGHTBLASTER]: [EF.EF_SIGHT2],
		[EFST.POWERUP]: [EF.EF_GUMGANGNPC],
		[EFST.MAGICPOWER]: [EF.EF_LIGHTBLADE],
		[EFST.DA_CONTRACT]: [EF.EF_M04],
		[EFST.ORATIO]: [EF.EF_ORATIO],
		[EFST.BLOOD_SUCKER]: [EF.EF_REDBODY],
		[EFST.VENOMIMPRESS]: [EF.EF_VENOMIMPRESS],
		[EFST.FROSTMISTY]: [EF.EF_FROSTMISTY],
		[EFST.COLD]: [EF.EF_COLDSTATUS],
		[EFST.NETHERWORLD]: [EF.EF_NPC_STOP],
		[EFST.STEALTHFIELD]: [EF.EF_CLOAKING2],
		[EFST.WUGDASH]: [EF.EF_BUNSINJYUTSU2],
		[EFST.GRANITIC_ARMOR]: [EF.EF_GRAYBODY],
		[EFST.KYOMU]: [EF.EF_GRAYBODY],
		[EFST.KAGEMUSYA]: [EF.EF_KAGEMUSYA],
		[EFST.ZANGETSU]: [EF.EF_BLUELIGHTBODY],
		[EFST.AKAITSUKI]: [EF.EF_REDLIGHTBODY],
		[EFST.RAY_OF_PROTECTION]: [EF.EF_ALL_RAY_OF_PROTECTION],
		[EFST.MAXPAIN]: [EF.EF_YELLOBODY],
		[EFST.TELEKINESIS_INTENSE]: [EF.EF_WL_TELEKINESIS_INTENSE],
		[EFST.ILLUSIONDOPING]: [EF.EF_GN_ILLUSIONDOPING],
		[EFST.WIDEWEB]: [EF.EF_BOTTOM_SPIDER],
		[EFST.BURNT]: [EF.EF_NPC_BURNT],
		[EFST.CHILL]: [EF.EF_NPC_CHILL],
		[EFST.OFFERTORIUM]: [EF.EF_AB_OFFERTORIUM_RING],
		[EFST.ASSUMPTIO]: [EF.EF_ASSUMPTIO],
		[EFST.ASSUMPTIO2]: [EF.EF_ASSUMPTIO],
		[EFST.ASSUMPTIO_BUFF]: [EF.EF_ASSUMPTIO]
	},
	ids => (actor, status) => relaunch(actor, status.on, ids)
);

/** EF_MAKEBLUR's afterimages, in the colour of a skill's effect (AM_SETCOUNT SETCOUNT_EFFECT_COLOR) */
function relaunchTinted(actor, on, effectId, colorId, mode) {
	deleteAll(actor, effectId);
	if (on) {
		launchTinted(actor, effectId, colorId, mode);
	}
}

table(
	{
		[EFST.TWOHANDQUICKEN]: EF.EF_TWOHANDQUICKEN,
		[EFST.ONEHANDQUICKEN]: EF.EF_TWOHANDQUICKEN,
		[EFST.SPEARQUICKEN]: EF.EF_SPEARQUICKEN,
		[EFST.OVERTHRUST]: EF.EF_OVERTHRUST,
		[EFST.OVERTHRUSTMAX]: EF.EF_OVERTHRUST,
		[EFST.ENERGYCOAT]: EF.EF_ENERGYCOAT
	},
	colorId => (actor, status) => relaunchTinted(actor, status.on, EF.EF_MAKEBLUR, colorId)
);

// Hallucination Walk: afterimages of the actor (EF_MAKEHALLU, CHalluPC copies)
handle([EFST.HALLUCINATIONWALK, EFST.NPC_HALLUCINATIONWALK], (actor, status) =>
	relaunchTinted(actor, status.on, EF.EF_MAKEHALLU, EF.EF_MAKEHALLU)
);

// Striking: a player's afterimages only
handle(EFST.STRIKING, (actor, status) => {
	if (rt.g_session.IsPlayerJob(actor.GetEffectiveJob(-1))) {
		relaunchTinted(actor, status.on, EF.EF_MAKEHALLU2, EF.EF_MAKEHALLU2);
	}
});

// Explosion Spirits: the aura, then the afterimages with their colour reset
handle(EFST.EXPLOSIONSPIRITS, (actor, status) => {
	relaunch(actor, status.on, [EF.EF_GUMGANG]);
	relaunchTinted(actor, status.on, EF.EF_MAKEBLUR, EF.EF_OVERTHRUST, SETCOUNT_EFFECT_COLOR_RESET);
});

// Marionette Control (the master): the string to the puppet goes as well
handle(EFST.MARIONETTE_MASTER, (actor, status) => {
	deleteEffect(actor, EF.EF_LINELINK3);
	relaunch(actor, status.on, [EF.EF_PINKBODY]);
});

// Concentration (LK): one delete, unchecked
handle(EFST.LKCONCENTRATION, (actor, status) => {
	deleteEffect(actor, EF.EF_LKCONCENTRATION);
	if (status.on) {
		launch(actor, EF.EF_LKCONCENTRATION);
	}
});

// Stop: only ends EF_NPC_STOP
handle(EFST.STOP, actor => deleteAll(actor, EF.EF_NPC_STOP));

// Dark Crow: three crows
handle(EFST.DARKCROW, (actor, status) => {
	relaunch(actor, status.on, [EF.EF_GC_DARKCROW]);
	if (status.on) {
		launch(actor, EF.EF_GC_DARKCROW);
		launch(actor, EF.EF_GC_DARKCROW);
	}
});

// Duple Light: the light balls, AM_SETPOS (2, 0, 0)
handle(EFST.DUPLELIGHT, (actor, status) => {
	deleteAll(actor, EF.EF_CHOOKGI_N);
	if (status.on) {
		const effect = launch(actor, EF.EF_CHOOKGI_N);
		if (effect) {
			effect.SendMsg(null, AM_SETPOS, 0, vec3(2.0, 0.0, 0.0), 0, 0, 0, 0);
		}
	}
});

// Meikyousisui: the wind sphere in (180, 180, 255)
handle(EFST.MEIKYOUSISUI, (actor, status) => {
	deleteAll(actor, EF.EF_SPHEREWIND2);
	if (status.on) {
		const effect = launch(actor, EF.EF_SPHEREWIND2);
		if (effect) {
			effect.state.colorChannels[0] = 180;
			effect.state.colorChannels[1] = 180;
			effect.state.colorChannels[2] = -1;
		}
	}
});

// Steel Body and its kin: a player keeps the look while the status (virtue) or a hat (appearanceFlags) wants it
handle([EFST.STEELBODY, EFST.DBARRIER], (actor, status) => {
	while (actor.HasId(EF.EF_STEELBODY)) {
		deleteEffect(actor, EF.EF_STEELBODY);
		deleteEffect(actor, EF.EF_SU_STOOP);
	}
	if (actor.render.accountId === rt.g_session.m_gid || rt.g_session.IsPlayerJob(actor.GetEffectiveJob(-1))) {
		actor.virtue = status.on ? actor.virtue | STEEL_BODY_LOOK : actor.virtue ^ STEEL_BODY_LOOK;
		if ((actor.virtue & STEEL_BODY_LOOK) === 0 && (actor.appearanceFlags & STEEL_BODY_LOOK) === 0) {
			return;
		}
	} else if (!status.on) {
		return;
	}
	launch(actor, EF.EF_STEELBODY);
	launch(actor, EF.EF_SU_STOOP);
});

// Shadow Form: the link to its target goes with each delete
handle(EFST.SHADOWFORM, (actor, status) => {
	while (actor.HasId(EF.EF_CLOAKING3)) {
		deleteEffect(actor, EF.EF_CLOAKING3);
		deleteEffect(actor, EF.EF_LINELINK4);
	}
	if (status.on) {
		launch(actor, EF.EF_CLOAKING3);
	}
});

// Camouflage: the HP gauge hides with it
handle(EFST.CAMOUFLAGE, (actor, status) => {
	relaunch(actor, status.on, [EF.EF_CLOAKING2]);
	if (actor.hpGaugeWindow) {
		actor.hpGaugeWindow.SetMode(status.on ? 0 : 1);
	}
});

// Manhole: its sound, and the hole for anything not a monster
handle(EFST.MANHOLE, (actor, status) => {
	deleteAll(actor, EF.EF_MANHOLE);
	if (status.on) {
		playAt(SOUND_MANHOLE);
		if (!rt.g_session.IsMonsterClass(actor.GetEffectiveJob(-1))) {
			launch(actor, EF.EF_MANHOLE);
		}
	}
});

// the songs and dances: one delete if there, launched again while on. The bard and dancer songs that had a
// pre-renewal ground mark glow only while config songEffects draws it (SongEffectMode.js)
table(
	{
		[EFST.RICHMANKIM]: [EF.EF_CIRCLEPOWER4, true],
		[EFST.WHISTLE]: [EF.EF_CIRCLEPOWER3, true],
		[EFST.HUMMING]: [EF.EF_CIRCLEPOWER3, true],
		[EFST.INTOABYSS]: [EF.EF_CIRCLEPOWER3, true],
		[EFST.RINGNIBELUNGEN]: [EF.EF_CIRCLEPOWER7, true],
		[EFST.SIEGFRIED]: [EF.EF_CIRCLEPOWER7, true],
		[EFST.APPLEIDUN]: [EF.EF_CIRCLEPOWER2, true],
		[EFST.ETERNALCHAOS]: [EF.EF_ENERVATION7, true],
		[EFST.ROKISWEIL]: [EF.EF_ENERVATION7, true],
		[EFST.ASSASSINCROSS]: [EF.EF_CIRCLEPOWER6, true],
		[EFST.SERVICEFORYOU]: [EF.EF_CIRCLEPOWER6, true],
		[EFST.FORTUNEKISS]: [EF.EF_CIRCLEPOWER5, true],
		[EFST.DRUMBATTLEFIELD]: [EF.EF_CIRCLEPOWER5, true],
		[EFST.DONTFORGETME]: [EF.EF_DECAGILITY, true],
		[EFST.POEMBRAGI]: [EF.EF_CIRCLEPOWER8, true],
		[EFST.UNLIMITED_HUMMING_VOICE]: EF.EF_CIRCLEPOWER3,
		[EFST.MELODYOFSINK]: EF.EF_LEXDIVINA,
		[EFST.BEYOND_OF_WARCRY]: EF.EF_STASIS,
		[EFST.SATURDAY_NIGHT_FEVER]: EF.EF_ENERVATION7
	},
	value => {
		const [id, song = false] = [].concat(value);
		return (actor, status) => {
			if (song) {
				setSongGlow(
					actor,
					id,
					status.on,
					() => launch(actor, id),
					() => deleteOne(actor, id)
				);
				return;
			}
			deleteOne(actor, id);
			if (status.on) {
				launch(actor, id);
			}
		};
	}
);

// the Minstrel / Wanderer songs: on only for c == 1, which deletes one unchecked first; Siren ends its heart too
table(
	{
		[EFST.SIREN]: EF.EF_HEARTASURA,
		[EFST.SONG_OF_MANA]: EF.EF_CIRCLEPOWER3,
		[EFST.DANCE_WITH_WUG]: EF.EF_CIRCLEPOWER4,
		[EFST.LERADS_DEW]: EF.EF_CIRCLEPOWER5
	},
	id => (actor, status) => {
		if (status.c === 1) {
			deleteEffect(actor, id);
			launch(actor, id);
		} else if (status.type === EFST.SIREN) {
			deleteEffect(actor, id);
		}
	}
);

// launched while on, the one there deleted when it ends
table(
	{
		[EFST.ELEMENTAL_VEIL]: EF.EF_CLOAKING2,
		[EFST.CLOUD_POISON]: EF.EF_CLOUD_POISON_BODY,
		[EFST.SPORE_EXPLOSION_DEBUFF]: EF.EF_SPORE_EXPLOSION_DEBUFF_BODY
	},
	id => (actor, status) => {
		if (status.on) {
			launch(actor, id);
		} else {
			deleteOne(actor, id);
		}
	}
);

// launched as the status starts, left to end by itself (the "RES UP!" style arrows...)
table(
	{
		[EFST.SMA_READY]: EF.EF_SMA_READY,
		[EFST.FIRM_FAITH]: EF.EF_STATUS_RES_UP,
		[EFST.MUSICAL_INTERLUDE]: EF.EF_STATUS_RES_UP,
		[EFST.POWERFUL_FAITH]: EF.EF_STATUS_PATK_UP,
		[EFST.SPELL_ENCHANTING]: EF.EF_STATUS_SMATK_UP,
		[EFST.PRE_ACIES]: EF.EF_STATUS_CRATE_UP
	},
	id => (actor, status) => {
		if (status.on) {
			launch(actor, id);
		}
	}
);

// Banding: once
handle(EFST.BANDING, (actor, status) => {
	if (status.on && !actor.HasId(EF.EF_PRIMECHARGE3)) {
		launch(actor, EF.EF_PRIMECHARGE3);
	}
});

// the mercenaries' buffs: a line of chat over them and the AGI UP effect, on and off alike
table(
	{
		[EFST.MER_FLEE]: 'FLEE UP!',
		[EFST.MER_ATK]: 'ATK UP!',
		[EFST.MER_HIT]: 'DEX UP!',
		[EFST.MER_HP]: 'HP UP!',
		[EFST.MER_SP]: 'SP UP!'
	},
	// AM_CHAT carries the text (a char* the client casts to int)
	text => actor => {
		actor.SendMsg(null, AM_CHAT, text, 0, 0, 0, 0, 0);
		launch(actor, EF.EF_AGIUP);
	}
);

// Property Undead: its end plays EF_UNDEADBODY_DEL for each body deleted
handle(EFST.PROPERTYUNDEAD, (actor, status) => {
	if (status.on) {
		if (!actor.HasId(EF.EF_UNDEADBODY)) {
			launch(actor, EF.EF_UNDEADBODY);
		}
		return;
	}
	const position = vec3(0.0, 0.0, 0.0);
	while (actor.HasId(EF.EF_UNDEADBODY)) {
		deleteEffect(actor, EF.EF_UNDEADBODY);
		actor.LaunchEffect(EF.EF_UNDEADBODY_DEL, position, 0.0);
	}
});

// Run: the stop effect, if running
handle(EFST.RUN, actor => {
	if (actor.HasId(EF.EF_RUN)) {
		launch(actor, EF.EF_STOPRUN);
	}
	deleteEffect(actor, EF.EF_RUN);
});

// TING (running into a wall): its sound and a shake, on and off alike
handle(EFST.TING, actor => {
	playNear(actor, SOUND_TING);
	launch(actor, EF.EF_QUAKEBODY);
	if (actor.HasId(EF.EF_RUN)) {
		deleteEffect(actor, EF.EF_RUN);
	}
});

// ---------------------------------------------------------------- the player's screen

// Devil of the Sun, Moon and Stars (EFST_DEVIL1): the player's blinding darkness, d 2-11 its level's ring
handle(EFST.DEVIL1, (actor, status) => {
	if (!isPlayer(actor)) {
		return;
	}
	const level = status.d | 0;
	if (level >= 2 && level <= 11) {
		const effectId = EF.EF_DEVIL1 + level - 2;
		if (!actor.HasId(effectId)) {
			launch(actor, EF.EF_BLACKDEVIL);
			playAt(SOUND_BLIND, 0.0, -100.0, 0.0);
		}
		for (let i = 0; i < 10; ++i) {
			deleteOne(actor, EF.EF_DEVIL1 + i);
		}
		launch(actor, effectId);
	}
	relaunchStatusState(actor);
});

/** EF_STATUS_STATE again, kept as the player's skillEffect */
function relaunchStatusState(actor) {
	deleteEffect(actor, EF.EF_STATUS_STATE);
	const player = rt.g_modeMgr.GetGameMode().scene.player;
	if (player) {
		player.skillEffect = launch(actor, EF.EF_STATUS_STATE);
	}
}

// Deep Blind: the player's
handle(EFST.HANDICAPSTATE_DEEPBLIND, (actor, status) => {
	if (!isPlayer(actor)) {
		return;
	}
	if (status.c === 1) {
		if (!actor.HasId(EF.EF_BLIND)) {
			launch(actor, EF.EF_BLIND);
		}
		rt.g_state.g_overrideColor = 1;
		relaunchStatusState(actor);
	} else {
		deleteOne(actor, EF.EF_BLIND);
		rt.g_state.g_overrideColor = 0;
	}
	actor.SetInstantValue(0x10, +status.on);
});

// EFST_SKE: the player's darkened screen
handle(EFST.SKE, (actor, status) => {
	if (isPlayer(actor)) {
		darken(status.on);
	}
});

function darken(on) {
	if (on) {
		rt.g_weatherEffect.StartDarken();
	} else {
		rt.g_weatherEffect.StopDarken();
	}
}

// the soul links: the player's screen darkens; their end, the player's or anyone's, ends the Asura body
handle([EFST.SOULLINK, EFST.SOULSHADOW, EFST.SOULFAIRY, EFST.SOULFALCON, EFST.SOULGOLEM], (actor, status) => {
	if (isPlayer(actor)) {
		darken(status.c !== 0);
	}
	if (status.c === 0) {
		deleteAll(actor, EF.EF_ASURABODY);
	}
});

// Illusion: the player's camera upside down while it lasts
handle(EFST.ILLUSION, (actor, status) => {
	if (!isPlayer(actor)) {
		return;
	}
	rt.g_state.g_screenShakeDuration = status.on ? 10000 : 0;
	if (status.on) {
		rt.g_state.g_screenShakeMode = SCREEN_SHAKE_ILLUSION;
	}
	const gameMode = rt.g_modeMgr.GetGameMode();
	if (gameMode) {
		gameMode.camera.SetUp(vec3(0.0, status.on ? -1.0 : 1.0, 0.0));
	}
});

// Darkness (DA_BLACK): the player's screen shakes once
handle(EFST.DA_BLACK, actor => {
	if (isPlayer(actor)) {
		rt.g_state.g_screenShakeDuration = 1;
		rt.g_state.g_screenShakeMode = SCREEN_SHAKE_DARKNESS;
	}
});

// ---------------------------------------------------------------- the actor's look and state

// Trick Dead: lies dead, frozen, until it ends
handle(EFST.TRICKDEAD, (actor, status) => {
	if (status.on) {
		actor.isTrickDead = 1;
		if (actor.GetMonsterTransformJob() > 0) {
			actor.SetAction(MONSTER_SPRITE_ACTION_DEAD, 4, 1);
		} else {
			actor.SetAction(actor.WeaponActionBase(3), 4, 1);
		}
		actor.render.isMotionFreezed = true;
	} else {
		actor.isTrickDead = 0;
		standUp(actor);
		actor.render.isMotionFreezed = false;
	}
});

/** back on its feet: ST_STAND, off the ground */
function standUp(actor) {
	actor.render.state = ST_STAND;
	actor.render.isLieOnGround = false;
	actor.render.trackBounds = 1;
	actor.SetState(ST_STAND, 1);
}

// Cursed Circle: the caster and its targets darkened and frozen
handle([EFST.CURSEDCIRCLE_ATKER, EFST.CURSEDCIRCLE_TARGET], (actor, status) => {
	const shade = status.on ? 0x40 : 0xff;
	actor.render.isMotionFreezed = status.on;
	actor.render.colorLocked = status.on ? 1 : 0;
	actor.render.colorChannels.red = shade;
	actor.render.colorChannels.green = shade;
	actor.render.colorChannels.blue = shade;
});

// Hide (Summoner's SU_HIDE): its state, which SU_STOOP's end leaves alone
handle(EFST.SUHIDE, (actor, status) => {
	if (status.on) {
		actor.SetState(ST_SU_HIDE, 1);
		actor.render.isMotionFreezed = true;
		actor.render.specialMotionLocked = 1;
	} else {
		standUp(actor);
		actor.render.isMotionFreezed = false;
		actor.render.specialMotionLocked = 0;
	}
});

handle(EFST.SU_STOOP, (actor, status) => {
	if (status.on) {
		actor.SetState(ST_SU_STOOP, 1);
	} else if (actor.render.specialMotionLocked === 0) {
		actor.SetState(ST_STAND, 1);
	}
});

// All Riding: the mount's job, or the job on foot
handle(EFST.ALL_RIDING, (actor, status) => {
	if (actor.render.state === ST_R_DODGE) {
		actor.SetState(ST_STAND, 1);
	}
	let job;
	if (status.c > 0) {
		actor.SetRiding(1);
		job = actor.GetEffectiveJob(-1);
	} else {
		actor.SetRiding(0);
		job = rt.g_session.BaseJob(actor.GetEffectiveJob(-1)) | 0;
	}
	actor.SetActorJob(job);
	actor.SetBodyPalette(actor.render.bodyPalette);
	actor.SetSprRobe(0, 1);
});

/** CGameActor's monster transformation slots: the status keeping each */
export function TransformSlot(efst) {
	switch (efst) {
		case EFST.KYOUGAKU:
			return 1;
		case EFST.ACTIVE_MONSTER_TRANSFORM:
			return 2;
		default:
			return 0;
	}
}

// the monster transformations: the monster's job d, or none (a dead actor lies down again as itself)
handle([EFST.MONSTER_TRANSFORM, EFST.KYOUGAKU, EFST.ACTIVE_MONSTER_TRANSFORM], (actor, status) => {
	const slot = TransformSlot(status.type | 0);
	if (status.c !== 0) {
		actor.SetTransformJob(status.d | 0, slot);
		return;
	}
	actor.SetTransformJob(-1, slot);
	if (actor.render.state === ST_DEAD) {
		actor.SetAction(actor.WeaponActionBase(3), 4, 1);
	}
});

// Dress Up: the player's appearance, and the costume job's sprite and palettes
handle(EFST.DRESS_UP, (actor, status) => {
	if (rt.g_session.m_aid === actor.render.accountId) {
		rt.g_session.playerAppearanceState = status.d | 0;
	}
	actor.mountedState = status.d | 0;
	actor.SetSprJob(actor.GetEffectiveJob(-1));
	actor.SetImfFileName();
	actor.SetHeadPaletteName();
	actor.SetBodyPaletteName();
});

// Soul Attack: a Doram's other look
handle(EFST.SOULATTACK, (actor, status) => {
	if (rt.g_session.IsDoramJob(actor.GetEffectiveJob(-1))) {
		actor.alternateDoramAppearance[0] = status.on ? 1 : 0;
	}
});

// Madogear Type: the scene's actor's Madogear (the suit for d 2), the player's in the session too
handle(EFST.MADOGEAR_TYPE, (actor, status) => {
	const target = sceneActor(actor);
	if (!target) {
		return;
	}
	let type = MADOGEAR_TYPE_NONE;
	if (status.c === 1) {
		type = status.d === MADOGEAR_TYPE_ARMOR ? MADOGEAR_TYPE_ARMOR : MADOGEAR_TYPE_GEAR;
	}
	target.SetMadogearType(type);
	if (isPlayer(actor)) {
		rt.g_session.madogearType = type;
	}
	target.SendMsg(null, status.c === 1 ? AM_MAKE_CHICKEN : AM_DELETE_CHICKEN, 0, 0, 0, 0, 0, 0);
});

// On Push Cart: the cart's type (kept in what the reference calls maxHp), the cart drawn again
handle(EFST.ON_PUSH_CART, (actor, status) => {
	if (status.c === 0) {
		actor.maxHp = 0;
		actor.SendMsg(null, AM_DELETE_CART, 0, 0, 0, 0, 0, 0);
		return;
	}
	if (toInt(actor.maxHp) === status.d) {
		return;
	}
	actor.maxHp = status.d | 0;
	const flags = actor.stateFlags;
	if (rt.IsHiding(flags) || rt.IsCloaking(flags) || rt.IsInvisible(flags)) {
		return;
	}
	actor.SendMsg(null, AM_DELETE_CART, 0, 0, 0, 0, 0, 0);
	actor.SendMsg(null, AM_MAKE_CART, 0, 0, 0, 0, 0, 0);
});

handle(EFST.SHOW_HP, (actor, status) => {
	actor.hasHp = status.c !== 0;
});

// Clan Info: the SP gauge's value
handle(EFST.CLAN_INFO, (actor, status) => {
	actor.hasSp = status.e !== 0 ? 1 : 0;
	actor.spGaugeValue = status.e | 0;
});

// ---------------------------------------------------------------- actor messages

// Deep Sleep's icon
handle(EFST.DEEP_SLEEP, (actor, status) => {
	actor.SendMsg(null, status.c === 1 ? AM_MAKE_SLEEP_EFFECT : AM_DELETE_SLEEP_EFFECT, 0, 0, 0, 0, 0, 0);
});

// Deep Silence's icon; Swooning shows it too, with its stars
handle(EFST.HANDICAPSTATE_DEEPSILENCE, (actor, status) => {
	actor.SendMsg(null, status.c === 1 ? AM_MAKE_DEEPSILENCE_EFFECT : AM_DELETE_DEEPSILENCE_EFFECT, 0, 0, 0, 0, 0, 0);
});

handle(EFST.HANDICAPSTATE_SWOONING, (actor, status) => {
	const aid = actor.render.accountId;
	actor.SendMsg(null, status.c === 1 ? AM_MAKE_DEEPSILENCE_EFFECT : AM_DELETE_DEEPSILENCE_EFFECT, 0, 0, 0, 0, 0, 0);
	retire(aid, EF.EF_STATE_SWOONING);
	if (status.c === 1) {
		spawn(aid, EF.EF_STATE_SWOONING);
	}
});

handle(EFST.HANDICAPSTATE_LASSITUDE, (actor, status) => {
	if (status.c === 1) {
		actor.SendMsg(null, AM_MAKE_LASSITUDE_EFFECT, 0, 0, 0, 0, 0, 0);
		spawn(actor.render.accountId, EF.EF_STATE_LASSITUDE);
	} else {
		actor.SendMsg(null, AM_DELETE_LASSITUDE_EFFECT, 0, 0, 0, 0, 0, 0);
	}
});

handle(EFST.HANDICAPSTATE_MISFORTUNE, (actor, status) => {
	actor.SendMsg(null, status.on ? AM_MAKE_MISFORTUNE_EFFECT : AM_DELETE_MISFORTUNE_EFFECT, 0, 0, 0, 0, 0, 0);
});

// Frostbite: the ice on the actor, broken as it ends; the player's frosted screen
handle(EFST.HANDICAPSTATE_FROSTBITE, (actor, status) => {
	const aid = actor.render.accountId;
	if (status.on) {
		spawn(aid, EF.EF_STATE_FROSTBITE);
	} else if (rt.g_effectMgr.Has(aid, EF.EF_STATE_FROSTBITE)) {
		retire(aid, EF.EF_STATE_FROSTBITE);
		spawn(aid, EF.EF_STATE_FROSTBITE_FINISH);
	}
	if (isPlayer(actor)) {
		if (status.on) {
			spawn(aid, EF.EF_FROSTBITE_SCREEN);
		} else {
			retire(aid, EF.EF_FROSTBITE_SCREEN);
		}
	}
});

// Ice Explosion: tinted ice blue (the off switch of ReceiveStatusChangeNotice returns the colour)
handle(EFST.HANDICAPSTATE_ICEEXPLO, (actor, status) => {
	if (status.c !== 0) {
		actor.SendMsg(null, AM_CHANGE_COLOR, 50, 150, 255, 0, 0, 0);
	}
});

/**
 * the tinting handicaps: the colour while on (AM_CHANGE_COLOR r, g, b), the effect spawned with it (the
 * Conflagration's replaced), the one retired at the end, and the instant value flag
 */
table(
	{
		[EFST.HANDICAPSTATE_HOLYFLAME]: { color: [0xff, 0, 0], spawned: EF.EF_STATE_HOLYFLAME, flag: 0xc },
		[EFST.HANDICAPSTATE_CONFLAGRATION]: {
			color: [0xff, 0, 0],
			replaced: EF.EF_STATE_CONFLAGRATION,
			retired: EF.EF_STATE_CONFLAGRATION,
			flag: 0xd
		},
		[EFST.HANDICAPSTATE_DEADLYPOISON]: {
			color: [0xaa, 0, 0xaa],
			spawned: EF.EF_STATE_DEADLYPOISON,
			retired: EF.EF_STATE_DEADLYPOISON,
			flag: 0xe
		},
		[EFST.HANDICAPSTATE_DEPRESSION]: { color: [0, 0, 0xff], flag: 0xf }
	},
	tint => (actor, status) => {
		const aid = actor.render.accountId;
		if (status.on) {
			actor.SendMsg(null, AM_CHANGE_COLOR, tint.color[0], tint.color[1], tint.color[2], 0, 0, 0);
			if (tint.replaced) {
				retire(aid, tint.replaced);
				spawn(aid, tint.replaced);
			} else if (tint.spawned) {
				spawn(aid, tint.spawned);
			}
		} else {
			actor.SendMsg(null, AM_RETURN_COLOR, 0, 0, 0, 0, 0, 0);
			if (tint.retired) {
				retire(aid, tint.retired);
			}
		}
		actor.SetInstantValue(tint.flag, +status.on);
	}
);

// ---------------------------------------------------------------- effects of the CEffect family (EffectLists)

/** spawned at the origin while on, retired as it ends */
table(
	{
		[EFST.HANDICAPSTATE_CRYSTALLIZATION]: [EF.EF_STATE_CRYSTALLIZATION],
		[EFST.HOLY_OIL]: [EF.EF_OLEUM_SANCTUM_LOOP],
		[EFST.FIRST_FAITH_POWER]: [EF.EF_FIRST_FAITH_POWER],
		[EFST.SECOND_JUDGE]: [EF.EF_JUDGE, EF.EF_JUDGE_AURA],
		[EFST.THIRD_EXOR_FLAME]: [EF.EF_THIRD_EXOR_FLAME, EF.EF_THIRD_EXOR_FLAME_AURA],
		[EFST.ABYSS_SLAYER]: [EF.EF_ABYSS_SLAYER],
		[EFST.A_MACHINE]: [EF.EF_A_MACHINE],
		[EFST.WINDSIGN]: [EF.EF_WIND_SIGN_LOOP],
		[EFST.FLOWER_LEAF]: [EF.EF_CHERRYBLOSSOM]
	},
	ids => (actor, status) => {
		for (const id of ids) {
			if (status.on) {
				spawn(actor.render.accountId, id);
			} else {
				retire(actor.render.accountId, id);
			}
		}
	}
);

/** spawned where the actor is while on, retired as it ends */
table(
	{
		[EFST.ANTI_M_BLAST]: EF.EF_RL_ANTI_MATERIAL_BLAST,
		[EFST.H_MINE]: EF.EF_H_MINE,
		[EFST.MARKING_USE_CHANGEMONSTER]: EF.EF_MARKING_USE_CHANGEMONSTER,
		[EFST.SV_ROOTTWIST]: EF.EF_SU_SV_ROOTTWIST,
		[EFST.BITESCAR]: EF.EF_BITE_SCAR
	},
	id => (actor, status) => {
		if (status.on) {
			spawn(actor.render.accountId, id, actor.render.position);
		} else {
			retire(actor.render.accountId, id);
		}
	}
);

/** retired, then spawned again while on (at the origin, or where the actor is) */
table(
	{
		[EFST.HANDICAPSTATE_LIGHTNINGSTRIKE]: { id: EF.EF_STATE_LIGHTNINGSTRIKE },
		[EFST.SPRITEMABLE]: { id: EF.EF_SPRITEMABLE, here: true }
	},
	({ id, here }) =>
		(actor, status) => {
			const aid = actor.render.accountId;
			retire(aid, id);
			if (status.on) {
				spawn(aid, id, here ? actor.render.position : undefined);
			}
		}
);

/** retired if there, then spawned again while on; Gravity Control and Soul Unity with a sound */
table(
	{
		[EFST.SUNSTANCE]: { id: EF.EF_SUN_STANCE },
		[EFST.LUNARSTANCE]: { id: EF.EF_LUNAR_STANCE },
		[EFST.STARSTANCE]: { id: EF.EF_STAR_STANCE },
		[EFST.UNIVERSESTANCE]: { id: EF.EF_UNIVERSE_STANCE },
		[EFST.FLASHKICK]: { id: EF.EF_FLASH_KICK },
		[EFST.GRAVITYCONTROL]: { id: EF.EF_GRAVITY_CONTROL, sound: SOUND_CASTING },
		[EFST.SOULUNITY]: { id: EF.EF_SOUL_UNITY, sound: SOUND_WIND_RELEASE }
	},
	({ id, sound }) =>
		(actor, status) => {
			const aid = actor.render.accountId;
			if (rt.g_effectMgr.Has(aid, id)) {
				retire(aid, id);
			}
			if (status.on) {
				spawn(aid, id);
				if (sound) {
					playNear(actor, sound);
				}
			}
		}
);

// the immune properties: EF_IMMUNE_PROPERTY_NOTHING... in the statuses' order
handle(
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
	(actor, status) => {
		const id = immunePropertyEffect(status.type | 0);
		const aid = actor.render.accountId;
		if (status.on) {
			spawn(aid, id);
		} else if (rt.g_effectMgr.Has(aid, id)) {
			retire(aid, id);
		}
	}
);

/** spawned while on; the very effect found ends with the status (EffectLists::Retire(effect, 1)) */
table(
	{
		[EFST.DEADLY_DEFEASANCE]: { id: EF.EF_DEADLY_PROJECTION },
		[EFST.SOUNDBLEND]: { id: EF.EF_SOUND_BLEND },
		// D-Machine: "RES UP!" as it starts
		[EFST.D_MACHINE]: { id: EF.EF_NEW_D_MACHINE, arrow: EF.EF_STATUS_RES_UP }
	},
	({ id, arrow }) =>
		(actor, status) => {
			if (!status.on) {
				retireFound(actor.render.accountId, id);
				return;
			}
			spawn(actor.render.accountId, id);
			if (arrow) {
				launch(actor, arrow);
			}
		}
);

/** spawned while on unless there already (Mediale's not with the fewer effects option), retired as it ends */
table(
	{
		[EFST.TUNAPARTY]: { id: EF.EF_TUNAPARTY, here: true, seen: 'Has' },
		[EFST.CLIMAX_CRYIMP]: { id: EF.EF_CRYSTAL_IMPACT_BUFF, seen: 'Find' },
		[EFST.MEDIALE]: { id: EF.EF_MEDIALE_VOTUM_LOOP, seen: 'Find', full: true }
	},
	({ id, here, seen, full }) =>
		(actor, status) => {
			const aid = actor.render.accountId;
			if (!status.on) {
				retire(aid, id);
				return;
			}
			if (full && rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
				return;
			}
			if (!rt.g_effectMgr[seen](aid, id)) {
				spawn(aid, id, here ? actor.render.position : undefined);
			}
		}
);

// Competentia: the ring under the actor; the loop over it but with fewer effects
handle(EFST.COMPETENTIA, (actor, status) => {
	const aid = actor.render.accountId;
	const full = () => !rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF);
	if (!status.on) {
		retireFound(aid, EF.EF_COMPETENTIA_LOOP_BOTTOM);
		if (full()) {
			retireFound(aid, EF.EF_COMPETENTIA_LOOP);
		}
		return;
	}
	if (!rt.g_effectMgr.Find(aid, EF.EF_COMPETENTIA_LOOP_BOTTOM)) {
		spawn(aid, EF.EF_COMPETENTIA_LOOP_BOTTOM);
	}
	if (full() && !rt.g_effectMgr.Find(aid, EF.EF_COMPETENTIA_LOOP)) {
		spawn(aid, EF.EF_COMPETENTIA_LOOP);
	}
	launch(actor, EF.EF_STATUS_PATK_SMATK_UP);
});

// Climax and Eternal Slash: the count d in the effect's frame
handle(EFST.CLIMAX, (actor, status) => {
	retire(actor.render.accountId, EF.EF_CLIMAX);
	if (status.on) {
		spawn(actor.render.accountId, EF.EF_CLIMAX, actor.render.position, status.d | 0);
	}
});

handle(EFST.E_SLASH_COUNT, (actor, status) => {
	if (status.on) {
		spawn(actor.render.accountId, EF.EF_ETERNAL_SLASH_COUNT, actor.render.position, status.d | 0);
	} else {
		retire(actor.render.accountId, EF.EF_ETERNAL_SLASH_COUNT);
	}
});

// the brands: spawned with their start, the brand and its aura after a second
table(
	{
		[EFST.FIRST_BRAND]: {
			start: EF.EF_FIRST_BRAND_START,
			brand: EF.EF_FIRST_BRAND,
			aura: EF.EF_FIRST_BRAND_AURA,
			ended: [EF.EF_FIRST_BRAND, EF.EF_FIRST_BRAND_AURA]
		},
		[EFST.SECOND_BRAND]: {
			start: EF.EF_SECOND_FAITH_START,
			brand: EF.EF_SECOND_FAITH,
			aura: EF.EF_SECOND_FAITH_AURA,
			ended: [EF.EF_SECOND_FAITH_START, EF.EF_SECOND_FAITH, EF.EF_SECOND_FAITH_AURA]
		}
	},
	brand => (actor, status) => {
		const aid = actor.render.accountId;
		if (!status.on) {
			for (const id of brand.ended) {
				retire(aid, id);
			}
			return;
		}
		spawn(aid, brand.start);
		const second = spawn(aid, brand.brand);
		const third = spawn(aid, brand.aura);
		if (second) {
			second.SetDelay(1000);
		}
		if (third) {
			third.SetDelay(1000);
		}
	}
);

// Killing Aura: its end plays
handle(EFST.KILLING_AURA, (actor, status) => {
	const aid = actor.render.accountId;
	if (status.on) {
		spawn(aid, EF.EF_NPC_KILLING_AURA);
	} else {
		retire(aid, EF.EF_NPC_KILLING_AURA);
		spawn(aid, EF.EF_NPC_KILLING_AURA_END);
	}
});

// the cubes' curses: the end restarts the cube's effect (CCurseOfCubeEffect::Restart), which plays out
table(
	{
		[EFST.CURSE_R_CUBE]: EF.EF_NPC_CURSE_OF_RED_CUBE,
		[EFST.CURSE_B_CUBE]: EF.EF_NPC_CURSE_OF_BLUE_CUBE
	},
	id => (actor, status) => {
		const aid = actor.render.accountId;
		if (status.on) {
			spawn(aid, id);
			return;
		}
		const effect = rt.g_effectMgr.Find(aid, id);
		if (effect) {
			effect.Restart();
		}
	}
);

handle(EFST.BO_HELL_DUSTY, (actor, status) => {
	if (status.on) {
		spawn(actor.render.accountId, EF.EF_HELLTREE_DUSTY);
	}
});

// Cross Slash (KO_JYUMONJIKIRI): the red cross where the actor is
handle(EFST.KO_JYUMONJIKIRI, (actor, status) => {
	const aid = actor.render.accountId;
	retire(aid, EF.EF_RED_CROSS);
	if (status.c !== 0 && rt.g_effectMgr.HasAllocator(EF.EF_RED_CROSS)) {
		spawn(aid, EF.EF_RED_CROSS, actor.render.position);
	}
});

// Gensou: ten orbs, and the grey body
handle(EFST.GENSOU, (actor, status) => {
	const aid = actor.render.accountId;
	retire(aid, EF.EF_OB_GENSOU);
	if (status.on && rt.g_effectMgr.HasAllocator(EF.EF_OB_GENSOU)) {
		const orb = spawn(aid, EF.EF_OB_GENSOU);
		if (orb) {
			orb.SetCount(10);
		}
	}
	relaunch(actor, status.on, [EF.EF_GRAYBODY]);
});

// Crimson Marker: the mark over the actor (and the minimap's marker, unless one is there already)
handle(EFST.C_MARKER, (actor, status) => {
	deleteEffect(actor, EF.EF_C_MAKER_1, actor);
	if (!status.on) {
		return;
	}
	const aid = actor.render.accountId;
	const marked = rt.mapFind(rt.g_miniMapEffectMarkers, aid | 0) !== rt.g_miniMapEffectMarkers.length;
	if (!marked && rt.g_effectMgr.HasAllocator(EF.EF_C_MAKER)) {
		spawn(aid, EF.EF_C_MAKER, actor.render.position);
	}
	if (rt.g_effectMgr.HasAllocator(EF.EF_C_MAKER_1)) {
		spawn(aid, EF.EF_C_MAKER_1, actor.render.position);
	}
});

// Quick Draw Shot and Howling Mine's splash: the map's effects where the actor is
handle(EFST.E_QD_SHOT_READY, actor => {
	spawn(0, EF.EF_QD_SHOT, actor.render.position);
});

handle(EFST.H_MINE_SPLASH, (actor, status) => {
	if (status.on) {
		deleteEffect(actor, EF.EF_C_MAKER);
		spawn(0, EF.EF_RL_EXPLOSION, actor.render.position);
	}
});

// Soul Curse: once, with its sound
handle(EFST.SOULCURSE, (actor, status) => {
	const aid = actor.render.accountId;
	if (status.c !== 1) {
		retireFound(aid, EF.EF_QSCARABA_VISUAL);
		return;
	}
	if (rt.g_effectMgr.Find(aid, EF.EF_QSCARABA_VISUAL)) {
		return;
	}
	spawn(aid, EF.EF_QSCARABA_VISUAL);
	playAt(SOUND_POISON_BUSTER);
});

// Rolling Cutter: the count (1-10) over the actor, the smaller one with fewer effects
handle(EFST.ROLLINGCUTTER, (actor, status) => {
	const aid = actor.render.accountId;
	const level = status.d;
	if (status.c === 1 && !(level <= 10 && level > 0)) {
		return;
	}
	for (let i = 0; i < 10; ++i) {
		retire(aid, EF.EF_NEW_ROLLINGCUTTER_COUNT_01 + i);
		retire(aid, EF.EF_MINEFFECT_ROLLINGCUTTER_01 + i);
	}
	if (status.c === 1) {
		spawn(aid, rollingCutterCount(level | 0));
	}
});

// the statuses the client draws on the scene's actor of the account (the player itself); a few do not check
// that the actor is there, as the client
table(
	{
		[EFST.EARTHSHAKER]: { id: EF.EF_EARTHSHAKER_BODY },
		[EFST.MAGIC_POISON]: { id: EF.EF_PINKBODY },
		[EFST.MISTY_FROST]: { id: EF.EF_NEW_GRANDCROSS },
		[EFST.PRISON]: { id: EF.EF_WHITEIMPRISON_STATE },
		[EFST.LOCKON_LASER]: { id: EF.EF_MAGIC_CIRCLE_1, checked: true },
		[EFST.HELLS_PLANT_ARMOR]: { id: EF.EF_POK_MAGIC, checked: true }
	},
	({ id, checked }) =>
		(actor, status) => {
			const target = sceneActor(actor);
			if (checked && !target) {
				return;
			}
			deleteOne(target, id);
			if (status.on) {
				launch(target, id);
			}
		}
);

table(
	{
		[EFST.SOUND_OF_DESTRUCTION]: [EF.EF_NEW_SOUNDOFDESTRUCTION_TARGET],
		[EFST.RELIEVE_DAMAGE]: [EF.EF_TETRA_VORTEX_CORE_REUSE],
		[EFST.DRAGONIC_AURA]: [EF.EF_DRAGONIC_AURA_BUFF, EF.EF_DRAGONIC_AURA_BUFF_BOTTOM]
	},
	ids => (actor, status) => {
		const target = sceneActor(actor);
		if (!target) {
			return;
		}
		const aid = target.render.accountId;
		for (const id of ids) {
			retire(aid, id);
		}
		if (status.on) {
			for (const id of ids) {
				spawn(aid, id);
			}
		}
	}
);

// ---------------------------------------------------------------- the stacked effects (hats, costumes)

table(
	{
		[EFST.HAT_EFFECT]: EF.EF_HAT_EFFECT,
		[EFST.MOONSTAR]: EF.EF_MOONSTAR,
		[EFST.DECORATION_OF_MUSIC]: EF.EF_MUSIC_HAT,
		[EFST.STRANGELIGHTS]: EF.EF_STRANGELIGHTS,
		[EFST.SUPER_STAR]: EF.EF_SUPER_STAR,
		[EFST.FLOWERSMOKE]: EF.EF_FLOWERSMOKE,
		[EFST.HAPPINESS_STAR]: EF.EF_HAPPINESSSTAR,
		[EFST.FSTONE]: EF.EF_FSTONE,
		[EFST.QSCARABA]: EF.EF_QSCARABA,
		[EFST.LJOSALFAR]: EF.EF_LJOSALFAR,
		[EFST.MAPLE_FALLS]: EF.EF_MAPLE_FALLS,
		[EFST.MAGICAL_FEATHER]: EF.EF_MAGICAL_FEATHER,
		[EFST.MERMAID_LONGING]: EF.EF_MERMAID_LONGING,
		[EFST.TIME_ACCESSORY]: EF.EF_TIME_ACCESSORY
	},
	id => (actor, status) => actor.SetStackedEffect(id, status.c > 0 ? 1 : 0)
);

// a headgear's effect: d its number in the hat effect table
handle(EFST.HEAD_EQUIPMENT_EFFECT, (actor, status) =>
	actor.SetStackedEffect((status.d | 0) + EF.EF_HAT_EFFECT_BASE, status.c > 0 ? 1 : 0)
);

// ---------------------------------------------------------------- the rest

// Tetra Vortex's elements, one slot each
handle([EFST.SUMMON1, EFST.SUMMON2, EFST.SUMMON3, EFST.SUMMON4, EFST.SUMMON5], (actor, status) =>
	actor.SetTetraBall(status.type - EFST.SUMMON1, status.c | 0, status.d | 0)
);

// Equipped Floor: the level 99 aura of the floor (roBrowser draws the auras)
handle(EFST.EQUIPED_FLOOR, (actor, status) => {
	rt.g_effectMgr.SpawnLevel99(actor, +status.on, status.d | 0);
});

// Block: the debuff removal window
handle(EFST.BLOCK, (actor, status) => {
	if (status.on) {
		rt.g_windowMgr.EnsureWindow(WID_DEBUFFREMOVEWND);
	} else {
		rt.g_windowMgr.CloseWindow(WID_DEBUFFREMOVEWND);
	}
});

/** the statuses with a case of their own in StatusChange */
export const STATUS_CHANGE_IDS = [...HANDLERS.keys()].sort((a, b) => a - b);

/**
 * CGameActor::SendMsg(AM_STATUS_CHANGE): status b on (c != 0) or off, with its values d, e, g and the flag f (1 for
 * a status the actor already has as it comes into view). A status with no case of its own is its CEfstAction's.
 */
export function StatusChange(b, c, d, e, f, g) {
	const on = c !== 0;
	const handler = HANDLERS.get(b);
	if (handler) {
		handler(this, { type: b, c, d, e, f, g, on });
		return;
	}
	const skillActionMgr = rt.classMethod('CSkillActionMgr', 'GetInstance').call(this);
	if (on) {
		skillActionMgr.OnEfstBegin(b | 0, d | 0, e | 0, g | 0, this, f !== 0 ? 1 : 0);
	} else {
		skillActionMgr.OnEfstEnd(b | 0, d | 0, e | 0, g | 0, this);
	}
}

/** the CGameActor members of the status code, for the actor stand-in (RagEffectRenderer's ACTOR_PROTOTYPE) */
export const StatusChangeMethods = {
	StatusChange,
	PlayerStatusChangeSent,
	SetTetraBall,
	ApplyEffectState,
	SetHatEffect,
	SetEffectState,
	SetEffectInstance,
	ReapplySkillEffects
};
