import { beforeEach, describe, expect, it, vi } from 'vitest';

// A teleport within the map frees every effect (EffectManager.free); the client keeps its world's effects,
// so the map's makers launch theirs again (Map/Effects.js relaunch).

const added = [];
vi.mock('Renderer/EffectManager.js', () => ({ default: { add: effect => added.push(effect), remove: () => {} } }));
vi.mock('Renderer/MapRenderer.js', () => ({ default: {} }));
vi.mock('Core/Client.js', () => ({ default: { loadFile: () => {} } }));
vi.mock('Renderer/Effects/RagEffect/RagEffectEngine.js', () => ({ bindRagEffects: () => {} }));
vi.mock('Renderer/Effects/RagEffect/RagEffectRenderer.js', () => ({
	RAG_TICK_MS: 1000 / 60,
	toClientUnits: position => ({ x: (position[0] + 0.5) * 5, y: -position[2] * 5, z: (position[1] + 0.5) * 5 }),
	default: class {
		constructor(Params) {
			this.Params = Params;
			this.needCleanUp = false;
		}
	}
}));

const { default: Effects } = await import('Renderer/Map/Effects.js');

/** a glow's record: it lasts for good, and its maker waits 9999999 ticks to launch the next */
function glow(name, cell) {
	return { name, id: 701, pos: [cell[0], cell[1], 0], delay: 99999990, param: [10, 0, 0, 0] };
}

/** a frame a second after the last (a maker's first frame is one tick, the others catch up 30) */
let now = 0;
function frame(cell) {
	now += 1000;
	Effects.spam([cell[0], cell[1], 0], now);
}

describe('the map effects through a teleport within the map', () => {
	beforeEach(() => {
		Effects.free();
		added.length = 0;
	});

	it('launches again the effects that were alive', () => {
		Effects.add(glow('near', [100, 100]));
		Effects.add(glow('far', [300, 300]));
		frame([100, 100]);
		frame([100, 100]);
		expect(added.map(effect => effect.Params.Init.ownerAID)).toEqual(['near']);

		Effects.relaunch();
		frame([100, 100]);
		expect(added.map(effect => effect.Params.Init.ownerAID)).toEqual(['near', 'near']);
		frame([100, 100]);
		expect(added).toHaveLength(2);
	});

	it('leaves alone the effects that were over, and those never launched', () => {
		Effects.add(glow('near', [100, 100]));
		Effects.add(glow('far', [300, 300]));
		frame([100, 100]);
		frame([100, 100]);
		added[0].needCleanUp = true;
		Effects.relaunch();
		frame([100, 100]);
		expect(added).toHaveLength(1);
	});

	it('launches them when the player comes near, if the teleport took the player away', () => {
		Effects.add(glow('near', [100, 100]));
		frame([100, 100]);
		frame([100, 100]);
		Effects.relaunch();
		frame([200, 200]);
		expect(added).toHaveLength(1);
		frame([102, 100]);
		expect(added).toHaveLength(2);
	});
});
