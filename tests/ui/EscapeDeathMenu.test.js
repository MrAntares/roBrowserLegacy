import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('Network/NetworkManager.js', () => ({ default: { sendPacket() {}, hookPacket() {} } }));

const { default: Escape } = await import('UI/Components/Escape/Escape.js');
const { default: UIManager } = await import('UI/UIManager.js');
const { default: DB } = await import('DB/DBManager.js');
const { default: htmlText } = await import('UI/Components/Escape/Escape.html?raw');

/** The open questions, as showPromptBox got them */
const prompts = [];

beforeEach(() => {
	prompts.length = 0;
	vi.spyOn(DB, 'getMessage').mockImplementation(id => 'msg' + id);
	vi.spyOn(DB, 'getClientMessage').mockImplementation((name, id) => name + ':' + id);
	vi.spyOn(UIManager, 'showPromptBox').mockImplementation((text, yes, no, onYes, onNo) => {
		const prompt = { text, yes, no, onYes, onNo, remove: vi.fn() };
		prompts.push(prompt);
		return prompt;
	});
});

/** Escape.html in a host of its own, after init */
function mount() {
	const host = document.createElement('div');
	const root = host.attachShadow({ mode: 'open' });
	root.innerHTML = htmlText;
	document.body.appendChild(host);
	Escape._host = host;
	Escape.getRoot = () => root;
	Escape.draggable = () => {};
	Escape.onRemove(); // drops a question left open by an earlier test
	Escape.init();
	Escape.onReturnSavePointRequest = vi.fn();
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

describe('Return to last save point asks first (MSI_MOVETO_SAVEPOINT)', () => {
	it('asks once, and goes only on yes, closing the menu', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		root.querySelector('.savepoint').click();
		root.querySelector('.savepoint').click();
		expect(prompts).toHaveLength(1);
		// by name, as the client finds msgstringtable.csv rows
		expect(prompts[0].text).toBe('MSI_MOVETO_SAVEPOINT:1548');
		expect(Escape.onReturnSavePointRequest).not.toHaveBeenCalled();
		prompts[0].onYes();
		expect(Escape.onReturnSavePointRequest).toHaveBeenCalledTimes(1);
		expect(Escape._host.style.display).toBe('none');
	});

	it('no keeps the death menu, and it can ask again', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		root.querySelector('.savepoint').click();
		prompts[0].onNo();
		expect(Escape.onReturnSavePointRequest).not.toHaveBeenCalled();
		expect(Escape._host.style.display).toBe('');
		root.querySelector('.savepoint').click();
		expect(prompts).toHaveLength(2);
	});

	it('Escape answers the question no and keeps the menu, as the modal one does', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		root.querySelector('.savepoint').click();
		Escape.onKeyDown({ which: 27, key: 'Escape' });
		expect(prompts[0].remove).toHaveBeenCalled();
		expect(Escape._host.style.display).toBe('');
		Escape.onKeyDown({ which: 27, key: 'Escape' });
		expect(Escape._host.style.display).toBe('none');
		expect(Escape.onReturnSavePointRequest).not.toHaveBeenCalled();
	});

	it('goes away with the menu (Return to game)', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		root.querySelector('.savepoint').click();
		root.querySelector('.cancel').click();
		expect(prompts[0].remove).toHaveBeenCalled();
		expect(Escape._host.style.display).toBe('none');
		root.querySelector('.savepoint').click();
		expect(prompts).toHaveLength(2);
	});

	it('goes away when you are revived meanwhile', () => {
		const root = mount();
		Escape.showDeathMenu(false);
		root.querySelector('.savepoint').click();
		Escape.resetMenu();
		expect(prompts[0].remove).toHaveBeenCalled();
	});
});
