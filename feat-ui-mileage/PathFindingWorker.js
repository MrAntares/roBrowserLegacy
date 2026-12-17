(function() {
	// src/UI/Components/Navigation/NaviPathFinder.js
	/**
	* UI/Components/Navigation/NaviPathFinder.js
	*
	* The path the client's navigation draws: CPathFinder::FindPath as CNavigationManager::BuildRoute
	* calls it (a node pool, flag 15). Ties between cells of the same estimate are broken by the order
	* the neighbours are tried and by the MSVC heap, so both are kept as they are; otherwise the route
	* would cross the same ground on other cells than Ragexe's.
	*
	* This file is part of ROBrowser, (http://www.robrowser.com/).
	*/
	const NEIGHBOURS = [
		[
			1,
			-1,
			5
		],
		[
			1,
			0,
			6
		],
		[
			1,
			1,
			7
		],
		[
			0,
			1,
			0
		],
		[
			-1,
			1,
			1
		],
		[
			-1,
			0,
			2
		],
		[
			-1,
			-1,
			3
		],
		[
			0,
			-1,
			4
		]
	];
	const UNVISITED = 0;
	const OPEN = 1;
	const CLOSED = 2;
	const greater = (left, right) => left.estimatedCost > right.estimatedCost;
	/**
	* std::push_heap's sift-up (MSVC _Push_heap_by_index)
	*/
	function pushHeapByIndex(heap, hole, top, value) {
		for (let index = hole - 1 >> 1; top < hole && greater(heap[index], value); index = hole - 1 >> 1) {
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
		if (hole > 0) pushHeapByIndex(heap, hole, 0, heap[hole]);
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
		const maxNonLeaf = bottom - 1 >> 1;
		while (index < maxNonLeaf) {
			index = 2 * index + 2;
			if (greater(heap[index], heap[index - 1])) --index;
			heap[hole] = heap[index];
			hole = index;
		}
		if (index === maxNonLeaf && bottom % 2 === 0) {
			heap[hole] = heap[bottom - 1];
			hole = bottom - 1;
		}
		if (bottom > 0) pushHeapByIndex(heap, hole, 0, value);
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
	function findNaviPath(map, startX, startY, destX, destY) {
		if (startX === destX && startY === destY) return null;
		const { width, height, blocked } = map;
		const nodes = /* @__PURE__ */ new Map();
		const heap = [];
		const node = (x, y) => {
			const key = y * width + x;
			let found = nodes.get(key);
			if (!found) {
				found = {
					x,
					y,
					state: UNVISITED,
					parent: null,
					cost: 0,
					estimatedCost: 0,
					direction: 0
				};
				nodes.set(key, found);
			}
			return found;
		};
		const estimate = (x, y) => 10 * (Math.abs(x - destX) + Math.abs(y - destY));
		const canMove = (fromX, fromY, toX, toY) => {
			if (toX < 0 || toY < 0 || toX >= width || toY >= height || blocked(toX, toY)) return false;
			if (fromX === toX || fromY === toY) return true;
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
				for (let step = current; step; step = step.parent) path.push({
					x: step.x,
					y: step.y,
					direction: step.direction
				});
				return path.reverse();
			}
			for (const [dx, dy, direction] of NEIGHBOURS) {
				const nextX = current.x + dx;
				const nextY = current.y + dy;
				if (!canMove(current.x, current.y, nextX, nextY)) continue;
				const totalCost = current.cost + (dx !== 0 && dy !== 0 ? 14 : 10);
				const next = node(nextX, nextY);
				if (next.state !== UNVISITED) {
					if (next.cost > totalCost) {
						next.parent = current;
						next.cost = totalCost;
						next.estimatedCost = totalCost + estimate(nextX, nextY);
						next.direction = direction;
						if (next.state === OPEN) {
							const at = heap.indexOf(next);
							if (at >= 0) pushHeap(heap, at + 1);
						} else next.state = OPEN;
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
	// src/UI/Components/Navigation/PathFindingWorker.js
	/**
	* UI/Components/Navigation/PathfindingWorker.js
	*
	* Web Worker for handling pathfinding calculations
	*
	* This file is part of ROBrowser, (http://www.robrowser.com/).
	*/
	var PriorityQueue = class {
		constructor() {
			this.values = [];
		}
		enqueue(val, priority) {
			this.values.push({
				val,
				priority
			});
			this.sort();
		}
		dequeue() {
			return this.values.shift();
		}
		sort() {
			this.values.sort((a, b) => a.priority - b.priority);
		}
	};
	function getKey(x, y) {
		return x + "," + y;
	}
	function heuristic(x1, y1, x2, y2) {
		const dx = Math.abs(x1 - x2);
		const dy = Math.abs(y1 - y2);
		return Math.max(dx, dy);
	}
	function getNeighbors(x, y, mapData, warps) {
		const neighbors = [];
		const directions = [
			[0, 1],
			[1, 0],
			[0, -1],
			[-1, 0]
		];
		for (let i = 0; i < directions.length; i++) {
			const newX = x + directions[i][0];
			const newY = y + directions[i][1];
			if (newX < 0 || newX >= mapData.width || newY < 0 || newY >= mapData.height) continue;
			if (mapData.cellTypes[newX + newY * mapData.width] & mapData.walkableType) neighbors.push({
				x: newX,
				y: newY,
				isWarp: false,
				cost: 1
			});
		}
		if (warps) {
			for (const warp of warps) if (heuristic(x, y, warp.srcX, warp.srcY) <= 1) neighbors.push({
				x: warp.destX,
				y: warp.destY,
				isWarp: true,
				warpId: warp.id,
				cost: 1
			});
		}
		return neighbors;
	}
	function findPath(startX, startY, endX, endY, mapData, existingPath) {
		startX = Math.floor(startX);
		startY = Math.floor(startY);
		endX = Math.floor(endX);
		endY = Math.floor(endY);
		if (startX === endX && startY === endY) return [];
		if (!(mapData.cellTypes[endX + endY * mapData.width] & mapData.walkableType)) return [];
		if (existingPath && existingPath.length > 0) {
			const existingStartX = existingPath[0].x;
			const existingStartY = existingPath[0].y;
			if (heuristic(startX, startY, existingStartX, existingStartY) <= 3) return existingPath;
		}
		const existingPathLookup = /* @__PURE__ */ new Map();
		if (existingPath && existingPath.length > 0) for (let i = 0; i < existingPath.length; i++) {
			const point = existingPath[i];
			existingPathLookup.set(getKey(point.x, point.y), i);
		}
		const openSet = new PriorityQueue();
		const closedSet = /* @__PURE__ */ new Set();
		const cameFrom = /* @__PURE__ */ new Map();
		const gScore = /* @__PURE__ */ new Map();
		const fScore = /* @__PURE__ */ new Map();
		const startKey = getKey(startX, startY);
		openSet.enqueue([startX, startY], 0);
		gScore.set(startKey, 0);
		fScore.set(startKey, heuristic(startX, startY, endX, endY));
		const warps = mapData.warps || [];
		const minRecalculationPoints = existingPath && existingPath.length > 0 ? Math.floor(existingPath.length * .25) : 0;
		while (openSet.values.length > 0) {
			const current = openSet.dequeue().val;
			const currentX = current[0];
			const currentY = current[1];
			const currentKey = getKey(currentX, currentY);
			if (currentX === endX && currentY === endY) {
				const path = [];
				let key = currentKey;
				while (cameFrom.has(key)) {
					const [x, y, isWarp, warpId] = cameFrom.get(key);
					path.unshift({
						x: parseInt(x),
						y: parseInt(y),
						isWarp,
						warpId
					});
					key = getKey(x, y);
				}
				path.unshift({
					x: startX,
					y: startY
				});
				return path;
			}
			if (existingPathLookup.has(currentKey) && existingPathLookup.get(currentKey) >= minRecalculationPoints) {
				const pathIndex = existingPathLookup.get(currentKey);
				const newPath = [];
				let key = currentKey;
				while (cameFrom.has(key)) {
					const [x, y, isWarp, warpId] = cameFrom.get(key);
					newPath.unshift({
						x: parseInt(x),
						y: parseInt(y),
						isWarp,
						warpId
					});
					key = getKey(x, y);
				}
				newPath.unshift({
					x: startX,
					y: startY
				});
				if (pathIndex < existingPath.length - 1) for (let i = pathIndex + 1; i < existingPath.length; i++) newPath.push(existingPath[i]);
				return newPath;
			}
			closedSet.add(currentKey);
			const neighbors = getNeighbors(currentX, currentY, mapData, warps);
			for (const neighbor of neighbors) {
				const neighborKey = getKey(neighbor.x, neighbor.y);
				if (closedSet.has(neighborKey)) continue;
				const tentativeGScore = gScore.get(currentKey) + neighbor.cost;
				if (!openSet.values.some((node) => getKey(node.val[0], node.val[1]) === neighborKey)) openSet.enqueue([neighbor.x, neighbor.y], tentativeGScore + heuristic(neighbor.x, neighbor.y, endX, endY));
				else if (tentativeGScore >= gScore.get(neighborKey)) continue;
				cameFrom.set(neighborKey, [
					currentX,
					currentY,
					neighbor.isWarp,
					neighbor.warpId
				]);
				gScore.set(neighborKey, tentativeGScore);
				fScore.set(neighborKey, tentativeGScore + heuristic(neighbor.x, neighbor.y, endX, endY));
			}
		}
		return [];
	}
	/**
	* The route the client's navigation takes between two cells of the map (CPathFinder::FindPath).
	* Only a route that needs one of the map's own warps is left to findPath above.
	*/
	function clientPath(startX, startY, endX, endY, mapData) {
		const path = findNaviPath({
			width: mapData.width,
			height: mapData.height,
			blocked: (x, y) => !(mapData.cellTypes[x + y * mapData.width] & mapData.walkableType)
		}, Math.floor(startX), Math.floor(startY), Math.floor(endX), Math.floor(endY));
		return path ? path.map((point) => ({
			x: point.x,
			y: point.y,
			isWarp: false,
			warpId: null
		})) : null;
	}
	self.onmessage = function(e) {
		const data = e.data;
		switch (data.type) {
			case "findPath": {
				const path = clientPath(data.startX, data.startY, data.endX, data.endY, data.mapData) || findPath(data.startX, data.startY, data.endX, data.endY, data.mapData, data.existingPath);
				self.postMessage({
					type: "pathResult",
					path,
					workerId: data.workerId
				});
				break;
			}
		}
	};
})();
