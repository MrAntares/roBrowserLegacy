/**
 * Renderer/Effects/Client/StrFieldEffects.js
 *
 * Skill effects the client draws with its CEffect classes (EffectLists) out of many .str particles, placed,
 * spawned or swapped as they play:
 * - Gale Storm (EF_GALE_STORM 1973, CGaleStorm): storms and arrows at random places over the area (5 to 11
 *   cells by level) for the effect's lifetime;
 * - Pneumaticus Procella (EF_PNEUMATICUS_PROCELLA 1957, CPneumaticusProcellaEffect): its ground, and forty
 *   gusts at random offsets, in four waves;
 * - Hawk Boomerang (EF_HAWK_BOOMERANG 1968, CHawkVumerangEffect): hawks circling from the target round to the
 *   caster, fading one after another;
 * - Gravity Control (EF_GRAVITY_CONTROL 1201, EF_BLOCK_SEAL_GRAVITY_CONTROL 2400, CGravityControlEffect): the
 *   character lifted up to 20 units, with a looping .str on it;
 * - From the Abyss (EF_FROM_THE_ABYSS_EFFECT 2109, CFromTheAbyssEffect): up to five shadow balls about the
 *   character, made and broken as its level goes up and down;
 * - the dropped item's beam (EF_DROPITEM_PINK 1186, _YELLOW 1189, _PURPLE 1190, _BLUE 1869, _GREEN 1870,
 *   _RED 1871, CDropItemEffect): its two looping .strs while the item lies there;
 * - a costume's footprints (EF_FOOTPRINT_STR 2412, CFootprintStrEffect): the .strs the hat effect's Lua names,
 *   one each stride, left and right of the way the character walks;
 * - Servant Weapon (EF_SERVANTWEAPON 1694, CServantWeaponEffect): five weapons over the character, and their
 *   shots;
 * - Servant Weapon, the Dragon Knight's (EF_DK_SERVANTWEAPON 2460, CServantWeaponNewEffect): up to five
 *   weapons circling the character, each shot off in turn.
 *
 * Written for roBrowser to draw what the official client draws (its GaleStorm.cpp, PneumaticusProcellaEffect.cpp,
 * HawkVumerangEffect.cpp, GravityControlEffect.cpp, FromTheAbyssEffect.cpp, DropItemEffect.cpp,
 * FootprintStrEffect.cpp, ServantWeaponEffect.cpp and ServantWeaponNewEffect.cpp), checked frame by frame
 * against the reference port of those classes (tests/renderer/StrFieldEffectsDiff.test.js). The numbers are
 * single precision, rounded at each step, and random numbers come from the client's rand() in the client's
 * order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, mapAt, mapFind, toInt, toUint32, vcopy, vec3 } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** a full turn as the client's float holds it */
const TURN = 6.283184051513672;
/** a .str particle's flags: alpha blended (1), with depth (4) */
const STR_FLAGS = 5;
/** a ground .str's flags: alpha blended (1), with depth (4), on the ground (8) */
const GROUND_FLAGS = 13;

/** a particle lives while its life (seconds, 0: for ever) is not over */
function isActive(particle) {
	return particle.life === 0 || f32(particle.life * 60) > particle.elapsedFrames;
}

function view() {
	return rt.g_modeMgr.GetGameMode().camera.frame.view;
}

/** a point through a camera matrix (rotation, then translation) */
function transform(matrix, point) {
	const m = matrix.values;
	return vec3(
		f32(f32(f32(f32(point.x * m[0]) + f32(point.y * m[3])) + f32(point.z * m[6])) + m[9]),
		f32(f32(f32(f32(point.x * m[1]) + f32(point.y * m[4])) + f32(point.z * m[7])) + m[10]),
		f32(f32(f32(f32(point.x * m[2]) + f32(point.y * m[5])) + f32(point.z * m[8])) + m[11])
	);
}

/** a particle at the effect moved by an offset in the camera's space (across, up, toward the camera) */
function placeInView(effect, particle, offset) {
	const at = transform(view(), effect.positionVector);
	at.x = f32(at.x + offset.x);
	at.y = f32(at.y + offset.y);
	at.z = f32(at.z + offset.z);
	const world = transform(rt.g_modeMgr.GetGameMode().camera.frame.inverse, at);
	particle.position.x = world.x;
	particle.position.y = world.y;
	particle.position.z = world.z;
}

/** ticks of the particles, freeing (and dropping) those that have played */
function processLiving(particles, x, y, z) {
	return particles.filter(particle => {
		if (isActive(particle)) {
			particle.Process(x, y, z);
			return true;
		}
		rt.FreeParticle(particle);
		return false;
	});
}

