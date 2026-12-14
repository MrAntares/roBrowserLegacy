import { afterEach, describe, expect, it } from 'vitest';
import { CSpriteParticle } from 'Renderer/Effects/RagEffect/ClientEffect.js';
import { createEffectActor } from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';
import * as rt from 'Renderer/Effects/RagEffect/CppRuntime.js';

// CSpriteParticle::ScaleByActorFadePulse (SpriteParticle.cpp): the particle hands its actor the scale itself, a
// float&, for CRenderObject::ScaleByFadePulse to shrink in place while the actor pulses (render flag 0x10). The
// runtime passed scale.v, a number: on a pulsing actor the actor's write to it threw, and the sprite effect with it.

const saved = [];
afterEach(() => {
	for (const [object, key, descriptor] of saved.reverse()) {
		if (descriptor) {
			Object.defineProperty(object, key, descriptor);
		} else {
			delete object[key];
		}
	}
	saved.length = 0;
});

function withActor(actor) {
	const scene = rt.g_modeMgr.GetGameMode().scene;
	const key = 'GetGameActorByAidIncludeMe';
	saved.push([scene, key, Object.getOwnPropertyDescriptor(scene, key)]);
	Object.defineProperty(scene, key, {
		value: id => (id === 77 ? actor : null),
		configurable: true,
		writable: true
	});
}

describe('CSpriteParticle::ScaleByActorFadePulse', () => {
	it("shrinks the particle's scale in place with its pulsing actor", () => {
		const actor = createEffectActor();
		actor.render.flags = 0x10;
		actor.render.shrinkPhase = 46; // past the pulse: half
		withActor(actor);
		const particle = Object.create(CSpriteParticle.prototype);
		particle.actorId = 77;
		const scale = { v: 3 };
		particle.ScaleByActorFadePulse(scale);
		expect(scale.v).toBe(Math.fround(3 * rt.g_depthAverageHalf));
	});

	it('leaves it when the actor does not pulse, or is gone', () => {
		const actor = createEffectActor();
		actor.render.flags = 0;
		withActor(actor);
		const particle = Object.create(CSpriteParticle.prototype);
		const scale = { v: 3 };
		particle.actorId = 77;
		particle.ScaleByActorFadePulse(scale);
		particle.actorId = 78;
		particle.ScaleByActorFadePulse(scale);
		expect(scale.v).toBe(3);
	});
});
