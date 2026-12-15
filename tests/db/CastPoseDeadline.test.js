import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import statePose from 'DB/Skills/StatePose.js';

// A skill class's cast pose (CGameActor::SetState 60-81 from NotifySkillCasting) ends at its frame sequence's
// deadline as a used skill's does (CRenderObject::ProcessMotion), so the caster stands ready to fight after it.
// MapEngine/Entity.js is read as text; its pose helpers run on a stand-in entity.

const entitySource = readFileSync(join(process.cwd(), 'src', 'Engine/MapEngine/Entity.js'), 'utf8').replace(/\r\n/g, '\n');

function helpers() {
	const take = name => {
		const start = entitySource.indexOf(`function ${name}(`);
		const end = entitySource.indexOf('\n}\n', start);
		return entitySource.slice(start, end + 2);
	};
	const context = vm.createContext({ Number });
	vm.runInContext(`${take('poseAction')}\n${take('readyAtDeadline')}`, context);
	return context;
}

function standIn() {
	const actions = [];
	return {
		ACTION: { READYFIGHT: 3, SKILL: 12, ATTACK2: 10 },
		setAction: option => actions.push(option),
		actions
	};
}

describe('skill class cast poses', () => {
	it('stand ready to fight at the deadline, cast or use alike', () => {
		const { poseAction, readyAtDeadline } = helpers();
		const entity = standIn();
		const pose = statePose(62, 4351); // a Druid's cast state
		expect(pose.duration).toBe(500);
		expect(poseAction(entity, pose)).toBe(entity.ACTION.ATTACK2);
		readyAtDeadline(entity, pose);
		expect(entity.actions).toEqual([
			{ delay: 500, action: entity.ACTION.READYFIGHT, frame: 0, repeat: true, play: true, next: false }
		]);
	});

	it('keep the tree (no deadline) and poses without one', () => {
		const { readyAtDeadline } = helpers();
		const entity = standIn();
		readyAtDeadline(entity, statePose(81, 4351)); // ST_NATURE_PROTECTION
		readyAtDeadline(entity, statePose(16, 4069)); // a dance: no deadline
		expect(entity.actions).toEqual([]);
	});

	it('use the action index of SPRITE_ACTION 104, which has no name', () => {
		const { poseAction } = helpers();
		expect(poseAction(standIn(), statePose(75, 4351))).toBe(13);
	});

	it('are what the cast handler plays, with the deadline after the pose', () => {
		const start = entitySource.indexOf('// the cast\'s state (CGameMode::NotifySkillCasting');
		const cast = entitySource.slice(start, entitySource.indexOf('\n}\n', start));
		const pose = cast.indexOf('action: poseAction(srcEntity, pose)');
		expect(pose).toBeGreaterThan(-1);
		expect(cast.indexOf('readyAtDeadline(srcEntity, pose);')).toBeGreaterThan(pose);
	});
});