/** how many cells across Gale Storm covers, by level (1 to 10; past 10, 10's) */
const GALE_CELLS = [5, 5, 5, 5, 7, 7, 7, 9, 9, 11];

/**
 * Gale Storm (CGaleStorm): while the effect lasts, a storm every 100 / cells frames and an arrow every 30 /
 * cells frames, each at a random place over the area (5 units a cell); an arrow now and then (1 in 7) with its
 * sound. It ends once its time is over and all have played.
 */
export class GaleStorm extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.count = 0;
	}

	Open() {
		const level = Math.min(toUint32(this.effectLevel), 10);
		// level 0 reads before the table, as the client does: no storms then
		this.count = GALE_CELLS[(level - 1) >>> 0];
	}

	IsAlive() {
		if (this.frame > this.effectLifetime && this.emitters.length === 0) {
			return false;
		}
		return this.ActorExists();
	}

	/** a random place over the area */
	scatter() {
		const at = vcopy(this.positionVector);
		const span = Math.imul(this.count, 5);
		at.x = f32(f32((rt.rand() % (span + 1)) - f32(span * 0.5)) + at.x);
		at.z = f32(f32((rt.rand() % (span + 1)) - f32(span * 0.5)) + at.z);
		return at;
	}

	spawn(name) {
		const particle = rt.CreateEZ2STRParticle(this.scatter(), STR_FLAGS);
		if (particle) {
			particle.Load(name);
			this.emitters.push(particle);
		}
	}

	OnProcess() {
		const frame = this.frame;
		if (frame <= this.effectLifetime) {
			if (frame % toInt(100 / this.count) === 0) {
				this.spawn('galestorm\\galestorm\\galestorm.str');
			}
			if (frame % toInt(30 / this.count) === 0) {
				this.spawn('galestorm\\galestorm_arrow\\galestorm_arrow.str');
				if (rt.rand() % 7 === 0) {
					this.AddEvent(0, 'effect\\WH_GALESTORM.wav', this.frame + 1, 0);
				}
			}
		}
		this.emitters = processLiving(this.emitters, 0, 0, 0);
	}

	Render() {
		for (const emitter of this.emitters) {
			emitter.DrawScreen(view());
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** where Pneumaticus Procella's gusts may be, across and along (times its size) */
const GUSTS_X = [-12, -6, 0, 0, 6, 12];
const GUSTS_Z = [-12, -10, -6, -4, 0, 4, 6, 10, 12];

/**
 * Pneumaticus Procella (CPneumaticusProcellaEffect): its looping ground, sized by level, and forty gusts (one of
 * three .strs) 25 units up at random offsets, ten in each of four waves 3 s apart; all drawn from 80 pixels
 * higher
 */
export class PneumaticusProcella extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
		this.emitters = [];
	}

	Open() {
		const level = this.effectLevel;
		let scale = 1;
		if (level >= 1 && level <= 3) {
			scale = 0.6000000238418579;
		} else if (level >= 4 && level <= 6) {
			scale = 0.800000011920929;
		} else if (level === 10) {
			scale = 1.2000000476837158;
		}
		this.emitter = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
		if (this.emitter) {
			this.emitter.Load('pneumaticusprocella\\pneumaticusprocella_target\\pneumaticusprocella_target.str');
			this.emitter.m_loop = 1;
			this.emitter.m_scale = f32(scale);
		}
		scale += 0.6000000238418579;
		for (let i = 0; i < 40; ++i) {
			const x = scale * GUSTS_X[rt.rand() % 6];
			const z = scale * GUSTS_Z[rt.rand() % 9];
			const delay = (rt.rand() % 200) + (i + toInt(i / 10) * 20) * 100;
			const gust = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (gust) {
				gust.Load(
					`pneumaticusprocella\\pneumaticusprocella\\pneumaticusprocella_${Math.max(rt.rand() % 4, 1)}.str`
				);
				gust.m_delay = delay;
				gust.offset.x = f32(x);
				gust.offset.y = -25;
				gust.offset.z = f32(z);
				this.emitters.push(gust);
			}
		}
		this.AddEvent(0, 'effect\\CD_PNEUMATICUS_PROCELLA.wav', 0, 0);
	}

	OnProcess() {
		if (this.emitter) {
			this.emitter.Process(0, -80, 0);
		}
		// a gust that has played is freed, its place left empty
		this.emitters.forEach((gust, index) => {
			if (!gust) {
				return;
			}
			if (!isActive(gust)) {
				rt.FreeParticle(gust);
				this.emitters[index] = null;
				return;
			}
			gust.position.x = f32(this.position[0] + gust.offset.x);
			gust.position.y = f32(this.position[1] + gust.offset.y);
			gust.position.z = f32(this.position[2] + gust.offset.z);
			gust.Process(0, -80, 0);
		});
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
		for (const gust of this.emitters) {
			if (gust) {
				gust.DrawScreen(view());
			}
		}
	}

	Close() {
		if (this.emitter !== null) {
			rt.FreeParticle(this.emitter);
			this.emitter = null;
		}
		for (const gust of this.emitters) {
			if (gust !== null) {
				rt.FreeParticle(gust);
			}
		}
		this.emitters.length = 0;
	}
}

