/**
 * UI/Components/AdventurerAgency/AgencyJoinRequest.js
 *
 * A player found the party in the Adventurer's Agency and asks its leader
 * to join (UIRequestJoinPartyWnd, WID_REQUESTJOINPARTYWND). Requests wait
 * their turn (UIRequestJoinPartyMgr); a refused player can be blocked for
 * the rest of the session.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import MonsterTable from 'DB/Monsters/MonsterTable.js';
import { AGENCY_PATH, basicButton, message, paintImage, textWidth, tooltips, wrapText } from './AgencyWidgets.js';
import 'UI/Elements/Elements.js';
import htmlText from './AgencyJoinRequest.html?raw';
import commonCss from './AgencyCommon.css?raw';
import cssText from './AgencyJoinRequest.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	REQUEST_PARTY: 3378,
	ACCEPT: 3489,
	REFUSE: 3490,
	REQUEST_JOIN_PARTY: 3505,
	D0_NOT_RECEIVE_THE_USER_REQUEST_TODAY: 3518
};

const WIDTH = 220;
const HEIGHT = 160;

const AgencyJoinRequest = new GUIComponent('AgencyJoinRequest', commonCss + cssText);

AgencyJoinRequest.render = () => htmlText;

/**
 * The request shown, those waiting, and the accounts refused for good
 */
let _request = null;
const _pending = [];
const _blocked = new Set();

/**
 * The block box is ticked
 */
let _block = false;

AgencyJoinRequest.init = function init() {
	const root = this.getRoot();
	const frame = root.querySelector('#AgencyJoinRequest');
	paintImage(frame, `${AGENCY_PATH}bg_agency_admit.bmp`);

	root.querySelector('.title').textContent = message(MSI.REQUEST_JOIN_PARTY);
	this.draggable(root.querySelector('.titlebar'));
	// ID_CLOSE refuses
	root.querySelector('.titlebar .close').addEventListener('click', () => this.answer(false));

	const blockText = root.querySelector('.blockText');
	blockText.textContent = '';
	wrapText(message(MSI.D0_NOT_RECEIVE_THE_USER_REQUEST_TODAY), 30).forEach(line => {
		const div = document.createElement('div');
		div.textContent = line;
		blockText.appendChild(div);
	});

	const block = root.querySelector('.block');
	block.addEventListener('mousedown', event => event.stopPropagation());
	block.addEventListener('click', () => this.setBlock(!_block));

	basicButton(root.querySelector('.accept'), message(MSI.ACCEPT), null, () => this.answer(true));
	basicButton(root.querySelector('.refuse'), message(MSI.REFUSE), null, () => this.answer(false));

	tooltips(frame, root.querySelector('.overlay'));
};

/**
 * UICheckBox::SetChecked
 *
 * @param {boolean} value
 */
AgencyJoinRequest.setBlock = function setBlock(value) {
	_block = !!value;
	paintImage(this.getRoot().querySelector('.block'), `${AGENCY_PATH}btn_block_${_block ? 'on' : 'off'}.bmp`);
};

/**
 * UIRequestJoinPartyMgr::Add: shown at once if nothing else is, else queued;
 * a blocked account is ignored
 *
 * @param {object} request - { CID, AID, name, level, job }
 */
AgencyJoinRequest.add = function add(request) {
	if (_blocked.has(request.AID)) {
		return;
	}
	if (this.__active) {
		_pending.push(request);
		return;
	}
	this.append();
	this.ui.css({
		left: Math.floor((Renderer.width - WIDTH) / 2),
		top: Math.floor((Renderer.height - HEIGHT) / 2)
	});
	this.setBlock(false);
	this.show(request);
};

/**
 * UM_SET_JOIN_PARTY_MSG: who asks, their job and level
 *
 * @param {object} request
 */
AgencyJoinRequest.show = function show(request) {
	_request = request;
	const root = this.getRoot();

	const job = root.querySelector('.job');
	paintImage(job, `renewalparty/icon_jobs_${request.job}.bmp`);
	job.dataset.tooltip = MonsterTable[request.job] || '';

	const level = root.querySelector('.level');
	level.textContent = String(request.level);
	level.style.left = `${25 - Math.floor(textWidth(level.textContent) / 2)}px`;

	const details = root.querySelector('.details');
	const text = document.createElement('span');
	text.textContent = message(MSI.REQUEST_PARTY).replace('%s', request.name);
	details.textContent = '';
	details.appendChild(text);
	// Three lines start higher up
	details.classList.toggle('wrapped', text.getClientRects().length === 3);
};

/**
 * Accept or refuse (ID_CLOSE and Escape refuse), then the next request
 *
 * @param {boolean} accept
 */
AgencyJoinRequest.answer = function answer(accept) {
	if (!_request) {
		this.remove();
		return;
	}
	if (!accept && _block) {
		_blocked.add(_request.AID);
	}

	const pkt = new PACKET.CZ.PARTY_REQ_ACK_MASTER_TO_JOIN();
	pkt.CID = _request.CID;
	pkt.AID = _request.AID;
	pkt.accept = accept ? 1 : 0;
	Network.sendPacket(pkt);

	this.setBlock(false);
	this.advance();
};

/**
 * UIRequestJoinPartyMgr::Advance: the next request not blocked, or close
 */
AgencyJoinRequest.advance = function advance() {
	while (_pending.length) {
		const next = _pending.shift();
		if (!_blocked.has(next.AID)) {
			this.show(next);
			return;
		}
	}
	_request = null;
	this.remove();
};

/**
 * Escape refuses
 *
 * @param {object} event
 * @return {boolean}
 */
AgencyJoinRequest.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.answer(false);
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

/**
 * Leaving the game (character select or login) drops what is waiting and
 * the accounts blocked this session
 */
AgencyJoinRequest.clean = function clean() {
	_pending.length = 0;
	_blocked.clear();
	_request = null;
	if (this.__active) {
		this.remove();
	}
};

export default UIManager.addComponent(AgencyJoinRequest);
