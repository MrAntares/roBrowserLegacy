import { describe, expect, it } from 'vitest';
import { toInt } from 'Renderer/Effects/RagEffect/ClientMath.js';

// static_cast<int>(float) as the client's x86 build does it (cvttss2si)

describe('toInt', () => {
	it('truncates toward zero', () => {
		expect([1.9, -1.9, 0, -0.5].map(toInt)).toEqual([1, -1, 0, -0]);
	});

	it("gives NaN and the infinities x86's integer indefinite, INT_MIN", () => {
		// an infinite .str texture delta (new_cross_rain_cast_bottom) indexes texture 0 through it (ClipTexture)
		expect([NaN, Infinity, -Infinity].map(toInt)).toEqual([-2147483648, -2147483648, -2147483648]);
	});
});
