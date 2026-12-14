/**
 * Renderer/Effects/Skill/EfstActions.js
 *
 * The client's CEfstAction classes (Contents/Skills/SkillAction*.cpp, SkillInfo.cpp): what a status draws on its
 * actor as it begins (OnEfstBegin), ends (OnEfstEnd) and is sent again (OnEfstUpdate), and the chat messages the
 * player gets for it (GetEfstBeginMessage / GetEfstEndMessage), registered by status id (EfstActionRegistrar).
 *
 * Most statuses only spawn named ez2streffect.bson effects (CEZ2STREffectMgr::EffectId) or effects by id on their
 * actor and retire them at the end: those are rows of NAMED_STATUSES, built into classes below. The others (the
 * animal forms, the counted and stepped statuses, change size, show effect, the talismans...) are written out.
 *
 * Written for roBrowser to do what the official client does, checked call by call against the reference port
 * (tests/reference/gen/EfstActionHandlers.gen.js) by tests/renderer/EfstActionsDiff.test.js.
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { CEfstAction } from './SkillActionCommon.js';

// ---------------------------------------------------------------- client constants

/** CGameActor::SendMsg(AM_DELETE_EFFECT, id): takes one of the actor's effects with that id off (ActorEnums.h) */
const AM_DELETE_EFFECT = 109;
/** ServiceOptions' TT_MIN_EFFECT_ON_OFF ("minimise effects", TalkType.h) */
const TT_MIN_EFFECT_ON_OFF = 229;
/** CGameActor::shapeShift: the animal forms (EFST_WEREWOLF, EFST_WERERAPTOR) */
const SHAPESHIFT_NONE = 0;
const SHAPESHIFT_WEREWOLF = 1;
const SHAPESHIFT_WERERAPTOR = 2;
/** the chat colours of a status's messages (0x00BBGGRR): cyan as a buff begins, red as it ends; the debuffs swapped */
const COLOR_ON = 0xffff00;
const COLOR_OFF = 0xff;
/** CEffect::SetScale of Gender Change's effects */
const GENDER_CHANGE_SCALE = 1.5;
/** Charging Pierce's hit sound */
const CHARGING_PIERCE_HIT_WAVE = 'effect\\DK_CHARGINGPIERCE3.wav';
/** CChangeSizeEffect::scaleParameter per point of the status's value (a percentage) */
const CHANGE_SIZE_STEP = Math.fround(0.01);

// ---------------------------------------------------------------- helpers

/** CEZ2STREffectMgr::EffectId: a named effect's id, -1 when ez2streffect.bson has none */
function effectId(name) {
	return rt.g_state.g_ez2strEffectMgr.EffectId(name);
}

/** an effect's id: an EF id as it is, a name through EffectId */
function idOf(effect) {
	return typeof effect === 'string' ? effectId(effect) : effect;
}

