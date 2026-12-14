/**
 * Renderer/Effects/Rag/Body.js
 *
 * The effects that do nothing but work on their character's body: tint it (Red Body, the poison clouds' grey, Pink
 * Body), make it blink a colour (Green, Purple and Chemical Body, Double Casting, Memorize, Shrink, Pierce, Blink
 * Body), spin it (Spin Move, the cast spins, Cart Tornado, Falcon Assault), start one of its drawn motions with a
 * phase (baby and giant bodies, the quaking, jumping, landing, spined, kicked and pressed bodies, Asura's outline,
 * Taekwon's readiness, running), light it (Aura Blade, Light Blade, Assumptio), play its damage marks or sounds, leave
 * copies of it behind (Kagemusya, Escape) or a Bio5 plant, or nothing at all (Blast Mine, Rain, Telekinesis hit,
 * Stop Run, the flower casts, the rolling cast), 78 ids (cases of CRagEffect's OnProcess, OnProcess2 and OnProcess3 that launch no
 * primitive).
 *
 * Written for roBrowser to do what the official client does. tests/renderer/BodyDiff.test.js checks every id against
 * the reference port of its CRagEffect case, tick by tick: the character's flags, phases, angle, motion state and
 * colours, the messages sent to it and to the game, and the sounds.
 *
 * The character's flags are cleared by the game each time it draws it; an effect adds a flag bit it lacks (by adding:
 * Blink Body's test is the other way round, and adds to a bit it has). Like most of the client's effects these run
 * only on frames with a tick of its clock, the flower casts and the rolling cast on every frame.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toInt16, toUint8 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

const QUAKE = 122;
const MAKE_NUMBER = 88;
const DELETE_EFFECT = 109;
const WHITE = [255, 255, 255];
const BEGIN_SPELL = 'effect\\EF_BeginSpell.wav';
const NARA = 'effect\\T_\xb3\xaf\xb6\xf3\xc2\xf7\xb1\xe2.wav';

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** adds a flag bit the character lacks; true when it did */
function mark(render, bit) {
	if ((render.flags & bit) !== 0) {
		return false;
	}
	render.flags = (render.flags + bit) >>> 0;
	return true;
}

/** turns the character by so many degrees, back past a full turn */
function turn(render, degrees) {
	render.angle = f(render.angle + degrees);
	if (render.angle > 360) {
		render.angle = f(render.angle - 360);
	}
}

/** a tint every tick, lit (flag 1) or not */
const tint = (color, lit) => (effect, actor) => {
	if (lit) {
		mark(actor.render, 1);
	}
	actor.SetColor(-1, ...color);
};

/**
 * from one tick to another, the colour on even ticks (lit) and white on odd ones, with flag 8 (glowing) or not
 */
const blink = (from, to, color, glows) => (effect, actor, tick) => {
	if (tick < from || tick > to) {
		return;
	}
	if (glows) {
		mark(actor.render, 8);
	}
	if (tick % 2 === 0) {
		mark(actor.render, 1);
		actor.SetColor(-1, ...color);
	} else {
		actor.SetColor(-1, ...WHITE);
	}
};

/** a flag bit, and when it is added a phase from the tick (phase(tick) or nothing) */
const phased = (bit, field, phase, toPhase) => (effect, actor, tick) => {
	if (mark(actor.render, bit)) {
		const value = phase(tick);
		if (value !== null) {
			actor.render[field] = toPhase(value);
		}
	}
};

/** the cast spins: faster the longer they go, while the character stands (spins(render)) */
const castSpin = spins => (effect, actor, tick) => {
	if (tick === 0) {
		effect.soundHere(BEGIN_SPELL);
	}
	if (spins(actor.render)) {
		turn(actor.render, tick <= 15 ? 12 : tick <= 30 ? 18 : tick <= 40 ? 24 : 48);
	}
};

/** a sound at a tick, from where the character is (or, staying, from where the effect is) */
const soundAt =
	(at, wave, stays = false) =>
	(effect, actor, tick) => {
		if (tick === at) {
			if (stays) {
				effect.sound(wave);
			} else {
				effect.soundHere(wave);
			}
		}
	};

