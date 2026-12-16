/**
 * UI/Components/MemorialDungeon/MemorialDungeon.js
 *
 * The memorial dungeon window (UIMemorialDunWnd, WID_MEMORIALDUNWND): the
 * instance the party is queued for, its entry deadline once it is ready, and
 * its time limit while it runs. Engine/MapEngine/MemorialDungeon.js keeps
 * the state the client keeps in CSession from the ZC_MEMORIALDUNGEON_*
 * packets; this draws it.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Session from 'Engine/SessionStorage.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import { createBasicButton } from 'UI/GUI/BasicButton.js';
import { formatClientTime } from 'UI/GUI/Format.js';
import { formatMsgToHtml } from 'DB/System/Formatting.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import { coloredTextWidth, wrapPixelText } from 'UI/GUI/TextWrap.js';
import 'UI/Elements/Elements.js';
import htmlText from './MemorialDungeon.html?raw';
import cssText from './MemorialDungeon.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	TIME_TYPE2: ['MSI_TIME_TYPE2', 1260],
	// by state: "%s in Standby", "%s Available", "%s in Progress"
	STATE: [
		['MSI_MEMORIAL_DUN_WAITING', 1337],
		['MSI_MEMORIAL_DUN_READY', 1338],
		['MSI_MEMORIAL_DUN_IN', 1339]
	],
	PRIORITY: ['MSI_MEMORIAL_DUN_PRIORITY', 1342],
	NOTIFY: ['MSI_MEMORIAL_DUN_NOTIFY', 1343],
	NOTIFY2: ['MSI_MEMORIAL_DUN_NOTIFY2', 1344],
	DESTROY: ['MSI_MEMORIAL_DUN_DESTROY', 3270]
};

/**
 * A message by name, as the client finds msgstringtable.csv rows
 *
 * @param {[string, number]} message - name and msgstringtable.txt id
 * @param {string} defaultText
 * @return {string}
 */
function msg([name, id], defaultText) {
	return DB.getClientMessage(name, id, defaultText);
}

/**
 * MemorialDungeonState
 */
export const MEMORIAL_STATE = Object.freeze({
	WAITING: 0,
	READY: 1,
	IN_PROGRESS: 2
});

const WIDTH = 200;
const HEIGHT = 150;
const BODY_TOP = 17;

/**
 * CZ_MEMORIALDUNGEON_COMMAND: the party leader destroys the instance
 * (CGameMode MM_MEMORIALDUNGEON_COMMAND)
 */
const COMMAND_DESTROY = 3;

const MemorialDungeon = new GUIComponent('MemorialDungeon', cssText);

MemorialDungeon.render = () => htmlText;

/**
 * The dungeon, as CSession keeps it
 */
MemorialDungeon.info = {
	name: '',
	queue: 0,
	destroyTime: 0,
	enterLimitTime: 0,
	state: MEMORIAL_STATE.WAITING
};

/**
 * g_session.memorialWindowOpen: shown again after a map change
 */
MemorialDungeon.windowOpen = false;

/**
 * The window exists (shown or hidden by its close button), as the client's
 * g_windowMgr.memorialDunWnd
 */
MemorialDungeon.created = false;

/**
 * g_session.memorialWindowX/Y, null until moved
 */
MemorialDungeon.position = null;

let _destroyButton = null;

MemorialDungeon.init = function init() {
	const root = this.getRoot();
	root.querySelector('.titlebar .close').addEventListener('click', () => this.hide());
	this.draggable(root.querySelector('.titlebar'));

	_destroyButton = createBasicButton({
		text: msg(MSI.DESTROY, 'Destroy instance'),
		width: 125,
		onClick: () => {
			if (Session.isPartyLeader) {
				const pkt = new PACKET.CZ.MEMORIALDUNGEON_COMMAND();
				pkt.Command = COMMAND_DESTROY;
				Network.sendPacket(pkt);
			}
		}
	});
	_destroyButton.element.style.left = '41px';
	_destroyButton.element.style.top = '115px';
	_destroyButton.element.style.display = 'none';
	root.querySelector('#MemorialDungeon').appendChild(_destroyButton.element);
};

MemorialDungeon.onAppend = function onAppend() {
	this.refresh();
};

/**
 * UIMemorialDunWnd::Move: remember where it was left
 */
MemorialDungeon.onDragEnd = function onDragEnd() {
	this.position = {
		x: parseInt(this._host.style.left, 10) || 0,
		y: parseInt(this._host.style.top, 10) || 0
	};
};

/**
 * UIWindowMgr::MakeWindow(WID_MEMORIALDUNWND): no window without a dungeon;
 * placed where it was left, or at (0, 310), when first made
 *
 * @return {object|null} the window, null when there is no dungeon
 */