/**
 * Hawk Boomerang (CHawkVumerangEffect): its hawks on a circle through the target and the caster, from the target
 * round, a full turn over twice the effect's lifetime in ms; each frame the last hawk moves on to the front,
 * the hawks fading and shrinking down the line. A hawk past the turn stops (kept until the effect closes); the
 * effect ends with the last.
 *
 * Ten hawks, as the client: its constructor sets countLow 10 and countHigh 0, a union with the 64-bit count
 * that Open loops over (MonsterSkillEffects.h:576, MonsterSkillEffects.cpp:1809). The reference port is wrong
 * here: it keeps countLow apart from a count of 0, so it plays no hawk (and its push_front is not an array's).
 */
export class HawkBoomerang extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.finishedEmitters = [];
		this.count = 10;
		this.angularRange = TURN;
		this.orbitOffset = vec3();
		this.startTime = 0;
		this.orbitCenter = vec3();
		this.orbitRadius = 0;
		this.startAngle = 0;
	}

	Open() {
		this.startTime = rt.timeGetTime();
		const target = vec3(this.position[0], this.position[1], this.position[2]);
		const origin = vec3(this.sourcePosition[0], this.sourcePosition[1], this.sourcePosition[2]);
		this.orbitCenter.x = f32(f32(origin.x + target.x) * 0.5);
		this.orbitCenter.y = f32(f32(origin.y + target.y) * 0.5);
		this.orbitCenter.z = f32(f32(origin.z + target.z) * 0.5);
		const dx = f32(origin.x - target.x);
		const dy = f32(origin.y - target.y);
		const dz = f32(origin.z - target.z);
		this.orbitRadius = f32(f32(Math.sqrt(f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz)))) * 0.5);
		this.startAngle = Math.acos(f32(target.x - this.orbitCenter.x) / this.orbitRadius);
		if (this.orbitCenter.z > target.z) {
			this.startAngle = TURN - this.startAngle;
		}
		for (let i = 0; i < this.count; ++i) {
			const hawk = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			hawk.Open('hawkvumerang\\hawkvumerang\\hawkvumerang.str');
			hawk.m_angle = f32(360 - f32(f32(f32(this.startAngle) / PI) * 180));
			hawk.m_loop = 1;
			this.emitters.push(hawk);
		}
		this.AddEvent(0, 'effect\\WH_HAWKBOOMERANG.wav', 0, 0);
	}

	IsAlive() {
		return this.emitters.length !== 0;
	}

	OnProcess() {
		if (this.emitters.length === 0) {
			return;
		}
		const hawk = this.emitters.pop();
		const elapsed = (rt.timeGetTime() - this.startTime) >>> 0;
		let angle = (elapsed / Math.imul(this.effectLifetime, 2)) * this.angularRange;
		if (angle < this.angularRange) {
			angle += this.startAngle;
			if (angle > TURN) {
				angle -= TURN;
			}
			hawk.m_angle = f32(360 - f32(f32(f32(angle) / PI) * 180));
			const sine = f32(f32(Math.sin(f32(angle))) * this.orbitRadius);
			const cosine = f32(f32(Math.cos(f32(angle))) * this.orbitRadius);
			hawk.position.x = f32(f32(this.orbitCenter.x + cosine) + this.orbitOffset.x);
			hawk.position.y = f32(f32(this.orbitCenter.y + 0) + this.orbitOffset.y);
			hawk.position.z = f32(f32(this.orbitCenter.z + sine) + this.orbitOffset.z);
			this.emitters.unshift(hawk);
		} else {
			this.finishedEmitters.push(hawk);
		}
		let index = toInt((this.count - this.emitters.length) >>> 0);
		for (const current of this.emitters) {
			const alpha = f32(1 - f32(f32(1 / this.count) * index));
			current.m_scale = alpha;
			current.m_alpha = alpha;
			current.Process(0, 0, 0);
			++index;
		}
	}

	Render() {
		for (const hawk of this.emitters) {
			hawk.DrawScreen(view());
		}
	}

	Close() {
		this.finishedEmitters.forEach(rt.FreeParticle);
		this.finishedEmitters.length = 0;
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/**
 * Gravity Control (CGravityControlEffect): the character lifted half a unit a frame, up to 20 units over the
 * ground, and put back down on closing (with its sound, for Gravity Control's own id); Gravity Control's looping
 * telekinesis .str on it. The block seal's id only stays.
 */
export class GravityControl extends CEffect {
	constructor() {
		super(0);
		this.target = null;
		this.heightOffset = 0;
		this.minimumHeightOffset = -20;
	}

	Open() {
		if (this.id === EF.EF_GRAVITY_CONTROL) {
			const particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (particle) {
				particle.m_loop = 1;
				particle.Open('WL_TELEKINESIS_INTENSE.str');
				particle.InitParticleQuad(particle.vertices);
				this.target = particle;
			}
		} else if (this.id === EF.EF_BLOCK_SEAL_GRAVITY_CONTROL) {
			this.retained = 1;
		}
	}

	OnProcess() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		this.heightOffset = Math.max(f32(this.heightOffset - 0.5), this.minimumHeightOffset);
		const at = actor.render.position;
		const height = rt.g_modeMgr.GetGameMode().scene.terrain.Height(at.x, at.z);
		actor.positionDelta.x = 0;
		actor.positionDelta.y = toInt(this.heightOffset);
		actor.positionDelta.z = 0;
		at.y = f32(height + this.heightOffset);
		const target = this.target;
		if (target) {
			target.Process(0, 0, 0);
			target.position.x = this.position[0];
			target.position.y = this.position[1];
			target.position.z = this.position[2];
			++target.elapsedFrames;
		}
	}

	Render() {
		if (this.target) {
			this.target.DrawScreen(view());
		}
	}

	Close() {
		if (this.target) {
			rt.FreeParticle(this.target);
			this.target = null;
		}
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		const at = actor.render.position;
		at.y = rt.g_modeMgr.GetGameMode().scene.terrain.Height(at.x, at.z);
		actor.positionDelta.x = 0;
		actor.positionDelta.y = 0;
		actor.positionDelta.z = 0;
		if (this.id === EF.EF_GRAVITY_CONTROL) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				'effect\\t_\xb0\xf8\xb0\xdd\xb7\xc2.wav',
				f32(this.position[0] - player.x),
				0,
				f32(this.position[2] - player.z),
				250,
				40,
				1,
				0
			);
		}
	}
}

