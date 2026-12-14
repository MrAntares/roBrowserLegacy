/**
 * Renderer/Effects/Client/StrSkillEffects.js
 *
 * Small skill effects the client draws with its CEffect classes (EffectLists), each a .str played by .str
 * particles:
 * - Crescive Bolt (EF_CRESCIVEBOLT 1951, CCresciveBolt): its bolt on the screen, turned from the caster toward the target;
 * - Competentia's cast (EF_COMPETENTIA_EFFECT 1851, CCompetentia): ten sparkles around the caster on the ground, looping;
 * - CChangeSizeEffect (EF_CHANGE_SIZE 2374): nothing (the client's draws nothing either);
 * - Nyang Grass (1125, which the client's list gives CNyanggrassEffect): a grid of looping grass .strs 5
 *   units apart, 5x5, 7x7 or 9x9 by level, played but not drawn by the effect itself (it has no Render);
 * - Fuuma Shouaku (EF_SS_FUUMASHOUAKU 2352, CFuumaShouakuEffect): a shuriken flying from the caster to the
 *   target at 2 units a tick, then a looping burst at the target;
 * - Storm Cannon (EF_STORM_CANNON 1755, CStormCannonEffect): the cannon and its base moving toward the
 *   source, fading once past it;
 * - Thundering Orb's orb and Wind Bomb's tornado (EF_KR_THUNDERING_ORB 2441, CThunderingOrb; EF_DR_WIND_BOMB
 *   2468, CWindBomb): a looping .str thrown in an arc from beside the caster to the target over 15 ticks;
 * - Chop Chop's claw marks (EF_KR_CHOP_CHOP 2466, CChopChopClawMarks): a chop_chop.str every 30 ms on a random
 *   cell of a ring round the character, for the effect's lifetime in seconds.
 *
 * Written for roBrowser to draw what the official client draws (its CresciveBolt.cpp, Competentia.cpp,
 * ChangeSizeEffect.cpp, NyanggrassEffect.cpp, FuumaShouakuEffect.cpp, StormCannonEffect.cpp, BezierArcThrowEffect.cpp and
 * CharacterParticleBundle.cpp), checked frame by frame against the reference port of those classes
 * (tests/renderer/StrSkillEffectsDiff.test.js). The numbers are single precision, rounded at each step, and
 * random numbers come from the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, makeStruct, toInt, vcopy } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** a .str particle's flags: alpha blended (1), with depth (4) */
const STR_FLAGS = 5;

/** a particle lives while its life (seconds, 0: for ever) is not over */
function isActive(particle) {
	return particle.life === 0 || f32(particle.life * 60) > particle.elapsedFrames;
}

/** where a world point is on the screen */
function screenOf(position) {
	const x = { v: 0 };
	const y = { v: 0 };
	const depth = { v: 0 };
	rt.g_renderer.ProjectViewport(position, rt.g_modeMgr.GetGameMode().camera.frame.view.values, x, y, depth);
	return [x.v, y.v];
}

/**
 * Crescive Bolt's bolt (CCresciveBolt): the .str crescivebolt on the screen at the target, 3 units up, turned
 * the way the caster is from it on the screen; drawn from 40 pixels higher while it points right
 */
export class CresciveBolt extends CEffect {
	constructor() {
		super(0);
		this.particle = null;
	}

	Open() {
		const [fromX, fromY] = screenOf(this.position);
		const [toX, toY] = screenOf(this.sourcePosition);
		const dx = f32(toX - fromX);
		const dy = f32(toY - fromY);
		const length = f32(Math.sqrt(f32(f32(dy * dy) + f32(dx * dx))));
		let angle = f32(f32(f32(Math.acos(f32(-dx / length))) / PI) * 180);
		if (toY > fromY) {
			angle = 360 - angle;
		}
		const bolt = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (bolt) {
			bolt.Load('crescivebolt\\crescivebolt\\crescivebolt.str');
			bolt.m_angle = f32(angle);
			this.particle = bolt;
		}
		this.AddEvent(0, 'effect\\WH_CRESCIVE_BOLT.wav', 0, 0);
	}

