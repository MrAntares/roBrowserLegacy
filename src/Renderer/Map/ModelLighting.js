/**
 * Renderer/Map/ModelLighting.js
 *
 * A world model's lighting as C3dActor::Prepare bakes it (ModelLighting.cpp): once, when the map loads, every face
 * corner gets a colour, and the texture is drawn times that colour.
 *
 * - flat and smooth: min(max(dot(normal, light), 0) × diffuse + ambient, 1) per channel, times the placement's colour,
 *   and half of that on a texture vertex the RSM marks as shaded (LitColor);
 * - unlit (shadeType 0): the placement's colour alone (MODEL_SHADE_UNLIT).
 *
 * The placement's colour is the RSW 2.7 record's int (WorldModelRecord::index, -1 = white), stored in
 * C3dActor::color as B, G, R, A bytes. Its alpha is replaced by the actor's.
 *
 * Static map meshes are 9 floats a vertex (position, normal, uv, alpha; RSM.vertexAlpha adds 2 to the alpha of a
 * shaded corner). bakeMesh writes the colour over the normal and takes the 2 back out.
 */

import glMatrix from 'Utils/gl-matrix.js';

const mat4 = glMatrix.mat4;

/**
 * The light direction the map's longitude and latitude give (the same as MapRenderer's)
 *
 * @param {number} longitude degrees
 * @param {number} latitude degrees
 * @returns {Float32Array} direction
 */
export function lightDirection(longitude, latitude) {
	const mat = mat4.create();
	mat4.rotateY(mat, mat, (longitude * Math.PI) / 180);
	mat4.rotateX(mat, mat, (latitude * Math.PI) / 180);
	const out = mat4.multiplyVec3([0, 1, 0], mat);
	return new Float32Array([-out[0], -out[1], -out[2]]);
}

/**
 * The RSW placement colour as r, g, b in 0..1
 *
 * @param {number} value the record's int (B, G, R, A bytes, low to high)
 * @returns {number[]} rgb
 */
export function placementColor(value) {
	const v = value | 0;
	return [((v >>> 16) & 0xff) / 255, ((v >>> 8) & 0xff) / 255, (v & 0xff) / 255];
}

/**
 * Bake the client's face colours into a static model mesh, in place
 *
 * @param {Float32Array} mesh 9 floats a vertex
 * @param {number} shadeType RSM shade type (0 unlit)
 * @param {number[]} color placement colour, r, g, b in 0..1
 * @param {object} light { direction, diffuse, ambient }
 */
export function bakeMesh(mesh, shadeType, color, light) {
	const dir = light.direction;
	const diffuse = light.diffuse;
	const ambient = light.ambient;
	const r = Math.round(color[0] * 255);
	const g = Math.round(color[1] * 255);
	const b = Math.round(color[2] * 255);

	for (let o = 0; o < mesh.length; o += 9) {
		if (shadeType === 0) {
			mesh[o + 3] = r / 255;
			mesh[o + 4] = g / 255;
			mesh[o + 5] = b / 255;
			continue;
		}

		const nx = mesh[o + 3];
		const ny = mesh[o + 4];
		const nz = mesh[o + 5];
		const len = Math.hypot(nx, ny, nz) || 1;
		const amount = Math.max((nx * dir[0] + ny * dir[1] + nz * dir[2]) / len, 0);

		let factor = 1;
		if (mesh[o + 8] >= 1.5) {
			factor = 0.5;
			mesh[o + 8] -= 2;
		}

		// Scale(): the byte the client keeps, truncated and capped at 255
		mesh[o + 3] = Math.min(Math.floor(factor * Math.min(amount * diffuse[0] + ambient[0], 1) * r), 255) / 255;
		mesh[o + 4] = Math.min(Math.floor(factor * Math.min(amount * diffuse[1] + ambient[1], 1) * g), 255) / 255;
		mesh[o + 5] = Math.min(Math.floor(factor * Math.min(amount * diffuse[2] + ambient[2], 1) * b), 255) / 255;
	}
}

export default { lightDirection, placementColor, bakeMesh };
