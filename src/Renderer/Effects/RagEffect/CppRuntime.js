/**
 * @module Renderer/Effects/RagEffect/CppRuntime
 *
 * What the code converted from the official client (gen/*.gen.js, made by
 * roBrowser-rodecomp/tools/cpp2js) needs to run in roBrowser:
 *
 * - helpers for C++ value semantics: integer narrowing, vector3d and struct
 *   copies, arrays, out-parameter boxes;
 * - the client globals it reads (g_renderer, g_texMgr, g_modeMgr, ...), as
 *   small shims over roBrowser. The engine binds the parts that need roBrowser
 *   state with bindEngine().
 *
 * Coordinates stay in client units: g_renderer.Project keeps the world point
 * (the GPU does the view and projection), so vertices reach the queue in world
 * space with rhw 1.
 */

import {
	radTable,
	sinTable,
	cosTable,
	angleTables,
	toInt,
	getRadian,
	clientSine,
	clientCosine,
	Matrix,
	vec3
} from './ClientMath.js';
import { STRUCTS, UNION_VIEWS } from './gen/Structs.gen.js';
import Ez2streffect from 'DB/Effects/Ez2EffectData.js';
import {
	submitTriangle,
	submitPrimitive,
	submitAuxiliaryPrimitive,
	loadTexture,
	registerTexture,
	WHITE_TEXTURE
} from './PrimRenderQueue.js';
import { getSprite, getAction, spriteLoading, LOADING_ACTION } from './SpriteResource.js';
import { parseEZeffect } from './EZeffectResource.js';
import { CooldownOwner } from './CooldownOwner.js';

import { SKILL_EFFECT_IDS, SKILL_FOLLOW_EFFECTS } from './gen/SkillEffectIds.gen.js';
import { SKILL_EFFECT_INFO } from './SkillEffectInfo.js';
export * from './gen/ClientConstants.gen.js';
export { toInt, Matrix, vec3 };

// ---------------------------------------------------------------- client math

/** the three angle tables as they lie in the client's memory (ClientMath angleTables) */
export const g_angleTables = angleTables;
export const g_sinTable = sinTable;
export const g_cosTable = cosTable;
export const g_radTable = radTable;
export const g_identityMatrix = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
export const GetRadian = getRadian;
export const ClientSine = clientSine;
export const ClientCosine = clientCosine;

/** Render/Primitives/DepthAlpha.cpp */
export function RhwToDepth(rhw) {
	return Math.fround((1 / rhw - 10) * 1.0067114 * rhw);
}

// C++ names of the matrix methods (Utility/Math/AffineMatrix)
Object.assign(Matrix.prototype, {
	Identity() {
		return this.identity();
	},
	/** matrix::IsIdentity: within 1e-5 */
	IsIdentity() {
		const v = this.values;
		const t = Math.fround(1.0e-5);
		const near = (value, target) => Math.abs(Math.fround(value - target)) <= t;
		return near(v[0], 1) &&
			near(v[4], 1) &&
			near(v[8], 1) &&
			[1, 2, 3, 5, 6, 7, 9, 10, 11].every(i => near(v[i], 0))
			? 1
			: 0;
	},
	MakeXRotation(radians) {
		return this.makeXRotation(radians);
	},
	MakeYRotation(radians) {
		return this.makeYRotation(radians);
	},
	MakeZRotation(radians) {
		return this.makeZRotation(radians);
	},
	AppendXRotation(radians) {
		return this.appendXRotation(radians);
	},
	AppendYRotation(radians) {
		return this.appendYRotation(radians);
	},
	AppendZRotation(radians) {
		return this.appendZRotation(radians);
	},
	MakeTranslate(x, y, z) {
		return this.makeTranslate(x, y, z);
	},
	AppendScale(x, y, z) {
		return this.appendScale(x, y, z);
	},
	/** matrix::SetScale: a scale and nothing else */
	SetScale(x, y, z) {
		const v = this.identity().values;
		v[0] = x;
		v[4] = y;
		v[8] = z;
		return this;
	},
	/** matrix::Compose(first, second): first applied, then second (in single precision) */
	Compose(first, second) {
		const f = Math.fround;
		const a = first.values;
		const b = second.values;
		const out = new Float32Array(12);
		for (let row = 0; row < 4; ++row) {
			for (let column = 0; column < 3; ++column) {
				let sum = f(
					f(f(a[row * 3] * b[column]) + f(a[row * 3 + 1] * b[3 + column])) + f(a[row * 3 + 2] * b[6 + column])
				);
				if (row === 3) {
					sum = f(sum + b[9 + column]);
				}
				out[row * 3 + column] = sum;
			}
		}
		this.values.set(out);
		return this;
	},
	AppendTranslate(position) {
		return this.appendTranslate(
			Array.isArray(position) || ArrayBuffer.isView(position) ? position : [position.x, position.y, position.z]
		);
	},
	/** matrix::MakeTransform(rotaxis, rotangle): rotation about an axis, no translation */
	MakeTransform(axis, angle) {
		const omega = angle * 0.5; // g_depthAverageHalf
		const s = Math.sin(omega);
		const qx = s * axis[0];
		const qy = s * axis[1];
		const qz = s * axis[2];
		const qw = Math.cos(omega);
		const x2 = qx + qx;
		const y2 = qy + qy;
		const z2 = qz + qz;
		const wx = qw * x2;
		const wy = qw * y2;
		const wz = qw * z2;
		const xx = qx * x2;
		const xy = qx * y2;
		const xz = qx * z2;
		const yy = qy * y2;
		const yz = qy * z2;
		const zz = qz * z2;
		const v = this.values;
		v[9] = 0;
		v[10] = 0;
		v[11] = 0;
		v[0] = 1 - (yy + zz);
		v[1] = xy + wz;
		v[3] = xy - wz;
		v[2] = xz - wy;
		v[6] = xz + wy;
		v[4] = 1 - (xx + zz);
		v[5] = yz + wx;
		v[7] = yz - wx;
		v[8] = 1 - (xx + yy);
		return this;
	}
});

// ---------------------------------------------------------------- integers

export function toInt8(value) {
	return (toInt(value) << 24) >> 24;
}

export function toUint8(value) {
	return toInt(value) & 0xff;
}

export function toInt16(value) {
	return (toInt(value) << 16) >> 16;
}

export function toUint16(value) {
	return toInt(value) & 0xffff;
}

export function toUint32(value) {
	return toInt(value) >>> 0;
}

// ---------------------------------------------------------------- vector3d

// A vector3d is three floats: every result is rounded to single precision
// (Math.fround), as the client computes and stores it.
const f32 = Math.fround;

export function vcopy(v) {
	return { x: v.x, y: v.y, z: v.z };
}

/** a = b */
export function vset(a, b) {
	a.x = f32(b.x);
	a.y = f32(b.y);
	a.z = f32(b.z);
	return a;
}

/** a = { x, y, z } (ZeroVector3d::Set) */
export function vsetxyz(a, x, y, z) {
	a.x = f32(x);
	a.y = f32(y);
	a.z = f32(z);
	return a;
}

/** a += b */
export function vadd(a, b) {
	a.x = f32(a.x + b.x);
	a.y = f32(a.y + b.y);
	a.z = f32(a.z + b.z);
	return a;
}

/** a -= b */
export function vsub(a, b) {
	a.x = f32(a.x - b.x);
	a.y = f32(a.y - b.y);
	a.z = f32(a.z - b.z);
	return a;
}

/** a *= f */
export function vscale(a, f) {
	a.x = f32(a.x * f);
	a.y = f32(a.y * f);
	a.z = f32(a.z * f);
	return a;
}

/** a + b, a new vector (the client's operator+ on vector3d) */
export function vplus(a, b) {
	return { x: f32(a.x + b.x), y: f32(a.y + b.y), z: f32(a.z + b.z) };
}

/** a - b, a new vector */
export function vminus(a, b) {
	return { x: f32(a.x - b.x), y: f32(a.y - b.y), z: f32(a.z - b.z) };
}

/** a * f, a new vector */
export function vmul(a, f) {
	return { x: f32(a.x * f), y: f32(a.y * f), z: f32(a.z * f) };
}

// ---------------------------------------------------------------- arrays and structs

export function makeArray(size, make) {
	const out = new Array(size);
	for (let i = 0; i < size; ++i) {
		out[i] = make(i);
	}
	return out;
}

/** a C++ array initializer: the listed items, then default values */
export function padArray(items, size, make) {
	for (let i = items.length; i < size; ++i) {
		items.push(make(i));
	}
	return items;
}

/** methods the converted code calls on struct values */
const STRUCT_METHODS = {
	CylinderSlice: {
		/** CylinderSlice::ComputePoints (MonsterSkillEffects.cpp:4638): the bottom and top of one column edge */
		ComputePoints(angle) {
			const sin = Math.fround(Math.sin(Math.fround(angle)));
			const cos = Math.fround(Math.cos(Math.fround(angle)));
			const pitchSin = Math.fround(Math.sin(Math.fround(this.pitch)));
			const pitchCos = Math.fround(Math.cos(Math.fround(this.pitch)));
			const bottom = { x: Math.fround(cos * this.radius), y: 0, z: Math.fround(sin * this.radius) };
			const offsetZ = Math.fround(sin * (this.height * pitchCos));
			const offsetY = Math.fround(this.height * -pitchSin);
			const offsetX = Math.fround(pitchCos * this.height * cos);
			const top = {
				x: Math.fround(offsetX + bottom.x),
				y: Math.fround(offsetY + bottom.y),
				z: Math.fround(offsetZ + bottom.z)
			};
			return { bottom, top };
		}
	},
	RenderTriangle: {
		/** RenderTriangle::Visible: every vertex in front of the camera */
		Visible() {
			const v = this.vertices;
			return v[0].rhw > 0 && v[1].rhw > 0 && v[2].rhw > 0;
		}
	}
};

/**
 * What a struct's C++ constructor sets beyond zeros: RenderTriangle() makes its
 * vertices RenderTriangleVertex, whose specular is opaque black.
 */
const STRUCT_INIT = {
	RenderTriangle(triangle) {
		for (const vertex of triangle.vertices) {
			vertex.specular = 0xff000000;
		}
	},
	/** RenderTriangleVertex() on its own (RenderTeiRect's local vertex, copied whole into the triangle) */
	RenderTriangleVertex(vertex) {
		vertex.specular = 0xff000000;
	},
	/** RenderPrimitive's constructor: its quad is QuadVertex, RenderVertex::Reset (opaque black specular) */
	RenderPrimitive(primitive) {
		for (const vertex of primitive.quad) {
			vertex.specular = 0xff000000;
		}
	},
	/** CRenderObjectState's constructor (RenderObjectState.cpp): its non-zero fields */
	RenderObjectState(render) {
		render.scale = 1;
		render.shadowScale = 1;
		render.speed = 1;
		render.visible = 1;
		render.enabled = 1;
		render.color = 0xffffffff;
		render.overrideColor = 0xffff0000;
		// the screen-space offsets of effects drawn over a head (RenderTeiRect extra 3) scale by it
		render.distanceScale = 1;
		render.motionFinishThreshold = 1;
		render.motionSpeedScale = 1;
	}
};

/**
 * Fields built once and shared by every instance: the triangles a primitive
 * fills and submits within one Render call (the queue copies them).
 */
const SHARED_FIELDS = {
	'EffectPrimitiveState.triangles': null
};

// ---------------------------------------------------------------- unions over integers

const BYTE_SIZES = { bool: 1, i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, i64: 8 };

