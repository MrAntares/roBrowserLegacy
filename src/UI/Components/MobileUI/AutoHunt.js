/**
 * UI/Components/MobileUI/AutoHunt.js
 *
 * Client-side Auto-Hunt Engine (Per-Character Profiles, Strict Attack/Buff Pickers,
 * Retaliation/Anti-KS/Combos, Debuff Cures, Camp Radius, Auto-Learned SC IDs,
 * 60 FPS Pathfinding Cap, AFK Farm Stats, Navigation Handoff, Fixed Auto-Potions
 * & Town/GvG/PvP Map Restrictions)
 */

import Preferences from 'Core/Preferences.js';
import Session from 'Engine/SessionStorage.js';
import EntityManager from 'Renderer/EntityManager.js';
import Network from 'Network/NetworkManager.js';
import PACKETVER from 'Network/PacketVerManager.js';
import PACKET from 'Network/PacketStructure.js';
import PathFinding from 'Utils/PathFinding.js';
import Altitude from 'Renderer/Map/Altitude.js';
import MapRenderer from 'Renderer/MapRenderer.js';
import UIManager from 'UI/UIManager.js';
import DB from 'DB/DBManager.js';
import SC from 'DB/Status/StatusConst.js';
import ItemType from 'DB/Items/ItemType.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';

const TICK_MS = 260;
const SKID_TELEPORT = 26;
const SKID_MO_CALLSPIRITS = 261;
const SKID_SA_AUTOSPELL = 279;
const SKID_ASC_EDP = 378;
const SKID_CH_SOULCOLLECT = 401;
const SKID_NJ_KUNAI = 524;
const SKID_NC_ARMSCANNON = 2278;
const SKID_GN_CARTCANNON = 2481;
const SKID_KO_HAPPOKUNAI = 3014;

const FLY_WING_IDS = [12887, 22699, 23277, 12323, 601];
const BUTTERFLY_WING_ITID = 602;
const CURE_ITEM_PANACEA = 525;
const CURE_ITEM_GREEN_POT = 506;
const CURE_ITEM_ROYAL_JELLY = 526;
const CURE_ITEM_HOLY_WATER = 523;

const AA_WALK_CELL = 12;
const SEARCH_SECTOR_SIZE = 24;
const MAX_REACH_CHECKS_PER_TICK = 4; // 60 FPS cap on crowded maps

/* =========================================================================
 * Map Restrictions: Disable Auto-Hunt on Towns, GvG & PvP Maps
 * ========================================================================= */
const TOWN_MAPS = new Set([
	'prontera',
	'morocc',
	'moc_ruins',
	'geffen',
	'payon',
	'pay_arche',
	'alberta',
	'izlude',
	'aldebaran',
	'xmas',
	'comodo',
	'yuno',
	'amatsu',
	'gonryun',
	'umbala',
	'niflheim',
	'louyang',
	'jawaii',
	'ayothaya',
	'einbroch',
	'einbech',
	'lighthalzen',
	'hugel',
	'rachel',
	'veins',
	'moscovia',
	'mid_camp',
	'manuk',
	'splendide',
	'brasilis',
	'dicastes01',
	'mora',
	'dewata',
	'malangdo',
	'malaya',
	'eclage',
	'lasagna',
	'rockridge',
	'verus04',
	'harboro1',
	'wolfvill',
	'icecastle',
	'ba_maison',
	'jor_tail',
	'new_1-1',
	'new_2-1',
	'new_3-1',
	'new_4-1',
	'new_5-1',
	'iz_int',
	'prt_in',
	'gef_tower',
	'aldeba_in',
	'payon_in01',
	'payon_in02',
	'payon_in03',
	'morocc_in',
	'izlude_in',
	'alberta_in',
	'yuno_in01',
	'yuno_in02',
	'yuno_in03',
	'yuno_in04',
	'yuno_in05',
	'cmd_in01',
	'cmd_in02',
	'xmas_in',
	'ama_in01',
	'ama_in02',
	'gon_in',
	'um_in',
	'nif_in',
	'lou_in01',
	'lou_in02',
	'ayo_in01',
	'ayo_in02',
	'ein_in01',
	'lhz_in01',
	'lhz_in02',
	'lhz_in03',
	'hu_in01',
	'ra_in01',
	've_in',
	've_in02',
	'mosk_in',
	'bra_in01',
	'dic_in01',
	'mal_in01',
	'mal_in02',
	'ma_in01',
	'ecl_in01',
	'lasa_in01',
	'har_in01',
	'prt_church',
	'prt_castle',
	'moc_castle',
	'sec_in01',
	'sec_in02',
	'sec_pri',
	'turbo_room',
	'pvp_y_room',
	'pvp_n_room'
]);

// Add any custom server towns, event maps, or arenas here (lowercase, without .rsw/.gat)
const CUSTOM_BLOCKED_MAPS = new Set([
	// 'custom_town',
	// 'event_arena'
]);

// Matches PvP rooms, Guild/WoE castles (FE/SE/TE), GvG arenas, and Battlegrounds
const PVP_GVG_MAP_REGEX =
	/^(pvp_|guild_vs|bat_|bg_|kv_|prtg_cas|gefg_cas|payg_cas|aldeg_cas|arug_cas|schg_cas|te_prtcas|te_aldecas|nguild_|rush_cas)/i;

let _lastBlockNotifyAt = 0;

function getAutoHuntBlockReason() {
	const mapName = getCurrentMapName().trim();
	const state = Session && Session.mapState ? Session.mapState : null;
	const flag = state && state.flag ? state.flag : null;

	// 1. Server MapState flags (GvG / WoE / PvP / Battleground / Arena / Jail)
	if (state) {
		const prop = Number(state.property) || 0;
		const type = Number(state.type) || 0;

		const isGvg =
			state.isAgitZone ||
			state.isGVG ||
			(flag && (flag.gvg || flag.siege || flag.agit)) ||
			prop === 3 || // MapProperty.AGITZONE
			type === 7 || // EVENT_GUILDWAR
			type === 8 || // AGIT
			type === 18; // AGIT_SIEGEV15
		if (isGvg) {
			return 'GvG / WoE map';
		}

		const isPvp =
			state.isPVPZone ||
			state.isPVP ||
			state.isBattleGround ||
			(flag && (flag.pvp || flag.battleground || flag.bg)) ||
			prop === 1 || // FREEPVPZONE
			prop === 2 || // EVENTPVPZONE
			type === 4 || // ARENA
			type === 5 || // PENALTY_FREEPKZONE
			type === 6 || // NOPENALTY_FREEPKZONE
			type === 15 || // JAIL
			type === 17 || // PORINGBATTLE
			type === 19 || // BATTLEFIELD
			type === 20; // PVP_TOURNAMENT
		if (isPvp) {
			return 'PvP / Battleground map';
		}

		if (type === 1) {
			// VILLAGE_IN
			return 'Town';
		}
	}

	if (!mapName) {
		return null;
	}

	// 2. Explicit custom list & PvP/GvG map-name fallback
	if (CUSTOM_BLOCKED_MAPS.has(mapName)) {
		return 'Restricted map';
	}
	if (PVP_GVG_MAP_REGEX.test(mapName)) {
		return 'PvP / GvG map';
	}

	// 3. Town check (static list + client TownInfo DB)
	if (TOWN_MAPS.has(mapName)) {
		return 'Town';
	}
	if (DB && typeof DB.getTownInfo === 'function') {
		try {
			const townInfo = DB.getTownInfo(mapName) || DB.getTownInfo(`${mapName}.rsw`);
			if (Array.isArray(townInfo) ? townInfo.length > 0 : !!townInfo) {
				return 'Town';
			}
		} catch (_e) {}
	}

	return null;
}

function notifyAutoHuntBlocked(reason, wasRunning) {
	const now = Date.now();
	if (now - _lastBlockNotifyAt < 1500) {
		return;
	}
	_lastBlockNotifyAt = now;

	const msg = wasRunning
		? `[Auto-Hunt] Stopped: disabled on ${reason}.`
		: `[Auto-Hunt] Disabled on ${reason}.`;

	if (ChatBox && typeof ChatBox.addText === 'function') {
		ChatBox.addText(msg, ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}
}

function resolveSC(key, fallbackId) {
	if (SC && key && typeof SC[key] === 'number') {
		return SC[key];
	}
	return typeof fallbackId === 'number' ? fallbackId : -1;
}

const SC_IDS = {
	COMBO: resolveSC('COMBOATTACK', 64),
	EXPLOSIONSPIRITS: resolveSC('EXPLOSIONSPIRITS', 86),
	BERSERK: resolveSC('BERSERK', 107),
	STONE: resolveSC('STONE', -1),
	FREEZE: resolveSC('FREEZE', -1),
	STUN: resolveSC('STUN', -1),
	SLEEP: resolveSC('SLEEP', -1),
	DEEPSLEEP: resolveSC('DEEPSLEEP', 435),
	SILENCE: resolveSC('SILENCE', -1),
	BLIND: resolveSC('BLIND', -1),
	POISON: resolveSC('POISON', -1),
	CURSE: resolveSC('CURSE', -1),
	CONFUSION: resolveSC('CONFUSION', -1),
	WEIGHT50: resolveSC('WEIGHTOVER50', resolveSC('WEIGHT50', 35)),
	WEIGHT90: resolveSC('WEIGHTOVER90', resolveSC('WEIGHT90', 36))
};

// Known Combo Skills (prioritized ahead of normal skills when SC_COMBO is active)
const COMBO_SKILL_IDS = new Set([
	272, // MO_CHAINCOMBO
	273, // MO_COMBOFINISH
	371, // CH_TIGERFIST
	372, // CH_CHAINCRUSH
	413, // TK_STORMKICK
	414, // TK_TURNKICK
	415, // TK_DOWNKICK
	416, // TK_COUNTER
	2326, // SR_DRAGONCOMBO
	2327, // SR_FALLENEMPIRE
	2328, // SR_TIGERCANNON
	2330 // SR_GATEOFHELL
]);

// Built-in Skill ID -> EFST/SC status mapping for live StatusIcons awareness
const SKILL_TO_SC = {
	8: resolveSC('ENDURE', 1),
	29: resolveSC('INC_AGI', 12),
	33: resolveSC('ANGELUS', 9),
	34: resolveSC('BLESSING', 10),
	45: resolveSC('CONCENTRATION', 3),
	60: resolveSC('TWOHANDQUICKEN', 2),
	66: resolveSC('IMPOSITIO', 15),
	67: resolveSC('SUFFRAGIUM', 16),
	68: resolveSC('ASPERSIO', 17),
	74: resolveSC('MAGNIFICAT', 20),
	75: resolveSC('GLORIA', 21),
	111: resolveSC('ADRENALINE', 23),
	112: resolveSC('WEAPONPERFECTION', 24),
	113: resolveSC('OVERTHRUST', 25),
	114: resolveSC('MAXIMIZEPOWER', 26),
	138: resolveSC('ENCPOISON', 6),
	139: resolveSC('POISONREACT', 7),
	157: resolveSC('ENERGYCOAT', 31),
	249: resolveSC('AUTOGUARD', 58),
	252: resolveSC('REFLECTSHIELD', 59),
	255: resolveSC('DEFENDER', 62),
	258: resolveSC('SPEARQUICKEN', 68),
	268: resolveSC('STEELBODY', 87),
	270: resolveSC('EXPLOSIONSPIRITS', 86),
	279: resolveSC('AUTOSPELL', 65),
	280: resolveSC('PROPERTYFIRE', 90),
	281: resolveSC('PROPERTYWATER', 91),
	282: resolveSC('PROPERTYWIND', 92),
	283: resolveSC('PROPERTYGROUND', 93),
	355: resolveSC('AURABLADE', 103),
	356: resolveSC('PARRYING', 104),
	357: resolveSC('LKCONCENTRATION', 105),
	359: resolveSC('BERSERK', 107),
	361: resolveSC('ASSUMPTIO', 110),
	378: resolveSC('EDP', 114),
	380: resolveSC('TRUESIGHT', 115),
	383: resolveSC('WINDWALK', 116),
	384: resolveSC('MELTDOWN', 117),
	386: resolveSC('CARTBOOST', 118),
	390: resolveSC('REJECTSWORD', 120),
	449: resolveSC('KAIZEL', 156),
	450: resolveSC('KAAHI', 157),
	451: resolveSC('KAUPE', 158),
	452: resolveSC('KAITE', 159),
	459: resolveSC('ADRENALINE2', 147),
	486: resolveSC('MAXOVERTHRUST', 188),
	508: resolveSC('GATLINGFEVER', 204),
	509: resolveSC('MADNESSCANCEL', 203),
	510: resolveSC('ADJUSTMENT', 202),
	532: resolveSC('NEN', 208),
	533: resolveSC('UTSUSEMI', 206),
	534: resolveSC('BUNSINJYUTSU', 207)
};

// Strict Skill Category Sets (Attack-only vs Buff-only vs Heal-only)
const SPECIAL_BUFF_SKILLS = new Set([
	12, // Safety Wall
	25, // Pneuma
	261, // Call Spirits
	279, // Auto Spell
	285, // Volcano
	286, // Deluge
	287, // Violent Gale
	288, // Land Protector
	362, // Basilica
	369, // Gospel
	401, // Soul Collect (Zen)
	2515 // Renovatio
]);

const HEAL_SKILL_IDS = new Set([
	28, // AL_HEAL
	35, // AL_CURE
	70, // PR_SANCTUARY
	72, // PR_RECOVERY
	142, // NV_FIRSTAID
	231, // AM_POTIONPITCHER
	478, // AM_SLIMPITCHER
	2043, // AB_HIGHNESSHEAL
	2051, // AB_CHEAL
	2515 // AB_RENOVATIO
]);

const UTILITY_NON_COMBAT_SKILLS = new Set([
	26, // AL_TELEPORT
	27, // AL_WARP
	41, // MC_VENDING
	54, // PR_RESURRECTION
	143 // NV_TRICKDEAD
]);

const OFFENSIVE_SELF_SKILLS = new Set([
	7, // SM_MAGNUM
	81, // WZ_SIGHTRASHER
	110, // BS_HAMMERFALL
	254, // CR_GRANDCROSS
	406, // ASC_METEORASSAULT
	528, // NJ_KAENSIN
	2006, // RK_IGNITIONBREAK
	2008, // RK_DRAGONBREATH
	2029, // GC_ROLLINGCUTTER
	2204, // WL_JACKFROST
	2279, // NC_POWERSWING
	2280, // NC_AXETORNADO
	2329, // SR_SKYNETBLOW
	2332, // SR_RAMPAGEBLASTER
	2336, // SR_EARTHSHAKER
	2476 // GN_CART_TORNADO
]);

const ITEM_TO_SC = {
	645: resolveSC('ATTHASTE_POTION1', 37),
	656: resolveSC('ATTHASTE_POTION2', 38),
	657: resolveSC('ATTHASTE_POTION3', 39),
	12016: resolveSC('MOVHASTE_POTION', 41),
	12208: resolveSC('EXPBOOST', 250),
	12210: resolveSC('ITEMBOOST', 251)
};

const AUTOSPELL_OPTIONS = [
	{ id: 0, name: 'Auto (Best Learned)', minLv: 1 },
	{ id: 21, name: 'Thunderstorm', minLv: 10 },
	{ id: 91, name: "Heaven's Drive", minLv: 10 },
	{ id: 15, name: 'Frost Diver', minLv: 7 },
	{ id: 90, name: 'Earth Spike', minLv: 7 },
	{ id: 17, name: 'Fire Ball', minLv: 4 },
	{ id: 13, name: 'Soul Strike', minLv: 4 },
	{ id: 19, name: 'Fire Bolt', minLv: 1 },
	{ id: 14, name: 'Cold Bolt', minLv: 1 },
	{ id: 20, name: 'Lightning Bolt', minLv: 1 },
	{ id: 11, name: 'Napalm Beat', minLv: 1 }
];

const ELE = {
	NEUTRAL: 0,
	WATER: 1,
	EARTH: 2,
	FIRE: 3,
	WIND: 4,
	POISON: 5,
	HOLY: 6,
	DARK: 7,
	GHOST: 8,
	UNDEAD: 9
};

const ELE_NAME_TO_ID = {
	neutral: ELE.NEUTRAL,
	water: ELE.WATER,
	earth: ELE.EARTH,
	fire: ELE.FIRE,
	wind: ELE.WIND,
	poison: ELE.POISON,
	holy: ELE.HOLY,
	dark: ELE.DARK,
	shadow: ELE.DARK,
	ghost: ELE.GHOST,
	undead: ELE.UNDEAD
};

const ARROWS = [
	{ id: 1750, ele: ELE.NEUTRAL, atk: 25 },
	{ id: 1751, ele: ELE.HOLY, atk: 30 },
	{ id: 1752, ele: ELE.FIRE, atk: 30 },
	{ id: 1753, ele: ELE.NEUTRAL, atk: 40 },
	{ id: 1754, ele: ELE.WATER, atk: 30 },
	{ id: 1755, ele: ELE.WIND, atk: 30 },
	{ id: 1756, ele: ELE.EARTH, atk: 30 },
	{ id: 1757, ele: ELE.GHOST, atk: 30 },
	{ id: 1758, ele: ELE.NEUTRAL, atk: 1 },
	{ id: 1759, ele: ELE.WATER, atk: 1 },
	{ id: 1760, ele: ELE.NEUTRAL, atk: 1 },
	{ id: 1761, ele: ELE.NEUTRAL, atk: 1 },
	{ id: 1762, ele: ELE.POISON, atk: 30 },
	{ id: 1763, ele: ELE.POISON, atk: 1 },
	{ id: 1764, ele: ELE.NEUTRAL, atk: 10 },
	{ id: 1768, ele: ELE.NEUTRAL, atk: 1 },
	{ id: 1769, ele: ELE.NEUTRAL, atk: 1 },
	{ id: 1765, ele: ELE.NEUTRAL, atk: 50 },
	{ id: 1766, ele: ELE.HOLY, atk: 50 },
	{ id: 1767, ele: ELE.DARK, atk: 30 },
	{ id: 1770, ele: ELE.NEUTRAL, atk: 30 },
	{ id: 1772, ele: ELE.HOLY, atk: 50 },
	{ id: 1773, ele: ELE.NEUTRAL, atk: 45 },
	{ id: 1774, ele: ELE.NEUTRAL, atk: 35 },
	{ id: 62032, ele: ELE.HOLY, atk: 30 },
	{ id: 62033, ele: ELE.NEUTRAL, atk: 40 },
	{ id: 62034, ele: ELE.EARTH, atk: 30 },
	{ id: 62035, ele: ELE.WIND, atk: 30 },
	{ id: 62036, ele: ELE.WATER, atk: 30 },
	{ id: 62037, ele: ELE.FIRE, atk: 30 },
	{ id: 62038, ele: ELE.HOLY, atk: 50 },
	{ id: 62039, ele: ELE.GHOST, atk: 30 },
	{ id: 62040, ele: ELE.NEUTRAL, atk: 30 },
	{ id: 62041, ele: ELE.NEUTRAL, atk: 50 },
	{ id: 62042, ele: ELE.POISON, atk: 30 },
	{ id: 62043, ele: ELE.DARK, atk: 30 }
];

const BULLETS = [
	{ id: 13200, ele: ELE.NEUTRAL, atk: 25, lv: 1 },
	{ id: 13201, ele: ELE.HOLY, atk: 15, lv: 1 },
	{ id: 13215, ele: ELE.NEUTRAL, atk: 50, lv: 100 },
	{ id: 13216, ele: ELE.FIRE, atk: 40, lv: 100 },
	{ id: 13217, ele: ELE.WATER, atk: 40, lv: 100 },
	{ id: 13218, ele: ELE.WIND, atk: 40, lv: 100 },
	{ id: 13219, ele: ELE.EARTH, atk: 40, lv: 100 },
	{ id: 13220, ele: ELE.HOLY, atk: 40, lv: 100 },
	{ id: 13221, ele: ELE.HOLY, atk: 15, lv: 1 },
	{ id: 13228, ele: ELE.FIRE, atk: 20, lv: 1 },
	{ id: 13229, ele: ELE.WIND, atk: 20, lv: 1 },
	{ id: 13230, ele: ELE.WATER, atk: 20, lv: 1 },
	{ id: 13231, ele: ELE.POISON, atk: 20, lv: 1 },
	{ id: 13232, ele: ELE.DARK, atk: 20, lv: 1 }
];

const KUNAIS = [
	{ id: 13255, ele: ELE.WATER, atk: 30, lv: 1 },
	{ id: 13256, ele: ELE.EARTH, atk: 30, lv: 1 },
	{ id: 13257, ele: ELE.WIND, atk: 30, lv: 1 },
	{ id: 13258, ele: ELE.FIRE, atk: 30, lv: 1 },
	{ id: 13259, ele: ELE.POISON, atk: 30, lv: 1 },
	{ id: 13294, ele: ELE.NEUTRAL, atk: 50, lv: 1 }
];

const CANNONBALLS = [
	{ id: 18000, ele: ELE.NEUTRAL, atk: 100, lv: 1 },
	{ id: 18001, ele: ELE.HOLY, atk: 120, lv: 1 },
	{ id: 18002, ele: ELE.DARK, atk: 120, lv: 1 },
	{ id: 18003, ele: ELE.GHOST, atk: 120, lv: 1 },
	{ id: 18004, ele: ELE.NEUTRAL, atk: 250, lv: 1 }
];



// Built-in rAthena Mob Element fallback (packed: eleLv * 20 + defEle)
// Used only when _hooks.getMobInfo / DB.getNavigationMapMonsters do not supply element data.
const MOB_ELEMENT_DB = {
	// Prontera / Payon / Geffen / Morocc / Alberta / Izlude classics
	1002: 21, 1004: 24, 1005: 27, 1007: 22, 1008: 22, 1009: 24, 1010: 22, 1011: 24,
	1012: 21, 1013: 22, 1014: 21, 1015: 29, 1016: 29, 1018: 24, 1019: 23, 1020: 62,
	1023: 22, 1024: 22, 1025: 22, 1026: 29, 1028: 29, 1029: 27, 1030: 25, 1031: 25,
	1032: 29, 1033: 43, 1034: 41, 1035: 44, 1036: 49, 1037: 25, 1038: 89, 1039: 67,
	1040: 60, 1041: 49, 1042: 24, 1044: 25, 1045: 41, 1046: 67, 1049: 23, 1051: 27,
	1052: 22, 1053: 27, 1054: 27, 1055: 22, 1056: 22, 1057: 22, 1058: 23, 1059: 84,
	1060: 22, 1061: 68, 1062: 26, 1063: 60, 1064: 29, 1065: 61, 1066: 21, 1067: 21,
	1068: 41, 1069: 41, 1070: 21, 1071: 29, 1072: 63, 1073: 21, 1074: 21, 1076: 29,
	1077: 25, 1086: 43, 1087: 42, 1088: 22, 1089: 41, 1090: 21, 1091: 24, 1092: 22,
	1093: 60, 1096: 86, 1098: 89, 1099: 25, 1100: 25, 1101: 47, 1102: 27, 1103: 22,
	1104: 22, 1105: 22, 1106: 23, 1107: 23, 1108: 21, 1109: 47, 1110: 27, 1111: 27,
	1112: 29, 1113: 23, 1114: 24, 1115: 23, 1116: 28, 1117: 89, 1118: 42, 1119: 23,
	1120: 88, 1121: 22, 1122: 22, 1123: 23, 1124: 24, 1125: 22, 1126: 21, 1127: 42,
	1128: 22, 1129: 63, 1130: 47, 1131: 47, 1132: 29, 1133: 44, 1134: 41, 1135: 43,
	1138: 21, 1139: 22, 1140: 23, 1141: 41, 1142: 21, 1143: 68, 1144: 41, 1145: 41,
	1146: 47, 1147: 82, 1148: 47, 1149: 43, 1150: 63, 1151: 45, 1152: 29, 1153: 29,
	1154: 43, 1155: 42, 1156: 44, 1157: 67, 1158: 41, 1159: 60, 1160: 22, 1162: 22,
	1163: 47, 1164: 60, 1165: 62, 1166: 22, 1167: 22, 1169: 29, 1170: 21, 1175: 27,
	1176: 22, 1177: 25, 1178: 23, 1179: 68, 1180: 63, 1188: 29, 1189: 23, 1190: 82,
	// Glast Heim / Clock Tower / Comodo / Turtle / Magma / Juno
	1191: 60, 1192: 89, 1193: 60, 1194: 42, 1195: 60, 1196: 29, 1197: 29, 1198: 67,
	1199: 24, 1200: 23, 1201: 27, 1202: 27, 1203: 88, 1204: 87, 1205: 47, 1206: 41,
	1207: 62, 1208: 67, 1209: 45, 1211: 62, 1212: 67, 1213: 43, 1214: 22, 1215: 22,
	1216: 65, 1219: 87, 1242: 41, 1243: 22, 1246: 40, 1248: 40, 1249: 60, 1251: 84,
	1252: 81, 1253: 64, 1255: 24, 1256: 27, 1257: 29, 1259: 84, 1261: 42, 1262: 43,
	1263: 64, 1264: 61, 1265: 46, 1267: 40, 1268: 67, 1269: 42, 1270: 42, 1271: 21,
	1272: 89, 1273: 22, 1274: 22, 1275: 60, 1276: 47, 1277: 43, 1278: 62, 1279: 42,
	1280: 42, 1281: 42, 1282: 43, 1283: 43, 1289: 27, 1290: 29, 1291: 89, 1292: 67,
	1293: 22, 1294: 22, 1295: 60, 1296: 64, 1297: 29, 1298: 47, 1299: 24, 1300: 22,
	1301: 29, 1302: 89, 1303: 24, 1304: 22, 1305: 29, 1306: 22, 1307: 43, 1308: 22,
	1309: 22, 1310: 23, 1311: 27, 1312: 42, 1314: 27, 1315: 44, 1316: 42, 1317: 41,
	1318: 43, 1319: 41, 1320: 60, 1322: 22, 1366: 83, 1367: 63, 1368: 62, 1369: 43,
	1370: 67, 1371: 66, 1372: 43, 1373: 67, 1374: 67, 1375: 28, 1376: 64, 1377: 80,
	1379: 68, 1381: 43, 1382: 43, 1383: 63, 1384: 43, 1385: 43, 1386: 62, 1388: 66,
	1389: 87, 1400: 41, 1401: 47, 1402: 24, 1404: 47, 1405: 47, 1410: 22, 1413: 22,
	1416: 64, 1418: 68, 1492: 67, 1503: 47, 1504: 47, 1505: 67, 1506: 27, 1508: 29,
	1509: 29, 1511: 62, 1516: 62, 1582: 87, 1583: 60,
	// Einbroch / Lighthalzen / Abyss / Thanatos / Odin / Rachel / Ice / Thor / Nameless
	1613: 22, 1614: 62, 1615: 47, 1616: 42, 1618: 45, 1619: 22, 1620: 28, 1621: 45,
	1622: 60, 1623: 60, 1629: 64, 1630: 64, 1634: 63, 1635: 85, 1636: 62, 1637: 66,
	1638: 64, 1639: 68, 1646: 63, 1647: 85, 1648: 62, 1649: 66, 1650: 64, 1651: 68,
	1658: 43, 1670: 60, 1671: 63, 1672: 61, 1673: 64, 1674: 62, 1676: 40, 1677: 43,
	1678: 44, 1679: 42, 1680: 64, 1681: 41, 1682: 49, 1685: 46, 1688: 64, 1692: 44,
	1699: 80, 1700: 66, 1701: 66, 1702: 66, 1703: 66, 1708: 88, 1713: 46, 1714: 63,
	1715: 43, 1716: 44, 1717: 42, 1718: 42, 1719: 67, 1720: 61, 1734: 47, 1751: 86,
	1752: 66, 1753: 66, 1754: 66, 1755: 66, 1765: 86, 1768: 68, 1769: 47, 1770: 47,
	1771: 40, 1772: 40, 1773: 47, 1774: 44, 1775: 61, 1776: 61, 1777: 61, 1778: 41,
	1779: 81, 1780: 42, 1781: 42, 1782: 44, 1783: 64, 1784: 22, 1785: 67, 1829: 60,
	1830: 60, 1831: 63, 1832: 83, 1833: 63, 1836: 63, 1837: 63, 1864: 29, 1865: 29,
	1867: 47, 1869: 68, 1870: 69, 1871: 47, 1873: 88, 1874: 88, 1880: 42, 1882: 41,
	1883: 61, 1884: 62, 1885: 62,
	// New World / Splendide / Manuk / Scaraba / Renewal
	1917: 87, 1918: 67, 1919: 62, 1920: 68, 1921: 68, 1956: 88, 1986: 42, 1987: 45,
	1988: 25, 1990: 62, 1991: 62, 1992: 46, 1993: 21, 1994: 44, 1995: 22, 2013: 63,
	2015: 22, 2016: 61, 2020: 41, 2021: 44, 2022: 87, 2024: 42, 2068: 63, 2083: 62,
	2084: 62, 2085: 62, 2086: 62, 2087: 62, 2092: 42, 2131: 67, 2156: 67, 2161: 62,
	2162: 62, 2163: 62, 2164: 62, 2165: 62, 2202: 81
};

// Built-in official RO MVP & Mini-Boss ID sets (fallback when client mob DB lacks boss flags)
const MVP_MOB_IDS = new Set([
	1038, // Osiris
	1039, // Baphomet
	1046, // Doppelganger
	1059, // Mistress
	1086, // Golden Thief Bug
	1087, // Orc Hero
	1112, // Drake
	1115, // Eddga
	1147, // Maya
	1150, // Moonlight Flower
	1157, // Pharaoh
	1159, // Phreeoni
	1190, // Orc Lord
	1251, // Stormy Knight
	1252, // Hatii
	1272, // Dark Lord
	1312, // Turtle General
	1373, // Lord of the Dead
	1389, // Dracula
	1418, // Evil Snake Lord
	1492, // Incantation Samurai
	1502, // Pori Pori / Event MVP
	1511, // Amon Ra
	1583, // Tao Gunka
	1623, // RSX-0806
	1630, // Bacsojin / White Lady
	1646, // Lord Knight Seyren (MVP)
	1647, // Assassin Cross Eremes (MVP)
	1648, // Whitesmith Howard (MVP)
	1649, // High Priest Margaretha (MVP)
	1650, // Sniper Cecil (MVP)
	1651, // High Wizard Kathryne (MVP)
	1658, // Ygnizem / Egnigem Cenia (MVP)
	1685, // Vesper
	1688, // Lady Tanee
	1708, // Memory of Thanatos
	1719, // Detardeurus
	1734, // Kiel D-01
	1751, // Valkyrie Randgris
	1768, // Gloom Under Night
	1779, // Ktullanux
	1785, // Atroce
	1832, // Ifrit
	1871, // Fallen Bishop Hibram
	1873, // Beelzebub (Fly)
	1874, // Beelzebub (True)
	1885, // Gopinich
	1917, // Wounded Morroc
	1956, // Naght Sieger
	1980, // Kublin
	1990, // Hardrock Mammoth
	1991, // Tendrilrion
	2022, // Nidhoggr's Shadow
	2068, // Boitata
	2087, // Queen Scaraba
	2131, // Lost Dragon
	2156, // Leak
	2165, // Gold Queen Scaraba
	2202, // Kraken
	2235, // Paladin Randel (MVP)
	2236, // Creator Flamel (MVP)
	2237, // Professor Celia (MVP)
	2238, // Champion Chen (MVP)
	2239, // Stalker Gertie (MVP)
	2240, // Clown Alphoccio (MVP)
	2241, // Gypsy Trentini (MVP)
	2249, // Pyuriel
	2251, // Gioia
	2253, // Daehyon
	2255, // Kades
	2319, // Buwaya
	2320, // Bakonawa
	2321, // Bangungot
	2362, // Nightmare Amon Ra
	2475, // Root of Corruption
	2476, // Amdarais
	2529, // Faceworm Queen
	2564, // Fenrir
	2996, // Celine Kimi
	3029, // T_W_O
	3074, // Time Holder
	3450, // Bijou
	3633, // Cutie
	3741, // Drake (Illusion)
	3758, // Angry Moonlight Flower
	3796, // Angry Dracula
	3804  // Bomi / Illusion Boss
]);

const MINIBOSS_MOB_IDS = new Set([
	1088, // Vocal
	1089, // Toad
	1090, // Mastering
	1091, // Dragon Fly
	1092, // Vagabond Wolf
	1093, // Eclipse
	1096, // Angeling
	1120, // Ghostring
	1203, // Mysteltainn
	1204, // Tirfing
	1205, // Executioner
	1259, // Gryphon
	1262, // Mutant Dragonoid
	1268, // Bloody Knight
	1283, // Chimera
	1289, // Maya Purple
	1295, // Owl Baron
	1296, // Kobold Leader
	1299, // Goblin Leader
	1302, // Dark Illusion
	1307, // Cat o' Nine Tails
	1320, // Owl Duke
	1388, // Archangeling
	1416, // Wicked Nymph
	1582, // Deviling
	1681, // Gemini-S58
	1700, // Lady Solace
	1701, // Dame of Sentinel
	1702, // Baroness of Retribution
	1703, // Mistress of Shelter
	1720, // Hydrolancer
	1754, // Skeggiold
	1755, // Skeggiold
	1765, // Valkyrie
	1870, // Necromancer
	1918, // Incarnation of Morroc
	1919, // Incarnation of Morroc
	1920, // Incarnation of Morroc
	1921, // Incarnation of Morroc
	2069, // Curupira
	2194, // King Dramoh
	2209  // Sedora
]);

const DEFAULT_PROFILE = {
	huntRange: 16,
	stopMelee: 0, // 0 = Skills+Melee, 1 = Skills Only, 2 = Melee on Low SP
	searchMode: 2, // 2 = Full-Map A* Search, 1 = Short Roam, 0 = Stay in Area
	campRadius: 0, // 0 = off, >0 = stay within N cells of start anchor
	retaliateFirst: true,
	antiKs: true,
	mobWhitelist: '',
	mobBlacklist: '',
	autoAmmoSwap: false,

	attackSkills: [], // [{ skid, level, name, resName, cooldownMs, minSpPct }]
	healSkills: [], // [{ skid, level, name, resName, minHpPct, cooldownMs }]
	buffs: [], // [{ kind: 'skill'|'item', id, level, name, resName, intervalSec, autoSpellId }]
	potions: [], // [{ itemId, name, minHpPct, minSpPct, cooldownMs }]
	learnedBuffSc: {}, // { "skill:500": scId } auto-learned SC IDs

	autoCureDebuffs: true,
	sitRegenEnabled: false,
	sitMinHp: 50,
	sitMaxHp: 90,
	sitMinSp: 25,
	sitMaxSp: 85,

	pickupMode: 0, // 0 = All, 1 = Whitelist, 2 = Disabled, 3 = Cards Only
	pickupRange: 12,
	lootPriority: 0, // 0 = Fight First, 1 = Loot First
	lootWhitelist: '',

	tpUseTeleport: false,
	tpUseFlyWing: true,
	tpMinHpPct: 0,
	tpDelayNoMobSec: 0,
	tpMonsterSurround: 0,
	tpMvp: false,
	tpMiniboss: false,
	stopOnMapChange: true,
	butterflyOnEnd: false,
	returnToSaveOnDeath: false,
	autoStartAfterNav: false
};

// Per-character profile store
const _store = Preferences.get('AutoHuntProfiles', { profiles: {} }, 3.0);

function getCharacterKey() {
	const name =
		(Session.Character && Session.Character.name) ||
		(Session.Entity && Session.Entity.display && Session.Entity.display.name) ||
		'';
	const clean = String(name).trim();
	return clean || 'default';
}

function getProfile() {
	if (!_store.profiles || typeof _store.profiles !== 'object') {
		_store.profiles = {};
	}
	const key = getCharacterKey();
	if (!_store.profiles[key] || typeof _store.profiles[key] !== 'object') {
		_store.profiles[key] = structuredClone(DEFAULT_PROFILE);
	}
	const p = _store.profiles[key];
	Object.keys(DEFAULT_PROFILE).forEach(k => {
		if (p[k] === undefined || p[k] === null) {
			p[k] = structuredClone(DEFAULT_PROFILE[k]);
		}
	});
	['attackSkills', 'healSkills', 'buffs', 'potions'].forEach(arrKey => {
		if (!Array.isArray(p[arrKey])) {
			p[arrKey] = [];
		}
	});
	if (!p.learnedBuffSc || typeof p.learnedBuffSc !== 'object') {
		p.learnedBuffSc = {};
	}
	return p;
}

function saveProfile() {
	_store.save();
}

let _root = null;
let _hooks = null;
let _running = false;
let _timer = null;
let _statusText = 'OFF';
let _activeTab = 'combat';
let _configOpen = false;
let _subPicker = null; // { purpose, tab, search, showAll }
let _navListenerBound = false;
let _resumeAfterNav = false;

// Teleport & Navigation watcher state
let _tpGraceUntil = 0;
let _tpLandedWaitUntil = 0;
let _lastTickPos = null;
let _pendingTeleportResume = null; // { map, until }
let _tpResumeWatcher = null;
let _navWatchTimer = null;
let _navResumeTimer = null;
let _navActiveObserved = false;
let _navHooked = false;

// Runtime trackers
let _startMap = '';
let _anchorPos = null; // { x, y } for Camp Radius
let _manualYieldUntil = 0;
let _lastHpObserved = -1;
let _lastHitAt = 0;
let _lastAttackAt = 0;
let _lastPickAt = 0;
let _lastMoveAt = 0;
let _lastRoamAt = 0;
let _lastTeleportAt = 0;
let _lastSitToggleAt = 0;
let _lastAmmoSwapAt = 0;
let _lastAmmoMobGid = -1;
let _lastEquippedAmmoId = 0;
let _lastAttackTargetGid = 0;
let _lowSpMeleeMode = false;
let _lastDebuffCureAt = 0;
let _lastPruneAt = 0;
let _globalSkillCdUntil = 0;
let _mobDeadDelayUntil = 0;
let _pickupLockUntil = 0;
let _attackLockUntil = 0;

let _targetGid = 0;
let _targetLockedAt = 0;
let _targetLockedDist = 999;
let _itemPickGid = 0;
let _itemPickLockedAt = 0;

// Full-map search path state
let _searchPath = [];
let _searchPathIdx = 0;
let _searchSentDest = null;
let _searchLastCell = null;
let _searchLastStepSentAt = 0;
let _shortRoamDx = 0;
let _shortRoamDy = 0;
let _shortRoamDest = null;
const _visitedSectors = new Map();

// AFK Farm Tracker stats
const _farmStats = {
	startedAt: 0,
	kills: 0,
	lastExp: -1,
	expGained: 0
};

const _skillCooldowns = new Map();
const _potionCooldowns = new Map();
const _buffLastUsed = new Map();
const _ignoredMobs = new Map();
const _ignoredLoot = new Map();
const _lootAttempts = new Map();
const _pendingTimers = [];

/* =========================================================================
 * Strict Skill Classification (Attack-Only / Buff-Only / Heal-Only)
 * ========================================================================= */

function isAttackSkillCandidate(sk) {
	if (!sk || !sk.SKID) {
		return false;
	}
	const id = sk.SKID;
	if (id in SKILL_TO_SC || SPECIAL_BUFF_SKILLS.has(id) || HEAL_SKILL_IDS.has(id) || UTILITY_NON_COMBAT_SKILLS.has(id)) {
		return false;
	}
	if (OFFENSIVE_SELF_SKILLS.has(id) || COMBO_SKILL_IDS.has(id)) {
		return true;
	}
	const { type } = getSkillRuntimeMeta(id);
	if ((type & 1) !== 0 || (type & 32) !== 0) {
		return true;
	}
	if ((type & 2) !== 0) {
		if (/warp|pneuma|safety wall|sanctuary|basilica|volcano|deluge|violent gale|protector|gospel|vend|chat/i.test(sk.name || '')) {
			return false;
		}
		return true;
	}
	return false;
}

function isBuffSkillCandidate(sk) {
	if (!sk || !sk.SKID) {
		return false;
	}
	const id = sk.SKID;
	if (OFFENSIVE_SELF_SKILLS.has(id) || COMBO_SKILL_IDS.has(id) || UTILITY_NON_COMBAT_SKILLS.has(id)) {
		return false;
	}
	if (HEAL_SKILL_IDS.has(id) && id !== 2515) {
		return false;
	}
	if (id in SKILL_TO_SC || SPECIAL_BUFF_SKILLS.has(id)) {
		return true;
	}
	const { type } = getSkillRuntimeMeta(id);
	if ((type & 1) !== 0 || (type & 32) !== 0) {
		return false;
	}
	return (type & 4) !== 0 || (type & 16) !== 0;
}

function isHealSkillCandidate(sk) {
	if (!sk || !sk.SKID) {
		return false;
	}
	const id = sk.SKID;
	if (HEAL_SKILL_IDS.has(id)) {
		return true;
	}
	const { type } = getSkillRuntimeMeta(id);
	if ((type & 1) !== 0 || (type & 32) !== 0) {
		return false;
	}
	return /\b(heal|aid|sanctuary|renovatio|cure|recovery|pitcher)\b/i.test(sk.name || '');
}

/* =========================================================================
 * Epoch-Cached Typed-Array Full-Map A*
 * ========================================================================= */

const ASTAR_DX = [-1, -1, 0, 1, 1, 1, 0, -1];
const ASTAR_DY = [0, -1, -1, -1, 0, 1, 1, 1];
const ASTAR_CT = [10, 14, 10, 14, 10, 14, 10, 14];

const _astarCache = {
	cap: 0,
	epoch: 1,
	stamp: null,
	gscore: null,
	parent: null,
	closed: null,
	openPos: null,
	openTag: null,
	ensure(need) {
		if (need > this.cap) {
			this.stamp = new Uint32Array(need);
			this.gscore = new Uint32Array(need);
			this.parent = new Int32Array(need);
			this.closed = new Uint32Array(need);
			this.openPos = new Int32Array(need);
			this.openTag = new Uint32Array(need);
			this.parent.fill(-1);
			this.openPos.fill(-1);
			this.cap = need;
			this.epoch = 1;
		} else {
			this.epoch = (this.epoch + 1) >>> 0;
			if (this.epoch === 0) {
				this.stamp.fill(0);
				this.closed.fill(0);
				this.openTag.fill(0);
				this.openPos.fill(-1);
				this.epoch = 1;
			}
		}
	}
};

function octileH(x, y, tx, ty) {
	const dx = x > tx ? x - tx : tx - x;
	const dy = y > ty ? y - ty : ty - y;
	const m = dx < dy ? dx : dy;
	return (dx + dy - m) * 10 + m * 14;
}

function isCellPassableFast(x, y, xs, ys) {
	if (x < 0 || y < 0 || x >= xs || y >= ys) {
		return false;
	}
	return (Altitude.getCellType(x, y) & Altitude.TYPE.WALKABLE) !== 0;
}

function isLosClear(x0, y0, x1, y1, xs, ys) {
	let dx = Math.abs(x1 - x0);
	let sx = x0 < x1 ? 1 : -1;
	let dy = -Math.abs(y1 - y0);
	let sy = y0 < y1 ? 1 : -1;
	let err = dx + dy;
	let x = x0;
	let y = y0;

	while (true) {
		if (!isCellPassableFast(x, y, xs, ys)) {
			return false;
		}
		if (x === x1 && y === y1) {
			return true;
		}
		const e2 = err << 1;
		if (e2 >= dy) {
			err += dy;
			x += sx;
		}
		if (e2 <= dx) {
			err += dx;
			y += sy;
		}
	}
}

function isCellShootableFast(x, y, xs, ys) {
	if (x < 0 || y < 0 || x >= xs || y >= ys) {
		return false;
	}
	const type = Altitude.getCellType(x, y);
	const mask = Altitude.TYPE.WALKABLE | (Altitude.TYPE.SNIPABLE || 0);
	return (type & mask) !== 0;
}

function isRangedLosClear(x0, y0, x1, y1) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) {
		return true;
	}

	const startX = x0 | 0;
	const startY = y0 | 0;
	const tx = x1 | 0;
	const ty = y1 | 0;
	let x = startX;
	let y = startY;

	let dx = Math.abs(tx - x);
	const sx = x < tx ? 1 : -1;
	let dy = -Math.abs(ty - y);
	const sy = y < ty ? 1 : -1;
	let err = dx + dy;

	while (true) {
		if ((x !== startX || y !== startY) && (x !== tx || y !== ty)) {
			if (!isCellShootableFast(x, y, xs, ys)) {
				return false;
			}
		}
		if (x === tx && y === ty) {
			return true;
		}
		const e2 = err << 1;
		if (e2 >= dy) {
			err += dy;
			x += sx;
		}
		if (e2 <= dx) {
			err += dx;
			y += sy;
		}
	}
}

