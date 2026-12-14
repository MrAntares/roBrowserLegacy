/**
 * Renderer/Effects/Rag/SuperAngel.js
 *
 * An angel rising off a character: the Super Novice's (EF_ANGEL2: the angel, its wings and two halos of light) and
 * the hanbok angel (EF_ANGEL3: the angel and its wings), 2 ids (CRagEffect's SuperAngel, its PP_SUPERANGEL primitives
 * moved by PrimSuperAngel and drawn by RenderSegmentSprites2, and two sets of PP_SLASH1 slashes, LevelSlash's).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SuperAngelDiff.test.js checks every
 * id against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: each sprite starts 40 above the character (the hanbok angel's 30) and rises 0.1 a tick, on the
 * character; it brightens for its first 49 ticks and from its 31st steps through its frames (to frame 29, a frame
 * every 3 ticks; the hanbok angel's to 15, every 4), then fades. The wings come again every 3 ticks to tick 18,
 * fainter each time (to 40 less the tick, 1 a tick); the hanbok angel's first wings stay unseen. At ticks 65 and 66
 * the angel leaves four blue slashes each (effect\ring_blue.tga), turned 45 degrees apart.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite } from './SpriteEffect.js';
import { LevelSlashes } from './LevelSlash.js';

const f = Math.fround;

const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';
const ANGEL = `${EFFECT}\xc3\xb5\xbb\xe7`;
const HANBOK = `${EFFECT}\xc7\xd1\xba\xb9\xc3\xb5\xbb\xe7`;

/** each sprite kind (the client's type): its sprite, how far above the character, its render flags */
export const ANGELS = new Map([
	[0, { sprite: ANGEL, lift: 40, renderFlag: 1 | 4 }],
	[1, { sprite: `${ANGEL}\xb3\xaf\xb0\xb3`, lift: 40, renderFlag: 1 | 4 }],
	[2, { sprite: `${EFFECT}\xb1\xea\xc5\xd01`, lift: 40, renderFlag: 1 | 4 }],
	[3, { sprite: `${EFFECT}\xb1\xea\xc5\xd02`, lift: 40, renderFlag: 1 | 4 }],
	[10, { sprite: HANBOK, lift: 30, renderFlag: 1 | 512 }],
	[11, { sprite: `${HANBOK}(\xb3\xaf\xb0\xb3)`, lift: 30, renderFlag: 1 | 4 }]
]);

/** the kinds of each id, in the order the client makes them */
export const SUPER_ANGELS = new Map([
	[EF.EF_ANGEL2, [0, 1, 2, 3]],
	[EF.EF_ANGEL3, [11, 10]]
]);

/** the wings, which come again */
const WINGS = new Set([1, 11]);

/** the angels, which leave the slashes */
const ANGEL_KINDS = new Set([0, 10]);

/** one sprite */
export class Angel extends EffectSprite {
	/**
	 * @param {number} type of ANGELS
	 * @param {number} late the master's tick when it came
	 * @param {object} at where the character is
	 */
	rise(type, late, at) {
		const s = this.state;
		const kind = ANGELS.get(type);
		this.type = type;
		this.late = late;
		this.age = 0;
		this.at = vec3(at.x, f(at.y - kind.lift), at.z);
		s.size = 1;
		s.alpha = 0;
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetActionName(`${kind.sprite}.act`);
		s.renderFlag = kind.renderFlag;
		this.SetAction(0, 16, 1);
		s.repeatAnim = 1;
		this.render.previousAnimation = 0;
		// what it is drawn with until its first tick
		this.shown = { position: { ...this.render.position }, scale: s.size, color: this.colorOf(s.alpha) };
	}

	onProcess() {
		const s = this.state;
		if (!s.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const type = this.type;
		const age = ++this.age;
		this.at.y = f(this.at.y - f(0.1));
		if (age < 50) {
			this.brighten();
		}
		if (age > 30) {
			const hanbok = type === 10 || type === 11;
			if (age % (hanbok ? 4 : 3) === 0) {
				++this.render.curMotion;
			}
			this.render.curMotion = Math.min(this.render.curMotion, hanbok ? 15 : 29);
		}
		const [after, by] = this.fading();
		if (age > after) {
			s.alpha = Math.max(0, f(s.alpha - by));
		}
		const position = this.render.position;
		position.x = this.at.x;
		position.y = this.at.y;
		position.z = this.at.z;
		this.shown = { position: { ...position }, scale: s.size, color: this.colorOf(s.alpha) };
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** its first 49 ticks */
	brighten() {
		const s = this.state;
		const type = this.type;
		if (this.late !== 0) {
			if (s.alpha < 40 - this.late) {
				s.alpha = f(s.alpha + 1);
			}
		} else if (type === 1) {
			if (s.alpha < 200) {
				s.alpha = f(s.alpha + 5);
			}
		} else if (type === 10) {
			if (s.alpha < 255) {
				s.alpha = f(s.alpha + 10);
			}
			s.alpha = Math.min(s.alpha, 255);
		} else if (type === 11) {
			s.alpha = 0;
		} else if (type >= 2) {
			if (this.age < 30 && s.alpha < 150) {
				s.alpha = f(s.alpha + 5);
			}
		} else if (s.alpha < 245) {
			s.alpha = f(s.alpha + 5);
		}
	}

	/** @return {Array<number>} after which tick it fades, and by how much a tick */
	fading() {
		const type = this.type;
		if (type === 0) {
			return [100, 4];
		}
		if (type === 2) {
			return [30, 3];
		}
		if (type === 3) {
			return [60, 3];
		}
		if (type === 10) {
			return [100, 6];
		}
		return this.late !== 0 ? [75, 3] : [75, 6];
	}

	fade() {}
}

/** the master: on its character; the sprites at its first tick (the wings again every 3 to 18), the slashes at 65, 66 */
export class SuperAngelEffect extends Effect {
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
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		const tick = this.state.stateCnt;
		for (const type of SUPER_ANGELS.get(this.state.type)) {
			if (tick === 0 || (tick <= 18 && WINGS.has(type) && tick % 3 === 0)) {
				const angel = this.LaunchEffectPrim(PP.PP_SUPERANGEL, vec3(0, 0, 0), Angel);
				this.state.currentPrimitive = angel;
				angel.state.duration = this.state.duration;
				angel.rise(type, tick, position);
			}
			if (ANGEL_KINDS.has(type) && (tick === 65 || tick === 66)) {
				const slashes = this.LaunchEffectPrim(PP.PP_SLASH1, vec3(0, 0, 0), LevelSlashes);
				this.state.currentPrimitive = slashes;
				slashes.state.renderFlag = 1 | 4;
				slashes.state.duration = this.state.duration;
				slashes.cut(tick === 65 ? 0 : 45, 'effect\\ring_blue.tga');
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function superAngelNames() {
	return [...ANGELS.values()].map(kind => kind.sprite);
}

for (const id of SUPER_ANGELS.keys()) {
	registerRagEffect(id, SuperAngelEffect);
}