/** Read `kind` at byte `offset` of an integer (little endian, as the client) */
function readBytes(value, offset, kind) {
	const size = BYTE_SIZES[kind];
	const unsigned = value < 0 ? value + 2 ** 32 : value || 0; // a signed int's bytes
	let part = Math.floor(unsigned / 2 ** (8 * offset)) % 2 ** (8 * size);
	if (kind === 'i8' && part > 0x7f) {
		part -= 0x100;
	} else if (kind === 'i16' && part > 0x7fff) {
		part -= 0x10000;
	} else if (kind === 'i32') {
		part |= 0;
	}
	return part;
}

/** `value` with `kind` at byte `offset` replaced by `part` */
function writeBytes(value, offset, kind, part) {
	const scale = 2 ** (8 * offset);
	const range = 2 ** (8 * BYTE_SIZES[kind]);
	const unsigned = value < 0 ? value + 2 ** 32 : value || 0;
	const old = Math.floor(unsigned / scale) % range;
	const next = ((Math.trunc(part) % range) + range) % range;
	return unsigned + (next - old) * scale;
}

/**
 * A struct seen over the bytes of an integer member (ActorTintColor over a
 * uint32 colour): every field is one equal share of the integer's bytes.
 */
function byteView(owner, member, offset, sub) {
	const members = STRUCTS[sub] || [];
	const size = Math.max(1, Math.floor(4 / Math.max(1, members.length)));
	const kind = size === 1 ? 'u8' : size === 2 ? 'u16' : 'u32';
	const view = {};
	members.forEach(([field], i) => {
		Object.defineProperty(view, field, {
			enumerable: true,
			get: () => readBytes(owner[member], offset + i * size, kind),
			set: value => {
				owner[member] = writeBytes(owner[member], offset + i * size, kind, value);
			}
		});
	});
	return view;
}

const _prototypes = new Map();

/** The prototype of a struct: its methods, and accessors for its union views */
function structPrototype(name) {
	let proto = _prototypes.get(name);
	if (proto) {
		return proto;
	}
	proto = Object.create(STRUCT_METHODS[name] || Object.prototype);
	const views = UNION_VIEWS[name] || {};
	for (const alias of Object.keys(views)) {
		const [member, offset, kind, sub] = views[alias];
		Object.defineProperty(
			proto,
			alias,
			kind === 'struct'
				? {
						get() {
							return byteView(this, member, offset, sub);
						},
						set(value) {
							Object.assign(byteView(this, member, offset, sub), value);
						}
					}
				: {
						get() {
							return readBytes(this[member], offset, kind);
						},
						set(value) {
							this[member] = writeBytes(this[member], offset, kind, value);
						}
					}
		);
	}
	_prototypes.set(name, proto);
	return proto;
}

function defaultValue(kind, sub) {
	switch (kind) {
		case 'int':
		case 'float':
			return 0;
		case 'vec':
			return vec3();
		case 'matrix':
			return new Matrix();
		case 'string':
			return '';
		case 'list':
			return [];
		case 'struct':
			return makeStruct(sub);
		default:
			return null;
	}
}

function fieldValue(kind, sizes, sub, depth = 0) {
	if (depth === sizes.length) {
		return defaultValue(kind, sub);
	}
	const size = sizes[depth];
	if (depth === sizes.length - 1 && (kind === 'int' || kind === 'float')) {
		return new Array(size).fill(0);
	}
	return makeArray(size, () => fieldValue(kind, sizes, sub, depth + 1));
}

/**
 * A C++ struct value: every field at its default, then the given values
 *
 * @param {string} name struct name (gen/Structs.gen.js)
 * @param {object} [values]
 */
export function makeStruct(name, values) {
	const out = new (_constructors.get(name) || structConstructor(name))();
	if (values) {
		for (const key in values) {
			out[key] = values[key];
		}
	}
	return out;
}

/** @var {Map<string, function>} one constructor per struct, so instances share a shape */
const _constructors = new Map();

/**
 * A struct whose operator() the converted code calls (DustExplosionSpawner): makeStruct(name) gives the function
 */
export function registerFunctor(name, fn) {
	_constructors.set(name, function () {
		return fn;
	});
}

/**
 * Build the constructor of a struct: scalar fields start at 0, the others get
 * a fresh default (or the shared value of SHARED_FIELDS).
 */
function structConstructor(name) {
	const scalars = [];
	const others = [];
	for (const [field, kind, sizes, sub] of STRUCTS[name] || []) {
		const key = name + '.' + field;
		if (key in SHARED_FIELDS) {
			others.push([field, () => SHARED_FIELDS[key] || (SHARED_FIELDS[key] = fieldValue(kind, sizes, sub))]);
		} else if (!sizes.length && (kind === 'int' || kind === 'float')) {
			scalars.push(field);
		} else if (!sizes.length && kind === 'null') {
			others.push([field, () => null]);
		} else {
			others.push([field, () => fieldValue(kind, sizes, sub)]);
		}
	}
	const init = STRUCT_INIT[name];
	function Struct() {
		for (let i = 0; i < scalars.length; ++i) {
			this[scalars[i]] = 0;
		}
		for (let i = 0; i < others.length; ++i) {
			this[others[i][0]] = others[i][1]();
		}
		if (init) {
			init(this);
		}
	}
	Struct.prototype = structPrototype(name);
	_constructors.set(name, Struct);
	return Struct;
}

function cloneValue(value) {
	if (value === null || typeof value !== 'object') {
		return value;
	}
	if (value instanceof Matrix) {
		return new Matrix().copy(value);
	}
	if (ArrayBuffer.isView(value)) {
		return value.slice();
	}
	if (Array.isArray(value)) {
		return value.map(cloneValue);
	}
	if (value.master !== undefined || value.state !== undefined) {
		return value; // an object reached by pointer
	}
	const out = Object.create(Object.getPrototypeOf(value));
	for (const key of Object.keys(value)) {
		out[key] = cloneValue(value[key]);
	}
	return out;
}

/** A copy of a struct value (C++ copy construction) */
export function cloneStruct(value) {
	return cloneValue(value);
}

/** target = source, member by member; returns target */
export function assignStruct(target, source) {
	if (target instanceof Matrix) {
		target.values.set(source.values || source);
		return target;
	}
	for (const key of Object.keys(source)) {
		// struct members only: never the prototype links
		if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
			continue;
		}
		const value = source[key];
		const current = target[key];
		if (current !== null && typeof current === 'object' && value !== null && typeof value === 'object') {
			if (ArrayBuffer.isView(current)) {
				current.set(value);
			} else if (Array.isArray(current)) {
				for (let i = 0; i < current.length && i < value.length; ++i) {
					if (current[i] !== null && typeof current[i] === 'object') {
						assignStruct(current[i], value[i]);
					} else {
						current[i] = value[i];
					}
				}
			} else if (current instanceof Matrix || (value.master === undefined && value.state === undefined)) {
				assignStruct(current, value);
			} else {
				target[key] = value;
			}
		} else {
			target[key] = value;
		}
	}
	return target;
}

// ---------------------------------------------------------------- memory

/**
 * An out-parameter that is a field or array element: `&obj.key`
 *
 * @return {{v: *}}
 */
export function ref(obj, key) {
	return {
		get v() {
			return obj[key];
		},
		set v(value) {
			obj[key] = value;
		}
	};
}

/**
 * A pointer to a struct member that the client walks past: `int* p = &obj->a; p[1] = ...` writes the member
 * declared after `a`. p[i] is obj[names[i]], p.v is the first.
 *
 * @param {object} obj
 * @param {Array<string>} names the member and the ones of its type declared right after it
 * @return {Proxy}
 */
export function fields(obj, names) {
	return new Proxy(obj, {
		get(target, key) {
			if (key === 'v') {
				return target[names[0]];
			}
			const index = typeof key === 'string' ? Number(key) : NaN;
			return Number.isInteger(index) ? target[names[index]] : target[key];
		},
		set(target, key, value) {
			const index = key === 'v' ? 0 : Number(key);
			target[names[index]] = value;
			return true;
		}
	});
}

/**
 * A pointer into an array: `&array[offset]`. p[i] reads array[offset + i],
 * and p.v (the converted `*p`) reads array[offset].
 *
 * @return {Proxy}
 */
export function ptr(array, offset) {
	return new Proxy(array, {
		get(target, key) {
			if (key === 'v') {
				return target[offset];
			}
			const index = typeof key === 'string' ? Number(key) : NaN;
			return Number.isInteger(index) ? target[offset + index] : target[key];
		},
		set(target, key, value) {
			const index = key === 'v' ? 0 : Number(key);
			target[offset + index] = value;
			return true;
		}
	});
}

const CURSOR = Symbol('cursor');

/**
 * A struct pointer the code walks with ++ or + n (`const Key* key = &frames[i]`):
 * its members read and write the element it points at, key[n] reads frames[i + n].
 *
 * @return {Proxy}
 */
export function cursor(array, offset) {
	return new Proxy(array, {
		get(target, key) {
			if (key === CURSOR) {
				return [target, offset];
			}
			if (key === 'v') {
				return target[offset];
			}
			const index = typeof key === 'string' ? Number(key) : NaN;
			if (Number.isInteger(index)) {
				return target[offset + index];
			}
			const element = target[offset];
			return element == null ? undefined : element[key];
		},
		set(target, key, value) {
			target[offset][key] = value;
			return true;
		}
	});
}

/** cursor + n */
export function cursorAdd(pointer, n) {
	const [array, offset] = pointer[CURSOR];
	return cursor(array, offset + n);
}

/**
 * (int64)high << 32 | (uint32)low: the 64-bit words of CRagEffect::SendMsg.
 * A pointer passed in the low word (an object here) comes through as it is.
 */
export function joinInt64(high, low) {
	if (low !== null && typeof low === 'object') {
		return low;
	}
	return (toInt(high) || 0) * 4294967296 + (toInt(low) >>> 0);
}

/** reinterpret_cast<const float*>(a pointer carried in an int): a vector3d reads as [x, y, z] */
export function floatView(value) {
	if (value && !Array.isArray(value) && !ArrayBuffer.isView(value) && value.x !== undefined) {
		return [value.x, value.y, value.z];
	}
	return value;
}

/** std::find_if over [first, last) of an array: the index found, or last */
export function findIf(array, first, last, predicate) {
	for (let i = first; i < last; ++i) {
		if (predicate(array[i])) {
			return i;
		}
	}
	return last;
}

/** memcpy between two values of the same shape */
export function memcpy(target, source) {
	if (target instanceof Matrix) {
		target.values.set(source instanceof Matrix ? source.values : source);
	} else if (
		(Array.isArray(target) || ArrayBuffer.isView(target)) &&
		!(Array.isArray(source) || ArrayBuffer.isView(source)) &&
		source &&
		'x' in source
	) {
		// a vector3d into a float[3]
		target[0] = source.x;
		target[1] = source.y;
		target[2] = source.z;
	} else if (Array.isArray(target) || ArrayBuffer.isView(target)) {
		for (let i = 0; i < target.length && i < source.length; ++i) {
			// an array of structs (RenderVertex[4]): the values, not the objects
			if (
				target[i] !== null &&
				typeof target[i] === 'object' &&
				source[i] !== null &&
				typeof source[i] === 'object'
			) {
				memcpy(target[i], source[i]);
			} else {
				target[i] = source[i];
			}
		}
	} else if ((Array.isArray(source) || ArrayBuffer.isView(source)) && 'x' in target) {
		// a float[3] (CEffect::position) into a vector3d: the same three floats
		target.x = source[0];
		target.y = source[1];
		target.z = source[2];
	} else {
		assignStruct(target, source);
	}
	return target;
}