function buildLosPath(x0, y0, x1, y1) {
	const out = [];
	let dx = Math.abs(x1 - x0);
	let sx = x0 < x1 ? 1 : -1;
	let dy = -Math.abs(y1 - y0);
	let sy = y0 < y1 ? 1 : -1;
	let err = dx + dy;
	let x = x0;
	let y = y0;

	while (true) {
		out.push({ x, y });
		if (x === x1 && y === y1) {
			break;
		}
		const e2 = err << 1;
		if (e2 >= dy) {
			err += dy;
			x += sx;
		}
		if (e2 <= dx) {
			err += dx;
			y += sy;
		}
	}
	return out;
}

function computeFullMapPath(startX, startY, targetX, targetY) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) {
		return null;
	}

	startX |= 0;
	startY |= 0;
	targetX |= 0;
	targetY |= 0;

	if (startX === targetX && startY === targetY) {
		return null;
	}
	if (!isCellPassableFast(startX, startY, xs, ys) || !isCellPassableFast(targetX, targetY, xs, ys)) {
		return null;
	}

	if (isLosClear(startX, startY, targetX, targetY, xs, ys)) {
		return buildLosPath(startX, startY, targetX, targetY);
	}

	const N = xs * ys;
	_astarCache.ensure(N);
	const C = _astarCache;
	const epoch = C.epoch;

	const startI = startY * xs + startX;
	const targetI = targetY * xs + targetX;

	const heapIdx = [];
	const heapF = [];

	const siftUp = i => {
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heapF[p] <= heapF[i]) {
				break;
			}
			const ti = heapIdx[p];
			const tf = heapF[p];
			heapIdx[p] = heapIdx[i];
			heapF[p] = heapF[i];
			heapIdx[i] = ti;
			heapF[i] = tf;
			C.openPos[heapIdx[p]] = p;
			C.openPos[heapIdx[i]] = i;
			i = p;
		}
	};

	const siftDown = i => {
		const sz = heapIdx.length;
		while (true) {
			const l = (i << 1) + 1;
			if (l >= sz) {
				break;
			}
			let m = l;
			const r = l + 1;
			if (r < sz && heapF[r] < heapF[l]) {
				m = r;
			}
			if (heapF[m] >= heapF[i]) {
				break;
			}
			const ti = heapIdx[i];
			const tf = heapF[i];
			heapIdx[i] = heapIdx[m];
			heapF[i] = heapF[m];
			heapIdx[m] = ti;
			heapF[m] = tf;
			C.openPos[heapIdx[i]] = i;
			C.openPos[heapIdx[m]] = m;
			i = m;
		}
	};

	const pushOrDecrease = (idx, newG, nx, ny) => {
		const f = newG * 32 + octileH(nx, ny, targetX, targetY) * 35;
		if (C.openTag[idx] === epoch) {
			const pos = C.openPos[idx];
			if (pos >= 0 && f < heapF[pos]) {
				heapF[pos] = f;
				siftUp(pos);
			}
		} else {
			const pos = heapIdx.length;
			heapIdx.push(idx);
			heapF.push(f);
			C.openPos[idx] = pos;
			C.openTag[idx] = epoch;
			siftUp(pos);
		}
	};

	const popMin = () => {
		const res = heapIdx[0];
		C.openTag[res] = 0;
		C.openPos[res] = -1;
		const lastIdx = heapIdx.pop();
		const lastF = heapF.pop();
		if (heapIdx.length > 0) {
			heapIdx[0] = lastIdx;
			heapF[0] = lastF;
			C.openPos[lastIdx] = 0;
			siftDown(0);
		}
		return res;
	};

	C.parent[startI] = startI;
	C.stamp[startI] = epoch;
	C.gscore[startI] = 0;
	pushOrDecrease(startI, 0, startX, startY);

	const roughLen = Math.max(16, (octileH(startX, startY, targetX, targetY) / 10) | 0);
	const maxIters = Math.min(N, Math.max(6000, Math.min(20000, roughLen * 65)));
	let iters = 0;

	while (heapIdx.length > 0 && iters++ < maxIters) {
		const curIdx = popMin();
		C.closed[curIdx] = epoch;
		if (curIdx === targetI) {
			break;
		}

		const cx = curIdx % xs;
		const cy = (curIdx / xs) | 0;
		const baseG = C.gscore[curIdx];

		for (let dir = 0; dir < 8; dir++) {
			const nx = cx + ASTAR_DX[dir];
			const ny = cy + ASTAR_DY[dir];
			if (nx < 0 || ny < 0 || nx >= xs || ny >= ys) {
				continue;
			}
			if (!isCellPassableFast(nx, ny, xs, ys)) {
				continue;
			}
			if (ASTAR_DX[dir] && ASTAR_DY[dir]) {
				if (
					!isCellPassableFast(cx + ASTAR_DX[dir], cy, xs, ys) ||
					!isCellPassableFast(cx, cy + ASTAR_DY[dir], xs, ys)
				) {
					continue;
				}
			}

			const nIdx = ny * xs + nx;
			if (C.closed[nIdx] === epoch) {
				continue;
			}

			const candG = baseG + ASTAR_CT[dir];
			const prevG = C.stamp[nIdx] === epoch ? C.gscore[nIdx] : 0xffffffff;
			if (candG < prevG) {
				C.parent[nIdx] = curIdx;
				C.stamp[nIdx] = epoch;
				C.gscore[nIdx] = candG;
				pushOrDecrease(nIdx, candG, nx, ny);
			}
		}
	}

	if (C.stamp[targetI] !== epoch) {
		return null;
	}

	const path = [];
	let idx = targetI;
	let guard = 0;
	while (idx !== startI && idx >= 0 && idx < N && guard++ < N) {
		path.push({ x: idx % xs, y: (idx / xs) | 0 });
		idx = C.parent[idx];
	}
	if (idx !== startI) {
		return null;
	}
	path.push({ x: startX, y: startY });
	path.reverse();
	return path;
}

/* =========================================================================
 * Helpers, Inventory/Vitals, Status Checks, Farm Stats & Casting
 * ========================================================================= */

function clearPendingTimers() {
	while (_pendingTimers.length) {
		clearTimeout(_pendingTimers.pop());
	}
}

function setStatus(text) {
	if (_statusText === text) {
		return;
	}
	_statusText = text;
	if (!_root) {
		return;
	}
	const badgeText = _root.querySelector('#autoHuntBadgeText');
	if (badgeText) {
		badgeText.textContent = text;
	}
}

function getCurrentMapName() {
	return String((MapRenderer && MapRenderer.currentMap) || '')
		.replace(/\.(gat|rsw)$/i, '')
		.toLowerCase();
}

function safeGetComponent(name) {
	if (!name || !UIManager || typeof UIManager.getComponent !== 'function') {
		return null;
	}
	try {
		return UIManager.getComponent(name) || null;
	} catch (_e) {
		return null;
	}
}

function getBasicInfoUI() {
	const comp = safeGetComponent('BasicInfo');
	if (!comp) {
		return null;
	}
	if (typeof comp.getUI === 'function') {
		return comp.getUI() || comp;
	}
	return comp;
}

function getInventoryUI() {
	const comp = safeGetComponent('Inventory');
	if (!comp) {
		return null;
	}
	if (typeof comp.getUI === 'function') {
		return comp.getUI() || comp;
	}
	return comp;
}

function getEquipmentUI() {
	const comp = safeGetComponent('Equipment');
	if (!comp) {
		return null;
	}
	return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
}

function getSkillListComp() {
	return (
		safeGetComponent('SkillList') ||
		safeGetComponent('SkillListV0') ||
		safeGetComponent('SkillListMER')
	);
}

function isRealCallback(fn) {
	if (typeof fn !== 'function') {
		return false;
	}
	try {
		const src = Function.prototype.toString.call(fn).trim();
		// Reject empty default stubs like `function onEquipItem() {}` or `() => {}`
		if (/^(?:function\s*[\w$]*\s*\([^)]*\)|\([^)]*\)\s*=>|[\w$]+\s*=>)\s*\{\s*\}$/.test(src)) {
			return false;
		}
	} catch (_e) {}
	return true;
}

function getInventoryList() {
	const inv = getInventoryUI();
	if (!inv) {
		return [];
	}
	if (Array.isArray(inv.list)) {
		return inv.list;
	}
	if (inv._list && typeof inv._list === 'object') {
		return Array.isArray(inv._list) ? inv._list : Object.values(inv._list);
	}
	return [];
}

function getPlayerBaseLevel() {
	const basic = getBasicInfoUI();
	if (basic) {
		const lv = Number(basic.base_level || basic.blvl || basic.level || 0);
		if (lv > 0) {
			return lv;
		}
	}
	if (Session.Character && Number(Session.Character.level) > 0) {
		return Number(Session.Character.level);
	}
	return 175;
}

function getInventoryCountById(itid) {
	const targetId = Number(itid);
	if (!targetId) {
		return 0;
	}
	const list = getInventoryList();
	let total = 0;
	for (let i = 0; i < list.length; i++) {
		if (list[i] && Number(list[i].ITID) === targetId) {
			total += Number(list[i].count) || 1;
		}
	}
	return total;
}

function findInventoryItemById(itid) {
	const targetId = Number(itid);
	if (!targetId) {
		return null;
	}
	const list = getInventoryList();
	for (let i = 0; i < list.length; i++) {
		const entry = list[i];
		if (entry && Number(entry.ITID) === targetId && (entry.count === undefined || entry.count > 0)) {
			return entry;
		}
	}
	return null;
}

function useInventoryItem(itid) {
	const item = findInventoryItemById(itid);
	if (!item || item.index === undefined || item.index === null) {
		return false;
	}

	const inv = getInventoryUI();
	if (inv && typeof inv.onUseItem === 'function') {
		inv.onUseItem(item.index);
		return true;
	}

	let pkt;
	if (PACKETVER.value >= 20080102 && PACKET.CZ && PACKET.CZ.USE_ITEM2) {
		pkt = new PACKET.CZ.USE_ITEM2();
	} else if (PACKET.CZ && PACKET.CZ.USE_ITEM) {
		pkt = new PACKET.CZ.USE_ITEM();
	} else {
		return false;
	}
	pkt.index = item.index;
	pkt.AID = (Session.Entity && Session.Entity.GID) || Session.AID;
	Network.sendPacket(pkt);
	return true;
}

function getEquippedAmmoId() {
	const equipComp = safeGetComponent('Equipment');
	const equipUi = getEquipmentUI();
	const sources = equipUi && equipUi !== equipComp ? [equipUi, equipComp] : [equipUi || equipComp];

	for (let s = 0; s < sources.length; s++) {
		const equip = sources[s];
		if (!equip) continue;
		if (typeof equip.checkEquipLoc === 'function') {
			const eq = equip.checkEquipLoc(32768);
			if (eq && eq.ITID) {
				return Number(eq.ITID);
			}
		}
		if (equip._list && equip._list[32768] && equip._list[32768].ITID) {
			return Number(equip._list[32768].ITID);
		}
		const eqList = Array.isArray(equip.list)
			? equip.list
			: equip._list && typeof equip._list === 'object'
				? Object.values(equip._list)
				: [];
		for (let i = 0; i < eqList.length; i++) {
			const e = eqList[i];
			if (
				e &&
				e.ITID &&
				(((Number(e.WearState) || 0) & 32768) !== 0 ||
					Number(e.location) === 32768 ||
					(ItemType && ItemType.AMMO !== undefined && e.type === ItemType.AMMO) ||
					Number(e.type) === 10)
			) {
				return Number(e.ITID);
			}
		}
	}

	const inv = getInventoryList();
	for (let i = 0; i < inv.length; i++) {
		const it = inv[i];
		if (it && it.ITID && ((Number(it.WearState) || 0) & 32768) !== 0) {
			return Number(it.ITID);
		}
	}
	return 0;
}

function getEquippedWeaponAmmoKind() {
	const player = Session.Entity;
	if (player) {
		// RO WeaponType IDs: 11=Bow, 13=Musical, 14=Whip; 17..21=Guns (Revolver..Grenade)
		const w = Number(player.weapon || 0);
		if (w === 11 || w === 13 || w === 14) {
			return 'arrow';
		}
		if (w >= 17 && w <= 21) {
			return 'bullet';
		}
	}
	return null;
}

function equipInventoryAmmo(item) {
	if (!item || item.index === undefined || item.index === null) {
		return false;
	}
	// EQP_AMMO is always 0x8000 (32768) in rAthena/RO
	const loc = 32768;

	// 1. Prefer roBrowserLegacy's real MapEngine/Item.js onEquipItem handler (identical to double-clicking in Inventory)
	const invComp = safeGetComponent('Inventory');
	const invUi = getInventoryUI();
	const equipUi = getEquipmentUI();

	if (invUi && isRealCallback(invUi.onEquipItem)) {
		invUi.onEquipItem(item.index, loc);
		return true;
	}
	if (invComp && invComp !== invUi && isRealCallback(invComp.onEquipItem)) {
		invComp.onEquipItem(item.index, loc);
		return true;
	}
	if (equipUi && isRealCallback(equipUi.onEquipItem)) {
		equipUi.onEquipItem(item.index, loc);
		return true;
	}
	if (invUi && isRealCallback(invUi.reqEquipItem)) {
		invUi.reqEquipItem(item.index, loc);
		return true;
	}

	// 2. Fallback: send CZ.REQ_WEAR_EQUIP packet directly
	const PacketCtor =
		PACKET.CZ &&
		(PACKETVER.value >= 20121205
			? PACKET.CZ.REQ_WEAR_EQUIP_V5 || PACKET.CZ.REQ_WEAR_EQUIP2 || PACKET.CZ.REQ_WEAR_EQUIP
			: PACKET.CZ.REQ_WEAR_EQUIP);

	if (PacketCtor) {
		const pkt = new PacketCtor();
		pkt.index = item.index;
		if ('wearLocation' in pkt) {
			pkt.wearLocation = loc;
		}
		if ('location' in pkt) {
			pkt.location = loc;
		}
		Network.sendPacket(pkt);
		return true;
	}
	return false;
}

