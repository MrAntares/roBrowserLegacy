import { describe, expect, it } from 'vitest';
import { bakeMesh, lightDirection, placementColor } from 'Renderer/Map/ModelLighting.js';

// C3dActor::Prepare (ModelLighting.cpp) lights a world model's face corners once, when the map loads
describe("a world model's lighting (C3dActor::Prepare)", () => {
	const light = { direction: [0, 1, 0], diffuse: [0.5, 0.5, 0.5], ambient: [0.3, 0.2, 0.1] };
	const vertex = (n, alpha) => new Float32Array([0, 0, 0, ...n, 0, 0, alpha]);

	it("reads the RSW 2.7 placement colour as the client's B, G, R bytes", () => {
		expect(placementColor(-1)).toEqual([1, 1, 1]);
		// 0xFFCACACA, the commonest tint on jor_mbase and ch1zero
		expect(placementColor(-3487030).map(v => Math.round(v * 255))).toEqual([0xca, 0xca, 0xca]);
	});

	it('lights flat and smooth faces: min(dot × diffuse + ambient, 1) times the colour, truncated to a byte', () => {
		const mesh = vertex([0, 1, 0], 1);
		bakeMesh(mesh, 1, [1, 1, 1], light);
		expect(Array.from(mesh.slice(3, 6)).map(v => Math.round(v * 255))).toEqual([204, 178, 153]);
		expect(mesh[8]).toBe(1);
	});

	it('gives a shaded texture vertex half the light and takes the marker off its alpha', () => {
		const mesh = vertex([0, 1, 0], 3);
		bakeMesh(mesh, 2, [1, 1, 1], light);
		expect(Array.from(mesh.slice(3, 6)).map(v => Math.round(v * 255))).toEqual([102, 89, 76]);
		expect(mesh[8]).toBe(1);
	});

	it('leaves shadeType 0 unlit: the placement colour alone', () => {
		const mesh = vertex([0, -1, 0], 1);
		bakeMesh(mesh, 0, placementColor(-3487030), light);
		expect(Array.from(mesh.slice(3, 6)).map(v => Math.round(v * 255))).toEqual([0xca, 0xca, 0xca]);
	});

	it('points the light as MapRenderer does', () => {
		const d = lightDirection(0, 0);
		expect(Array.from(d).map(v => Math.round(v * 1000) / 1000)).toEqual([-0, -1, -0]);
	});
});
