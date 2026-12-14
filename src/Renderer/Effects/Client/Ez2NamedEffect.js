/**
 * Renderer/Effects/Client/Ez2NamedEffect.js
 *
 * The client's CEZ2STREffectEx (EffectResourceSwitcher.cpp, EZ2STREffectEx.cpp): a named .str of
 * ez2streffect.bson, under the id EffectLists gives each name (10000 + its index, CEZ2STREffectMgr::EffectIds).
 * One CEZ2STRParticle plays the record's .str, shifted on the screen by the record's offsets, looping while its
 * character is there if the record says so, flat on the ground or above the interface by its flags, and steered
 * by the skill actions' setters (alpha, angle, scale, delay, fade out). Also ScreenAngle, the screen direction
 * from one point to another the skill actions turn these effects by.
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the reference
 * port of the class (tests/renderer/Ez2NamedEffectDiff.test.js).
 */

import { CEffect, registerNamedAllocator } from '../RagEffect/ClientEffect.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** the record's flags (CEZ2STREffectMgr's InfoInserter) */
const LOOPING = 1;
const ON_FLOOR = 2;
const ABOVE_UI = 4;

/** the particle's flags for a record on the floor (RSF_ALPHA | RSF_CUSTOM_BLEND | RSF_TOPMOST) and above the interface (... | RSF_NO_DEPTH) */
const FLOOR_FLAGS = 1 | 4 | 8;
const ABOVE_UI_FLAGS = 1 | 4 | 512;

/** the effect events of AddEvent: a sound, a quake */
const EVENT_SOUND = 0;
const EVENT_QUAKE = 1;

/**
 * ScreenAngle (EZ2STREffectEx.cpp): the direction on the screen from one point to another, in degrees from the
 * right, going round downwards (y grows down the screen) and on through 360 upwards; 0 when they meet
 *
 * @param {object|Array} from
 * @param {object|Array} to
 * @param {Float32Array|Array} matrix the camera's view
 * @return {number}
 */
export function ScreenAngle(from, to, matrix) {
	const fromX = { v: 0 };
	const fromY = { v: 0 };
	const toX = { v: 0 };
	const toY = { v: 0 };
	const depth = { v: 0 };
	rt.g_renderer.ProjectViewport(from, matrix, fromX, fromY, depth);
	rt.g_renderer.ProjectViewport(to, matrix, toX, toY, depth);
	const dx = f32(toX.v - fromX.v);
	const dy = f32(toY.v - fromY.v);
	const length = f32(Math.sqrt(f32(f32(dy * dy) + f32(dx * dx))));
	if (length === 0) {
		return 0;
	}
	const angle = f32(f32(f32(Math.acos(f32(dx / length))) / 3.141592025756836) * 180);
	return fromY.v > toY.v ? f32(360 - angle) : angle;
}

/** CEZ2STREffectEx: a named .str of ez2streffect.bson */
export class Ez2NamedEffect extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
		this.timed = 0;
		this.frameStep = 0;
		this.alternateRender = 0;
	}

	/** the record's .str at the effect, its offsets, loop, delay, sound, quake and flags */
	Open() {
		const manager = rt.g_state.g_ez2strEffectMgr;
		const info = manager.FindById(this.id);
		if (!info) {
			return;
		}
		const particle = rt.CreateEZ2STRParticle(this.positionVector, 5);
		if (!particle) {
			return;
		}
		particle.InitParticleQuad(particle.vertices);
		particle.m_actorId = this.actor;
		particle.Load(info.name);
		particle.offset.x = info.offsetX;
		particle.offset.y = info.offsetY;
		particle.offset.z = 0;
		if (info.flags & LOOPING) {
			this.retained = 1;
			particle.m_loop = 1;
		}
		particle.m_delay = info.interval;
		this.frameStep = toInt(info.interval / 16);
		if (info.soundPath.length !== 0) {
			this.AddEvent(EVENT_SOUND, info.soundPath, this.frameStep + 1, 0);
		}
		if (info.delay >= 0) {
			this.AddEvent(EVENT_QUAKE, null, info.delay, 0);
		}
		if (info.flags & ON_FLOOR) {
			particle.flags = FLOOR_FLAGS;
		}
		if (info.flags & ABOVE_UI) {
			particle.flags = ABOVE_UI_FLAGS;
		}
		particle.m_repeatFrame = (info.flags >>> 3) & 1;
		particle.m_followGround = (info.flags >>> 4) & 1;
		this.emitter = particle;
	}

	/** timed: until faded out; looping: while its character is there; otherwise for the .str's life (0: always) */
	IsAlive() {
		const emitter = this.emitter;
		if (!emitter) {
			return false;
		}
		if (this.timed === 1) {
			return emitter.m_alpha > 0;
		}
		if (emitter.m_loop === 1) {
			return this.ActorExists();
		}
		if (emitter.life === 0) {
			return true;
		}
		return emitter.elapsedFrames < f32(emitter.life * 60);
	}

	/**
	 * a tick: fading when timed, down to the ground when the record says so, then the .str placed at the effect
	 * moved on the screen by its offsets (x right, y up) and played; a repeating record's sound again each loop
	 */
	OnProcess() {
		const emitter = this.emitter;
		if (!emitter) {
			return;
		}
		if (this.timed === 1) {
			emitter.m_alpha = f32(emitter.m_alpha - 0.05000000074505806);
		}
		if (emitter.m_followGround) {
			const position = this.positionVector;
			position.y = rt.g_modeMgr.GetGameMode().scene.terrain.Height(position.x, position.z);
			this.positionVector = position;
		}
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const v = frame.view.values;
		const w = frame.inverse.values;
		const { x, y, z } = this.positionVector;
		const viewZ = f32(f32(f32(f32(x * v[2]) + f32(y * v[5])) + f32(z * v[8])) + v[11]);
		const viewX = f32(f32(f32(f32(f32(x * v[0]) + f32(y * v[3])) + f32(z * v[6])) + v[9]) + emitter.offsetX);
		const viewY = f32(f32(f32(f32(f32(x * v[1]) + f32(y * v[4])) + f32(z * v[7])) + v[10]) - emitter.offsetY);
		// back to the world through the camera's inverse, a term at a time as the client adds them
		const world = vec3();
		world.x = f32(f32(f32(f32(viewY * w[3]) + f32(viewX * w[0])) + f32(viewZ * w[6])) + w[9]);
		world.y = f32(f32(f32(f32(viewX * w[1]) + f32(viewY * w[4])) + f32(viewZ * w[7])) + w[10]);
		world.z = f32(f32(f32(f32(viewX * w[2]) + f32(viewY * w[5])) + f32(viewZ * w[8])) + w[11]);
		emitter.position.x = world.x;
		emitter.position.y = world.y;
		emitter.position.z = world.z;
		emitter.Process(0, 0, 0);
		if (emitter.m_repeatFrame === 1 && emitter.m_frame === 1) {
			this.frame = this.frameStep;
		}
		++emitter.elapsedFrames;
	}

	/** on the ground (EnableGroundRender) or facing the screen */
	Render() {
		const emitter = this.emitter;
		if (!emitter) {
			return;
		}
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		if (this.alternateRender) {
			emitter.DrawGround(view);
		} else {
			emitter.DrawScreen(view);
		}
	}

	Close() {
		if (this.emitter) {
			rt.FreeParticle(this.emitter);
			this.emitter = null;
		}
	}

	/** SetAlpha(float) */
	SetAlpha(alpha) {
		if (this.emitter) {
			this.emitter.m_alpha = f32(alpha);
		}
	}

	/** SetFlipX(bool) */
	SetFlipX(flip) {
		if (this.emitter) {
			this.emitter.m_flipX = toUint8(!!flip);
		}
	}

	/** SetFlipY(bool) */
	SetFlipY(flip) {
		if (this.emitter) {
			this.emitter.m_flipY = toUint8(!!flip);
		}
	}

	/** EndLoop(unsigned char): the loop ends, held (faded out) or not */
	EndLoop(fadeOut) {
		if (this.emitter) {
			this.emitter.m_loop = 0;
			this.emitter.m_hold = toUint8(fadeOut);
		}
	}

	EnableGroundRender() {
		this.alternateRender = 1;
	}

	/** SetLifeTime(int) */
	SetLifeTime(lifeTime) {
		if (this.emitter) {
			this.emitter.m_lifeTime = toInt(lifeTime);
		}
	}

	/** SetAngle(float) */
	SetAngle(angle) {
		if (this.emitter) {
			this.emitter.m_angle = f32(angle);
		}
	}

	/** SetPitch(float) */
	SetPitch(pitch) {
		if (this.emitter) {
			this.emitter.m_pitch = f32(pitch);
		}
	}

	/** SetYaw(float) */
	SetYaw(yaw) {
		if (this.emitter) {
			this.emitter.m_yaw = f32(yaw);
		}
	}

	/** SetScale(float) */
	SetScale(scale) {
		if (this.emitter) {
			this.emitter.m_scale = f32(scale);
		}
	}

	/** SetDelay(int): the .str's delay, and the sound's frame after it */
	SetDelay(delay) {
		const value = toInt(delay);
		if (this.emitter) {
			this.emitter.m_delay = value;
		}
		this.frameStep = toInt(value / 16);
		this.SetEventFrame(EVENT_SOUND, this.frameStep + 1);
	}

	/** from now on it lives until faded out, losing 0.05 of alpha a tick */
	EnableTimeLimit() {
		this.timed = 1;
	}

	/** every clip of the .str played to its limit */
	IsFinished() {
		if (!this.emitter) {
			return 0;
		}
		return toUint8(this.emitter.m_finishedClips >= this.emitter.m_clipLimit);
	}
}

// every named effect (ids from 10000, once ez2streffect.bson is loaded)
registerNamedAllocator(Ez2NamedEffect);