MemorialDungeon.ensure = function ensure() {
	if (!this.info.name) {
		return null;
	}
	if (!this.created) {
		this.created = true;
		const { x, y } = this.position || { x: 0, y: 310 };
		this.append();
		this._host.style.left = `${x}px`;
		this._host.style.top = `${y}px`;
		// kept on a screen too short for (0, 310), as append keeps the others
		this._fixPositionOverflow();
	} else if (!this.__active) {
		this.append();
	}
	this.windowOpen = true;
	return this;
};

/**
 * The close button (ID_CLOSE): hidden, not destroyed. Once the dungeon runs it
 * stays hidden across map changes.
 */
MemorialDungeon.hide = function hide() {
	this.remove();
	if (this.info.state === MEMORIAL_STATE.IN_PROGRESS) {
		this.windowOpen = false;
	}
};

/**
 * CloseWindow(WID_MEMORIALDUNWND): destroyed, its dungeon forgotten
 * (ResetDungeonInfo), and not made again on the next map
 */
MemorialDungeon.close = function close() {
	this.windowOpen = false;
	this.info.name = '';
	this.info.queue = 0;
	this.info.destroyTime = 0;
	this.info.enterLimitTime = 0;
	this.info.state = MEMORIAL_STATE.WAITING;
	this.created = false;
	this.remove();
};

/**
 * A map change destroys every window; the client makes this one again when
 * it was open (CGameMode::OnInit)
 */
MemorialDungeon.onMapLoaded = function onMapLoaded() {
	this.created = false;
	if (this.windowOpen) {
		this.ensure();
	}
};

/**
 * HK_MEMORIALWND_ONOFF: show or hide the window, or make it
 *
 * @param {object} key
 */
MemorialDungeon.onShortCut = function onShortCut(key) {
	if (key.cmd !== 'TOGGLE') {
		return;
	}
	if (!this.created) {
		this.ensure();
	} else if (this.__active) {
		this.remove();
	} else {
		this.append();
	}
};

/**
 * One line of text at (x, y), its ^RRGGBB codes as colours
 */
function drawText(body, x, y, text, markup = true) {
	const line = document.createElement('div');
	line.className = 'line';
	line.style.left = `${x}px`;
	line.style.top = `${y - BODY_TOP}px`;
	if (markup) {
		line.innerHTML = formatMsgToHtml(escapeHtml(text));
	} else {
		line.textContent = text;
	}
	body.appendChild(line);
}

/**
 * A line centred across the window
 */
function drawCentered(body, y, text) {
	drawText(body, Math.trunc((WIDTH - coloredTextWidth(text)) / 2), y, text);
}

/**
 * UM_REFRESH: UIMemorialDunWnd::ArrangeButtons, then its Paint
 */
MemorialDungeon.refresh = function refresh() {
	if (!this.__active) {
		return;
	}
	const { name, queue, destroyTime, enterLimitTime, state } = this.info;
	const body = this.getRoot().querySelector('.body');
	body.textContent = '';

	_destroyButton.element.style.display = Session.isPartyLeader && state === MEMORIAL_STATE.READY ? '' : 'none';

	const label = `^4169E1[${name}]^000000`;
	drawCentered(body, 30, msg(MSI.STATE[state], '%s').replace('%s', label));

	if (state === MEMORIAL_STATE.WAITING) {
		drawCentered(body, Math.trunc((HEIGHT - 17) / 2), msg(MSI.PRIORITY, '%d').replace('%d', queue));
	} else if (state === MEMORIAL_STATE.READY) {
		if (enterLimitTime) {
			const time = formatClientTime(msg(MSI.TIME_TYPE2, '%m/%d %H:%M'), enterLimitTime);
			const text = msg(MSI.NOTIFY, '%s').replace('%s', time);
			// broken at spaces: an English translation cut mid-word is not the client's intent
			const lines = wrapPixelText(text, WIDTH - 20);
			if (lines.length > 1) {
				let y = Math.trunc((HEIGHT - lines.length * 17 - 72) / 2) + 40;
				lines.forEach(line => {
					drawText(body, 10, y, line);
					y += 17;
				});
			} else if (lines.length) {
				drawText(body, Math.trunc((WIDTH - coloredTextWidth(text)) / 2), 55, lines[0]);
			}
		}
	} else if (state === MEMORIAL_STATE.IN_PROGRESS) {
		if (destroyTime) {
			drawText(body, 10, 55, msg(MSI.NOTIFY2, ''), false);
			const time = formatClientTime(msg(MSI.TIME_TYPE2, '%m/%d %H:%M'), destroyTime);
			drawCentered(body, 75, `^ff0000${time}^ffffff`);
		}
	}
};

export default UIManager.addComponent(MemorialDungeon);
