/**
 * Renderer/Effects/Client/StrStrikeEffects.js
 *
 * Skill strikes the client draws with its CEffect classes (EffectLists), each a .str or a few played by .str
 * particles:
 * - Savage Impact (EF_SAVAGE_IMPACT 1837, CSavageImpactEffect): its slash at the target, turned on the screen
 *   toward the caster;
 * - Crimson Arrow, Rhythm Shooting, Frenzy Shot, Unlucky Rush and Judgement Cross (EF_CRIMSONARROW 1756,
 *   EF_RHYTHMSHOOTING_SHOT 2074, EF_FRENZY_SHOT 2114, EF_UNLUCKY_RUSH 2154, EF_JUDGEMENT_CROSS_SHOT 2195,
 *   CCrimsonArrowEffect): a shot at the target, turned on the screen toward the caster (or away from it);
 * - Petitio (EF_PETITIO 1911, CPetitioEffect): its ground and its strike, with a shake on the sixth frame;
 * - Eternal Slash (EF_ETERNAL_SLASH 1912, CEternalSlashAttackEffect): its ground and its slash;
 * - Eternal Slash's count (EF_ETERNAL_SLASH_COUNT 1913, CEternalSlashCountEffect): the number 1 to 5 (the
 *   effect's level) over the character;
 * - Second Faith and Second Judgement's hits (EF_SECOND_FAITH_HIT 2080, EF_SECOND_JUDGEMENT 2082,
 *   CRandomHitEffect): one of three hits in turn, each placed, turned and delayed its own way;
 * - Fallen Angel's feathers (EF_FALLEN_ANGEL 1140, CFallenAngelEffect): a .str drifting the way the character
 *   moved since it opened;
 * - Floral Flare Road (EF_FLORAL_FLARE_ROAD 1804, CFloralFlareRoad): its ground, and fifteen flares at random
 *   places about it, one every 300 ms.
 *
 * Written for roBrowser to draw what the official client draws (its SavageImpactEffect.cpp,
 * CrimsonArrowEffect.cpp, PetitioEffect.cpp, EternalSlashAttackEffect.cpp, EternalSlashCountEffect.cpp,
 * RandomHitEffect.cpp, FallenAngelEffect.cpp and FloralFlareRoad.cpp), checked frame by frame against the
 * reference port of those classes (tests/renderer/StrStrikeEffectsDiff.test.js). The numbers are single
 * precision, rounded at each step, and random numbers come from the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toUint32, vcopy } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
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

/** where a world point is on the screen */
function screenOf(position) {
	const x = { v: 0 };
	const y = { v: 0 };
	const depth = { v: 0 };
	rt.g_renderer.ProjectViewport(position, view().values, x, y, depth);
	return [x.v, y.v];
}

/** the way (degrees) from one point to another on the screen, counted the client's way round */
function screenAngle(from, to) {
	const [fromX, fromY] = screenOf(from);
	const [toX, toY] = screenOf(to);
	const dx = f32(toX - fromX);
	const dy = f32(toY - fromY);
	const length = f32(Math.sqrt(f32(f32(dy * dy) + f32(dx * dx))));
	const degrees = f32(f32(f32(Math.acos(f32(dx / length))) / PI) * 180);
	return fromY > toY ? 360 - degrees : degrees;
}

/** a particle at the effect, moved by its offset, then a tick of it */
function followWithOffset(effect, particle) {
	particle.position.x = f32(effect.position[0] + particle.offset.x);
	particle.position.y = f32(effect.position[1] + particle.offset.y);
	particle.position.z = f32(effect.position[2] + particle.offset.z);
	particle.Process(0, 0, 0);
}

/** a particle 12 units over the effect, then a tick of it */
function followRaised(effect, particle) {
	particle.position.x = f32(effect.position[0] + 0);
	particle.position.y = f32(effect.position[1] - 12);
	particle.position.z = f32(effect.position[2] + 0);
	particle.Process(0, 0, 0);
}

