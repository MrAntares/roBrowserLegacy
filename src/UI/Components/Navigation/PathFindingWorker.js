/**
 * UI/Components/Navigation/PathFindingWorker.js
 *
 * High-speed Web Worker for A* pathfinding calculations (Binary Min-Heap + TypedArrays).
 * Replaces O(N^2 log N) Array.sort/shift + string-key Map/Set lookups with O(E log V) flat arrays.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

const SQRT2 = 1.41421356;
const DIAG_EXTRA = 0.41421356;

const DIR_DX = [0, 1, 0, -1, 1, 1, -1, -1];
const DIR_DY = [1, 0, -1, 0, 1, -1, 1, -1];
const DIR_COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2];

/**
 * Compact Binary Min-Heap storing integer cell indices and float f-scores.
 * Push and pop are O(log N) with zero per-node object allocation.
 */
class MinHeap {
	constructor(initialCapacity = 1024) {
		this.nodes = new Int32Array(initialCapacity);
		this.scores = new Float32Array(initialCapacity);
		this.size = 0;
	}

	_grow() {
		const nextCap = this.nodes.length * 2;
		const nextNodes = new Int32Array(nextCap);
		const nextScores = new Float32Array(nextCap);
		nextNodes.set(this.nodes);
		nextScores.set(this.scores);
		this.nodes = nextNodes;
		this.scores = nextScores;
	}

	push(nodeIdx, score) {
		if (this.size >= this.nodes.length) {
			this._grow();
		}
		let i = this.size++;
		const nodes = this.nodes;
		const scores = this.scores;
		while (i > 0) {
			const parent = (i - 1) >> 1;
			if (scores[parent] <= score) {
				break;
			}
			nodes[i] = nodes[parent];
			scores[i] = scores[parent];
			i = parent;
		}
		nodes[i] = nodeIdx;
		scores[i] = score;
	}

	pop() {
		const top = this.nodes[0];
		const lastIdx = --this.size;
		if (lastIdx > 0) {
			const nodes = this.nodes;
			const scores = this.scores;
			const movedNode = nodes[lastIdx];
			const movedScore = scores[lastIdx];
			let i = 0;
			const half = lastIdx >> 1;
			while (i < half) {
				let child = (i << 1) + 1;
				const right = child + 1;
				if (right < lastIdx && scores[right] < scores[child]) {
					child = right;
				}
				if (movedScore <= scores[child]) {
					break;
				}
				nodes[i] = nodes[child];
				scores[i] = scores[child];
				i = child;
			}
			nodes[i] = movedNode;
			scores[i] = movedScore;
		}
		return top;
	}
}

// Worker-side cached map data & pre-indexed warp lookup
let _cachedMap = null;
let _cachedWarpLookup = null;
let _gScoreBuf = null;
let _parentBuf = null;
let _closedBuf = null;
let _bufSize = 0;

function ensureScratchBuffers(totalCells) {
	if (_bufSize < totalCells) {
		_gScoreBuf = new Float32Array(totalCells);
		_parentBuf = new Int32Array(totalCells);
		_closedBuf = new Uint8Array(totalCells);
		_bufSize = totalCells;
	}
	_gScoreBuf.fill(Infinity, 0, totalCells);
	_parentBuf.fill(-1, 0, totalCells);
	_closedBuf.fill(0, 0, totalCells);
}

function buildWarpLookup(warps, w, h) {
	if (!warps || !warps.length) {
		return null;
	}
	const lookup = new Map();
	for (let i = 0; i < warps.length; i++) {
		const warp = warps[i];
		const sx = Math.floor(Number(warp.srcX));
		const sy = Math.floor(Number(warp.srcY));
		const dx = Math.floor(Number(warp.destX));
		const dy = Math.floor(Number(warp.destY));
		if (dx < 0 || dx >= w || dy < 0 || dy >= h) {
			continue;
		}
		const entry = { destX: dx, destY: dy, destIdx: dx + dy * w, warpId: warp.id };
		for (let oy = -1; oy <= 1; oy++) {
			const cy = sy + oy;
			if (cy < 0 || cy >= h) continue;
			for (let ox = -1; ox <= 1; ox++) {
				const cx = sx + ox;
				if (cx < 0 || cx >= w) continue;
				const cellIdx = cx + cy * w;
				let list = lookup.get(cellIdx);
				if (!list) {
					list = [];
					lookup.set(cellIdx, list);
				}
				list.push(entry);
			}
		}
	}
	return lookup.size > 0 ? lookup : null;
}

function heuristic(x1, y1, x2, y2) {
	const dx = x1 > x2 ? x1 - x2 : x2 - x1;
	const dy = y1 > y2 ? y1 - y2 : y2 - y1;
	return dx > dy ? dx + DIAG_EXTRA * dy : dy + DIAG_EXTRA * dx;
}

function reconstructPath(endIdx, startIdx, w, parentBuf, warpEdges) {
	const rev = [];
	const ex = endIdx % w;
	const ey = (endIdx - ex) / w;
	rev.push({ x: ex, y: ey, isWarp: false, warpId: undefined });

	let cur = endIdx;
	while (cur !== startIdx && cur !== -1) {
		const prev = parentBuf[cur];
		if (prev === -1) {
			break;
		}
		const px = prev % w;
		const py = (prev - px) / w;
		const warpId = warpEdges ? warpEdges.get(cur) : undefined;
		rev.push({
			x: px,
			y: py,
			isWarp: warpId !== undefined,
			warpId: warpId
		});
		cur = prev;
	}
	rev.reverse();
	return rev;
}