/** memset(target, value): every number of the value set to `value` (0 in practice) */
export function memset(target, value) {
	if (target instanceof Matrix) {
		target.values.fill(value);
	} else if (Array.isArray(target) || ArrayBuffer.isView(target)) {
		for (let i = 0; i < target.length; ++i) {
			if (target[i] !== null && typeof target[i] === 'object') {
				memset(target[i], value);
			} else {
				target[i] = value;
			}
		}
	} else if (target) {
		for (const key of Object.keys(target)) {
			const current = target[key];
			if (typeof current === 'number') {
				target[key] = value;
			} else if (current !== null && typeof current === 'object' && current.master === undefined) {
				memset(current, value);
			}
		}
	}
	return target;
}

/** sprintf, for the formats the effect code uses (%d %s %02d %x %f) */
export function formatString(format, ...args) {
	let index = 0;
	return String(format).replace(/%([0-9]*)(?:\.([0-9]+))?([dsuxXfc%])/g, (all, width, precision, type) => {
		if (type === '%') {
			return '%';
		}
		const value = args[index++];
		let text;
		switch (type) {
			case 'd':
			case 'u':
				text = String(toInt(value));
				break;
			case 'x':
				text = (toInt(value) >>> 0).toString(16);
				break;
			case 'X':
				text = (toInt(value) >>> 0).toString(16).toUpperCase();
				break;
			case 'f':
				text = Number(value).toFixed(precision ? Number(precision) : 6);
				break;
			case 'c':
				text = String.fromCharCode(value);
				break;
			default:
				text = String(value);
		}
		if (width) {
			const pad = width[0] === '0' ? '0' : ' ';
			text = text.padStart(Number(width), pad);
		}
		return text;
	});
}

// ---------------------------------------------------------------- rand

let _seed = 1;
let _randSource = null;

/**
 * Win32 MulDiv(a, b, c): a * b / c computed in 64 bits and rounded to the nearest, halves away from zero;
 * -1 for c 0 or a result past 32 bits
 */
export function MulDiv(a, b, c) {
	if (c === 0) {
		return -1;
	}
	const product = BigInt(a | 0) * BigInt(b | 0);
	const divisor = BigInt(c | 0);
	const negative = product < 0n !== divisor < 0n;
	const absProduct = product < 0n ? -product : product;
	const absDivisor = divisor < 0n ? -divisor : divisor;
	const value = (absProduct + absDivisor / 2n) / absDivisor;
	const result = Number(negative ? -value : value);
	return result > 2147483647 || result < -2147483648 ? -1 : result;
}

/**
 * ShuffledSequence (SkillActionShinkiroShiranui.cpp): 0..count-1 in a random order (std::shuffle with a
 * std::mt19937 seeded from std::random_device: not the CRT's rand(), nothing to replay)
 */
export function ShuffledSequence(count) {
	const sequence = Array.from({ length: Math.max(count | 0, 0) }, (_, index) => index);
	for (let index = sequence.length - 1; index > 0; --index) {
		const other = Math.floor(Math.random() * (index + 1));
		[sequence[index], sequence[other]] = [sequence[other], sequence[index]];
	}
	return sequence;
}

/** The MSVC CRT rand(): 0..32767 */
export function rand() {
	if (_randSource) {
		return _randSource();
	}
	_seed = (Math.imul(_seed, 214013) + 2531011) >>> 0;
	return (_seed >>> 16) & 0x7fff;
}

/**
 * For tests replaying a capture of the game: rand() returns what source gives
 * (the game's own draws), null for the CRT's sequence again
 *
 * @param {function(): number|null} source
 */
export function setRandSource(source) {
	_randSource = source;
}

/** srand, for tests */
export function srand(seed) {
	_seed = seed >>> 0;
}

/** Replay::Instance: no replay plays in roBrowser (g_replayAnimationScaling is 0) */
const _replay = { elapsed: 0 };

export function ReplayInstance() {
	return _replay;
}

export function timeGetTime() {
	return Date.now() >>> 0;
}

// ---------------------------------------------------------------- unported code

const _unported = new Set();
let _unportedCalls = 0;

/** A function the converter could not translate: warn once */
export function unported(file, name, line, reason) {
	_unportedCalls++;
	const key = file + ':' + name;
	if (!_unported.has(key)) {
		_unported.add(key);
		console.warn(`[RagEffect] ${name} (${file}:${line}) is not ported: ${reason}`);
	}
}

/** @return {number} calls to unported functions so far (tests: does an effect reach one) */
export function unportedCalls() {
	return _unportedCalls;
}

export function ShowErrorDialog(message) {
	console.error('[RagEffect]', message);
}

// ---------------------------------------------------------------- CRenderObject defaults

/**
 * CRenderObject / actor members the effect code calls, other than the
 * generated ones (tests/reference/gen/RenderObject.gen.js, installed over these): sprites come
 * from SpriteResource; actor tints, jobs and colours are kept and not drawn.
 */
const EMPTY_FRAME = {
	cellCount: 0,
	Cell() {
		return null;
	}
};

const EMPTY_ACTION = {
	FrameCount() {
		return 1;
	},
	Frame() {
		return EMPTY_FRAME;
	}
};

export const RenderObjectDefaults = {
	SetSpriteName(name) {
		this.render.sprName = name;
	},
	SetActionName(name) {
		this.render.actName = name;
	},
	SetSprAct(sprite, action) {
		this.render.sprName = sprite;
		this.render.actName = action;
	},
	/**
	 * CRenderObject::SetAction: the action drawn from now (previousAnimation is the one Frame() reads).
	 * Its speed comes from the actor's own ACT, which an effect primitive has none of (it reads animSpeed).
	 */
	SetAction(animation, motion, repeat) {
		const render = this.render;
		render.animation = animation;
		render.previousAnimation = animation;
		render.curMotion = 0;
		render.motionType = repeat | 0;
		render.isMotionFinished = 0;
		render.motionFinishThreshold = 1;
		render.motionSpeedScale = 1;
		render.frameSequenceActive = 0;
		render.animationSequenceActive = 0;
		render.timedSequenceActive = 0;
	},
	SetActorJob() {},
	/** CRenderObject::SetColor: -1 keeps a channel */
	SetColor(alpha, red, green, blue) {
		const channels = this.render.colorChannels;
		if (alpha !== -1) {
			channels.alpha = alpha & 0xff;
		}
		if (red !== -1) {
			channels.red = red & 0xff;
		}
		if (green !== -1) {
			channels.green = green & 0xff;
		}
		if (blue !== -1) {
			channels.blue = blue & 0xff;
		}
	},
	/** CRenderObject::ModifyArgb: steps the colour, unless it is locked */
	ModifyArgb(alpha, red, green, blue) {
		if (this.render.colorLocked === 0) {
			const channels = this.render.colorChannels;
			const clamp = value => Math.min(Math.max(value, 0), 255);
			const next = [
				clamp(channels.alpha + alpha),
				clamp(channels.red + red),
				clamp(channels.green + green),
				clamp(channels.blue + blue)
			];
			[channels.alpha, channels.red, channels.green, channels.blue] = next;
		}
	},
	SetFrameSequence() {},
	/** CGameActor::Face: roBrowser's entity turns itself (the packet's direction) */
	Face() {},
	/**
	 * CGameActor::statusEffects: the actor's own effect objects by slot (0: its falcon, which Detecting sends to the
	 * cell); roBrowser keeps the falcon on its entity, so the slots start empty, one array an actor
	 */
	get statusEffects() {
		const slots = new Array(16).fill(0);
		Object.defineProperty(this, 'statusEffects', { value: slots, writable: true, configurable: true });
		return slots;
	},
	/** CRenderObject::SetSequenceInterval and CGameActor::SetState: roBrowser's entity plays its own action */
	SetSequenceInterval() {},
	SetState() {},
	/** CGameActor's motion and arrow settings in ProcessSkillMessage: roBrowser's entity keeps its own */
	SetModifyFactorOfmotionSpeed() {},
	SetArrowEffectSuppressed() {},
	SetAnimationSpeed() {},
	SendValueMessage() {},
	GetEffectCounter() {
		return 0;
	},
	/** CRenderObject::GetActRes: while the files load, LOADING_ACTION; without them, one empty frame */
	GetActRes() {
		const action = getAction(this.render.actName, this.render.sprName);
		if (action) {
			return action;
		}
		return spriteLoading(this.render.actName, this.render.sprName) ? LOADING_ACTION : EMPTY_ACTION;
	},
	SendMsg() {
		return 0;
	},
	/** CRenderObject::GetSprite */
	GetSprite() {
		return getSprite(this.render.sprName);
	},
	GetNameOffset() {
		return 0;
	},
	MountHeightOffset() {
		return 0;
	},
	EffectVisible() {
		return true;
	},
	GetEffectiveJob() {
		return 0;
	},
	/** CGameActor::GetNameHeight: 18 for a character on foot (23 mounted, which the stand-in does not know) */
	GetNameHeight() {
		return 18;
	},
	/** CGameActor::GetMonsterTransformJob: no transformation */
	GetMonsterTransformJob() {
		return -1;
	},
	/** CGameActor::GetExtent (a CPc's is its sprite's size, which the stand-in does not have) */
	GetExtent(extent) {
		extent[0] = 0;
		extent[1] = 0;
		return extent;
	},
	/** CGameActor::LaunchEffect: another effect on this actor, returns its CRagEffect (none for an id out of range) */
	LaunchEffect(effectId, position, ...rest) {
		if (effectId < 0 || effectId > 60000) {
			return null;
		}
		return _engine.spawnEffect(this, effectId, position, ...rest);
	}
};

// ---------------------------------------------------------------- client globals

/**
 * Frames the client advanced this update (CGameMode::OnUpdate). The engine runs
 * one 60 Hz tick per call, so it is 1 while ticking.
 */
export let g_updateTick = 1;

export function setUpdateTick(frames) {
	g_updateTick = frames;
}

/** TT_EFFECT_ON_OFF (ServiceOptions): effects shown */
const TT_EFFECT_ON_OFF = 8;

/**
 * Hooks into roBrowser, set by the engine (bindEngine). The defaults keep the
 * converted code running without a map: flat ground, no other actors.
 */
const _engine = {
	terrainHeight: () => 0,
	isPvpMap: () => false,
	isPartyMember: () => false,
	// the CEffect family (EffectLists): bound by the engine to ClientEffect.js's effectLists
	hasClientEffect: () => false,
	spawnClientEffect: () => null,
	retireClientEffect: () => {},
	/** EffectLists::Retire(effect, removeActive): that effect */
	retireClientEffectObject: () => {},
	findClientEffect: () => null,
	/**
	 * GroundGeometry::CellRectangle: fills out (12 floats: 4 corners x, y, z) with the GAT cell
	 * (column, row) and its heights; false outside the map
	 */
	cellRectangle: () => false,
	/** GroundGeometry::TerrainCellCorners for the GAT cell (column, row); false outside the map */
	terrainCellCorners: () => false,
	/** the GAT cells before x and z 0 (the client's width / 2, height / 2; 0 in roBrowser's effect space) */
	terrainOrigin: () => [0, 0],
	actorByAid: () => null,
	player: null,
	accountId: 0,
	mapName: '',
	playSound: () => {},
	spawnEffect: () => null,
	option: id => (id === TT_EFFECT_ON_OFF ? 1 : 0),
	skillName: () => '',
	/** Client.loadFile: (path, onload(ArrayBuffer), onerror) */
	loadFile: (path, onload, onerror) => onerror(),
	statusIconName: () => null,
	/** the map's RSW flag: CRenderer::twoPass */
	twoPass: false,
	/** the player's statuses: [{ id, start, end (Infinity for none), total }] (syncStatuses), or null */
	activeStatuses: () => null,
	/** an object the effect puts in the world (an afterimage): the engine draws and ticks it */
	addWorldObject: () => {}
};

