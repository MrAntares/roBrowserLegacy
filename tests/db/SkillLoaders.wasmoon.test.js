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
import SKID from 'DB/Skills/SkillConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import { createSkillLoaders } from 'DB/Skills/SkillLoaders.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

const WASM_DATA_URI =
	'data:application/wasm;base64,' +
	fs.readFileSync(path.resolve(process.cwd(), 'src/Vendors/liblua5.1.wasm')).toString('base64');

function makeBytes(str) {
	return new TextEncoder().encode(str);
}

describe('DB/Skills/SkillLoaders real Wasmoon IndexedDB serialization', () => {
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

	it('detaches LuaTable proxies in SpAmount, AttackRange, and SkillScale into structured-cloneable plain data for IndexedDB', async () => {
		const idA = 99901;
		const idB = 99902;
		const origA = SkillInfo[idA];
		const origB = SkillInfo[idB];
		const origSkidA = SKID.TEST_CLONE_A;
		const origSkidB = SKID.TEST_CLONE_B;
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

		SKID.TEST_CLONE_A = idA;
		SKID.TEST_CLONE_B = idB;

		const scriptBytes = makeBytes(`
			SKILL_INFO_LIST = {
				[SKID.TEST_CLONE_A] = {
					"TEST_CLONE_A";
					SkillName = "Clone Skill A",
					MaxLv = 3,
					SpAmount = { 10, 15, 20 },
					bSeperateLv = true,
					AttackRange = { 1, 2, 3 },
					SkillScale = {
						[1] = { x = 3, y = 3 },
						[2] = { x = 5, y = 5 },
						[3] = { x = 7, y = 7 }
					},
					_NeedSkillList = { { SKID.NV_BASIC, 1 } }
				},
				[SKID.TEST_CLONE_B] = {
					"TEST_CLONE_B";
					SkillName = "Clone Skill B",
					MaxLv = 2,
					SpAmount = { 5, 10 },
					bSeperateLv = false,
					AttackRange = { 9, 9 },
					SkillScale = {
						[1] = { 11, 11 },
						[2] = { 15, 15 }
					}
				}
			}
		`);

		Client.loadFile = (_filename, onLoad) => {
			onLoad(scriptBytes);
		};

		const { loadSkillInfoList } = createSkillLoaders(
			{ LUA_PATH: 'data/luafiles514/lua files/' },
			() => 'windows-1252'
		);

		try {
			await new Promise(resolve => {
				loadSkillInfoList('data/luafiles514/lua files/skillinfoz/skillinfolist.lub', null, resolve);
			});
			await ParsedTableCache.flush();

			expect(warnSpy).not.toHaveBeenCalled();

			// Verify IndexedDB structured clone succeeds on real Wasmoon output
			const clonedA = structuredClone(SkillInfo[idA]);
			const clonedB = structuredClone(SkillInfo[idB]);

			expect(clonedA).toEqual({
				Name: 'TEST_CLONE_A',
				SkillName: 'Clone Skill A',
				MaxLv: 3,
				SpAmount: [10, 15, 20],
				bSeperateLv: true,
				AttackRange: [1, 2, 3],
				SkillScale: [
					{ x: 3, y: 3 },
					{ x: 5, y: 5 },
					{ x: 7, y: 7 }
				],
				NeedSkillList: {},
				_NeedSkillList: [[SKID.NV_BASIC, 1]]
			});

			expect(clonedB).toEqual({
				Name: 'TEST_CLONE_B',
				SkillName: 'Clone Skill B',
				MaxLv: 2,
				SpAmount: [5, 10],
				bSeperateLv: false,
				AttackRange: [9, 9],
				SkillScale: [
					[11, 11],
					[15, 15]
				],
				NeedSkillList: {},
				_NeedSkillList: []
			});

			// Verify cached payload round-trips cleanly on warm load
			delete SkillInfo[idA];
			delete SkillInfo[idB];
			const doFileSpy = vi.spyOn(lua, 'doFile');

			await new Promise(resolve => {
				loadSkillInfoList('data/luafiles514/lua files/skillinfoz/skillinfolist.lub', null, resolve);
			});

			expect(doFileSpy).not.toHaveBeenCalled();
			expect(SkillInfo[idA]).toEqual(clonedA);
			expect(SkillInfo[idB]).toEqual(clonedB);
		} finally {
			if (origA !== undefined) {
				SkillInfo[idA] = origA;
			} else {
				delete SkillInfo[idA];
			}
			if (origB !== undefined) {
				SkillInfo[idB] = origB;
			} else {
				delete SkillInfo[idB];
			}
			if (origSkidA !== undefined) {
				SKID.TEST_CLONE_A = origSkidA;
			} else {
				delete SKID.TEST_CLONE_A;
			}
			if (origSkidB !== undefined) {
				SKID.TEST_CLONE_B = origSkidB;
			} else {
				delete SKID.TEST_CLONE_B;
			}
		}
	});
});