function getPlayerVitals() {
	const life = Session.Entity && Session.Entity.life;
	let hp = life && typeof life.hp === 'number' && life.hp >= 0 ? life.hp : -1;
	let hpMax = life && typeof life.hp_max === 'number' && life.hp_max > 0 ? life.hp_max : -1;
	let sp = life && typeof life.sp === 'number' && life.sp >= 0 ? life.sp : -1;
	let spMax = life && typeof life.sp_max === 'number' && life.sp_max > 0 ? life.sp_max : -1;

	const toInt = str => parseInt(String(str || '').replace(/,/g, ''), 10);

	const readPair = (root, valSel, maxSel, anySel, labelRegex) => {
		if (!root) {
			return null;
		}
		const valEl = root.querySelector(valSel);
		const maxEl = root.querySelector(maxSel);
		if (valEl && maxEl) {
			const c = toInt(valEl.textContent);
			const m = toInt(maxEl.textContent);
			if (Number.isFinite(c) && Number.isFinite(m) && m > 0) {
				return { cur: c, max: m };
			}
		}
		const nodes = root.querySelectorAll(anySel);
		for (let i = 0; i < nodes.length; i++) {
			const match = String(nodes[i].textContent || '').match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
			if (match) {
				const c = toInt(match[1]);
				const m = toInt(match[2]);
				if (m > 0) {
					return { cur: c, max: m };
				}
			}
		}
		const fullMatch = String(root.textContent || '').match(labelRegex);
		if (fullMatch) {
			const c = toInt(fullMatch[1]);
			const m = toInt(fullMatch[2]);
			if (m > 0) {
				return { cur: c, max: m };
			}
		}
		return null;
	};

	if (hpMax <= 0 || spMax <= 0) {
		const basic =
			getBasicInfoUI() ||
			safeGetComponent('BasicInfoV5') ||
			safeGetComponent('BasicInfoV4') ||
			safeGetComponent('BasicInfoV3') ||
			safeGetComponent('BasicInfoV0');

		if (basic) {
			if (hpMax <= 0 && typeof basic.hp_max === 'number' && basic.hp_max > 0) {
				hp = Number(basic.hp) || 0;
				hpMax = basic.hp_max;
			}
			if (spMax <= 0 && typeof basic.sp_max === 'number' && basic.sp_max > 0) {
				sp = Number(basic.sp) || 0;
				spMax = basic.sp_max;
			}

			const bRoot = typeof basic.getRoot === 'function' ? basic.getRoot() : basic._shadow || basic._host;
			if (hpMax <= 0) {
				const res = readPair(
					bRoot,
					'.hp_value',
					'.hp_max_value',
					'.hp_value, .hp_bar, .hp_bar_perc, .hp_text, .hp, [class*="hp"]',
					/\bHP\b[^0-9]*(\d[\d,]*)\s*\/\s*(\d[\d,]*)/i
				);
				if (res) {
					hp = res.cur;
					hpMax = res.max;
				}
			}
			if (spMax <= 0) {
				const res = readPair(
					bRoot,
					'.sp_value',
					'.sp_max_value',
					'.sp_value, .sp_bar, .sp_bar_perc, .sp_text, .sp, [class*="sp"]',
					/\bSP\b[^0-9]*(\d[\d,]*)\s*\/\s*(\d[\d,]*)/i
				);
				if (res) {
					sp = res.cur;
					spMax = res.max;
				}
			}
		}
	}

	return {
		hp,
		hpMax,
		sp,
		spMax,
		hpPct: hpMax > 0 ? (hp * 100) / hpMax : 100,
		spPct: spMax > 0 ? (sp * 100) / spMax : 100
	};
}

function getSkillRuntimeMeta(skid) {
	const raw = getSkillListComp();
	const ui = raw && typeof raw.getUI === 'function' ? raw.getUI() || raw : raw;
	const sources = ui && ui !== raw ? [ui, raw] : [raw];

	let sk = null;
	for (let i = 0; i < sources.length; i++) {
		const src = sources[i];
		if (!src) {
			continue;
		}
		if (typeof src.getSkillById === 'function') {
			sk = src.getSkillById(skid);
			if (sk) {
				break;
			}
		}
		if (Array.isArray(src.list)) {
			sk = src.list.find(s => s && Number(s.SKID) === Number(skid)) || null;
			if (sk) {
				break;
			}
		}
	}

	const level = sk ? Number(sk.level) || 0 : 0;
	const type = sk && typeof sk.type === 'number' ? sk.type : 1;
	const range =
		(sk && (sk.attackRange > 0 ? sk.attackRange : sk.range > 0 ? sk.range : 0)) ||
		(type & 4 ? 1 : 9);
	const spCost = (sk && (Number(sk.spcost) || Number(sk.sp) || 0)) || 0;
	return { sk, level, type, range, spCost };
}

function hasStatusSafe(scId, minRemainingMs = 2500) {
	if (scId === undefined || scId === null || scId < 0) {
		return false;
	}
	if (StatusIcons && typeof StatusIcons.hasStatus === 'function') {
		return StatusIcons.hasStatus(scId, minRemainingMs);
	}
	return false;
}

function getActiveStatusSet() {
	if (StatusIcons && typeof StatusIcons.getActiveStatusIds === 'function') {
		return new Set(StatusIcons.getActiveStatusIds());
	}
	return null;
}

const OPT1 = {
	STONE: 1,
	FREEZE: 2,
	STUN: 3,
	SLEEP: 4,
	STONEWAIT: 6
};

const OPT2 = {
	POISON: 0x0001,
	CURSE: 0x0002,
	SILENCE: 0x0004,
	CONFUSION: 0x0008,
	BLIND: 0x0010,
	BLEEDING: 0x0040,
	DPOISON: 0x0080
};

function getEntityBodyState(entity) {
	if (!entity) {
		return 0;
	}
	if (typeof entity._bodyState === 'number') {
		return entity._bodyState;
	}
	if (typeof entity.bodyState === 'number') {
		return entity.bodyState;
	}
	return 0;
}

function getEntityHealthState(entity) {
	if (!entity) {
		return 0;
	}
	if (typeof entity._healthState === 'number') {
		return entity._healthState;
	}
	if (typeof entity.healthState === 'number') {
		return entity.healthState;
	}
	return 0;
}

function hasBodyState(entity, stateVal) {
	return getEntityBodyState(entity) === stateVal;
}

function hasHealthState(entity, mask) {
	return (getEntityHealthState(entity) & mask) !== 0;
}

function isSkillCastBlocked() {
	const player = Session.Entity;
	if (!player) {
		return true;
	}
	if (player.ACTION && (player.action === player.ACTION.SIT || player.action === player.ACTION.DIE)) {
		return true;
	}
	if (player.cast && player.cast.display) {
		return true;
	}
	return (
		hasBodyState(player, OPT1.STONE) ||
		hasBodyState(player, OPT1.STONEWAIT) ||
		hasBodyState(player, OPT1.FREEZE) ||
		hasBodyState(player, OPT1.STUN) ||
		hasBodyState(player, OPT1.SLEEP) ||
		hasHealthState(player, OPT2.SILENCE) ||
		hasStatusSafe(SC_IDS.STUN, 100) ||
		hasStatusSafe(SC_IDS.FREEZE, 100) ||
		hasStatusSafe(SC_IDS.STONE, 100) ||
		hasStatusSafe(SC_IDS.SLEEP, 100) ||
		hasStatusSafe(SC_IDS.DEEPSLEEP, 100) ||
		hasStatusSafe(SC_IDS.SILENCE, 100) ||
		hasStatusSafe(SC_IDS.BERSERK, 100)
	);
}

function getBuffStatusId(buff) {
	if (!buff || !buff.id) {
		return -1;
	}
	const map = buff.kind === 'item' ? ITEM_TO_SC : SKILL_TO_SC;
	if (typeof map[buff.id] === 'number' && map[buff.id] >= 0) {
		return map[buff.id];
	}
	const learned = getProfile().learnedBuffSc;
	const key = `${buff.kind}:${buff.id}`;
	if (learned && typeof learned[key] === 'number' && learned[key] >= 0) {
		return learned[key];
	}
	return -1;
}

function watchAndLearnBuffSc(buff) {
	const before = getActiveStatusSet();
	if (!before) {
		return;
	}
	const key = `${buff.kind}:${buff.id}`;
	const timerId = setTimeout(() => {
		const after = getActiveStatusSet();
		if (!after) {
			return;
		}
		const added = [];
		after.forEach(id => {
			if (!before.has(id)) {
				added.push(id);
			}
		});
		if (added.length === 1) {
			const prof = getProfile();
			prof.learnedBuffSc[key] = added[0];
			saveProfile();
		}
	}, 1450);
	_pendingTimers.push(timerId);
}

function readCurrentBaseExp() {
	const basic = getBasicInfoUI();
	if (basic) {
		if (typeof basic.base_exp === 'number' && basic.base_exp >= 0) {
			return basic.base_exp;
		}
		if (typeof basic.bexp === 'number' && basic.bexp >= 0) {
			return basic.bexp;
		}
	}
	if (Session.Character && typeof Session.Character.exp === 'number') {
		return Session.Character.exp;
	}
	return -1;
}

function updateFarmExpTracker() {
	const cur = readCurrentBaseExp();
	if (cur < 0) {
		return;
	}
	if (_farmStats.lastExp >= 0 && cur > _farmStats.lastExp) {
		_farmStats.expGained += cur - _farmStats.lastExp;
	}
	_farmStats.lastExp = cur;
}

function formatCompactNum(n) {
	if (n >= 1000000) {
		return `${(n / 1000000).toFixed(1)}M`;
	}
	if (n >= 1000) {
		return `${(n / 1000).toFixed(1)}k`;
	}
	return String(Math.round(n));
}

function castSkillPacket(skid, level, targetEntity, isSelfOrBuff = false) {
	const player = Session.Entity;
	if (!player) {
		return false;
	}

	const { type } = getSkillRuntimeMeta(skid);
	const isGround = (type & 2) !== 0 || (type & 32) !== 0;
	const isSelf = isSelfOrBuff || (type & 4) !== 0 || (type & 16) !== 0;

	if (isGround) {
		const anchor = isSelfOrBuff || !targetEntity ? player : targetEntity;
		const tx = Math.round(anchor.position[0]);
		const ty = Math.round(anchor.position[1]);

		if (SkillTargetSelection && typeof SkillTargetSelection.onUseSkillToPos === 'function') {
			SkillTargetSelection.onUseSkillToPos(skid, level, tx, ty);
		} else {
			const pkt =
				PACKET.CZ.USE_SKILL_TOGROUND2 && PACKETVER.value >= 20190904
					? new PACKET.CZ.USE_SKILL_TOGROUND2()
					: new PACKET.CZ.USE_SKILL_TOGROUND();
			pkt.SKID = skid;
			pkt.selectedLevel = level;
			pkt.xPos = tx;
			pkt.yPos = ty;
			Network.sendPacket(pkt);
		}
		return true;
	}

	const targetID = isSelf
		? Session.AID || player.GID
		: targetEntity
			? targetEntity.GID
			: Session.AID || player.GID;

	if (SkillTargetSelection && typeof SkillTargetSelection.onUseSkillToId === 'function') {
		SkillTargetSelection.onUseSkillToId(skid, level, targetID);
		return true;
	}

	const pkt =
		PACKET.CZ.USE_SKILL2 && PACKETVER.value >= 20190904
			? new PACKET.CZ.USE_SKILL2()
			: new PACKET.CZ.USE_SKILL();
	pkt.SKID = skid;
	pkt.selectedLevel = level;
	pkt.targetID = targetID;
	Network.sendPacket(pkt);
	return true;
}

/* =========================================================================
 * Sage Auto Spell (SA_AUTOSPELL, SKID 279)
 * ========================================================================= */

const SPELL_LIST_COMPONENT_NAMES = [
	'MakeItemSelection',
	'ItemSelection',
	'SpellList',
	'AutoSpell',
	'SelectAutoSpell',
	'SkillSelection',
	'SkillChoose',
	'SkillModal',
	'SelectSkill',
	'MakeArrowSelection'
];

const IGNORED_POPUP_COMPONENTS = new Set([
	'MobileUI',
	'BasicInfo',
	'BasicInfoV0',
	'BasicInfoV3',
	'BasicInfoV4',
	'BasicInfoV5',
	'ChatBox',
	'SkillList',
	'SkillListV0',
	'SkillListMER',
	'Inventory',
	'Equipment',
	'Navigation',
	'MiniMap',
	'WorldMap',
	'StatusIcons',
	'ShortCut',
	'WinStats',
	'PartyFriends'
]);

let _autoSpellWatch = null; // { chosenSkid, startedAt, sentAt, expiresAt, intervalId }

function unwrapUI(comp) {
	if (!comp) {
		return null;
	}
	return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
}

function isComponentOpen(comp) {
	const ui = unwrapUI(comp);
	if (!ui) {
		return false;
	}
	const host = ui._host || (comp && comp._host);
	if (!host || !host.isConnected) {
		return false;
	}
	if (host.style && host.style.display === 'none') {
		return false;
	}
	try {
		return getComputedStyle(host).display !== 'none';
	} catch (_e) {
		return true;
	}
}

function getComponentRootText(comp) {
	const ui = unwrapUI(comp);
	const root =
		(ui && typeof ui.getRoot === 'function' && ui.getRoot()) ||
		(ui && (ui._shadow || ui._host)) ||
		(comp && comp._host);
	return root && root.textContent ? root.textContent : '';
}

function findOpenSpellListComponent() {
	for (let i = 0; i < SPELL_LIST_COMPONENT_NAMES.length; i++) {
		const comp = safeGetComponent(SPELL_LIST_COMPONENT_NAMES[i]);
		if (comp && isComponentOpen(comp)) {
			const txt = getComponentRootText(comp);
			if (/spell\s*list|auto\s*spell|napalm|cold bolt|fire bolt|lightning bolt|soul strike|fire ball|frost diver|earth spike|thunderstorm|heaven/i.test(txt)) {
				return { comp, host: null };
			}
		}
	}

	const all = UIManager.components;
	if (all) {
		const entries = all instanceof Map ? Array.from(all.entries()) : Object.entries(all);
		for (let i = 0; i < entries.length; i++) {
			const [name, comp] = entries[i];
			if (IGNORED_POPUP_COMPONENTS.has(name) || !isComponentOpen(comp)) {
				continue;
			}
			const txt = getComponentRootText(comp);
			if (/spell\s*list/i.test(txt) && /confirm/i.test(txt)) {
				return { comp, host: null };
			}
		}
	}

	if (document.body) {
		const children = document.body.children;
		for (let i = 0; i < children.length; i++) {
			const el = children[i];
			if (!el || el.style.display === 'none') {
				continue;
			}
			const txt = (el.shadowRoot && el.shadowRoot.textContent) || '';
			if (/spell\s*list/i.test(txt) && /confirm/i.test(txt)) {
				return { comp: null, host: el };
			}
		}
	}

	return null;
}

function closeSpellListFound(found) {
	if (!found) {
		return false;
	}
	const { comp, host } = found;
	if (comp) {
		const ui = unwrapUI(comp);
		if (ui && typeof ui.remove === 'function') {
			ui.remove();
			return true;
		}
		if (typeof comp.remove === 'function') {
			comp.remove();
			return true;
		}
		const cHost = (ui && ui._host) || comp._host;
		if (cHost) {
			cHost.style.display = 'none';
			return true;
		}
	}
	if (host) {
		host.remove();
		return true;
	}
	return false;
}

function closeAutoSpellPopups() {
	let closed = false;
	let found = findOpenSpellListComponent();
	let guard = 0;
	while (found && guard++ < 4) {
		if (!closeSpellListFound(found)) {
			break;
		}
		closed = true;
		found = findOpenSpellListComponent();
	}
	return closed;
}

function stopAutoSpellWatch() {
	if (_autoSpellWatch && _autoSpellWatch.intervalId) {
		clearInterval(_autoSpellWatch.intervalId);
	}
	_autoSpellWatch = null;
}

function resolveAutoSpellChoice(buff) {
	const castLv = Math.max(1, Math.min(10, Number(buff.level) || 1));
	const preferred = Number(buff.autoSpellId) || 0;

	if (preferred > 0 && getSkillRuntimeMeta(preferred).level > 0) {
		return preferred;
	}

	for (let i = 1; i < AUTOSPELL_OPTIONS.length; i++) {
		const opt = AUTOSPELL_OPTIONS[i];
		if (castLv >= opt.minLv && getSkillRuntimeMeta(opt.id).level > 0) {
			return opt.id;
		}
	}

	const bolts = [19, 14, 20, 11];
	for (let i = 0; i < bolts.length; i++) {
		if (getSkillRuntimeMeta(bolts[i]).level > 0) {
			return bolts[i];
		}
	}
	return 0;
}

function sendAutoSpellSelection(chosenSkid) {
	if (!chosenSkid || chosenSkid <= 0) {
		return false;
	}
	const PacketCtor = PACKET.CZ && (PACKET.CZ.SELECTAUTOSPELL || PACKET.CZ.SELECT_AUTOSPELL);
	if (!PacketCtor) {
		return false;
	}
	const pkt = new PacketCtor();
	pkt.SKID = chosenSkid;
	Network.sendPacket(pkt);
	return true;
}

function pollAutoSpellPopup() {
	if (!_autoSpellWatch) {
		return;
	}
	const now = Date.now();
	const autoSpellSc = SKILL_TO_SC[SKID_SA_AUTOSPELL];

	try {
		const found = findOpenSpellListComponent();

		if (found) {
			if (!hasStatusSafe(autoSpellSc, 1000) && now - _autoSpellWatch.sentAt >= 700) {
				sendAutoSpellSelection(_autoSpellWatch.chosenSkid);
				_autoSpellWatch.sentAt = now;
			}
			closeSpellListFound(found);
			if (hasStatusSafe(autoSpellSc, 1000)) {
				stopAutoSpellWatch();
				return;
			}
		} else if (
			!hasStatusSafe(autoSpellSc, 1000) &&
			_autoSpellWatch.sentAt === 0 &&
			now - _autoSpellWatch.startedAt >= 1200 &&
			!isSkillCastBlocked()
		) {
			sendAutoSpellSelection(_autoSpellWatch.chosenSkid);
			_autoSpellWatch.sentAt = now;
		}

		if (hasStatusSafe(autoSpellSc, 1000) && !found) {
			stopAutoSpellWatch();
			return;
		}
	} catch (_e) {}

	if (!_running || now >= _autoSpellWatch.expiresAt) {
		try {
			closeAutoSpellPopups();
		} catch (_e) {}
		stopAutoSpellWatch();
	}
}

function triggerSageAutoSpell(buff, now) {
	const chosenSkid = resolveAutoSpellChoice(buff);
	if (!chosenSkid) {
		return false;
	}

	const player = Session.Entity;
	if (!castSkillPacket(SKID_SA_AUTOSPELL, buff.level || 1, player, true)) {
		return false;
	}

	stopAutoSpellWatch();
	_autoSpellWatch = {
		chosenSkid,
		startedAt: now,
		sentAt: 0,
		expiresAt: now + 6000,
		intervalId: setInterval(pollAutoSpellPopup, 150)
	};

	const opt = AUTOSPELL_OPTIONS.find(o => o.id === chosenSkid);
	setStatus(`AutoSpell: ${opt ? opt.name : `#${chosenSkid}`}`);
	_globalSkillCdUntil = now + 1100;
	return true;
}

function sendMoveTo(x, y) {
	const dx = Math.floor(Number(x));
	const dy = Math.floor(Number(y));
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || dx < 0 || dy < 0) {
		return false;
	}

	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_MOVE2
			? new PACKET.CZ.REQUEST_MOVE2()
			: new PACKET.CZ.REQUEST_MOVE();
	pkt.dest[0] = dx;
	pkt.dest[1] = dy;
	Network.sendPacket(pkt);
	_lastMoveAt = Date.now();
	return true;
}

function findApproachStep(px, py, tx, ty, desiredRange, hasLos) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	const stopRange = hasLos ? Math.max(1, desiredRange) : 1;

	const out = [];
	const count = PathFinding.search(px, py, tx, ty, stopRange, out);
	if (count >= 2) {
		const stepIdx = Math.min(count - 1, 7);
		return {
			x: out[stepIdx * 2 + 0],
			y: out[stepIdx * 2 + 1],
			totalSteps: count - 1
		};
	}

	// Fallback to full-map A* for long dungeon corridors / U-shaped walls
	if (xs > 0 && ys > 0) {
		const fullPath = computeFullMapPath(px, py, tx, ty);
		if (fullPath && fullPath.length >= 2) {
			const stepIdx = Math.min(fullPath.length - 1, 7);
			return {
				x: fullPath[stepIdx].x,
				y: fullPath[stepIdx].y,
				totalSteps: fullPath.length - 1
			};
		}
	}

	return null;
}

function sendAttackTo(target, rangeOverride = null, continuous = true) {
	const player = Session.Entity;
	if (!player || !target) {
		return false;
	}

	const weaponRange = Math.max(1, Number(player.attack_range) || 1);
	const range = rangeOverride || (weaponRange > 1 ? weaponRange : 1);
	const px = player.position[0] | 0;
	const py = player.position[1] | 0;
	const tx = target.position[0] | 0;
	const ty = target.position[1] | 0;
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	const cDist = Math.max(Math.abs(px - tx), Math.abs(py - ty));
	const hasLos =
		weaponRange > 1 ? isRangedLosClear(px, py, tx, ty) : !xs || isLosClear(px, py, tx, ty, xs, ys);

	const actPkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_ACT2
			? new PACKET.CZ.REQUEST_ACT2()
			: new PACKET.CZ.REQUEST_ACT();
	actPkt.action = continuous ? 7 : 0;
	actPkt.targetGID = target.GID;

	// Attack immediately when in weapon range with clear line of sight
	if (cDist <= Math.max(1, weaponRange) && hasLos) {
		Session.moveAction = null;
		Network.sendPacket(actPkt);
		_lastAttackAt = Date.now();
		_lastAttackTargetGid = target.GID;
		return true;
	}

	// Walk around corners/walls in short 7-cell hops instead of one long move across a wall
	const step = findApproachStep(px, py, tx, ty, range, hasLos);
	if (!step) {
		return false;
	}

	Session.moveAction = hasLos && step.totalSteps <= 7 ? actPkt : null;
	sendMoveTo(step.x, step.y);
	_lastAttackAt = Date.now();
	_lastAttackTargetGid = hasLos && step.totalSteps <= 7 ? target.GID : 0;
	return true;
}

function isBlockingUiOpen() {
	const names = ['NpcBox', 'NpcMenu', 'NpcStore', 'Vending', 'Storage'];
	for (let i = 0; i < names.length; i++) {
		const comp = safeGetComponent(names[i]);
		if (comp && comp._host && comp._host.isConnected && comp._host.style.display !== 'none') {
			return true;
		}
	}
	return false;
}

function isOverweight(thresholdPct = 90) {
	if (thresholdPct >= 90 && hasStatusSafe(SC_IDS.WEIGHT90, 0)) {
		return true;
	}
	if (
		thresholdPct >= 50 &&
		thresholdPct < 90 &&
		(hasStatusSafe(SC_IDS.WEIGHT50, 0) || hasStatusSafe(SC_IDS.WEIGHT90, 0))
	) {
		return true;
	}

	const basic = getBasicInfoUI();
	if (basic && basic.max_weight > 0 && basic.weight >= 0) {
		return (basic.weight * 100) / basic.max_weight >= thresholdPct;
	}

	const bRoot = basic && (typeof basic.getRoot === 'function' ? basic.getRoot() : basic._shadow || basic._host);
	if (bRoot) {
		const wTxt = bRoot.querySelector('.weight, .weight_value')?.textContent || '';
		const m = wTxt.match(/(\d+)\s*\/\s*(\d+)/);
		if (m) {
			const w = parseInt(m[1], 10);
			const maxW = parseInt(m[2], 10);
			if (maxW > 0) {
				return (w * 100) / maxW >= thresholdPct;
			}
		}
	}
	return false;
}

function parseFilterList(str) {
	return String(str || '')
		.split(',')
		.map(s => s.trim().toLowerCase())
		.filter(Boolean);
}

let _navMobCacheMap = '';
let _navMobCacheById = new Map();
let _navMobCacheByName = new Map();

function ensureNavMobCache() {
	const curMap = getCurrentMapName();
	if (!curMap || curMap === _navMobCacheMap) {
		return;
	}
	_navMobCacheMap = curMap;
	_navMobCacheById.clear();
	_navMobCacheByName.clear();

	if (!DB || typeof DB.getNavigationMapMonsters !== 'function') {
		return;
	}
	try {
		const list = DB.getNavigationMapMonsters(curMap);
		if (!Array.isArray(list)) {
			return;
		}
		for (let i = 0; i < list.length; i++) {
			const m = list[i];
			if (!m) continue;
			const id = Number(m.id || m.mobId || m.mob_id || (Array.isArray(m) ? m[1] : 0)) || 0;
			const name = String(m.name || m.mobName || m.displayName || m.iName || (Array.isArray(m) ? m[4] : '') || '').trim();
			if (id > 0) {
				_navMobCacheById.set(id, m);
			}
			if (name) {
				_navMobCacheByName.set(name.toLowerCase(), m);
			}
		}
	} catch (_e) {}
}

function getMobId(entity) {
	if (!entity) {
		return 0;
	}
	return Number(entity.job || entity._job || entity.class_ || 0) || 0;
}

function getMobDbInfo(entity) {
	if (!entity) {
		return null;
	}
	const mobId = getMobId(entity);
	let info = null;

	if (mobId && _hooks && typeof _hooks.getMobInfo === 'function') {
		try {
			info = _hooks.getMobInfo(mobId) || null;
		} catch (_e) {}
	}
	if (!info && mobId && DB) {
		try {
			if (typeof DB.getMonsterInfo === 'function') {
				info = DB.getMonsterInfo(mobId) || null;
			} else if (typeof DB.getMobInfo === 'function') {
				info = DB.getMobInfo(mobId) || null;
			}
		} catch (_e) {}
	}

	ensureNavMobCache();
	let navInfo = mobId ? _navMobCacheById.get(mobId) || null : null;
	if (!navInfo && entity.display && entity.display.name) {
		navInfo = _navMobCacheByName.get(String(entity.display.name).trim().toLowerCase()) || null;
	}

	if (info && navInfo) {
		return Object.assign({}, navInfo, info);
	}
	return info || navInfo || null;
}

function getMobBossClass(entity) {
	if (!entity) {
		return 0; // 0 = normal, 1 = mini-boss, 2 = MVP
	}
	const mobId = getMobId(entity);
	const dbInfo = getMobDbInfo(entity);

	const isMvp =
		MVP_MOB_IDS.has(mobId) ||
		!!entity.isMvp ||
		!!(
			dbInfo &&
			(dbInfo.mvp ||
				dbInfo.isMvp ||
				dbInfo.isMVP ||
				Number(dbInfo.bosstype) === 2 ||
				Number(dbInfo.bossType) === 2 ||
				Number(dbInfo.mvpExp || dbInfo.MvpExp || dbInfo.mvp_exp || 0) > 0 ||
				(dbInfo.Modes && (dbInfo.Modes.Mvp || dbInfo.Modes.MVP)) ||
				(typeof dbInfo.mode === 'number' && (dbInfo.mode & 0x20) !== 0))
		);
	if (isMvp) {
		return 2;
	}

	const isMini =
		MINIBOSS_MOB_IDS.has(mobId) ||
		!!entity.isMiniBoss ||
		!!(
			dbInfo &&
			(dbInfo.miniboss ||
				dbInfo.miniBoss ||
				dbInfo.isMini ||
				dbInfo.isMiniBoss ||
				Number(dbInfo.bosstype) === 1 ||
				Number(dbInfo.bossType) === 1 ||
				Number(dbInfo.type) === 301 ||
				(Array.isArray(dbInfo) && Number(dbInfo[2]) === 301))
		);
	if (isMini) {
		return 1;
	}

	return 0;
}

function getEntityName(entity) {
	if (!entity) {
		return '';
	}
	if (entity.display && entity.display.name) {
		return String(entity.display.name);
	}
	const dbInfo = getMobDbInfo(entity);
	if (dbInfo && dbInfo.name) {
		return String(dbInfo.name);
	}
	const itid = entity.ITID || entity.job || entity._job;
	if (itid && entity.objecttype === entity.constructor.TYPE_ITEM) {
		const it = DB.getItemInfo(itid);
		if (it && it.identifiedDisplayName) {
			return it.identifiedDisplayName;
		}
	}
	return '';
}

function distCells(a, b) {
	return Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]);
}

