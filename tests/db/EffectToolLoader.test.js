import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import {
	EFFECT_MSG_ID,
	applyEffectToolData,
	emitterKey,
	getAnimatedEmitterEntries,
	getEffectToolTable,
	getEffectToolValue,
	getEffectToolVersion,
	getEmitterEntries,
	getEmitterInfoVersion,
	getEntryFloat,
	getEntryHeights,
	getEntryInt,
	getEntryString,
	getEntryUint32,
	getEntryVector,
	getEvilsPawEntries,
	getEz2StrEntries,
	getMagicFloorEntries,
	getOtherEffectEntries,
	getWindEffectEntries,
	isEffectToolLoaded,
	isExistEffectToolValue,
	loadEffectTool,
	mapScriptName,
	resetEffectTool
} from 'DB/Effects/EffectToolLoader.js';

describe('EffectToolLoader', () => {
	const originalLoadLua = Configs.get('loadLua');

	beforeEach(() => {
		resetEffectTool();
		Configs.set('loadLua', false);
	});

	afterEach(() => {
		resetEffectTool();
		Configs.set('loadLua', originalLoadLua);
	});

	it('normalizes map script names and emitter keys', () => {
		expect(mapScriptName('prontera.rsw')).toBe('prontera');
		expect(mapScriptName('data/1@eom.rsw')).toBe('1@eom');
		expect(mapScriptName('0011@tower.rsw')).toBe('1@tower');
		expect(mapScriptName('ba_bath')).toBe('ba_bath');
		expect(emitterKey('1@eom', 'emitterInfo')).toBe('_1eom_emitterInfo');
		expect(EFFECT_MSG_ID.MSG_SET_INIT).toBe(0);
		expect(EFFECT_MSG_ID.MSG_SET_NUMBER).toBe(53);
	});

	it('supports EffectToolUtil_ver_2 lookups and lifecycle reset', () => {
		expect(isEffectToolLoaded('prontera')).toBe(false);
		expect(getEffectToolTable('prontera')).toBe(null);
		expect(getEffectToolVersion('prontera')).toBe(0);
		expect(isExistEffectToolValue('prontera', '_prontera_emitterInfo')).toBe(false);

		applyEffectToolData('prontera', {
			effectVersion: 2,
			emitterInfoVersion: 1,
			emitterInfo: { 0: { maxcount: [10] } }
		});

		expect(isEffectToolLoaded('prontera')).toBe(true);
		expect(getEffectToolVersion('prontera')).toBe(2);
		expect(getEmitterInfoVersion('prontera')).toBe(1);
		expect(isExistEffectToolValue('prontera', '_prontera_effect_version')).toBe(true);
		expect(getEffectToolValue('prontera', '_prontera_effect_version')).toBe(2);
		expect(isExistEffectToolValue('prontera', '_prontera_emitterInfo')).toBe(true);
		expect(isExistEffectToolValue('prontera', '_prontera_magicfloorInfo')).toBe(false);
		expect(getEffectToolValue('prontera', 'unknownKey')).toBeUndefined();

		resetEffectTool();
		expect(isEffectToolLoaded('prontera')).toBe(false);
		expect(getEffectToolTable('prontera')).toBe(null);
		expect(getEffectToolVersion('prontera')).toBe(0);
	});

	it('reads all v2 effect tables accurately and tolerates 1-based Lua object keys', () => {
		applyEffectToolData('1@eom', {
			effectVersion: 2,
			emitterInfo: {
				0: {
					maxcount: [50],
					dir1: [1, 2, 3],
					dir2: { 1: -1, 2: -2, 3: -3 },
					gravity: [0, -0.5, 0],
					radius: [4, 5, 6],
					color: [255, 128, 64, 200],
					rate: [10, 20, 30],
					size: [2.5, 5.5, 0],
					life: [1, 3, 0],
					texture: 'smoke.tga',
					speed: [1.5],
					srcmode: [5],
					destmode: [2],
					zenable: [1],
					billboard_off: [1],
					rotate_angle: [10, 20, 30],
					eternity: [1],
					scale: [2, 4]
				}
			},
			animatedEmitterInfo: {
				0: {
					maxcount: [8],
					texture: 'spark.bmp',
					zenable: [0]
				}
			},
			magicfloorInfo: {
				0: {
					Speed: [1.25],
					Size: [30],
					Angle: [45],
					RiseAngle: [15],
					Alpha: [180],
					FullDisplayAngle: [90],
					Height0: [10],
					Height5: [-12],
					Height20: [42]
				}
			},
			evilsPawInfo: {
				0: {
					offsetPos: [0, -40, 0],
					Size: [64],
					Speed: [4]
				}
			},
			ez2strInfo: {
				0: {
					str: 'effect\\splash.str',
					rednerflag: 3,
					scaleratio: 1.5,
					alpharatio: 0.75
				},
				1: {
					str: 'effect\\alt.str',
					renderflag: 5
				}
			},
			windEffectInfo: {
				0: {
					pos: [100, 20, 300],
					particleNum: 6,
					color: [220, 100, 150, 200],
					radius: 14,
					thickness: 0.75,
					height: 60,
					speed: 4.5,
					fullAngle: 180,
					rotateVector: [15, -15],
					srcMode: 5,
					destMode: 7,
					texture: 'effect\\wind.tga'
				}
			}
		});

		const emitters = getEmitterEntries('1@eom');
		expect(emitters).toHaveLength(1);
		expect(emitters[0]).toEqual({
			index: 0,
			maxcount: 50,
			dir1: [1, 2, 3],
			dir2: [-1, -2, -3],
			gravity: [0, -0.5, 0],
			radius: [4, 5, 6],
			color: [255, 128, 64, 200],
			rate: [10, 20],
			size: [2.5, 5.5],
			life: [1, 3],
			texture: 'smoke.tga',
			speed: Math.fround(1.5),
			srcmode: 5,
			destmode: 2,
			zenable: 1,
			billboardOff: 1,
			rotateAngle: [10, 20, 30],
			eternity: 1,
			scale: [2, 4]
		});

		const anims = getAnimatedEmitterEntries('1@eom');
		expect(anims).toHaveLength(1);
		expect(anims[0].maxcount).toBe(8);
		expect(anims[0].texture).toBe('spark.bmp');
		expect(anims[0].zenable).toBe(0);

		const floors = getMagicFloorEntries('1@eom');
		expect(floors).toHaveLength(1);
		expect(floors[0].area).toBe(Math.fround(1.25));
		expect(floors[0].size2).toBe(30);
		expect(floors[0].angle).toBe(45);
		expect(floors[0].riseAngle).toBe(15);
		expect(floors[0].alpha).toBe(180);
		expect(floors[0].fda).toBe(90);
		expect(floors[0].heights[0]).toBe(10);
		expect(floors[0].heights[5]).toBe(-12);
		expect(floors[0].heights[20]).toBe(42);
		expect(floors[0].heights[1]).toBeUndefined();

		const paws = getEvilsPawEntries('1@eom');
		expect(paws).toEqual([
			{
				index: 0,
				offsetPos: [0, -40, 0],
				size: 64,
				speed: 4
			}
		]);

		const ez2 = getEz2StrEntries('1@eom');
		expect(ez2).toEqual([
			{
				index: 0,
				str: 'effect\\splash.str',
				renderFlag: 3,
				scaleRatio: Math.fround(1.5),
				alphaRatio: Math.fround(0.75)
			},
			{
				index: 1,
				str: 'effect\\alt.str',
				renderFlag: 5,
				scaleRatio: undefined,
				alphaRatio: undefined
			}
		]);

		const winds = getWindEffectEntries('1@eom');
		expect(winds).toEqual([
			{
				index: 0,
				pos: [100, 20, 300],
				particleNum: 6,
				color: [220, 100, 150, 200],
				radius: 14,
				thickness: Math.fround(0.75),
				height: 60,
				speed: Math.fround(4.5),
				fullAngle: 180,
				rotateVector: [15, -15],
				srcMode: 5,
				destMode: 7,
				texture: 'effect\\wind.tga'
			}
		]);
	});

	it('respects v0/v1 emitterInfoVersion for zenable and reads legacy Effect entries', () => {
		applyEffectToolData('legacy_v0', {
			effectVersion: 0,
			emitterInfoVersion: 0,
			emitterInfo: {
				0: { maxcount: [20], zenable: [1], billboard_off: [1] }
			},
			Effect: {
				1: { Type: [1025], ID: [0], Size: [15], Height2: [7] },
				// Missing ID -> skipped safely
				2: { Type: [1025] }
			}
		});

		const v0Emitters = getEmitterEntries('legacy_v0', { legacy: true });
		expect(v0Emitters[0].zenable).toBeUndefined();
		expect(v0Emitters[0].billboardOff).toBeUndefined();

		const v1Emitters = getEmitterEntries('legacy_v0', { legacy: true, emitterVersion: 1 });
		expect(v1Emitters[0].zenable).toBe(1);

		const others = getOtherEffectEntries('legacy_v0');
		expect(others).toHaveLength(1);
		expect(others[0].type).toBe(1025);
		expect(others[0].id).toBe(0);
		expect(others[0].size2).toBe(15);
		expect(others[0].heights[2]).toBe(7);
	});

	it('returns fail-safe values when properties are omitted, partial, null, or malformed', () => {
		const partialEntry = {
			partialVec: [10],
			zeroBasedVec: { 0: 100, 1: 20, 2: 300 },
			sparseZeroBasedVec: { 0: 100, 2: 300 },
			sparseOneBasedVec: { 1: 100, 3: 300 },
			missingFirstOneBasedVec: { 2: 20, 3: 300 },
			badScalar: 'not-a-number',
			boolScalar: true,
			nullField: null,
			emptyStr: ''
		};

		expect(getEntryInt(partialEntry, 'missing', 42)).toBe(42);
		expect(getEntryInt(partialEntry, 'badScalar', 42)).toBe(42);
		expect(getEntryInt(partialEntry, 'boolScalar', 42)).toBe(42);
		expect(getEntryInt(partialEntry, 'nullField', 42)).toBe(42);
		expect(getEntryUint32(partialEntry, 'missing', undefined)).toBeUndefined();
		expect(getEntryFloat(partialEntry, 'missing', undefined)).toBeUndefined();
		expect(getEntryString(partialEntry, 'missing', undefined)).toBeUndefined();
		expect(getEntryString(partialEntry, 'emptyStr', undefined)).toBe('');
		expect(getEntryVector(partialEntry, 'missing', 3, 'float')).toBe(null);
		expect(getEntryVector(partialEntry, 'badScalar', 3, 'float')).toBe(null);
		expect(getEntryVector(partialEntry, 'partialVec', 3, 'float', 0)).toEqual([10, 0, 0]);
		expect(getEntryVector(partialEntry, 'zeroBasedVec', 3, 'float', 0)).toEqual([100, 20, 300]);
		expect(getEntryVector(partialEntry, 'sparseZeroBasedVec', 3, 'float', 0)).toEqual([100, 0, 300]);
		expect(getEntryVector(partialEntry, 'sparseOneBasedVec', 3, 'float', 0)).toEqual([100, 0, 300]);
		expect(getEntryVector(partialEntry, 'missingFirstOneBasedVec', 3, 'float', 0)).toEqual([0, 20, 300]);
		expect(getEntryHeights(null)).toHaveLength(21);
		expect(getEntryHeights(partialEntry)[0]).toBeUndefined();

		applyEffectToolData('wind_sparse', {
			effectVersion: 2,
			windEffectInfo: {
				0: { pos: { 0: 100, 1: 20, 2: 300 }, color: { 1: 220, 3: 150 } },
				1: { pos: { 1: 100, 3: 300 } }
			}
		});
		const sparseWinds = getWindEffectEntries('wind_sparse');
		expect(sparseWinds[0].pos).toEqual([100, 20, 300]);
		expect(sparseWinds[0].color).toEqual([220, 255, 150, 255]);
		expect(sparseWinds[1].pos).toEqual([100, 0, 300]);

		applyEffectToolData('partial_map', {
			effectVersion: 2,
			emitterInfo: {
				0: {},
				badIndex: { maxcount: [10] },
				1: null
			},
			magicfloorInfo: { 0: {} },
			evilsPawInfo: { 0: {} },
			ez2strInfo: { 0: {} },
			windEffectInfo: { 0: {} }
		});

		const emitters = getEmitterEntries('partial_map');
		expect(emitters).toHaveLength(1);
		expect(emitters[0]).toEqual({
			index: 0,
			maxcount: undefined,
			dir1: null,
			dir2: null,
			gravity: null,
			radius: null,
			color: null,
			rate: null,
			size: null,
			life: null,
			texture: undefined,
			speed: undefined,
			srcmode: undefined,
			destmode: undefined,
			zenable: undefined,
			billboardOff: undefined,
			rotateAngle: null,
			eternity: undefined,
			scale: null
		});
		expect(getMagicFloorEntries('partial_map')).toHaveLength(1);
		expect(getEvilsPawEntries('partial_map')).toHaveLength(1);
		expect(getEz2StrEntries('partial_map')).toHaveLength(1);
		expect(getWindEffectEntries('partial_map')).toHaveLength(1);
	});

	it('attempts to load EffectTool scripts even when Configs loadLua is false', async () => {
		Configs.set('loadLua', false);
		const requestedPaths = [];
		const loadSpy = vi.spyOn(Client, 'loadFile').mockImplementation((path, _onLoad, onError) => {
			requestedPaths.push(path);
			setTimeout(() => onError(new Error('not found')), 0);
		});
		try {
			const loaded = await loadEffectTool('1@whl');
			expect(loaded).toBe(false);
			expect(requestedPaths).toEqual([
				'data/luafiles514/lua files/effecttool/1@whl.lub',
				'data/luafiles514/lua files/effecttool/1@whl.lua'
			]);
		} finally {
			loadSpy.mockRestore();
		}
	});

	it('deduplicates concurrent loads, falls back to .lua once when .lub is missing, and caches missing results', async () => {
		const requestedPaths = [];
		const loadSpy = vi.spyOn(Client, 'loadFile').mockImplementation((path, _onLoad, onError) => {
			requestedPaths.push(path);
			setTimeout(() => onError(new Error('not found')), 0);
		});
		try {
			const [a, b] = await Promise.all([loadEffectTool('prontera'), loadEffectTool('prontera')]);
			expect(a).toBe(false);
			expect(b).toBe(false);
			expect(requestedPaths).toEqual([
				'data/luafiles514/lua files/effecttool/prontera.lub',
				'data/luafiles514/lua files/effecttool/prontera.lua'
			]);
			expect(isEffectToolLoaded('prontera')).toBe(true);

			// Subsequent load hits completed cache without issuing further Client.loadFile requests
			const c = await loadEffectTool('prontera');
			expect(c).toBe(false);
			expect(requestedPaths).toHaveLength(2);
		} finally {
			loadSpy.mockRestore();
		}
	});

	it('invalidates in-flight loads when resetEffectTool is called', async () => {
		let triggerError;
		const loadSpy = vi.spyOn(Client, 'loadFile').mockImplementation((_path, _onLoad, onError) => {
			triggerError = () => onError(new Error('not found'));
		});
		try {
			const promise = loadEffectTool('1@eom');
			resetEffectTool();
			triggerError();
			const ok = await promise;
			expect(ok).toBe(false);
			expect(isEffectToolLoaded('1@eom')).toBe(false);
		} finally {
			loadSpy.mockRestore();
		}
	});
});
