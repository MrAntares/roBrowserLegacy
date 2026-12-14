/**
 * @module Renderer/Effects/RagEffect/ServiceOptions
 *
 * ServiceOptions::Get for the converted effects: the client's on/off options with
 * the defaults of GameSettings.lub (ServiceOptions.cpp, LoadGameSettings). Each
 * option's `Default` is flipped for the few "hide" style ids (IsServiceOption).
 */

import { TT } from './gen/TalkType.gen.js';

/** GameSettings.lub, as ServiceOptions::LoadGameSettings opens it */
export const GAME_SETTINGS_PATH = 'data/luafiles514/lua files/optioninfo/gamesettings.lub';

/** IsServiceOption (ServiceOptions.cpp): their stored value is the opposite of the Default */
const INVERTED = new Set([
	TT.TT_FULL_AURA_ON_OFF,
	TT.TT_HIDE_AURA_ON_OFF,
	TT.TT_BOLD_NAME_TYPE_ON_OFF,
	TT.TT_BLOCK_CALL_ON_OFF,
	TT.TT_HIDE_FOOTPRINT_ON_OFF
]);

/**
 * The client GRF's GameSettings.lub (compiled Lua, which parseGameSettings cannot read): the options
 * whose OptionTbl entry has `Default = true`. The rest default to false.
 */
const CLIENT_DEFAULTS_ON = [
	'TT_EFFECT_ON_OFF',
	'TT_SKILL_SNAP_ON_OFF',
	'TT_MISS_EFFECT_ON_OFF',
	'TT_FOG_ON_OFF',
	'TT_SHOW_EMBLEM_ON_OFF',
	'TT_FULL_AURA_ON_OFF',
	'TT_HIDE_AURA_ON_OFF',
	'TT_NOCTRL_ON_OFF',
	'TT_LIGHTMAP_ON_OFF',
	'TT_WINDOW_SNAP_ON_OFF',
	'TT_SHOPPING_ON_OFF',
	'TT_STATEINFO_ON_OFF',
	'TT_MONSTERHP_ON_OFF',
	'TT_SHOW_CASHSHOP_BTN_ON_OFF',
	'TT_SHOW_GOLDPCCAFE_ON_OFF',
	'TT_QUAKE_ON_OFF',
	'TT_SHOW_MINIMAP_BUTTON_ONOFF',
	'TT_BLOCK_CALL_ON_OFF',
	'TT_SPRITEMABLE_ON_OFF',
	'TT_EXPAND_SIGHT_ON_OFF',
	'TT_SHOW_MERCHANT_SHOP_ON_OFF',
	'TT_ITEM_COMPARE_ON_OFF',
	'TT_EXTEND_DAMAGE_ON_OFF',
	'TT_SHOW_MAP_NAME_ON_OFF',
	'TT_HIDE_FOOTPRINT_ON_OFF',
	'TT_QUICK_SLOT_ON_OFF',
	'TT_PETINFO_ALERT_ONOFF'
];

/** the client's defaults for its listed options (on and off), as LoadGameSettings stores them */
function clientDefaults() {
	const out = new Map();
	for (const name of [
		...CLIENT_DEFAULTS_ON,
		'TT_ATTACK_SNAP_ON_OFF',
		'TT_ITEM_SNAP_ON_OFF',
		'TT_FIXED_CAMERA_ON_OFF',
		'TT_NAME_ABOVE_HEAD_ON_OFF',
		'TT_NOSHIFT_ON_OFF',
		'TT_BOLD_NAME_TYPE_ON_OFF',
		'TT_NOTALKMSG_ON_OFF',
		'TT_QUICKSPELL_ON_OFF',
		'TT_QUICKSPELL2_ON_OFF',
		'TT_NOTRADE_ON_OFF',
		'TT_NOTALKMSG2_ON_OFF',
		'TT_HOMUN_USERAI_ON_OFF',
		'TT_MER_USERAI_ON_OFF',
		'TT_MIN_EFFECT_ON_OFF',
		'TT_HIDE_PLAYER_ON_OFF',
		'TT_HIDE_SUMMON_ON_OFF',
		'TT_MOUSE_EXCLUSIVE_ON_OFF'
	]) {
		const id = TT[name];
		out.set(id, CLIENT_DEFAULTS_ON.includes(name) !== INVERTED.has(id));
	}
	return out;
}

/** @var {Map<number, boolean>} the values: the client's defaults until the file is read */
const _values = clientDefaults();

/**
 * CSession::m_serviceOption229: the player's own "minimise effects", which a siege map overrides while the
 * player is on it (the map packets set the option back to it before forcing it)
 */
let _ownMinEffect = !!_values.get(TT.TT_MIN_EFFECT_ON_OFF);

/**
 * @param {number} id TT_ id
 * @param {boolean} on the option's new value (a /command toggling it)
 */
export function setServiceOption(id, on) {
	_values.set(id, !!on);
	if (id === TT.TT_MIN_EFFECT_ON_OFF) {
		_ownMinEffect = !!on;
	}
}

/**
 * ZC_NOTIFY_MAPPROPERTY / ZC_NOTIFY_MAPPROPERTY2: TT_MIN_EFFECT_ON_OFF back to the player's own value, then
 * on for a siege map (MAPPROPERTY_AGITZONE, MAPTYPE_AGIT, MAPTYPE_AGIT_SIEGEV15)
 *
 * @param {boolean} siege
 */
export function applyMapMinEffect(siege) {
	_values.set(TT.TT_MIN_EFFECT_ON_OFF, siege || _ownMinEffect);
}

/**
 * Read the OptionTbl entries of GameSettings.lub (plain Lua text): each `ID = TT_x`
 * and the `Default = true|false` of the same entry
 *
 * @param {string} text
 * @return {Map<number, boolean>} the defaults read
 */
export function parseGameSettings(text) {
	const out = new Map();
	const entries = text.split(/\bID\s*=\s*/).slice(1);
	for (const entry of entries) {
		const name = /^(TT_\w+)/.exec(entry);
		const value = /\bDefault\s*=\s*(true|false)\b/.exec(entry);
		if (!name || !value || !(name[1] in TT)) {
			continue;
		}
		const id = TT[name[1]];
		out.set(id, (value[1] === 'true') !== INVERTED.has(id));
	}
	return out;
}

/**
 * @param {function(string, function(ArrayBuffer|string), function)} loadFile Client.loadFile
 * @param {function(): Array<[number, boolean]>} [saved] the options the player has set (roBrowser's preferences,
 *   where the client keeps them in its own settings): over the file's defaults, now and once the file is read
 */
export function loadServiceOptions(loadFile, saved = () => []) {
	const applySaved = () => {
		for (const [id, on] of saved()) {
			setServiceOption(id, on);
		}
	};
	applySaved();
	loadFile(
		GAME_SETTINGS_PATH,
		data => {
			const text = typeof data === 'string' ? data : new TextDecoder('latin1').decode(new Uint8Array(data));
			for (const [id, value] of parseGameSettings(text)) {
				_values.set(id, value);
				if (id === TT.TT_MIN_EFFECT_ON_OFF) {
					_ownMinEffect = value;
				}
			}
			applySaved();
		},
		() => {}
	);
}

/**
 * ServiceOptions::Get: false for an option the file does not list
 *
 * @param {number} id TT_ id
 * @return {number} 1 or 0
 */
export function serviceOption(id) {
	return _values.get(id) ? 1 : 0;
}
