/**
 * UI/Components/MobileUI/AutoSupport.js
 *
 * Client-side Acolyte-Line Slave Support Engine (Ported from autobuff.cpp)
 * Features: Support-Class-Only HUD Icon, Full-Map Out-of-Range Follow (MiniMap + A*) + Portal Assist,
 * Auto-Resurrect, Auto-Heal & Buff Priorities, Offensive Debuff Assist, Auto-Potions,
 * Debuff Cure, Sit-to-Regen & Whisper/Party Commands.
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
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import SkillTargetSelection from 'UI/Components/SkillTargetSelection/SkillTargetSelection.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import AutoHunt from './AutoHunt.js';

const TICK_MS = 280;
const ITEMID_BLUE_GEMSTONE = 717;
const CURE_ITEM_PANACEA = 525;
const CURE_ITEM_GREEN_POT = 506;
const CURE_ITEM_ROYAL_JELLY = 526;
const CURE_ITEM_HOLY_WATER = 523;

// RO 8-direction vectors matching rAthena dirx/diry (0=S, 1=SW, 2=W, 3=NW, 4=N, 5=NE, 6=E, 7=SE)
const DIR_X = [0, -1, -1, -1, 0, 1, 1, 1];
const DIR_Y = [-1, -1, 0, 1, 1, 1, 0, -1];

// Strict Acolyte-line classes only (Acolyte -> Priest -> High Priest -> Arch Bishop -> Cardinal)
const SUPPORT_JOB_IDS = new Set([
	4,    // Acolyte
	8,    // Priest
	4005, // High Acolyte
	4009, // High Priest
	4027, // Baby Acolyte
	4031, // Baby Priest
	4057, // Arch Bishop
	4063, // Arch Bishop (Trans)
	4099, // Baby Arch Bishop
	4257  // Cardinal
]);

// Acolyte-line Skill IDs
const SKID_MG_SAFETYWALL = 12;
const SKID_AL_PNEUMA = 25;
const SKID_AL_HEAL = 28;
const SKID_AL_INCAGI = 29;
const SKID_AL_DECAGI = 30;
const SKID_AL_CRUCIS = 32;
const SKID_AL_ANGELUS = 33;
const SKID_AL_BLESSING = 34;
const SKID_AL_CURE = 35;
const SKID_ALL_RESURRECTION = 54;
const SKID_PR_IMPOSITIO = 66;
const SKID_PR_SUFFRAGIUM = 67;
const SKID_PR_ASPERSIO = 68;
const SKID_PR_SANCTUARY = 70;
const SKID_PR_RECOVERY = 72;
const SKID_PR_KYRIE = 73;
const SKID_PR_MAGNIFICAT = 74;
const SKID_PR_GLORIA = 75;
const SKID_PR_LEXDIVINA = 76;
const SKID_PR_LEXAETERNA = 78;
const SKID_HP_ASSUMPTIO = 361;
const SKID_AB_CLEMENTIA = 2041;
const SKID_AB_CANTO = 2042;
const SKID_AB_CHEAL = 2043;
const SKID_AB_PRAEFATIO = 2045;
const SKID_AB_RENOVATIO = 2050;
const SKID_AB_HIGHNESSHEAL = 2051;
const SKID_AB_CLEARANCE = 2052;
const SKID_AB_SECRAMENT = 2515;

const ACOLYTE_HEAL_SKILLS = new Set([
	SKID_AL_HEAL,
	SKID_PR_SANCTUARY,
	SKID_AB_CHEAL,
	SKID_AB_RENOVATIO,
	SKID_AB_HIGHNESSHEAL,
	142 // NV_FIRSTAID
]);

const ACOLYTE_BUFF_SKILLS = new Set([
	SKID_AL_BLESSING,
	SKID_AL_INCAGI,
	SKID_AL_ANGELUS,
	SKID_PR_KYRIE,
	SKID_PR_MAGNIFICAT,
	SKID_PR_GLORIA,
	SKID_PR_IMPOSITIO,
	SKID_PR_SUFFRAGIUM,
	SKID_PR_ASPERSIO,
	SKID_HP_ASSUMPTIO,
	SKID_AB_CLEMENTIA,
	SKID_AB_CANTO,
	SKID_AB_PRAEFATIO,
	SKID_AB_SECRAMENT
]);

const ACOLYTE_DEBUFF_SKILLS = new Set([
	SKID_PR_LEXAETERNA,
	SKID_PR_LEXDIVINA,
	SKID_AL_DECAGI,
	SKID_AL_CRUCIS
]);

// Party-wide AoE / self-centered skills (cast on self, hit whole party)
const PARTY_AOE_SKILLS = new Set([
	SKID_AL_ANGELUS,
	SKID_PR_MAGNIFICAT,
	SKID_PR_GLORIA,
	SKID_AB_CLEMENTIA,
	SKID_AB_CANTO,
	SKID_AB_CHEAL,
	SKID_AB_PRAEFATIO,
	SKID_AL_CRUCIS
]);

// Ground-targeted skills
const GROUND_SKILLS = new Set([
	SKID_PR_SANCTUARY,
	SKID_AL_PNEUMA,
	SKID_MG_SAFETYWALL
]);

// Skills that cannot target self (e.g. Pre-RE Suffragium)
const NO_SELF_TARGET_SKILLS = new Set([
	SKID_PR_SUFFRAGIUM
]);

function resolveSC(key, fallbackId) {
	if (SC && key && typeof SC[key] === 'number') {
		return SC[key];
	}
	return typeof fallbackId === 'number' ? fallbackId : -1;
}

const SC_IDS = {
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

const SKILL_TO_SC = {
	[SKID_AL_INCAGI]: resolveSC('INC_AGI', 12),
	[SKID_AL_ANGELUS]: resolveSC('ANGELUS', 9),
	[SKID_AL_BLESSING]: resolveSC('BLESSING', 10),
	[SKID_PR_IMPOSITIO]: resolveSC('IMPOSITIO', 15),
	[SKID_PR_SUFFRAGIUM]: resolveSC('SUFFRAGIUM', 16),
	[SKID_PR_ASPERSIO]: resolveSC('ASPERSIO', 17),
	[SKID_PR_KYRIE]: resolveSC('KYRIE', 19),
	[SKID_PR_MAGNIFICAT]: resolveSC('MAGNIFICAT', 20),
	[SKID_PR_GLORIA]: resolveSC('GLORIA', 21),
	[SKID_HP_ASSUMPTIO]: resolveSC('ASSUMPTIO', 110),
	[SKID_AB_CLEMENTIA]: resolveSC('BLESSING', 10),
	[SKID_AB_CANTO]: resolveSC('INC_AGI', 12),
	[SKID_AB_PRAEFATIO]: resolveSC('KYRIE', 19),
	[SKID_AB_RENOVATIO]: resolveSC('RENOVATIO', 351),
	[SKID_AB_SECRAMENT]: resolveSC('SECRAMENT', 355)
};

// Default RO buff durations in seconds (used to track recast timers on party members)
function estimateBuffDurationSec(skid, lv) {
	const l = Math.max(1, Number(lv) || 1);
	switch (Number(skid)) {
		case SKID_AL_BLESSING:
		case SKID_AL_INCAGI:
			return Math.max(45, (40 + l * 20) - 12);
		case SKID_AB_CLEMENTIA:
		case SKID_AB_CANTO:
			return Math.max(100, (60 + l * 60) - 12);
		case SKID_PR_KYRIE:
		case SKID_AB_PRAEFATIO:
			return 105;
		case SKID_PR_MAGNIFICAT:
			return Math.max(25, (15 + l * 15) - 6);
		case SKID_PR_GLORIA:
			return Math.max(12, (5 + l * 5) - 3);
		case SKID_AL_ANGELUS:
			return Math.max(25, (l * 30) - 8);
		case SKID_PR_IMPOSITIO:
			return 55;
		case SKID_PR_SUFFRAGIUM:
			return Math.max(10, 40 - l * 10);
		case SKID_PR_ASPERSIO:
			return Math.max(45, (30 + l * 30) - 10);
		case SKID_HP_ASSUMPTIO:
			return Math.max(35, (20 + l * 20) - 8);
		case SKID_AB_RENOVATIO:
			return 80;
		case SKID_AB_SECRAMENT:
			return Math.max(50, (30 + l * 30) - 10);
		default:
			return 90;
	}
}

// Target priority enum matching autobuff.cpp
const TARGET_PRIO = {
	ALL: 0,
	FOLLOWED: 1,
	LEADER: 2,
	SELF: 3,
	OTHERS: 4
};

const TARGET_PRIO_LABELS = {
	0: 'All',
	1: 'Followed',
	2: 'Leader',
	3: 'Self',
	4: 'Others'
};

// Chat command permission modes matching autobuff.cpp
const PM_MODE = {
	DISABLED: 0,
	LEADER: 1,
	PARTY: 2
};

const DEFAULT_PROFILE = {
	followMode: 'leader', // 'leader' | 'stay' | '<characterName>'
	followDist: 2,
	autoEnterPortal: true,
	tpMasterMode: 2, // 0 = Off, 1 = Same Map (>14 cells / off-screen), 2 = Same Map & Different Map
	tpMasterDelaySec: 2, // Seconds off-screen / >14 cells before warping to master
	tpMasterCmd: '@followtp', // Companion rAthena bindatcmd (npc_followtp.txt)
	autoResurrect: true,
	resRequireGem: true,
	priorizeBuff: false, // false = Heal First, true = Buff First
	disableWhenAlone: true,
	stopOnMapChange: false,
	partyWarnings: true,
	pmMode: PM_MODE.PARTY,

	healSkills: [], // [{ skid, level, name, resName, minHpPct, priority, cooldownMs }]
	buffSkills: [], // [{ skid, level, name, resName, priority, recastSec }]
	debuffSkills: [], // [{ skid, level, name, resName, cooldownMs }]
	potions: [], // [{ itemId, name, minHpPct, minSpPct, cooldownMs }]

	autoCureDebuffs: true,
	sitRegenEnabled: true,
	sitMinHp: 45,
	sitMaxHp: 90,
	sitMinSp: 30,
	sitMaxSp: 85
};

const _store = Preferences.get('AutoSupportProfiles', { profiles: {} }, 1.0);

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
	['healSkills', 'buffSkills', 'debuffSkills', 'potions'].forEach(arrKey => {
		if (!Array.isArray(p[arrKey])) {
			p[arrKey] = [];
		}
	});
	return p;
}

function saveProfile() {
	_store.save();
}

let _root = null;
let _hooks = null;
let _running = false;
let _pausedByCmd = false;
let _stayByCmd = false;
let _timer = null;
let _statusText = 'OFF';
let _activeTab = 'follow';
let _configOpen = false;
let _subPicker = null; // { purpose, tab, search, showAll }
let _escHandler = null;
let _lastRenderedTab = 'follow';
let _wasSubPicker = false;

let _startMap = '';
let _lastHitAt = 0;
let _lastHpObserved = -1;
let _lastMoveAt = 0;
let _lastWalkDest = null; // { x, y, at } — mirrors autobuff.cpp ud->to_x / ud->to_y
let _lastSitToggleAt = 0;
let _lastDebuffCureAt = 0;
let _globalSkillCdUntil = 0;
let _manualYieldUntil = 0;
let _lastFollowSeen = null; // { map, x, y, at }
let _masterLostSince = 0;
let _lastMasterTpAt = 0;
let _masterTpGraceUntil = 0;
let _pendingResumeMap = null;
let _resumeWatcher = null;
let _jobWatchTimer = null;

// Live off-screen party coordinate cache (captured from MiniMap.addPartyMemberMark)
let _partyCoordsMap = '';
const _partyCoords = new Map(); // aid -> { x, y, map, at }

// Long-distance follow path state (full-map A*)
let _followPath = [];
let _followPathIdx = 0;
let _followPathDest = null;
let _followSentDest = null;
let _followLastCell = null;
let _followLastStepSentAt = 0;
let _usingLongFollow = false;

const _skillCooldowns = new Map();
const _potionCooldowns = new Map();
const _targetBuffTimers = new Map(); // `${gid}:${skid}` -> expiresAt
const _memberDeadState = new Map(); // gid -> boolean
const _debuffMobTimers = new Map(); // `${mobGid}:${skid}` -> expiresAt
const _partyMsgThrottle = new Map(); // key -> nextAllowedAt
const _cmdQueue = [];

/* =========================================================================
 * Self-Contained Dark-Glass + Gold Styles (Injected into MobileUI ShadowRoot)
 * ========================================================================= */

