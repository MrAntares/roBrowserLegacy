import { afterEach, describe, expect, it } from 'vitest';
import { bindEngine, g_modeMgr, vec3 } from 'Renderer/Effects/RagEffect/CppRuntime.js';
import MapEmitter from 'Renderer/Effects/Emitter/MapEmitter.js';

// A map effect is spawned on no actor (aid 0). The Map Viewer has no session (account id 0) and its
// camera spot is an entity with id 0: aid 0 must still find no actor, or every map effect follows it.

const spot = { render: { position: vec3(782.5, 1, 982.5), accountId: 0 } };
const mapViewer = { accountId: 0, player: spot, actorByAid: aid => (aid === 0 ? spot : null) };

afterEach(() => {
	bindEngine({ accountId: 0, player: null, actorByAid: () => null });
});

describe('Map effect owner', () => {
	it('finds no actor for aid 0 in the Map Viewer', () => {
		bindEngine(mapViewer);
		const scene = g_modeMgr.GetGameMode().scene;
		expect(scene.GetGameActorByAidIncludeMe(0)).toBeNull();
		expect(scene.GetGameActorByAID(0)).toBeNull();
		expect(scene.GetItemByAID(0)).toBeNull();
	});

	it('still finds the player by its own account id, and others by theirs', () => {
		const other = { render: { position: vec3(), accountId: 7 } };
		bindEngine({ accountId: 2000003, player: spot, actorByAid: aid => (aid === 7 ? other : null) });
		const scene = g_modeMgr.GetGameMode().scene;
		expect(scene.GetGameActorByAidIncludeMe(2000003)).toBe(spot);
		expect(scene.GetGameActorByAidIncludeMe(7)).toBe(other);
		expect(scene.GetGameActorByAID(7)).toBe(other);
	});

	it('keeps an emitter on its map point in the Map Viewer', () => {
		bindEngine(mapViewer);
		const emitter = new MapEmitter();
		try {
			emitter.positionVector = vec3(792, -7, 1011.5);
			for (let tick = 0; tick < 60; ++tick) {
				emitter.Update(0);
			}
			expect([...emitter.position]).toEqual([792, -7, 1011.5]);
		} finally {
			emitter.Close();
		}
	});
});
