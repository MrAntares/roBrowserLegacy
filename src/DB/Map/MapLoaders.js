import TextEncoding from 'Utils/CodepageManager.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import WorldMap from 'DB/Map/WorldMap.js';
import { mergeLoadedTownInfo } from 'DB/Map/MapDatabase.js';
import PrivateAirship from 'DB/Map/PrivateAirship.js';
import Client from 'Core/Client.js';

const MAP_LUA_PARSER_VERSION = 1;

export function createMapLoaders(getUserCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;
	function loadWorldMapInfo(basePath, onEnd) {
		const files = ['worldviewdata_language.lub', 'worldviewdata_list.lub', 'worldviewdata_table.lub'];

		const dirPath = basePath.endsWith('/') ? basePath : basePath + '/';
		const loadedBuffers = [];

		// Recursive loader to ensure sequential loading
		function loadNext(index) {
			if (index >= files.length) {
				processWorldMapLua();
				return;
			}

			const fullPath = dirPath + files[index];
			console.log('Loading file "' + fullPath + '"...');

			Client.loadFile(
				fullPath,
				function (data) {
					loadedBuffers.push({ name: files[index], data: data });
					loadNext(index + 1);
				},
				function () {
					console.error('[loadWorldMapInfo] - Failed to load ' + fullPath);
					// If a file fails, we might not be able to generate the map, but we continue to avoid hanging
					if (onEnd) {
						onEnd();
					}
				}
			);
		}

		async function processWorldMapLua() {
			try {
				const userCharpage = resolveUserCharpage();
				const sourceKeys = loadedBuffers.map(f => dirPath + f.name);
				const rawBuffers = loadedBuffers.map(f =>
					f.data instanceof ArrayBuffer ? new Uint8Array(f.data) : f.data
				);

				const { data: parsedWorlds, fromCache } = await ParsedTableCache.getOrParseLua({
					lua,
					tableId: 'worldMapInfo',
					sourceKey: sourceKeys,
					buffers: rawBuffers,
					charpage: userCharpage,
					parserVersion: MAP_LUA_PARSER_VERSION,
					parse: async () => {
						const worlds = [];
						const ctx = lua.ctx;

						ctx.AddWorldMapCategory = (id, name, tableKey) => {
							const decodedName = userStringDecoder.decode(name);
							const decodedId = userStringDecoder.decode(id);
							const decodedTableKey = userStringDecoder.decode(tableKey);

							worlds.push({
								id: decodedId || decodedTableKey,
								ep_from: 0,
								ep_to: 99,
								name: decodedName,
								maps: [],
								_tableKey: decodedTableKey
							});
							return 1;
						};

						ctx.AddMapToWorld = (
							dgIndex,
							worldTableKey,
							rswName,
							left,
							top,
							right,
							bottom,
							nameDisplay,
							level,
							mapType
						) => {
							const decodedTableKey = userStringDecoder.decode(worldTableKey);
							let decodedRsw = userStringDecoder.decode(rswName);
							const decodedName = userStringDecoder.decode(nameDisplay, userCharpage);
							const decodedLevel = level ? userStringDecoder.decode(level) : '';

							const world = worlds.find(w => w._tableKey === decodedTableKey);

							if (mapType === 1 && world) {
								const originalMap = world.maps.find(m => m.index === dgIndex && m.type === 0);
								if (originalMap) {
									decodedRsw = originalMap.id;
								}
							}

							if (world) {
								const mapId = decodedRsw.toLowerCase().replace('.rsw', '').replace('.gat', '');

								world.maps.push({
									index: dgIndex,
									id: mapId,
									ep_from: 0,
									ep_to: 99,
									name: decodedName,
									top: top,
									left: left,
									width: right - left,
									height: bottom - top,
									moblevel: decodedLevel,
									type: mapType
								});
							}
							return 1;
						};

						const mountedFiles = [];
						try {
							for (let i = 0; i < loadedBuffers.length; i++) {
								const normalizedBuffer = LuaModuleLoader.normalizeBuffer(rawBuffers[i]);
								lua.mountFile(loadedBuffers[i].name, normalizedBuffer);
								mountedFiles.push(loadedBuffers[i].name);
								await lua.doFile(loadedBuffers[i].name);
							}

							lua.doStringSync(`
								function main_worldmap_process()
									if World_List == nil then return end

									for _, worldData in ipairs(World_List) do
										local worldName = worldData[1]
										local mainTableStr = worldData[2]
										local dgTableStr = worldData[3]
										local resourceStr = worldData[4]

										AddWorldMapCategory(resourceStr, worldName, mainTableStr)

										local mapTable = _G[mainTableStr]

										if mapTable ~= nil then
											for _, mapEntry in ipairs(mapTable) do
												local index = mapEntry[1]
												local rswName = mapEntry[2]
												local left = mapEntry[3]
												local top = mapEntry[4]
												local right = mapEntry[5]
												local bottom = mapEntry[6]
												local nameDisplay = mapEntry[7] or ""
												local level = mapEntry[8] or 0

												AddMapToWorld(index, mainTableStr, rswName, left, top, right, bottom, nameDisplay, level, 0)
											end
										end

										mapTable = _G[dgTableStr]

										if mapTable ~= nil then
											for _, mapEntry in ipairs(mapTable) do
												local index = mapEntry[1]
												local left = mapEntry[2]
												local top = mapEntry[3]
												local right = mapEntry[4]
												local bottom = mapEntry[5]
												local nameDisplay = mapEntry[6] or ""
												local level = mapEntry[7] or 0

												AddMapToWorld(index, mainTableStr, "", left, top, right, bottom, nameDisplay, level, 1)
											end
										end

									end
								end
								main_worldmap_process()
							`);
						} finally {
							for (let i = mountedFiles.length - 1; i >= 0; i--) {
								try {
									lua.unmountFile(mountedFiles[i]);
								} catch (_err) {
									// Ignore cleanup errors so original Lua error is never masked
								}
							}
						}

						worlds.forEach(w => delete w._tableKey);
						return worlds;
					}
				});

				if (fromCache) {
					console.log('Loaded "' + dirPath + 'worldviewdata_*.lub" from parsed cache.');
				}

				if (Array.isArray(parsedWorlds)) {
					WorldMap.splice(0, WorldMap.length, ...parsedWorlds);
				}
			} catch (e) {
				console.error('[loadWorldMapInfo] Lua Error:', e);
			} finally {
				if (onEnd) {
					onEnd();
				}
			}
		}

		// Start the chain
		loadNext(0);
	}

	function loadTownInfoFile(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				let wasSuccessful = false;
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const userCharpage = resolveUserCharpage();
					const { data: parsedTowns, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'townInfo',
						sourceKey: filename,
						buffers: [buffer],
						charpage: userCharpage,
						parserVersion: MAP_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const towns = {};
							const ctx = lua.ctx;
							ctx.AddTownInfo = function AddTownInfo(mapName, name, X, Y, TYPE) {
								mapName = userStringDecoder.decode(mapName);
								towns[mapName] = [];
								towns[mapName].push({
									Name: userStringDecoder.decode(name, userCharpage),
									X: X,
									Y: Y,
									Type: TYPE
								});
							};
							try {
								lua.mountFile(filename, buffer);
								await lua.doFile(filename);
								lua.doStringSync('main()');
							} finally {
								lua.unmountFile(filename);
							}
							return towns;
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					if (parsedTowns) {
						mergeLoadedTownInfo(parsedTowns);
						wasSuccessful = true;
					}
				} catch (error) {
					console.error('[loadTownInfoFile] Error: ', error);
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

	function loadPrivateAirship(filename, callback, onEnd) {
		Client.loadFile(
			filename,
			async function (file) {
				let success = false;
				try {
					const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					if (!buffer || !(buffer.byteLength > 0)) {
						return;
					}

					const { data: parsedAirship, fromCache } = await ParsedTableCache.getOrParseLua({
						lua,
						tableId: 'privateAirship',
						sourceKey: filename,
						buffers: [buffer],
						charpage: 'default',
						parserVersion: MAP_LUA_PARSER_VERSION,
						parse: async () => {
							console.log('Loading file "' + filename + '"...');
							const startable = [];
							const endable = [];
							const needItems = [];
							const ctx = lua.ctx;
							ctx.InsertStartableMap = mapName => {
								startable.push(userStringDecoder.decode(mapName));
								return 1;
							};
							ctx.InsertEndableMap = mapName => {
								endable.push(userStringDecoder.decode(mapName));
								return 1;
							};
							ctx.InsertNeedItem = itemId => {
								needItems.push(itemId);
								return 1;
							};
							try {
								lua.mountFile(filename, buffer);
								await lua.doFile(filename);
								lua.doStringSync('main()');
							} finally {
								lua.unmountFile(filename);
							}
							return { startable, endable, needItems };
						}
					});

					if (fromCache) {
						console.log('Loaded "' + filename + '" from parsed cache.');
					}

					PrivateAirship.reset();
					if (parsedAirship) {
						for (let i = 0; i < parsedAirship.startable.length; ++i) {
							PrivateAirship.addStartableMap(parsedAirship.startable[i]);
						}
						for (let i = 0; i < parsedAirship.endable.length; ++i) {
							PrivateAirship.addEndableMap(parsedAirship.endable[i]);
						}
						for (let i = 0; i < parsedAirship.needItems.length; ++i) {
							PrivateAirship.addNeedItem(parsedAirship.needItems[i]);
						}
					}
					success = PrivateAirship.isLoaded();
				} catch (error) {
					console.error('[loadPrivateAirship] Error: ', error);
					PrivateAirship.reset();
				} finally {
					onEnd(success);
				}
			},
			() => onEnd(false)
		);
	}
	return { loadWorldMapInfo, loadTownInfoFile, loadPrivateAirship };
}
