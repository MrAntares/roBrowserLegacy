import { describe, expect, it, vi } from 'vitest';

const loads = [];
vi.mock('Core/Client.js', () => ({
	default: {
		loadFile(file, onload) {
			loads.push(file);
			onload();
		}
	}
}));
vi.mock('Preferences/Map.js', () => ({ default: { mineffect: false } }));
vi.mock('Renderer/Effects/RagEffect/CppRuntime.js', () => ({
	PreloadResource: vi.fn(() => Promise.resolve())
}));
vi.mock('DB/Skills/SkillEffect.js', () => ({
	default: {
		1: { effectId: ['strfx', 7], hitEffectOnce: true },
		2: { groundEffectIdByLevel: [[8]], successEffectIdOnCaster: 'sprfx' }
	}
}));
vi.mock('DB/Skills/CastAuraTable.js', () => ({ default: { 1: 9 } }));
vi.mock('DB/Effects/EffectTable.js', () => ({
	default: {
		strfx: [{ type: 'STR', file: 'a/b', texturePath: 'a/', min: 'a/min_b' }],
		7: [{ type: 'CYLINDER', textureName: 'ring' }],
		8: [{ type: 'STR', file: 'ground', rand: [1, 3] }],
		9: [{ type: 'STR', file: 'aura' }],
		sprfx: [{ type: 'SPR', file: 'spark' }]
	}
}));

const { rowEffectIds, skillFiles, preloadSkills } = await import('Renderer/Effects/EffectPreload.js');
const { PreloadResource } = await import('Renderer/Effects/RagEffect/CppRuntime.js');

describe('EffectPreload', () => {
	it("collects every effect field of a skill's row", () => {
		expect(rowEffectIds({ effectId: ['x', 7], hitEffectOnce: true, groundEffectIdByLevel: [[8]] })).toEqual([
			'x',
			7,
			8
		]);
	});

	it("lists the STR files of a skill's effects and its cast aura, the minimum ones when asked", () => {
		expect(skillFiles(1, false).map(f => f.file)).toEqual([
			'data/texture/effect/a/b.str',
			'data/texture/effect/aura.str'
		]);
		expect(skillFiles(1, true)[0].file).toBe('data/texture/effect/a/min_b.str');
	});

	it('lists a sprite effect as its .spr and .act, and skips a random file name', () => {
		expect(skillFiles(2, false).map(f => f.file)).toEqual([
			'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/spark.spr',
			'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/spark.act'
		]);
	});

	it('loads each file once, and warms the converted player for a .str', async () => {
		preloadSkills([{ SKID: 1 }, { SKID: 1 }, { SKID: 2 }]);
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(loads).toEqual([
			'data/texture/effect/a/b.str',
			'data/texture/effect/aura.str',
			'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/spark.spr',
			'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/spark.act'
		]);
		expect(PreloadResource).toHaveBeenCalledWith('a\\b.str');
		expect(PreloadResource).toHaveBeenCalledWith('aura.str');
	});
});