const AS_STYLES = `
#autoSupportButton.as-hud-btn {
	appearance: none;
	-webkit-appearance: none;
	height: 28px;
	padding: 0 9px;
	border-radius: 8px;
	border: 1px solid rgba(56, 189, 248, 0.45);
	background: rgba(240, 249, 255, 0.83);
	color: #0369a1;
	font-family: 'Inter', 'Segoe UI', sans-serif;
	font-size: 11px;
	font-weight: 800;
	letter-spacing: 0.4px;
	cursor: pointer;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 4px;
	box-shadow: 0 3px 10px rgba(8, 47, 73, 0.16);
	pointer-events: auto;
	touch-action: manipulation;
	transition: all 0.14s ease;
}
#autoSupportButton.as-hud-btn.active {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #7dd3fc;
	color: #ffffff;
	box-shadow: 0 0 12px rgba(56, 189, 248, 0.65);
}
#autoSupportBadge.as-badge {
	position: fixed;
	top: 42px;
	left: 50%;
	transform: translateX(-50%);
	z-index: 95;
	display: inline-flex;
	align-items: center;
	gap: 7px;
	padding: 4px 12px;
	border-radius: 999px;
	background: rgba(252, 254, 255, 0.84);
	border: 1px solid rgba(56, 189, 248, 0.65);
	color: #0369a1;
	font-family: 'Inter', 'Segoe UI', sans-serif;
	font-size: 11.5px;
	font-weight: 700;
	box-shadow: 0 4px 14px rgba(8, 47, 73, 0.18);
	cursor: pointer;
	white-space: nowrap;
	pointer-events: auto;
}
#autoSupportBadge.as-badge.disabled {
	display: none !important;
}
#autoSupportBadge .as-badge-dot {
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: #38bdf8;
	box-shadow: 0 0 8px #38bdf8;
	flex-shrink: 0;
}

#autoSupportOverlay.as-overlay {
	position: fixed;
	inset: 0;
	z-index: 1050;
	pointer-events: auto;
	background: rgba(8, 47, 73, 0.49);
	backdrop-filter: none;
	-webkit-backdrop-filter: none;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 10px;
	font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
	box-sizing: border-box;
	user-select: none;
	-webkit-user-select: none;
}
#autoSupportOverlay.as-overlay.disabled {
	display: none !important;
}
#autoSupportOverlay *,
#autoSupportOverlay *::before,
#autoSupportOverlay *::after {
	box-sizing: border-box;
}
.as-modal {
	width: 440px;
	max-width: 100%;
	max-height: 88vh;
	display: flex;
	flex-direction: column;
	border-radius: 14px;
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.85) 0%, rgba(232, 246, 255, 0.83) 100%);
	border: 1px solid rgba(14, 165, 233, 0.53);
	box-shadow: 0 18px 46px rgba(8, 47, 73, 0.24);
	color: #082f49;
	overflow: hidden;
}
.as-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 11px 13px;
	background: rgba(252, 254, 255, 0.84);
	border-bottom: 1px solid rgba(14, 165, 233, 0.35);
}
.as-title-wrap {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
}
.as-title-dot {
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: #38bdf8;
	box-shadow: 0 0 8px rgba(56, 189, 248, 0.85);
	flex-shrink: 0;
}
.as-title {
	font-size: 13.5px;
	font-weight: 800;
	color: #0369a1;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.as-close-btn {
	appearance: none;
	width: 26px;
	height: 26px;
	border-radius: 7px;
	border: 1px solid rgba(248, 113, 113, 0.35);
	background: rgba(239, 68, 68, 0.14);
	color: #dc2626;
	font-size: 16px;
	font-weight: 700;
	line-height: 1;
	cursor: pointer;
	display: flex;
	align-items: center;
	justify-content: center;
}
.as-tabs {
	display: grid;
	grid-template-columns: repeat(4, 1fr);
	gap: 5px;
	padding: 8px 10px 7px;
	background: rgba(224, 242, 254, 0.82);
	border-bottom: 1px solid rgba(14, 165, 233, 0.28);
}
.as-tab {
	appearance: none;
	height: 30px;
	border-radius: 8px;
	border: 1px solid rgba(14, 165, 233, 0.34);
	background: rgba(224, 242, 254, 0.82);
	color: #3b6380;
	font-family: inherit;
	font-size: 11px;
	font-weight: 700;
	cursor: pointer;
	touch-action: manipulation;
}
.as-tab.is-active {
	background: rgba(56, 189, 248, 0.2);
	border-color: rgba(56, 189, 248, 0.72);
	color: #0369a1;
}
.as-body {
	flex: 1;
	overflow-y: auto;
	padding: 10px 11px;
	display: flex;
	flex-direction: column;
	gap: 8px;
	overscroll-behavior: contain;
	scrollbar-width: thin;
	scrollbar-color: rgba(14, 165, 233, 0.50) transparent;
}
.as-footer {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 9px 11px 11px;
	background: rgba(240, 249, 255, 0.83);
	border-top: 1px solid rgba(14, 165, 233, 0.35);
}
.as-start-btn {
	appearance: none;
	flex: 1;
	height: 34px;
	border-radius: 9px;
	border: 1px solid rgba(56, 189, 248, 0.72);
	background: linear-gradient(180deg, rgba(14, 165, 233, 0.32) 0%, rgba(2, 132, 199, 0.32) 100%);
	color: #0369a1;
	font-family: inherit;
	font-size: 12.5px;
	font-weight: 800;
	cursor: pointer;
	touch-action: manipulation;
}
.as-start-btn.is-running {
	border-color: rgba(248, 113, 113, 0.75);
	background: rgba(239, 68, 68, 0.18);
	color: #dc2626;
}
.as-autofill-btn {
	appearance: none;
	height: 34px;
	padding: 0 11px;
	border-radius: 9px;
	border: 1px solid rgba(14, 165, 233, 0.80);
	background: rgba(14, 165, 233, 0.18);
	color: #0369a1;
	font-family: inherit;
	font-size: 11.5px;
	font-weight: 700;
	cursor: pointer;
	white-space: nowrap;
	touch-action: manipulation;
}
.as-card {
	display: flex;
	flex-direction: column;
	gap: 7px;
	padding: 8px 9px;
	border-radius: 10px;
	background: rgba(240, 249, 255, 0.83);
	border: 1px solid rgba(14, 165, 233, 0.30);
}
.as-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-height: 26px;
}
.as-label {
	font-size: 11.5px;
	font-weight: 700;
	color: #082f49;
}
.as-sub {
	font-size: 10px;
	font-weight: 600;
	color: #3b6380;
}
.as-chip-row {
	display: flex;
	flex-wrap: wrap;
	gap: 5px;
}
.as-chip-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
	gap: 5px;
	width: 100%;
}
.as-chip {
	appearance: none;
	height: 27px;
	padding: 0 9px;
	border-radius: 7px;
	border: 1px solid rgba(14, 165, 233, 0.40);
	background: rgba(224, 242, 254, 0.82);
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
}
.as-chip.is-on {
	background: rgba(56, 189, 248, 0.24);
	border-color: rgba(56, 189, 248, 0.8);
	color: #0369a1;
}
.as-chip.is-gold.is-on {
	background: rgba(14, 165, 233, 0.24);
	border-color: rgba(14, 165, 233, 0.88);
	color: #0369a1;
}
.as-switch {
	position: relative;
	display: inline-block;
	width: 38px;
	height: 21px;
	flex-shrink: 0;
}
.as-switch input {
	opacity: 0;
	width: 0;
	height: 0;
}
.as-switch span {
	position: absolute;
	inset: 0;
	border-radius: 999px;
	background: rgba(224, 242, 254, 0.82);
	border: 1px solid rgba(14, 165, 233, 0.47);
	cursor: pointer;
	transition: 0.15s ease;
}
.as-switch span::before {
	content: '';
	position: absolute;
	width: 15px;
	height: 15px;
	left: 2px;
	top: 2px;
	border-radius: 50%;
	background: #bae6fd;
	transition: 0.15s ease;
}
.as-switch input:checked + span {
	background: rgba(56, 189, 248, 0.55);
	border-color: #7dd3fc;
}
.as-switch input:checked + span::before {
	transform: translateX(17px);
	background: #ffffff;
}
.as-stepper {
	display: inline-flex;
	align-items: center;
	gap: 4px;
	padding: 2px 3px;
	border-radius: 8px;
	background: rgba(252, 254, 255, 0.84);
	border: 1px solid rgba(14, 165, 233, 0.38);
}
.as-step-btn {
	appearance: none;
	width: 24px;
	height: 24px;
	padding: 0;
	border-radius: 6px;
	border: 1px solid rgba(14, 165, 233, 0.40);
	background: rgba(224, 242, 254, 0.82);
	color: #082f49;
	font-size: 14px;
	font-weight: 800;
	line-height: 1;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
	touch-action: manipulation;
}
.as-step-val {
	min-width: 36px;
	text-align: center;
	font-size: 11.5px;
	font-weight: 800;
	color: #0284c7;
	font-variant-numeric: tabular-nums;
}
.as-slot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 7px 8px;
	border-radius: 9px;
	background: rgba(224, 242, 254, 0.82);
	border: 1px solid rgba(14, 165, 233, 0.30);
}
.as-slot-main {
	flex: 1;
	min-width: 0;
	display: flex;
	flex-direction: column;
	gap: 5px;
}
.as-slot-title {
	font-size: 11.5px;
	font-weight: 700;
	color: #082f49;
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
}
.as-slot-ctrls {
	display: flex;
	align-items: center;
	gap: 6px;
	flex-wrap: wrap;
}
.as-tag {
	font-size: 9.5px;
	font-weight: 800;
	padding: 1px 6px;
	border-radius: 999px;
	background: rgba(14, 165, 233, 0.18);
	border: 1px solid rgba(14, 165, 233, 0.60);
	color: #0369a1;
}
.as-stock {
	font-size: 9.5px;
	font-weight: 800;
	padding: 1px 6px;
	border-radius: 999px;
	background: rgba(34, 197, 94, 0.18);
	border: 1px solid rgba(34, 197, 94, 0.42);
	color: #047857;
}
.as-stock.is-empty {
	background: rgba(239, 68, 68, 0.18);
	border-color: rgba(248, 113, 113, 0.55);
	color: #dc2626;
}
.as-del-btn {
	appearance: none;
	width: 24px;
	height: 24px;
	border-radius: 7px;
	border: 1px solid rgba(248, 113, 113, 0.35);
	background: rgba(239, 68, 68, 0.14);
	color: #dc2626;
	font-size: 14px;
	font-weight: 800;
	cursor: pointer;
	flex-shrink: 0;
}
.as-mini-btn {
	appearance: none;
	height: 25px;
	padding: 0 9px;
	border-radius: 7px;
	border: 1px solid rgba(14, 165, 233, 0.70);
	background: rgba(14, 165, 233, 0.16);
	color: #0369a1;
	font-family: inherit;
	font-size: 10.5px;
	font-weight: 700;
	cursor: pointer;
	touch-action: manipulation;
}
.as-seg {
	display: inline-flex;
	padding: 2px;
	border-radius: 7px;
	background: rgba(252, 254, 255, 0.84);
	border: 1px solid rgba(14, 165, 233, 0.34);
	gap: 2px;
}
.as-seg button {
	appearance: none;
	height: 21px;
	padding: 0 6px;
	border-radius: 5px;
	border: none;
	background: transparent;
	color: #3b6380;
	font-family: inherit;
	font-size: 10px;
	font-weight: 700;
	cursor: pointer;
}
.as-seg button.is-on {
	background: rgba(14, 165, 233, 0.25);
	color: #0369a1;
}
.as-sit-grid {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 6px;
}
.as-sit-cell {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 4px;
	padding: 4px 6px;
	border-radius: 8px;
	background: rgba(240, 249, 255, 0.83);
	border: 1px solid rgba(14, 165, 233, 0.28);
	font-size: 10.5px;
	font-weight: 600;
	color: #0c4a6e;
}
.as-empty {
	padding: 12px;
	text-align: center;
	font-size: 11px;
	color: #3b6380;
}
.as-pick-head {
	display: flex;
	align-items: center;
	gap: 6px;
}
.as-search {
	flex: 1;
	height: 29px;
	padding: 0 9px;
	border-radius: 7px;
	border: 1px solid rgba(14, 165, 233, 0.42);
	background: rgba(252, 254, 255, 0.84);
	color: #082f49;
	font-family: inherit;
	font-size: 11.5px;
	outline: none;
}
.as-pick-grid {
	display: flex;
	flex-direction: column;
	gap: 6px;
}
.as-pick-card {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 7px 8px;
	border-radius: 9px;
	background: rgba(224, 242, 254, 0.82);
	border: 1px solid rgba(14, 165, 233, 0.32);
	cursor: pointer;
}
.as-pick-icon {
	width: 28px;
	height: 28px;
	border-radius: 6px;
	background: rgba(252, 254, 255, 0.84);
	background-repeat: no-repeat;
	background-position: center;
	background-size: contain;
	flex-shrink: 0;
}
.as-pick-info {
	flex: 1;
	min-width: 0;
}
.as-pick-name {
	font-size: 11.5px;
	font-weight: 700;
	color: #082f49;
}
.as-pick-sub {
	font-size: 10px;
	color: #3b6380;
}
.as-cmd-list {
	font-size: 10.5px;
	color: #0c4a6e;
	line-height: 1.55;
}
.as-cmd-list code {
	color: #0284c7;
	background: rgba(252, 254, 255, 0.84);
	padding: 1px 5px;
	border-radius: 4px;
	font-family: monospace;
	font-size: 10px;
}


/* MobileRAGNAPH Light-Blue & White AutoSupport Polish */
#autoSupportButton.as-hud-btn {
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.85), rgba(224, 242, 254, 0.82));
	border: 1.5px solid #38bdf8;
	color: #0369a1;
	height: 30px;
	font-size: 11.5px;
}
#autoSupportButton.as-hud-btn.active {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #ffffff;
	color: #ffffff;
}
#autoSupportBadge.as-badge {
	background: linear-gradient(180deg, rgba(255, 255, 255, 0.85), rgba(224, 242, 254, 0.82));
	border: 1.5px solid #0ea5e9;
	color: #082f49;
	font-size: 12px;
}
.as-start-btn {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #0284c7;
	color: #ffffff;
	height: 38px;
	font-size: 13.5px;
}
.as-start-btn.is-running {
	background: linear-gradient(180deg, #f87171 0%, #dc2626 100%);
	border-color: #dc2626;
	color: #ffffff;
}
.as-tab, .as-chip { font-size: 12px; min-height: 32px; }
.as-tab.is-active, .as-chip.is-on {
	background: linear-gradient(180deg, #38bdf8 0%, #0284c7 100%);
	border-color: #0284c7;
	color: #ffffff;
}
.as-label, .as-slot-title, .as-pick-name { font-size: 12.5px; color: #082f49; }
.as-step-val { color: #0284c7; font-size: 12.5px; }
`;

/* =========================================================================
 * Full-Map A* Catch-Up, MiniMap Party Coords Hook & Support-Class Gate
 * ========================================================================= */

const AS_ASTAR_DX = [-1, -1, 0, 1, 1, 1, 0, -1];
const AS_ASTAR_DY = [0, -1, -1, -1, 0, 1, 1, 1];
const AS_ASTAR_CT = [10, 14, 10, 14, 10, 14, 10, 14];

const _asAstar = {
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

function clearFollowPath() {
	_followPath = [];
	_followPathIdx = 0;
	_followPathDest = null;
	_followSentDest = null;
	_followLastCell = null;
	_usingLongFollow = false;
}

function isCellWalkableAs(x, y, xs, ys) {
	if (x < 0 || y < 0 || x >= xs || y >= ys) return false;
	return (Altitude.getCellType(x, y) & Altitude.TYPE.WALKABLE) !== 0;
}

function findNearestWalkableCell(tx, ty, xs, ys) {
	if (isCellWalkableAs(tx, ty, xs, ys)) return { x: tx, y: ty };
	for (let r = 1; r <= 3; r++) {
		for (let dx = -r; dx <= r; dx++) {
			for (let dy = -r; dy <= r; dy++) {
				if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
				if (isCellWalkableAs(tx + dx, ty + dy, xs, ys)) {
					return { x: tx + dx, y: ty + dy };
				}
			}
		}
	}
	return null;
}

function computeFollowAstarPath(startX, startY, targetX, targetY) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) return null;

	startX |= 0;
	startY |= 0;
	const dest = findNearestWalkableCell(targetX | 0, targetY | 0, xs, ys);
	if (!dest) return null;
	targetX = dest.x;
	targetY = dest.y;

	if (startX === targetX && startY === targetY) return null;
	if (!isCellWalkableAs(startX, startY, xs, ys)) return null;

	const N = xs * ys;
	_asAstar.ensure(N);
	const C = _asAstar;
	const epoch = C.epoch;

	const startI = startY * xs + startX;
	const targetI = targetY * xs + targetX;
	const heapIdx = [];
	const heapF = [];

	const octile = (x, y) => {
		const dx = x > targetX ? x - targetX : targetX - x;
		const dy = y > targetY ? y - targetY : targetY - y;
		const m = dx < dy ? dx : dy;
		return (dx + dy - m) * 10 + m * 14;
	};

	const siftUp = i => {
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (heapF[p] <= heapF[i]) break;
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
			if (l >= sz) break;
			let m = l;
			const r = l + 1;
			if (r < sz && heapF[r] < heapF[l]) m = r;
			if (heapF[m] >= heapF[i]) break;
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
		const f = newG * 32 + octile(nx, ny) * 36;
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

	const maxIters = Math.min(N, 26000);
	let iters = 0;

	while (heapIdx.length > 0 && iters++ < maxIters) {
		const curIdx = popMin();
		C.closed[curIdx] = epoch;
		if (curIdx === targetI) break;

		const cx = curIdx % xs;
		const cy = (curIdx / xs) | 0;
		const baseG = C.gscore[curIdx];

		for (let dir = 0; dir < 8; dir++) {
			const nx = cx + AS_ASTAR_DX[dir];
			const ny = cy + AS_ASTAR_DY[dir];
			if (!isCellWalkableAs(nx, ny, xs, ys)) continue;
			if (AS_ASTAR_DX[dir] && AS_ASTAR_DY[dir]) {
				if (
					!isCellWalkableAs(cx + AS_ASTAR_DX[dir], cy, xs, ys) ||
					!isCellWalkableAs(cx, cy + AS_ASTAR_DY[dir], xs, ys)
				) {
					continue;
				}
			}
			const nIdx = ny * xs + nx;
			if (C.closed[nIdx] === epoch) continue;

			const candG = baseG + AS_ASTAR_CT[dir];
			const prevG = C.stamp[nIdx] === epoch ? C.gscore[nIdx] : 0xffffffff;
			if (candG < prevG) {
				C.parent[nIdx] = curIdx;
				C.stamp[nIdx] = epoch;
				C.gscore[nIdx] = candG;
				pushOrDecrease(nIdx, candG, nx, ny);
			}
		}
	}

	if (C.stamp[targetI] !== epoch) return null;

	const path = [];
	let idx = targetI;
	let guard = 0;
	while (idx !== startI && idx >= 0 && idx < N && guard++ < N) {
		path.push({ x: idx % xs, y: (idx / xs) | 0 });
		idx = C.parent[idx];
	}
	if (idx !== startI) return null;
	path.push({ x: startX, y: startY });
	path.reverse();
	return path;
}

