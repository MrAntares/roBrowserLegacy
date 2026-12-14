/**
 * @module Renderer/Effects/RagEffect/ClientMath
 *
 * The official client's effect math (Ragexe 2026-02-19, rodecomp
 * Utility/Math/ClientAngles.cpp, AffineMatrix.cpp and
 * Contents/Effects/Primitives/EffectPrimitiveMotionHelpers.h), kept as the
 * client has it so the effect code ports line for line:
 *  - angles are whole degrees looked up in 722-entry tables, with the
 *    client's own indexing of negative angles;
 *  - a matrix is 12 floats, three columns per row, the last row the
 *    translation (values[9..11]), applied to row vectors.
 */

const ANGLE_DIVISOR = 180;
const PI_APPROX = 3.141592;

/**
 * The client's three tables lie one after another in its memory (g_radTable,
 * g_sinTable, g_cosTable: Ragexe.globals), and its code reads past their ends:
 * a riseAngle of -1 reads g_sinTable[-1], the last radian. The converted code
 * indexes this one array at the tables' offsets (rt.g_angleTables), so such a
 * read finds what the client's does; zeros stand around them.
 */
export const ANGLE_TABLE_SIZE = 722;
export const RAD_TABLE_OFFSET = 64;
export const SIN_TABLE_OFFSET = RAD_TABLE_OFFSET + ANGLE_TABLE_SIZE;
export const COS_TABLE_OFFSET = SIN_TABLE_OFFSET + ANGLE_TABLE_SIZE;
export const angleTables = new Float32Array(COS_TABLE_OFFSET + ANGLE_TABLE_SIZE + 64);

/** @var {Float32Array} radians of 0..360 degrees, then their negatives from 361 */
export const radTable = angleTables.subarray(RAD_TABLE_OFFSET, RAD_TABLE_OFFSET + ANGLE_TABLE_SIZE);

/** @var {Float32Array} sines of 0..360 degrees, then their negatives from 361 */
export const sinTable = angleTables.subarray(SIN_TABLE_OFFSET, SIN_TABLE_OFFSET + ANGLE_TABLE_SIZE);

/** @var {Float32Array} cosines of 0..360 degrees, then their negatives from 361 */
export const cosTable = angleTables.subarray(COS_TABLE_OFFSET, COS_TABLE_OFFSET + ANGLE_TABLE_SIZE);

// CreateTrigonometricTable
for (let index = 0; index <= 360; ++index) {
	const angle = Math.fround(Math.fround(index / ANGLE_DIVISOR) * Math.fround(PI_APPROX));
	radTable[index] = angle;
	sinTable[index] = Math.sin(angle);
	cosTable[index] = Math.cos(angle);
	radTable[index + 361] = -radTable[index];
	sinTable[index + 361] = -sinTable[index];
	cosTable[index + 361] = -cosTable[index];
}

/**
 * C++ int conversion of a float: truncation toward zero
 *
 * @param {number} value
 * @return {number}
 */
export function toInt(value) {
	// NaN and the infinities convert to x86's "integer indefinite" (cvttss2si), INT_MIN: a .str key whose
	// texture delta is infinite (new_cross_rain_cast_bottom) makes its texture index that, and ClipTexture
	// then takes texture 0
	if (Number.isNaN(value) || value === Infinity || value === -Infinity) {
		return -2147483648;
	}
	return value < 0 ? Math.ceil(value) : Math.floor(value);
}

/**
 * The client's angle wrap: only angles past a full turn are reduced, and they keep their sign.
 *
 * @param {number} degrees whole degrees
 * @return {number}
 */
function wrap(degrees) {
	if (degrees > 360 || degrees < -360) {
		return degrees % 360;
	}
	return degrees;
}

/**
 * @param {number} degrees whole degrees
 * @param {Float32Array} table
 * @return {number}
 */
function lookup(degrees, table) {
	const angle = wrap(toInt(degrees));
	return angle < 0 ? table[361 + angle] : table[angle];
}

/** GetRadian */
export function getRadian(degrees) {
	return lookup(degrees, radTable);
}

/** ClientSine */
export function clientSine(degrees) {
	return lookup(degrees, sinTable);
}

