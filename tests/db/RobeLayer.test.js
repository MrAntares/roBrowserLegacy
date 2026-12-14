import { describe, expect, it, vi } from 'vitest';

vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));

import RobeLayer from 'DB/Items/RobeLayer.js';

/**
 * A lua engine with the client's functions: robe 2 goes after the body except on action 0 frame 1,
 * robe 4 is a top layer, robe 9 a headgear
 */
function fakeVm() {
	const onTop = vi.fn((robe, sex, job, action, frame) => [!(action === 0 && frame === 1), 1]);
	const globals = {
		_New_DrawOnTop: onTop,
		DrawOnTop: () => false,
		IsTopLayer: robe => robe === 4,
		TB_Layer_Priority: { IsHelmRobe: robe => robe === 9 }
	};
	return { onTop, global: { get: name => globals[name] } };
}

describe('Robe layer', () => {
	it('has no answer before the lua is loaded', () => {
		expect(RobeLayer.placement(2, 1, 4002, 0, 0, false)).toBe(null);
		expect(RobeLayer.placement(0, 1, 4002, 0, 0, false)).toBe('none');
	});

	it('draws the robe first, after the body or last, as the client lua says', () => {
		RobeLayer.bind(fakeVm(), true);

		expect(RobeLayer.placement(2, 1, 4002, 0, 0, false)).toBe('afterBody');
		expect(RobeLayer.placement(2, 1, 4002, 0, 1, false)).toBe('first');
		expect(RobeLayer.placement(4, 1, 4002, 0, 0, false)).toBe('last');
		expect(RobeLayer.placement(4, 1, 4002, 0, 1, false)).toBe('first');
	});

	it('never draws a headgear robe, nor a robe on the dead', () => {
		RobeLayer.bind(fakeVm(), true);

		expect(RobeLayer.placement(9, 1, 4002, 0, 0, false)).toBe('none');
		expect(RobeLayer.placement(2, 1, 4002, 0, 0, true)).toBe('none');
	});

	it('asks the lua once for each robe, sex, job, action and frame', () => {
		const vm = fakeVm();
		RobeLayer.bind(vm, true);

		RobeLayer.drawOnTop(2, 0, 7, 3, 1);
		RobeLayer.drawOnTop(2, 0, 7, 3, 1);
		RobeLayer.drawOnTop(2, 0, 7, 3, 2);

		expect(vm.onTop).toHaveBeenCalledTimes(2);
		expect(vm.onTop).toHaveBeenCalledWith(2, 0, 7, 3, 1);
	});

	it('uses the old DrawOnTop without the _New_ files', () => {
		RobeLayer.bind(fakeVm(), false);

		expect(RobeLayer.placement(2, 1, 4002, 0, 0, false)).toBe('first');
	});

	it('forgets the lua on reset: no placement, the caller guesses', () => {
		RobeLayer.bind(fakeVm(), true);
		expect(RobeLayer.placement(4, 1, 4002, 0, 0, false)).toBe('last');
		RobeLayer.reset();
		expect(RobeLayer.placement(4, 1, 4002, 0, 0, false)).toBeNull();
		expect(RobeLayer.isHelmRobe(9)).toBe(false);
	});
});