/**
 * @param {object} hooks see _engine
 */
/** the CEffect family's particle pools (ClientEffect.js, by poolIndex): CreateParticle / FreeParticle */
let _particlePools = [];
export function bindParticles(...pools) {
	_particlePools = pools;
}
export function CreateParticle(position, flags) {
	return _particlePools[0].create(position, flags);
}
/** EffectMemoryMgr.cpp's CreateSpriteParticle: pool 1 */
export function CreateSpriteParticle(position, flags) {
	return _particlePools[1].create(position, flags);
}
/** EffectMemoryMgr.cpp's CreateEZ2STRParticle: pool 2 */
export function CreateEZ2STRParticle(position, flags) {
	return _particlePools[2].create(position, flags);
}
/** EffectMemoryMgr.cpp's CreateMultiTexParticle: pool 3 */
export function CreateMultiTexParticle(position, flags) {
	return _particlePools[3].create(position, flags);
}
export function FreeParticle(particle) {
	_particlePools[particle.poolIndex].free(particle);
}

/** Particle.cpp's RandomRange: a tenth step between the two */
export function RandomRange(minimum, maximum) {
	if (minimum === maximum) {
		return minimum;
	}
	const low = toInt(Math.fround(minimum * 10));
	const value = rand();
	const span = Math.abs(-low - toInt(Math.fround(maximum * -10))) + 1;
	return Math.fround(((value % span) + low) * Math.fround(0.1));
}

/** FindRenderObject: an actor by id (0: none) */
export function FindRenderObject(id) {
	return id ? _gameMode.scene.GetGameActorByAidIncludeMe(id) : null;
}

export function bindEngine(hooks) {
	// keeps getters (player, accountId, mapName follow the session)
	Object.defineProperties(_engine, Object.getOwnPropertyDescriptors(hooks));
}

// ---------------------------------------------------------------- engine classes

const _classes = new Map();
const _functions = new Map();

/**
 * The engine's class for a client class the converted code creates with `new`
 * (CEffectPrim -> EffectPrimitive)
 */
export function registerClass(name, cls) {
	_classes.set(name, cls);
}

/** Base::Method(...) from a derived class's method: the registered class's own */
export function classMethod(name, method) {
	return _classes.get(name).prototype[method];
}

/**
 * `new CEffectPrim()`. A client class the engine has no class for (an
 * afterimage CHalluPC...) gets a stand-in with the CRenderObject defaults.
 */
export function newObject(name, ...args) {
	const cls = _classes.get(name);
	if (cls) {
		return new cls(...args);
	}
	const object = Object.create(_standInPrototype || (_standInPrototype = Object.assign({}, RenderObjectDefaults)));
	object.render = makeStruct('RenderObjectState');
	object.state = makeStruct(name);
	return object;
}

let _standInPrototype = null;

/** Free functions of one converted module that another one calls (TransformVert) */
export function registerFunctions(functions) {
	for (const name of Object.keys(functions)) {
		_functions.set(name, functions[name]);
	}
}

function callRegistered(name, args) {
	const fn = _functions.get(name);
	if (!fn) {
		throw new Error(`[RagEffect] ${name} is not registered`);
	}
	return fn(...args);
}

export function TransformVert(...args) {
	return callRegistered('TransformVert', args);
}

/** EffectLifetime (EffectTypes.cpp), registered with the effect data */
export function EffectLifetime(type) {
	return callRegistered('EffectLifetime', [type]);
}

/** CSkillInfo::IdName: the skill's id name */
export function SkillIdName(skill) {
	return _engine.skillName(skill);
}

/**
 * A call's arguments, given last to first: the client (MSVC) evaluates them right to left, which decides
 * which argument gets which rand() value (Face(ClampedRandom(7) + x, ClampedRandom(7) + z) draws z's first)
 *
 * @param {Array} values the arguments in reverse order
 * @return {Array} the arguments in order
 */
export function argsRightToLeft(values) {
	return values.reverse();
}

/** .str animations by name: their EZeffectData, or the promise of it while it loads */
const _resources = new Map();
/** loads started since pendingResources() was last asked */
let _pending = [];
/** .str names the GRF turned out not to have (ResourceMgr::Exists) */
const _missing = new Set();

/**
 * ResourceMgr: the EZ2 .str animations a CRagEffect plays (CEZeffectRes),
 * from data/texture/effect/. The client loads them at once; here the first
 * Load starts the download and returns null, and the engine plays the effect
 * again once it is in (pendingResources).
 */
const _resourceMgr = {
	Load(name) {
		const entry = _resources.get(name);
		if (entry && !(entry instanceof Promise)) {
			return entry.data ? entry : null;
		}
		_pending.push(entry || fetchResource(name));
		return null;
	},

	/**
	 * ResourceMgr::Exists: whether the GRF has the file. roBrowser only knows once a load of it is back: this starts
	 * one (quiet: a missing file is no error here), and answers null while it is out, for the caller to ask again
	 *
	 * @param {string} name - under data/texture/effect/, with backslashes
	 * @return {boolean|null}
	 */
	Exists(name) {
		if (_missing.has(name)) {
			return false;
		}
		const entry = _resources.get(name);
		if (entry && !(entry instanceof Promise)) {
			return true;
		}
		if (!entry) {
			// a loader that answers at once (the tests', a file already in memory) has answered by now
			fetchResource(name, true);
			if (_missing.has(name)) {
				return false;
			}
			const loaded = _resources.get(name);
			if (loaded && !(loaded instanceof Promise)) {
				return true;
			}
		}
		return null;
	}
};

/**
 * Start loading a .str into the resource cache
 *
 * @param {string} name - under data/texture/effect/, with backslashes
 * @param {boolean} [quiet] - a preload: a missing file is not reported, nor kept, so its use reports it
 * @return {Promise} resolved once the entry is in
 */
function fetchResource(name, quiet = false) {
	const promise = new Promise(resolve => {
		_engine.loadFile(
			'data/texture/effect/' + name.replace(/\\/g, '/'),
			buffer => {
				let data = null;
				try {
					data = parseEZeffect(buffer, g_texMgr, makeStruct);
				} catch (error) {
					console.error('[RagEffect] cannot read', name, error);
				}
				_resources.set(name, { data, Lock() {}, Unlock() {} });
				resolve();
			},
			() => {
				_missing.add(name);
				if (quiet) {
					_resources.delete(name);
				} else {
					ShowErrorDialog('Str::Cannot find File : ' + name);
					_resources.set(name, { data: null });
				}
				resolve();
			}
		);
	});
	if (!_resources.has(name)) {
		_resources.set(name, promise);
	}
	return promise;
}

/**
 * The effect preload (Renderer/Effects/EffectPreload.js): a .str and its textures loaded ahead of the effect's
 * first use, as CEZ2STRParticle::Open would load them (the textures named under the .str's own folder)
 *
 * @param {string} name - under data/texture/effect/, with backslashes
 * @return {Promise}
 */
export function PreloadResource(name) {
	const entry = _resources.get(name);
	const ready = entry instanceof Promise ? entry : entry ? Promise.resolve() : fetchResource(name, true);
	return ready.then(() => {
		const data = _resources.get(name)?.data;
		const prefix = name.slice(0, name.lastIndexOf('\\') + 1);
		for (const clip of data ? data.clips : []) {
			for (let i = 0; i < clip.textureCount; ++i) {
				clip.Texture(i, prefix);
			}
		}
	});
}

/**
 * @return {Array<Promise>} .str loads the effects built since the last call
 * are waiting for (and clears the list)
 */
export function pendingResources() {
	const pending = _pending;
	_pending = [];
	return pending;
}

export function ResourceMgrInstance() {
	return _resourceMgr;
}

// ---------------------------------------------------------------- client globals

/**
 * CRenderer::viewport: the screen the client projects to. setView fills it
 * from roBrowser's camera each frame; the defaults are a 640x480 screen.
 */
const _viewport = {
	width: 640,
	height: 480,
	centerX: 320,
	centerY: 240,
	clipCenterX: 320,
	clipCenterY: 240,
	scaleX: 640,
	scaleY: 640,
	/** roBrowser's projection depth terms, for the queue's depth (PrimRenderQueue) */
	depthScale: -1,
	depthOffset: -2
};

/** the camera's view as the client's 3x4 matrix: world (client units) to camera space, y down, z forward */
const _view = new Matrix();
// no camera yet (tests): looking along +z from 300 units back
_view.values.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 300]);

/**
 * The frame's camera, from roBrowser's matrices: the client's view matrix
 * (camera.frame.view) and viewport, so g_renderer.Project and ProjectViewport
 * give the client's screen points.
 *
 * roBrowser's world is the client's divided by 5 (both y down); its camera
 * space has y up and looks along -z, the client's has y down and looks along +z.
 *
 * @param {mat4} modelView
 * @param {mat4} projection
 * @param {number} width screen width (pixels)
 * @param {number} height
 */
export function setView(modelView, projection, width, height) {
	const m = modelView;
	_view.values.set([
		m[0], -m[1], -m[2],
		m[4], -m[5], -m[6],
		m[8], -m[9], -m[10],
		m[12] * 5, -m[13] * 5, -m[14] * 5
	]); // prettier-ignore
	Object.assign(_viewport, {
		width,
		height,
		centerX: width / 2,
		centerY: height / 2,
		clipCenterX: width / 2,
		clipCenterY: height / 2,
		scaleX: (projection[0] * width) / 2,
		scaleY: (projection[5] * height) / 2,
		depthScale: projection[10],
		depthOffset: projection[14]
	});
}

/** [yaw, pitch] the camera keeps apart from its view (a screen quake shakes the view only), or null */
let _cameraAngles = null;

/**
 * The camera's own yaw and pitch, when they are known apart from the view (the replay of a capture);
 * null reads them back from the view
 *
 * @param {Array<number>|null} angles [yaw, pitch] in degrees
 */
export function setCameraAngles(angles) {
	_cameraAngles = angles;
}

/**
 * CameraState::yaw, in degrees [0, 360), read from the view setView built. The
 * client's CView::Refresh puts the eye at the target plus (0, 0, -distance)
 * turned by its pitch then its yaw, which leaves the eye at (-sin yaw, -cos yaw)
 * from the target on the ground plane: the camera looks along (sin yaw, cos yaw),
 * the view's z axis (values 2, 5, 8).
 *
 * @return {number}
 */
export function cameraYaw() {
	if (_cameraAngles) {
		return _cameraAngles[0];
	}
	const v = _view.values;
	const yaw = snapDegrees((Math.atan2(v[2], v[8]) * 180) / Math.PI);
	return yaw < 0 ? yaw + 360 : yaw;
}

/**
 * An angle read back from the float matrix is the camera's to within a few
 * millionths of a degree; whole degrees (the client's camera keeps its default
 * 0 and -45 exact) are made whole again, so the int16 casts of FaceCamera
 * truncate as the client's do (-44.99998 would give -44).
 *
 * @param {number} degrees
 * @return {number}
 */
function snapDegrees(degrees) {
	const whole = Math.round(degrees);
	return Math.abs(degrees - whole) < 1e-3 ? whole : degrees;
}

