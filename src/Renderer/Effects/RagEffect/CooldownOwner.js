/**
 * @module Renderer/Effects/RagEffect/CooldownOwner
 *
 * The client's cooldown clock (rodecomp UI/Cooldowns): a 24-vertex wipe drawn
 * over a 16x16 status icon, turning as the status runs out. The converted
 * status column (EF_STATUS_STATE, Move2DPrimitive / Render2DPrimitive) asks
 * g_cooldownOwner for the state of each status and draws it.
 *
 * Hand-ported (the converter covers effects, not UI): CooldownState.cpp,
 * CooldownDrawing.cpp, CooldownOwner.cpp. Statuses are registered as the
 * client's GameMode does on its status packets (Register).
 */

import { submitTriangleList, WHITE_TEXTURE, RSF_ALPHA, RSF_NO_DEPTH } from './PrimRenderQueue.js';

const DEGREE = 0.017453292;

/** what the client submits the clock with (0x201) */
const FLAGS = RSF_NO_DEPTH | RSF_ALPHA;

function newVertex() {
	return { x: 0, y: 0, z: 0, rhw: 0, u: 0, v: 0, diffuse: 0 };
}

/** CooldownNow: timeGetTime */
let _now = () => Date.now() >>> 0;

/**
 * @param {function(): number} now the clock in ms (timeGetTime)
 */
export function setCooldownClock(now) {
	_now = now;
}

export class CooldownState {
	constructor(slot, x, y, duration, start, elapsed, reverse) {
		this.edges = new Map();
		this.segment = 0;
		this.vertexCount = 24;
		this.angle = 0;
		this.duration = duration >>> 0;
		this.start = start >>> 0;
		this.elapsed = elapsed >>> 0;
		this.finalMinute = 0;
		this.reverse = reverse;
		this.vertices = Array.from({ length: 24 }, newVertex);
		this.x = x;
		this.y = y;
		this.slot = slot;
		this.color = reverse === 0 ? 0xaa000000 : 0xaaffffff;
	}

	ClearEdges() {
		this.edges.clear();
	}

	/** std::map::insert: an edge already there stays */
	AddEdge(key, origin, radius, increasing) {
		if (!this.edges.has(key)) {
			this.edges.set(key, { origin, current: origin, radius, increasing });
		}
	}

	EdgePosition(origin, radius, increasing) {
		const tangent = Math.fround(Math.tan(Math.fround(this.angle * DEGREE)));
		const distance = Math.fround(radius / tangent);
		return increasing !== 0 ? Math.fround(distance + origin) : Math.fround(origin - distance);
	}

	UpdateSegment(progress) {
		if (this.duration === 0) {
			return;
		}
		this.angle = progress === 0 ? 0 : Math.fround((progress / this.duration) * 360);
		this.segment = this.angle >= 0 && this.angle < 315 ? Math.floor(this.angle / 45) : 7;
		const backwardCount = 24 - this.segment * 3;
		const forwardCount = 3 + this.segment * 3;
		this.vertexCount = this.reverse !== 0 ? forwardCount : backwardCount;
		this.angle = Math.fround(90 - (this.angle - this.segment * 45));
	}

	Update() {
		let progress = (_now() + this.elapsed - this.start) >>> 0;
		if ((this.duration - progress) >>> 0 <= 60000 && this.finalMinute === 0 && this.reverse === 1) {
			const previous = this.duration;
			this.finalMinute = 1;
			this.duration = 60000;
			this.elapsed = (progress - previous + 60000) >>> 0;
			this.start = _now();
			this.angle = 0;
			this.color = 0xaaff6633;
			progress = this.elapsed;
		}
		this.UpdateSegment(progress);
		const edge = this.edges.get(this.segment);
		if (this.duration > progress) {
			edge.current = this.EdgePosition(edge.origin, edge.radius, edge.increasing);
			return edge.current;
		}
		return edge.origin;
	}
}

/** a vertex copied by value (value.vertices[5] = value.vertices[4]) */
function copyVertex(to, from) {
	Object.assign(to, from);
}

export class CooldownOwner {
	constructor() {
		this.values = new Map();
		this.normal = [];
		this.reverse = [];
	}

	/** a status's clock: duration ms, started at `start`, `elapsed` ms already gone */
	Register(id, duration, start, elapsed) {
		this.values.set(id >>> 0, new CooldownState(0, 0, 0, duration, start, elapsed, 1));
	}

	Remove(id) {
		this.values.delete(id >>> 0);
	}

	Find(id) {
		return this.values.get(id >>> 0) || null;
	}

	ClearReverseCommands() {
		this.reverse.length = 0;
	}

