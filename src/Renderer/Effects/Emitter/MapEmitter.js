/**
 * Renderer/Effects/Emitter/MapEmitter.js
 *
 * A map's particle emitter: effect id 974 (EF_EMITTER), placed by a map's .rsw and set up by the map's
 * EffectTool script (SetEmitterInfo: texture, colour, rate, size, lifetime, speed, gravity...). Smoke,
 * steam, snow, dust and the like on 272 maps.
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against
 * captures of the client (tests/db/EmitterCapture.test.js) and against the reference port of the
 * client's emitter, frame by frame (tests/renderer/MapEmitterDiff.test.js).
 *
 * How an emitter behaves:
 * - It owns a fixed set of particles (MAXPARTICLE, 40 unless the script says otherwise). Every tick
 *   (60 a second) it wakes a random number of sleeping ones, EMITRATE a second with the fraction carried
 *   to the next tick, always the sleeping particle first in the set's order.
 * - A woken particle starts at the emitter, at a random spot within EMITRADIUS and 10 units lower, with a
 *   random lifetime (LIFETIME, seconds), size (SIZE) and velocity (between SPAWNDIR1 and SPAWNDIR2).
 *   Every tick it moves by its velocity times SPEED, and GRAVITY changes the velocity.
 * - Its alpha rises by 255 a second, and falls by as much once less than a second is left. A particle
 *   past its lifetime falls asleep. With ETERNITY a particle shows the colour's alpha at once and stays
 *   awake while the player is near.
 * - Every particle is drawn every frame, asleep or not (one asleep has faded out): a quad of its size
 *   facing the camera, or with BILLBOARD_OFF a quad turned by ROTATE_ANGLE.
 * - With the player more than 130 units away it wakes no more particles, and it is hidden once all are
 *   asleep.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and random numbers come from
 * the client's rand() in the client's order: that is what makes the quads land where the client's do.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** a tick, in seconds */
const TICK = f(1 / 60);
/** the alpha a particle gains or loses in a tick */
const FADE = f(TICK * 255);
/** EMITRADIUS's height is measured from 10 units under the emitter */
const SPAWN_DROP = 10;
/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** the queue flags of a particle's quad: alpha blended (1) with its own blend (4) */
const QUAD_FLAGS = 5;
/** a quad's corners, in its own space: top left, top right, bottom left, bottom right */
const CORNERS = [
	[-1, 1, 1],
	[1, 1, 1],
	[-1, -1, 1],
	[1, -1, 1]
];
/** the texture coordinates of the corners */
const CORNER_UV = [
	[0, 0],
	[1, 0],
	[0, 1],
	[1, 1]
];

function degreesToRadians(degrees) {
	return f(f(degrees / 180) * PI);
}

/** a vertex as the effect queue takes it: screen x, y, depth, 1/w, colour, specular, texture coordinates */
function newVertex() {
	return { x: 0, y: 0, z: 0, rhw: 0, diffuse: 0, specular: 0xff000000, u: 0, v: 0 };
}

let lastOrder = 0;

/** One particle of an emitter. Asleep, it keeps its last state and is still drawn. */
class EmitterParticle {
	constructor(at) {
		/** where it stands in the emitter's set: sleeping particles wake in this order */
		this.address = ++lastOrder;
		this.awake = false;
		this.position = vec3(at.x, at.y, at.z);
		/** how far it has drifted from the emitter */
		this.offset = vec3();
		this.velocity = vec3();
		this.speed = 0;
		/** seconds; 0 lives forever */
		this.life = 0;
		/** ticks since it woke */
		this.age = 0;
		this.scale = 1;
		this.red = 255;
		this.green = 255;
		this.blue = 255;
		this.alpha = 255;
		this.texture = null;
		this.sourceBlend = 5;
		this.destinationBlend = 2;
		/** its size and turn, and with a fixed turn its place */
		this.transform = new Matrix();
		this.primitive = rt.g_renderer.primitives.AcquireLocal();
		this.primitive.quad.forEach(vertex => Object.assign(vertex, newVertex()));
		this.primitive.primitiveType = 5; // a triangle strip
	}

