import { describe, it, expect, vi } from 'vitest';

vi.mock('Network/NetworkManager.js', () => ({ default: { sendPacket() {}, hookPacket() {} } }));

const { default: Escape } = await import('UI/Components/Escape/Escape.js');
const { default: htmlText } = await import('UI/Components/Escape/Escape.html?raw');

/** Escape.html in a host of its own, all buttons shown as after init */
function mount() {
	const host = document.createElement('div');
	const root = host.attachShadow({ mode: 'open' });
	root.innerHTML = htmlText;
	root.querySelectorAll('.resurection, .savepoint').forEach(el => (el.style.display = 'none'));
	Escape._host = host;
	Escape.getRoot = () => root;
	return root;
}

const shown = root =>
	[...root.querySelectorAll('.container button')].filter(el => el.style.display !== 'none').map(el => el.className);

describe('Escape death menu (UIEscOptionWnd dead layouts)', () => {
	it('can rebirth: Resurrection, save point, Return to game', () => {
		const root = mount();
		Escape.showDeathMenu(true);
		expect(shown(root)).toEqual(['resurection', 'savepoint', 'cancel']);
	});

	it('dead: save point, Return to game', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		expect(shown(root)).toEqual(['savepoint', 'cancel']);
	});

	it('alive again: the full menu without the death buttons', () => {
		const root = mount();
		Escape.showDeathMenu(true);
		Escape.resetMenu();
		expect(shown(root)).toEqual(['charselect', 'graphics', 'sound', 'hotkey', 'exit', 'cancel']);
	});
});