function hookMiniMapPartyMarks() {
	const names = ['MiniMap', 'MiniMapV2', 'MiniMapV1', 'MiniMapV0'];
	for (let i = 0; i < names.length; i++) {
		const raw = safeGetComponent(names[i]);
		const targets = [raw, unwrapUI(raw)].filter(Boolean);
		for (let t = 0; t < targets.length; t++) {
			const mm = targets[t];
			if (typeof mm.addPartyMemberMark === 'function' && !mm.addPartyMemberMark.__asWrapped) {
				const origAdd = mm.addPartyMemberMark;
				const wrappedAdd = function (key, x, y) {
					const curMap = getCurrentMapName();
					if (curMap && curMap !== _partyCoordsMap) {
						_partyCoords.clear();
						clearFollowPath();
						_partyCoordsMap = curMap;
					}
					const aid = Number(key);
					const nx = Math.round(Number(x));
					const ny = Math.round(Number(y));
					if (aid > 0 && Number.isFinite(nx) && Number.isFinite(ny)) {
						_partyCoords.set(aid, { x: nx, y: ny, map: curMap, at: Date.now() });
					}
					return origAdd.apply(this, arguments);
				};
				wrappedAdd.__asWrapped = true;
				mm.addPartyMemberMark = wrappedAdd;
			}
			if (typeof mm.removePartyMemberMark === 'function' && !mm.removePartyMemberMark.__asWrapped) {
				const origRem = mm.removePartyMemberMark;
				const wrappedRem = function (key) {
					_partyCoords.delete(Number(key));
					return origRem.apply(this, arguments);
				};
				wrappedRem.__asWrapped = true;
				mm.removePartyMemberMark = wrappedRem;
			}
		}
	}
}

function getLivePartyCoord(aid, now) {
	const curMap = getCurrentMapName();
	if (curMap && curMap !== _partyCoordsMap) {
		_partyCoords.clear();
		clearFollowPath();
		_partyCoordsMap = curMap;
	}
	const entry = _partyCoords.get(Number(aid));
	if (!entry || entry.map !== curMap || now - entry.at > 20000) {
		return null;
	}
	return entry;
}

function isSupportClass() {
	const entity = Session.Entity;
	const jobId =
		(entity && (Number(entity.job) || Number(entity._job))) ||
		(Session.Character && Number(Session.Character.job)) ||
		0;

	if (jobId > 0) {
		return SUPPORT_JOB_IDS.has(jobId);
	}

	const basic = getBasicInfoUI();
	const bRoot = basic && (typeof basic.getRoot === 'function' ? basic.getRoot() : basic._shadow || basic._host);
	const jobTxt = String(bRoot?.querySelector('.job, .job_name, .jobname')?.textContent || '');
	return /\b(acolyte|priest|high\s*priest|arch\s*bishop|cardinal)\b/i.test(jobTxt);
}

function syncSupportClassVisibility() {
	if (!_root) return;
	const allowed = !!(Session.Playing && isSupportClass());
	const btn = _root.querySelector('#autoSupportButton');
	if (btn) {
		btn.style.display = allowed ? '' : 'none';
	}
	if (!allowed) {
		if (_running) AutoSupport.stop();
		if (_configOpen) AutoSupport.closeConfig();
	}
}

/* =========================================================================
 * Core Helpers, Vitals, Party Discovery, Skills & Packets
 * ========================================================================= */