	/** whether its lifetime has not run out */
	get alive() {
		return this.life === 0 || f(this.life * 60) > this.age;
	}
}

/** The emitter's particles in the order sleeping ones wake, and how many are awake */
class ParticleSet {
	constructor() {
		this.particles = [];
		this.active = 0;
	}

	add(particle) {
		if (!this.particles.includes(particle)) {
			particle.awake = false;
			this.particles.push(particle);
			this.Sort();
		}
	}

	/** order again by address (a capture's replay gives the client's) */
	Sort() {
		this.particles.sort((a, b) => a.address - b.address);
	}

	clear() {
		this.particles = [];
		this.active = 0;
	}

	/** the first sleeping particle, now awake */
	wake() {
		if (this.active >= this.particles.length) {
			return null;
		}
		const particle = this.particles.find(p => !p.awake);
		if (particle) {
			particle.awake = true;
			++this.active;
		}
		return particle || null;
	}

	sleep(particle) {
		if (particle.awake) {
			particle.awake = false;
			--this.active;
		}
	}

	wakeAll() {
		for (const particle of this.particles) {
			particle.awake = true;
		}
		this.active = this.particles.length;
	}
}

export class MapEmitter extends CEffect {
	/** @param {number} [id] the effect id (another for a kind of emitter built on this one) */
	constructor(id = EF.EF_EMITTER) {
		super(id);
		// what an emitter does until its script says otherwise
		this.velocityMin = vec3(-2, 2, -2);
		this.velocityMax = vec3(2, -1, 2);
		this.acceleration = vec3(f(0.7), -2, 1);
		this.spread = vec3(-1, 2, -1);
		this.rateMin = 20;
		this.rateMax = 100;
		this.scaleMin = 3;
		this.scaleMax = 8;
		this.lifeMin = 5;
		this.lifeMax = 10;
		this.width = 1;
		this.height = 1;
		this.red = 255;
		this.green = 255;
		this.blue = 255;
		this.alpha = 255;
		this.texture = 'smoke2.bmp';
		this.sourceBlend = 5;
		this.destinationBlend = 2;
		this.count = 40;
		this.particleSpeed = 1;
		/** 1: drawn with a depth */
		this.depth = 1;
		/** 1 (BILLBOARD_OFF): the quads keep the rotation below instead of facing the camera */
		this.billboard = 0;
		/** degrees about x, y and z */
		this.rotation = new Float32Array(3);
		/** 1 (ETERNITY): particles show at once and stay */
		this.fixedAlpha = 0;
		/** ticks it lasts; -1 forever */
		this.duration = -1;
		/** a part of a particle not yet due */
		this.emitCarry = 0;
		this.particles = [];
		this.pool = new ParticleSet();
	}

	SetTexture(name) {
		this.texture = name;
	}

	/** MAXPARTICLE: a new set of particles */
	SetCount(count) {
		if (this.count !== count) {
			this.count = count;
			this.Close();
			this.Open();
		}
	}

	SetParticleSpeed(speed) {
		if (this.particleSpeed !== speed) {
			this.particleSpeed = speed;
			for (const particle of this.particles) {
				particle.speed = speed;
			}
		}
	}

	/** the set of particles, each placed as if just woken (but asleep) */
	Open() {
		for (let i = 0; i < this.count; ++i) {
			const particle = new EmitterParticle(this.positionVector);
			particle.speed = this.particleSpeed;
			this.place(particle);
			this.pool.add(particle);
			this.particles.push(particle);
		}
	}

	Close() {
		this.particles = [];
		this.pool.clear();
	}

