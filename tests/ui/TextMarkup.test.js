import { describe, expect, it } from 'vitest';
import { colorCodesToHtml, markupToHtml, stripColorCodes } from 'UI/GUI/TextMarkup.js';

/** Each run of text with the colour it is drawn in (nearest coloured span; 'link' for a link) */
function colouredRuns(html) {
	const div = document.createElement('div');
	div.innerHTML = html;
	const runs = [];
	const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		let el = node.parentElement;
		while (el !== div && !el.style.color && !el.classList.contains('ro-link')) {
			el = el.parentElement;
		}
		const color = el === div ? 'default' : el.classList.contains('ro-link') ? 'link' : el.style.color;
		const last = runs[runs.length - 1];
		if (last && last[1] === color) {
			last[0] += node.textContent;
		} else if (node.textContent) {
			runs.push([node.textContent, color]);
		}
	}
	return runs;
}

// The parsers these replace, as they were
const oldNpcBoxColors = text =>
	String(text)
		.replace(/\^([0-9A-Fa-f]{6})/g, (match, color) => `<span style="color:#${color}">`)
		.replace(/\^000000/g, '</span>');
function oldSkillDescriptionColors(txt) {
	let result;
	const colorReg = /\^([a-fA-F0-9]{6})/;
	while ((result = colorReg.exec(txt))) {
		txt = txt.replace(result[0], `<span style="color:#${result[1]}">`) + '</span>';
	}
	return txt;
}

const SAMPLES = [
	'Hello ^0000FFadventurer^000000, welcome.',
	'^FF0000Warning:^000000 the ^00AA00forest^000000 is ^0000FFdeep^000000.',
	'No colour at all.',
	'^777777Grey to the end',
	'Two ^FF0000red ^00FF00green^000000 done',
	'[Kafra] ^4d4dffSave point^000000 set'
];

describe('colorCodesToHtml', () => {
	it.each(SAMPLES)('draws the same colours as the old NpcBox/Quest parser: %s', text => {
		expect(colouredRuns(colorCodesToHtml(text))).toEqual(colouredRuns(oldNpcBoxColors(text)));
	});

	it.each(SAMPLES)('draws the same colours as the old SkillDescription parser: %s', text => {
		expect(colouredRuns(colorCodesToHtml(text))).toEqual(colouredRuns(oldSkillDescriptionColors(text)));
	});

	it('leaves no span open', () => {
		const html = colorCodesToHtml('a ^FF0000b ^00FF00c ^000000d');
		expect(html.match(/<span/g).length).toBe(html.match(/<\/span>/g).length);
	});
});

describe('stripColorCodes', () => {
	it('drops every code', () => {
		expect(stripColorCodes('^FF0000Red^000000 and ^abcdefmore')).toBe('Red and more');
	});
});

/** The links in some markup: [kind, text, info] */
function links(html) {
	const div = document.createElement('div');
	div.innerHTML = html;
	return [...div.querySelectorAll('.ro-link')].map(el => [el.dataset.link, el.textContent, el.dataset.linkInfo]);
}

describe('link tags (UITextViewer::AddItemLinks, AddNaviLinks, ...)', () => {
	it('reads every tag the client does, and <ITEMLINK> as an item', () => {
		const html = markupToHtml(
			'Bring <ITEM>Red Potion<INFO>501</INFO></ITEM>, <ITEMLINK>Knife<INFO>1201</INFO></ITEMLINK>, ' +
				'go to <NAVI>Payon<INFO>payon,1,2,0,000,0</INFO></NAVI>, see <QUEST>Hunt<INFO>1001</INFO></QUEST>, ' +
				'<TIPBOX>this tip<INFO>7</INFO></TIPBOX> and <URL>our site<INFO>https://example.com</INFO></URL>.'
		);
		expect(links(html)).toEqual([
			['item', 'Red Potion', '501'],
			['item', 'Knife', '1201'],
			['navi', 'Payon', 'payon,1,2,0,000,0'],
			['quest', 'Hunt', '1001'],
			['tip', 'this tip', '7'],
			['url', 'our site', 'https://example.com']
		]);
	});

	it('keeps a link out of the colour around it, as RemoveTextColors does', () => {
		const html = markupToHtml('^FF0000Take <ITEM>^00FF00Apple<INFO>512</INFO></ITEM> now^000000 please');
		expect(links(html)).toEqual([['item', 'Apple', '512']]);
		const div = document.createElement('div');
		div.innerHTML = html;
		const link = div.querySelector('.ro-link');
		expect(link.style.color).toBe('');
		expect(link.parentElement.style.color).toBe('rgb(255, 0, 0)');
		expect(div.textContent).toBe('Take Apple now please');
	});

	it('takes a link without <INFO>, and escapes the arguments', () => {
		expect(links(markupToHtml('<NAVI>Prontera</NAVI>'))).toEqual([['navi', 'Prontera', '']]);
		expect(links(markupToHtml('<URL>x<INFO>https://a.b/?q="1"&r=<2></INFO></URL>'))).toEqual([
			['url', 'x', 'https://a.b/?q="1"&r=<2>']
		]);
	});

	it('colours the rest as before', () => {
		const html = markupToHtml('^0000FFFind <ITEM>Apple<INFO>512</INFO></ITEM>^000000 in <NAVI>Payon<INFO>payon,1,2,0,000,0</INFO></NAVI>');
		expect(colouredRuns(html)).toEqual([
			['Find ', 'rgb(0, 0, 255)'],
			['Apple', 'link'],
			[' in ', 'rgb(0, 0, 0)'],
			['Payon', 'link']
		]);
		expect(markupToHtml('')).toBe('');
		expect(markupToHtml(undefined)).toBe('');
	});
});
