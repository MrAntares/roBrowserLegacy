import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => HEAD_ACT } }));

const action = (frames, delay = 100) => ({ animations: new Array(frames).fill({}), delay });
const HEAD_ACT = { actions: [action(3), action(3)] };

const { syncedFrame } = await import('Renderer/Entity/EntityRender.js');

// CSession::GetSyncedFrame (Contents/Sprites/SpriteFrameSynchronization.cpp)

function entity(bodyFrame) {
	return { files: { head: { act: 'head.act' } }, animation: { tick: 0 }, _bodyMotion: [0, bodyFrame] };
}

describe('Synced layer frames', () => {
	it('plays a layer with N times the head frames N frames per head frame', () => {
		// 6 frames over the head's 3: N = 2; speed 100 / 25 = 4, a step every 96 ms
		const act = { actions: [action(6), action(6)] };
		const layer = act.actions[1];
		expect(syncedFrame(entity(1), act, layer, false, 0)).toBe(2);
		expect(syncedFrame(entity(1), act, layer, false, 96)).toBe(3);
		expect(syncedFrame(entity(1), act, layer, false, 192)).toBe(2);
		expect(syncedFrame(entity(2), act, layer, false, 96)).toBe(5);
	});

	it('leaves a layer with as many frames as the head, or not a multiple', () => {
		expect(syncedFrame(entity(0), { actions: [action(3)] }, action(3), false, 0)).toBe(-1);
		const act = { actions: [action(5)] };
		expect(syncedFrame(entity(0), act, act.actions[0], false, 0)).toBe(-1);
	});

	it('counts the robe from frame 0 while standing', () => {
		const act = { actions: [action(6), action(6)] };
		expect(syncedFrame(entity(2), act, act.actions[1], true, 96)).toBe(1);
	});
});
