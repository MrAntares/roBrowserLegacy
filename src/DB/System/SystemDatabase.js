import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import Client from 'Core/Client.js';

const SYSTEM_LUA_PARSER_VERSION = 1;

export const MsgStringTable = [];
/**
 * msgstringtable.csv rows by their message name (MSI_...), the way the
 * client looks them up: the file's row order is its own client's, so a row's
 * position is not this client's id
 */
export const MsgStringNames = {};
export const JokeTable = [];
export const ScreamTable = [];
export const CheckAttendanceTable = { Config: {}, Rewards: [] };
export const QuestInfo = {};
export const TitleTable = {};
export const ReputeGroup = {};
export const ReputeInfo = {};
export const AchievementTable = {};
/** Bumped whenever AchievementTable is cleared or filled (it changes in place) */
let achievementTableVersion = 0;
export const MsgEmotionCSV = {};
/** msg_emotion.csv by key (EMSG_*), as MsgStringNames is for msgstringtable.csv */
export const MsgEmotionNames = {};
export const CashShopBannerTable = [];

export function resetSystemData() {
	for (const table of [
		MsgStringTable,
		MsgStringNames,
		JokeTable,
		ScreamTable,
		CheckAttendanceTable.Config,
		CheckAttendanceTable.Rewards,
		QuestInfo,
		TitleTable,
		ReputeGroup,
		ReputeInfo,
		AchievementTable,
		MsgEmotionCSV,
		MsgEmotionNames,
		CashShopBannerTable
	]) {
		for (const key of Object.keys(table)) delete table[key];
		if (Array.isArray(table)) table.length = 0;
	}
	achievementTableVersion++;
}

function hasMessageNames() {
	for (const name in MsgStringNames) {
		if (name) {
			return true;
		}
	}
	return false;
}

export function setMsgStringTable(index, value) {
	MsgStringTable[index] = value;
}
export function setJokeRow(index, value) {
	JokeTable[index] = value;
}
export function setScreamRow(index, value) {
	ScreamTable[index] = value;
}
export function mergeAchievements(rows) {
	if (rows) {
		Object.assign(AchievementTable, rows);
		achievementTableVersion++;
	}
}

export function getRandomJoke() {
	return JokeTable[Math.round(Math.random() * (JokeTable.length - 1))];
}

export function getRandomScream() {
	return ScreamTable[Math.round(Math.random() * (ScreamTable.length - 1))];
}

let effectJokeResolver = getRandomJoke;
let effectScreamResolver = getRandomScream;

export function setEffectMessageResolvers(joke, scream) {
	effectJokeResolver = joke;
	effectScreamResolver = scream;
}

export function getEffectJoke() {
	return effectJokeResolver();
}
export function getEffectScream() {
	return effectScreamResolver();
}

