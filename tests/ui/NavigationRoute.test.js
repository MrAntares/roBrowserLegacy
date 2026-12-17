import { describe, it, expect } from 'vitest';

const { findNaviPath } = await import('UI/Components/Navigation/NaviPathFinder.js');
const {
	stepDirection,
	directionAngle,
	routeMarks,
	routeCellVisible,
	routeMarkAlpha,
	locationFrame,
	ROUTE_MARK_ALPHA,
	ROUTE_MARK_LIT_ALPHA
} = await import('Renderer/Effects/NavigationFootstepDirection.js');

/**
 * A map from rows of text, the first row the highest y: '#' blocked, anything else open
 */
function grid(rows) {
	const height = rows.length;
	const width = rows[0].length;
	return {
		width,
		height,
		blocked: (x, y) => rows[height - 1 - y][x] === '#'
	};
}

const cells = path => path.map(({ x, y }) => [x, y]);

describe('Navigation path (CPathFinder::FindPath)', () => {
	it('finds nothing to a cell it starts on', () => {
		expect(findNaviPath(grid(['...']), 1, 0, 1, 0)).toBeNull();
	});

	it('goes straight along a diagonal, each cell keeping the direction that reached it', () => {
		const path = findNaviPath(grid(['.....', '.....', '.....', '.....', '.....']), 0, 0, 4, 4);
		expect(cells(path)).toEqual([
			[0, 0],
			[1, 1],
			[2, 2],
			[3, 3],
			[4, 4]
		]);
		expect(path.slice(1).map(point => point.direction)).toEqual([7, 7, 7, 7]);
	});

	it('does not cut a corner past a blocked cell', () => {
		const map = grid(['..', '.#']);
		// (1,0) is blocked: the step from (0,0) to (1,1) is refused
		expect(cells(findNaviPath(map, 0, 0, 1, 1))).toEqual([
			[0, 0],
			[0, 1],
			[1, 1]
		]);
	});

	it('walks round a wall', () => {
		const map = grid(['.....', '.###.', '.....']);
		const path = findNaviPath(map, 2, 0, 2, 2);
		expect(path[0]).toMatchObject({ x: 2, y: 0 });
		expect(path[path.length - 1]).toMatchObject({ x: 2, y: 2 });
		expect(path.every(({ x, y }) => !map.blocked(x, y))).toBe(true);
	});

	it('finds nothing to a closed-off cell', () => {
		expect(findNaviPath(grid(['..#.', '..#.']), 0, 0, 3, 0)).toBeNull();
	});
});

describe('Navigation floor route (DrawRoute)', () => {
	it('numbers directions as FindPath does, 0 north then counter-clockwise', () => {
		const from = { x: 5, y: 5 };
		expect(stepDirection(from, { x: 5, y: 6 })).toBe(0);
		expect(stepDirection(from, { x: 4, y: 6 })).toBe(1);
		expect(stepDirection(from, { x: 4, y: 5 })).toBe(2);
		expect(stepDirection(from, { x: 4, y: 4 })).toBe(3);
		expect(stepDirection(from, { x: 5, y: 4 })).toBe(4);
		expect(stepDirection(from, { x: 6, y: 4 })).toBe(5);
		expect(stepDirection(from, { x: 6, y: 5 })).toBe(6);
		expect(stepDirection(from, { x: 6, y: 6 })).toBe(7);
	});

	it('turns the drawn arrow, which points north, to its direction', () => {
		expect(directionAngle(0)).toBeCloseTo(0);
		expect(directionAngle(6)).toBeCloseTo(-Math.PI / 2);
		expect(directionAngle(2)).toBeCloseTo(Math.PI / 2);
	});

	it('marks every second cell from the start with the step that leaves it', () => {
		const path = [
			{ x: 10, y: 10 },
			{ x: 11, y: 10 },
			{ x: 12, y: 11 },
			{ x: 12, y: 12 },
			{ x: 12, y: 13 },
			{ x: 11, y: 13 }
		];
		expect(routeMarks(path)).toEqual([
			{ pathIndex: 0, x: 10, y: 10, direction: 6 },
			{ pathIndex: 2, x: 12, y: 11, direction: 0 },
			{ pathIndex: 4, x: 12, y: 13, direction: 2 }
		]);
	});

	it('leaves the destination and warp cells unmarked', () => {
		const path = [
			{ x: 0, y: 0 },
			{ x: 1, y: 0 },
			{ x: 9, y: 9, isWarp: true },
			{ x: 9, y: 10 },
			{ x: 9, y: 11 }
		];
		expect(routeMarks(path).map(mark => mark.pathIndex)).toEqual([0]);
	});

	it('draws only what is less than 10 cells from the player', () => {
		const player = { x: 100, y: 100 };
		expect(routeCellVisible({ x: 109, y: 91 }, player)).toBe(true);
		expect(routeCellVisible({ x: 110, y: 100 }, player)).toBe(false);
		expect(routeCellVisible({ x: 100, y: 90 }, player)).toBe(false);
	});

	it('lights the marks whose index ends in the current tenth of a second', () => {
		expect(routeMarkAlpha(4, 1400)).toBe(ROUTE_MARK_LIT_ALPHA);
		expect(routeMarkAlpha(14, 2450)).toBe(ROUTE_MARK_LIT_ALPHA);
		expect(routeMarkAlpha(6, 1400)).toBe(ROUTE_MARK_ALPHA);
	});

	it('changes the destination frame every 150 ms, 1 to 4', () => {
		expect([0, 149, 150, 450, 600].map(locationFrame)).toEqual([1, 1, 2, 4, 1]);
	});
});
