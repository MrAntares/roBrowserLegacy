/**
 * UI/Components/HotkeyGuide/HotkeyGuideKeys.js
 *
 * The keyboard the hotkey guide draws (UIHotkeyGuideWnd::OnCreate) and the
 * eighteen actions under it, read from roBrowser's own key settings.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * Where a label's text sits in its key (HotkeyGuideKey::align)
 */
export const ALIGN = Object.freeze({ LEFT: 0, RIGHT: 2, CENTER: 6 });

/**
 * The MSI names of the messages the guide shows (MSGSTRINGID.h), so clients
 * whose msgstringtable.csv numbers its rows differently still find them
 */
export const MSI_NAMES = Object.freeze({
	103: 'MSI_PARTY',
	104: 'MSI_EQUIPED_ITEM',
	105: 'MSI_STATUS',
	106: 'MSI_ITEM',
	265: 'MSI_OPTIONWND',
	283: 'MSI_SKILLLIST',
	574: 'MSI_SHORTCUT_LIST',
	1317: 'MSI_QUESTWIN',
	2350: 'MSI_MENU_REPLAYWND',
	2353: 'MSI_MENU_NAVIGATIONWND',
	2646: 'MSI_ACHIEVEMENT_SYSTEM',
	2859: 'MSI_MINIMAP_TIP_WORLD_VIEW',
	3045: 'MSI_CLOSE',
	3128: 'MSI_HOTKEY_GUIDE',
	3129: 'MSI_OPTION',
	3130: 'MSI_SKILL_HOTKEY_F1_F9',
	3131: 'MSI_IMAGE_CAPTURE',
	3132: 'MSI_ZOOM_IN',
	3133: 'MSI_ZOOM_OUT',
	3134: 'MSI_GUILD',
	3135: 'MSI_BANK',
	3136: 'MSI_MAIL',
	3137: 'MSI_CASHSHOP',
	3138: 'MSI_SIT',
	3139: 'MSI_MOVE',
	3140: 'MSI_ROTATE',
	3147: 'MSI_CHINESE_CHARACTER',
	3148: 'MSI_HOTKEY_SETTING',
	3225: 'MSI_MAKE_CHAT_ROOM'
});

/**
 * Keys the chat box keeps for itself before any shortcut sees them (chat
 * history, chat height, sending), whatever modifiers are held: a shortcut
 * bound to one of them never runs, so the guide does not offer it
 */
export const RESERVED_KEYS = Object.freeze([13, 38, 40, 121]);

/**
 * Key labels by virtual key code: text, then the key [x, y, align, width,
 * padding, height] and, for Shift and Enter, the other key of the same name.
 * The client keeps its arrows and the menu key as CP949 symbols, which the
 * English client prints as '<', '^', 'v', '>' and nothing; these are the
 * symbols themselves. The Hanja key's text is a message (MSI_CHINESE_CHARACTER).
 */
