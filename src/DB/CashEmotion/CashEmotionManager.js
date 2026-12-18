/**
 * DB/CashEmotion/CashEmotionManager.js
 *
 * The emotion packs of clients from 2023-07 on (the client's CCashEmotionMgr):
 * Common.lub and the five files of luafiles514\Lua Files\CashEmotion run in a
 * Lua state of their own with the c_Insert* functions registered, then
 * main_emotion(). It keeps the packs, their emotions and order, the search
 * index, and which packs the character owns (ZC_CASH_EMOTION_LIST). The
 * emotion list window (UI/Components/CashEmotionList) shows what is kept here.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';

/** CCashEmotionMgr::LoadScripts, in its order; Common.lub defines enum() */
export const CASH_EMOTION_FILES = [
	'Common.lub',
	'CashEmotion/CashEmotionClientSetting.lub',
	'CashEmotion/CashEmotionListDefine_F.lub',
	'CashEmotion/CashEmotionListDefine.lub',
	'CashEmotion/CashEmotionList_F.lub',
	'CashEmotion/CashEmotionList.lub'
];

const LUA_FOLDER = 'data/luafiles514/lua files/';

/** ITEMID_NYANGVINE_FRUIT: what a pack is paid with */
export const NYANGVINE_FRUIT = 6909;

/** CCashEmotionMgr::basePackId */
export const BASE_PACK = 0;

/**
 * wasmoon gives Lua strings as bytes; the client reads them as UTF-8 (FromUtf8)
 *
 * @param {*} value
 * @return {string}
 */
function luaString(value) {
	if (value === undefined || value === null) {
		return '';
	}
	return typeof value === 'string' ? value : TextEncoding.decode(value, 'utf-8');
}

/** luaL_checkinteger */
function luaInt(value) {
	const number = Number(value);
	return Number.isFinite(number) ? Math.trunc(number) : 0;
}

/**
 * CSimpleStringMgr::TransformFields: the escapes of msg_emotion.csv
 *
 * @param {string} text
 * @return {string}
 */
