import { afterEach, describe, expect, it, vi } from 'vitest';
import Configs from 'Core/Configs.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import Client from 'Core/Client.js';
import {
	ENGLISH_PROJECT_PATHS,
	getEnglishProjectAliases,
	getSystemAliases,
	getSystemFileCandidates,
	tryLoadLuaAliases
} from 'DB/Loaders/LuaAliases.js';
import { createDBLoadPlan } from 'DB/Bootstrap/DBLoadPlan.js';
import TownInfo from 'DB/TownInfo.js';
import { createMapDatabase, resetLoadedTownInfo } from 'DB/Map/MapDatabase.js';
import { createMapLoaders } from 'DB/Map/MapLoaders.js';
import { createSignBoardDatabase } from 'DB/Map/SignBoardDatabase.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

vi.mock('Core/AIDriver.js', () => ({
	default: {
		initAI: vi.fn(done => {
			if (typeof done === 'function') done();
		})
	}
}));
vi.mock('DB/Effects/MapSkyData.js', () => ({
	default: { load: vi.fn(() => Promise.resolve()) }
}));
vi.mock('DB/Items/RobeLayer.js', () => ({
	default: { reset: vi.fn(), load: vi.fn(() => Promise.resolve()) }
}));
vi.mock('DB/Items/DoramItemOffset.js', () => ({
	default: { reset: vi.fn(), load: vi.fn(() => Promise.resolve()) }
}));
vi.mock('DB/Monsters/ShadowFactor.js', () => ({
	default: { reset: vi.fn(), load: vi.fn(() => Promise.resolve()) }
}));
vi.mock('DB/Map/ViewPointTable.js', () => ({
	default: { load: vi.fn(() => Promise.resolve()) }
}));

afterEach(() => {
	Configs.set('usingEnglishProject', false);
	Configs.setServer({});
	resetLoadedTownInfo();
	vi.restoreAllMocks();
});

