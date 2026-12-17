/**
 * DB/TipBox/TipTag.js
 *
 * Tip tags in chat: the tip box's tag button puts a tip into the chat line
 * as an <ITEML> link whose item part is "00000T" and the tip id
 * (UIItemTagCtrl::AddSkillTag). The chat shows it as "<title>", in pink,
 * and a click opens the tip box on that tip (UIChatHisBox, UIItemTagButton).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import TipBoxManager, { trimTitle } from 'DB/TipBox/TipBoxManager.js';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** NavigationLinkParser::ItemLinkMessageId stops at these, or at the end */
const DELIMITERS = "!#$%&'()*+,-/";

/** What follows the tip id in a tip tag */
const TIP_TAG_TAIL = "%0&0'0(1)0";

const TIP_TAG_HEAD = '00000T';

/** The tag's colour, COLORREF 0x7F00E4 */
export const TIP_TAG_COLOR = '#e4007f';

/** UIItemTagCtrl::AddSkillTag cuts a title longer than 17 + 4 characters to 17 and "..." */
const LABEL_WIDTH = 17;

/**
 * UIItemTagCtrl::ItemLinkNumberText: base 62, at least two digits
 *
 * @param {number} value
 * @return {string}
 */
export function tipTagNumber(value) {
	let number = value;
	const reversed = [];
	do {
		reversed.push(DIGITS[number % 62]);
		number = Math.floor(number / 62);
	} while (number >= 62);
	reversed.push(DIGITS[number]);
	return reversed.reverse().join('');
}

/**
 * NavigationLinkParser::DecodeNavigationNumber: characters that are not
 * base 62 digits count for nothing
 *
 * @param {string} value
 * @return {number}
 */
function decodeNumber(value) {
	let result = 0;
	for (let i = 0; i < value.length; ++i) {
		const digit = DIGITS.indexOf(value[i]);
		if (digit !== -1) {
			result += digit * Math.pow(62, value.length - 1 - i);
		}
	}
	return result;
}

/**
 * The chat link for a tip
 *
 * @param {number} id
 * @return {string}
 */
export function createTipTag(id) {
	return `<ITEML>${TIP_TAG_HEAD}${tipTagNumber(id)}${TIP_TAG_TAIL}</ITEML>`;
}

/**
 * The tip a chat link names (ItemLinkMessageId), or null when it is not a
 * tip tag
 *
 * @param {string} link - <ITEML>...</ITEML>
 * @return {number|null}
 */
export function tipTagId(link) {
	const match = /^<ITEML>([\s\S]*?)<\/ITEML>$/i.exec(String(link));
	if (!match || match[1].slice(0, 6) !== TIP_TAG_HEAD) {
		return null;
	}
	const text = match[1];
	let value = '';
	for (let i = 6; i <= text.length; ++i) {
		const c = i < text.length ? text[i] : '';
		if (c >= '0') {
			value += c;
			continue;
		}
		// the end of the text stops it too
		if ((c === '' || DELIMITERS.includes(c)) && value) {
			return decodeNumber(value);
		}
	}
	return -1;
}

/**
 * CTipBoxMgr::Title(id, &abbreviated, 17): the title up to '#', cut to its
 * first 17 characters and "..." when longer than 21
 *
 * @param {number} id
 * @return {{title: string, label: string}|null} null when there is no such tip (UIChatHisBox::Name)
 */
export function tipTagTitle(id) {
	if (id < 0 || TipBoxManager.maxTipId < id) {
		return null;
	}
	const title = trimTitle(TipBoxManager.getTip(id).title);
	if (!title) {
		return null;
	}
	const label = title.length > LABEL_WIDTH + 4 ? title.slice(0, LABEL_WIDTH) + '...' : title;
	return { title, label };
}

/**
 * How a chat line shows a link where the client draws it as text (over a
 * head, UIChatHisBox::Convert): "<title>" for a tip tag, nothing for an
 * unknown tip, null for a link that is not a tip tag
 *
 * @param {string} link
 * @return {string|null}
 */
export function tipTagText(link) {
	const id = tipTagId(link);
	if (id === null) {
		return null;
	}
	const tip = tipTagTitle(id);
	return tip ? `<${tip.label}>` : '';
}