/** g_effectMgr->Spawn(actor, effect, origin, 0, -1, 0, 0): an effect following the actor */
function spawnOn(actor, effect) {
	const aid = actor.render.accountId;
	return rt.g_effectMgr.Spawn(aid, idOf(effect), vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
}

/** g_effectMgr->Retire(actor, effect) */
function retireOn(actor, effect) {
	const aid = actor.render.accountId;
	rt.g_effectMgr.Retire(aid, idOf(effect));
}

/** the actor's effect launched on it (EffectActor::LaunchEffect) */
function launchOn(actor, id) {
	return actor.LaunchEffect(id, vec3(0.0, 0.0, 0.0), 0.0);
}

/** every effect of that id the actor launched, taken off one by one (AM_DELETE_EFFECT while HasId) */
function deleteLaunched(actor, id) {
	while (actor.HasId(id)) {
		actor.SendMsg(null, AM_DELETE_EFFECT, id, 0, 0, 0, 0, 0);
	}
}

/** printf's %02d */
function twoDigits(value) {
	return String(value).padStart(2, '0');
}

/** LookupMessage (MessageTable.h): msgstringtable's line; set by the wiring (DB.getMessage), none until then */
let lookupMessage = () => null;

/** @param {function(number): string|null} lookup */
export function setMessageLookup(lookup) {
	lookupMessage = lookup;
}

/** EfstActionMessage { text, color } */
function message(id, color) {
	return { text: lookupMessage(id), color };
}

// ---------------------------------------------------------------- the statuses drawn by their names

/** OnEfstUpdate: OnEfstBegin(efstId, value, 0, 0, actor, false) again, with or without an actor */
const AGAIN = 'again';
/** OnEfstUpdate: the same, only with an actor */
const AGAIN_WITH_ACTOR = 'again with actor';

/**
 * The statuses whose handlers only spawn and retire effects on their actor (CEfstAction subclasses), each row the
 * methods its class has:
 *  begin    OnEfstBegin: spawn these (names, or EF ids), with an actor; `restart` ends the status first
 *  launch   OnEfstBegin: the actor launches this EF effect
 *  end      OnEfstEnd: retire these
 *  removeLaunched  OnEfstEnd: the launched effect taken off
 *  update   OnEfstUpdate: AGAIN, AGAIN_WITH_ACTOR, or these names spawned again (the loop of a two-part start)
 *  messages [begin MSI, end MSI] (MSGSTRINGID.h) of GetEfstBeginMessage / GetEfstEndMessage (begin null: none);
 *           `debuff` swaps their colours
 */
const NAMED_STATUSES = {
	// SkillActionTroubadour.cpp:326, 334
	CEfstAction_AIN_RHAPSODY: { launch: EF.EF_STATUS_RES_DOWN, messages: [3797, 3798], debuff: true },
	// SkillActionAlitea.cpp:1234
	CEfstAction_ALPHA_PHASE: { messages: [4670, 4671] },
	// SkillActionAlitea.cpp:1261
	CEfstAction_AT_APEX_PHASE: { messages: [4682, 4683] },
	// SkillInfo.cpp:2957
	CEfstAction_BLOCK_SEAL: {
		begin: [
			'npc_block_seal_start',
			'npc_block_seal_loop_bottom',
			'npc_block_seal_loop',
			EF.EF_BLOCK_SEAL_GRAVITY_CONTROL
		],
		end: [EF.EF_BLOCK_SEAL_GRAVITY_CONTROL, 'npc_block_seal_loop_bottom', 'npc_block_seal_loop'],
		update: AGAIN
	},
	// SkillActionDruid.cpp:419
	CEfstAction_BLOOD_HOWLING: { messages: [4646, 4647] },
	// SkillInfo.cpp:3397
	CEfstAction_BREAKINGLIMIT: { begin: ['breakinglimit_buff'], end: ['breakinglimit_buff'], update: AGAIN },
	// SkillActionWindHawk.cpp:114
	CEfstAction_CALAMITYGALE: {
		begin: ['calumitygale_loop'],
		end: ['calumitygale_loop'],
		update: AGAIN,
		messages: [3805, 3806]
	},
	// SkillInfo.cpp:2489
	CEfstAction_CHARGINGPIERCE: { messages: [null, 3746] },
	// SkillInfo.cpp:1576, 1627
	CEfstAction_DANCING_KNIFE: {
		begin: [
			'dancing_knife_skill_bottom_begin',
			'dancing_knife_skill_bottom_loop',
			'dancing_knife_skill_begin',
			'dancing_knife_skill_loop'
		],
		end: [
			'dancing_knife_skill_bottom_begin',
			'dancing_knife_skill_bottom_loop',
			'dancing_knife_skill_begin',
			'dancing_knife_skill_loop'
		],
		update: AGAIN
	},
	// SkillActionSkyEmperor.cpp:558
	CEfstAction_DAWN_MOON: {
		begin: ['ske_rising_moon_04', 'ske_rising_moon_05'],
		end: ['ske_rising_moon_05'],
		update: ['ske_rising_moon_05']
	},
	// SkillActionDruid.cpp:491
	CEfstAction_ENRAGE_RAPTOR: { messages: [4650, 4651] },
	// SkillActionDruid.cpp:387
	CEfstAction_ENRAGE_WOLF: { messages: [4644, 4645] },
	// SkillActionAlitea.cpp:1288
	CEfstAction_FLIP_FLAP: { messages: [4678, 4679] },
	// SkillActionAlitea.cpp:1325
	CEfstAction_FLIP_FLAP_TARGET: { begin: ['aero_sync_sync'], messages: [4680, 4681] },
	// SkillInfo.cpp:2611
	CEfstAction_FROST_STORM: { begin: [EF.EF_NEW_BATTLE_W_HIT_2], end: [EF.EF_NEW_BATTLE_W_HIT_2], update: AGAIN },
	// SkillActionTroubadour.cpp:375
	CEfstAction_GEF_NOCTURN: { launch: EF.EF_STATUS_MRES_DOWN, messages: [3795, 3796], debuff: true },
	// SkillActionMeister.cpp:277
	CEfstAction_GRADUAL_GRAVITY: { launch: EF.EF_AGIUP3, removeLaunched: EF.EF_AGIUP3, update: AGAIN },
	// SkillInfo.cpp:2840
	CEfstAction_GROGGY: { begin: ['groggy_on_loop'], end: ['groggy_on_loop'], update: AGAIN },
	// SkillActionSoulAscetic.cpp:505
	CEfstAction_HEAVEN_AND_EARTH: {
		begin: ['soul_of_heaven_and_earth_buff'],
		end: ['soul_of_heaven_and_earth_buff'],
		update: AGAIN
	},
	// SkillActionNightWatch.cpp:654
	CEfstAction_HIDDEN_CARD: { begin: ['hiddencard_thunder'], end: ['hiddencard_thunder'], update: AGAIN },
	// SkillActionSpiritHandler.cpp:193
	CEfstAction_HOGOGONG: { begin: ['howling_of_chul_ho_scared'], end: ['howling_of_chul_ho_scared'], update: AGAIN },
	// SkillActionImperialGuard.cpp:660
	CEfstAction_IG_ATTACK_STANCE: {
		begin: ['new_attack_stance_loop_bottom'],
		end: ['new_attack_stance_loop_bottom'],
		update: AGAIN,
		messages: [3748, 3749]
	},
	// SkillActionImperialGuard.cpp:891
	CEfstAction_IG_GRAND_JUDGEMENT: {
		begin: ['new_grand_judgement_buff'],
		end: ['new_grand_judgement_buff'],
		update: AGAIN
	},
	// SkillActionImperialGuard.cpp:179
	CEfstAction_IG_GUARDIAN_SHIELD: {
		begin: ['new_guardianshield_buff_start', 'new_guardianshield_buff_loop'],
		end: ['new_guardianshield_buff_loop'],
		update: AGAIN,
		messages: [3752, 3753]
	},
	// SkillActionImperialGuard.cpp:736, 924
	CEfstAction_IG_GUARD_STANCE: {
		begin: ['new_guard_stance_loop_bottom'],
		end: ['new_guard_stance_loop_bottom'],
		update: AGAIN,
		messages: [3750, 3751]
	},
	// SkillActionImperialGuard.cpp:246
	CEfstAction_IG_HOLY_SHIELD: {
		begin: ['new_holy_shield_loop', 'new_holy_shield_loop_bottom'],
		end: ['new_holy_shield_loop', 'new_holy_shield_loop_bottom'],
		update: AGAIN,
		messages: [3756, 3757]
	},
	// SkillActionImperialGuard.cpp:451
	CEfstAction_IG_ULTIMATE_SACRIFICE: {
		begin: ['ultimate_sacrifice_buff'],
		end: ['ultimate_sacrifice_buff'],
		update: AGAIN
	},
	// SkillActionKarnos.cpp:750
	CEfstAction_IRON_HOWLING: { messages: [4662, 4663] },
	// SkillActionTroubadour.cpp:283
	CEfstAction_JAWAII_SERENADE: { launch: EF.EF_STATUS_SMATK_UP, messages: [3801, 3802] },
	// SkillActionTroubadour.cpp:193
	CEfstAction_KVASIR_SONATA: { messages: [3791, 3792] },
	// SkillActionSpiritHandler.cpp:274
	CEfstAction_MARINE_FESTIVAL: { begin: ['marine_festival_of_ki_sul'] },
	// SkillActionSkyEmperor.cpp:529
	CEfstAction_MIDNIGHT_MOON: {
		begin: ['ske_rising_moon_02', 'ske_rising_moon_03'],
		end: ['ske_rising_moon_03'],
		update: ['ske_rising_moon_03']
	},
	// SkillInfo.cpp:1975
	CEfstAction_MYSTERY_POWDER: {
		begin: ['mistery_powder_loop_bottom', 'mistery_powder_loop'],
		end: ['mistery_powder_loop_bottom', 'mistery_powder_loop'],
		update: AGAIN
	},
	// SkillActionTroubadour.cpp:472
	CEfstAction_MYSTIC_SYMPHONY: {
		begin: ['mysticsymphony_note'],
		end: ['mysticsymphony_note'],
		update: AGAIN,
		messages: [3793, 3794]
	},
	// SkillActionAlitea.cpp:897
	CEfstAction_NATURE_HARMONY: { messages: [4684, 4685] },
	// SkillActionDruid.cpp:645
	CEfstAction_NATURE_SHIELD: { messages: [4660, 4661] },
	// SkillActionShinkiroShiranui.cpp:559
	CEfstAction_NIGHTMARE: { begin: ['efst_nightmare'], end: ['efst_nightmare'], update: AGAIN },
	// SkillActionSkyEmperor.cpp:389
	CEfstAction_NOON_SUN: {
		begin: ['ske_rising_sun_02', 'ske_rising_sun_03'],
		end: ['ske_rising_sun_03'],
		update: ['ske_rising_sun_03']
	},
	// SkillActionDruid.cpp:523
	CEfstAction_PREENING: { messages: [4652, 4653] },
	// SkillActionTroubadour.cpp:234
	CEfstAction_PRON_MARCH: { launch: EF.EF_STATUS_PATK_UP, messages: [3803, 3804] },
	// SkillActionAlitea.cpp:720
	CEfstAction_PULSE_OF_MADNESS: { messages: [4668, 4669] },
	// SkillActionImperialGuard.cpp:419
	CEfstAction_REBOUND_S: { messages: [3754, 3755] },
	// SkillActionSkyEmperor.cpp:500
	CEfstAction_RISING_MOON: {
		begin: ['ske_rising_moon_00', 'ske_rising_moon_01'],
		end: ['ske_rising_moon_01'],
		update: ['ske_rising_moon_01']
	},
	// SkillActionSkyEmperor.cpp:360
	CEfstAction_RISING_SUN: {
		begin: ['ske_rising_sun_00', 'ske_rising_sun_01'],
		end: ['ske_rising_sun_01'],
		update: ['ske_rising_sun_01']
	},
	// SkillInfo.cpp:3444
	CEfstAction_RULEBREAK: { begin: ['rulebreak_buff'], end: ['rulebreak_buff'], update: AGAIN },
	// SkillActionSpiritHandler.cpp:300
	CEfstAction_SANDY_FESTIVAL: { begin: ['sandy_festival_of_ki_sul'] },
	// SkillInfo.cpp:2137
	CEfstAction_SERVANTWEAPON: { end: [EF.EF_DK_SERVANTWEAPON], messages: [null, 3745] },
	// SkillInfo.cpp:2174
	CEfstAction_SERVANT_SIGN: {
		begin: ['servant_sign_bottom', 'servant_sign'],
		end: ['servant_sign_bottom', 'servant_sign'],
		update: AGAIN
	},
	// SkillInfo.cpp:1056
	CEfstAction_SHADOW_WEAPON: { messages: [3766, 3767] },
	// SkillActionSkyEmperor.cpp:210
	CEfstAction_SKY_ENCHANT: {
		begin: ['ske_enchanting_sky_00', 'ske_enchanting_sky_01'],
		end: ['ske_enchanting_sky_01'],
		update: ['ske_enchanting_sky_01']
	},
	// SkillActionAlitea.cpp:1432
	CEfstAction_SOLID_STOMP: { messages: [4686, 4687] },
	// SkillActionSkyEmperor.cpp:675
	CEfstAction_STAR_BURST: { begin: [EF.EF_SKE_TWINKLING_GALAXY], end: [EF.EF_SKE_TWINKLING_GALAXY], update: AGAIN },
	// SkillActionSkyEmperor.cpp:418
	CEfstAction_SUNSET_SUN: {
		begin: ['ske_rising_sun_04', 'ske_rising_sun_05'],
		end: ['ske_rising_sun_05'],
		update: ['ske_rising_sun_05']
	},
	// SkillInfo.cpp:2875
	CEfstAction_TARGET_MARKER: {
		begin: ['target_marker_start', 'target_marker_loop'],
		end: ['target_marker_loop'],
		update: AGAIN
	},
	// SkillActionSpiritHandler.cpp:449
	CEfstAction_TEMPORARY_COMMUNION: {
		begin: ['temporary_communion_buff_bottom', 'temporary_communion_buff'],
		end: ['temporary_communion_buff_bottom', 'temporary_communion_buff'],
		update: AGAIN
	},
	// SkillActionDruid.cpp:791
	CEfstAction_TRUTH_OF_EARTH: { messages: [4654, 4655] },
	// SkillActionDruid.cpp:837
	CEfstAction_TRUTH_OF_ICE: { messages: [4658, 4659] },
	// SkillActionDruid.cpp:883
	CEfstAction_TRUTH_OF_WIND: { messages: [4656, 4657] },
	// SkillActionSoulAscetic.cpp:458
	CEfstAction_T_FIVETH_GOD: {
		begin: ['circle_directions_elements_loop'],
		end: ['circle_directions_elements_loop'],
		update: AGAIN
	},
	// SkillInfo.cpp:2087
	CEfstAction_VIGOR: { begin: ['vigor_buff'], end: ['vigor_buff'], update: AGAIN, messages: [null, 3747] },
	// SkillActionKarnos.cpp:818
	CEfstAction_WIND_VEIL: {
		begin: ['wild_veil', 'wild_veil_bottom'],
		end: ['wild_veil', 'wild_veil_bottom'],
		update: AGAIN_WITH_ACTOR,
		messages: [4664, 4665]
	},
	// SkillActionAlitea.cpp:1450
	CEfstAction_ZEPHYR_LINK: {
		begin: ['zephyr_link', 'zephyr_link_bottom'],
		restart: true,
		end: ['zephyr_link', 'zephyr_link_bottom'],
		update: AGAIN_WITH_ACTOR
	}
};

/** a status's messages as GetEfstBeginMessage / GetEfstEndMessage, for the classes that have them */
function messageMethods([beginId, endId], debuff) {
	const [onColor, offColor] = debuff ? [COLOR_OFF, COLOR_ON] : [COLOR_ON, COLOR_OFF];
	const methods = {
		GetEfstEndMessage() {
			return message(endId, offColor);
		}
	};
	if (beginId !== null) {
		methods.GetEfstBeginMessage = function () {
			return message(beginId, onColor);
		};
	}
	return methods;
}

/** a row of NAMED_STATUSES as its class's methods */
function namedStatusMethods(spec) {
	const methods = {};
	if (spec.begin || spec.launch) {
		methods.OnEfstBegin = function (efstId, value, value2, value3, actor, flag) {
			if (!actor) {
				return;
			}
			if (spec.restart) {
				this.OnEfstEnd(efstId, value, value2, value3, actor);
			}
			if (spec.launch) {
				launchOn(actor, spec.launch);
			}
			for (const effect of spec.begin || []) {
				spawnOn(actor, effect);
			}
		};
	}
	if (spec.end || spec.removeLaunched) {
		methods.OnEfstEnd = function (efstId, value, value2, value3, actor) {
			if (!actor) {
				return;
			}
			for (const effect of spec.end || []) {
				retireOn(actor, effect);
			}
			if (spec.removeLaunched) {
				deleteLaunched(actor, spec.removeLaunched);
			}
		};
	}
	if (spec.update === AGAIN) {
		methods.OnEfstUpdate = function (efstId, value, value2, value3, actor) {
			this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
		};
	} else if (spec.update === AGAIN_WITH_ACTOR) {
		methods.OnEfstUpdate = function (efstId, value, value2, value3, actor) {
			if (actor) {
				this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
			}
		};
	} else if (spec.update) {
		methods.OnEfstUpdate = function (efstId, value, value2, value3, actor) {
			if (actor) {
				for (const effect of spec.update) {
					spawnOn(actor, effect);
				}
			}
		};
	}
	return Object.assign(methods, spec.messages ? messageMethods(spec.messages, spec.debuff) : {});
}

/** a class of that name over a base, with these methods on its prototype (as a class body's) */
function defineClass(name, Base, methods) {
	const cls = { [name]: class extends Base {} }[name];
	for (const [key, method] of Object.entries(methods)) {
		Object.defineProperty(cls.prototype, key, { value: method, writable: true, configurable: true });
	}
	return cls;
}

// ---------------------------------------------------------------- the statuses written out

/** a form on the actor (ResetAnimalForm's and ApplyAnimalForm's shared lines): the player's skill mode too */
function applyShapeShift(actor, form) {
	if (rt.g_session.m_aid === actor.render.accountId) {
		rt.g_session.SetPlayerSkillMode(form);
	}
	actor.SetShapeShift(form);
	actor.SetSprJob(actor.GetShapeShiftJob());
}

/**
 * The animal forms' base (SkillActionAlitea.cpp:611-668): the form set on the actor (its sprite job, and the
 * player's skill mode), back to the human form when the status ends with a puff ('return')
 */
class CEfstAction_AnimalForm extends CEfstAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		this.ResetAnimalForm(actor);
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}

	ResetAnimalForm(actor) {
		if (!actor) {
			return;
		}
		applyShapeShift(actor, SHAPESHIFT_NONE);
		spawnOn(actor, 'return');
		actor.SetBodyPaletteName();
	}

	ApplyAnimalForm(actor, form) {
		if (actor) {
			applyShapeShift(actor, form);
		}
	}
}

