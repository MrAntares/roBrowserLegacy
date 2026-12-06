/**
 * Renderer/Effects/SongEffectSim.js
 *
 * Pure simulation and geometry builder for Bard/Dancer ground song primitives,
 * matching CRagEffect::Bottom_Music (PP_BOTTOM), Bottom_Out (PP_BOTTOMOUT),
 * TexturedMagicRing (PP_BOTTOM2 / RenderColorPlane), and TexturedGlow (PP_GI_5).
 *
 * All motion advances on the official 60 Hz tick clock (5 RO units = 1 cell).
 * Vertex layout: [x, y, z, u, v, alpha] (VERTEX_STRIDE = 6 floats).
 */

export const PRIM_TICK_MS = 1000 / 60;
export const UNITS_PER_CELL = 5;
export const VERTEX_STRIDE = 6;

const DEG_TO_RAD = Math.PI / 180;
const INV_SQRT2 = Math.SQRT1_2;

// Precomputed 360-degree trig tables (mirrors g_sinTable / g_cosTable in RagEffect.cpp)
const SIN_TABLE = new Float32Array(360);
const COS_TABLE = new Float32Array(360);
for (let d = 0; d < 360; d++) {
	const rad = d * DEG_TO_RAD;
	SIN_TABLE[d] = Math.sin(rad);
	COS_TABLE[d] = Math.cos(rad);
}

// Precomputed sin(order * 9 deg) for the 21 ring vertices in TexturedGlow (PP_GI_5)
const GLOW_BASE_SIN = new Float32Array(21);
for (let i = 0; i < 21; i++) {
	GLOW_BASE_SIN[i] = Math.sin(i * 9 * DEG_TO_RAD);
}

function writeVertex(out, i, center, x, y, up, u, v, alpha) {
	out[i + 0] = center[0] + 0.5 + x / UNITS_PER_CELL;
	out[i + 1] = -center[2] - up / UNITS_PER_CELL;
	out[i + 2] = center[1] + 0.5 + y / UNITS_PER_CELL;
	out[i + 3] = u;
	out[i + 4] = v;
	out[i + 5] = alpha;
	return i + VERTEX_STRIDE;
}

function writeQuad(
	out,
	o,
	center,
	x0,
	y0,
	up0,
	u0,
	v0,
	x1,
	y1,
	up1,
	u1,
	v1,
	x2,
	y2,
	up2,
	u2,
	v2,
	x3,
	y3,
	up3,
	u3,
	v3,
	alpha
) {
	o = writeVertex(out, o, center, x0, y0, up0, u0, v0, alpha);
	o = writeVertex(out, o, center, x1, y1, up1, u1, v1, alpha);
	o = writeVertex(out, o, center, x2, y2, up2, u2, v2, alpha);

	o = writeVertex(out, o, center, x0, y0, up0, u0, v0, alpha);
	o = writeVertex(out, o, center, x2, y2, up2, u2, v2, alpha);
	return writeVertex(out, o, center, x3, y3, up3, u3, v3, alpha);
}

/**
 * Create simulation state for a song effect spec.
 *
 * @param {object} spec
 * @param {function} [random]
 * @return {object} state
 */