/** From the Abyss's balls: their size and where (across, up on the screen) about the character */
const ABYSS_BALLS = [
	[0.8, -4.8, -9.1],
	[0.6, -3.4, -12.8],
	[0.5, -0.7, -14],
	[0.7, 2.7, -14],
	[0.4, 4.3, -10]
].map(([scale, x, y]) => ({ scale: f32(scale), offset: vec3(f32(x), f32(y), 0) }));

/** what a From the Abyss ball plays: nothing, its making, its loop, its breaking */
const ABYSS_EMPTY = 0;
const ABYSS_MAKING = 1;
const ABYSS_LOOPING = 2;
const ABYSS_BREAKING = 3;

/**
 * From the Abyss (CFromTheAbyssEffect): a shadow ball for each level (up to five) about the character, kept at
 * its place on the screen; a new ball is made then loops, a ball taken away breaks. It stays while its character
 * does.
 */
export class FromTheAbyss extends CEffect {
	constructor() {
		super(0);
		this.maxLevel = 5;
		this.level = 0;
		/** the balls (a map by index, as the client's: { first: index, second: { kind, emitter } }) */
		this.particles = [];
	}

	Open() {
		this.retained = 1;
	}

	/** the ball's entry, made empty when it has none */
	ball(index) {
		return mapAt(this.particles, index, () => ({ kind: ABYSS_EMPTY, emitter: null })).second;
	}

	/** a ball's .str with the size and place of another */
	replace(name, scale, offset) {
		const emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (emitter) {
			emitter.Load(`from_the_abyss\\${name}\\${name}.str`);
			emitter.m_scale = f32(scale);
			emitter.offset.x = offset.x;
			emitter.offset.y = offset.y;
			emitter.offset.z = offset.z;
		}
		return emitter;
	}

	SetLevel(level) {
		if (level < 0 || this.maxLevel < level) {
			return;
		}
		for (let index = this.level; index < level; ++index) {
			const found = mapFind(this.particles, index);
			if (found !== this.particles.length && this.particles[found].second.emitter) {
				rt.FreeParticle(this.particles[found].second.emitter);
			}
			const { scale, offset } = ABYSS_BALLS[index];
			const emitter = this.replace('from_the_abyss_shadowball_create', scale, offset);
			if (emitter) {
				const ball = this.ball(index);
				ball.emitter = emitter;
				ball.kind = ABYSS_MAKING;
			}
		}
		for (let index = this.level - 1; index > level - 1; --index) {
			const found = mapFind(this.particles, index);
			if (found !== this.particles.length && this.particles[found].second.emitter) {
				const previous = this.particles[found].second.emitter;
				const { m_scale: scale } = previous;
				const offset = vcopy(previous.offset);
				rt.FreeParticle(previous);
				const ball = this.ball(index);
				ball.kind = ABYSS_BREAKING;
				ball.emitter = this.replace('from_the_abyss_shadowball_die', scale, offset);
			}
		}
		this.level = level;
	}

