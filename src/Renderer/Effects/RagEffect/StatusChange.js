/**
 * Renderer/Effects/RagEffect/StatusChange.js
 *
 * CGameActor::SendMsg(AM_STATUS_CHANGE) (Status/StatusChangeEffects.js, from GameObject.cpp): the
 * effects, sounds and screen effects the client starts or ends on an actor when one of its statuses
 * (EFST_*) turns on or off. CGameMode::ApplyStatusChange (GameModePackets.cpp) sends it for every
 * other actor, and for the player from its last line, which only some statuses reach
 * (PlayerStatusChangeSent); CPlayer::ReapplySkillEffects relaunches the player's on a new map.
 *
 * roBrowser's own handler (Engine/MapEngine/Entity.js onEntityStatusChange) keeps the statuses it
 * already draws, and the sprite side of every status (state, action, job, palettes, riding): on the
 * actor stand-in those setters do nothing. The converted code plays the rest.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import StatusConst from 'DB/Status/StatusConst.js';
import * as rt from './CppRuntime.js';
import { vec3 } from './CppRuntime.js';
import { EF } from './RagEffectData.js';
import { STATUS_CHANGE_IDS } from '../Status/StatusChangeEffects.js';
import { actorFor } from './RagEffectRenderer.js';
import { applyAnimalForm } from './SkillActions.js';
import { hasEfstAction } from './EfstActions.js';
import { EFST } from '../Status/StatusIds.js';

const CLIENT_IDS = new Set(STATUS_CHANGE_IDS);

/**
 * The statuses onEntityStatusChange draws itself (its cases with an effect, a look or a state of
 * their own): the client's case for them is not played on top of it.
 */
const ROBROWSER_IDS = new Set();

/** the songs ZC_MSG_STATE_CHANGE2 drops (CGameMode::ReceiveStatusChangeExtended) */
const EXTENDED_DROPPED = new Set(
	[
		'WHISTLE',
		'ASSASSINCROSS',
		'POEMBRAGI',
		'APPLEIDUN',
		'HUMMING',
		'DONTFORGETME',
		'FORTUNEKISS',
		'SERVICEFORYOU',
		'RICHMANKIM',
		'ETERNALCHAOS',
		'DRUMBATTLEFIELD',
		'RINGNIBELUNGEN',
		'ROKISWEIL',
		'INTOABYSS',
		'SIEGFRIED',
		'UNLIMITED_HUMMING_VOICE',
		'MUSICAL_INTERLUDE',
		'JAWAII_SERENADE',
		'PRON_MARCH'
	].map(name => (Object.prototype.hasOwnProperty.call(EFST, name) ? EFST[name] : StatusConst[name]))
);

/**
 * CGameMode::ReceiveStatusChangeExtended: whether ZC_MSG_STATE_CHANGE2 (0x43f) drops the status before
 * ApplyStatusChange (a song), and so its icon and effects
 *
 * @param {number} type the EFST
 * @return {boolean}
 */
export function droppedByExtended(type) {
	return EXTENDED_DROPPED.has(type);
}

/**
 * @param {Iterable<number>} ids statuses roBrowser's own handler draws
 */
export function setRoBrowserStatusIds(ids) {
	ROBROWSER_IDS.clear();
	for (const id of ids) {
		ROBROWSER_IDS.add(id);
	}
}

/**
 * @param {number} status EFST_* id
 * @return {boolean} the converted AM_STATUS_CHANGE plays this status
 */
export function playsStatus(status) {
	// a status with no case of its own reaches the default, its CEfstAction (EfstActions.js)
	return (CLIENT_IDS.has(status) || hasEfstAction(status)) && !ROBROWSER_IDS.has(status);
}

/**
 * CGameMode::ApplyStatusChange, or CGameMode::ReceiveStatusChangeNotice for ZC_MSG_STATE_CHANGE (0x196, no values,
 * the packet a status's end comes in): AM_STATUS_CHANGE on the actor
 *
 * @param {Entity} entity
 * @param {number} status EFST_* id (type)
 * @param {number} on 1 on, 0 off
 * @param {Array<number>} values value1, value2, value3
 * @param {number} flag 1 for a status the actor already has as it comes into view (ZC_EFST_SET_ENTER)
 * @param {boolean} notice ZC_MSG_STATE_CHANGE: its handler's own route to the player
 */
