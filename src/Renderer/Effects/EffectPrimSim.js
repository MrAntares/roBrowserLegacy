/**
 * Renderer/Effects/EffectPrimSim.js
 *
 * Motion and geometry of the official client's effect primitives, without
 * any WebGL, so it can be tested on its own.
 *
 * The official client moves effects on a fixed clock of a tick every 16 ms (62.5 a second),
 * in its own world units (5 units are one roBrowser cell). Values here keep
 * those units: sizes are units, speeds are units per tick, angles are degrees.
 *
 * Supported primitives:
 *  - 'ring':     a flat textured band (an outer and an inner circle), growing outwards.
 *  - 'sphere':   a textured sphere, growing and spinning around the vertical axis.
 *  - 'quad':     a flat textured square lying level, centred on the position (official type 15).
 *  - 'cylinder': a 3D frustum/cylinder band (official PP_3DCYLINDER),
 *                tilted by latitude/longitude and advancing along its local up axis.
 *
 * Effect description keys (all optional except prim and texture):
 *  - prim {string}          'ring', 'sphere' or 'quad'
 *  - frames {number}        lifetime in ticks (default 100)
 *  - radius {number}        start radius (default 0)
 *  - radiusSpeed {number}   radius change per tick (default 0)
 *  - radiusAccel {number}   change of radiusSpeed per tick (default 0)
 *  - width {number}         ring band width (default 0)
 *  - segments {number}      segments around (default 10)
 *  - bands {number}         sphere latitude bands (default 5)
 *  - uStep {number}         ring texture U advance per segment (default 0.25)
 *  - yaw {number}           start rotation around the vertical axis (default 0)
 *  - spin {number}          yaw change per tick (default 0)
 *  - alpha {number}         start alpha, 0..254 (default 254)
 *  - alphaSpeed {number}    alpha change per tick (default 0)
 *  - alphaMax {number}      alpha ceiling (default 254)
 *  - fadeOutFrame {number}  tick on which the fade to 0 starts (default none)
 *  - color {Array}          tint, [r, g, b] out of 255 (default white)
 *  - size {number}          quad half side, the square spans -size..+size (default 0)
 *  - sizeSpeed {number}     size change per tick (default 0)
 *  - sizeAccel {number}     change of sizeSpeed per tick (default 0)
 *  - sizeChangeFrame {number}  tick on which sizeSpeed and sizeAccel are replaced (default none)
 *  - sizeChangeSpeed {number}  sizeSpeed from that tick
 *  - sizeChangeAccel {number}  sizeAccel from that tick
 *  - height {number}        quad height above the ground (default 0)
 */

/**
 * @var {number} length of one tick of the official effect clock, in ms
 */
export const PRIM_TICK_MS = 16;

/**
 * @var {number} official world units per roBrowser cell
 */
export const UNITS_PER_CELL = 5;

/**
 * Read a numeric option
 *
 * @param {number} value
 * @param {number} fallback
 * @return {number}
 */
function num(value, fallback) {
	return typeof value === 'number' && !isNaN(value) ? value : fallback;
}

/**
 * Starting state of a primitive
 *
 * @param {object} effect description
 * @return {object} state
 */
export function createPrimState(effect) {
	return {
		frame: 0,
		frames: num(effect.frames, 100),
		radius: num(effect.radius, 0),
		radiusSpeed: num(effect.radiusSpeed, 0),
		radiusAccel: num(effect.radiusAccel, 0),
		yaw: num(effect.yaw, 0),
		spin: num(effect.spin, 0),
		alpha: num(effect.alpha, 254),
		alphaSpeed: num(effect.alphaSpeed, 0),
		alphaMax: num(effect.alphaMax, 254),
		fadeOutFrame: num(effect.fadeOutFrame, -1),
		size: num(effect.size, 0),
		sizeSpeed: num(effect.sizeSpeed, 0),
		sizeAccel: num(effect.sizeAccel, 0),
		sizeChangeFrame: num(effect.sizeChangeFrame, -1),
		sizeChangeSpeed: num(effect.sizeChangeSpeed, 0),
		sizeChangeAccel: num(effect.sizeChangeAccel, 0),
		// PP_3DCYLINDER state
		innerSize: num(effect.innerSize, 0),
		innerSpeed: num(effect.innerSpeed, 0),
		innerAccel: num(effect.innerAccel, 0),
		outerSize: num(effect.outerSize, 0),
		outerSpeed: num(effect.outerSpeed, 0),
		outerAccel: num(effect.outerAccel, 0),
		heightSize: num(effect.heightSize, 0),
		heightSpeed: num(effect.heightSpeed, 0),
		heightAccel: num(effect.heightAccel, 0),
		maxHeightSize: num(effect.maxHeightSize, 100),
		speed: num(effect.speed, 0),
		accel: num(effect.accel, 0),
		travel: 0,
		latitude: num(effect.latitude, 0),
		longitude: num(effect.longitude, 0)
	};
}

