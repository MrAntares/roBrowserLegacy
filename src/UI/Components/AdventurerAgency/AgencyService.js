/**
 * UI/Components/AdventurerAgency/AgencyService.js
 *
 * CAdventurerAgencyMgr: the Adventurer's Agency lives on the web server
 * (rAthena's /party/* routes). The listings it last sent, and whether the
 * player's own party is listed.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Configs from 'Core/Configs.js';
import Session from 'Engine/SessionStorage.js';

/**
 * Answers the client gives up on (AGENCY_RESPONSE_UNKNOWN_2 and _3)
 */
const FAILED = [2, 3];

const AgencyService = {
	/**
	 * Listings of the page shown
	 * @var {Array}
	 */
	entries: [],

	/**
	 * The player's party is listed
	 * @var {boolean}
	 */
	registered: false
};

/**
 * ResolveAccountServiceBase: the web server, reached on the page's own
 * address (proxied) unless the page is not served over http
 *
 * @param {string} path
 * @return {string}
 */
function serviceUrl(path) {
	let base = '';
	if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
		base = Configs.get('webserverAddress', 'http://127.0.0.1:8888');
	}
	return base + path;
}

/**
 * CCURLPostHander: a multipart form, answered with JSON
 *
 * @param {string} path
 * @param {object} fields
 * @return {Promise<object|null>} the answer, or null when it failed
 */
function post(path, fields) {
	const form = new FormData();
	Object.keys(fields).forEach(key => form.append(key, String(fields[key])));

	return fetch(serviceUrl(path), { method: 'POST', body: form })
		.then(response => (response.ok ? response.json() : null))
		.then(json => (json && !FAILED.includes(Number(json.Type)) ? json : null))
		.catch(() => null);
}

/**
 * The fields every request carries
 *
 * @return {object}
 */
function identity() {
	return {
		AID: Session.AID,
		GID: Session.GID,
		WorldName: Session.ServerName || '',
		AuthToken: Session.WebToken || ''
	};
}

/**
 * CAdvenPartyInfo from the server's JSON, with the client's defaults
 *
 * @param {object} json
 * @return {object}
 */
AgencyService.parse = function parse(json) {
	const value = (key, fallback) => (json[key] === undefined || json[key] === null ? fallback : json[key]);
	return {
		characterName: String(value('CharName', '')),
		accountId: Number(value('AID', 0)) >>> 0,
		characterId: Number(value('GID', 0)) >>> 0,
		tanker: Number(value('Tanker', 1)) !== 0,
		healer: Number(value('Healer', 1)) !== 0,
		dealer: Number(value('Dealer', 1)) !== 0,
		assist: Number(value('Assist', 1)) !== 0,
		minimumLevel: Number(value('MinLV', 0)),
		maximumLevel: Number(value('MaxLV', 999)),
		type: Number(value('Type', 1)),
		memo: String(value('Memo', ''))
	};
};

/**
 * RequestList / RequestSearch: one page of listings, all of them or those
 * matching the filter
 *
 * @param {number} page
 * @param {object|null} filter - CAdvenPartyInfo, or null to browse
 * @return {Promise<number|null>} the number of pages, 0 when the server
 *   gives none, or null when it failed
 */
AgencyService.requestList = function requestList(page, filter) {
	const fields = identity();

	if (filter) {
		fields.MinLV = filter.minimumLevel;
		fields.MaxLV = filter.maximumLevel;
		if (filter.tanker) fields.Tanker = 1;
		if (filter.dealer) fields.Dealer = 1;
		if (filter.healer) fields.Healer = 1;
		if (filter.assist) fields.Assist = 1;
		if (filter.type) fields.Type = filter.type;
		if (filter.memo) fields.Memo = filter.memo;
	}
	fields.page = page;

	return post(filter ? '/party/search' : '/party/list', fields).then(json => {
		if (!json) {
			return null;
		}
		const data = Array.isArray(json.data) ? json.data : [];
		this.entries = data.map(entry => this.parse(entry));
		return Number(json.totalPage) || 0;
	});
};

/**
 * RequestMyParty: the player's own listing
 *
 * @return {Promise<object|null|undefined>} the listing, null when there is
 *   none, undefined when it failed
 */
AgencyService.requestMyParty = function requestMyParty() {
	return post('/party/get', identity()).then(json => {
		if (!json) {
			return undefined;
		}
		if (!json.data) {
			this.registered = false;
			return null;
		}
		this.registered = true;
		return this.parse(json.data);
	});
};

/**
 * RequestInfo: one leader's listing, as it is now
 *
 * @param {number} accountId - the leader
 * @return {Promise<object|null|undefined>} the listing, null when it is
 *   gone, undefined when it failed
 */
AgencyService.requestInfo = function requestInfo(accountId) {
	const fields = identity();
	delete fields.GID;
	fields.QueryAID = accountId;
	return post('/party/info', fields).then(json => {
		if (!json) {
			return undefined;
		}
		const data = Array.isArray(json.data) ? json.data : [];
		return data.length ? this.parse(data[0]) : null;
	});
};

/**
 * RequestRegistration: list the player's party, or change its listing
 *
 * @param {object} info - CAdvenPartyInfo
 * @return {Promise<boolean>}
 */
AgencyService.requestRegistration = function requestRegistration(info) {
	const fields = identity();
	fields.CharName = info.characterName;
	fields.MinLV = info.minimumLevel;
	fields.MaxLV = info.maximumLevel;
	fields.Tanker = info.tanker ? 1 : 0;
	fields.Healer = info.healer ? 1 : 0;
	fields.Dealer = info.dealer ? 1 : 0;
	fields.Assist = info.assist ? 1 : 0;
	fields.Type = info.type;
	fields.Memo = info.memo;

	return post('/party/add', fields).then(json => {
		if (json) {
			this.registered = true;
		}
		return !!json;
	});
};

/**
 * RequestStop: take a listing down (the player's own, or one whose leader
 * is gone)
 *
 * @param {number} masterAccountId
 * @return {Promise<boolean>}
 */
AgencyService.requestStop = function requestStop(masterAccountId) {
	const fields = identity();
	delete fields.GID;
	fields.MasterAID = masterAccountId;
	return post('/party/del', fields).then(json => {
		// CompleteStopRecruiting clears it whoever's listing it was
		if (json) {
			this.registered = false;
		}
		return !!json;
	});
};

export default AgencyService;
