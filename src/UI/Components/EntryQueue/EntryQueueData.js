/**
 * UI/Components/EntryQueue/EntryQueueData.js
 *
 * What the battleground queue windows read, without the DOM: the client's
 * list of battlegrounds (Lua Files\EntryQueue\EntryQueueList, read by
 * ReadEntryQueueList/AddEntryQueue), the text of the list window's details,
 * the checks of its apply buttons and the client's 38-character text wrap.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import DB from 'DB/DBManager.js';

/**
 * Client message ids (MSGSTRINGID.h)
 */
export const MSI = Object.freeze({
	MSG_REQUEST_JOINWAIT: 2099,
	MSG_FULL: 2100,
	MSG_UNKNOWN_NAME: 2101,
	MSG_UNKNOWN_TYPE: 2102,
	MSG_MAXOVER: 2103,
	MSG_JOIN_NOTLEVEL: 2104,
	MSG_JOIN_OVERLAP: 2105,
	MSG_RESTART: 2106,
	MSG_NOTJOB: 2107,
	MSG_JOIN_ONLYBOSS: 2108,
	MSG_BUSY_PARTYMEMBER: 2109,
	MSG_CANCEL_JOINWAIT: 2110,
	MSG_WRONG_NAME: 2111,
	MSG_NOTRANK: 2112,
	MSG_FAIL_CHOICE: 2113,
	MSG_CANCEL_JOIN: 2114,
	MSG_DOYOU_JOIN: 2115,
	HELP1: 2116, // to HELP9 (2124)
	HELP10: 2125, // the help window's title
	START: 2126,
	DOYOU_MOVE: 2127,
	WARNINGMSG1: 2128, // to WARNINGMSG4 (2131)
	WAIT_PLAYER: 2132,
	REQUEST_JOIN: 2133,
	WAITTIME_D: 2134,
	STATE_JOINWAIT: 2135,
	NAME_S: 2136,
	MEMBER_D: 2137,
	MYRANK_D: 2138,
	DP_TITLE: 2139, // to DP_LOSS (2145)
	DOYOU_SINGLE: 2146,
	DOYOU_PALTY: 2147,
	DOYOU_GUILD: 2148,
	LIST2: 2149,
	D_VS_D: 2150,
	LEVELDOWN_D: 2151,
	LEVELUP_D: 2152,
	LEVEL_D_D: 2153,
	LIMITLESS: 2154,
	MSG_NOT_JOINMAP: 2155,
	MSG_WAIT_1MM: 2156,
	MSG_PLZ_PALTYJOIN: 2157,
	MSG_NOT_PALTYBOSS: 2158,
	MSG_OVER_PARTYMEMBER: 2159,
	MSG_PLZ_GUILDJOIN: 2160,
	MSG_NOT_GUILDBOSS: 2161,
	MSG_OVER_GUILDMEMBER: 2162,
	LIST: 1539 // the list window's title
});

/**
 * Queue types of CZ_REQ_ENTRY_QUEUE_APPLY, by apply button
 */
export const APPLY_TYPE = Object.freeze({ INDIVIDUAL: 1, PARTY: 2, GUILD: 4 });

/**
 * EnterCondType of EntryQueueList (ENTRYQUEUE_LEVEL_LIMIT_*)
 */
const LEVEL_LIMIT = Object.freeze({ MAX: 1, MIN: 2, RANGE: 3 });

/**
 * A message with its printf arguments, as the client's sprintf fills them
 *
 * @param {number} id
 * @param {...(string|number)} values
 * @return {string}
 */
export function format(id, ...values) {
	let index = 0;
	return DB.getMessage(id).replace(/%[ds]/g, () => String(values[index++] ?? ''));
}

/**
 * CEntryQueueMgr's state: the queue picked in the list, whether an
 * application stands, the battleground the server says it stands for and
 * what its waiting window showed, and the lobby of the last call to the
 * battle (ZC_NOTIFY_LOBBY_ADMISSION).
 *
 * The client keeps one `current` for both the list's selection and the
 * application, so looking at another battleground while waiting renamed the
 * one being waited for; here the application keeps its own.
 */