describe('DB/Loaders/LuaAliases usingEnglishProject resolution', () => {
	it('maps all WARP CustomPath.qjs System/ paths to their SystemEN/ recommended paths', () => {
		const expected = [
			['System/itemInfo.lub', ['SystemEN/iteminfo.lua', 'SystemEN/iteminfo.lub']],
			['System/achievement_list.lub', ['SystemEN/achievements.lub', 'SystemEN/achievements.lua']],
			['System/monster_size_effect.lub', ['SystemEN/monster_size_effect.lub', 'SystemEN/monster_size_effect.lua']],
			['System/Towninfo.lub', ['SystemEN/Towninfo.lub', 'SystemEN/Towninfo.lua']],
			['System/PetEvolutionCln.lub', ['SystemEN/PetEvolution.lub', 'SystemEN/PetEvolution.lua']],
			['System/tipbox.lub', ['SystemEN/tipbox.lub', 'SystemEN/tipbox.lua']],
			['System/CheckAttendance.lub', ['SystemEN/CheckAttendance.lub', 'SystemEN/CheckAttendance.lua']],
			['System/PrivateAirplane.lub', ['SystemEN/PrivateAirplane.lub', 'SystemEN/PrivateAirplane.lua']],
			['System/mapInfo.lub', ['SystemEN/mapInfo.lub', 'SystemEN/mapInfo.lua']],
			['System/OngoingQuestInfoList.lub', ['SystemEN/OngoingQuests.lub', 'SystemEN/OngoingQuests.lua']],
			['System/RecommendedQuestInfoList.lub', ['SystemEN/RecommendedQuests.lub', 'SystemEN/RecommendedQuests.lua']],
			['System/spopup.lub', ['SystemEN/spopup.lub', 'SystemEN/spopup.lua']],
			['System/ChangeMaterial.lub', ['SystemEN/ChangeMaterial.lub', 'SystemEN/ChangeMaterial.lua']],
			[
				'System/QuestClassificationInfo.lub',
				['SystemEN/QuestClassificationInfo.lub', 'SystemEN/QuestClassificationInfo.lua']
			],
			['System/Sign_Data.lub', ['SystemEN/Sign_Data.lub', 'SystemEN/Sign_Data.lua']],
			['System\\Rune\\rune_desc.lub', ['SystemEN/Rune/desc.lub', 'SystemEN/Rune/desc.lua']],
			['System\\Rune\\runeset_desc.lub', ['SystemEN/Rune/set_desc.lub', 'SystemEN/Rune/set_desc.lua']],
			['System\\Rune\\itemDecom.lub', ['SystemEN/Rune/itemDecom.lub', 'SystemEN/Rune/itemDecom.lua']],
			['System\\Rune\\rune_info.lub', ['SystemEN/Rune/info.lub', 'SystemEN/Rune/info.lua']],
			['System\\Rune\\runeset_info.lub', ['SystemEN/Rune/set_info.lub', 'SystemEN/Rune/set_info.lua']],
			['System\\Rune\\runeSystem_table.lub', ['SystemEN/Rune/System_table.lub', 'SystemEN/Rune/System_table.lua']],
			['System\\Rune\\runesystemid.lub', ['SystemEN/Rune/systemid.lub', 'SystemEN/Rune/systemid.lua']],
			['System\\Rune\\runesystemInfo', ['SystemEN/Rune/systemInfo.lub', 'SystemEN/Rune/systemInfo.lua']],
			['System\\Rune\\runeset_reward.lub', ['SystemEN/Rune/set_reward.lub', 'SystemEN/Rune/set_reward.lua']]
		];

		expect(Object.keys(ENGLISH_PROJECT_PATHS)).toHaveLength(expected.length);
		for (const [systemPath, expectedEn] of expected) {
			expect(getEnglishProjectAliases(systemPath)).toEqual(expectedEn);
		}
	});

	it('falls back to replacing leading System/ with SystemEN/ for unmapped System paths', () => {
		expect(getEnglishProjectAliases('System/custom_table.lub')).toEqual([
			'SystemEN/custom_table.lub',
			'SystemEN/custom_table.lua'
		]);
		expect(getEnglishProjectAliases('System/custom_table.lua')).toEqual([
			'SystemEN/custom_table.lua',
			'SystemEN/custom_table.lub'
		]);
	});

	it('prepends SystemEN aliases before System aliases only when usingEnglishProject is true', () => {
		const standard = getSystemAliases('System/itemInfo.lub', false);
		expect(standard[0]).toBe('System/itemInfo.lub');
		expect(standard.some(p => p.startsWith('SystemEN/'))).toBe(false);

		const englishFirst = getSystemAliases('System/itemInfo.lub', true);
		expect(englishFirst.slice(0, 3)).toEqual([
			'SystemEN/iteminfo.lua',
			'SystemEN/iteminfo.lub',
			'System/itemInfo.lub'
		]);
	});

	it('places SystemEN before extraFallbacks like PrivateAirplane_True.lub', () => {
		const standard = getSystemAliases('System/PrivateAirplane.lub', false, ['System/PrivateAirplane_True.lub']);
		expect(standard[0]).toBe('System/PrivateAirplane_True.lub');
		expect(standard.some(p => p.startsWith('SystemEN/'))).toBe(false);

		const englishFirst = getSystemAliases('System/PrivateAirplane.lub', true, ['System/PrivateAirplane_True.lub']);
		expect(englishFirst.slice(0, 3)).toEqual([
			'SystemEN/PrivateAirplane.lub',
			'SystemEN/PrivateAirplane.lua',
			'System/PrivateAirplane_True.lub'
		]);
	});

	it('builds SystemEN-first then System fallback lists for single-name files', () => {
		expect(getSystemFileCandidates('System/achievement_list.lub', false)).toEqual([
			'System/achievement_list.lub',
			'System/achievement_list.lua'
		]);
		expect(getSystemFileCandidates('System/achievement_list.lub', true)).toEqual([
			'SystemEN/achievements.lub',
			'SystemEN/achievements.lua',
			'System/achievement_list.lub',
			'System/achievement_list.lua'
		]);
	});
});

