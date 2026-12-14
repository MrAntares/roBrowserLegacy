/**
 * Renderer/Effects/Rag/ActorCopies.js
 *
 * Effects that leave copies of the character in the world: afterimages as it moves (EF_MAKEBLUR, CBlurPC), the
 * Ninja's mirror images, pale and light (EF_BUNSINJYUTSU, EF_BUNSINJYUTSU2), and hallucinations: still copies
 * (EF_MAKEHALLU, CHalluPC, or CHalluNPC for a monster), a trail of them (EF_MAKEHALLU2, CHalluPC2) and a feint's one
 * (EF_MAKEFEINT): 6 ids, CRagEffect's SpawnBlurAfterimage, SpawnPaleBlur, SpawnLightBlur, SpawnActorHallucination,
 * SpawnHallucinationTrail and SpawnHallucinationOnce, drawing nothing themselves.
 *
 * Written for roBrowser to do what the official client does. tests/renderer/ActorCopiesDiff.test.js checks every id
 * against the reference port of its CRagEffect case, tick by tick: the copies made (their kind, colour and fade) and
 * the character's colour.
 *
 * What it does: the effect's position holds a colour (red, green and blue). Each tick it colours the character (the
 * trail does not), and every so many ticks it makes a copy, coloured too (BM_RGB; the trail's are not), and puts it in
 * the world: the afterimages every 5 (every tick if the effect lasts 30; not while the character stands, sits, is
 * dead, or in actions 11 and 13), the pale mirror images every 20 and the light ones every 10 (their own colours),
 * the still hallucinations every 20 (every tick if the effect lasts 41), the trail every 5 (every tick if it lasts
 * 30), the feint's once. When the character already has a tint, the character and the copies are coloured halfway
 * between it and the effect's colour instead (the mirror images excepted). The afterimages' colour -1 makes no
 * copies but flushes the character red now and then (one tick in 14, at random), -2 yellows it. The count starts
 * again at its 9998th tick.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint32 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

const BLUR = 'blur';
const PALE = 'pale';
const LIGHT = 'light';
const STILL = 'still';
const TRAIL = 'trail';
const FEINT = 'feint';

/** each id: its copies; the mirror images' colour and ticks between copies */
export const ACTOR_COPIES = new Map([
	[EF.EF_MAKEBLUR, { kind: BLUR }],
	[EF.EF_BUNSINJYUTSU, { kind: PALE, color: [155, 155, 255], every: 20 }],
	[EF.EF_BUNSINJYUTSU2, { kind: LIGHT, color: [225, 225, 255], every: 10 }],
	[EF.EF_MAKEHALLU, { kind: STILL }],
	[EF.EF_MAKEHALLU2, { kind: TRAIL }],
	[EF.EF_MAKEFEINT, { kind: FEINT }]
]);

/** the character's actions the afterimages skip: standing, sitting, dead, and 11 and 13 */
const STILL_ACTIONS = new Set([0, 6, 10, 11, 13]);

/** the master: colours the character and makes its copies */
export class ActorCopiesEffect extends Effect {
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
		const copies = ACTOR_COPIES.get(this.state.type);
		if (copies.color) {
			this.mirror(copies);
		} else if (actor.render.savedTintChannels.alpha !== 0) {
			this.blend(copies.kind);
		} else {
			this.color(copies.kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** the count starts again at its 9998th tick */
	wrap() {
		if (this.state.stateCnt === 9998) {
			this.state.stateCnt = 0;
		}
	}

	/** the mirror images: their own colour, a copy every so many ticks */
	mirror({ color: [red, green, blue], every }) {
		const at = this.render.position;
		at.x = red;
		at.z = blue;
		at.y = green;
		this.state.parent.SetColor(-1, red, green, blue);
		this.wrap();
		if (this.state.stateCnt % every === 0) {
			this.place(this.colored('CBlurPC'));
		}
	}

	/** with a tint already: the character and the copies halfway between it and the effect's colour */
	blend(kind) {
		const actor = this.state.parent;
		this.tint(actor);
		this.wrap();
		const tick = this.state.stateCnt;
		const every = { [BLUR]: 5, [STILL]: 20, [TRAIL]: 5, [FEINT]: 0 }[kind];
		if (every ? tick % every !== 0 : tick !== 0) {
			return;
		}
		// (the feint's is a player's, whatever the character)
		const name = { [BLUR]: 'CBlurPC', [TRAIL]: 'CHalluPC2', [FEINT]: 'CHalluPC' }[kind] || this.hallucination();
		const copy = rt.newObject(name, actor);
		this.tint(copy);
		this.place(copy);
	}

	tint(target) {
		const tint = this.state.parent.render.targetTintChannels;
		const at = this.render.position;
		target.SetColor(
			-1,
			toInt(f(tint.red + at.x)) >> 1,
			toInt(f(tint.green + at.y)) >> 1,
			toInt(f(tint.blue + at.z)) >> 1
		);
	}

	/** without one: the effect's colour */
	color(kind) {
		const actor = this.state.parent;
		const at = this.render.position;
		if (kind !== TRAIL) {
			actor.SetColor(-1, toInt(at.x), toInt(at.y), toInt(at.z));
		}
		this.wrap();
		const tick = this.state.stateCnt;
		const duration = this.state.duration;
		if (kind === BLUR) {
			if (at.x === -1) {
				const green = rt.rand() % 14 <= 0 ? 250 : 200;
				actor.SetColor(-1, 250, green, green);
			} else if (at.x === -2) {
				actor.SetColor(-1, 250, 250, 200);
			} else if (duration === 30) {
				this.place(this.colored('CBlurPC'));
			} else if (tick % 5 === 0 && !STILL_ACTIONS.has(toUint32(actor.render.state))) {
				this.place(this.colored('CBlurPC'));
			}
		} else if (kind === TRAIL) {
			if (duration === 30 || tick % 5 === 0) {
				this.place(rt.newObject('CHalluPC2', actor));
			}
		} else if (kind === STILL) {
			if (duration === 41 || tick % 20 === 0) {
				this.place(this.colored(this.hallucination()));
			}
		} else if (tick === 0) {
			this.place(this.colored('CHalluPC'));
		}
	}

	/** a monster's hallucination draws nothing */
	hallucination() {
		const actor = this.state.parent;
		return rt.g_session.IsPlayerJob(actor.GetEffectiveJob(-1)) ? 'CHalluPC' : 'CHalluNPC';
	}

	/** a copy of the character, sent the effect's colour */
	colored(name) {
		const copy = rt.newObject(name, this.state.parent);
		const at = this.render.position;
		copy.SendMsg(this, 0, toInt(at.x), toInt(at.y), toInt(at.z), 0, 0, 0);
		return copy;
	}

	place(copy) {
		rt.g_modeMgr.GetGameMode().scene.objects.push(copy);
	}
}

for (const id of ACTOR_COPIES.keys()) {
	registerRagEffect(id, ActorCopiesEffect);
}