/**
 * CameraState::pitch, in degrees (the client's default is -45: looking down),
 * read from the view setView built. CView::Refresh turns (0, 0, 1) by
 * MakeXRotation(pitch) then the yaw: the camera looks along a y of -sin pitch
 * (y down), the y of the view's z axis.
 *
 * @return {number}
 */
export function cameraPitch() {
	if (_cameraAngles) {
		return _cameraAngles[1];
	}
	const v = _view.values;
	const length = Math.hypot(v[2], v[5], v[8]) || 1;
	return snapDegrees((-Math.asin(Math.max(-1, Math.min(1, v[5] / length))) * 180) / Math.PI);
}

/** g_projectionScale (ActorPickNode.cpp) */
const PROJECTION_SCALE = Math.fround(0.16);

/** CRenderer::UiScaleY: rows / 480 */
function uiScaleY() {
	return Math.fround(_viewport.height / 480);
}

/**
 * g_tangent as CameraSmoothing sets it each frame: tan(-pitch) * g_projectionScale / UiScaleY
 * (0.1 for the default -45 at 768 rows). Sprites lean their depth by it (quad.topRhw).
 *
 * @return {number}
 */
export function cameraTangent() {
	const pitch = Math.trunc(-cameraPitch());
	const tangent = Math.fround(clientSine(pitch) / clientCosine(pitch));
	return Math.fround(Math.fround(tangent * PROJECTION_SCALE) / uiScaleY());
}

/** g_cotangent as CameraSmoothing sets it: cot(-pitch) * g_projectionScale / UiScaleY */
export function cameraCotangent() {
	const pitch = Math.trunc(-cameraPitch());
	const cotangent = Math.fround(Math.fround(clientCosine(pitch) / clientSine(pitch)) * PROJECTION_SCALE);
	return Math.fround(cotangent / uiScaleY());
}

/** @return {boolean} CRenderer::twoPass: the map's alpha queue draws in two passes */
export function renderTwoPass() {
	return !!_engine.twoPass;
}

/** @return {object} the viewport setView last filled */
export function viewport() {
	return _viewport;
}

/** @return {Matrix} the view CEffectPrim::Render is given (camera.frame.view) */
export function cameraView() {
	return _view;
}

/** the 12 floats of a client matrix, given as a Matrix or as its values */
function matrixValues(matrix) {
	return matrix instanceof Matrix ? matrix.values : matrix;
}

/** CRenderer: triangles go to the effect queue (PrimRenderQueue) in screen space, as the client's */
export const g_renderer = {
	viewport: _viewport,

	/** CRendererDX9::twoPass: alpha-tested sprites drawn in one pass */
	twoPass: 0,

	/** the sprite atlas, for sprite images without their own texture: every image here has one */
	atlas: {
		Find() {
			return null;
		},
		Insert() {
			return null;
		}
	},

	/**
	 * CRenderer::Project (Render/Projection/RenderProjection.cpp), in the client's single precision
	 * and order: a vertex near the camera plane magnifies any other rounding (EF_GROUNDSHAKE's
	 * growing square).
	 */
	Project(position, matrix, output) {
		const f = Math.fround;
		const m = matrixValues(matrix);
		const px = position.x !== undefined ? position.x : position[0];
		const py = position.y !== undefined ? position.y : position[1];
		const pz = position.z !== undefined ? position.z : position[2];
		const inverseDepth = f(1 / f(f(f(f(m[5] * py) + f(m[2] * px)) + f(m[8] * pz)) + m[11]));
		output.rhw = inverseDepth;
		const depth = f(f(f(f(1 / inverseDepth) - 10) * f(1.0067114)) * inverseDepth);
		const x = f(f(f(f(f(f(m[3] * py) + f(px * m[0])) + f(m[6] * pz)) + m[9]) * inverseDepth) * _viewport.scaleX);
		output.x = f(x + _viewport.centerX);
		const y = f(f(f(f(f(f(m[4] * py) + f(m[1] * px)) + f(m[7] * pz)) + m[10]) * inverseDepth) * _viewport.scaleY);
		output.y = f(y + _viewport.centerY);
		output.z = depth;
		return output;
	},

	/** CRenderer::ProjectViewport (Render/Projection/ViewportProjection.cpp), in single precision */
	ProjectViewport(position, matrix, x, y, reciprocalDepth) {
		const f = Math.fround;
		const m = matrixValues(matrix);
		const px = position.x !== undefined ? position.x : position[0];
		const py = position.y !== undefined ? position.y : position[1];
		const pz = position.z !== undefined ? position.z : position[2];
		const inverse = f(1 / f(f(f(f(m[2] * px) + f(m[5] * py)) + f(m[8] * pz)) + m[11]));
		reciprocalDepth.v = inverse;
		x.v = f(
			f(f(f(f(f(f(m[3] * py) + f(px * m[0])) + f(m[6] * pz)) + m[9]) * inverse) * _viewport.scaleX) +
				_viewport.clipCenterX
		);
		y.v = f(
			f(f(f(f(f(f(m[1] * px) + f(m[4] * py)) + f(m[7] * pz)) + m[10]) * inverse) * _viewport.scaleY) +
				_viewport.clipCenterY
		);
		return y;
	},

	/** CRenderer::ScaleDistance */
	ScaleDistance(distance) {
		return Math.fround(Math.fround(_viewport.scaleX * distance) / 7);
	},

	SubmitTriangle(triangle, flags) {
		submitTriangle(triangle, flags);
	},

	/** RenderPrimitive pool: quads in screen space (CRenderer::Submit) */
	primitives: {
		/** a RenderPrimitive whose vertices are its own quad (RenderPrimitive::RenderPrimitive) */
		AcquireLocal() {
			const primitive = makeStruct('RenderPrimitive');
			primitive.vertices = primitive.quad;
			primitive.vertexCount = 4;
			primitive.depthFlags = 1;
			return primitive;
		}
	},

	Submit(primitive, flags) {
		submitPrimitive(primitive, flags);
	},

	/** CRenderer::SubmitAuxiliaryPrimitive: a LightmappedCommand (ApplyAuxiliaryDepthAlpha is the fog) */
	SubmitAuxiliaryPrimitive(command) {
		submitAuxiliaryPrimitive(command);
	},

	/** CRenderer::AcquirePrimitive (RenderPrimitivePool.cpp) */
	AcquirePrimitive() {
		return this.primitives.AcquireLocal();
	}
};

/** DeviceOwnerDX9::AdjustTextureDimensions' rounding: the next power of two, 1 for 0 */
function powerOfTwo(value) {
	let size = 1;
	while (size < value) {
		size *= 2;
	}
	return size;
}

/**
 * A CTexture: its client path (what PrimRenderQueue loads and draws by) and
 * its size once the image has loaded.
 */
class TextureHandle {
	constructor(name) {
		this.name = name;
		this.width = 0;
		this.height = 0;
	}

	Width() {
		return this.width;
	}

	Height() {
		return this.height;
	}

	ImageWidth() {
		return this.width || 1;
	}

	ImageHeight() {
		return this.height || 1;
	}

	/**
	 * the client's texture: the image in its top-left corner, its size rounded up to a power
	 * of two (AdjustTextureDimensions)
	 */
	TextureWidth() {
		return powerOfTwo(this.width);
	}

	TextureHeight() {
		return powerOfTwo(this.height);
	}

	toString() {
		return this.name;
	}
}

const _textureHandles = new Map();

/**
 * A CTexture for an image the engine has (a sprite frame), drawn by name
 *
 * @param {string} name
 * @param {HTMLCanvasElement} image
 * @return {TextureHandle}
 */
export function imageTexture(name, image) {
	registerTexture(name, image);
	const handle = new TextureHandle(name);
	handle.width = image.width;
	handle.height = image.height;
	_textureHandles.set(name.toLowerCase(), handle);
	return handle;
}

/** CTexMgr: one handle per client path, in any case (GRF names are case-insensitive); PrimRenderQueue loads the image */
export const g_texMgr = {
	Load(name) {
		if (!name) {
			return null;
		}
		let handle = _textureHandles.get(name.toLowerCase());
		if (!handle) {
			handle = new TextureHandle(name);
			_textureHandles.set(name.toLowerCase(), handle);
			loadTexture(name, (width, height) => {
				handle.width = width;
				handle.height = height;
			});
		} else {
			// the queue may have dropped it since (freeQueue): asks again, a no-op when loaded
			loadTexture(name);
		}
		return handle;
	},

	/**
	 * CTexMgr::Default: the renderer's empty texture. D3D's fixed-function
	 * stage reads an unbound texture as opaque white, so what uses it draws
	 * its vertex colour.
	 */
	Default() {
		let handle = _textureHandles.get(WHITE_TEXTURE);
		if (!handle) {
			handle = new TextureHandle(WHITE_TEXTURE);
			handle.width = 1;
			handle.height = 1;
			_textureHandles.set(WHITE_TEXTURE, handle);
		}
		return handle;
	}
};

const MM_QUAKE = 122;

/**
 * CGameMode::SendMsg(MM_QUAKE): shake the screen, for 200 ms (CAMERA_SHAKE_SHORT, 1), the given
 * time (650 ms or more) or 650 ms (CAMERA_SHAKE_DEFAULT)
 *
 * @param {number} kind CAMERA_SHAKE_DEFAULT (0), CAMERA_SHAKE_SHORT (1) or a duration
 */
export function quake(kind = 0) {
	if (_engine.quake) {
		_engine.quake(kind === 1 ? 200 : kind >= 650 ? kind : 650);
	}
}

export const g_soundMgr = {
	PlayWave(name, x, y, z, ...rest) {
		_engine.playSound(name, x, y, z, ...rest);
	}
};

/**
 * g_activeSkillEffects: the player's status effects (id EFST_*, expiration in
 * timeGetTime ms, 0 or 999999 for none) as the engine last set them
 */
export const g_activeSkillEffects = [];

/** @param {Array<object>} effects { id, expiration, ... } */
export function setActiveSkillEffects(effects) {
	g_activeSkillEffects.length = 0;
	g_activeSkillEffects.push(...effects.map(effect => makeStruct('ActiveSkillEffect', effect)));
}

/**
 * CLuaScript::Call's answers: (name, format, args) gives the function's results in the format's output
 * types, or null where the script has no such function; null until the hat effect files are loaded
 */
let _hotkeyScript = null;

/** CLuaScript::TableKeys's "hatEffectTable": whether the id is one of its keys */
let _hatEffectKey = null;

/**
 * @param {function(string, string, Array): (Array|null)} call
 * @param {function(number): boolean} [hatEffectKey]
 */
export function setHotkeyScript(call, hatEffectKey = null) {
	_hotkeyScript = call;
	_hatEffectKey = hatEffectKey;
}

/** the clock over each status icon of the status column (UI/Cooldowns) */
export const g_cooldownOwner = new CooldownOwner();

/** the statuses last synced: id -> what they were registered with */
const _statusKeys = new Map();

/**
 * g_activeSkillEffects and the cooldown clocks from the engine's statuses
 * (activeStatuses), as the client's GameMode keeps them from its status
 * packets: a status that changed gets its clock again (Register), one that
 * went loses it (Remove). Called once a frame.
 */