export function clientStatusChange(entity, status, on, values = [], flag = 0, notice = false) {
	// ApplyStatusChange takes EFST_WEAPONPROPERTY (64) as value1 + 897, the status of that element; the notice keeps it
	const type = status === EFST_WEAPONPROPERTY && !notice ? (values[0] | 0) + 897 : status;
	if (!entity) {
		return;
	}
	const player = entity.GID === rt.g_session.m_aid;
	if (player) {
		notePlayerStatus(type, on, values, notice);
	}
	// CEfstAction_WEREWOLF / CEfstAction_WERERAPTOR: the form the form skills' effects need
	applyAnimalForm(entity, type, !!on);
	if (!ROBROWSER_IDS.has(type)) {
		applyStatusChangeOwn(entity, type, on, values, player, notice);
	}
	// a status roBrowser draws itself still ends the body effects the client's cast launched for it
	if (!on && ROBROWSER_IDS.has(type)) {
		endCastBodyEffects(entity, type);
	}
	// ReceiveStatusChangeNotice: another actor gets AM_STATUS_CHANGE first, then the off switch runs (for the
	// player and online party members); the player's own AM_STATUS_CHANGE comes after it, from the last line
	const noticeOff = notice && !on && !ROBROWSER_IDS.has(type);
	if (noticeOff && player) {
		applyNoticeOff(entity, type, player);
	}
	if (!playsStatus(type)) {
		if (noticeOff && !player) {
			applyNoticeOff(entity, type, player);
		}
		return;
	}
	const actor = actorFor(entity);
	if (!player) {
		actor.StatusChange(type, on ? 1 : 0, values[0] | 0, values[1] | 0, flag | 0, values[2] | 0);
		if (noticeOff) {
			applyNoticeOff(entity, type, player);
		}
		return;
	}
	if (player) {
		// the player: Flower Leaf, Ray of Protection and Ice Explosion are sent from their own case in the on switch
		// (value1 only); the rest only by the handler's last line, which the statuses its switches return for never
		// reach
		if (!notice && on && PLAYER_SENT_FROM_CASE.has(type)) {
			actor.StatusChange(type, on ? 1 : 0, values[0] | 0, 0, 0, 0);
		}
		if (!actor.PlayerStatusChangeSent(type, on ? 1 : 0, notice ? 1 : 0)) {
			return;
		}
	}
	actor.StatusChange(type, on ? 1 : 0, values[0] | 0, values[1] | 0, flag | 0, values[2] | 0);
}

/**
 * The statuses roBrowser draws itself whose client case, off, only deletes the actor's body effects (EF_REDBODY,
 * EF_AURABLADE…). The client's cast launches those (SkillUseEffect: Berserk, Aura Blade, Kaite, Concentration…)
 * and its AM_STATUS_CHANGE off deletes them; without it they loop on after the status.
 */
const CAST_BODY_OFF = new Set([
	2, 25, 31, 68, 86, 103, 105, 107, 110, 121, 122, 153, 161, 165, 166, 167, 188, 207, 263, 334, 473
]);
const EFST_STEELBODY = 87;

/**
 * @param {Entity} entity
 * @param {number} type EFST_* id that just went off
 */
function endCastBodyEffects(entity, type) {
	if (type === EFST_STEELBODY) {
		// its case also flips the actor's virtue bit; only its deletes
		const actor = actorFor(entity);
		while (actor.HasId(EF.EF_STEELBODY)) {
			actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_STEELBODY, 0, 0, 0, 0, 0);
			actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_SU_STOOP, 0, 0, 0, 0, 0);
		}
		return;
	}
	if (CAST_BODY_OFF.has(type)) {
		actorFor(entity).StatusChange(type, 0, 0, 0, 0, 0);
	}
}

/** the effects CGameMode::ApplyStatusChange launches itself (GameModePackets.cpp), apart from AM_STATUS_CHANGE */
const PLAYER_LAUNCHES = {
	434: EF.EF_HEARTASURA, // EFST_SIREN
	439: EF.EF_CIRCLEPOWER3, // EFST_SONG_OF_MANA
	441: EF.EF_CIRCLEPOWER4, // EFST_DANCE_WITH_WUG
	451: EF.EF_CIRCLEPOWER5 // EFST_LERADS_DEW
};
const EFST_SPELLFIST = 432;
const EFST_NETHERWORLD = 433;
const EFST_WUGDASH = 358;
const EFST_MARSHOFABYSS = 354;
const EFST_SOULCURSE = 1125;