/**
 * Facing angle of an owner in the official client's convention, from a roBrowser
 * direction (0 south, then clockwise: 1 south-west ... 7 south-east).
 * The client measures it as atan2(dx, -dz) in degrees, 0..360; with the map's
 * y taken as the client's z that puts 0 on south and 90 on east.
 *
 * @param {number} direction roBrowser direction 0-7
 * @return {number} degrees
 */
export function facingAngle(direction) {
	const DX = [0, -1, -1, -1, 0, 1, 1, 1];
	const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
	const d = (((Math.round(direction) || 0) % 8) + 8) % 8;
	const angle = (Math.atan2(DX[d], -DY[d]) * 180) / Math.PI;
	return (angle + 360) % 360;
}

/**
 * Advance a primitive by one tick
 *
 * @param {object} state
 */
export function stepPrim(state) {
	// From the fade-out tick on, alpha falls in a straight line to reach 0 on the last tick.
	if (state.frame === state.fadeOutFrame && state.frames > state.frame) {
		state.alphaSpeed = -state.alpha / (state.frames - state.frame);
	}

	state.alpha = Math.min(state.alphaMax, Math.max(0, state.alpha + state.alphaSpeed));

	state.radiusSpeed += state.radiusAccel;
	state.radius += state.radiusSpeed;

	state.yaw += state.spin;

	// The quad's growth switches to new numbers once, on its change tick.
	if (state.frame === state.sizeChangeFrame) {
		state.sizeSpeed = state.sizeChangeSpeed;
		state.sizeAccel = state.sizeChangeAccel;
	}

	state.sizeSpeed += state.sizeAccel;
	state.size += state.sizeSpeed;

	// PP_3DCYLINDER updates
	state.speed += state.accel;
	state.travel += state.speed;
	state.innerSpeed += state.innerAccel;
	state.innerSize += state.innerSpeed;
	state.outerSpeed += state.outerAccel;
	state.outerSize += state.outerSpeed;
	state.heightSpeed += state.heightAccel;
	state.heightSize = Math.min(state.maxHeightSize, state.heightSize + state.heightSpeed);

	state.frame++;
}

/**
 * Advance a primitive up to the given tick (it never goes past its lifetime)
 *
 * @param {object} state
 * @param {number} frame
 * @return {boolean} whether the state changed
 */
export function advancePrim(state, frame) {
	const target = Math.min(frame, state.frames);
	let changed = false;

	while (state.frame < target) {
		stepPrim(state);
		changed = true;
	}

	return changed;
}

/**
 * Write one vertex in roBrowser's GL space
 * (x, y on the map, z up; GL keeps the map plane in x/z and points y down)
 */
function vertex(out, i, center, x, y, up, u, v) {
	out[i + 0] = center[0] + 0.5 + x / UNITS_PER_CELL;
	out[i + 1] = -center[2] - up / UNITS_PER_CELL;
	out[i + 2] = center[1] + 0.5 + y / UNITS_PER_CELL;
	out[i + 3] = u;
	out[i + 4] = v;
	return i + 5;
}

/**
 * Number of vertices a primitive draws (triangles, 5 floats each)
 *
 * @param {object} effect description
 * @return {number}
 */
export function primVertexCount(effect) {
	const segments = num(effect.segments, 10);

	if (effect.prim === 'sphere') {
		return segments * num(effect.bands, 5) * 6;
	}

	if (effect.prim === 'quad') {
		return 6;
	}

	return segments * 6;
}

