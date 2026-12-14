/**
 * Renderer/Effects/Rag/Heading.js
 *
 * The client's CEffectPrim::Get_Angle: the heading of a step on the ground, to the degree.
 */

import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/**
 * the heading of (x, z): the first whole degree from 0 whose cosine is no more than the step's along x, mirrored
 * below 0 on z (180 when there is no step)
 * @param {number} x
 * @param {number} z
 * @return {number} 0 to 359
 */
export function heading(x, z) {
	const length = f(Math.sqrt(f(f(x * x) + f(z * z))));
	const along = f(x / length);
	const across = f(z / length);
	for (let degrees = 0; degrees <= 180; degrees++) {
		if (along >= rt.g_angleTables[1508 + degrees]) {
			return across >= 0 ? degrees : toInt16(360 - degrees);
		}
	}
	return 180;
}