/** an animal form's status: the form, its palette */
function animalForm(name, form, messages) {
	return defineClass(name, CEfstAction_AnimalForm, {
		OnEfstBegin(efstId, value, value2, value3, actor, flag) {
			if (actor) {
				this.ApplyAnimalForm(actor, form);
				actor.SetBodyPaletteName();
			}
		},
		...messageMethods(messages, false)
	});
}

/** Druid's Werewolf (SkillActionDruid.cpp:1059, 1161) */
const CEfstAction_WEREWOLF = animalForm('CEfstAction_WEREWOLF', SHAPESHIFT_WEREWOLF, [4642, 4643]);
/** Druid's Wereraptor (SkillActionDruid.cpp:355, 1170) */
const CEfstAction_WERERAPTOR = animalForm('CEfstAction_WERERAPTOR', SHAPESHIFT_WERERAPTOR, [4648, 4649]);

/**
 * A status drawn by one effect its class picks from the status's 4th value (GetEffectId, -1 for none)
 * (SkillActionAlitea.cpp:565-640)
 */
class CEfstAction_BasicAction extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (actor) {
			const id = this.GetEffectId(efstId, value3) | 0;
			if (id >= 0) {
				rt.g_effectMgr.Spawn(actor.render.accountId, id, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
			}
		}
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			const id = this.GetEffectId(efstId, value3) | 0;
			if (id >= 0) {
				rt.g_effectMgr.Retire(actor.render.accountId, id);
			}
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		if (actor) {
			this.OnEfstBegin(efstId, value, value2, value3, actor, 0);
		}
	}
}

