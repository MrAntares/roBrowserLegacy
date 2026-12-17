import { describe, it, expect } from 'vitest';

const { ENTRIES, ESCAPE, LABELS, MSI_NAMES, NO_KEY, entryKeys, keyCodeOf, keyPieces, labelText } = await import(
	'UI/Components/HotkeyGuide/HotkeyGuideKeys.js'
);

const message = id => ({ 3147: 'Hanja' })[id] || '';
const bind = (key, mods = {}) => ({ init: { key, alt: false, ctrl: false, shift: false, ...mods }, cust: false });

describe('HotkeyGuide keys', () => {
	it('lists the eighteen actions of UIHotkeyGuideWnd::OnCreate in its order', () => {
		expect(ENTRIES.map(([id]) => id)).toEqual([
			105, 104, 283, 106, 103, 3134, 1317, 2859, 2353, 265, 3135, 2350, 3136, 2646, 3225, 3137, 574, 3138
		]);
	});

	it('names a key with its modifiers first, as "Alt + A"', () => {
		const shortcuts = { WinStats: bind(65, { alt: true }) };
		expect(entryKeys('WinStats', shortcuts, message)).toEqual({ text: 'Alt + A', keys: [65, 18] });
	});

	it('reads a changed key before the default one', () => {
		const shortcuts = { Bank: { ...bind(66, { ctrl: true }), cust: { key: 120, alt: false, ctrl: false, shift: true } } };
		expect(entryKeys('Bank', shortcuts, message)).toEqual({ text: 'Shift + F9', keys: [120, 16] });
	});

	it('puts several modifiers in the order Ctrl, Alt, Shift', () => {
		const shortcuts = { Sit: bind(45, { shift: true, alt: true, ctrl: true }) };
		expect(entryKeys('Sit', shortcuts, message).text).toBe('Ctrl + Alt + Shift + Insert');
	});

	it('writes "Non" for an action without a key, as the client does', () => {
		expect(entryKeys(null, {}, message)).toEqual({ text: NO_KEY, keys: [] });
		expect(entryKeys('Quest', {}, message)).toEqual({ text: NO_KEY, keys: [] });
		expect(entryKeys('Quest', { Quest: bind(0) }, message).text).toBe(NO_KEY);
	});

	it('gives a shared key to the last shortcut bound to it', () => {
		// World Map and Macro 10 both default to Alt + 0: the macro runs
		const shortcuts = { WorldMap: bind(48, { alt: true }), Macro10: bind(48, { alt: true }) };
		expect(entryKeys('WorldMap', shortcuts, message).text).toBe(NO_KEY);
	});

	it('shows the options window on Esc', () => {
		expect(entryKeys(ESCAPE, {}, message)).toEqual({ text: 'Esc', keys: [27] });
	});

	it('falls back to the key name for keys the keyboard has no label for', () => {
		const shortcuts = { Quest: bind(226) };
		expect(entryKeys('Quest', shortcuts, message, () => 'OEM_102').text).toBe('OEM_102');
		expect(entryKeys('Quest', shortcuts, message).text).toBe(NO_KEY);
	});

	it('reads Firefox key codes as the keyboard numbers them', () => {
		expect(keyCodeOf(59)).toBe(186);
		expect(keyCodeOf('173')).toBe(189);
		expect(keyCodeOf(65)).toBe(65);
	});

	it('takes the Hanja key text from the message table', () => {
		expect(labelText(25, message)).toBe('Hanja');
		expect(labelText(65, message)).toBe('A');
		expect(labelText(1, message)).toBe('');
	});

	it('lights Shift and Enter on both their keys', () => {
		expect(LABELS[16][2]).toEqual([508, 210, 2, 95, 20, 36]);
		expect(LABELS[13][2]).toEqual([876, 210, 6, 36, 0, 75]);
	});

	it('draws a key with the bitmaps of DrawKey', () => {
		expect(keyPieces([21, 46, 6, 36, 0, 36])).toEqual([
			{ src: 'hotkey_guide/bt_keyboard.bmp', x: 21, y: 46, width: 36 }
		]);
		expect(keyPieces([876, 132, 6, 36, 0, 75])[0].src).toBe('hotkey_guide/bt_enter2.bmp');
		expect(keyPieces([170, 249, 6, 246, 0, 36])).toEqual([
			{ src: 'hotkey_guide/bt_left.bmp', x: 170, y: 249, width: 6 },
			{ src: 'hotkey_guide/bt_mid.bmp', x: 176, y: 249, width: 234 },
			{ src: 'hotkey_guide/bt_right.bmp', x: 410, y: 249, width: 6 }
		]);
	});
	it('knows the MSI name of every message it shows', () => {
		ENTRIES.forEach(([id]) => expect(MSI_NAMES[id]).toMatch(/^MSI_/));
		[3045, 3128, 3129, 3130, 3131, 3132, 3133, 3139, 3140, 3147, 3148].forEach(id =>
			expect(MSI_NAMES[id]).toMatch(/^MSI_/)
		);
		expect(MSI_NAMES[105]).toBe('MSI_STATUS');
	});

	it('offers no key the chat box keeps for itself (F10, Enter, Up, Down)', () => {
		[121, 13, 38, 40].forEach(code => {
			const shortcuts = { Quest: bind(code, { alt: code !== 121 }) };
			expect(entryKeys('Quest', shortcuts, message)).toEqual({ text: NO_KEY, keys: [] });
		});
	});
});
