/**
 * UI/Components/AdventurerAgency/AdventurerAgency.js
 *
 * The Adventurer's Agency (CUIAdvenPartyBoardWnd, WID_ADVENPARTYBOARDWND):
 * parties looking for members, listed on the web server. A leader lists
 * the party (AgencyRegister); anyone else opens a listing to ask to join
 * (AgencyApply).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Session from 'Engine/SessionStorage.js';
import Renderer from 'Renderer/Renderer.js';
import UIManager from 'UI/UIManager.js';
import GUIComponent from 'UI/GUIComponent.js';
import KEYS from 'Controls/KeyEventHandler.js';
import WhisperBox from 'UI/Components/WhisperBox/WhisperBox.js';
import ChatBox from 'UI/Components/ChatBox/ChatBox.js';
import AgencyService from './AgencyService.js';
import AgencyRegister from './AgencyRegister.js';
import AgencyApply from './AgencyApply.js';
import {
	AGENCY_PATH,
	ROLES,
	agencyImages,
	basicButton,
	bitmapButton,
	comboBox,
	defaultLevels,
	isDigits,
	jobSlot,
	message,
	paintImage,
	purposeName,
	roleImage,
	textWidth,
	tooltips
} from './AgencyWidgets.js';
import 'UI/Elements/Elements.js';
import htmlText from './AdventurerAgency.html?raw';
import commonCss from './AgencyCommon.css?raw';
import cssText from './AdventurerAgency.css?raw';

/**
 * Client message ids (MSGSTRINGID.h)
 */
const MSI = {
	PARTY_RECRUIT_ERROR: 2047,
	CLOSE: 3045,
	ADVEN_SEARCH: 3366,
	ADVEN_RESET: 3367,
	STOP_RECRUITING_PARTY: 3375,
	INPUT_SEARCH_TEXT: 3419,
	ADVENTURER_AGENCY_RECRUIT_STOP: 3459,
	ADVENTURER_AGENCY_LIST: 3504,
	ADVENTURER_AGENCY_RECRUIT_STOP_FAILED: 3507
};

const WIDTH = 480;
const HEIGHT = 340;
const ROWS = 10;

const AdventurerAgency = new GUIComponent('AdventurerAgency', commonCss + cssText);

AdventurerAgency.render = () => htmlText;

/**
 * Page shown, of how many, and whether it is a search's
 */
let _page = 1;
let _totalPages = 1;
let _searching = false;

/**
 * @var {object|null} the filter of the search on show, for the arrows
 */
let _filter = null;

/**
 * The listing in each row, and the player's own
 */
const _rows = [];
let _own = null;

/**
 * Controls built by init
 */
let _controls = null;

/**
 * Where the window was last left (StoreInfo)
 */
let _position = null;

/**
 * The player leads a party
 *
 * @return {boolean}
 */
function isLeader() {
	return !!(Session.hasParty && Session.isPartyLeader);
}

/**
 * The player's base level
 *
 * @return {number}
 */
function playerLevel() {
	return (Session.Entity && Session.Entity.clevel) || 1;
}