	OnProcess() {
		for (const { first: index, second: ball } of this.particles) {
			const emitter = ball.emitter;
			if (!emitter) {
				continue;
			}
			if (ball.kind === ABYSS_EMPTY) {
				continue;
			}
			if (ball.kind === ABYSS_BREAKING && !isActive(emitter)) {
				rt.FreeParticle(emitter);
				ball.kind = ABYSS_EMPTY;
				ball.emitter = null;
				continue;
			}
			if (ball.kind === ABYSS_MAKING && !isActive(emitter)) {
				const scale = emitter.m_scale;
				const offset = vcopy(emitter.offset);
				rt.FreeParticle(emitter);
				const loop = this.replace('from_the_abyss_shadowball', scale, offset);
				if (loop) {
					loop.m_loop = 1;
				}
				const entry = this.ball(toInt(index));
				entry.kind = ABYSS_LOOPING;
				entry.emitter = loop;
				continue;
			}
			placeInView(this, emitter, emitter.offset);
			emitter.Process(0, 0, 0);
		}
	}

	Render() {
		for (const { second: ball } of this.particles) {
			if (ball.emitter) {
				ball.emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const { second: ball } of this.particles) {
			if (ball.emitter) {
				rt.FreeParticle(ball.emitter);
			}
		}
		this.particles.length = 0;
	}
}

/** a dropped item's beam and ground .strs, and its sound, by id (others: pink) */
const DROP_COLORS = {
	[EF.EF_DROPITEM_BLUE]: 'blue',
	[EF.EF_DROPITEM_GREEN]: 'green',
	[EF.EF_DROPITEM_RED]: 'red',
	[EF.EF_DROPITEM_PURPLE]: 'purple',
	[EF.EF_DROPITEM_YELLOW]: 'yellow'
};

/**
 * A dropped item's beam (CDropItemEffect): the colour's beam and ground, looping on the ground at the item, while
 * the item lies there
 */
export class DropItem extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.soundName = '';
	}

	Open() {
		for (let i = 0; i < 2; ++i) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (!emitter) {
				return;
			}
			emitter.InitParticleQuad(emitter.vertices);
			this.emitters.push(emitter);
		}
		const color = DROP_COLORS[this.id] || 'pink';
		const folder = `new_dropitem\\dropitem_${color}\\`;
		this.emitters[0].Open(`${folder}dropitem_${color}\\dropitem_${color}.str`);
		this.emitters[1].Open(`${folder}dropitem_${color}_bottom\\dropitem_${color}_bottom.str`);
		this.soundName = `drop_${color}.wav`;
		this.InitEvents();
		for (const emitter of this.emitters) {
			emitter.position.x = this.position[0];
			emitter.position.y = this.position[1];
			emitter.position.z = this.position[2];
		}
	}

	/** looping on the ground, and the drop's sound (EffectLists calls it again after Open) */
	InitEvents() {
		for (const emitter of this.emitters) {
			emitter.m_loop = 1;
			emitter.flags = GROUND_FLAGS;
		}
		this.AddEvent(0, `wav\\effect\\${this.soundName}`, 0, 0);
	}

	IsAlive() {
		return this.actor !== 0 && !!rt.g_modeMgr.GetGameMode().scene.GetItemByAID(this.actor);
	}

	OnProcess() {
		for (const emitter of this.emitters) {
			emitter.Process(0, 0, 0);
			emitter.elapsedFrames++;
		}
	}

	Render() {
		for (const emitter of this.emitters) {
			emitter.DrawScreen(view());
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
	}
}

/** a hat effect's Lua function, called with the effect's instance: whether it answered, into the boxes */
function callHatLua(name, format, instance, ...boxes) {
	return rt.g_session.m_hotkeyScript.Call(name, format, instance, ...boxes);
}

/** a Lua answer into one of the effect's fields */
function intoField(effect, field) {
	return {
		get v() {
			return effect[field];
		},
		set v(value) {
			effect[field] = value;
		}
	};
}

/**
 * A costume's footprints (CFootprintStrEffect): each time the character has moved a stride (squared distance)
 * from the last print, a ground .str and a .str over it (left and right foot's own, from the hat effect's Lua),
 * a foot's gap to the side of the way it walked, the ground one turned that way on the screen if the Lua says
 * so; each freed once played
 */