export const LABELS = Object.freeze({
	8: ['←', [528, 93, 0, 75, 15, 36]],
	9: ['Tab', [21, 132, 0, 55, 15, 36]],
	13: ['Enter', [528, 171, 2, 75, 20, 36], [876, 210, 6, 36, 0, 75]],
	16: ['Shift', [21, 210, 0, 94, 15, 36], [508, 210, 2, 95, 20, 36]],
	17: ['Ctrl', [21, 249, 0, 55, 15, 36]],
	18: ['Alt', [118, 249, 6, 49, 0, 36]],
	19: ['Pause', [702, 46, 6, 36, 0, 36]],
	20: ['Caps', [21, 171, 0, 75, 15, 36]],
	25: [3147, [547, 249, 6, 56, 0, 36]],
	27: ['Esc', [21, 46, 6, 36, 0, 36]],
	32: ['Space', [170, 249, 6, 246, 0, 36]],
	33: ['PgUp', [702, 93, 6, 36, 0, 36]],
	34: ['PgDn', [702, 132, 6, 36, 0, 36]],
	35: ['End', [663, 132, 6, 36, 0, 36]],
	36: ['Home', [663, 93, 6, 36, 0, 36]],
	37: ['←', [624, 249, 6, 36, 0, 36]],
	38: ['↑', [663, 210, 6, 36, 0, 36]],
	39: ['→', [702, 249, 6, 36, 0, 36]],
	40: ['↓', [663, 249, 6, 36, 0, 36]],
	44: ['PrtSc', [624, 46, 6, 36, 0, 36]],
	45: ['Insert', [624, 93, 6, 36, 0, 36]],
	46: ['Delete', [624, 132, 6, 36, 0, 36]],
	48: ['0', [411, 93, 6, 36, 0, 36]],
	49: ['1', [60, 93, 6, 36, 0, 36]],
	50: ['2', [99, 93, 6, 36, 0, 36]],
	51: ['3', [138, 93, 6, 36, 0, 36]],
	52: ['4', [177, 93, 6, 36, 0, 36]],
	53: ['5', [216, 93, 6, 36, 0, 36]],
	54: ['6', [255, 93, 6, 36, 0, 36]],
	55: ['7', [294, 93, 6, 36, 0, 36]],
	56: ['8', [333, 93, 6, 36, 0, 36]],
	57: ['9', [372, 93, 6, 36, 0, 36]],
	65: ['A', [99, 171, 6, 36, 0, 36]],
	66: ['B', [274, 210, 6, 36, 0, 36]],
	67: ['C', [196, 210, 6, 36, 0, 36]],
	68: ['D', [177, 171, 6, 36, 0, 36]],
	69: ['E', [157, 132, 6, 36, 0, 36]],
	70: ['F', [216, 171, 6, 36, 0, 36]],
	71: ['G', [255, 171, 6, 36, 0, 36]],
	72: ['H', [294, 171, 6, 36, 0, 36]],
	73: ['I', [352, 132, 6, 36, 0, 36]],
	74: ['J', [333, 171, 6, 36, 0, 36]],
	75: ['K', [372, 171, 6, 36, 0, 36]],
	76: ['L', [411, 171, 6, 36, 0, 36]],
	77: ['M', [352, 210, 6, 36, 0, 36]],
	78: ['N', [313, 210, 6, 36, 0, 36]],
	79: ['O', [391, 132, 6, 36, 0, 36]],
	80: ['P', [430, 132, 6, 36, 0, 36]],
	81: ['Q', [79, 132, 6, 36, 0, 36]],
	82: ['R', [196, 132, 6, 36, 0, 36]],
	83: ['S', [138, 171, 6, 36, 0, 36]],
	84: ['T', [235, 132, 6, 36, 0, 36]],
	85: ['U', [313, 132, 6, 36, 0, 36]],
	86: ['V', [235, 210, 6, 36, 0, 36]],
	87: ['W', [118, 132, 6, 36, 0, 36]],
	88: ['X', [157, 210, 6, 36, 0, 36]],
	89: ['Y', [274, 132, 6, 36, 0, 36]],
	90: ['Z', [118, 210, 6, 36, 0, 36]],
	93: ['▤', [508, 249, 6, 36, 0, 36]],
	96: ['0', [759, 249, 6, 36, 0, 36]],
	97: ['1', [759, 210, 6, 36, 0, 36]],
	98: ['2', [798, 210, 6, 36, 0, 36]],
	99: ['3', [837, 210, 6, 36, 0, 36]],
	100: ['4', [759, 171, 6, 36, 0, 36]],
	101: ['5', [798, 171, 6, 36, 0, 36]],
	102: ['6', [837, 171, 6, 36, 0, 36]],
	103: ['7', [759, 132, 6, 36, 0, 36]],
	104: ['8', [798, 132, 6, 36, 0, 36]],
	105: ['9', [837, 132, 6, 36, 0, 36]],
	106: ['*', [837, 93, 6, 36, 0, 36]],
	107: ['+', [876, 132, 6, 36, 0, 75]],
	109: ['-', [876, 93, 6, 36, 0, 36]],
	110: ['Del', [837, 249, 6, 36, 0, 36]],
	111: ['/', [798, 93, 6, 36, 0, 36]],
	112: ['F1', [83, 46, 6, 36, 0, 36]],
	113: ['F2', [122, 46, 6, 36, 0, 36]],
	114: ['F3', [161, 46, 6, 36, 0, 36]],
	115: ['F4', [200, 46, 6, 36, 0, 36]],
	116: ['F5', [267, 46, 6, 36, 0, 36]],
	117: ['F6', [306, 46, 6, 36, 0, 36]],
	118: ['F7', [345, 46, 6, 36, 0, 36]],
	119: ['F8', [384, 46, 6, 36, 0, 36]],
	120: ['F9', [450, 46, 6, 36, 0, 36]],
	121: ['F10', [489, 46, 6, 36, 0, 36]],
	122: ['F11', [528, 46, 6, 36, 0, 36]],
	123: ['F12', [567, 46, 6, 36, 0, 36]],
	144: ['Num', [759, 93, 6, 36, 0, 36]],
	145: ['Scroll', [663, 46, 6, 36, 0, 36]],
	186: [';', [450, 171, 6, 36, 0, 36]],
	187: ['=', [489, 93, 6, 36, 0, 36]],
	188: [',', [391, 210, 6, 36, 0, 36]],
	189: ['-', [450, 93, 6, 36, 0, 36]],
	190: ['.', [430, 210, 6, 36, 0, 36]],
	191: ['/', [469, 210, 6, 36, 0, 36]],
	192: ['`', [21, 93, 6, 36, 0, 36]],
	219: ['[', [469, 132, 6, 36, 0, 36]],
	220: ['\\', [547, 132, 0, 56, 11, 36]],
	221: [']', [508, 132, 6, 36, 0, 36]],
	222: ["'", [489, 171, 6, 36, 0, 36]]
});