/** a single .str: it lives while it plays, drawn on the screen, freed on closing */
class SingleStr extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
	}

	IsAlive() {
		return this.emitter ? isActive(this.emitter) : false;
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
	}

	Close() {
		if (this.emitter) {
			rt.FreeParticle(this.emitter);
			this.emitter = null;
		}
	}
}

/**
 * Savage Impact (CSavageImpactEffect): the .str savage_impact 12 units over the target, turned the way the
 * caster is from it on the screen
 */
export class SavageImpact extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
	}

	Open() {
		this.emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		const angle = screenAngle(this.position, this.sourcePosition);
		this.emitter.Load('savage_impact\\savage_impact\\savage_impact.str');
		this.emitter.m_angle = f32(angle);
		this.AddEvent(0, 'effect\\SHC_SAVAGE_IMPACT.wav', 0, 0);
	}

	IsAlive() {
		return isActive(this.emitter);
	}

	OnProcess() {
		followRaised(this, this.emitter);
	}

	Render() {
		this.emitter.DrawScreen(view());
	}

	Close() {
		rt.FreeParticle(this.emitter);
	}
}

/** each shot of CCrimsonArrowEffect: its .str, its offset (none: left as it is), whether it points away, its sound */
const SHOTS = {
	[EF.EF_CRIMSONARROW]: ['crimsonarrow\\crimsonarrow\\crimsonarrow.str', -13, false, 'effect\\AG_CRIMSON_ARROW1.wav'],
	[EF.EF_RHYTHMSHOOTING_SHOT]: [
		'rhythmshooting\\rhythmshooting_shot\\rhythmshooting_shot.str',
		-8,
		true,
		'effect\\TR_RHYTHMSHOOTING.wav'
	],
	[EF.EF_UNLUCKY_RUSH]: ['unlucky_rush\\unlucky_rush\\unlucky_rush.str', null, false, null],
	[EF.EF_JUDGEMENT_CROSS_SHOT]: ['judgement_cross\\judgement_cross_shot\\judgement_cross_shot.str', null, true, null],
	[EF.EF_FRENZY_SHOT]: ['frenzy_shot\\frenzy_shot\\frenzy_shot.str', -4, false, 'effect\\ABC_FRENZY_SHOT.wav']
};

/**
 * A shot (CCrimsonArrowEffect): its .str at the target, moved up by its offset, turned the way the caster is
 * from it on the screen (or the other way)
 */
export class CrimsonArrow extends SingleStr {
	Open() {
		const arrow = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!arrow) {
			return;
		}
		const angle = screenAngle(this.position, this.sourcePosition);
		const shot = SHOTS[this.id];
		if (shot) {
			const [name, offsetY, away, sound] = shot;
			arrow.Load(name);
			if (offsetY !== null) {
				arrow.offset.x = 0;
				arrow.offset.y = offsetY;
				arrow.offset.z = 0;
			}
			arrow.m_angle = f32(away ? angle + 180 : angle);
			if (sound) {
				this.AddEvent(0, sound, 0, 0);
			}
		}
		this.emitter = arrow;
	}

	OnProcess() {
		if (this.emitter) {
			followWithOffset(this, this.emitter);
		}
	}
}

