import { describe, expect, it, vi } from 'vitest';

// the DB Lua VM: hatEffectTable has 5 and 7, GetHatEfPosX answers 12
const ran = [];
const fakeLua = {
	ctx: {},
	mountFile: () => {},
	unmountFile: () => {},
	doFile: name => {
		ran.push(name);
		return Promise.resolve();
	},
	doStringSync(code) {
		if (code.includes('pairs(hatEffectTable')) {
			return '5,7';
		}
		if (code.includes('GetHatEfPosX(')) {
			fakeLua.calls++;
			return true;
		}
		if (code.includes('__hatScriptResults[1]')) {
			return 12;
		}
		return false;
	},
	calls: 0
};
vi.mock('DB/Loaders/LuaRuntime.js', () => ({ lua: fakeLua }));
vi.mock('Core/Client.js', () => ({
	default: { loadFile: (path, onload) => setTimeout(() => onload(new ArrayBuffer(1)), 0) }
}));

const { callHatScript, isHatEffect, loadHatEffectInfo, whenHatScriptLoaded } = await import(
	'DB/Effects/HatEffectLoader.js'
);

describe('HatEffectLoader', () => {
	it('answers nothing, and holds callbacks, until hateffectinfo/ is loaded', async () => {
		expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toBe(null);
		const order = [];
		whenHatScriptLoaded(() => order.push('waited'));
		expect(order).toEqual([]);

		await new Promise(resolve => loadHatEffectInfo('lua files/', () => resolve(order.push('onEnd'))));
		// in the client's order, and the waiting callbacks before onEnd
		expect(ran).toEqual(['hateffectids.lub', 'hateffectinfo.lub', 'footprinteffectinfo.lub', 'hateffect_f.lub']);
		expect(order).toEqual(['waited', 'onEnd']);

		whenHatScriptLoaded(() => order.push('now'));
		expect(order).toEqual(['waited', 'onEnd', 'now']);
	});

	it('knows hatEffectTable\'s keys', () => {
		expect([isHatEffect(5), isHatEffect(7), isHatEffect(6)]).toEqual([true, true, false]);
	});

	it('asks Lua once per call, however often the hat effect asks it', () => {
		const first = callHatScript('GetHatEfPosX', 'd>l', [5]);
		expect(first).toEqual([12]);
		for (let frame = 0; frame < 100; frame++) {
			expect(callHatScript('GetHatEfPosX', 'd>l', [5])).toBe(first);
		}
		expect(fakeLua.calls).toBe(1);
		callHatScript('GetHatEfPosX', 'd>l', [7]);
		expect(fakeLua.calls).toBe(2);
	});

	it('answers none of the functions it does not know', () => {
		expect(callHatScript('os.exit', 'd>d', [0])).toBe(null);
	});
});
