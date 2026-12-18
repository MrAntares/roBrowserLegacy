import { describe, expect, it, vi } from 'vitest';

vi.mock('DB/DBManager.js', () => ({
	default: { getMessage: (id, fallback) => (id === 3477 ? 'Message' : fallback) }
}));

const { WIDTH, HEIGHT, messageBoxLayout, messageBoxPosition, messageLines } = await import(
	'UI/Components/MessageBox/MessageBox.js'
);

describe('MessageBox (UIMessageBox)', () => {
	it('is 280x120, as every caller makes it', () => {
		expect([WIDTH, HEIGHT]).toEqual([280, 120]);
	});

	it('puts one button at width - 46 and two from width - 91, at height - 24', () => {
		expect(messageBoxLayout(1)).toEqual({ buttons: [234], top: 96, wrap: 37 });
		expect(messageBoxLayout(2)).toEqual({ buttons: [189, 234], top: 96, wrap: 37 });
	});

	it('opens where Configure moves it', () => {
		expect(messageBoxPosition(800, 600)).toEqual({ left: 265, top: 240 });
		expect(messageBoxPosition(1024, 768)).toEqual({ left: 377, top: 324 });
	});

	it('wraps the text at 37 characters, as Ragexe shows the save point question', () => {
		expect(messageLines('Do you really want to go back to your savepoint?', 37)).toEqual([
			'Do you really want to go back to your ',
			'savepoint?'
		]);
	});

	it('escapes the text and carries a colour to the next line', () => {
		const lines = messageLines('<b>^FF0000red words that run on</b> past the end', 20);
		expect(lines.join('')).not.toContain('<b>');
		expect(lines[0]).toContain('&lt;b&gt;');
		expect(lines[0]).toContain('<span style="color:#FF0000">');
		expect(lines[1]).toContain('<span style="color:#FF0000">');
	});

	it('shows an empty box for no text', () => {
		expect(messageLines(undefined, 37)).toEqual([]);
	});
});