export function syncStatuses() {
	const statuses = _engine.activeStatuses();
	if (!statuses) {
		return;
	}
	const seen = new Set();
	const effects = [];
	for (const status of statuses) {
		const id = status.id >>> 0;
		const infinite = !Number.isFinite(status.end);
		const expiration = infinite ? 999999 : status.end >>> 0;
		const remaining = infinite ? 0 : Math.max(0, status.end - status.start);
		const total = Math.max(status.total || 0, remaining);
		const key = `${status.start}|${expiration}|${total}`;
		seen.add(id);
		if (_statusKeys.get(id) !== key) {
			_statusKeys.set(id, key);
			g_cooldownOwner.Remove(id);
			if (!infinite) {
				g_cooldownOwner.Register(id, total, status.start >>> 0, total - remaining);
			}
		}
		effects.push({ id, expiration, totalDuration: total, remainingDuration: remaining });
	}
	for (const id of _statusKeys.keys()) {
		if (!seen.has(id)) {
			_statusKeys.delete(id);
			g_cooldownOwner.Remove(id);
		}
	}
	setActiveSkillEffects(effects);
}

export const g_session = {
	/** CSession::FindSkillEffectId / FindSkillFollowEffect: InitSkillEffectIds' tables, -1 for none */
	FindSkillEffectId(skillId) {
		return SKILL_EFFECT_IDS[skillId] ?? -1;
	},
	FindSkillFollowEffect(skillId) {
		return SKILL_FOLLOW_EFFECTS[skillId] ?? -1;
	},
	/**
	 * CSession::PlaySkillEffect (JobInheritance.cpp): a skill's effects on the caster or target as its damage is
	 * processed (Pierce, Jupitel...), by hand (Skill/PlaySkillEffect.js); SkillDamage.js sets it
	 */
	PlaySkillEffect() {},
	/**
	 * CSession::PlaySkillTargetEffect (JobInheritance.cpp): the target effects SkillEffectInfoList.lub lists
	 * (SkillEffectInfo.js): its wave, then each effect on the target, an EffectLists one where it has a class.
	 * @return {boolean} the list has the skill (HaveSkillEffectInfo): PlaySkillEffect stops there
	 */
	PlaySkillTargetEffect(skillId, level, source, target) {
		const info = SKILL_EFFECT_INFO[skillId];
		if (!info) {
			return false;
		}
		if (info.targetWave) {
			g_soundMgr.PlayWave(info.targetWave, 0, 0, 0, 250, 40, 1, 0);
		}
		for (const effectId of info.target || []) {
			if (g_effectMgr.HasAllocator(effectId)) {
				g_effectMgr.Spawn(target.render.accountId, effectId, target.render.position, 0, -1, 0, 0);
			} else {
				target.LaunchEffect(effectId, vec3(0, 0, 0), 0);
			}
		}
		return true;
	},
	/** CSession::GetSkillActionInfo2: its cast effect is roBrowser's spamSkillMotion (SkillMotionEffect.js) */
	GetSkillActionInfo2() {},
	/**
	 * CSession::PlaySkillGroundEffect (JobInheritance.cpp): the ground effects SkillEffectInfoList.lub lists
	 * (SkillEffectInfo.js) at the cell: its wave, then each effect, an EffectLists one where it has a class, else a
	 * dummy effect for its lifetime and 10 frames.
	 * @return {boolean} the list has the skill (HaveSkillEffectInfo): PlayGroundSkillEffect stops there
	 */
	PlaySkillGroundEffect(skillId, position) {
		const info = SKILL_EFFECT_INFO[skillId];
		if (!info) {
			return false;
		}
		if (info.groundWave) {
			g_soundMgr.PlayWave(info.groundWave, 0, 0, 0, 250, 40, 1, 0);
		}
		for (const effectId of info.ground || []) {
			if (g_effectMgr.HasAllocator(effectId)) {
				g_effectMgr.Spawn(0, effectId, position, 0, -1, 0, 0);
			} else {
				g_modeMgr.GetGameMode().LaunchDummyEffect(position, effectId, EffectLifetime(effectId) + 10, 0);
			}
		}
		return true;
	},
	/**
	 * LaunchLuaSkillEffect (JobInheritance.cpp), ReceiveSkillUse's default case: the source effects
	 * SkillEffectInfoList.lub lists (SkillEffectInfo.js `effect`, Espa's EF_SMA_BLACK). Its wave, then each effect, an
	 * EffectLists one where it has a class (toward the target when it is another actor), else a CRagEffect on the
	 * source, moved onto the target when the row says so (IsOnTarget: AM_SETPOS).
	 * @return {boolean} the list has the skill
	 */
	LaunchLuaSkillEffect(skillId, level, source, target) {
		const info = SKILL_EFFECT_INFO[skillId];
		if (!info) {
			return false;
		}
		if (info.groundWave) {
			g_soundMgr.PlayWave(info.groundWave, 0, 0, 0, 250, 40, 1, 0);
		}
		const sourceId = source ? source.render.accountId : 0;
		const targetId = target ? target.render.accountId : 0;
		const position = source ? source.render.position : vec3(0, 0, 0);
		for (const effectId of info.effect || []) {
			if (g_effectMgr.HasAllocator(effectId)) {
				g_effectMgr.Spawn(sourceId, effectId, position, sourceId !== targetId ? targetId : 0, -1, 0, 0);
			} else if (source) {
				const effect = source.LaunchEffect(effectId, vec3(0, 0, 0), 0);
				if (effect && info.onTarget && target) {
					effect.SendMsg(null, 14 /* AM_SETPOS */, 0, target.render.position, 0, 0, 0, 0);
				}
			}
		}
		return true;
	},
	/** CSession::SetPlayerSkillMode: the player's animal form, which roBrowser keeps on its entity (applyAnimalForm) */
	SetPlayerSkillMode() {},
	/** CSession::FindActorSkillAnimationValue: a frame sequence's time, which roBrowser's actions keep */
	FindActorSkillAnimationValue() {
		return 0;
	},
	get m_aid() {
		return _engine.accountId;
	},
	/** the player's character id (StatusChange compares an actor's account id with it, as the client does) */
	get m_gid() {
		return _engine.characterId ?? 0;
	},
	/** CSession::m_level: the player's base level */
	get m_level() {
		return _engine.baseLevel ?? 0;
	},
	/** set by StatusChange (EFST_MADOGEAR / EFST_DRESS_UP): the player's madogear and costume looks */
	madogearType: 0,
	playerAppearanceState: 0,
	/** CSession::IsMonsterClass (GameActor.cpp) */
	IsMonsterClass(job) {
		return (job > 1000 && job < 3999) || (job - 20021) >>> 0 <= 32000 - 20021 - 1;
	},
	/** CSession::BaseJob: a riding job's job on foot (the sprite side is roBrowser's, so the job itself) */
	BaseJob(job) {
		return job;
	},
	/** status icons the status column (StatusIconColumn) placed this pass */
	m_statusIconIds: new Array(100).fill(-1),
	/** the icon texture of a status effect for a priority row, or null */
	GetEFSTImgFileName(id, type) {
		return _engine.statusIconName(id, type);
	},
	IsEffectRenderEnabled() {
		return true;
	},
	/**
	 * CSession::IsPlayerJob (JobInheritance.cpp): JT_NOVICE..JT_SUMMER2 (0-30) or JT_NOVICE_H..JT_MER_BEGIN - 1
	 * (4001-5999), the transcendent, 3rd and 4th jobs included
	 */
	IsPlayerJob(job) {
		const value = job >>> 0;
		return (value - 4001) >>> 0 <= 6000 - 1 - 4001 || value <= 30;
	},
	IsScreenShakeActive() {
		return false;
	},
	/** CSession::IsDoramJob */
	IsDoramJob(job) {
		return _engine.isDoram ? !!_engine.isDoram(job) : false;
	},
	/**
	 * CSession::GetSkillFactor (ClientSkills.cpp): how much smaller a baby class's effects are drawn: 0.8 for a
	 * Doram, 0.75 for the first baby classes and the baby super novices, else 0.82; 1 for every other job
	 */
	GetSkillFactor(job) {
		if (_engine.skillFactor) {
			return Math.fround(_engine.skillFactor(job));
		}
		if (!(_engine.isBaby && _engine.isBaby(job))) {
			return 1;
		}
		if (this.IsDoramJob(job)) {
			return Math.fround(0.8);
		}
		if ((job >= 4023 && job <= 4029) || job === 4045 || job === 4191) {
			return 0.75;
		}
		return Math.fround(0.82);
	},
	/**
	 * CLuaScript::Call(name, "inputs>outputs", inputs..., outputs...): the hotkey Lua's function, its results
	 * written to the output boxes ({v}). It answers HatEffect_F's functions (setHotkeyScript); a function
	 * it does not answer leaves the boxes as they are
	 */
	m_hotkeyScript: {
		/** whether TableKeys("hatEffectTable") has the id (EffectLists::RegisterAllocators' hat effects) */
		HasHatEffectKey(id) {
			return !!(_hatEffectKey && _hatEffectKey(id));
		},
		Call(name, format, ...args) {
			const inputs = format.indexOf('>');
			const count = inputs < 0 ? format.length : inputs;
			const results = _hotkeyScript ? _hotkeyScript(name, format, args.slice(0, count)) : null;
			if (!results) {
				return false;
			}
			const outputs = args.slice(count);
			for (let index = 0; index < outputs.length && index < results.length; index++) {
				if (outputs[index] && results[index] !== undefined) {
					outputs[index].v = results[index];
				}
			}
			return true;
		}
	},
	/** CSession::IsPvpMap: the world is party-restricted (ZC_NOTIFY_MAPPROPERTY2) */
	IsPvpMap() {
		return !!_engine.isPvpMap();
	},
	/** CSession::IsPartyMember(aid, onlineOnly) */
	IsPartyMember(aid, onlineOnly) {
		return _engine.isPartyMember(aid, !!onlineOnly) ? 1 : 0;
	},
	/** CSession::GetAttrWaveName: a hit sound of the element, picked with rand() as the client */
	GetAttrWaveName(element) {
		if (element === 3 || element === 4) {
			// ELE_FIRE, ELE_WIND
			const name = element === 3 ? 'fire' : 'wind';
			return `_enemy_hit_${name}${Math.max(rand() % 2, 0) + 1}.wav`;
		}
		return `_enemy_hit_normal${Math.max(rand() % 4, 0) + 1}.wav`;
	}
};

export const g_serviceOptions = {
	Get(option) {
		return _engine.option(option);
	}
};

/** EffectLists.cpp's DirectionAngle: the heading (degrees, 0 along +x, growing toward +z) of a ground vector */
export function DirectionAngle(x, z) {
	const length = Math.fround(Math.sqrt(Math.fround(Math.fround(x * x) + Math.fround(z * z))));
	const angle = Math.fround(
		Math.fround(Math.fround(Math.acos(Math.fround(Math.fround(1 / length) * x))) / 3.141592) * 180
	);
	return z < 0 ? Math.fround(360 - angle) : angle;
}

/**
 * EffectLists.cpp's ScreenAngle: the screen direction (degrees, 0 to the right, growing downward) from one
 * point to another
 */
export function ScreenAngle(from, to) {
	const f = Math.fround;
	const view = g_modeMgr.GetGameMode().camera.frame.view.values;
	const fromX = { v: 0 };
	const fromY = { v: 0 };
	const toX = { v: 0 };
	const toY = { v: 0 };
	const depth = { v: 0 };
	g_renderer.ProjectViewport(from, view, fromX, fromY, depth);
	g_renderer.ProjectViewport(to, view, toX, toY, depth);
	const dx = f(toX.v - fromX.v);
	const dy = f(toY.v - fromY.v);
	let angle = f(f(f(Math.acos(dx / f(Math.sqrt(f(f(dy * dy) + f(dx * dx)))))) / f(3.141592)) * 180);
	if (fromY.v > toY.v) {
		angle = 360 - angle;
	}
	return angle;
}

