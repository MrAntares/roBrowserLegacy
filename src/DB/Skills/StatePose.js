/**
 * DB/Skills/StatePose.js
 *
 * The pose a player takes in a client state: the sprite action and frame schedule CPc::SetState / CGameActor::SetState
 * (RenderObject.cpp, Player.cpp) give it, for the states CGameMode::NotifySkillCasting sets on a caster
 * (CSession::GetSkillActionInfo's motion, CAST_MOTION in CastAuraTable.js).
 *
 * The client's action is CGameActor::WeaponActionBase(state) (CPc::JobActionBase for ST_SKILL), a sprite action
 * (SPRITE_ACTION_*, 8 directions each); roBrowser's player action is that number / 8, named in Entity.ACTION:
 *   STAND 0 IDLE, PICKUP 24 PICKUP, ATTACKWAIT 32 READYFIGHT, THROW 40 ATTACK1, ATTACK 80 ATTACK2,
 *   ATTACK2 88 ATTACK3, SKILL 96 SKILL.
 *
 * SetFrameSequence / SetAnimationSequence step a frame every sequenceInterval ProcessMotion calls (one a 16 ms game
 * tick: the scene's OnProcess in CGameMode's GetSkipFrameCount loop, InitTimer(60)) and hold
 * the last one once the sequence ends (or its deadline passes: isMotionFinished). A pose with frames gives that
 * schedule; one without plays its action once and holds the last frame (SetAction(action, n, 1)).
 */

import JobId from 'DB/Jobs/JobConst.js';

/**
 * a ProcessMotion call: the game's 16 ms tick (frameFreq = 1000 / 60), not the 24 ms of an action's frame
 * (timeGetTime() / 24), which only SetAction's playback counts in
 */
export const TICK_MS = 16;

/** CPc::JobActionBase(ST_SKILL): the jobs whose skill action is SPRITE_ACTION_ATTACKWAIT */
const SKILL_ATTACKWAIT_JOBS = new Set([
	JobId.CRUSADER,
	JobId.BARD,
	JobId.DANCER,
	JobId.GUNSLINGER,
	JobId.CRUSADER_B,
	JobId.BARD_B,
	JobId.DANCER_B,
	JobId.TAEKWON,
	JobId.STAR,
	JobId.STAR2,
	JobId.TAEKWON_B,
	JobId.STAR_B,
	JobId.GUNSLINGER_B,
	JobId.STAR2_B,
	JobId.STAR_EMPEROR,
	JobId.STAR_EMPEROR_B,
	JobId.STAR_EMPEROR2,
	JobId.STAR_EMPEROR2_B,
	JobId.SKY_EMPEROR,
	JobId.SKY_EMPEROR2
]);

/** CPc::JobActionBase(ST_SKILL): the jobs whose skill action is SPRITE_ACTION_ATTACK */
const SKILL_ATTACK_JOBS = new Set([
	JobId.DO_SUMMONER,
	JobId.DO_CART_SUMMONER1,
	JobId.DO_SUMMONER_B,
	4221, // JT_DO_CART_SUMMONER_B
	JobId.SPIRIT_HANDLER,
	JobId.SPIRIT_HANDLER_RIDING1,
	JobId.DRUID,
	JobId.DRUID_B,
	JobId.KARNOS,
	JobId.KARNOS_B,
	JobId.ALITEA
]);

/**
 * CPc::JobActionBase(ST_SKILL): the skill state's sprite action, which SetAction plays (and whose speed sets
 * render.speed): the attack-wait action for some jobs, the attack for others, else the skill action
 *
 * @param {number} job
 * @returns {string} Entity.ACTION's name
 */
export function skillActionBase(job) {
	if (SKILL_ATTACKWAIT_JOBS.has(job)) {
		return 'READYFIGHT';
	}
	return SKILL_ATTACK_JOBS.has(job) ? 'ATTACK2' : 'SKILL';
}

/** CPc::SetState(ST_SKILL): the jobs that hold the skill action's frame 0 for 400 ms */
const SKILL_HOLD_JOBS = new Set([
	JobId.BARD_H,
	JobId.DANCER_H,
	JobId.CRUSADER_H,
	JobId.ROYAL_GUARD,
	JobId.ROYAL_GUARD_H,
	JobId.MONK,
	JobId.MONK_H,
	JobId.MONK_B,
	JobId.SURA,
	JobId.SURA_H,
	JobId.SURA_B,
	JobId.INQUISITOR
]);

