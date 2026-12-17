/**
 * UI/GUI/TextWrap.js
 *
 * Text measured and wrapped as the client's windows do it: "Gulim" text at
 * height 12, which an English client draws in Arial, each character's GDI
 * advance a whole pixel.
 */

export const CLIENT_FONT = "12px Arial, 'Liberation Sans', Arimo, sans-serif";

const COLOR_CODE = /^\^[0-9A-Fa-f]{6}/;
const COLOR_CODES = /\^[0-9A-Fa-f]{6}/g;

let _context = null;
const _widths = new Map();

/**
 * One character's advance in whole pixels
 *
 * @param {string} char
 * @return {number}
 */
function charWidth(char, size = 12) {
	const key = size === 12 ? char : size + ':' + char;
	let width = _widths.get(key);
	if (width === undefined) {
		if (!_context) {
			_context = document.createElement('canvas').getContext('2d');
		}
		_context.font = size === 12 ? CLIENT_FONT : CLIENT_FONT.replace('12px', size + 'px');
		width = Math.round(_context.measureText(char).width);
		_widths.set(key, width);
	}
	return width;
}

/**
 * UIWindow::TextWidth: the sum of the characters' advances, markup included
 *
 * @param {string} text
 * @param {number} [size] font height, 12 by default
 * @return {number}
 */
export function textWidth(text, size = 12) {
	let width = 0;
	for (const char of String(text)) {
		width += charWidth(char, size);
	}
	return width;
}

/**
 * UIWindow::ColoredTextWidth: the width without the ^RRGGBB codes
 *
 * @param {string} text
 * @return {number}
 */
export function coloredTextWidth(text) {
	return textWidth(String(text).replace(COLOR_CODES, ''));
}

/**
 * UIWindow::WrapPixelText: break text into lines no wider than `width`,
 * character by character (not at spaces), a [bracketed] run moved whole to
 * the next line when it fits there, a colour code taking no room. A colour
 * set on one line does not carry over to the next. English words are cut in
 * two as well ("will be r" / "emoved"), as in the client.
 *
 * @param {string} text
 * @param {number} width
 * @param {object} [options]
 * @param {function(string): number} [options.measure] - width of a run of text
 * @return {string[]}
 */
export function wrapPixelText(text, width, { measure = textWidth } = {}) {
	const lines = [];
	text = String(text ?? '');
	if (!text || measure(text) <= 0) {
		return lines;
	}

	const chars = Array.from(text);
	let offset = 0;
	for (let row = 0; offset < chars.length && row <= 1000; ++row) {
		let extent = 0;
		let count = 0;
		let newline = false;

		for (let i = offset; i < chars.length; ++i) {
			newline = false;
			const previous = count;
			const char = chars[i];
			extent += measure(char);
			count += 1;

			if (char === '\r' || char === '\n') {
				newline = true;
				if (chars[i + 1] === '\n') {
					count += 1;
				}
				break;
			}

			if (char === '^' && COLOR_CODE.test(chars.slice(i, i + 7).join(''))) {
				extent -= measure('^000000');
			}

			if (char === '[') {
				const close = chars.indexOf(']', i);
				if (close !== -1) {
					const bracketWidth = measure(chars.slice(i, close + 1).join(''));
					if (extent + bracketWidth - measure(char) > width && bracketWidth <= width) {
						count = previous;
						break;
					}
				}
			}

			if (extent > width) {
				count = previous;
				break;
			}
		}

		if (count <= 0) {
			// a character wider than the line: the client gives up on it too
			break;
		}

		const line = chars.slice(offset, offset + (newline ? count - 1 : count)).join('');
		lines.push(newline && line === '' ? ' ' : line);
		offset += count;
	}
	return lines;
}

/**
 * WrapRichText, as UITextViewer's UM_SETTEXT calls it: lines of at
 * most `width` characters, broken after the last space, ']' or colour code
 * before the limit (or at the limit when there is none). Colour codes
 * (^RRGGBB) take no room. (The client's special case for [bracketed] groups
 * is left out.)
 *
 * @param {string} text
 * @param {number} width - in characters
 * @return {Array<string>}
 */
export function wrapRichText(text, width) {
	const lines = [];
	const end = text.length;
	let begin = 0;
	let current = 0;
	let limit = width;
	let breakAt = 0;

	while (current < end) {
		if (/^\^[0-9a-fA-F]{6}/.test(text.substring(current, current + 7))) {
			current += 7;
			limit += 7;
			breakAt = current;
		} else {
			current += 1;
		}

		while (text[current] === ' ') {
			current += 1;
			breakAt = current;
		}
		while (text[current] === ']') {
			current += 1;
			breakAt = current;
		}

		if (current >= limit || text[current] === '\n') {
			// The client keeps the newline in its line; it draws nothing
			const newline = text[current] === '\n';
			const split = newline ? ++current : breakAt;
			breakAt = split;
			if (split > begin) {
				lines.push(text.substring(begin, newline ? split - 1 : split));
				begin = split;
			} else {
				lines.push(text.substring(begin, current));
				begin = current;
			}
			limit = begin + width;
		}
	}

	if (begin < current) {
		lines.push(text.substring(begin, current));
	}
	return lines;
}
