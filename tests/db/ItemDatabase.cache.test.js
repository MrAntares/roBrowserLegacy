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
});
