import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import CLua from 'Vendors/wasmoon-lua5.1.js';
import Configs from 'Core/Configs.js';
import Client from 'Core/Client.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import ResourceCache from 'Core/ResourceCache.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from './helpers/fakeIndexedDB.js';

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

function makeBytes(str) {
	return new TextEncoder().encode(str);
}

describe('Core/LuaModuleLoader real Wasmoon provenance tracking', () => {
	let origIndexedDB;
	let origIDBKeyRange;
	let origClientLoadFile;
	let lua;

	beforeEach(async () => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		origClientLoadFile = Client.loadFile;
		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;
		ResourceCache.close();
		LuaModuleLoader.clearCache();
		ParsedTableCache.enabled = true;
		Configs.set('parsedTableCache', true);
		Configs.set('remoteClient', 'http://localhost/remote/');
		Configs.set('cacheVersion', '');
		Configs.set('luaSearchPaths', 'System/?.lua');

		const rawLua = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
		lua = LuaModuleLoader.setup(rawLua, { searchPaths: ['System/?.lua'] });
	});

	afterEach(() => {
		if (lua && typeof lua.close === 'function') {
			try {
				lua.close();
			} catch (_err) {
				// ignore close errors
			}
		}
		lua = null;
		Client.loadFile = origClientLoadFile;
		LuaModuleLoader.clearCache();
		ResourceCache.close();
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		vi.restoreAllMocks();
	});

	it('closes the nested require frame on a caught compile error so the outer module keeps provenance for later scripts', async () => {
		const files = new Map([
			[
				'System/item_names.lua',
				makeBytes(`
					local ok, opt = pcall(require, 'optional_names')
					if ok and type(opt) == 'table' and opt.label then
						return { label = opt.label }
					end
					return { label = 'DefaultLabel' }
				`)
			],
			['System/optional_names.lua', makeBytes('return {{{ syntax error here')],
			[
				'System/script1.lua',
				makeBytes(`
					local names = require('item_names')
					RESULT_LABEL = names.label .. '-1'
				`)
			],
			[
				'System/script2.lua',
				makeBytes(`
					local names = require('item_names')
					RESULT_LABEL = names.label .. '-2'
				`)
			]
		]);

		Client.loadFile = (filename, onLoad, onError) => {
			const data = files.get(filename);
			if (data) {
				onLoad(data);
			} else if (typeof onError === 'function') {
				onError();
			}
		};

		let parseCalls = 0;
		const runScript = scriptPath =>
			ParsedTableCache.getOrParseLua({
				lua,
				tableId: 'itemInfo',
				sourceKey: scriptPath,
				buffers: [files.get(scriptPath)],
				charpage: 'default',
				parserVersion: 1,
				parse: async () => {
					parseCalls++;
					lua.mountFile(scriptPath, files.get(scriptPath));
					try {
						await lua.doFile(scriptPath);
						const labelBytes = lua.doStringSync('return RESULT_LABEL');
						const label =
							labelBytes instanceof Uint8Array ? new TextDecoder().decode(labelBytes) : String(labelBytes);
						return { label };
					} finally {
						lua.unmountFile(scriptPath);
					}
				}
			});

		// 1. Cold run: script1 loads item_names (which catches optional_names syntax error),
		//    then script2 gets item_names from package.loaded and must still be cached with provenance.
		const res1 = await runScript('System/script1.lua');
		const res2 = await runScript('System/script2.lua');
		await ParsedTableCache.flush();

		expect(res1.fromCache).toBe(false);
		expect(res1.data).toEqual({ label: 'DefaultLabel-1' });
		expect(res2.fromCache).toBe(false);
		expect(res2.data).toEqual({ label: 'DefaultLabel-2' });
		expect(parseCalls).toBe(2);
		expect((await ParsedTableCache.getStats('itemInfo')).count).toBe(2);

		// 2. Warm run with unchanged files: both script1 and script2 hit the parsed cache
		const warm1 = await runScript('System/script1.lua');
		const warm2 = await runScript('System/script2.lua');
		expect(warm1.fromCache).toBe(true);
		expect(warm1.data).toEqual({ label: 'DefaultLabel-1' });
		expect(warm2.fromCache).toBe(true);
		expect(warm2.data).toEqual({ label: 'DefaultLabel-2' });
		expect(parseCalls).toBe(2);

		// 3. Fix optional_names.lua in a fresh VM (simulating page reload): BOTH scripts must invalidate and re-parse!
		files.set('System/optional_names.lua', makeBytes('return { label = "FixedLabel" }'));
		LuaModuleLoader.clearCache();
		if (lua && typeof lua.close === 'function') {
			lua.close();
		}
		const freshRawLua = await CLua.Lua.create({ customWasmUri: WASM_DATA_URI });
		lua = LuaModuleLoader.setup(freshRawLua, { searchPaths: ['System/?.lua'] });

		const updated1 = await runScript('System/script1.lua');
		const updated2 = await runScript('System/script2.lua');
		await ParsedTableCache.flush();

		expect(updated1.fromCache).toBe(false);
		expect(updated1.data).toEqual({ label: 'FixedLabel-1' });
		expect(updated2.fromCache).toBe(false);
		expect(updated2.data).toEqual({ label: 'FixedLabel-2' });
		expect(parseCalls).toBe(4);
	});

	it('supports native C searchers (e.g. loadstring) inside async Lua scripts', async () => {
		Client.loadFile = (_filename, _onLoad, onError) => {
			if (typeof onError === 'function') {
				onError();
			}
		};

		const scriptPath = 'System/native_searcher_test.lua';
		const scriptBytes = makeBytes(`
			table.insert(package.loaders, loadstring)
			NATIVE_RESULT = require('return 42')
		`);

		lua.mountFile(scriptPath, scriptBytes);
		try {
			await lua.doFile(scriptPath);
			expect(lua.doStringSync('return NATIVE_RESULT')).toBe(42);
		} finally {
			lua.unmountFile(scriptPath);
		}
	});
});