/** a stepped status's end: every step's effect retired (the client does not check the actor) */
function retireSteps(action, efstId, actor, steps) {
	for (let step = 1; step <= steps; ++step) {
		const aid = actor.render.accountId;
		rt.g_effectMgr.Retire(aid, action.GetEffectId(efstId, step));
	}
}

/** Ground Grow (SkillActionDruid.cpp:657, 666): steps 1..11 'ground_grow_00'..'_10', step 12 'ground_grow_full' */
class CEfstAction_GROUND_GROW extends CEfstAction_BasicAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		retireSteps(this, efstId, actor, 12);
	}

	GetEffectId(efstId, step) {
		const index = step - 1;
		if (index < 0 || index > 11) {
			return -1;
		}
		return effectId('ground_grow_' + (index === 11 ? 'full' : twoDigits(index))) | 0;
	}
}

/**
 * Nature Protection (SkillActionDruid.cpp:694-716): the actor's protected form, then the base's effect; the saved
 * form back at the end
 */
class CEfstAction_NATURE_PROTECTION extends CEfstAction_BasicAction {
	GetEffectId(efstId, step) {
		return effectId('nature_protection') | 0;
	}

	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (actor) {
			actor.ApplyNatureProtection();
		}
		super.OnEfstBegin(efstId, value, value2, value3, actor, flag);
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			actor.ApplySavedShapeShift();
		}
		super.OnEfstEnd(efstId, value, value2, value3, actor);
	}
}
Object.assign(CEfstAction_NATURE_PROTECTION.prototype, messageMethods([4666, 4667], false));

