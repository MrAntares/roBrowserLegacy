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
import ItemTable from 'DB/Items/ItemTable.js';
import { createItemDatabase } from 'DB/Items/ItemDatabase.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

function makeBytes(str) {
	return new TextEncoder().encode(str);
}

describe('DB/Items/ItemDatabase real Wasmoon customItemInfo rollback', () => {
	let origIndexedDB;
	let origIDBKeyRange;
	let origClientLoadFile;
	let itemDb;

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
		itemDb = createItemDatabase({}, () => 'windows-1252', {});
		itemDb.resetItemData();
	});

	afterEach(() => {
		if (itemDb) {
			itemDb.resetItemData();
		}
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

	it('preserves original tbl reference across failed-file rollback so captured Lua helpers still populate tbl on cold and warm loads', async () => {
		const files = new Map([
			[
				'System/base.lua',
				makeBytes(`
					tbl = {
						[99501] = {
							unidentifiedDisplayName = "Base Item",
							unidentifiedResourceName = "base_res",
							unidentifiedDescriptionName = { "Base Unid" },
							identifiedDisplayName = "Base Item",
							identifiedResourceName = "base_res",
							identifiedDescriptionName = { "Base Desc" },
							slotCount = 0,
							ClassNum = 0
						}
					}
					local items = tbl
					function add_custom_item(id, row)
						items[id] = row
					end
				`)
			],
			[
				'System/failing_untouched.lua',
				makeBytes(`
					error("failed before touching tbl")
				`)
			],
			[
				'System/failing_mutated.lua',
				makeBytes(`
					tbl[99502] = {
						unidentifiedDisplayName = "Broken Item",
						unidentifiedResourceName = "bad_res",
						unidentifiedDescriptionName = nil,
						identifiedDisplayName = "Broken Item",
						identifiedResourceName = "bad_res",
						identifiedDescriptionName = { "Triggers pairs(nil) in main_item" },
						slotCount = 0,
						ClassNum = 0
					}
				`)
			],
			[
				'System/supplement_helper.lua',
				makeBytes(`
					add_custom_item(99503, {
						unidentifiedDisplayName = "Helper Item",
						unidentifiedResourceName = "helper_res",
						unidentifiedDescriptionName = { "Helper Unid" },
						identifiedDisplayName = "Helper Item",
						identifiedResourceName = "helper_res",
						identifiedDescriptionName = { "Helper Desc" },
						slotCount = 1,
						ClassNum = 0
					})
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// 1. Cold run: base defines tbl + helper capturing `local items = tbl`;
		// two failing files roll back in place without breaking `items == tbl`;
		// final file adds 99503 via `add_custom_item` and extraction sees it.
		await runList(['base.lua', 'failing_untouched.lua', 'failing_mutated.lua', 'supplement_helper.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[99501].identifiedDisplayName).toBe('Base Item');
		expect(ItemTable[99502]).toBeUndefined();
		expect(ItemTable[99503].identifiedDisplayName).toBe('Helper Item');
		expect(ItemTable[99503].identifiedDescriptionName).toEqual(['Helper Desc']);
		expect(ItemTable[99503].slotCount).toBe(1);
		expect(doFileSpy).toHaveBeenCalledTimes(4);

		// 2. Warm cached run: restores 99501 and 99503 without executing Lua again
		itemDb.resetItemData();
		await runList(['base.lua', 'failing_untouched.lua', 'failing_mutated.lua', 'supplement_helper.lua']);

		expect(ItemTable[99501].identifiedDisplayName).toBe('Base Item');
		expect(ItemTable[99502]).toBeUndefined();
		expect(ItemTable[99503].identifiedDisplayName).toBe('Helper Item');
		expect(ItemTable[99503].identifiedDescriptionName).toEqual(['Helper Desc']);
		expect(doFileSpy).toHaveBeenCalledTimes(4);
	});

	it('routes saved AddItem and description callbacks to the active file staging map without mutating committed items', async () => {
		const files = new Map([
			[
				'System/base_saved_cb.lua',
				makeBytes(`
					local savedAdd = AddItem
					local savedAddDesc = AddItemIdentifiedDesc
					function register_via_saved(id, name, desc)
						savedAdd(id, name, "res_" .. id, name, "res_" .. id, 0, 0)
						savedAddDesc(id, desc)
					end
					function append_desc_via_saved(id, line)
						savedAddDesc(id, line)
					end
					register_via_saved(99601, "Base Saved Item", "Base Desc")
				`)
			],
			[
				'System/extras_saved_cb.lua',
				makeBytes(`
					append_desc_via_saved(99601, "Extra Should Not Mutate Base")
					register_via_saved(99602, "Extras Saved Item", "Extras Desc")
				`)
			],
			[
				'System/failing_saved_cb.lua',
				makeBytes(`
					append_desc_via_saved(99601, "Failing Should Not Mutate Base")
					register_via_saved(99603, "Rolled Back Item", "Rolled Back Desc")
					error("failing after saved callback calls")
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// 1. Cold run
		await runList(['base_saved_cb.lua', 'extras_saved_cb.lua', 'failing_saved_cb.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[99601].identifiedDisplayName).toBe('Base Saved Item');
		expect(ItemTable[99601].identifiedDescriptionName).toEqual(['Base Desc']);
		expect(ItemTable[99602].identifiedDisplayName).toBe('Extras Saved Item');
		expect(ItemTable[99602].identifiedDescriptionName).toEqual(['Extras Desc']);
		expect(ItemTable[99603]).toBeUndefined();
		expect(doFileSpy).toHaveBeenCalledTimes(3);

		// 2. Warm cached run
		itemDb.resetItemData();
		await runList(['base_saved_cb.lua', 'extras_saved_cb.lua', 'failing_saved_cb.lua']);

		expect(ItemTable[99601].identifiedDisplayName).toBe('Base Saved Item');
		expect(ItemTable[99601].identifiedDescriptionName).toEqual(['Base Desc']);
		expect(ItemTable[99602].identifiedDisplayName).toBe('Extras Saved Item');
		expect(ItemTable[99602].identifiedDescriptionName).toEqual(['Extras Desc']);
		expect(ItemTable[99603]).toBeUndefined();
		expect(doFileSpy).toHaveBeenCalledTimes(3);
	});

	it('commits a callback-only first custom file without tbl and preserves its precedence over a table-based fallback', async () => {
		const files = new Map([
			[
				'System/preferred_cb_only.lua',
				makeBytes(`
					AddItem(501, "Preferred Potion", "pref_res", "Preferred Potion", "pref_res", 0, 0)
					AddItemIdentifiedDesc(501, "Preferred Desc")
				`)
			],
			[
				'System/base_tbl_fallback.lua',
				makeBytes(`
					tbl = {
						[501] = {
							unidentifiedDisplayName = "Base Potion",
							unidentifiedResourceName = "base_res",
							unidentifiedDescriptionName = { "Base Unid" },
							identifiedDisplayName = "Base Potion",
							identifiedResourceName = "base_res",
							identifiedDescriptionName = { "Base Desc" },
							slotCount = 0,
							ClassNum = 0
						},
						[502] = {
							unidentifiedDisplayName = "Base Orange",
							unidentifiedResourceName = "orange_res",
							unidentifiedDescriptionName = { "Orange Unid" },
							identifiedDisplayName = "Base Orange",
							identifiedResourceName = "orange_res",
							identifiedDescriptionName = { "Orange Desc" },
							slotCount = 0,
							ClassNum = 0
						}
					}
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// Cold load
		await runList(['preferred_cb_only.lua', 'base_tbl_fallback.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Preferred Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Preferred Desc']);
		expect(ItemTable[502].identifiedDisplayName).toBe('Base Orange');
		expect(ItemTable[502].identifiedDescriptionName).toEqual(['Orange Desc']);
		expect(doFileSpy).toHaveBeenCalledTimes(2);

		// Warm cached load
		itemDb.resetItemData();
		await runList(['preferred_cb_only.lua', 'base_tbl_fallback.lua']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Preferred Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Preferred Desc']);
		expect(ItemTable[502].identifiedDisplayName).toBe('Base Orange');
		expect(doFileSpy).toHaveBeenCalledTimes(2);
	});

	it('restores tbl metatable and uses raw rollback when a failing supplement installs a write hook on tbl', async () => {
		const files = new Map([
			[
				'System/base_mt.lua',
				makeBytes(`
					tbl = {
						[501] = {
							unidentifiedDisplayName = "Base 501",
							unidentifiedResourceName = "base_501",
							unidentifiedDescriptionName = { "Unid 501" },
							identifiedDisplayName = "Base 501",
							identifiedResourceName = "base_501",
							identifiedDescriptionName = { "Desc 501" },
							slotCount = 0,
							ClassNum = 0
						}
					}
					local items = tbl
					function add_mt_item(id, row)
						items[id] = row
					end
				`)
			],
			[
				'System/failing_hook.lua',
				makeBytes(`
					tbl[501] = nil
					setmetatable(tbl, {
						__metatable = "locked",
						__newindex = function()
							error("tbl writes blocked by failed hook")
						end
					})
					error("supplement failed after installing write hook")
				`)
			],
			[
				'System/fallback_after_hook.lua',
				makeBytes(`
					tbl[502] = {
						unidentifiedDisplayName = "Fallback 502",
						unidentifiedResourceName = "fb_502",
						unidentifiedDescriptionName = { "Unid 502" },
						identifiedDisplayName = "Fallback 502",
						identifiedResourceName = "fb_502",
						identifiedDescriptionName = { "Desc 502" },
						slotCount = 0,
						ClassNum = 0
					}
					add_mt_item(503, {
						unidentifiedDisplayName = "Helper 503",
						unidentifiedResourceName = "h_503",
						unidentifiedDescriptionName = { "Unid 503" },
						identifiedDisplayName = "Helper 503",
						identifiedResourceName = "h_503",
						identifiedDescriptionName = { "Desc 503" },
						slotCount = 0,
						ClassNum = 0
					})
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// Cold run: failing_hook deletes tbl[501], locks tbl with a __newindex hook, and fails;
		// rollback restores tbl[501] via rawset and removes the hook so fallback inserts 502 & 503.
		await runList(['base_mt.lua', 'failing_hook.lua', 'fallback_after_hook.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Base 501');
		expect(ItemTable[502].identifiedDisplayName).toBe('Fallback 502');
		expect(ItemTable[502].identifiedDescriptionName).toEqual(['Desc 502']);
		expect(ItemTable[503].identifiedDisplayName).toBe('Helper 503');
		expect(doFileSpy).toHaveBeenCalledTimes(3);

		// Warm cached run
		itemDb.resetItemData();
		await runList(['base_mt.lua', 'failing_hook.lua', 'fallback_after_hook.lua']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Base 501');
		expect(ItemTable[502].identifiedDisplayName).toBe('Fallback 502');
		expect(ItemTable[503].identifiedDisplayName).toBe('Helper 503');
		expect(doFileSpy).toHaveBeenCalledTimes(3);
	});

	it('restores standard callback globals before each file when an earlier script overrides AddItemIdentifiedDesc and fails', async () => {
		const files = new Map([
			[
				'System/override_and_fail.lua',
				makeBytes(`
					function AddItemIdentifiedDesc()
						error("poisoned AddItemIdentifiedDesc from failed script")
					end
					function AddItem()
						error("poisoned AddItem from failed script")
					end
					error("preferred script failed after overriding callbacks")
				`)
			],
			[
				'System/valid_potion_fallback.lua',
				makeBytes(`
					tbl = {
						[501] = {
							unidentifiedDisplayName = "Valid Fallback Potion",
							unidentifiedResourceName = "red_potion",
							unidentifiedDescriptionName = { "Fallback Unid" },
							identifiedDisplayName = "Valid Fallback Potion",
							identifiedResourceName = "red_potion",
							identifiedDescriptionName = { "Restores HP cleanly." },
							slotCount = 0,
							ClassNum = 0
						}
					}
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// Cold run: first script overrides AddItem / AddItemIdentifiedDesc and fails;
		// restoreCallbacks() restores standard globals before fallback runs.
		await runList(['override_and_fail.lua', 'valid_potion_fallback.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[501].identifiedDisplayName).toBe('Valid Fallback Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Restores HP cleanly.']);
		expect(doFileSpy).toHaveBeenCalledTimes(2);

		// Warm cached run
		itemDb.resetItemData();
		await runList(['override_and_fail.lua', 'valid_potion_fallback.lua']);

		expect(ItemTable[501].identifiedDisplayName).toBe('Valid Fallback Potion');
		expect(ItemTable[501].identifiedDescriptionName).toEqual(['Restores HP cleanly.']);
		expect(doFileSpy).toHaveBeenCalledTimes(2);
	});

	it('preserves callback wrappers installed by a successful script across later files even when an intervening script overrides and fails', async () => {
		const files = new Map([
			[
				'System/base_wrapper.lua',
				makeBytes(`
					local origAddIdentifiedDesc = AddItemIdentifiedDesc
					function AddItemIdentifiedDesc(itemId, line)
						return origAddIdentifiedDesc(itemId, "[Server] " .. line)
					end
					tbl = {
						[99701] = {
							unidentifiedDisplayName = "Wrapped Base",
							unidentifiedResourceName = "base_wrap",
							unidentifiedDescriptionName = { "Unid Base" },
							identifiedDisplayName = "Wrapped Base",
							identifiedResourceName = "base_wrap",
							identifiedDescriptionName = { "Base line" },
							slotCount = 0,
							ClassNum = 0
						}
					}
				`)
			],
			[
				'System/intervening_fail_override.lua',
				makeBytes(`
					function AddItemIdentifiedDesc()
						error("poisoned intervening override")
					end
					error("intervening file failed")
				`)
			],
			[
				'System/extra_uses_wrapper.lua',
				makeBytes(`
					tbl[99702] = {
						unidentifiedDisplayName = "Wrapped Extra",
						unidentifiedResourceName = "extra_wrap",
						unidentifiedDescriptionName = { "Unid Extra" },
						identifiedDisplayName = "Wrapped Extra",
						identifiedResourceName = "extra_wrap",
						identifiedDescriptionName = { "Extra line" },
						slotCount = 0,
						ClassNum = 0
					}
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// Cold run: base_wrapper installs a prefix wrapper, intervening_fail_override poisons it and fails
		// (rolling back to base_wrapper's wrapper), and extra_uses_wrapper gets the prefix.
		await runList(['base_wrapper.lua', 'intervening_fail_override.lua', 'extra_uses_wrapper.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[99701].identifiedDisplayName).toBe('Wrapped Base');
		expect(ItemTable[99701].identifiedDescriptionName).toEqual(['[Server] Base line']);
		expect(ItemTable[99702].identifiedDisplayName).toBe('Wrapped Extra');
		expect(ItemTable[99702].identifiedDescriptionName).toEqual(['[Server] Extra line']);
		expect(doFileSpy).toHaveBeenCalledTimes(3);

		// Warm cached run preserves both prefixed descriptions
		itemDb.resetItemData();
		await runList(['base_wrapper.lua', 'intervening_fail_override.lua', 'extra_uses_wrapper.lua']);

		expect(ItemTable[99701].identifiedDescriptionName).toEqual(['[Server] Base line']);
		expect(ItemTable[99702].identifiedDescriptionName).toEqual(['[Server] Extra line']);
		expect(doFileSpy).toHaveBeenCalledTimes(3);
	});

	it('reinstalls unset native callbacks before the next file when a successful callback-only script clears AddItemIdentifiedDesc', async () => {
		const files = new Map([
			[
				'System/cb_clears_global.lua',
				makeBytes(`
					AddItem(99801, "Direct Item", "direct_99801", "Direct Item", "direct_99801", 0, 0)
					AddItemIdentifiedDesc(99801, "Direct Item Desc")
					AddItemIdentifiedDesc = nil
				`)
			],
			[
				'System/tbl_after_clear.lua',
				makeBytes(`
					tbl = {
						[99802] = {
							unidentifiedDisplayName = "Fallback Table Item",
							unidentifiedResourceName = "fb_99802",
							unidentifiedDescriptionName = { "Unid 99802" },
							identifiedDisplayName = "Fallback Table Item",
							identifiedResourceName = "fb_99802",
							identifiedDescriptionName = { "Fallback Table Desc" },
							slotCount = 0,
							ClassNum = 0
						}
					}
				`)
			]
		]);

		Client.loadFile = vi.fn((filename, onLoad, onError) => {
			if (files.has(filename)) {
				onLoad(files.get(filename));
			} else if (onError) {
				onError();
			}
		});

		const runList = list =>
			new Promise(resolve => {
				itemDb.loadItemInfoList(list, null, resolve);
			});

		const doFileSpy = vi.spyOn(lua, 'doFile');

		// Cold run: cb_clears_global registers 99801 and clears AddItemIdentifiedDesc = nil;
		// native callback is reinstalled before tbl_after_clear runs so 99802 loads cleanly.
		await runList(['cb_clears_global.lua', 'tbl_after_clear.lua']);
		await ParsedTableCache.flush();

		expect(ItemTable[99801].identifiedDisplayName).toBe('Direct Item');
		expect(ItemTable[99801].identifiedDescriptionName).toEqual(['Direct Item Desc']);
		expect(ItemTable[99802].identifiedDisplayName).toBe('Fallback Table Item');
		expect(ItemTable[99802].identifiedDescriptionName).toEqual(['Fallback Table Desc']);
		expect(doFileSpy).toHaveBeenCalledTimes(2);

		// Warm cached run
		itemDb.resetItemData();
		await runList(['cb_clears_global.lua', 'tbl_after_clear.lua']);

		expect(ItemTable[99801].identifiedDisplayName).toBe('Direct Item');
		expect(ItemTable[99802].identifiedDisplayName).toBe('Fallback Table Item');
		expect(ItemTable[99802].identifiedDescriptionName).toEqual(['Fallback Table Desc']);
		expect(doFileSpy).toHaveBeenCalledTimes(2);
	});
});
