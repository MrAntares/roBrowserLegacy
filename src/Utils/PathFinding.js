/**
 * Utils/PathFinding.js
 *
 * Path Finding Algorithm (A*)
 *
 * Trying to find the shortest path between two positions.
 * This file is based on eAthena/rAthena code, optimized for JS : http://svn.code.sf.net/p/rathena/svn/trunk/src/map/path.c
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

// World object
const GAT = {
	width: 0,
	height: 0,
	cells: null,
	type: null
};

const MAX_HEAP = 1024;
const MAX_WALKPATH = 64;
const GRID_SIZE = 64;
const GRID_MASK = GRID_SIZE - 1;
const GRID_AREA = GRID_SIZE * GRID_SIZE;
const MOVE_COST = 10;
const MOVE_DIAGONAL_COST = 14;

// Memory
const _heap = new Uint32Array(MAX_HEAP + 1);
const _heap_clean = new Uint32Array(MAX_HEAP + 1);

const short_clean = new Uint16Array(GRID_AREA);
const char_clean = new Uint8Array(GRID_AREA);

// struct tmp_path {
/* short   */ const _x = new Uint16Array(GRID_AREA);
/* short   */ const _y = new Uint16Array(GRID_AREA);
/* short   */ const _dist = new Uint16Array(GRID_AREA);
/* short   */ const _cost = new Uint16Array(GRID_AREA);
/* short   */ const _before = new Uint16Array(GRID_AREA);
/* boolean */ const _flag = new Uint8Array(GRID_AREA);
// };

// Collision-free 2D bit-packed index for any 64x64 neighborhood
function calc_index(x, y) {
	return (x & GRID_MASK) | ((y & GRID_MASK) << 6);
}

function calc_cost(i, x1, y1) {
	return (Math.abs(x1 - _x[i]) + Math.abs(y1 - _y[i])) * MOVE_COST;
}

function isWalkable(x, y) {
	if (!GAT.cells || x < 0 || y < 0 || x >= GAT.width || y >= GAT.height) {
		return false;
	}
	return !!(GAT.cells[x + y * GAT.width] & GAT.type.WALKABLE);
}

function getMaxPathNodes(out) {
	if (out && out.buffer && typeof out.length === 'number') {
		return Math.min(MAX_WALKPATH, Math.max(0, (out.length >> 1) - 1));
	}
	return MAX_WALKPATH;
}

/**
 * Heap push (helper function)
 *
 * @param {Uint32Array} heap
 * @param {number} index
 */
function push_heap_path(heap, index) {
	let i,
		h = heap[0]++;

	for (i = (h - 1) >> 1; h > 0 && _cost[index] < _cost[heap[i + 1]]; i = (h - 1) >> 1) {
		heap[h + 1] = heap[i + 1];
		h = i;
	}

	heap[h + 1] = index;
}

/**
 * Heap update (helper function)
 * Move toward the root because cost has decreased.
 *
 * @param {Uint32Array} heap
 * @param {number} index
 */
function update_heap_path(heap, index) {
	let i, h;

	h = 0;
	for (h = 0; h < heap[0] && heap[h + 1] !== index; ++h) {
		// no-op
	}

	if (h === heap[0]) {
		throw new Error('PathFinding::update_heap_path() - Error updating head path');
	}

	const cost = _cost[index];

	for (i = (h - 1) >> 1; h > 0 && cost < _cost[heap[i + 1]]; i = (h - 1) >> 1) {
		heap[h + 1] = heap[i + 1];
		h = i;
	}

	heap[h + 1] = index;
}

/**
 * Heap pop (helper function)
 *
 * @param {Uint32Array} heap
 * @return {number}
 */