export class FootprintStr extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.topEmitters = [];
		this.bottomFiles = { first: '', second: '' };
		this.topFiles = { first: '', second: '' };
		this.bottomScale = 1;
		this.topScale = 1;
		this.topHeight = 0;
		this.stepDistance = 50;
		this.footGap = 2;
		this.adjustAngle = 0;
		this.leftFoot = 1;
		this.lastPosition = vec3();
	}

	/** drawn for another character only with effects shown, and not while option 269 hides others' */
	IsVisible() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor || actor.render.isCharacter === 0) {
			return true;
		}
		if (rt.g_serviceOptions.Get(269) && this.actor !== rt.g_session.m_aid) {
			return false;
		}
		return actor.EffectVisible();
	}

	Open() {
		const left = { v: null };
		const right = { v: null };
		const pair = () =>
			!rt.IsNullOrEmpty(left.v) && !rt.IsNullOrEmpty(right.v) ? { first: left.v, second: right.v } : null;
		callHatLua('GetFootprintStrFileBottom', 'd>ss', this.instanceId, left, right);
		this.bottomFiles = pair() || this.bottomFiles;
		// the same boxes: a top the Lua does not answer is the bottom's
		callHatLua('GetFootprintStrFileTop', 'd>ss', this.instanceId, left, right);
		this.topFiles = pair() || this.topFiles;
		const files = [this.bottomFiles.first, this.bottomFiles.second, this.topFiles.first, this.topFiles.second];
		if (files.every(file => file.length === 0)) {
			return;
		}
		callHatLua(
			'GetFootprintStrScale',
			'd>ll',
			this.instanceId,
			intoField(this, 'bottomScale'),
			intoField(this, 'topScale')
		);
		callHatLua('GetFootprintStrTopHeight', 'd>l', this.instanceId, intoField(this, 'topHeight'));
		callHatLua('GetFootprintStride', 'd>l', this.instanceId, intoField(this, 'stepDistance'));
		callHatLua('GetFootprintStrGap', 'd>l', this.instanceId, intoField(this, 'footGap'));
		callHatLua('IsFootprintStrAdjustAngle', 'd>b', this.instanceId, intoField(this, 'adjustAngle'));
	}

	SpawnFootprint() {
		const direction = vec3(
			f32(this.position[0] - this.lastPosition.x),
			0,
			f32(this.position[2] - this.lastPosition.z)
		);
		const inverse = f32(
			1 /
				f32(
					Math.sqrt(
						f32(
							f32(f32(direction.x * direction.x) + f32(direction.y * direction.y)) +
								f32(direction.z * direction.z)
						)
					)
				)
		);
		direction.x = f32(inverse * direction.x);
		direction.y = f32(inverse * direction.y);
		direction.z = f32(inverse * direction.z);
		const rotation = new Matrix();
		rotation.MakeYRotation(1.570796012878418);
		const side = this.leftFoot !== 0 ? 1 : -1;
		const across = transform(rotation, direction);
		const gap = f32(this.footGap);
		const point = vec3(
			f32(f32(f32(across.x * gap) * side) + this.position[0]),
			0,
			f32(f32(f32(across.z * gap) * side) + this.position[2])
		);
		point.y = rt.g_modeMgr.GetGameMode().scene.terrain.Height(point.x, point.z);
		const spawn = vcopy(point);
		const bottom = this.leftFoot ? this.bottomFiles.first : this.bottomFiles.second;
		if (bottom.length !== 0) {
			const particle = rt.CreateEZ2STRParticle(spawn, STR_FLAGS);
			if (particle) {
				const angle = this.adjustAngle ? f32(rt.ScreenAngle(this.lastPosition, spawn) + 90) : 0;
				particle.Open(bottom);
				particle.m_scale = f32(this.bottomScale);
				particle.m_angle = angle;
				this.emitters.push(particle);
			}
		}
		const top = this.leftFoot ? this.topFiles.first : this.topFiles.second;
		if (top.length !== 0) {
			spawn.y = f32(point.y + f32(-this.topHeight));
			spawn.x = f32(point.x + 0);
			spawn.z = f32(point.z + 0);
			const particle = rt.CreateEZ2STRParticle(spawn, STR_FLAGS);
			if (particle) {
				particle.Open(top);
				particle.m_scale = f32(this.topScale);
				particle.depthOffset = 3.5000000934815034e-5;
				this.topEmitters.push(particle);
			}
		}
		this.leftFoot = this.leftFoot === 0 ? 1 : 0;
		this.lastPosition.x = this.position[0];
		this.lastPosition.y = this.position[1];
		this.lastPosition.z = this.position[2];
	}

	OnProcess() {
		const dx = f32(this.position[0] - this.lastPosition.x);
		const dy = f32(this.position[1] - this.lastPosition.y);
		const dz = f32(this.position[2] - this.lastPosition.z);
		const distance = f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz));
		if (distance > this.stepDistance) {
			this.SpawnFootprint();
		}
		const played = particle => {
			if (particle.Process(0, 0, 0)) {
				return true;
			}
			rt.FreeParticle(particle);
			return false;
		};
		this.emitters = this.emitters.filter(played);
		this.topEmitters = this.topEmitters.filter(played);
	}

	Render() {
		for (const emitter of this.emitters) {
			emitter.DrawGround(view());
		}
		for (const emitter of this.topEmitters) {
			emitter.DrawBillboards(view());
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
		this.topEmitters.forEach(rt.FreeParticle);
		this.topEmitters.length = 0;
	}
}

