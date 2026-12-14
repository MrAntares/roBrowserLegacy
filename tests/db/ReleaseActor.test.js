import { describe, expect, it } from 'vitest';
import RagEffectRenderer, { actorFor, releaseActor } from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';
import EntityManager from 'Renderer/EntityManager.js';

// ~EffectActor (EffectActor.cpp) sends AM_MASTER_DEAD to every effect the actor launched; CWorld::RemoveSkill
// deletes the CSkill right after AM_DISAPPEAR. Side by side, Magma Eruption's EF_NC_MAGMA_ERUPTION (launched on
// the unit by CSkill::OnProcess, its .str looping 9999 times) played on for minutes after the unit went.

describe('releaseActor', () => {
	it("ends the effects a unit launched on itself once the unit goes", () => {
		const entity = { position: [245, 344, 0], objecttype: 6 };
		const renderer = RagEffectRenderer.spawn(actorFor(entity), EF.EF_NC_MAGMA_ERUPTION);
		const effect = renderer.effect;
		expect(effect.state.parent).toBe(actorFor(entity));
		expect(actorFor(entity).effectList).toContain(renderer);

		releaseActor(entity);
		expect(effect.state.parent).toBe(null);
		expect(actorFor(entity).effectList).toEqual([]);
		// CRagEffect::OnProcess returns false with no parent: the master is over, though its .str loops 9999 times
	});

	it('does nothing for an entity that never had an actor', () => {
		expect(() => releaseActor({ position: [0, 0, 0] })).not.toThrow();
	});

	// CGameActor::BeginVanish only hides the actor; the client deletes it when the vanish ends, and the
	// effects that loop until their master goes (a status loop on a monster that walked off) end then
	describe('when EntityManager removes the entity for good', () => {
		const spawnOn = GID => {
			const entity = { GID, position: [100, 100, 0], objecttype: 5, ACTION: {}, clean() {} };
			EntityManager.add(entity);
			const effect = RagEffectRenderer.spawn(actorFor(entity), EF.EF_NC_MAGMA_ERUPTION).effect;
			return { entity, effect };
		};

		it('ends them on remove', () => {
			EntityManager.setEffectRelease(releaseActor);
			const { entity, effect } = spawnOn(910001);
			EntityManager.remove(910001);
			expect(effect.state.parent).toBe(null);
			expect(actorFor(entity).effectList).toEqual([]);
		});

		it('ends them when the map is freed', () => {
			EntityManager.setEffectRelease(releaseActor);
			const { effect } = spawnOn(910002);
			EntityManager.free();
			expect(effect.state.parent).toBe(null);
		});

		it('leaves an entity that never had an effect alone', () => {
			let released = 0;
			EntityManager.setEffectRelease(() => released++);
			EntityManager.add({ GID: 910003, position: [0, 0, 0], ACTION: {}, clean() {} });
			EntityManager.remove(910003);
			expect(released).toBe(0);
			EntityManager.setEffectRelease(releaseActor);
		});
	});
});