/** both in turn */
const both = (first, second) => (effect, actor, tick) => {
	first(effect, actor, tick);
	second(effect, actor, tick);
};

/** its damage mark: a number in a colour, at its first tick */
const damage = (color, wave) => (effect, actor, tick) => {
	if (tick !== 0) {
		return;
	}
	if (wave) {
		effect.soundHere(wave);
	}
	actor.SendMsg(null, MAKE_NUMBER, 1, color, 114, 0, 0, 0);
};

/** its own lifetime over, it starts again */
const looping = (id, then) => (effect, actor, tick) => {
	if (rt.EffectLifetime(id) - 1 <= tick) {
		effect.state.stateCnt = 0;
	}
	then(effect, actor, effect.state.stateCnt);
};

/** a stunt: the character in its own motion 27 from tick 5 (as it says) to tick 35 */
const stunt = wave => (effect, actor, tick) => {
	if (tick === 5) {
		if (wave) {
			effect.soundHere(wave);
		} else {
			effect.copyPosition();
		}
		actor.render.state = 27;
		actor.SetFrameSequence(96, 5, 5, 96, 5, 1, 25, 0);
	} else if (tick === 35 && actor.render.state === 27) {
		actor.render.state = 2;
	}
};

/** moves an effect to its character */
function moveToActor(effect) {
	const at = effect.render.position;
	const to = effect.state.parent.render.position;
	at.x = to.x;
	at.y = to.y;
	at.z = to.z;
}

/** a sound from where an effect is, level with the player */
function soundFrom(effect, wave) {
	const at = effect.render.position;
	const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
	rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
}

/** Reject Sword's grey flicker over its first 30 ticks (its sword.str is StrEffect's) */
export const rejectSword = (effect, actor, tick) => {
	if (tick === 0) {
		moveToActor(effect);
		soundFrom(effect, 'effect\\kyrie_guard.wav');
	}
	if (tick >= 0 && tick < 30) {
		mark(actor.render, 8);
		actor.SetColor(-1, ...(tick % 6 < 3 ? [100, 100, 100] : [250, 250, 250]));
	}
};

/** a colour at random, blue drawn first */
function randomColor(actor) {
	const blue = random(255);
	const green = random(255);
	const red = random(255);
	actor.SetColor(-1, red, green, blue);
}

const nothing = () => {};

/** the scene's objects, where the copies and plants go */
function worldObjects() {
	return rt.g_modeMgr.GetGameMode().scene.objects;
}

/** a Bio5 plant where the effect was put, at its first tick */
const plant = (action, job) => (effect, actor, tick) => {
	if (tick !== 0) {
		return;
	}
	const object = rt.newObject('CHalluPlant');
	const at = object.render.position;
	at.x = effect.render.position.x;
	at.y = effect.render.position.y;
	at.z = effect.render.position.z;
	// sprite\몬스터\ (CP949)
	object.SetActionName('sprite\\\xb8\xf3\xbd\xba\xc5\xcd\\' + action);
	object.SetActorJob(job);
	object.SetSprAct(object.GetEffectiveJob(-1), object.sex, 0);
	worldObjects().push(object);
};