	IsAlive() {
		const particle = this.particle;
		if (!particle) {
			return false;
		}
		return particle.life === 0 || particle.elapsedFrames < f32(particle.life * 60);
	}

	OnProcess() {
		const particle = this.particle;
		if (!particle) {
			return;
		}
		particle.position.x = f32(this.position[0] + 0);
		particle.position.y = f32(this.position[1] - 3);
		particle.position.z = f32(this.position[2] + 0);
		const angle = f32(particle.m_angle);
		if (angle <= 90 || angle >= 270) {
			particle.Process(0, -40, 0);
		} else {
			particle.Process(0, 0, 0);
		}
	}

	Render() {
		if (this.particle) {
			this.particle.DrawScreen(rt.g_modeMgr.GetGameMode().camera.frame.view);
		}
	}

	Close() {
		if (this.particle) {
			rt.FreeParticle(this.particle);
			this.particle = null;
		}
	}
}

/**
 * Competentia's cast (CCompetentia): ten looping sparkles at random places within 50 units of the caster, on
 * the ground, drawn on the screen from 80 pixels higher; it ends once none is left (SetLifeTime ends them)
 */
export class Competentia extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		const terrain = rt.g_modeMgr.GetGameMode().scene.terrain;
		for (let i = 0; i < 10; ++i) {
			const at = vcopy(this.positionVector);
			const point = rt.RandomDiscPoint(makeStruct('vector2d', { x: at.x, y: at.z }), 50);
			at.x = point.x;
			at.z = point.y;
			at.y = terrain.Height(at.x, at.z);
			const particle = rt.CreateEZ2STRParticle(at, STR_FLAGS);
			if (particle !== null) {
				particle.Open('competentia\\competentia_cast_particle\\competentia_cast_particle.str');
				particle.m_loop = 1;
				this.particles.push(particle);
			}
		}
		this.AddEvent(0, 'effect\\EF_BeginSpell.wav', 0, 0);
	}

	IsAlive() {
		return this.particles.length !== 0;
	}

	/** each sparkle plays on; those whose life is over go */
	OnProcess() {
		for (let i = 0; i !== this.particles.length;) {
			const particle = this.particles[i];
			if (isActive(particle)) {
				particle.Process(0, -80, 0);
				++i;
			} else {
				rt.FreeParticle(particle);
				this.particles.splice(i, 1);
			}
		}
	}

	Render() {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		for (const particle of this.particles) {
			particle.DrawScreen(view);
		}
	}

	/** each sparkle ends after so long (its life time, in 16ths of a tick) */
	SetLifeTime(lifeTime) {
		for (const particle of this.particles) {
			particle.m_lifeTime = lifeTime;
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** CChangeSizeEffect: draws nothing, for as long as its actor is there */
export class ChangeSizeEffect extends CEffect {
	constructor() {
		super(0);
	}
}

/** the side of Nyang Grass' grid by level (others: none) */
const GRASS_GRID = { 1: 5, 2: 5, 3: 7, 4: 7, 5: 9 };

/**
 * Nyang Grass (CNyanggrassEffect): a square of looping grass .strs centred on its place, 5 units apart; it
 * plays them while its actor is there. The effect draws none of them itself: the client's has no Render.
 */
export class NyangGrass extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.gridSize = 0;
	}

	Open() {
		this.gridSize = GRASS_GRID[this.effectLevel] || this.gridSize;
		const origin = vcopy(this.positionVector);
		const half = toInt(this.gridSize / 2);
		for (let row = 0; row < this.gridSize; ++row) {
			for (let column = 0; column < this.gridSize; ++column) {
				const grass = rt.CreateEZ2STRParticle(this.positionVector, 1);
				if (!grass) {
					continue;
				}
				grass.effectId = this.id;
				grass.columnIndex = 0;
				grass.rowIndex = 0;
				grass.groupIndex = 1;
				grass.m_loop = 1;
				grass.position.x = f32((column - half) * 5 + origin.x);
				grass.position.y = origin.y;
				grass.position.z = f32((row - half) * 5 + origin.z);
				grass.InitParticleQuad(grass.vertices);
				grass.Open('su_nyanggrass\\su_nyanggrass.str');
				this.particles.push(grass);
			}
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const grass of this.particles) {
			grass.Process(0, 0, 0);
			++grass.elapsedFrames;
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * Fuuma Shouaku (CFuumaShouakuEffect): the shuriken .str on the screen, turned toward the target, flies from
 * the caster's place to the target's at 2 units a tick for half the distance's ticks; then it goes and the
 * burst .str loops at the target (its sound one tick later). Once the burst is on its first frame the effect's
 * frame is held there.
 */
export class FuumaShouaku extends CEffect {
	constructor() {
		super(0);
		this.first = null;
		this.second = null;
		this.velocityX = 0;
		this.velocityY = 0;
		this.velocityZ = 0;
		this.travelFrames = 0;
	}

	Open() {
		this.retained = 1;
		const shuriken = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		this.first = shuriken;
		if (!shuriken) {
			return;
		}
		shuriken.Load('SHINKIRO_SHIRANUI\\SS_FUUMASHOUAKU\\fuumashouaku\\fuumashouaku.str');
		const target = this.sourcePosition;
		const origin = this.position;
		const x = f32(target[0] - origin[0]);
		const y = f32(target[1] - origin[1]);
		const z = f32(target[2] - origin[2]);
		const distance = f32(Math.sqrt(f32(f32(f32(y * y) + f32(x * x)) + f32(z * z))));
		this.travelFrames = toInt(f32(distance * 0.5));
		// the direction, normalised (summed x, y, z), at 2 units a tick
		const scale = f32(1 / f32(Math.sqrt(f32(f32(f32(x * x) + f32(y * y)) + f32(z * z)))));
		this.velocityX = f32(f32(scale * x) * 2);
		this.velocityY = f32(f32(scale * y) * 2);
		this.velocityZ = f32(f32(scale * z) * 2);
		shuriken.m_angle = f32(rt.ScreenAngle(origin, target));
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		if (this.frame >= this.travelFrames) {
			if (!this.second) {
				if (this.first) {
					rt.FreeParticle(this.first);
					this.first = null;
				}
				const burst = rt.CreateEZ2STRParticle(this.sourcePositionVector, STR_FLAGS);
				this.second = burst;
				if (burst) {
					burst.Load('SHINKIRO_SHIRANUI\\SS_FUUMASHOUAKU\\fuumashouaku_00\\fuumashouaku_00.str');
					burst.m_loop = 1;
					this.AddEvent(0, 'effect\\SHINKIRO_SHIRANUI\\SS_FUUMASHOUAKU.wav', this.travelFrames + 1, 0);
				}
			} else if (this.second.m_frame === 1) {
				this.frame = this.travelFrames;
			}
		} else if (this.first) {
			const position = this.first.position;
			position.x = f32(position.x + this.velocityX);
			position.z = f32(position.z + this.velocityZ);
			position.y = f32(position.y + this.velocityY);
		}
		this.first?.Process(0, 0, 0);
		this.second?.Process(0, 0, 0);
	}

	Render() {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		this.first?.DrawScreen(view);
		this.second?.DrawScreen(view);
	}

	Close() {
		for (const name of ['first', 'second']) {
			if (this[name]) {
				rt.FreeParticle(this[name]);
				this[name] = null;
			}
		}
	}
}

/** the length of b - a (float sums; the order of the first two squares does not change them) */
function lengthBetween(a, b) {
	const x = f32(b.x - a.x);
	const y = f32(b.y - a.y);
	const z = f32(b.z - a.z);
	return f32(Math.sqrt(f32(f32(f32(x * x) + f32(y * y)) + f32(z * z))));
}

/**
 * Storm Cannon (CStormCannonEffect): two looping .strs on the screen, a base (flags 13) and the cannon, moving
 * from the effect's place toward the source at 1.7 units a tick, 1.5 units left of it and 17 up; past the
 * source they fade by 10 of 255 a tick, and the effect ends when they are gone
 */
export class StormCannon extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.direction = { x: 0, y: 0, z: 0 };
		this.origin = { x: 0, y: 0, z: 0 };
		this.speed = 0;
		this.distance = 0;
	}

	Open() {
		for (const [file, flags] of [
			['stormcannon\\stormcannon_bottom\\stormcannon_bottom.str', 13],
			['stormcannon\\stormcannon\\stormcannon.str', STR_FLAGS]
		]) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, flags);
			if (emitter) {
				emitter.Load(file);
				emitter.m_loop = 1;
				this.emitters.push(emitter);
			}
		}
		const from = this.positionVector;
		const to = this.sourcePositionVector;
		const scale = f32(1 / lengthBetween(from, to));
		this.direction = {
			x: f32(scale * f32(to.x - from.x)),
			y: f32(scale * f32(to.y - from.y)),
			z: f32(scale * f32(to.z - from.z))
		};
		this.origin = { x: from.x, y: from.y, z: from.z };
		this.speed = 1.7;
		this.distance = lengthBetween(from, to);
		this.baseAlpha = 255;
		this.AddEvent(0, 'effect\\AG_STORM_CANNON.wav', 0, 0);
	}

	IsAlive() {
		return this.baseAlpha > 0;
	}

	OnProcess() {
		const speed = f32(this.speed);
		const at = this.positionVector;
		at.x = f32(at.x + f32(speed * this.direction.x));
		at.y = f32(at.y + f32(speed * this.direction.y));
		at.z = f32(at.z + f32(speed * this.direction.z));
		this.positionVector = at;
		if (lengthBetween(this.origin, at) > this.distance) {
			this.baseAlpha = Math.max(this.baseAlpha - 10, 0);
		}
		for (const emitter of this.emitters) {
			emitter.m_alpha = f32(this.baseAlpha / 255);
			emitter.position.x = f32(this.position[0] - 1.5);
			emitter.position.y = f32(this.position[1] - 17);
			emitter.position.z = f32(this.position[2] + 0);
			emitter.Process(0, 0, 0);
		}
	}

	Render() {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		for (const emitter of this.emitters) {
			emitter.DrawScreen(view);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** a point into the camera's space, summed as the client does (x: x first; y and z: y first) */
function toView(m, p) {
	return {
		x: f32(f32(f32(f32(p.x * m[0]) + f32(p.y * m[3])) + f32(p.z * m[6])) + m[9]),
		y: f32(f32(f32(f32(p.y * m[4]) + f32(p.x * m[1])) + f32(p.z * m[7])) + m[10]),
		z: f32(f32(f32(f32(p.y * m[5]) + f32(p.x * m[2])) + f32(p.z * m[8])) + m[11])
	};
}

/** a camera-space point back into the world, by the view's inverse (each axis y first) */
function toWorld(m, p) {
	return {
		x: f32(f32(f32(f32(p.y * m[3]) + f32(p.x * m[0])) + f32(p.z * m[6])) + m[9]),
		y: f32(f32(f32(f32(p.y * m[4]) + f32(p.x * m[1])) + f32(p.z * m[7])) + m[10]),
		z: f32(f32(f32(f32(p.y * m[5]) + f32(p.x * m[2])) + f32(p.z * m[8])) + m[11])
	};
}

/** v by the matrix's rotation and translation (x, then y, then z, then the translation) */
function transformPoint(m, v) {
	return {
		x: f32(f32(f32(f32(v.x * m[0]) + f32(v.y * m[3])) + f32(v.z * m[6])) + m[9]),
		y: f32(f32(f32(f32(v.x * m[1]) + f32(v.y * m[4])) + f32(v.z * m[7])) + m[10]),
		z: f32(f32(f32(f32(v.x * m[2]) + f32(v.y * m[5])) + f32(v.z * m[8])) + m[11])
	};
}

const scaled = (v, s) => ({ x: f32(v.x * s), y: f32(v.y * s), z: f32(v.z * s) });

/**
 * A .str thrown in an arc (the client's BezierArcThrowEffect): a looping .str flying over 15 ticks (progress 1 down
 * to 0, 0.07 a tick) on a quadratic Bézier from a point 10 units above its character on the screen to its target
 * (SetTarget), the middle point swung a third of a turn either way (the side the target is on the screen), and
 * freed on arrival; it stops if its character goes
 */
export class BezierArcThrow extends CEffect {
	constructor(name) {
		super(0);
		this.active = false;
		this.progress = 0;
		this.particle = null;
		this.name = name;
		this.target = { x: 0, y: 0, z: 0 };
	}

	Open() {
		this.particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!this.particle) {
			return;
		}
		this.particle.Load(this.name);
		this.particle.m_loop = 1;
		this.target = { x: 0, y: 0, z: 0 };
		this.progress = 1;
		this.active = true;
	}

	/** the client keeps it as floats */
	SetTarget(target) {
		this.target = { x: f32(target.x), y: f32(target.y), z: f32(target.z) };
	}

	OnProcess() {
		if (!this.active) {
			return;
		}
		const actor = rt.FindRenderObject(this.actor);
		if (!actor || !this.particle) {
			this.active = false;
			return;
		}
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const view = frame.view.values;
		const target = this.target;
		const from = toView(view, actor.render.position);
		const targetX = f32(
			f32(f32(f32(target.y * view[3]) + f32(target.x * view[0])) + f32(target.z * view[6])) + view[9]
		);
		const swing = new Matrix();
		swing.MakeYRotation(f32(f32(targetX >= from.x ? 240 / 180 : 120 / 180) * PI));
		from.y = f32(from.y - 10);
		const control = toWorld(frame.inverse.values, from);
		this.progress = f32(this.progress - 0.07000000029802322);
		// the target to the control point, swung round the target
		const delta = {
			x: f32(target.x - control.x),
			y: f32(target.y - control.y),
			z: f32(target.z - control.z)
		};
		const lengthSquared = f32(f32(f32(delta.y * delta.y) + f32(delta.x * delta.x)) + f32(delta.z * delta.z));
		const length = f32(Math.sqrt(lengthSquared));
		const inverse = f32(1 / f32(Math.sqrt(lengthSquared)));
		const turned = transformPoint(swing.values, {
			x: f32(f32(delta.x * inverse) * length),
			y: f32(f32(delta.y * inverse) * length),
			z: f32(f32(delta.z * inverse) * length)
		});
		const t = this.progress;
		const u = f32(1 - t);
		const first = scaled(target, f32(Math.pow(u, 2)));
		const last = scaled(control, f32(Math.pow(t, 2)));
		const middle = scaled(
			{ x: f32(turned.x + target.x), y: f32(turned.y + target.y), z: f32(turned.z + target.z) },
			f32(f32(t + t) * u)
		);
		const at = this.particle.position;
		at.x = f32(f32(middle.x + last.x) + first.x);
		at.y = f32(f32(middle.y + last.y) + first.y);
		at.z = f32(f32(middle.z + last.z) + first.z);
		this.particle.Process(0, 0, 0);
		if (this.progress <= 0) {
			rt.FreeParticle(this.particle);
			this.particle = null;
		}
	}

	Render() {
		if (this.particle) {
			this.particle.DrawScreen(rt.g_modeMgr.GetGameMode().camera.frame.view);
		}
	}

	Close() {
		if (this.particle) {
			rt.FreeParticle(this.particle);
			this.particle = null;
		}
	}
}

/** Thundering Orb's orb (CThunderingOrb; EF_KR_THUNDERING_ORB 2441) */
export class ThunderingOrb extends BezierArcThrow {
	constructor() {
		super('DRUID\\KR_THUNDERING_ORB\\thundering_orb_orb\\thundering_orb_small.str');
	}
}

/** Wind Bomb's tornado (CWindBomb; EF_DR_WIND_BOMB 2468) */
export class WindBomb extends BezierArcThrow {
	constructor() {
		super('DRUID\\DR_WIND_BOMB\\wind_bomb_tornado\\wind_bomb_tornado.str');
	}
}

/** Chop Chop's ring (the client's GetRing(3)): the cells up to 3 out, but not the 3 by 3 around (0, 1) */
function onClawRing(x, y) {
	return Math.abs(x) <= 3 && Math.abs(y) <= 3 && !(Math.abs(x) <= 1 && y >= 0 && y <= 2);
}

/**
 * Chop Chop's claw marks (CChopChopClawMarks, the client's CharacterParticleBundle; EF_KR_CHOP_CHOP 2466): a
 * chop_chop.str every 30 ms on a random cell of a ring round the character (5 units a cell, on the screen's plane,
 * moved by the chop_chop record's offset), turned at random, each until its .str is over; for effectLifetime
 * seconds while its character is there
 */
export class ChopChop extends CEffect {
	constructor() {
		super(0);
		this.startTime = 0;
		this.elapsedFrames = 0;
		this.particles = [];
		this.lastSpawnTime = 0;
		this.offsetX = 0;
		this.offsetY = 0;
	}

	Open() {
		this.elapsedFrames = 0;
		this.startTime = rt.timeGetTime();
		const info = rt.g_ez2strEffectMgr.FindById(rt.g_ez2strEffectMgr.EffectId('chop_chop'));
		if (info) {
			this.offsetX = info.offsetX;
			this.offsetY = info.offsetY;
		}
	}

	IsAlive() {
		return this.ActorExists() && this.effectLifetime * 1000 >= rt.timeGetTime() - this.startTime;
	}

	/** a mark on a random cell of the ring (a cell 1 to 3 out each way, drawn again until it is on it) */
	spawn() {
		const mark = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!mark) {
			return;
		}
		let x;
		let y;
		do {
			const positiveX = Math.max(rt.rand() % 2, 0);
			x = Math.max(rt.rand() % 4, 1);
			x = positiveX ? x : -x;
			const positiveY = Math.max(rt.rand() % 2, 0);
			y = Math.max(rt.rand() % 4, 1);
			y = positiveY ? y : -y;
		} while (!onClawRing(x, y));
		mark.Load('DRUID\\KR_CHOP_CHOP\\chop_chop\\chop_chop.str');
		mark.offset.x = f32(x * 5);
		mark.offset.y = f32(y * 5);
		mark.offset.z = 0;
		mark.m_angle = Math.max(rt.rand() % 360, 0);
		this.particles.push(mark);
	}

	/** the mark on the screen's plane through the character, moved by the offset and its cell */
	place(mark) {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const at = transformPoint(frame.view.values, this.positionVector);
		at.x = f32(at.x + this.offsetX);
		at.y = f32(at.y - this.offsetY);
		at.x = f32(at.x + mark.offset.x);
		at.y = f32(at.y + mark.offset.y);
		at.z = f32(at.z + mark.offset.z);
		const position = transformPoint(frame.inverse.values, at);
		mark.position.x = position.x;
		mark.position.y = position.y;
		mark.position.z = position.z;
	}

	OnProcess() {
		const milliseconds = rt.timeGetTime() - this.startTime;
		if (milliseconds >= this.lastSpawnTime + 30) {
			this.spawn();
			this.lastSpawnTime = milliseconds;
		}
		this.particles = this.particles.filter(mark => {
			if (mark.life < 0) {
				rt.FreeParticle(mark);
				return false;
			}
			return true;
		});
		for (const mark of this.particles) {
			this.place(mark);
			mark.Process(0, 0, 0);
		}
		++this.elapsedFrames;
	}

	Render() {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		for (const mark of this.particles) {
			mark.DrawScreen(view);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

registerAllocator(EF.EF_KR_CHOP_CHOP, ChopChop);
registerAllocator(EF.EF_KR_THUNDERING_ORB, ThunderingOrb);
registerAllocator(EF.EF_DR_WIND_BOMB, WindBomb);
registerAllocator(EF.EF_CRESCIVEBOLT, CresciveBolt);
registerAllocator(EF.EF_STORM_CANNON, StormCannon);
registerAllocator(1125, NyangGrass);
registerAllocator(EF.EF_SS_FUUMASHOUAKU, FuumaShouaku);
registerAllocator(EF.EF_COMPETENTIA_EFFECT, Competentia);
registerAllocator(EF.EF_CHANGE_SIZE, ChangeSizeEffect);