function pop_heap_path(heap) {
	let i, h, k;

	if (heap[0] <= 0) {
		return -1;
	}

	const ret = +heap[1];
	const last = +heap[heap[0]--];
	const cost = _cost[last];

	for (h = 0, k = 2; k < heap[0]; k = k * 2 + 2) {
		if (_cost[heap[k + 1]] > _cost[heap[k]]) {
			k--;
		}
		heap[h + 1] = +heap[k + 1];
		h = k;
	}

	if (k === heap[0]) {
		heap[h + 1] = +heap[k];
		h = k - 1;
	}

	for (i = (h - 1) >> 1; h > 0 && _cost[heap[i + 1]] > cost; i = (h - 1) >> 1) {
		heap[h + 1] = heap[i + 1];
		h = i;
	}

	heap[h + 1] = last;

	return ret;
}

/**
 * calculate cost for the specified position
 *
 * @param {Uint32Array} heap
 * @param {number} x
 * @param {number} y
 * @param {number} dist
 * @param {number} before
 * @param {number} x1
 * @param {number} y1
 */
function add_path(heap, x, y, dist, before, x1, y1) {
	const i = calc_index(x, y);
	const cost = dist + calc_cost(i, x1, y1);
	if (_x[i] === x && _y[i] === y) {
		if (_dist[i] > dist) {
			_dist[i] = dist;
			_before[i] = before;
			_cost[i] = cost;

			if (_flag[i]) {
				push_heap_path(heap, i);
			} else {
				update_heap_path(heap, i);
			}

			_flag[i] = 0;
		}

		return 0;
	}

	if (_x[i] || _y[i]) {
		return 1;
	}

	_x[i] = x;
	_y[i] = y;
	_dist[i] = dist;
	_before[i] = before;
	_cost[i] = cost;
	_flag[i] = 0;

	push_heap_path(heap, i);
	return 0;
}

/**
 * Copy Gat cell types info to local.
 *
 * @param {object} gat - Altitude info
 */
function setGat(gat) {
	GAT.width = gat.width;
	GAT.height = gat.height;
	GAT.cells = gat.cells;
	GAT.type = gat.types;
}

/**
 * Check the direct path between two points and find if there is a cell that is in range
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} range
 * @param {Array} out
 */
function searchLong(x0, y0, x1, y1, range, out) {
	let i, dx, dy, x, y, rx, ry;
	const result = {
		success: false,
		inRange: false,
		targetCell: [x0, y0],
		pathLength: 0
	};

	if (!GAT.cells) {
		return result;
	}

	const maxPath = getMaxPathNodes(out);

	rx = x1 - x0;
	ry = y1 - y0;

	dx = rx ? (rx < 0 ? -1 : 1) : 0;
	dy = ry ? (ry < 0 ? -1 : 1) : 0;
	x = x0;
	y = y0;

	out[0] = x0;
	out[1] = y0;

	if (Math.sqrt(rx * rx + ry * ry) <= range) {
		// Already in range
		result.success = true;
		result.inRange = true;
		// Don't return yet must check for walls
	}

	i = 1;
	while (i <= maxPath) {
		const prevX = x;
		const prevY = y;
		x += dx;
		y += dy;

		if (result.success && x === x1 && y === y1) {
			// Last cell can be in wall if already has path to in-range (e.g. mobs on/in walls)
			break;
		}

		if (x < 0 || y < 0 || x >= GAT.width || y >= GAT.height) {
			result.success = false;
			break;
		}

		const cell = GAT.cells[x + y * GAT.width];
		if (cell === GAT.type.NONE) {
			// No direct path
			result.success = false;
			break;
		}

		if (!result.success) {
			// Require walkable tile and disallow cutting diagonal corners over cliff edges
			if (!(cell & GAT.type.WALKABLE)) {
				result.success = false;
				break;
			}
			if (dx !== 0 && dy !== 0) {
				if (!isWalkable(prevX + dx, prevY) || !isWalkable(prevX, prevY + dy)) {
					result.success = false;
					break;
				}
			}

			// Only save path when not found a valid target cell already
			out[i * 2 + 0] = x;
			out[i * 2 + 1] = y;
			result.pathLength = i;
		}

		rx = x1 - x;
		ry = y1 - y;

		if (Math.sqrt(rx * rx + ry * ry) <= range && !result.success) {
			// There is a path to a cell that is in range
			result.success = true;
			result.inRange = false;
			result.targetCell = [x, y];
			// Must continue checking if there is a wall
		}

		if (x === x1) {
			dx = 0;
		}
		if (y === y1) {
			dy = 0;
		}

		if (dx === 0 && dy === 0) {
			break;
		}

		i++;
	}
	return result;
}