function escapeHtml(str) {
	return String(str || '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function setStatus(text) {
	if (_statusText === text) return;
	_statusText = text;
	if (!_root) return;
	const el = _root.querySelector('#autoSupportBadgeText');
	if (el) el.textContent = text;
}

function getCurrentMapName() {
	return String((MapRenderer && MapRenderer.currentMap) || '')
		.replace(/\.(gat|rsw)$/i, '')
		.toLowerCase();
}

function isRestrictedPvpMap(mapName) {
	return /^(prtg_cas|payg_cas|gefg_cas|aldeg_cas|arug_cas|schg_cas|te_prtcas|te_aldecas|bat_|pvp_)/i.test(
		String(mapName || '')
	);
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

function unwrapUI(comp) {
	if (!comp) return null;
	return typeof comp.getUI === 'function' ? comp.getUI() || comp : comp;
}

function getBasicInfoUI() {
	return unwrapUI(safeGetComponent('BasicInfo'));
}

function getInventoryUI() {
	return unwrapUI(safeGetComponent('Inventory'));
}

function getPartyFriendsUI() {
	return (
		unwrapUI(safeGetComponent('PartyFriends')) ||
		unwrapUI(safeGetComponent('PartyFriendsV1')) ||
		unwrapUI(safeGetComponent('PartyFriendsV0'))
	);
}

function getSkillListComp() {
	return (
		safeGetComponent('SkillList') ||
		safeGetComponent('SkillListV0') ||
		safeGetComponent('SkillListMER')
	);
}

function getInventoryList() {
	const inv = getInventoryUI();
	return inv && Array.isArray(inv.list) ? inv.list : [];
}

function getInventoryCountById(itid) {
	const targetId = Number(itid);
	if (!targetId) return 0;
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
	if (!targetId) return null;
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
	let pkt = null;
	if (PACKETVER.value >= 20080102 && PACKET.CZ && PACKET.CZ.USE_ITEM2) {
		pkt = new PACKET.CZ.USE_ITEM2();
	} else if (PACKET.CZ && PACKET.CZ.USE_ITEM) {
		pkt = new PACKET.CZ.USE_ITEM();
	}
	if (!pkt) return false;
	pkt.index = item.index;
	pkt.AID = (Session.Entity && Session.Entity.GID) || Session.AID;
	Network.sendPacket(pkt);
	return true;
}

function sendPartyWarning(key, text, cooldownSec = 90) {
	if (!getProfile().partyWarnings) return;
	const now = Date.now();
	const nextAllowed = _partyMsgThrottle.get(key) || 0;
	if (now < nextAllowed) return;
	_partyMsgThrottle.set(key, now + cooldownSec * 1000);

	if (PACKET.CZ && PACKET.CZ.REQUEST_CHAT_PARTY) {
		try {
			const pkt = new PACKET.CZ.REQUEST_CHAT_PARTY();
			const myName = getCharacterKey();
			pkt.msg = `${myName} : ${text}`;
			Network.sendPacket(pkt);
		} catch (_e) {}
	}
}

function sendChatCommand(cmdText) {
	const clean = String(cmdText || '').trim();
	if (!clean) return false;

	if (PACKET.CZ && PACKET.CZ.REQUEST_CHAT) {
		try {
			const pkt = new PACKET.CZ.REQUEST_CHAT();
			const myName = getCharacterKey();
			pkt.msg = `${myName} : ${clean}`;
			Network.sendPacket(pkt);
			return true;
		} catch (_e) {}
	}

	if (ChatBox && typeof ChatBox.onRequestTalk === 'function') {
		try {
			ChatBox.onRequestTalk('', clean, 0);
			return true;
		} catch (_e) {}
	}
	return false;
}

function getPlayerVitals() {
	const life = Session.Entity && Session.Entity.life;
	let hp = life && typeof life.hp === 'number' && life.hp >= 0 ? life.hp : -1;
	let hpMax = life && typeof life.hp_max === 'number' && life.hp_max > 0 ? life.hp_max : -1;
	let sp = life && typeof life.sp === 'number' && life.sp >= 0 ? life.sp : -1;
	let spMax = life && typeof life.sp_max === 'number' && life.sp_max > 0 ? life.sp_max : -1;

	if (hpMax <= 0 || spMax <= 0) {
		const basic = getBasicInfoUI();
		if (basic) {
			if (hpMax <= 0 && typeof basic.hp_max === 'number' && basic.hp_max > 0) {
				hp = Number(basic.hp) || 0;
				hpMax = basic.hp_max;
			}
			if (spMax <= 0 && typeof basic.sp_max === 'number' && basic.sp_max > 0) {
				sp = Number(basic.sp) || 0;
				spMax = basic.sp_max;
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
		if (!src) continue;
		if (typeof src.getSkillById === 'function') {
			sk = src.getSkillById(skid);
			if (sk) break;
		}
		if (Array.isArray(src.list)) {
			sk = src.list.find(s => s && Number(s.SKID) === Number(skid)) || null;
			if (sk) break;
		}
	}

	const level = sk ? Number(sk.level) || 0 : 0;
	const type = sk && typeof sk.type === 'number' ? sk.type : 16;
	const range =
		(sk && (sk.attackRange > 0 ? sk.attackRange : sk.range > 0 ? sk.range : 0)) ||
		(PARTY_AOE_SKILLS.has(Number(skid)) ? 10 : 9);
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

function hasBodyState(entity, stateVal) {
	if (!entity) return false;
	const s = typeof entity._bodyState === 'number' ? entity._bodyState : Number(entity.bodyState) || 0;
	return s === stateVal;
}

function hasHealthState(entity, mask) {
	if (!entity) return false;
	const s = typeof entity._healthState === 'number' ? entity._healthState : Number(entity.healthState) || 0;
	return (s & mask) !== 0;
}

function isSkillCastBlocked() {
	const player = Session.Entity;
	if (!player) return true;
	if (player.ACTION && (player.action === player.ACTION.SIT || player.action === player.ACTION.DIE)) {
		return true;
	}
	if (player.cast && player.cast.display) return true;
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
		hasStatusSafe(SC_IDS.SILENCE, 100)
	);
}

function isOverweight(thresholdPct = 50) {
	if (thresholdPct >= 90 && hasStatusSafe(SC_IDS.WEIGHT90, 0)) return true;
	if (thresholdPct >= 50 && (hasStatusSafe(SC_IDS.WEIGHT50, 0) || hasStatusSafe(SC_IDS.WEIGHT90, 0))) {
		return true;
	}
	const basic = getBasicInfoUI();
	if (basic && basic.max_weight > 0 && basic.weight >= 0) {
		return (basic.weight * 100) / basic.max_weight >= thresholdPct;
	}
	return false;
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

function chebDist(a, b) {
	return Math.max(
		Math.abs(Math.round(a.position[0]) - Math.round(b.position[0])),
		Math.abs(Math.round(a.position[1]) - Math.round(b.position[1]))
	);
}

function isCellShootableFast(x, y, xs, ys) {
	if (x < 0 || y < 0 || x >= xs || y >= ys) return false;
	const type = Altitude.getCellType(x, y);
	const mask = Altitude.TYPE.WALKABLE | (Altitude.TYPE.SNIPABLE || 0);
	return (type & mask) !== 0;
}

function isRangedLosClear(x0, y0, x1, y1) {
	const xs = Altitude.width | 0;
	const ys = Altitude.height | 0;
	if (xs <= 0 || ys <= 0) return true;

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
			if (!isCellShootableFast(x, y, xs, ys)) return false;
		}
		if (x === tx && y === ty) return true;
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

function sendMoveTo(x, y) {
	const dx = Math.floor(Number(x));
	const dy = Math.floor(Number(y));
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || dx < 0 || dy < 0) return false;

	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_MOVE2
			? new PACKET.CZ.REQUEST_MOVE2()
			: new PACKET.CZ.REQUEST_MOVE();
	pkt.dest[0] = dx;
	pkt.dest[1] = dy;
	Network.sendPacket(pkt);
	const now = Date.now();
	_lastMoveAt = now;
	_lastWalkDest = { x: dx, y: dy, at: now };
	return true;
}

/**
 * Smooth walk helper ported from autobuff.cpp ab_walk():
 * Avoids interrupting an active walk when the destination is within 2 cells of
 * the current walk target, eliminating 500ms step-reset stutter.
 */
function abWalkTo(x, y, now, minIntervalMs = 400) {
	const player = Session.Entity;
	if (!player) return false;

	const dx = Math.floor(Number(x));
	const dy = Math.floor(Number(y));
	if (!Number.isFinite(dx) || !Number.isFinite(dy) || dx < 0 || dy < 0) return false;

	const px = Math.round(player.position[0]);
	const py = Math.round(player.position[1]);
	if (px === dx && py === dy) return false;

	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);
	if (isWalking && _lastWalkDest) {
		const destDiffX = Math.abs(dx - _lastWalkDest.x);
		const destDiffY = Math.abs(dy - _lastWalkDest.y);
		const remToSent = Math.max(Math.abs(px - _lastWalkDest.x), Math.abs(py - _lastWalkDest.y));

		// Already smoothly walking to virtually the same cell — let client finish without hitching
		if (destDiffX <= 2 && destDiffY <= 2) {
			return true;
		}
		// Throttle mid-walk retargeting unless approaching end of current segment
		if (remToSent > 3 && now - _lastMoveAt < Math.max(minIntervalMs, 750)) {
			return true;
		}
	} else if (now - _lastMoveAt < minIntervalMs) {
		return true;
	}

	return sendMoveTo(dx, dy);
}

function sendSitStand(shouldSit) {
	const pkt =
		PACKETVER.value >= 20180307 && PACKET.CZ.REQUEST_ACT2
			? new PACKET.CZ.REQUEST_ACT2()
			: new PACKET.CZ.REQUEST_ACT();
	pkt.targetGID = 0;
	pkt.action = shouldSit ? 2 : 3;
	Network.sendPacket(pkt);
}

function castSkillPacket(skid, level, targetEntity, forceSelf = false) {
	const player = Session.Entity;
	if (!player) return false;

	const id = Number(skid);
	const { type } = getSkillRuntimeMeta(id);
	const isGround = GROUND_SKILLS.has(id) || (type & 2) !== 0 || (type & 32) !== 0;
	const isSelf = forceSelf || PARTY_AOE_SKILLS.has(id) || (type & 4) !== 0;

	if (isGround) {
		const anchor = targetEntity || player;
		const tx = Math.round(anchor.position[0]);
		const ty = Math.round(anchor.position[1]);

		if (SkillTargetSelection && typeof SkillTargetSelection.onUseSkillToPos === 'function') {
			SkillTargetSelection.onUseSkillToPos(id, level, tx, ty);
		} else {
			const pkt =
				PACKET.CZ.USE_SKILL_TOGROUND2 && PACKETVER.value >= 20190904
					? new PACKET.CZ.USE_SKILL_TOGROUND2()
					: new PACKET.CZ.USE_SKILL_TOGROUND();
			pkt.SKID = id;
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
		SkillTargetSelection.onUseSkillToId(id, level, targetID);
		return true;
	}

	const pkt =
		PACKET.CZ.USE_SKILL2 && PACKETVER.value >= 20190904
			? new PACKET.CZ.USE_SKILL2()
			: new PACKET.CZ.USE_SKILL();
	pkt.SKID = id;
	pkt.selectedLevel = level;
	pkt.targetID = targetID;
	Network.sendPacket(pkt);
	return true;
}

/* =========================================================================
 * Live Party Member Snapshot (PartyFriends UI + EntityManager)
 * ========================================================================= */

function getPartyMembers() {
	const player = Session.Entity;
	const myAid = (player && player.GID) || Session.AID || 0;
	const myName = getCharacterKey();
	const members = [];
	const byAid = new Map();
	const byName = new Map();

	const pf = getPartyFriendsUI();
	const pfRoot = pf && (typeof pf.getRoot === 'function' ? pf.getRoot() : pf._shadow || pf._host);

	if (pfRoot) {
		const nodes = pfRoot.querySelectorAll('.content .party .node');
		for (let i = 0; i < nodes.length; i++) {
			const node = nodes[i];
			const aid = parseInt(node.dataset.aid, 10) || 0;
			const name = String(node.querySelector('.name')?.textContent || '').trim();
			if (!name && !aid) continue;

			const isLeader = node.classList.contains('leader');
			const isOnline = node.classList.contains('online');
			const isMe = (aid > 0 && aid === myAid) || (myName && name.toLowerCase() === myName.toLowerCase());

			let hp = -1;
			let hpMax = -1;
			const hpTxt = String(node.querySelector('.hp')?.textContent || '');
			const m = hpTxt.match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
			if (m) {
				hp = parseInt(m[1].replace(/,/g, ''), 10);
				hpMax = parseInt(m[2].replace(/,/g, ''), 10);
			}

			const entry = {
				aid,
				name,
				isLeader,
				isOnline,
				isMe,
				entity: isMe ? player : null,
				hp,
				hpMax,
				hpPct: hpMax > 0 ? (hp * 100) / hpMax : 100,
				isDead: node.classList.contains('is-dead') || (hpMax > 0 && hp === 0)
			};
			members.push(entry);
			if (aid > 0) byAid.set(aid, entry);
			if (name) byName.set(name.toLowerCase(), entry);
		}
	}

	// Attach live EntityManager PC objects (positions, facing, HP, alive/dead)
	if (player && player.constructor) {
		const Ctor = player.constructor;
		EntityManager.forEach(entity => {
			if (!entity || entity.objecttype !== Ctor.TYPE_PC) return;
			const eName = String((entity.display && entity.display.name) || '').trim();
			let entry = byAid.get(entity.GID) || (eName ? byName.get(eName.toLowerCase()) : null);

			if (!entry && entity !== player && pf && typeof pf.isGroupMember === 'function' && eName && pf.isGroupMember(eName)) {
				entry = {
					aid: entity.GID,
					name: eName,
					isLeader: false,
					isOnline: true,
					isMe: false,
					entity,
					hp: -1,
					hpMax: -1,
					hpPct: 100,
					isDead: false
				};
				members.push(entry);
				byAid.set(entity.GID, entry);
				byName.set(eName.toLowerCase(), entry);
			}

			if (entry) {
				entry.entity = entity;
				entry.aid = entity.GID;
				entry.isOnline = true;
				if (entity.life && entity.life.hp_max > 0) {
					entry.hp = entity.life.hp;
					entry.hpMax = entity.life.hp_max;
					entry.hpPct = (entry.hp * 100) / entry.hpMax;
				}
				if (entity.ACTION && entity.action === entity.ACTION.DIE) {
					entry.isDead = true;
				} else if (entry.hp > 0) {
					entry.isDead = false;
				}
			}
		});
	}

	// Ensure self entry exists with live vitals
	let selfEntry = members.find(m => m.isMe);
	const selfVitals = getPlayerVitals();
	if (!selfEntry && player) {
		selfEntry = {
			aid: myAid,
			name: myName,
			isLeader: !!Session.isPartyLeader,
			isOnline: true,
			isMe: true,
			entity: player,
			hp: selfVitals.hp,
			hpMax: selfVitals.hpMax,
			hpPct: selfVitals.hpPct,
			isDead: !!(player.ACTION && player.action === player.ACTION.DIE)
		};
		members.unshift(selfEntry);
	} else if (selfEntry && selfVitals.hpMax > 0) {
		selfEntry.entity = player;
		selfEntry.hp = selfVitals.hp;
		selfEntry.hpMax = selfVitals.hpMax;
		selfEntry.hpPct = selfVitals.hpPct;
		selfEntry.isDead = !!(player && player.ACTION && player.action === player.ACTION.DIE);
	}

	// Track dead -> alive transitions so revived teammates get re-buffed immediately
	for (let i = 0; i < members.length; i++) {
		const m = members[i];
		const key = m.aid || m.name;
		if (!key) continue;
		const wasDead = _memberDeadState.get(key);
		if (wasDead && !m.isDead) {
			clearTargetBuffTimers(m.aid);
		}
		_memberDeadState.set(key, !!m.isDead);
	}

	return members;
}

function clearTargetBuffTimers(aid) {
	if (!aid) return;
	const prefix = `${aid}:`;
	for (const key of Array.from(_targetBuffTimers.keys())) {
		if (key.startsWith(prefix)) {
			_targetBuffTimers.delete(key);
		}
	}
}

function resolveFollowMember(members, prof) {
	if (!prof || prof.followMode === 'stay' || _stayByCmd) {
		return null;
	}
	if (prof.followMode === 'leader') {
		const leader = members.find(m => m.isLeader && !m.isMe);
		if (leader) return leader;
		return (
			members.find(m => !m.isMe && m.entity) ||
			members.find(m => !m.isMe && m.isOnline && _partyCoords.has(m.aid)) ||
			members.find(m => !m.isMe && m.isOnline) ||
			null
		);
	}
	const want = String(prof.followMode || '').toLowerCase();
	return members.find(m => !m.isMe && m.name.toLowerCase() === want) || null;
}

function getEligibleTargets(priority, members, followMember) {
	const self = members.find(m => m.isMe);
	const leader = members.find(m => m.isLeader);

	switch (Number(priority) || 0) {
		case TARGET_PRIO.SELF:
			return self ? [self] : [];
		case TARGET_PRIO.FOLLOWED: {
			const list = [];
			if (followMember) list.push(followMember);
			if (self && (!followMember || self.aid !== followMember.aid)) list.push(self);
			return list;
		}
		case TARGET_PRIO.LEADER:
			return leader ? [leader] : self ? [self] : [];
		case TARGET_PRIO.OTHERS:
			return members.filter(m => !m.isMe);
		case TARGET_PRIO.ALL:
		default:
			return members;
	}
}

function walkTowardEntity(targetEntity, desiredRange, now) {
	const player = Session.Entity;
	if (!player || !targetEntity) return false;

	const px = player.position[0] | 0;
	const py = player.position[1] | 0;
	const tx = targetEntity.position[0] | 0;
	const ty = targetEntity.position[1] | 0;
	const hasLos = isRangedLosClear(px, py, tx, ty);
	const pathRange = hasLos ? Math.max(1, desiredRange) : 2;

	const out = [];
	const count = PathFinding.search(px, py, tx, ty, pathRange, out);
	if (count >= 2) {
		const stepIdx = Math.min(count - 1, 10);
		return abWalkTo(out[stepIdx * 2 + 0], out[stepIdx * 2 + 1], now, 500);
	}
	return false;
}

/* =========================================================================
 * Auto-Support Priority Steps
 * ========================================================================= */

function tryPotions(now) {
	const prof = getProfile();
	if (!prof.potions.length) return false;

	const { hpMax, spMax, hpPct, spPct } = getPlayerVitals();
	if (hpMax <= 0 && spMax <= 0) return false;

	let used = false;
	for (let i = 0; i < prof.potions.length; i++) {
		const p = prof.potions[i];
		if (!p || !p.itemId) continue;

		const minHp = Number(p.minHpPct) || 0;
		const minSp = Number(p.minSpPct) || 0;
		const cd = Math.max(250, Number(p.cooldownMs) || 600);
		const last = _potionCooldowns.get(p.itemId) || 0;
		if (now - last < cd) continue;

		const needHp = minHp > 0 && hpMax > 0 && hpPct <= minHp;
		const needSp = minSp > 0 && spMax > 0 && spPct <= minSp;
		if ((needHp || needSp) && useInventoryItem(p.itemId)) {
			_potionCooldowns.set(p.itemId, now);
			used = true;
		}
	}
	return used;
}

function tryCureDebuffs(now) {
	const prof = getProfile();
	if (!prof.autoCureDebuffs || now - _lastDebuffCureAt < 2000) return false;

	const player = Session.Entity;
	const hasSilence = hasHealthState(player, OPT2.SILENCE) || hasStatusSafe(SC_IDS.SILENCE, 100);
	const hasBlind = hasHealthState(player, OPT2.BLIND) || hasStatusSafe(SC_IDS.BLIND, 100);
	const hasPoison = hasHealthState(player, OPT2.POISON | OPT2.DPOISON) || hasStatusSafe(SC_IDS.POISON, 100);
	const hasConfusion = hasHealthState(player, OPT2.CONFUSION) || hasStatusSafe(SC_IDS.CONFUSION, 100);
	const hasCurse = hasHealthState(player, OPT2.CURSE) || hasStatusSafe(SC_IDS.CURSE, 100);

	if (!hasSilence && !hasBlind && !hasPoison && !hasConfusion && !hasCurse) {
		return false;
	}

	if (!hasSilence && (hasBlind || hasPoison || hasConfusion) && now >= _globalSkillCdUntil && !isSkillCastBlocked()) {
		const meta = getSkillRuntimeMeta(SKID_AL_CURE);
		if (meta.level > 0 && castSkillPacket(SKID_AL_CURE, 1, Session.Entity, true)) {
			_lastDebuffCureAt = now;
			_globalSkillCdUntil = now + 600;
			setStatus('Self Cure');
			return true;
		}
	}

	if (hasCurse && (useInventoryItem(CURE_ITEM_HOLY_WATER) || useInventoryItem(CURE_ITEM_PANACEA) || useInventoryItem(CURE_ITEM_ROYAL_JELLY))) {
		_lastDebuffCureAt = now;
		setStatus('Cured Curse');
		return true;
	}
	if ((hasSilence || hasBlind || hasPoison || hasConfusion) && (useInventoryItem(CURE_ITEM_GREEN_POT) || useInventoryItem(CURE_ITEM_PANACEA) || useInventoryItem(CURE_ITEM_ROYAL_JELLY))) {
		_lastDebuffCureAt = now;
		setStatus('Cured Debuff');
		return true;
	}
	return false;
}

function tryResurrectParty(members, now) {
	const prof = getProfile();
	if (!prof.autoResurrect || now < _globalSkillCdUntil || isSkillCastBlocked()) return false;
	if (isRestrictedPvpMap(getCurrentMapName())) return false;

	const meta = getSkillRuntimeMeta(SKID_ALL_RESURRECTION);
	const { sp } = getPlayerVitals();
	if (meta.level <= 0 || (meta.spCost > 0 && sp >= 0 && sp < meta.spCost)) return false;

	const deadMember = members.find(m => !m.isMe && m.isDead && m.entity);
	if (!deadMember) return false;

	if (prof.resRequireGem) {
		const gems = getInventoryCountById(ITEMID_BLUE_GEMSTONE);
		if (gems <= 0) {
			sendPartyWarning('OutGemstone', "I'm out of Blue Gemstones!", 90);
			setStatus('No Blue Gemstones!');
			return false;
		}
		if (gems < 8) {
			sendPartyWarning('LowGemstone', `Low on Blue Gemstones (${gems} left)!`, 120);
		}
	}

	const player = Session.Entity;
	const castRange = Math.max(2, meta.range || 9);
	const dist = chebDist(player, deadMember.entity);
	const hasLos = isRangedLosClear(
		player.position[0],
		player.position[1],
		deadMember.entity.position[0],
		deadMember.entity.position[1]
	);

	if (dist > castRange || !hasLos) {
		if (walkTowardEntity(deadMember.entity, castRange, now)) {
			setStatus(`Approach Res: ${deadMember.name}`);
			return true;
		}
		return false;
	}

	if (castSkillPacket(SKID_ALL_RESURRECTION, meta.level, deadMember.entity, false)) {
		_globalSkillCdUntil = now + 1200;
		setStatus(`Resurrect: ${deadMember.name}`);
		return true;
	}
	return false;
}

function tryHealParty(members, followMember, now) {
	const prof = getProfile();
	if (!prof.healSkills.length || now < _globalSkillCdUntil || isSkillCastBlocked()) return false;

	const player = Session.Entity;
	const { sp } = getPlayerVitals();

	for (let i = 0; i < prof.healSkills.length; i++) {
		const entry = prof.healSkills[i];
		if (!entry || !entry.skid) continue;

		const cd = Math.max(300, Number(entry.cooldownMs) || 800);
		const lastCast = _skillCooldowns.get(`heal:${entry.skid}`) || 0;
		if (now - lastCast < cd) continue;

		const meta = getSkillRuntimeMeta(entry.skid);
		const effectiveLv = meta.level > 0 ? meta.level : Number(entry.level) || 0;
		if (effectiveLv <= 0 || (meta.spCost > 0 && sp >= 0 && sp < meta.spCost)) continue;

		if (Number(entry.skid) === SKID_PR_SANCTUARY && prof.resRequireGem) {
			const gems = getInventoryCountById(ITEMID_BLUE_GEMSTONE);
			if (gems <= 0) {
				sendPartyWarning('OutGemstone', "I'm out of Blue Gemstones!", 90);
				continue;
			}
		}

		const threshold = Number(entry.minHpPct) || 75;
		const eligible = getEligibleTargets(entry.priority, members, followMember).filter(
			m => m && m.entity && !m.isDead && m.hpMax > 0 && m.hpPct < threshold
		);

		if (!eligible.length) continue;

		eligible.sort((a, b) => a.hpPct - b.hpPct);
		const target = eligible[0];
		const castLv = Math.min(effectiveLv, Math.max(1, Number(entry.level) || effectiveLv));
		const isAoeSelf = PARTY_AOE_SKILLS.has(Number(entry.skid));
		const castRange = isAoeSelf ? 12 : Math.max(2, meta.range || 9);

		if (!target.isMe && !isAoeSelf) {
			const dist = chebDist(player, target.entity);
			const hasLos = isRangedLosClear(
				player.position[0],
				player.position[1],
				target.entity.position[0],
				target.entity.position[1]
			);
			if (dist > castRange || !hasLos) {
				if (walkTowardEntity(target.entity, castRange, now)) {
					setStatus(`Approach Heal: ${target.name}`);
					return true;
				}
				continue;
			}
		}

		if (castSkillPacket(entry.skid, castLv, target.entity, isAoeSelf || target.isMe)) {
			_skillCooldowns.set(`heal:${entry.skid}`, now);
			_globalSkillCdUntil = now + 550;
			setStatus(`Heal ${target.name} (${Math.round(target.hpPct)}%)`);
			return true;
		}
	}

	return false;
}

function tryBuffParty(members, followMember, now) {
	const prof = getProfile();
	if (!prof.buffSkills.length || now < _globalSkillCdUntil || isSkillCastBlocked()) return false;

	const player = Session.Entity;
	const { sp } = getPlayerVitals();

	for (let i = 0; i < prof.buffSkills.length; i++) {
		const entry = prof.buffSkills[i];
		if (!entry || !entry.skid) continue;

		const skid = Number(entry.skid);
		const meta = getSkillRuntimeMeta(skid);
		const effectiveLv = meta.level > 0 ? meta.level : Number(entry.level) || 0;
		if (effectiveLv <= 0 || (meta.spCost > 0 && sp >= 0 && sp < meta.spCost)) continue;

		const castLv = Math.min(effectiveLv, Math.max(1, Number(entry.level) || effectiveLv));
		const scId = SKILL_TO_SC[skid] !== undefined ? SKILL_TO_SC[skid] : -1;
		const durationMs = Math.max(8, Number(entry.recastSec) || estimateBuffDurationSec(skid, castLv)) * 1000;

		if (PARTY_AOE_SKILLS.has(skid)) {
			const selfKey = `aoe:${skid}`;
			const expAt = _targetBuffTimers.get(selfKey) || 0;
			const selfHasSc = scId >= 0 && hasStatusSafe(scId, 3000);
			if (selfHasSc || (scId < 0 && now < expAt)) continue;
			if (now - (_skillCooldowns.get(selfKey) || 0) < 3500) continue;

			if (castSkillPacket(skid, castLv, player, true)) {
				_skillCooldowns.set(selfKey, now);
				_targetBuffTimers.set(selfKey, now + durationMs);
				_globalSkillCdUntil = now + 750;
				setStatus(`Party Buff: ${entry.name}`);
				return true;
			}
			continue;
		}

		const eligible = getEligibleTargets(entry.priority, members, followMember).filter(m => {
			if (!m || !m.entity || m.isDead) return false;
			if (m.isMe && NO_SELF_TARGET_SKILLS.has(skid)) return false;
			return true;
		});

		for (let t = 0; t < eligible.length; t++) {
			const target = eligible[t];
			const timerKey = `${target.aid}:${skid}`;

			if (target.isMe && scId >= 0) {
				if (hasStatusSafe(scId, 3000)) continue;
			}
			if (now < (_targetBuffTimers.get(timerKey) || 0)) {
				continue;
			}

			const castRange = Math.max(2, meta.range || 9);
			if (!target.isMe) {
				const dist = chebDist(player, target.entity);
				const hasLos = isRangedLosClear(
					player.position[0],
					player.position[1],
					target.entity.position[0],
					target.entity.position[1]
				);
				if (dist > castRange || !hasLos) {
					if (walkTowardEntity(target.entity, castRange, now)) {
						setStatus(`Approach Buff: ${target.name}`);
						return true;
					}
					continue;
				}
			}

			if (castSkillPacket(skid, castLv, target.entity, target.isMe)) {
				_targetBuffTimers.set(timerKey, now + durationMs);
				_globalSkillCdUntil = now + 650;
				setStatus(`${entry.name} -> ${target.name}`);
				return true;
			}
		}
	}

	return false;
}

function findMasterMobTarget(followMember) {
	if (!followMember || !followMember.entity) return null;
	const master = followMember.entity;
	const Ctor = master.constructor;
	if (!Ctor) return null;

	let bestMob = null;
	let bestDist = 4.5;

	EntityManager.forEach(entity => {
		if (!entity || entity.objecttype !== Ctor.TYPE_MOB || entity.action === entity.ACTION.DIE) {
			return;
		}
		const d = Math.hypot(entity.position[0] - master.position[0], entity.position[1] - master.position[1]);
		if (d < bestDist) {
			bestDist = d;
			bestMob = entity;
		}
	});
	return bestMob;
}

function tryDebuffAssist(followMember, now) {
	const prof = getProfile();
	if (!prof.debuffSkills.length || !followMember || !followMember.entity) return false;
	if (now < _globalSkillCdUntil || isSkillCastBlocked()) return false;

	const mob = findMasterMobTarget(followMember);
	if (!mob) return false;

	const player = Session.Entity;
	const { sp } = getPlayerVitals();

	for (let i = 0; i < prof.debuffSkills.length; i++) {
		const entry = prof.debuffSkills[i];
		if (!entry || !entry.skid) continue;

		const skid = Number(entry.skid);
		const mobKey = `${mob.GID}:${skid}`;
		if (now < (_debuffMobTimers.get(mobKey) || 0)) continue;

		const meta = getSkillRuntimeMeta(skid);
		const effectiveLv = meta.level > 0 ? meta.level : Number(entry.level) || 0;
		if (effectiveLv <= 0 || (meta.spCost > 0 && sp >= 0 && sp < meta.spCost)) continue;

		const castLv = Math.min(effectiveLv, Math.max(1, Number(entry.level) || effectiveLv));
		const isAoe = PARTY_AOE_SKILLS.has(skid);
		const castRange = isAoe ? 10 : Math.max(2, meta.range || 9);
		const dist = chebDist(player, mob);
		const hasLos = isRangedLosClear(player.position[0], player.position[1], mob.position[0], mob.position[1]);

		if (!isAoe && (dist > castRange || !hasLos)) {
			if (walkTowardEntity(mob, castRange, now)) {
				setStatus(`Approach Debuff: ${entry.name}`);
				return true;
			}
			continue;
		}

		if (castSkillPacket(skid, castLv, mob, isAoe)) {
			const cdMs = Math.max(1500, Number(entry.cooldownMs) || (skid === SKID_PR_LEXAETERNA ? 3500 : 8000));
			_debuffMobTimers.set(mobKey, now + cdMs);
			_globalSkillCdUntil = now + 700;
			setStatus(`Debuff: ${entry.name}`);
			return true;
		}
	}

	return false;
}

function tryTeleportToMaster(followMember, isDifferentMap, now) {
	const prof = getProfile();
	const tpMode = Number(prof.tpMasterMode) || 0; // 0=Off, 1=Same Map (>14c / off-screen), 2=Same + Different Map
	if (tpMode <= 0 || !followMember || !followMember.isOnline) {
		return false;
	}
	if (isDifferentMap && tpMode < 2) {
		return false;
	}
	if (isRestrictedPvpMap(getCurrentMapName())) {
		return false;
	}

	const delayMs = Math.max(0, Number(prof.tpMasterDelaySec) || 0) * 1000;
	if (!_masterLostSince) {
		_masterLostSince = now;
	}
	if (now - _masterLostSince < delayMs) {
		return false;
	}
	if (now - _lastMasterTpAt < 4500) {
		return false;
	}

	const baseCmd = String(prof.tpMasterCmd || '@followtp').trim();
	if (!baseCmd) {
		return false;
	}

	const fullCmd = followMember.name ? `${baseCmd} ${followMember.name}` : baseCmd;
	if (sendChatCommand(fullCmd)) {
		_lastMasterTpAt = now;
		_masterTpGraceUntil = now + 7000;
		clearFollowPath();
		_lastWalkDest = null;
		setStatus(`TP to ${followMember.name}...`);
		return true;
	}
	return false;
}

function sendNextFollowAstarSegment(xs, ys, now) {
	const maxHop = 11;
	let step = Math.min(maxHop, _followPath.length - 1 - _followPathIdx);
	while (step >= 1) {
		const pt = _followPath[_followPathIdx + step];
		if (isCellWalkableAs(pt.x, pt.y, xs, ys)) {
			sendMoveTo(pt.x, pt.y);
			_followSentDest = { x: pt.x, y: pt.y };
			_followLastStepSentAt = now;
			return true;
		}
		step--;
	}
	return false;
}

function tryFollowMaster(followMember, now) {
	const prof = getProfile();
	const player = Session.Entity;
	if (!player || prof.followMode === 'stay' || _stayByCmd || !followMember) {
		_masterLostSince = 0;
		return false;
	}

	hookMiniMapPartyMarks();

	const followDist = Math.max(1, Math.min(7, Number(prof.followDist) || 2));
	const px = Math.round(player.position[0]);
	const py = Math.round(player.position[1]);
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);

	// 1. Determine live coordinates (on-screen entity OR off-screen MiniMap party mark)
	let tx = -1;
	let ty = -1;
	let onScreen = false;
	let targetDir = -1;
	let masterWalking = false;

	if (followMember.entity && !followMember.isDead) {
		tx = Math.round(followMember.entity.position[0]);
		ty = Math.round(followMember.entity.position[1]);
		targetDir = ((followMember.entity.direction | 0) + 8) % 8;
		masterWalking = !!(
			followMember.entity.ACTION && followMember.entity.action === followMember.entity.ACTION.WALK
		);
		onScreen = true;
		_lastFollowSeen = { map: getCurrentMapName(), x: tx, y: ty, at: now };
	} else {
		const liveCoord = getLivePartyCoord(followMember.aid, now);
		if (liveCoord) {
			tx = liveCoord.x;
			ty = liveCoord.y;
			_lastFollowSeen = { map: getCurrentMapName(), x: tx, y: ty, at: now };
		}
	}

	// 2. Same-map following (works both on-screen and off-screen)
	if (tx >= 0 && ty >= 0) {
		const cDist = Math.max(Math.abs(px - tx), Math.abs(py - ty));

		// Auto-Teleport to master when off-screen or > 14 cells away (mirrors autobuff.cpp processFollow)
		if (!onScreen || cDist > 14) {
			if (tryTeleportToMaster(followMember, false, now)) {
				return true;
			}
		} else {
			_masterLostSince = 0;
		}

		if (cDist <= followDist) {
			clearFollowPath();
			return false;
		}

		if (player.ACTION && player.action === player.ACTION.SIT) {
			if (now - _lastSitToggleAt >= 900) {
				_lastSitToggleAt = now;
				sendSitStand(false);
			}
			setStatus(`Following: ${followMember.name}`);
			return true;
		}

		// Hysteresis between close-range follow and full-map A* (prevents thrashing at 14 cells)
		if (cDist > 14) {
			_usingLongFollow = true;
		} else if (cDist <= 11) {
			_usingLongFollow = false;
		}

		// Close range: smooth follow with ab_walk-style destination stabilization
		if (!_usingLongFollow && cDist <= 14) {
			clearFollowPath();

			// Only trail behind master's facing direction while master is actively walking;
			// when master stands still/turns in combat, approach directly so we never orbit back-and-forth.
			let goalX = tx;
			let goalY = ty;
			let stopRange = followDist;
			if (onScreen && masterWalking && targetDir >= 0) {
				const behindX = tx - followDist * DIR_X[targetDir];
				const behindY = ty - followDist * DIR_Y[targetDir];
				if ((Altitude.getCellType(behindX, behindY) & Altitude.TYPE.WALKABLE) !== 0) {
					goalX = behindX;
					goalY = behindY;
					stopRange = 1;
				}
			}

			// If already walking smoothly toward this destination (within 2 cells), do not interrupt
			if (
				isWalking &&
				_lastWalkDest &&
				Math.abs(goalX - _lastWalkDest.x) <= 2 &&
				Math.abs(goalY - _lastWalkDest.y) <= 2
			) {
				setStatus(`Following: ${followMember.name}`);
				return true;
			}

			const out = [];
			let count = PathFinding.search(px, py, goalX, goalY, stopRange, out);
			if (count < 2 && (goalX !== tx || goalY !== ty)) {
				count = PathFinding.search(px, py, tx, ty, followDist, out);
			}
			if (count >= 2) {
				const stepIdx = Math.min(count - 1, 10);
				const destX = out[stepIdx * 2 + 0];
				const destY = out[stepIdx * 2 + 1];
				abWalkTo(destX, destY, now, 380);
				setStatus(`Following: ${followMember.name}`);
				return true;
			}
		}

		// Out of range (> 14 cells or behind dungeon walls): smooth chained full-map A*
		const xs = Altitude.width | 0;
		const ys = Altitude.height | 0;

		if (!_followLastCell || _followLastCell.x !== px || _followLastCell.y !== py) {
			_followLastCell = { x: px, y: py, ts: now };
		} else if (_followPath.length > 0 && now - _followLastCell.ts > 1800) {
			clearFollowPath();
		}

		const destShifted =
			!_followPathDest || Math.hypot(_followPathDest.x - tx, _followPathDest.y - ty) > 8;

		if (!_followPath.length || destShifted) {
			const path = computeFollowAstarPath(px, py, tx, ty);
			if (path && path.length >= 2) {
				_followPath = path;
				_followPathIdx = 0;
				_followPathDest = { x: tx, y: ty };
				_followLastCell = { x: px, y: py, ts: now };
				// Keep _followSentDest so we don't interrupt a smooth active walk unnecessarily
			} else {
				clearFollowPath();
			}
		}

		if (_followPath.length >= 2) {
			// Snap _followPathIdx to the player's real tile (never overwritten ahead on send)
			const jmin = Math.max(0, _followPathIdx - 3);
			const jmax = Math.min(_followPath.length - 1, _followPathIdx + 14);
			let bestIdx = _followPathIdx;
			let bestD2 = Infinity;
			for (let j = jmin; j <= jmax; j++) {
				const pt = _followPath[j];
				const d2 = (px - pt.x) * (px - pt.x) + (py - pt.y) * (py - pt.y);
				if (d2 < bestD2 || (d2 === bestD2 && j > bestIdx)) {
					bestD2 = d2;
					bestIdx = j;
				}
			}
			if (bestD2 <= 20) {
				_followPathIdx = bestIdx;
			} else if (!isWalking) {
				clearFollowPath();
			}

			if (_followPath.length >= 2) {
				const distToSent = _followSentDest
					? Math.hypot(_followSentDest.x - px, _followSentDest.y - py)
					: 0;
				const needNextSegment =
					!isWalking ||
					!_followSentDest ||
					(distToSent <= 4 && now - _followLastStepSentAt >= 320);

				if (needNextSegment) {
					if (!sendNextFollowAstarSegment(xs, ys, now)) {
						clearFollowPath();
					}
				}
				setStatus(`Catching up: ${followMember.name} (${cDist}c)`);
				return true;
			}
		}

		// Last-resort directional step if map A* exceeded budget
		if (!isWalking && now - _lastMoveAt >= 600 && xs > 0 && ys > 0) {
			const ang = Math.atan2(ty - py, tx - px);
			for (let step = 10; step >= 2; step--) {
				const nx = Math.round(px + Math.cos(ang) * step);
				const ny = Math.round(py + Math.sin(ang) * step);
				if (isCellWalkableAs(nx, ny, xs, ys)) {
					sendMoveTo(nx, ny);
					setStatus(`Catching up: ${followMember.name} (${cDist}c)`);
					return true;
				}
			}
		}

		return false;
	}

	// 3. Master is off-screen / on another map
	// Try entering a nearby warp portal first if master just disappeared next to one
	if (
		prof.autoEnterPortal &&
		_lastFollowSeen &&
		_lastFollowSeen.map === getCurrentMapName() &&
		now - _lastFollowSeen.at < 5000 &&
		player.constructor &&
		player.constructor.TYPE_WARP !== undefined
	) {
		let bestWarp = null;
		let bestD = 8;
		EntityManager.forEach(e => {
			if (!e || e.objecttype !== player.constructor.TYPE_WARP) return;
			const d = Math.hypot(e.position[0] - _lastFollowSeen.x, e.position[1] - _lastFollowSeen.y);
			if (d < bestD) {
				bestD = d;
				bestWarp = e;
			}
		});
		if (bestWarp) {
			abWalkTo(Math.round(bestWarp.position[0]), Math.round(bestWarp.position[1]), now, 650);
			setStatus('Entering Portal...');
			return true;
		}
	}

	// Auto-Teleport to master across maps / when completely off-screen
	if (tryTeleportToMaster(followMember, true, now)) {
		return true;
	}

	setStatus(`Waiting: ${followMember.name}`);
	return false;
}

function trySitRegen(members, followMember, now) {
	const prof = getProfile();
	if (!prof.sitRegenEnabled) return false;

	const player = Session.Entity;
	const { hpMax, spMax, hpPct, spPct } = getPlayerVitals();
	if (!player || (hpMax <= 0 && spMax <= 0)) return false;

	const isSit = !!(player.ACTION && player.action === player.ACTION.SIT);
	const isWalking = !!(player.ACTION && player.action === player.ACTION.WALK);
	const overweight50 = isOverweight(50);
	const safeFromHit = now - _lastHitAt >= 4500;

	const someoneDead = prof.autoResurrect && members.some(m => !m.isMe && m.isDead && m.entity);
	const someoneLowHp = members.some(m => m.entity && !m.isDead && m.hpMax > 0 && m.hpPct < 70);
	const followDist = Math.max(1, Number(prof.followDist) || 2);
	const liveFollowPos =
		followMember && followMember.entity && !followMember.isDead
			? { x: Math.round(followMember.entity.position[0]), y: Math.round(followMember.entity.position[1]) }
			: followMember
				? getLivePartyCoord(followMember.aid, now)
				: null;
	const masterTooFar =
		!!liveFollowPos &&
		Math.max(
			Math.abs(Math.round(player.position[0]) - liveFollowPos.x),
			Math.abs(Math.round(player.position[1]) - liveFollowPos.y)
		) > followDist + 2;

	const needsHp = prof.sitMinHp > 0 && hpMax > 0 && hpPct < prof.sitMinHp;
	const needsSp = prof.sitMinSp > 0 && spMax > 0 && spPct < prof.sitMinSp;

	if (!isSit && (needsHp || needsSp) && safeFromHit && !overweight50 && !someoneDead && !someoneLowHp && !masterTooFar) {
		if (isWalking) {
			sendMoveTo(Math.round(player.position[0]), Math.round(player.position[1]));
			return true;
		}
		if (now - _lastSitToggleAt >= 1000) {
			_lastSitToggleAt = now;
			sendSitStand(true);
		}
		setStatus(`Resting (${Math.round(hpPct)}%/${Math.round(spPct)}%)`);
		return true;
	}

	if (isSit) {
		const hpDone = prof.sitMinHp <= 0 || hpMax <= 0 || hpPct >= (prof.sitMaxHp || 90);
		const spDone = prof.sitMinSp <= 0 || spMax <= 0 || spPct >= (prof.sitMaxSp || 85);

		if ((hpDone && spDone) || !safeFromHit || overweight50 || someoneDead || someoneLowHp || masterTooFar) {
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

/* =========================================================================
 * Whisper / Party Chat Command Engine (Ported from ab_commandHandler)
 * ========================================================================= */

const CMD_SKILL_MAP = {
	heal: SKID_AL_HEAL,
	bless: SKID_AL_BLESSING,
	agi: SKID_AL_INCAGI,
	kyrie: SKID_PR_KYRIE,
	ress: SKID_ALL_RESURRECTION,
	res: SKID_ALL_RESURRECTION,
	pneuma: SKID_AL_PNEUMA,
	safety: SKID_MG_SAFETYWALL,
	impo: SKID_PR_IMPOSITIO,
	suffra: SKID_PR_SUFFRAGIUM,
	assumptio: SKID_HP_ASSUMPTIO,
	magni: SKID_PR_MAGNIFICAT,
	gloria: SKID_PR_GLORIA,
	sanc: SKID_PR_SANCTUARY
};

function hookChatCommands() {
	if (!ChatBox || typeof ChatBox.addText !== 'function' || ChatBox.addText.__asWrapped) {
		return;
	}
	const origAddText = ChatBox.addText;
	const wrapped = function (text, type, filter, color, override) {
		const res = origAddText.apply(this, arguments);
		try {
			if (_running && getProfile().pmMode !== PM_MODE.DISABLED && typeof text === 'string') {
				inspectChatForCommand(text, type);
			}
		} catch (_e) {}
		return res;
	};
	wrapped.__asWrapped = true;
	ChatBox.addText = wrapped;
}

function inspectChatForCommand(rawText, type) {
	const clean = String(rawText || '').replace(/\^[0-9a-fA-F]{6}/g, '').trim();
	if (!clean) return;

	let sender = '';
	let body = '';

	const whisperMatch = clean.match(/^\(?From\s+([^:()]+?)\)?\s*:\s*(.+)$/i);
	if (whisperMatch) {
		sender = whisperMatch[1].trim();
		body = whisperMatch[2].trim();
	} else if (ChatBox.TYPE && type === ChatBox.TYPE.PARTY) {
		const partyMatch = clean.match(/^([^:]+?)\s*:\s*(.+)$/);
		if (partyMatch) {
			sender = partyMatch[1].trim();
			body = partyMatch[2].trim();
		}
	}

	if (!sender || !body) return;
	if (sender.toLowerCase() === getCharacterKey().toLowerCase()) return;

	const words = body.split(/\s+/).filter(Boolean);
	if (!words.length) return;
	const cmd = words[0].toLowerCase();
	const knownCmd =
		cmd in CMD_SKILL_MAP ||
		['stop', 'start', 'stay', 'move', 'sit', 'stand', 'follow', 'go', 'clear'].includes(cmd);

	if (!knownCmd) return;
	if (_cmdQueue.length < 12) {
		_cmdQueue.push({ sender, words });
	}
}

function processQueuedCommands(members, now) {
	if (!_cmdQueue.length) return false;
	const prof = getProfile();
	if (prof.pmMode === PM_MODE.DISABLED) {
		_cmdQueue.length = 0;
		return false;
	}

	const item = _cmdQueue.shift();
	const senderMember = members.find(m => m.name.toLowerCase() === item.sender.toLowerCase());
	if (!senderMember) return false;
	if (prof.pmMode === PM_MODE.LEADER && !senderMember.isLeader) return false;

	const cmd = item.words[0].toLowerCase();
	const arg1 = item.words[1] ? item.words[1].trim() : '';
	const arg2 = item.words[2] ? item.words[2].trim() : '';
	const player = Session.Entity;

	if (cmd === 'clear') {
		_cmdQueue.length = 0;
		return true;
	}
	if (cmd === 'stop') {
		_pausedByCmd = true;
		clearFollowPath();
		setStatus('Paused (Command)');
		return true;
	}
	if (cmd === 'start') {
		_pausedByCmd = false;
		setStatus('Active');
		return true;
	}
	if (cmd === 'stay') {
		_stayByCmd = true;
		clearFollowPath();
		setStatus('Staying (Command)');
		return true;
	}
	if (cmd === 'move') {
		_stayByCmd = false;
		setStatus('Following');
		return true;
	}
	if (cmd === 'sit') {
		if (player && player.ACTION && player.action !== player.ACTION.SIT) {
			sendSitStand(true);
		}
		_stayByCmd = true;
		clearFollowPath();
		setStatus('Sitting (Command)');
		return true;
	}
	if (cmd === 'stand') {
		if (player && player.ACTION && player.action === player.ACTION.SIT) {
			sendSitStand(false);
		}
		return true;
	}
	if (cmd === 'follow') {
		_stayByCmd = false;
		clearFollowPath();
		if (!arg1 || arg1.toLowerCase() === 'me') {
			prof.followMode = senderMember.name;
		} else {
			const match = members.find(m => !m.isMe && m.name.toLowerCase() === arg1.toLowerCase());
			if (match) prof.followMode = match.name;
		}
		saveProfile();
		setStatus(`Following: ${prof.followMode}`);
		return true;
	}
	if (cmd === 'go' && arg1 && arg2) {
		const gx = parseInt(arg1, 10);
		const gy = parseInt(arg2, 10);
		if (Number.isFinite(gx) && Number.isFinite(gy) && gx > 0 && gy > 0) {
			_stayByCmd = true;
			clearFollowPath();
			sendMoveTo(gx, gy);
			setStatus(`Go (${gx},${gy})`);
			return true;
		}
	}

	if (cmd in CMD_SKILL_MAP) {
		const skid = CMD_SKILL_MAP[cmd];
		const meta = getSkillRuntimeMeta(skid);
		if (meta.level <= 0 || isSkillCastBlocked() || now < _globalSkillCdUntil) {
			return false;
		}
		let targetMember = senderMember;
		if (arg1 && arg1.toLowerCase() === 'you') {
			targetMember = members.find(m => m.isMe);
		} else if (arg1 && arg1.toLowerCase() !== 'me') {
			targetMember = members.find(m => m.name.toLowerCase() === arg1.toLowerCase()) || senderMember;
		}
		if (!targetMember || !targetMember.entity) return false;
		if (skid === SKID_ALL_RESURRECTION && !targetMember.isDead) return false;

		if (castSkillPacket(skid, meta.level, targetMember.entity, targetMember.isMe || PARTY_AOE_SKILLS.has(skid))) {
			_globalSkillCdUntil = now + 700;
			setStatus(`Cmd ${cmd} -> ${targetMember.name}`);
			return true;
		}
	}

	return false;
}

/* =========================================================================
 * Main Support Loop
 * ========================================================================= */

function tick() {
	if (!_running) return;
	const now = Date.now();

	if (!Session.Playing || !Session.Entity) {
		AutoSupport.stop(true);
		return;
	}

	if (!isSupportClass()) {
		syncSupportClassVisibility();
		return;
	}

	const player = Session.Entity;
	const prof = getProfile();

	const { hp: curHp } = getPlayerVitals();
	if (curHp >= 0) {
		if (_lastHpObserved > 0 && curHp < _lastHpObserved) {
			_lastHitAt = now;
		}
		_lastHpObserved = curHp;
	}

	if (player.ACTION && player.action === player.ACTION.DIE) {
		AutoSupport.stop();
		setStatus('Stopped (Dead)');
		return;
	}

	const curMap = getCurrentMapName();
	if (curMap && _startMap && curMap !== _startMap) {
		if (now < _masterTpGraceUntil || !prof.stopOnMapChange) {
			_startMap = curMap;
			_masterLostSince = 0;
			clearFollowPath();
			_lastWalkDest = null;
		} else {
			AutoSupport.stop();
			setStatus('Stopped (Map Changed)');
			return;
		}
	}

	if (isOverweight(90)) {
		sendPartyWarning('Overweight', "I'm overweight!", 180);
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

	const members = getPartyMembers();
	const onlineOthers = members.filter(m => !m.isMe && m.isOnline).length;
	if (prof.disableWhenAlone && onlineOthers === 0) {
		setStatus('Waiting for Party');
		tryPotions(now);
		return;
	}

	if (processQueuedCommands(members, now)) {
		return;
	}

	if (_pausedByCmd) {
		tryPotions(now);
		setStatus('Paused (Command)');
		return;
	}

	tryPotions(now);
	if (tryCureDebuffs(now)) return;

	const followMember = resolveFollowMember(members, prof);

	if (player.ACTION && player.action === player.ACTION.SIT) {
		if (trySitRegen(members, followMember, now)) {
			return;
		}
	}

	if (tryResurrectParty(members, now)) return;

	if (prof.priorizeBuff) {
		if (tryBuffParty(members, followMember, now)) return;
		if (tryHealParty(members, followMember, now)) return;
	} else {
		if (tryHealParty(members, followMember, now)) return;
		if (tryBuffParty(members, followMember, now)) return;
	}

	if (tryFollowMaster(followMember, now)) return;

	if (tryDebuffAssist(followMember, now)) return;

	if (trySitRegen(members, followMember, now)) return;

	setStatus(followMember ? `Supporting: ${followMember.name}` : 'Supporting Party');
}

/* =========================================================================
 * One-Tap Acolyte Auto-Fill Helper
 * ========================================================================= */

function autoFillAcolyteSkills() {
	if (!_hooks || typeof _hooks.getLearnedSkills !== 'function') return;
	const prof = getProfile();
	const learned = _hooks.getLearnedSkills();

	const addHeal = (sk, minHpPct) => {
		if (prof.healSkills.some(h => h.skid === sk.SKID)) return;
		prof.healSkills.push({
			skid: sk.SKID,
			level: sk.level,
			name: sk.name,
			resName: sk.resName,
			minHpPct,
			priority: TARGET_PRIO.ALL,
			cooldownMs: sk.SKID === SKID_PR_SANCTUARY ? 3500 : 750
		});
	};

	const addBuff = (sk, priority) => {
		if (prof.buffSkills.some(b => b.skid === sk.SKID)) return;
		prof.buffSkills.push({
			skid: sk.SKID,
			level: sk.level,
			name: sk.name,
			resName: sk.resName,
			priority,
			recastSec: estimateBuffDurationSec(sk.SKID, sk.level)
		});
	};

	const addDebuff = sk => {
		if (prof.debuffSkills.some(d => d.skid === sk.SKID)) return;
		prof.debuffSkills.push({
			skid: sk.SKID,
			level: sk.level,
			name: sk.name,
			resName: sk.resName,
			cooldownMs: sk.SKID === SKID_PR_LEXAETERNA ? 3500 : 8000
		});
	};

	const hasClementia = learned.some(s => s.SKID === SKID_AB_CLEMENTIA);
	const hasCanto = learned.some(s => s.SKID === SKID_AB_CANTO);
	const hasPraefatio = learned.some(s => s.SKID === SKID_AB_PRAEFATIO);

	learned.forEach(sk => {
		const id = Number(sk.SKID);
		if (id === SKID_ALL_RESURRECTION) {
			prof.autoResurrect = true;
			return;
		}
		if (id === SKID_AB_HIGHNESSHEAL) addHeal(sk, 60);
		else if (id === SKID_AB_CHEAL) addHeal(sk, 75);
		else if (id === SKID_AL_HEAL) addHeal(sk, 75);
		else if (id === SKID_PR_SANCTUARY) addHeal(sk, 55);
		else if (id === SKID_AB_RENOVATIO) addBuff(sk, TARGET_PRIO.ALL);
		else if (id === SKID_AB_CLEMENTIA || id === SKID_AB_CANTO || id === SKID_AB_PRAEFATIO) {
			addBuff(sk, TARGET_PRIO.ALL);
		} else if (id === SKID_AL_BLESSING && !hasClementia) {
			addBuff(sk, TARGET_PRIO.ALL);
		} else if (id === SKID_AL_INCAGI && !hasCanto) {
			addBuff(sk, TARGET_PRIO.ALL);
		} else if (id === SKID_PR_KYRIE && !hasPraefatio) {
			addBuff(sk, TARGET_PRIO.FOLLOWED);
		} else if (id === SKID_HP_ASSUMPTIO || id === SKID_PR_IMPOSITIO || id === SKID_AB_SECRAMENT) {
			addBuff(sk, TARGET_PRIO.FOLLOWED);
		} else if (id === SKID_PR_MAGNIFICAT || id === SKID_PR_GLORIA || id === SKID_AL_ANGELUS) {
			addBuff(sk, TARGET_PRIO.ALL);
		} else if (id === SKID_PR_LEXAETERNA) {
			addDebuff(sk);
		}
	});

	saveProfile();
}

/* =========================================================================
 * UI Mounting & Touch-Friendly Config Modal
 * ========================================================================= */

function mountElements(root) {
	if (!root) return;

	if (!root.querySelector('#asMobileUxStyles')) {
		const style = document.createElement('style');
		style.id = 'asMobileUxStyles';
		style.textContent = AS_STYLES;
		root.appendChild(style);
	}

	if (!root.querySelector('#autoSupportButton')) {
		const btn = document.createElement('button');
		btn.id = 'autoSupportButton';
		btn.className = 'as-hud-btn';
		btn.type = 'button';
		btn.title = 'Auto-Support (Long press for config)';
		btn.textContent = 'SUPP';
		btn.style.display = 'none';

		const ahBtn = root.querySelector('#autoHuntButton');
		if (ahBtn && ahBtn.parentElement) {
			ahBtn.parentElement.insertBefore(btn, ahBtn.nextSibling);
		} else {
			const mobileRoot = root.querySelector('#MobileUI') || root;
			mobileRoot.appendChild(btn);
		}
	}

	if (!root.querySelector('#autoSupportBadge')) {
		const badge = document.createElement('div');
		badge.id = 'autoSupportBadge';
		badge.className = 'as-badge disabled';
		badge.innerHTML = '<span class="as-badge-dot"></span><span id="autoSupportBadgeText">OFF</span>';
		const mobileRoot = root.querySelector('#MobileUI') || root;
		mobileRoot.appendChild(badge);
	}

	if (!root.querySelector('#autoSupportOverlay')) {
		const overlay = document.createElement('div');
		overlay.id = 'autoSupportOverlay';
		overlay.className = 'as-overlay disabled';
		overlay.innerHTML = `
			<div class="as-modal">
				<div class="as-header">
					<div class="as-title-wrap">
						<span class="as-title-dot"></span>
						<span class="as-title" id="asModalTitle">Auto-Support (Acolyte)</span>
					</div>
					<button id="asCloseBtn" class="as-close-btn" type="button">×</button>
				</div>
				<div class="as-tabs">
					<button class="as-tab is-active" data-tab="follow" type="button">Follow</button>
					<button class="as-tab" data-tab="skills" type="button">Heal &amp; Buff</button>
					<button class="as-tab" data-tab="survival" type="button">Debuff &amp; Pot</button>
					<button class="as-tab" data-tab="commands" type="button">Commands</button>
				</div>
				<div class="as-body" id="asBody"></div>
				<div class="as-footer">
					<button id="asAutoFillBtn" class="as-autofill-btn" type="button">Auto-Fill Skills</button>
					<button id="asModalStartBtn" class="as-start-btn" type="button">Start Auto-Support</button>
				</div>
			</div>
		`;
		root.appendChild(overlay);
	}
}

function syncToggleVisuals() {
	if (!_root) return;
	const btn = _root.querySelector('#autoSupportButton');
	const badge = _root.querySelector('#autoSupportBadge');
	const startBtn = _root.querySelector('#asModalStartBtn');

	if (btn) btn.classList.toggle('active', _running);
	if (badge) badge.classList.toggle('disabled', !_running);
	if (startBtn) {
		startBtn.textContent = _running ? 'Stop Auto-Support' : 'Start Auto-Support';
		startBtn.classList.toggle('is-running', _running);
	}
}

function renderStepper(clsPrefix, valText) {
	return `<span class="as-stepper">
		<button class="as-step-btn ${clsPrefix}-dec" type="button">−</button>
		<span class="as-step-val ${clsPrefix}-val">${valText}</span>
		<button class="as-step-btn ${clsPrefix}-inc" type="button">+</button>
	</span>`;
}

function renderPrioButtons(clsName, curPrio) {
	return `<span class="as-seg">
		${[TARGET_PRIO.ALL, TARGET_PRIO.FOLLOWED, TARGET_PRIO.LEADER, TARGET_PRIO.SELF, TARGET_PRIO.OTHERS]
			.map(
				p =>
					`<button type="button" class="${clsName}${Number(curPrio) === p ? ' is-on' : ''}" data-prio="${p}">${TARGET_PRIO_LABELS[p]}</button>`
			)
			.join('')}
	</span>`;
}

function renderTabBody() {
	if (!_root) return;
	const body = _root.querySelector('#asBody');
	if (!body) return;

	const sameTab = _lastRenderedTab === _activeTab;
	const preserveScroll = sameTab && !_subPicker && !_wasSubPicker;
	const prevScrollTop = preserveScroll ? body.scrollTop : 0;
	_lastRenderedTab = _activeTab;
	_wasSubPicker = !!_subPicker;

	const prof = getProfile();
	const titleEl = _root.querySelector('#asModalTitle');
	if (titleEl) {
		const cKey = getCharacterKey();
		titleEl.textContent = cKey !== 'default' ? `Auto-Support · ${cKey}` : 'Auto-Support (Acolyte)';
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

	if (_activeTab === 'follow') {
		const members = getPartyMembers().filter(m => !m.isMe);
		const gemCount = getInventoryCountById(ITEMID_BLUE_GEMSTONE);

		body.innerHTML = `
			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Follow Target</span>
					<span class="as-sub">${prof.followMode === 'stay' ? 'Stay in Place' : prof.followMode === 'leader' ? 'Auto: Party Leader' : escapeHtml(prof.followMode)}</span>
				</div>
				<div class="as-chip-row">
					<button type="button" class="as-chip as-follow-chip${prof.followMode === 'leader' ? ' is-on' : ''}" data-mode="leader">Party Leader</button>
					<button type="button" class="as-chip is-gold as-follow-chip${prof.followMode === 'stay' ? ' is-on' : ''}" data-mode="stay">Stay (No Follow)</button>
					${members
						.map(
							m =>
								`<button type="button" class="as-chip as-follow-chip${prof.followMode.toLowerCase() === m.name.toLowerCase() ? ' is-on' : ''}" data-mode="${escapeHtml(m.name)}">${escapeHtml(m.name)}${m.isLeader ? ' ★' : ''}</button>`
						)
						.join('')}
				</div>
				<div class="as-row">
					<span class="as-label">Follow Distance</span>
					${renderStepper('asFollowDist', `${prof.followDist} cells`)}
				</div>
				<div class="as-row">
					<span class="as-label">Follow Through Warp Portal</span>
					<label class="as-switch"><input id="asAutoPortal" type="checkbox" ${prof.autoEnterPortal ? 'checked' : ''}><span></span></label>
				</div>
				<div class="as-row">
					<span class="as-label">Auto-TP to Master (Off-Screen)</span>
					<span class="as-seg">
						<button type="button" class="as-tp-mode${Number(prof.tpMasterMode) === 0 ? ' is-on' : ''}" data-val="0">OFF</button>
						<button type="button" class="as-tp-mode${Number(prof.tpMasterMode) === 1 ? ' is-on' : ''}" data-val="1">Same Map</button>
						<button type="button" class="as-tp-mode${Number(prof.tpMasterMode) === 2 ? ' is-on' : ''}" data-val="2">Any Map</button>
					</span>
				</div>
				${
					Number(prof.tpMasterMode) > 0
						? `<div class="as-row">
							<span class="as-label">TP Trigger Delay <span class="as-sub">(${escapeHtml(prof.tpMasterCmd || '@followtp')})</span></span>
							${renderStepper('asTpDelay', `${Number(prof.tpMasterDelaySec) || 0}s`)}
						</div>`
						: ''
				}
			</div>

			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Action Priority</span>
					<span class="as-seg">
						<button type="button" class="as-prio-mode${!prof.priorizeBuff ? ' is-on' : ''}" data-val="0">Heal First</button>
						<button type="button" class="as-prio-mode${prof.priorizeBuff ? ' is-on' : ''}" data-val="1">Buff First</button>
					</span>
				</div>
				<div class="as-row">
					<span class="as-label">Auto-Resurrect Dead Party <span class="as-stock${gemCount <= 0 ? ' is-empty' : ''}">Gem x${gemCount}</span></span>
					<label class="as-switch"><input id="asAutoRes" type="checkbox" ${prof.autoResurrect ? 'checked' : ''}><span></span></label>
				</div>
				<div class="as-row">
					<span class="as-label">Require Blue Gemstone (Res / Sanc)</span>
					<label class="as-switch"><input id="asResGem" type="checkbox" ${prof.resRequireGem ? 'checked' : ''}><span></span></label>
				</div>
				<div class="as-row">
					<span class="as-label">Pause When Alone in Party</span>
					<label class="as-switch"><input id="asDisableAlone" type="checkbox" ${prof.disableWhenAlone ? 'checked' : ''}><span></span></label>
				</div>
				<div class="as-row">
					<span class="as-label">Stop on Map Change</span>
					<label class="as-switch"><input id="asStopMap" type="checkbox" ${prof.stopOnMapChange ? 'checked' : ''}><span></span></label>
				</div>
			</div>
		`;

		body.querySelectorAll('.as-follow-chip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.followMode = btn.dataset.mode;
				_stayByCmd = false;
				clearFollowPath();
				saveProfile();
				renderTabBody();
			});
		});

		const stepDist = delta => {
			prof.followDist = Math.max(1, Math.min(7, (Number(prof.followDist) || 2) + delta));
			saveProfile();
			const el = body.querySelector('.asFollowDist-val');
			if (el) el.textContent = `${prof.followDist} cells`;
		};
		body.querySelector('.asFollowDist-dec')?.addEventListener('click', () => stepDist(-1));
		body.querySelector('.asFollowDist-inc')?.addEventListener('click', () => stepDist(1));

		body.querySelectorAll('.as-prio-mode').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.priorizeBuff = btn.dataset.val === '1';
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#asAutoPortal').addEventListener('change', e => {
			prof.autoEnterPortal = e.target.checked;
			saveProfile();
		});
		body.querySelectorAll('.as-tp-mode').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.tpMasterMode = parseInt(btn.dataset.val, 10) || 0;
				saveProfile();
				renderTabBody();
			});
		});
		const stepTpDelay = delta => {
			prof.tpMasterDelaySec = Math.max(0, Math.min(15, (Number(prof.tpMasterDelaySec) || 0) + delta));
			saveProfile();
			const el = body.querySelector('.asTpDelay-val');
			if (el) el.textContent = `${prof.tpMasterDelaySec}s`;
		};
		body.querySelector('.asTpDelay-dec')?.addEventListener('click', () => stepTpDelay(-1));
		body.querySelector('.asTpDelay-inc')?.addEventListener('click', () => stepTpDelay(1));
		body.querySelector('#asAutoRes').addEventListener('change', e => {
			prof.autoResurrect = e.target.checked;
			saveProfile();
		});
		body.querySelector('#asResGem').addEventListener('change', e => {
			prof.resRequireGem = e.target.checked;
			saveProfile();
		});
		body.querySelector('#asDisableAlone').addEventListener('change', e => {
			prof.disableWhenAlone = e.target.checked;
			saveProfile();
		});
		body.querySelector('#asStopMap').addEventListener('change', e => {
			prof.stopOnMapChange = e.target.checked;
			saveProfile();
		});
		return;
	}

	if (_activeTab === 'skills') {
		const healHtml = prof.healSkills.length
			? prof.healSkills
					.map(
						(h, idx) => `
				<div class="as-slot as-heal-card" data-idx="${idx}">
					<div class="as-slot-main">
						<div class="as-slot-title">${escapeHtml(h.name)} <span class="as-tag">Lv.${h.level}</span></div>
						<div class="as-slot-ctrls">
							<span class="as-sub">HP&lt;</span>${renderStepper('asHealHp', `${Number(h.minHpPct) || 75}%`)}
							${renderPrioButtons('as-heal-prio', h.priority)}
						</div>
					</div>
					<button class="as-del-btn as-heal-del" type="button">×</button>
				</div>`
					)
					.join('')
			: '<div class="as-empty">No heal skills added. Tap "Auto-Fill Skills" below or "+ Heal".</div>';

		const buffHtml = prof.buffSkills.length
			? prof.buffSkills
					.map((b, idx) => {
						const isAoe = PARTY_AOE_SKILLS.has(Number(b.skid));
						const recast = Number(b.recastSec) || estimateBuffDurationSec(b.skid, b.level);
						return `
				<div class="as-slot as-buff-card" data-idx="${idx}">
					<div class="as-slot-main">
						<div class="as-slot-title">
							${escapeHtml(b.name)}
							<span class="as-tag">Lv.${b.level}</span>
							${isAoe ? '<span class="as-tag">Party AoE</span>' : `<span class="as-sub">${recast}s</span>`}
						</div>
						<div class="as-slot-ctrls">
							${isAoe ? '<span class="as-sub">Auto-SC (Live)</span>' : renderPrioButtons('as-buff-prio', b.priority)}
						</div>
					</div>
					<button class="as-del-btn as-buff-del" type="button">×</button>
				</div>`;
					})
					.join('')
			: '<div class="as-empty">No buff skills added. Tap "Auto-Fill Skills" or "+ Buff".</div>';

		body.innerHTML = `
			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Party Heal Skills</span>
					<button id="asAddHealBtn" class="as-mini-btn" type="button">+ Heal</button>
				</div>
				${healHtml}
			</div>

			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Party Buff Skills</span>
					<button id="asAddBuffBtn" class="as-mini-btn" type="button">+ Buff</button>
				</div>
				${buffHtml}
			</div>
		`;

		body.querySelectorAll('.as-heal-card').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const stepHp = delta => {
				const next = Math.max(10, Math.min(95, (Number(prof.healSkills[idx].minHpPct) || 75) + delta));
				prof.healSkills[idx].minHpPct = next;
				saveProfile();
				const el = card.querySelector('.asHealHp-val');
				if (el) el.textContent = `${next}%`;
			};
			card.querySelector('.asHealHp-dec')?.addEventListener('click', () => stepHp(-5));
			card.querySelector('.asHealHp-inc')?.addEventListener('click', () => stepHp(5));
			card.querySelectorAll('.as-heal-prio').forEach(btn => {
				btn.addEventListener('click', () => {
					prof.healSkills[idx].priority = parseInt(btn.dataset.prio, 10) || 0;
					saveProfile();
					renderTabBody();
				});
			});
			card.querySelector('.as-heal-del')?.addEventListener('click', () => {
				prof.healSkills.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelectorAll('.as-buff-card').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			card.querySelectorAll('.as-buff-prio').forEach(btn => {
				btn.addEventListener('click', () => {
					prof.buffSkills[idx].priority = parseInt(btn.dataset.prio, 10) || 0;
					saveProfile();
					renderTabBody();
				});
			});
			card.querySelector('.as-buff-del')?.addEventListener('click', () => {
				prof.buffSkills.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#asAddHealBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'healSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#asAddBuffBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'buffSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		return;
	}

	if (_activeTab === 'survival') {
		const debuffHtml = prof.debuffSkills.length
			? prof.debuffSkills
					.map(
						(d, idx) => `
				<div class="as-slot as-debuff-card" data-idx="${idx}">
					<div class="as-slot-main">
						<div class="as-slot-title">${escapeHtml(d.name)} <span class="as-tag">Lv.${d.level}</span></div>
						<div class="as-slot-ctrls">
							<span class="as-sub">Recast</span>${renderStepper('asDebuffCd', `${Math.round((Number(d.cooldownMs) || 3500) / 1000)}s`)}
						</div>
					</div>
					<button class="as-del-btn as-debuff-del" type="button">×</button>
				</div>`
					)
					.join('')
			: '<div class="as-empty">Optional: Add Lex Aeterna, Lex Divina, or Decrease AGI to assist your followed player.</div>';

		const potHtml = prof.potions.length
			? prof.potions
					.map((p, idx) => {
						const hpVal = Number(p.minHpPct) || 0;
						const spVal = Number(p.minSpPct) || 0;
						const mode = hpVal > 0 && spVal > 0 ? 'both' : spVal > 0 ? 'sp' : 'hp';
						const stock = getInventoryCountById(p.itemId);
						return `
				<div class="as-slot as-pot-card" data-idx="${idx}">
					<div class="as-slot-main">
						<div class="as-slot-title">${escapeHtml(p.name)} <span class="as-stock${stock <= 0 ? ' is-empty' : ''}">x${stock}</span></div>
						<div class="as-slot-ctrls">
							<span class="as-seg">
								<button type="button" class="as-pot-mode${mode === 'hp' ? ' is-on' : ''}" data-mode="hp">HP</button>
								<button type="button" class="as-pot-mode${mode === 'sp' ? ' is-on' : ''}" data-mode="sp">SP</button>
								<button type="button" class="as-pot-mode${mode === 'both' ? ' is-on' : ''}" data-mode="both">Both</button>
							</span>
							${mode !== 'sp' ? `<span class="as-sub">HP&lt;</span>${renderStepper('asPotHp', `${hpVal}%`)}` : ''}
							${mode !== 'hp' ? `<span class="as-sub">SP&lt;</span>${renderStepper('asPotSp', `${spVal}%`)}` : ''}
						</div>
					</div>
					<button class="as-del-btn as-pot-del" type="button">×</button>
				</div>`;
					})
					.join('')
			: '<div class="as-empty">No self-potions added yet.</div>';

		const sitHtml = prof.sitRegenEnabled
			? `<div class="as-sit-grid">
				<div class="as-sit-cell"><span>Sit HP</span>${renderStepper('asSitMinHp', prof.sitMinHp > 0 ? `${prof.sitMinHp}%` : 'OFF')}</div>
				<div class="as-sit-cell"><span>Stand HP</span>${renderStepper('asSitMaxHp', `${prof.sitMaxHp}%`)}</div>
				<div class="as-sit-cell"><span>Sit SP</span>${renderStepper('asSitMinSp', prof.sitMinSp > 0 ? `${prof.sitMinSp}%` : 'OFF')}</div>
				<div class="as-sit-cell"><span>Stand SP</span>${renderStepper('asSitMaxSp', `${prof.sitMaxSp}%`)}</div>
			</div>`
			: '';

		body.innerHTML = `
			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Debuff Assist (On Master's Target)</span>
					<button id="asAddDebuffBtn" class="as-mini-btn" type="button">+ Debuff</button>
				</div>
				${debuffHtml}
			</div>

			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Self Auto-Potions</span>
					<button id="asAddPotBtn" class="as-mini-btn" type="button">+ Potion</button>
				</div>
				${potHtml}
			</div>

			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Auto-Cure Debuffs (Cure / Green Pot / Panacea)</span>
					<label class="as-switch"><input id="asCureDebuff" type="checkbox" ${prof.autoCureDebuffs ? 'checked' : ''}><span></span></label>
				</div>
				<div class="as-row">
					<span class="as-label">Auto Sit-to-Regen (Stands if Party Needs Help)</span>
					<label class="as-switch"><input id="asSitEn" type="checkbox" ${prof.sitRegenEnabled ? 'checked' : ''}><span></span></label>
				</div>
				${sitHtml}
			</div>
		`;

		body.querySelectorAll('.as-debuff-card').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const stepCd = deltaSec => {
				const curSec = Math.round((Number(prof.debuffSkills[idx].cooldownMs) || 3500) / 1000);
				const nextSec = Math.max(2, Math.min(30, curSec + deltaSec));
				prof.debuffSkills[idx].cooldownMs = nextSec * 1000;
				saveProfile();
				const el = card.querySelector('.asDebuffCd-val');
				if (el) el.textContent = `${nextSec}s`;
			};
			card.querySelector('.asDebuffCd-dec')?.addEventListener('click', () => stepCd(-1));
			card.querySelector('.asDebuffCd-inc')?.addEventListener('click', () => stepCd(1));
			card.querySelector('.as-debuff-del')?.addEventListener('click', () => {
				prof.debuffSkills.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelectorAll('.as-pot-card').forEach(card => {
			const idx = parseInt(card.dataset.idx, 10);
			const pot = prof.potions[idx];
			card.querySelectorAll('.as-pot-mode').forEach(btn => {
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
				const el = card.querySelector(field === 'minHpPct' ? '.asPotHp-val' : '.asPotSp-val');
				if (el) el.textContent = `${next}%`;
			};
			card.querySelector('.asPotHp-dec')?.addEventListener('click', () => stepPot('minHpPct', -5));
			card.querySelector('.asPotHp-inc')?.addEventListener('click', () => stepPot('minHpPct', 5));
			card.querySelector('.asPotSp-dec')?.addEventListener('click', () => stepPot('minSpPct', -5));
			card.querySelector('.asPotSp-inc')?.addEventListener('click', () => stepPot('minSpPct', 5));
			card.querySelector('.as-pot-del')?.addEventListener('click', () => {
				prof.potions.splice(idx, 1);
				saveProfile();
				renderTabBody();
			});
		});

		body.querySelector('#asAddDebuffBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'debuffSkill', tab: 'skills', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#asAddPotBtn')?.addEventListener('click', () => {
			_subPicker = { purpose: 'potionItem', tab: 'items', search: '', showAll: false };
			renderTabBody();
		});
		body.querySelector('#asCureDebuff').addEventListener('change', e => {
			prof.autoCureDebuffs = e.target.checked;
			saveProfile();
		});
		body.querySelector('#asSitEn').addEventListener('change', e => {
			prof.sitRegenEnabled = e.target.checked;
			saveProfile();
			renderTabBody();
		});

		const bindSit = (prefix, field, min, max, zeroOff) => {
			const step = delta => {
				const next = Math.max(min, Math.min(max, (Number(prof[field]) || 0) + delta));
				prof[field] = next;
				saveProfile();
				const el = body.querySelector(`.${prefix}-val`);
				if (el) el.textContent = zeroOff && next <= 0 ? 'OFF' : `${next}%`;
			};
			body.querySelector(`.${prefix}-dec`)?.addEventListener('click', () => step(-5));
			body.querySelector(`.${prefix}-inc`)?.addEventListener('click', () => step(5));
		};
		bindSit('asSitMinHp', 'sitMinHp', 0, 95, true);
		bindSit('asSitMaxHp', 'sitMaxHp', 10, 100, false);
		bindSit('asSitMinSp', 'sitMinSp', 0, 95, true);
		bindSit('asSitMaxSp', 'sitMaxSp', 10, 100, false);
		return;
	}

	if (_activeTab === 'commands') {
		body.innerHTML = `
			<div class="as-card">
				<div class="as-row">
					<span class="as-label">Who Can Command via Whisper / Party Chat</span>
				</div>
				<div class="as-chip-grid">
					<button type="button" class="as-chip as-pm-chip${prof.pmMode === PM_MODE.DISABLED ? ' is-on' : ''}" data-val="${PM_MODE.DISABLED}">Disabled</button>
					<button type="button" class="as-chip as-pm-chip${prof.pmMode === PM_MODE.LEADER ? ' is-on' : ''}" data-val="${PM_MODE.LEADER}">Leader Only</button>
					<button type="button" class="as-chip as-pm-chip${prof.pmMode === PM_MODE.PARTY ? ' is-on' : ''}" data-val="${PM_MODE.PARTY}">Party Members</button>
				</div>
				<div class="as-row">
					<span class="as-label">Send Party Alerts (Low Gems / Overweight)</span>
					<label class="as-switch"><input id="asPartyWarn" type="checkbox" ${prof.partyWarnings ? 'checked' : ''}><span></span></label>
				</div>
			</div>

			<div class="as-card">
				<div class="as-label">Supported Whisper / Party Commands</div>
				<div class="as-cmd-list">
					<div><code>follow</code> / <code>follow me</code> / <code>follow &lt;name&gt;</code> — Follow target</div>
					<div><code>stay</code> / <code>move</code> — Hold position or resume following</div>
					<div><code>stop</code> / <code>start</code> — Pause or resume auto-support</div>
					<div><code>sit</code> / <code>stand</code> — Sit or stand up</div>
					<div><code>go &lt;x&gt; &lt;y&gt;</code> — Walk to map coordinates &amp; stay</div>
					<div><code>heal</code> <code>bless</code> <code>agi</code> <code>kyrie</code> <code>ress</code> <code>pneuma</code> <code>safety</code> <code>impo</code> <code>suffra</code> <code>assumptio</code> <code>magni</code> <code>gloria</code> <code>sanc</code> (+ optional <code>me</code> / <code>you</code> / <code>&lt;name&gt;</code>)</div>
				</div>
			</div>
		`;

		body.querySelectorAll('.as-pm-chip').forEach(btn => {
			btn.addEventListener('click', () => {
				prof.pmMode = parseInt(btn.dataset.val, 10) || 0;
				saveProfile();
				renderTabBody();
			});
		});
		body.querySelector('#asPartyWarn').addEventListener('change', e => {
			prof.partyWarnings = e.target.checked;
			saveProfile();
		});
	}
}

function renderSubPicker(body) {
	const isSkills = _subPicker.tab === 'skills';
	const query = (_subPicker.search || '').trim().toLowerCase();

	body.innerHTML = `
		<div class="as-pick-head">
			<button id="asSubBack" class="as-mini-btn" type="button">&larr; Back</button>
			<input id="asSubSearch" class="as-search" type="text" placeholder="${isSkills ? 'Search skills...' : 'Search potions...'}" value="${escapeHtml(_subPicker.search)}">
			${isSkills ? `<label class="as-sub" style="display:inline-flex;align-items:center;gap:3px;"><input id="asSubAll" type="checkbox" ${_subPicker.showAll ? 'checked' : ''}>All</label>` : ''}
		</div>
		<div id="asSubGrid" class="as-pick-grid"></div>
	`;

	body.querySelector('#asSubBack').addEventListener('click', () => {
		_subPicker = null;
		renderTabBody();
	});
	body.querySelector('#asSubSearch').addEventListener('input', e => {
		_subPicker.search = e.target.value || '';
		populateSubGrid(body.querySelector('#asSubGrid'), isSkills, _subPicker.search.trim().toLowerCase());
	});
	body.querySelector('#asSubAll')?.addEventListener('change', e => {
		_subPicker.showAll = e.target.checked;
		populateSubGrid(body.querySelector('#asSubGrid'), isSkills, (_subPicker.search || '').trim().toLowerCase());
	});

	populateSubGrid(body.querySelector('#asSubGrid'), isSkills, query);
}

function populateSubGrid(grid, isSkills, query) {
	if (!grid || !_hooks) return;
	grid.innerHTML = '';
	const prof = getProfile();

	if (isSkills) {
		const rawSkills = _hooks.getLearnedSkills();
		const skills = rawSkills.filter(s => {
			if (query && !s.name.toLowerCase().includes(query)) return false;
			if (_subPicker.showAll) return true;
			const id = Number(s.SKID);
			if (_subPicker.purpose === 'healSkill') return ACOLYTE_HEAL_SKILLS.has(id);
			if (_subPicker.purpose === 'buffSkill') return ACOLYTE_BUFF_SKILLS.has(id);
			if (_subPicker.purpose === 'debuffSkill') return ACOLYTE_DEBUFF_SKILLS.has(id);
			return true;
		});

		if (!skills.length) {
			grid.innerHTML = '<div class="as-empty">No matching skills found (check "All" for custom skills).</div>';
			return;
		}

		skills.forEach(sk => {
			const card = document.createElement('div');
			card.className = 'as-pick-card';

			const icon = document.createElement('div');
			icon.className = 'as-pick-icon';
			_hooks.loadPickerIcon(sk.resName, icon);

			const info = document.createElement('div');
			info.className = 'as-pick-info';
			info.innerHTML = `<div class="as-pick-name">${escapeHtml(sk.name)}</div><div class="as-pick-sub">Max Lv.${sk.level}</div>`;

			let chosenLv = sk.level;
			const stepWrap = document.createElement('span');
			stepWrap.className = 'as-stepper';
			stepWrap.innerHTML = `<button class="as-step-btn" type="button">−</button><span class="as-step-val">Lv.${chosenLv}</span><button class="as-step-btn" type="button">+</button>`;
			const [mBtn, valSpan, pBtn] = stepWrap.children;

			mBtn.addEventListener('click', e => {
				e.stopPropagation();
				chosenLv = Math.max(1, chosenLv - 1);
				valSpan.textContent = `Lv.${chosenLv}`;
			});
			pBtn.addEventListener('click', e => {
				e.stopPropagation();
				chosenLv = Math.min(sk.level, chosenLv + 1);
				valSpan.textContent = `Lv.${chosenLv}`;
			});

			card.appendChild(icon);
			card.appendChild(info);
			card.appendChild(stepWrap);

			card.addEventListener('click', () => {
				if (_subPicker.purpose === 'healSkill') {
					prof.healSkills = prof.healSkills.filter(h => h.skid !== sk.SKID);
					prof.healSkills.push({
						skid: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						minHpPct: sk.SKID === SKID_PR_SANCTUARY ? 55 : 75,
						priority: TARGET_PRIO.ALL,
						cooldownMs: sk.SKID === SKID_PR_SANCTUARY ? 3500 : 750
					});
				} else if (_subPicker.purpose === 'buffSkill') {
					prof.buffSkills = prof.buffSkills.filter(b => b.skid !== sk.SKID);
					prof.buffSkills.push({
						skid: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						priority: TARGET_PRIO.ALL,
						recastSec: estimateBuffDurationSec(sk.SKID, chosenLv)
					});
				} else if (_subPicker.purpose === 'debuffSkill') {
					prof.debuffSkills = prof.debuffSkills.filter(d => d.skid !== sk.SKID);
					prof.debuffSkills.push({
						skid: sk.SKID,
						level: chosenLv,
						name: sk.name,
						resName: sk.resName,
						cooldownMs: sk.SKID === SKID_PR_LEXAETERNA ? 3500 : 8000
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

	const items = _hooks.getInventoryEntries('items').filter(it => !query || it.name.toLowerCase().includes(query));
	if (!items.length) {
		grid.innerHTML = '<div class="as-empty">No usable items in inventory.</div>';
		return;
	}
	items.forEach(it => {
		const card = document.createElement('div');
		card.className = 'as-pick-card';

		const icon = document.createElement('div');
		icon.className = 'as-pick-icon';
		_hooks.loadPickerIcon(it.resName, icon);

		const info = document.createElement('div');
		info.className = 'as-pick-info';
		info.innerHTML = `<div class="as-pick-name">${escapeHtml(it.name)}</div><div class="as-pick-sub">Qty: ${it.count}</div>`;

		card.appendChild(icon);
		card.appendChild(info);

		card.addEventListener('click', () => {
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
			saveProfile();
			_subPicker = null;
			renderTabBody();
		});

		grid.appendChild(card);
	});
}

function startMapResumeWatcher() {
	if (_resumeWatcher) clearInterval(_resumeWatcher);
	_resumeWatcher = setInterval(() => {
		if (!_pendingResumeMap || Date.now() > _pendingResumeMap.until) {
			_pendingResumeMap = null;
			clearInterval(_resumeWatcher);
			_resumeWatcher = null;
			return;
		}
		if (!Session.Playing || !Session.Entity) return;
		const prevMap = _pendingResumeMap.map;
		const curMap = getCurrentMapName();
		_pendingResumeMap = null;
		clearInterval(_resumeWatcher);
		_resumeWatcher = null;

		const inTpGrace = Date.now() < _masterTpGraceUntil;
		if (!_running && isSupportClass() && (inTpGrace || !getProfile().stopOnMapChange || !prevMap || curMap === prevMap)) {
			setTimeout(() => {
				if (!_running && Session.Playing && Session.Entity && isSupportClass()) {
					AutoSupport.start();
				}
			}, 450);
		}
	}, 350);
}

/* =========================================================================
 * Public Module API
 * ========================================================================= */

const AutoSupport = {
	init(root, hooks) {
		_root = root;
		_hooks = hooks;
		getProfile();
		mountElements(root);
		hookChatCommands();
		hookMiniMapPartyMarks();
		syncSupportClassVisibility();

		if (!_jobWatchTimer) {
			_jobWatchTimer = setInterval(() => {
				hookMiniMapPartyMarks();
				syncSupportClassVisibility();
			}, 1500);
		}

		if (!_escHandler) {
			_escHandler = e => {
				if (e.key === 'Escape' && _configOpen) {
					AutoSupport.closeConfig();
				}
			};
			window.addEventListener('keydown', _escHandler);
		}

		const overlay = root.querySelector('#autoSupportOverlay');
		if (overlay) {
			['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown'].forEach(
				evt => overlay.addEventListener(evt, e => e.stopPropagation())
			);
			overlay.addEventListener('click', e => {
				if (e.target === overlay) AutoSupport.closeConfig();
			});
		}

		hooks.bindButton(
			root,
			'#autoSupportButton',
			e => {
				AutoSupport.toggle();
				hooks.stopPropagation(e);
			},
			() => AutoSupport.openConfig(),
			550
		);

		hooks.bindButton(root, '#autoSupportBadge', e => {
			AutoSupport.openConfig();
			hooks.stopPropagation(e);
		});

		root.querySelector('#asCloseBtn')?.addEventListener('click', () => AutoSupport.closeConfig());
		root.querySelector('#asModalStartBtn')?.addEventListener('click', () => AutoSupport.toggle());
		root.querySelector('#asAutoFillBtn')?.addEventListener('click', () => {
			autoFillAcolyteSkills();
			renderTabBody();
		});

		root.querySelectorAll('.as-tab').forEach(tabBtn => {
			tabBtn.addEventListener('click', () => {
				_subPicker = null;
				_activeTab = tabBtn.dataset.tab;
				root.querySelectorAll('.as-tab').forEach(b => b.classList.toggle('is-active', b === tabBtn));
				renderTabBody();
			});
		});

		syncToggleVisuals();
	},

	start() {
		if (_running || !Session.Playing || !Session.Entity || !isSupportClass()) return;
		if (AutoHunt && typeof AutoHunt.isRunning === 'function' && AutoHunt.isRunning()) {
			AutoHunt.stop();
		}

		hookMiniMapPartyMarks();
		clearFollowPath();

		const prof = getProfile();
		if (!prof.healSkills.length && !prof.buffSkills.length) {
			autoFillAcolyteSkills();
		}

		_running = true;
		_pausedByCmd = false;
		_stayByCmd = false;
		_pendingResumeMap = null;
		_startMap = getCurrentMapName();
		_lastHpObserved = getPlayerVitals().hp;
		_lastHitAt = 0;
		_lastMoveAt = 0;
		_lastWalkDest = null;
		_masterLostSince = 0;
		_lastFollowSeen = null;
		_cmdQueue.length = 0;
		_targetBuffTimers.clear();
		_debuffMobTimers.clear();

		setStatus('Supporting...');
		syncToggleVisuals();

		if (_timer === null) {
			_timer = setInterval(tick, TICK_MS);
		}
		tick();
	},

	stop(preserveResume = false) {
		_running = false;
		_pausedByCmd = false;
		_stayByCmd = false;
		if (!preserveResume) {
			_pendingResumeMap = null;
		}
		if (_timer !== null) {
			clearInterval(_timer);
			_timer = null;
		}
		clearFollowPath();
		_lastWalkDest = null;
		_masterLostSince = 0;
		_cmdQueue.length = 0;
		setStatus('OFF');
		syncToggleVisuals();
	},

	toggle() {
		if (_running) {
			AutoSupport.stop();
		} else {
			AutoSupport.start();
		}
	},

	isRunning() {
		return _running;
	},

	notifyManualMove() {
		if (_running) {
			_manualYieldUntil = Date.now() + 1200;
			clearFollowPath();
			_lastWalkDest = null;
		}
	},

	openConfig() {
		if (!_root || !isSupportClass() || (_hooks && _hooks.isEditMode && _hooks.isEditMode())) return;
		_configOpen = true;
		_subPicker = null;
		_root.querySelectorAll('.as-tab').forEach(b => b.classList.toggle('is-active', b.dataset.tab === _activeTab));
		renderTabBody();
		syncToggleVisuals();
		_root.querySelector('#autoSupportOverlay')?.classList.remove('disabled');
		_hooks?.syncHostZIndex?.();
		if (_root.host) {
			_root.host.style.zIndex = '1060';
		}
	},

	closeConfig() {
		_configOpen = false;
		_subPicker = null;
		_root?.querySelector('#autoSupportOverlay')?.classList.add('disabled');
		_hooks?.syncHostZIndex?.();
	},

	isConfigOpen() {
		return _configOpen;
	},

	onAppend() {
		if (!_root) return;
		hookMiniMapPartyMarks();
		syncSupportClassVisibility();
		if (!_jobWatchTimer) {
			_jobWatchTimer = setInterval(() => {
				hookMiniMapPartyMarks();
				syncSupportClassVisibility();
			}, 1500);
		}
		if (!_escHandler) {
			_escHandler = e => {
				if (e.key === 'Escape' && _configOpen) {
					AutoSupport.closeConfig();
				}
			};
			window.addEventListener('keydown', _escHandler);
		}
	},

	destroy() {
		const player = Session.Entity;
		const isDead = !!(player && player.ACTION && player.action === player.ACTION.DIE);
		const shouldResume = !!(_running && !isDead && (Session.Playing || Date.now() < _masterTpGraceUntil) && isSupportClass());
		if (shouldResume) {
			_pendingResumeMap = { map: _startMap || getCurrentMapName(), until: Date.now() + 12000 };
		}
		clearFollowPath();
		_partyCoords.clear();
		AutoSupport.stop(shouldResume);
		AutoSupport.closeConfig();
		if (_jobWatchTimer) {
			clearInterval(_jobWatchTimer);
			_jobWatchTimer = null;
		}
		if (_escHandler) {
			window.removeEventListener('keydown', _escHandler);
			_escHandler = null;
		}
		if (shouldResume) {
			startMapResumeWatcher();
		} else if (_resumeWatcher) {
			clearInterval(_resumeWatcher);
			_resumeWatcher = null;
		}
	}
};

export default AutoSupport;