/** ScreenRectangle.cpp's DrawBlendedRectangle: a coloured rectangle over the screen (alpha blended, on top) */
export function DrawBlendedRectangle(x, y, width, height, color) {
	if (((color >>> 0) & 0xff000000) === 0) {
		return;
	}
	const primitive = g_renderer.AcquirePrimitive();
	primitive.texture = g_texMgr.Default();
	const corners = [x, y, x + width, y, x, y + height, x + width, y + height];
	for (let i = 0; i < 4; ++i) {
		const vertex = primitive.quad[i];
		vertex.x = corners[i * 2];
		vertex.y = corners[i * 2 + 1];
		vertex.z = Math.fround(0.000001);
		vertex.rhw = Math.fround(0.000001);
		vertex.u = 0;
		vertex.v = 0;
		vertex.diffuse = color >>> 0;
	}
	primitive.sourceBlend = 5;
	primitive.destinationBlend = 6;
	g_renderer.Submit(primitive, 517);
}

/** the windows an EZ2STR particle can follow, by window id: each answers { geometry: { x, y } } while open */
const _effectWindows = new Map();

/**
 * A window effects can be placed on (CEZ2STRScreenEffect::SetWindowOffset): its id, and what gives its
 * top left on the game's canvas while it is open (null when closed); no lookup takes it away
 *
 * @param {number} windowId - the client's WID_*
 * @param {?function(): ?object} lookup
 */
export function setEffectWindow(windowId, lookup) {
	if (lookup) {
		_effectWindows.set(windowId, lookup);
	} else {
		_effectWindows.delete(windowId);
	}
}

/** UIWindowMgr: the windows an EZ2STR particle can follow (one not registered is closed: the particle hides) */
export const g_windowMgr = {
	LookupWindow(windowId) {
		const lookup = _effectWindows.get(windowId);
		return lookup ? lookup() : null;
	},
	/** the debuff-removal window (WID_DEBUFFREMOVEWND) StatusChange opens: not roBrowser's */
	EnsureWindow() {
		return null;
	},
	CloseWindow() {}
};

/**
 * client globals the converted code writes (an ES module's own exports are read-only), and the singletons it
 * creates when they are null (g_skillActionMgr, g_ez2strEffectMgr: set below, so never null here)
 */
export const g_state = {
	g_screenShakeDuration: 0,
	g_screenShakeMode: 0,
	g_overrideColor: 0,
	g_statusRefreshSuppressed: 0
};

/**
 * CSkillActionMgr's status side (OnEfstBegin / OnEfstEnd / OnEfstUpdate / HasEfstAction): EfstActions.js fills it
 * with the converted CEfstAction classes; until it loads, nothing
 */
export const g_skillActionMgr = {
	OnEfstBegin() {
		return false;
	},
	OnEfstEnd() {
		return false;
	},
	OnEfstUpdate() {
		return false;
	},
	HasEfstAction() {
		return false;
	}
};

g_state.g_skillActionMgr = g_skillActionMgr;

/** CSkillActionMgr::GetInstance(), as the converted code calls it: the same object */
registerClass(
	'CSkillActionMgr',
	class {
		GetInstance() {
			return g_skillActionMgr;
		}
	}
);

/** std::map<int, MiniMapEffectMarker> g_miniMapEffectMarkers (CGameMode.h): none in roBrowser */
export const g_miniMapEffectMarkers = [];

/** CWeatherEffect::StartDarken / StopDarken (ScreenEffectManager.setNight) */
export const g_weatherEffect = {
	StartDarken() {
		_engine.setNight?.(true);
	},
	StopDarken() {
		_engine.setNight?.(false);
	}
};

/** ActorStateFlags.cpp: the bits of an actor's state flags (roBrowser's effectState) */
export function IsHiding(flags) {
	return (flags >>> 1) & 1;
}
export function IsCloaking(flags) {
	return (flags >>> 2) & 1;
}
export function IsInvisible(flags) {
	return (flags >>> 6) & 1;
}

/** CEffectMgr::Spawn: another effect from inside one */
export const g_effectMgr = {
	/**
	 * EffectLists::Spawn(actor, id, position or x, y, z, sourceActor, frame, …): an effect of the CEffect
	 * family on the actor; for an id with none, a CRagEffect where no actor is given (the map's own),
	 * else nothing, as the client
	 */
	Spawn(owner, effectId, ...args) {
		const numbers = typeof args[0] === 'number';
		const position = numbers ? vec3(args[0], args[1], args[2]) : args[0];
		const [sourceActor, frame, reuse, instance] = numbers ? args.slice(3) : args.slice(1);
		if (_engine.hasClientEffect(effectId)) {
			return _engine.spawnClientEffect(owner, effectId, position, sourceActor, frame, reuse, instance);
		}
		if (typeof owner === 'number' && owner !== 0) {
			return null;
		}
		return _engine.spawnEffect(owner, effectId, position, ...args.slice(numbers ? 3 : 1));
	},
	/**
	 * EffectLists::Retire(actor, id), or (actor, instance, id): the first such effect on the actor; or
	 * Retire(effect, removeActive): that effect (a status's end: D-Machine's bubble, Climax...)
	 */
	Retire(owner, ...rest) {
		if (owner && typeof owner === 'object') {
			_engine.retireClientEffectObject(owner);
			return;
		}
		if (rest.length > 1) {
			// Retire(actor, instance, id): the effect of that instance, for an actor and an instance > 0
			if (owner > 0 && rest[0] > 0) {
				_engine.retireClientEffect(owner, rest[1], rest[0]);
			}
			return;
		}
		_engine.retireClientEffect(owner, rest[0]);
	},
	/** EffectLists::Find(actor, id) */
	Find(owner, effectId) {
		return _engine.findClientEffect(owner, effectId);
	},
	/** EffectLists::Has(actor, id) */
	Has(owner, effectId) {
		return !!_engine.findClientEffect(owner, effectId);
	},
	HasAllocator(effectId) {
		return _engine.hasClientEffect(effectId);
	},
	/** EffectLists::SpawnLevel99 (a status's level 99 aura): the auras are roBrowser's (EntityAura.js) */
	SpawnLevel99() {}
};

/** Stands in for the player while the engine has bound none */
const _nobody = Object.assign(Object.create(RenderObjectDefaults), { render: makeStruct('RenderObjectState') });

const _cellRectangle = new Float32Array(12);

/**
 * GroundDecals.cpp's DrawDecal: the GAT cell (column, row) is a quarter of a GND cell, its corners
 * moved halfway in to the cell; projected, a little nearer (bias), and submitted as one quad.
 */
function drawDecal(matrix, column, row, color, texture, uv, bias) {
	const f = Math.fround;
	const v = _cellRectangle;
	if (!texture || !_engine.cellRectangle(column, row, v)) {
		return;
	}
	for (let index = 0; index < 4; index++) {
		const x = index * 3;
		const z = x + 2;
		if (column & 1) {
			if (v[3] > v[x]) {
				v[x] = f(f(f(v[3] - v[x]) * 0.5) + v[x]);
			}
		} else if (v[x] > v[0]) {
			v[x] = f(v[x] - f(f(v[x] - v[0]) * 0.5));
		}
		if (row & 1) {
			if (v[8] > v[z]) {
				v[z] = f(f(f(v[8] - v[z]) * 0.5) + v[z]);
			}
		} else if (v[z] > v[2]) {
			v[z] = f(v[z] - f(f(v[z] - v[2]) * 0.5));
		}
	}
	const primitive = g_renderer.primitives.AcquireLocal();
	const point = { x: 0, y: 0, z: 0 };
	for (let corner = 0; corner < 4; corner++) {
		point.x = v[corner * 3];
		point.y = v[corner * 3 + 1];
		point.z = v[corner * 3 + 2];
		const vertex = primitive.vertices[corner];
		g_renderer.Project(point, matrix, vertex);
		vertex.z = f(vertex.z - bias);
	}
	const scaleU = f(texture.ImageWidth() / texture.TextureWidth());
	const scaleV = f(texture.ImageHeight() / texture.TextureHeight());
	for (let corner = 0; corner < 4; corner++) {
		const vertex = primitive.vertices[corner];
		vertex.u = f(scaleU * uv[corner * 2]);
		vertex.v = f(scaleV * uv[corner * 2 + 1]);
		vertex.diffuse = color >>> 0;
	}
	primitive.sourceBlend = 5;
	primitive.destinationBlend = 6;
	primitive.texture = texture;
	g_renderer.Submit(primitive, 1);
}

const _scene = {
	/** CWorld::ground: decals laid on the ground's cells (RenderMagicTarget's grid) */
	ground: {
		/** GroundGeometry::DrawGridDecal */
		DrawGridDecal(matrix, column, row, color, texture, uv) {
			drawDecal(matrix, column, row, color, texture, uv, Math.fround(3.0517578e-5));
		},
		/** GroundGeometry::DrawCellDecal */
		DrawCellDecal(matrix, column, row, color, texture, uv) {
			drawDecal(matrix, column, row, color, texture, uv, Math.fround(0.10003052));
		}
	},
	terrain: {
		Height(x, z) {
			return _engine.terrainHeight(x, z);
		},
		/**
		 * C3dAttr::PlaneHeight (TerrainPlane.cpp): the height at (x, z) of the plane through the GAT cell's
		 * first three corners (left-top, right-top, left-bottom), 0 outside the map. Ground-rendered EZ2STR
		 * particles (Chasing Break's marks, EnableGroundRender) lay their corners on it.
		 */
		PlaneHeight(x, z) {
			const [halfWidth, halfHeight] = _engine.terrainOrigin();
			const column = Math.trunc(halfWidth + x / 5);
			const row = Math.trunc(halfHeight + z / 5);
			const corners = _planeCorners;
			if (!_engine.terrainCellCorners(column, row, corners)) {
				return 0;
			}
			const [x1, y1, z1, x2, y2, z2, x3, y3, z3] = corners;
			const normalX = Math.fround((z3 - z1) * y2 + (z2 - z3) * y1 + (z1 - z2) * y3);
			const normalZ = Math.fround((y3 - y1) * x2 + (y2 - y3) * x1 + (y1 - y2) * x3);
			const constant = -Math.fround(
				(z1 * y3 - z3 * y1) * x2 + (z3 * y2 - z2 * y3) * x1 + (z2 * y1 - z1 * y2) * x3
			);
			const normalY = Math.fround((x2 - x3) * z1 + (x3 - x1) * z2 + (x1 - x2) * z3);
			return Math.fround(-(normalX * x + normalZ * z + constant) / normalY);
		}
	},
	/**
	 * CWorld::objects: the client's scene ticks and draws them. Primitives are
	 * ticked by their RagEffect; the others (afterimages) go to the engine.
	 */
	objects: {
		push(object) {
			if (object && object.worldObject) {
				_engine.addWorldObject(object);
			}
		}
	},
	get player() {
		return _engine.player || _nobody;
	},
	/** CWorld::GetItemByAID: a ground item; roBrowser's entities hold the items too */
	GetItemByAID(aid) {
		return actorOf(aid);
	},
	GetGameActorByAID(aid) {
		return actorOf(aid);
	},
	/** CWorld::GetSkillByAID: a skill unit as the target; roBrowser's units are not actors */
	GetSkillByAID() {
		return null;
	},
	GetGameActorByAidIncludeMe(aid) {
		if (!aid) {
			return null;
		}
		return aid === _engine.accountId ? _engine.player : _engine.actorByAid(aid);
	}
};

