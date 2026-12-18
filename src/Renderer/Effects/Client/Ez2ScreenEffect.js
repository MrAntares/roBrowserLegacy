/**
 * Renderer/Effects/Client/Ez2ScreenEffect.js
 *
 * The client's CEZ2STRScreenEffect (EZ2STREffect.cpp): the generic .str effect, one CEZ2STRParticle playing a
 * .str at a character or a spot, under the 1047 ids EffectLists::RegisterAllocators gives it (potions, skill casts and hits, the hat effects, the enchant UI
 * flashes...). Which .str an id plays, its sounds, flags and which ids loop, stay with their character or sit on
 * its head are per-id data (Ez2ScreenEffectData.js, generated from the client's switches); the logic is here:
 * - the .str follows its character, lifted 80 units or, for the effects on the head, moved on the screen above
 *   its name (by the hat's offsets, the character's size and its fade pulse), turning with the camera for some;
 * - the enchant and rune UI effects darken the screen while they play;
 * - the hat effects (from EF_HAT_EFFECT_BASE) take their .str, offsets and flags from the hat script.
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the reference
 * port of the class (tests/renderer/Ez2ScreenEffectDiff.test.js). Where that port lost what the client does,
 * this follows the client: CRenderObject::ScaleByFadePulse takes its scale by reference (the port passed a
 * number, which throws), and the hat script's bool answer lands in jobScaled as 1 (the port kept true, which
 * never equals 1).
 *
 * The hat effect ids are registered as a range: the effect lists give a hat id this class only when the hat
 * script's table has it (allocatorOf in ClientEffect.js).
 */