/** SPELLFIST's element (value3 & 0xFF, a bolt skill): the effects on the actor */
function spawnSpellFist(aid, value3) {
	const element = value3 & 0xff;
	const ids =
		element === 19 // MG_FIREBOLT
			? [EF.EF_NEW_SPELLFIST_FIRE, EF.EF_NEW_SPELLFIST_FIRE_BOTTOM]
			: element === 20 // MG_LIGHTNINGBOLT
				? [EF.EF_NEW_SPELLFIST_WIND]
				: element === 14 // MG_COLDBOLT
					? [EF.EF_NEW_SPELLFIST_WATER, EF.EF_NEW_SPELLFIST_WATER_BOTTOM]
					: [];
	for (const id of ids) {
		rt.g_effectMgr.Spawn(aid, id, vec3(0, 0, 0), 0, -1, 0, 0);
	}
}

/**
 * CGameMode::ApplyStatusChange's own effects: Spell Fist on another actor (before anything else, on or
 * off); for the player or an online party member its on switch (Soul Curse, Spell Fist) and off switch
 * (Soul Curse); for the player alone a few launches of its own, and the deletes of its off switch.
 * CGameMode::ReceiveStatusChangeNotice (notice) has none of the on ones: its on switch only plays Chase Walk's
 * sound; its off switch ends Soul Curse and Deep Sleep as this one (the rest is applyNoticeOff).
 */
function applyStatusChangeOwn(entity, type, on, values, player, notice) {
	const aid = entity.GID;
	if (!notice && !player && type === EFST_SPELLFIST) {
		spawnSpellFist(aid, values[2] | 0);
	}
	if (!player && !rt.g_session.IsPartyMember(aid, 1)) {
		return;
	}
	// Deep Sleep on the player: its sleep icon (AM_MAKE_SLEEP_EFFECT / AM_DELETE_SLEEP_EFFECT); the notice's on
	// switch has no case for it
	if (player && type === EFST_DEEP_SLEEP && !(notice && on)) {
		actorFor(entity).SendMsg(null, on ? AM_MAKE_SLEEP_EFFECT : AM_DELETE_SLEEP_EFFECT, 0, 0, 0, 0, 0, 0);
	}
	if (!on) {
		if (type === EFST_SOULCURSE) {
			rt.g_effectMgr.Retire(aid, EF.EF_QSCARABA_VISUAL);
		}
		if (player && !notice) {
			applyStatusChangeOff(entity, type, values);
		}
		return;
	}
	// Chase Walk's step, on either packet (GameModePackets.cpp:6326, GameModeNotices.cpp:5943)
	if (player && type === EFST_CHASEWALK2) {
		rt.g_soundMgr.PlayWave(CHASEWALK_WAVE, 0, 0, 0, 250, 40, 1, 0);
	}
	if (notice) {
		return;
	}
	if (type === EFST_SOULCURSE) {
		rt.g_effectMgr.Spawn(aid, EF.EF_QSCARABA_VISUAL, vec3(0, 0, 0), 0, -1, 0, 0);
		// effect\s포이즌버스터.wav (cp949)
		rt.g_soundMgr.PlayWave(
			'effect\x5cs\xc6\xf7\xc0\xcc\xc1\xf0\xb9\xf6\xbd\xba\xc5\xcd.wav',
			0,
			0,
			0,
			250,
			40,
			1,
			0
		);
	} else if (type === EFST_SPELLFIST) {
		spawnSpellFist(aid, values[2] | 0);
	}
	if (!player) {
		return;
	}
	const actor = actorFor(entity);
	if (PLAYER_LAUNCHES[type] !== undefined) {
		actor.SendMsg(null, AM_DELETE_EFFECT, PLAYER_LAUNCHES[type], 0, 0, 0, 0, 0);
		actor.LaunchEffect(PLAYER_LAUNCHES[type], vec3(0, 0, 0), 0);
	} else if (type === EFST_NETHERWORLD) {
		actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_NPC_STOP, 0, 0, 0, 0, 0);
	} else if (type === EFST_WUGDASH) {
		actor.LaunchEffect(EF.EF_BUNSINJYUTSU2, vec3(0, 0, 0), 0);
	} else if (type === EFST_MARSHOFABYSS) {
		actor.LaunchEffect(EF.EF_SPR_MASH, vec3(0, 0, 0), 0);
	}
}

