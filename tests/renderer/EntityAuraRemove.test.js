import { describe, expect, it } from 'vitest';
import entityAura from 'Renderer/Entity/EntityAura.js';

// Entity.clean() hides the aura with no effect manager at hand (an actor leaving sight, @warp):
// remove() must use the manager the aura was loaded with instead of throwing.

function auraWithEffects() {
	const entity = { GID: 150001 };
	entityAura.call(entity);
	const manager = { removed: [], remove(...args) { this.removed.push(args); } };
	entity.aura.effects = [880, 881];
	entity.aura.effectManager = manager;
	return { entity, manager };
}

describe('Entity aura removal', () => {
	it('removes the effects through the loading manager when none is given', () => {
		const { entity, manager } = auraWithEffects();
		expect(() => entity.aura.remove()).not.toThrow();
		expect(manager.removed).toHaveLength(1);
		expect(manager.removed[0][1]).toBe(150001);
		expect(manager.removed[0][2]).toEqual([880, 881]);
		expect(entity.aura.effects).toBeNull();
		expect(entity.aura.effectManager).toBeNull();
	});

	it('does nothing when there is no aura', () => {
		const entity = { GID: 1 };
		entityAura.call(entity);
		expect(() => entity.aura.remove()).not.toThrow();
	});
});