/**
 * Build the ring: a band between radius and radius - width, lying on the ground.
 * U runs uStep per segment and starts again at 0 once it reaches 1;
 * V is 0 on the outer edge and 1 on the inner one.
 *
 * @param {Float32Array} out
 * @param {object} effect description
 * @param {object} state
 * @param {Array} center position, in cells
 */
function buildRing(out, effect, state, center) {
	const segments = num(effect.segments, 10);
	const step = (Math.PI * 2) / segments;
	const uStep = num(effect.uStep, 0.25);
	const outer = state.radius;
	const inner = outer - Math.min(num(effect.width, 0), outer);
	const yaw = (state.yaw / 180) * Math.PI;
	let u = 0;
	let o = 0;

	for (let i = 0; i < segments; ++i) {
		const a0 = yaw + i * step;
		const a1 = a0 + step;
		const c0 = Math.cos(a0),
			s0 = Math.sin(a0);
		const c1 = Math.cos(a1),
			s1 = Math.sin(a1);
		const u0 = u;
		const u1 = u + uStep;

		o = vertex(out, o, center, c0 * outer, s0 * outer, 0, u0, 0);
		o = vertex(out, o, center, c1 * outer, s1 * outer, 0, u1, 0);
		o = vertex(out, o, center, c0 * inner, s0 * inner, 0, u0, 1);

		o = vertex(out, o, center, c1 * outer, s1 * outer, 0, u1, 0);
		o = vertex(out, o, center, c1 * inner, s1 * inner, 0, u1, 1);
		o = vertex(out, o, center, c0 * inner, s0 * inner, 0, u0, 1);

		u = u1 >= 1 ? 0 : u1;
	}
}

/**
 * Build the sphere, centred on the position (its lower half is under the ground).
 * U = longitude / 360, V = (latitude + 90) / 180.
 *
 * @param {Float32Array} out
 * @param {object} effect description
 * @param {object} state
 * @param {Array} center position, in cells
 */
function buildSphere(out, effect, state, center) {
	const segments = num(effect.segments, 10);
	const bands = num(effect.bands, 5);
	const r = state.radius;
	const yaw = (state.yaw / 180) * Math.PI;
	let o = 0;

	const point = (lon, lat) => {
		const a = yaw + (lon / segments) * Math.PI * 2;
		const b = (lat / bands - 0.5) * Math.PI;
		const flat = Math.cos(b) * r;
		return [Math.cos(a) * flat, Math.sin(a) * flat, Math.sin(b) * r, lon / segments, lat / bands];
	};

	for (let j = 0; j < bands; ++j) {
		for (let i = 0; i < segments; ++i) {
			const p00 = point(i, j);
			const p10 = point(i + 1, j);
			const p01 = point(i, j + 1);
			const p11 = point(i + 1, j + 1);

			o = vertex(out, o, center, ...p00);
			o = vertex(out, o, center, ...p10);
			o = vertex(out, o, center, ...p01);

			o = vertex(out, o, center, ...p10);
			o = vertex(out, o, center, ...p11);
			o = vertex(out, o, center, ...p01);
		}
	}
}

/**
 * Build the quad: a level square spanning -size..+size on both ground axes,
 * height units above the ground, the whole texture corner to corner.
 *
 * @param {Float32Array} out
 * @param {object} effect description
 * @param {object} state
 * @param {Array} center position, in cells
 */
function buildQuad(out, effect, state, center) {
	const s = state.size;
	const up = num(effect.height, 0);
	let o = 0;

	o = vertex(out, o, center, s, s, up, 0, 0);
	o = vertex(out, o, center, s, -s, up, 1, 0);
	o = vertex(out, o, center, -s, s, up, 0, 1);

	o = vertex(out, o, center, s, -s, up, 1, 0);
	o = vertex(out, o, center, -s, -s, up, 1, 1);
	vertex(out, o, center, -s, s, up, 0, 1);
}

/**
 * Rotate a client-space point (x, y_down, z) by MakeXRotation(lat) then AppendYRotation(lon),
 * matching matrix::MakeXRotation + matrix::AppendYRotation in the official client.
 *
 * @param {number} px
 * @param {number} py client Y (down)
 * @param {number} pz client Z (north)
 * @param {number} cosLat
 * @param {number} sinLat
 * @param {number} cosLon
 * @param {number} sinLon
 * @return {Array<number>} [x, y_map, up] in client units (up = -y_down)
 */