/**
 * Find the path between two points.
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} range
 * @param {Array} out
 */
function search(x0, y0, x1, y1, range, out) {
	let x, y, i, j, currentNode;
	let error, dirFlag, pathLen, dist, finalLen;

	// Import world
	const width = GAT.width;
	const height = GAT.height;
	const types = GAT.cells;
	const TYPE = GAT.type;

	if (
		!types ||
		x0 < 0 ||
		y0 < 0 ||
		x1 < 0 ||
		y1 < 0 ||
		x0 >= width ||
		y0 >= height ||
		x1 >= width ||
		y1 >= height
	) {
		return 0;
	}

	if (x0 === x1 && y0 === y1) {
		out[0] = x0;
		out[1] = y0;
		return 1;
	}

	// Direct search
	const result = searchLong(x0, y0, x1, y1, range, out);
	if (result.success) {
		return result.pathLength + 1;
	}

	// If destination is non-walkable and no range is allowed, skip A* immediately
	if (!range && !(types[x1 + y1 * width] & TYPE.WALKABLE)) {
		return 0;
	}

	// Clean variables (avoid garbage collection problem)
	_heap.set(_heap_clean);
	_x.set(short_clean);
	_y.set(short_clean);
	_dist.set(short_clean);
	_cost.set(short_clean);
	_before.set(short_clean);
	_flag.set(char_clean);

	const heap = _heap;
	out[0] = x0;
	out[1] = y0;

	const startIdx = calc_index(x0, y0);
	_x[startIdx] = x0;
	_y[startIdx] = y0;
	_cost[startIdx] = calc_cost(startIdx, x1, y1);

	heap[0] = 0;
	push_heap_path(heap, startIdx);

	const sizeX = width - 1;
	const sizeY = height - 1;

	while (true) {
		// Clean up variables
		error = 0;
		dirFlag = 0;

		currentNode = pop_heap_path(heap);

		// No path found.
		if (currentNode < 0) {
			return 0;
		}

		x = _x[currentNode];
		y = _y[currentNode];
		dist = _dist[currentNode];

		// Finished
		if (x === x1 && y === y1) {
			break;
		}

		if (y < sizeY && types[x + 0 + (y + 1) * width] & TYPE.WALKABLE) {
			dirFlag |= 1;
			error += add_path(heap, x + 0, y + 1, dist + MOVE_COST, currentNode, x1, y1);
		}

		if (x > 0 && types[x - 1 + (y + 0) * width] & TYPE.WALKABLE) {
			dirFlag |= 2;
			error += add_path(heap, x - 1, y + 0, dist + MOVE_COST, currentNode, x1, y1);
		}

		if (y > 0 && types[x + 0 + (y - 1) * width] & TYPE.WALKABLE) {
			dirFlag |= 4;
			error += add_path(heap, x + 0, y - 1, dist + MOVE_COST, currentNode, x1, y1);
		}

		if (x < sizeX && types[x + 1 + (y + 0) * width] & TYPE.WALKABLE) {
			dirFlag |= 8;
			error += add_path(heap, x + 1, y + 0, dist + MOVE_COST, currentNode, x1, y1);
		}

		// Diagonals
		if ((dirFlag & (2 + 1)) === 2 + 1 && types[x - 1 + (y + 1) * width] & TYPE.WALKABLE) {
			error += add_path(heap, x - 1, y + 1, dist + MOVE_DIAGONAL_COST, currentNode, x1, y1);
		}

		if ((dirFlag & (2 + 4)) === 2 + 4 && types[x - 1 + (y - 1) * width] & TYPE.WALKABLE) {
			error += add_path(heap, x - 1, y - 1, dist + MOVE_DIAGONAL_COST, currentNode, x1, y1);
		}

		if ((dirFlag & (8 + 4)) === 8 + 4 && types[x + 1 + (y - 1) * width] & TYPE.WALKABLE) {
			error += add_path(heap, x + 1, y - 1, dist + MOVE_DIAGONAL_COST, currentNode, x1, y1);
		}

		if ((dirFlag & (8 + 1)) === 8 + 1 && types[x + 1 + (y + 1) * width] & TYPE.WALKABLE) {
			error += add_path(heap, x + 1, y + 1, dist + MOVE_DIAGONAL_COST, currentNode, x1, y1);
		}

		_flag[currentNode] = 1;

		// Too much... ending.
		if (error || heap[0] >= MAX_HEAP - 8) {
			return 0;
		}
	}

	// Reorganize Path safely without overflowing `out`
	const maxPath = getMaxPathNodes(out);
	for (pathLen = 0, i = currentNode; pathLen < GRID_AREA && i !== startIdx; i = _before[i], pathLen++) {
		// no-op
	}

	if (pathLen === 0) {
		return 1;
	}

	const fullX = new Array(pathLen);
	const fullY = new Array(pathLen);
	for (i = currentNode, j = pathLen - 1; j >= 0; i = _before[i], j--) {
		fullX[j] = _x[i];
		fullY[j] = _y[i];
	}

	let effectiveLen = pathLen;
	if (range > 0) {
		for (j = pathLen - 1; j >= 0; j--) {
			const cellResult = searchLong(fullX[j], fullY[j], x1, y1, range, []);
			if (cellResult.success && cellResult.inRange) {
				effectiveLen = j + 1;
			} else {
				break;
			}
		}
	}

	finalLen = Math.min(effectiveLen, maxPath);
	for (j = 0; j < finalLen; j++) {
		out[(j + 1) * 2 + 0] = fullX[j];
		out[(j + 1) * 2 + 1] = fullY[j];
	}

	return finalLen + 1;
}