const NINJA_JOBS = new Set([JobId.NINJA, JobId.NINJA_B]);
const GUNSLINGER_JOBS = new Set([JobId.GUNSLINGER, JobId.GUNSLINGER_B]);

/**
 * @param {number} interval ticks a frame (sequenceInterval)
 * @param {number[]} frames
 * @param {boolean} [loop]
 */
function sequence(action, interval, frames, loop = false) {
	return { action, frames, interval: interval * TICK_MS, loop };
}

/** SetFrameSequence(action, first, last, ...): frames first..last */
function range(first, last) {
	const frames = [];
	for (let f = first; f <= last; f++) {
		frames.push(f);
	}
	return frames;
}

/**
 * The pose CPc::SetState(state) gives a player (no monster transform).
 *
 * @param {number} state ST_* (ActorEnums.h)
 * @param {number} job the player's job
 * @param {function} [random] rand() % 2 for ST_NINJAREADY / ST_GUNREADY: 0 or 1
 * @return {{action: string, frames?: number[], interval?: number, loop?: boolean}|undefined} the Entity.ACTION
 *   name, with a frame schedule (interval in ms); undefined for a state this table does not cover (ST_BEGIN_SKILL,
 *   ST_STAND and -1 are onEntityCastSkill's own)
 */
export function statePose(state, job, random = () => (Math.random() < 0.5 ? 0 : 1)) {
	switch (state) {
		case 2: // ST_ATTACK: the attack action (CGameActor::SetState(ST_ATTACK / ST_ATTACK2), SetAction(action, 3, 1))
			return { action: 'ATTACK' };
		case 5: // ST_PICKUP: SetAction(SPRITE_ACTION_PICKUP, 6, 1)
			return { action: 'PICKUP' };
		case 7: {
			// ST_SKILL: SetAction(JobActionBase(ST_SKILL), 6, 1), then a frame sequence of the skill action for some
			if (SKILL_HOLD_JOBS.has(job)) {
				return sequence('SKILL', 4, [0]);
			}
			if (NINJA_JOBS.has(job)) {
				return sequence('SKILL', 4, range(2, 5));
			}
			if (GUNSLINGER_JOBS.has(job)) {
				return sequence('SKILL', 4, range(0, 3));
			}
			return { action: skillActionBase(job) };
		}
		case 11: // ST_ATTACKWAIT: SetAction(SPRITE_ACTION_ATTACKWAIT, 6, 1)
			return { action: 'READYFIGHT' };
		case 12: // ST_THROW: SetAction(SPRITE_ACTION_THROW, 3, 1)
			return { action: 'ATTACK1' };
		case 16: // ST_DANCE: SetFrameSequence(SKILL, 1, 3, 0, 0, 1, 99999999, 1), back and forth
			return sequence('SKILL', 10, [1, 2, 3, 2], true);
		case 17: // ST_SING: SetFrameSequence(SKILL, 1, 3, SKILL, 1, 1, 99999999, 1)
			return sequence('SKILL', 10, [1, 2, 3], true);
		case 18: // ST_READYSHOT: ATTACK2's frame 0, 3000 ms
			return sequence('ATTACK3', 10, [0]);
		case 19: // ST_READYJUMP: SetAnimationSequence(THROW 0, 0, 0, 1, 1), 3000 ms
			return sequence('ATTACK1', 10, [0, 0, 0, 1, 1]);
		case 28: // ST_THROW2: SetAnimationSequence(THROW 0, 1, 2, 3, 4), 1000 ms
			return sequence('ATTACK1', 10, [0, 1, 2, 3, 4]);
		case 35: // ST_NINJASKILL1: SetFrameSequence(SKILL, 0, 1, ...), 500 ms
			return sequence('SKILL', 6, range(0, 1));
		case 36: // ST_NINJASKILL2: SetFrameSequence(SKILL, 2, 5, ...), 1000 ms
			return sequence('SKILL', 6, range(2, 5));
		case 37: // ST_NINJAREADY: SKILL frame 2 or 3 (rand() % 2), 500 ms
			return sequence('SKILL', 10, [random() ? 3 : 2]);
		case 41: // ST_GUNREADY: SKILL frame 1 or 2 (rand() % 2), 500 ms
			return sequence('SKILL', 10, [random() ? 2 : 1]);
		case 42: // ST_GUNREADY2: THROW's frame 0, 500 ms
			return sequence('ATTACK1', 10, [0]);
		case 46: // ST_RL_FALLEN_ANGEL: SetAnimationSequence(STAND 0, 0, 0, 1, 1), interval 20, 3000 ms
			return sequence('IDLE', 20, [0, 0, 0, 1, 1]);
		case 49: // ST_SU_SCRATCH: SetFrameSequence(ATTACK2, 0, 7, ...), 1000 ms
			return sequence('ATTACK3', 6, range(0, 7));
		case 50: // ST_SU_BEGIN_SKILL: THROW's frame 0, 9999999 ms
			return sequence('ATTACK1', 10, [0]);
		case 51: // ST_SJ_FLASHKICK: SetAnimationSequence(THROW 2, 3, 4, 4, 4), interval 4, 500 ms
			return sequence('ATTACK1', 4, [2, 3, 4, 4, 4]);
		default:
			return skillClassPose(state);
	}
}