/** Servant Weapon's five places on the screen about the character */
const SERVANT_PLACES = [
	[-7, -2],
	[-10, -12],
	[0, -19],
	[10, -12],
	[7, -2]
].map(([x, y]) => vec3(x, y, 0));

/**
 * Servant Weapon (CServantWeaponEffect): at each of five places about the character on the screen a weapon's
 * cast, then the looping weapon; a shot (SetShoot, SetPhantomShot, SetSignShot) over a place until it has played.
 * It stays while its character does.
 */
export class ServantWeapon extends CEffect {
	constructor() {
		super(0);
		this.offsets = SERVANT_PLACES.map(vcopy);
		/** the weapons, their casts and their shots, by place */
		this.emitters = [0, 1, 2].map(() => new Array(5).fill(null));
	}

	Open() {
		this.retained = 1;
		for (let column = 0; column < 5; ++column) {
			const cast = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
			cast.Load('servantweapon\\servantweapon_cast\\servantweapon_cast.str');
			this.emitters[1][column] = cast;
		}
	}

	/** a shot over a place, in place of the one there */
	shot(column, emitter, name) {
		emitter.Load(name);
		if (this.emitters[2][column] !== null) {
			rt.FreeParticle(this.emitters[2][column]);
		}
		this.emitters[2][column] = emitter;
	}

	SetShoot(column) {
		this.shot(
			column,
			rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS),
			'servantweapon\\servantweapon_shoot\\servantweapon_shoot.str'
		);
	}

	SetPhantomShot(column) {
		if (column < 5) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
			if (emitter) {
				this.shot(column, emitter, 'servant_phantom\\servant_phantom_shot\\servant_phantom_shot.str');
			}
		}
	}

	SetSignShot(column) {
		this.shot(
			column,
			rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS),
			'servant_sign\\servant_sign_shot\\servant_sign_shot.str'
		);
	}

	/** a particle at its place, then a tick of it */
	place(emitter, column) {
		if (column >= 5) {
			return;
		}
		placeInView(this, emitter, this.offsets[column]);
		emitter.Process(0, 0, 0);
		++emitter.elapsedFrames;
	}

	OnProcess() {
		const [weapons, casts, shots] = this.emitters;
		for (let column = 0; column < 5; ++column) {
			if (weapons[column] !== null) {
				this.place(weapons[column], column);
			}
			const cast = casts[column];
			if (cast !== null) {
				if (isActive(cast)) {
					this.place(cast, column);
				} else {
					rt.FreeParticle(cast);
					casts[column] = null;
					if (weapons[column] === null) {
						const weapon = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
						weapon.Load('servantweapon\\servantweapon\\servantweapon.str');
						weapon.m_loop = 1;
						weapons[column] = weapon;
					}
				}
			}
			const shot = shots[column];
			if (shot !== null) {
				if (isActive(shot)) {
					this.place(shot, column);
				} else {
					rt.FreeParticle(shot);
					shots[column] = null;
				}
			}
		}
	}

	Render() {
		for (let column = 0; column < 5; ++column) {
			for (const row of this.emitters) {
				if (row[column] !== null) {
					row[column].DrawScreen(view());
				}
			}
		}
	}

	Close() {
		for (let column = 0; column < 5; ++column) {
			for (const row of this.emitters) {
				if (row[column] !== null) {
					rt.FreeParticle(row[column]);
					row[column] = null;
				}
			}
		}
	}
}

/** the Dragon Knight's servant weapons' size */
const DK_WEAPON_SCALE = 0.11999999731779099;
/** each skill's shot (Servant Weapon, Sign, Phantom, Demolition) */
const DK_SHOTS = {
	5202: 'DRAGON_KNIGHT\\DK_SERVANTWEAPON\\servantweapon_shoot\\servantweapon_shoot.str',
	5203: 'DRAGON_KNIGHT\\DK_SERVANT_W_SIGN\\servant_sign_shot\\servant_sign_shot.str',
	5204: 'DRAGON_KNIGHT\\DK_SERVANT_W_PHANTOM\\servant_phantom_shot\\servant_phantom_shot.str',
	5205: 'DRAGON_KNIGHT\\DK_SERVANT_W_DEMOL\\servant_demolition_shot\\servant_demolition_shot.str'
};