export function unescapeSimpleString(text) {
	return text.replace(/\\([rnt'"\\])/g, (match, c) => ({ r: '\r', n: '\n', t: '\t' })[c] || c);
}

/**
 * fmt::format for the message formats ("{}", "{0}", "{1:02}", "{0:04}")
 *
 * @param {string} format
 * @param {Array} args
 * @return {string}
 */
export function formatMessage(format, ...args) {
	let next = 0;
	return String(format).replace(/\{(\d*)(?::0?(\d+))?\}/g, (match, index, width) => {
		const value = args[index === '' ? next++ : Number(index)];
		const text = value === undefined ? '' : String(value);
		return width ? text.padStart(Number(width), '0') : text;
	});
}

/**
 * CashEmotionPack::IsAvailable
 *
 * @param {object} pack
 * @param {number} now - server seconds
 * @return {boolean}
 */
export function isPackAvailable(pack, now) {
	const { startTime, endTime } = pack;
	if (startTime === 0 && endTime <= 0) {
		return true;
	}
	if (now >= startTime && endTime === 0) {
		return true;
	}
	if (startTime === 0 && now < endTime) {
		return true;
	}
	return now >= startTime && now < endTime;
}

/** _mktime32 of a yyyymmdd date at local midnight, as InsertPackInfo reads it */
function dateToTime(value) {
	if (!value) {
		return 0;
	}
	const year = Math.trunc(value / 10000);
	const month = Math.trunc((value % 10000) / 100);
	const day = value % 100;
	return Math.trunc(new Date(year, month - 1, day).getTime() / 1000);
}

/** _stricmp */
function compareTitles(a, b) {
	const left = a.toLowerCase();
	const right = b.toLowerCase();
	return left < right ? -1 : left > right ? 1 : 0;
}

function newTables() {
	return {
		/** packs: id -> CashEmotionPack */
		packs: new Map(),
		/** packOrder: the packs in InsertPackInfo order */
		packOrder: [],
		/** m_emotionsByPack: pack -> emotion -> CashEmotionData */
		emotionsByPack: new Map(),
		/** emotionOrder: pack -> emotion ids in InsertOrderList order */
		emotionOrder: new Map(),
		/** m_searchIndex: name -> [pack, emotion], the first one stays */
		searchIndex: new Map(),
		/** m_emotionIds: ET_* -> emotion id */
		emotionIds: new Map()
	};
}

const CashEmotionManager = {
	tables: newTables(),

	/** IntendedDelay (CashEmotionClientSetting) */
	intendedDelay: 0,

	/** SetServerTime: local - server seconds */
	serverTimeOffset: 0,

	/** SetServerTimeZone: (server bias - local bias) * 60 */
	serverTimezoneOffset: 0,

	/** m_ownedPacks */
	ownedPacks: [],

	/** m_expiry: pack -> expiry time (server seconds) */
	expiry: new Map(),

	/** m_unownedPacks */
	unownedPacks: [],

	/** selectedPackId: the pack picked in the Not Purchased tab */
	selectedPackId: -1,

	/** purchaseItemId */
	purchaseItemId: NYANGVINE_FRUIT,

	/** Whether a ZC_CASH_EMOTION_LIST came: the client fills m_unownedPacks only then */
	listReceived: false,

	/**
	 * A message by key: msg_emotion.csv (EMSG_*), then msgstringtable by
	 * name (MSI_*). Set by the map engine; the emotion is given for a
	 * fallback name.
	 *
	 * @type {function(string, ?{packId: number, emotionId: number}): ?string}
	 */
	lookupMessage: () => null,

	loaded: false,

	/** @type {Promise<boolean>|null} */
	_loading: null
};

/**
 * A text of msg_emotion.csv (CSimpleStringMgr::GetString), unescaped, or of
 * msgstringtable (LookupMessage(FindMessageId(key)))
 *
 * @param {string} key - e.g. EMSG_PURCHASE_PRICE
 * @param {?object} [emotion] - the emotion it names
 * @return {?string}
 */
CashEmotionManager.getString = function getString(key, emotion = null) {
	const text = this.lookupMessage(key, emotion);
	return typeof text === 'string' && text ? unescapeSimpleString(text) : null;
};

/** CCashEmotionMgr::AddEmotion: try_emplace, the first one stays */
function addEmotion(tables, packId, emotionId, name, actionIndex, frameIndex, act, spr) {
	let table = tables.emotionsByPack.get(packId);
	if (!table) {
		table = new Map();
		tables.emotionsByPack.set(packId, table);
	}
	if (table.has(emotionId)) {
		return false;
	}
	table.set(emotionId, { packId, emotionId, name, actionIndex, frameIndex, act, spr });
	return true;
}

/** AddSearchKey */
function addSearchKey(tables, key, packId, emotionId) {
	if (key && !tables.searchIndex.has(key)) {
		tables.searchIndex.set(key, [packId, emotionId]);
	}
}

/**
 * The c_* functions LoadScripts registers. Chat shortcuts (AddShortcut) are
 * not kept: roBrowser's chat commands do not use them.
 *
 * @param {object} tables
 * @return {object}
 */
function luaFunctions(tables) {
	const mgr = CashEmotionManager;
	return {
		c_InsertEmotionEnum(name, id) {
			tables.emotionIds.set(luaString(name), luaInt(id));
			return 1;
		},
		c_InsertOrderList(pack, emotion) {
			const packId = luaInt(pack);
			const emotionId = luaInt(emotion);
			let order = tables.emotionOrder.get(packId);
			if (!order) {
				order = [];
				tables.emotionOrder.set(packId, order);
			}
			if (!order.includes(emotionId)) {
				order.push(emotionId);
			}
			return 1;
		},
		// returns the emotion's name for InsertEmotionMsgListTableAnsiText, or nil
		c_InsertEmotionListTable(pack, emotion, key, action, frame, act, spr) {
			const packId = luaInt(pack);
			const emotionId = luaInt(emotion);
			const msgKey = luaString(key);
			const actFile = luaString(act);
			const sprFile = luaString(spr);
			if (!msgKey) {
				addEmotion(tables, packId, emotionId, '', luaInt(action), luaInt(frame), actFile, sprFile);
				return null;
			}
			const name = mgr.getString(msgKey, { packId, emotionId }) ?? '';
			return addEmotion(tables, packId, emotionId, name, luaInt(action), luaInt(frame), actFile, sprFile)
				? name
				: null;
		},
		c_InsertEmotionMsgListTable(pack, emotion, raw, count, ...names) {
			const packId = luaInt(pack);
			const emotionId = luaInt(emotion);
			for (let i = 0; i < luaInt(count); i++) {
				addSearchKey(tables, luaString(names[i]), packId, emotionId);
			}
			return 1;
		},
		c_InsertEmotionMsgListTableForCustom() {
			// a chat shortcut only
			return 1;
		},
		c_InsertEmotionGroup() {
			// a chat shortcut only
			return 1;
		},
		// CCashEmotionMgr::InsertEmotion: "<base name>_<pack name>"
		c_InsertEmotionVarientListTable(pack, emotion, action, frame, act, spr) {
			const packId = luaInt(pack);
			const emotionId = luaInt(emotion);
			const packInfo = tables.packs.get(packId);
			const baseName = tables.emotionsByPack.get(BASE_PACK)?.get(emotionId)?.name;
			if (!packInfo || !baseName) {
				return 1;
			}
			const name = `${baseName}_${packInfo.name}`;
			addEmotion(tables, packId, emotionId, name, luaInt(action), luaInt(frame), luaString(act), luaString(spr));
			addSearchKey(tables, name, packId, emotionId);
			return 1;
		},
		c_InsertPackInfo(pack, title, saleType, price, dateType, start, end, useType, period, limited) {
			const packId = luaInt(pack);
			const fail = key => {
				console.error('[CashEmotion] ' + formatMessage(mgr.getString(key) || key + ' {}', packId));
				return 1;
			};
			const sale = luaInt(saleType);
			const cost = luaInt(price);
			if (!((sale === 0 && cost === 0) || (sale === 1 && cost !== 0))) {
				return fail('EMSG_ERR_SALE_TYPE');
			}
			const dates = luaInt(dateType);
			const endDate = luaInt(end);
			if (!((dates === 0 && endDate === 0) || (dates === 1 && endDate !== 0))) {
				return fail('EMSG_ERR_DATE_TYPE');
			}
			const use = luaInt(useType);
			const hours = luaInt(period);
			if (!((use === 0 && hours === 0) || (use === 1 && hours !== 0))) {
				return fail('EMSG_ERR_USE_TIME');
			}
			if (tables.packs.has(packId)) {
				return 1;
			}
			const startTime = dateToTime(luaInt(start));
			const endTime = dateToTime(endDate);
			tables.packs.set(packId, {
				name: mgr.getString(luaString(title)) ?? '',
				price: cost,
				startTime,
				endTime,
				period: hours,
				saleBadge: luaInt(limited),
				originalStartTime: startTime,
				originalEndTime: endTime
			});
			tables.packOrder.push(packId);
			return 1;
		}
	};
}

function loadFile(path) {
	return new Promise(resolve =>
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		)
	);
}

async function createVm() {
	const wasmUrl = (await import('Vendors/liblua5.1.wasm?url')).default;
	const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
	return CLua.Lua.create({ customWasmUri: wasmUrl });
}

/**
 * CCashEmotionMgr::LoadScripts, once per client data
 *
 * @param {{vm?: object}} [options] - the Lua state, for tests
 * @return {Promise<boolean>} whether the client has emotion packs
 */
CashEmotionManager.load = function load({ vm = null } = {}) {
	if (!this._loading) {
		this._loading = this._run(vm).then(
			ok => (this.loaded = ok),
			error => {
				console.error('[CashEmotion] load error', error);
				return (this.loaded = false);
			}
		);
	}
	return this._loading;
};

CashEmotionManager._run = async function run(vm) {
	const files = await Promise.all(CASH_EMOTION_FILES.map(name => loadFile(LUA_FOLDER + name)));
	// Common.lub is only needed for enum(); every CashEmotion file is
	if (files.slice(1).some(file => !file)) {
		return false;
	}
	vm = vm || (await createVm());
	const tables = newTables();
	const functions = luaFunctions(tables);
	for (const name in functions) {
		vm.global.set(name, functions[name]);
	}
	if (!files[0]) {
		await vm.doString(`
			function enum(t)
				local r, i = {}, 0
				for _, v in ipairs(t) do r[v] = i; i = i + 1 end
				return r
			end
		`);
	}
	const mounted = [];
	try {
		for (let i = 0; i < files.length; i++) {
			if (!files[i]) {
				continue;
			}
			const path = 'cashemotion' + i + '.lub';
			vm.mountFile(path, files[i]);
			mounted.push(path);
			await vm.doFile(path);
		}
		this.intendedDelay = luaInt(
			await vm.doString('return getEmotionClientSetting and getEmotionClientSetting("IntendedDelay") or 0')
		);
		await vm.doString('main_emotion()');
	} finally {
		mounted.forEach(path => vm.unmountFile(path));
	}
	this.tables = tables;
	this.setServerTimeZone(this._serverBias);
	if (this.listReceived) {
		this.refreshUnownedPacks();
	}
	return tables.emotionsByPack.has(BASE_PACK);
};

/**
 * Another server's client data
 */
CashEmotionManager.reset = function reset() {
	this.tables = newTables();
	this.loaded = false;
	this._loading = null;
	this.intendedDelay = 0;
	this.clearOwnedPacks();
};

/** ClearOwnedPacks (and the per-login state) */
CashEmotionManager.clearOwnedPacks = function clearOwnedPacks() {
	this.ownedPacks = [];
	this.unownedPacks = [];
	this.expiry = new Map();
	this.selectedPackId = -1;
	this.listReceived = false;
	this.serverTimeOffset = 0;
	this.serverTimezoneOffset = 0;
	this._serverBias = undefined;
};

/** GetServerTime: seconds on the server's clock */
CashEmotionManager.getServerTime = function getServerTime(now = Math.trunc(Date.now() / 1000)) {
	return now - this.serverTimeOffset - this.intendedDelay;
};

/** SetServerTime */
CashEmotionManager.setServerTime = function setServerTime(serverTime, now = Math.trunc(Date.now() / 1000)) {
	this.serverTimeOffset = now - serverTime;
};

/**
 * SetServerTimeZone: the packs' sale dates are the server's local dates
 *
 * @param {number} [serverBias] - minutes east of UTC; undefined keeps the dates
 */
CashEmotionManager.setServerTimeZone = function setServerTimeZone(serverBias) {
	this._serverBias = serverBias;
	if (serverBias === undefined) {
		return;
	}
	// each date is a local midnight: shift it by the browser's offset on that date (not today's,
	// which differs across a daylight saving change), so it becomes midnight in the server's zone
	const shift = time => (serverBias + new Date(time * 1000).getTimezoneOffset()) * 60;
	this.serverTimezoneOffset = (serverBias + new Date().getTimezoneOffset()) * 60;
	this.tables.packs.forEach(pack => {
		if (pack.originalStartTime) {
			pack.startTime = pack.originalStartTime - shift(pack.originalStartTime);
		}
		if (pack.originalEndTime) {
			pack.endTime = pack.originalEndTime - shift(pack.originalEndTime);
		}
	});
};

/** GetEmotionData */
CashEmotionManager.getEmotion = function getEmotion(packId, emotionId) {
	if (packId < 0 || emotionId < 0) {
		return null;
	}
	return this.tables.emotionsByPack.get(packId)?.get(emotionId) || null;
};

/** GetPack */
CashEmotionManager.getPack = function getPack(packId) {
	return this.tables.packs.get(packId) || null;
};

/** GetPackTitle */
CashEmotionManager.getPackTitle = function getPackTitle(packId) {
	return this.tables.packs.get(packId)?.name ?? null;
};

/** GetPackPrice: -1 for no such pack */
CashEmotionManager.getPackPrice = function getPackPrice(packId) {
	return this.tables.packs.get(packId)?.price ?? -1;
};

/** GetPackPeriod: hours of use after buying, 0 for ever */
CashEmotionManager.getPackPeriod = function getPackPeriod(packId) {
	return this.tables.packs.get(packId)?.period ?? 0;
};

/** GetPackEmotions: in InsertOrderList order */
CashEmotionManager.getPackEmotions = function getPackEmotions(packId) {
	return (this.tables.emotionOrder.get(packId) || []).slice();
};

/** GetPackEmotionTable */
CashEmotionManager.hasPackEmotions = function hasPackEmotions(packId) {
	return this.tables.emotionsByPack.has(packId);
};

/**
 * FindBaseEmotions: the basic emotions in order. With a filter, the ones
 * whose name holds it first, by pack title order (which, for basic
 * emotions, compares no titles and keeps them as they are)
 *
 * @param {?string} filter
 * @return {Array<number>}
 */
CashEmotionManager.findBaseEmotions = function findBaseEmotions(filter) {
	const order = this.tables.emotionOrder.get(BASE_PACK);
	if (!order) {
		return [];
	}
	if (!filter) {
		return order.slice();
	}
	const matched = [];
	const others = [];
	order.forEach(emotionId => {
		const name = this.getEmotion(BASE_PACK, emotionId)?.name;
		if (name) {
			(name.includes(filter) ? matched : others).push(emotionId);
		}
	});
	return matched.concat(others);
};

/** IsOwnedPack */
CashEmotionManager.isOwnedPack = function isOwnedPack(packId) {
	return this.ownedPacks.includes(packId);
};

/** IsPackAvailable */
CashEmotionManager.isPackAvailable = function isPackAvailableNow(now, packId) {
	const pack = this.getPack(packId);
	return pack ? isPackAvailable(pack, now) : false;
};

/**
 * SortPacks: by title (_stricmp); with a filter, the titles holding it first
 *
 * @param {Array<number>} packs
 * @param {?string} filter
 * @return {Array<number>}
 */
CashEmotionManager.sortPacks = function sortPacks(packs, filter) {
	const byTitle = (a, b) => {
		const left = this.getPackTitle(a);
		const right = this.getPackTitle(b);
		if (left === null) {
			return right === null ? 0 : 1;
		}
		if (right === null) {
			return -1;
		}
		return compareTitles(left, right);
	};
	if (!filter) {
		return packs.slice().sort(byTitle);
	}
	const matched = [];
	const others = [];
	packs.forEach(packId => {
		const title = this.getPackTitle(packId);
		(title !== null && title.includes(filter) ? matched : others).push(packId);
	});
	return matched.sort(byTitle).concat(others.sort(byTitle));
};

/** SortOwnedPacks */
CashEmotionManager.sortOwnedPacks = function sortOwnedPacks(filter) {
	return this.sortPacks(this.ownedPacks, filter);
};

/** SortUnownedPacks */
CashEmotionManager.sortUnownedPacks = function sortUnownedPacks(filter) {
	return this.sortPacks(this.unownedPacks, filter);
};

/**
 * Search: every emotion whose search name holds the text, split into the
 * basic pack, owned packs and the others
 *
 * @param {?string} text
 * @return {{basic: Array, owned: Array, others: Array}} [pack, emotion] pairs
 */
CashEmotionManager.search = function search(text) {
	const result = { basic: [], owned: [], others: [] };
	if (!text) {
		return result;
	}
	const add = (list, entry) => {
		if (!list.some(item => item[0] === entry[0] && item[1] === entry[1])) {
			list.push(entry);
		}
	};
	this.tables.searchIndex.forEach((entry, name) => {
		if (!name.includes(text)) {
			return;
		}
		if (entry[0] === BASE_PACK) {
			add(result.basic, entry);
		} else if (this.isOwnedPack(entry[0])) {
			add(result.owned, entry);
		} else {
			add(result.others, entry);
		}
	});
	return result;
};

/**
 * SetOwnedPack
 *
 * @param {number} packId
 * @param {number} expiry - server seconds, 0 for no end
 */
CashEmotionManager.setOwnedPack = function setOwnedPack(packId, expiry) {
	if (packId <= 0) {
		return;
	}
	if (!this.ownedPacks.includes(packId)) {
		this.ownedPacks.push(packId);
		const index = this.unownedPacks.indexOf(packId);
		if (index !== -1) {
			this.unownedPacks.splice(index, 1);
		}
	}
	if (expiry) {
		this.expiry.set(packId, expiry);
	} else {
		this.expiry.delete(packId);
	}
};

/**
 * RemoveOwnedPack: back with the packs for sale
 *
 * @param {number} packId
 * @param {boolean} clearExpiry
 */
CashEmotionManager.removeOwnedPack = function removeOwnedPack(packId, clearExpiry) {
	const index = this.ownedPacks.indexOf(packId);
	if (index !== -1) {
		this.ownedPacks.splice(index, 1);
	}
	if (!this.unownedPacks.includes(packId)) {
		this.unownedPacks.push(packId);
	}
	if (clearExpiry) {
		this.expiry.delete(packId);
	}
};

/**
 * RemoveExpiredPacks (and UpdatePurchasedPackExpiry)
 *
 * @param {number} [now] - server seconds
 * @return {boolean} whether one ran out
 */
CashEmotionManager.removeExpiredPacks = function removeExpiredPacks(now = this.getServerTime()) {
	let expired = false;
	Array.from(this.expiry.entries()).forEach(([packId, time]) => {
		if (time < now + 1) {
			this.removeOwnedPack(packId, true);
			expired = true;
		}
	});
	return expired;
};

/**
 * RefreshUnownedPacks: the packs on sale now that the character does not own
 *
 * @param {number} [now] - server seconds
 * @return {{changed: boolean, nextTime: number}} nextTime: the next sale start or end
 */
CashEmotionManager.refreshUnownedPacks = function refreshUnownedPacks(now = this.getServerTime()) {
	const packs = [];
	let nextTime = Infinity;
	this.tables.packOrder.forEach(packId => {
		const pack = this.getPack(packId);
		if (!pack) {
			return;
		}
		if (isPackAvailable(pack, now) && !this.ownedPacks.includes(packId)) {
			packs.push(packId);
		}
		const { startTime, endTime } = pack;
		if ((startTime === 0 && endTime === 0) || (endTime === 0 && startTime <= now)) {
			return;
		}
		if (startTime > now) {
			nextTime = Math.min(nextTime, startTime);
		}
		if (endTime > now) {
			nextTime = Math.min(nextTime, endTime);
		}
	});
	const changed =
		packs.length !== this.unownedPacks.length || packs.some((packId, i) => this.unownedPacks[i] !== packId);
	if (changed) {
		this.unownedPacks = packs;
	}
	return { changed, nextTime };
};

export default CashEmotionManager;
