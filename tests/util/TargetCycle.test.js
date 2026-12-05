import { describe, it, expect } from 'vitest';
import { getCycledTarget } from 'Utils/TargetCycle.js';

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
