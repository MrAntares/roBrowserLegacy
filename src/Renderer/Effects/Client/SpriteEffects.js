/**
 * Renderer/Effects/Client/SpriteEffects.js
 *
 * Effects the client draws with its CEffect classes (EffectLists) out of sprites (CSpriteParticle: an .spr and
 * its .act):
 * - Scatter (CScatterEffect; EF_KO_HUUMARANKA 1002): fifty sakura petals from the character, each drifting its own
 *   way and rising, fading over 84 ticks.
 * - Meteor (CMeteorEffect; 1099, 1106, 1111, 1112): a meteor, or a shower of 3 to 7 by level, shaking the screen.
 * - Cloud Kill (CCloudKillEffect; EF_CLOUD_KILL 1080): rising puffs and grids of clouds while its caster is there.
 * - Root Twist (CRootTwistEffect; 1110), Stem Spear (CStemSpearEffect; 1100), Spirit (CSvgSpiritEffect; 1128),
 *   Tuna Party (CTunaPartyEffect; 1097), Sprite Mable (CSpriteMableEffect; 1096) and a monster's arrow
 *   (CSprArrowEffect; 2404): the summoner and monster sprites of MonsterSkillEffects.cpp.
 * - Powdering (CPowderingEffect; 1104): green smoke and sparkles over a square by level (with quads too).
 * - SpriteEffect (CSpriteEffect; 39 ids, SPRITE_LOOKS): one sprite on a character or a spot, its look by id.
 *
 * Cloud Kill and the spirit use their particles without checking the pool gave one, as the client does.
 *
 * Written for roBrowser to draw what the official client draws (its ScatterEffect.cpp, MeteorEffect.cpp,
 * CloudKillEffect.cpp, MonsterSkillEffects.cpp, PowderingEffect.cpp and SpriteEffect.cpp), checked frame by frame
 * against the reference port of those classes (tests/renderer/SpriteEffectsDiff.test.js). The numbers are single
 * precision, rounded at each step, and random numbers come from the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt, vsetxyz } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** the client's effect sprite folder (이펙트, as the client's code page holds it) */
const EFFECT_SPRITES = '\xc0\xcc\xc6\xd1\xc6\xae\\';

/** rand() % range, never below 0 */
const random = range => Math.max(rt.rand() % range, 0);

/**
 * Scatter (CScatterEffect): fifty sakura01 sprites (22 to 27 seventieths of their size) on the character, each
 * turned at random, drifting 0.2 units a tick its own way and rising 0.3 to 0.6 units a tick faster each tick,
 * from 40 units up; they fade 3 a tick. Only Huumaranka's (1002) are set up; the class on another id has blank
 * sprites.
 */
export class Scatter extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		for (let i = 0; i < 50; ++i) {
			const petal = rt.CreateSpriteParticle(this.positionVector, 1);
			if (!petal) {
				continue;
			}
			petal.effectId = this.id;
			petal.columnIndex = i;
			petal.rowIndex = 0;
			petal.groupIndex = 1;
			if (this.id === EF.EF_KO_HUUMARANKA) {
				this.effectLifetime = 300;
				petal.SetSprite(EFFECT_SPRITES + 'sakura01.spr');
				petal.SetAction(EFFECT_SPRITES + 'sakura01.act');
				petal.scale = f32((random(6) + 22) / 70);
				petal.frameDelay = f32((random(3) + 2) * 0.15000000596046448);
				petal.angle = random(360);
				petal.phaseParameter = random(360);
				petal.velocity.x = 0;
				petal.velocity.y = 0;
				petal.velocity.z = 0;
				petal.alpha = 250;
				petal.destinationBlend = 6;
			}
			this.particles.push(petal);
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	OnProcess() {
		for (const petal of this.particles) {
			petal.position.x = this.position[0];
			petal.position.y = this.position[1];
			petal.position.z = this.position[2];
			petal.alpha = Math.max(petal.alpha - 3, 0);
			// its heading's drift and its rise (frameDelay) added to its velocity
			const velocity = petal.velocity;
			velocity.x = f32(f32(rt.g_angleTables[1508 + petal.phaseParameter] * 0.20000000298023224) + velocity.x);
			velocity.y = f32(petal.frameDelay + velocity.y);
			velocity.z = f32(f32(rt.g_angleTables[786 + petal.phaseParameter] * 0.20000000298023224) + velocity.z);
			const place = new Matrix();
			place.MakeTranslate(f32(velocity.x + 0), f32(velocity.y - 40), f32(velocity.z + 0));
			assignStruct(petal.transform, place);
			++petal.elapsedFrames;
		}
	}