export function createSongState(spec, random = Math.random) {
	const mode = spec.mode || 'bottom';

	if (mode === 'bottom') {
		return {
			mode,
			tick: 0,
			distance: spec.distance ?? 3.0,
			rotStart: Math.floor(random() * 360),
			phase: 0,
			angle: 45,
			spin: !!spec.spin,
			alpha: 200
		};
	}

	if (mode === 'bottom_out') {
		const count = spec.count ?? 2;
		const slots = [];
		for (let i = 0; i < count; i++) {
			slots.push({
				process: Math.floor(random() * 11),
				distance: Math.floor(random() * 6) + 5.0,
				phase: 0,
				angle: 45,
				alpha: 0,
				up: 0
			});
		}
		return { mode, tick: 0, slots };
	}

	if (mode === 'color_plane') {
		const kind = spec.kind ?? 0;
		const slots = [];
		if (kind === 0) {
			for (let i = 0; i < 4; i++) {
				slots.push({
					angle: Math.floor(random() * 360),
					x0: Math.floor(random() * 40) - 20,
					y0: Math.floor(random() * 40) - 20,
					x1: 0,
					y1: 0,
					alpha: 15,
					maxHeight: 20
				});
			}
		} else if (kind === 1 || kind === 2) {
			for (let i = 0; i < 4; i++) {
				let x0, y0, x1, y1;
				if (i < 2) {
					x0 = Math.floor(random() * 7) - 3;
					y0 = -3;
					x1 = -x0;
					y1 = 3;
				} else {
					x0 = -3;
					y0 = Math.floor(random() * 7) - 3;
					x1 = 3;
					y1 = -y0;
				}
				slots.push({
					angle: Math.floor(random() * 360),
					x0,
					y0,
					x1,
					y1,
					alpha: 50,
					maxHeight: 20
				});
			}
		} else {
			slots.push(
				{ angle: Math.floor(random() * 360), x0: 6, y0: 0, x1: -6, y1: 0, alpha: 100, maxHeight: 20 },
				{ angle: Math.floor(random() * 360), x0: 0, y0: -6, x1: 0, y1: 6, alpha: 100, maxHeight: 20 }
			);
		}
		return {
			mode,
			tick: 0,
			angleSpeed: kind === 1 ? 4 : 2,
			slots
		};
	}

	// textured_glow (PP_GI_5)
	return {
		mode: 'textured_glow',
		tick: 0,
		process: 0,
		rotStart: Math.floor(random() * 360),
		alphaT: Math.floor(random() * 360),
		maxHeight: Math.floor(random() * 10) + 25.0,
		distance: 3.0,
		alpha: 50 - Math.floor(random() * 10)
	};
}

/**
 * Step a song state forward by one 60 Hz tick.
 *
 * @param {object} state
 */
export function stepSongState(state) {
	state.tick++;

	if (state.mode === 'bottom') {
		state.phase = (state.phase + 5) % 360;
		state.rotStart = (state.rotStart + 1) % 360;
		if (state.spin) {
			state.angle = (state.angle + 10) % 360;
		}
		return;
	}

	if (state.mode === 'bottom_out') {
		for (let i = 0; i < state.slots.length; i++) {
			const slot = state.slots[i];
			slot.process++;
			if (slot.process <= 10) {
				slot.alpha += 25;
			} else {
				slot.alpha -= 5;
				if (slot.alpha <= 0) {
					slot.alpha = 0;
					slot.process = 0;
					slot.up = 0;
				} else {
					slot.up += 0.2;
				}
			}
			slot.phase = (slot.phase + 5) % 360;
		}
		return;
	}

	if (state.mode === 'color_plane') {
		for (let i = 0; i < state.slots.length; i++) {
			const slot = state.slots[i];
			slot.angle = (slot.angle + state.angleSpeed) % 360;
			slot.maxHeight = 20.0 + 10.0 * SIN_TABLE[slot.angle];
		}
		return;
	}

	// textured_glow
	state.process++;
	state.alphaT = (state.alphaT + 1) % 360;
	state.rotStart = (state.rotStart + 3) % 360;
	state.distance = SIN_TABLE[state.alphaT] + 3.0;
}

/**
 * Advance state to the target 60 Hz tick.
 *
 * @param {object} state
 * @param {number} targetTick
 * @return {boolean} whether the state advanced
 */
export function advanceSongState(state, targetTick) {
	if (targetTick <= state.tick) {
		return false;
	}
	// Cap catch-up steps in case of tab backgrounding
	const steps = Math.min(targetTick - state.tick, 120);
	state.tick = targetTick - steps;
	while (state.tick < targetTick) {
		stepSongState(state);
	}
	return true;
}

