import { describe, it, expect } from 'vitest';
import Altitude from 'Renderer/Map/Altitude.js';

// a 6x6 GAT: 5 floats a cell (4 corner heights, type)
function map(heightAt) {
	const cells = new Float32Array(6 * 6 * 5);
	for (let y = 0; y < 6; ++y) {
		for (let x = 0; x < 6; ++x) {
			const i = (x + y * 6) * 5;
			cells[i + 0] = heightAt(x, y);
			cells[i + 1] = heightAt(x + 1, y);
			cells[i + 2] = heightAt(x, y + 1);
			cells[i + 3] = heightAt(x + 1, y + 1);
			cells[i + 4] = 0;
		}
	}
	Altitude.init({ width: 6, height: 6, cells });
}

describe('Altitude.pickCell (C3dAttr::RayDistance)', () => {
	it('picks the cell straight under the ray', () => {
		map(() => 0);
		expect(Altitude.pickCell([1.5, -10, 2.5], [0, 1, 0])).toEqual([1, 2]);
		expect(Altitude.pickCell([4.9, -10, 0.1], [0, 1, 0])).toEqual([4, 0]);
	});

	it('picks the first cell a slanted ray meets, a raised one before the floor behind it', () => {
		// a wall of height -5 (up) on column 3
		map(x => (x === 3 || x === 4 ? -5 : 0));
		// from above column 0 heading to +x and down: it meets the raised column 3 first
		const hit = Altitude.pickCell([0.5, -8, 2.5], [1, 0.9, 0]);
		expect(hit).toEqual([3, 2]);
	});

	it('misses when the ray leaves the map without hitting ground', () => {
		map(() => 0);
		expect(Altitude.pickCell([1.5, -10, 2.5], [1, 0, 0])).toBeNull();
		expect(Altitude.pickCell([-5, -10, -5], [-1, 1, -1])).toBeNull();
	});
});
