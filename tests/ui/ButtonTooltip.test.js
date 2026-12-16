import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('Preferences/ShortCutControls.js', () => ({
	default: {
		ShortCuts: {
		ITEM: { init: { key: 69, alt: true, ctrl: false, shift: false }, cust: false, component: 'Inventory', cmd: 'TOGGLE' },
		MER: { init: { key: 82, alt: false, ctrl: true, shift: false }, cust: false, component: 'MercenaryInformations', cmd: 'TOGGLE' },
		SKILL: {
			init: { key: 83, alt: true, ctrl: false, shift: false },
			cust: { key: 75, alt: false, ctrl: true, shift: true },
			component: 'SkillList',
			cmd: 'TOGGLE'
		},
		INFO: { init: { key: 86, alt: true, ctrl: false, shift: false }, cust: false, component: 'BasicInfo', cmd: 'EXTEND' },
		MAP: { init: { key: 48, alt: true, ctrl: false, shift: false }, cust: false, component: 'WorldMap', cmd: 'TOGGLE' },
		MACRO: { init: { key: 48, alt: true, ctrl: false, shift: false }, cust: false, component: 'ShortCuts', cmd: 'EXECUTE_MACRO_10' }
		}
	}
}));
vi.mock('UI/UIVersionManager.js', () => ({
	default: { getPublicName: name => ({ InventoryV3: 'Inventory', BasicInfoV5: 'BasicInfo' })[name] || false }
}));

const { shortcutText, publicName, showButtonTooltip, hideButtonTooltip, attachFrameTooltips } = await import(
	'UI/GUI/ButtonTooltip.js'
);

describe('shortcutText', () => {
	it('writes the key as the client does', () => {
		expect(shortcutText('Inventory', 'TOGGLE')).toBe('Alt + E');
		expect(shortcutText('MercenaryInformations', 'TOGGLE')).toBe('Ctrl + R');
	});

	it('follows a key the player changed', () => {
		expect(shortcutText('SkillList', 'TOGGLE')).toBe('Ctrl + Shift + K');
	});

	it('is empty for a window without a key', () => {
		expect(shortcutText('Storage', 'TOGGLE')).toBe('');
	});

	it('is empty when a later shortcut takes the same key', () => {
		expect(shortcutText('WorldMap', 'TOGGLE')).toBe('');
	});
});

describe('publicName', () => {
	it('maps the selected version back to its public name', () => {
		expect(publicName('InventoryV3')).toBe('Inventory');
		expect(publicName('Storage')).toBe('Storage');
	});
});

describe('showButtonTooltip', () => {
	beforeEach(() => {
		document.body.replaceChildren();
	});

	it('shows one shared box and hides it', () => {
		const a = showButtonTooltip('Alt + E', 10, 20);
		const b = showButtonTooltip('Alt + Q', 30, 40);
		expect(a).toBe(b);
		expect(document.querySelectorAll('.ro-button-tooltip').length).toBe(1);
		expect([b.textContent, b.style.left, b.style.top, b.style.display]).toEqual(['Alt + Q', '30px', '40px', 'block']);
		hideButtonTooltip();
		expect(b.style.display).toBe('none');
	});

	it('lets the box go at most 3px past the top-left edge', () => {
		const el = showButtonTooltip('x', -50, -50);
		expect([el.style.left, el.style.top]).toEqual(['-3px', '-3px']);
	});

	it('shows nothing for empty text', () => {
		expect(showButtonTooltip('', 0, 0)).toBeNull();
	});
});

describe('attachFrameTooltips', () => {
	function windowWith(name, html) {
		const host = document.createElement('div');
		document.body.replaceChildren(host);
		const root = host.attachShadow({ mode: 'open' });
		root.innerHTML = html;
		return { name, getRoot: () => root, root };
	}

	it('shows the toggle key over the close button, 20px up', () => {
		const win = windowWith('InventoryV3', '<button class="base close"></button>');
		attachFrameTooltips(win);
		const close = win.root.querySelector('.close');
		close.getBoundingClientRect = () => ({ left: 100, top: 50 });
		close.dispatchEvent(new MouseEvent('mouseenter'));
		const tip = document.querySelector('.ro-button-tooltip');
		expect([tip.textContent, tip.style.left, tip.style.top]).toEqual(['Alt + E', '100px', '30px']);
		close.dispatchEvent(new MouseEvent('mouseleave'));
		expect(tip.style.display).toBe('none');
	});

	it('gives only the basic info window’s minimize button a tooltip', () => {
		// as BasicInfoV0-V5 draw it: the top bar's right button
		const info = windowWith('BasicInfoV5', '<div class="topbar"><button class="right"></button></div>');
		attachFrameTooltips(info);
		info.root.querySelector('.topbar > .right').dispatchEvent(new MouseEvent('mouseenter'));
		expect(document.querySelector('.ro-button-tooltip').textContent).toBe('Alt + V');

		const inv = windowWith('InventoryV3', '<button class="base mini"></button>');
		attachFrameTooltips(inv);
		inv.root.querySelector('.mini').dispatchEvent(new MouseEvent('mouseenter'));
		expect(document.querySelector('.ro-button-tooltip')).toBeNull();
	});
});