describe('DBLoadPlan usingEnglishProject integration', () => {
	function runPlan({ config = {}, existingFiles = new Set(), overrides = {} }) {
		const attempted = [];
		const loaded = [];

		const mockLoader = (filename, _cb, onEnd) => {
			attempted.push(filename);
			if (existingFiles.has(filename)) {
				loaded.push(filename);
				onEnd(true);
			} else {
				onEnd(false);
			}
		};

		const noopDone = (_a, _b, _c, onEnd) => {
			if (typeof onEnd === 'function') onEnd(true);
		};

		const DB = { LUA_PATH: 'data/luafiles514/lua files/' };
		const configMap = {
			loadLua: true,
			enableMapName: true,
			enableCheckAttendance: true,
			enableAchievements: true,
			enableCashShop: false,
			customItemInfo: [],
			...config
		};

		const context = {
			mergeAchievements: vi.fn(),
			Configs: {
				get: (key, def) => (key in configMap ? configMap[key] : def)
			},
			Ez2streffect: {},
			mergeAccessoryNames: vi.fn(),
			legacyItemRows: {},
			setJokeRow: vi.fn(),
			setLegacyMapMusic: vi.fn(),
			setLegacyMapName: vi.fn(),
			setMapAlias: vi.fn(),
			mergeMonsterNames: vi.fn(),
			MsgEmotionCSV: {},
			MsgStringTable: [],
			MsgStringNames: {},
			setMsgStringTable: vi.fn(),
			mergeSkillIds: vi.fn(),
			NaviLinkDistanceTable: [],
			NaviLinkTable: [],
			NaviMapTable: [],
			NaviMobTable: [],
			NaviNpcDistanceTable: [],
			NaviNpcTable: [],
			Network: { hookPacket: vi.fn() },
			PACKET: { ZC: { ACK_REQNAME_BYGID: 1, ACK_REQNAME_BYGID2: 2 } },
			PACKETVER: { value: 20200101 },
			PrivateAirship: { reset: vi.fn() },
			ExternalSettings: { reset: vi.fn() },
			loadExternalSettings: (_f, _cb, done) => done && done(),
			mergeRandomOptions: vi.fn(),
			ReputeGroup: {},
			ReputeInfo: {},
			mergeRobeNames: vi.fn(),
			setScreamRow: vi.fn(),
			parseBuyingStoreItem: vi.fn(),
			fillNaviTable: vi.fn(),
			getEnglishProjectAliases,
			getSystemAliases,
			getSystemFileCandidates,
			loadAttendanceFile: mockLoader,
			loadBSONFile: (_f, _t, done) => done && done(),
			loadCSV: (_f, _t, _k, _v, done) => done && done(),
			loadCashShopBanner: (_f, _cb, done) => done && done(),
			loadEnchantListFile: (_f, done) => done && done(),
			loadFontFromClient: vi.fn(),
			loadHatEffectInfo: (_f, done) => done && done(),
			loadItemDBTable: (_f, _cb, done) => done && done(),
			loadItemInfo: mockLoader,
			loadItemInfoList: vi.fn((files, _cb, done) => {
				attempted.push(...files);
				if (done) done();
			}),
			loadItemReformFile: (_f, _cb, done) => done && done(),
			loadLaphineSysFile: (_f, _cb, done) => done && done(),
			loadLaphineUpgFile: (_f, _cb, done) => done && done(),
			loadLuaTable: (_files, _tbl, _cb, done) => done && done(true),
			loadLuaValue: (filename, varName, cb, done) => {
				if (varName === 'achievement_tbl') {
					mockLoader(filename, cb, done);
				} else if (done) {
					done(true);
				}
			},
			loadMapTbl: mockLoader,
			loadMoveInfoTable: (_cp, done) => done && done(),
			loadPetEvolution: mockLoader,
			loadPetInfo: (_f, _cb, done) => done && done(),
			loadPrivateAirship: mockLoader,
			loadQuestInfo: mockLoader,
			loadSignBoardData: mockLoader,
			loadSignBoardList: (_f, _cb, done) => done && done(),
			loadSkillInfoList: (_f, _cb, done) => done && done(),
			loadSkillTreeView: (_f, _cb, done) => done && done(),
			loadStateIconInfo: (_f, _cb, done) => done && done(),
			loadTable: (_f, _s, _c, _cb, done) => done && done(),
			loadTitleTable: (_f, _cb, done) => done && done(),
			loadTownInfoFile: mockLoader,
			loadWeaponTable: (_f, _cb, done) => done && done(),
			loadWorldMapInfo: (_f, done) => done && done(),
			loadXMLFile: (_f, _cb, done) => done && done(),
			mergeEz2Effects: vi.fn(),
			mergeMapSkyData: vi.fn(),
			ownerNames: { onUpdateOwnerName: vi.fn() },
			parseFogEntry: vi.fn(),
			parseIndoorEntry: vi.fn(),
			parseQuestEntry: vi.fn(),
			parseLegacySkillDescription: vi.fn(),
			setPetTalkTable: vi.fn(),
			setSkillDescription: vi.fn(),
			tryLoadLuaAliases,
			getUserCharpage: () => 'windows-1252',
			...overrides
		};

		const plan = createDBLoadPlan(DB, context);
		plan.loadLazy(() => noopDone);
		return { attempted, loaded };
	}

	it('loads SystemEN files first and skips System fallback when usingEnglishProject is true and SystemEN files exist', () => {
		const enFiles = new Set([
			'SystemEN/iteminfo.lua',
			'SystemEN/PetEvolution.lub',
			'SystemEN/mapInfo.lub',
			'SystemEN/Sign_Data.lub',
			'SystemEN/CheckAttendance.lub',
			'SystemEN/OngoingQuests.lub',
			'SystemEN/achievements.lub',
			'SystemEN/PrivateAirplane.lub',
			'SystemEN/Towninfo.lub'
		]);

		const { attempted, loaded } = runPlan({
			config: { usingEnglishProject: true },
			existingFiles: enFiles
		});

		expect(new Set(loaded)).toEqual(enFiles);
		// Non-quest System/ files are skipped once SystemEN/ loads; quests always check standard first to allow partial overlays
		expect(
			attempted.filter(p => p.startsWith('System/') && !p.startsWith('System/OngoingQuestInfoList'))
		).toEqual([]);
	});

	it('overlays English quests onto standard quests so standard-only quest IDs are preserved', () => {
		const questTable = {};
		const questAttempted = [];
		const questFixtures = {
			'System/OngoingQuestInfoList.lub': {
				1000: { Title: 'KR Official Quest', Description: ['KR desc'] },
				90001: { Title: 'Custom Server Quest', Description: ['Server-only instructions'] }
			},
			'SystemEN/OngoingQuests.lub': {
				1000: { Title: 'EN Official Quest', Description: ['EN desc'] }
			}
		};

		const loadQuestInfo = (filename, _cb, onEnd) => {
			questAttempted.push(filename);
			if (Object.prototype.hasOwnProperty.call(questFixtures, filename)) {
				Object.assign(questTable, questFixtures[filename]);
				onEnd(true);
			} else {
				onEnd(false);
			}
		};

		runPlan({
			config: { usingEnglishProject: true },
			existingFiles: new Set(Object.keys(questFixtures)),
			overrides: { loadQuestInfo }
		});

		expect(questAttempted.indexOf('System/OngoingQuestInfoList.lub')).toBeLessThan(
			questAttempted.indexOf('SystemEN/OngoingQuests.lub')
		);
		expect(questTable[1000]).toEqual({ Title: 'EN Official Quest', Description: ['EN desc'] });
		expect(questTable[90001]).toEqual({
			Title: 'Custom Server Quest',
			Description: ['Server-only instructions']
		});
	});

	it('falls back to System files when usingEnglishProject is true and SystemEN files are not found', () => {
		const systemFiles = new Set([
			'System/itemInfo.lub',
			'System/PetEvolutionCln.lub',
			'System/mapInfo.lub',
			'System/Sign_Data.lub',
			'System/CheckAttendance.lub',
			'System/OngoingQuestInfoList.lub',
			'System/achievement_list.lub',
			'System/PrivateAirplane_True.lub',
			'System/Towninfo.lub'
		]);

		const { attempted, loaded } = runPlan({
			config: { usingEnglishProject: true },
			existingFiles: systemFiles
		});

		expect(new Set(loaded)).toEqual(systemFiles);
		// Every non-quest SystemEN primary path was tried before its System fallback
		expect(attempted.indexOf('SystemEN/iteminfo.lua')).toBeLessThan(attempted.indexOf('System/itemInfo.lub'));
		expect(attempted.indexOf('SystemEN/PetEvolution.lub')).toBeLessThan(
			attempted.indexOf('System/PetEvolutionCln.lub')
		);
		expect(attempted.indexOf('SystemEN/mapInfo.lub')).toBeLessThan(attempted.indexOf('System/mapInfo.lub'));
		expect(attempted.indexOf('SystemEN/CheckAttendance.lub')).toBeLessThan(
			attempted.indexOf('System/CheckAttendance.lub')
		);
		expect(attempted.indexOf('System/OngoingQuestInfoList.lub')).toBeLessThan(
			attempted.indexOf('SystemEN/OngoingQuests.lub')
		);
		expect(attempted.indexOf('SystemEN/achievements.lub')).toBeLessThan(
			attempted.indexOf('System/achievement_list.lub')
		);
		expect(attempted.indexOf('SystemEN/PrivateAirplane.lub')).toBeLessThan(
			attempted.indexOf('System/PrivateAirplane_True.lub')
		);
		expect(attempted.indexOf('SystemEN/Towninfo.lub')).toBeLessThan(attempted.indexOf('System/Towninfo.lub'));
	});

	it('only tries System files when usingEnglishProject is false', () => {
		const systemFiles = new Set([
			'System/itemInfo.lub',
			'System/PetEvolutionCln.lub',
			'System/mapInfo.lub',
			'System/Sign_Data.lub',
			'System/CheckAttendance.lub',
			'System/OngoingQuestInfoList.lub',
			'System/achievement_list.lub',
			'System/PrivateAirplane_True.lub',
			'System/Towninfo.lub'
		]);

		const { attempted, loaded } = runPlan({
			config: { usingEnglishProject: false },
			existingFiles: systemFiles
		});

		expect(new Set(loaded)).toEqual(systemFiles);
		expect(attempted.filter(p => p.startsWith('SystemEN/'))).toEqual([]);
	});

	it('preserves explicit customItemInfo when usingEnglishProject is true', () => {
		const { attempted } = runPlan({
			config: {
				usingEnglishProject: true,
				customItemInfo: ['System/custom_items.lub']
			},
			existingFiles: new Set(['System/custom_items.lub'])
		});

		expect(attempted).toContain('System/custom_items.lub');
		expect(attempted).not.toContain('SystemEN/iteminfo.lua');
	});
});