	Render() {
		for (const petal of this.particles) {
			petal.Draw(1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** a sprite plays while its life (seconds, 0: for ever) is not over */
function isAlive(sprite) {
	return sprite.life === 0 || f32(sprite.life * 60) > sprite.elapsedFrames;
}

/** a meteor's sprite: its .spr and .act in the effect folder, played once at a frame every 4 ticks */
function setUpMeteor(sprite, id, column, name) {
	sprite.effectId = id;
	sprite.columnIndex = column;
	sprite.rowIndex = 0;
	sprite.groupIndex = 1;
	sprite.SetSprite(`${EFFECT_SPRITES}${name}\\${name}.spr`);
	sprite.SetAction(`${EFFECT_SPRITES}${name}\\${name}.act`);
	sprite.renderOptions |= 0x200;
	sprite.frameDelay = 4;
	sprite.depthOffset = 0.0001500000071246177;
	sprite.loopMode = 1;
}

/** how many meteors a shower has by level (1 to 5; above 5 as 5) */
const SHOWER_COUNTS = [3, 3, 5, 5, 7];

/**
 * Meteors (CMeteorEffect; EF_SU_CN_METEOR_FALL 1106 and _FALL2 1112: one su_cn_meteor sprite;
 * EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER 1099 and _SHOWER2 1111: 3 to 7 su_lunaticcarrotbeat sprites by level,
 * each at a random spot of a square 5 units a meteor wide), played once; the first of each pair is faint (alpha
 * 100). The camera shakes when a meteor shows its 12th frame; the effect ends with its last meteor.
 */
export class Meteor extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.quakeFrame = 12;
	}

	Open() {
		switch (this.id) {
			case EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER:
			case EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER2: {
				// the client reads its table at level - 1 as unsigned: level 0 is past its end (no meteors), a
				// negative level is above 5
				const count = SHOWER_COUNTS[(Math.min(this.effectLevel >>> 0, 5) - 1) >>> 0] || 0;
				const span = count * 5;
				for (let i = 0; i < count; ++i) {
					const at = { x: this.positionVector.x, y: this.positionVector.y, z: this.positionVector.z };
					at.x = f32(f32(random(span + 1) - f32(span * 0.5)) + at.x);
					at.z = f32(f32(random(span + 1) - f32(span * 0.5)) + at.z);
					const meteor = rt.CreateSpriteParticle(at, 1);
					if (!meteor) {
						break;
					}
					setUpMeteor(meteor, this.id, i, 'su_lunaticcarrotbeat');
					if (this.id === EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER) {
						meteor.alpha = 100;
					}
					this.particles.push(meteor);
				}
				break;
			}
			case EF.EF_SU_CN_METEOR_FALL:
			case EF.EF_SU_CN_METEOR_FALL2: {
				const meteor = rt.CreateSpriteParticle(this.positionVector, 1);
				if (!meteor) {
					break;
				}
				setUpMeteor(meteor, this.id, 0, 'su_cn_meteor');
				if (this.id === EF.EF_SU_CN_METEOR_FALL) {
					meteor.alpha = 100;
				}
				this.particles.push(meteor);
				break;
			}
		}
	}

	IsAlive() {
		return this.particles.length !== 0;
	}

	OnProcess() {
		this.particles = this.particles.filter(meteor => {
			if (!isAlive(meteor)) {
				rt.FreeParticle(meteor);
				return false;
			}
			meteor.UpdateFrame();
			if (this.quakeFrame === toInt(meteor.frame)) {
				rt.g_modeMgr.GetGameMode().SendMsg(122, 0, 0, 0, 0);
			}
			++meteor.elapsedFrames;
			return true;
		});
	}

	Render() {
		for (const meteor of this.particles) {
			if (isAlive(meteor)) {
				meteor.Draw(0);
			}
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** v by a matrix's rotation and translation, as the client sums it (the 0 terms too) for (0, 0, z) */
function along(values, z) {
	return {
		x: f32(f32(f32(f32(values[3] * 0) + f32(values[0] * 0)) + f32(z * values[6])) + values[9]),
		y: f32(f32(f32(f32(values[4] * 0) + f32(values[1] * 0)) + f32(z * values[7])) + values[10]),
		z: f32(f32(f32(f32(values[5] * 0) + f32(values[2] * 0)) + f32(z * values[8])) + values[11])
	};
}

/** a cloud kill sprite's look: particle3, spinning 3 degrees a tick, its fade set at a frame */
function setUpCloud(sprite, scale, alpha, fadeAt, lifetimeFrames) {
	sprite.scale = scale;
	sprite.spin = 3;
	sprite.alpha = alpha;
	sprite.animationParameter = 25.399999618530273;
	sprite.animationParameters[0] = fadeAt;
	sprite.SetSprite(EFFECT_SPRITES + 'particle3.spr');
	sprite.SetAction(EFFECT_SPRITES + 'particle3.act');
	sprite.life = f32(lifetimeFrames / 60);
}

/** a sprite plays while its life (seconds, 0: for ever) is not over */
function isPlaying(sprite) {
	return sprite.life === 0 || f32(sprite.life * 60) > sprite.elapsedFrames;
}

/** its alpha this tick: rising 25.4 a tick until its fade frame, then falling to 0 by the end of its life */
function fadeCloud(sprite, lifetimeFrames) {
	let fade = sprite.animationParameter;
	const alpha = sprite.alpha;
	if (sprite.elapsedFrames === toInt(sprite.animationParameters[0])) {
		fade = -f32(alpha / (lifetimeFrames - sprite.elapsedFrames));
	}
	sprite.animationParameter = fade;
	const level = Math.max(f32(fade + alpha), 0);
	sprite.alpha = toInt(Math.min(level, 254));
}

/**
 * Cloud Kill (CCloudKillEffect; EF_CLOUD_KILL 1080): particle3 puffs while its caster is there, every 5 ticks a
 * puff rising from the spot (0.25 to 0.49 units a tick, slowing) for 10 ticks, and every 9 ticks a 6 by 6 grid of
 * clouds 4 units apart, each 2 to 7 units off its cell, rising (0.3 to 0.59 a tick, slowing) for 40 ticks; they
 * spin, brighten, then fade. When its caster goes the puffs stop and the effect ends 50 ticks later. The client
 * does not check for an empty pool here.
 */
export class CloudKill extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.sprites = [];
		this.effectLifetime = 9999;
		this.emitting = 1;
		this.particleLifetimeFrames = 10;
		this.spriteLifetimeFrames = 40;
	}

	Open() {}

	IsAlive() {
		return !this.IsFinished();
	}

	/** a puff rising from the spot (the client turns it about y at random, then sets it upright over that) */
	addPuff() {
		const puff = rt.CreateSpriteParticle(this.positionVector, 1);
		random(360);
		puff.rotation.MakeXRotation(rt.GetRadian(90));
		const speed = f32((random(20) + 20) / 80);
		puff.frameDelay = speed;
		puff.acceleration = f32(-f32(speed / 10) * rt.g_depthAverageHalf);
		setUpCloud(puff, 0.800000011920929, 70, 8, this.particleLifetimeFrames);
		this.particles.push(puff);
	}

	/** the grid of clouds, each moved 2 to 7 units a random way off its cell */
	addClouds() {
		for (let z = -10; z <= 10; z += 4) {
			for (let x = -10; x <= 10; x += 4) {
				const cloud = rt.CreateSpriteParticle(this.positionVector, 1);
				const rotation = cloud.rotation;
				rotation.MakeYRotation(rt.GetRadian(random(360)));
				const off = along(rotation.values, random(6) + 2);
				cloud.originX = f32(off.x + x);
				cloud.originY = f32(off.y + 0);
				cloud.originZ = f32(off.z + z);
				rotation.MakeXRotation(rt.GetRadian(90));
				const speed = f32((random(30) + 30) / 100);
				cloud.frameDelay = speed;
				cloud.acceleration = f32(-f32(speed / 40) * rt.g_depthAverageHalf);
				setUpCloud(cloud, f32((random(50) + 40) / 170), 0, 32, this.spriteLifetimeFrames);
				this.sprites.push(cloud);
			}
		}
	}

	/** a cloud's rise this tick (its speed slowing) added to how far it has come */
	rise(cloud) {
		const speed = f32(cloud.acceleration + cloud.frameDelay);
		cloud.frameDelay = speed;
		const step = along(cloud.rotation.values, speed);
		const velocity = cloud.velocity;
		velocity.x = f32(step.x + velocity.x);
		velocity.y = f32(step.y + velocity.y);
		velocity.z = f32(step.z + velocity.z);
	}

	OnProcess() {
		if (this.emitting && this.frame % 5 === 0) {
			this.addPuff();
		}
		this.particles = this.particles.filter(puff => {
			if (!isPlaying(puff)) {
				rt.FreeParticle(puff);
				return false;
			}
			this.rise(puff);
			const velocity = puff.velocity;
			puff.position.x = f32(velocity.x + this.position[0]);
			puff.position.y = f32(velocity.y + this.position[1]);
			puff.position.z = f32(velocity.z + this.position[2]);
			puff.angle = f32(puff.spin + puff.angle);
			fadeCloud(puff, this.particleLifetimeFrames);
			++puff.elapsedFrames;
			return true;
		});
		if (this.emitting && this.frame % 9 === 0) {
			this.addClouds();
		}
		const center = this.positionVector;
		this.sprites = this.sprites.filter(cloud => {
			if (!isPlaying(cloud)) {
				rt.FreeParticle(cloud);
				return false;
			}
			this.rise(cloud);
			const velocity = cloud.velocity;
			cloud.position.y = f32(f32(center.y + cloud.originY) + velocity.y);
			cloud.position.x = f32(f32(center.x + cloud.originX) + velocity.x);
			cloud.position.z = f32(f32(center.z + cloud.originZ) + velocity.z);
			cloud.angle = f32(cloud.spin + cloud.angle);
			fadeCloud(cloud, this.spriteLifetimeFrames);
			++cloud.elapsedFrames;
			return true;
		});
		if (!this.ActorExists()) {
			this.emitting = 0;
			this.effectLifetime = this.frame + 50;
		}
	}

	Render() {
		for (const puff of this.particles) {
			puff.Draw(1);
		}
		for (const cloud of this.sprites) {
			cloud.Draw(1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
		this.sprites.forEach(rt.FreeParticle);
		this.sprites.length = 0;
	}
}

/**
 * Root Twist (CRootTwistEffect; EF_SU_SV_ROOTTWIST 1110): su_sv_roottwist's roots, a sprite
 * played a frame every 8 ticks 3 units above the character, for as long as the character is there; the skill's
 * sound with EF_SU_SV_ROOTTWIST.
 */
export class RootTwist extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		const roots = rt.CreateSpriteParticle(this.positionVector, 0x101);
		if (roots) {
			roots.effectId = this.id;
			roots.columnIndex = 0;
			roots.rowIndex = 0;
			roots.groupIndex = 1;
			roots.SetSprite(`${EFFECT_SPRITES}su_sv_roottwist\\su_sv_roottwist.spr`);
			roots.SetAction(`${EFFECT_SPRITES}su_sv_roottwist\\su_sv_roottwist.act`);
			roots.renderOptions |= 0x200;
			roots.frameDelay = 8;
			roots.depthOffset = 0.0001500000071246177;
			this.emitters.push(roots);
		}
		this.effectLifetime = 9999;
	}

	InitEvents() {
		if (this.id === EF.EF_SU_SV_ROOTTWIST) {
			this.AddEvent(0, 'effect\\su_roottwist.wav', 0, 0);
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const roots of this.emitters) {
			++roots.elapsedFrames;
			roots.position.x = f32(this.position[0] + 0);
			roots.position.y = f32(this.position[1] + 3);
			roots.position.z = f32(this.position[2] + 0);
		}
	}

	Render() {
		for (const roots of this.emitters) {
			roots.Draw(1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** a sprite's indices for the renderer: the effect, its column, row 0, group 1 */
function index(sprite, id, column) {
	sprite.effectId = id;
	sprite.columnIndex = column;
	sprite.rowIndex = 0;
	sprite.groupIndex = 1;
}

/**
 * the heading (whole degrees, 0 to 359, the way a sprite's angle is kept) from the effect's spot to its source on
 * the ground, and the ground distance, for the sprites flying from one to the other
 */
function towardSource(effect, x, z) {
	const dz = f32(effect.sourcePosition[2] - z);
	const dx = f32(effect.sourcePosition[0] - x);
	let angle = f32(f32(f32(Math.atan2(dx, -dz)) / 3.141592025756836) * 180);
	if (angle < 0) {
		angle = f32(angle + 360);
	}
	angle = f32(180 - angle);
	if (angle < 0) {
		angle = f32(angle + 360);
	}
	return { heading: toInt(angle), distance: f32(Math.sqrt(f32(f32(dx * dx) + f32(dz * dz)))) };
}

/**
 * a flying sprite's step this tick: its source looked up again, turned to its heading against the camera, and
 * moved its speed along the way to its source (its height is left to the caller), fading 40 a tick from the 10th
 * tick of the effect
 */
function flyToSource(effect, sprite) {
	effect.SetSourceActor(effect.sourceActor);
	sprite.angle = f32(sprite.angleParameter - rt.g_modeMgr.GetGameMode().camera.camera.yaw);
	const dy = f32(effect.sourcePosition[1] - effect.position[1]);
	const dx = f32(effect.sourcePosition[0] - effect.position[0]);
	const dz = f32(effect.sourcePosition[2] - effect.position[2]);
	const inverse = f32(1 / f32(Math.sqrt(f32(f32(f32(dy * dy) + f32(dx * dx)) + f32(dz * dz)))));
	const velocity = sprite.velocity;
	velocity.x = f32(velocity.x + f32(f32(dx * inverse) * sprite.frameDelay));
	velocity.y = f32(velocity.y + f32(f32(dy * inverse) * sprite.frameDelay));
	velocity.z = f32(velocity.z + f32(f32(dz * inverse) * sprite.frameDelay));
	sprite.position.x = f32(effect.position[0] + velocity.x);
	sprite.position.z = f32(effect.position[2] + velocity.z);
	if (effect.frame >= 10) {
		sprite.alpha -= 40;
	}
}

/**
 * Stem Spear (CStemSpearEffect; EF_SU_SV_STEMSPEAR_EFFECT 1100): four sv_stemspear spears, one every 4 ticks, each flying
 * from the target to the caster in 16 ticks at the ground's height, turned along the way, fading out from the
 * effect's 10th tick; it ends when the last has flown.
 */
export class StemSpear extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		for (let i = 0; i < 4; ++i) {
			const spear = rt.CreateSpriteParticle(this.positionVector, 0x101);
			if (!spear) {
				continue;
			}
			index(spear, this.id, i);
			spear.SetSprite(`${EFFECT_SPRITES}sv_stemspear\\sv_stemspear.spr`);
			spear.SetAction(`${EFFECT_SPRITES}sv_stemspear\\sv_stemspear.act`);
			spear.velocity.x = 0;
			spear.velocity.y = 0;
			spear.velocity.z = 0;
			this.effectLifetime = 16;
			const way = towardSource(this, this.position[0], this.position[2]);
			spear.angleParameter = way.heading;
			spear.frameDelay = f32(way.distance / this.effectLifetime);
			spear.elapsedFrames = Math.imul(-toInt(this.effectLifetime / 4), i);
			this.emitters.push(spear);
		}
	}

	IsAlive() {
		return this.emitters.some(spear => spear.elapsedFrames < this.effectLifetime);
	}

	OnProcess() {
		for (const spear of this.emitters) {
			if (spear.elapsedFrames >= 0) {
				flyToSource(this, spear);
				spear.position.y = f32(this.position[1] - rt.g_projectionDepthOffset);
			}
			++spear.elapsedFrames;
		}
	}

	Render() {
		for (const spear of this.emitters) {
			if (spear.elapsedFrames > 0 && spear.elapsedFrames < this.effectLifetime) {
				spear.Draw(1);
			}
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/**
 * Spirit (CSvgSpiritEffect; EF_SU_SVG_SPIRIT_EFFECT 1128): a svg_spirit sprite flying from the target to the caster in 16
 * ticks, 10 units below the target's height, turned along the way, fading out from its 10th tick. The client uses
 * its sprite without checking it was made.
 */
export class SvgSpirit extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
	}

	Open() {
		this.emitter = rt.CreateSpriteParticle(this.positionVector, 0x101);
		if (!this.emitter) {
			return;
		}
		const spirit = this.emitter;
		index(spirit, this.id, 0);
		spirit.SetSprite('\xb8\xf3\xbd\xba\xc5\xcd\\svg_spirit.spr');
		spirit.SetAction('\xb8\xf3\xbd\xba\xc5\xcd\\svg_spirit.act');
		spirit.velocity.x = 0;
		spirit.velocity.y = 0;
		spirit.velocity.z = 0;
		this.effectLifetime = 16;
		const way = towardSource(this, this.positionVector.x, this.positionVector.z);
		spirit.angleParameter = way.heading;
		spirit.frameDelay = f32(way.distance / this.effectLifetime);
		spirit.elapsedFrames = 0;
	}

	IsAlive() {
		return this.emitter.elapsedFrames < this.effectLifetime;
	}

	OnProcess() {
		const spirit = this.emitter;
		if (spirit.elapsedFrames >= 0) {
			flyToSource(this, spirit);
			spirit.position.y = f32(this.position[1] - 10);
		}
		++spirit.elapsedFrames;
	}

	Render() {
		const spirit = this.emitter;
		if (spirit.elapsedFrames > 0 && spirit.elapsedFrames < this.effectLifetime) {
			spirit.Draw(1);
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
 * Tuna Party (CTunaPartyEffect; EF_TUNAPARTY 1097): a su_tunaparty fish circling the character 10 units out and
 * 10 units down, 0.05 radians a tick, its frame the one of its 8 directions it faces against the camera, while the
 * character is there.
 */
export class TunaParty extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		const fish = rt.CreateSpriteParticle(this.positionVector, 0x101);
		if (!fish) {
			return;
		}
		index(fish, this.id, 1);
		fish.SetSprite(`${EFFECT_SPRITES}su_tunaparty\\su_tunaparty.spr`);
		fish.SetAction(`${EFFECT_SPRITES}su_tunaparty\\su_tunaparty.act`);
		fish.animationParameter = 0;
		fish.loopMode = 3;
		this.effectLifetime = 9999;
		this.emitters.push(fish);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const fish of this.emitters) {
			const phase = f32(fish.animationParameter + 0.05000000074505806);
			fish.animationParameter = phase;
			fish.position.x = f32(this.position[0] + f32(f32(Math.sin(phase)) * 10));
			fish.position.y = f32(this.position[1] - 10);
			fish.position.z = f32(this.position[2] + f32(f32(Math.cos(phase)) * 10));
			let angle = f32(f32(phase / 3.141592025756836) * 180);
			if (angle > 360) {
				angle = f32(angle - toInt(f32(angle / 360)) * 360);
			}
			angle = f32(angle - rt.g_modeMgr.GetGameMode().camera.camera.yaw);
			if (angle < 0) {
				angle = f32(angle + 360);
			}
			const direction = toInt((angle - 157.5) / 45);
			fish.frame = direction < 0 ? direction + 8 : direction;
			++fish.elapsedFrames;
		}
	}

	Render() {
		for (const fish of this.emitters) {
			fish.Draw(1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** the spritemable colours, a third of a turn apart */
const MABLE_COLOURS = ['green', 'red', 'blue'];

/**
 * Sprite Mable (CSpriteMableEffect; EF_SPRITEMABLE 1096): green, red and blue spirits a third of a turn apart
 * circling the character 6 units out (0.02 radians a tick) and bobbing 3 units about 6 below it, each frame the
 * one of its 12 directions it faces against the camera; drawn only with the option to show them (240), while the
 * character is there.
 */
export class SpriteMable extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		for (let i = 0; i < 3; ++i) {
			const mable = rt.CreateSpriteParticle(this.positionVector, 1);
			if (!mable) {
				continue;
			}
			index(mable, this.id, i);
			mable.scale = 0.30000001192092896;
			mable.alpha = 200;
			mable.animationParameter = f32(i * 2.0943946838378906);
			mable.animationParameters[0] = 0;
			mable.loopMode = 3;
			const name = `${EFFECT_SPRITES}su_spritemable\\su_spritemable_${MABLE_COLOURS[i]}`;
			mable.SetSprite(name + '.spr');
			mable.SetAction(name + '.act');
			this.effectLifetime = 9999;
			this.emitters.push(mable);
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const mable of this.emitters) {
			const yaw = (mable.animationParameter = f32(mable.animationParameter + 0.019999999552965164));
			const bob = (mable.animationParameters[0] = f32(mable.animationParameters[0] + 0.05000000074505806));
			mable.position.x = f32(f32(f32(Math.sin(yaw)) * 6) + this.position[0]);
			mable.position.y = f32(f32(f32(f32(Math.sin(bob)) * 3) - 6) + this.position[1]);
			mable.position.z = f32(f32(f32(Math.cos(yaw)) * 6) + this.position[2]);
			const heading = toInt(f32(f32(yaw / 3.141592025756836) * 180)) % 360;
			let angle = toInt(f32(heading - rt.g_modeMgr.GetGameMode().camera.camera.yaw));
			if (angle < 0) {
				angle += 360;
			}
			const frame = toInt((angle - 75) / 30);
			mable.frame = frame < 0 ? frame + 12 : frame;
			++mable.elapsedFrames;
		}
	}

	Render() {
		if (!rt.g_serviceOptions.Get(240)) {
			return;
		}
		for (const mable of this.emitters) {
			mable.Draw(1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** rand() % range, negative as 0; 0 for an empty range */
function randomSpan(range) {
	return range === 0 ? 0 : Math.max(rt.rand() % range, 0);
}

/**
 * Powdering (CPowderingEffect; EF_SU_CN_POWDERING 1104): over a square 5 units a cell wide (3 by 3 cells at levels
 * 1 and 2, 5 by 5 at 3 and 4, 7 by 7 at 5; nothing at other levels), a green smoke2 puff per cell 10 units below
 * the character, growing and facing the camera's pitch, brightening to a random alpha and fading again, and a
 * particle2 sparkle per cell at a random spot 7 to 13 units up, rising a little at random, flickering up and down.
 * While the character is there each starts again when it has faded; after, each stops when it has faded, and the
 * effect ends with the last.
 */
export class Powdering extends CEffect {
	constructor() {
		super(0);
		this.smokeParticles = [];
		this.spriteParticles = [];
		this.particleGridSize = 0;
	}

	/** a random offset across the square, whole units */
	across() {
		const span = Math.imul(this.particleGridSize, 5);
		return randomSpan(span) - toInt(span / 2) + 1;
	}

	Open() {
		if (this.effectLevel === 1 || this.effectLevel === 2) {
			this.particleGridSize = 3;
		} else if (this.effectLevel === 3 || this.effectLevel === 4) {
			this.particleGridSize = 5;
		} else if (this.effectLevel === 5) {
			this.particleGridSize = 7;
		}
		const cells = Math.imul(this.particleGridSize, this.particleGridSize);
		for (let i = 0; i < cells; ++i) {
			const smoke = rt.CreateParticle(this.positionVector, 5);
			if (!smoke) {
				continue;
			}
			smoke.effectId = this.id;
			smoke.columnIndex = i;
			smoke.rowIndex = 0;
			smoke.groupIndex = 1;
			smoke.SetTexture('smoke2.bmp');
			const x = this.across();
			const z = this.across();
			smoke.offsetY = 0;
			smoke.offsetX = x;
			smoke.offsetZ = z;
			this.resetSmoke(smoke);
			smoke.InitParticleQuad(smoke.vertices);
			this.smokeParticles.push(smoke);
		}
		for (let i = 0; i < cells; ++i) {
			const sparkle = rt.CreateSpriteParticle(this.positionVector, 1);
			if (!sparkle) {
				continue;
			}
			sparkle.effectId = this.id;
			sparkle.columnIndex = i;
			sparkle.rowIndex = 0;
			sparkle.groupIndex = 1;
			sparkle.SetSprite(EFFECT_SPRITES + 'particle2.spr');
			sparkle.SetAction(EFFECT_SPRITES + 'particle2.act');
			this.resetSparkle(sparkle);
			sparkle.InitParticleQuad(sparkle.vertices);
			this.spriteParticles.push(sparkle);
		}
	}

	InitEvents() {
		if (this.id === EF.EF_SU_CN_POWDERING) {
			this.AddEvent(0, 'effect\\su_cn_powdering.wav', 0, 0);
		}
	}

	/** a sparkle somewhere new: across the square, 7 to 13 units up, unseen, 0.2 to 0.4 its size */
	resetSparkle(sparkle) {
		const x = this.across();
		const y = randomSpan(7) + 7;
		const z = this.across();
		sparkle.velocity.x = x;
		sparkle.velocity.y = -y;
		sparkle.velocity.z = z;
		const size = randomSpan(3) + 1;
		sparkle.alpha = 0;
		sparkle.animationState = 0;
		sparkle.scale = f32(0.5 - f32(size * 0.10000000149011612));
	}

	/**
	 * a puff from nothing: growing by 6.1 to 11 units over its rise of 30 to 50 ticks, to an alpha of 50 to 149,
	 * green (red 66 to 115, blue 51 to 150)
	 */
	resetSmoke(smoke) {
		const growth = Math.max(rt.rand() % 50, 0);
		smoke.scale = 0;
		const rise = Math.max(rt.rand() % 21, 0);
		smoke.alpha = 0;
		smoke.angleParameter = rise + 30;
		smoke.speedParameter = f32(
			f32(f32((growth + 1) * 0.10000000149011612) + 6) / Math.imul(smoke.angleParameter, 2)
		);
		const top = randomSpan(100) + 50;
		smoke.effectParameter = top;
		smoke.animationParameters[0] = toInt(top / smoke.angleParameter);
		const blue = Math.max(rt.rand() % 100, 0);
		const red = Math.max(rt.rand() % 50, 0);
		smoke.SetColor(115 - red, 255, 150 - blue);
		smoke.animationState = 0;
	}

	IsAlive() {
		return [...this.smokeParticles, ...this.spriteParticles].some(particle => particle.animationState !== 2);
	}

	/** a puff's tick: its alpha up to its top then down by a rise's step, growing, facing the camera's pitch */
	updateSmoke(smoke) {
		if (smoke.animationState === 2) {
			return;
		}
		const top = smoke.effectParameter;
		const scale = f32(smoke.speedParameter + smoke.scale);
		let alpha = smoke.alpha;
		const step = toInt(top / smoke.angleParameter);
		if (smoke.animationState === 0) {
			alpha += step;
			if (top <= alpha) {
				alpha = top;
				smoke.animationState = 1;
			}
		} else {
			alpha -= step;
			if (alpha < 0) {
				if (!this.ActorExists()) {
					alpha = 0;
					smoke.animationState = 2;
				} else {
					smoke.animationState = 0;
					this.resetSmoke(smoke);
					return;
				}
			}
		}
		smoke.alpha = alpha;
		smoke.scale = scale;
		const size = new Matrix();
		size.SetScale(scale, scale, 1);
		const pitch = new Matrix();
		pitch.MakeXRotation(f32(f32(rt.g_modeMgr.GetGameMode().camera.camera.pitch / 180) * 3.141592025756836));
		const transform = new Matrix();
		transform.Compose(size, pitch);
		assignStruct(smoke.transform, transform);
		smoke.position.x = f32(f32(this.position[0] + 0) + smoke.offset.x);
		smoke.position.y = f32(f32(this.position[1] - 10) + smoke.offset.y);
		smoke.position.z = f32(f32(this.position[2] + 0) + smoke.offset.z);
		++smoke.elapsedFrames;
	}

	/** a sparkle's tick: its alpha up or down by up to 29, rising up to 0.09 units */
	updateSparkle(sparkle) {
		if (sparkle.animationState === 2) {
			return;
		}
		let alpha = sparkle.alpha;
		if (sparkle.animationState === 0) {
			alpha += randomSpan(30);
			if (alpha >= 255) {
				alpha = 254;
				sparkle.animationState = 1;
			}
		} else if (sparkle.animationState === 1) {
			alpha -= randomSpan(30);
			if (alpha < 0) {
				if (!this.ActorExists()) {
					alpha = 0;
					sparkle.animationState = 2;
				} else {
					sparkle.animationState = 0;
					this.resetSparkle(sparkle);
					return;
				}
			}
		}
		sparkle.alpha = alpha;
		const velocity = sparkle.velocity;
		velocity.y = f32(velocity.y + f32(randomSpan(10) * 0.009999999776482582));
		sparkle.position.x = f32(velocity.x + this.position[0]);
		sparkle.position.y = f32(velocity.y + this.position[1]);
		sparkle.position.z = f32(velocity.z + this.position[2]);
		++sparkle.elapsedFrames;
	}

	OnProcess() {
		this.smokeParticles.forEach(smoke => this.updateSmoke(smoke));
		this.spriteParticles.forEach(sparkle => this.updateSparkle(sparkle));
	}

	Render() {
		for (const smoke of this.smokeParticles) {
			if (smoke.animationState !== 2) {
				smoke.Render(0, 0, 1, 0, 1, 0, 1);
			}
		}
		for (const sparkle of this.spriteParticles) {
			if (sparkle.animationState !== 2) {
				sparkle.Draw(1);
			}
		}
	}

	Close() {
		this.smokeParticles.forEach(rt.FreeParticle);
		this.smokeParticles.length = 0;
		this.spriteParticles.forEach(rt.FreeParticle);
		this.spriteParticles.length = 0;
	}
}

/** the bullet sprite (in the monster folder) a monster's job shoots; skel_archer_arrow for the rest */
const BULLETS = new Map(
	Object.entries({
		canon_bullet: [20936, 21052, 22216, 22218, 22219, 22232, 22234, 22235],
		RIGEL_BULLET: [22175, 22176],
		phylla_bullet: [22204],
		mg_corruption_root_h_bullet: [22197, 22198, 22199],
		mg_corruption_root_bullet: [22214, 22215, 22226, 22227],
		VR_MD_DREGG1_bullet: [22245],
		VR_MD_DREGG2_bullet: [22246],
		EP21_YORKER_Bullet: [22322],
		EP21_YOSTER_D_bullet: [22326],
		EP21_YOSTER_E_bullet: [22327],
		EP21_YORMI_bullet: [22354, 22418],
		EP21_YORDOS_Bullet: [22355, 22366, 22416],
		EP21_YOSCOPUS_Bullet: [22359, 22420],
		violen_bullet: [22383, 22384],
		CH1_SHADOW_JAILER_bullet: [22464],
		CH1_SCABIOSA_bullet: [22467],
		CH1_LOBELIA_bullet: [22468]
	}).flatMap(([name, jobs]) => jobs.map(job => [job, name]))
);

/** the monster sprite folder */
const MONSTER_SPRITES = '\xb8\xf3\xbd\xba\xc5\xcd\\';

/**
 * A monster's arrow (CSprArrowEffect; EF_SPR_ARROW 2404): its bullet sprite (by the monster's job, set with
 * SetBulletSprite) leaving the target 2.5 units toward the shooter and 10 units up, at its heading against the
 * camera, flying to the shooter in 8 steps of 24 ms (faster below 40 units, to cover 40 units in them) once its
 * delay is over, timed by the clock. It waits, undrawn, while its sprite's action is not loaded.
 */
export class SprArrow extends CEffect {
	constructor() {
		super(0);
		this.spriteParticle = null;
		this.startTick = 0;
		this.startX = 0;
		this.startY = 0;
		this.startZ = 0;
		this.velocityX = 0;
		this.velocityY = 0;
		this.velocityZ = 0;
		this.travelSpeedScale = 1;
		this.heading = 0;
		this.delayFrames = 0;
		this.spriteFrame = 0;
		this.launched = 0;
		this.alive = 1;
	}

	Open() {
		const at = this.positionVector;
		const arrow = (this.spriteParticle = rt.CreateSpriteParticle(at, 0x101));
		if (!arrow) {
			return;
		}
		arrow.effectId = this.id;
		arrow.columnIndex = 0;
		arrow.rowIndex = 0;
		arrow.groupIndex = 1;
		vsetxyz(arrow.velocity, 0, -10, 0);
		arrow.position.x = at.x;
		arrow.position.y = at.y;
		arrow.position.z = at.z;
		this.startTick = rt.timeGetTime() | 0;
		this.startX = at.x;
		this.startY = at.y;
		this.startZ = at.z;
	}

	/** the monster's bullet sprite */
	SetBulletSprite(job) {
		const arrow = this.spriteParticle;
		if (!arrow) {
			return;
		}
		const name = BULLETS.get(job) || 'skel_archer_arrow';
		arrow.SetSprite(`${MONSTER_SPRITES}${name}.spr`);
		arrow.SetAction(`${MONSTER_SPRITES}${name}.act`);
	}

	IsAlive() {
		return this.alive;
	}

	/** its way to the shooter, its heading, and its start 2.5 units along it */
	launch(arrow) {
		this.launched = 1;
		this.SetSourceActor(this.sourceActor);
		const dx = f32(this.sourcePosition[0] - arrow.position.x);
		const dy = f32(this.sourcePosition[1] - arrow.position.y);
		const dz = f32(this.sourcePosition[2] - arrow.position.z);
		this.velocityX = f32(dx * 0.125);
		this.velocityZ = f32(dz * 0.125);
		this.velocityY = f32(dy * 0.125);
		const lengthSquared = f32(f32(f32(dy * dy) + f32(dx * dx)) + f32(dz * dz));
		const length = f32(Math.sqrt(lengthSquared));
		if (length < 40) {
			this.travelSpeedScale = f32(40 / length);
			this.velocityX = f32(this.velocityX * this.travelSpeedScale);
			this.velocityY = f32(this.velocityY * this.travelSpeedScale);
			this.velocityZ = f32(this.velocityZ * this.travelSpeedScale);
		}
		let angle = 0;
		if (dx !== 0 || dz !== 0) {
			angle = f32(f32(f32(Math.atan2(-dx, -dz)) / 3.141592025756836) * 180);
			if (angle < 0) {
				angle = f32(angle + 360);
			}
		}
		this.heading = angle;
		const inverse = f32(1 / length);
		arrow.position.x = f32(arrow.position.x + f32(f32(inverse * dx) * 2.5));
		arrow.position.y = f32(arrow.position.y + f32(f32(inverse * dy) * 2.5));
		arrow.position.z = f32(arrow.position.z + f32(f32(inverse * dz) * 2.5));
	}

	OnProcess() {
		const ticks = f32(((rt.timeGetTime() - (this.startTick >>> 0)) >>> 0) / 24);
		if (ticks < this.delayFrames) {
			return;
		}
		const arrow = this.spriteParticle;
		if (!arrow || !arrow.action) {
			return;
		}
		if (!this.launched) {
			this.launch(arrow);
		}
		++arrow.elapsedFrames;
		const time = f32(ticks - this.delayFrames);
		if (this.frame > 8) {
			this.spriteFrame = Math.min(this.spriteFrame + 1, (arrow.action.FrameCount(0) | 0) - 1);
		}
		arrow.angle = f32(this.heading - rt.g_modeMgr.GetGameMode().camera.camera.yaw);
		arrow.position.x = f32(f32(f32(time * this.velocityX) + this.startX) + arrow.velocity.x);
		arrow.position.y = f32(f32(f32(this.velocityY * time) + this.startY) + arrow.velocity.y);
		arrow.position.z = f32(f32(f32(this.velocityZ * time) + this.startZ) + arrow.velocity.z);
		if (time > f32(8 / this.travelSpeedScale)) {
			this.alive = false;
		}
	}

	Render() {
		if (this.spriteParticle !== null && this.launched) {
			this.spriteParticle.Draw(1);
		}
	}

	Close() {
		if (this.spriteParticle !== null) {
			rt.FreeParticle(this.spriteParticle);
			this.spriteParticle = null;
		}
	}
}

/** the immune property marks' sprites (in EF_IMMUNE_PROPERTY), by id */
const IMMUNE = ['NOTHING', 'WATER', 'GROUND', 'FIRE', 'WIND', 'POISON', 'SAINT', 'DARKNESS', 'TELEKINESIS', 'UNDEAD'];

/**
 * the generic sprites' looks by id: the sprite (in the effect folder, or the monster folder for Violen's hit), how
 * fast it plays (ticks a frame), its size, depth offset, render flags, loop mode and animation; the rest stay as
 * a sprite particle starts (2 ticks a frame)
 */
const SPRITE_LOOKS = new Map([
	[EF.EF_GROUND_EXPLOSION, { name: 'm_ef03', frameDelay: 4, scale: 1.5 }],
	[
		EF.EF_BAKURETSU_HADOU,
		{
			name: 'bakuretsu_hadou\\bakuretsu_hadou',
			depthOffset: 0.0003000000142492354,
			flags: 257,
			loopMode: 0,
			frameDelay: 8
		}
	],
	[EF.EF_POPCORN, { name: 'EF_POPCORN\\EF_POPCORN', loopMode: 1, depthOffset: 0.0003000000142492354, frameDelay: 8 }],
	...IMMUNE.map(property => [
		EF[`EF_IMMUNE_PROPERTY_${property}`],
		{ name: `EF_IMMUNE_PROPERTY\\EF_IMMUNE_PROPERTY_${property}`, loopMode: 0, depthOffset: 0.0003000000142492354 }
	]),
	[EF.EF_RANDOM_OPT_YELLOW, { name: 'random_opt_spr\\yellow', loopMode: 0, frameDelay: 4 }],
	...[
		[EF.EF_SUBJECT_AURA_1211, 2],
		[EF.EF_SUBJECT_AURA_1212, 0],
		[EF.EF_SUBJECT_AURA_1213, 1]
	].map(([id, animation]) => [
		id,
		{
			name: 'subject_aura\\subject_aura',
			frameDelay: 8,
			loopMode: 0,
			depthOffset: 0.0003000000142492354,
			flags: 257,
			animation
		}
	]),
	...['book_of_dimension', 'book_of_creatingstar', 'curse_explosion', 'soul_reaper'].map(name => [
		EF[`EF_${name.toUpperCase()}`],
		{ name: `${name}\\${name}`, frameDelay: 4, loopMode: 1, flags: 257 }
	]),
	...['soul_shadow', 'soul_fairy', 'soul_falcon', 'soul_explosion'].map(name => [
		EF[`EF_${name.toUpperCase()}`],
		{ name: `${name}\\${name}`, depthOffset: 0.0003000000142492354, frameDelay: 4, loopMode: 1, flags: 257 }
	]),
	[
		EF.EF_VALKYRIE_WING,
		{
			name: 'valkyrie_wing\\valkyrie_wing',
			loopMode: 0,
			depthOffset: 0.0010000000474974513,
			frameDelay: 6,
			flags: 257
		}
	],
	[
		EF.EF_C_AMDARAIS_EFFECT,
		{ name: 'c_amdarais_effect', depthOffset: 9.999999747378752e-5, frameDelay: 6, loopMode: 0, flags: 1 }
	],
	...['small', 'midium', 'large'].map(size => [
		EF[`EF_BLACKBUBBLE_${size.toUpperCase()}`],
		{
			name: `black_bubble\\${size}\\blackbubble_${size}`,
			depthOffset: 9.999999747378752e-5,
			frameDelay: 6,
			loopMode: 0,
			flags: 1
		}
	]),
	[
		EF.EF_SERPENT_SHADOW,
		{
			name: 'Serpent_Shadow\\Serpent_Shadow',
			loopMode: 0,
			depthOffset: 0.0010000000474974513,
			frameDelay: 4,
			flags: 13
		}
	],
	[
		EF.EF_VIOLEN_HIT,
		{
			folder: '\xb8\xf3\xbd\xba\xc5\xcd\\',
			name: 'violen_hit',
			loopMode: 1,
			depthOffset: 0.0010000000474974513,
			frameDelay: 4
		}
	],
	[
		EF.EF_C_AURA_OF_GHOST_S,
		{ name: 'C_Aura_Of_Ghost_S\\C_Aura_Of_Ghost_S', loopMode: 0, depthOffset: 0.0010000000474974513, frameDelay: 4 }
	],
	[
		EF.EF_C_GUIDE_OF_DEAD_TEXT,
		{
			name: 'C_Guide_Of_Dead_Text\\C_Guide_Of_Dead_Text',
			loopMode: 0,
			depthOffset: 0.0010000000474974513,
			frameDelay: 12
		}
	],
	[
		EF.EF_C_MEDJED_TEXT,
		{ name: 'C_Medjed_Text\\C_Medjed_Text', loopMode: 0, depthOffset: 0.0010000000474974513, frameDelay: 12 }
	],
	[
		EF.EF_ATQUE_POENITENTIA,
		{
			name: 'Atque_Poenitentia\\Atque_Poenitentia',
			loopMode: 0,
			depthOffset: 0.0010000000474974513,
			frameDelay: 4,
			flags: 13
		}
	],
	[
		EF.EF_PERM_FROST_OBLIVION,
		{
			name: 'Perm_Frost_Oblivion\\Perm_Frost_Oblivion',
			depthOffset: 0.0010000000474974513,
			frameDelay: 4,
			loopMode: 0,
			flags: 1
		}
	],
	[
		EF.EF_S_BEELZEBUB_WING,
		{
			name: 'S_Beelzebub_Wing\\S_Beelzebub_Wing',
			flags: 1,
			depthOffset: 0.001500000013038516,
			loopMode: 0,
			frameDelay: 8
		}
	],
	[
		EF.EF_C_2025ROSFESTA,
		{ name: 'C_2025RosFesta', depthOffset: 0.001500000013038516, flags: 1, loopMode: 0, frameDelay: 8 }
	]
]);

/** the sprites kept while their character is there (the rest while the sprite plays) */
const WHILE_ACTOR = new Set([
	EF.EF_BAKURETSU_HADOU,
	...IMMUNE.map(property => EF[`EF_IMMUNE_PROPERTY_${property}`]),
	EF.EF_SUBJECT_AURA_1211,
	EF.EF_SUBJECT_AURA_1212,
	EF.EF_SUBJECT_AURA_1213,
	EF.EF_VALKYRIE_WING,
	EF.EF_C_AMDARAIS_EFFECT,
	EF.EF_BLACKBUBBLE_SMALL,
	EF.EF_BLACKBUBBLE_MIDIUM,
	EF.EF_BLACKBUBBLE_LARGE,
	EF.EF_SERPENT_SHADOW,
	EF.EF_C_AURA_OF_GHOST_S,
	EF.EF_ATQUE_POENITENTIA,
	EF.EF_PERM_FROST_OBLIVION,
	EF.EF_C_GUIDE_OF_DEAD_TEXT,
	EF.EF_C_MEDJED_TEXT,
	EF.EF_C_2025ROSFESTA,
	EF.EF_S_BEELZEBUB_WING
]);

/**
 * how far above the effect's spot a sprite goes for its character (null: not moved this tick), by id; the
 * immune marks and Bakuretsu Hadou sit above where the name would be (25 and 8 units, whole units, without a
 * character too), the auras and wings above the name only with a character
 */
function liftOf(id, actor) {
	const name = actor && actor.GetNameOffset();
	switch (id) {
		case EF.EF_BAKURETSU_HADOU:
			return actor ? toInt(f32(name + 8)) : 8;
		case EF.EF_IMMUNE_PROPERTY_NOTHING:
		case EF.EF_IMMUNE_PROPERTY_WATER:
		case EF.EF_IMMUNE_PROPERTY_GROUND:
		case EF.EF_IMMUNE_PROPERTY_FIRE:
		case EF.EF_IMMUNE_PROPERTY_WIND:
		case EF.EF_IMMUNE_PROPERTY_POISON:
		case EF.EF_IMMUNE_PROPERTY_SAINT:
		case EF.EF_IMMUNE_PROPERTY_DARKNESS:
		case EF.EF_IMMUNE_PROPERTY_TELEKINESIS:
		case EF.EF_IMMUNE_PROPERTY_UNDEAD:
			return actor ? toInt(f32(name + 25)) : 25;
	}
	if (!actor) {
		return null;
	}
	switch (id) {
		case EF.EF_SUBJECT_AURA_1211:
		case EF.EF_SUBJECT_AURA_1212:
		case EF.EF_SUBJECT_AURA_1213:
			return toInt(f32(name + 8));
		case EF.EF_VALKYRIE_WING:
			return toInt(f32(name + rt.g_masterReachDistance));
		case EF.EF_SERPENT_SHADOW:
		case EF.EF_C_AURA_OF_GHOST_S:
			return toInt(name);
		case EF.EF_C_GUIDE_OF_DEAD_TEXT:
		case EF.EF_C_MEDJED_TEXT:
			return name;
		case EF.EF_ATQUE_POENITENTIA:
			return rt.g_session.IsDoramJob(actor.GetEffectiveJob(-1))
				? f32(name + rt.g_spritePoenitentiaDoramLift)
				: f32(name + rt.g_spritePoenitentiaLift);
		case EF.EF_PERM_FROST_OBLIVION:
			return rt.g_session.IsDoramJob(actor.GetEffectiveJob(-1)) ? 2.200000047683716 : 0.4000000059604645;
	}
	return null;
}

/**
 * A sprite on a character or a spot (CSpriteEffect; EF_GROUND_EXPLOSION 990, EF_BAKURETSU_HADOU 1130, EF_POPCORN
 * 1147, the immune property marks 1151 to 1160, EF_RANDOM_OPT_YELLOW 1192, the subject auras 1211 to 1213, the
 * books, curse and soul sprites 1231 to 1237 and 1242, EF_VALKYRIE_WING 1377, EF_C_AMDARAIS_EFFECT 1419, the black
 * bubbles 1617 to 1619, EF_SERPENT_SHADOW 2394, EF_VIOLEN_HIT 2420, EF_C_AURA_OF_GHOST_S 2424,
 * EF_ATQUE_POENITENTIA 2428, EF_PERM_FROST_OBLIVION 2429, the Guide of the Dead and Medjed texts 2430 and 2431,
 * EF_C_2025ROSFESTA 2443, EF_S_BEELZEBUB_WING 2458): one sprite drawn from its second tick, its look by id. The
 * ground explosion lasts 100 ticks, the yellow random option sprite while its item is on the ground, the marks,
 * auras, wings, bubbles and texts while their character is there (the marks and some lifted above its name, the
 * popcorn and the yellow sprite just below the spot, the Beelzebub wing and Ros Festa sprite placed on the screen
 * by the character's size), the rest while the sprite plays.
 */
export class SpriteEffect extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		const sprite = rt.CreateSpriteParticle(this.positionVector, 0x200);
		if (!sprite) {
			return;
		}
		sprite.effectId = this.id;
		sprite.columnIndex = 1;
		sprite.rowIndex = 0;
		sprite.groupIndex = 1;
		sprite.renderOptions |= 0x200;
		sprite.frameDelay = 2;
		sprite.alpha = 255;
		this.effectLifetime = 100;
		const look = SPRITE_LOOKS.get(this.id);
		if (look) {
			const name = (look.folder || EFFECT_SPRITES) + look.name;
			sprite.SetSprite(name + '.spr');
			sprite.SetAction(name + '.act');
			for (const field of ['frameDelay', 'scale', 'depthOffset', 'flags', 'loopMode', 'animation']) {
				if (field in look) {
					sprite[field] = look[field];
				}
			}
		}
		sprite.actorId = this.actor | 0;
		this.particles.push(sprite);
	}

	IsAlive() {
		if (this.id === EF.EF_GROUND_EXPLOSION) {
			return !this.IsFinished();
		}
		if (this.id === EF.EF_RANDOM_OPT_YELLOW) {
			const mode = rt.g_modeMgr.GetGameMode();
			const scene = mode && mode.scene;
			return this.actor !== 0 && !!scene && !!scene.GetItemByAID(this.actor);
		}
		if (WHILE_ACTOR.has(this.id)) {
			return this.ActorExists();
		}
		return this.particles.some(sprite => sprite.life === 0 || f32(sprite.life * 60) > sprite.elapsedFrames);
	}

	OnProcess() {
		for (const sprite of this.particles) {
			++sprite.elapsedFrames;
			const at = sprite.position;
			switch (this.id) {
				case EF.EF_POPCORN:
				case EF.EF_RANDOM_OPT_YELLOW:
					at.x = f32(this.position[0] + 0);
					at.y = f32(this.position[1] - rt.g_projectionDepthOffset);
					at.z = f32(this.position[2] + 0);
					continue;
				case EF.EF_S_BEELZEBUB_WING:
				case EF.EF_C_2025ROSFESTA:
					sprite.applyActorExtent = 1;
					sprite.applyActorLift = 1;
					sprite.screenOffsetY = this.id === EF.EF_S_BEELZEBUB_WING ? -105 : 0;
					sprite.screenOffsetX = 0;
					break;
			}
			if (this.id === EF.EF_S_BEELZEBUB_WING || this.id === EF.EF_C_2025ROSFESTA || !SPRITE_LIFTS.has(this.id)) {
				at.x = this.position[0];
				at.y = this.position[1];
				at.z = this.position[2];
				continue;
			}
			const lift = liftOf(this.id, rt.FindRenderObject(this.actor));
			if (lift !== null) {
				at.x = f32(this.position[0] + 0);
				at.y = f32(this.position[1] + -lift);
				at.z = f32(this.position[2] + 0);
			}
		}
	}

	Render() {
		for (const sprite of this.particles) {
			if (sprite.elapsedFrames > 0) {
				sprite.Draw(1);
			}
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** the sprites lifted above their character's name (see liftOf) */
const SPRITE_LIFTS = new Set([
	EF.EF_BAKURETSU_HADOU,
	...IMMUNE.map(property => EF[`EF_IMMUNE_PROPERTY_${property}`]),
	EF.EF_SUBJECT_AURA_1211,
	EF.EF_SUBJECT_AURA_1212,
	EF.EF_SUBJECT_AURA_1213,
	EF.EF_VALKYRIE_WING,
	EF.EF_SERPENT_SHADOW,
	EF.EF_C_AURA_OF_GHOST_S,
	EF.EF_C_GUIDE_OF_DEAD_TEXT,
	EF.EF_C_MEDJED_TEXT,
	EF.EF_ATQUE_POENITENTIA,
	EF.EF_PERM_FROST_OBLIVION
]);

registerAllocator(EF.EF_KO_HUUMARANKA, Scatter);
for (const id of [
	EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER,
	EF.EF_SU_CN_METEOR_FALL,
	EF.EF_SU_LUNATIC_CARROT_BEAT_METEOR_SHOWER2,
	EF.EF_SU_CN_METEOR_FALL2
]) {
	registerAllocator(id, Meteor);
}
registerAllocator(EF.EF_CLOUD_KILL, CloudKill);
registerAllocator(EF.EF_SU_SV_ROOTTWIST, RootTwist);
registerAllocator(EF.EF_SU_SV_STEMSPEAR_EFFECT, StemSpear);
registerAllocator(EF.EF_SU_SVG_SPIRIT_EFFECT, SvgSpirit);
registerAllocator(EF.EF_TUNAPARTY, TunaParty);
registerAllocator(EF.EF_SPRITEMABLE, SpriteMable);
registerAllocator(EF.EF_SU_CN_POWDERING, Powdering);
registerAllocator(EF.EF_SPR_ARROW, SprArrow);
for (const id of SPRITE_LOOKS.keys()) {
	registerAllocator(id, SpriteEffect);
}
