import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { worldTexture } = vi.hoisted(() => ({ worldTexture: vi.fn() }));

vi.mock('Utils/WebGL.js', () => ({
	default: {
		createShaderProgram: () => ({ attribute: {}, uniform: {} }),
		worldTexture
	}
}));
vi.mock('Renderer/Map/OccluderFade.js', () => ({
	default: {
		injectShader: source => source,
		renderOpaque: () => {},
		renderQuery: (gl, uniform, draw) => draw(),
		QUERY: { MODELS: 0 }
	}
}));

import Models from 'Renderer/Map/Models.js';

const src = path => readFileSync(resolve(__dirname, '../../src', path), 'utf8');

describe('static map models (Renderer/Map/Models.js)', () => {
	it('binds only attributes its vertex shader reads', () => {
		// WebGL lists only the attributes a shader uses: binding one it dropped binds location 0 (undefined)
		const vertex = src('Renderer/Effects/Shaders/GLSL/Models.vs');
		const declared = [...vertex.matchAll(/^in \w+ (\w+);/gm)].map(match => match[1]);
		const used = declared.filter(name => new RegExp(`\\b${name}\\b`).test(vertex.replace(/^in .*$/gm, '')));
		expect(used).toEqual(declared);
		// and the fragment shader reads every value the vertex shader passes on, else the link drops it
		const fragment = src('Renderer/Effects/Shaders/GLSL/Models.fs').replace(/^in .*$/gm, '');
		const passed = [...vertex.matchAll(/^out \w+ (\w+);/gm)].map(match => match[1]);
		expect(passed.filter(name => !new RegExp(`\\b${name}\\b`).test(fragment))).toEqual([]);

		const bound = new Set([...src('Renderer/Map/Models.js').matchAll(/attribute\.(\w+)/g)].map(match => match[1]));
		expect([...bound].sort()).toEqual([...declared].sort());
	});

	it('uploads a texture once for all the draws that share it, and every draw gets it', () => {
		// a TGA loads at once (Texture.load): the upload calls back before init returns
		worldTexture.mockImplementation((gl, url, alpha, callback, key) => callback({ url }, key));
		const drawn = [];
		const gl = new Proxy(
			{ drawArrays: (mode, first, count) => drawn.push([first, count]) },
			{ get: (target, name) => (name in target ? target[name] : () => ({})) }
		);
		const info = (filename, flag, vertOffset) => ({ filename, flag, texture: filename, vertOffset, vertCount: 3 });
		Models.init(gl, {
			buffer: new Float32Array(0),
			// one texture under two placement flags and two TGA parts (MapLoader.mergeMeshes)
			infos: [info('wall.bmp', 0, 0), info('wall.bmp', 1, 3), info('leaf.tga', 0, 6), info('leaf.tga', 0, 9)]
		});

		expect(worldTexture.mock.calls.map(call => call[1])).toEqual(['wall.bmp', 'leaf.tga']);
		const fog = { use: false, exist: false, near: 0, far: 1, color: [0, 0, 0] };
		Models.render(gl, [], [], [], fog, { env: [1, 1, 1] });
		expect(drawn).toEqual([
			[0, 3],
			[3, 3],
			[6, 3],
			[9, 3]
		]);
	});
});
