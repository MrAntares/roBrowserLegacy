import { describe, it, expect, vi, afterEach } from 'vitest';

const sent = vi.hoisted(() => []);
vi.mock('Network/NetworkManager.js', () => ({
	default: { sendPacket: pkt => sent.push(pkt), hookPacket() {} }
}));

const { default: CashShop } = await import('UI/Components/CashShop/CashShop.js');

/** A window of its own (as the probability table) with a text field in its shadow root */
function otherWindowInput() {
	const host = document.createElement('div');
	document.body.appendChild(host);
	const input = document.createElement('input');
	host.attachShadow({ mode: 'open' }).appendChild(input);
	input.focus();
	return host;
}

function escape() {
	return new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27 });
}

describe('CashShop Escape', () => {
	const shopHost = document.createElement('div');
	const remove = vi.spyOn(CashShop, 'remove').mockImplementation(() => {});

	afterEach(() => {
		document.body.innerHTML = '';
		sent.length = 0;
		remove.mockClear();
	});

	it('closes the shop', () => {
		document.body.appendChild(shopHost);
		CashShop._host = shopHost;
		CashShop.onKeyDown(escape());
		expect(remove).toHaveBeenCalledTimes(1);
		expect(sent).toHaveLength(1);
	});

	it("leaves Escape to another window's text field", () => {
		document.body.appendChild(shopHost);
		CashShop._host = shopHost;
		otherWindowInput();
		CashShop.onKeyDown(escape());
		expect(remove).not.toHaveBeenCalled();
		expect(sent).toHaveLength(0);
	});
});
