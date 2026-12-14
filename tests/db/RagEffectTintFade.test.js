import { describe, expect, it, vi } from 'vitest';

// roBrowser's Entity needs the browser: only the fade's own code runs here
vi.mock('Renderer/Entity/Entity.js', () => ({ default: class {} }));
vi.mock('Renderer/EntityManager.js', () => ({ default: { add: vi.fn() } }));

const { actorFor, RAG_TICK_MS } = await import('Renderer/Effects/RagEffect/RagEffectRenderer.js');
const { fadeTint } = await import('Renderer/Effects/RagEffect/ActorLookRenderer.js');

// An effect's tint on a roBrowser entity steps back to white by 8 a tick, as
// the client's CPc::OnProcess does, from the entity's own render call.

function fakeEntity() {
	const entity = {
		position: [10, 10, 0],
		_effectTint: new Float32Array([1, 1, 1, 1]),
		effectColor: new Float32Array([1, 1, 1, 1]),
		recalculateBlendingColor() {
			this.effectColor.set(this._effectTint);
		},
		render: vi.fn()
	};
	return entity;
}

describe('RagEffect tint fade', () => {
	it('fades back to white, gives the entity its render back, and fades the next tint too', () => {
		vi.useFakeTimers();
		const entity = fakeEntity();
		const ownRender = entity.render;
		const actor = actorFor(entity);
		actor.SetColor(-1, 255, 135, 135);
		expect(entity.effectColor[1]).toBeCloseTo(135 / 255, 5);

		fadeTint(actor);
		expect(entity.render).not.toBe(ownRender);
		for (let i = 0; i < 20; i++) {
			vi.advanceTimersByTime(RAG_TICK_MS + 0.1);
			entity.render();
		}
		expect(actor.render.color >>> 0).toBe(0xffffffff);
		expect(entity.render).toBe(ownRender);
		expect(ownRender).toHaveBeenCalled();

		// a later tint fades as well
		actor.SetColor(-1, 100, -1, -1);
		fadeTint(actor);
		expect(entity.render).not.toBe(ownRender);
		vi.useRealTimers();
	});
});