/** Petitio (CPetitioEffect): its ground and its strike 12 units over the character, a shake on the sixth frame */
export class Petitio extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		const bottom = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
		bottom.Load('petitio\\petitio_bottom\\petitio_bottom.str');
		this.emitters.push(bottom);
		const strike = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		strike.Load('petitio\\petitio\\petitio.str');
		this.emitters.push(strike);
		this.AddEvent(1, null, 6, 0);
		this.AddEvent(0, 'effect\\CD_PETITIO.wav', 0, 0);
	}

	IsAlive() {
		return this.emitters.some(isActive);
	}

	OnProcess() {
		for (const emitter of this.emitters) {
			followRaised(this, emitter);
		}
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

/** Eternal Slash (CEternalSlashAttackEffect): its ground and its slash, 13 units over the character */
export class EternalSlash extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		const parts = [
			[GROUND_FLAGS, 'eternal_slash\\eternal_slash_bottom\\eternal_slash_bottom.str'],
			[STR_FLAGS, 'eternal_slash\\eternal_slash\\eternal_slash.str']
		];
		for (const [flags, name] of parts) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, flags);
			if (emitter) {
				emitter.Load(name);
				emitter.offset.x = 0;
				emitter.offset.y = -13;
				emitter.offset.z = 0;
				this.emitters.push(emitter);
			}
		}
	}

	IsAlive() {
		return this.emitters.some(isActive);
	}

	OnProcess() {
		for (const emitter of this.emitters) {
			followWithOffset(this, emitter);
		}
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

/** Eternal Slash's count (CEternalSlashCountEffect): the number (the level, 1 to 5) 25 units over the character */
export class EternalSlashCount extends SingleStr {
	Open() {
		if ((toUint32(this.effectLevel) - 1) >>> 0 > 4) {
			return;
		}
		const particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!particle) {
			return;
		}
		particle.Load(`eternal_slash\\eternal_slash_count\\eternal_slash_count_0${this.effectLevel}.str`);
		particle.offset.x = 0;
		particle.offset.y = -25;
		particle.offset.z = 0;
		this.emitter = particle;
	}

	OnProcess() {
		if (this.emitter) {
			followWithOffset(this, this.emitter);
		}
	}
}

/** where each of CRandomHitEffect's three hits goes: across, up, its turn */
const HITS = [
	[0, -7, 0],
	[4, -6, 320],
	[-4, -5, 40]
];
/** the hit the next CRandomHitEffect plays (the client's static, shared by both skills) */
let nextHit = 0;

/**
 * Second Faith and Second Judgement's hits (CRandomHitEffect): each effect plays the next of three hits, placed
 * by its offset, turned, and 200 ms later than the one before
 */
export class RandomHit extends CEffect {
	constructor() {
		super(0);
		this.active = 1;
		this.emitter = null;
	}

	Open() {
		this.emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		const name = {
			[EF.EF_SECOND_FAITH_HIT]: '4ig_secondfalth\\secondfalth_hit\\secondfalth_hit.str',
			[EF.EF_SECOND_JUDGEMENT]: '4iq_secondjudgement\\secondjudgement\\secondjudgement.str'
		}[this.id];
		if (this.emitter && name) {
			const [x, y, angle] = HITS[nextHit];
			this.emitter.Load(name);
			this.emitter.m_angle = angle;
			this.emitter.offset.x = x;
			this.emitter.offset.y = y;
			this.emitter.offset.z = 0;
			this.emitter.m_delay = nextHit * 200;
		}
		nextHit = nextHit >= 2 ? 0 : nextHit + 1;
	}

	/** two ticks of the hit a frame */
	OnProcess() {
		if (!this.emitter) {
			return;
		}
		followWithOffset(this, this.emitter);
		this.active = this.emitter.Process(0, 0, 0);
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
	}

	Close() {
		if (this.emitter !== null) {
			rt.FreeParticle(this.emitter);
			this.emitter = null;
		}
	}
}

/**
 * Fallen Angel's feathers (CFallenAngelEffect): the .str Penne, moving 0.09 units a frame the way the
 * character has moved since it opened, drawn on the screen from 80 pixels higher
 */
