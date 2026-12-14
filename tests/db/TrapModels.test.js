import { describe, expect, it } from 'vitest';
import EffectTable from 'DB/Effects/EffectTable.js';
import SkillUnit, { SkillUnitModel } from 'DB/Skills/SkillUnit.js';

// CSkill::ShowModel (Skill.cpp) stands each trap's GetTrapModelName model on its cell at its native size, which is
// RsmEffect's scale 0.2 (a map's models, RSW / 5); its default 0.075 drew the traps at about a third of that
describe("the traps' models (CSkill::GetTrapModelName)", () => {
	it('draws every trap row at its native size', () => {
		const rows = new Set([...Object.values(SkillUnit), ...Object.values(SkillUnitModel)].filter(name => typeof name === 'string' && name.startsWith('ef_trap_')));
		expect(rows.size).toBeGreaterThan(15);
		for (const name of rows) {
			for (const part of EffectTable[name]) {
				expect(part.type, name).toMatch(/^RSM2?$/);
				expect(part.scale, name).toBe(0.2);
			}
		}
	});
});