/** Thundering Rod (SkillActionDruid.cpp:718, 727): steps 1..6 'thundering_rod_00'..'_05' */
class CEfstAction_THUNDERING_ROD extends CEfstAction_BasicAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		retireSteps(this, efstId, actor, 6);
	}

	GetEffectId(efstId, step) {
		const index = step - 1;
		return index >= 0 && index < 6 ? effectId('thundering_rod_' + twoDigits(index)) | 0 : -1;
	}
}

/** Thundering Rod at its most (SkillActionDruid.cpp:739-753) */
class CEfstAction_THUNDERING_ROD_MAX extends CEfstAction_BasicAction {
	GetEffectId(efstId, step) {
		return effectId('thundering_rod_full') | 0;
	}
}
Object.assign(CEfstAction_THUNDERING_ROD_MAX.prototype, messageMethods([4688, 4689], false));

/**
 * Change size (SkillInfo.cpp:926-966): the actor's CChangeSizeEffect (made if it has none) scaled to the status's
 * value, a percentage
 */
class CEfstAction_ChangeSize extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (!actor) {
			return;
		}
		const aid = actor.render.accountId | 0;
		const effect =
			rt.g_effectMgr.Find(aid, EF.EF_CHANGE_SIZE) ||
			rt.g_effectMgr.Spawn(aid, EF.EF_CHANGE_SIZE, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
		if (effect) {
			effect.scaleParameter = Math.fround(Math.fround(value) * CHANGE_SIZE_STEP);
		}
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			rt.g_effectMgr.Retire(actor.render.accountId, EF.EF_CHANGE_SIZE);
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}
}
class CEfstAction_ChangeSizeMonster extends CEfstAction_ChangeSize {}
class CEfstAction_ChangeSizeNPC extends CEfstAction_ChangeSize {}

/**
 * The server's show-effect statuses (SkillInfo.cpp:974-1011): the actor's CShowEffect (made if it has none) keeps
 * the status's effect (its value) under the status id; the last one gone retires it
 */
class CEfstAction_ShowEffect extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (!actor) {
			return;
		}
		const aid = actor.render.accountId | 0;
		const effect =
			rt.g_effectMgr.Find(aid, EF.EF_SHOW_EFFECT) ||
			rt.g_effectMgr.Spawn(aid, EF.EF_SHOW_EFFECT, vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
		if (effect) {
			effect.Add(efstId, value);
		}
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (!actor) {
			return;
		}
		const aid = actor.render.accountId | 0;
		const effect = rt.g_effectMgr.Find(aid, EF.EF_SHOW_EFFECT);
		if (effect) {
			effect.Remove(efstId);
			if ((effect.Count() | 0) <= 0) {
				rt.g_effectMgr.Retire(aid, EF.EF_SHOW_EFFECT);
			}
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}
}
class CEfstAction_ShowEffect1 extends CEfstAction_ShowEffect {}
class CEfstAction_ShowEffect2 extends CEfstAction_ShowEffect {}
class CEfstAction_ShowEffect3 extends CEfstAction_ShowEffect {}

/** the Insane statuses' outline colours (0xAARRGGBB): yellow, orange, red */
const INSANE_OUTLINES = [0xfffff200 | 0, 0xffff7f27 | 0, 0xffed1c24 | 0];

