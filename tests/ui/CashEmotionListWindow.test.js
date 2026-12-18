import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sendBuyRequest = vi.fn();
const prompts = [];
const macro = { selected: '/ho', slot: '2', writes: [], restored: [] };
const skillTarget = { __active: false, _host: { style: { display: '' } } };

vi.mock('Core/Client.js', () => ({ default: { getRawFile: vi.fn(), loadFile: vi.fn() } }));
vi.mock('DB/DBManager.js', () => ({ default: { getMessage: (id, fallback) => fallback } }));
vi.mock('UI/UIManager.js', () => ({
	default: {
		addComponent: component => component,
		showPromptBox: (text, yes, no, onYes, onNo) => {
			const prompt = { text, onYes, onNo, __active: true, remove: vi.fn(() => (prompt.__active = false)) };
			prompts.push(prompt);
			return prompt;
		}
	}
}));
vi.mock('UI/Components/ChatBox/ChatBox.js', () => ({
	default: { addText: vi.fn(), ui: null, TYPE: { ERROR: 64 }, FILTER: { PUBLIC_LOG: 0 } }
}));
vi.mock('UI/Components/ShortCuts/ShortCuts.js', () => ({
	default: {
		__active: true,
		_host: { style: { display: '' } },
		getSelectedMacro: () => macro.selected,
		getSelectedMacroSlot: () => (macro.selected === null ? null : macro.slot),
		setMacro: (slot, value) => macro.restored.push([slot, value]),
		setSelectedMacro: value => {
			if (macro.selected === null) {
				return false;
			}
			macro.selected = value;
			macro.writes.push(value);
			return true;
		}
	}
}));
vi.mock('UI/Components/SkillTargetSelection/SkillTargetSelection.js', () => ({ default: skillTarget }));
vi.mock('UI/Components/Emoticons/Emoticons.js', () => ({ default: {} }));
vi.mock('UI/Components/Inventory/Inventory.js', () => ({
	default: { getItemById: () => ({ count: 99 }) }
}));
vi.mock('DB/CashEmotion/CashEmotionManager.js', () => ({
	BASE_PACK: 0,
	formatMessage: (format, ...values) => [format, ...values].join(' '),
	default: {
		purchaseItemId: 6909,
		selectedPackId: 0,
		getEmotion: (packId, emotionId) => ({ name: `/e${packId}_${emotionId}` }),
		getPackPrice: () => 10,
		getPackTitle: packId => `Pack ${packId}`,
		getString: key => key
	}
}));
vi.mock('Engine/MapEngine/CashEmotion.js', () => ({
	isSupported: () => true,
	playEmotion: vi.fn(),
	hasBasicSkill: () => true,
	sendBuyRequest,
	setWindow: vi.fn(),
	lookupMessage: vi.fn(),
	refreshSaleSchedule: vi.fn()
}));

const { default: CashEmotionList, registerEmotion, undoRegister } = await import(
	'UI/Components/CashEmotionList/CashEmotionList.js'
);
const CashEmotionManager = (await import('DB/CashEmotion/CashEmotionManager.js')).default;

beforeEach(() => {
	prompts.length = 0;
	sendBuyRequest.mockClear();
	macro.selected = '/ho';
	macro.writes = [];
	skillTarget.__active = false;
});

afterEach(() => {
	vi.useRealTimers();
	CashEmotionList.__active = false;
});

describe('CashEmotionList purchase question', () => {
	it('buys the pack it asked about while the window is open', () => {
		CashEmotionList.__active = true;
		CashEmotionManager.selectedPackId = 7;
		CashEmotionList.buy();
		CashEmotionManager.selectedPackId = 8;
		prompts[0].onYes();
		expect(sendBuyRequest).toHaveBeenCalledWith(7);
	});

	it('goes with the window (modal in the client), and buys nothing after', () => {
		CashEmotionList.__active = true;
		CashEmotionManager.selectedPackId = 7;
		CashEmotionList.buy();
		CashEmotionList.__active = false;
		CashEmotionList.onRemove();
		expect(prompts[0].remove).toHaveBeenCalled();
		prompts[0].onYes();
		expect(sendBuyRequest).not.toHaveBeenCalled();
	});

	it('keeps one question open at a time', () => {
		CashEmotionList.__active = true;
		CashEmotionManager.selectedPackId = 7;
		CashEmotionList.buy();
		CashEmotionList.buy();
		expect(prompts[0].remove).toHaveBeenCalled();
		prompts[0].onYes();
		expect(sendBuyRequest).not.toHaveBeenCalled();
		prompts[1].onYes();
		expect(sendBuyRequest).toHaveBeenCalledTimes(1);
	});
});

describe('CashEmotionList macro registration', () => {
	it('writes the selected macro on a click', () => {
		expect(registerEmotion(0, 3)).toBe(true);
		expect(macro.selected).toBe('/e0_3');
	});

	it('gives the macro back when the click began a double-click (playing)', () => {
		const tile = {};
		macro.restored.length = 0;
		registerEmotion(0, 3);
		// another tile's double-click (a search result) leaves it
		undoRegister(0, 3, tile);
		expect(macro.restored).toEqual([]);
		registerEmotion(0, 3);
		undoRegister(0, 3);
		// the slot the click wrote, even if another is selected now
		expect(macro.restored).toEqual([['2', '/e0_3']]);
	});

	it('keeps a registration a later double-click did not begin', () => {
		vi.useFakeTimers();
		vi.setSystemTime(1000000);
		macro.restored.length = 0;
		registerEmotion(0, 3);
		vi.setSystemTime(1000000 + 5000);
		undoRegister(0, 3);
		expect(macro.selected).toBe('/e0_3');
		registerEmotion(0, 4);
		undoRegister(0, 3);
		expect(macro.selected).toBe('/e0_4');
		expect(macro.restored).toEqual([]);
	});
});

describe('CashEmotionList Escape', () => {
	const escape = () => ({ which: 27, keyCode: 27, stopImmediatePropagation: vi.fn() });

	it('closes the window', () => {
		CashEmotionList.__active = true;
		const remove = vi.spyOn(CashEmotionList, 'remove').mockImplementation(() => {});
		expect(CashEmotionList.onKeyDown(escape())).toBe(false);
		expect(remove).toHaveBeenCalled();
		remove.mockRestore();
	});

	it('leaves it to a skill being aimed', () => {
		CashEmotionList.__active = true;
		skillTarget.__active = true;
		const remove = vi.spyOn(CashEmotionList, 'remove').mockImplementation(() => {});
		const event = escape();
		expect(CashEmotionList.onKeyDown(event)).toBe(true);
		expect(remove).not.toHaveBeenCalled();
		expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
		remove.mockRestore();
	});
});
