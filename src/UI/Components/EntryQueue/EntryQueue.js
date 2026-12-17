/**
 * UI/Components/EntryQueue/EntryQueue.js
 *
 * The battleground list (UIEntryQueueWnd, WID_JOINTO_BATTLEFIELDWND): the
 * battlegrounds of EntryQueueList.lub, the selected one's minimap and
 * details, and the buttons that apply alone, with the party or with the
 * guild, and open the help.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';
import Client from 'Core/Client.js';
import Session from 'Engine/SessionStorage.js';
import StatusConst from 'DB/Status/StatusConst.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import { escapeHtml } from 'Utils/HtmlHelper.js';
import StatusIcons from 'UI/Components/StatusIcons/StatusIcons.js';
import PartyFriends from 'UI/Components/PartyFriends/PartyFriends.js';
import EntryQueueHelp from './EntryQueueHelp.js';
import EntryQueueStandby from './EntryQueueStandby.js';
import { MSI, APPLY_TYPE, queueState, loadQueues, detailRows, applyError } from './EntryQueueData.js';
import { commonCss, frameHtml, bindFrame } from './EntryQueueFrame.js';
import 'UI/Elements/Elements.js';
import cssText from './EntryQueue.css?raw';

const SIZE = { width: 350, height: 350, closeButton: true };

const EntryQueue = new GUIComponent('EntryQueue', commonCss + cssText);

// Escape closes the window before the game's Escape menu sees it
EntryQueue.captureKeyEvents = true;

EntryQueue.render = () =>
	frameHtml(
		'EntryQueue',
		SIZE,
		`<div class="caption"></div>
	<div class="list"></div>
	<div class="map"><img alt=""></div>
	<div class="details"></div>
	<div class="btnbar">
		<div class="piece left"><ui-image src="basic_interface/btnbar_left2.bmp"></ui-image></div>
		<div class="piece mid"><ui-image src="basic_interface/btnbar_mid2.bmp"></ui-image></div>
		<div class="piece right"><ui-image src="basic_interface/btnbar_right2.bmp"></ui-image></div>
	</div>
	<ui-button class="apply" data-type="1" bg="battle_field/apply_individual.bmp" hover="battle_field/apply_individual_a.bmp" down="battle_field/apply_individual_b.bmp"></ui-button>
	<ui-button class="apply" data-type="2" bg="battle_field/apply_party.bmp" hover="battle_field/apply_party_a.bmp" down="battle_field/apply_party_b.bmp"></ui-button>
	<ui-button class="apply" data-type="4" bg="battle_field/apply_guild.bmp" hover="battle_field/apply_guild_a.bmp" down="battle_field/apply_guild_b.bmp"></ui-button>
	<ui-button class="help" bg="battle_field/btn_help.bmp" hover="battle_field/btn_help_a.bmp" down="battle_field/btn_help_b.bmp"></ui-button>`
	);

/**
 * The window's state
 */
let _queues = [];
let _selected = 0;

/**
 * EntryQueueWndInfo: where it was left, (350, 150) when that is off screen
 */
let _position = null;

EntryQueue.init = function init() {
	const root = this.getRoot();
	bindFrame(this, () => this.remove());

	root.querySelector('.title').textContent = DB.getMessage(MSI.LIST);
	root.querySelector('.caption').textContent = DB.getMessage(MSI.LIST2);

	// UIListBox::OnLBtnDown selects, UIEntryQueueListBox::OnLBtnUp shows it
	root.querySelector('.list').addEventListener('mousedown', event => {
		const row = event.target.closest('.row');
		if (row && event.button === 0) {
			this.select(Number(row.dataset.index));
		}
	});

	root.querySelectorAll('.apply').forEach(button =>
		button.addEventListener('click', () => this.apply(Number(button.dataset.type)))
	);
	root.querySelector('.help').addEventListener('click', () => EntryQueueHelp.toggle());
};

/**
 * Open the list, or bring it back (the menu's battle button). While an
 * application stands and its waiting window was closed, the button brings
 * that back instead: the client has no other way to it, and it holds the
 * only Cancel.
 */
EntryQueue.toggle = function toggle() {
	if (this.__active) {
		this.remove();
		return;
	}
	if (queueState.ready && queueState.queueName && !EntryQueueStandby.__active) {
		this.onShowStandby();
		return;
	}
	this.append();
};

EntryQueue.onAppend = function onAppend() {
	const width = SIZE.width;
	const height = SIZE.height;
	const valid =
		_position &&
		_position.left >= 0 &&
		_position.top >= 0 &&
		_position.left <= window.innerWidth - width &&
		_position.top <= window.innerHeight - height;
	const position = valid ? _position : { left: 350, top: 150 };
	this._host.style.left = position.left + 'px';
	this._host.style.top = position.top + 'px';

	loadQueues().then(queues => {
		if (!this.__active) {
			return;
		}
		_queues = queues;
		this.fillList();
		// OnCreate makes the first one current; the list box starts on row 0
		this.select(0);
	});
};

