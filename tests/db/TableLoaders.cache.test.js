import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const luaMocks = vi.hoisted(() => ({
	ctx: {},
	mountFile: vi.fn(),
	unmountFile: vi.fn(),
	doFile: vi.fn().mockResolvedValue(undefined),
	doString: vi.fn().mockResolvedValue(undefined),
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
import SC from 'DB/Status/StatusConst.js';
import StatusInfo from 'DB/Status/StatusInfo.js';
import { loadStateIconInfo } from 'DB/Status/StatusInfoLoader.js';
import { createPetDatabase, loadPetInfo, loadPetEvolution } from 'DB/Pets/PetDatabase.js';
import SKID from 'DB/Skills/SkillConst.js';
import SkillInfo from 'DB/Skills/SkillInfo.js';
import SkillTreeView from 'DB/Skills/SkillTreeView.js';
import { createSkillLoaders } from 'DB/Skills/SkillLoaders.js';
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
		luaMocks.doString.mockReset().mockResolvedValue(undefined);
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

	it('preserves built-in StatusInfo descriptions on icon-only updates while defaulting unknown IDs', async () => {
		const knownId = SC.SUFFRAGIUM;
		const unknownId = 999991;
		const originalKnown = StatusInfo[knownId]
			? {
					...StatusInfo[knownId],
					descript: StatusInfo[knownId].descript.map(line => [...line])
				}
			: undefined;
		const originalUnknown = StatusInfo[unknownId];

		const efstBytes = makeBytes('EFST_IDs = {}');
		const imgBytes = makeBytes('StateIconImgList = { [1] = { [12] = "custom_suff.tga" } }');
		const infoBytes = makeBytes('StateIconList = {}');

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			if (filename.endsWith('efstids.lub')) {
				onLoad(efstBytes);
			} else if (filename.endsWith('stateiconimginfo.lub')) {
				onLoad(imgBytes);
			} else {
				onLoad(infoBytes);
			}
		});

		luaMocks.doStringSync.mockImplementation(() => {
			luaMocks.ctx.SetStatusIcon(knownId, makeBytes('custom_suff.tga'), 1);
			luaMocks.ctx.SetStatusIcon(unknownId, makeBytes('custom_unknown.tga'), 2);
		});

		const runLoad = () =>
			new Promise(resolve => {
				loadStateIconInfo('data/luafiles514/lua files/stateicon', null, resolve, () => 'windows-1252');
			});

		try {
			// Cold Lua parse
			await runLoad();
			await ParsedTableCache.flush();

			expect(StatusInfo[knownId].icon).toBe('custom_suff.tga');
			expect(StatusInfo[knownId].iconPriority).toBe(1);
			expect(StatusInfo[knownId].descript).toEqual(originalKnown.descript);
			expect(StatusInfo[knownId].haveTimeLimit).toBe(originalKnown.haveTimeLimit);
			expect(StatusInfo[knownId].posTimeLimitStr).toBe(originalKnown.posTimeLimitStr);

			expect(StatusInfo[unknownId]).toEqual({
				icon: 'custom_unknown.tga',
				iconPriority: 2,
				descript: []
			});
			expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

			// Reset in-memory StatusInfo back to built-in defaults and verify warm cached hydration
			StatusInfo[knownId] = {
				...originalKnown,
				descript: originalKnown.descript.map(line => [...line])
			};
			delete StatusInfo[unknownId];

			await runLoad();

			expect(StatusInfo[knownId].icon).toBe('custom_suff.tga');
			expect(StatusInfo[knownId].iconPriority).toBe(1);
			expect(StatusInfo[knownId].descript).toEqual(originalKnown.descript);
			expect(StatusInfo[unknownId]).toEqual({
				icon: 'custom_unknown.tga',
				iconPriority: 2,
				descript: []
			});
			// Warm load skips Lua execution
			expect(luaMocks.doFile).toHaveBeenCalledTimes(3);
		} finally {
			if (originalKnown !== undefined) {
				StatusInfo[knownId] = originalKnown;
			} else {
				delete StatusInfo[knownId];
			}
			if (originalUnknown !== undefined) {
				StatusInfo[unknownId] = originalUnknown;
			} else {
				delete StatusInfo[unknownId];
			}
		}
	});

	it('invalidates cached petInfo when npcidentity.lub changes even if petinfo.lub is unchanged', async () => {
		const PetDB = createPetDatabase({});
		const petInfoBytes = makeBytes('PetEggItemID_PetJobID = { [9001] = jobtbl.JT_PORING }');
		const evoBytes = makeBytes('function main() end');
		let npcIdentityBytes = makeBytes('jobtbl = { JT_PORING = 1002 }');
		let activeJobId = 1002;
		const mountedFiles = new Map();

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			if (filename.endsWith('npcidentity.lub')) {
				onLoad(npcIdentityBytes);
			} else if (filename.endsWith('petinfo.lub')) {
				onLoad(petInfoBytes);
			} else if (filename.endsWith('PetEvolutionCln.lub')) {
				onLoad(evoBytes);
			}
		});

		luaMocks.mountFile.mockImplementation((name, buf) => {
			mountedFiles.set(name, buf);
		});
		luaMocks.unmountFile.mockImplementation(name => {
			mountedFiles.delete(name);
		});
		luaMocks.doFile.mockImplementation(async name => {
			if (name.endsWith('npcidentity.lub')) {
				const buf = mountedFiles.get(name);
				const text = buf ? String.fromCharCode(...buf) : '';
				const match = text.match(/JT_PORING\s*=\s*(\d+)/);
				if (match) {
					activeJobId = Number(match[1]);
				}
			}
		});
		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('PetEggItemID_PetJobID')) {
				luaMocks.ctx.__push_kv(9001, activeJobId);
			} else if (code.includes('PetNameTable')) {
				luaMocks.ctx.__push_kv(activeJobId, makeBytes('PORING'));
			} else if (code.includes('PetStringTable')) {
				luaMocks.ctx.__push_kv(activeJobId, makeBytes('Poring'));
			} else if (code.includes('main()')) {
				luaMocks.ctx.InsertEvolutionRecipeLGU(9001, 9002, 501, 3);
			}
		});

		const runPetInfo = () =>
			new Promise(resolve => {
				loadPetInfo('data/luafiles514/lua files/datainfo/petinfo.lub', null, resolve);
			});
		const runPetEvo = () =>
			new Promise(resolve => {
				loadPetEvolution('System/PetEvolutionCln.lub', null, resolve);
			});

		// 1. Cold parse: loads and executes both npcidentity.lub and petinfo.lub
		await runPetInfo();
		await ParsedTableCache.flush();
		await runPetEvo();
		await ParsedTableCache.flush();

		expect(PetDB.getPetByJobID(1002)?.PetEggID).toBe(9001);
		expect(PetDB.getPetEvolutionByJob(1002)).toEqual({ 9002: [{ MaterialID: 501, Amount: 3 }] });
		expect(luaMocks.doFile).toHaveBeenCalledWith('data/luafiles514/lua files/datainfo/npcidentity.lub');
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3); // npcidentity + petinfo + petevo

		// 2. Warm load with identical npcidentity.lub and petinfo.lub -> cache hit (no Lua execution)
		await runPetInfo();
		expect(PetDB.getPetByJobID(1002)?.PetEggID).toBe(9001);
		expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

		// 3. Update ONLY npcidentity.lub while petinfo.lub stays unchanged -> cache miss & reparse
		npcIdentityBytes = makeBytes('jobtbl = { JT_PORING = 2002 }');
		await runPetInfo();
		await ParsedTableCache.flush();
		await runPetEvo();

		expect(PetDB.getPetByJobID(1002)).toBeNull();
		expect(PetDB.getPetByJobID(2002)?.PetEggID).toBe(9001);
		expect(PetDB.getPetEvolutionByJob(2002)).toEqual({ 9002: [{ MaterialID: 501, Amount: 3 }] });
		// Re-executed npcidentity.lub and petinfo.lub (petevo itself was served from cache)
		expect(luaMocks.doFile).toHaveBeenCalledTimes(5);
	});

	it('invalidates cached skillInfoList and skillTreeView when SKID changes while script bytes stay unchanged', async () => {
		const customKey = '__TEST_CUSTOM_SKILL_9000__';
		const origSkidVal = SKID[customKey];
		const origSkill9000 = SkillInfo[9000];
		const origSkill9001 = SkillInfo[9001];
		const origNoviceTree = SkillTreeView[0] ? { ...SkillTreeView[0] } : undefined;

		const { loadSkillInfoList, loadSkillTreeView } = createSkillLoaders(
			{ LUA_PATH: 'data/luafiles514/lua files/' },
			() => 'windows-1252'
		);

		const skillInfoBytes = makeBytes('SKILL_INFO_LIST = { [SKID.__TEST_CUSTOM_SKILL_9000__] = { "CUSTOM" } }');
		const inheritBytes = makeBytes('JOB_INHERIT_LIST = {}');
		const treeBytes = makeBytes('SKILL_TREEVIEW_FOR_JOB = { [0] = { [1] = SKID.__TEST_CUSTOM_SKILL_9000__ } }');

		clientMocks.loadFile.mockImplementation((filename, onLoad) => {
			if (filename.endsWith('skillinfolist.lub')) {
				onLoad(skillInfoBytes);
			} else if (filename.endsWith('jobinheritlist.lub')) {
				onLoad(inheritBytes);
			} else if (filename.endsWith('skilltreeview.lub')) {
				onLoad(treeBytes);
			}
		});

		luaMocks.doStringSync.mockImplementation(code => {
			if (code.includes('main_skillInfoList')) {
				const id = luaMocks.ctx.SKID[customKey];
				luaMocks.ctx.AddSkillInfo(id, makeBytes('CUSTOM_RES'), makeBytes('Custom Skill'), 5, {}, false, {}, {});
			} else if (code.includes('main_skillTreeView')) {
				const id = luaMocks.ctx.SKID[customKey];
				luaMocks.ctx.AddSkillTreeView(0, null);
				luaMocks.ctx.AddSkillToJob(0, 1, id);
			}
		});

		const runSkillInfo = () =>
			new Promise(resolve => {
				loadSkillInfoList('data/luafiles514/lua files/skillinfoz/skillinfolist.lub', null, resolve);
			});
		const runSkillTree = () =>
			new Promise(resolve => {
				loadSkillTreeView('data/luafiles514/lua files/skillinfoz/skilltreeview.lub', null, resolve);
			});

		try {
			// 1. Cold parse with SKID[customKey] = 9000
			SKID[customKey] = 9000;
			await runSkillInfo();
			await runSkillTree();
			await ParsedTableCache.flush();

			expect(SkillInfo[9000]?.Name).toBe('CUSTOM_RES');
			expect(SkillTreeView[0]?.[9000]).toBe(1);
			expect(luaMocks.doFile).toHaveBeenCalledTimes(3); // skillinfolist + jobinheritlist + skilltreeview

			// 2. Warm reload with identical SKID -> both hit parsed cache
			await runSkillInfo();
			await runSkillTree();
			expect(luaMocks.doFile).toHaveBeenCalledTimes(3);

			// 3. Change ONLY SKID mapping from 9000 -> 9001 with unchanged .lub bytes
			delete SkillInfo[9000];
			SKID[customKey] = 9001;
			await runSkillInfo();
			await runSkillTree();
			await ParsedTableCache.flush();

			expect(SkillInfo[9000]).toBeUndefined();
			expect(SkillInfo[9001]?.Name).toBe('CUSTOM_RES');
			expect(SkillTreeView[0]?.[9000]).toBeUndefined();
			expect(SkillTreeView[0]?.[9001]).toBe(1);
			// Both skillInfoList and skillTreeView invalidated and re-ran Lua
			expect(luaMocks.doFile).toHaveBeenCalledTimes(6);
		} finally {
			if (origSkidVal !== undefined) {
				SKID[customKey] = origSkidVal;
			} else {
				delete SKID[customKey];
			}
			if (origSkill9000 !== undefined) {
				SkillInfo[9000] = origSkill9000;
			} else {
				delete SkillInfo[9000];
			}
			if (origSkill9001 !== undefined) {
				SkillInfo[9001] = origSkill9001;
			} else {
				delete SkillInfo[9001];
			}
			if (origNoviceTree !== undefined) {
				SkillTreeView[0] = origNoviceTree;
			}
		}
	});
});