	Draw(centerX, centerY, radiusX, radiusY, value, limit, offsetX, offsetY) {
		if (value.x <= 0 || value.y <= 0) {
			return;
		}
		const color = value.color >>> 0;
		if ((color & 0xff000000) === 0) {
			return;
		}
		const v = value.vertices;
		const top = centerY - radiusY;
		const bottom = centerY + radiusY;
		v[1].x = v[23].x = centerX;
		v[1].y = v[23].y = top;
		v[11].x = v[13].x = centerX;
		v[11].y = v[13].y = bottom;
		for (let i = 0; i < 24; ++i) {
			if (i % 3 === 0) {
				v[i].x = centerX;
				v[i].y = centerY;
			}
			v[i].z = 0.000001;
			v[i].rhw = 0.999999;
			v[i].u = 0;
			v[i].v = 0;
			v[i].diffuse = color;
		}
		const right = centerX + radiusX;
		const left = centerX - radiusX;
		v[5].y = v[7].y = centerY;
		v[2].y = v[4].y = top;
		v[8].y = v[10].y = bottom;
		v[14].y = v[16].y = bottom;
		v[17].y = v[19].y = centerY;
		v[20].y = v[22].y = top;
		const near = value.reverse === 0 ? left : right;
		const far = value.reverse === 0 ? right : left;
		for (const i of [2, 4, 5, 7, 8, 10]) {
			v[i].x = near;
		}
		for (const i of [14, 16, 17, 19, 20, 22]) {
			v[i].x = far;
		}
		if (value.reverse === 0) {
			value.AddEdge(0, v[23].x, radiusX, 1);
			value.AddEdge(1, v[20].y, radiusY, 1);
			value.AddEdge(2, v[17].y, radiusY, 1);
			value.AddEdge(3, v[14].x, radiusX, 0);
			value.AddEdge(4, v[11].x, radiusX, 0);
			value.AddEdge(5, v[8].y, radiusY, 0);
			value.AddEdge(6, v[5].y, radiusY, 0);
			value.AddEdge(7, v[2].x, radiusX, 1);
		} else {
			value.AddEdge(0, v[1].x, radiusX, 1);
			value.AddEdge(1, v[4].y, radiusY, 1);
			value.AddEdge(2, v[7].y, radiusY, 1);
			value.AddEdge(3, v[10].x, radiusX, 0);
			value.AddEdge(4, v[13].x, radiusX, 0);
			value.AddEdge(5, v[16].y, radiusY, 0);
			value.AddEdge(6, v[19].y, radiusY, 0);
			value.AddEdge(7, v[22].x, radiusX, 1);
			this.DrawReverse(value);
			return;
		}
		if (value.duration === 0) {
			return;
		}
		// the moving vertex of each segment, and the axis it moves on
		const moving = [
			[23, 'x'],
			[20, 'y'],
			[17, 'y'],
			[14, 'x'],
			[11, 'x'],
			[8, 'y'],
			[5, 'y'],
			[2, 'x']
		][value.segment];
		if (moving) {
			v[moving[0]][moving[1]] = value.Update();
		}
		if ((limit !== 0 ? limit : 6) <= value.y) {
			return;
		}
		for (let i = 0; i < 24; ++i) {
			v[i].x += value.x + 12 + offsetX;
			v[i].y += value.y + 12 + offsetY;
		}
		this.normal.push({
			vertices: v.map(vertex => ({ ...vertex })),
			vertexCount: value.vertexCount,
			texture: WHITE_TEXTURE
		});
	}

	DrawReverse(value) {
		if (value.duration === 0) {
			return;
		}
		const v = value.vertices;
		// segment: [moving vertex, axis, the vertex it snaps to once past, the vertices that take it]
		const segments = [
			[2, 'x', 4, [5, 2]],
			[5, 'y', 7, [8, 5]],
			[8, 'y', 10, [11, 8]],
			[11, 'x', 13, [14, 11]],
			[14, 'x', 16, [17, 14]],
			[17, 'y', 19, [20, 17]],
			[20, 'y', 22, [23, 20]],
			[23, 'x', null, []]
		];
		const segment = value.segment;
		const entry = segments[segment];
		if (entry) {
			v[entry[0]][entry[1]] = value.Update();
			if (entry[2] !== null && value.segment !== segment) {
				for (const target of entry[3]) {
					copyVertex(v[target], v[entry[2]]);
				}
			}
		}
		for (let i = 0; i < 24; ++i) {
			v[i].x += value.x;
			v[i].y += value.y;
		}
		this.reverse.push({
			vertices: v.map(vertex => ({ ...vertex })),
			vertexCount: value.vertexCount,
			texture: WHITE_TEXTURE
		});
	}

	SubmitNormal() {
		for (const command of this.normal) {
			submitTriangleList(command, FLAGS);
		}
		this.normal.length = 0;
	}

	SubmitReverse() {
		for (const command of this.reverse) {
			submitTriangleList(command, FLAGS);
		}
		this.reverse.length = 0;
	}
}
