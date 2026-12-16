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
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import { createTableLoaders } from 'DB/Loaders/TableLoader.js';
import { createLuaTableLoaders } from 'DB/Loaders/LuaTableLoader.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

function makeBytes(str) {
	const arr = new Uint8Array(str.length);
	for (let i = 0; i < str.length; ++i) {
		arr[i] = str.charCodeAt(i);
	}
	return arr;
}

describe('DB/Loaders TableLoader (.txt) & LuaTableLoader (.lub) parsed cache integration', () => {
	let origIndexedDB;
	let origIDBKeyRange;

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
	});

	afterEach(() => {
		ResourceCache.close();
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		vi.restoreAllMocks();
	});

	it('caches parsed .txt table rows and invalidates when file bytes change', async () => {
		const { loadTable } = createTableLoaders(() => 'windows-1252');
		let currentBytes = makeBytes('// comment\nprontera.rsw#Prontera City#\n');

		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(currentBytes);
		});

		const runLoad = () =>
			new Promise(resolve => {
				const rows = [];
				loadTable(
					'data/mapnametable.txt',
					'#',
					2,
					(_idx, key, val) => rows.push([key, val]),
					() => resolve(rows),
					true
				);
			});

		const firstRows = await runLoad();
		await ParsedTableCache.flush();
		expect(firstRows).toEqual([['prontera.rsw', 'Prontera City']]);
		expect((await ParsedTableCache.getStats('txtTable')).count).toBe(1);

		// Second load with identical bytes hits parsed cache and replays exact rows
		const secondRows = await runLoad();
		expect(secondRows).toEqual([['prontera.rsw', 'Prontera City']]);

		// Updated .txt bytes invalidate cache and produce new rows
		currentBytes = makeBytes('prontera.rsw#New Prontera#\n');
		const updatedRows = await runLoad();
		await ParsedTableCache.flush();
		expect(updatedRows).toEqual([['prontera.rsw', 'New Prontera']]);
	});

	it('caches two-file loadLuaTable (.lub) results and skips Lua on reload', async () => {
		const { loadLuaTable } = createLuaTableLoaders(() => 'windows-1252', 'windows-1252');
		const idBytes = makeBytes('ACCESSORY_IDs = { A = 1 }');
		let valBytes = makeBytes('AccNameTable = { [1] = "_hat" }');
		let hatName = '_hat';

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			onLoad(filename.includes('accessoryid') ? idBytes : valBytes);
		});
		luaMocks.doStringSync.mockImplementation(() => {
			luaMocks.ctx.addKeyAndValueToTable(1, makeBytes(hatName));
		});

		const runLuaTable = () =>
			new Promise(resolve => {
				let table = null;
				loadLuaTable(
					['datainfo/accessoryid.lub', 'datainfo/accname.lub'],
					'AccNameTable',
					t => {
						table = t;
					},
					ok => resolve({ ok, table }),
					null,
					false
				);
			});

		const first = await runLuaTable();
		await ParsedTableCache.flush();
		expect(first.ok).toBe(true);
		expect(first.table).toEqual({ 1: '_hat' });
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// Reload with identical bytes -> skips Lua completely
		const second = await runLuaTable();
		expect(second.ok).toBe(true);
		expect(second.table).toEqual({ 1: '_hat' });
		expect(luaMocks.doFile).toHaveBeenCalledTimes(2);

		// Update second file -> invalidates and re-runs Lua
		valBytes = makeBytes('AccNameTable = { [1] = "_crown" }');
		hatName = '_crown';
		const third = await runLuaTable();
		expect(third.ok).toBe(true);
		expect(third.table).toEqual({ 1: '_crown' });
		expect(luaMocks.doFile).toHaveBeenCalledTimes(4);
	});

	it('caches single-file loadLuaValue (.lub) results and skips Lua on reload', async () => {
		const { loadLuaValue } = createLuaTableLoaders(() => 'windows-1252', 'windows-1252');
		const skillIdBytes = makeBytes('SKID = { NV_BASIC = 1 }');

		clientMocks.loadFile.mockImplementation((_filename, onLoad) => {
			onLoad(skillIdBytes);
		});
		luaMocks.doStringSync.mockImplementation(() => {
			luaMocks.ctx.extractValue(makeBytes('{"NV_BASIC":1}'));
		});

		const runLuaValue = () =>
			new Promise(resolve => {
				let extracted = null;
				loadLuaValue(
					'skillinfoz/skillid.lub',
					'SKID',
					val => {
						extracted = val;
					},
					() => resolve(extracted)
				);
			});

		const first = await runLuaValue();
		await ParsedTableCache.flush();
		expect(first).toEqual({ NV_BASIC: 1 });
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);

		const second = await runLuaValue();
		expect(second).toEqual({ NV_BASIC: 1 });
		expect(luaMocks.doFile).toHaveBeenCalledTimes(1);
	});
});
