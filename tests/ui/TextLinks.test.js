import { beforeEach, describe, expect, it, vi } from 'vitest';

const ItemInfo = vi.hoisted(() => ({ uid: 0, append: vi.fn(), remove: vi.fn(), setItem: vi.fn() }));
const Navigation = vi.hoisted(() => ({ uid: null, _host: null, show: vi.fn(), hide: vi.fn(), setNaviInfo: vi.fn() }));
vi.mock('UI/Components/ItemInfo/ItemInfo.js', () => ({ default: ItemInfo }));
const Quest = vi.hoisted(() => ({ showQuestInfo: vi.fn() }));
const TipBox = vi.hoisted(() => ({ showTip: vi.fn() }));
vi.mock('UI/Components/Navigation/Navigation.js', () => ({ default: Navigation }));
vi.mock('UI/UIManager.js', () => ({ default: { getComponent: name => ({ Quest, TipBox })[name] || null } }));

import { markupToHtml } from 'UI/GUI/TextMarkup.js';
import { onLinkClick } from 'UI/GUI/TextLinks.js';

/** Click the first link in some markup */
function click(markup) {
	const div = document.createElement('div');
	div.innerHTML = markupToHtml(markup);
	const target = div.querySelector('.ro-link') || div;
	return onLinkClick({ target });
}

describe('onLinkClick (UITextViewer::Activate)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		ItemInfo.uid = 0;
		Navigation.uid = null;
	});

	it('shows an item link’s item', () => {
		expect(click('<ITEM>Apple<INFO>512,0</INFO></ITEM>')).toBe(true);
		expect(ItemInfo.setItem).toHaveBeenCalledWith({ ITID: 512, IsIdentified: true });
	});

	it('starts navigation from a navigation link', () => {
		click('<NAVI>Payon<INFO>payon,1,2,0,000,0</INFO></NAVI>');
		expect(Navigation.setNaviInfo).toHaveBeenCalledWith('payon,1,2,0,000,0', 'Payon');
	});

	it('opens web addresses only', () => {
		const open = vi.spyOn(window, 'open').mockImplementation(() => null);
		click('<URL>site<INFO>https://example.com</INFO></URL>');
		click('<URL>bad<INFO>javascript:alert(1)</INFO></URL>');
		expect(open).toHaveBeenCalledTimes(1);
		expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener,noreferrer');
		open.mockRestore();
	});

	it('opens an address up to its first comma, as the client does', () => {
		const open = vi.spyOn(window, 'open').mockImplementation(() => null);
		click('<URL>site<INFO>https://example.com/a,b</INFO></URL>');
		expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
		open.mockRestore();
	});

	it('opens the quest window on a quest link’s quest', () => {
		expect(click('<QUEST>Hunt<INFO>1001</INFO></QUEST>')).toBe(true);
		expect(Quest.showQuestInfo).toHaveBeenCalledWith(1001);
	});

	it('opens the tip box on a tip box link’s tip', () => {
		expect(click('<TIPBOX>tip<INFO>7</INFO></TIPBOX>')).toBe(true);
		expect(TipBox.showTip).toHaveBeenCalledWith(7);
		expect(ItemInfo.setItem).not.toHaveBeenCalled();
		expect(Quest.showQuestInfo).not.toHaveBeenCalled();
	});

	it('ignores clicks off a link', () => {
		expect(click('plain text')).toBe(false);
	});
});
