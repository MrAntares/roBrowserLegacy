import { describe, it, expect } from 'vitest';
import SlotMachineState, {
	TICKS_PER_SECOND,
	CLOSE_DELAY,
	FRAME_SUCCESS,
	FRAME_FAILURE
} from 'UI/Components/SlotMachine/SlotMachineState.js';

const COUNTS = [4, 12];
const frameCount = action => COUNTS[action];
const MS = 1000 / TICKS_PER_SECOND;

/** Runs client frames until the window closes or `limit` frames; returns what was drawn and when it closed */
function run(state, frames, onFrame) {
	const drawn = [];
	const draw = (action, frame) => drawn.push([action, frame]);
	for (let i = 0; i < frames; i++) {
		if (onFrame) {
			onFrame(i, state);
		}
		if (!state.step(draw, frameCount, i * MS)) {
			return { drawn, closedAt: i };
		}
	}
	return { drawn, closedAt: -1 };
}

describe('UIPetTamingDeceiveWnd animation', () => {
	it('loops the idle action one frame per client frame until clicked', () => {
		const { drawn, closedAt } = run(new SlotMachineState(), 10);
		expect(closedAt).toBe(-1);
		expect(drawn.slice(0, 6)).toEqual([
			[0, 0],
			[0, 1],
			[0, 2],
			[0, 3],
			[0, 4],
			[0, 0]
		]);
	});

	it('starts the reels once', () => {
		const state = new SlotMachineState();
		expect(state.shoot()).toBe(true);
		expect(state.shoot()).toBe(false);
		expect(state.state).toBe(1);
	});

	it('runs the reels to frame 7 at once, which starts the close timer before the server answers', () => {
		const state = new SlotMachineState();
		state.shoot();
		const { drawn } = run(state, 20);
		expect(drawn.slice(0, 9).map(d => d[1])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 7]);
		expect(state.finishTime).toBe(6 * MS);
	});

	for (const [result, frame] of [
		[1, FRAME_SUCCESS],
		[0, FRAME_FAILURE]
	]) {
		it(`shows frame ${frame} for result ${result} and closes ${CLOSE_DELAY} ms after the reels first stopped`, () => {
			const state = new SlotMachineState();
			state.shoot();
			const { drawn, closedAt } = run(state, 1000, (i, s) => {
				if (i === 30) {
					s.setResult(result);
				}
			});
			expect(drawn[drawn.length - 1]).toEqual([1, frame]);
			expect(closedAt * MS).toBeGreaterThanOrEqual(6 * MS + CLOSE_DELAY);
			expect(closedAt * MS).toBeLessThan(6 * MS + CLOSE_DELAY + 2 * MS);
			// the reels hold still once the answer's frame is reached
			const last = drawn.slice(-20).map(d => d.join());
			expect(new Set(last)).toEqual(new Set([`1,${frame}`]));
		});
	}
});
