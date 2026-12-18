/**
 * UI/Components/MessageBox/MessageBox.js
 *
 * The client's message box (UIMessageBox), which UIWindowMgr::Confirm and
 * AddMessageBox open: a frame window with the title bar, the white panel,
 * the text in a UITextViewer and an OK button, or OK and Cancel.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import GUIComponent from 'UI/GUIComponent.js';
import DB from 'DB/DBManager.js';
import { wrapRichText } from 'UI/GUI/TextWrap.js';
import { formatMsgToHtml } from 'DB/System/Formatting.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import htmlText from './MessageBox.html?raw';
import cssText from './MessageBox.css?raw';

/**
 * The size every caller gives it
 */
export const WIDTH = 280;
export const HEIGHT = 120;

/**
 * The client's title is a fixed "메시지", which an English client shows
 * as "Message": MSI_MESSAGEWND_TITLE is that word
 */
const MSI_MESSAGEWND_TITLE = 3477;

/**
 * UIMessageBox::Configure: where its buttons go, and how long its lines are
 *
 * @param {number} count - 1 (OK) or 2 (OK and Cancel)
 * @param {number} [width]
 * @param {number} [height]
 * @return {{buttons: Array<number>, top: number, wrap: number}}
 */
export function messageBoxLayout(count, width = WIDTH, height = HEIGHT) {
	return {
		// one button at width - 46; two from width - 91, 45 apart
		buttons: count > 1 ? [width - 91, width - 46] : [width - 46],
		top: height - 24,
		// UM_SETTEXT with width / 7.5 characters a line
		wrap: Math.trunc(width / 7.5)
	};
}

/**
 * Configure moves it to ((W - 640) / 2 + 185, (H - 480) / 2 + 180)
 *
 * @param {number} screenWidth
 * @param {number} screenHeight
 * @return {{left: number, top: number}}
 */
export function messageBoxPosition(screenWidth, screenHeight) {
	return {
		left: Math.trunc((screenWidth - 640) / 2) + 185,
		top: Math.trunc((screenHeight - 480) / 2) + 180
	};
}

/**
 * The text as UITextViewer shows it: wrapped, with a colour code carried
 * to the lines after it
 *
 * @param {string} text
 * @param {number} wrap - characters a line
 * @return {Array<string>} html, one entry a line
 */
export function messageLines(text, wrap) {
	let color = '';
	return wrapRichText(String(text ?? ''), wrap).map(line => {
		const html = formatMsgToHtml(escapeHtml(color + line));
		const codes = line.match(/\^[0-9a-fA-F]{6}/g);
		if (codes) {
			color = codes[codes.length - 1];
		}
		return html;
	});
}

/**
 * Create Component
 */
const MessageBox = new GUIComponent('MessageBox', cssText);

MessageBox.render = () => htmlText;
MessageBox.needFocus = true;
MessageBox.mouseMode = GUIComponent.MouseMode.FREEZE;

/**
 * Fill a box: its title, text, buttons and place
 *
 * @param {GUIComponent} box - a clone of MessageBox, prepared
 * @param {string} text
 * @param {Array<HTMLElement>} buttons - from left to right
 */
export function fillMessageBox(box, text, buttons) {
	const root = box._shadow;
	const layout = messageBoxLayout(buttons.length);

	root.querySelector('.title').textContent = DB.getMessage(MSI_MESSAGEWND_TITLE, 'Message');
	root.querySelector('.text').innerHTML = messageLines(text, layout.wrap)
		.map(line => `<div class="line">${line}</div>`)
		.join('');

	const btns = root.querySelector('.btns');
	buttons.forEach((button, index) => {
		button.style.left = layout.buttons[index] + 'px';
		btns.appendChild(button);
	});

	const { left, top } = messageBoxPosition(window.innerWidth, window.innerHeight);
	Object.assign(box._host.style, { left: left + 'px', top: top + 'px', zIndex: '100' });
}

export default MessageBox;
