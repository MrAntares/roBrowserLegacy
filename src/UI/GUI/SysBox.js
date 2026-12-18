/**
 * UI/GUI/SysBox.js
 *
 * The frame the client paints around its windows: the sysbox_* corners, their
 * edges tiled every 14px, and the inside filled with palette (2, 2), white.
 * It follows the window's size, so a window that grows keeps its frame.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';

const PIECES = ['lu', 'mu', 'ru', 'lm', 'rm', 'ld', 'md', 'rd'];

/**
 * The frame's elements, to put first in the window
 */
export const SYSBOX_HTML = `<div class="sysbox">${PIECES.map(piece => `<div class="${piece}"></div>`).join('')}<div class="mm"></div></div>`;

/**
 * Its CSS: the window it is in must be positioned
 */
export const SYSBOX_CSS = `
.sysbox, .sysbox > div {
	position: absolute;
}
.sysbox {
	inset: 0;
	pointer-events: none;
}
.sysbox > div {
	background-repeat: repeat;
}
.sysbox .lu, .sysbox .ru, .sysbox .ld, .sysbox .rd {
	width: 14px;
	height: 14px;
}
.sysbox .lu { left: 0; top: 0; }
.sysbox .ru { right: 0; top: 0; }
.sysbox .ld { left: 0; bottom: 0; }
.sysbox .rd { right: 0; bottom: 0; }
.sysbox .mu, .sysbox .md, .sysbox .mm {
	left: 14px;
	right: 14px;
}
.sysbox .mu { top: 0; height: 14px; }
.sysbox .md { bottom: 0; height: 14px; }
.sysbox .lm, .sysbox .rm, .sysbox .mm {
	top: 14px;
	bottom: 14px;
}
.sysbox .lm { left: 0; width: 14px; }
.sysbox .rm { right: 0; width: 14px; }
.sysbox .mm { background-color: #ffffff; }
`;

/**
 * Load the frame's bitmaps into it
 *
 * @param {ShadowRoot|HTMLElement} root - holds the .sysbox
 */
export function loadSysBox(root) {
	for (const piece of PIECES) {
		Client.loadFile(DB.INTERFACE_PATH + `sysbox_${piece}.bmp`, url => {
			const el = root.querySelector(`.sysbox .${piece}`);
			if (el) {
				el.style.backgroundImage = `url(${url})`;
			}
		});
	}
}