AdventurerAgency.init = function init() {
	const root = this.getRoot();
	const frame = root.querySelector('#AdventurerAgency');
	paintImage(frame, `${AGENCY_PATH}bg_agencylist.bmp`);

	root.querySelector('.title').textContent = message(MSI.ADVENTURER_AGENCY_LIST);
	this.draggable(root.querySelector('.titlebar'));
	root.querySelector('.titlebar .close').addEventListener('click', () => this.remove());

	// Typing stays in the window; Enter searches (m_message0 = ID_FIND)
	root.querySelectorAll('input').forEach(input => {
		input.addEventListener('mousedown', event => event.stopPropagation());
		input.addEventListener('keydown', event => {
			// Escape goes on to the windows, which close the one on top
			if (event.key === 'Escape') {
				return;
			}
			event.stopPropagation();
			if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
				this.search(false);
			}
		});
	});
	root.querySelector('.memo').placeholder = message(MSI.INPUT_SEARCH_TEXT);

	const roles = ROLES.map((role, index) => jobSlot(root.querySelector(`.role[data-role="${index}"]`), role, false));
	const types = comboBox(root.querySelector('.types'), () => {});

	const search = root.querySelector('.search');
	search.querySelector('.label').textContent = message(MSI.ADVEN_SEARCH);
	bitmapButton(search, agencyImages('btn_search'), () => this.search(false));

	const reset = root.querySelector('.reset');
	reset.querySelector('.label').textContent = message(MSI.ADVEN_RESET);
	bitmapButton(reset, agencyImages('btn_initialize', 'btn_initialize'), () => this.resetSearch());

	const refresh = bitmapButton(root.querySelector('.refresh'), agencyImages('btn_refresh'), () => {
		_page = 1;
		_searching = false;
		_filter = null;
		this.loadPage(1);
	});

	const arrow = name => ({
		normal: `${AGENCY_PATH}btn_list_${name}.bmp`,
		disabled: `${AGENCY_PATH}btn_list_${name}_disable.bmp`
	});
	const previous = bitmapButton(root.querySelector('.previous'), arrow('left'), () => {
		_page -= 1;
		if (_searching) {
			this.search(true);
		} else {
			this.loadPage(_page);
		}
	});
	const next = bitmapButton(root.querySelector('.next'), arrow('right'), () => {
		_page += 1;
		previous.setDisabled(true);
		next.setDisabled(true);
		if (_searching) {
			this.search(true);
		} else {
			this.loadPage(_page);
		}
	});

	const recruitElement = root.querySelector('.recruit');
	const recruit = bitmapButton(recruitElement, agencyImages('btn_recruit', 'btn_recruit_normal'), () =>
		this.openRegister(null)
	);

	// The rows: btn_list by state, nothing at all while empty
	const rowsElement = root.querySelector('.rows');
	rowsElement.textContent = '';
	for (let i = 0; i < ROWS; i++) {
		const row = document.createElement('div');
		row.className = 'row empty';
		rowsElement.appendChild(row);
		setupRow(
			row,
			agencyImages('btn_list'),
			() => _rows[i],
			info => this.openListing(info)
		);
	}
	const ownElement = root.querySelector('.row.own');
	setupRow(
		ownElement,
		{
			normal: `${AGENCY_PATH}btn_recruit_on.bmp`,
			hover: `${AGENCY_PATH}btn_recruit_on.bmp`,
			down: `${AGENCY_PATH}btn_recruiting_press.bmp`,
			disabled: `${AGENCY_PATH}btn_recruiting_disable.bmp`
		},
		() => _own,
		info => this.openRegister(info)
	);

	const close = root.querySelector('.closebutton');
	basicButton(close, message(MSI.CLOSE), 42, () => this.remove());
	const stopElement = root.querySelector('.stop');
	const stop = basicButton(stopElement, message(MSI.STOP_RECRUITING_PARTY), null, () => this.stopRecruiting());
	stopElement.style.right = `${10 + 42 + 5}px`;

	tooltips(frame, root.querySelector('.overlay'));

	_controls = { roles, types, refresh, previous, next, recruit, recruitElement, ownElement, stop, stopElement };
};

/**
 * A listing row (UIPartyInfoWnd): its bitmap by state; a click opens the
 * listing, a right click whispers its leader
 *
 * @param {HTMLElement} row
 * @param {object} images
 * @param {function} info - the listing it shows now
 * @param {function} onOpen
 */