/**
 * CGameActor::SetState's states 60-81, the skill classes' cast and attack motions (GetSkillCastMotion,
 * GetSkillAttackMotion: the Druids', the Alitea's...): SetFrameSequence(action, first, last, action, finish, 1,
 * 500, loop) at sequenceInterval 6, no SetAction. [WeaponActionBase's sprite action, first, last, loop]
 * The finish frame is left out: ProcessMotion shows it only once a sequence that does not loop has passed its last
 * frame, and in each of those it is the last frame. A looping one whose finish action is not 0 (all of these) goes
 * back to its first frame until the deadline, so 79's finish frame 4 never shows.
 * State 74 has no case in SetState (WeaponActionBase gives it action 104, but no skill class returns it).
 */
const SKILL_CLASS_SEQUENCES = {
	60: [80, 0, 0], // the earth cast: the attack's frame 0
	61: [96, 0, 0], // the spell cast
	62: [80, 1, 7],
	63: [80, 1, 7],
	64: [96, 1, 4],
	65: [96, 1, 4],
	66: [96, 0, 0], // the howl cast
	67: [96, 1, 5],
	68: [96, 1, 5],
	69: [80, 0, 8],
	70: [88, 0, 7],
	71: [80, 4, 8],
	72: [80, 0, 4],
	73: [88, 3, 7],
	75: [104, 2, 5, true],
	76: [88, 0, 7],
	77: [88, 3, 7],
	78: [80, 1, 4, true],
	79: [80, 1, 8, true], // SetFrameSequence(action, 1, 8, action, 4, 1, 500, 1): the finish frame 4 is not reached
	80: [96, 0, 5, true],
	81: [96, 5, 5] // ST_NATURE_PROTECTION: the tree, 9999999 ms
};

/** the sprite actions (SPRITE_ACTION_*) as Entity.ACTION names; 104 has no name, its index is used */
const SPRITE_ACTION_NAMES = { 80: 'ATTACK2', 88: 'ATTACK3', 96: 'SKILL' };

/** a frame sequence's deadline (ms), after which the actor stands (isMotionFinished) */
export const FRAME_SEQUENCE_MS = 500;

/**
 * The pose of a skill class's state (60-81), with the sequence's deadline
 *
 * @param {number} state
 * @return {{action: string|number, frames: number[], interval: number, loop: boolean, duration: number}|undefined}
 *   action: Entity.ACTION's name, or the action's index for SPRITE_ACTION 104
 */
export function skillClassPose(state) {
	const entry = SKILL_CLASS_SEQUENCES[state];
	if (!entry) {
		return undefined;
	}
	const [spriteAction, first, last, loop = false] = entry;
	return {
		...sequence(SPRITE_ACTION_NAMES[spriteAction] || spriteAction / 8, 6, range(first, last), loop),
		duration: state === 81 ? Infinity : FRAME_SEQUENCE_MS
	};
}

export default statePose;