function findPath(startX, startY, endX, endY, mapData, existingPath) {
	if (!mapData || !mapData.cellTypes || !mapData.width || !mapData.height) {
		return [];
	}

	const w = mapData.width | 0;
	const h = mapData.height | 0;
	const cells = mapData.cellTypes;
	const walkMask = mapData.walkableType;
	const totalCells = w * h;

	startX = Math.floor(startX);
	startY = Math.floor(startY);
	endX = Math.floor(endX);
	endY = Math.floor(endY);

	if (startX === endX && startY === endY) {
		return [];
	}

	if (startX < 0 || startX >= w || startY < 0 || startY >= h || endX < 0 || endX >= w || endY < 0 || endY >= h) {
		return [];
	}

	const startIdx = startX + startY * w;
	const endIdx = endX + endY * w;

	// Check if end point is walkable
	if ((cells[endIdx] & walkMask) === 0) {
		return [];
	}

	// Reuse existing path when start is already within 3 cells
	let existingLookup = null;
	let minRecalcPoints = 0;
	if (existingPath && existingPath.length > 0) {
		const distToExisting = heuristic(startX, startY, existingPath[0].x, existingPath[0].y);
		if (distToExisting <= 3) {
			return existingPath;
		}
		existingLookup = new Map();
		for (let i = 0; i < existingPath.length; i++) {
			const pt = existingPath[i];
			existingLookup.set((pt.x | 0) + (pt.y | 0) * w, i);
		}
		minRecalcPoints = Math.floor(existingPath.length * 0.25);
	}

	ensureScratchBuffers(totalCells);
	const gScore = _gScoreBuf;
	const parentBuf = _parentBuf;
	const closed = _closedBuf;
	const warpLookup = _cachedWarpLookup;
	const warpEdges = warpLookup ? new Map() : null;

	const openHeap = new MinHeap(1024);
	gScore[startIdx] = 0;
	openHeap.push(startIdx, heuristic(startX, startY, endX, endY));

	while (openHeap.size > 0) {
		const currentIdx = openHeap.pop();
		if (closed[currentIdx]) {
			continue;
		}

		if (currentIdx === endIdx) {
			return reconstructPath(endIdx, startIdx, w, parentBuf, warpEdges);
		}

		if (existingLookup) {
			const pathIdx = existingLookup.get(currentIdx);
			if (pathIdx !== undefined && pathIdx >= minRecalcPoints) {
				const newPath = reconstructPath(currentIdx, startIdx, w, parentBuf, warpEdges);
				for (let i = pathIdx + 1; i < existingPath.length; i++) {
					newPath.push(existingPath[i]);
				}
				return newPath;
			}
		}

		closed[currentIdx] = 1;
		const cx = currentIdx % w;
		const cy = (currentIdx - cx) / w;
		const currentG = gScore[currentIdx];

		// 8-direction neighbors with diagonal corner-clipping prevention
		for (let d = 0; d < 8; d++) {
			const dx = DIR_DX[d];
			const dy = DIR_DY[d];
			const nx = cx + dx;
			const ny = cy + dy;

			if (nx < 0 || nx >= w || ny < 0 || ny >= h) {
				continue;
			}
			const nIdx = nx + ny * w;
			if (closed[nIdx] || (cells[nIdx] & walkMask) === 0) {
				continue;
			}
			if (dx !== 0 && dy !== 0) {
				if ((cells[cx + dx + cy * w] & walkMask) === 0 || (cells[cx + (cy + dy) * w] & walkMask) === 0) {
					continue;
				}
			}

			const tentativeG = currentG + DIR_COST[d];
			if (tentativeG < gScore[nIdx]) {
				gScore[nIdx] = tentativeG;
				parentBuf[nIdx] = currentIdx;
				if (warpEdges) {
					warpEdges.delete(nIdx);
				}
				openHeap.push(nIdx, tentativeG + heuristic(nx, ny, endX, endY));
			}
		}

		// Same-map warp portal edges (O(1) lookup)
		if (warpLookup) {
			const cellWarps = warpLookup.get(currentIdx);
			if (cellWarps) {
				for (let i = 0; i < cellWarps.length; i++) {
					const we = cellWarps[i];
					const nIdx = we.destIdx;
					if (closed[nIdx]) {
						continue;
					}
					const tentativeG = currentG + 1;
					if (tentativeG < gScore[nIdx]) {
						gScore[nIdx] = tentativeG;
						parentBuf[nIdx] = currentIdx;
						warpEdges.set(nIdx, we.warpId);
						openHeap.push(nIdx, tentativeG + heuristic(we.destX, we.destY, endX, endY));
					}
				}
			}
		}
	}

	return [];
}

self.onmessage = function (e) {
	const data = e.data;
	if (!data) return;

	switch (data.type) {
		case 'findPath': {
			if (data.mapData && data.mapData.cellTypes) {
				_cachedMap = data.mapData;
				_cachedWarpLookup = buildWarpLookup(data.mapData.warps, data.mapData.width | 0, data.mapData.height | 0);
			}
			const activeMap = data.mapData && data.mapData.cellTypes ? data.mapData : _cachedMap;
			const path = findPath(data.startX, data.startY, data.endX, data.endY, activeMap, data.existingPath);
			self.postMessage({
				type: 'pathResult',
				path: path,
				workerId: data.workerId,
				requestId: data.requestId
			});
			break;
		}
	}
};
