import { describe, expect, it } from 'vitest';
import { mapAt, mapErase, mapFind } from 'Renderer/Effects/RagEffect/CppRuntime.js';

// a converted std::map: { first, second } entries sorted by key, iterators are indexes

describe('std::map', () => {
	it('makes an entry on operator[] and keeps the keys sorted', () => {
		const map = [];
		mapAt(map, 3, () => 0).second = 30;
		mapAt(map, 1, () => 0).second = 10;
		mapAt(map, 2, () => null);
		expect(map.map(entry => entry.first)).toEqual([1, 2, 3]);
		expect(mapAt(map, 3, () => 0).second).toBe(30);
		expect(map.length).toBe(3);
	});

	it('finds a key, or answers end', () => {
		const map = [];
		mapAt(map, 5, () => 'five');
		expect(map[mapFind(map, 5)].second).toBe('five');
		expect(mapFind(map, 4)).toBe(map.length);
	});

	it('erases by key', () => {
		const map = [];
		mapAt(map, 1, () => 0);
		mapAt(map, 2, () => 0);
		expect(mapErase(map, 1)).toBe(1);
		expect(mapErase(map, 1)).toBe(0);
		expect(map.map(entry => entry.first)).toEqual([2]);
	});
});