/**
 * Vertex count needed for the given mode/state.
 *
 * @param {object} state
 * @return {number}
 */
export function songVertexCount(state) {
	if (state.mode === 'bottom') {
		return 6;
	}
	if (state.mode === 'bottom_out' || state.mode === 'color_plane') {
		return state.slots.length * 6;
	}
	return 20 * 6;
}

function buildFieldQuad(out, o, center, distance, phase, angle, up, alpha) {
	const rx = distance * (1 + 0.05 * SIN_TABLE[phase]);

	// Fast path for non-spinning axis-aligned 45-degree quads
	if (angle === 45) {
		const s = rx * INV_SQRT2;
		return writeQuad(out, o, center, s, s, up, 0, 0, -s, s, up, 1, 0, -s, -s, up, 1, 1, s, -s, up, 0, 1, alpha);
	}

	const a0 = angle % 360;
	const a1 = (angle + 90) % 360;
	const a2 = (angle + 180) % 360;
	const a3 = (angle + 270) % 360;

	return writeQuad(
		out,
		o,
		center,
		rx * COS_TABLE[a0],
		rx * SIN_TABLE[a0],
		up,
		0,
		0,
		rx * COS_TABLE[a1],
		rx * SIN_TABLE[a1],
		up,
		1,
		0,
		rx * COS_TABLE[a2],
		rx * SIN_TABLE[a2],
		up,
		1,
		1,
		rx * COS_TABLE[a3],
		rx * SIN_TABLE[a3],
		up,
		0,
		1,
		alpha
	);
}

/**
 * Fill a vertex buffer with the current frame's triangles.
 *
 * @param {Float32Array} out
 * @param {object} state
 * @param {Array} center [x, y, z] in cells
 */
export function buildSongGeometry(out, state, center) {
	if (state.mode === 'bottom') {
		const up = 6.0 - 3.0 * SIN_TABLE[state.rotStart];
		buildFieldQuad(out, 0, center, state.distance, state.phase, state.angle, up, state.alpha / 255);
		return;
	}

	if (state.mode === 'bottom_out') {
		let o = 0;
		for (let i = 0; i < state.slots.length; i++) {
			const slot = state.slots[i];
			o = buildFieldQuad(out, o, center, slot.distance, slot.phase, slot.angle, slot.up, slot.alpha / 255);
		}
		return;
	}

	if (state.mode === 'color_plane') {
		let o = 0;
		for (let i = 0; i < state.slots.length; i++) {
			const s = state.slots[i];
			o = writeQuad(
				out,
				o,
				center,
				s.x1,
				s.y1,
				0,
				0,
				1,
				s.x0,
				s.y0,
				0,
				1,
				1,
				s.x0,
				s.y0,
				s.maxHeight,
				1,
				0,
				s.x1,
				s.y1,
				s.maxHeight,
				0,
				0,
				s.alpha / 255
			);
		}
		return;
	}

	// textured_glow (PP_GI_5)
	let o = 0;
	const modSin = SIN_TABLE[state.process % 360];
	const alpha = state.alpha / 255;
	let prevX = 0;
	let prevY = 0;
	let prevH = 0;

	for (let order = 0; order <= 20; order++) {
		const angle = ((order === 20 ? 0 : order * 18) + state.rotStart) % 360;
		const curX = COS_TABLE[angle] * state.distance;
		const curY = SIN_TABLE[angle] * state.distance;
		const baseH = GLOW_BASE_SIN[order] * state.maxHeight;
		const curH = baseH + baseH * 0.3 * modSin;

		if (order > 0) {
			o = writeQuad(
				out,
				o,
				center,
				prevX,
				prevY,
				0,
				0,
				1,
				curX,
				curY,
				0,
				1,
				1,
				curX,
				curY,
				curH,
				1,
				0,
				prevX,
				prevY,
				prevH,
				0,
				0,
				alpha
			);
		}

		prevX = curX;
		prevY = curY;
		prevH = curH;
	}
}
