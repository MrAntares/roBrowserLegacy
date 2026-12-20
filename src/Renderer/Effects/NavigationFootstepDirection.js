/**
 * Renderer/Effects/NavigationFootstepDirection.js
 *
 * Which of the eight navi_grid<style>_<direction>.tga images the client draws on a route cell.
 *
 * The route finder numbers each step by where it goes (0 north, then counter-clockwise
 * through west and south to 7 north-east), and the navigation draws, on a route
 * cell, the image of the step that leaves it. Each image is drawn for one direction; the client
 * never rotates them.
 */

// Cell step of each direction, in the order the client's path finder tries its neighbours
export const DIRECTION_STEPS = [
	[0, 1],
	[-1, 1],
	[-1, 0],
	[-1, -1],
	[0, -1],
	[1, -1],
	[1, 0],
	[1, 1]
];

/**
 * Direction of the step from one cell to the next (the sign of each axis), 0 when they are the same cell
 *
 * @param {{x:number, y:number}} from
 * @param {{x:number, y:number}} to
 * @returns {number} 0-7
 */
export function stepDirection(from, to) {
	const dx = Math.sign(Number(to.x) - Number(from.x)) || 0;
	const dy = Math.sign(Number(to.y) - Number(from.y)) || 0;
	const index = DIRECTION_STEPS.findIndex(([x, y]) => x === dx && y === dy);
	return index < 0 ? 0 : index;
}

/**
 * Rotation, around the cell's centre, of an arrow drawn pointing north, to point in a direction
 * (only for the drawn fallback arrow, when the GRF has no navi_grid images)
 *
 * @param {number} direction 0-7
 * @returns {number} radians
 */
export function directionAngle(direction) {
	const [dx, dy] = DIRECTION_STEPS[direction] || DIRECTION_STEPS[0];
	return Math.atan2(dy, dx) - Math.PI / 2;
}

/**
 * The cells the route drawing marks: every second route point from the start, each with the direction of
 * the step that leaves it (the last point is the destination, drawn apart)
 *
 * @param {Array<{x:number, y:number, isWarp?:boolean}>} path route from the cell it was built from
 * @returns {Array<{pathIndex:number, x:number, y:number, direction:number}>}
 */
export function routeMarks(path) {
	const marks = [];
	if (!Array.isArray(path)) {
		return marks;
	}
	for (let index = 0; index < path.length - 1; index += 2) {
		const point = path[index];
		const next = path[index + 1];
		if (!point || point.isWarp || !next) {
			continue;
		}
		marks.push({
			pathIndex: index,
			x: Math.floor(Number(point.x)),
			y: Math.floor(Number(point.y)),
			direction: stepDirection(point, next)
		});
	}
	return marks;
}

/**
 * The route is drawn only where it lies less than 10 cells from the player on both axes
 *
 * @param {{x:number, y:number}} cell
 * @param {{x:number, y:number}} player
 * @returns {boolean}
 */
export function routeCellVisible(cell, player) {
	return player.x - 10 < cell.x && player.x + 10 > cell.x && player.y - 10 < cell.y && player.y + 10 > cell.y;
}

// Vertex alpha of the marks: 0x99, and 0xEE on the marks a tenth of a second lights up
export const ROUTE_MARK_ALPHA = 0x99 / 255;
export const ROUTE_MARK_LIT_ALPHA = 0xee / 255;

/**
 * Alpha of a mark: every tenth of a second the marks whose route index ends in that tenth's
 * digit light up, so a light runs along the route each second
 *
 * @param {number} pathIndex
 * @param {number} now milliseconds
 * @returns {number}
 */
export function routeMarkAlpha(pathIndex, now) {
	const blink = Math.floor((now % 1000) / 100);
	return blink === pathIndex % 10 ? ROUTE_MARK_LIT_ALPHA : ROUTE_MARK_ALPHA;
}

/**
 * Frame (1-4) of the location<frame>.tga destination marker, 150 ms each
 *
 * @param {number} now milliseconds
 * @returns {number}
 */
export function locationFrame(now) {
	return (Math.floor(now / 150) % 4) + 1;
}

// Colour of the destination marker: white on the destination's own map, else 0x64AAFF
export const LOCATION_COLOR_FINAL = [1, 1, 1];
export const LOCATION_COLOR_ROUTE = [0x64 / 255, 0xaa / 255, 0xff / 255];