function rotateLatLon(px, py, pz, cosLat, sinLat, cosLon, sinLon) {
	// Rx(lat): x1 = px, y1 = py * cosLat - pz * sinLat, z1 = py * sinLat + pz * cosLat
	const y1 = py * cosLat - pz * sinLat;
	const z1 = py * sinLat + pz * cosLat;
	// Ry(lon): x2 = x1 * cosLon + z1 * sinLon, y2 = y1, z2 = -x1 * sinLon + z1 * cosLon
	const x2 = px * cosLon + z1 * sinLon;
	const z2 = -px * sinLon + z1 * cosLon;
	return [x2, z2, -y1];
}

/**
 * Build the 3D cylinder band (official PP_3DCYLINDER):
 * inner ring at local y = 0 (v = 1), outer ring at local y = -heightSize (v = 0),
 * rotated by MakeXRotation(latitude) then AppendYRotation(longitude), translated by
 * offsetUp and Upward(travel, transform).
 *
 * @param {Float32Array} out
 * @param {object} effect description
 * @param {object} state
 * @param {Array} center position, in cells
 */
function buildCylinder(out, effect, state, center) {
	const segments = num(effect.segments, 10);
	const step = (Math.PI * 2) / segments;
	const uStep = num(effect.uStep, 0.25);
	const inner = state.innerSize;
	const outer = state.outerSize;
	const height = state.heightSize;
	const offsetUp = num(effect.offsetUp, 0);

	const lat = (state.latitude * Math.PI) / 180;
	const lon = (state.longitude * Math.PI) / 180;
	const cosLat = Math.cos(lat),
		sinLat = Math.sin(lat);
	const cosLon = Math.cos(lon),
		sinLon = Math.sin(lon);

	// Upward(travel): local (0, -travel, 0) rotated by transform
	const shift = rotateLatLon(0, -state.travel, 0, cosLat, sinLat, cosLon, sinLon);
	const ox = shift[0];
	const oy = shift[1];
	const oup = offsetUp + shift[2];

	let u = 0;
	let o = 0;

	for (let i = 0; i < segments; ++i) {
		const a0 = i * step;
		const a1 = a0 + step;
		const c0 = Math.cos(a0),
			s0 = Math.sin(a0);
		const c1 = Math.cos(a1),
			s1 = Math.sin(a1);
		const u0 = u;
		const u1 = u + uStep;

		const v1 = rotateLatLon(inner * c0, 0, inner * s0, cosLat, sinLat, cosLon, sinLon);
		const v2 = rotateLatLon(inner * c1, 0, inner * s1, cosLat, sinLat, cosLon, sinLon);
		const v3 = rotateLatLon(outer * c0, -height, outer * s0, cosLat, sinLat, cosLon, sinLon);
		const v4 = rotateLatLon(outer * c1, -height, outer * s1, cosLat, sinLat, cosLon, sinLon);

		o = vertex(out, o, center, ox + v1[0], oy + v1[1], oup + v1[2], u0, 1);
		o = vertex(out, o, center, ox + v3[0], oy + v3[1], oup + v3[2], u0, 0);
		o = vertex(out, o, center, ox + v2[0], oy + v2[1], oup + v2[2], u1, 1);

		o = vertex(out, o, center, ox + v2[0], oy + v2[1], oup + v2[2], u1, 1);
		o = vertex(out, o, center, ox + v3[0], oy + v3[1], oup + v3[2], u0, 0);
		o = vertex(out, o, center, ox + v4[0], oy + v4[1], oup + v4[2], u1, 0);

		u = u1 >= 1 ? 0 : u1;
	}
}

/**
 * Fill a vertex buffer with the primitive's triangles in its current state
 *
 * @param {Float32Array} out, primVertexCount(effect) * 5 floats
 * @param {object} effect description
 * @param {object} state
 * @param {Array} center position, in cells
 */
export function buildPrimGeometry(out, effect, state, center) {
	if (effect.prim === 'sphere') {
		buildSphere(out, effect, state, center);
	} else if (effect.prim === 'quad') {
		buildQuad(out, effect, state, center);
	} else if (effect.prim === 'cylinder') {
		buildCylinder(out, effect, state, center);
	} else {
		buildRing(out, effect, state, center);
	}
}