function isWithinCampRadius(x, y, extraMargin = 0) {
	const radius = Number(getProfile().campRadius) || 0;
	if (radius <= 0 || !_anchorPos) {
		return true;
	}
	return Math.hypot(x - _anchorPos.x, y - _anchorPos.y) <= radius + extraMargin;
}

function focusMob(mob) {
	const current = EntityManager.getFocusEntity();
	if (current && current.GID === mob.GID) {
		return;
	}
	if (current) {
		current.onFocusEnd();
	}
	mob.onFocus();
	EntityManager.setFocusEntity(mob);
}

function clearSearchPath() {
	_searchPath = [];
	_searchPathIdx = 0;
	_searchSentDest = null;
	_searchLastCell = null;
	_shortRoamDest = null;
}

function recordVisitedSector(x, y, now) {
	const sx = Math.floor(x / SEARCH_SECTOR_SIZE);
	const sy = Math.floor(y / SEARCH_SECTOR_SIZE);
	_visitedSectors.set(`${sx},${sy}`, now);
}

function isNearWarpPortal(x, y, buffer = 4) {
	const player = Session.Entity;
	const Ctor = player && player.constructor;
	if (!Ctor || Ctor.TYPE_WARP === undefined) {
		return false;
	}
	let near = false;
	EntityManager.forEach(entity => {
		if (!entity || entity.objecttype !== Ctor.TYPE_WARP) {
			return;
		}
		if (Math.abs(entity.position[0] - x) <= buffer && Math.abs(entity.position[1] - y) <= buffer) {
			near = true;
			return false;
		}
	});
	return near;
}

function isMobEngagedByOtherPlayer(mob) {
	if (!getProfile().antiKs) {
		return false;
	}
	const player = Session.Entity;
	if (!player || !mob) {
		return false;
	}
	const Ctor = player.constructor;
	const myDist = distCells(player, mob);
	if (myDist <= 2.2) {
		return false;
	}

	const partyComp = safeGetComponent('PartyFriends');
	let otherEngaged = false;

	EntityManager.forEach(entity => {
		if (!entity || entity === player || entity.objecttype !== Ctor.TYPE_PC || entity.action === entity.ACTION.DIE) {
			return;
		}
		if (
			partyComp &&
			typeof partyComp.isGroupMember === 'function' &&
			entity.display &&
			entity.display.name &&
			partyComp.isGroupMember(entity.display.name)
		) {
			return;
		}
		const theirDist = distCells(entity, mob);
		if (theirDist <= 2.5 && theirDist + 1.5 < myDist) {
			otherEngaged = true;
			return false;
		}
	});

	return otherEngaged;
}

/* =========================================================================
 * Elemental Ammo Logic
 * ========================================================================= */

function parseMobElement(entity) {
	const dbInfo = getMobDbInfo(entity);
	let raw =
		(entity && entity.element !== undefined && entity.element !== '' ? entity.element : null) ??
		(entity && entity.ele !== undefined && entity.ele !== '' ? entity.ele : null) ??
		(dbInfo
			? (dbInfo.ele ??
				dbInfo.element ??
				dbInfo.Element ??
				dbInfo.elementType ??
				dbInfo.ElementType ??
				dbInfo.ele_type ??
				dbInfo.defEle ??
				dbInfo.attr ??
				dbInfo.property ??
				(Array.isArray(dbInfo) ? dbInfo[7] : null))
			: null);

	if (raw === null || raw === undefined || raw === '') {
		const mobId = getMobId(entity);
		if (mobId && MOB_ELEMENT_DB[mobId] !== undefined) {
			raw = MOB_ELEMENT_DB[mobId];
		} else {
			return null;
		}
	}

	let explicitLv = dbInfo
		? Number(
				dbInfo.eleLv ||
					dbInfo.elementLv ||
					dbInfo.ElementLevel ||
					dbInfo.elementLevel ||
					dbInfo.element_level ||
					dbInfo.ele_lv ||
					0
			)
		: 0;

	// Handle nested element object: { type: 'Fire', level: 2 } or { ele: 3, lv: 2 }
	if (typeof raw === 'object') {
		if (raw.level || raw.lv || raw.eleLv) {
			explicitLv = Number(raw.level || raw.lv || raw.eleLv) || explicitLv;
		}
		raw = raw.type ?? raw.name ?? raw.ele ?? raw.id ?? raw.element ?? '';
		if (raw === '' || raw === null || raw === undefined) {
			return null;
		}
	}

	// Handle numeric element IDs (0..9) or rAthena packed format (20..89 -> lv = floor(n/20), ele = n%20)
	if (typeof raw === 'number' || /^\d+$/.test(String(raw).trim())) {
		const num = Number(raw);
		if (!Number.isFinite(num) || num < 0) {
			return null;
		}
		if (num <= 9) {
			return { defEle: num, eleLv: Math.max(1, Math.min(4, explicitLv || 1)) };
		}
		const defEle = num % 20;
		const eleLv = Math.max(1, Math.min(4, Math.floor(num / 20) || 1));
		if (defEle >= 0 && defEle <= 9) {
			return { defEle, eleLv };
		}
		return null;
	}

	// Handle string formats like "Fire 2", "Fire2", "Lv.2 Fire", "Water Lv3"
	const str = String(raw).trim().toLowerCase();
	const eleMatch = str.match(/(neutral|water|earth|fire|wind|poison|holy|dark|shadow|ghost|undead)/);
	if (!eleMatch) {
		return null;
	}
	const defEle = ELE_NAME_TO_ID[eleMatch[1]];
	if (defEle === undefined) {
		return null;
	}
	const lvMatch = str.match(/[1-4]/);
	const eleLv = Math.max(1, Math.min(4, (lvMatch ? parseInt(lvMatch[0], 10) : explicitLv) || 1));
	return { defEle, eleLv };
}

function isElemStrong(defEle, eleLv, ele) {
	switch (ele) {
		case ELE.GHOST:
			return (defEle === ELE.UNDEAD && eleLv >= 2) || defEle === ELE.GHOST;
		case ELE.FIRE:
			return defEle === ELE.UNDEAD || defEle === ELE.EARTH;
		case ELE.WATER:
			return (defEle === ELE.UNDEAD && eleLv >= 3) || defEle === ELE.FIRE;
		case ELE.WIND:
			return defEle === ELE.WATER;
		case ELE.EARTH:
			return defEle === ELE.WIND;
		case ELE.HOLY:
			return (defEle === ELE.POISON && eleLv >= 3) || defEle === ELE.DARK || defEle === ELE.UNDEAD;
		case ELE.DARK:
			return defEle === ELE.HOLY;
		case ELE.POISON:
			return (defEle === ELE.EARTH || defEle === ELE.FIRE || defEle === ELE.WIND) && eleLv <= 2;
		case ELE.UNDEAD:
			return defEle === ELE.HOLY && eleLv >= 2;
		default:
			return false;
	}
}

function isElemAllowed(defEle, eleLv, ele) {
	switch (ele) {
		case ELE.GHOST:
			return !(
				(defEle === ELE.NEUTRAL && eleLv >= 2) ||
				(defEle === ELE.FIRE && eleLv >= 3) ||
				(defEle === ELE.WATER && eleLv >= 3) ||
				(defEle === ELE.WIND && eleLv >= 3) ||
				(defEle === ELE.EARTH && eleLv >= 3) ||
				(defEle === ELE.POISON && eleLv >= 3) ||
				(defEle === ELE.HOLY && eleLv >= 2) ||
				(defEle === ELE.DARK && eleLv >= 2)
			);
		case ELE.FIRE:
		case ELE.WATER:
		case ELE.WIND:
		case ELE.EARTH:
			if (defEle === ele || (defEle === ELE.HOLY && eleLv >= 2) || (defEle === ELE.DARK && eleLv >= 3)) {
				return false;
			}
			if (ele === ELE.EARTH && defEle === ELE.UNDEAD && eleLv >= 4) {
				return false;
			}
			return true;
		case ELE.HOLY:
			return defEle !== ELE.HOLY;
		case ELE.DARK:
			return !(defEle === ELE.POISON || defEle === ELE.DARK || defEle === ELE.UNDEAD);
		case ELE.POISON:
			return !(
				(defEle === ELE.WATER && eleLv >= 3) ||
				(defEle === ELE.GHOST && eleLv >= 3) ||
				defEle === ELE.POISON ||
				defEle === ELE.UNDEAD ||
				(defEle === ELE.HOLY && eleLv >= 2) ||
				defEle === ELE.DARK
			);
		case ELE.UNDEAD:
			return !(
				(defEle === ELE.WATER && eleLv >= 3) ||
				(defEle === ELE.FIRE && eleLv >= 3) ||
				(defEle === ELE.WIND && eleLv >= 3) ||
				(defEle === ELE.EARTH && eleLv >= 3) ||
				(defEle === ELE.POISON && eleLv >= 1) ||
				defEle === ELE.UNDEAD ||
				defEle === ELE.DARK
			);
		case ELE.NEUTRAL:
			return !(defEle === ELE.GHOST && eleLv >= 2);
		default:
			return true;
	}
}

function inferAmmoMetaById(itid, invItem = null) {
	const id = Number(itid);
	if (!id) {
		return null;
	}
	const arrowEntry = ARROWS.find(a => a.id === id);
	if (arrowEntry) {
		return { kind: 'arrow', ele: arrowEntry.ele, atk: arrowEntry.atk, lv: arrowEntry.lv || 1 };
	}
	const bulletEntry = BULLETS.find(b => b.id === id);
	if (bulletEntry) {
		return { kind: 'bullet', ele: bulletEntry.ele, atk: bulletEntry.atk, lv: bulletEntry.lv || 1 };
	}
	const kunaiEntry = KUNAIS.find(k => k.id === id);
	if (kunaiEntry) {
		return { kind: 'kunai', ele: kunaiEntry.ele, atk: kunaiEntry.atk, lv: kunaiEntry.lv || 1 };
	}
	const cannonEntry = CANNONBALLS.find(c => c.id === id);
	if (cannonEntry) {
		return { kind: 'cannonball', ele: cannonEntry.ele, atk: cannonEntry.atk, lv: cannonEntry.lv || 1 };
	}

	const dbIt = DB.getItemInfo(id);
	const name = String((dbIt && dbIt.identifiedDisplayName) || '').toLowerCase();
	if (invItem) {
		const isAmmoType =
			(ItemType && ItemType.AMMO !== undefined && invItem.type === ItemType.AMMO) ||
			Number(invItem.type) === 10 ||
			Number(invItem.location) === 32768;
		if (!isAmmoType) {
			return null;
		}
	} else if (!/arrow|bullet|shell|sphere|slug|grenade|cannon|kunai/i.test(name) || /quiver|box|case|card|scroll/i.test(name)) {
		return null;
	}
	const kind = /kunai/i.test(name)
		? 'kunai'
		: /cannon/i.test(name)
			? 'cannonball'
			: /bullet|shell|sphere|slug|grenade/i.test(name)
				? 'bullet'
				: 'arrow';

	let ele = ELE.NEUTRAL;
	if (/silver|holy|counter evil|sacred|sanctified/i.test(name)) ele = ELE.HOLY;
	else if (/fire|flame|blaze|flare|incendi/i.test(name)) ele = ELE.FIRE;
	else if (/crystal|water|ice|frost|freezing/i.test(name)) ele = ELE.WATER;
	else if (/wind|lightning|thunder|gale/i.test(name)) ele = ELE.WIND;
	else if (/stone|earth|rock/i.test(name)) ele = ELE.EARTH;
	else if (/immaterial|ghost/i.test(name)) ele = ELE.GHOST;
	else if (/shadow|dark|cursed/i.test(name)) ele = ELE.DARK;
	else if (/rusty|poison|venom/i.test(name)) ele = ELE.POISON;
	else if (/undead/i.test(name)) ele = ELE.UNDEAD;

	return { kind, ele, atk: 30, lv: 1 };
}

function inferAmmoMetaFromItem(invItem) {
	if (!invItem || !invItem.ITID) {
		return null;
	}
	return inferAmmoMetaById(invItem.ITID, invItem);
}

function scoreAmmoForElement(meta, eleInfo) {
	if (!meta || !eleInfo || !isElemAllowed(eleInfo.defEle, eleInfo.eleLv, meta.ele)) {
		return -1;
	}
	let priority = meta.atk || 30;
	if (isElemStrong(eleInfo.defEle, eleInfo.eleLv, meta.ele)) {
		priority += 500;
	}
	return priority;
}

function tryAutoAmmoSwap(mob, now, forcedKind = null, rqAmount = 1) {
	if (!getProfile().autoAmmoSwap || !mob || now - _lastAmmoSwapAt < 850 || isSkillCastBlocked()) {
		return false;
	}

	const minQty = Math.max(1, Number(rqAmount) || 1);
	const inv = getInventoryList();
	if (!inv.length) {
		return false;
	}

	// Detect if previously equipped ammo ran out (depleted stack) so we re-equip mid-fight
	const liveEquippedId = getEquippedAmmoId();
	if (_lastEquippedAmmoId > 0 && liveEquippedId === 0 && !findInventoryItemById(_lastEquippedAmmoId)) {
		_lastEquippedAmmoId = 0;
		_lastAmmoMobGid = -1;
	}
	const equippedAmmoId = liveEquippedId > 0 ? liveEquippedId : _lastEquippedAmmoId;
	const equippedMeta = equippedAmmoId > 0 ? inferAmmoMetaById(equippedAmmoId, null) : null;

	// For standard weapon swaps, evaluate once per mob unless ammo ran out or forced by Kunai/Cannonball skill
	if (!forcedKind && mob.GID === _lastAmmoMobGid && equippedAmmoId > 0) {
		return false;
	}

	const eleInfo = parseMobElement(mob);
	// If mob element is unknown AND we already have matching ammo equipped, nothing to optimize
	if (!eleInfo && equippedAmmoId > 0 && (!forcedKind || (equippedMeta && equippedMeta.kind === forcedKind))) {
		if (getEntityName(mob)) {
			_lastAmmoMobGid = mob.GID;
		}
		return false;
	}

	const baseLv = getPlayerBaseLevel();
	const ammoCandidates = [];

	for (let i = 0; i < inv.length; i++) {
		const it = inv[i];
		if (!it || !it.ITID) {
			continue;
		}
		const qty = it.count !== undefined ? Number(it.count) : 1;
		if (qty < minQty) {
			continue;
		}
		const meta = inferAmmoMetaFromItem(it);
		if (!meta || (meta.lv && baseLv < meta.lv)) {
			continue;
		}
		ammoCandidates.push({ invItem: it, meta });
	}

	if (!ammoCandidates.length) {
		if (!forcedKind) {
			_lastAmmoMobGid = mob.GID;
		}
		return false;
	}

	// Match autoattack.cpp weapon-based ammo selection: forced skill kind -> equipped weapon -> equipped ammo -> bag
	let preferredKind = forcedKind || getEquippedWeaponAmmoKind() || (equippedMeta ? equippedMeta.kind : null);
	if (!preferredKind) {
		if (ammoCandidates.some(c => c.meta.kind === 'arrow')) preferredKind = 'arrow';
		else if (ammoCandidates.some(c => c.meta.kind === 'bullet')) preferredKind = 'bullet';
		else if (ammoCandidates.some(c => c.meta.kind === 'kunai')) preferredKind = 'kunai';
		else preferredKind = 'cannonball';
	}

	const scoreCandidate = meta => {
		if (eleInfo) {
			return scoreAmmoForElement(meta, eleInfo);
		}
		// Fallback when mob element is unknown and no ammo is equipped: prefer Neutral then highest ATK
		return (meta.ele === ELE.NEUTRAL ? 200 : 0) + (meta.atk || 30);
	};

	// Score currently equipped ammo first so we NEVER downgrade when Equipment removes it from Inventory.list
	const equippedHasEnough =
		equippedAmmoId > 0 && (minQty <= 1 || getInventoryCountById(equippedAmmoId) >= minQty);
	const equippedPriority =
		equippedHasEnough && equippedMeta && equippedMeta.kind === preferredKind
			? scoreCandidate(equippedMeta)
			: -1;

	let bestItem = null;
	let bestPriority = -1;

	for (let i = 0; i < ammoCandidates.length; i++) {
		const { invItem, meta } = ammoCandidates[i];
		if (meta.kind !== preferredKind) {
			continue;
		}
		const priority = scoreCandidate(meta);
		if (priority > bestPriority) {
			bestPriority = priority;
			bestItem = invItem;
		}
	}

	// Keep current ammo if no better candidate exists (or current ammo is already optimal)
	if (!bestItem || (equippedPriority >= 0 && bestPriority <= equippedPriority)) {
		if (!forcedKind) {
			_lastAmmoMobGid = mob.GID;
		}
		return false;
	}

	if (Number(bestItem.ITID) === equippedAmmoId && equippedHasEnough) {
		if (!forcedKind) {
			_lastAmmoMobGid = mob.GID;
		}
		return false;
	}

	if (equipInventoryAmmo(bestItem)) {
		_lastAmmoSwapAt = now;
		if (!forcedKind) {
			_lastAmmoMobGid = mob.GID;
		}
		_lastEquippedAmmoId = Number(bestItem.ITID);
		const itInfo = DB.getItemInfo(bestItem.ITID);
		setStatus(`Ammo: ${(itInfo && itInfo.identifiedDisplayName) || 'Swapped'}`);
		return true;
	}
	return false;
}

/* =========================================================================
 * Teleport, End-of-Hunt Safety & Debuff Cures
 * ========================================================================= */

function closeTeleportWarpPopups() {
	const warpNames = ['SelectWarp', 'WarpSelect', 'Teleport', 'SkillModal', 'MakeItemSelection'];
	for (let i = 0; i < warpNames.length; i++) {
		const comp = safeGetComponent(warpNames[i]);
		if (comp && isComponentOpen(comp)) {
			const txt = getComponentRootText(comp);
			if (/random|teleport|warp|save\s*point/i.test(txt)) {
				closeSpellListFound({ comp, host: null });
			}
		}
	}
}

function useAnyFlyWing() {
	for (let i = 0; i < FLY_WING_IDS.length; i++) {
		if (useInventoryItem(FLY_WING_IDS[i])) {
			return true;
		}
	}
	// Fallback for custom / rental / infinite Fly Wings by item name
	const inv = getInventoryList();
	for (let i = 0; i < inv.length; i++) {
		const it = inv[i];
		if (!it || !it.ITID || (it.count !== undefined && it.count <= 0)) {
			continue;
		}
		const info = DB.getItemInfo(it.ITID);
		const name = String((info && info.identifiedDisplayName) || '').toLowerCase();
		if (/fly\s*wing/.test(name) && !/butterfly|giant/.test(name)) {
			if (useInventoryItem(it.ITID)) {
				return true;
			}
		}
	}
	return false;
}

function tryTeleport(reason, now, isEmergency = false) {
	const cooldownMs = isEmergency ? 1200 : 2500;
	if (now - _lastTeleportAt < cooldownMs) {
		return false;
	}
	const player = Session.Entity;
	const prof = getProfile();
	if (!player) {
		return false;
	}

	let teleported = false;
	const { sp } = getPlayerVitals();
	const beforeX = Math.round(player.position[0]);
	const beforeY = Math.round(player.position[1]);

	if (prof.tpUseTeleport && !isSkillCastBlocked()) {
		const meta = getSkillRuntimeMeta(SKID_TELEPORT);
		const tpSpCost = meta.spCost > 0 ? meta.spCost : 10;
		if (meta.level > 0 && (sp < 0 || sp >= tpSpCost) && castSkillPacket(SKID_TELEPORT, 1, player, true)) {
			teleported = true;
			const sendRandomWarp = () => {
				if (!_running || !PACKET.CZ || !PACKET.CZ.SELECT_WARPPOINT) {
					return;
				}
				const cur = Session.Entity;
				if (cur && Math.hypot(cur.position[0] - beforeX, cur.position[1] - beforeY) > 6) {
					closeTeleportWarpPopups();
					return;
				}
				const wp = new PACKET.CZ.SELECT_WARPPOINT();
				wp.SKID = SKID_TELEPORT;
				wp.mapName = 'Random';
				Network.sendPacket(wp);
				closeTeleportWarpPopups();
			};
			_pendingTimers.push(setTimeout(sendRandomWarp, 220));
			_pendingTimers.push(setTimeout(sendRandomWarp, 600));
			if (prof.tpUseFlyWing) {
				_pendingTimers.push(
					setTimeout(() => {
						if (!_running) return;
						const cur = Session.Entity;
						if (cur && Math.hypot(cur.position[0] - beforeX, cur.position[1] - beforeY) <= 6) {
							useAnyFlyWing();
						}
					}, 950)
				);
			}
		}
	}

	if (!teleported && prof.tpUseFlyWing) {
		teleported = useAnyFlyWing();
	}

	if (teleported) {
		_lastTeleportAt = now;
		_tpGraceUntil = now + 7000;
		_tpLandedWaitUntil = now + 750;
		_pendingTeleportResume = { map: _startMap || getCurrentMapName(), until: now + 10000 };
		_lastAttackAt = now;
		_lastPickAt = now;
		_lastMoveAt = now;
		_lastHitAt = now;
		_targetGid = 0;
		_lastAttackTargetGid = 0;
		_itemPickGid = 0;
		clearSearchPath();
		setStatus(`Teleport (${reason})`);
	}

	return teleported;
}

function checkDangerTeleports(now) {
	const player = Session.Entity;
	const prof = getProfile();
	if (!player || (!prof.tpUseTeleport && !prof.tpUseFlyWing)) {
		return false;
	}

	const { hpMax, hpPct } = getPlayerVitals();
	if (hpMax > 0 && prof.tpMinHpPct > 0 && hpPct <= prof.tpMinHpPct) {
		return tryTeleport('Low HP', now, true);
	}

	const Ctor = player.constructor;
	const maxSurround = Number(prof.tpMonsterSurround) || 0;
	const bossDetectRange = Math.max(20, Number(prof.huntRange) || 16);
	let surroundCount = 0;
	let bossDanger = null;

	if (maxSurround > 0 || prof.tpMvp || prof.tpMiniboss) {
		EntityManager.forEach(entity => {
			if (!entity || entity === player || entity.objecttype !== Ctor.TYPE_MOB || entity.action === entity.ACTION.DIE) {
				return;
			}
			const dist = distCells(player, entity);
			if (maxSurround > 0 && dist <= 4.5) {
				surroundCount++;
			}
			if (dist <= bossDetectRange && (prof.tpMvp || prof.tpMiniboss)) {
				const bossClass = getMobBossClass(entity);
				if (prof.tpMvp && bossClass === 2) {
					bossDanger = `MVP: ${getEntityName(entity) || getMobId(entity)}`;
				} else if (prof.tpMiniboss && bossClass === 1 && !bossDanger) {
					bossDanger = `Mini: ${getEntityName(entity) || getMobId(entity)}`;
				}
			}
		});
	}

	if (bossDanger) {
		return tryTeleport(bossDanger, now, true);
	}
	if (maxSurround > 0 && surroundCount > maxSurround) {
		return tryTeleport(`Surrounded (${surroundCount})`, now, true);
	}
	return false;
}

function tryCureDebuffs(now) {
	if (!getProfile().autoCureDebuffs || now - _lastDebuffCureAt < 2000) {
		return false;
	}

	const player = Session.Entity;
	const hasGreenDebuff =
		hasHealthState(player, OPT2.SILENCE | OPT2.BLIND | OPT2.POISON | OPT2.CONFUSION | OPT2.DPOISON) ||
		hasStatusSafe(SC_IDS.SILENCE, 100) ||
		hasStatusSafe(SC_IDS.BLIND, 100) ||
		hasStatusSafe(SC_IDS.POISON, 100) ||
		hasStatusSafe(SC_IDS.CONFUSION, 100);
	const hasCurse = hasHealthState(player, OPT2.CURSE) || hasStatusSafe(SC_IDS.CURSE, 100);

	if (!hasGreenDebuff && !hasCurse) {
		return false;
	}

	if (hasCurse && (useInventoryItem(CURE_ITEM_HOLY_WATER) || useInventoryItem(CURE_ITEM_PANACEA) || useInventoryItem(CURE_ITEM_ROYAL_JELLY))) {
		_lastDebuffCureAt = now;
		setStatus('Cured Curse');
		return true;
	}
	if (hasGreenDebuff && (useInventoryItem(CURE_ITEM_GREEN_POT) || useInventoryItem(CURE_ITEM_PANACEA) || useInventoryItem(CURE_ITEM_ROYAL_JELLY))) {
		_lastDebuffCureAt = now;
		setStatus('Cured Debuff');
		return true;
	}
	return false;
}

function handleEndSafety(reason) {
	const prof = getProfile();
	if (prof.butterflyOnEnd) {
		useInventoryItem(BUTTERFLY_WING_ITID);
	}
	AutoHunt.stop();
	setStatus(`Stopped (${reason})`);
}

function handleDeathSafety() {
	const prof = getProfile();
	AutoHunt.stop();
	setStatus('Stopped (Dead)');

	if (prof.returnToSaveOnDeath && PACKET.CZ && PACKET.CZ.RESTART) {
		setTimeout(() => {
			if (Session.Entity && Session.Entity.ACTION && Session.Entity.action === Session.Entity.ACTION.DIE) {
				const pkt = new PACKET.CZ.RESTART();
				pkt.type = 0; // Return to save point
				Network.sendPacket(pkt);
			}
		}, 2000);
	}
}

/* =========================================================================
 * Priority Steps
 * ========================================================================= */

function sendSitStand(shouldSit) {
	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_ACT2
			? new PACKET.CZ.REQUEST_ACT2()
			: new PACKET.CZ.REQUEST_ACT();
	pkt.targetGID = 0;
	pkt.action = shouldSit ? 2 : 3; // 2 = SIT, 3 = STAND
	Network.sendPacket(pkt);
}

function trySitRegen(now) {
	const prof = getProfile();
	if (!prof.sitRegenEnabled) {
		return false;
	}
	const player = Session.Entity;
	const { hpMax, spMax, hpPct, spPct } = getPlayerVitals();
	if (!player || (hpMax <= 0 && spMax <= 0)) {
		return false;
	}

	const isSit = !!(player.ACTION && player.action === player.ACTION.SIT);
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);
	const overweight50 = isOverweight(50);
	const safeFromHit = now - _lastHitAt >= 5000;

	const needsHp = prof.sitMinHp > 0 && hpMax > 0 && hpPct < prof.sitMinHp;
	const needsSp = prof.sitMinSp > 0 && spMax > 0 && spPct < prof.sitMinSp;

	if (!isSit && (needsHp || needsSp) && safeFromHit && !overweight50) {
		_targetGid = 0;
		_itemPickGid = 0;
		Session.moveAction = null;
		clearSearchPath();

		if (isWalking) {
			sendMoveTo(Math.round(player.position[0]), Math.round(player.position[1]));
			setStatus('Stopping to sit...');
			return true;
		}

		if (now - _lastSitToggleAt >= 1000) {
			_lastSitToggleAt = now;
			sendSitStand(true);
		}
		setStatus(`Sitting (${Math.round(hpPct)}%/${Math.round(spPct)}%)`);
		return true;
	}

	if (isSit) {
		const hpDone = prof.sitMinHp <= 0 || hpMax <= 0 || hpPct >= (prof.sitMaxHp || 90);
		const spDone = prof.sitMinSp <= 0 || spMax <= 0 || spPct >= (prof.sitMaxSp || 85);

		if ((hpDone && spDone) || !safeFromHit || overweight50) {
			if (now - _lastSitToggleAt >= 1000) {
				_lastSitToggleAt = now;
				sendSitStand(false);
			}
			setStatus('Standing up...');
			return true;
		}
		setStatus(`Resting (${Math.round(hpPct)}%/${Math.round(spPct)}%)`);
		return true;
	}

	return false;
}

function tryBuffItems(now) {
	const prof = getProfile();
	for (let i = 0; i < prof.buffs.length; i++) {
		const b = prof.buffs[i];
		if (!b || b.kind !== 'item' || !b.id) {
			continue;
		}
		const key = `item:${b.id}`;
		const scId = getBuffStatusId(b);
		const last = _buffLastUsed.get(key) || 0;

		if (scId >= 0) {
			if (hasStatusSafe(scId, 2500) || now - last < 3000) {
				continue;
			}
		} else {
			const intervalMs = Math.max(5, Number(b.intervalSec) || 300) * 1000;
			if (now - last < intervalMs) {
				continue;
			}
		}

		if (useInventoryItem(b.id)) {
			_buffLastUsed.set(key, now);
			if (scId < 0) {
				watchAndLearnBuffSc(b);
			}
			setStatus(`Buff: ${b.name || 'Item'}`);
			return true;
		}
	}
	return false;
}

