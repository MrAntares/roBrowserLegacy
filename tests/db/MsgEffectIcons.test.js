import { describe, expect, it } from 'vitest';
import { createEffectActor } from 'Renderer/Effects/RagEffect/RagEffectRenderer.js';

// CGameActor::SendMsg(AM_MAKE_LASSITUDE_EFFECT / AM_MAKE_MISFORTUNE_EFFECT / AM_MAKE_DEEPSILENCE_EFFECT)
// (GameObject.cpp): the looping emotion.spr icon over the head (CGameMode::SpawnMsgEffect)

function fakeEntity() {
	const list = new Map();
	return {
		list,
		attachments: {
			add(attachment) {
				list.set(attachment.uid, attachment);
			},
			remove(uid) {
				list.delete(uid);
			}
		}
	};
}

describe('MsgEffect status icons', () => {
	it('puts the emotion icon of each handicap state on and takes it off', () => {
		const entity = fakeEntity();
		const actor = createEffectActor();
		actor.entity = entity;
		actor.SendMsg(null, 152, 0, 0, 0, 0, 0, 0); // Lassitude
		actor.SendMsg(null, 154, 0, 0, 0, 0, 0, 0); // Misfortune
		actor.SendMsg(null, 156, 0, 0, 0, 0, 0, 0); // Deep Silence / Swooning
		expect([...entity.list.values()].map(a => [a.file, a.frame, a.repeat])).toEqual([
			['emotion', 5, true],
			['emotion', 28, true],
			['emotion', 10, true]
		]);
		actor.SendMsg(null, 153, 0, 0, 0, 0, 0, 0);
		actor.SendMsg(null, 157, 0, 0, 0, 0, 0, 0);
		expect([...entity.list.values()].map(a => a.frame)).toEqual([28]);
	});

	it("draws Deep Sleep's sleep icon in roBrowser's sleep slot", () => {
		const entity = fakeEntity();
		const actor = createEffectActor();
		actor.entity = entity;
		actor.SendMsg(null, 69, 0, 0, 0, 0, 0, 0); // AM_MAKE_SLEEP_EFFECT
		expect(entity.list.get('status-sleep')).toMatchObject({ file: 'status-sleep', frame: 0, repeat: true });
		actor.SendMsg(null, 70, 0, 0, 0, 0, 0, 0);
		expect(entity.list.size).toBe(0);
	});
});