export class FallenAngel extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
		this.startX = 0;
		this.startY = 0;
		this.startZ = 0;
	}

	Open() {
		if (!this.emitter) {
			this.emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			this.emitter.Open('RL_fallen_angel\\Penne.str');
		} else {
			this.emitter.Restart();
		}
		this.emitter.InitParticleQuad(this.emitter.vertices);
		this.startX = this.position[0];
		this.startY = this.position[1];
		this.startZ = this.position[2];
	}

	IsAlive() {
		return this.emitter.life === 0 || this.emitter.elapsedFrames < f32(this.emitter.life * 60);
	}

	OnProcess() {
		const emitter = this.emitter;
		const at = vcopy(emitter.position);
		const dx = f32(this.startX - this.position[0]);
		const dz = f32(this.startZ - this.position[2]);
		const scale = f32(1 / f32(Math.sqrt(f32(f32(f32(dx * dx) + 0) + f32(dz * dz)))));
		emitter.position.x = f32(at.x + f32(f32(dx * scale) * 0.09000000357627869));
		emitter.position.y = f32(at.y + f32(scale * 0));
		emitter.position.z = f32(at.z + f32(f32(dz * scale) * 0.09000000357627869));
		emitter.Process(0, -80, 0);
		emitter.elapsedFrames++;
	}

	/**
	 * the feathers moved with the character's fast move (the client's AM_FASTMOVE, GameObject.cpp:4477, calls
	 * it with the new cell): up by the camera distance the map was entered with (g_cameraDistance)
	 */
	SetPosition(position) {
		const y = f32(position.y + f32(f32(f32(rt.g_cameraDistance - 230) * 0.0625) + 10));
		this.position[0] = position.x;
		this.position[1] = y;
		this.position[2] = position.z;
		this.emitter.position.x = f32(position.x);
		this.emitter.position.y = y;
		this.emitter.position.z = f32(position.z);
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
	}

	Close() {
		rt.FreeParticle(this.emitter);
	}
}

/**
 * Floral Flare Road (CFloralFlareRoad): its ground, and fifteen flares 300 ms apart, each up to 19 units off
 * the character across and along at random, freed once played; all drawn from 80 pixels higher. It lives while
 * its character does.
 */
export class FloralFlareRoad extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
		this.emitters = [];
	}

	Open() {
		this.emitter = rt.CreateEZ2STRParticle(this.positionVector, GROUND_FLAGS);
		this.emitter.Load('froral_flareroad\\froral_flareroad_bottom\\froral_flareroad_bottom.str');
		for (let delay = 0; delay < 4500; delay += 300) {
			const at = vcopy(this.positionVector);
			const distanceX = rt.rand() % 20;
			const angleX = rt.rand() % 360;
			at.x = f32(f32(rt.ClientSine(angleX) * distanceX) + at.x);
			const distanceZ = rt.rand() % 20;
			const angleZ = rt.rand() % 360;
			at.z = f32(f32(rt.ClientCosine(angleZ) * distanceZ) + at.z);
			const flare = rt.CreateEZ2STRParticle(at, STR_FLAGS);
			flare.Load('froral_flareroad\\froral_flareroad\\froral_flareroad.str');
			flare.m_delay = delay;
			this.emitters.push(flare);
			this.AddEvent(0, 'effect\\AG_ALL_BLOOM.wav', toInt(delay / 16), 0);
		}
	}

	OnProcess() {
		if (this.emitter) {
			this.emitter.Process(0, -80, 0);
		}
		this.emitters = this.emitters.filter(flare => {
			if (isActive(flare)) {
				flare.Process(0, -80, 0);
				return true;
			}
			rt.FreeParticle(flare);
			return false;
		});
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
		for (const flare of this.emitters) {
			flare.DrawScreen(view());
		}
	}

	Close() {
		rt.FreeParticle(this.emitter);
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

registerAllocator(EF.EF_SAVAGE_IMPACT, SavageImpact);
for (const id of [
	EF.EF_CRIMSONARROW,
	EF.EF_RHYTHMSHOOTING_SHOT,
	EF.EF_FRENZY_SHOT,
	EF.EF_UNLUCKY_RUSH,
	EF.EF_JUDGEMENT_CROSS_SHOT
]) {
	registerAllocator(id, CrimsonArrow);
}
registerAllocator(EF.EF_PETITIO, Petitio);
registerAllocator(EF.EF_ETERNAL_SLASH, EternalSlash);
registerAllocator(EF.EF_ETERNAL_SLASH_COUNT, EternalSlashCount);
registerAllocator(EF.EF_SECOND_FAITH_HIT, RandomHit);
registerAllocator(EF.EF_SECOND_JUDGEMENT, RandomHit);
registerAllocator(EF.EF_FALLEN_ANGEL, FallenAngel);
registerAllocator(EF.EF_FLORAL_FLARE_ROAD, FloralFlareRoad);
