import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import CLua from 'Vendors/wasmoon-lua5.1.js';
import Configs from 'Core/Configs.js';
import Client from 'Core/Client.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import ResourceCache from 'Core/ResourceCache.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import { startLua, lua } from 'DB/Loaders/LuaRuntime.js';
import SC from 'DB/Status/StatusConst.js';
import StatusInfo from 'DB/Status/StatusInfo.js';
import { loadStateIconInfo } from 'DB/Status/StatusInfoLoader.js';
import { createMapDatabase } from 'DB/Map/MapDatabase.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

function makeBytes(str) {
	return new TextEncoder().encode(str);
}

function makeBomBytes(str) {
	const body = makeBytes(str);
	const out = new Uint8Array(body.length + 3);
	out[0] = 0xef;
	out[1] = 0xbb;
	out[2] = 0xbf;
	out.set(body, 3);
	return out;
}

describe('DB/Status/StatusInfoLoader real Wasmoon behavior', () => {
	let origIndexedDB;
	let origIDBKeyRange;
	let origClientLoadFile;

	beforeEach(async () => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		origClientLoadFile = Client.loadFile;

		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;
		ResourceCache.close();
		ParsedTableCache.enabled = true;
		Configs.set('parsedTableCache', true);
		Configs.set('remoteClient', 'http://localhost/remote/');
		Configs.set('cacheVersion', '');

		await startLua(async () => [await CLua.Lua.create({ customWasmUri: WASM_DATA_URI }), null, null, null, null]);
	});

	afterEach(() => {
		if (lua && typeof lua.close === 'function') {
			try {
				lua.close();
			} catch (_err) {
				// ignore close errors
			}
		}
		Client.loadFile = origClientLoadFile;
		LuaModuleLoader.clearCache();
		ResourceCache.close();
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		vi.restoreAllMocks();
	});

	it('does not mask Lua errors with ErrnoError when an earlier file fails before later files are mounted', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const files = new Map([
			['data/luafiles514/lua files/stateicon/efstids.lub', makeBytes('EFST_IDs = { EFST_TEST_ERR = 99801 }')],
			[
				'data/luafiles514/lua files/stateicon/stateiconimginfo.lub',
				makeBytes('error("synthetic stateiconimginfo boom")')
			],
			['data/luafiles514/lua files/stateicon/stateiconinfo.lub', makeBytes('StateIconList = {}')]
		]);

		Client.loadFile = (filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		};

		await new Promise(resolve => {
			loadStateIconInfo('data/luafiles514/lua files/stateicon', null, resolve, () => 'windows-1252');
		});

		expect(errorSpy).toHaveBeenCalledTimes(1);
		const [prefix, err] = errorSpy.mock.calls[0];
		expect(prefix).toBe('[loadStateIconInfo] Lua Error:');
		expect(String(err?.message || err)).toContain('synthetic stateiconimginfo boom');
		expect(String(err?.message || err)).not.toContain('No such file or directory');
		// Mounted files should be cleaned up from MEMFS
		expect(LuaModuleLoader.hasMemfsFile(lua, '/efstids.lub')).toBe(false);
		expect(LuaModuleLoader.hasMemfsFile(lua, '/stateiconimginfo.lub')).toBe(false);
		expect(LuaModuleLoader.hasMemfsFile(lua, '/stateiconinfo.lub')).toBe(false);
	});

	it('parses UTF-8 BOM Lua files and preserves EFST_IDs metatable fallback', async () => {
		const testId = 99802;
		const origScVal = SC.TEST_BOM_STATUS;
		const origStatus = StatusInfo[testId];

		const files = new Map([
			[
				'data/luafiles514/lua files/stateicon/efstids.lub',
				makeBomBytes(`
					local base = { EFST_TEST_BOM_STATUS = ${testId} }
					EFST_IDs = setmetatable({}, { __index = base })
				`)
			],
			[
				'data/luafiles514/lua files/stateicon/stateiconimginfo.lub',
				makeBomBytes(`
					PRIORITY_GOLD = 0
					StateIconImgList = {
						[PRIORITY_GOLD] = {
							[EFST_IDs.EFST_TEST_BOM_STATUS] = "bom_icon.tga",
							[EFST_IDs.EFST_DOES_NOT_EXIST] = "fallback_icon.tga"
						}
					}
				`)
			],
			[
				'data/luafiles514/lua files/stateicon/stateiconinfo.lub',
				makeBomBytes(`
					StateIconList = {
						[EFST_IDs.EFST_TEST_BOM_STATUS] = {
							haveTimeLimit = 1,
							posTimeLimitStr = 2,
							descript = {
								{ "BOM Status", { 255, 255, 0 } }
							}
						}
					}
				`)
			]
		]);

		Client.loadFile = (filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		};

		try {
			await new Promise(resolve => {
				loadStateIconInfo('data/luafiles514/lua files/stateicon', null, resolve, () => 'windows-1252');
			});

			expect(SC.TEST_BOM_STATUS).toBe(testId);
			expect(StatusInfo[testId]).toEqual({
				haveTimeLimit: 1,
				posTimeLimitStr: 2,
				icon: 'bom_icon.tga',
				iconPriority: 0,
				descript: [['BOM Status', 'rgb(255, 255, 0)']]
			});
		} finally {
			if (origScVal !== undefined) {
				SC.TEST_BOM_STATUS = origScVal;
			} else {
				delete SC.TEST_BOM_STATUS;
			}
			if (origStatus !== undefined) {
				StatusInfo[testId] = origStatus;
			} else {
				delete StatusInfo[testId];
			}
			delete StatusInfo[-1];
		}
	});

	it('serializes concurrent loadStateIconInfo and loadMapTbl execution on the shared Lua VM', async () => {
		const testId = 99803;
		const origScVal = SC.TEST_CONCURRENT_STATUS;
		const origStatus = StatusInfo[testId];
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const files = new Map([
			[
				'data/luafiles514/lua files/stateicon/efstids.lub',
				makeBytes(`EFST_IDs = { EFST_TEST_CONCURRENT_STATUS = ${testId} }`)
			],
			[
				'data/luafiles514/lua files/stateicon/stateiconimginfo.lub',
				makeBytes(`StateIconImgList = { [1] = { [EFST_IDs.EFST_TEST_CONCURRENT_STATUS] = "conc.tga" } }`)
			],
			[
				'data/luafiles514/lua files/stateicon/stateiconinfo.lub',
				makeBytes(`
					StateIconList = {
						[EFST_IDs.EFST_TEST_CONCURRENT_STATUS] = {
							haveTimeLimit = 0,
							posTimeLimitStr = 0,
							descript = { { "Concurrent OK" } }
						}
					}
				`)
			],
			[
				'System/mapInfo.lub',
				makeBytes(`
					function main()
						AddMapDisplayName("conc_test.rsw", "Concurrent Test Map", true)
						return true, "good"
					end
				`)
			]
		]);

		Client.loadFile = (filename, onLoad, onError) => {
			if (files.has(filename)) {
				setTimeout(() => onLoad(files.get(filename)), 0);
			} else if (onError) {
				setTimeout(() => onError(), 0);
			}
		};

		const mapDb = createMapDatabase({}, () => 'windows-1252');

		try {
			const [mapOk] = await Promise.all([
				new Promise(resolve => mapDb.loadMapTbl('System/mapInfo.lub', null, resolve)),
				new Promise(resolve =>
					loadStateIconInfo('data/luafiles514/lua files/stateicon', null, resolve, () => 'windows-1252')
				)
			]);

			expect(errorSpy).not.toHaveBeenCalled();
			expect(mapOk).toBe(true);
			expect(SC.TEST_CONCURRENT_STATUS).toBe(testId);
			expect(StatusInfo[testId]?.icon).toBe('conc.tga');
		} finally {
			if (origScVal !== undefined) {
				SC.TEST_CONCURRENT_STATUS = origScVal;
			} else {
				delete SC.TEST_CONCURRENT_STATUS;
			}
			if (origStatus !== undefined) {
				StatusInfo[testId] = origStatus;
			} else {
				delete StatusInfo[testId];
			}
		}
	});

	it('invalidates version-2 cached payloads so replaced EFST_IDs from stateiconimginfo.lub are extracted', async () => {
		const baseId = 99877;
		const addedId = 99878;
		const origBaseSc = SC.TEST_V2_BASE;
		const origAddedSc = SC.TEST_V2_REPLACED;
		const origBaseStatus = StatusInfo[baseId];
		const origAddedStatus = StatusInfo[addedId];

		const basePath = 'data/luafiles514/lua files/stateicon/';
		const efstBytes = makeBytes(`EFST_IDs = { EFST_TEST_V2_BASE = ${baseId} }`);
		const imgBytes = makeBytes(`
			EFST_IDs = {
				EFST_TEST_V2_BASE = ${baseId},
				EFST_TEST_V2_REPLACED = ${addedId}
			}
			StateIconImgList = {
				[1] = {
					[EFST_IDs.EFST_TEST_V2_BASE] = "base.tga",
					[EFST_IDs.EFST_TEST_V2_REPLACED] = "replaced.tga"
				}
			}
		`);
		const infoBytes = makeBytes(`
			StateIconList = {
				[EFST_IDs.EFST_TEST_V2_REPLACED] = {
					haveTimeLimit = 0,
					posTimeLimitStr = 0,
					descript = { { "Replaced ID Status" } }
				}
			}
		`);

		const sourceKeys = [basePath + 'efstids.lub', basePath + 'stateiconimginfo.lub', basePath + 'stateiconinfo.lub'];
		const buffers = [efstBytes, imgBytes, infoBytes];
		const hash = await ParsedTableCache.computeBytesHash(buffers);

		// Seed a stale parserVersion: 2 cache entry that omitted TEST_V2_REPLACED
		await ParsedTableCache.set({
			tableId: 'stateIconInfo',
			sourceKey: sourceKeys,
			charpage: 'windows-1252',
			hash,
			parserVersion: 2,
			payload: {
				scUpdates: { TEST_V2_BASE: baseId },
				statusUpdates: {
					[baseId]: { icon: 'base.tga', iconPriority: 1 }
				}
			}
		});

		const files = new Map([
			[sourceKeys[0], efstBytes],
			[sourceKeys[1], imgBytes],
			[sourceKeys[2], infoBytes]
		]);

		Client.loadFile = (filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		};

		try {
			await new Promise(resolve => {
				loadStateIconInfo(basePath, null, resolve, () => 'windows-1252');
			});
			await ParsedTableCache.flush();

			expect(SC.TEST_V2_BASE).toBe(baseId);
			expect(SC.TEST_V2_REPLACED).toBe(addedId);
			expect(StatusInfo[addedId]?.icon).toBe('replaced.tga');
			expect(StatusInfo[addedId]?.descript).toEqual([['Replaced ID Status', null]]);

			const updatedCache = await ParsedTableCache.get('stateIconInfo', sourceKeys, 'windows-1252');
			expect(updatedCache?.parserVersion).toBe(3);
			expect(updatedCache?.payload?.scUpdates?.TEST_V2_REPLACED).toBe(addedId);
		} finally {
			if (origBaseSc !== undefined) {
				SC.TEST_V2_BASE = origBaseSc;
			} else {
				delete SC.TEST_V2_BASE;
			}
			if (origAddedSc !== undefined) {
				SC.TEST_V2_REPLACED = origAddedSc;
			} else {
				delete SC.TEST_V2_REPLACED;
			}
			if (origBaseStatus !== undefined) {
				StatusInfo[baseId] = origBaseStatus;
			} else {
				delete StatusInfo[baseId];
			}
			if (origAddedStatus !== undefined) {
				StatusInfo[addedId] = origAddedStatus;
			} else {
				delete StatusInfo[addedId];
			}
		}
	});
});
