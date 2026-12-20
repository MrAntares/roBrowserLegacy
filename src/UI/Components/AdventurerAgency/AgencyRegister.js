/**
 * UI/Components/AdventurerAgency/AgencyRegister.js
 *
 * The form a party leader lists the party with, or changes its listing
 * (WID_REGISTERPARTYWND).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import AgencyService from './AgencyService.js';
import {
	AGENCY_PATH,
	ROLES,
	basicButton,
	bitmapButton,
	comboBox,
	defaultLevels,
	fillWarning,
	isDigits,
	jobSlot,
	message,
	paintImage,
	tooltips
} from './AgencyWidgets.js';
import 'UI/Elements/Elements.js';
import htmlText from './AgencyRegister.html?raw';
import commonCss from './AgencyCommon.css?raw';
import cssText from './AgencyRegister.css?raw';

/**
 * Client message ids
 */
const MSI = {
	LEVEL: 408,
	JOB: 504,
	REGISTER_ADVENTURER_AGENCY: 3356,
	ADVEN_MEMO: 3359,
	ADVEN_PURPOSE: 3369,
	ADVEN_REGISTER: 3371,
	ADVEN_REWRITE: 3376,
	PARTY_MASTER: 3415,
	ADVENTURER_AGENCY_REGIST_FAILED: 3417,
	ADVENTURER_AGENCY_REGIST_SUCCESSED: 3418,
	NOT_PARTYMASTER_CANNOT_REGISTER_ADVENTURER_AGENCY: 3506,
	CHECK_LEVEL_BEFORE_REGISTER_AGENCY: 3516
};

const AgencyRegister = new GUIComponent('AgencyRegister', commonCss + cssText);

AgencyRegister.render = () => htmlText;

/**
 * Controls built by init
 */
let _controls = null;

/**
 * Where the window was last left
 */
let _position = null;

AgencyRegister.init = function init() {
	const root = this.getRoot();
	const frame = root.querySelector('#AgencyRegister');
	paintImage(frame, `${AGENCY_PATH}bg_agency_register.bmp`);

	root.querySelector('.title').textContent = message(MSI.REGISTER_ADVENTURER_AGENCY);
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());

	root.querySelector('.leaderLabel').textContent = message(MSI.PARTY_MASTER);
	root.querySelector('.levelLabel').textContent = message(MSI.LEVEL);
	root.querySelector('.purposeLabel').textContent = message(MSI.ADVEN_PURPOSE);
	root.querySelector('.jobLabel').textContent = message(MSI.JOB);
	root.querySelector('.memoLabel').textContent = message(MSI.ADVEN_MEMO);
	fillWarning(root.querySelector('.warning'));

	root.querySelectorAll('input').forEach(input => {
		input.addEventListener('mousedown', event => event.stopPropagation());
		input.addEventListener('keydown', event => {
			event.stopPropagation();
			if (event.isComposing || event.keyCode === 229) {
				return;
			}
			if (event.key === 'Enter') {
				this.submit();
			} else if (event.key === 'Escape') {
				this.remove();
			}
		});
	});

	const roles = ROLES.map((role, index) => jobSlot(root.querySelector(`.role[data-role="${index}"]`), role, true));
	const types = comboBox(root.querySelector('.types'), () => {});

	bitmapButton(
		root.querySelector('.closebutton'),
		{
			normal: 'basic_interface/btn_close.bmp',
			hover: 'basic_interface/btn_close_a.bmp',
			down: 'basic_interface/btn_close_b.bmp'
		},
		() => this.remove()
	);

	tooltips(frame, root.querySelector('.overlay'));
	_controls = { roles, types };
};

/**
 * EnsureWindow(WID_REGISTERPARTYWND), then SetInfo with a listing to change
 *
 * @param {object|null} info - the party's listing, or null to list it
 */