function tryPotions(now) {
	const prof = getProfile();
	if (!prof.potions.length) {
		return false;
	}
	const { hpMax, spMax, hpPct, spPct } = getPlayerVitals();
	if (hpMax <= 0 && spMax <= 0) {
		return false;
	}

	let hasConfiguredHpPot = false;
	let hasAnyHpPotLeft = false;
	let used = false;

	for (let i = 0; i < prof.potions.length; i++) {
		const p = prof.potions[i];
		if (!p || !p.itemId) {
			continue;
		}
		const minHp = Number(p.minHpPct) || 0;
		const minSp = Number(p.minSpPct) || 0;

		if (minHp > 0) {
			hasConfiguredHpPot = true;
			if (findInventoryItemById(p.itemId)) {
				hasAnyHpPotLeft = true;
			}
		}
		const cd = Math.max(250, Number(p.cooldownMs) || 600);
		const last = _potionCooldowns.get(p.itemId) || 0;
		if (now - last < cd) {
			continue;
		}
		const needHp = minHp > 0 && hpMax > 0 && hpPct <= minHp;
		const needSp = minSp > 0 && spMax > 0 && spPct <= minSp;
		if ((needHp || needSp) && useInventoryItem(p.itemId)) {
			_potionCooldowns.set(p.itemId, now);
			used = true;
		}
	}

	if (getInventoryList().length > 0 && prof.butterflyOnEnd && hasConfiguredHpPot && !hasAnyHpPotLeft) {
		handleEndSafety('Out of HP Pots');
		return true;
	}

	return used;
}

function tryHealSkills(now) {
	const prof = getProfile();
	if (!prof.healSkills.length || now < _globalSkillCdUntil || isSkillCastBlocked()) {
		return false;
	}
	const player = Session.Entity;
	const { hpMax, hpPct, sp } = getPlayerVitals();
	if (hpMax <= 0) {
		return false;
	}

	for (let i = 0; i < prof.healSkills.length; i++) {
		const h = prof.healSkills[i];
		if (!h || !h.skid || hpPct >= (Number(h.minHpPct) || 70)) {
			continue;
		}
		const cd = Math.max(400, Number(h.cooldownMs) || 1000);
		const last = _skillCooldowns.get(`heal:${h.skid}`) || 0;
		if (now - last < cd) {
			continue;
		}
		const { level: learnedLv, spCost } = getSkillRuntimeMeta(h.skid);
		if (learnedLv <= 0 || (spCost > 0 && sp >= 0 && sp < spCost)) {
			continue;
		}
		const castLv = Math.min(learnedLv, Math.max(1, Number(h.level) || learnedLv));
		if (castSkillPacket(h.skid, castLv, player, true)) {
			_skillCooldowns.set(`heal:${h.skid}`, now);
			_globalSkillCdUntil = now + 550;
			setStatus(`Heal: ${h.name || 'Skill'}`);
			return true;
		}
	}
	return false;
}

function tryBuffSkills(now) {
	const prof = getProfile();
	if (now < _globalSkillCdUntil || isSkillCastBlocked()) {
		return false;
	}
	const player = Session.Entity;
	const { sp } = getPlayerVitals();

	for (let i = 0; i < prof.buffs.length; i++) {
		const b = prof.buffs[i];
		if (!b || b.kind !== 'skill' || !b.id) {
			continue;
		}

		if ((b.id === SKID_MO_CALLSPIRITS || b.id === SKID_CH_SOULCOLLECT) && player.spiritball >= 5) {
			continue;
		}
		if (b.id === SKID_ASC_EDP && hasStatusSafe(SKILL_TO_SC[SKID_ASC_EDP], 2000)) {
			continue;
		}

		const key = `skill:${b.id}`;
		const scId = getBuffStatusId(b);
		const last = _buffLastUsed.get(key) || 0;

		if (scId >= 0) {
			if (hasStatusSafe(scId, 2500) || now - last < 3000) {
				continue;
			}
		} else {
			const intervalMs = Math.max(5, Number(b.intervalSec) || 120) * 1000;
			if (now - last < intervalMs) {
				continue;
			}
		}

		const { level: learnedLv, spCost } = getSkillRuntimeMeta(b.id);
		if (learnedLv <= 0 || (spCost > 0 && sp >= 0 && sp < spCost)) {
			continue;
		}

		if (b.id === SKID_SA_AUTOSPELL) {
			if (triggerSageAutoSpell(b, now)) {
				_buffLastUsed.set(key, now);
				return true;
			}
			continue;
		}

		const castLv = Math.min(learnedLv, Math.max(1, Number(b.level) || learnedLv));
		if (castSkillPacket(b.id, castLv, player, true)) {
			_buffLastUsed.set(key, now);
			_globalSkillCdUntil = now + 750;
			if (scId < 0) {
				watchAndLearnBuffSc(b);
			}
			setStatus(`Buff: ${b.name || 'Skill'}`);
			return true;
		}
	}
	return false;
}

function isEntityReachable(entity, reachRange = 1) {
	const player = Session.Entity;
	if (!player || !entity) {
		return false;
	}
	const px = player.position[0] | 0;
	const py = player.position[1] | 0;
	const ex = entity.position[0] | 0;
	const ey = entity.position[1] | 0;
	const cDist = Math.max(Math.abs(px - ex), Math.abs(py - ey));

	if (cDist <= reachRange && isRangedLosClear(px, py, ex, ey)) {
		return true;
	}

	// Range 1 prevents PathFinding from falsely succeeding on the wrong side of a thin wall
	const out = [];
	if (PathFinding.search(px, py, ex, ey, 1, out) > 0) {
		return true;
	}

	const fullPath = computeFullMapPath(px, py, ex, ey);
	return !!(fullPath && fullPath.length > 0 && fullPath.length <= 28);
}

function isValidMob(entity, now, ignoreCamp = false, isLockedTarget = false) {
	const player = Session.Entity;
	const prof = getProfile();
	if (!entity || entity === player) {
		return false;
	}
	if (entity.objecttype !== player.constructor.TYPE_MOB || entity.action === entity.ACTION.DIE) {
		return false;
	}
	if (now < (_ignoredMobs.get(entity.GID) || 0)) {
		return false;
	}
	const baseRange = Math.max(4, Math.min(28, Number(prof.huntRange) || 16));
	const maxRange = isLockedTarget ? baseRange + 5 : baseRange;
	if (distCells(player, entity) > maxRange) {
		return false;
	}
	if (!ignoreCamp && !isWithinCampRadius(entity.position[0], entity.position[1], isLockedTarget ? 7 : 3)) {
		return false;
	}
	// Never target an MVP or Mini-Boss that the player chose to flee from
	if (prof.tpMvp || prof.tpMiniboss) {
		const bossClass = getMobBossClass(entity);
		if ((prof.tpMvp && bossClass === 2) || (prof.tpMiniboss && bossClass === 1)) {
			return false;
		}
	}
	// Never let Anti-KS drop a mob we already locked and started fighting
	if (!isLockedTarget && isMobEngagedByOtherPlayer(entity)) {
		return false;
	}

	const nameLower = getEntityName(entity).toLowerCase();
	const whitelist = parseFilterList(prof.mobWhitelist);
	const blacklist = parseFilterList(prof.mobBlacklist);

	if (whitelist.length > 0 && (!nameLower || !whitelist.some(w => nameLower.includes(w)))) {
		return false;
	}
	if (blacklist.length > 0 && nameLower && blacklist.some(b => nameLower.includes(b))) {
		return false;
	}
	return true;
}

function tryRetaliationSwitch(now) {
	const prof = getProfile();
	if (!prof.retaliateFirst || now - _lastHitAt > 1200) {
		return;
	}
	const player = Session.Entity;
	if (!player) {
		return;
	}

	const currentTarget = _targetGid ? EntityManager.get(_targetGid) : null;
	const curDist = currentTarget ? distCells(player, currentTarget) : Infinity;

	let closestAttacker = null;
	let bestDist = 3.5;

	EntityManager.forEach(entity => {
		if (!isValidMob(entity, now, true)) {
			return;
		}
		const d = distCells(player, entity);
		if (d < bestDist && d + 1.2 < curDist) {
			bestDist = d;
			closestAttacker = entity;
		}
	});

	if (closestAttacker) {
		_targetGid = closestAttacker.GID;
		_targetLockedAt = now;
		_targetLockedDist = bestDist;
		_itemPickGid = 0;
		clearSearchPath();
	}
}

function validateOrFindTarget(now) {
	const player = Session.Entity;
	const prof = getProfile();
	if (!player) {
		return null;
	}

	const skillRange = getConfiguredSkillMaxRange(prof);
	const reachRange =
		Number(prof.stopMelee) === 1 && skillRange > 0
			? skillRange
			: Math.max(2, Number(player.attack_range) || 1, skillRange);

	if (_targetGid) {
		const cur = EntityManager.get(_targetGid);
		if (cur && isValidMob(cur, now, false, true)) {
			return cur;
		}
		const confirmedDead = !!(cur && cur.action === cur.ACTION.DIE);
		const disappearedAfterDamage =
			!cur &&
			_targetProgress.gid === _targetGid &&
			_targetProgress.lastDamageAt > 0 &&
			now - _targetProgress.lastDamageAt <= 2500;
		if (confirmedDead || disappearedAfterDamage) {
			_farmStats.kills += 1;
			_mobDeadDelayUntil = Number(prof.pickupMode) === 2 ? 0 : now + 220;
		}
		_targetGid = 0;
		_targetProgress.gid = 0;
		_lastAttackTargetGid = 0;
		if (prof.lootPriority === 0) {
			_attackLockUntil = now + 350;
		}
	}

	const candidates = [];
	EntityManager.forEach(entity => {
		if (!isValidMob(entity, now)) {
			return;
		}
		candidates.push({ entity, dist: distCells(player, entity) });
	});

	if (!candidates.length) {
		return null;
	}

	candidates.sort((a, b) => a.dist - b.dist);

	const limit = Math.min(candidates.length, MAX_REACH_CHECKS_PER_TICK);
	for (let i = 0; i < limit; i++) {
		const c = candidates[i];
		if (isEntityReachable(c.entity, reachRange)) {
			_targetGid = c.entity.GID;
			_targetLockedAt = now;
			_targetLockedDist = c.dist;
			clearSearchPath();
			return c.entity;
		}
		_ignoredMobs.set(c.entity.GID, now + 3000);
	}

	return null;
}

function isValidLoot(entity, now) {
	const player = Session.Entity;
	const prof = getProfile();
	if (!entity || entity.objecttype !== player.constructor.TYPE_ITEM) {
		return false;
	}
	if (now < (_ignoredLoot.get(entity.GID) || 0)) {
		return false;
	}
	const maxRange = Math.max(3, Math.min(20, Number(prof.pickupRange) || 12));
	if (distCells(player, entity) > maxRange) {
		return false;
	}
	if (!isWithinCampRadius(entity.position[0], entity.position[1], 4)) {
		return false;
	}

	const mode = Number(prof.pickupMode) || 0;
	if (mode === 2) {
		return false;
	}
	if (mode === 3) {
		const itid = entity.ITID || entity.job || entity._job;
		const it = itid ? DB.getItemInfo(itid) : null;
		const isCard =
			(it && ItemType && ItemType.CARD !== undefined && it.type === ItemType.CARD) ||
			/card$/i.test(getEntityName(entity));
		if (!isCard) {
			return false;
		}
	} else if (mode === 1) {
		const wl = parseFilterList(prof.lootWhitelist);
		if (wl.length > 0) {
			const nameLower = getEntityName(entity).toLowerCase();
			if (!nameLower || !wl.some(f => nameLower.includes(f))) {
				return false;
			}
		}
	}

	return true;
}

function findBestLoot(now) {
	const prof = getProfile();
	if (Number(prof.pickupMode) === 2) {
		return null;
	}
	if (_itemPickGid) {
		const cur = EntityManager.get(_itemPickGid);
		if (cur && isValidLoot(cur, now)) {
			return cur;
		}
		_itemPickGid = 0;
		if (prof.lootPriority === 1) {
			_pickupLockUntil = now + 350;
		}
	}

	const player = Session.Entity;
	const candidates = [];
	EntityManager.forEach(entity => {
		if (!isValidLoot(entity, now)) {
			return;
		}
		candidates.push({ entity, dist: distCells(player, entity) });
	});

	if (!candidates.length) {
		return null;
	}

	candidates.sort((a, b) => a.dist - b.dist);

	const limit = Math.min(candidates.length, MAX_REACH_CHECKS_PER_TICK);
	for (let i = 0; i < limit; i++) {
		if (isEntityReachable(candidates[i].entity, 2)) {
			_itemPickGid = candidates[i].entity.GID;
			_itemPickLockedAt = now;
			clearSearchPath();
			return candidates[i].entity;
		}
		_ignoredLoot.set(candidates[i].entity.GID, now + 4000);
	}

	return null;
}

function tryPickupStep(now) {
	const prof = getProfile();
	if (Number(prof.pickupMode) === 2 || !_hooks || typeof _hooks.pickUpItem !== 'function') {
		return false;
	}
	if (prof.lootPriority === 0 && now < _attackLockUntil) {
		return false;
	}

	if (prof.lootPriority === 1) {
		const loot = findBestLoot(now);
		if (!loot) {
			return false;
		}
		_targetGid = 0;
		return executePickup(loot, now);
	}

	if (_targetGid && EntityManager.get(_targetGid)) {
		_itemPickGid = 0;
		return false;
	}

	const loot = findBestLoot(now);
	if (!loot) {
		return false;
	}
	return executePickup(loot, now);
}

function executePickup(loot, now) {
	const attempt = _lootAttempts.get(loot.GID) || { count: 0, lastTs: 0 };
	if (now - attempt.lastTs < 650) {
		return true;
	}
	if (attempt.count >= 3) {
		_ignoredLoot.set(loot.GID, now + 8000);
		_lootAttempts.delete(loot.GID);
		_itemPickGid = 0;
		return false;
	}
	attempt.count += 1;
	attempt.lastTs = now;
	_lootAttempts.set(loot.GID, attempt);
	_lastPickAt = now;
	setStatus(`Loot: ${getEntityName(loot) || 'Item'}`);
	_hooks.pickUpItem(loot);
	return true;
}

function checkStuckReset(now) {
	const player = Session.Entity;
	const isWalking = !!(player && player.ACTION && player.action === player.ACTION.WALK);
	if (isWalking) {
		return false;
	}

	if (_targetGid && now - _lastAttackAt > 15000) {
		_ignoredMobs.set(_targetGid, now + 6000);
		_targetGid = 0;
		_lastAttackAt = now;
		tryMoveShort(now, true);
		return true;
	}
	if (_itemPickGid && now - _itemPickLockedAt > 5000) {
		_ignoredLoot.set(_itemPickGid, now + 8000);
		_itemPickGid = 0;
		_lastPickAt = now;
		tryMoveShort(now, true);
		return true;
	}
	return false;
}

let _lastCancelAutoAtkAt = 0;

function chebDistCells(a, b) {
	return Math.max(
		Math.abs(Math.round(a.position[0]) - Math.round(b.position[0])),
		Math.abs(Math.round(a.position[1]) - Math.round(b.position[1]))
	);
}

function getConfiguredSkillMaxRange(prof) {
	let maxRange = 0;
	if (!prof || !Array.isArray(prof.attackSkills)) {
		return 0;
	}
	for (let i = 0; i < prof.attackSkills.length; i++) {
		const sk = prof.attackSkills[i];
		if (!sk || !sk.skid) {
			continue;
		}
		const meta = getSkillRuntimeMeta(sk.skid);
		const lv = meta.level > 0 ? meta.level : Math.max(1, Number(sk.level) || 0);
		if (lv > 0) {
			const r = (meta.type & 4) !== 0 ? Math.max(2, Math.min(meta.range, 4)) : Math.max(2, meta.range);
			if (r > maxRange) {
				maxRange = r;
			}
		}
	}
	return maxRange;
}

function stopResidualAutoAttack(now) {
	Session.moveAction = null;
	const player = Session.Entity;
	if (!player || (player.cast && player.cast.display)) {
		return;
	}
	if (now - _lastCancelAutoAtkAt < 500) {
		return;
	}
	_lastCancelAutoAtkAt = now;
	sendMoveTo(Math.round(player.position[0]), Math.round(player.position[1]));
}

const _targetProgress = {
	gid: 0,
	hp: -1,
	lastProgressAt: 0,
	lastDamageAt: 0,
	lastPx: -1,
	lastPy: -1,
	lastMovedAt: 0,
	castsWithoutDmg: 0,
	attacksWithoutDmg: 0,
	losFailCount: 0
};

function isPlayerAttackingAnim(player) {
	if (!player || !player.ACTION) {
		return false;
	}
	const a = player.action;
	const A = player.ACTION;
	return (
		a === A.ATTACK ||
		a === A.ATTACK1 ||
		a === A.ATTACK2 ||
		a === A.ATTACK3 ||
		a === A.READYFIGHT
	);
}

function tryCombatStep(mob, now) {
	const player = Session.Entity;
	const prof = getProfile();
	if (!player || !mob) {
		return false;
	}

	if (prof.lootPriority === 1 && now < _pickupLockUntil) {
		return true;
	}

	const stopMelee = Number(prof.stopMelee) || 0; // 0 = Skills+Melee, 1 = Skills Only, 2 = Melee on Low SP
	const skillsOnly = stopMelee === 1;
	const meleeOnLowSp = stopMelee === 2;
	const px = player.position[0] | 0;
	const py = player.position[1] | 0;
	const mx = mob.position[0] | 0;
	const my = mob.position[1] | 0;
	const dist = distCells(player, mob);
	const cDist = chebDistCells(player, mob);
	const hasLos = isRangedLosClear(px, py, mx, my);
	const isCasting = !!(player.cast && player.cast.display);
	const playerAttacking = isPlayerAttackingAnim(player);

	const maxSkillRange = getConfiguredSkillMaxRange(prof);
	const weaponRange = Math.max(1, Number(player.attack_range) || 1);
	const effectiveMaxRange =
		skillsOnly
			? Math.max(2, maxSkillRange || weaponRange)
			: Math.max(weaponRange, maxSkillRange);
	const inCombatReach = cDist <= effectiveMaxRange + 1 && hasLos;

	// Watchdog: track real damage (HP drop / HURT) AND actual player tile movement
	const mobHp = mob.life && typeof mob.life.hp === 'number' && mob.life.hp > 0 ? mob.life.hp : -1;
	const mobHurt = !!(mob.ACTION && mob.action === mob.ACTION.HURT);

	if (_targetProgress.gid !== mob.GID) {
		_targetProgress.gid = mob.GID;
		_targetProgress.hp = mobHp;
		_targetProgress.lastProgressAt = now;
		_targetProgress.lastDamageAt = 0;
		_targetProgress.lastPx = px;
		_targetProgress.lastPy = py;
		_targetProgress.lastMovedAt = now;
		_targetProgress.castsWithoutDmg = 0;
		_targetProgress.attacksWithoutDmg = 0;
		_targetProgress.losFailCount = 0;
	} else {
		if (px !== _targetProgress.lastPx || py !== _targetProgress.lastPy) {
			_targetProgress.lastPx = px;
			_targetProgress.lastPy = py;
			_targetProgress.lastMovedAt = now;
		}

		if (mobHurt || (mobHp > 0 && (_targetProgress.hp <= 0 || mobHp < _targetProgress.hp))) {
			if (mobHp > 0) {
				_targetProgress.hp = mobHp;
			}
			_targetProgress.lastProgressAt = now;
			_targetProgress.lastDamageAt = now;
			_targetProgress.castsWithoutDmg = 0;
			_targetProgress.attacksWithoutDmg = 0;
			_targetProgress.losFailCount = 0;
		} else if (!isCasting) {
			// Stuck against a wall without changing tiles for 3.5s while approaching
			const stalledApproaching = !inCombatReach && now - _targetProgress.lastMovedAt > 3500;
			// Spent 8.5s approaching without ever landing damage (breaks corner oscillation)
			const approachTimedOut = !inCombatReach && now - _targetProgress.lastProgressAt > 8500;
			// In range but target takes zero damage (generous thresholds so high-HP / miss swings never stutter)
			const stuckWithKnownHp =
				mobHp > 0 &&
				inCombatReach &&
				(_targetProgress.castsWithoutDmg >= 6 ||
					(_targetProgress.attacksWithoutDmg >= 6 && now - _targetProgress.lastProgressAt > 14000) ||
					now - _targetProgress.lastProgressAt > 16000);
			const stuckWithUnknownHp =
				mobHp <= 0 &&
				inCombatReach &&
				((_targetProgress.castsWithoutDmg >= 8 && now - _targetProgress.lastProgressAt > 18000) ||
					(!playerAttacking && _targetProgress.attacksWithoutDmg >= 6 && now - _targetProgress.lastProgressAt > 18000) ||
					now - _targetProgress.lastProgressAt > 28000);

			if (stalledApproaching || approachTimedOut || stuckWithKnownHp || stuckWithUnknownHp) {
				_ignoredMobs.set(mob.GID, now + 10000);
				_targetGid = 0;
				_targetProgress.gid = 0;
				_lastAttackTargetGid = 0;
				Session.moveAction = null;
				clearSearchPath();
				return false;
			}
		}
	}

	if (player.ACTION && player.action === player.ACTION.SIT) {
		if (now - _lastSitToggleAt >= 900) {
			_lastSitToggleAt = now;
			const standPkt =
				PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_ACT2
					? new PACKET.CZ.REQUEST_ACT2()
					: new PACKET.CZ.REQUEST_ACT();
			standPkt.targetGID = 0;
			standPkt.action = 3;
			Network.sendPacket(standPkt);
		}
		return true;
	}

	// Only count out-of-range / no-LOS time toward the approach timeout (never time spent actively fighting)
	if (mob.GID === _targetGid) {
		if (inCombatReach || dist < _targetLockedDist - 1) {
			_targetLockedDist = dist;
			_targetLockedAt = now;
			_targetProgress.losFailCount = 0;
		} else if (!isCasting && now - _targetLockedAt > 6500) {
			_ignoredMobs.set(mob.GID, now + 10000);
			_targetGid = 0;
			_targetProgress.gid = 0;
			Session.moveAction = null;
			clearSearchPath();
			return false;
		}
	}

	focusMob(mob);
	if (tryAutoAmmoSwap(mob, now)) {
		return true;
	}

	const { sp: currentSp, spMax, spPct } = getPlayerVitals();
	let hasAnySkillWithSp = false;
	let hasRecoveredSkillSp = false;
	let desiredApproachRange = 0;

	if (prof.attackSkills.length > 0) {
		const comboActive = hasStatusSafe(SC_IDS.COMBO, 50);
		const furyActive = hasStatusSafe(SC_IDS.EXPLOSIONSPIRITS, 100);
		const comboList = [];
		const normalList = [];

		for (let i = 0; i < prof.attackSkills.length; i++) {
			const sk = prof.attackSkills[i];
			if (!sk || !sk.skid) {
				continue;
			}
			if (COMBO_SKILL_IDS.has(sk.skid)) {
				if (sk.skid === 2328) {
					if (furyActive) comboList.push(sk);
				} else if (sk.skid === 2326) {
					if (!comboActive) comboList.push(sk);
				} else if (comboActive) {
					comboList.push(sk);
				}
			} else {
				normalList.push(sk);
			}
		}

		for (let i = normalList.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[normalList[i], normalList[j]] = [normalList[j], normalList[i]];
		}

		const ordered = comboList.concat(normalList);
		const canCastNow = now >= _globalSkillCdUntil && !isSkillCastBlocked();
		let readyApproachRange = 0;

		// Pass 1: check SP eligibility and cast any ready skill that is already in range with clear LOS
		for (let i = 0; i < ordered.length; i++) {
			const entry = ordered[i];
			const { level: learnedLv, type, range, spCost } = getSkillRuntimeMeta(entry.skid);
			const effectiveLv = learnedLv > 0 ? learnedLv : Math.max(1, Number(entry.level) || 0);
			if (effectiveLv <= 0) {
				continue;
			}

			const minSpPct = Number(entry.minSpPct) || 0;
			const minSpRequired = spCost > 0 ? spCost : 1;
			const meetsSpPct = spMax <= 0 || spPct >= minSpPct;
			const meetsSpCost = currentSp < 0 || currentSp >= minSpRequired;
			if (!meetsSpPct || !meetsSpCost) {
				continue;
			}

			hasAnySkillWithSp = true;
			// Hysteresis: in Melee on Low SP, require +5% SP buffer above minSpPct before leaving melee mode
			if (spMax <= 0 || spPct >= Math.min(95, minSpPct + 5)) {
				hasRecoveredSkillSp = true;
			}

			const isSelfAoe = (type & 4) !== 0;
			const castRange = isSelfAoe ? Math.max(2, Math.min(range, 4)) : Math.max(2, range);
			if (castRange > desiredApproachRange) {
				desiredApproachRange = castRange;
			}

			if (!canCastNow) {
				continue;
			}
			if (meleeOnLowSp && _lowSpMeleeMode && !hasRecoveredSkillSp) {
				continue;
			}

			const cd = Math.max(250, Number(entry.cooldownMs) || 1100);
			const lastCast = _skillCooldowns.get(`atk:${entry.skid}`) || 0;
			if (now - lastCast < cd) {
				continue;
			}

			if (cDist <= castRange && hasLos) {
				if (entry.skid === SKID_NC_ARMSCANNON || entry.skid === SKID_GN_CARTCANNON) {
					if (tryAutoAmmoSwap(mob, now, 'cannonball', 1)) {
						return true;
					}
				} else if (entry.skid === SKID_NJ_KUNAI) {
					if (tryAutoAmmoSwap(mob, now, 'kunai', 1)) {
						return true;
					}
				} else if (entry.skid === SKID_KO_HAPPOKUNAI) {
					if (tryAutoAmmoSwap(mob, now, 'kunai', 8)) {
						return true;
					}
				}
				const castLv = Math.min(effectiveLv, Math.max(1, Number(entry.level) || effectiveLv));
				Session.moveAction = null;
				if (castSkillPacket(entry.skid, castLv, mob, isSelfAoe)) {
					_lowSpMeleeMode = false;
					_lastAttackTargetGid = 0;
					_skillCooldowns.set(`atk:${entry.skid}`, now);
					_globalSkillCdUntil = now + (COMBO_SKILL_IDS.has(entry.skid) ? 260 : 480);
					_lastAttackAt = now;
					_targetLockedAt = now;
					_targetProgress.castsWithoutDmg += 1;
					_targetProgress.losFailCount = 0;
					setStatus(`Skill: ${entry.name || 'Attack'}`);
					return true;
				}
			} else if (castRange > readyApproachRange) {
				readyApproachRange = castRange;
			}
		}

		// Pass 2: only approach for skill if no ready skill could be cast in range
		if (canCastNow && readyApproachRange > 0 && now - _lastMoveAt >= 600) {
			const step = findApproachStep(px, py, mx, my, readyApproachRange, hasLos);
			if (step) {
				Session.moveAction = null;
				_lastAttackTargetGid = 0;
				sendMoveTo(step.x, step.y);
				_targetProgress.losFailCount = 0;
				setStatus(`${hasLos ? 'Approach' : 'Move LOS'}: ${getEntityName(mob) || 'Mob'}`);
				return true;
			}
			if (!hasLos) {
				_targetProgress.losFailCount += 1;
				if (_targetProgress.losFailCount >= 4) {
					_ignoredMobs.set(mob.GID, now + 10000);
					_targetGid = 0;
					_targetProgress.gid = 0;
					_lastAttackTargetGid = 0;
					Session.moveAction = null;
					clearSearchPath();
					return false;
				}
			}
		}
	}

	// Update hysteresis state for Melee on Low SP
	if (meleeOnLowSp) {
		if (!hasAnySkillWithSp) {
			_lowSpMeleeMode = true;
		} else if (_lowSpMeleeMode && hasRecoveredSkillSp) {
			_lowSpMeleeMode = false;
		}
	} else {
		_lowSpMeleeMode = false;
	}

	const blockMelee = skillsOnly || (meleeOnLowSp && hasAnySkillWithSp && !_lowSpMeleeMode);

	if (blockMelee) {
		Session.moveAction = null;
		_lastAttackTargetGid = 0;
		// Only cancel residual melee in strict Skills-Only mode (never twitch-stop during Melee on Low SP)
		if (skillsOnly && playerAttacking && !isCasting) {
			stopResidualAutoAttack(now);
		}
		if (prof.attackSkills.length === 0) {
			setStatus('No Attack Skills Set');
			return true;
		}
		if (desiredApproachRange > 0 && (cDist > desiredApproachRange || !hasLos) && now - _lastMoveAt >= 600) {
			const step = findApproachStep(px, py, mx, my, desiredApproachRange, hasLos);
			if (step) {
				sendMoveTo(step.x, step.y);
				_targetProgress.losFailCount = 0;
				setStatus(`${hasLos ? 'Approach' : 'Move LOS'}: ${getEntityName(mob) || 'Mob'}`);
				return true;
			}
			if (!hasLos) {
				_targetProgress.losFailCount += 1;
				if (_targetProgress.losFailCount >= 4) {
					_ignoredMobs.set(mob.GID, now + 10000);
					_targetGid = 0;
					_targetProgress.gid = 0;
					clearSearchPath();
					return false;
				}
			}
		}
		setStatus(
			hasAnySkillWithSp
				? `Waiting CD: ${getEntityName(mob) || 'Mob'}`
				: `Low SP: ${getEntityName(mob) || 'Mob'}`
		);
		return true;
	}

	// Normal continuous attack (Skills + Melee, or Melee on Low SP when out of SP)
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);
	const inWeaponRange = cDist <= weaponRange && hasLos;
	const alreadyApproachingMob =
		isWalking && Session.moveAction && Session.moveAction.targetGID === mob.GID && now - _lastAttackAt < 1800;
	const alreadyContinuousAttacking =
		inWeaponRange &&
		_lastAttackTargetGid === mob.GID &&
		(playerAttacking || now - _lastAttackAt < 2200);
	const retryInterval = hasLos ? 900 : 600;

	if (!alreadyApproachingMob && !alreadyContinuousAttacking && now - _lastAttackAt >= retryInterval) {
		if (!sendAttackTo(mob, null, true)) {
			_targetProgress.losFailCount += 1;
			if (_targetProgress.losFailCount >= 4) {
				_ignoredMobs.set(mob.GID, now + 10000);
				_targetGid = 0;
				_targetProgress.gid = 0;
				_lastAttackTargetGid = 0;
				Session.moveAction = null;
				clearSearchPath();
				return false;
			}
		} else {
			_targetProgress.losFailCount = 0;
			if (inWeaponRange) {
				_targetProgress.attacksWithoutDmg += 1;
			}
		}
	}
	setStatus(
		meleeOnLowSp ? `Low SP Melee: ${getEntityName(mob) || 'Mob'}` : `Hunting: ${getEntityName(mob) || 'Mob'}`
	);
	return true;
}

