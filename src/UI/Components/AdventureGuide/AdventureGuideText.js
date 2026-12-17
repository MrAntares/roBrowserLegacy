/**
 * UI/Components/AdventureGuide/AdventureGuideText.js
 *
 * What the adventure guide's rows show, from the guide's tables, the tips and
 * the items, without the DOM (CUIQuestInfo::SetTitle, SetTip,
 * CUIItemInfo::SetDescription, CUIItem::RequestNavigation...).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { markupToHtml } from 'UI/GUI/TextMarkup.js';

const WHITESPACE = /^[ \r\n\t\v\f]+|[ \r\n\t\v\f]+$/g;

/** std::string erase(find_first_not_of / find_last_not_of) */
function trim(text) {
	return String(text).replace(WHITESPACE, '');
}

/** A tip's first paragraph up to its first line break */
function firstLine(tip) {
	const text = tip.paragraphs[0];
	const at = text.indexOf('\n');
	return trim(at === -1 ? text : text.slice(0, at));
}

/**
 * CUIQuestInfo::SetTitle (episodes and quests): the tip's title, from after
 * a "Q" to the last "(" when it has them, in bold, then its first line. A
 * tip without title or pages shows its id.
 *
 * @param {{title: string, paragraphs: string[]}} tip
 * @param {number} id
 * @return {Array<{text: string, bold: boolean}>}
 */
export function questTitleLines(tip, id) {
	if (!tip || !tip.title || !tip.paragraphs || !tip.paragraphs.length) {
		return [{ text: String(id), bold: true }];
	}
	const match = /Q(.+)\(/.exec(tip.title);
	return [
		{ text: trim(match ? match[1] : tip.title), bold: true },
		{ text: firstLine(tip), bold: false }
	];
}

/**
 * CUIQuestInfo::SetTip (dungeons): the tip's title up to its "#", in bold,
 * then its first line
 *
 * @param {{title: string, paragraphs: string[]}} tip
 * @param {number} id
 * @return {Array<{text: string, bold: boolean}>}
 */
export function dungeonTitleLines(tip, id) {
	if (!tip || !tip.title || !tip.paragraphs || !tip.paragraphs.length) {
		return [{ text: String(id), bold: true }];
	}
	const at = tip.title.indexOf('#');
	return [
		{ text: trim(at === -1 ? tip.title : tip.title.slice(0, at)), bold: true },
		{ text: firstLine(tip), bold: false }
	];
}

/**
 * CUIItemInfo::SetDescription: of the item's description lines, those with
 * a ^777777 value, each cut after every ^000000; no more lines are read once
 * seven are shown
 *
 * @param {string|string[]} description - the identified description
 * @return {string[]}
 */
export function itemDescriptionLines(description) {
	const source = Array.isArray(description) ? description : String(description || '').split('\n');
	const lines = [];
	for (const value of source) {
		if (lines.length > 6) {
			break;
		}
		let text = String(value);
		if (!text.includes('^777777')) {
			continue;
		}
		let at = text.indexOf('^000000');
		while (at !== -1) {
			lines.push(text.slice(0, at + 7));
			text = text.slice(at + 7).replace(/^[ \r\n\t\v\f]+/, '');
			at = text.indexOf('^000000');
		}
	}
	return lines;
}

/**
 * RequestNavigation's target: "map,x,y,..." (Mapinfo); x or y -1 for the map
 *
 * @param {string} target
 * @return {?{map: string, x: number, y: number, mapOnly: boolean}}
 */
export function parseNavigationTarget(target) {
	const parts = String(target || '').split(',');
	let map = '';
	let x = -1;
	let y = -1;
	if (parts.length > 2) {
		map = parts[0];
		x = parseInt(parts[1], 10) || 0;
		y = parseInt(parts[2], 10) || 0;
	}
	if (!map) {
		return null;
	}
	return { map, x, y, mapOnly: x === -1 || y === -1 };
}

/**
 * SearchNavigation's text: the target up to its first comma, none without one
 *
 * @param {string} target
 * @return {?string}
 */
export function navigationSearchText(target) {
	const at = String(target || '').indexOf(',');
	return at === -1 ? null : target.slice(0, at);
}

/** Where a picture goes while the markup is read: private use characters */
const ICON_OPEN = '\uE002';
const ICON_CLOSE = '\uE003';
const ICON_MARK = /\uE002(\d+)\uE003/g;

/**
 * A text viewer line: colour codes, links and ^i[id] item pictures
 * (CCreateLineInfo::LayoutItemImage), which `itemIcon` makes. The spaces
 * after a picture are not drawn: ParseChar adds them to the picture's
 * segment, and the picture's regex leaves them out.
 *
 * @param {string} text
 * @param {function(number): string} itemIcon - id to the picture's html
 * @return {string}
 */
export function lineToHtml(text, itemIcon) {
	const icons = [];
	const marked = String(text).replace(/\^i\[(\d{1,7})\]* */g, (match, id) => {
		icons.push(itemIcon(Number(id)));
		return `${ICON_OPEN}${icons.length - 1}${ICON_CLOSE}`;
	});
	return markupToHtml(marked).replace(ICON_MARK, (match, index) => icons[index]);
}