function setupRow(row, images, info, onOpen) {
	let state = 'normal';
	const paint = () => {
		if (!row.classList.contains('empty')) {
			paintImage(row, images[row.classList.contains('disabled') ? 'disabled' : state]);
		}
	};
	row.repaint = paint;
	row.addEventListener('mouseenter', () => {
		state = 'hover';
		paint();
	});
	row.addEventListener('mouseleave', () => {
		state = 'normal';
		paint();
	});
	row.addEventListener('mousedown', event => {
		event.stopPropagation();
		if (event.button === 0) {
			state = 'down';
			paint();
		}
	});
	row.addEventListener('mouseup', event => {
		const was = state;
		state = 'hover';
		paint();
		const value = info();
		if (event.button === 0 && was === 'down' && value && !row.classList.contains('disabled')) {
			onOpen(value);
		}
	});
	row.addEventListener('contextmenu', event => {
		event.preventDefault();
		event.stopPropagation();
		const value = info();
		// OnRBtnUp: not to oneself
		if (value && value.accountId !== Session.AID && value.characterId !== Session.GID) {
			WhisperBox.show(value.characterName);
		}
	});
}

/**
 * UIPartyInfoWnd::SetInfo / Reset
 *
 * @param {HTMLElement} row
 * @param {object|null} info
 */
function fillRow(row, info) {
	row.textContent = '';
	row.classList.toggle('empty', !info);
	if (!info) {
		row.style.backgroundImage = '';
		row.dataset.image = '';
		return;
	}

	const text = (className, value) => {
		const element = document.createElement('div');
		element.className = `text ${className}`;
		element.textContent = value;
		row.appendChild(element);
	};
	text('levels', `${info.minimumLevel}~${info.maximumLevel}`);
	text('purpose', purposeName(info.type));
	ROLES.forEach((role, index) => {
		const element = document.createElement('div');
		element.className = 'role';
		element.style.left = `${109 + index * 18}px`;
		paintImage(element, roleImage(role, info[role.key]));
		row.appendChild(element);
	});
	text('name', info.characterName);
	text('note', info.memo);
	row.repaint();
}

/**
 * Toggle the window (/agency, the menu and the party window's button)
 */
AdventurerAgency.toggle = function toggle() {
	if (this.__active) {
		this.remove();
	} else {
		this.open();
	}
};

/**
 * EnsureWindow(WID_ADVENPARTYBOARDWND): centred the first time, the first
 * page asked for
 */
AdventurerAgency.open = function open() {
	if (this.__active) {
		return;
	}
	this.append();
	const position = _position || {
		left: Math.floor((Renderer.width - WIDTH) / 2),
		top: Math.floor((Renderer.height - HEIGHT) / 2)
	};
	this.ui.css(position);
	this._fixPositionOverflow();

	_page = 1;
	_totalPages = 1;
	_searching = false;
	_filter = null;
	this.resetSearch();
	this.setOwn(null);
	this.registration(false, true);
	_rows.length = 0;
	this.getRoot()
		.querySelectorAll('.rows .row')
		.forEach(row => fillRow(row, null));
	this.updatePageText();
	this.loadPage(1);
};

/**
 * LoadPage: a page of all listings, and the player's own when leading
 *
 * @param {number} page
 */
AdventurerAgency.loadPage = function loadPage(page) {
	_controls.previous.setDisabled(true);
	_controls.next.setDisabled(true);
	_controls.refresh.setDisabled(true);
	AgencyService.requestList(page, null).then(pages => this.onList(pages));
	if (isLeader()) {
		this.requestOwn();
	}
};

/**
 * RequestMyParty, and CompleteMyParty
 */
AdventurerAgency.requestOwn = function requestOwn() {
	AgencyService.requestMyParty().then(info => {
		if (!this.__active || info === undefined) {
			return;
		}
		if (info) {
			this.setOwn(info);
			this.registration(true);
		} else {
			this.registration(false);
		}
	});
};

/**
 * Search (ID_FIND): the bar's filter, from the first page unless paging
 *
 * @param {boolean} paging - asked by the arrows
 */
