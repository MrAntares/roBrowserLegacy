import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const luaMocks = vi.hoisted(() => ({
	ctx: {},
	mountFile: vi.fn(),
	unmountFile: vi.fn(),
	doFile: vi.fn().mockResolvedValue(undefined),
	doStringSync: vi.fn()
}));

const clientMocks = vi.hoisted(() => ({
	loadFile: vi.fn()
}));

vi.mock('DB/Loaders/LuaRuntime.js', () => ({
	lua: luaMocks
}));

vi.mock('Core/Client.js', () => ({
	default: clientMocks
}));

import Configs from 'Core/Configs.js';
import ResourceCache from 'Core/ResourceCache.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import ItemTable from 'DB/Items/ItemTable.js';
import { createItemDatabase } from 'DB/Items/ItemDatabase.js';
import { tryLoadLuaAliases } from 'DB/Loaders/LuaAliases.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

function makeBytes(str) {
	const arr = new Uint8Array(str.length);
	for (let i = 0; i < str.length; ++i) {
		arr[i] = str.charCodeAt(i);
	}
	return arr;
}

function runLoadItemInfo(loadItemInfo, filename) {
	return new Promise(resolve => {
		loadItemInfo(filename, null, ok => resolve(ok));
	});
}

describe('DB/Items/ItemDatabase loadItemInfo parsed cache integration', () => {
	let origIndexedDB;
	let origIDBKeyRange;
	let itemDb;

	beforeEach(() => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;
		ResourceCache.close();
		ParsedTableCache.enabled = true;
		Configs.set('parsedTableCache', true);
		Configs.set('remoteClient', 'http://localhost/remote/');
		Configs.set('cacheVersion', '');

		luaMocks.ctx = {};
		luaMocks.mountFile.mockReset();
		luaMocks.unmountFile.mockReset();
		luaMocks.doFile.mockReset().mockResolvedValue(undefined);
		luaMocks.doStringSync.mockReset();
		clientMocks.loadFile.mockReset();

		itemDb = createItemDatabase({}, () => 'windows-1252', []);
		itemDb.resetItemData();
	});

	afterEach(() => {
		itemDb.resetItemData();
		LuaModuleLoader.resetConfig();
		Configs.set('luaSearchPaths', undefined);
		ResourceCache.close();
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		vi.restoreAllMocks();
	});

	it('parses itemInfo.lub via Lua on first load and skips Lua on subsequent loads with identical bytes', async () => {
		const rawV1 = makeBytes('itemInfo-lub-v1-bytes');

		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(rawV1);
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			luaMocks.ctx.AddItem(
				501,
				makeBytes('Red Potion'),
				makeBytes('red_potion'),
				makeBytes('Red Potion'),
				makeBytes('red_potion'),
				0,
				0
			);
			luaMocks.ctx.AddItemIdentifiedDesc(501, makeBytes('Heals HP.'));
			luaMocks.ctx.AddItemEffectInfo(501, 10);
		});

		const firstOk = await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		await ParsedTableCache.flush();

		expect(firstOk).toBe(true);
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Heals HP.']);
		expect(ItemTable[501].EffectID).toBe(10);

		// Simulate app reload / server switch reset
		itemDb.resetItemData();
		expect(ItemTable[501].identifiedDisplayName).toBeUndefined();

		const secondOk = await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		expect(secondOk).toBe(true);
		// Lua VM was NOT invoked a second time!
		expect(luaMocks.mountFile).toHaveBeenCalledTimes(1);
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Heals HP.']);
		expect(ItemTable[501].EffectID).toBe(10);
	});

	it('re-parses via Lua when itemInfo.lub bytes change', async () => {
		let currentBytes = makeBytes('itemInfo-v1');
		let currentName = 'Old Sword';

		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(currentBytes);
		});
		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			luaMocks.ctx.AddItem(
				1101,
				makeBytes(currentName),
				makeBytes('sword'),
				makeBytes(currentName),
				makeBytes('sword'),
				3,
				2
			);
			luaMocks.ctx.AddItemIdentifiedDesc(1101, makeBytes('A blade.'));
		});

		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		await ParsedTableCache.flush();
		expect(ItemTable[1101].identifiedDisplayName).toBe('Old Sword');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);

		// File updated on server
		itemDb.resetItemData();
		currentBytes = makeBytes('itemInfo-v2-updated');
		currentName = 'Updated Sword';

		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		await ParsedTableCache.flush();
		expect(ItemTable[1101].identifiedDisplayName).toBe('Updated Sword');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
	});

	it('preserves first-file-wins precedence across customItemInfo files on both cold and cached loads', async () => {
		const files = {
			'System/itemInfo_custom.lub': makeBytes('custom-bytes'),
			'System/itemInfo.lub': makeBytes('base-bytes')
		};

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			onLoad(files[filename]);
		});

		let activeFile = null;
		luaMocks.mountFile.mockImplementation(filename => {
			activeFile = filename;
		});
		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			if (activeFile === 'System/itemInfo_custom.lub') {
				luaMocks.ctx.AddItem(
					501,
					makeBytes('Custom Potion'),
					makeBytes('custom_pot'),
					makeBytes('Custom Potion'),
					makeBytes('custom_pot'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(501, makeBytes('Custom desc'));
			} else {
				luaMocks.ctx.AddItem(
					501,
					makeBytes('Base Potion'),
					makeBytes('base_pot'),
					makeBytes('Base Potion'),
					makeBytes('base_pot'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(501, makeBytes('Base desc'));
				luaMocks.ctx.AddItem(
					502,
					makeBytes('Orange Potion'),
					makeBytes('orange_pot'),
					makeBytes('Orange Potion'),
					makeBytes('orange_pot'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(502, makeBytes('Heals more HP'));
			}
		});

		// Cold run
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo_custom.lub');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Custom Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// Warm cached run
		itemDb.resetItemData();
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo_custom.lub');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');

		expect(ItemTable[501].identifiedDisplayName).toBe('Custom Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion');
		// Still only 2 Lua parses total
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
	});

	it('skips Lua parsing and caching when itemInfo buffer is empty', async () => {
		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(new Uint8Array(0));
		});

		const ok = await runLoadItemInfo(itemDb.loadItemInfo, 'System/empty.lub');
		await ParsedTableCache.flush();

		expect(ok).toBe(false);
		expect(luaMocks.doFile).not.toHaveBeenCalled();
		const stats = await ParsedTableCache.getStats('itemInfo');
		expect(stats.count).toBe(0);
	});

	it('fails without caching when Lua script raises missing tbl error so alias fallback can continue', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(makeBytes('-- file without tbl'));
		});
		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('main_item')) {
				expect(code).toContain('error("tbl not defined")');
				throw new Error('tbl not defined');
			}
		});

		const ok = await runLoadItemInfo(itemDb.loadItemInfo, 'System/itemInfo.lub');
		await ParsedTableCache.flush();

		expect(ok).toBe(false);
		expect(errorSpy).toHaveBeenCalled();
		const stats = await ParsedTableCache.getStats('itemInfo');
		expect(stats.count).toBe(0);
	});

	it('caches wrapper scripts with tracked Lua dependencies and invalidates on dependency-only updates', async () => {
		const wrapperBytes = makeBytes('tbl = require("System/itemRows.lua")');
		let depBytes = makeBytes('return { [7001] = { desc = "Old imported description" } }');
		let importedDesc = 'Old imported description';

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			if (filename === 'System/custom.lua') {
				onLoad(wrapperBytes);
			} else if (filename === 'System/itemRows.lua') {
				onLoad(depBytes);
			}
		});
		luaMocks.doFile.mockImplementation(async () => {
			// Simulate LuaModuleLoader resolving and recording the required dependency
			LuaModuleLoader.recordDependency(luaMocks, 'System/itemRows.lua', depBytes);
		});
		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			luaMocks.ctx.AddItem(
				7001,
				makeBytes('Custom Item'),
				makeBytes('custom_item'),
				makeBytes('Custom Item'),
				makeBytes('custom_item'),
				0,
				0
			);
			luaMocks.ctx.AddItemIdentifiedDesc(7001, makeBytes(importedDesc));
		});

		// 1. Cold load -> executes Lua and caches result + tracked dependency hash
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();

		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
		expect(ItemTable[7001].identifiedDescriptionName).toEqual(['Old imported description']);
		expect((await ParsedTableCache.getStats('itemInfo')).count).toBe(1);

		// 2. Reload with identical wrapper AND identical dependency -> cache hit (skips Lua!)
		itemDb.resetItemData();
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
		expect(ItemTable[7001].identifiedDescriptionName).toEqual(['Old imported description']);

		// 3. Dependency-only update (wrapper bytes unchanged) -> invalidates cache and re-runs Lua
		itemDb.resetItemData();
		depBytes = makeBytes('return { [7001] = { desc = "Updated imported description" } }');
		importedDesc = 'Updated imported description';

		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();

		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
		expect(ItemTable[7001].identifiedDescriptionName).toEqual(['Updated imported description']);

		// 4. Subsequent reload with the updated dependency -> cache hit again!
		itemDb.resetItemData();
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
		expect(ItemTable[7001].identifiedDescriptionName).toEqual(['Updated imported description']);
	});

	it('invalidates cached itemInfo when luaSearchPaths prioritizes a new override or a missing optional import becomes available', async () => {
		const wrapperBytes = makeBytes('tbl = require("item_names")');
		const defaultBytes = makeBytes('return { [7002] = "Default Name" }');
		const overrideBytes = makeBytes('return { [7002] = "Override Name" }');
		let optionalOverrideBytes = null;
		let activeName = 'Default Name';

		Configs.set('luaSearchPaths', ['Default/?.lua']);
		LuaModuleLoader.resetConfig();

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/custom.lua') {
				onLoad(wrapperBytes);
			} else if (filename === 'Default/item_names.lua') {
				onLoad(defaultBytes);
			} else if (filename === 'Overrides/item_names.lua') {
				onLoad(overrideBytes);
			} else if (filename === 'Default/optional_override.lua' && optionalOverrideBytes) {
				onLoad(optionalOverrideBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async () => {
			const searchPaths = LuaModuleLoader.getSearchPaths();
			const winner = searchPaths[0].startsWith('Overrides/')
				? 'Overrides/item_names.lua'
				: 'Default/item_names.lua';
			LuaModuleLoader.recordLookup(luaMocks, {
				kind: 'module',
				target: 'item_names',
				resolvedPath: winner,
				bytes: winner.startsWith('Overrides/') ? overrideBytes : defaultBytes
			});
			LuaModuleLoader.recordLookup(luaMocks, {
				kind: 'module',
				target: 'optional_override',
				resolvedPath: optionalOverrideBytes ? 'Default/optional_override.lua' : null,
				bytes: optionalOverrideBytes
			});
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			luaMocks.ctx.AddItem(
				7002,
				makeBytes(activeName),
				makeBytes('res'),
				makeBytes(activeName),
				makeBytes('res'),
				0,
				0
			);
			luaMocks.ctx.AddItemIdentifiedDesc(7002, makeBytes('desc'));
		});

		// 1. Cold load -> resolves to Default/item_names.lua, optional_override missing
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
		expect(ItemTable[7002].identifiedDisplayName).toBe('Default Name');

		// 2. Previously missing optional import becomes available -> must invalidate cache!
		itemDb.resetItemData();
		optionalOverrideBytes = makeBytes('return { extra = true }');
		activeName = 'With Optional Override';
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
		expect(ItemTable[7002].identifiedDisplayName).toBe('With Optional Override');

		// 3. Operator prepends Overrides/?.lua to luaSearchPaths while Default/item_names.lua stays unchanged -> must invalidate!
		itemDb.resetItemData();
		Configs.set('luaSearchPaths', ['Overrides/?.lua', 'Default/?.lua']);
		activeName = 'Override Name';
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
		expect(ItemTable[7002].identifiedDisplayName).toBe('Override Name');
	});

	it('propagates shared package.loaded module provenance (including transitive deps) to subsequent scripts and skips caching unprovenanced modules', async () => {
		const script1Bytes = makeBytes('local n = require("names"); tbl = { [8001] = n[8001] }');
		const script2Bytes = makeBytes('local n = require("names"); tbl = { [8002] = n[8002] }');
		const script3Bytes = makeBytes('local x = require("preload_only"); tbl = { [8003] = x }');
		let namesBytes = makeBytes('local sub = require("subnames"); return { [8001] = "N1", [8002] = "N2" }');
		let subNamesBytes = makeBytes('return { suffix = "v1" }');
		let versionSuffix = 'v1';
		let activeScript = null;

		Configs.set('luaSearchPaths', ['./?.lua']);
		LuaModuleLoader.resetConfig();

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/custom1.lua') {
				onLoad(script1Bytes);
			} else if (filename === 'System/custom2.lua') {
				onLoad(script2Bytes);
			} else if (filename === 'System/custom3.lua') {
				onLoad(script3Bytes);
			} else if (filename === 'names.lua') {
				onLoad(namesBytes);
			} else if (filename === 'subnames.lua') {
				onLoad(subNamesBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.mountFile.mockImplementation(filename => {
			activeScript = filename;
		});

		luaMocks.doFile.mockImplementation(async () => {
			if (activeScript === 'System/custom1.lua') {
				// First script loads 'names' which transitively requires 'subnames'
				LuaModuleLoader.onRequireStart(luaMocks, 'names');
				LuaModuleLoader.recordLookup(luaMocks, {
					kind: 'module',
					target: 'names',
					resolvedPath: 'names.lua',
					bytes: namesBytes
				});
				LuaModuleLoader.onRequireStart(luaMocks, 'subnames');
				LuaModuleLoader.recordLookup(luaMocks, {
					kind: 'module',
					target: 'subnames',
					resolvedPath: 'subnames.lua',
					bytes: subNamesBytes
				});
				LuaModuleLoader.onRequireEnd(luaMocks, 'subnames', true);
				LuaModuleLoader.onRequireEnd(luaMocks, 'names', true);
			} else if (activeScript === 'System/custom2.lua') {
				// Second script gets 'names' directly from package.loaded (resolver never called!)
				LuaModuleLoader.onRequireCached(luaMocks, 'names');
			} else if (activeScript === 'System/custom3.lua') {
				// Third script requires an unprovenanced module
				LuaModuleLoader.onRequireCached(luaMocks, 'preload_only');
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item')) {
				return;
			}
			if (activeScript === 'System/custom1.lua') {
				luaMocks.ctx.AddItem(
					8001,
					makeBytes('Item1-' + versionSuffix),
					makeBytes('r1'),
					makeBytes('Item1-' + versionSuffix),
					makeBytes('r1'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(8001, makeBytes('d1'));
			} else if (activeScript === 'System/custom2.lua') {
				luaMocks.ctx.AddItem(
					8002,
					makeBytes('Item2-' + versionSuffix),
					makeBytes('r2'),
					makeBytes('Item2-' + versionSuffix),
					makeBytes('r2'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(8002, makeBytes('d2'));
			} else if (activeScript === 'System/custom3.lua') {
				luaMocks.ctx.AddItem(
					8003,
					makeBytes('PreloadItem'),
					makeBytes('r3'),
					makeBytes('PreloadItem'),
					makeBytes('r3'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(8003, makeBytes('d3'));
			}
		});

		// 1. Cold run for custom1, custom2, custom3
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom1.lua');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom2.lua');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom3.lua');
		await ParsedTableCache.flush();

		expect(ItemTable[8001].identifiedDisplayName).toBe('Item1-v1');
		expect(ItemTable[8002].identifiedDisplayName).toBe('Item2-v1');
		expect(ItemTable[8003].identifiedDisplayName).toBe('PreloadItem');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
		// custom1 and custom2 are cached; custom3 (unprovenanced) is NOT cached!
		expect((await ParsedTableCache.getStats('itemInfo')).count).toBe(2);

		// 2. Reload with unchanged files -> custom1 & custom2 hit cache; custom3 re-runs Lua
		itemDb.resetItemData();
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom1.lua');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom2.lua');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom3.lua');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(4);

		// 3. Update transitive dependency 'subnames.lua' -> BOTH custom1 AND custom2 must invalidate and re-parse!
		itemDb.resetItemData();
		subNamesBytes = makeBytes('return { suffix = "v2" }');
		versionSuffix = 'v2';
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom1.lua');
		await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom2.lua');
		await ParsedTableCache.flush();

		expect(luaMocks.doFile).toHaveBeenCalledTimes(6);
		expect(ItemTable[8001].identifiedDisplayName).toBe('Item1-v2');
		expect(ItemTable[8002].identifiedDisplayName).toBe('Item2-v2');
	});

	it('serializes concurrent Lua parses per VM so a parallel table load cannot clobber pending import tracking', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const wrapperBytes = makeBytes('tbl = require("System/itemRows.lua")');
		const weaponBytes = makeBytes('WeaponNameTable = { [1] = "_sword" }');
		let rowsBytes = makeBytes('return { [9101] = { name = "Concurrent v1" } }');
		let currentRowName = 'Concurrent v1';
		let weaponParseCount = 0;

		let releasePendingImport;
		let importStarted;
		const importStartedPromise = new Promise(resolve => {
			importStarted = resolve;
		});
		const pendingImportPromise = new Promise(resolve => {
			releasePendingImport = resolve;
		});
		let holdFirstImport = true;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/custom.lua') {
				onLoad(wrapperBytes);
			} else if (filename === 'System/itemRows.lua') {
				onLoad(rowsBytes);
			} else if (typeof onError === 'function') {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/custom.lua') {
				LuaModuleLoader.onRequireStart(luaMocks, 'System/itemRows.lua');
				if (holdFirstImport) {
					holdFirstImport = false;
					importStarted();
					await pendingImportPromise;
				}
				LuaModuleLoader.recordLookup(luaMocks, {
					kind: 'module',
					target: 'System/itemRows.lua',
					searchPath: null,
					resolvedPath: 'System/itemRows.lua',
					bytes: rowsBytes
				});
				LuaModuleLoader.onRequireEnd(luaMocks, 'System/itemRows.lua', true);
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('main_item()')) {
				luaMocks.ctx.AddItem(
					9101,
					makeBytes('Unknown'),
					makeBytes('res'),
					makeBytes(currentRowName),
					makeBytes('res'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(9101, makeBytes('desc'));
			}
		});

		const runWeaponTable = () =>
			ParsedTableCache.getOrParseLua({
				lua: luaMocks,
				tableId: 'weaponTable',
				sourceKey: 'datainfo/weapontable.lub',
				buffers: [weaponBytes],
				charpage: 'default',
				parserVersion: 1,
				parse: async () => {
					weaponParseCount++;
					return { 1: '_sword' };
				}
			});

		// 1. Start loadItemInfo and pause it while waiting on System/itemRows.lua
		const itemPromise = runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await importStartedPromise;

		// 2. Start a concurrent weaponTable parse on the SAME Lua VM while itemInfo's import is pending
		const weaponPromise = runWeaponTable();
		await Promise.resolve();
		await Promise.resolve();
		// weaponTable must wait for itemInfo's tracked parse to finish rather than clobbering its tracker
		expect(weaponParseCount).toBe(0);

		// 3. Release the pending import and await both startup loads
		releasePendingImport();
		const [itemOk, weaponRes] = await Promise.all([itemPromise, weaponPromise]);
		await ParsedTableCache.flush();

		expect(itemOk).toBe(true);
		expect(ItemTable[9101].identifiedDisplayName).toBe('Concurrent v1');
		expect(weaponRes.fromCache).toBe(false);
		expect(weaponParseCount).toBe(1);

		// 4. Change ONLY System/itemRows.lua while custom.lua and weapontable.lub stay unchanged
		itemDb.resetItemData();
		rowsBytes = makeBytes('return { [9101] = { name = "Concurrent v2" } }');
		currentRowName = 'Concurrent v2';

		const [itemReloadOk, weaponReloadRes] = await Promise.all([
			runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua'),
			runWeaponTable()
		]);
		await ParsedTableCache.flush();

		// itemInfo must invalidate and re-parse because its tracked dependency was preserved
		expect(itemReloadOk).toBe(true);
		expect(ItemTable[9101].identifiedDisplayName).toBe('Concurrent v2');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
		// weaponTable must remain a cache hit
		expect(weaponReloadRes.fromCache).toBe(true);
		expect(weaponParseCount).toBe(1);
	});

	it('preserves explicitly empty package.path ("") so an existing default candidate does not defeat cache reuse', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const customBytes = makeBytes('package.path = ""; pcall(require, "item_names"); tbl = { [9201] = {} }');
		const defaultCandidateBytes = makeBytes('return { name = "Default Template Name" }');

		Configs.set('luaSearchPaths', 'Default/?.lua');

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/custom.lua') {
				onLoad(customBytes);
			} else if (filename === 'Default/item_names.lua' || filename === 'item_names.lua') {
				onLoad(defaultCandidateBytes);
			} else if (typeof onError === 'function') {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/custom.lua') {
				LuaModuleLoader.onRequireStart(luaMocks, 'item_names');
				// Explicitly empty package.path disables template search -> resolves to missing (null)
				const res = LuaModuleLoader.resolveModuleSync(luaMocks, 'item_names', '');
				expect(res.found).toBe(false);
				expect(res.candidates).toEqual([]);
				LuaModuleLoader.onRequireEnd(luaMocks, 'item_names', false);
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('main_item()')) {
				luaMocks.ctx.AddItem(
					9201,
					makeBytes('Unknown'),
					makeBytes('res'),
					makeBytes('BuiltInFallbackName'),
					makeBytes('res'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(9201, makeBytes('desc'));
			}
		});

		// 1. Cold parse with package.path = '' while Default/item_names.lua exists
		const ok1 = await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		await ParsedTableCache.flush();
		expect(ok1).toBe(true);
		expect(ItemTable[9201].identifiedDisplayName).toBe('BuiltInFallbackName');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);

		// 2. Warm reload: must hit parsed cache even though Default/item_names.lua exists in default search paths
		itemDb.resetItemData();
		const ok2 = await runLoadItemInfo(itemDb.loadItemInfo, 'System/custom.lua');
		expect(ok2).toBe(true);
		expect(ItemTable[9201].identifiedDisplayName).toBe('BuiltInFallbackName');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
	});

	it('preserves shared Lua tbl state and first-file-wins precedence for augmenting customItemInfo lists on cold, warm, and uncached loads', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const baseBytes = makeBytes('tbl = { [501] = { identifiedDisplayName = "Red Potion" } }');
		let supplementBytes = makeBytes('tbl[502] = { identifiedDisplayName = "Orange Potion v1" }');
		let supplementName = 'Orange Potion v1';

		// Simulate Lua global `tbl` and `_roItemInfoProcessed` state across doStringSync / doFile calls
		let luaTbl = null;
		let luaProcessed = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/base.lub') {
				onLoad(baseBytes);
			} else if (filename === 'System/supplement.lub') {
				onLoad(supplementBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/base.lub') {
				luaTbl = {
					501: { name: 'Red Potion', desc: 'Base red potion' }
				};
			} else if (filename === 'System/supplement.lub') {
				// Augment existing `tbl` without recreating it — throws if `tbl` was cleared!
				if (!luaTbl) {
					throw new Error("attempt to index global 'tbl' (a nil value)");
				}
				luaTbl[501] = { name: 'Overwritten Red Potion', desc: 'Should not override' };
				luaTbl[502] = { name: supplementName, desc: 'Supplemental orange potion' };
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('tbl = nil')) {
				luaTbl = null;
				luaProcessed = code.includes('_roItemInfoProcessed = {}') ? new Set() : null;
				return;
			}
			if (code.includes('main_item()')) {
				if (!luaTbl) {
					throw new Error('tbl not defined');
				}
				for (const [id, entry] of Object.entries(luaTbl)) {
					if (luaProcessed.has(id)) {
						continue;
					}
					luaProcessed.add(id);
					luaMocks.ctx.AddItem(
						Number(id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						0,
						0
					);
					luaMocks.ctx.AddItemIdentifiedDesc(Number(id), makeBytes(entry.desc));
				}
			}
		});

		const runList = files =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(files, null, resolve);
			});

		// 1. Cold load: base creates tbl[501], supplement appends tbl[502] without recreating tbl
		await runList(['base.lub', 'supplement.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion v1');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// 2. Warm cached load: restores both items without running Lua again
		itemDb.resetItemData();
		await runList(['base.lub', 'supplement.lub']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion v1');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// 3. Updating only the supplemental file invalidates the combined cache entry and reparses both in order
		itemDb.resetItemData();
		supplementBytes = makeBytes('tbl[502] = { identifiedDisplayName = "Orange Potion v2" }');
		supplementName = 'Orange Potion v2';
		await runList(['base.lub', 'supplement.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion v2');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(4);

		// 4. With parsed caching disabled, augmenting second file still sees base `tbl`
		ParsedTableCache.enabled = false;
		itemDb.resetItemData();
		await runList(['base.lub', 'supplement.lub']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Red Potion');
		expect(ItemTable[502].identifiedDisplayName).toBe('Orange Potion v2');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(6);
	});

	it('resolves ItemReform recipe IDs even when ItemDBNameTbl cache read is held until ItemReformSystem arrives', async () => {
		const fakeDB = {};
		const itemDb = createItemDatabase(fakeDB, () => 'windows-1252', {});
		fakeDB.getItemIdfromBase = name => itemDb.ItemDatabase.getItemIdfromBase(name);
		fakeDB.getReformInfo = id => itemDb.ItemDatabase.getReformInfo(id);

		const nameTblBytes = makeBytes('ItemDBNameTbl = { Red_Potion = 501, Orange_Potion = 502, Jellopy = 909 }');
		const reformBytes = makeBytes('ReformInfo = { [1] = { BaseItem = "Red_Potion", ResultItem = "Orange_Potion" } }');

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'data/luafiles514/lua files/ItemDBNameTbl.lub') {
				onLoad(nameTblBytes);
			} else if (filename === 'data/luafiles514/lua files/ItemReform/ItemReformSystem.lub') {
				onLoad(reformBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('main_itemDBTable()')) {
				luaMocks.ctx.AddDBItemName(makeBytes('Red_Potion'), 501);
				luaMocks.ctx.AddDBItemName(makeBytes('Orange_Potion'), 502);
				luaMocks.ctx.AddDBItemName(makeBytes('Jellopy'), 909);
			} else if (code.includes('main_itemReform()')) {
				luaMocks.ctx.AddReformInfo(
					1,
					makeBytes('Red_Potion'),
					makeBytes('Orange_Potion'),
					0,
					0,
					0,
					0,
					0,
					makeBytes(''),
					0,
					0
				);
				luaMocks.ctx.ReformInfoAddMaterial(1, makeBytes('Jellopy'), 5);
			}
		});

		// 1. Prime parsed cache for ItemDBNameTbl.lub
		await new Promise(resolve => {
			itemDb.loadItemDBTable('data/luafiles514/lua files/ItemDBNameTbl.lub', null, resolve);
		});
		await ParsedTableCache.flush();
		itemDb.resetItemData();

		// 2. Hold ItemDBNameTbl's IndexedDB read until ItemReformSystem arrives and finishes
		let releaseNameCacheRead;
		const origGet = ParsedTableCache.get.bind(ParsedTableCache);
		const getSpy = vi.spyOn(ParsedTableCache, 'get').mockImplementation(async (...args) => {
			await new Promise(resolve => {
				releaseNameCacheRead = resolve;
			});
			return origGet(...args);
		});

		const nameDone = new Promise(resolve => {
			itemDb.loadItemDBTable('data/luafiles514/lua files/ItemDBNameTbl.lub', null, resolve);
		});
		// Wait a tick so loadItemDBTable enters ParsedTableCache.get and blocks on the held read
		await new Promise(r => setTimeout(r, 10));

		// Now ItemReformSystem arrives and finishes while ItemDBNameTbl is still waiting on IndexedDB
		await new Promise(resolve => {
			itemDb.loadItemReformFile('data/luafiles514/lua files/ItemReform/ItemReformSystem.lub', null, resolve);
		});

		// Release the held ItemDBNameTbl cache read and wait for it to complete
		releaseNameCacheRead();
		await nameDone;
		getSpy.mockRestore();

		const info = itemDb.ItemDatabase.getReformInfo(1);
		expect(info).not.toBeNull();
		expect(info.BaseItemId).toBe(501);
		expect(info.ResultItemId).toBe(502);
		expect(info.Materials[0].MaterialItemID).toBe(909);

		// 3. Also verify missing ItemDBNameTbl.lub still invokes onEnd so chained reform loading proceeds
		let missingCallbackFired = false;
		await new Promise(resolve => {
			itemDb.loadItemDBTable('data/luafiles514/lua files/MissingItemDBNameTbl.lub', null, () => {
				missingCallbackFired = true;
				resolve();
			});
		});
		expect(missingCallbackFired).toBe(true);
	});

	it('treats an empty default itemInfo alias as a miss so alias fallback continues without caching the empty file', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const incompleteBytes = makeBytes('tbl = { [501] = { identifiedDisplayName = "NoDesc" } }');
		const completeBytes = makeBytes('tbl = { [501] = { identifiedDisplayName = "Complete Red Potion" } }');
		let activeFile = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/itemInfo.lub') {
				onLoad(incompleteBytes);
			} else if (filename === 'System/itemInfo.lua') {
				onLoad(completeBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.mountFile.mockImplementation(filename => {
			activeFile = filename;
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (!code.includes('main_item()')) {
				return;
			}
			// System/itemInfo.lub has rows without identifiedDescriptionName -> emits 0 AddItem calls
			if (activeFile === 'System/itemInfo.lua') {
				luaMocks.ctx.AddItem(
					501,
					makeBytes('Red Potion'),
					makeBytes('red_potion'),
					makeBytes('Complete Red Potion'),
					makeBytes('red_potion'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(501, makeBytes('Restores HP.'));
			}
		});

		await new Promise(resolve => {
			tryLoadLuaAliases(itemDb.loadItemInfo, ['System/itemInfo.lub', 'System/itemInfo.lua'], null, resolve);
		});
		await ParsedTableCache.flush();

		// Alias fallback must have continued past the empty .lub and loaded the complete .lua
		expect(ItemTable[501].identifiedDisplayName).toBe('Complete Red Potion');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
		// Only System/itemInfo.lua should be cached (not the empty System/itemInfo.lub)
		expect((await ParsedTableCache.getStats('itemInfo')).count).toBe(1);

		// Reload: System/itemInfo.lub still misses without cache, System/itemInfo.lua hits cache
		itemDb.resetItemData();
		await new Promise(resolve => {
			tryLoadLuaAliases(itemDb.loadItemInfo, ['System/itemInfo.lub', 'System/itemInfo.lua'], null, resolve);
		});
		expect(ItemTable[501].identifiedDisplayName).toBe('Complete Red Potion');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
	});

	it('prevents a later customItemInfo script calling AddItem directly from overwriting earlier preferred items', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const preferredBytes = makeBytes('tbl = { [501] = { identifiedDisplayName = "Custom Potion" } }');
		const fallbackBytes = makeBytes('AddItem(501, "Base Potion"); AddItem(503, "Direct Fallback Item")');
		const failingBytes = makeBytes('AddItem(99504, "Partial Failing Item"); error("boom")');
		let luaTbl = null;
		let luaProcessed = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/preferred.lub') {
				onLoad(preferredBytes);
			} else if (filename === 'System/fallback.lub') {
				onLoad(fallbackBytes);
			} else if (filename === 'System/failing.lub') {
				onLoad(failingBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/preferred.lub') {
				luaTbl = {
					501: { name: 'Custom Potion', desc: 'Preferred description' }
				};
			} else if (filename === 'System/fallback.lub') {
				// Later script invokes bound callbacks directly for duplicate ID 501 and new ID 503
				luaMocks.ctx.AddItem(
					501,
					makeBytes('Base Potion'),
					makeBytes('base_res'),
					makeBytes('Base Potion'),
					makeBytes('base_res'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(501, makeBytes('Base description'));
				luaMocks.ctx.AddItem(
					503,
					makeBytes('Direct Fallback Item'),
					makeBytes('fb_res'),
					makeBytes('Direct Fallback Item'),
					makeBytes('fb_res'),
					0,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(503, makeBytes('Fallback direct description'));
			} else if (filename === 'System/failing.lub') {
				luaMocks.ctx.AddItem(
					99504,
					makeBytes('Partial Failing Item'),
					makeBytes('fail_res'),
					makeBytes('Partial Failing Item'),
					makeBytes('fail_res'),
					0,
					0
				);
				throw new Error('boom');
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('tbl = nil')) {
				luaTbl = null;
				luaProcessed = code.includes('_roItemInfoProcessed = {}') ? new Set() : null;
				return;
			}
			if (code.includes('main_item()')) {
				if (!luaTbl) {
					throw new Error('tbl not defined');
				}
				for (const [id, entry] of Object.entries(luaTbl)) {
					if (luaProcessed.has(id)) {
						continue;
					}
					luaProcessed.add(id);
					luaMocks.ctx.AddItem(
						Number(id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						0,
						0
					);
					luaMocks.ctx.AddItemIdentifiedDesc(Number(id), makeBytes(entry.desc));
				}
			}
		});

		const runList = files =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(files, null, resolve);
			});

		// Cold run
		await runList(['preferred.lub', 'fallback.lub', 'failing.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Custom Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Preferred description']);
		expect(ItemTable[503].identifiedDisplayName).toBe('Direct Fallback Item');
		expect(ItemTable[99504]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

		// Warm cached run preserves exact same precedence
		itemDb.resetItemData();
		await runList(['preferred.lub', 'fallback.lub', 'failing.lub']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Custom Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Preferred description']);
		expect(ItemTable[503].identifiedDisplayName).toBe('Direct Fallback Item');
		expect(ItemTable[99504]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
	});

	it('rolls back incomplete item registrations, processed IDs, and tbl mutations when a file fails mid-extraction so a valid fallback succeeds on cold and warm loads', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const malformedBytes = makeBytes('tbl = { [501] = { unidentifiedDescriptionName = nil, identifiedDescriptionName = { "x" } } }');
		const validFallbackBytes = makeBytes('tbl = { [501] = { unidentifiedDescriptionName = { "Unid" }, identifiedDescriptionName = { "Valid Fallback Desc" } } }');

		let luaTbl = null;
		let luaSavedTbl = null;
		let luaProcessed = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/malformed.lub') {
				onLoad(malformedBytes);
			} else if (filename === 'System/valid_fallback.lub') {
				onLoad(validFallbackBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/malformed.lub') {
				luaTbl = {
					501: {
						name: 'Malformed Potion',
						unidDesc: null, // missing array triggers pairs(nil) error after AddItem(501)
						idDesc: ['Malformed Desc']
					}
				};
			} else if (filename === 'System/valid_fallback.lub') {
				luaTbl = {
					...(luaTbl || {}),
					501: {
						name: 'Valid Fallback Potion',
						unidDesc: ['Unid Desc'],
						idDesc: ['Valid Fallback Desc']
					}
				};
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('_roSavedTblRef = nil') && code.includes('type(tbl) == "table"')) {
				luaSavedTbl = luaTbl ? { ...luaTbl } : null;
				return;
			}
			if (code.includes('tbl = _roSavedTblRef')) {
				luaTbl = luaSavedTbl;
				luaSavedTbl = null;
				return;
			}
			if (code.includes('tbl = nil')) {
				luaTbl = null;
				luaSavedTbl = null;
				luaProcessed = code.includes('_roItemInfoProcessed = {}') ? new Set() : null;
				return;
			}
			if (code.includes('main_item()')) {
				if (!luaTbl) {
					throw new Error('tbl not defined');
				}
				// Mirror MAIN_ITEM_LUA's staged _fileProcessed commit
				const fileProcessed = new Set();
				for (const [id, entry] of Object.entries(luaTbl)) {
					if (luaProcessed.has(id) || fileProcessed.has(id)) {
						continue;
					}
					if (!entry.idDesc || entry.idDesc.length === 0) {
						continue;
					}
					fileProcessed.add(id);
					luaMocks.ctx.AddItem(
						Number(id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						0,
						0
					);
					if (!Array.isArray(entry.unidDesc)) {
						throw new Error("bad argument #1 to 'pairs' (table expected, got nil)");
					}
					for (const line of entry.unidDesc) {
						luaMocks.ctx.AddItemUnidentifiedDesc(Number(id), makeBytes(line));
					}
					for (const line of entry.idDesc) {
						luaMocks.ctx.AddItemIdentifiedDesc(Number(id), makeBytes(line));
					}
				}
				for (const id of fileProcessed) {
					luaProcessed.add(id);
				}
			}
		});

		const runList = files =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(files, null, resolve);
			});

		// Cold run: malformed.lub fails mid-extraction -> rolled back -> valid_fallback.lub supplies complete item 501
		await runList(['malformed.lub', 'valid_fallback.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Valid Fallback Potion');
		expect(ItemTable[501].unidentifiedDescriptionName).toEqual(['Unid Desc']);
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Valid Fallback Desc']);
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// Warm cached run: restores the complete valid fallback item 501 without re-running Lua
		itemDb.resetItemData();
		await runList(['malformed.lub', 'valid_fallback.lub']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Valid Fallback Potion');
		expect(ItemTable[501].unidentifiedDescriptionName).toEqual(['Unid Desc']);
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Valid Fallback Desc']);
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);
	});

	it('skips metadata callback updates to earlier committed items without aborting unrelated items or mutating earlier items on failure', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const baseBytes = makeBytes('tbl = { [90001] = { identifiedDisplayName = "Base 90001" } }');
		const supplementBytes = makeBytes('AddItemIdentifiedDesc(90001, "Extra"); tbl[90002] = { ... }');
		const failingSuppBytes = makeBytes('AddItemIdentifiedDesc(90001, "FailExtra"); AddItem(90003, ...); error("fail")');

		let luaTbl = null;
		let luaSavedTbl = null;
		let luaProcessed = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/base90k.lub') {
				onLoad(baseBytes);
			} else if (filename === 'System/supp90k.lub') {
				onLoad(supplementBytes);
			} else if (filename === 'System/fail_supp90k.lub') {
				onLoad(failingSuppBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/base90k.lub') {
				luaTbl = {
					90001: {
						name: 'Base 90001',
						unidDesc: ['Base Unid 90001'],
						idDesc: ['Base Desc 90001']
					}
				};
			} else if (filename === 'System/supp90k.lub') {
				// Metadata callbacks targeting already-committed item 90001 must not throw or mutate 90001
				luaMocks.ctx.AddItemUnidentifiedDesc(90001, makeBytes('Supplement Unid'));
				luaMocks.ctx.AddItemIdentifiedDesc(90001, makeBytes('Supplement Desc'));
				luaMocks.ctx.AddItemEffectInfo(90001, 777);
				luaMocks.ctx.AddItemIsCostume(90001, true);
				luaMocks.ctx.AddItemPackageID(90001, 42);
				// Unrelated item 90002 in the same supplement must still load
				luaTbl[90002] = {
					name: 'Supplement 90002',
					unidDesc: ['Unid 90002'],
					idDesc: ['Desc 90002']
				};
			} else if (filename === 'System/fail_supp90k.lub') {
				luaMocks.ctx.AddItemIdentifiedDesc(90001, makeBytes('Failing Desc'));
				luaMocks.ctx.AddItem(
					90003,
					makeBytes('Failed 90003'),
					makeBytes('res_90003'),
					makeBytes('Failed 90003'),
					makeBytes('res_90003'),
					0,
					0
				);
				throw new Error('supplement boom');
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('_roSavedTblRef = nil') && code.includes('type(tbl) == "table"')) {
				luaSavedTbl = luaTbl ? { ...luaTbl } : null;
				return;
			}
			if (code.includes('tbl = _roSavedTblRef')) {
				luaTbl = luaSavedTbl;
				luaSavedTbl = null;
				return;
			}
			if (code.includes('tbl = nil')) {
				luaTbl = null;
				luaSavedTbl = null;
				luaProcessed = code.includes('_roItemInfoProcessed = {}') ? new Set() : null;
				return;
			}
			if (code.includes('main_item()')) {
				if (!luaTbl) {
					throw new Error('tbl not defined');
				}
				const fileProcessed = new Set();
				for (const [id, entry] of Object.entries(luaTbl)) {
					if (luaProcessed.has(id) || fileProcessed.has(id)) {
						continue;
					}
					fileProcessed.add(id);
					luaMocks.ctx.AddItem(
						Number(id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						0,
						0
					);
					for (const line of entry.unidDesc) {
						luaMocks.ctx.AddItemUnidentifiedDesc(Number(id), makeBytes(line));
					}
					for (const line of entry.idDesc) {
						luaMocks.ctx.AddItemIdentifiedDesc(Number(id), makeBytes(line));
					}
				}
				for (const id of fileProcessed) {
					luaProcessed.add(id);
				}
			}
		});

		const runList = files =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(files, null, resolve);
			});

		// Cold run
		await runList(['base90k.lub', 'supp90k.lub', 'fail_supp90k.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[90001].identifiedDisplayName).toBe('Base 90001');
		expect(ItemTable[90001].unidentifiedDescriptionName).toEqual(['Base Unid 90001']);
		expect(ItemTable[90001].identifiedDescriptionName).toEqual(['Base Desc 90001']);
		expect(ItemTable[90001].EffectID).toBeNull();
		expect(ItemTable[90001].costume).toBeNull();
		expect(ItemTable[90001].PackageID).toBeNull();
		expect(ItemTable[90002].identifiedDisplayName).toBe('Supplement 90002');
		expect(ItemTable[90002].identifiedDescriptionName).toEqual(['Desc 90002']);
		expect(ItemTable[90003]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

		// Warm cached run
		itemDb.resetItemData();
		await runList(['base90k.lub', 'supp90k.lub', 'fail_supp90k.lub']);

		expect(ItemTable[90001].identifiedDescriptionName).toEqual(['Base Desc 90001']);
		expect(ItemTable[90002].identifiedDisplayName).toBe('Supplement 90002');
		expect(ItemTable[90003]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
	});

	it('commits direct AddItem registrations when a custom script has no tbl, followed by a table-based fallback, while rolling back genuine extraction errors', async () => {
		const itemDb = createItemDatabase({}, () => 'windows-1252', {});
		const directFirstBytes = makeBytes('AddItem(90001, "Direct Custom Item"); AddItemIdentifiedDesc(90001, "Direct Desc")');
		const tableFallbackBytes = makeBytes('tbl = { [90001] = { ... }, [90002] = { ... } }');
		const badExtractBytes = makeBytes('AddItem(90003, "Rolled Back"); tbl = { [90004] = { unidentifiedDescriptionName = nil } }');

		let luaTbl = null;
		let luaSavedTbl = null;
		let luaProcessed = null;

		clientMocks.loadFile.mockImplementation((filename, onLoad, onError) => {
			if (filename === 'System/direct_first.lub') {
				onLoad(directFirstBytes);
			} else if (filename === 'System/table_fallback.lub') {
				onLoad(tableFallbackBytes);
			} else if (filename === 'System/direct_with_bad_tbl.lub') {
				onLoad(badExtractBytes);
			} else if (onError) {
				onError();
			}
		});

		luaMocks.doFile.mockImplementation(async filename => {
			if (filename === 'System/direct_first.lub') {
				// Direct callback registration without setting tbl
				luaMocks.ctx.AddItem(
					90001,
					makeBytes('Direct Custom Item'),
					makeBytes('direct_res'),
					makeBytes('Direct Custom Item'),
					makeBytes('direct_res'),
					1,
					0
				);
				luaMocks.ctx.AddItemIdentifiedDesc(90001, makeBytes('Direct Desc'));
			} else if (filename === 'System/table_fallback.lub') {
				luaTbl = {
					90001: {
						name: 'Fallback 90001 Should Not Win',
						unidDesc: ['Fallback Unid'],
						idDesc: ['Fallback Desc']
					},
					90002: {
						name: 'Table Fallback Item',
						unidDesc: ['Unid 90002'],
						idDesc: ['Table Desc 90002']
					}
				};
			} else if (filename === 'System/direct_with_bad_tbl.lub') {
				luaMocks.ctx.AddItem(
					90003,
					makeBytes('Rolled Back Direct'),
					makeBytes('rb_res'),
					makeBytes('Rolled Back Direct'),
					makeBytes('rb_res'),
					0,
					0
				);
				luaTbl = {
					90004: {
						name: 'Bad Extract Row',
						unidDesc: null,
						idDesc: ['Will throw on pairs(nil)']
					}
				};
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('_roSavedTblRef = nil') && code.includes('type(tbl) == "table"')) {
				luaSavedTbl = luaTbl ? { ...luaTbl } : null;
				return;
			}
			if (code.includes('tbl = _roSavedTblRef')) {
				luaTbl = luaSavedTbl;
				luaSavedTbl = null;
				return;
			}
			if (code.includes('tbl = nil')) {
				luaTbl = null;
				luaSavedTbl = null;
				luaProcessed = code.includes('_roItemInfoProcessed = {}') ? new Set() : null;
				return;
			}
			const markMatches = code.matchAll(/_roItemInfoProcessed\[(\d+)\]\s*=\s*true/g);
			for (const m of markMatches) {
				if (luaProcessed) {
					luaProcessed.add(m[1]);
				}
			}
			if (code.includes('main_item()')) {
				if (!luaTbl) {
					if (code.includes('return true, "direct"')) {
						return;
					}
					throw new Error('tbl not defined');
				}
				const fileProcessed = new Set();
				for (const [id, entry] of Object.entries(luaTbl)) {
					if (luaProcessed.has(id) || fileProcessed.has(id)) {
						continue;
					}
					fileProcessed.add(id);
					luaMocks.ctx.AddItem(
						Number(id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						makeBytes(entry.name),
						makeBytes('res_' + id),
						0,
						0
					);
					if (!Array.isArray(entry.unidDesc)) {
						throw new Error("bad argument #1 to 'pairs' (table expected, got nil)");
					}
					for (const line of entry.unidDesc) {
						luaMocks.ctx.AddItemUnidentifiedDesc(Number(id), makeBytes(line));
					}
					for (const line of entry.idDesc) {
						luaMocks.ctx.AddItemIdentifiedDesc(Number(id), makeBytes(line));
					}
				}
				for (const id of fileProcessed) {
					luaProcessed.add(id);
				}
			}
		});

		const runList = files =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(files, null, resolve);
			});

		// Cold run
		await runList(['direct_first.lub', 'table_fallback.lub', 'direct_with_bad_tbl.lub']);
		await ParsedTableCache.flush();

		expect(ItemTable[90001].identifiedDisplayName).toBe('Direct Custom Item');
		expect(ItemTable[90001].identifiedDescriptionName).toEqual(['Direct Desc']);
		expect(ItemTable[90002].identifiedDisplayName).toBe('Table Fallback Item');
		expect(ItemTable[90002].identifiedDescriptionName).toEqual(['Table Desc 90002']);
		expect(ItemTable[90003]).toBeUndefined();
		expect(ItemTable[90004]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

		// Warm cached run
		itemDb.resetItemData();
		await runList(['direct_first.lub', 'table_fallback.lub', 'direct_with_bad_tbl.lub']);

		expect(ItemTable[90001].identifiedDisplayName).toBe('Direct Custom Item');
		expect(ItemTable[90001].identifiedDescriptionName).toEqual(['Direct Desc']);
		expect(ItemTable[90002].identifiedDisplayName).toBe('Table Fallback Item');
		expect(ItemTable[90003]).toBeUndefined();
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
	});
});
