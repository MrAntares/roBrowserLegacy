/**
 * @module Renderer/Effects/RagEffect/SkillEffectInfo
 *
 * data.grf's lua files/skilleffectinfo/SkillEffectInfoList.lub, as its SkillEffectInfo_F functions read it
 * (HaveSkillEffectInfo, GetTargetEffectNum/ID, GetGroundEffectNum/ID, GetTargetEffectWaveFileName,
 * GetEffectWaveFileName). The client loads it at start (CSession, Session.cpp) for CSession::PlaySkillTargetEffect
 * and PlaySkillGroundEffect (JobInheritance.cpp). Read with Wasmoon after skillinfoz/skillid.lub,
 * skilleffectinfo/effectid.lub and actorstate.lub; the wave names are CP949.
 *
 * The `effect` ids and `onTarget` are GetEffectNum/GetEffectID and IsOnTarget, for LaunchLuaSkillEffect
 * (ReceiveSkillUse's default case); groundWave is GetEffectWaveFileName, which it plays too.
 *
 * A listed skill with no effect still counts: HaveSkillEffectInfo is true, so PlaySkillEffect and
 * PlayGroundSkillEffect stop there.
 */

/** skill id -> { target: effect ids, ground: effect ids, effect: effect ids, onTarget, targetWave, groundWave } */
export const SKILL_EFFECT_INFO = {
	751: { target: [864], targetWave: 'effect\\EF_DecAgility.wav', onTarget: true },
	754: { effect: [1149], onTarget: true },
	755: { target: [1150], effect: [1150], onTarget: true },
	2552: { effect: [1134] },
	2554: { target: [1066], targetWave: 'effect\\RL_BANISHING_BUSTER.wav' },
	2555: { targetWave: 'effect\\RL_B_TRAP.wav' },
	2556: { groundWave: 'effect\\RL_FLICKER.wav', effect: [153] },
	2557: { target: [1078], targetWave: 'effect\\RL_S_STORM.wav' },
	2558: { effect: [1137] },
	2560: { targetWave: 'effect\\RL_C_MARKER.wav' },
	2561: { target: [647], groundWave: 'effect\\데스페라도.wav', effect: [1133] },
	2562: { targetWave: 'effect\\RL_H_MINE.wav' },
	2564: { effect: [1140] },
	2566: { target: [1068], targetWave: 'effect\\RL_D_TAIL.wav' },
	2567: { targetWave: 'effect\\RL_FIRE_RAIN.wav' },
	2568: { effect: [1138] },
	2569: { targetWave: 'effect\\RL_AM_BLAST.wav' },
	2570: { target: [1067], targetWave: 'effect\\RL_SLUGSHOT.wav' },
	2574: { groundWave: 'effect\\t_피링.wav', effect: [1198] },
	2576: { effect: [399, 1223, 1230] },
	2577: { groundWave: 'effect\\t_피링.wav', effect: [1199] },
	2579: { effect: [1229] },
	2582: { target: [1202] },
	2586: { groundWave: 'effect\\so_elemental_shield.wav', effect: [1231] },
	2588: { effect: [1219] },
	2590: { groundWave: 'effect\\t_피링.wav', effect: [1197] },
	2592: { groundWave: 'effect\\g데모닉화이어.wav', effect: [1218] },
	2594: { target: [1220], targetWave: 'effect\\wizard_sightrasher.wav' },
	2600: { target: [1233] },
	2602: { groundWave: 'effect\\t_에너지방출.wav', effect: [1204], onTarget: true },
	2603: { effect: [547], onTarget: true },
	2606: { target: [1209], targetWave: 'effect\\t_치잉.wav' },
	2607: { groundWave: 'effect\\ef_signum.wav', effect: [1234] },
	2609: { effect: [1209] },
	2610: { target: [1208, 1242], targetWave: 'effect\\hunter_landmine.wav' },
	3004: { target: [996], groundWave: 'effect\\cru_holy cross.wav', onTarget: true },
	3005: { target: [997], targetWave: 'effect\\T_전기.wav', onTarget: true },
	3006: {
		target: [990],
		targetWave: 'effect\\폭염룡.wav',
		groundWave: 'effect\\닌자_던지기.wav',
		effect: [983],
		onTarget: true
	},
	3007: { groundWave: 'effect\\T_회오리차기.wav', effect: [981, 986] },
	3008: { target: [330], groundWave: 'effect\\닌자_던지기.wav' },
	3009: { ground: [984, 1000, 1002], groundWave: 'effect\\T_회오리차기.wav' },
	3011: {},
	3013: {},
	3014: {},
	3015: {},
	3016: {},
	3017: {},
	3018: {},
	3019: { target: [1008], groundWave: 'effect\\닌자_던지기.wav', effect: [989], onTarget: true },
	3020: {},
	3021: {},
	3022: { groundWave: 'effect\\ab_renovatio.wav', effect: [999] },
	3023: { effect: [991] },
	3024: { target: [1001], targetWave: 'effect\\t_에너지방출.wav', onTarget: true },
	3025: { target: [169], targetWave: 'effect\\mon_금강불괴.wav', onTarget: true },
	3026: { target: [1010], targetWave: 'effect\\t_따듯한마법.wav', onTarget: true },
	3027: { target: [1011], targetWave: 'effect\\sign_up.wav', onTarget: true },
	3029: { target: [1009], targetWave: 'effect\\t_에너지방출.wav', onTarget: true },
	3031: { target: [135], onTarget: true },
	3032: { target: [699], onTarget: true },
	3033: { target: [52], onTarget: true },
	3034: { target: [314], onTarget: true },
	3035: {},
	5050: { target: [1123], targetWave: 'effect\\su_grooming.wav', onTarget: true },
	5051: { target: [1098], targetWave: 'effect\\su_shrimpparty.wav', onTarget: true },
	5053: { target: [1124], targetWave: 'effect\\su_chattering.wav', onTarget: true }
};