AdventurerAgency.search = function search(paging) {
	// The arrows page through what was searched, not what the bar holds now
	if (paging && _filter) {
		this.requestFiltered(_filter);
		return;
	}
	const root = this.getRoot();
	const minimum = root.querySelector('.minimum');
	const maximum = root.querySelector('.maximum');
	const [low, high] = defaultLevels(playerLevel());
	if (!isDigits(minimum.value)) minimum.value = low;
	if (!isDigits(maximum.value)) maximum.value = high;

	_searching = true;
	_filter = {
		tanker: _controls.roles[0].selected(),
		healer: _controls.roles[1].selected(),
		dealer: _controls.roles[2].selected(),
		assist: _controls.roles[3].selected(),
		minimumLevel: Number(minimum.value),
		maximumLevel: Number(maximum.value),
		type: _controls.types.selected(),
		memo: root.querySelector('.memo').value
	};

	_page = 1;
	this.requestFiltered(_filter);
};

/**
 * One page of a search
 *
 * @param {object} filter - as it was submitted
 */
AdventurerAgency.requestFiltered = function requestFiltered(filter) {
	_controls.previous.setDisabled(true);
	_controls.next.setDisabled(true);
	_controls.refresh.setDisabled(true);
	AgencyService.requestList(_page, filter).then(pages => this.onList(pages));
};

/**
 * ResetSearch (ID_RESET): the bar as it opens
 */
AdventurerAgency.resetSearch = function resetSearch() {
	const root = this.getRoot();
	const [low, high] = defaultLevels(playerLevel());
	root.querySelector('.minimum').value = low;
	root.querySelector('.maximum').value = high;
	root.querySelector('.memo').value = '';
	_controls.types.select(0);
	_controls.roles.forEach(role => role.setSelected(false));
	// The listings on show stay until the next search or refresh, and so does
	// the filter the arrows page through
};

/**
 * CompleteList: the listings, then RefreshRows and UpdatePagination
 *
 * @param {number|null} pages - null when the request failed
 */
AdventurerAgency.onList = function onList(pages) {
	if (!this.__active || pages === null) {
		return;
	}
	// The client keeps the old count when the server sends none, so a search
	// with no results after browsing page 3 still offered Next; not copied
	_totalPages = Math.max(1, pages);

	const rows = this.getRoot().querySelectorAll('.rows .row');
	_rows.length = 0;
	AgencyService.entries.slice(0, ROWS).forEach(info => _rows.push(info));
	rows.forEach((row, i) => fillRow(row, _rows[i] || null));

	this.updatePageText();
	this.registration(AgencyService.registered);

	// UpdatePagination
	if (_page > _totalPages) {
		_page = _totalPages;
	} else if (_page !== _totalPages) {
		_controls.next.setDisabled(false);
	}
	_controls.previous.setDisabled(_page === 1);
	_controls.refresh.setDisabled(false);
};

/**
 * "page / pages" centred at y 319, the arrows 3px either side
 */
AdventurerAgency.updatePageText = function updatePageText() {
	const root = this.getRoot();
	const text = `${_page} / ${_totalPages}`;
	const width = textWidth(text);
	const half = Math.floor(width / 2);
	const page = root.querySelector('.page');
	page.textContent = text;
	page.style.left = `${WIDTH / 2 - half}px`;
	page.style.width = `${width + 1}px`;
	root.querySelector('.previous').style.left = `${WIDTH / 2 - 16 - half - 3}px`;
	root.querySelector('.next').style.left = `${WIDTH / 2 + half + 3}px`;
};

/**
 * Registration: a leader sees the party's listing and Cancel Recruitment
 * once it is listed, the button to list it otherwise; anyone else sees that
 * button greyed out, with why
 *
 * @param {boolean} registered
 * @param {boolean} [hideAll] - as created: neither row until an answer
 */