/** ClientCosine */
export function clientCosine(degrees) {
	return lookup(degrees, cosTable);
}

/**
 * The client's 12-float affine matrix
 */
export class Matrix {
	constructor() {
		this.values = new Float32Array(12);
		this.identity();
	}

	identity() {
		this.values.set(IDENTITY);
		return this;
	}

	/**
	 * @param {Matrix} other
	 */
	copy(other) {
		this.values.set(other.values);
		return this;
	}

	makeXRotation(radians) {
		this.identity();
		const sine = Math.sin(radians);
		const cosine = Math.cos(radians);
		this.values[4] = cosine;
		this.values[8] = cosine;
		this.values[5] = sine;
		this.values[7] = -sine;
		return this;
	}

	makeYRotation(radians) {
		this.identity();
		const sine = Math.sin(radians);
		const cosine = Math.cos(radians);
		this.values[0] = cosine;
		this.values[8] = cosine;
		this.values[2] = -sine;
		this.values[6] = sine;
		return this;
	}

	makeZRotation(radians) {
		this.identity();
		const sine = Math.sin(radians);
		const cosine = Math.cos(radians);
		this.values[0] = cosine;
		this.values[4] = cosine;
		this.values[3] = -sine;
		this.values[1] = sine;
		return this;
	}

	makeTranslate(x, y, z) {
		this.identity();
		this.values[9] = x;
		this.values[10] = y;
		this.values[11] = z;
		return this;
	}

	appendXRotation(radians) {
		rotate(this.values, SCRATCH.makeXRotation(radians).values);
		return this;
	}

	appendYRotation(radians) {
		rotate(this.values, SCRATCH.makeYRotation(radians).values);
		return this;
	}

	appendZRotation(radians) {
		rotate(this.values, SCRATCH.makeZRotation(radians).values);
		return this;
	}

	/**
	 * @param {Array<number>} position x, y, z
	 */
	appendTranslate(position) {
		rotate(this.values, SCRATCH.makeTranslate(position[0], position[1], position[2]).values);
		return this;
	}

	appendScale(x, y, z) {
		const v = this.values;
		for (let row = 0; row < 4; ++row) {
			v[row * 3] *= x;
			v[row * 3 + 1] *= y;
			v[row * 3 + 2] *= z;
		}
		return this;
	}
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
const SCRATCH = new Matrix();
const ROW_X = new Float32Array(4);
const ROW_Y = new Float32Array(4);
const ROW_Z = new Float32Array(4);

/**
 * Multiply values by rotation (the client's Rotate): rotation applied after values.
 *
 * @param {Float32Array} values
 * @param {Float32Array} rotation
 */
function rotate(values, rotation) {
	for (let row = 0; row < 4; ++row) {
		ROW_X[row] = values[row * 3];
		ROW_Y[row] = values[row * 3 + 1];
		ROW_Z[row] = values[row * 3 + 2];
	}
	for (let row = 0; row < 4; ++row) {
		values[row * 3] = ROW_X[row] * rotation[0] + ROW_Y[row] * rotation[3] + ROW_Z[row] * rotation[6];
		values[row * 3 + 1] = ROW_X[row] * rotation[1] + ROW_Y[row] * rotation[4] + ROW_Z[row] * rotation[7];
		values[row * 3 + 2] = ROW_X[row] * rotation[2] + ROW_Y[row] * rotation[5] + ROW_Z[row] * rotation[8];
	}
	values[9] += rotation[9];
	values[10] += rotation[10];
	values[11] += rotation[11];
}

/**
 * The client's vector3d, as a small mutable object
 */
export function vec3(x = 0, y = 0, z = 0) {
	return { x, y, z };
}

/**
 * Forward (EffectPrimitiveMotionHelpers.h): the point distance along the
 * matrix's z axis, moved by its translation.
 *
 * @param {object} out vec3
 * @param {number} distance
 * @param {Float32Array} m matrix values
 * @return {object} out
 */
export function forward(out, distance, m) {
	out.x = distance * m[6] + m[9];
	out.y = distance * m[7] + m[10];
	out.z = distance * m[8] + m[11];
	return out;
}