/** what each id does to its character each tick: (effect, actor, tick) */
export const BODIES = new Map([
	[EF.EF_REDBODY, tint([255, 100, 100], true)],
	[EF.EF_WHITEBODY, tint(WHITE, true)],
	[EF.EF_GRAYBODY, tint([105, 105, 105], false)],
	[EF.EF_CLOUD_POISON_BODY, tint([105, 105, 105], false)],
	[EF.EF_YELLOBODY, tint([251, 200, 4], false)],
	[EF.EF_SPORE_EXPLOSION_DEBUFF_BODY, tint([251, 200, 4], false)],
	[EF.EF_RL_R_TRIP, tint([220, 150, 0], false)],
	[
		EF.EF_PINKBODY,
		(effect, actor) => {
			mark(actor.render, 1);
			mark(actor.render, 8);
			actor.SetColor(-1, 255, 89, 182);
		}
	],
	[
		EF.EF_TRANSBLUEBODY,
		(effect, actor, tick) => {
			if (tick >= 0 && tick <= 200) {
				actor.SetColor(-1, 205 - tick, 205 - tick, 255);
			}
		}
	],
	[
		EF.EF_LINKLIGHT,
		(effect, actor, tick) => {
			if (tick >= 40 && tick <= 70) {
				mark(actor.render, 1);
				actor.SetColor(-1, 200, 150, 50);
			}
		}
	],
	[EF.EF_GREENBODY, blink(-Infinity, 30, [0, 255, 0], true)],
	[EF.EF_PURPLEBODY, blink(-Infinity, 30, [255, 0, 255], true)],
	[EF.EF_CHEMICALBODY, blink(-Infinity, 30, [0, 0, 255], true)],
	[EF.EF_DOUBLECASTBODY, blink(10, 50, [255, 0, 0], true)],
	[EF.EF_MEMORIZE, both(soundAt(0, 'effect\\priest_suffragium.wav', true), blink(10, 35, [250, 250, 100], false))],
	[EF.EF_SHRINK, both(soundAt(5, BEGIN_SPELL, true), blink(5, 25, [250, 250, 100], false))],
	[EF.EF_PIERCEBODY, both(soundAt(0, BEGIN_SPELL), blink(0, 140, [250, 250, 100], true))],
	[
		EF.EF_BLINK_BODY,
		(effect, actor, tick) => {
			if (tick >= 61) {
				return;
			}
			// the other way round: it adds to the bits the character has
			const render = actor.render;
			if ((render.flags & 8) !== 0) {
				render.flags = (render.flags + 8) >>> 0;
			}
			if (tick % 2 === 0) {
				if ((render.flags & 1) !== 0) {
					render.flags = (render.flags + 1) >>> 0;
				}
				actor.SetColor(-1, 155, 155, 255);
			} else {
				actor.SetColor(-1, 50, 50, 50);
			}
		}
	],
	[
		EF.EF_MAGICCRASHER,
		(effect, actor, tick) => {
			if (tick === 25) {
				effect.soundHere('effect\\\xb8\xc5\xc1\xf7 \xc5\xa9\xb7\xa1\xbd\xac.wav');
			}
			if (tick === 30) {
				rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			}
			if (tick >= 30 && tick <= 60) {
				mark(actor.render, 1);
				randomColor(actor);
			}
		}
	],
	[
		EF.EF_MAGICCRASHER2,
		(effect, actor, tick) => {
			if (tick === 25) {
				effect.soundHere('effect\\swordman_provoke.wav');
			}
			if (tick >= 0 && tick <= 60) {
				randomColor(actor);
			}
		}
	],
	[
		EF.EF_SPINMOVE,
		(effect, actor, tick) => {
			const steps = [
				[7, 12],
				[15, 18],
				[20, 24],
				[25, 48],
				[32, 24],
				[37, 18],
				[45, 12]
			];
			const step = steps.find(([until]) => tick <= until);
			if (step) {
				actor.render.angle = f(actor.render.angle + step[1]);
			}
			if (actor.render.angle > 360) {
				actor.render.angle = f(actor.render.angle - 360);
			}
		}
	],
	[EF.EF_CASTSPIN, castSpin(render => render.state === 0)],
	[EF.EF_CASTSPIN2, castSpin(render => render.state === 0 || render.state === 2)],
	[EF.EF_AUTOSHADOWSPELL_ACTIVE, castSpin(render => render.enabled !== 0 && render.state === 0)],
	[
		EF.EF_NEW_CART_TORNADO,
		(effect, actor, tick) => {
			if (tick === 5) {
				effect.soundHere('effect\\T_\xc8\xb8\xbf\xc0\xb8\xae\xc2\xf7\xb1\xe2.wav');
			}
			if (tick <= 47) {
				turn(actor.render, 30);
			}
		}
	],
	[
		EF.EF_FALCONASSAULT,
		(effect, actor, tick) => {
			if (tick === 30) {
				rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			}
			if (tick >= 30 && tick <= 54) {
				turn(actor.render, 30);
			}
			if (tick >= 30 && tick <= 50 && tick % 10 < 5) {
				mark(actor.render, 1);
			}
		}
	],
	[EF.EF_AURABLADE2, (effect, actor) => mark(actor.render, 2)],
	[EF.EF_LIGHTBLADE, (effect, actor) => mark(actor.render, 4)],
	[EF.EF_ASSUMPTIO, (effect, actor) => mark(actor.render, 8)],
	[EF.EF_REFLECTBODY, (effect, actor) => mark(actor.render, 0x200)],
	[EF.EF_BABYBODY, phased(0x10, 'shrinkPhase', tick => (tick <= 45 ? tick : null), toUint8)],
	[
		EF.EF_BABYBODY_BACK,
		(effect, actor, tick) => {
			if (tick <= 15 && mark(actor.render, 16)) {
				actor.render.shrinkPhase = toUint8(45 - tick * 3);
			}
		}
	],
	[
		EF.EF_BABYBODY2,
		looping(
			EF.EF_BABYBODY2,
			phased(0x10, 'shrinkPhase', () => 45, toUint8)
		)
	],
	[EF.EF_GIANTBODY, phased(0x400, 'growPhase', tick => (tick <= 45 ? tick : null), toUint8)],
	[EF.EF_GIANTBODY2, phased(0x400, 'growPhase', () => 45, toUint8)],
	[EF.EF_TAE_READY, phased(0x4000, 'tintPhase', tick => (tick <= 50 ? tick : null), toUint8)],
	[EF.EF_ASURABODY, phased(0x800, 'outlineAlpha', tick => Math.min(tick, 200), toUint8)],
	[EF.EF_ASURABODY_MONSTER, phased(0x800, 'effectPhase', tick => (tick < 150 ? tick + 50 : null), toInt16)],
	[EF.EF_HITBODY, phased(0x100, 'effectPhase', tick => (tick < 15 ? tick : null), toInt16)],
	[EF.EF_QUAKEBODY, phased(0x2000, 'effectPhase', tick => tick, toInt16)],
	[EF.EF_QUAKEBODY2, phased(0x2000, 'effectPhase', tick => tick, toInt16)],
	[EF.EF_RUN, phased(0x8000, 'runStartTick', tick => tick, toUint8)],
	[
		EF.EF_QUAKEBODY3,
		(effect, actor, tick) => {
			if (tick >= 31 && tick <= 50) {
				actor.render.flags = (actor.render.flags | 0x2000) >>> 0;
				actor.render.effectPhase = toInt16(tick);
			}
		}
	],
	[
		EF.EF_QUAKEBODY4,
		(effect, actor, tick) => {
			if (tick === 20) {
				effect.soundHere('effect\\ef_hit6.wav');
			}
			if (tick > 20) {
				actor.render.flags = (actor.render.flags | 0x2000) >>> 0;
				actor.render.effectPhase = toInt16(tick);
				actor.SetColor(-1, ...(tick % 2 === 0 ? [250, 50, 50] : WHITE));
			}
		}
	],
	[
		EF.EF_4WAYBODY,
		(effect, actor, tick) => {
			if (tick >= 30) {
				actor.render.flags = (actor.render.flags | 0x1000) >>> 0;
				actor.render.effectPhase = toInt16(tick - 30);
			}
		}
	],
	[
		EF.EF_NEW_MAGNUM_BREAK,
		(effect, actor, tick) => {
			actor.render.flags = (actor.render.flags | 0x1000) >>> 0;
			actor.render.effectPhase = toInt16(tick);
			if (tick <= 30) {
				mark(actor.render, 1);
				mark(actor.render, 8);
				actor.SetColor(-1, 0, 0, 255);
			}
		}
	],
	[
		EF.EF_JUMPBODY,
		(effect, actor, tick) => {
			if (tick === 30) {
				effect.soundHere('effect\\T_\xc8\xb8\xc7\xc72.wav');
			}
			if (tick > 35 && mark(actor.render, 0x10000)) {
				actor.render.effectPhase = toInt16(tick - 35);
			}
		}
	],
	[
		EF.EF_LANDBODY,
		(effect, actor, tick) => {
			if (mark(actor.render, 0x20000)) {
				actor.render.tintPhase = toUint8(tick);
			}
			if (tick < 25 && mark(actor.render, 0x40)) {
				actor.render.effectPhase = toInt16(tick + 11);
			}
		}
	],
	[
		EF.EF_SPINEDBODY,
		(effect, actor, tick) => {
			if (tick < 18 && mark(actor.render, 0x40)) {
				actor.render.effectPhase = toInt16(tick * 2);
			}
		}
	],
	[
		EF.EF_SPINEDBODY2,
		(effect, actor, tick) => {
			if (tick === 5) {
				effect.soundHere('effect\\T_\xb5\xb9\xb7\xc1\xc2\xf7\xb1\xe2.wav');
			}
			if (tick >= 14 && tick <= 49 && mark(actor.render, 0x40)) {
				actor.render.effectPhase = toInt16(tick - 14);
			}
		}
	],
	[
		EF.EF_PRESSEDBODY,
		(effect, actor, tick) => {
			if (tick === 5) {
				effect.soundHere('effect\\T_\xb3\xbb\xb7\xc1\xc2\xef\xb1\xe2.wav');
			}
			if (tick >= 17 && tick <= 50 && mark(actor.render, 0x20)) {
				actor.render.effectPhase = toInt16(tick - 17);
			}
		}
	],
	[
		EF.EF_KICKEDBODY,
		(effect, actor, tick) => {
			if (tick === 17) {
				effect.soundHere('effect\\EF_hit2.wav');
			}
			if (tick === 25) {
				effect.soundHere('effect\\EF_hit4.wav');
			}
			if (tick >= 30 && mark(actor.render, 0x80)) {
				actor.render.effectPhase = toInt16(tick - 30);
			}
		}
	],
	[EF.EF_FORCE_ANIM_27, stunt(null)],
	[EF.EF_JUMPKICK, stunt(NARA)],
	[
		EF.EF_SU_SPIRIT_OF_LIFE,
		looping(EF.EF_SU_SPIRIT_OF_LIFE, (effect, actor) => {
			mark(actor.render, 1);
			actor.SetColor(-1, ...WHITE);
		})
	],
	[EF.EF_SU_STOOP, soundAt(0, 'effect\\mon_\xb1\xdd\xb0\xad\xba\xd2\xb1\xab.wav')],
	[EF.EF_DAMAGE1, damage(0xffff0000, 'effect\\EF_hit2.wav')],
	[EF.EF_DAMAGE1_2, damage(0xffff0000, null)],
	[EF.EF_DAMAGE1_3, damage(0xffff00ff, null)],
	[
		EF.EF_NPC_STOP2_DEL,
		(effect, actor, tick) => {
			if (tick === 0) {
				actor.SendMsg(null, DELETE_EFFECT, EF.EF_NPC_STOP2, 0, 0, 0, 0, 0);
			}
		}
	],
	[
		EF.EF_SCREEN_QUAKE,
		(effect, actor, tick) => {
			if (tick < 100 && tick % 5 === 0) {
				rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			}
		}
	],
	[
		EF.EF_POISONWAV,
		(effect, actor, tick) => {
			if (tick === 1) {
				rt.g_soundMgr.PlayWave('effect\\assasin_enchantpoison.wav', 0, 0, 0, 250, 40, 1.0, 0);
				rt.g_soundMgr.PlayWave('effect\\EF_PoisonAttack.wav', 0, 0, 0, 250, 40, 1.0, 0);
			}
		}
	],
	[
		EF.EF_VULCANWAV,
		(effect, actor, tick) => {
			if (tick === 45) {
				rt.g_soundMgr.PlayWave(
					'effect\\\xb5\xa5\xbd\xba\xc6\xe4\xb6\xf3\xb5\xb5.wav',
					0,
					0,
					0,
					250,
					40,
					1.0,
					0
				);
			}
		}
	],
	[
		EF.EF_STIN6,
		(effect, actor, tick) => {
			if ([5, 20, 35, 50, 65].includes(tick)) {
				effect.copyPosition();
				// heard level with the player, then lower each time
				rt.g_soundMgr.PlayWave(NARA, 0, tick <= 50 ? 5 - tick : -50, 0, 250, 40, 1.0, 0);
			}
		}
	],
	[
		EF.EF_KAGEMUSYA,
		(effect, actor) => {
			// a shadow a tick, 5 to the side of where the character faces
			const shadow = rt.newObject('CHalluPC2', actor);
			const at = shadow.render.position;
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			at.x = f(at.x - f(rt.ClientSine(toInt(actor.render.angle)) * 5));
			at.z = f(at.z + f(rt.ClientCosine(toInt(actor.render.angle)) * 5));
			shadow.SetColor(100, 192, 192, 192);
			worldObjects().push(shadow);
		}
	],
	[
		EF.EF_ESCAPE,
		(effect, actor, tick) => {
			// yellow, and every 5th tick a yellow copy left where it was (deltaPos), which then moves half way on
			const from = effect.state.deltaPos;
			const to = actor.render.position;
			let x = f(to.x - from.x);
			let y = f(to.y - from.y);
			let z = f(to.z - from.z);
			const length = f(Math.sqrt(f(f(f(x * x) + f(y * y)) + f(z * z))));
			const step = f(length * 0.5);
			const inverse = f(1 / length);
			x = f(x * inverse);
			y = f(y * inverse);
			z = f(z * inverse);
			actor.SetColor(-1, 200, 200, 0);
			if (tick % 5 === 0) {
				const copy = rt.newObject('CHalluPC', actor);
				copy.render.position.x = from.x;
				copy.render.position.y = from.y;
				copy.render.position.z = from.z;
				copy.SendMsg(effect, 0, 200, 200, 0, 0, 0, 0);
				worldObjects().push(copy);
				from.x = f(from.x + f(x * step));
				from.y = f(from.y + f(y * step));
				from.z = f(from.z + f(z * step));
			}
		}
	],
	[EF.EF_BIO5_PLANT_GREEN, plant('green_plant.act', 1080)],
	[EF.EF_BIO5_PLANT_BLUE, plant('blue_plant.act', 1079)],
	[EF.EF_BIO5_PLANT_YELLOW, plant('yellow_plant.act', 1081)],
	[EF.EF_BIO5_PLANT_WHITE, plant('white_plant.act', 1082)],
	[EF.EF_BIO5_PLANT_RED, plant('red_plant.act', 1078)],
	[EF.EF_BLASTMINE, nothing],
	[EF.EF_RAIN, nothing],
	[EF.EF_TELEKHIT, nothing],
	[EF.EF_STOPRUN, nothing],
	[EF.EF_FLOWERCAST2, nothing],
	[EF.EF_FLOWERCAST3, nothing],
	// (no case at all: it only lasts)
	[EF.EF_ROLLINGCAST, nothing]
]);

/** the ids that run on every frame, not only those with a tick of the client's clock */
const EVERY_FRAME = new Set([EF.EF_FLOWERCAST2, EF.EF_FLOWERCAST3, EF.EF_ROLLINGCAST]);

/** the master */
export class BodyEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0 && !EVERY_FRAME.has(this.state.type)) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		BODIES.get(this.state.type)(this, actor, this.state.stateCnt);
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** moves it to its character */
	copyPosition() {
		moveToActor(this);
	}

	/** a sound from where its character is */
	soundHere(wave) {
		moveToActor(this);
		this.sound(wave);
	}

	/** a sound from where it is */
	sound(wave) {
		soundFrom(this, wave);
	}
}

for (const id of BODIES.keys()) {
	registerRagEffect(id, BodyEffect);
}