/* =========================================================================
 * Map Searching (Camp Radius Tether + Full-Map A* + Short Roam)
 * ========================================================================= */

function pickSearchDestination(px, py, xs, ys) {
	const campRadius = Number(getProfile().campRadius) || 0;
	const edge = Math.min(8, Math.floor(Math.min(xs, ys) / 6));

	if (campRadius > 0 && _anchorPos) {
		for (let tries = 0; tries < 20; tries++) {
			const angle = Math.random() * Math.PI * 2;
			const r = Math.max(4, Math.random() * Math.max(5, campRadius - 2));
			const tx = Math.round(_anchorPos.x + Math.cos(angle) * r);
			const ty = Math.round(_anchorPos.y + Math.sin(angle) * r);
			if (Math.abs(tx - px) + Math.abs(ty - py) < 5) {
				continue;
			}
			if (isCellPassableFast(tx, ty, xs, ys) && !isNearWarpPortal(tx, ty, 3)) {
				return { x: tx, y: ty };
			}
		}
		return null;
	}

	const minX = edge;
	const maxX = Math.max(minX + 1, xs - edge - 1);
	const minY = edge;
	const maxY = Math.max(minY + 1, ys - edge - 1);

	let best = null;
	let bestScore = Infinity;

	for (let tries = 0; tries < 28; tries++) {
		const tx = minX + Math.floor(Math.random() * (maxX - minX + 1));
		const ty = minY + Math.floor(Math.random() * (maxY - minY + 1));
		const manhattan = Math.abs(tx - px) + Math.abs(ty - py);

		if (manhattan < 22 || manhattan > 160) {
			continue;
		}
		if (!isCellPassableFast(tx, ty, xs, ys) || isNearWarpPortal(tx, ty, 4)) {
			continue;
		}

		const sx = Math.floor(tx / SEARCH_SECTOR_SIZE);
		const sy = Math.floor(ty / SEARCH_SECTOR_SIZE);
		const lastVisited = _visitedSectors.get(`${sx},${sy}`) || 0;
		const score = lastVisited + Math.abs(manhattan - 70) * 10;

		if (score < bestScore) {
			bestScore = score;
			best = { x: tx, y: ty };
		}
	}

	return best;
}

function tryMoveShort(now, force = false) {
	const player = Session.Entity;
	if (!player) {
		return false;
	}

	const px = Math.round(player.position[0]);
	const py = Math.round(player.position[1]);
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);
	const distToShortDest = _shortRoamDest ? Math.hypot(_shortRoamDest.x - px, _shortRoamDest.y - py) : 0;
	const nearShortDest = !_shortRoamDest || distToShortDest <= 3.5;

	// Chain the next roam move before stopping instead of waiting for !isWalking + 1400ms
	if (!force && ((isWalking && !nearShortDest) || now - _lastRoamAt < 450)) {
		setStatus('Searching...');
		return false;
	}

	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;

	if (_shortRoamDx !== 0 || _shortRoamDy !== 0) {
		const tx = px + _shortRoamDx;
		const ty = py + _shortRoamDy;
		if (
			(!xs || isCellPassableFast(tx, ty, xs, ys)) &&
			isWithinCampRadius(tx, ty, 0) &&
			!isNearWarpPortal(tx, ty, 3) &&
			(Altitude.getCellType(tx, ty) & Altitude.TYPE.WALKABLE)
		) {
			const out = [];
			if (PathFinding.search(px, py, tx, ty, 1, out) >= 2) {
				_lastRoamAt = now;
				_shortRoamDest = { x: tx, y: ty };
				sendMoveTo(tx, ty);
				setStatus('Searching...');
				return true;
			}
		}
	}

	for (let tries = 0; tries < 14; tries++) {
		const angle = Math.random() * Math.PI * 2;
		const dist = 8 + Math.floor(Math.random() * 6);
		const dx = Math.round(Math.cos(angle) * dist);
		const dy = Math.round(Math.sin(angle) * dist);
		const tx = px + dx;
		const ty = py + dy;

		if (
			!(Altitude.getCellType(tx, ty) & Altitude.TYPE.WALKABLE) ||
			!isWithinCampRadius(tx, ty, 0) ||
			isNearWarpPortal(tx, ty, 3)
		) {
			continue;
		}
		const out = [];
		if (PathFinding.search(px, py, tx, ty, 1, out) >= 2) {
			_shortRoamDx = dx;
			_shortRoamDy = dy;
			_lastRoamAt = now;
			_shortRoamDest = { x: tx, y: ty };
			sendMoveTo(tx, ty);
			setStatus('Searching...');
			return true;
		}
	}

	_shortRoamDx = 0;
	_shortRoamDy = 0;
	_shortRoamDest = null;
	setStatus('Searching...');
	return false;
}

function sendNextSearchSegment(xs, ys, now) {
	let step = Math.min(AA_WALK_CELL, _searchPath.length - 1 - _searchPathIdx);
	while (step >= 1) {
		const candidate = _searchPath[_searchPathIdx + step];
		if (isCellPassableFast(candidate.x, candidate.y, xs, ys) && !isNearWarpPortal(candidate.x, candidate.y, 2)) {
			sendMoveTo(candidate.x, candidate.y);
			_searchSentDest = { x: candidate.x, y: candidate.y };
			_searchLastStepSentAt = now;
			return true;
		}
		step--;
	}
	return false;
}

function tryMovePath(now) {
	const player = Session.Entity;
	if (!player) {
		return false;
	}

	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) {
		return tryMoveShort(now, false);
	}

	const px = Math.round(player.position[0]);
	const py = Math.round(player.position[1]);
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);

	const campRadius = Number(getProfile().campRadius) || 0;
	if (campRadius > 0 && _anchorPos && Math.hypot(px - _anchorPos.x, py - _anchorPos.y) > campRadius + 3) {
		if (
			!_searchPath.length ||
			Math.hypot(_searchPath[_searchPath.length - 1].x - _anchorPos.x, _searchPath[_searchPath.length - 1].y - _anchorPos.y) > 4
		) {
			const backPath = computeFullMapPath(px, py, _anchorPos.x, _anchorPos.y);
			if (backPath && backPath.length >= 2) {
				_searchPath = backPath;
				_searchPathIdx = 0;
				_searchSentDest = null;
				_searchLastCell = { x: px, y: py, ts: now };
			}
		}
	}

	if (!_searchLastCell || _searchLastCell.x !== px || _searchLastCell.y !== py) {
		_searchLastCell = { x: px, y: py, ts: now };
	} else if (_searchPath.length > 0 && now - _searchLastCell.ts > 1500) {
		clearSearchPath();
	}

	if (_searchPath.length > 0) {
		// Track the player's actual progress along the path (without overwriting it on send)
		const jmin = Math.max(0, _searchPathIdx - 3);
		const jmax = Math.min(_searchPath.length - 1, _searchPathIdx + AA_WALK_CELL + 4);
		let bestIdx = _searchPathIdx;
		let bestD2 = Infinity;

		for (let j = jmin; j <= jmax; j++) {
			const pt = _searchPath[j];
			const dx = px - pt.x;
			const dy = py - pt.y;
			const d2 = dx * dx + dy * dy;
			if (d2 < bestD2 || (d2 === bestD2 && j > bestIdx)) {
				bestD2 = d2;
				bestIdx = j;
			}
		}

		if (bestD2 <= 16) {
			_searchPathIdx = bestIdx;
		} else if (!isWalking) {
			clearSearchPath();
		}

		// Pre-chain the next full-map path 4 cells before the current path ends so walking never stalls
		if (_searchPath.length > 0 && _searchPath.length - 1 - _searchPathIdx <= 4) {
			clearSearchPath();
		} else if (_searchPath.length > 0) {
			if (_searchPathIdx + 1 < _searchPath.length) {
				const nxt = _searchPath[_searchPathIdx + 1];
				if (!isCellPassableFast(nxt.x, nxt.y, xs, ys)) {
					const furthest = Math.min(_searchPath.length - 1, _searchPathIdx + 3);
					for (let j = furthest; j >= _searchPathIdx + 2; j--) {
						if (isLosClear(px, py, _searchPath[j].x, _searchPath[j].y, xs, ys)) {
							_searchPathIdx = j - 1;
							break;
						}
					}
				}
			}

			const distToSent = _searchSentDest
				? Math.hypot(_searchSentDest.x - px, _searchSentDest.y - py)
				: 0;
			const needNextStep =
				!isWalking ||
				!_searchSentDest ||
				(distToSent <= 4 && now - _searchLastStepSentAt >= 300);

			if (needNextStep) {
				if (!sendNextSearchSegment(xs, ys, now)) {
					clearSearchPath();
				} else {
					const endPt = _searchPath[_searchPath.length - 1];
					setStatus(`Searching (${endPt.x},${endPt.y})`);
					return true;
				}
			} else {
				const endPt = _searchPath[_searchPath.length - 1];
				setStatus(`Searching (${endPt.x},${endPt.y})`);
				return true;
			}
		}
	}

	// Pick and immediately start the next search path in the same tick
	for (let attempt = 0; attempt < 4; attempt++) {
		const dest = pickSearchDestination(px, py, xs, ys);
		if (!dest) {
			break;
		}
		const path = computeFullMapPath(px, py, dest.x, dest.y);
		if (path && path.length >= 2) {
			_searchPath = path;
			_searchPathIdx = 0;
			_searchSentDest = null;
			_searchLastCell = { x: px, y: py, ts: now };

			if (sendNextSearchSegment(xs, ys, now)) {
				setStatus(`Searching (${dest.x},${dest.y})`);
				return true;
			}
			clearSearchPath();
		}
	}

	return tryMoveShort(now, false);
}

function trySearchStep(now) {
	const mode = Number(getProfile().searchMode);
	if (mode === 0) {
		setStatus('Waiting for mobs');
		return false;
	}
	if (mode === 1) {
		return tryMoveShort(now, false);
	}
	return tryMovePath(now);
}

/* =========================================================================
 * Main Loop
 * ========================================================================= */

function pruneRuntimeMaps(now) {
	if (now - _lastPruneAt < 30000) {
		return;
	}
	_lastPruneAt = now;

	if (_ignoredMobs.size > 100) {
		_ignoredMobs.forEach((until, gid) => {
			if (now >= until) {
				_ignoredMobs.delete(gid);
			}
		});
	}
	if (_ignoredLoot.size > 100) {
		_ignoredLoot.forEach((until, gid) => {
			if (now >= until) {
				_ignoredLoot.delete(gid);
			}
		});
	}
	if (_lootAttempts.size > 100) {
		_lootAttempts.forEach((entry, gid) => {
			if (!entry || now - entry.lastTs > 30000) {
				_lootAttempts.delete(gid);
			}
		});
	}
	if (_visitedSectors.size > 200) {
		const entries = Array.from(_visitedSectors.entries()).sort((a, b) => a[1] - b[1]);
		const removeCount = entries.length - 150;
		for (let i = 0; i < removeCount; i++) {
			_visitedSectors.delete(entries[i][0]);
		}
	}
}

function tick() {
	if (!_running) {
		return;
	}

	const now = Date.now();
	pruneRuntimeMaps(now);

	if (!Session.Playing || !Session.Entity) {
		if (now < _tpGraceUntil) {
			setStatus('Teleporting...');
			return;
		}
		AutoHunt.stop();
		return;
	}

	const player = Session.Entity;
	const prof = getProfile();

	// Auto-stop if player entered a Town, GvG, or PvP map
	const blockReason = getAutoHuntBlockReason();
	if (blockReason) {
		AutoHunt.stop();
		notifyAutoHuntBlocked(blockReason, true);
		return;
	}

	// Detect landing jump from Teleport / Fly Wing and refresh camp anchor + timers
	const curPx = Math.round(player.position[0]);
	const curPy = Math.round(player.position[1]);
	if (_lastTickPos && Math.hypot(curPx - _lastTickPos.x, curPy - _lastTickPos.y) > 12) {
		_anchorPos = { x: curPx, y: curPy };
		_targetGid = 0;
		_itemPickGid = 0;
		_lastAttackAt = now;
		_lastMoveAt = now;
		_tpLandedWaitUntil = Math.max(_tpLandedWaitUntil, now + 550);
		clearSearchPath();
		closeTeleportWarpPopups();
	}
	_lastTickPos = { x: curPx, y: curPy };

	if (_pendingTeleportResume && now > _lastTeleportAt + 1200 && Session.Playing) {
		_pendingTeleportResume = null;
	}

	recordVisitedSector(player.position[0], player.position[1], now);
	updateFarmExpTracker();

	const { hp: curHp } = getPlayerVitals();
	if (curHp >= 0) {
		if (_lastHpObserved > 0 && curHp < _lastHpObserved) {
			const hasDotDebuff =
				hasStatusSafe(SC_IDS.POISON, 100) ||
				hasHealthState(player, OPT2.POISON | OPT2.DPOISON | OPT2.BLEEDING);
			const isPlayerHurtAnim = !!(player.ACTION && player.action === player.ACTION.HURT);
			let hasNearbyMob = false;
			if (hasDotDebuff && !isPlayerHurtAnim) {
				EntityManager.forEach(entity => {
					if (
						entity &&
						entity !== player &&
						entity.objecttype === player.constructor.TYPE_MOB &&
						entity.action !== entity.ACTION.DIE &&
						distCells(player, entity) <= 12
					) {
						hasNearbyMob = true;
						return false;
					}
				});
			}
			if (!hasDotDebuff || isPlayerHurtAnim || hasNearbyMob) {
				_lastHitAt = now;
				tryRetaliationSwitch(now);
			}
		}
		_lastHpObserved = curHp;
	}

	if (player.ACTION && player.action === player.ACTION.DIE) {
		handleDeathSafety();
		return;
	}

	const curMap = getCurrentMapName();
	if (prof.stopOnMapChange && _startMap && curMap && curMap !== _startMap) {
		AutoHunt.stop();
		setStatus('Stopped (Map Changed)');
		return;
	}

	if (isOverweight(90)) {
		handleEndSafety('Overweight');
		return;
	}

	// Brief settle pause after teleporting so nearby mobs finish spawning
	if (now < _tpLandedWaitUntil) {
		tryPotions(now);
		return;
	}

	if (now < _manualYieldUntil) {
		tryPotions(now);
		setStatus('Manual Move');
		return;
	}

	if (isBlockingUiOpen()) {
		setStatus('Paused (UI Open)');
		return;
	}

	if (checkDangerTeleports(now)) {
		return;
	}

	if (tryCureDebuffs(now)) {
		return;
	}

	if (trySitRegen(now)) {
		return;
	}

	tryBuffItems(now);
	if (tryPotions(now)) {
		if (!_running) return;
	}

	if (tryHealSkills(now)) {
		return;
	}

	if (tryBuffSkills(now)) {
		return;
	}

	checkStuckReset(now);

	if (now < _mobDeadDelayUntil) {
		_lastAttackAt = now;
		return;
	}

	if (prof.lootPriority === 1 && tryPickupStep(now)) {
		return;
	}

	const mob = validateOrFindTarget(now);

	if (prof.lootPriority === 0 && !mob && tryPickupStep(now)) {
		return;
	}

	const noMobDelaySec = Number(prof.tpDelayNoMobSec) || 0;
	if (
		noMobDelaySec > 0 &&
		!mob &&
		!_itemPickGid &&
		now - _lastPickAt >= 2000 &&
		now - _lastAttackAt >= noMobDelaySec * 1000
	) {
		if (tryTeleport('No Mobs', now)) {
			return;
		}
	}

	if (mob) {
		tryCombatStep(mob, now);
		return;
	}

	trySearchStep(now);
}

/* =========================================================================
 * UI Rendering & Modal Wiring
 * ========================================================================= */

const LOOT_PRESET_CHIPS = [
	'Card',
	'Elunium',
	'Oridecon',
	'Rough Elunium',
	'Rough Oridecon',
	'Yggdrasil',
	'Box'
];

const TP_HP_PRESETS = [0, 20, 30, 40, 50, 60];
const TP_IDLE_PRESETS = [0, 5, 10, 15, 20, 30];
const TP_SURROUND_PRESETS = [0, 2, 3, 4, 5, 6];

const UX_STYLES = `
.ahSectionCard {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 8px 9px;
	border-radius: 10px;
	background: rgba(240, 249, 255, 0.95);
	border: 1px solid rgba(14, 165, 233, 0.28);
}
.ahSectionHead {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 6px;
	flex-wrap: wrap;
}
.ahSectionTitle {
	font-size: 11.5px;
	font-weight: 700;
	color: #082f49;
	display: inline-flex;
	align-items: center;
	gap: 5px;
}
.ahSubNote {
	font-size: 10px;
	font-weight: 600;
	color: #3b6380;
}
.ahHeadBtns {
	display: flex;
	align-items: center;
	gap: 4px;
}
.ahPillRow,
.ahChipRow {
	display: flex;
	flex-wrap: wrap;
	gap: 5px;
	align-items: center;
}
.ahPill {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 3px 8px;
	border-radius: 999px;
	font-size: 11px;
	font-weight: 700;
	background: rgba(14, 165, 233, 0.18);
	border: 1px solid rgba(14, 165, 233, 0.70);
	color: #0369a1;
	cursor: pointer;
	touch-action: manipulation;
}
.ahPill.is-danger {
	background: rgba(239, 68, 68, 0.18);
	border-color: rgba(248, 113, 113, 0.55);
	color: #dc2626;
}
.ahPillX {
	font-size: 12px;
	line-height: 1;
	opacity: 0.85;
}
.ahChip {
	appearance: none;
	-webkit-appearance: none;
	height: 26px;
	padding: 0 9px;
	border-radius: 7px;
	border: 1px solid rgba(14, 165, 233, 0.40);
	background: rgba(224, 242, 254, 0.92);
	color: #0c4a6e;
	font-family: inherit;
	font-size: 11px;
	font-weight: 600;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	cursor: pointer;
	touch-action: manipulation;
	transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease, transform 0.08s ease;
}
.ahChip:active {
	transform: scale(0.95);
}
.ahChip.is-on {
	background: rgba(14, 165, 233, 0.24);
	border-color: rgba(14, 165, 233, 0.88);
	color: #0369a1;
}
.ahChip.is-danger.is-on {
	background: rgba(239, 68, 68, 0.18);
	border-color: rgba(248, 113, 113, 0.75);
	color: #dc2626;
}
.ahChip.is-accent {
	background: rgba(56, 189, 248, 0.14);
	border-color: rgba(56, 189, 248, 0.42);
	color: #0369a1;
}
.ahChipGrid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(46px, 1fr));
	gap: 5px;
	width: 100%;
}
.ahCustomRow {
	display: flex;
	align-items: center;
	gap: 5px;
	margin-top: 2px;
}
.ahCustomRow .ahInput {
	flex: 1;
	min-width: 0;
	height: 28px;
	font-size: 11.5px;
}
.ahStepper {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 2px 3px;
	border-radius: 8px;
	background: rgba(240, 249, 255, 0.95);
	border: 1px solid rgba(14, 165, 233, 0.38);
}
.ahStepperBtn {
	appearance: none;
	-webkit-appearance: none;
	width: 24px;
	height: 24px;
	padding: 0;
	border-radius: 6px;
	border: 1px solid rgba(14, 165, 233, 0.38);
	background: rgba(224, 242, 254, 0.98);
	color: #082f49;
	font-family: inherit;
	font-size: 14px;
	font-weight: 800;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	touch-action: manipulation;
}
.ahStepperBtn:active {
	background: #0284c7;
	color: #ffffff;
	border-color: #0ea5e9;
}
.ahStepperVal {
	min-width: 36px;
	text-align: center;
	font-size: 11.5px;
	font-weight: 800;
	color: #0284c7;
	font-variant-numeric: tabular-nums;
}
.ahStepperGroup {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	font-size: 11px;
	font-weight: 600;
	color: #0c4a6e;
}
.ahSegGroup {
	display: inline-flex;
	padding: 2px;
	border-radius: 7px;
	background: rgba(252, 254, 255, 0.97);
	border: 1px solid rgba(14, 165, 233, 0.34);
	gap: 2px;
}
.ahSegBtn {
	appearance: none;
	-webkit-appearance: none;
	height: 21px;
	padding: 0 7px;
	border-radius: 5px;
	border: none;
	background: transparent;
	color: #3b6380;
	font-family: inherit;
	font-size: 10px;
	font-weight: 700;
	cursor: pointer;
	touch-action: manipulation;
}
.ahSegBtn.is-on {
	background: rgba(14, 165, 233, 0.26);
	color: #0369a1;
}
.ahStockBadge {
	font-size: 10px;
	font-weight: 800;
	padding: 1px 6px;
	border-radius: 999px;
	background: rgba(34, 197, 94, 0.18);
	border: 1px solid rgba(34, 197, 94, 0.42);
	color: #047857;
	font-variant-numeric: tabular-nums;
}
.ahStockBadge.is-empty {
	background: rgba(239, 68, 68, 0.18);
	border-color: rgba(248, 113, 113, 0.55);
	color: #dc2626;
}
.ahSitGrid {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 6px;
	margin-top: 6px;
}
.ahSitCell {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 4px;
	padding: 4px 6px;
	border-radius: 8px;
	background: rgba(240, 249, 255, 0.95);
	border: 1px solid rgba(14, 165, 233, 0.28);
	font-size: 10.5px;
	font-weight: 600;
	color: #0c4a6e;
}
.ahClearLink {
	appearance: none;
	background: transparent;
	border: none;
	color: #dc2626;
	font-family: inherit;
	font-size: 10.5px;
	font-weight: 700;
	padding: 2px 5px;
	cursor: pointer;
}


/* MobileRAGNAPH Light-Blue & White AutoHunt Polish */
.ahSectionTitle { font-size: 12.5px; color: #082f49; }
.ahSubNote { font-size: 11px; color: #3b6380; }
.ahChip { min-height: 30px; font-size: 12px; }
.ahChip.is-on, .ahSegBtn.is-on {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #0284c7;
	color: #ffffff;
}
.ahChip.is-danger.is-on {
	background: linear-gradient(180deg, #f87171 0%, #dc2626 100%);
	border-color: #dc2626;
	color: #ffffff;
}
.ahStepperBtn { width: 28px; height: 28px; font-size: 15px; }
.ahStepperVal { color: #0284c7; font-size: 12.5px; }
`;

let _customInputOpen = null; // 'mobWhitelist' | 'mobBlacklist' | 'lootWhitelist' | null
let _lastRenderedTab = 'combat';
let _wasSubPicker = false;

function injectUxStyles(root) {
	if (!root || root.querySelector('#ahMobileUxStyles')) {
		return;
	}
	const style = document.createElement('style');
	style.id = 'ahMobileUxStyles';
	style.textContent = UX_STYLES;
	root.appendChild(style);
}

function getFilterDisplayTokens(str) {
	const seen = new Set();
	const out = [];
	String(str || '')
		.split(',')
		.forEach(part => {
			const clean = part.trim();
			const key = clean.toLowerCase();
			if (clean && !seen.has(key)) {
				seen.add(key);
				out.push(clean);
			}
		});
	return out;
}

function hasFilterToken(str, name) {
	const key = String(name || '').trim().toLowerCase();
	if (!key) return false;
	return parseFilterList(str).includes(key);
}

function toggleFilterToken(str, name) {
	const clean = String(name || '').trim();
	if (!clean) return str;
	const key = clean.toLowerCase();
	const tokens = getFilterDisplayTokens(str);
	const idx = tokens.findIndex(t => t.toLowerCase() === key);
	if (idx >= 0) {
		tokens.splice(idx, 1);
	} else {
		tokens.push(clean);
	}
	return tokens.join(', ');
}

function removeFilterToken(str, name) {
	const key = String(name || '').trim().toLowerCase();
	if (!key) return str;
	return getFilterDisplayTokens(str)
		.filter(t => t.toLowerCase() !== key)
		.join(', ');
}

function addFilterTokens(str, names) {
	const tokens = getFilterDisplayTokens(str);
	const seen = new Set(tokens.map(t => t.toLowerCase()));
	names.forEach(n => {
		const clean = String(n || '').trim();
		const key = clean.toLowerCase();
		if (clean && !seen.has(key)) {
			seen.add(key);
			tokens.push(clean);
		}
	});
	return tokens.join(', ');
}

function getCurrentMapMonsterNames() {
	const seen = new Map();
	const addName = raw => {
		const clean = String(raw || '').trim();
		if (!clean) return;
		const key = clean.toLowerCase();
		if (!seen.has(key)) {
			seen.set(key, clean);
		}
	};

	const curMap = getCurrentMapName();
	if (curMap && DB && typeof DB.getNavigationMapMonsters === 'function') {
		try {
			const dbMobs = DB.getNavigationMapMonsters(curMap);
			if (Array.isArray(dbMobs)) {
				for (let i = 0; i < dbMobs.length; i++) {
					const m = dbMobs[i];
					if (!m) continue;
					const directName = m.name || m.mobName || m.displayName || m.iName || m.kName;
					if (directName) {
						addName(directName);
					} else if ((m.id || m.mobId) && _hooks && typeof _hooks.getMobInfo === 'function') {
						const info = _hooks.getMobInfo(m.id || m.mobId);
						if (info && info.name) addName(info.name);
					}
				}
			}
		} catch (_e) {}
	}

	const player = Session.Entity;
	if (player && player.constructor) {
		EntityManager.forEach(entity => {
			if (!entity || entity === player || entity.objecttype !== player.constructor.TYPE_MOB) {
				return;
			}
			addName(getEntityName(entity));
		});
	}

	return Array.from(seen.values())
		.sort((a, b) => a.localeCompare(b))
		.slice(0, 24);
}

function getNearbyGroundItemNames() {
	const player = Session.Entity;
	if (!player || !player.constructor) {
		return [];
	}
	const seen = new Map();
	EntityManager.forEach(entity => {
		if (!entity || entity.objecttype !== player.constructor.TYPE_ITEM) {
			return;
		}
		const clean = String(getEntityName(entity) || '').trim();
		if (clean && !seen.has(clean.toLowerCase())) {
			seen.set(clean.toLowerCase(), clean);
		}
	});
	return Array.from(seen.values()).slice(0, 12);
}