/**
 * CGameMode::ApplyStatusChange's off switch for the player, its deletes (GameModePackets.cpp:6995-7330): the elemental
 * charm of Summon's stage, and the ends of Rolling Cutter's count, Siren's heart, Netherworld's stop and Warg Dash's
 * copies, as the notice's off switch has them
 */
function applyStatusChangeOff(entity, type, values) {
	const actor = actorFor(entity);
	if (type >= EFST_SUMMON1 && type <= EFST_SUMMON5) {
		actor.SendMsg(null, AM_DELETE_EFFECT, SUMMON_CHARMS[(values[0] | 0) & 3], 0, 0, 0, 0, 0);
	} else if (
		type === EFST_ROLLINGCUTTER ||
		type === EFST_SIREN ||
		type === EFST_NETHERWORLD ||
		type === EFST_WUGDASH
	) {
		applyNoticeOff(entity, type, true);
	}
}

/**
 * CGameMode::ReceiveStatusChangeNotice's off switch (ZC_MSG_STATE_CHANGE, state 0), its effect lines: for the
 * player and online party members. For the player it is the only place these end, AM_STATUS_CHANGE being sent
 * to the player only from the handler's last line. Soul Curse's (EF_QSCARABA_VISUAL) is in applyStatusChangeOwn.
 */
function applyNoticeOff(entity, type, player) {
	const aid = entity.GID;
	if (!player && !rt.g_session.IsPartyMember(aid, 1)) {
		return;
	}
	const retire = id => {
		const effect = rt.g_effectMgr.Find(aid, id);
		if (effect) {
			rt.g_effectMgr.Retire(effect, 1);
		}
		return effect;
	};
	const actor = actorFor(entity);
	const deleteAll = id => {
		while (actor.HasId(id)) {
			actor.SendMsg(null, AM_DELETE_EFFECT, id, 0, 0, 0, 0, 0);
		}
	};
	switch (type) {
		case EFST_ROLLINGCUTTER:
			if (player) {
				for (let i = 0; i < 10; ++i) {
					rt.g_effectMgr.Retire(aid, EF.EF_NEW_ROLLINGCUTTER_COUNT_01 + i);
					rt.g_effectMgr.Retire(aid, EF.EF_MINEFFECT_ROLLINGCUTTER_01 + i);
				}
			}
			break;
		case EFST_SIREN:
			if (player) {
				actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_HEARTASURA, 0, 0, 0, 0, 0);
			}
			break;
		case EFST_NETHERWORLD:
			if (player) {
				actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_NPC_STOP, 0, 0, 0, 0, 0);
			}
			break;
		case EFST_WUGDASH:
			if (player) {
				deleteAll(EF.EF_BUNSINJYUTSU2);
			}
			break;
		case EFST_HANDICAPSTATE_ICEEXPLO:
			if (player) {
				actor.SendMsg(null, AM_RETURN_COLOR, 0, 0, 0, 0, 0, 0);
			}
			break;
		case EFST_DARKCROW:
			if (player) {
				deleteAll(EF.EF_GC_DARKCROW);
			}
			break;
		case EFST_C_MARKER:
			if (player) {
				deleteAll(EF.EF_C_MAKER);
			}
			break;
		case EFST_RELIEVE_DAMAGE:
			retire(EF.EF_TETRA_VORTEX_CORE_REUSE);
			break;
		case EFST_LOCKON_LASER:
			actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_MAGIC_CIRCLE_1, 0, 0, 0, 0, 0);
			break;
		case EFST_HELLS_PLANT_ARMOR:
			actor.SendMsg(null, AM_DELETE_EFFECT, EF.EF_POK_MAGIC, 0, 0, 0, 0, 0);
			break;
		case EFST_DRAGONIC_AURA:
			retire(EF.EF_DRAGONIC_AURA_BUFF);
			retire(EF.EF_DRAGONIC_AURA_BUFF_BOTTOM);
			break;
		case EFST_CLIMAX:
			retire(EF.EF_CLIMAX);
			break;
		case EFST_D_MACHINE:
			if (retire(EF.EF_NEW_D_MACHINE)) {
				rt.g_effectMgr.Spawn(aid, EF.EF_NEW_D_MACHINE_END, vec3(0, 0, 0), 0, -1, 0, 0);
			}
			break;
	}
}

