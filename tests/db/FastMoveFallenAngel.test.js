import { afterEach, describe, expect, it, vi } from 'vitest';
import * as rt from 'Renderer/Effects/RagEffect/CppRuntime.js';
import { EF } from 'Renderer/Effects/RagEffect/RagEffectData.js';

// roBrowser's Entity needs the browser: only the actor's own code runs here
vi.mock('Renderer/Entity/Entity.js', () => ({ default: class {} }));
vi.mock('Renderer/EntityManager.js', () => ({ default: { add: vi.fn() } }));

const { actorFor, fastMoveEffects } = await import('Renderer/Effects/RagEffect/RagEffectRenderer.js');

// CGameActor::SendMsg(AM_FASTMOVE) (GameObject.cpp), from ZC_FASTMOVE: a player's Fallen Angel
// (CFallenAngelEffect::SetPosition) follows it to the centre of the cell it snaps to, at its height before the move.

afterEach(() => vi.restoreAllMocks());

function entity(job, GID = 150001) {
	return { GID, job, objecttype: 0, position: [10, 20, 0], effectColor: new Float32Array(4), _effectTint: new Float32Array(4) };
}

/** g_effectMgr.Find: the Fallen Angel on the account, a spy in its place */
function fallenAngelOn(accountId) {
	const effect = { SetPosition: vi.fn() };
	const find = vi.spyOn(rt.g_effectMgr, 'Find').mockImplementation((id, effectId) =>
		id === accountId && effectId === EF.EF_FALLEN_ANGEL ? effect : null
	);
	return { effect, find };
}

describe('fastMoveEffects', () => {
	it("moves a player's Fallen Angel to the cell's centre, at the actor's height", () => {
		const player = entity(4);
		// the height the actor has from its entity (its cell's altitude)
		player.position[2] = 3;
		const height = actorFor(player).render.position.y;
		expect(height).not.toBe(0);
		const { effect } = fallenAngelOn(150001);
		fastMoveEffects(player, 31, 47);
		expect(effect.SetPosition).toHaveBeenCalledTimes(1);
		const [at] = effect.SetPosition.mock.calls[0];
		expect([at.x, at.y, at.z]).toEqual([rt.CellCenterX(31), height, rt.CellCenterZ(47)]);
		expect(rt.CellCenterX(31)).not.toBe(rt.CellCenterZ(47));
	});

	it('leaves anything not a player job, and a player with no Fallen Angel', () => {
		const monster = entity(1002, 150002);
		const { effect, find } = fallenAngelOn(150002);
		fastMoveEffects(monster, 3, 4);
		expect(find).not.toHaveBeenCalled();
		expect(effect.SetPosition).not.toHaveBeenCalled();

		const other = entity(4, 150003);
		fastMoveEffects(other, 3, 4);
		expect(find).toHaveBeenCalledWith(150003, EF.EF_FALLEN_ANGEL);
		expect(effect.SetPosition).not.toHaveBeenCalled();
	});
});