	/** INIT: every particle placed again; with ETERNITY and no rate, all awake */
	ResetParticles() {
		if (this.fixedAlpha === 1 && this.rateMin === 0 && this.rateMax === 0) {
			this.pool.wakeAll();
		}
		for (const particle of this.particles) {
			this.place(particle);
			if (particle.awake && (particle.alive || this.fixedAlpha === 1)) {
				particle.alpha = this.alpha;
			}
		}
	}

	IsAlive() {
		if (this.duration > 0 && this.frame > this.duration) {
			return false;
		}
		return this.ActorExists();
	}

	/** far from the player it wakes no more, and hides once all are asleep */
	CheckRange() {
		if (this.InRange()) {
			this.outsideRange = 0;
			this.emissionStopped = 0;
			return;
		}
		this.emissionStopped = 1;
		if (this.pool.active === 0) {
			this.outsideRange = 1;
		}
	}

	/** a tick: wake the particles due, then move every one */
	OnProcess() {
		if (!this.emissionStopped) {
			const rate = f(toInt(rt.RandomRange(this.rateMin, this.rateMax)) * TICK);
			let due = toInt(rate);
			const carry = f(f(rate - due) + this.emitCarry);
			this.emitCarry = carry;
			if (carry > 1) {
				const whole = toInt(carry);
				due += whole;
				this.emitCarry = f(carry - whole);
			}
			for (let i = 0; i < due; ++i) {
				const particle = this.pool.wake();
				if (particle) {
					this.place(particle);
					if (this.fixedAlpha === 1) {
						particle.alpha = this.alpha;
					}
				}
			}
		}
		for (const particle of this.particles) {
			this.move(particle);
		}
	}

	/** a particle's start: its random lifetime, size, velocity and spot, invisible */
	place(particle) {
		const from = particle.position;
		from.x = this.position[0];
		from.y = this.position[1];
		from.z = this.position[2];
		particle.texture = rt.g_texMgr.Load(this.texture, 0, 0, 1, 0);
		particle.life = rt.RandomRange(this.lifeMin, this.lifeMax);
		particle.scale = rt.RandomRange(this.scaleMin, this.scaleMax);
		const velocity = particle.velocity;
		velocity.x = rt.RandomRange(this.velocityMin.x, this.velocityMax.x);
		velocity.y = rt.RandomRange(this.velocityMin.y, this.velocityMax.y);
		velocity.z = rt.RandomRange(this.velocityMin.z, this.velocityMax.z);
		const spread = this.spread;
		const x = f(0 + rt.RandomRange(-spread.x, spread.x));
		const y = f(0 + f(rt.RandomRange(-spread.y, spread.y) - SPAWN_DROP));
		const z = f(0 + rt.RandomRange(-spread.z, spread.z));
		particle.offset.x = x;
		particle.offset.y = y;
		particle.offset.z = z;
		particle.alpha = 0;
		particle.age = 0;
		if (this.sourceBlend !== -1) {
			particle.sourceBlend = this.sourceBlend;
		}
		if (this.destinationBlend !== -1) {
			particle.destinationBlend = this.destinationBlend;
		}
	}

	/** a particle's tick: fade, drift, and its quad's size and turn */
	move(particle) {
		const at = particle.position;
		at.x = this.position[0];
		at.y = this.position[1];
		at.z = this.position[2];
		if (particle.awake) {
			if (!particle.alive && (!this.fixedAlpha || this.emissionStopped)) {
				this.pool.sleep(particle);
			} else {
				this.tint(particle);
				if (!this.fixedAlpha) {
					particle.alpha = this.fade(particle);
				}
				this.drift(particle);
				this.shape(particle);
			}
		}
		++particle.age;
	}

	/** the emitter's colour; a part given as -1 is left as it was */
	tint(particle) {
		const red = (toInt(this.red) << 16) >> 16;
		const green = (toInt(this.green) << 16) >> 16;
		const blue = (toInt(this.blue) << 16) >> 16;
		if (red !== -1) {
			particle.red = red;
		}
		if (green !== -1) {
			particle.green = green;
		}
		if (blue !== -1) {
			particle.blue = blue;
		}
	}