/** an Insane level's begin: the status ended first, its effects, the actor's outline */
function beginInsane(action, level, efstId, value, value2, value3, actor) {
	if (!actor) {
		return;
	}
	action.OnEfstEnd(efstId, value, value2, value3, actor);
	spawnOn(actor, 'efst_insane_0' + level);
	spawnOn(actor, 'efst_insane_bottom_0' + level);
	actor.outlineColor = INSANE_OUTLINES[level - 1];
}

/** Insane (SkillActionAlitea.cpp:1481-1507): its effects, the actor outlined; the outline off at the end */
class CEfstAction_INSANE extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		beginInsane(this, 1, efstId, value, value2, value3, actor);
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			actor.outlineColor = 0;
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		if (actor) {
			this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
		}
	}
}

/** Insane's second level (SkillActionAlitea.cpp:1510) */
class CEfstAction_INSANE2 extends CEfstAction_INSANE {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		beginInsane(this, 2, efstId, value, value2, value3, actor);
	}
}

/** Insane's third level (SkillActionAlitea.cpp:1523) */
class CEfstAction_INSANE3 extends CEfstAction_INSANE {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		beginInsane(this, 3, efstId, value, value2, value3, actor);
	}
}

/**
 * Charging Pierce's count (SkillInfo.cpp:2495-2522): with a target (the 2nd value) the hit on it and its sound
 * (from the player); else the count on the actor's charge effect
 */
class CEfstAction_CHARGINGPIERCE_COUNT extends CEfstAction {
	OnEfstBegin(efstId, value, targetId, value3, actor, flag) {
		if (targetId) {
			this.OnEfstEnd(efstId, value, targetId, 0, actor);
			const target = rt.g_modeMgr.GetGameMode().scene.GetGameActorByAidIncludeMe(targetId);
			if (target) {
				rt.g_effectMgr.Spawn(targetId, effectId('chargingpierce_hit'), vec3(0.0, 0.0, 0.0), 0, -1, 0, 0);
				const player = rt.g_modeMgr.GetGameMode().scene.player;
				const x = Math.fround(target.render.position.x - player.render.position.x);
				const z = Math.fround(target.render.position.z - player.render.position.z);
				rt.g_soundMgr.PlayWave(CHARGING_PIERCE_HIT_WAVE, x, 0.0, z, 250, 40, 1.0, 0);
			}
		} else if (actor) {
			const effect = rt.g_effectMgr.Spawn(
				actor.render.accountId,
				EF.EF_DK_CHARGINGPIERCE,
				vec3(0.0, 0.0, 0.0),
				0,
				-1,
				0,
				0
			);
			if (effect) {
				effect.SetCount(value);
			}
		}
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			rt.g_effectMgr.Retire(actor.render.accountId, EF.EF_DK_CHARGINGPIERCE);
		}
	}
}

/** Chop Chop (SkillActionKarnos.cpp:870): every claw and whirlwind of the actor taken off */
class CEfstAction_CHOP_CHOP extends CEfstAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (!actor) {
			return;
		}
		for (const id of [EF.EF_KR_CHOP_CHOP, EF.EF_KR_CHOP_CHOP_WHIRLWIND]) {
			let effect;
			while ((effect = rt.g_effectMgr.Find(actor.render.accountId, id))) {
				rt.g_effectMgr.Retire(effect, 1);
			}
		}
	}
}

/** Furious Storm (SkillActionAlitea.cpp:1186): its cast and the storm's four rounds of effects retired */
class CEfstAction_FURIOS_STORM extends CEfstAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (!actor) {
			return;
		}
		retireOn(actor, 'thundering_cast');
		for (let round = 0; round < 4; ++round) {
			for (const name of ['furios_storm_a', 'furios_storm_a_bottom', 'furios_storm_b', 'furios_storm_b_bottom']) {
				retireOn(actor, name);
			}
		}
	}
}

/** Gender Change (SkillInfo.cpp:968, 1593, 1610): its cast and loop, then the change, at 1.5 times their size */
class CEfstAction_GenderChange extends CEfstAction {
	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}

	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (actor) {
			spawnScaled(actor, 'gender_change_cast');
			spawnScaled(actor, 'gender_change_loop');
		}
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			retireOn(actor, 'gender_change_loop');
			retireOn(actor, 'gender_change_cast');
			spawnScaled(actor, 'gender_change');
		}
	}
}

function spawnScaled(actor, name) {
	const effect = spawnOn(actor, name);
	if (effect) {
		effect.SetScale(GENDER_CHANGE_SCALE);
	}
}

/** Intensive Aim's marks: 'intensive_aim_00'..'_10' and the full one, all retired */
function retireAimMarks(actor) {
	for (let count = 0; count <= 10; ++count) {
		retireOn(actor, 'intensive_aim_' + twoDigits(count));
	}
	retireOn(actor, 'intensiveaim_full');
}

/** Intensive Aim (SkillActionNightWatch.cpp:233): its marks off */
class CEfstAction_INTENSIVE_AIM extends CEfstAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			retireAimMarks(actor);
		}
	}
}

/** Intensive Aim's count (SkillActionNightWatch.cpp:208, 227): the mark of the count (the full one too at 10) */
class CEfstAction_INTENSIVE_AIM_COUNT extends CEfstAction {
	OnEfstBegin(efstId, count, value2, value3, actor, flag) {
		if (!actor) {
			return;
		}
		retireAimMarks(actor);
		spawnOn(actor, 'intensive_aim_' + twoDigits(count));
		if (count === 10) {
			spawnOn(actor, 'intensiveaim_full');
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}
}

/**
 * Shadow Clock (SkillActionShinkiroShiranui.cpp:583-605): a puff where the actor hides, the actor greyed (the client
 * does not check the actor as it begins)
 */
class CEfstAction_SHADOW_CLOCK extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		rt.g_effectMgr.Spawn(0, effectId('kagekakusi'), actor.render.position, 0, -1, 0, 0);
		launchOn(actor, EF.EF_GRAYBODY);
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			deleteLaunched(actor, EF.EF_GRAYBODY);
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		if (actor) {
			launchOn(actor, EF.EF_GRAYBODY);
		}
	}
}

