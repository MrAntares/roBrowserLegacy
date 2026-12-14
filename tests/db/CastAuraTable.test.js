import { describe, expect, it } from 'vitest';
import SK from 'DB/Skills/SkillConst.js';
import { castAuraId, castMotion } from 'DB/Skills/CastAuraTable.js';

// CSession::GetSkillActionInfo's effect id: the cast aura LaunchSkillActorEffect puts on the caster

describe('cast aura', () => {
	it("turns a spell's EF_BEGINSPELL by the cast's element, as the client's ELE_* numbering", () => {
		// neutral, water, earth, fire, wind, poison, holy; dark and the rest keep EF_BEGINSPELL
		expect([0, 1, 2, 3, 4, 5, 6, 7, 9].map(property => castAuraId(SK.MG_FIREBOLT, property, 0, false))).toEqual([
			12, 54, 56, 55, 57, 59, 58, 12, 12
		]);
	});

	it('gives some skills their own aura, and some none', () => {
		// EF_NEW_MOON_SLASH, EF_NEW_FROSTMISTY, EF_NEW_HEAL_YELLOW; EF_NONE
		expect(castAuraId(SK.WL_COMET, 0, 0, false)).toBeGreaterThan(0);
		expect(castAuraId(SK.WL_COMET, 3, 0, false)).toBe(castAuraId(SK.WL_COMET, 0, 0, false));
		expect(castAuraId(SK.SR_HOWLINGOFLION, 0, 0, false)).toBe(-1);
	});

	it('picks by "minimise effects", by job for Asura Strike, and has a default', () => {
		expect(castAuraId(SK.WL_SUMMONFB, 0, 0, true)).not.toBe(castAuraId(SK.WL_SUMMONFB, 0, 0, false));
		expect(castAuraId(SK.MO_EXTREMITYFIST, 0, 15, false)).not.toBe(castAuraId(SK.MO_EXTREMITYFIST, 0, 4016, false));
		// not listed: EF_BASH, but none in the 4th job ranges
		expect(castAuraId(1, 0, 0, false)).toBe(16);
		expect(castAuraId(5450, 0, 0, false)).toBe(-1);
	});
});

describe('cast motion', () => {
	it("gives GetSkillActionInfo's state, the C++ fall-through followed, and none for the default's skills", () => {
		// ST_STAND for Chase Walk and Preserve, ST_BEGIN_SKILL for Meteor Assault (falls to EF_BEGINSPELL7's return)
		expect(castMotion(SK.ST_CHASEWALK)).toBe(0);
		expect(castMotion(SK.ST_PRESERVE)).toBe(0);
		expect(castMotion(SK.ASC_METEORASSAULT)).toBe(8);
		expect(castMotion(SK.SN_SHARPSHOOTING)).toBe(18);
		// the Kagerou casts, from the first switch; the summons' block (case WL_SUMMONSTONE: {)
		expect(castMotion(SK.KO_BAKURETSU)).toBe(36);
		expect(castMotion(SK.WL_SUMMONFB)).toBe(7);
		expect(castMotion(SK.WL_SUMMONSTONE)).toBe(7);
		// named with no motion of its own: ST_BEGIN_SKILL; not named: CSkillActionMgr::GetSkillCastMotion decides
		expect(castMotion(SK.MG_FIREBOLT)).toBe(8);
		expect(castMotion(SK.NV_FIRSTAID)).toBeUndefined();
	});
});