function updateGat(x, y, type) {
	GAT.cells[x + y * GAT.width] = type;
}

/**
 * Check the direct path between two points and find if there is a cell that is in range
 *
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @param {number} range
 * @param {Array} out
 */
function searchLongIgnoreCellType(x0, y0, x1, y1, range, out) {
	let i, dx, dy, x, y, rx, ry;
	const result = {
		success: false,
		inRange: false,
		targetCell: [x0, y0],
		pathLength: 0
	};

	const maxPath = getMaxPathNodes(out);

	rx = x1 - x0;
	ry = y1 - y0;

	dx = rx ? (rx < 0 ? -1 : 1) : 0;
	dy = ry ? (ry < 0 ? -1 : 1) : 0;
	x = x0;
	y = y0;

	out[0] = x0;
	out[1] = y0;

	if (Math.sqrt(rx * rx + ry * ry) <= range) {
		// Already in range
		result.success = true;
		result.inRange = true;
		// Don't return yet must check for walls
	}

	i = 1;
	while (i <= maxPath) {
		x += dx;
		y += dy;

		if (result.success && x === x1 && y === y1) {
			// Last cell can be in wall if already has path to in-range
			break;
		}

		if (!result.success) {
			// Only save path when not found a valid target cell already
			out[i * 2 + 0] = x;
			out[i * 2 + 1] = y;
			result.pathLength = i;
		}

		rx = x1 - x;
		ry = y1 - y;

		if (Math.sqrt(rx * rx + ry * ry) <= range && !result.success) {
			// There is a path to a cell that is in range
			result.success = true;
			result.inRange = false;
			result.targetCell = [x, y];
			// Must continue checking if there is a wall
		}

		if (x === x1) {
			dx = 0;
		}
		if (y === y1) {
			dy = 0;
		}

		if (dx === 0 && dy === 0) {
			break;
		}

		i++;
	}
	return result;
}

// Exports
export default {
	search: search,
	searchLong: searchLong,
	setGat: setGat,
	updateGat: updateGat,
	searchLongIgnoreCellType: searchLongIgnoreCellType,
	MAX_HEAP: MAX_HEAP,
	MAX_WALKPATH: MAX_WALKPATH
};