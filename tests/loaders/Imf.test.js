import { describe, expect, it } from 'vitest';

import Imf, { getLayer } from 'Loaders/Imf.js';
import { LAYER, frameLayerOrder, imfPath, layerOrder } from 'Renderer/Entity/EntityLayerOrder.js';

/**
 * A two layer .imf with two actions: action 0 keeps the body under the head, action 1 swaps them
 * on its second frame
 */
function buildImf(version = 1.01) {
	const bytes = [];
	const view = new DataView(new ArrayBuffer(4));
	const i32 = value => {
		view.setInt32(0, value, true);
		bytes.push(...new Uint8Array(view.buffer));
	};
	view.setFloat32(0, version, true);
	bytes.push(...new Uint8Array(view.buffer));
	i32(0); // checksum
	i32(1); // max layer

	// priority of [body, head] for each action and frame
	const priorities = [
		[[1], [1, 0]],
		[[0], [0, 1]]
	];
	for (let layer = 0; layer < 2; ++layer) {
		i32(2);
		for (let action = 0; action < 2; ++action) {
			const frames = priorities[layer][action];
			i32(frames.length);
			frames.forEach((priority, motion) => {
				i32(priority);
				i32(motion + 10); // cx
				i32(-motion); // cy
			});
		}
	}
	return new Uint8Array(bytes).buffer;
}

describe('IMF', () => {
	it('reads the priority and point of each layer, action and frame', () => {
		const imf = new Imf(buildImf());

		expect(imf.layers.length).toBe(2);
		expect(Array.from(imf.layers[0][1])).toEqual([1, 0]);
		expect(Array.from(imf.points[0][1])).toEqual([10, 0, 11, -1]);
	});

	it('finds the layer with a priority, -1 out of the frames', () => {
		const imf = new Imf(buildImf());

		expect(getLayer(imf, 1, 0, 0)).toBe(0);
		expect(getLayer(imf, 0, 0, 0)).toBe(1);
		expect(getLayer(imf, 1, 1, 1)).toBe(1);
		expect(getLayer(imf, 0, 1, 1)).toBe(0);
		expect(getLayer(imf, 1, 0, 1)).toBe(-1);
		expect(getLayer(imf, 1, 2, 0)).toBe(-1);
	});

	it('keeps working on the plain copy a worker sends back', () => {
		const imf = structuredClone(new Imf(buildImf()));

		expect(getLayer(imf, 0, 1, 1)).toBe(0);
	});

	it('takes version 1.01 as a float, refuses older', () => {
		expect(() => new Imf(buildImf(1.01))).not.toThrow();
		expect(() => new Imf(buildImf(1.0))).toThrow();
	});
});

describe('Layer order', () => {
	const { BODY, HEAD, ACCESSORY, ACCESSORY2, ACCESSORY3, WEAPON, WEAPON_EFFECT, SHIELD, ROBE } = LAYER;

	it('draws the body, head, middle, top and bottom hats, then the weapon and shield', () => {
		expect(layerOrder(false, BODY, HEAD)).toEqual([
			BODY,
			HEAD,
			ACCESSORY3,
			ACCESSORY2,
			ACCESSORY,
			ROBE,
			WEAPON,
			WEAPON_EFFECT,
			SHIELD
		]);
	});

	it('puts the shield first looking back', () => {
		expect(layerOrder(true, BODY, HEAD)[0]).toBe(SHIELD);
		expect(layerOrder(true, BODY, HEAD).at(-1)).toBe(WEAPON_EFFECT);
	});

	it('with the head under the body, draws the middle hat in the body place and the body next', () => {
		expect(layerOrder(false, HEAD, BODY)).toEqual([
			HEAD,
			ACCESSORY3,
			BODY,
			ACCESSORY2,
			ACCESSORY,
			ROBE,
			WEAPON,
			WEAPON_EFFECT,
			SHIELD
		]);
	});

	it('follows the .imf frame by frame, and the usual order without one', () => {
		const imf = new Imf(buildImf());

		expect(frameLayerOrder(imf, false, 1, 0).slice(0, 3)).toEqual([BODY, HEAD, ACCESSORY3]);
		expect(frameLayerOrder(imf, false, 1, 1).slice(0, 3)).toEqual([HEAD, ACCESSORY3, BODY]);
		expect(frameLayerOrder(null, false, 1, 1).slice(0, 2)).toEqual([BODY, HEAD]);
		expect(frameLayerOrder(imf, false, 5, 0).slice(0, 2)).toEqual([BODY, HEAD]);
	});

	it('names the .imf after the job and sex, jobs above 3950 at job - 3950', () => {
		expect(imfPath(7, 1)).toBe('data/imf/\xB1\xE2\xBB\xE7_\xB3\xB2.imf');
		expect(imfPath(3950 + 7, 0)).toBe('data/imf/\xB1\xE2\xBB\xE7_\xBF\xA9.imf');
		expect(imfPath(99999, 1)).toBe('data/imf/\xC3\xCA\xBA\xB8\xC0\xDA_\xB3\xB2.imf');
	});
});