function getAllInventoryItemEntries() {
	const list = getInventoryList();
	const seen = new Map();
	for (let i = 0; i < list.length; i++) {
		const it = list[i];
		if (!it || !it.ITID) continue;
		const info = DB.getItemInfo(it.ITID);
		const isUnid = it.IsIdentified === 0;
		const name = String((info && (isUnid ? info.unidentifiedDisplayName : info.identifiedDisplayName)) || '').trim();
		const resName = String((info && (isUnid ? info.unidentifiedResourceName : info.identifiedResourceName)) || '').trim();
		if (!name) continue;
		const key = name.toLowerCase();
		if (seen.has(key)) {
			seen.get(key).count += Number(it.count) || 1;
		} else {
			seen.set(key, {
				ITID: Number(it.ITID),
				name,
				resName,
				count: Number(it.count) || 1
			});
		}
	}
	return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function renderStepperHtml(idPrefix, valText, attrStr = '') {
	return `
		<span class="ahStepper" ${attrStr}>
			<button class="ahStepperBtn ${idPrefix}-dec" type="button">−</button>
			<span class="ahStepperVal ${idPrefix}-val">${valText}</span>
			<button class="ahStepperBtn ${idPrefix}-inc" type="button">+</button>
		</span>
	`;
}

function syncToggleVisuals() {
	if (!_root) {
		return;
	}
	const btn = _root.querySelector('#autoHuntButton');
	const badge = _root.querySelector('#autoHuntBadge');
	const mobileRoot = _root.querySelector('#MobileUI');
	if (mobileRoot) {
		mobileRoot.classList.toggle('is-autohunting', _running);
	}
	const modalToggleBtn = _root.querySelector('#ahModalStartBtn');

	if (btn) {
		btn.classList.toggle('active', _running);
		btn.classList.toggle('is-hunting', _running);
	}
	if (badge) {
		badge.classList.toggle('disabled', !_running);
	}
	if (modalToggleBtn) {
		modalToggleBtn.textContent = _running ? 'Stop Auto-Hunt' : 'Start Auto-Hunt';
		modalToggleBtn.classList.toggle('is-running', _running);
	}
}

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function renderTabBody() {
	if (!_root) {
		return;
	}
	injectUxStyles(_root);

	const body = _root.querySelector('#ahBody');
	if (!body) {
		return;
	}

	const sameTab = _lastRenderedTab === _activeTab;
	const preserveScroll = sameTab && !_subPicker && !_wasSubPicker;
	const prevScrollTop = preserveScroll ? body.scrollTop : 0;

	if (!sameTab) {
		_lastRenderedTab = _activeTab;
		_customInputOpen = null;
	}
	_wasSubPicker = !!_subPicker;

	const prof = getProfile();
	const titleEl = _root.querySelector('#autoHuntOverlay .pickerTitle');
	if (titleEl) {
		const cKey = getCharacterKey();
		titleEl.textContent = cKey !== 'default' ? `Auto-Hunt · ${cKey}` : 'Auto-Hunt';
	}

	if (_subPicker) {
		renderSubPicker(body);
		body.scrollTop = 0;
		return;
	}

	renderTabBodyContent(body, prof);
	body.scrollTop = preserveScroll ? prevScrollTop : 0;
}

function renderTabBodyContent(body, prof) {

	if (_activeTab === 'combat') {
		const mapMobs = getCurrentMapMonsterNames();
		const wlTokens = getFilterDisplayTokens(prof.mobWhitelist);
		const blTokens = getFilterDisplayTokens(prof.mobBlacklist);
		const hasPlantPreset =
			hasFilterToken(prof.mobBlacklist, 'Plant') && hasFilterToken(prof.mobBlacklist, 'Mushroom');

		const wlPillsHtml = wlTokens.length
			? `<div class="ahPillRow">${wlTokens
					.map(
						t =>
							`<span class="ahPill ahMobWlPill" data-val="${escapeHtml(t)}">${escapeHtml(t)} <span class="ahPillX">×</span></span>`
					)
					.join('')}</div>`
			: '';

		const blPillsHtml = blTokens.length
			? `<div class="ahPillRow">${blTokens
					.map(
						t =>
							`<span class="ahPill is-danger ahMobBlPill" data-val="${escapeHtml(t)}">${escapeHtml(t)} <span class="ahPillX">×</span></span>`
					)
					.join('')}</div>`
			: '';

		const wlMobChipsHtml = mapMobs.length
			? `<div class="ahChipRow">${mapMobs
					.map(
						m =>
							`<button type="button" class="ahChip ahMobWlChip${hasFilterToken(prof.mobWhitelist, m) ? ' is-on' : ''}" data-val="${escapeHtml(m)}">${escapeHtml(m)}</button>`
					)
					.join('')}</div>`
			: '<div class="ahSubNote">No map mobs detected yet — tap + Type to add manually.</div>';

		const blMobChipsHtml = `<div class="ahChipRow">
			<button type="button" id="ahIgnorePlantsBtn" class="ahChip is-danger${hasPlantPreset ? ' is-on' : ''}">+ Plants / Mushrooms</button>
			${mapMobs
				.map(
					m =>
						`<button type="button" class="ahChip is-danger ahMobBlChip${hasFilterToken(prof.mobBlacklist, m) ? ' is-on' : ''}" data-val="${escapeHtml(m)}">${escapeHtml(m)}</button>`
				)
				.join('')}
		</div>`;

		const wlCustomHtml =
			_customInputOpen === 'mobWhitelist'
				? `<div class="ahCustomRow">
					<input id="ahMobWlCustomInput" class="ahInput" type="text" placeholder="Type mob name (comma separated)...">
					<button id="ahMobWlCustomAdd" class="ahMiniBtn" type="button">Add</button>
				</div>`
				: '';

		const blCustomHtml =
			_customInputOpen === 'mobBlacklist'
				? `<div class="ahCustomRow">
					<input id="ahMobBlCustomInput" class="ahInput" type="text" placeholder="Type mob name (comma separated)...">
					<button id="ahMobBlCustomAdd" class="ahMiniBtn" type="button">Add</button>
				</div>`
				: '';

		body.innerHTML = `
			<div class="ahRow">
				<span class="ahLabel">Melee Mode</span>
				<select id="ahStopMelee" class="ahSelect">
					<option value="0" ${prof.stopMelee == 0 ? 'selected' : ''}>Skills + Melee</option>
					<option value="1" ${prof.stopMelee == 1 ? 'selected' : ''}>Skills Only</option>
					<option value="2" ${prof.stopMelee == 2 ? 'selected' : ''}>Melee on Low SP</option>
				</select>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Search Mode</span>
				<select id="ahSearchMode" class="ahSelect">
					<option value="2" ${prof.searchMode == 2 ? 'selected' : ''}>Full-Map Search (A*)</option>
					<option value="1" ${prof.searchMode == 1 ? 'selected' : ''}>Short Roam</option>
					<option value="0" ${prof.searchMode == 0 ? 'selected' : ''}>Stay in Area</option>
				</select>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Hunt Range <b id="ahRangeVal">${prof.huntRange} cells</b></span>
				<input id="ahHuntRange" class="ahSlider" type="range" min="5" max="25" step="1" value="${prof.huntRange}">
			</div>
			<div class="ahRow">
				<span class="ahLabel">Camp Radius <b id="ahCampVal">${prof.campRadius > 0 ? `${prof.campRadius} cells` : 'OFF (Full Map)'}</b></span>
				<input id="ahCampRadius" class="ahSlider" type="range" min="0" max="35" step="5" value="${prof.campRadius}">
			</div>

			<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">Target Only <span class="ahSubNote">${wlTokens.length ? `(${wlTokens.length} selected)` : '(All Mobs)'}</span></span>
					<div class="ahHeadBtns">
						${wlTokens.length ? '<button id="ahMobWlClear" class="ahClearLink" type="button">Clear</button>' : ''}
						<button id="ahMobWlTypeBtn" class="ahMiniBtn" type="button">+ Type</button>
					</div>
				</div>
				${wlPillsHtml}
				${wlMobChipsHtml}
				${wlCustomHtml}
			</div>

			<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">Ignore Mobs <span class="ahSubNote">${blTokens.length ? `(${blTokens.length} ignored)` : '(None)'}</span></span>
					<div class="ahHeadBtns">
						${blTokens.length ? '<button id="ahMobBlClear" class="ahClearLink" type="button">Clear</button>' : ''}
						<button id="ahMobBlTypeBtn" class="ahMiniBtn" type="button">+ Type</button>
					</div>
				</div>
				${blPillsHtml}
				${blMobChipsHtml}
				${blCustomHtml}
			</div>

			<div class="ahRow">
				<span class="ahLabel">Retaliate First When Hit</span>
				<label class="ahSwitch"><input id="ahRetaliate" type="checkbox" ${prof.retaliateFirst ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Anti-KS (Skip Mobs Fighting Others)</span>
				<label class="ahSwitch"><input id="ahAntiKs" type="checkbox" ${prof.antiKs ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Auto Elemental Ammo Swap (Bow/Gun)</span>
				<label class="ahSwitch"><input id="ahAmmoSwap" type="checkbox" ${prof.autoAmmoSwap ? 'checked' : ''}><span></span></label>
			</div>
		`;

		body.querySelector('#ahStopMelee').addEventListener('change', e => {
			prof.stopMelee = parseInt(e.target.value, 10) || 0;
			saveProfile();
		});
		body.querySelector('#ahSearchMode').addEventListener('change', e => {
			prof.searchMode = parseInt(e.target.value, 10);
			if (isNaN(prof.searchMode)) prof.searchMode = 2;
			clearSearchPath();
			saveProfile();
		});
		body.querySelector('#ahHuntRange').addEventListener('input', e => {
			prof.huntRange = parseInt(e.target.value, 10) || 16;
			body.querySelector('#ahRangeVal').textContent = `${prof.huntRange} cells`;
			saveProfile();
		});
		body.querySelector('#ahCampRadius').addEventListener('input', e => {
			prof.campRadius = parseInt(e.target.value, 10) || 0;
			body.querySelector('#ahCampVal').textContent = prof.campRadius > 0 ? `${prof.campRadius} cells` : 'OFF (Full Map)';
			clearSearchPath();
			saveProfile();
		});

		body.querySelectorAll('.ahMobWlChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.mobWhitelist = toggleFilterToken(prof.mobWhitelist, btn.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelectorAll('.ahMobWlPill').forEach(pill => {
			pill.addEventListener('click', () => {
				prof.mobWhitelist = removeFilterToken(prof.mobWhitelist, pill.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelector('#ahMobWlClear')?.addEventListener('click', () => {
			prof.mobWhitelist = '';
			saveProfile();
			renderTabBody();
		});
		body.querySelector('#ahMobWlTypeBtn')?.addEventListener('click', () => {
			_customInputOpen = _customInputOpen === 'mobWhitelist' ? null : 'mobWhitelist';
			renderTabBody();
			body.querySelector('#ahMobWlCustomInput')?.focus();
		});
		const commitWlCustom = () => {
			const inp = body.querySelector('#ahMobWlCustomInput');
			if (!inp) return;
			const parts = getFilterDisplayTokens(inp.value);
			if (parts.length) {
				prof.mobWhitelist = addFilterTokens(prof.mobWhitelist, parts);
				saveProfile();
			}
			_customInputOpen = null;
			renderTabBody();
		};
		body.querySelector('#ahMobWlCustomAdd')?.addEventListener('click', commitWlCustom);
		body.querySelector('#ahMobWlCustomInput')?.addEventListener('keydown', e => {
			if (e.key === 'Enter') commitWlCustom();
		});

		body.querySelector('#ahIgnorePlantsBtn')?.addEventListener('click', () => {
			if (hasPlantPreset) {
				prof.mobBlacklist = removeFilterToken(removeFilterToken(prof.mobBlacklist, 'Plant'), 'Mushroom');
			} else {
				prof.mobBlacklist = addFilterTokens(prof.mobBlacklist, ['Plant', 'Mushroom']);
			}
			saveProfile();
			renderTabBody();
		});
		body.querySelectorAll('.ahMobBlChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.mobBlacklist = toggleFilterToken(prof.mobBlacklist, btn.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelectorAll('.ahMobBlPill').forEach(pill => {
			pill.addEventListener('click', () => {
				prof.mobBlacklist = removeFilterToken(prof.mobBlacklist, pill.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelector('#ahMobBlClear')?.addEventListener('click', () => {
			prof.mobBlacklist = '';
			saveProfile();
			renderTabBody();
		});
		body.querySelector('#ahMobBlTypeBtn')?.addEventListener('click', () => {
			_customInputOpen = _customInputOpen === 'mobBlacklist' ? null : 'mobBlacklist';
			renderTabBody();
			body.querySelector('#ahMobBlCustomInput')?.focus();
		});
		const commitBlCustom = () => {
			const inp = body.querySelector('#ahMobBlCustomInput');
			if (!inp) return;
			const parts = getFilterDisplayTokens(inp.value);
			if (parts.length) {
				prof.mobBlacklist = addFilterTokens(prof.mobBlacklist, parts);
				saveProfile();
			}
			_customInputOpen = null;
			renderTabBody();
		};
		body.querySelector('#ahMobBlCustomAdd')?.addEventListener('click', commitBlCustom);
		body.querySelector('#ahMobBlCustomInput')?.addEventListener('keydown', e => {
			if (e.key === 'Enter') commitBlCustom();
		});

		body.querySelector('#ahRetaliate').addEventListener('change', e => {
			prof.retaliateFirst = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahAntiKs').addEventListener('change', e => {
			prof.antiKs = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahAmmoSwap').addEventListener('change', e => {
			prof.autoAmmoSwap = e.target.checked;
			saveProfile();
		});
		return;
	}

	if (_activeTab === 'skills') {
		const listHtml = prof.attackSkills.length
			? prof.attackSkills
					.map(
						(sk, idx) => `
				<div class="ahSlotCard" data-idx="${idx}">
					<div class="ahSlotMain">
						<div class="ahSlotName">${escapeHtml(sk.name)} <span class="ahTag">Lv.${sk.level}</span>${COMBO_SKILL_IDS.has(sk.skid) ? '<span class="ahTag">Combo</span>' : ''}</div>
						<div class="ahSlotControls">
							<label>CD(ms)<input class="ahNumInput ahSkCd" type="number" min="250" max="60000" step="100" value="${sk.cooldownMs || 1100}"></label>
							<label>Min SP%<input class="ahNumInput ahSkSp" type="number" min="0" max="95" step="5" value="${sk.minSpPct || 10}"></label>
						</div>
					</div>
					<button class="ahDelBtn" type="button">×</button>
				</div>`
					)
					.join('')
			: '<div class="ahEmpty">No attack skills added. Only offensive attack skills appear in this picker.</div>';

		body.innerHTML = `
			<div class="ahSlotList">${listHtml}</div>
			${
				prof.attackSkills.length < 6
					? '<button id="ahAddAtkSkillBtn" class="ahAddBtn" type="button">+ Add Attack Skill</button>'
					: ''
			}
		`;

		body.querySelectorAll('.ahSlotCard').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const onCd = e => {
				prof.attackSkills[idx].cooldownMs = Math.max(250, parseInt(e.target.value, 10) || 1100);
				saveProfile();
			};
			const onSp = e => {
				prof.attackSkills[idx].minSpPct = Math.max(0, Math.min(95, parseInt(e.target.value, 10) || 0));
				saveProfile();
			};
			card.querySelector('.ahSkCd')?.addEventListener('input', onCd);
			card.querySelector('.ahSkCd')?.addEventListener('change', onCd);
			card.querySelector('.ahSkSp')?.addEventListener('input', onSp);
			card.querySelector('.ahSkSp')?.addEventListener('change', onSp);
			card.querySelector('.ahDelBtn')?.addEventListener('click', () => {
				prof.attackSkills.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#ahAddAtkSkillBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'atkSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		return;
	}

	if (_activeTab === 'buffs') {
		const listHtml = prof.buffs.length
			? prof.buffs
					.map((b, idx) => {
						const hasSc = getBuffStatusId(b) >= 0;
						const isAutoSpell = b.kind === 'skill' && b.id === SKID_SA_AUTOSPELL;
						const spellSelectHtml = isAutoSpell
							? `<label>Spell<select class="ahSelect ahAutoSpellSelect" style="height:24px;font-size:10.5px;padding:0 5px;">${AUTOSPELL_OPTIONS.map(
									o =>
										`<option value="${o.id}" ${(Number(b.autoSpellId) || 0) === o.id ? 'selected' : ''}>${escapeHtml(o.name)}</option>`
								).join('')}</select></label>`
							: '';
						const controlHtml = isAutoSpell
							? spellSelectHtml
							: hasSc
								? '<span class="ahTag">Auto-SC (Live)</span>'
								: `<label>Recast(s)<input class="ahNumInput ahBuffSec" type="number" min="5" max="3600" step="5" value="${b.intervalSec || 120}"></label><span class="ahTag">Auto-Learn</span>`;

						return `
				<div class="ahSlotCard" data-idx="${idx}">
					<div class="ahSlotMain">
						<div class="ahSlotName">${escapeHtml(b.name)} <span class="ahTag">${b.kind === 'skill' ? `Lv.${b.level}` : 'Item'}</span></div>
						<div class="ahSlotControls">${controlHtml}</div>
					</div>
					<button class="ahDelBtn" type="button">×</button>
				</div>`;
					})
					.join('')
			: '<div class="ahEmpty">No buffs added. Only buff/support skills appear in Buff Skill picker; custom buffs auto-learn their status icon on first cast.</div>';

		body.innerHTML = `
			<div class="ahSlotList">${listHtml}</div>
			${
				prof.buffs.length < 8
					? `<div class="ahBtnRow">
						<button id="ahAddBuffSkillBtn" class="ahAddBtn" type="button">+ Buff Skill</button>
						<button id="ahAddBuffItemBtn" class="ahAddBtn" type="button">+ Buff Item</button>
					</div>`
					: ''
			}
		`;

		body.querySelectorAll('.ahSlotCard').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const onSec = e => {
				prof.buffs[idx].intervalSec = Math.max(5, parseInt(e.target.value, 10) || 60);
				saveProfile();
			};
			card.querySelector('.ahBuffSec')?.addEventListener('input', onSec);
			card.querySelector('.ahBuffSec')?.addEventListener('change', onSec);
			card.querySelector('.ahAutoSpellSelect')?.addEventListener('change', e => {
				prof.buffs[idx].autoSpellId = parseInt(e.target.value, 10) || 0;
				saveProfile();
			});
			card.querySelector('.ahDelBtn')?.addEventListener('click', () => {
				prof.buffs.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#ahAddBuffSkillBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'buffSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#ahAddBuffItemBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'buffItem', tab: 'items', search: '', showAll: false };
			renderTabBody();
		});
		return;
	}

	if (_activeTab === 'recovery') {
		const potHtml = prof.potions.length
			? prof.potions
					.map((p, idx) => {
						const hpVal = Number(p.minHpPct) || 0;
						const spVal = Number(p.minSpPct) || 0;
						const mode = hpVal > 0 && spVal > 0 ? 'both' : spVal > 0 ? 'sp' : 'hp';
						const stock = getInventoryCountById(p.itemId);
						const showHp = mode === 'hp' || mode === 'both';
						const showSp = mode === 'sp' || mode === 'both';

						return `
				<div class="ahSlotCard ahPotCard" data-idx="${idx}">
					<div class="ahSlotMain">
						<div class="ahSlotName">
							${escapeHtml(p.name)}
							<span class="ahStockBadge${stock <= 0 ? ' is-empty' : ''}">x${stock}</span>
						</div>
						<div class="ahSlotControls" style="flex-wrap:wrap;gap:6px;">
							<span class="ahSegGroup">
								<button type="button" class="ahSegBtn ahPotModeBtn${mode === 'hp' ? ' is-on' : ''}" data-mode="hp">HP</button>
								<button type="button" class="ahSegBtn ahPotModeBtn${mode === 'sp' ? ' is-on' : ''}" data-mode="sp">SP</button>
								<button type="button" class="ahSegBtn ahPotModeBtn${mode === 'both' ? ' is-on' : ''}" data-mode="both">Both</button>
							</span>
							${showHp ? `<span class="ahStepperGroup">HP&lt;${renderStepperHtml('ahPotHp', `${hpVal}%`)}</span>` : ''}
							${showSp ? `<span class="ahStepperGroup">SP&lt;${renderStepperHtml('ahPotSp', `${spVal}%`)}</span>` : ''}
						</div>
					</div>
					<button class="ahDelBtn ahPotDel" type="button">×</button>
				</div>`;
					})
					.join('')
			: '<div class="ahEmptyCompact">No auto-potions configured</div>';

		const healHtml = prof.healSkills.length
			? prof.healSkills
					.map(
						(h, idx) => `
				<div class="ahSlotCard ahHealCard" data-idx="${idx}">
					<div class="ahSlotMain">
						<div class="ahSlotName">${escapeHtml(h.name)} <span class="ahTag">Lv.${h.level}</span></div>
						<div class="ahSlotControls">
							<span class="ahStepperGroup">HP&lt;${renderStepperHtml('ahHealHp', `${Number(h.minHpPct) || 70}%`)}</span>
						</div>
					</div>
					<button class="ahDelBtn ahHealDel" type="button">×</button>
				</div>`
					)
					.join('')
			: '<div class="ahEmptyCompact">No auto-heal skills configured</div>';

		const sitControlsHtml = prof.sitRegenEnabled
			? `<div class="ahSitGrid">
				<div class="ahSitCell"><span>Sit HP</span>${renderStepperHtml('ahSitMinHp', prof.sitMinHp > 0 ? `${prof.sitMinHp}%` : 'OFF')}</div>
				<div class="ahSitCell"><span>Stand HP</span>${renderStepperHtml('ahSitMaxHp', `${prof.sitMaxHp}%`)}</div>
				<div class="ahSitCell"><span>Sit SP</span>${renderStepperHtml('ahSitMinSp', prof.sitMinSp > 0 ? `${prof.sitMinSp}%` : 'OFF')}</div>
				<div class="ahSitCell"><span>Stand SP</span>${renderStepperHtml('ahSitMaxSp', `${prof.sitMaxSp}%`)}</div>
			</div>`
			: '';

		body.innerHTML = `
			<div class="ahGroup">
				<div class="ahRow">
					<span class="ahLabel">Auto Potions</span>
					<button id="ahAddPotBtn" class="ahMiniBtn" type="button">+ Add Potion</button>
				</div>
				<div class="ahSlotList">${potHtml}</div>
			</div>

			<div class="ahGroup">
				<div class="ahRow">
					<span class="ahLabel">Auto-Heal Skills</span>
					<button id="ahAddHealBtn" class="ahMiniBtn" type="button">+ Add Heal</button>
				</div>
				<div class="ahSlotList">${healHtml}</div>
			</div>

			<div class="ahRow">
				<span class="ahLabel">Auto-Cure Debuffs (Green Pot / Panacea / Holy Water)</span>
				<label class="ahSwitch"><input id="ahCureDebuff" type="checkbox" ${prof.autoCureDebuffs ? 'checked' : ''}><span></span></label>
			</div>

			<div class="ahSectionCard">
				<div class="ahRow" style="margin:0;">
					<span class="ahLabel">Auto Sit-to-Regen (5s out of combat)</span>
					<label class="ahSwitch"><input id="ahSitEn" type="checkbox" ${prof.sitRegenEnabled ? 'checked' : ''}><span></span></label>
				</div>
				${sitControlsHtml}
			</div>
		`;

		body.querySelectorAll('.ahPotCard').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const pot = prof.potions[idx];

			card.querySelectorAll('.ahPotModeBtn').forEach(btn => {
				btn.addEventListener('click', () => {
					const m = btn.dataset.mode;
					if (m === 'hp') {
						pot.minHpPct = Number(pot.minHpPct) > 0 ? Number(pot.minHpPct) : 65;
						pot.minSpPct = 0;
					} else if (m === 'sp') {
						pot.minSpPct = Number(pot.minSpPct) > 0 ? Number(pot.minSpPct) : 35;
						pot.minHpPct = 0;
					} else {
						pot.minHpPct = Number(pot.minHpPct) > 0 ? Number(pot.minHpPct) : 50;
						pot.minSpPct = Number(pot.minSpPct) > 0 ? Number(pot.minSpPct) : 30;
					}
					saveProfile();
					renderTabBody();
				});
			});

			const stepPot = (field, delta) => {
				const next = Math.max(5, Math.min(95, (Number(pot[field]) || 0) + delta));
				pot[field] = next;
				saveProfile();
				const cls = field === 'minHpPct' ? '.ahPotHp-val' : '.ahPotSp-val';
				const el = card.querySelector(cls);
				if (el) el.textContent = `${next}%`;
			};

			card.querySelector('.ahPotHp-dec')?.addEventListener('click', () => stepPot('minHpPct', -5));
			card.querySelector('.ahPotHp-inc')?.addEventListener('click', () => stepPot('minHpPct', 5));
			card.querySelector('.ahPotSp-dec')?.addEventListener('click', () => stepPot('minSpPct', -5));
			card.querySelector('.ahPotSp-inc')?.addEventListener('click', () => stepPot('minSpPct', 5));
			card.querySelector('.ahPotDel')?.addEventListener('click', () => {
				prof.potions.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelectorAll('.ahHealCard').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const stepHeal = delta => {
				const next = Math.max(5, Math.min(95, (Number(prof.healSkills[idx].minHpPct) || 70) + delta));
				prof.healSkills[idx].minHpPct = next;
				saveProfile();
				const el = card.querySelector('.ahHealHp-val');
				if (el) el.textContent = `${next}%`;
			};
			card.querySelector('.ahHealHp-dec')?.addEventListener('click', () => stepHeal(-5));
			card.querySelector('.ahHealHp-inc')?.addEventListener('click', () => stepHeal(5));
			card.querySelector('.ahHealDel')?.addEventListener('click', () => {
				prof.healSkills.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#ahAddPotBtn').addEventListener('click', () => {
			_subPicker = { purpose: 'potionItem', tab: 'items', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#ahAddHealBtn').addEventListener('click', () => {
			_subPicker = { purpose: 'healSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#ahCureDebuff').addEventListener('change', e => {
			prof.autoCureDebuffs = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahSitEn').addEventListener('change', e => {
			prof.sitRegenEnabled = e.target.checked;
			saveProfile();
			renderTabBody();
		});

		const bindSitStepper = (prefix, field, min, max, zeroOff) => {
			const step = delta => {
				const cur = Number(prof[field]) || 0;
				const next = Math.max(min, Math.min(max, cur + delta));
				prof[field] = next;
				saveProfile();
				const el = body.querySelector(`.${prefix}-val`);
				if (el) el.textContent = zeroOff && next <= 0 ? 'OFF' : `${next}%`;
			};
			body.querySelector(`.${prefix}-dec`)?.addEventListener('click', () => step(-5));
			body.querySelector(`.${prefix}-inc`)?.addEventListener('click', () => step(5));
		};
		bindSitStepper('ahSitMinHp', 'sitMinHp', 0, 95, true);
		bindSitStepper('ahSitMaxHp', 'sitMaxHp', 10, 100, false);
		bindSitStepper('ahSitMinSp', 'sitMinSp', 0, 95, true);
		bindSitStepper('ahSitMaxSp', 'sitMaxSp', 10, 100, false);
		return;
	}

	if (_activeTab === 'loot') {
		const isWhitelistMode = Number(prof.pickupMode) === 1;
		const lootTokens = getFilterDisplayTokens(prof.lootWhitelist);
		const nearbyDrops = isWhitelistMode ? getNearbyGroundItemNames() : [];

		const lootPillsHtml = lootTokens.length
			? `<div class="ahPillRow">${lootTokens
					.map(
						t =>
							`<span class="ahPill ahLootWlPill" data-val="${escapeHtml(t)}">${escapeHtml(t)} <span class="ahPillX">×</span></span>`
					)
					.join('')}</div>`
			: '<div class="ahSubNote">Empty whitelist picks up all items — tap presets or + Bag below.</div>';

		const presetChipsHtml = `<div class="ahChipRow">${LOOT_PRESET_CHIPS.map(
			c =>
				`<button type="button" class="ahChip ahLootPresetChip${hasFilterToken(prof.lootWhitelist, c) ? ' is-on' : ''}" data-val="${escapeHtml(c)}">${escapeHtml(c)}</button>`
		).join('')}</div>`;

		const nearbyChipsHtml = nearbyDrops.length
			? `<div class="ahSubNote" style="margin-top:2px;">Nearby Drops:</div>
				<div class="ahChipRow">${nearbyDrops
					.map(
						d =>
							`<button type="button" class="ahChip is-accent ahLootPresetChip${hasFilterToken(prof.lootWhitelist, d) ? ' is-on' : ''}" data-val="${escapeHtml(d)}">${escapeHtml(d)}</button>`
					)
					.join('')}</div>`
			: '';

		const lootCustomHtml =
			_customInputOpen === 'lootWhitelist'
				? `<div class="ahCustomRow">
					<input id="ahLootCustomInput" class="ahInput" type="text" placeholder="Type item name (comma separated)...">
					<button id="ahLootCustomAdd" class="ahMiniBtn" type="button">Add</button>
				</div>`
				: '';

		const whitelistSectionHtml = isWhitelistMode
			? `<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">Whitelist Items <span class="ahSubNote">${lootTokens.length ? `(${lootTokens.length})` : ''}</span></span>
					<div class="ahHeadBtns">
						${lootTokens.length ? '<button id="ahLootWlClear" class="ahClearLink" type="button">Clear</button>' : ''}
						<button id="ahLootBagBtn" class="ahMiniBtn" type="button">+ Bag</button>
						<button id="ahLootTypeBtn" class="ahMiniBtn" type="button">+ Type</button>
					</div>
				</div>
				${lootPillsHtml}
				${presetChipsHtml}
				${nearbyChipsHtml}
				${lootCustomHtml}
			</div>`
			: '';

		body.innerHTML = `
			<div class="ahRow">
				<span class="ahLabel">Pickup Mode</span>
				<select id="ahPickupMode" class="ahSelect">
					<option value="0" ${prof.pickupMode == 0 ? 'selected' : ''}>Loot Everything</option>
					<option value="1" ${prof.pickupMode == 1 ? 'selected' : ''}>Whitelist Only</option>
					<option value="3" ${prof.pickupMode == 3 ? 'selected' : ''}>Cards Only</option>
					<option value="2" ${prof.pickupMode == 2 ? 'selected' : ''}>Disabled</option>
				</select>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Priority</span>
				<select id="ahLootPrio" class="ahSelect">
					<option value="0" ${prof.lootPriority == 0 ? 'selected' : ''}>Fight First</option>
					<option value="1" ${prof.lootPriority == 1 ? 'selected' : ''}>Loot First</option>
				</select>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Pickup Range <b id="ahLootRangeVal">${prof.pickupRange} cells</b></span>
				<input id="ahLootRange" class="ahSlider" type="range" min="3" max="20" step="1" value="${prof.pickupRange}">
			</div>
			${whitelistSectionHtml}
		`;

		body.querySelector('#ahPickupMode').addEventListener('change', e => {
			prof.pickupMode = parseInt(e.target.value, 10) || 0;
			saveProfile();
			renderTabBody();
		});
		body.querySelector('#ahLootPrio').addEventListener('change', e => {
			prof.lootPriority = parseInt(e.target.value, 10) || 0;
			saveProfile();
		});
		body.querySelector('#ahLootRange').addEventListener('input', e => {
			prof.pickupRange = parseInt(e.target.value, 10) || 12;
			body.querySelector('#ahLootRangeVal').textContent = `${prof.pickupRange} cells`;
			saveProfile();
		});

		body.querySelectorAll('.ahLootPresetChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.lootWhitelist = toggleFilterToken(prof.lootWhitelist, btn.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelectorAll('.ahLootWlPill').forEach(pill => {
			pill.addEventListener('click', () => {
				prof.lootWhitelist = removeFilterToken(prof.lootWhitelist, pill.dataset.val);
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelector('#ahLootWlClear')?.addEventListener('click', () => {
			prof.lootWhitelist = '';
			saveProfile();
			renderTabBody();
		});
		body.querySelector('#ahLootBagBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'lootWhitelistItem', tab: 'items', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#ahLootTypeBtn')?.addEventListener('click', () => {
			_customInputOpen = _customInputOpen === 'lootWhitelist' ? null : 'lootWhitelist';
			renderTabBody();
			body.querySelector('#ahLootCustomInput')?.focus();
		});
		const commitLootCustom = () => {
			const inp = body.querySelector('#ahLootCustomInput');
			if (!inp) return;
			const parts = getFilterDisplayTokens(inp.value);
			if (parts.length) {
				prof.lootWhitelist = addFilterTokens(prof.lootWhitelist, parts);
				saveProfile();
			}
			_customInputOpen = null;
			renderTabBody();
		};
		body.querySelector('#ahLootCustomAdd')?.addEventListener('click', commitLootCustom);
		body.querySelector('#ahLootCustomInput')?.addEventListener('keydown', e => {
			if (e.key === 'Enter') commitLootCustom();
		});
		return;
	}

	if (_activeTab === 'safety') {
		const curTpHp = Number(prof.tpMinHpPct) || 0;
		const curTpIdle = Number(prof.tpDelayNoMobSec) || 0;
		const curTpSurround = Number(prof.tpMonsterSurround) || 0;

		body.innerHTML = `
			<div class="ahRow">
				<span class="ahLabel">Use Teleport Skill (AL_TELEPORT)</span>
				<label class="ahSwitch"><input id="ahTpSkill" type="checkbox" ${prof.tpUseTeleport ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Use Fly Wing (12887 / 12323 / 601)</span>
				<label class="ahSwitch"><input id="ahTpWing" type="checkbox" ${prof.tpUseFlyWing ? 'checked' : ''}><span></span></label>
			</div>

			<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">Emergency TP HP%</span>
					<span class="ahSubNote">${curTpHp > 0 ? `Below ${curTpHp}%` : 'OFF'}</span>
				</div>
				<div class="ahChipGrid">
					${TP_HP_PRESETS.map(
						v =>
							`<button type="button" class="ahChip ahTpHpChip${curTpHp === v ? ' is-on' : ''}" data-val="${v}">${v === 0 ? 'OFF' : `${v}%`}</button>`
					).join('')}
				</div>
			</div>

			<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">Idle No-Mob TP Delay</span>
					<span class="ahSubNote">${curTpIdle > 0 ? `After ${curTpIdle}s` : 'OFF'}</span>
				</div>
				<div class="ahChipGrid">
					${TP_IDLE_PRESETS.map(
						v =>
							`<button type="button" class="ahChip ahTpIdleChip${curTpIdle === v ? ' is-on' : ''}" data-val="${v}">${v === 0 ? 'OFF' : `${v}s`}</button>`
					).join('')}
				</div>
			</div>

			<div class="ahSectionCard">
				<div class="ahSectionHead">
					<span class="ahSectionTitle">TP if Surrounded by &gt; N Mobs</span>
					<span class="ahSubNote">${curTpSurround > 0 ? `More than ${curTpSurround} mobs` : 'OFF'}</span>
				</div>
				<div class="ahChipGrid">
					${TP_SURROUND_PRESETS.map(
						v =>
							`<button type="button" class="ahChip ahTpSurrChip${curTpSurround === v ? ' is-on' : ''}" data-val="${v}">${v === 0 ? 'OFF' : `&gt; ${v}`}</button>`
					).join('')}
				</div>
			</div>

			<div class="ahRow">
				<span class="ahLabel">Auto-TP on MVP Spotted</span>
				<label class="ahSwitch"><input id="ahTpMvp" type="checkbox" ${prof.tpMvp ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Auto-TP on Mini-Boss Spotted</span>
				<label class="ahSwitch"><input id="ahTpMini" type="checkbox" ${prof.tpMiniboss ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Butterfly Wing on Overweight / Out of Pots</span>
				<label class="ahSwitch"><input id="ahBwingEnd" type="checkbox" ${prof.butterflyOnEnd ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Return to Save Point on Death</span>
				<label class="ahSwitch"><input id="ahRespawnDeath" type="checkbox" ${prof.returnToSaveOnDeath ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Stop Auto-Hunt on Map Change</span>
				<label class="ahSwitch"><input id="ahStopMap" type="checkbox" ${prof.stopOnMapChange ? 'checked' : ''}><span></span></label>
			</div>
			<div class="ahRow">
				<span class="ahLabel">Auto-Start Hunt After Navigation Arrives</span>
				<label class="ahSwitch"><input id="ahStartAfterNav" type="checkbox" ${prof.autoStartAfterNav ? 'checked' : ''}><span></span></label>
			</div>
		`;

		body.querySelector('#ahTpSkill').addEventListener('change', e => {
			prof.tpUseTeleport = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahTpWing').addEventListener('change', e => {
			prof.tpUseFlyWing = e.target.checked;
			saveProfile();
		});
		body.querySelectorAll('.ahTpHpChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.tpMinHpPct = parseInt(btn.dataset.val, 10) || 0;
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelectorAll('.ahTpIdleChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.tpDelayNoMobSec = parseInt(btn.dataset.val, 10) || 0;
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelectorAll('.ahTpSurrChip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.tpMonsterSurround = parseInt(btn.dataset.val, 10) || 0;
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelector('#ahTpMvp').addEventListener('change', e => {
			prof.tpMvp = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahTpMini').addEventListener('change', e => {
			prof.tpMiniboss = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahBwingEnd').addEventListener('change', e => {
			prof.butterflyOnEnd = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahRespawnDeath').addEventListener('change', e => {
			prof.returnToSaveOnDeath = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahStopMap').addEventListener('change', e => {
			prof.stopOnMapChange = e.target.checked;
			saveProfile();
		});
		body.querySelector('#ahStartAfterNav').addEventListener('change', e => {
			prof.autoStartAfterNav = e.target.checked;
			saveProfile();
		});
	}
}

function renderSubPicker(body) {
	const isSkills = _subPicker.tab === 'skills';
	const query = (_subPicker.search || '').trim().toLowerCase();
	const placeholder =
		_subPicker.purpose === 'atkSkill'
			? 'Search attack skills...'
			: _subPicker.purpose === 'buffSkill'
				? 'Search buff skills...'
				: _subPicker.purpose === 'healSkill'
					? 'Search heal skills...'
					: _subPicker.purpose === 'lootWhitelistItem'
						? 'Search any item in bag...'
						: 'Search items...';

	body.innerHTML = `
		<div class="ahSubHeader">
			<button id="ahSubBack" class="ahMiniBtn" type="button">&larr; Back</button>
			<input id="ahSubSearch" class="ahInput" type="text" placeholder="${placeholder}" value="${escapeHtml(_subPicker.search)}">
			${
				isSkills
					? `<label class="ahShowAllWrap"><input id="ahSubShowAll" type="checkbox" ${_subPicker.showAll ? 'checked' : ''}>All</label>`
					: ''
			}
		</div>
		<div id="ahSubGrid" class="ahSubGrid"></div>
	`;

	body.querySelector('#ahSubBack').addEventListener('click', () => {
		_subPicker = null;
		renderTabBody();
	});

	body.querySelector('#ahSubSearch').addEventListener('input', e => {
		_subPicker.search = e.target.value || '';
		populateSubGrid(body.querySelector('#ahSubGrid'), isSkills, _subPicker.search.trim().toLowerCase());
	});

	body.querySelector('#ahSubShowAll')?.addEventListener('change', e => {
		_subPicker.showAll = e.target.checked;
		populateSubGrid(body.querySelector('#ahSubGrid'), isSkills, (_subPicker.search || '').trim().toLowerCase());
	});

	populateSubGrid(body.querySelector('#ahSubGrid'), isSkills, query);
}

function populateSubGrid(grid, isSkills, query) {
	if (!grid || !_hooks) {
		return;
	}
	grid.innerHTML = '';
	const prof = getProfile();

	if (isSkills) {
		const rawSkills = _hooks.getLearnedSkills();
		const skills = rawSkills.filter(s => {
			if (query && !s.name.toLowerCase().includes(query)) {
				return false;
			}
			if (_subPicker.showAll) {
				return true;
			}
			if (_subPicker.purpose === 'atkSkill') {
				return isAttackSkillCandidate(s);
			}
			if (_subPicker.purpose === 'buffSkill') {
				return isBuffSkillCandidate(s);
			}
			if (_subPicker.purpose === 'healSkill') {
				return isHealSkillCandidate(s);
			}
			return true;
		});

		if (!skills.length) {
			const label =
				_subPicker.purpose === 'atkSkill'
					? 'attack skills'
					: _subPicker.purpose === 'buffSkill'
						? 'buff skills'
						: 'heal skills';
			grid.innerHTML = `<div class="ahEmpty">No matching ${label} found (check "All" for custom skills)</div>`;
			return;
		}

		skills.forEach(sk => {
			const card = document.createElement('div');
			card.className = 'ahPickCard';

			const icon = document.createElement('div');
			icon.className = 'ahPickIcon';
			_hooks.loadPickerIcon(sk.resName, icon);

			const info = document.createElement('div');
			info.className = 'ahPickInfo';
			info.innerHTML = `<div class="ahPickName">${escapeHtml(sk.name)}</div><div class="ahPickSub">Max Lv.${sk.level}</div>`;

			const lvlWrap = document.createElement('div');
			lvlWrap.className = 'ahLvlWrap';
			let chosenLv = sk.level;
			const lvSpan = document.createElement('span');
			lvSpan.className = 'ahTag';
			lvSpan.textContent = `Lv.${chosenLv}`;

			if (sk.level > 1) {
				const mBtn = document.createElement('button');
				mBtn.type = 'button';
				mBtn.className = 'ahStepBtn';
				mBtn.textContent = '-';
				mBtn.addEventListener('click', e => {
					e.stopPropagation();
					chosenLv = Math.max(1, chosenLv - 1);
					lvSpan.textContent = `Lv.${chosenLv}`;
				});

				const pBtn = document.createElement('button');
				pBtn.type = 'button';
				pBtn.className = 'ahStepBtn';
				pBtn.textContent = '+';
				pBtn.addEventListener('click', e => {
					e.stopPropagation();
					chosenLv = Math.min(sk.level, chosenLv + 1);
					lvSpan.textContent = `Lv.${chosenLv}`;
				});

				lvlWrap.appendChild(mBtn);
				lvlWrap.appendChild(lvSpan);
				lvlWrap.appendChild(pBtn);
			} else {
				lvlWrap.appendChild(lvSpan);
			}

			card.appendChild(icon);
			card.appendChild(info);
			card.appendChild(lvlWrap);

			card.addEventListener('click', () => {
				if (_subPicker.purpose === 'atkSkill') {
					prof.attackSkills = prof.attackSkills.filter(s => s.skid !== sk.SKID);
					prof.attackSkills.push({
						skid: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						cooldownMs: COMBO_SKILL_IDS.has(sk.SKID) ? 450 : 1100,
						minSpPct: 10
					});
				} else if (_subPicker.purpose === 'healSkill') {
					prof.healSkills = prof.healSkills.filter(h => h.skid !== sk.SKID);
					prof.healSkills.push({
						skid: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						minHpPct: 70,
						cooldownMs: 1000
					});
				} else if (_subPicker.purpose === 'buffSkill') {
					prof.buffs = prof.buffs.filter(b => !(b.kind === 'skill' && b.id === sk.SKID));
					prof.buffs.push({
						kind: 'skill',
						id: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						intervalSec: 120,
						autoSpellId: 0
					});
				}
				saveProfile();
				_subPicker = null;
				renderTabBody();
			});

			grid.appendChild(card);
		});
		return;
	}

	const isLootPick = _subPicker.purpose === 'lootWhitelistItem';
	const baseItems = isLootPick ? getAllInventoryItemEntries() : _hooks.getInventoryEntries('items');
	const items = baseItems.filter(it => !query || it.name.toLowerCase().includes(query));

	if (!items.length) {
		grid.innerHTML = `<div class="ahEmpty">${isLootPick ? 'No matching items in inventory' : 'No usable items in inventory'}</div>`;
		return;
	}

	items.forEach(it => {
		const card = document.createElement('div');
		card.className = 'ahPickCard';

		const icon = document.createElement('div');
		icon.className = 'ahPickIcon';
		if (it.resName) {
			_hooks.loadPickerIcon(it.resName, icon);
		}

		const info = document.createElement('div');
		info.className = 'ahPickInfo';
		info.innerHTML = `<div class="ahPickName">${escapeHtml(it.name)}</div><div class="ahPickSub">Qty: ${it.count}</div>`;

		card.appendChild(icon);
		card.appendChild(info);

		card.addEventListener('click', () => {
			if (_subPicker.purpose === 'lootWhitelistItem') {
				prof.lootWhitelist = addFilterTokens(prof.lootWhitelist, [it.name]);
			} else if (_subPicker.purpose === 'potionItem') {
				prof.potions = prof.potions.filter(p => p.itemId !== it.ITID);
				const isDual = /ygg|royal|honey|seed|berry/i.test(it.name);
				const isSp = !isDual && /blue|sp\b|grape|strawberry|mana|lemon/i.test(it.name);
				prof.potions.push({
					itemId: it.ITID,
					name: it.name,
					minHpPct: isDual ? 50 : isSp ? 0 : 65,
					minSpPct: isDual ? 30 : isSp ? 35 : 0,
					cooldownMs: 600
				});
			} else if (_subPicker.purpose === 'buffItem') {
				prof.buffs = prof.buffs.filter(b => !(b.kind === 'item' && b.id === it.ITID));
				prof.buffs.push({
					kind: 'item',
					id: it.ITID,
					level: 0,
					name: it.name,
					resName: it.resName,
					intervalSec: 300
				});
			}
			saveProfile();
			_subPicker = null;
			renderTabBody();
		});

		grid.appendChild(card);
	});
}

/* =========================================================================
 * Navigation <-> AutoHunt Handoff + Teleport Reload Resume
 * ========================================================================= */

function getNavigationUI() {
	const comp = safeGetComponent('Navigation');
	if (!comp) {
		return null;
	}
	return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
}

function isNavigationActive() {
	if (Session.isNavigating || Session.autoWalk) {
		return true;
	}
	const nav = getNavigationUI();
	if (!nav) {
		return false;
	}
	if (
		nav.isAutoWalking ||
		nav.autoWalking ||
		nav.isNavigating ||
		nav.navigating ||
		nav.walking ||
		nav._autoWalkTimer ||
		nav.autoWalkTimer ||
		(Array.isArray(nav.path) && nav.path.length > 0) ||
		(Array.isArray(nav.currentPath) && nav.currentPath.length > 0) ||
		(Array.isArray(nav._path) && nav._path.length > 0)
	) {
		return true;
	}

	if (isComponentOpen(nav)) {
		const navRoot = typeof nav.getRoot === 'function' ? nav.getRoot() : nav._shadow || nav._host;
		if (navRoot) {
			if (navRoot.querySelector('.autowalk.active, .is-walking, .nav-walking, .btn-stop-nav:not(.disabled)')) {
				return true;
			}
			const btns = navRoot.querySelectorAll('button');
			for (let i = 0; i < btns.length; i++) {
				const b = btns[i];
				if (b.offsetParent !== null && /\bstop\b/i.test(b.textContent || '')) {
					return true;
				}
			}
		}
	}
	return false;
}

function scheduleStartAfterNav() {
	if (_navResumeTimer) {
		clearTimeout(_navResumeTimer);
		_navResumeTimer = null;
	}
	const shouldStart = _resumeAfterNav || !!getProfile().autoStartAfterNav;
	_resumeAfterNav = false;
	if (!shouldStart) {
		return;
	}
	_navResumeTimer = setTimeout(() => {
		_navResumeTimer = null;
		const player = Session.Entity;
		const isDead = !!(player && player.ACTION && player.action === player.ACTION.DIE);
		if (
			!_running &&
			Session.Playing &&
			player &&
			!isDead &&
			!isBlockingUiOpen() &&
			!isNavigationActive() &&
			!getAutoHuntBlockReason()
		) {
			AutoHunt.start();
		}
	}, 900);
}

function hookNavigationMethods() {
	if (_navHooked) {
		return;
	}
	const nav = getNavigationUI();
	if (!nav) {
		return;
	}
	_navHooked = true;

	['stopAutoWalk', 'stopNavigation', 'stop', 'clearPath', 'onArrive', 'finishNavigation'].forEach(fnName => {
		if (typeof nav[fnName] === 'function' && !nav[fnName].__ahWrapped) {
			const orig = nav[fnName];
			const wrapped = function () {
				const wasActive = _navActiveObserved || isNavigationActive();
				const res = orig.apply(this, arguments);
				if (wasActive && !isNavigationActive()) {
					_navActiveObserved = false;
					scheduleStartAfterNav();
				}
				return res;
			};
			wrapped.__ahWrapped = true;
			nav[fnName] = wrapped;
		}
	});
}

function pollNavigationState() {
	if (!Session.Playing) {
		_navActiveObserved = false;
		return;
	}
	hookNavigationMethods();

	const active = isNavigationActive();
	if (active && !_navActiveObserved) {
		_navActiveObserved = true;
		if (_running) {
			_resumeAfterNav = true;
			AutoHunt.stop();
		}
	} else if (!active && _navActiveObserved) {
		_navActiveObserved = false;
		scheduleStartAfterNav();
	}
}

function onNavAutoWalkState(event) {
	const detail = (event && event.detail) || {};
	const state = detail.state;
	if (!state) {
		return;
	}
	if (state === 'started') {
		_navActiveObserved = true;
		if (_running) {
			_resumeAfterNav = true;
			AutoHunt.stop();
		}
	} else if (state === 'arrived' || state === 'stopped') {
		_navActiveObserved = false;
		if (detail.reason === 'death' || detail.reason === 'logout') {
			_resumeAfterNav = false;
			return;
		}
		scheduleStartAfterNav();
	}
}

function startTeleportResumeWatcher() {
	if (_tpResumeWatcher) {
		clearInterval(_tpResumeWatcher);
	}
	_tpResumeWatcher = setInterval(() => {
		if (!_pendingTeleportResume || Date.now() > _pendingTeleportResume.until) {
			_pendingTeleportResume = null;
			clearInterval(_tpResumeWatcher);
			_tpResumeWatcher = null;
			return;
		}
		if (!Session.Playing || !Session.Entity) {
			return;
		}
		const targetMap = _pendingTeleportResume.map;
		const curMap = getCurrentMapName();
		_pendingTeleportResume = null;
		clearInterval(_tpResumeWatcher);
		_tpResumeWatcher = null;

		if (
			!_running &&
			(!getProfile().stopOnMapChange || !targetMap || curMap === targetMap) &&
			!getAutoHuntBlockReason()
		) {
			setTimeout(() => {
				if (!_running && Session.Playing && Session.Entity && !getAutoHuntBlockReason()) {
					AutoHunt.start();
				}
			}, 450);
		}
	}, 350);
}

const AutoHunt = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks;
		getProfile();

		const overlay = root.querySelector('#autoHuntOverlay');
		if (overlay) {
			['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown'].forEach(
				evt => overlay.addEventListener(evt, e => e.stopPropagation())
			);
			overlay.addEventListener('click', e => {
				if (e.target === overlay) {
					AutoHunt.closeConfig();
				}
			});
		}

		hooks.bindButton(
			root,
			'#autoHuntButton',
			e => {
				AutoHunt.toggle();
				hooks.stopPropagation(e);
			},
			() => AutoHunt.openConfig(),
			550
		);

		hooks.bindButton(root, '#autoHuntConfigButton', e => {
			AutoHunt.openConfig();
			hooks.stopPropagation(e);
		});

		hooks.bindButton(root, '#autoHuntBadge', e => {
			AutoHunt.openConfig();
			hooks.stopPropagation(e);
		});

		root.querySelector('#ahCloseBtn')?.addEventListener('click', () => AutoHunt.closeConfig());
		root.querySelector('#ahModalStartBtn')?.addEventListener('click', () => AutoHunt.toggle());

		root.querySelectorAll('.ahTab').forEach(tabBtn => {
			tabBtn.addEventListener('click', () => {
				_subPicker = null;
				_activeTab = tabBtn.dataset.tab;
				root.querySelectorAll('.ahTab').forEach(b => b.classList.toggle('is-active', b === tabBtn));
				renderTabBody();
			});
		});

		if (!_navListenerBound) {
			_navListenerBound = true;
			document.addEventListener('roBrowserAutoWalkState', onNavAutoWalkState);
		}
		if (!_navWatchTimer) {
			_navWatchTimer = setInterval(pollNavigationState, 450);
		}

		syncToggleVisuals();
	},

	onAppend() {
		if (!_root) return;
		if (!_navListenerBound) {
			_navListenerBound = true;
			document.addEventListener('roBrowserAutoWalkState', onNavAutoWalkState);
		}
		if (!_navWatchTimer) {
			_navWatchTimer = setInterval(pollNavigationState, 450);
		}
		syncToggleVisuals();
	},

	start() {
		if (_running || !Session.Playing || !Session.Entity) {
			return;
		}
		const blockReason = getAutoHuntBlockReason();
		if (blockReason) {
			notifyAutoHuntBlocked(blockReason, false);
			syncToggleVisuals();
			return;
		}
		getProfile();
		const now = Date.now();
		_running = true;
		_pendingTeleportResume = null;
		_tpGraceUntil = 0;
		_tpLandedWaitUntil = 0;
		_startMap = getCurrentMapName();
		_anchorPos = {
			x: Math.round(Session.Entity.position[0]),
			y: Math.round(Session.Entity.position[1])
		};
		_lastTickPos = { x: _anchorPos.x, y: _anchorPos.y };
		_targetGid = 0;
		_targetProgress.gid = 0;
		_targetProgress.lastDamageAt = 0;
		_targetProgress.castsWithoutDmg = 0;
		_targetProgress.attacksWithoutDmg = 0;
		_targetProgress.losFailCount = 0;
		_itemPickGid = 0;
		_lastAmmoMobGid = -1;
		_lastEquippedAmmoId = getEquippedAmmoId();
		_lastAttackTargetGid = 0;
		_lowSpMeleeMode = false;
		_lastHitAt = 0;
		_lastHpObserved = getPlayerVitals().hp;
		_lastAttackAt = now;
		_lastPickAt = now;
		_lastMoveAt = now;
		_mobDeadDelayUntil = 0;
		_pickupLockUntil = 0;
		_attackLockUntil = 0;
		_shortRoamDx = 0;
		_shortRoamDy = 0;
		clearSearchPath();
		clearPendingTimers();
		_visitedSectors.clear();
		_ignoredMobs.clear();
		_ignoredLoot.clear();
		_lootAttempts.clear();

		_farmStats.startedAt = now;
		_farmStats.kills = 0;
		_farmStats.lastExp = readCurrentBaseExp();
		_farmStats.expGained = 0;

		setStatus('Searching...');
		syncToggleVisuals();

		if (_timer === null) {
			_timer = setInterval(tick, TICK_MS);
		}
		tick();
	},

	stop(preserveTeleportResume = false) {
		_running = false;
		if (!preserveTeleportResume) {
			_pendingTeleportResume = null;
			_tpGraceUntil = 0;
		}
		if (_timer !== null) {
			clearInterval(_timer);
			_timer = null;
		}
		stopAutoSpellWatch();
		clearPendingTimers();
		_targetGid = 0;
		_targetProgress.gid = 0;
		_targetProgress.lastDamageAt = 0;
		_targetProgress.castsWithoutDmg = 0;
		_targetProgress.attacksWithoutDmg = 0;
		_targetProgress.losFailCount = 0;
		_itemPickGid = 0;
		_lastAttackTargetGid = 0;
		_lowSpMeleeMode = false;
		_lastTickPos = null;
		clearSearchPath();
		setStatus('OFF');
		syncToggleVisuals();
	},

	toggle() {
		if (_running) {
			AutoHunt.stop();
		} else {
			AutoHunt.start();
		}
	},

	isRunning() {
		return _running;
	},

	getStatusText() {
		return _statusText;
	},

	debugTarget() {
		const mob = _targetGid ? EntityManager.get(_targetGid) : EntityManager.getFocusEntity();
		return {
			mobId: getMobId(mob),
			mobName: getEntityName(mob),
			dbInfo: getMobDbInfo(mob),
			parsedElement: parseMobElement(mob),
			bossClass: getMobBossClass(mob),
			weaponViewId: Session.Entity ? Session.Entity.weapon : 0,
			weaponAmmoKind: getEquippedWeaponAmmoKind(),
			equippedAmmoId: getEquippedAmmoId(),
			cachedAmmoId: _lastEquippedAmmoId,
			ammoInBag: getInventoryList()
				.map(it => ({ itid: it && it.ITID, idx: it && it.index, type: it && it.type, loc: it && it.location, meta: inferAmmoMetaFromItem(it) }))
				.filter(x => x.meta)
		};
	},

	notifyNavigationStopped() {
		_navActiveObserved = false;
		scheduleStartAfterNav();
	},

	getFarmStats() {
		const prof = getProfile();
		const elapsedSec = _farmStats.startedAt > 0 ? Math.max(1, Math.floor((Date.now() - _farmStats.startedAt) / 1000)) : 0;
		const hrs = Math.floor(elapsedSec / 3600);
		const mins = Math.floor((elapsedSec % 3600) / 60);
		const secs = elapsedSec % 60;
		const runtimeStr = hrs > 0 ? `${hrs}h ${String(mins).padStart(2, '0')}m` : `${mins}m ${String(secs).padStart(2, '0')}s`;

		const expPerHr = elapsedSec >= 10 && _farmStats.expGained > 0 ? (_farmStats.expGained * 3600) / elapsedSec : 0;

		let hpPots = 0;
		let spPots = 0;
		for (let i = 0; i < prof.potions.length; i++) {
			const p = prof.potions[i];
			if (!p || !p.itemId) continue;
			const cnt = getInventoryCountById(p.itemId);
			if (p.minHpPct > 0) hpPots += cnt;
			if (p.minSpPct > 0) spPots += cnt;
		}

		let wings = 0;
		for (let i = 0; i < FLY_WING_IDS.length; i++) {
			wings += getInventoryCountById(FLY_WING_IDS[i]);
		}

		return {
			runtimeStr,
			kills: _farmStats.kills,
			expPerHourStr: expPerHr > 0 ? `${formatCompactNum(expPerHr)}/h` : '--',
			hpPots,
			spPots,
			wings
		};
	},

	notifyManualMove() {
		if (_running) {
			_manualYieldUntil = Date.now() + 1200;
			clearSearchPath();
		}
	},

	openConfig() {
		if (!_root || (_hooks && _hooks.isEditMode && _hooks.isEditMode())) {
			return;
		}
		_configOpen = true;
		_subPicker = null;
		_root.querySelectorAll('.ahTab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === _activeTab));
		renderTabBody();
		syncToggleVisuals();
		_root.querySelector('#autoHuntOverlay')?.classList.remove('disabled');
		_hooks?.syncHostZIndex?.();
	},

	closeConfig() {
		_configOpen = false;
		_subPicker = null;
		_root?.querySelector('#autoHuntOverlay')?.classList.add('disabled');
		_hooks?.syncHostZIndex?.();
	},

	isConfigOpen() {
		return _configOpen;
	},

	destroy() {
		const player = Session.Entity;
		const isDead = !!(player && player.ACTION && player.action === player.ACTION.DIE);
		const shouldAutoResume = !!(
			_running &&
			!isDead &&
			_pendingTeleportResume &&
			Date.now() < _pendingTeleportResume.until
		);

		AutoHunt.stop(shouldAutoResume);
		AutoHunt.closeConfig();

		if (_navWatchTimer) {
			clearInterval(_navWatchTimer);
			_navWatchTimer = null;
		}
		if (_navResumeTimer) {
			clearTimeout(_navResumeTimer);
			_navResumeTimer = null;
		}
		if (_navListenerBound) {
			document.removeEventListener('roBrowserAutoWalkState', onNavAutoWalkState);
			_navListenerBound = false;
		}
		if (shouldAutoResume) {
			startTeleportResumeWatcher();
		} else if (_tpResumeWatcher) {
			clearInterval(_tpResumeWatcher);
			_tpResumeWatcher = null;
		}
	}
};

export default AutoHunt;