export const queueState = {
	current: null,
	ready: 0,
	applied: null,
	queueName: '',
	lobbyName: '',
	standby: null
};

/**
 * EntryQueueList's fields, under the names AddEntryQueue gives them in
 * EntryQueueInfo: AllianceNum and EnemyNum go to minLevel and maxLevel and
 * the rewards and victory condition to description, rulesText, rewardText
 * and extraText. The names here say what the fields hold.
 *
 * @param {number} id - the table's key
 * @param {object} row - its fields
 * @return {object}
 */
export function queueFromLua(id, row) {
	const text = value => (value === undefined || value === null ? '' : String(value));
	const number = value => Number(value) || 0;
	return {
		id: number(id),
		name: text(row.BattleFieldName),
		displayName: text(row.DisplayBattleFieldName),
		alliance: number(row.AllianceNum),
		enemy: number(row.EnemyNum),
		privateApply: number(row.PrivateApply),
		partyApply: number(row.PartyApply),
		guildApply: number(row.GuildApply),
		jobGroup: number(row.JobGroup),
		limitType: number(row.EnterCondType),
		limitValue: number(row.EnterCondValue1),
		limitValueEnd: number(row.EnterCondValue2),
		rewardWin: text(row.RewardWin),
		rewardDraw: text(row.RewardDraw),
		rewardLose: text(row.RewardLose),
		victory: text(row.VictoryCond),
		miniMap: text(row.MiniMapFile)
	};
}

/**
 * The seven rows of UIEntryQueueWnd::SelectQueue: name, goal, format, level,
 * win, draw and loss
 *
 * @param {object} queue - from queueFromLua
 * @return {Array<{label: string, value: string}>}
 */
export function detailRows(queue) {
	let level;
	switch (queue.limitType) {
		case LEVEL_LIMIT.MAX:
			level = format(MSI.LEVELDOWN_D, queue.limitValue);
			break;
		case LEVEL_LIMIT.MIN:
			level = format(MSI.LEVELUP_D, queue.limitValue);
			break;
		case LEVEL_LIMIT.RANGE:
			level = format(MSI.LEVEL_D_D, queue.limitValue, queue.limitValueEnd);
			break;
		default:
			level = DB.getMessage(MSI.LIMITLESS);
	}
	const values = [
		queue.displayName,
		queue.victory,
		format(MSI.D_VS_D, queue.alliance, queue.enemy),
		level,
		queue.rewardWin,
		queue.rewardDraw,
		queue.rewardLose
	];
	return values.map((value, index) => ({ label: DB.getMessage(MSI.DP_TITLE + index), value }));
}

/**
 * Why an apply button refuses, as UIEntryQueueWnd::SendMsg checks it, or 0
 *
 * @param {number} type - APPLY_TYPE
 * @param {object} queue - the selected one
 * @param {object} state - battlefieldMap, applyDelay, party {count, leader,
 *   online} and guild {id, master, online}
 * @return {number} a message id, or 0 to ask whether to apply
 */
export function applyError(type, queue, state) {
	if (state.battlefieldMap) {
		return MSI.MSG_NOT_JOINMAP;
	}
	if (state.applyDelay) {
		return MSI.MSG_WAIT_1MM;
	}
	switch (type) {
		case APPLY_TYPE.PARTY:
			if (!state.party.count) {
				return MSI.MSG_PLZ_PALTYJOIN;
			}
			if (!state.party.leader) {
				return MSI.MSG_NOT_PALTYBOSS;
			}
			// AllianceNum, the size of one team
			if (queue.alliance < state.party.online) {
				return MSI.MSG_OVER_PARTYMEMBER;
			}
			return 0;
		case APPLY_TYPE.GUILD:
			if (state.guild.id < 1) {
				return MSI.MSG_PLZ_GUILDJOIN;
			}
			if (!state.guild.master) {
				return MSI.MSG_NOT_GUILDBOSS;
			}
			if (queue.alliance < state.guild.online) {
				return MSI.MSG_OVER_GUILDMEMBER;
			}
			return 0;
		default:
			return 0;
	}
}

