import { describe, expect, it } from 'vitest';
import RagEffectRenderer, { toClientUnits } from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';

// CGameMode::LaunchDummyEffect (GameMode.cpp): EffectLists::Spawn is null for an id with no CEffect allocator, so
// the CRagEffect plays on a CDummyEffectLauncher at the cell. Side by side, Storm Gust's blizzard (EF_STORMGUST,
// launched by PlayGroundSkillEffect) was missing: it went to Spawn's map-wide fallback at the map's corner, where
// EffectManager culled it.

const rt = await import('Renderer/Effects/RagEffect/CppRuntime.js');

describe('LaunchDummyEffect', () => {
	it('launches an effect with no CEffect on a stand-in at the cell, culled by that cell', () => {
		const launched = [];
		rt.bindEngine({
			hasClientEffect: () => false,
			spawnEffect: (owner, effectId) => {
				launched.push({ effectId, owner, position: RagEffectRenderer.spawn(owner, effectId).params.Inst.position });
				return null;
			}
		});
		const cell = toClientUnits([245, 346, 2]);
		expect(rt.g_modeMgr.GetGameMode().LaunchDummyEffect(rt.vec3(cell.x, cell.y, cell.z), 89, 100, 0)).toBe(1);
		rt.bindEngine({ spawnEffect: () => null });
		expect(launched.map(entry => entry.effectId)).toEqual([89]);
		expect(launched[0].owner.render.position.x).toBe(cell.x);
		expect(launched[0].position).toEqual([245, 346, 2]);
	});
});