/**
 * An actor by account id. No client actor has id 0: it is what an effect on no actor (a map effect)
 * asks for. roBrowser has entities with id 0 (the Map Viewer's camera spot), and no session there
 * leaves the account id 0 too, so 0 must find nothing or every map effect follows that spot.
 */
function actorOf(aid) {
	return aid ? _engine.actorByAid(aid) : null;
}

/** the inverse of the view (camera.frame.inverse): camera space back to the world, the client's 3x4 layout */
const _inverseView = new Matrix();
function inverseView() {
	const m = _view.values;
	const [a, b, c, d, e, f, g, h, i] = m;
	const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
	const k = det ? 1 / det : 0;
	const r = [
		(e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k,
		(f * g - d * i) * k, (a * i - c * g) * k, (c * d - a * f) * k,
		(d * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d) * k
	]; // prettier-ignore
	const [tx, ty, tz] = [m[9], m[10], m[11]];
	const out = _inverseView.values;
	for (let n = 0; n < 9; ++n) {
		out[n] = r[n];
	}
	out[9] = -(tx * r[0] + ty * r[3] + tz * r[6]);
	out[10] = -(tx * r[1] + ty * r[4] + tz * r[7]);
	out[11] = -(tx * r[2] + ty * r[5] + tz * r[8]);
	return _inverseView;
}

const _camera = {
	frame: {
		view: _view,
		get inverse() {
			return inverseView();
		}
	},
	camera: {
		get yaw() {
			return cameraYaw();
		},
		/** the yaw the camera turns towards: roBrowser's camera has no easing, so its yaw */
		get desiredYaw() {
			return cameraYaw();
		},
		get pitch() {
			return cameraPitch();
		}
	},
	/** CCamera::SetUp (Illusion's tilted view, EFST_ILLUSION): roBrowser's camera keeps its own up */
	SetUp() {}
};

const _gameMode = {
	scene: _scene,
	camera: _camera,
	/**
	 * CGameMode::LaunchDummyEffect (GameMode.cpp) and CDummyEffectLauncher's AM_SETPOS: the effect at a position,
	 * an EffectLists one if it has a class, else a CRagEffect on an invisible stand-in there (an x value for 333)
	 */
	LaunchDummyEffect(position, effectId, lifeFrames, value) {
		if (lifeFrames <= 0) {
			return 0;
		}
		// EffectLists::Spawn is null for an id with no CEffect allocator: the CRagEffect plays on the stand-in at the
		// cell (Storm Gust's blizzard), not on the map's origin
		if (
			g_effectMgr.HasAllocator(effectId) &&
			g_effectMgr.Spawn(0, effectId, vec3(position.x, position.y, position.z), 0, -1, 0, 0)
		) {
			return 1;
		}
		const dummy = newObject('CDummyEffectLauncher');
		dummy.render.position.x = position.x;
		dummy.render.position.y = position.y;
		dummy.render.position.z = position.z;
		dummy.render.visible = 0;
		const effect = dummy.LaunchEffect(effectId, vec3(0, 0, 0), 0);
		if (effect && lifeFrames === 333) {
			effect.SendMsg(null, 14 /* AM_SETPOS */, 0, vec3(value, 0, 0), 0, 0, 0, 0);
		}
		return 1;
	},
	get mapName() {
		return _engine.mapName;
	},
	MapName() {
		return _engine.mapName;
	},
	/**
	 * CGameMode::WorldCell: the GAT cell (5 units) of a point. The client's map is centred (half its
	 * cells before 0); effect space here starts at the map's corner (terrainOrigin 0, 0).
	 */
	WorldCell(x, z, column, row) {
		const [halfWidth, halfHeight] = _engine.terrainOrigin();
		column.v = Math.floor(Math.fround(halfWidth + Math.fround(x / 5)));
		row.v = Math.floor(Math.fround(halfHeight + Math.fround(z / 5)));
	},
	/** CGameMode::SendMsg: MM_QUAKE (122) shakes the screen; the other messages do nothing here */
	SendMsg(message, argument1) {
		if (message === MM_QUAKE) {
			quake(argument1);
		}
		return 0;
	},
	/** CGameMode::SpawnArrowEffectToPosition (Arrow Shower's arrows): roBrowser draws its own projectiles */
	SpawnArrowEffectToPosition() {},
	/** CGameMode::CameraDesiredYaw (GameMode.cpp:1246) */
	CameraDesiredYaw() {
		return _camera.camera.desiredYaw;
	}
};

export const g_modeMgr = {
	GetGameMode() {
		return _gameMode;
	},
	get currentMode() {
		return _gameMode;
	}
};

/** IsNullOrEmpty (StringUtil.cpp:133) */
export function IsNullOrEmpty(text) {
	return text == null || text.length === 0;
}

/** RandomDiscPoint (Particle.cpp:130): a uniform random point of a disc */
export function RandomDiscPoint(center, radius) {
	const turn = rand() / 32767.0;
	const distance = Math.fround(Math.fround(Math.sqrt(Math.fround(rand() / 32767.0))) * radius);
	const angle = (turn + turn) * 3.141592653589;
	const point = makeStruct('vector2d');
	point.x = Math.fround(center.x + Math.fround(Math.cos(Math.fround(angle))) * distance);
	point.y = Math.fround(center.y + Math.fround(Math.sin(Math.fround(angle))) * distance);
	return point;
}

/** std::format with `{}` holes (the converted code passes plain values): formatString with `%s` */
export function formatBraces(format, ...args) {
	return formatString(format.replace(/\{\}/g, '%s'), ...args);
}

// ---------------------------------------------------------------- std::map
// A converted std::map is an array of { first, second } entries sorted by key: its iterators are
// indexes into it, as a vector's.

/** std::map::lower_bound: the index of the first entry whose key is not below key */
function mapLowerBound(entries, key) {
	let low = 0;
	let high = entries.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if (entries[mid].first < key) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low;
}

/** std::map::find: the entry's index, or entries.length (end) */
export function mapFind(entries, key) {
	const index = mapLowerBound(entries, key);
	return index < entries.length && entries[index].first === key ? index : entries.length;
}

/** std::map::operator[]: the entry of key, made with make() when the key is new */
export function mapAt(entries, key, make) {
	const index = mapLowerBound(entries, key);
	if (index < entries.length && entries[index].first === key) {
		return entries[index];
	}
	const entry = { first: key, second: make() };
	entries.splice(index, 0, entry);
	return entry;
}

/** std::map::erase(key): the number of entries removed (0 or 1) */
export function mapErase(entries, key) {
	const index = mapFind(entries, key);
	if (index === entries.length) {
		return 0;
	}
	entries.splice(index, 1);
	return 1;
}

/** PlaneHeight's corners (12 floats: x, height, z of each corner) */
const _planeCorners = new Float32Array(12);

/**
 * GroundGeometry::TerrainCellCorners: the GAT cell's corners (x, height, z four times, the cell's own
 * heights), false outside the map
 */
export function TerrainCellCorners(column, row, vertices) {
	return _engine.terrainCellCorners(column, row, vertices);
}

// ---------------------------------------------------------------- CEZ2STREffectMgr

/** @var {object} the records it was built from, and its infos by lower case name */
let _ez2strSource = null;
let _ez2strCount = -1;
const _ez2strByName = new Map();
const _ez2strById = new Map();

/**
 * CEZ2STREffectMgr::Load's InfoInserter over ez2streffect.bson's records (roBrowser keeps them by name,
 * DB/Effects/Ez2EffectData.js, filled by DBLoadPlan): in the order of their names (std::map), each record with a FilePath gets
 * the next id; names are kept lower case and the first of two that differ only in case wins.
 */
function ez2strInfos() {
	const records = Ez2streffect;
	const keys = Object.keys(records);
	if (records === _ez2strSource && keys.length === _ez2strCount) {
		return;
	}
	_ez2strSource = records;
	_ez2strCount = keys.length;
	_ez2strByName.clear();
	_ez2strById.clear();
	const utf8 = new TextEncoder();
	const byBytes = (a, b) => {
		const x = utf8.encode(a);
		const y = utf8.encode(b);
		for (let i = 0; i < Math.min(x.length, y.length); i++) {
			if (x[i] !== y[i]) {
				return x[i] - y[i];
			}
		}
		return x.length - y.length;
	};
	for (const key of keys.sort(byBytes)) {
		const record = records[key] || {};
		if (!record.FilePath) {
			continue;
		}
		const name = key.toLowerCase();
		if (_ez2strByName.has(name)) {
			continue;
		}
		const info = {
			id: _ez2strByName.size,
			name: record.FilePath,
			offsetX: Math.fround(record.PosX || 0),
			offsetY: Math.fround(record.PosY || 0),
			flags:
				(record.IsInfinite ? 1 : 0) |
				(record.IsFloor ? 2 : 0) |
				(record.IsAboveUI ? 4 : 0) |
				(record.IsSoundLoop ? 8 : 0) |
				(record.IsToGround ? 16 : 0),
			soundPath: record.SoundPath || '',
			delay: record.QuakeDelay ?? -1,
			interval: record.StartDelayTime || 0
		};
		_ez2strByName.set(name, info);
		_ez2strById.set(info.id + 10000, info);
	}
}

/** Singleton<CEZ2STREffectMgr> (EffectResourceSwitcher.cpp) */
export const g_ez2strEffectMgr = {
	/** CEZ2STREffectMgr::FindById: the info of effect id (10000 + its index) */
	FindById(id) {
		ez2strInfos();
		return _ez2strById.get(Number(id)) || null;
	},
	/** CEZ2STREffectMgr::EffectId: the effect id of a name, -1 when it has none */
	EffectId(name) {
		ez2strInfos();
		const info = _ez2strByName.get(String(name).toLowerCase());
		return info ? info.id + 10000 : -1;
	},
	/** CEZ2STREffectMgr::EffectIds */
	EffectIds() {
		ez2strInfos();
		return [..._ez2strById.keys()];
	}
};
g_state.g_ez2strEffectMgr = g_ez2strEffectMgr;

/**
 * LaunchRollingCutterEffect (GameModePackets.cpp): EF_ROLLINGCAST on the actor. The client also counts the
 * rolls in the actor's instant slots; roBrowser's entity keeps that count (RollCounter).
 */
export function LaunchRollingCutterEffect(actor) {
	if (actor) {
		actor.LaunchEffect(837 /* EF_ROLLINGCAST */, { x: 0, y: 0, z: 0 }, 0);
	}
}

/**
 * ShowsCastEffect (RenderObject.cpp): whether ProcessSkillMessage launches GetSkillActionInfo2's cast effect on the
 * caster. roBrowser draws that effect itself (EffectManager.spamSkillMotion), so the converted code does not.
 */
export function ShowsCastEffect() {
	return false;
}

/**
 * CGameMode::CellCenter's out-parameters (extract_groundskill.py rewrites the call to these): a cell's centre in
 * effect space, as toClientUnits places roBrowser's cells
 */
export function CellCenterX(column) {
	return Math.fround((column + 0.5) * 5);
}
export function CellCenterZ(row) {
	return Math.fround((row + 0.5) * 5);
}

/** g_serviceType (ServiceConfiguration.cpp): the client's service, ServiceKorea (0) as the test client's clientinfo */
export const g_serviceType = 0;

/**
 * g_cashEmotionMgr: the special emotions an effect shows on the actor (AM_EMOTION); roBrowser draws emotions from
 * its own packet, so none here
 */
export const g_cashEmotionMgr = {
	GetSpecialEmotion() {
		return 0;
	}
};