/**
 * WrapRichText as UITextViewer's UM_SETTEXT calls it with 38: lines of at
 * most `width` characters, broken after the last space, ']' or colour code
 * before the limit (or at the limit when there is none). Colour codes
 * (^RRGGBB) take no room. (The client's special case for [bracketed] groups
 * is left out: none of its queue texts has one.)
 *
 * @param {string} text
 * @param {number} width - in characters
 * @return {Array<string>}
 */
export function wrapRichText(text, width) {
	const lines = [];
	const end = text.length;
	let begin = 0;
	let current = 0;
	let limit = width;
	let breakAt = 0;

	while (current < end) {
		if (/^\^[0-9a-fA-F]{6}/.test(text.substring(current, current + 7))) {
			current += 7;
			limit += 7;
			breakAt = current;
		} else {
			current += 1;
		}

		while (text[current] === ' ') {
			current += 1;
			breakAt = current;
		}
		while (text[current] === ']') {
			current += 1;
			breakAt = current;
		}

		if (current >= limit || text[current] === '\n') {
			// The client keeps the newline in its line; it draws nothing
			const newline = text[current] === '\n';
			const split = newline ? ++current : breakAt;
			breakAt = split;
			if (split > begin) {
				lines.push(text.substring(begin, newline ? split - 1 : split));
				begin = split;
			} else {
				lines.push(text.substring(begin, current));
				begin = current;
			}
			limit = begin + width;
		}
	}

	if (begin < current) {
		lines.push(text.substring(begin, current));
	}
	return lines;
}

/**
 * The list, read once (CEntryQueueMgr's constructor calls ReadEntryQueueList)
 */
let _list = null;

/**
 * @param {function} loader - (filename) => Promise of the Lua table as
 *   {id: row}, for tests to replace
 * @return {Promise<Array<object>>} the battlegrounds by id
 */
export function loadQueues(loader = readLuaList) {
	if (!_list) {
		_list = loader(DB.LUA_PATH + 'EntryQueue/EntryQueueList.lub')
			.then(table =>
				Object.keys(table || {})
					.map(id => queueFromLua(id, table[id]))
					.sort((a, b) => a.id - b.id)
			)
			.catch(error => {
				console.error('[EntryQueue] cannot read EntryQueueList', error);
				// Read it again next time rather than keep an empty list
				_list = null;
				return [];
			});
	}
	return _list;
}

/**
 * Forget the list read: on leaving the map server, as the next server may
 * bring other client files
 */
export function resetQueues() {
	_list = null;
}

/**
 * Run the client's EntryQueueList and read its table field by field (Lua to
 * JS calls with many arguments break in wasmoon, so not through AddEntryQueue)
 *
 * @param {string} filename
 * @return {Promise<object>}
 */
async function readLuaList(filename) {
	const [{ default: Client }, { lua }, { default: TextEncoding }] = await Promise.all([
		import('Core/Client.js'),
		import('DB/Loaders/LuaRuntime.js'),
		import('Utils/CodepageManager.js')
	]);
	const buffer = await new Promise((resolve, reject) => Client.loadFile(filename, data => resolve(data), reject));
	const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer;
	const table = {};
	const decode = value => (value instanceof Uint8Array || Array.isArray(value) ? TextEncoding.decode(value) : value);

	lua.ctx.AddEntryQueueField = (id, key, value) => {
		table[id] = table[id] || {};
		table[id][decode(key)] = decode(value);
		return 1;
	};
	const mounted = 'EntryQueueList.lub';
	try {
		lua.mountFile(mounted, bytes);
		await lua.doFile(mounted);
		lua.doStringSync(`
			for id, row in pairs(EntryQueueList) do
				for key, value in pairs(row) do
					AddEntryQueueField(id, key, value)
				end
			end
		`);
	} finally {
		lua.unmountFile(mounted);
	}
	return table;
}
