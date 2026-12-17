/**
 * UI/Components/AdventurerAgency/AgencyApply.js
 *
 * Another party's listing, to whisper its leader or ask to join
 * (UIApplyForPartyWnd, WID_APPLYFORPARTYWND).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import Network from 'Network/NetworkManager.js';
import PACKET from 'Network/PacketStructure.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';
import AgencyService from './AgencyService.js';
import {
	AGENCY_PATH,
	ROLES,
	basicButton,
	fillWarning,
	message,
	paintImage,
	purposeName,
	roleImage,
	tooltips
} from './AgencyWidgets.js';
import 'UI/Elements/Elements.js';
import htmlText from './AgencyApply.html?raw';
import commonCss from './AgencyCommon.css?raw';
import cssText from './AgencyApply.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	YOU_ARE_ALREADY_IN_PARTY: 79,
	LEVEL: 408,
	JOB: 504,
	CLOSE: 3045,
	ADVEN_MEMO: 3359,
	ADVEN_JOIN_PARTY: 3368,
	ADVEN_PURPOSE: 3369,
	ASK_JOIN: 3373,
	CHAT_WITH_PARTYMASTER: 3374,
	PARTY_MASTER: 3415,
	CANNOT_APPLY_LEVEL: 3416,
	NO_PARTY_FOUND: 3443
};

const AgencyApply = new GUIComponent('AgencyApply', commonCss + cssText);

AgencyApply.render = () => htmlText;

/**
 * The listing shown
 */
let _info = null;

/**
 * Where the window was last left (StoreInfo)
 */
let _position = null;

AgencyApply.init = function init() {
	const root = this.getRoot();
	const frame = root.querySelector('#AgencyApply');
	paintImage(frame, `${AGENCY_PATH}bg_agency_register.bmp`);

	root.querySelector('.title').textContent = message(MSI.ADVEN_JOIN_PARTY);
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());

	root.querySelector('.leaderLabel').textContent = message(MSI.PARTY_MASTER);
	root.querySelector('.levelLabel').textContent = message(MSI.LEVEL);
	root.querySelector('.purposeLabel').textContent = message(MSI.ADVEN_PURPOSE);
	root.querySelector('.jobLabel').textContent = message(MSI.JOB);
	root.querySelector('.memoLabel').textContent = message(MSI.ADVEN_MEMO);
	fillWarning(root.querySelector('.warning'));

	root.querySelectorAll('.role').forEach((element, index) => {
		element.dataset.tooltip = message(ROLES[index].msg);
	});

	basicButton(root.querySelector('.whisper'), message(MSI.CHAT_WITH_PARTYMASTER), null, () => {
		if (_info) {
			WhisperBox.show(_info.characterName);
		}
	});
	basicButton(root.querySelector('.join'), message(MSI.ASK_JOIN), null, () => this.join());
	basicButton(root.querySelector('.closebutton'), message(MSI.CLOSE), null, () => this.remove());

	tooltips(frame, root.querySelector('.overlay'));
};

/**
 * EnsureWindow(WID_APPLYFORPARTYWND), then SetInfo
 *
 * @param {object} info - the listing
 */
AgencyApply.open = function open(info) {
	if (!this.__active) {
		this.append();
		// ApplyForPartyWndInfo::Reset
		this.ui.css(_position || { left: 200, top: 200 });
		this._fixPositionOverflow();
	}
	this.setInfo(info);
	this.focus();
};

/**
 * SetInfo, and what Paint draws from it
 *
 * @param {object} info
 */
AgencyApply.setInfo = function setInfo(info) {
	_info = info;
	const root = this.getRoot();
	root.querySelector('.leader').textContent = info.characterName;
	root.querySelector('.levels').textContent = `${info.minimumLevel}~${info.maximumLevel}`;
	root.querySelector('.purpose').textContent = purposeName(info.type);
	root.querySelector('.memo').textContent = info.memo;
	root.querySelectorAll('.role').forEach((element, index) => {
		paintImage(element, roleImage(ROLES[index], info[ROLES[index].key]));
	});
};

/**
 * Ask to join (ID_APPLY): the listing is read again first, and the request
 * goes to the leader only if it still stands and the player fits it
 * (CompletePartyInfo)
 */
AgencyApply.join = function join() {
	if (!_info) {
		return;
	}
	const error = id => ChatBox.addText(message(id), ChatBox.TYPE.ERROR, ChatBox.FILTER.PUBLIC_LOG);

	AgencyService.requestInfo(_info.accountId).then(info => {
		if (info === undefined) {
			return;
		}
		if (info === null) {
			error(MSI.NO_PARTY_FOUND);
			this.remove();
			return;
		}

		UIManager.getComponent('AdventurerAgency').updateListing(info);
		if (this.__active) {
			this.setInfo(info);
		}

		const level = (Session.Entity && Session.Entity.clevel) || 1;
		if (info.minimumLevel > level || info.maximumLevel < level) {
			error(MSI.CANNOT_APPLY_LEVEL);
		} else if (Session.hasParty) {
			error(MSI.YOU_ARE_ALREADY_IN_PARTY);
		} else {
			const pkt = new PACKET.CZ.PARTY_REQ_MASTER_TO_JOIN();
			pkt.CID = info.characterId;
			pkt.AID = info.accountId;
			Network.sendPacket(pkt);
			this.remove();
		}
	});
};

/**
 * Escape closes the window
 *
 * @param {object} event
 * @return {boolean}
 */
AgencyApply.onKeyDown = function onKeyDown(event) {
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

AgencyApply.onRemove = function onRemove() {
	if (this.ui) {
		_position = { left: parseInt(this.ui.css('left'), 10), top: parseInt(this.ui.css('top'), 10) };
	}
};

export default UIManager.addComponent(AgencyApply);