describe('Core/LuaModuleLoader usingEnglishProject search path priority', () => {
	it('prioritizes SystemEN/ over System/ in getSearchPaths when usingEnglishProject is true', () => {
		Configs.set('usingEnglishProject', false);
		const defaultPaths = LuaModuleLoader.getSearchPaths();
		expect(defaultPaths.indexOf('System/?.lub')).toBeLessThan(defaultPaths.indexOf('SystemEN/?.lub'));

		Configs.set('usingEnglishProject', true);
		const enPaths = LuaModuleLoader.getSearchPaths();
		expect(enPaths.indexOf('SystemEN/?.lub')).toBeLessThan(enPaths.indexOf('System/?.lub'));
		expect(enPaths.indexOf('SystemEN/?.lua')).toBeLessThan(enPaths.indexOf('System/?.lub'));
	});
});

describe('Server switch reset for TownInfo and SignBoard translations', () => {
	it('clears English-only town markers and signboard translations when switching from enabled to disabled without reload', async () => {
		const mapDb = createMapDatabase({ mapalias: {} }, () => 'windows-1252');
		const { loadTownInfoFile } = createMapLoaders(() => 'windows-1252');
		const signBoards = createSignBoardDatabase(() => 'windows-1252');

		const vfsBytes = new Map([
			['SystemEN/Towninfo.lub', new Uint8Array([1, 2, 3])],
			['SystemEN/Sign_Data.lub', new Uint8Array([4, 5, 6])],
			['System/Towninfo.lub', new Uint8Array([7, 8, 9])]
		]);
		const parsedBySource = new Map([
			[
				'SystemEN/Towninfo.lub',
				{
					en_only_town: [{ Name: 'English Kafra', X: 100, Y: 100, Type: 6 }],
					prontera: [{ Name: 'English Prontera Guide', X: 50, Y: 50, Type: 4 }]
				}
			],
			['SystemEN/Sign_Data.lub', { KR_SIGN: 'English Shop' }],
			[
				'System/Towninfo.lub',
				{
					prontera: [{ Name: 'Standard Prontera Guide', X: 60, Y: 60, Type: 4 }]
				}
			]
		]);

		vi.spyOn(Client, 'loadFile').mockImplementation((filename, onLoad, onError) => {
			if (vfsBytes.has(filename)) {
				onLoad(vfsBytes.get(filename));
			} else if (typeof onError === 'function') {
				onError();
			}
		});
		vi.spyOn(ParsedTableCache, 'getOrParseLua').mockImplementation(async ({ sourceKey }) => ({
			data: parsedBySource.get(sourceKey),
			fromCache: false
		}));

		const loadWithAliases = (loader, files) =>
			new Promise(resolve => {
				tryLoadLuaAliases(loader, files, null, resolve);
			});

		// Server 1: usingEnglishProject = true
		await loadWithAliases(loadTownInfoFile, getSystemFileCandidates('System/Towninfo.lub', true));
		await loadWithAliases(signBoards.loadSignBoardData, getSystemFileCandidates('System/Sign_Data.lub', true));

		expect(mapDb.MapDatabase.getTownInfo('en_only_town')).toEqual([
			{ Name: 'English Kafra', X: 100, Y: 100, Type: 6 }
		]);
		expect(mapDb.MapDatabase.getTownInfo('prontera')).toEqual([
			{ Name: 'English Prontera Guide', X: 50, Y: 50, Type: 4 }
		]);
		// Built-in TownInfo defaults must remain untouched
		expect(TownInfo['en_only_town']).toBeUndefined();
		expect(signBoards.SignBoardDatabase.getTranslatedSignBoard('KR_SIGN')).toBe('English Shop');

		// Switch to Server 2: usingEnglishProject = false (reset without page reload)
		resetLoadedTownInfo();
		signBoards.resetSignBoardData();

		await loadWithAliases(loadTownInfoFile, getSystemFileCandidates('System/Towninfo.lub', false));
		await loadWithAliases(signBoards.loadSignBoardData, getSystemFileCandidates('System/Sign_Data.lub', false));

		expect(mapDb.MapDatabase.getTownInfo('en_only_town')).toBeNull();
		expect(mapDb.MapDatabase.getTownInfo('prontera')).toEqual([
			{ Name: 'Standard Prontera Guide', X: 60, Y: 60, Type: 4 }
		]);
		expect(signBoards.SignBoardDatabase.getTranslatedSignBoard('KR_SIGN')).toBe('KR_SIGN');

		// Switching to a server with no Towninfo.lub restores built-in defaults
		resetLoadedTownInfo();
		expect(mapDb.MapDatabase.getTownInfo('prontera')).toBe(TownInfo['prontera']);
	});
});