AdventurerAgency.registration = function registration(registered, hideAll) {
	const { recruit, recruitElement, ownElement, stop, stopElement } = _controls;
	const show = (element, visible) => element.classList.toggle('hidden', !visible);

	if (hideAll) {
		show(recruitElement, false);
		show(ownElement, false);
		show(stopElement, false);
		return;
	}

	if (isLeader()) {
		recruitElement.dataset.tooltip = '';
		show(ownElement, registered);
		show(recruitElement, !registered);
		recruit.setDisabled(registered);
		show(stopElement, registered);
		stop.setDisabled(!registered);
	} else {
		recruitElement.dataset.tooltip = message(MSI.PARTY_RECRUIT_ERROR);
		show(ownElement, false);
		show(recruitElement, true);
		recruit.setDisabled(true);
		show(stopElement, false);
	}
};

/**
 * SetOwnParty: the player's listing, in the row above the others
 *
 * @param {object|null} info
 */
AdventurerAgency.setOwn = function setOwn(info) {
	_own = info;
	fillRow(this.getRoot().querySelector('.row.own'), info);
};

/**
 * A listing was clicked: the player's own opens the form to change it,
 * anyone else's the request to join
 *
 * @param {object} info
 */
AdventurerAgency.openListing = function openListing(info) {
	if (info.accountId === Session.AID) {
		this.openRegister(info);
		return;
	}
	const register = AgencyRegister;
	if (register.__active) {
		register.remove();
	}
	AgencyApply.open(info);
};

/**
 * The form to list the party (ID_REGISTER_PARTY_LISTING) or change its
 * listing (ID_EDIT_OWN_PARTY_LISTING)
 *
 * @param {object|null} info
 */
AdventurerAgency.openRegister = function openRegister(info) {
	const apply = AgencyApply;
	if (apply.__active) {
		apply.remove();
	}
	AgencyRegister.open(info);
};

/**
 * RequestStop (Cancel Recruitment), and CompleteStopRecruiting
 */
AdventurerAgency.stopRecruiting = function stopRecruiting() {
	if (!AgencyService.registered) {
		return;
	}
	AgencyService.requestStop(Session.AID).then(done => {
		if (!done) {
			ChatBox.addText(
				message(MSI.ADVENTURER_AGENCY_RECRUIT_STOP_FAILED),
				ChatBox.TYPE.ERROR,
				ChatBox.FILTER.PUBLIC_LOG
			);
			return;
		}
		ChatBox.addText(
			message(MSI.ADVENTURER_AGENCY_RECRUIT_STOP),
			ChatBox.TYPE.INFO,
			ChatBox.FILTER.PUBLIC_LOG,
			'#64FFFF'
		);
		if (this.__active) {
			_controls.stop.setDisabled(true);
			this.refresh();
		}
	});
};

/**
 * ID_REFRESH: the first page again, the search dropped
 */
AdventurerAgency.refresh = function refresh() {
	if (!this.__active) {
		return;
	}
	_page = 1;
	_searching = false;
	_filter = null;
	this.loadPage(1);
};

/**
 * CompletePartyInfo: a listing just read again replaces the one shown
 *
 * @param {object} info
 */
AdventurerAgency.updateListing = function updateListing(info) {
	if (!this.__active) {
		return;
	}
	const rows = this.getRoot().querySelectorAll('.rows .row');
	_rows.forEach((value, i) => {
		if (value.accountId === info.accountId) {
			_rows[i] = info;
			fillRow(rows[i], info);
		}
	});
};

/**
 * Escape closes the window
 *
 * @param {object} event
 * @return {boolean}
 */
AdventurerAgency.onKeyDown = function onKeyDown(event) {
	// A listing or the register form on top takes Escape first
	if (AgencyApply.__active || AgencyRegister.__active) {
		return true;
	}
	if ((event.which || event.keyCode) === KEYS.ESCAPE && this.__active) {
		this.remove();
		event.stopImmediatePropagation();
		return false;
	}
	return true;
};

AdventurerAgency.onRemove = function onRemove() {
	if (this.ui) {
		_position = { left: parseInt(this.ui.css('left'), 10), top: parseInt(this.ui.css('top'), 10) };
	}
	if (_controls) {
		_controls.types.close();
	}
};

export default UIManager.addComponent(AdventurerAgency);
