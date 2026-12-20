import Client from 'Core/Client.js';
import TextEncoding from 'Utils/CodepageManager.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import MapInfo from 'DB/Map/MapTable.js';
import TownInfo from 'DB/TownInfo.js';

export const MapTable = {};
export const mapState = { mapalias: {} };
export const LoadedMapInfo = {};
export const LoadedTownInfo = {};
const mapNames = new WeakMap();
const loadedDisplayNames = new Set();
const builtInDisplayNames = new Map(Object.entries(MapInfo).map(([key, info]) => [key, info.displayName]));

export function getMapInfoEntry(mapname) {
	if (Object.prototype.hasOwnProperty.call(LoadedMapInfo, mapname)) {
		return LoadedMapInfo[mapname];
	}
	return MapInfo[mapname] || null;
}

export function resetLoadedMapNames() {
	loadedDisplayNames.clear();
	for (const key of Object.keys(LoadedMapInfo)) {
		delete LoadedMapInfo[key];
	}
}

export function mergeLoadedTownInfo(parsedTowns) {
	if (parsedTowns && typeof parsedTowns === 'object') {
		Object.assign(LoadedTownInfo, parsedTowns);
	}
}

export function resetLoadedTownInfo() {
	for (const key of Object.keys(LoadedTownInfo)) {
		delete LoadedTownInfo[key];
	}
}

function ensureMap(key) {
	return MapTable[key] || (MapTable[key] = {});
}

function attachMapName(key, map) {
	if (mapNames.has(map)) return;
	const state = { legacyName: map.name };
	mapNames.set(map, state);
	Object.defineProperty(map, 'name', {
		enumerable: true,
		configurable: true,
		get() {
			return (
				(loadedDisplayNames.has(key) && LoadedMapInfo[key] && LoadedMapInfo[key].displayName) ||
				state.legacyName ||
				builtInDisplayNames.get(key)
			);
		},
		set(value) {
			if (loadedDisplayNames.has(key) && LoadedMapInfo[key] && LoadedMapInfo[key].displayName)
				LoadedMapInfo[key].displayName = value;
			else state.legacyName = value;
		}
	});
}

export function setLegacyMapMusic(_index, key, value) {
	ensureMap(key).mp3 = value;
}

export function setLegacyMapName(_index, key, value) {
	const map = ensureMap(key);
	attachMapName(key, map);
	mapNames.get(map).legacyName = value;
}

