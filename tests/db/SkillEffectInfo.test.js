import { describe, expect, it, vi } from 'vitest';

// CSession::PlaySkillTargetEffect / PlaySkillGroundEffect (JobInheritance.cpp) read data.grf's
// SkillEffectInfoList.lub (SkillEffectInfo.js). Side by side, Kunai Explosion's smoke bursts (effect 990) were
// missing: both were stubs that read nothing.

const rt = await import('Renderer/Effects/RagEffect/CppRuntime.js');
const { SKILL_EFFECT_INFO } = await import('Renderer/Effects/RagEffect/SkillEffectInfo.js');

function actor() {
	const launched = [];
	return { launched, render: { accountId: 7, position: rt.vec3(1, 2, 3) }, LaunchEffect: id => launched.push(id) };
}

describe('PlaySkillTargetEffect', () => {
	it("launches Kunai Explosion's listed effect on its target", () => {
		const target = actor();
		vi.spyOn(rt.g_effectMgr, 'HasAllocator').mockReturnValue(false);
		expect(rt.g_session.PlaySkillTargetEffect(3006, 1, actor(), target)).toBe(true);
		expect(target.launched).toEqual([990]);
		vi.restoreAllMocks();
	});

	it('stops PlaySkillEffect for a listed skill with no effect, and not for one the list lacks', () => {
		expect(SKILL_EFFECT_INFO[3011]).toEqual({});
		expect(rt.g_session.PlaySkillTargetEffect(3011, 1, actor(), actor())).toBe(true);
		expect(rt.g_session.PlaySkillTargetEffect(5, 1, actor(), actor())).toBe(false);
	});
});

describe('PlaySkillGroundEffect', () => {
	it("spawns Swirling Petal's three ground effects at the cell", () => {
		const spawn = vi.spyOn(rt.g_effectMgr, 'Spawn').mockReturnValue(null);
		vi.spyOn(rt.g_effectMgr, 'HasAllocator').mockReturnValue(true);
		expect(rt.g_session.PlaySkillGroundEffect(3009, rt.vec3(5, 0, 5))).toBe(true);
		expect(spawn.mock.calls.map(call => [call[0], call[1]])).toEqual([
			[0, 984],
			[0, 1000],
			[0, 1002]
		]);
		vi.restoreAllMocks();
	});
});

describe('LaunchLuaSkillEffect', () => {
	// ReceiveSkillUse's default case: side by side, Espa's dark smoke (EF_SMA_BLACK) over its target was missing
	it("launches Espa's source effect and moves it onto the target (IsOnTarget)", () => {
		vi.spyOn(rt.g_effectMgr, 'HasAllocator').mockReturnValue(false);
		const sent = [];
		const source = actor();
		source.LaunchEffect = id => {
			source.launched.push(id);
			return { SendMsg: (...args) => sent.push(args) };
		};
		const target = actor();
		expect(rt.g_session.LaunchLuaSkillEffect(2602, 10, source, target)).toBe(true);
		expect(source.launched).toEqual([1204]);
		expect(sent.map(args => [args[1], args[3]])).toEqual([[14, target.render.position]]);
		expect(rt.g_session.LaunchLuaSkillEffect(5, 1, source, target)).toBe(false);
		vi.restoreAllMocks();
	});
});