	/** the alpha after a tick: rising, or falling in the last second */
	fade(particle) {
		if (f(f(particle.life * 60) - particle.age) < 60) {
			return Math.max(toInt(f(particle.alpha - FADE)), 0);
		}
		return Math.min(toInt(f(FADE + particle.alpha)), 255);
	}

	/** the particle's drift grows by its velocity; gravity changes the velocity */
	drift(particle) {
		const { offset, position, velocity } = particle;
		const speed = particle.speed;
		offset.x = f(offset.x + f(f(velocity.x * speed) * TICK));
		offset.y = f(offset.y + f(f(velocity.y * speed) * TICK));
		offset.z = f(offset.z + f(f(velocity.z * speed) * TICK));
		position.x = f(position.x + offset.x);
		position.y = f(position.y + offset.y);
		position.z = f(position.z + offset.z);
		velocity.x = f(velocity.x + f(this.acceleration.x * TICK));
		velocity.y = f(velocity.y + f(this.acceleration.y * TICK));
		velocity.z = f(velocity.z + f(this.acceleration.z * TICK));
	}

	/**
	 * The quad's size and turn. Facing the camera: tilted by the camera's pitch here, turned by its yaw
	 * and placed when drawn. Turned (BILLBOARD_OFF): the fixed rotation and the particle's place.
	 */
	shape(particle) {
		const width = f(particle.scale * this.width);
		const height = f(particle.scale * this.height);
		const transform = particle.transform;
		if (this.billboard === 1) {
			transform.SetScale(width, height, 1);
			transform.AppendXRotation(rt.GetRadian(toInt(this.rotation[0])));
			transform.AppendYRotation(rt.GetRadian(toInt(this.rotation[1])));
			transform.AppendZRotation(rt.GetRadian(toInt(this.rotation[2])));
			transform.AppendTranslate(particle.position);
			return;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		const tilt = new Matrix().MakeXRotation(degreesToRadians(camera.pitch));
		transform.Compose(new Matrix().SetScale(width, height, 1), tilt);
	}

	Render() {
		for (const particle of this.particles) {
			this.draw(particle);
		}
	}

	/** a particle's quad to the effect queue, in screen space; none when a corner is behind the camera */
	draw(particle) {
		const gameCamera = rt.g_modeMgr.GetGameMode().camera;
		let local = particle.transform;
		if (this.billboard !== 1) {
			const at = particle.position;
			const facing = new Matrix().AppendYRotation(degreesToRadians(gameCamera.camera.yaw));
			facing.Compose(facing, new Matrix().MakeTranslate(at.x, at.y, at.z));
			local = new Matrix().Compose(particle.transform, facing);
		}
		const toScreen = new Matrix().Compose(local, gameCamera.frame.view);
		const color = ((((((particle.alpha << 8) | particle.red) << 8) | particle.green) << 8) | particle.blue) >>> 0;
		const primitive = particle.primitive;
		for (let i = 0; i < 4; ++i) {
			const vertex = primitive.vertices[i];
			const [x, y, z] = CORNERS[i];
			vertex.diffuse = color;
			vertex.specular = 0xff000000;
			vertex.u = CORNER_UV[i][0];
			vertex.v = CORNER_UV[i][1];
			rt.g_renderer.Project(vec3(x, y, z), toScreen.values, vertex);
			const rhw = f(0 + vertex.rhw);
			vertex.rhw = rhw;
			if (rhw < 0) {
				return;
			}
			vertex.z = this.depth ? rt.RhwToDepth(rhw) : 0;
		}
		primitive.texture = particle.texture;
		primitive.sourceBlend = particle.sourceBlend >>> 0;
		primitive.destinationBlend = particle.destinationBlend >>> 0;
		rt.g_renderer.Submit(primitive, QUAD_FLAGS);
	}
}

registerAllocator(EF.EF_EMITTER, MapEmitter);

export default MapEmitter;
