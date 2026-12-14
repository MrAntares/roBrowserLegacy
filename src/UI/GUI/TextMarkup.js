/**
 * UI/GUI/TextMarkup.js
 *
 * The client's text markup, for every window that shows server or table text:
 * - ^RRGGBB colour codes: the colour runs from the code to the next one
 *   (^000000 is plain black, not a "close")
 * - link tags, Name<INFO>arguments</INFO> inside <ITEM>, <NAVI>, <QUEST>,
 *   <TIPBOX> or <URL> (UITextViewer::AddItemLinks, AddNaviLinks, ...). The
 *   client draws each link as its own underlined text button over the line,
 *   in the link colour whatever colour code comes before it
 *   (RemoveTextColors). <ITEMLINK> is read as <ITEM>, as roBrowser did.
 */

import { formatMsgToHtml } from 'DB/System/Formatting.js';

const COLOR_CODE = /\^[0-9A-Fa-f]{6}/g;
const LINK_TAG = /<(ITEMLINK|ITEM|NAVI|QUEST|TIPBOX|URL)>([\s\S]*?)(?:<INFO>([\s\S]*?)<\/INFO>)?<\/\1>/g;
const LINK_KIND = { ITEMLINK: 'item', ITEM: 'item', NAVI: 'navi', QUEST: 'quest', TIPBOX: 'tip', URL: 'url' };
const LINK_MARK = /\uE000(\d+)\uE001/g;

/**
 * The link buttons' colours (UITextButton: normal, hover), underlined
 * (UITextButton::Paint fills the bottom row in the text colour).
 * The client writes them as COLORREF, red in the low byte:
 * 0x00F4934A / 0x00FF7864 for item, navigation, quest and tip links,
 * 0x00E6A300 / 0x00EFB700 for URLs.
 */
export const LINK_CSS = `
.ro-link { color: #4a93f4; text-decoration: underline; cursor: pointer; }
.ro-link:hover { color: #6478ff; }
.ro-link.url-link { color: #00a3e6; }
.ro-link.url-link:hover { color: #00b7ef; }
`;

const ATTR_ESCAPES = { '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' };

function escapeAttribute(value) {
	return String(value).replace(/[&"<>]/g, c => ATTR_ESCAPES[c]);
}

/**
 * Drop the colour codes (chat lines have one colour)
 *
 * @param {string} text
 * @return {string}
 */
export function stripColorCodes(text) {
	return String(text).replace(COLOR_CODE, '');
}

/**
 * Colour codes to spans, each closing the one before
 *
 * @param {string} text
 * @return {string}
 */
export function colorCodesToHtml(text) {
	return formatMsgToHtml(String(text));
}

/**
 * One link: span.ro-link.<kind>-link, its <INFO> arguments in data-link-info
 *
 * @param {string} tag - ITEM, NAVI, QUEST, TIPBOX, URL or ITEMLINK
 * @param {string} name - the text shown
 * @param {string} info - the <INFO> arguments, comma separated
 * @return {string}
 */
function linkHtml(tag, name, info = '') {
	const kind = LINK_KIND[tag];
	const text = stripColorCodes(name);
	return (
		`<span class="ro-link ${kind}-link" data-link="${kind}" data-link-info="${escapeAttribute(info)}"` +
		` data-link-name="${escapeAttribute(text)}">${text}</span>`
	);
}

/**
 * All of the markup: links, then colours, with each link kept out of the
 * colour around it
 *
 * @param {string} text
 * @return {string}
 */
export function markupToHtml(text) {
	if (!text) {
		return '';
	}
	const links = [];
	const marked = String(text).replace(LINK_TAG, (match, tag, name, info) => {
		links.push(linkHtml(tag, name, info));
		return `\uE000${links.length - 1}\uE001`;
	});
	return colorCodesToHtml(marked).replace(LINK_MARK, (match, index) => links[index]);
}