const EFST_ROLLINGCUTTER = 339;
const EFST_SIREN = 434;
const EFST_HANDICAPSTATE_ICEEXPLO = 710;
const EFST_DARKCROW = 730;
const EFST_C_MARKER = 755;
const EFST_CLIMAX = 1152;
const EFST_HELLS_PLANT_ARMOR = 1165;
const EFST_RELIEVE_DAMAGE = 1166;
const EFST_LOCKON_LASER = 1167;
const EFST_DRAGONIC_AURA = 1176;
const EFST_D_MACHINE = 1237;
const AM_RETURN_COLOR = 128;
const AM_DELETE_EFFECT = 109;
const AM_MAKE_SLEEP_EFFECT = 69;
const AM_DELETE_SLEEP_EFFECT = 70;
const EFST_DEEP_SLEEP = 435;
const EFST_WEAPONPROPERTY = 64;
const EFST_FLOWER_LEAF = 675;
const EFST_RAY_OF_PROTECTION = 676;
const EFST_HEAD_EQUIPMENT_EFFECT = 895;
const EFST_CHASEWALK2 = 182;
const EFST_SUMMON1 = 363;
const EFST_SUMMON5 = 367;
const EFST_MADOGEAR_TYPE = 1149;
const EFST_E_SLASH_COUNT = 1196;
const EFST_ABYSSFORCEWEAPON = 1244;
const EFST_DAILYSENDMAILCNT = 824;
/** EFST_ATTACK_PROPERTY_NOTHING: the first of the ten element statuses EFST_WEAPONPROPERTY turns into */
const EFST_ATTACK_PROPERTY_FIRST = 897;
/** the player's own AM_STATUS_CHANGE from their case in ApplyStatusChange's on switch (GameModePackets.cpp:6707-6724) */
const PLAYER_SENT_FROM_CASE = new Set([EFST_FLOWER_LEAF, EFST_RAY_OF_PROTECTION, EFST_HANDICAPSTATE_ICEEXPLO]);
/** the elemental charms of EFST_SUMMON1-5's stage (value1 & 3): fire, wind, water, ground */
const SUMMON_CHARMS = [EF.EF_CHOOKGI_FIRE, EF.EF_CHOOKGI_WIND, EF.EF_CHOOKGI_WATER, EF.EF_CHOOKGI_GROUND];
const CHASEWALK_WAVE = 'lava_golem_move.wav';
/** CGameMode::IsExcludedSkillEffectId (GameMode.cpp:1338): EFST_ATTHASTE_INFINITY, EFST_MOVHASTE_INFINITY */
const EXCLUDED_SKILL_EFFECT_IDS = new Set([40, 42]);

/**
 * g_activeSkillEffects (ReceiveStatusChangeNotice / ApplyStatusChange): the player's statuses, newest
 * last; a status sent again replaces its entry (a head equipment effect, each value its own)
 */
const _playerStatuses = [];

function removePlayerStatuses(matches) {
	for (let index = _playerStatuses.length - 1; index >= 0; index--) {
		if (matches(_playerStatuses[index])) {
			_playerStatuses.splice(index, 1);
		}
	}
}

/**
 * ApplyStatusChange's ActiveSkillEffect (GameModePackets.cpp:6000-6025): the values it keeps of the packet's, the
 * others 0 (uninitialised in the client)
 */
