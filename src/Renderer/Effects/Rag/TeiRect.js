/**
 * Renderer/Effects/Rag/TeiRect.js
 *
 * The client's RenderTeiRect as most primitives call it: a quad of two triangles in world space, one colour and
 * alpha, the texture's full square, its source blend 5 and its destination added (2) or blended (6) unless the
 * master's colour channels say otherwise (they may also replace the colour).
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toUint8, toUint16 } from '../RagEffect/CppRuntime.js';

export const ADDED = 2;
export const BLENDED = 6;
/** blended whatever the master's channels say (the client's 99) */
export const ALWAYS_BLENDED = 99;

const NEAREST = Math.fround(1e-9);

/** the texture's full square: its left and right u, its top and bottom v */
const WHOLE = [0, 1, 0, 1];

/**
 * @param {EffectPrimitive} primitive with triangles, a texture and a master
 * @param {Array} corners [one, two, three, four]: one (u 0, v 1), two (1, 1), three (1, 0), four (0, 0) of the
 *   texture's window
 * @param {number} alpha
 * @param {number[]} color red, green, blue
 * @param {number} blend ADDED, BLENDED or ALWAYS_BLENDED
 * @param {object} out { view, count }: the view matrix, and the triangles submitted so far
 * @param {boolean} onTop drawn over everything (at the screen's nearest depth)
 * @param {number[]} window the part of the texture drawn: [left, right, top, bottom] (u, u, v, v)
 */
export function teiRect(primitive, [one, two, three, four], alpha, color, blend, out, onTop = false, window = WHOLE) {
	const [left, right, top, bottom] = window;
	const channels = primitive.state.master.state.colorChannels;
	const [red, green, blue] = color.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	const destination = blend === ALWAYS_BLENDED ? BLENDED : (channels[3] === -1 ? blend : channels[3]) >>> 0;
	const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
	const vertex = (at, u, v) => {
		const result = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(at, out.view, result);
		if (onTop) {
			result.z = NEAREST;
			result.rhw = 1;
		}
		result.diffuse = argb;
		result.u = u;
		result.v = v;
		return result;
	};
	submit(
		primitive,
		[vertex(one, left, bottom), vertex(two, right, bottom), vertex(three, right, top)],
		destination,
		out
	);
	submit(
		primitive,
		[vertex(four, left, top), vertex(three, right, top), vertex(one, left, bottom)],
		destination,
		out
	);
}

/** the client fills its triangles in turn, moving on only past one it submits */
function submit(primitive, vertices, destination, out) {
	const triangle = primitive.triangles[out.count];
	triangle.vertices = vertices;
	triangle.texture = primitive.texture;
	triangle.sourceBlend = 5;
	triangle.destinationBlend = destination;
	if (triangle.Visible()) {
		rt.g_renderer.SubmitTriangle(triangle, toUint16(primitive.state.renderFlag));
		out.count += 1;
	}
}
