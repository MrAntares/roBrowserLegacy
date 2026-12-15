import { describe, expect, it } from 'vitest';
import SkillId from 'DB/Skills/SkillConst.js';
import { castSize, scopeTexture } from 'Renderer/Effects/MagicTargetSim.js';

// CGroundScope (LaunchSkillCastEffect): the rune on a ground skill's target cell for the cast time

describe('CGroundScope', () => {
	it("draws Comet's, Poison Smoke's and Competentia's own rune, and magic_target.tga for the rest", () => {
		expect(scopeTexture(SkillId.WL_COMET, false)).toEqual({
			file: 'new_comet/new_comet_cast_magicrune/new_comet_cast_magicrune.tga',
			alphaScale: 1
		});
		expect(scopeTexture(SkillId.GC_POISONSMOKE, true).file).toBe(
			'mineffect/new_poisonsmoke/new_poisonsmoke_cast/poi_magic_circle_1.tga'
		);
		expect(scopeTexture(SkillId.GC_POISONSMOKE, false).file).toBe(
			'new_poisonsmoke/new_poisonsmoke_cast/poi_magic_circle_1.tga'
		);
		// Competentia's alpha is 0.6 of the others'
		expect(scopeTexture(SkillId.CD_COMPETENTIA, false).alphaScale).toBe(0.6);
		expect(scopeTexture(SkillId.RK_DRAGONBREATH, false)).toEqual({ file: 'magic_target.tga', alphaScale: 1 });
	});

	it("spans 20 cells for Comet (area 18) and 11 for Dragon Breath (area 9)", () => {
		expect(castSize(SkillId.WL_COMET)).toBe(20);
		expect(castSize(SkillId.RK_DRAGONBREATH)).toBe(11);
	});

	it("rings Ice Pillar's cell with 9 cells and Glacier Monolith's with 11 (the skill classes' scope 7 and 9)", () => {
		expect(castSize(6561)).toBe(9);
		expect(castSize(6592)).toBe(11);
	});
});
