/**
 * @module Renderer/Map/ModelAlpha
 *
 * The client's queues for world models (the alpha queues):
 *
 *  - A BMP or JPG texture (A1R5G5B5) goes to the opaque queue: alpha tested at 207, no blending, depth written.
 *  - A TGA or PNG texture (A4R4G4B4, the client sets its alpha flag) goes to the alpha queue, drawn after the
 *    sprites, blended:
 *    - on a map whose RSW flag sets two passes: first the fragments at or over the reference with depth written,
 *      then those under it without; the reference is 1 for a placement whose RSW flag is set, else 240;
 *    - on any other map: one pass at 1, depth written only for a placement whose flag is set.
 *  - The alpha queue is sorted far to near, one entry per node, placement and texture (drawSortedAlphaQueue): with
 *    no depth written, the order alone decides which leaves are in front.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */
import SpriteRenderer from 'Renderer/SpriteRenderer.js';

export const OPAQUE_REF = 207;

/**
 * @param {string} filename texture path
 * @returns {boolean} whether the client gives the texture an alpha channel (and the model part the alpha queue)
 */
export function isAlphaTexture(filename) {
	return /\.(tga|png)$/i.test(filename || '');
}

/**
 * @param {WebGLRenderingContext} gl
 * @param {object} uniform program uniforms
 * @param {number} ref 8-bit reference
 * @param {boolean} below keep only the fragments under the reference
 * @param {boolean} opaque drawn without blending
 */
export function setAlphaTest(gl, uniform, ref, below, opaque) {
	gl.uniform1f(uniform.uAlphaRef, ref);
	gl.uniform1i(uniform.uAlphaBelow, below ? 1 : 0);
	gl.uniform1i(uniform.uAlphaOpaque, opaque ? 1 : 0);
}

const _twoPass = [
	{ depthWrite: () => true, ref: flag => (flag ? 1 : 240), below: false },
	// a flagged placement has nothing under 1 left to draw
	{ depthWrite: () => false, ref: flag => (flag ? 1 : 240), below: true, skip: flag => !!flag }
];
const _onePass = [{ depthWrite: flag => !!flag, ref: () => 1, below: false }];

/**
 * The passes of the alpha queue
 *
 * @param {boolean} twoPass the RSW flag
 * @returns {Array<{depthWrite: function(number): boolean, ref: function(number): number, below: boolean}>}
 * each a function of the placement's flag
 */
export function alphaPasses(twoPass) {
	return twoPass ? _twoPass : _onePass;
}

/**
 * Draw the alpha queue's parts
 *
 * @param {WebGLRenderingContext} gl
 * @param {object} uniform program uniforms
 * @param {boolean} twoPass the RSW flag
 * @param {Array<{flag: number}>} parts
 * @param {function(object)} draw draws one part
 */
export function drawAlphaQueue(gl, uniform, twoPass, parts, draw) {
	if (!parts.length) {
		return;
	}
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	for (const pass of alphaPasses(twoPass)) {
		for (const part of parts) {
			if (pass.skip && pass.skip(part.flag)) {
				continue;
			}
			setAlphaTest(gl, uniform, pass.ref(part.flag), pass.below, false);
			SpriteRenderer.runWithDepth(true, pass.depthWrite(part.flag), true, () => draw(part));
		}
	}
}

/**
 * The view depth of a point (the client's 1 / rhw)
 *
 * @param {mat4} modelView
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number} distance in front of the camera
 */
export function viewDepth(modelView, x, y, z) {
	return -(modelView[2] * x + modelView[6] * y + modelView[10] * z + modelView[14]);
}

/**
 * The client's alpha queue order: it keys each model draw (one node's faces of one texture) on its
 * first vertex's rhw and sorts the queue by it, smallest first: far to near.
 *
 * @param {Array<{depth: number}>} entries
 * @returns {Array} entries, sorted in place
 */
export function sortFarToNear(entries) {
	return entries.sort((a, b) => b.depth - a.depth);
}

/**
 * Draw one alpha queue for several model kinds, sorted far to near as the client does (queue_018C holds the static
 * and the animated models' parts together). Each entry: { depth, flag, owner, part }; an owner is
 * { uniform, begin(), draw(part), end() }, bound again whenever the owner changes along the queue.
 *
 * @param {WebGLRenderingContext} gl
 * @param {boolean} twoPass the RSW flag
 * @param {Array<object>} entries
 */
export function drawSortedAlphaQueue(gl, twoPass, entries) {
	if (!entries.length) {
		return;
	}
	sortFarToNear(entries);
	gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
	const passes = alphaPasses(twoPass);
	SpriteRenderer.runWithDepth(true, true, true, () => {
		for (let p = 0; p < passes.length; ++p) {
			const pass = passes[p];
			let owner = null;
			let lastRef = NaN;
			let lastBelow = null;
			let lastDepthWrite = null;

			for (let i = 0; i < entries.length; ++i) {
				const entry = entries[i];
				if (pass.skip && pass.skip(entry.flag)) {
					continue;
				}
				if (entry.owner !== owner) {
					if (owner) {
						owner.end();
					}
					owner = entry.owner;
					owner.begin();
					lastRef = NaN;
					lastBelow = null;
				}
				const ref = pass.ref(entry.flag);
				const below = pass.below;
				if (ref !== lastRef || below !== lastBelow) {
					lastRef = ref;
					lastBelow = below;
					setAlphaTest(gl, owner.uniform, ref, below, false);
				}
				const depthWrite = pass.depthWrite(entry.flag);
				if (depthWrite !== lastDepthWrite) {
					lastDepthWrite = depthWrite;
					SpriteRenderer.setDepthState(true, depthWrite);
				}
				owner.draw(entry.part);
			}
			if (owner) {
				owner.end();
			}
		}
	});
}

export default {
	OPAQUE_REF,
	isAlphaTexture,
	setAlphaTest,
	alphaPasses,
	drawAlphaQueue,
	viewDepth,
	sortFarToNear,
	drawSortedAlphaQueue
};