/**
 * Firefox's key codes for the keys Chrome and Windows number otherwise
 */
const KEY_ALIASES = Object.freeze({ 59: 186, 61: 187, 173: 189 });

/**
 * The modifier keys, in the order the text names them
 */
const MODIFIERS = Object.freeze([
	['ctrl', 17],
	['alt', 18],
	['shift', 16]
]);

/**
 * The actions under the keyboard, three columns of six (message id, and
 * the roBrowser shortcut that does the same). The client reads its own
 * hotkeys 47, 1, 2, 9, 5, 10, 3, 8, 42, -, 46, 38, 51, 49, 6, 37, 17, 12;
 * those roBrowser has no key for (navigation, replay, mail, cash shop)
 * read "Non" as the client writes an unbound one. The options window is
 * always Esc.
 */
export const ESCAPE = 'ESCAPE';
export const ENTRIES = Object.freeze([
	[105, 'WinStats'], // MSI_STATUS
	[104, 'Equipment'], // MSI_EQUIPED_ITEM
	[283, 'SkillList'], // MSI_SKILLLIST
	[106, 'Inventory'], // MSI_ITEM
	[103, 'Party'], // MSI_PARTY
	[3134, 'Guild'], // MSI_GUILD
	[1317, 'Quest'], // MSI_QUESTWIN
	[2859, 'WorldMap'], // MSI_MINIMAP_TIP_WORLD_VIEW
	[2353, null], // MSI_MENU_NAVIGATIONWND
	[265, ESCAPE], // MSI_OPTIONWND
	[3135, 'Bank'], // MSI_BANK
	[2350, null], // MSI_MENU_REPLAYWND
	[3136, null], // MSI_MAIL
	[2646, 'Achievement'], // MSI_ACHIEVEMENT_SYSTEM
	[3225, 'ChatRoom'], // MSI_MAKE_CHAT_ROOM
	[3137, null], // MSI_CASHSHOP
	[574, 'SkillBarSize'], // MSI_SHORTCUT_LIST (the skill bar, F12)
	[3138, 'Sit'] // MSI_SIT
]);