export function createMapDatabase(DB, getUserCharpage) {
	const userStringDecoder = TextEncoding;
	const resolveUserCharpage = typeof getUserCharpage === 'function' ? getUserCharpage : () => getUserCharpage;
	function setMapAlias(_index, key, value) {
		DB.mapalias[key] = value;
	}
	function loadMapTbl(filename, callback, onEnd) {
		const instance = lua;
		const loadPromise = new Promise((resolve, reject) => {
			Client.loadFile(filename, resolve, reject);
		});

		loadPromise
			.then(async file => {
				let success = false;
				try {
					await ParsedTableCache.runSerializedForLuaVm(instance, async () => {
						let mounted = false;
						try {
							console.log('Loading file "' + filename + '"...');
							// check if file is ArrayBuffer and convert to Uint8Array if necessary
							const buffer = file instanceof ArrayBuffer ? new Uint8Array(file) : file;

							// get context, a proxy. It will be used to interact with lua conveniently
							const ctx = instance.ctx;
							const userCharpage = resolveUserCharpage();

							// create mapInfo required functions in context
							const parsedMapInfo = {};
							const parsedDisplayNames = new Set();

							function ensureParsedMapInfo(decodedName) {
								if (parsedMapInfo[decodedName]) {
									return parsedMapInfo[decodedName];
								}
								const existing = getMapInfoEntry(decodedName);
								if (!existing) {
									return null;
								}
								parsedMapInfo[decodedName] = {
									...existing,
									signName: existing.signName
										? { ...existing.signName }
										: {
												subTitle: null,
												mainTitle: null
											}
								};
								return parsedMapInfo[decodedName];
							}

							ctx.AddMapDisplayName = (name, displayName, notify_enter) => {
								const decoded_name = userStringDecoder.decode(name);
								parsedMapInfo[decoded_name] = {
									displayName: userStringDecoder.decode(displayName, userCharpage),
									notifyEnter: notify_enter,
									signName: {
										subTitle: null,
										mainTitle: null
									},
									backgroundBmp: null
								};
								parsedDisplayNames.add(decoded_name);

								return 1;
							};

							ctx.AddMapSignName = (name, subTitle, mainTitle) => {
								const decoded_name = userStringDecoder.decode(name);
								const entry = ensureParsedMapInfo(decoded_name);
								if (entry) {
									const decoded_subTitle =
										subTitle && subTitle.length > 1
											? userStringDecoder.decode(subTitle, userCharpage)
											: null;
									const decoded_mainTitle =
										mainTitle && mainTitle.length > 1
											? userStringDecoder.decode(mainTitle, userCharpage)
											: null;
									entry.signName = {
										subTitle: decoded_subTitle,
										mainTitle: decoded_mainTitle
									};
								}
								return 1;
							};

							ctx.AddMapBackgroundBmp = (name, backgroundBmp) => {
								const decoded_name = userStringDecoder.decode(name);
								const entry = ensureParsedMapInfo(decoded_name);
								if (entry) {
									entry.backgroundBmp = backgroundBmp
										? userStringDecoder.decode(backgroundBmp)
										: 'field';
								}
								return 1;
							};

							// mount file
							instance.mountFile(filename, buffer);
							mounted = true;

							// execute file
							await instance.doFile(filename);

							// execute main function
							instance.doStringSync('main()');
							for (const [key, info] of Object.entries(parsedMapInfo)) {
								LoadedMapInfo[key] = info;
							}
							for (const key of parsedDisplayNames) {
								loadedDisplayNames.add(key);
							}
							updateMapTable();
							success = true;
						} finally {
							// release file from memmory
							if (mounted) {
								try {
									instance.unmountFile(filename);
								} catch (_err) {
									// Ignore cleanup errors so original Lua error is never masked
								}
							}
						}
					});
				} catch (error) {
					console.error('[loadMapTbl] Error: ', error);
				} finally {
					// call onEnd
					onEnd(success);
				}
			})
			.catch(error => {
				onEnd(false);
			});
	}

	function parseFogEntry(index, key, near, far, color, factor) {
		const int_color = parseInt(color, 16);
		const map = ensureMap(key);

		map.fog = {
			near: parseFloat(near),
			far: parseFloat(far),
			color: [
				(255 & (int_color >> 16)) / 255.0,
				(255 & (int_color >> 8)) / 255.0,
				(255 & (int_color >> 0)) / 255.0
			],
			// the colour's alpha byte: how much of it the background takes (as the client blends it)
			alpha: (255 & (int_color >>> 24)) / 255.0,
			factor: parseFloat(factor)
		};
	}

	function parseIndoorEntry(index, key) {
		key = key.replace('.gat', '.rsw');
		const map = ensureMap(key);
		map.indoor = true;
	}

	function updateMapTable() {
		for (const key of loadedDisplayNames) {
			const map = ensureMap(key);
			attachMapName(key, map);
		}
	}
	class MapDatabase {
		static getTownInfo(mapname) {
			if (Object.prototype.hasOwnProperty.call(LoadedTownInfo, mapname)) {
				return LoadedTownInfo[mapname];
			}
			return TownInfo[mapname] || null;
		}
		static getMap(mapname) {
			const map = mapname.replace('.gat', '.rsw');
			const entry = MapTable[map];
			if (entry && ('name' in entry || loadedDisplayNames.has(map) || builtInDisplayNames.has(map)))
				attachMapName(map, entry);
			return entry || null;
		}

		static getMapName(mapname, defaultName) {
			if (!mapname) {
				return typeof defaultName === 'undefined' ? DB.getMessage(187) : defaultName;
			}
			const map = mapname.replace('.gat', '.rsw');
			const entry = MapTable[map];
			if (entry && ('name' in entry || loadedDisplayNames.has(map) || builtInDisplayNames.has(map)))
				attachMapName(map, entry);
			const name = (entry && entry.name) || builtInDisplayNames.get(map);
			if (!name) {
				return typeof defaultName === 'undefined' ? DB.getMessage(187) : defaultName;
			}

			return name;
		}

		static getMapInfo(mapname) {
			return getMapInfoEntry(mapname);
		}

		static isIndoor(mapname) {
			if (mapname === undefined) {
				return -1;
			}
			let map;
			if (mapname.substring(mapname.length - 4, mapname.length) == '.gat') {
				map = mapname.replace('.gat', '.rsw');
			} else {
				map = mapname;
			}
			if (MapTable[map] === undefined) {
				return false;
			}
			return MapTable[map].indoor || false;
		}
	}
	return { MapDatabase, loadMapTbl, parseFogEntry, parseIndoorEntry, updateMapTable, setMapAlias };
}
