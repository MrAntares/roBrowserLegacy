import { describe, expect, it } from 'vitest';
import SK from 'DB/Skills/SkillConst.js';
import JobId from 'DB/Jobs/JobConst.js';
import { CAST_MOTION, castMotion } from 'DB/Skills/CastAuraTable.js';
import { statePose, skillClassPose, TICK_MS } from 'DB/Skills/StatePose.js';

// CPc::SetState / CGameActor::SetState's pose for the states CGameMode::NotifySkillCasting sets on a caster
// (GetSkillActionInfo's motion): the sprite action (WeaponActionBase / JobActionBase, as Entity.ACTION) and the
// SetFrameSequence / SetAnimationSequence schedule, a frame per sequenceInterval 24 ms ticks

const castPose = (skillId, job = JobId.NOVICE, random) => statePose(castMotion(skillId), job, random);

describe('cast pose', () => {
	it("gives every cast state but stand, cast and no change a pose", () => {
		const states = new Set(Object.values(CAST_MOTION));
		for (const state of states) {
			if (state === 0 || state === 8 || state === -1) {
				expect(statePose(state, JobId.NOVICE)).toBeUndefined();
			} else {
				expect(statePose(state, JobId.NOVICE), 'state ' + state).toBeDefined();
			}
		}
	});

	it("crouches over THROW's frames 0 to 4 for Acid Demonstration and Slim Pitcher (ST_THROW2)", () => {
		const pose = castPose(SK.CR_ACIDDEMONSTRATION);
		expect(pose).toEqual({ action: 'ATTACK1', frames: [0, 1, 2, 3, 4], interval: 10 * TICK_MS, loop: false });
		expect(castPose(SK.CR_SLIMPITCHER)).toEqual(pose);
	});

	it("holds ATTACK2's frame 0 for the READYSHOT casts (Sharp Shooting, Arrow Shower, Arrow Vulcan)", () => {
		for (const skill of [SK.SN_SHARPSHOOTING, SK.AC_SHOWER, SK.CG_ARROWVULCAN]) {
			expect(castPose(skill)).toEqual({ action: 'ATTACK3', frames: [0], interval: 160, loop: false });
		}
	});

	it('plays the attack, pick-up, throw and attack-wait actions once', () => {
		expect(castPose(SK.SM_BASH)).toEqual({ action: 'ATTACK' });
		expect(castPose(SK.HT_ANKLESNARE)).toEqual({ action: 'PICKUP' });
		expect(castPose(SK.KN_SPEARBOOMERANG)).toEqual({ action: 'ATTACK1' });
		expect(castPose(SK.TF_THROWSTONE)).toEqual({ action: 'READYFIGHT' });
	});

	it('dances back and forth over the skill frames 1-3 for the Wanderer / Minstrel casts', () => {
		expect(castPose(SK.WM_LULLABY_DEEPSLEEP)).toEqual({
			action: 'SKILL',
			frames: [1, 2, 3, 2],
			interval: 160,
			loop: true
		});
	});

	it("picks the Kagerou and Gunslinger ready frames by rand() % 2", () => {
		expect(castPose(SK.KO_KYOUGAKU, JobId.KAGEROU, () => 0).frames).toEqual([2]);
		expect(castPose(SK.KO_KYOUGAKU, JobId.KAGEROU, () => 1).frames).toEqual([3]);
		expect(castPose(SK.GS_TRACKING, JobId.GUNSLINGER, () => 0).frames).toEqual([1]);
		expect(castPose(SK.GS_TRACKING, JobId.GUNSLINGER, () => 1).frames).toEqual([2]);
		expect(castPose(SK.GS_DUST)).toEqual({ action: 'ATTACK1', frames: [0], interval: 160, loop: false });
		expect(castPose(SK.KO_BAKURETSU)).toEqual({ action: 'SKILL', frames: [2, 3, 4, 5], interval: 96, loop: false });
	});

	it('jumps (ST_READYJUMP), falls (ST_RL_FALLEN_ANGEL) and holds the Doram cast (ST_SU_BEGIN_SKILL)', () => {
		expect(castPose(SK.TK_HIGHJUMP).frames).toEqual([0, 0, 0, 1, 1]);
		expect(castPose(SK.TK_HIGHJUMP).action).toBe('ATTACK1');
		expect(castPose(SK.RL_FALLEN_ANGEL)).toEqual({ action: 'IDLE', frames: [0, 0, 0, 1, 1], interval: 320, loop: false });
		expect(castPose(SK.SU_PICKYPECK)).toEqual({ action: 'ATTACK1', frames: [0], interval: 160, loop: false });
	});

	it("takes ST_SKILL's action by job (CPc::JobActionBase) and its frame sequence", () => {
		expect(statePose(7, JobId.WIZARD)).toEqual({ action: 'SKILL' });
		expect(statePose(7, JobId.CRUSADER)).toEqual({ action: 'READYFIGHT' });
		expect(statePose(7, JobId.DO_SUMMONER)).toEqual({ action: 'ATTACK2' });
		expect(statePose(7, JobId.MONK).frames).toEqual([0]);
		expect(statePose(7, JobId.NINJA).frames).toEqual([2, 3, 4, 5]);
		expect(statePose(7, JobId.GUNSLINGER)).toEqual({ action: 'SKILL', frames: [0, 1, 2, 3], interval: 64, loop: false });
	});
});

// CGameActor::SetState 60-81: the Druid / Karnos / Alitea skill classes' motions, a SetFrameSequence at
// sequenceInterval 6 over 500 ms with no SetAction (so no SKILL action, whose frame 5 is the tree)
describe('skill class pose', () => {
	it("plays Ice Totem's ATTACK frames 1-7 for 500 ms (state 62)", () => {
		expect(skillClassPose(62)).toEqual({
			action: 'ATTACK2',
			frames: [1, 2, 3, 4, 5, 6, 7],
			interval: 6 * TICK_MS,
			loop: false,
			duration: 500
		});
	});

	it('uses ATTACK2 (88) for the Werewolf states and loops the Wereraptor ones', () => {
		expect(skillClassPose(70).action).toBe('ATTACK3');
		expect(skillClassPose(73).frames).toEqual([3, 4, 5, 6, 7]);
		expect(skillClassPose(78)).toMatchObject({ action: 'ATTACK2', frames: [1, 2, 3, 4], loop: true });
		expect(skillClassPose(75)).toMatchObject({ action: 13, frames: [2, 3, 4, 5], loop: true });
	});

	it('holds the tree, SKILL frame 5, for Nature Protection (state 81) until it is lifted', () => {
		expect(skillClassPose(81)).toMatchObject({ action: 'SKILL', frames: [5], duration: Infinity });
	});

	it('has no pose for other states', () => {
		expect(skillClassPose(7)).toBeUndefined();
		expect(skillClassPose(74)).toBeUndefined();
	});
});
