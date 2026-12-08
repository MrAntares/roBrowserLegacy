import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {}, getFile: () => {} } }));

const { getPositionAtFrame, getRotationAtFrame, getScaleAtFrame } = await import('Renderer/Map/AnimatedModels.js');

// ModelPositionTrack / ModelRotationTrack / ModelScaleTrack::Sample (ModelAnimation.cpp): before an RSM2 track's
// first key, the node blends from its base pose at frame 0
describe("an RSM2 node's tracks before the first key", () => {
	const pos = [
		{ frame: 10, _vec: new Float32Array([10, 0, 0]) },
		{ frame: 20, _vec: new Float32Array([20, 0, 0]) }
	];

	it('blends the position from the base', () => {
		const out = getPositionAtFrame(pos, 5, new Float32Array(3), new Float32Array([0, 4, 0]));
		expect(Array.from(out)).toEqual([5, 2, 0]);
	});

	it('blends the scale from 1', () => {
		const out = getScaleAtFrame(
			[
				{ frame: 10, _vec: new Float32Array([3, 3, 3]) },
				{ frame: 20, _vec: new Float32Array([1, 1, 1]) }
			],
			5,
			new Float32Array(3),
			new Float32Array([1, 1, 1])
		);
		expect(Array.from(out)).toEqual([2, 2, 2]);
	});

	it('never divides by zero, and holds the first key without a base', () => {
		const out = getRotationAtFrame(
			[
				{ frame: 10, _quat: new Float32Array([0, 0, 0, 1]) },
				{ frame: 20, _quat: new Float32Array([0, 1, 0, 0]) }
			],
			5,
			new Float32Array(4)
		);
		expect(Array.from(out)).toEqual([0, 0, 0, 1]);
		expect(Array.from(getPositionAtFrame(pos, 15, new Float32Array(3)))).toEqual([15, 0, 0]);
	});
});
