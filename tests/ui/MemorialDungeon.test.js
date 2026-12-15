import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('DB/DBManager.js', () => ({
	default: { getMessage: id => `msg${id}`, getClientMessage: (name, id) => `msg${id}` }
}));
vi.mock('Network/NetworkManager.js', () => ({ default: { hookPacket: vi.fn(), sendPacket: vi.fn() } }));
vi.mock('Network/PacketStructure.js', () => ({ default: { ZC: {}, CZ: {} } }));
const addText = vi.fn();
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({ default: { addText, FILTER: { PUBLIC_LOG: 0 } } }));

const window = {
	info: { name: '', queue: 0, destroyTime: 0, enterLimitTime: 0, state: 0 },
	windowOpen: false,
	ensure: vi.fn(function () {
		if (!this.info.name) {
			return null;
		}
		this.windowOpen = true;
		return this;
	}),
	refresh: vi.fn(),
	close: vi.fn(function () {
		this.info.name = '';
		this.info.state = 0;
	})
};
vi.mock('UI/Components/MemorialDungeon/MemorialDungeon.js', () => ({
	default: window,
	MEMORIAL_STATE: { WAITING: 0, READY: 1, IN_PROGRESS: 2 }
}));

const E = await import('Engine/MapEngine/MemorialDungeon.js');
const { wrapPixelText } = await import('UI/GUI/TextWrap.js');
const { formatClientTime } = await import('UI/GUI/Format.js');

// every character 1px wide, so widths are character counts
const measure = text => Array.from(String(text)).length;

describe('wrapPixelText (UIWindow::WrapPixelText)', () => {
	it('breaks by character, as the client does', () => {
		expect(wrapPixelText('abcdefgh', 3, { measure })).toEqual(['abc', 'def', 'gh']);
	});

	it('gives a colour code no room', () => {
		expect(wrapPixelText('ab^ff0000cd', 4, { measure })).toEqual(['ab^ff0000cd']);
	});

	it('moves a [bracketed] run whole to the next line when it fits there', () => {
		expect(wrapPixelText('ab [cd]', 5, { measure })).toEqual(['ab ', '[cd]']);
	});

	it('ends a line at a newline, a blank line as one space', () => {
		// (a "\n\n" is taken as one break: the client looks for "\n" after it, meaning "\r\n")
		expect(wrapPixelText('ab\ncd', 10, { measure })).toEqual(['ab', 'cd']);
		expect(wrapPixelText('\nab', 10, { measure })).toEqual([' ', 'ab']);
	});

	it('breaks inside words, as the client does', () => {
		expect(wrapPixelText('will be removed', 10, { measure })).toEqual(['will be re', 'moved']);
		expect(wrapPixelText('within 12/15', 7, { measure })).toEqual(['within ', '12/15']);
	});
});

describe('formatClientTime', () => {
	it('fills the strftime fields of the client formats in local time', () => {
		const date = new Date(2026, 11, 5, 8, 4, 9);
		expect(formatClientTime('%m/%d %H:%M', date)).toBe('12/05 08:04');
		expect(formatClientTime('%Y.%m.%d %S %%', date)).toBe('2026.12.05 09 %');
		expect(formatClientTime('%y', date.getTime() / 1000)).toBe('26');
	});
});

describe('memorial dungeon packets', () => {
	beforeEach(() => {
		Object.assign(window.info, { name: '', queue: 0, destroyTime: 0, enterLimitTime: 0, state: 0 });
		window.windowOpen = false;
		vi.clearAllMocks();
	});

	it('queues, then readies, then runs the dungeon', () => {
		E.onSubscriptionInfo({ MemorialDungeonName: 'Tower', PriorityOrderNum: 2 });
		expect(window.info).toMatchObject({ name: 'Tower', queue: 2, state: 0 });
		expect(window.refresh).toHaveBeenCalledTimes(1);

		E.onInfo({ MemorialDungeonName: 'Tower', DestroyDate: 500, EnterTimeOutDate: 100 });
		expect(window.info).toMatchObject({ state: 1, destroyTime: 500, enterLimitTime: 100 });

		E.onNotify({ Type: 0, EnterLimitDate: 0 });
		expect(window.info.state).toBe(2);
		expect(window.refresh).toHaveBeenCalledTimes(3);
	});

	it('leaves a hidden running dungeon hidden on a repeated info', () => {
		Object.assign(window.info, { name: 'Tower', state: 2 });
		E.onInfo({ MemorialDungeonName: 'Tower', DestroyDate: 500, EnterTimeOutDate: 0 });
		expect(window.ensure).not.toHaveBeenCalled();
	});

	it('closes on a cancelled reservation, with the client notice', () => {
		Object.assign(window.info, { name: 'Tower' });
		E.onSubscriptionNotify({ PriorityOrderNum: -1 });
		expect(window.close).toHaveBeenCalled();
		expect(addText).toHaveBeenCalledWith('msg1345', null, 0, '#FFFF64');
	});

	it('closes when the dungeon ends, saying why', () => {
		Object.assign(window.info, { name: 'Tower', state: 2 });
		E.onNotify({ Type: 1, EnterLimitDate: 0 });
		expect(window.close).toHaveBeenCalled();
		expect(addText).toHaveBeenCalledWith('msg1346', null, 0, '#FFFF64');
	});

	it('opens nothing without a dungeon', () => {
		E.onSubscriptionNotify({ PriorityOrderNum: 4 });
		expect(window.refresh).not.toHaveBeenCalled();
	});
});