AgencyRegister.open = function open(info) {
	if (this.__active) {
		this.remove();
	}
	this.append();
	// reset the form
	this.ui.css(_position || { left: 200, top: 200 });
	this._fixPositionOverflow();

	const root = this.getRoot();
	const [low, high] = defaultLevels((Session.Entity && Session.Entity.clevel) || 1);
	root.querySelector('.leader').textContent = Session.Entity ? Session.Entity.display.name : '';
	root.querySelector('.minimum').value = low;
	root.querySelector('.maximum').value = high;
	root.querySelector('.memo').value = '';
	_controls.types.select(0);
	_controls.roles.forEach(role => role.setSelected(true));

	// Edit once listed, Register before (as the client reads it when the window opens)
	const registered = AgencyService.registered;
	this.button = basicButton(
		resetButton(root.querySelector('.register')),
		message(registered ? MSI.ADVEN_REWRITE : MSI.ADVEN_REGISTER),
		null,
		() => this.submit()
	);

	if (info) {
		_controls.roles.forEach((role, index) => role.setSelected(info[ROLES[index].key]));
		root.querySelector('.minimum').value = String(info.minimumLevel);
		root.querySelector('.maximum').value = String(info.maximumLevel);
		_controls.types.select(info.type);
		root.querySelector('.memo').value = info.memo;
		root.querySelector('.leader').textContent = info.characterName;
	}
};

/**
 * A fresh copy of a button, without the listeners of the last opening
 *
 * @param {HTMLElement} element
 * @return {HTMLElement}
 */
function resetButton(element) {
	const copy = element.cloneNode(true);
	element.replaceWith(copy);
	return copy;
}

/**
 * Register / Edit: refused to anyone but the leader, and for levels the
 * wrong way round; otherwise sent, and the window closed
 */
AgencyRegister.submit = function submit() {
	const root = this.getRoot();

	if (!(Session.hasParty && Session.isPartyLeader)) {
		ChatBox.addText(
			message(MSI.NOT_PARTYMASTER_CANNOT_REGISTER_ADVENTURER_AGENCY),
			ChatBox.TYPE.ERROR,
			ChatBox.FILTER.PUBLIC_LOG
		);
		this.remove();
		return;
	}

	// Levels that are not digits fall back to the defaults
	const minimum = root.querySelector('.minimum');
	const maximum = root.querySelector('.maximum');
	const [low, high] = defaultLevels((Session.Entity && Session.Entity.clevel) || 1);
	if (!isDigits(minimum.value)) minimum.value = low;
	if (!isDigits(maximum.value)) maximum.value = high;

	if (Number(minimum.value) > Number(maximum.value)) {
		ChatBox.addText(message(MSI.CHECK_LEVEL_BEFORE_REGISTER_AGENCY), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);
		return;
	}

	const info = {
		tanker: _controls.roles[0].selected(),
		healer: _controls.roles[1].selected(),
		dealer: _controls.roles[2].selected(),
		assist: _controls.roles[3].selected(),
		minimumLevel: Number(minimum.value),
		maximumLevel: Number(maximum.value),
		type: _controls.types.selected(),
		memo: root.querySelector('.memo').value,
		characterName: Session.Entity ? Session.Entity.display.name : ''
	};

	// The registration sent; a failure is told in the chat
	AgencyService.requestRegistration(info).then(done => {
		if (!done) {
			ChatBox.addText(
				message(MSI.ADVENTURER_AGENCY_REGIST_FAILED),
				ChatBox.TYPE.ERROR,
				ChatBox.FILTER.PUBLIC_LOG
			);
			return;
		}
		ChatBox.addText(
			message(MSI.ADVENTURER_AGENCY_REGIST_SUCCESSED),
			ChatBox.TYPE.INFO,
			ChatBox.FILTER.PUBLIC_LOG,
			'#64FFFF'
		);
		const board = UIManager.getComponent('AdventurerAgency');
		if (board.__active) {
			board.refresh();
		} else {
			board.open();
		}
	});

	this.remove();
};

/**
 * Escape closes the window
 *
 * @param {object} event
 * @return {boolean}
 */
AgencyRegister.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

AgencyRegister.onRemove = function onRemove() {
	if (this.ui) {
		_position = { left: parseInt(this.ui.css('left'), 10), top: parseInt(this.ui.css('top'), 10) };
	}
	if (_controls) {
		_controls.types.close();
	}
};

export default UIManager.addComponent(AgencyRegister);
