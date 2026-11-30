import { describe, it, expect } from 'vitest';
import { WALK_KEYS, isWalkKey, getWalkVector, getCycledTarget } from 'Controls/ExtraControlsMath.js';

const W = 87;
const A = 65;
const S = 83;
const D = 68;

describe('ExtraControlsMath', () => {
	describe('isWalkKey', () => {
		it('accepts only W, A, S and D', () => {
			expect([W, A, S, D].every(isWalkKey)).toBe(true);
			expect(isWalkKey(81)).toBe(false); // Q
			expect(isWalkKey(13)).toBe(false); // Enter
			expect(Object.keys(WALK_KEYS).length).toBe(4);
		});
	});

	describe('getWalkVector', () => {
		it('maps each key to a screen direction', () => {
			expect(getWalkVector([W])).toEqual([0, 1]);
			expect(getWalkVector([S])).toEqual([0, -1]);
			expect(getWalkVector([A])).toEqual([-1, 0]);
			expect(getWalkVector([D])).toEqual([1, 0]);
		});

		it('combines two neighbours into a diagonal', () => {
			expect(getWalkVector(new Set([W, D]))).toEqual([1, 1]);
			expect(getWalkVector(new Set([S, A]))).toEqual([-1, -1]);
		});

		it('cancels opposite keys', () => {
			expect(getWalkVector([W, S])).toBeNull();
			expect(getWalkVector([A, D])).toBeNull();
			expect(getWalkVector([W, S, D])).toEqual([1, 0]);
		});

		it('ignores other keys and empty input', () => {
			expect(getWalkVector([])).toBeNull();
			expect(getWalkVector([81, 69])).toBeNull();
		});
	});

	describe('getCycledTarget', () => {
		const gids = [30, 10, 20]; // nearest first

		it('returns null without candidates', () => {
			expect(getCycledTarget([], null, 1)).toBeNull();
			expect(getCycledTarget([], 10, -1)).toBeNull();
		});

		it('picks the nearest without a current target', () => {
			expect(getCycledTarget(gids, null, 1)).toBe(30);
			expect(getCycledTarget(gids, null, -1)).toBe(30);
		});

		it('picks the nearest when the current target left the list', () => {
			expect(getCycledTarget(gids, 99, 1)).toBe(30);
		});

		it('moves forward and wraps around', () => {
			expect(getCycledTarget(gids, 30, 1)).toBe(10);
			expect(getCycledTarget(gids, 10, 1)).toBe(20);
			expect(getCycledTarget(gids, 20, 1)).toBe(30);
		});

		it('moves backward and wraps around', () => {
			expect(getCycledTarget(gids, 30, -1)).toBe(20);
			expect(getCycledTarget(gids, 20, -1)).toBe(10);
		});

		it('stays on the only candidate', () => {
			expect(getCycledTarget([5], 5, 1)).toBe(5);
		});
	});
});
