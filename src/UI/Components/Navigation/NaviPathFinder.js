/**
 * UI/Components/Navigation/NaviPathFinder.js
 *
 * The path the client's navigation draws: its path finder as the route builder
 * calls it (a node pool, flag 15). Ties between cells of the same estimate are broken by the order
 * the neighbours are tried and by the MSVC heap, so both are kept as they are; otherwise the route
 * would cross the same ground on other cells than Ragexe's.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

// Neighbours in the order the path search tries them, with the direction it records (0 north, 2 west...)
const NEIGHBOURS = [
	[1, -1, 5],
	[1, 0, 6],
	[1, 1, 7],
	[0, 1, 0],
	[-1, 1, 1],
	[-1, 0, 2],
	[-1, -1, 3],
	[0, -1, 4]
];

const UNVISITED = 0;
const OPEN = 1;
const CLOSED = 2;

// The heap keeps the lowest estimate on top
const greater = (left, right) => left.estimatedCost > right.estimatedCost;

/**
 * std::push_heap's sift-up (MSVC _Push_heap_by_index)
 */
function pushHeapByIndex(heap, hole, top, value) {
	for (let index = (hole - 1) >> 1; top < hole && greater(heap[index], value); index = (hole - 1) >> 1) {
		heap[hole] = heap[index];
		hole = index;
	}
	heap[hole] = value;
}

/**
 * std::push_heap on heap[0..end)
 */
function pushHeap(heap, end) {
	const hole = end - 1;
	if (hole > 0) {
		pushHeapByIndex(heap, hole, 0, heap[hole]);
	}
}

/**
 * std::pop_heap then pop_back (MSVC _Pop_heap_unchecked / _Pop_heap_hole_by_index)
 */
function popHeap(heap) {
	const first = heap[0];
	const last = heap.length - 1;
	const value = heap[last];
	heap[last] = first;

	const bottom = last;
	let hole = 0;
	let index = 0;
	const maxNonLeaf = (bottom - 1) >> 1;
	while (index < maxNonLeaf) {
		index = 2 * index + 2;
		if (greater(heap[index], heap[index - 1])) {
			--index;
		}
		heap[hole] = heap[index];
		hole = index;
	}
	if (index === maxNonLeaf && bottom % 2 === 0) {
		heap[hole] = heap[bottom - 1];
		hole = bottom - 1;
	}
	if (bottom > 0) {
		pushHeapByIndex(heap, hole, 0, value);
	}
	heap.pop();
	return first;
}

/**
 * Find the route between two cells as the client's navigation does
 *
 * @param {object} map
 * @param {number} map.width
 * @param {number} map.height
 * @param {function(number, number):boolean} map.blocked the cell is blocked or a cliff (gat type 1 or 5)
 * @param {number} startX
 * @param {number} startY
 * @param {number} destX
 * @param {number} destY
 * @returns {Array<{x:number, y:number, direction:number}>|null} the cells from start to destination,
 *   each with the direction of the step that reached it; null when there is no route (or start is
 *   the destination)
 */
export function findNaviPath(map, startX, startY, destX, destY) {
	if (startX === destX && startY === destY) {
		return null;
	}

	const { width, height, blocked } = map;
	const nodes = new Map();
	const heap = [];

	const node = (x, y) => {
		const key = y * width + x;
		let found = nodes.get(key);
		if (!found) {
			found = { x, y, state: UNVISITED, parent: null, cost: 0, estimatedCost: 0, direction: 0 };
			nodes.set(key, found);
		}
		return found;
	};

	const estimate = (x, y) => 10 * (Math.abs(x - destX) + Math.abs(y - destY));

	// a move with flag 15: the cell, and both sides of a diagonal, must be open
	const canMove = (fromX, fromY, toX, toY) => {
		if (toX < 0 || toY < 0 || toX >= width || toY >= height || blocked(toX, toY)) {
			return false;
		}
		if (fromX === toX || fromY === toY) {
			return true;
		}
		return !blocked(fromX, toY) && !blocked(toX, fromY);
	};

	const start = node(startX, startY);
	start.state = OPEN;
	start.cost = 0;
	start.estimatedCost = estimate(startX, startY);
	heap.push(start);

	while (heap.length) {
		const current = popHeap(heap);

		if (current.x === destX && current.y === destY) {
			const path = [];
			for (let step = current; step; step = step.parent) {
				path.push({ x: step.x, y: step.y, direction: step.direction });
			}
			return path.reverse();
		}

		for (const [dx, dy, direction] of NEIGHBOURS) {
			const nextX = current.x + dx;
			const nextY = current.y + dy;
			if (!canMove(current.x, current.y, nextX, nextY)) {
				continue;
			}

			// The neighbour reached: 10 straight, 14 diagonal, kept when cheaper
			const totalCost = current.cost + (dx !== 0 && dy !== 0 ? 14 : 10);
			const next = node(nextX, nextY);
			if (next.state !== UNVISITED) {
				if (next.cost > totalCost) {
					next.parent = current;
					next.cost = totalCost;
					next.estimatedCost = totalCost + estimate(nextX, nextY);
					next.direction = direction;
					if (next.state === OPEN) {
						// sift it up where it stands
						const at = heap.indexOf(next);
						if (at >= 0) {
							pushHeap(heap, at + 1);
						}
					} else {
						// Marked open again but not put back on the heap, as the client does
						next.state = OPEN;
					}
				}
				continue;
			}

			next.parent = current;
			next.state = OPEN;
			next.cost = totalCost;
			next.estimatedCost = totalCost + estimate(nextX, nextY);
			next.direction = direction;
			heap.push(next);
			pushHeap(heap, heap.length);
		}

		current.state = CLOSED;
	}

	return null;
}
