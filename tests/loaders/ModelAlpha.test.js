import { describe, it, expect, vi } from 'vitest';

// Depth state as the client sets it, recorded per draw
const depth = vi.hoisted(() => ({ writes: [] }));

vi.mock('Renderer/SpriteRenderer.js', () => ({
	default: {
		runWithDepth(test, write, _correction, fn) {
			depth.writes.push(write);
			fn();
		}
	}
}));

import {
	OPAQUE_REF,
	isAlphaTexture,
	alphaPasses,
	drawAlphaQueue,
	viewDepth,
	drawSortedAlphaQueue
} from 'Renderer/Map/ModelAlpha.js';

function fakeGl() {
	const calls = [];
	return {
		calls,
		SRC_ALPHA: 1,
		ONE_MINUS_SRC_ALPHA: 2,
		blendFunc: () => {},
		uniform1f: (where, value) => calls.push([where, value]),
		uniform1i: (where, value) => calls.push([where, value])
	};
}

const uniform = { uAlphaRef: 'ref', uAlphaBelow: 'below', uAlphaOpaque: 'opaque' };

describe('ModelAlpha (client model queues)', () => {
	it('puts TGA and PNG textures in the alpha queue, BMP and JPG in the opaque one', () => {
		expect(isAlphaTexture('data\\texture\\tree.TGA')).toBe(true);
		expect(isAlphaTexture('data\\texture\\sign.png')).toBe(true);
		expect(isAlphaTexture('data\\texture\\wall.bmp')).toBe(false);
		expect(isAlphaTexture('data\\texture\\roof.jpg')).toBe(false);
		expect(OPAQUE_REF).toBe(207);
	});

	it('two-pass maps: at or over 240 with depth, then under it without; 1 for a flagged placement', () => {
		const [first, second] = alphaPasses(true);
		expect([first.ref(0), first.below, first.depthWrite(0)]).toEqual([240, false, true]);
		expect([second.ref(0), second.below, second.depthWrite(0)]).toEqual([240, true, false]);
		expect(first.ref(1)).toBe(1);
		expect(second.skip(1)).toBe(true);
		expect(second.skip(0)).toBe(false);
	});

	it('other maps: one pass at 1, depth written only for a flagged placement', () => {
		const passes = alphaPasses(false);
		expect(passes).toHaveLength(1);
		expect(passes[0].ref(0)).toBe(1);
		expect(passes[0].depthWrite(0)).toBe(false);
		expect(passes[0].depthWrite(1)).toBe(true);
	});

	it('draws each part once per pass it takes part in', () => {
		const gl = fakeGl();
		const drawn = [];
		depth.writes.length = 0;
		drawAlphaQueue(gl, uniform, true, [{ flag: 0 }, { flag: 1 }], part => drawn.push(part.flag));
		expect(drawn).toEqual([0, 1, 0]);
		expect(depth.writes).toEqual([true, true, false]);
		// the last draw keeps what is under 240
		expect(gl.calls.slice(-3)).toEqual([
			['ref', 240],
			['below', 1],
			['opaque', 0]
		]);
	});
	it('sorts the queue far to near on each part view depth, static and animated parts together', () => {
		// a camera looking down -z from the origin: depth is -z
		const mv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
		expect(viewDepth(mv, 3, 4, -20)).toBe(20);
		const gl = fakeGl();
		const log = [];
		const owner = name => ({
			uniform,
			begin: () => log.push('begin ' + name),
			draw: part => log.push(part),
			end: () => log.push('end ' + name)
		});
		const a = owner('static');
		const b = owner('animated');
		drawSortedAlphaQueue(gl, false, [
			{ depth: 5, flag: 0, owner: a, part: 'near' },
			{ depth: 30, flag: 0, owner: b, part: 'far' },
			{ depth: 12, flag: 0, owner: a, part: 'middle' }
		]);
		expect(log).toEqual(['begin animated', 'far', 'end animated', 'begin static', 'middle', 'near', 'end static']);
	});
});