/**
 * Shadow Exceed (SkillInfo.cpp:1082-1111, 1685): the actor's trail (EF_KAGEMUSYA), once, only when the status is
 * shown (the flag; an update always is); all of it off at the end
 */
class CEfstAction_SHADOW_EXCEED extends CEfstAction {
	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			deleteLaunched(actor, EF.EF_KAGEMUSYA);
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 1);
	}

	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (!actor || !flag) {
			return;
		}
		if (!actor.HasId(EF.EF_KAGEMUSYA)) {
			launchOn(actor, EF.EF_KAGEMUSYA);
		}
	}
}
Object.assign(CEfstAction_SHADOW_EXCEED.prototype, messageMethods([3762, 3763], false));

/** a talisman's mark (SkillActionSoulAscetic.cpp:255-360): the mark again at its frame, played to its end at the end */
function talisman(name, frame) {
	return defineClass(name, CEfstAction, {
		OnEfstBegin(efstId, value, value2, value3, actor, flag) {
			if (actor) {
				rt.g_effectMgr.Retire(actor.render.accountId, EF.EF_TALISMAN_MARK);
				rt.g_effectMgr.Spawn(
					actor.render.accountId,
					EF.EF_TALISMAN_MARK,
					actor.render.position,
					0,
					frame,
					0,
					0
				);
			}
		},
		OnEfstEnd(efstId, value, value2, value3, actor) {
			if (actor) {
				const effect = rt.g_effectMgr.Find(actor.render.accountId, EF.EF_TALISMAN_MARK);
				if (effect) {
					effect.PlayEnd();
				}
			}
		},
		OnEfstUpdate(efstId, value, value2, value3, actor) {
			this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
		}
	});
}

/** Unlimit (SkillInfo.cpp:1021-1040, 1563): its floor, and its loop unless effects are minimised */
class CEfstAction_UNLIMIT extends CEfstAction {
	OnEfstBegin(efstId, value, value2, value3, actor, flag) {
		if (!actor) {
			return;
		}
		spawnOn(actor, 'unlimit_loop_bottom');
		if (!rt.g_serviceOptions.Get(TT_MIN_EFFECT_ON_OFF)) {
			spawnOn(actor, 'unlimit_loop');
		}
	}

	OnEfstUpdate(efstId, value, value2, value3, actor) {
		this.OnEfstBegin(efstId, value, 0, 0, actor, 0);
	}

	OnEfstEnd(efstId, value, value2, value3, actor) {
		if (actor) {
			retireOn(actor, 'unlimit_loop_bottom');
			retireOn(actor, 'unlimit_loop');
		}
	}
}

// ---------------------------------------------------------------- the classes and the registrar

/** the classes, by name */
export const classes = {
	...Object.fromEntries(
		Object.entries(NAMED_STATUSES).map(([name, spec]) => [
			name,
			defineClass(name, CEfstAction, namedStatusMethods(spec))
		])
	),
	CEfstAction_AnimalForm,
	CEfstAction_WEREWOLF,
	CEfstAction_WERERAPTOR,
	CEfstAction_BasicAction,
	CEfstAction_GROUND_GROW,
	CEfstAction_NATURE_PROTECTION,
	CEfstAction_THUNDERING_ROD,
	CEfstAction_THUNDERING_ROD_MAX,
	CEfstAction_ChangeSize,
	CEfstAction_ChangeSizeMonster,
	CEfstAction_ChangeSizeNPC,
	CEfstAction_ShowEffect,
	CEfstAction_ShowEffect1,
	CEfstAction_ShowEffect2,
	CEfstAction_ShowEffect3,
	CEfstAction_INSANE,
	CEfstAction_INSANE2,
	CEfstAction_INSANE3,
	CEfstAction_CHARGINGPIERCE_COUNT,
	CEfstAction_CHOP_CHOP,
	CEfstAction_FURIOS_STORM,
	CEfstAction_GenderChange,
	CEfstAction_INTENSIVE_AIM,
	CEfstAction_INTENSIVE_AIM_COUNT,
	CEfstAction_SHADOW_CLOCK,
	CEfstAction_SHADOW_EXCEED,
	CEfstAction_T_FIRST_GOD: talisman('CEfstAction_T_FIRST_GOD', 1),
	CEfstAction_T_SECOND_GOD: talisman('CEfstAction_T_SECOND_GOD', 2),
	CEfstAction_T_THIRD_GOD: talisman('CEfstAction_T_THIRD_GOD', 3),
	CEfstAction_T_FOURTH_GOD: talisman('CEfstAction_T_FOURTH_GOD', 4),
	CEfstAction_UNLIMIT
};

