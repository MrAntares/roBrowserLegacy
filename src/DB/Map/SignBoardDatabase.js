import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import Client from 'Core/Client.js';

const SIGNBOARD_DATA_PARSER_VERSION = 1;
const SIGNBOARD_LIST_PARSER_VERSION = 1;

export function createSignBoardDatabase(getUserCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;
	const SignBoardTranslatedTable = {};
	let SignBoardTable = {};

	function resetSignBoardData() {
		for (const key of Object.keys(SignBoardTranslatedTable)) {
			delete SignBoardTranslatedTable[key];
		}
		SignBoardTable = {};
	}
	function loadSignBoardData(filename, callback, onEnd) {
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
						tableId: 'signBoardData',
						sourceKey: filename,
						buffers: [buffer],
						charpage: 'default',
						parserVersion: SIGNBOARD_DATA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const result = {};
							const ctx = lua.ctx;

							ctx.AddSignBoardData = (key, translation) => {
								const decoded_key = key && key.length > 1 ? userStringDecoder.decode(key) : null;
								const decoded_translation =
									translation && translation.length > 1
										? userStringDecoder.decode(translation)
										: null;
								result[decoded_key] = decoded_translation;
								return 1;
							};

							try {
								lua.mountFile('Sign_Data.lub', buffer);
								await lua.doFile('Sign_Data.lub');
								lua.doStringSync(`
									function main_SignBoardData()
										for key, value in pairs(SignBoardData) do
											result, msg = AddSignBoardData(key, value)
											if not result then
												return false, msg
											end
										end
									end
									main_SignBoardData()
								`);
							} finally {
								lua.unmountFile('Sign_Data.lub');
							}

							return result;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsed) {
						Object.assign(SignBoardTranslatedTable, parsed);
						wasSuccessful = true;
					}
				} catch (error) {
					console.error('[loadSignBoardData] Error: ', error);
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

	function loadSignBoardList(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const userCharpage = resolveUserCharpage();
					const { data: parsedTable, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'signBoardList',
						sourceKey: filename,
						buffers: [buffer],
						charpage: userCharpage,
						parserVersion: SIGNBOARD_LIST_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const signBoardList = [];
							const ctx = lua.ctx;

							ctx.AddSignBoard = (mapname, x, y, height, type, icon_location, description, color) => {
								const decoded_mapname =
									mapname && mapname.length > 1 ? userStringDecoder.decode(mapname) : null;
								const decoded_icon_location =
									icon_location && icon_location.length > 1
										? userStringDecoder.decode(icon_location)
										: null;
								const decoded_description =
									description && description.length > 1
										? userStringDecoder.decode(description, userCharpage)
										: null;
								const decoded_color =
									color && color.length > 1 ? userStringDecoder.decode(color) : null;

								signBoardList.push({
									mapname: decoded_mapname,
									x: x,
									y: y,
									height: height,
									type: type,
									icon_location: decoded_icon_location,
									description: decoded_description,
									color: decoded_color
								});

								return 1;
							};

							try {
								lua.mountFile('SignBoardList.lub', buffer);
								await lua.doFile('SignBoardList.lub');
								lua.doStringSync(`
									function main_SignBoardList()
										for key, value in pairs(SignBoardList) do
											local description = "";
											local color = "";
											if value[7] ~= nil then
												description = value[7];
											end
											if value[8] ~= nil then
												color = value[8];
											end
											result, msg = AddSignBoard(value[1], value[2], value[3], value[4], value[5], value[6], description, color)
											if not result then
												return false, msg
											end
										end
									end
									main_SignBoardList()
								`);
							} finally {
								lua.unmountFile('SignBoardList.lub');
							}

							return preprocessSignboardData(signBoardList);
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsedTable) {
						SignBoardTable = parsedTable;
					}
				} catch (error) {
					console.error('[loadSignBoardList] Error: ', error);
				} finally {
					onEnd();
				}
			},
			onEnd
		);
	}

	function preprocessSignboardData(signboardArray) {
		const signboardDict = {};

		for (const signboard of signboardArray) {
			const { mapname, x, y } = signboard;
			if (!signboardDict[mapname]) {
				signboardDict[mapname] = {};
			}
			if (!signboardDict[mapname][x]) {
				signboardDict[mapname][x] = {};
			}
			signboardDict[mapname][x][y] = signboard;
		}

		return signboardDict;
	}
	class SignBoardDatabase {
		static findSignboard(mapname, x, y, tolerance = 1) {
			const mapData = SignBoardTable[mapname];
			if (mapData) {
				for (const xKey in mapData) {
					if (Math.abs(x - xKey) <= tolerance) {
						const yData = mapData[xKey];
						for (const yKey in yData) {
							if (Math.abs(y - yKey) <= tolerance) {
								return yData[yKey];
							}
						}
					}
				}
			}
			return null;
		}

		static getAllSignboardsForMap(mapname) {
			return SignBoardTable[mapname] || null;
		}

		static getTranslatedSignBoard(description) {
			return SignBoardTranslatedTable[description] || description;
		}
	}
	return { SignBoardDatabase, loadSignBoardData, loadSignBoardList, resetSignBoardData };
}
