/**
 * UI/Components/GuildStorageLog/GuildStorageLog.js
 *
 * The guild storage log (WID_GUILD_STORAGE_LOG), opened
 * by ZC_ACK_GUILDSTORAGE_LOG (the "guildopenstorage_log" script command, e.g.
 * the Guild Warehouse Manager): who put what into the guild storage or took
 * it out, and when, ten entries a page, under the tabs All, In and Out.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import PACKETVER from 'Network/PacketVerManager.js';
import { CATEGORY, splitLogs, pageCount, pageRows, pageText } from './GuildStorageLogPages.js';
import 'UI/Elements/Elements.js';
import htmlText from './GuildStorageLog.html?raw';
import cssText from './GuildStorageLog.css?raw';

/**
 * Client message ids
 */
const MSI = {
	ITEM_IN_OUT: 2542,
	LOG_FINISH: 2543, // "Log does not exist."
	UNKNOWN_ERROR: 2571
};

/**
 * ZC_ACK_GUILDSTORAGE_LOG results (e_guild_storage_log)
 */
export const GUILDSTORAGE_LOG = Object.freeze({
	SUCCESS: 0, // more to come
	FINAL_SUCCESS: 1,
	EMPTY: 2,
	FAILED: 3
});

/**
 * getItemName marks up a forged weapon's maker (<font color>); the client
 * draws the whole row in one colour, so only its text is kept
 *
 * @param {string} html
 * @return {string}
 */
function plainText(html) {
	const template = document.createElement('template');
	template.innerHTML = html;
	return template.content.textContent;
}

const GuildStorageLog = new GUIComponent('GuildStorageLog', cssText);

GuildStorageLog.render = () => htmlText;
// Escape closes the window before the game's Escape menu sees it
GuildStorageLog.captureKeyEvents = true;

/**
 * Entries received so far, and the window's state
 */
let _received = [];
let _lists = [[], [], []];
let _category = CATEGORY.ALL;
let _page = 1;

GuildStorageLog.init = function init() {
	const root = this.getRoot();

	this.draggable(root.querySelector('.titlebar'));

	// The client's message table leaves this heading empty ("NO MSG")
	root.querySelector('.head.inout').textContent = DB.getMessage(MSI.ITEM_IN_OUT, '') || 'In/Out';

	root.querySelectorAll('.tab').forEach(tab => {
		tab.addEventListener('mousedown', event => {
			event.stopPropagation();
			if (event.button === 0) {
				this.select(Number(tab.dataset.category));
			}
		});
	});
	root.querySelector('.btn.prev').addEventListener('click', () => this.turn(-1));
	root.querySelector('.btn.next').addEventListener('click', () => this.turn(1));
	root.querySelector('.btn.close').addEventListener('click', () => this.remove());
};

/**
 * Entries come until a final packet,
 * which opens the window on them
 *
 * @param {object} pkt - PACKET.ZC.ACK_GUILDSTORAGE_LOG
 */
GuildStorageLog.onLog = function onLog(pkt) {
	// Not this window before 2013-10-02 (see PACKET.ZC.ACK_GUILDSTORAGE_LOG)
	if (PACKETVER.value < 20131002) {
		return;
	}
	const translateLogs = logs =>
		(logs || []).map(log => ({
			...log,
			name: DB.translate(log.name, { preserveOnMissing: true })
		}));

	switch (pkt.result) {
		case GUILDSTORAGE_LOG.SUCCESS:
			_received.push(...translateLogs(pkt.logs));
			return;

		case GUILDSTORAGE_LOG.FINAL_SUCCESS:
			_received.push(...translateLogs(pkt.logs));
			this.open(_received);
			_received = [];
			return;

		case GUILDSTORAGE_LOG.EMPTY:
			_received = [];
			ChatBox.addText(DB.getMessage(MSI.LOG_FINISH), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
			return;

		default:
			// The client prints MSI_RESULT_FAIL_UNKNOWN, which reads "Now Logging Out."
			_received = [];
			ChatBox.addText(DB.getMessage(MSI.UNKNOWN_ERROR), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
	}
};

/**
 * EnsureWindow(WID_GUILD_STORAGE_LOG): at (middle - 300, middle - 225), on
 * the All tab's first page
 *
 * @param {Array<object>} logs
 */
GuildStorageLog.open = function open(logs) {
	_lists = splitLogs(logs);
	_category = CATEGORY.ALL;
	_page = 1;

	if (!this.__active) {
		this.append();
		this._host.style.left = Math.floor(Renderer.width * 0.5 - 300) + 'px';
		this._host.style.top = Math.floor(Renderer.height * 0.5 - 225) + 'px';
		this._fixPositionOverflow();
	}
	this.update();
};

/**
 * UM_TAB: a tab, from its first page
 *
 * @param {number} category
 */
GuildStorageLog.select = function select(category) {
	_category = category;
	_page = 1;
	this.update();
};

/**
 * ID_PREV, ID_NEXT: within the tab's pages
 *
 * @param {number} step - -1 or 1
 */
GuildStorageLog.turn = function turn(step) {
	const page = _page + step;
	if (page < 1 || page > pageCount(_lists[_category].length)) {
		return;
	}
	_page = page;
	this.update();
};

GuildStorageLog.onKeyDown = function onKeyDown(event) {
	if (event.which === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Paint: the chosen tab, the page number and the page's rows
 */
GuildStorageLog.update = function update() {
	const root = this.getRoot();
	const list = _lists[_category];

	root.querySelectorAll('.tab').forEach(tab => {
		tab.classList.toggle('on', Number(tab.dataset.category) === _category);
	});
	root.querySelector('.page').textContent = pageText(_page, pageCount(list.length));

	const rows = root.querySelector('.rows');
	rows.textContent = '';

	pageRows(list, _page).forEach(log => {
		const row = document.createElement('div');
		row.className = 'row' + (log.attribute ? ' broken' : '');

		// in.bmp for what was put in, out.bmp otherwise; ui-image paints its parent
		const icon = document.createElement('div');
		const image = document.createElement('ui-image');
		icon.className = 'icon ' + (log.action === 1 ? 'in' : 'out');
		image.setAttribute('src', log.action === 1 ? 'basic_interface/in.bmp' : 'basic_interface/out.bmp');
		icon.appendChild(image);
		row.appendChild(icon);

		const cells = [
			['item', plainText(DB.getItemName(log))],
			['count', String(Math.abs(log.count))],
			['name', log.name],
			['time', log.time]
		];
		cells.forEach(([name, text]) => {
			const cell = document.createElement('div');
			cell.className = 'cell ' + name;
			cell.textContent = text;
			row.appendChild(cell);
		});

		rows.appendChild(row);
	});
};

export default UIManager.addComponent(GuildStorageLog);