/** EfstActionRegistrar: a status id (EFST_*) -> its class's name (as the converted EFST_ACTION_REGISTRY) */
export const registry = {
	722: 'CEfstAction_UNLIMIT', // EFST_UNLIMIT
	1014: 'CEfstAction_GRADUAL_GRAVITY',
	1172: 'CEfstAction_SERVANTWEAPON',
	1173: 'CEfstAction_SERVANT_SIGN',
	1174: 'CEfstAction_CHARGINGPIERCE',
	1175: 'CEfstAction_CHARGINGPIERCE_COUNT',
	1178: 'CEfstAction_VIGOR',
	1192: 'CEfstAction_SHADOW_EXCEED',
	1193: 'CEfstAction_DANCING_KNIFE',
	1202: 'CEfstAction_IG_GUARD_STANCE',
	1203: 'CEfstAction_IG_ATTACK_STANCE',
	1204: 'CEfstAction_IG_GUARDIAN_SHIELD', // EFST_GUARDIAN_S
	1217: 'CEfstAction_REBOUND_S',
	1220: 'CEfstAction_IG_HOLY_SHIELD', // EFST_HOLY_S
	1221: 'CEfstAction_IG_ULTIMATE_SACRIFICE', // EFST_ULTIMATE_S
	1222: 'CEfstAction_IG_GRAND_JUDGEMENT', // EFST_SPEAR_SCAR
	1226: 'CEfstAction_SHADOW_WEAPON',
	1252: 'CEfstAction_CALAMITYGALE',
	1256: 'CEfstAction_MYSTIC_SYMPHONY',
	1257: 'CEfstAction_KVASIR_SONATA',
	1259: 'CEfstAction_GEF_NOCTURN',
	1260: 'CEfstAction_AIN_RHAPSODY',
	1262: 'CEfstAction_JAWAII_SERENADE',
	1263: 'CEfstAction_PRON_MARCH',
	1345: 'CEfstAction_INTENSIVE_AIM',
	1346: 'CEfstAction_INTENSIVE_AIM_COUNT',
	1354: 'CEfstAction_HIDDEN_CARD',
	1360: 'CEfstAction_T_FIRST_GOD',
	1361: 'CEfstAction_T_SECOND_GOD',
	1362: 'CEfstAction_T_THIRD_GOD',
	1363: 'CEfstAction_T_FOURTH_GOD',
	1364: 'CEfstAction_T_FIVETH_GOD',
	1365: 'CEfstAction_HEAVEN_AND_EARTH',
	1366: 'CEfstAction_HOGOGONG',
	1367: 'CEfstAction_MARINE_FESTIVAL',
	1368: 'CEfstAction_SANDY_FESTIVAL',
	1377: 'CEfstAction_TEMPORARY_COMMUNION',
	1383: 'CEfstAction_BREAKINGLIMIT',
	1384: 'CEfstAction_RULEBREAK',
	1385: 'CEfstAction_RISING_SUN',
	1386: 'CEfstAction_NOON_SUN',
	1387: 'CEfstAction_SUNSET_SUN',
	1388: 'CEfstAction_RISING_MOON',
	1389: 'CEfstAction_MIDNIGHT_MOON',
	1390: 'CEfstAction_DAWN_MOON',
	1391: 'CEfstAction_STAR_BURST',
	1392: 'CEfstAction_SKY_ENCHANT',
	1393: 'CEfstAction_SHADOW_CLOCK',
	1395: 'CEfstAction_NIGHTMARE',
	1420: 'CEfstAction_ChangeSizeNPC', // EFST_CHANGE_SIZE
	1421: 'CEfstAction_ChangeSizeMonster', // EFST_CHANGE_SIZE_MONSTER
	1422: 'CEfstAction_ShowEffect1',
	1423: 'CEfstAction_ShowEffect2',
	1424: 'CEfstAction_ShowEffect3',
	1453: 'CEfstAction_TARGET_MARKER',
	1454: 'CEfstAction_BLOCK_SEAL',
	1455: 'CEfstAction_FROST_STORM',
	1456: 'CEfstAction_GROGGY',
	1559: 'CEfstAction_GenderChange',
	1665: 'CEfstAction_MYSTERY_POWDER',
	1675: 'CEfstAction_WEREWOLF',
	1676: 'CEfstAction_ENRAGE_WOLF',
	1678: 'CEfstAction_BLOOD_HOWLING',
	1680: 'CEfstAction_WERERAPTOR',
	1681: 'CEfstAction_ENRAGE_RAPTOR',
	1682: 'CEfstAction_PREENING',
	1684: 'CEfstAction_TRUTH_OF_ICE',
	1685: 'CEfstAction_TRUTH_OF_WIND',
	1686: 'CEfstAction_TRUTH_OF_EARTH',
	1687: 'CEfstAction_NATURE_SHIELD',
	1692: 'CEfstAction_IRON_HOWLING',
	1693: 'CEfstAction_WIND_VEIL',
	1695: 'CEfstAction_THUNDERING_ROD',
	1696: 'CEfstAction_THUNDERING_ROD_MAX',
	1697: 'CEfstAction_GROUND_GROW',
	1698: 'CEfstAction_NATURE_PROTECTION',
	1702: 'CEfstAction_INSANE',
	1703: 'CEfstAction_INSANE2',
	1704: 'CEfstAction_INSANE3',
	1705: 'CEfstAction_ALPHA_PHASE',
	1706: 'CEfstAction_FLIP_FLAP',
	1707: 'CEfstAction_FLIP_FLAP_TARGET',
	1708: 'CEfstAction_AT_APEX_PHASE', // EFST_APEX_PHASE
	1710: 'CEfstAction_ZEPHYR_LINK',
	1712: 'CEfstAction_SOLID_STOMP',
	1713: 'CEfstAction_NATURE_HARMONY',
	1715: 'CEfstAction_PULSE_OF_MADNESS',
	1721: 'CEfstAction_CHOP_CHOP', // EFST_TASK_CHOP_CHOP
	1722: 'CEfstAction_FURIOS_STORM' // EFST_TASK_FURIOS_STORM
};

/**
 * @param {number} efstId
 * @return {boolean} CSkillActionMgr::HasEfstAction: a CEfstAction is registered for the status
 */
export function hasEfstAction(efstId) {
	return Object.prototype.hasOwnProperty.call(registry, efstId);
}

/**
 * CreateEfstAction: a new action for the status (each call its own, as the client's std::unique_ptr), or null
 * @param {number} efstId
 * @return {CEfstAction|null}
 */
export function createEfstAction(efstId) {
	return hasEfstAction(efstId) ? new classes[registry[efstId]]() : null;
}