/**
 * The battlegrounds, by id
 */
EntryQueue.fillList = function fillList() {
	const list = this.getRoot().querySelector('.list');
	// The list is as narrow as the client's, which cuts the longest name; the tooltip gives it whole
	list.innerHTML = _queues
		.map(
			(queue, index) =>
				`<div class="row" data-index="${index}" title="${escapeHtml(queue.displayName)}">${escapeHtml(queue.displayName)}</div>`
		)
		.join('');
};

/**
 * SelectQueue: make it current and show its minimap and details
 *
 * @param {number} index - in the list
 */
EntryQueue.select = function select(index) {
	const queue = _queues[index];
	if (!queue) {
		return;
	}
	const root = this.getRoot();
	_selected = index;
	queueState.current = queue;

	root.querySelectorAll('.list .row').forEach(row =>
		row.classList.toggle('selected', Number(row.dataset.index) === index)
	);

	const image = root.querySelector('.map img');
	image.style.visibility = 'hidden';
	Client.loadFile(
		DB.INTERFACE_PATH + 'battle_field/' + queue.miniMap,
		url => {
			if (queueState.current === queue) {
				image.src = url;
				image.style.visibility = '';
			}
		},
		() => {}
	);

	const details = root.querySelector('.details');
	details.innerHTML = detailRows(queue)
		.map(
			(row, i) =>
				`<div class="detail label" style="left:157px;top:${165 + 20 * i}px">${escapeHtml(row.label)}</div>` +
				`<div class="detail value" style="top:${165 + 20 * i}px" title="${escapeHtml(row.value)}">${escapeHtml(row.value)}</div>`
		)
		.join('');
	// Each value starts 5px after its label
	details.querySelectorAll('.label').forEach((label, i) => {
		details.querySelectorAll('.value')[i].style.left = 157 + label.offsetWidth + 5 + 'px';
	});
};

/**
 * What the apply buttons check, gathered from the session
 *
 * @return {object}
 */
function sessionState() {
	const accounts = PartyFriends.getPartyAccounts ? PartyFriends.getPartyAccounts() : [];
	const online = accounts.filter(aid => PartyFriends.isPartyAccount(aid, true)).length;
	const delay = StatusIcons.getActive().some(status => status.id === StatusConst.ENTRY_QUEUE_APPLY_DELAY);
	return {
		battlefieldMap: !!(Session.mapState && Session.mapState.showBFCounter),
		applyDelay: delay,
		party: { count: Session.hasParty ? accounts.length : 0, leader: !!Session.isPartyLeader, online },
		guild: {
			id: Session.hasGuild ? 1 : 0,
			master: !!Session.isGuildMaster,
			online: Session.guildOnlineCount || 0
		}
	};
}

/**
 * The apply buttons: say why not, or ask, then apply (CEntryQueueMgr::SendApply)
 *
 * @param {number} type - APPLY_TYPE
 */
EntryQueue.apply = function apply(type) {
	const queue = queueState.current;
	if (!queue) {
		return;
	}
	const error = applyError(type, queue, sessionState());
	if (error) {
		UIManager.showMessageBox(DB.getMessage(error), 'ok');
		return;
	}
	const question = {
		[APPLY_TYPE.INDIVIDUAL]: MSI.DOYOU_SINGLE,
		[APPLY_TYPE.PARTY]: MSI.DOYOU_PALTY,
		[APPLY_TYPE.GUILD]: MSI.DOYOU_GUILD
	}[type];
	// ConfirmApply: "%s %s", the battleground and the question
	UIManager.showPromptBox(
		`${queue.displayName} ${DB.getMessage(question)}`,
		'ok',
		'cancel',
		() => this.onApply(type, queue.name),
		() => {}
	);
};

/**
 * Escape closes the window
 *
 * @param {object} event
 * @return {boolean}
 */
EntryQueue.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

EntryQueue.onRemove = function onRemove() {
	if (this._host) {
		_position = { left: parseInt(this._host.style.left, 10), top: parseInt(this._host.style.top, 10) };
	}
};

/**
 * Callbacks, set by the engine
 *
 * @param {number} type
 * @param {string} name - the queue's BattleFieldName
 */
EntryQueue.onApply = function onApply(type, name) {};

/**
 * Callback, set by the engine: show the waiting window again
 */
EntryQueue.onShowStandby = function onShowStandby() {};

export default UIManager.addComponent(EntryQueue);