/** What the client writes for an action with no key */
export const NO_KEY = 'Non';

/**
 * A key and its modifiers, as one string
 *
 * @param {?object} key - {key, alt, ctrl, shift}
 * @return {string}
 */
function comboOf(key) {
	return key && key.key ? `${key.key}-${!!key.alt}-${!!key.ctrl}-${!!key.shift}` : '';
}

/**
 * The key code the guide's keyboard knows a key by
 *
 * @param {number|string} code
 * @return {number}
 */
export function keyCodeOf(code) {
	const value = parseInt(code, 10);
	return KEY_ALIASES[value] || value;
}

/**
 * A label's text
 *
 * @param {number} code
 * @param {function(number):string} message - DB.getMessage
 * @return {string}
 */
export function labelText(code, message) {
	const label = LABELS[code];
	if (!label) {
		return '';
	}
	return typeof label[0] === 'number' ? message(label[0]) || '' : label[0];
}

/**
 * The key an action has in roBrowser, as the guide shows it: its text
 * ("Alt + A", modifiers first) and the keys to light up while its button is
 * held. A key that another shortcut also uses goes to the last one bound to
 * it (BattleMode's key table), so an action that lost its key reads "Non".
 *
 * @param {?string} name - ShortCutControls.ShortCuts entry, ESCAPE or null
 * @param {object} shortcuts - ShortCutControls.ShortCuts
 * @param {function(number):string} message - DB.getMessage
 * @param {function(number):string} [keyName] - a key's name when the keyboard has no label for it
 * @return {{text: string, keys: Array<number>}}
 */
export function entryKeys(name, shortcuts, message, keyName) {
	if (name === ESCAPE) {
		return { text: labelText(27, message), keys: [27] };
	}
	const shortcut = name && shortcuts ? shortcuts[name] : null;
	const key = shortcut ? shortcut.cust || shortcut.init : null;
	if (!key || !key.key) {
		return { text: NO_KEY, keys: [] };
	}

	const combo = comboOf(key);
	let owner = null;
	Object.values(shortcuts).forEach(other => {
		if (other && comboOf(other.cust || other.init) === combo) {
			owner = other;
		}
	});
	if (owner !== shortcut) {
		return { text: NO_KEY, keys: [] };
	}

	const code = keyCodeOf(key.key);
	if (RESERVED_KEYS.includes(code)) {
		return { text: NO_KEY, keys: [] };
	}
	const main = labelText(code, message) || (keyName ? keyName(code) : '');
	if (!main) {
		return { text: NO_KEY, keys: [] };
	}

	const parts = [];
	const keys = [code];
	MODIFIERS.forEach(([flag, modifier]) => {
		if (key[flag]) {
			parts.push(labelText(modifier, message));
			keys.push(modifier);
		}
	});
	parts.push(main);
	return { text: parts.join(' + '), keys };
}

/**
 * The bitmaps that light a key up (UIHotkeyGuideWnd::DrawKey): one square
 * key, the tall Enter / +, or a left end, a middle and a right end
 *
 * @param {Array<number>} key - [x, y, align, width, padding, height]
 * @return {Array<{src: string, x: number, y: number, width: number}>}
 */
export function keyPieces(key) {
	const [x, y, , width, , height] = key;
	if (width === 36) {
		return [{ src: height === 75 ? 'hotkey_guide/bt_enter2.bmp' : 'hotkey_guide/bt_keyboard.bmp', x, y, width }];
	}
	return [
		{ src: 'hotkey_guide/bt_left.bmp', x, y, width: 6 },
		{ src: 'hotkey_guide/bt_mid.bmp', x: x + 6, y, width: width - 12 },
		{ src: 'hotkey_guide/bt_right.bmp', x: x + width - 6, y, width: 6 }
	];
}