export function createSystemDatabase(DB, getUserCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;
	function loadAttendanceFile(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				let wasSuccessful = false;
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'checkAttendance',
						sourceKey: filename,
						buffers: [buffer],
						charpage: 'default',
						parserVersion: SYSTEM_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const result = { Config: {}, Rewards: [] };
							const ctx = lua.ctx;
							ctx.InsertCheckAttendanceConfig = (EvendOnOff, StartDate, EndDate) => {
								result.Config.StartDate = StartDate;
								result.Config.EndDate = EndDate;
								return 1;
							};
							ctx.InsertCheckAttendanceReward = (day, item_id, quantity) => {
								result.Rewards[day - 1] = { day: day, item_id: item_id, quantity: quantity };
								return 1;
							};
							try {
								lua.mountFile('CheckAttendance.lub', buffer);
								await lua.doFile('CheckAttendance.lub');
								lua.doStringSync('main()');
							} finally {
								lua.unmountFile('CheckAttendance.lub');
							}
							return result;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsed) {
						Object.assign(CheckAttendanceTable.Config, parsed.Config);
						CheckAttendanceTable.Rewards.length = 0;
						for (let i = 0; i < parsed.Rewards.length; ++i) {
							CheckAttendanceTable.Rewards[i] = parsed.Rewards[i];
						}
						wasSuccessful = true;
					}
				} catch (error) {
					console.error('[loadAttendanceFile] Error: ', error);
				} finally {
					if (typeof onEnd === 'function') {
						onEnd(wasSuccessful);
					}
				}
			},
			() => {
				if (typeof onEnd === 'function') {
					onEnd(false);
				}
			}
		);
	}

	function loadTitleTable(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const userCharpage = resolveUserCharpage();
					const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'titleTable',
						sourceKey: filename,
						buffers: [buffer],
						charpage: userCharpage,
						parserVersion: SYSTEM_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const titles = {};
							const ctx = lua.ctx;
							ctx.AddTitle = function (titleID, titleName) {
								titles[titleID] = userStringDecoder.decode(titleName, userCharpage);
								return 1;
							};
							try {
								lua.mountFile(filename, buffer);
								await lua.doFile(filename);
								lua.doStringSync(`
									function main_title()
										if title_tbl then
											for titleID, titleName in pairs(title_tbl) do
												result, msg = AddTitle(titleID, titleName)
												if not result then
													return false, msg
												end
											end
										end
										return true, "success"
									end
									main_title()
								`);
							} finally {
								lua.unmountFile(filename);
							}
							return titles;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsed) {
						Object.assign(TitleTable, parsed);
					}
				} catch (error) {
					console.error('[loadTitleTable] Error: ', error);
				} finally {
					onEnd();
				}
			},
			onEnd
		);
	}

	function loadQuestInfo(filename, callback, onEnd) {
		const loadPromise = new Promise((resolve, reject) => {
			Client.loadFile(filename, resolve, reject);
		});

		loadPromise
			.then(async file => {
				let wasSuccessful = false;
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const userCharpage = resolveUserCharpage();
					const { data: parsed, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'questInfo',
						sourceKey: filename,
						buffers: [buffer],
						charpage: userCharpage,
						parserVersion: SYSTEM_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const quests = {};
							const ctx = lua.ctx;

							ctx.AddQuestInfo = (
								QuestID,
								Title,
								Summary,
								IconName,
								NpcSpr,
								NpcNavi,
								NpcPosX,
								NpcPosY,
								RewardEXP,
								RewardJEXP
							) => {
								quests[QuestID] = {
									Title: userStringDecoder.decode(Title, userCharpage),
									Summary: userStringDecoder.decode(Summary, userCharpage),
									IconName: userStringDecoder.decode(IconName),
									Description: [],
									NpcSpr: NpcSpr instanceof Uint8Array ? userStringDecoder.decode(NpcSpr) : null,
									NpcNavi: NpcNavi instanceof Uint8Array ? userStringDecoder.decode(NpcNavi) : null,
									NpcPosX: NpcPosX,
									NpcPosY: NpcPosY,
									RewardItemList: [],
									RewardEXP: RewardEXP,
									RewardJEXP: RewardJEXP
								};
								return 1;
							};

							ctx.AddQuestDescription = (QuestID, QuestDescription) => {
								quests[QuestID].Description.push(
									userStringDecoder.decode(QuestDescription, userCharpage)
								);
								return 1;
							};

							ctx.AddQuestRewardItem = (QuestID, ItemID, ItemNum) => {
								quests[QuestID].RewardItemList.push({ ItemID: ItemID, ItemNum: ItemNum });
								return 1;
							};

							try {
								try {
									lua.doStringSync('QuestInfoList = nil');
								} catch (_e) {
									// ignore pre-cleanup error
								}
								lua.mountFile(filename, buffer);
								await lua.doFile(filename);
								lua.doStringSync(`
									function main_quest()
										if type(QuestInfoList) ~= "table" or QuestInfoList == nil then
											return false, "Error: Quest table is nil or not a table"
										end

										for QuestID, DESC in pairs(QuestInfoList) do
											DESC = type(DESC) == "table" and DESC or {}
											local questData = {
												Title = DESC.Title or "Unknown Quest",
												Summary = DESC.Summary or "Unknown Quest",
												IconName = DESC.IconName or "",
												NpcSpr = DESC.NpcSpr or "",
												NpcNavi = DESC.NpcNavi or "",
												NpcPosX = DESC.NpcPosX or 0,
												NpcPosY = DESC.NpcPosY or 0,
												RewardItemList = DESC.RewardItemList or {},
												RewardEXP = tonumber(DESC.RewardEXP) or 0,
												RewardJEXP = tonumber(DESC.RewardJEXP) or 0,
												Description = type(DESC.Description) == "table" and DESC.Description or {}
											}

											result, msg = AddQuestInfo(QuestID, questData.Title, questData.Summary, questData.IconName,
												questData.NpcSpr, questData.NpcNavi, questData.NpcPosX,
												questData.NpcPosY, questData.RewardEXP,
												questData.RewardJEXP)
											if not result then
												return false, msg
											end

											for k, v in pairs(questData.RewardItemList) do
												result, msg = AddQuestRewardItem(QuestID, v.ItemID, v.ItemNum)
												if not result then
													return false, msg
												end
											end

											for k, v in pairs(questData.Description) do
												result, msg = AddQuestDescription(QuestID, v or "No description available")
												if not result then
													return false, msg
												end
											end
										end
										return true, "good"
									end
									local ok, err = main_quest()
									if not ok then
										error(err)
									end
								`);
							} finally {
								lua.unmountFile(filename);
								try {
									lua.doStringSync('QuestInfoList = nil');
								} catch (_e) {
									// ignore cleanup error
								}
							}

							return quests;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsed) {
						Object.assign(QuestInfo, parsed);
						wasSuccessful = true;
					}
				} catch (error) {
					console.error('[loadQuestInfo] Error: ', error);
				} finally {
					if (typeof onEnd === 'function') {
						onEnd(wasSuccessful);
					}
				}
			})
			.catch(_error => {
				if (typeof onEnd === 'function') {
					onEnd(false);
				}
			});
	}

	function parseQuestEntry(index, key, title, group, image, description, summary) {
		const quest = QuestInfo[key] || (QuestInfo[key] = {});

		quest.Title = title;
		quest.Group = group;
		quest.Image = image;
		quest.Description = description;
		quest.Summary = summary;
	}

	function loadCashShopBanner(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const { data: banners, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'cashShopBanner',
						sourceKey: filename,
						buffers: [buffer],
						charpage: 'default',
						parserVersion: SYSTEM_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const list = [];
							const ctx = lua.ctx;
							ctx.add_cashshop_banner = function (bitmap_name, url) {
								list.push({
									bmp: userStringDecoder.decode(bitmap_name),
									url: userStringDecoder.decode(url)
								});
								return 1;
							};
							try {
								lua.mountFile(filename, buffer);
								await lua.doFile(filename);
								lua.doStringSync(`
									if set_cashshop_banner then
										set_cashshop_banner()
									end
								`);
							} finally {
								lua.unmountFile(filename);
							}
							return list;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (Array.isArray(banners)) {
						for (let i = 0; i < banners.length; ++i) {
							CashShopBannerTable.push(banners[i]);
						}
					}
				} catch (error) {
					console.error('[loadCashShopBanner] Error: ', error);
				} finally {
					onEnd(true);
				}
			},
			// onError for loadFile
			function () {
				if (onEnd) {
					onEnd(false);
				}
			}
		);
	}
	class SystemDatabase {
		static getAllTitles() {
			return TitleTable;
		}

		static getAchievementTable() {
			return AchievementTable;
		}

		static getAchievementTableVersion() {
			return achievementTableVersion;
		}

		static getTitleString(titleID) {
			return TitleTable[titleID] || '';
		}

		static getMessage(id, defaultText) {
			if (!(id in MsgStringTable)) {
				return defaultText !== undefined ? defaultText : 'NO MSG ' + id;
			}

			return MsgStringTable[id];
		}

		/**
		 * A client message by name, as the client finds msgstringtable.csv
		 * rows (InsertMessageRow -> FindMessageId); by id for a client with
		 * msgstringtable.txt, which has no names
		 *
		 * @param {string} name - e.g. 'MSI_MEMORIAL_DUN'
		 * @param {number} id - its id in msgstringtable.txt
		 * @param {string} [defaultText]
		 * @return {string}
		 */
		static getClientMessage(name, id, defaultText) {
			if (!hasMessageNames()) {
				return this.getMessage(id, defaultText);
			}
			if (name in MsgStringNames) {
				return MsgStringNames[name];
			}
			return defaultText !== undefined ? defaultText : 'NO MSG ' + name;
		}

		static getMessageEmotionCSV(keyOrIndex) {
			if (typeof keyOrIndex === 'number') {
				// Get keys as array just for this lookup
				const keys = Object.keys(MsgEmotionCSV);
				const key = keys[keyOrIndex];
				return key ? MsgEmotionCSV[key] : null;
			}
			// string key lookup
			return MsgEmotionNames[keyOrIndex] ?? null;
		}

		static getRandomJoke() {
			return getRandomJoke();
		}

		static getRandomScream() {
			return getRandomScream();
		}

		static getQuestInfo(questID) {
			return (
				QuestInfo[questID] || {
					Title: 'Unknown Quest',
					Description: [],
					Summary: 'Uknown Quest',
					IconName: '',
					NpcSpr: null,
					NpcNavi: null,
					NpcPosX: null,
					NpcPosY: null,
					RewardItemList: [],
					RewardEXP: 0,
					RewardJEXP: 0
				}
			);
		}

		static getCheckAttendanceInfo() {
			return CheckAttendanceTable;
		}

		static getReputeGroup() {
			return ReputeGroup;
		}

		static getReputeGroupList(repute_group) {
			const group = ReputeGroup[repute_group];
			return (group && group.ReputeList) || null;
		}

		static getReputeInfo() {
			return ReputeInfo;
		}

		static getReputeData(repute_id) {
			return ReputeInfo[repute_id] || null;
		}

		static getCashShopBannerTable() {
			return CashShopBannerTable;
		}
	}
	return { SystemDatabase, loadAttendanceFile, loadTitleTable, loadQuestInfo, parseQuestEntry, loadCashShopBanner };
}