function activeSkillEffect(type, values) {
	const [value1, value2, value3] = [values[0] | 0, values[1] | 0, values[2] | 0];
	const entry = { id: type, value1: 0, value2: 0, value3: 0 };
	if (type >= EFST_SUMMON1 && type <= EFST_SUMMON5) {
		entry.value1 = value1 & 3;
	} else if (type === EFST_ROLLINGCUTTER || type === EFST_HEAD_EQUIPMENT_EFFECT || type === EFST_MADOGEAR_TYPE) {
		entry.value1 = value1;
	}
	if (type === EFST_CLIMAX || type === EFST_E_SLASH_COUNT) {
		entry.value1 = value1;
	} else if (type === EFST_ABYSSFORCEWEAPON) {
		entry.value1 = value2;
	} else if (hasEfstAction(type)) {
		entry.value1 = value1;
		entry.value2 = value2;
		entry.value3 = value3;
	}
	return entry;
}

/**
 * The player's g_activeSkillEffects as the packet handlers keep them
 *
 * @param {number} type EFST_* id (EFST_WEAPONPROPERTY already its element's on ApplyStatusChange)
 * @param {number} on
 * @param {Array<number>} values
 * @param {boolean} notice ReceiveStatusChangeNotice (GameModeNotices.cpp:5822-5850, 6300-6340)
 */
function notePlayerStatus(type, on, values, notice) {
	if (notice) {
		if (on) {
			// no values; the excluded ids are kept twice
			if (!EXCLUDED_SKILL_EFFECT_IDS.has(type)) {
				removePlayerStatuses(entry => entry.id === type);
			}
			_playerStatuses.push({ id: type, value1: 0, value2: 0, value3: 0 });
			return;
		}
		removePlayerStatuses(entry => entry.id === type);
		// its case: every element status goes with it (it->id - 897U <= 9)
		if (type === EFST_WEAPONPROPERTY) {
			removePlayerStatuses(entry => (entry.id - EFST_ATTACK_PROPERTY_FIRST) >>> 0 <= 9);
		}
		return;
	}
	const same = value1 => entry =>
		entry.id === type && (entry.id !== EFST_HEAD_EQUIPMENT_EFFECT || entry.value1 === value1);
	if (!on) {
		removePlayerStatuses(same(values[0] | 0));
		return;
	}
	// the daily mail count is no status
	if (type === EFST_DAILYSENDMAILCNT) {
		return;
	}
	const entry = activeSkillEffect(type, values);
	removePlayerStatuses(same(entry.value1));
	_playerStatuses.push(entry);
}

/**
 * CGameMode::ReceiveStatusChangeList (ZC_EQUIPMENT_EFFECT): each id is EFST_HEAD_EQUIPMENT_EFFECT, whose
 * case is CGameActor::SetStackedEffect(id + EF_HAT_EFFECT_BASE). ApplyEffectState then follows HatEffect_F's
 * GetEffectType: 0 SetEffectState (the id's CEZ2STRScreenEffect), 1 SetHatEffect (GetHatEffectID's EF
 * effect), 2 both, 3 / 4 the costume's footprints (SetEffectInstance EF_FOOTPRINT / EF_FOOTPRINT_STR).
 * GetEffectType's 0 stands for an id it does not know, whose CEZ2STRScreenEffect has no allocator unless
 * hatEffectTable has it: nothing is drawn.
 *
 * @param {Entity} entity any unit: a player, monster, NPC
 * @param {number} id the hat effect id
 * @param {boolean} on
 */
export function equipmentEffect(entity, id, on) {
	actorFor(entity).SetStackedEffect(id + EF.EF_HAT_EFFECT_BASE, on);
}

/** a new character or a logout: no statuses kept */
export function clearPlayerStatuses() {
	_playerStatuses.length = 0;
}

/**
 * CPlayer::Initialize on a new map: CPlayer::ReapplySkillEffects relaunches the effects of the
 * player's statuses.
 * roBrowser's own handler keeps the statuses it draws.
 *
 * @param {Entity} entity the player
 */
export function reapplyPlayerStatuses(entity) {
	if (!entity) {
		return;
	}
	// g_activeSkillEffects is the status column's too (synced from the icons each pass): for this call
	// it holds the statuses as the client keeps them, values included
	const column = rt.g_activeSkillEffects.splice(0);
	rt.g_activeSkillEffects.push(..._playerStatuses.filter(entry => !ROBROWSER_IDS.has(entry.id)));
	try {
		actorFor(entity).ReapplySkillEffects();
	} finally {
		rt.g_activeSkillEffects.splice(0, rt.g_activeSkillEffects.length, ...column);
	}
}
