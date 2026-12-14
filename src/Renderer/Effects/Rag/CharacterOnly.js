/**
 * Renderer/Effects/Rag/CharacterOnly.js
 *
 * Effects that draw nothing of their own: the Assassin's Cloaking (EF_CLOAKING, EF_CLOAKING2: the character see-through;
 * EF_CLOAKING3: see-through and black, as it ends) and the Frost Joke and Scream lines (EF_TALK_FROSTJOKE,
 * EF_TALK_SCREAM: a message to the game), 5 ids (CRagEffect's AssassinCloaking, AssassinCloakingClear and
 * NotifyGameMode).
 *
 * Written for roBrowser to do what the official client does. tests/renderer/CharacterOnlyDiff.test.js checks every id
 * against the reference port of its CRagEffect case, tick by tick: its sounds, the game messages and the character's
 * colour and flags.
 *
 * What each does: the cloakings play the cloaking sound on their first tick, from where the effect was put, and set
 * the character's alpha to 50 every tick (EF_CLOAKING3 its colour to black too); the lines send the game message 165
 * (1 for Frost Joke, 0 for Scream) on their first tick. No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';

const f = Math.fround;

const CLOAKING = 'effect\\assasin_cloaking.wav';

/** the game message the lines send (a chat line about the skill) */
const TALK = 165;

/** each id: cloak (the character's colour each tick, -1 for a channel left alone) or talk (the message's value) */
export const CHARACTER_ONLY = new Map([
	[EF.EF_CLOAKING, { cloak: [50, -1, -1, -1] }],
	[EF.EF_CLOAKING2, { cloak: [50, -1, -1, -1] }],
	[EF.EF_CLOAKING3, { cloak: [50, 0, 0, 0] }],
	[EF.EF_TALK_FROSTJOKE, { talk: 1 }],
	[EF.EF_TALK_SCREAM, { talk: 0 }]
]);

export class CharacterOnlyEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const effect = CHARACTER_ONLY.get(this.state.type);
		const first = this.state.stateCnt === 0;
		if (effect.cloak) {
			if (first) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				const at = this.render.position;
				rt.g_soundMgr.PlayWave(CLOAKING, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			}
			actor.SetColor(...effect.cloak);
			this.render.shadowVisible = 0;
		} else if (first) {
			rt.g_modeMgr.currentMode.SendMsg(TALK, effect.talk, 0, 0, 0);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of CHARACTER_ONLY.keys()) {
	registerRagEffect(id, CharacterOnlyEffect);
}