/** a servant weapon (or its shot) on its circle, 13 units about the character and 10 up */
function orbit(effect, emitter) {
	const radians = f32(f32(emitter.angle / 180) * PI);
	const sine = f32(f32(Math.sin(radians)) * 13);
	const cosine = f32(f32(Math.cos(radians)) * 13);
	emitter.position.x = f32(cosine + effect.position[0]);
	emitter.position.y = f32(effect.position[1] - 10);
	emitter.position.z = f32(sine + effect.position[2]);
}

/**
 * The Dragon Knight's Servant Weapon (CServantWeaponNewEffect): each weapon added (AddWeapon, up to five) casts
 * at its place on a circle about the character (72 degrees apart from 90), then loops; each shot (Shoot) takes
 * the last weapon off as its skill's shot, which plays out where the weapon was. It stays while its character
 * does.
 */
export class ServantWeaponNew extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.trails = [];
	}

	Open() {
		this.retained = 1;
	}

	AddWeapon() {
		if (this.emitters.length >= 5) {
			return;
		}
		let angle = f32(f32(this.emitters.length * 72) + 90);
		if (angle > 360) {
			angle = f32(angle - 360);
		}
		const weapon = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (weapon) {
			weapon.Load('DRAGON_KNIGHT\\DK_SERVANTWEAPON\\servantweapon_cast\\servantweapon_cast.str');
			weapon.m_scale = DK_WEAPON_SCALE;
			weapon.angle = angle;
			this.emitters.push(weapon);
			this.AddEvent(0, 'effect\\DK_SERVANTWEAPON.wav', this.frame, 0);
		}
	}

	Shoot(skill) {
		if (this.emitters.length === 0) {
			return;
		}
		const weapon = this.emitters[this.emitters.length - 1];
		const shot = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (shot) {
			if (DK_SHOTS[skill]) {
				shot.Load(DK_SHOTS[skill]);
			}
			shot.m_scale = DK_WEAPON_SCALE;
			shot.angle = weapon.angle;
			rt.FreeParticle(weapon);
			this.emitters.pop();
			this.trails.push(shot);
			this.AddEvent(0, 'effect\\DK_SERVANTWEAPON.wav', this.frame, 0);
		}
	}

	OnProcess() {
		const weapons = [];
		for (let weapon of this.emitters) {
			if (!weapon.Process(0, 0, 0)) {
				// its cast played: the looping weapon in its place (dropped if the pool has none)
				const looping = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
				rt.FreeParticle(weapon);
				if (!looping) {
					continue;
				}
				looping.Load('DRAGON_KNIGHT\\DK_SERVANTWEAPON\\servantweapon\\servantweapon.str');
				looping.m_loop = 1;
				looping.m_scale = DK_WEAPON_SCALE;
				looping.angle = weapon.angle;
				weapon = looping;
			}
			orbit(this, weapon);
			weapons.push(weapon);
		}
		this.emitters = weapons;
		this.trails = this.trails.filter(trail => {
			if (!trail.Process(0, 0, 0)) {
				rt.FreeParticle(trail);
				return false;
			}
			orbit(this, trail);
			return true;
		});
	}

	Render() {
		for (const weapon of this.emitters) {
			weapon.DrawBillboards(view());
		}
		for (const trail of this.trails) {
			trail.DrawBillboards(view());
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
		this.trails.forEach(rt.FreeParticle);
		this.trails.length = 0;
	}
}

registerAllocator(EF.EF_GALE_STORM, GaleStorm);
registerAllocator(EF.EF_PNEUMATICUS_PROCELLA, PneumaticusProcella);
registerAllocator(EF.EF_HAWK_BOOMERANG, HawkBoomerang);
registerAllocator(EF.EF_GRAVITY_CONTROL, GravityControl);
registerAllocator(EF.EF_BLOCK_SEAL_GRAVITY_CONTROL, GravityControl);
registerAllocator(EF.EF_FROM_THE_ABYSS_EFFECT, FromTheAbyss);
for (const id of [
	EF.EF_DROPITEM_PINK,
	EF.EF_DROPITEM_YELLOW,
	EF.EF_DROPITEM_PURPLE,
	EF.EF_DROPITEM_BLUE,
	EF.EF_DROPITEM_GREEN,
	EF.EF_DROPITEM_RED
]) {
	registerAllocator(id, DropItem);
}
registerAllocator(EF.EF_FOOTPRINT_STR, FootprintStr);
registerAllocator(EF.EF_SERVANTWEAPON, ServantWeapon);
registerAllocator(EF.EF_DK_SERVANTWEAPON, ServantWeaponNew);