import { CEffect, registerAllocator, registerHatAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import { EFFECT_LISTS_CLASSES } from '../RagEffect/gen/EffectListsIds.gen.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { submitOverUI } from '../RagEffect/PrimRenderQueue.js';
import { assignStruct, makeStruct, toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import {
	ATTACHED_TO_HEAD,
	EVENTS,
	HAT_OFFSET_X,
	HAT_OFFSET_Y,
	HEAD_IDS,
	LOOP_IDS,
	OVERLAY_FAST,
	OVERLAY_SLOW,
	RETAINED_IDS,
	STR_FILES,
	WHILE_ACTOR
} from './Ez2ScreenEffectData.js';

const f32 = Math.fround;
const PI = 3.141592025756836;

/** a table keyed by id */
const byId = table => new Map(Object.entries(table).map(([id, value]) => [Number(id), value]));
const FILES = byId(STR_FILES);
const SOUNDS = byId(EVENTS);
const OFFSETS_X = byId(HAT_OFFSET_X);
const OFFSETS_Y = byId(HAT_OFFSET_Y);
const ON_HEAD = new Set(ATTACHED_TO_HEAD);
const KEPT = new Set(WHILE_ACTOR);
const HATS = new Set(HEAD_IDS);
const LOOPING = new Set(LOOP_IDS);
const RETAINED = new Set(RETAINED_IDS);
const DIM_SLOWLY = new Set(OVERLAY_SLOW);
const DIM_FAST = new Set(OVERLAY_FAST);

/** the particle flags of an effect drawn before its character (1 | 4 | 8) */
const BEFORE_CHARACTER = 13;

/** a hat script call's answer (or what it held, when the script has none) */
function askHat(name, format, hat, value) {
	const answer = { v: value };
	rt.g_session.m_hotkeyScript.Call(name, format, hat, answer);
	return answer.v;
}

/** GetHatEffectOffsetX: how far right of the head an effect sits (by id, by its .str's name, and by its hat) */
function hatOffsetX(id, name) {
	let offset = 0;
	let result = 0;
	if (OFFSETS_X.has(id)) {
		offset = result = OFFSETS_X.get(id);
	}
	for (const [part, value] of [
		['strangelights', 5],
		['superstar', 5],
		['ljosalfar', 8]
	]) {
		if (name.indexOf(part) !== -1) {
			offset = result = value;
			break;
		}
	}
	if (id >= EF.EF_HAT_EFFECT_BASE) {
		result = f32(offset + askHat('GetHatEfPosX', 'd>l', id - EF.EF_HAT_EFFECT_BASE, 0));
	}
	return result;
}

/** GetHatEffectOffsetY: how far above the character an effect sits: its name's height (18 riding), by id and hat, less 7 */
function hatOffsetY(id, actor) {
	let ignored = false;
	if (id >= EF.EF_HAT_EFFECT_BASE) {
		ignored = askHat('IsIgnoredRidingState_Include_AttachedToHead', 'd>b', id - EF.EF_HAT_EFFECT_BASE, false);
	} else if (id === EF.EF_NEW_D_MACHINE) {
		ignored = true;
	}
	let height = 0;
	if (actor) {
		height = ignored == true ? 18 : toInt(actor.GetNameHeight());
	}
	let offset = height + (OFFSETS_Y.get(id) || 0);
	if (id >= EF.EF_HAT_EFFECT_BASE) {
		offset += askHat('GetHatEfPos', 'd>d', id - EF.EF_HAT_EFFECT_BASE, 0);
	}
	return offset - 7;
}

/** a point through a 4x3 matrix (TransformToView, MatrixMult), rounded to a float at each step */
function transform(v, m) {
	const row = (a, b, c, d) => f32(f32(f32(f32(v.y * m[b]) + f32(v.x * m[a])) + f32(v.z * m[c])) + m[d]);
	return { x: row(0, 3, 6, 9), y: row(1, 4, 7, 10), z: row(2, 5, 8, 11) };
}

/** where two points are on the screen (CRenderer::ProjectViewport) */
function onScreen(position) {
	const point = makeStruct('ScreenPoint');
	rt.g_renderer.ProjectViewport(
		position,
		rt.g_modeMgr.GetGameMode().camera.frame.view.values,
		rt.ref(point, 'x'),
		rt.ref(point, 'y'),
		{ v: 0 }
	);
	return point;
}

/** the screen angle (degrees) of the way from one point to another, from the acos of x's part */
function screenAngle(from, to, sign) {
	const dx = f32(to.x - from.x);
	const dy = f32(to.y - from.y);
	return f32(f32(f32(Math.acos(f32((sign * dx) / f32(Math.sqrt(f32(f32(dy * dy) + f32(dx * dx))))))) / PI) * 180);
}

/**
 * The generic .str effect (CEZ2STRScreenEffect): its .str (STR_FILES, or the hat's) played at its character, 80
 * units up or above its head, looping and kept while the character is there for some ids; see the module doc.
 */
export class Ez2ScreenEffect extends CEffect {
	constructor() {
		super(0);
		this.particle = null;
		this.name = '\xbb\xa1\xb0\xa3\xc6\xf7\xbc\xc7.str';
		this.fadePulse = 0;
		this.overlayColor = 0;
		this.followCamera = 0;
		this.cameraAngle = 0;
		this.jobScaled = 0;
	}

	SetId(id) {
		super.SetId(id);
		if (HATS.has(id) || id >= EF.EF_HAT_EFFECT_BASE) {
			this.headAttached = 1;
		}
	}

	Open() {
		const particle = rt.CreateEZ2STRParticle(this.positionVector, 5);
		if (!particle) {
			return;
		}
		particle.m_actorId = this.actor;
		const hat = this.id - EF.EF_HAT_EFFECT_BASE;
		if (this.headAttached === 1) {
			this.retained = 1;
			particle.m_loop = 1;
			particle.m_followActor = askHat('IsAdjustSizeWhenShrinkState', 'd>b', hat, false);
			this.fadePulse = toUint8(askHat('IsAdjustPositionWhenShrinkState', 'd>b', hat, false));
		}
		const sound = {
			[EF.EF_MYSTERY_ILLUSION_BOTTOM]: 'AG_MYSTERY_ILLUSION',
			[EF.EF_TORNADO_STORM]: 'AG_TORNADO_STORM',
			[EF.EF_MEDIALE_VOTUM]: 'CD_MEDIALE_VOTUM'
		}[this.id];
		if (sound) {
			this.AddEvent(0, `effect\\${sound}.wav`, 0, 0);
		}
		if (RETAINED.has(this.id) || (sound && this.id !== EF.EF_MEDIALE_VOTUM)) {
			this.retained = 1;
			particle.m_loop = 1;
		} else if (LOOPING.has(this.id)) {
			particle.m_loop = 1;
		}
		if (this.instanceId > 0) {
			particle.m_loop = 1;
		}
		particle.InitParticleQuad(particle.vertices);
		this.particle = particle;
		this.InitParticle(particle, this.id);
		this.cameraAngle = rt.g_modeMgr.GetGameMode().camera.camera.yaw;
		if (this.id >= EF.EF_HAT_EFFECT_BASE) {
			this.jobScaled = toUint8(askHat('IsAttachedToHead', 'd>b', hat, this.jobScaled));
		}
	}

	/** the .str an id plays (one of three at random for Pneuma and Meteor Storm), and a hat's */
	InitParticle(particle, id) {
		if (id === EF.EF_PNEUMA || id === EF.EF_METEOR_STORM_VISUAL) {
			const index = Math.max(rt.rand() % 3, 0) + 1;
			particle.Open(id === EF.EF_PNEUMA ? `Pneuma${index}.str` : `MeteorStorm\\meteor${index}.str`);
		} else if (id >= EF.EF_TEST_EFFECT_00 && id <= EF.EF_TEST_EFFECT_09) {
			const number = String(id - 0x4dc).padStart(2, '0');
			particle.Open(`test_effect\\${number}\\${number}.str`);
		} else if (id === EF.EF_NEW_RANGEDATTACK) {
			particle.Open(this.name);
		} else if (FILES.has(id)) {
			let [kind, ...files] = FILES.get(id);
			const minimum = rt.g_serviceOptions.Get(229);
			if (kind === 'm') {
				[kind, files] = minimum ? [files[0][0], [files[0][1]]] : [files[1][0], [files[1][1]]];
			} else if (kind === 'f') {
				[kind, files] = minimum ? [null, []] : [files[0][0], [files[0][1]]];
			}
			if (kind === 'o') {
				particle.Open(files[0]);
			} else if (kind === 'l') {
				particle.Load(files[0]);
			}
		}
		if (id >= EF.EF_HAT_EFFECT_BASE) {
			const name = askHat('GetHatEfResName', 'd>s', id - EF.EF_HAT_EFFECT_BASE, null);
			if (name !== null) {
				particle.Open(name);
			}
		}
	}

	/** the sounds an id plays, the flags, size and repeats it gives its .str, and the aims of the thrown ones */
	InitEvents() {
		const id = this.id;
		switch (id) {
			case EF.EF_QUAGMIRE_VISUAL:
				// one time in twelve
				if (Math.max(rt.rand() % 12, 0) === 0) {
					this.AddEvent(0, 'effect\\wizard_quagmire.wav', 0, -100);
				}
				return;
			case EF.EF_DEADLY_PROJECTION_HIT: {
				const actor = rt.FindRenderObject(this.actor);
				if (actor && actor.bodyState === 0 && actor.effectState === 0) {
					this.AddEvent(0, 'effect\\AG_DEADLY_PROJECTION.wav', 0, 0);
				}
				return;
			}
			case EF.EF_STORMSLASH_1:
			case EF.EF_STORMSLASH_2:
			case EF.EF_STORMSLASH_3:
			case EF.EF_STORMSLASH_4:
			case EF.EF_STORMSLASH_5:
				// one slash sound more by level, 15 frames apart
				for (let i = 0; i <= id - 0x686; ++i) {
					this.AddEvent(0, `effect\\DK_STORMSLASH${(rt.rand() % 4) + 1}.wav`, Math.imul(i, 15), 0);
				}
				return;
			case EF.EF_STRATUM_TREMOR:
				this.AddEvent(0, 'effect\\AG_STRANTUM_TREMOR1.wav', 0, 0);
			// falls through: the cast's ground too
			case EF.EF_STRATUM_TREMOR_BOTTOM:
				this.particle.flags = BEFORE_CHARACTER;
				if (this.effectLevel === 1) {
					this.SetScale(0.699999988079071);
				} else if (this.effectLevel >= 2 && this.effectLevel <= 5) {
					this.SetScale(1.25);
				}
				return;
			case EF.EF_SHADOW_STAB: {
				const from = onScreen(this.position);
				const to = onScreen(this.sourcePosition);
				let angle = screenAngle(from, to, 1);
				if (from.y > to.y) {
					angle = 360 - angle;
				}
				if (this.particle) {
					this.particle.m_angle = f32(angle);
				}
				return;
			}
			case EF.EF_CHAIN_REACTION_SHOT:
			case EF.EF_ROSEBLOSSOM_SHOT: {
				const from = onScreen(this.position);
				const to = onScreen(this.sourcePosition);
				let angle = screenAngle(from, to, -1);
				if (to.y > from.y) {
					angle = 360 - angle;
				}
				if (this.particle) {
					this.particle.m_angle = f32(angle);
				}
				if (id === EF.EF_ROSEBLOSSOM_SHOT) {
					this.AddEvent(0, 'effect\\TR_ROSEBLOSSOM_SHOT.wav', 0, 0);
				}
				return;
			}
			case EF.EF_DIAMOND_STORM_BOTTOM:
				this.particle.life = f32(rt.EffectLifetime(EF.EF_DIAMOND_STORM_BOTTOM) / 60);
				this.particle.flags = BEFORE_CHARACTER;
				this.AddEvent(0, 'effect\\EM_DIAMOND_STORM.wav', 0, 0);
				return;
			case EF.EF_WOODEN_WARRIOR_THROWROCK:
			case EF.EF_WOODEN_WARRIOR_ATTACK: {
				const angle = rt.ScreenAngle(this.positionVector, this.sourcePositionVector);
				this.particle.m_angle = f32(angle + 180);
				const sound = id === EF.EF_WOODEN_WARRIOR_THROWROCK ? 'BO_THROWROCK' : 'BO_WOODEN_ATTACK';
				this.AddEvent(0, `effect\\${sound}.wav`, 0, 0);
				return;
			}
		}
		if (SOUNDS.has(id)) {
			for (const [kind, ...values] of SOUNDS.get(id)) {
				if (kind === 'e') {
					this.AddEvent(...values);
				} else if (kind === 'f') {
					this.particle.flags = values[0];
				} else if (kind === 's') {
					this.particle.m_scale = values[0];
				} else {
					this.particle.m_repeat = values[0];
				}
			}
		} else if (id >= EF.EF_HAT_EFFECT_BASE) {
			if (askHat('IsRenderBeforeCharacter', 'd>b', id - EF.EF_HAT_EFFECT_BASE, false)) {
				this.particle.flags = BEFORE_CHARACTER;
			}
		}
	}

	IsAttachedToHead() {
		return ON_HEAD.has(this.id);
	}

	IsAlive() {
		if (this.headAttached === 1 || KEPT.has(this.id)) {
			return this.ActorExists();
		}
		const particle = this.particle;
		return particle.life === 0 || f32(particle.life * 60) > particle.elapsedFrames;
	}

	IsVisible() {
		if (this.id !== EF.EF_WIND_SIGN_LOOP) {
			return super.IsVisible();
		}
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return false;
		}
		return actor.hpGaugeFlags > 0 ? actor.EffectVisible() : true;
	}

	/** the .str turned as much as the camera turned since */
	UpdateCameraAngle() {
		const yaw = rt.g_modeMgr.GetGameMode().camera.camera.yaw;
		if (yaw !== this.cameraAngle) {
			let angle = this.cameraAngle - yaw + this.particle.m_angle;
			if (angle < 0) {
				angle += 360;
			} else if (angle > 360) {
				angle -= 360;
			}
			this.particle.m_angle = f32(angle);
			this.cameraAngle = yaw;
		}
	}

	/**
	 * an effect on the head: moved on the screen right by its hat's x offset and up by its height above the
	 * name (3 less for a Doram), scaled by the character's skill factor and its fade pulse; false when it is not
	 * on a head (or both shifts are negative)
	 */
	ApplyHeadOffset(particle) {
		if (this.headAttached !== 1 && this.IsAttachedToHead() != true) {
			return false;
		}
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return false;
		}
		const offsetX = hatOffsetX(this.id, particle.m_name);
		let offsetY = hatOffsetY(this.id, actor);
		if (this.jobScaled === 1 && rt.g_session.IsDoramJob(actor.GetEffectiveJob(-1)) == true) {
			offsetY = f32(offsetY - 3);
		}
		let factor = rt.g_session.GetSkillFactor(actor.GetEffectiveJob(-1));
		if ((actor.render.flags >>> 4) & 1 && this.fadePulse === 1) {
			const scale = { v: 1 };
			actor.ScaleByFadePulse(scale);
			factor = f32(scale.v * factor);
		}
		const shiftY = f32(factor * offsetY);
		const shiftX = f32(offsetX * factor);
		if (shiftX < 0 && shiftY < 0) {
			return false;
		}
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const onView = transform(particle.position, frame.view.values);
		onView.x = f32(onView.x + shiftX);
		onView.y = f32(onView.y - shiftY);
		const back = transform(onView, frame.inverse.values);
		particle.position.x = back.x;
		particle.position.y = back.y;
		particle.position.z = back.z;
		return true;
	}

	OnProcess() {
		if (this.followCamera === 1 && this.particle) {
			this.UpdateCameraAngle();
		}
		const particle = this.particle;
		particle.position.x = this.position[0];
		particle.position.y = this.position[1];
		particle.position.z = this.position[2];
		if (this.ApplyHeadOffset(particle) || this.id === EF.EF_NEW_RANGEDATTACK) {
			particle.Process(0, 0, 0);
		} else {
			particle.Process(0, -80, 0);
		}
		++particle.elapsedFrames;
		if (this.id === EF.EF_ABYSS_SQUARE) {
			// its hum every 64 frames from the 30th, where the player hears it
			const frame = particle.elapsedFrames - 30;
			if (frame >= 0 && frame % 64 === 0) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				rt.g_soundMgr.PlayWave(
					'effect\\ABC_ABYSS_SQUARE.wav',
					f32(player.x - this.position[0]),
					0,
					f32(player.z - this.position[2]),
					250,
					40,
					1,
					0
				);
			}
		}
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		if (this.jobScaled === 1 && actor.GetMonsterTransformJob() <= 0) {
			const factor = { v: rt.g_session.GetSkillFactor(actor.GetEffectiveJob(-1)) };
			if (this.fadePulse === 1) {
				actor.ScaleByFadePulse(factor);
			}
			const extent = actor.GetExtent([0, 0]);
			particle.m_shiftX = f32(factor.v * extent[0]);
			particle.m_shiftY = f32(factor.v * extent[1]);
		}
		particle.m_lift = actor.render.hoverOffset;
	}

	Render() {
		const particle = this.particle;
		if (!particle) {
			return;
		}
		if (particle.m_attachToWindow) {
			// the client draws a window's effect after its windows: over roBrowser's HTML ones too
			submitOverUI(() => this.renderScreen(particle));
			return;
		}
		this.renderScreen(particle);
	}

	/** the dimming behind the enchant and rune flashes, then the particle */
	renderScreen(particle) {
		const step = DIM_SLOWLY.has(this.id) ? 0x2000000 : DIM_FAST.has(this.id) ? 0x10000000 : 0;
		if (step) {
			// the screen darkens behind the enchant and rune flashes, to 0xaa alpha
			this.overlayColor = Math.min((this.overlayColor + step) >>> 0, 0xaa000000);
			rt.DrawBlendedRectangle(
				0,
				0,
				rt.g_renderer.viewport.width,
				rt.g_renderer.viewport.height,
				this.overlayColor
			);
		}
		particle.DrawScreen(rt.g_modeMgr.GetGameMode().camera.frame.view);
	}

	Close() {
		rt.FreeParticle(this.particle);
	}

	SetRenderFunc(submit) {
		assignStruct(this.particle.submit, submit);
	}

	SetAlpha(alpha) {
		if (this.particle) {
			this.particle.m_alpha = alpha;
		}
	}

	SetWindowOffset(offset, attachToWindow, windowId) {
		const particle = this.particle;
		if (!particle) {
			return;
		}
		particle.m_windowOffset.x = offset.x;
		particle.m_windowOffset.y = offset.y;
		particle.m_windowOffset.z = offset.z;
		if (toUint8(attachToWindow) === 1) {
			particle.m_attachToWindow = true;
			particle.m_windowId = windowId;
		}
	}

	GetWindowOffset() {
		return this.particle ? this.particle.m_windowOffset : vec3(0, 0, 0);
	}

	SetFlags(flags) {
		this.particle.flags = flags;
	}

	SetRepeat(repeat) {
		if (this.particle) {
			this.particle.m_repeat = repeat - 1;
		}
	}

	SetLifeTime(lifeTime) {
		if (this.particle) {
			this.particle.m_lifeTime = lifeTime;
		}
	}

	SetAngle(angle) {
		if (this.particle) {
			this.particle.m_angle = angle;
		}
	}

	SetScale(scale) {
		if (this.particle) {
			this.particle.m_scale = scale;
		}
	}

	AdvanceFrame(speed) {
		if (this.particle) {
			this.particle.Advance(speed);
		}
	}

	SetDelay(delay) {
		if (this.particle) {
			this.particle.m_delay = delay;
		}
	}

	/** another .str: the particle freed and opened again (the old one kept when the pool has none) */
	SetResource(name) {
		this.name = name;
		rt.FreeParticle(this.particle);
		this.Open();
	}

	GetFrame() {
		return this.particle.m_frame;
	}
}

for (const id of EFFECT_LISTS_CLASSES.CEZ2STRScreenEffect) {
	registerAllocator(id, Ez2ScreenEffect);
}
// the hat effects, when the hat script's table has the id
registerHatAllocator(Ez2ScreenEffect);
