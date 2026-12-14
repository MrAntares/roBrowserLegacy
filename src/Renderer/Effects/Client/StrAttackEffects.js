/**
 * Renderer/Effects/Client/StrAttackEffects.js
 *
 * Attack effects the client draws with its CEffect classes (EffectLists), each played by .str particles
 * (CEZ2STRParticle):
 * - the axe boomerang (CAxeBoomerang; EF_NEW_AXEBOOMERANG 1657, EF_SHIELD_SHOOTING 2183; AxeBoomerang.cpp);
 * - Triangle Shot's arrow (CTriangleShotArrow; EF_NEW_TRIANGLESHOT_ARROW 1324; TriangleShotArrow.cpp);
 * - Charging Pierce's charges (CChargingPierceNewEffect, EF_DK_CHARGINGPIERCE 2461; CChargingPierceEffect,
 *   EF_NEW_CHARGINGPIERCE 1764; ChargingPierceEffect.cpp);
 * - Shadow Exceed (CShadowExceedNew, EF_SHC_SHADOW_EXCEED 2467, ShadowExceedNewEffect.cpp; CShadowExceed,
 *   EF_SHADOW_EXCEED 1867, ShadowExceedEffect.cpp);
 * - Jupitel Thunderstorm (CJupitelThunderStormEffect; EF_HN_JUPITEL_THUNDER_STORM 2366;
 *   JupitelThunderStormEffect.cpp);
 * - Cart Cannon's ball (CCartCannon; EF_NEW_CART_CANNON 1357; CartCannon.cpp);
 * - Astral Strike (CAstralStrikeEffect; EF_ASTRAL_STRIKE 1768; AstralStrikeEffect.cpp);
 * - Acidified Zone's throw (CAcidifiedThrow; EF_ACIDIFIED_ZONE_FIRE 2206, _WATER 2214, _WIND 2222, _GROUND 2230;
 *   AcidifiedThrow.cpp);
 * - Dancing Knife (CDancingKnifeEffect; EF_DANCING_KNIFE 1829; MonsterSkillEffects.cpp).
 *
 * Where the client creates particles without checking for an empty pool, the class says so (roBrowser's skip a
 * missing one instead).
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the reference port
 * of those classes (tests/renderer/StrAttackEffectsDiff.test.js).
 * The numbers are single precision, rounded at each step.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** a .str particle's flags: alpha blended (1), with depth (4) */
const STR_FLAGS = 5;
/** the "minimum effects" service option: the mineffect .str files */
const MINIMUM_EFFECTS = 229;

/** the camera's view (CGameMode's camera frame) */
const view = () => rt.g_modeMgr.GetGameMode().camera.frame.view;

/** a copy of a point, rounded to floats (as the client's vectors keep it) */
const floats = v => ({ x: f32(v.x), y: f32(v.y), z: f32(v.z) });

/** v scaled, each axis rounded */
const scaled = (v, s) => ({ x: f32(v.x * s), y: f32(v.y * s), z: f32(v.z * s) });

/** the quadratic Bézier of start, control and end at t (the middle term, then the end, then the start, summed) */
function bezier(start, control, end, t) {
	const u = f32(1 - t);
	const first = scaled(start, f32(Math.pow(u, 2)));
	const last = scaled(end, f32(Math.pow(t, 2)));
	const middle = scaled(control, f32(f32(t + t) * u));
	return {
		x: f32(f32(middle.x + last.x) + first.x),
		y: f32(f32(middle.y + last.y) + first.y),
		z: f32(f32(middle.z + last.z) + first.z)
	};
}

/**
 * The axe boomerang (CAxeBoomerang): a looping .str (new_axeboomerang, or shield_shooting for Shield Shooting) on
 * a Bézier from the thrower to its target (the effect's character): out over 20 ticks (t 1 down to 0, 0.05 a
 * tick), the curve's middle point 20 units from the thrower turned 100 degrees, then back over 50 (0.02 a tick)
 * by a point 40 units out turned 260; it ends back at the thrower, or when its target goes.
 *
 * The client creates the axe without checking for an empty pool.
 */
export class AxeBoomerang extends CEffect {
	constructor() {
		super(0);
		this.emitter = null;
		this.alive = 0;
		this.returning = 0;
		this.processCount = 0;
		this.trajectoryTime = 0;
		this.particlePosition = { x: 0, y: 0, z: 0 };
		this.launchPosition = { x: 0, y: 0, z: 0 };
	}

	Open() {
		const axe = rt.CreateEZ2STRParticle(this.particlePosition, STR_FLAGS);
		if (axe) {
			if (this.id === EF.EF_SHIELD_SHOOTING) {
				axe.Load('shield_shooting\\shield_shooting\\shield_shooting.str');
			} else if (rt.g_serviceOptions.Get(MINIMUM_EFFECTS)) {
				axe.Open('mineffect\\new_axeboomerang\\new_axeboomerang\\new_axeboomerang.str');
			} else {
				axe.Open('new_axeboomerang\\new_axeboomerang\\new_axeboomerang.str');
			}
			axe.m_loop = 1;
		}
		this.emitter = axe;
		this.alive = 1;
		this.returning = 0;
		this.processCount = 0;
		this.trajectoryTime = 1;
	}

	IsAlive() {
		return this.alive !== 0;
	}

	OnProcess() {
		this.fly(this.emitter);
		++this.processCount;
	}

	fly(axe) {
		if (!axe) {
			return;
		}
		const target = rt.FindRenderObject(this.actor);
		if (!target) {
			this.alive = 0;
			return;
		}
		const thrower = rt.FindRenderObject(this.sourceActor);
		if (thrower) {
			this.launchPosition = floats(thrower.render.position);
		}
		let reach;
		let turn;
		if (this.returning === 0) {
			this.trajectoryTime = f32(this.trajectoryTime - 0.05000000074505806);
			if (this.trajectoryTime <= 0) {
				this.returning = 1;
			}
			reach = 20;
			turn = 1.7453290224075317;
		} else {
			this.trajectoryTime = f32(this.trajectoryTime + 0.019999999552965164);
			reach = 40;
			turn = 4.53785514831543;
		}
		const rotation = new Matrix();
		rotation.MakeYRotation(turn);
		const m = rotation.values;
		const launch = this.launchPosition;
		const at = target.render.position;
		const delta = { x: f32(launch.x - at.x), y: f32(launch.y - at.y), z: f32(launch.z - at.z) };
		const inverse = f32(
			1 / f32(Math.sqrt(f32(f32(f32(delta.y * delta.y) + f32(delta.x * delta.x)) + f32(delta.z * delta.z))))
		);
		const offset = {
			x: f32(f32(inverse * delta.x) * reach),
			y: f32(f32(inverse * delta.y) * reach),
			z: f32(f32(inverse * delta.z) * reach)
		};
		// the toward-the-target step turned about the thrower
		const control = {
			x: f32(f32(f32(f32(f32(offset.x * m[0]) + f32(offset.y * m[3])) + f32(offset.z * m[6])) + m[9]) + launch.x),
			y: f32(
				f32(f32(f32(f32(offset.x * m[1]) + f32(offset.y * m[4])) + f32(offset.z * m[7])) + m[10]) + launch.y
			),
			z: f32(f32(f32(f32(f32(offset.x * m[2]) + f32(offset.y * m[5])) + f32(offset.z * m[8])) + m[11]) + launch.z)
		};
		this.particlePosition = bezier(launch, control, at, this.trajectoryTime);
		if (this.trajectoryTime >= 1) {
			this.alive = 0;
		}
		axe.position.x = this.particlePosition.x;
		axe.position.y = this.particlePosition.y;
		axe.position.z = this.particlePosition.z;
		axe.Process(0, 0, 0);
	}

	Render() {
		if (this.emitter) {
			this.emitter.DrawScreen(view());
		}
	}

	Close() {
		if (this.emitter) {
			rt.FreeParticle(this.emitter);
		}
	}
}

/**
 * Triangle Shot's arrow (CTriangleShotArrow): a looping new_triangleshot_arrow.str from 4 units off the effect's
 * place toward the archer (the source; both 10 units up), an eighth of the way a tick (faster when nearer than 40
 * units, to cover 40) for 8 ticks, turned on the screen along its way; SetDelay holds it back (16 ms a tick).
 *
 * The client creates the arrow without checking for an empty pool.
 */
export class TriangleShotArrow extends CEffect {
	constructor() {
		super(0);
		this.arrow = null;
		this.step = 0;
		this.delay = 0;
		this.speed = 0;
		this.current = { x: 0, y: 0, z: 0 };
		this.direction = { x: 0, y: 0, z: 0 };
		this.origin = { x: 0, y: 0, z: 0 };
	}

	Open() {
		const at = this.current;
		at.x = this.position[0];
		at.y = this.position[1];
		at.z = this.position[2];
		const arrow = rt.CreateEZ2STRParticle(at, STR_FLAGS);
		if (arrow) {
			arrow.Open(
				rt.g_serviceOptions.Get(MINIMUM_EFFECTS)
					? 'mineffect\\new_triangleshot\\new_triangleshot_arrow\\new_triangleshot_arrow.str'
					: 'new_triangleshot\\new_triangleshot_arrow\\new_triangleshot_arrow.str'
			);
			arrow.m_loop = 1;
		}
		this.arrow = arrow;
		this.speed = 1;
		this.delay = 0;
		this.step = 0;
		at.y = f32(at.y - 10);
		const source = this.sourcePositionVector;
		const target = { x: source.x, y: f32(source.y - 10), z: source.z };
		const dx = f32(target.x - at.x);
		const dy = f32(target.y - at.y);
		const dz = f32(target.z - at.z);
		const length = f32(Math.sqrt(f32(f32(f32(dy * dy) + f32(dx * dx)) + f32(dz * dz))));
		this.direction = { x: f32(dx * 0.125), y: f32(dy * 0.125), z: f32(dz * 0.125) };
		if (length < 40) {
			this.speed = f32(40 / length);
			this.direction = scaled(this.direction, this.speed);
		}
		const inverse = f32(1 / f32(Math.sqrt(f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz)))));
		at.x = f32(f32(f32(inverse * dx) * 4) + at.x);
		at.y = f32(f32(f32(inverse * dy) * 4) + at.y);
		at.z = f32(f32(f32(inverse * dz) * 4) + at.z);
		this.origin = { ...at };
		this.position[0] = at.x;
		this.position[1] = at.y;
		this.position[2] = at.z;
		// its heading on the screen
		const angle = f32(Math.atan2(f32(target.z - at.z), f32(target.x - at.x)));
		let yaw = f32(rt.g_modeMgr.GetGameMode().CameraDesiredYaw() + f32(f32(angle / PI) * 180));
		if (yaw < 0) {
			yaw = f32(yaw + 360);
		}
		if (arrow) {
			arrow.m_angle = f32(360 - yaw);
		}
	}

	IsAlive() {
		return this.step <= f32(8 / this.speed);
	}

	OnProcess() {
		if (this.delay > 0) {
			this.delay -= 16;
			return;
		}
		const arrow = this.arrow;
		if (arrow) {
			const step = this.step;
			const now = this.current;
			now.x = f32(f32(step * this.direction.x) + this.origin.x);
			now.y = f32(f32(step * this.direction.y) + this.origin.y);
			now.z = f32(f32(step * this.direction.z) + this.origin.z);
			this.position[0] = now.x;
			this.position[1] = now.y;
			this.position[2] = now.z;
			arrow.position.x = now.x;
			arrow.position.y = now.y;
			arrow.position.z = now.z;
			arrow.Process(0, 0, 0);
		}
		++this.step;
	}

	Render() {
		if (this.arrow) {
			this.arrow.DrawScreen(view());
		}
	}

	SetDelay(delay) {
		this.delay = delay;
	}

	Close() {
		if (this.arrow) {
			rt.FreeParticle(this.arrow);
		}
	}
}

/** a point through a camera matrix, each axis summed x, y, z */
function transformPoint(m, p) {
	const v = m.values;
	return {
		x: f32(f32(f32(f32(p.x * v[0]) + f32(p.y * v[3])) + f32(p.z * v[6])) + v[9]),
		y: f32(f32(f32(f32(p.x * v[1]) + f32(p.y * v[4])) + f32(p.z * v[7])) + v[10]),
		z: f32(f32(f32(f32(p.x * v[2]) + f32(p.y * v[5])) + f32(p.z * v[8])) + v[11])
	};
}

/** whether a .str particle still plays by its life (60 frames a second; a life of 0 plays on) */
const playing = particle => particle.life === 0 || f32(particle.life * 60) > particle.elapsedFrames;

/** the client's Charging Pierce marks, in the view: two rows of five over the character */
const PIERCE_MARKS = [
	{ x: -7.5, y: -23.45, z: 0 },
	{ x: -3.75, y: -23.45, z: 0 },
	{ x: 0, y: -23.45, z: 0 },
	{ x: 3.75, y: -23.45, z: 0 },
	{ x: 7.5, y: -23.45, z: 0 },
	{ x: -7.5, y: -20, z: 0 },
	{ x: -3.75, y: -20, z: 0 },
	{ x: 0, y: -20, z: 0 },
	{ x: 3.75, y: -20, z: 0 },
	{ x: 7.5, y: -20, z: 0 }
];

/**
 * Charging Pierce's charges (CChargingPierceNewEffect; EF_DK_CHARGINGPIERCE 2461): a held chargingpierce_cast2.str
 * (three quarters size) for each charge (SetCount, up to 10), in two rows of five over the character, kept on the
 * screen where the effect's place is; it lasts while its character is there
 */
export class ChargingPierceNew extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	SetCount(count) {
		if (count > 10) {
			return;
		}
		if (this.emitters.length > count >>> 0) {
			this.Close();
		}
		for (let index = this.emitters.length; index < count; ++index) {
			const mark = PIERCE_MARKS[index];
			const particle = rt.CreateEZ2STRParticle(mark, STR_FLAGS);
			if (!particle) {
				continue;
			}
			particle.Load('DRAGON_KNIGHT\\DK_CHARGINGPIERCE\\chargingpierce_cast2\\chargingpierce_cast2.str');
			particle.offset.x = f32(mark.x);
			particle.offset.y = f32(mark.y);
			particle.offset.z = f32(mark.z);
			particle.m_hold = 1;
			particle.m_scale = 0.75;
			this.emitters.push(particle);
		}
	}

	Open() {
		this.retained = 1;
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const v = frame.view.values;
		const w = frame.inverse.values;
		for (const particle of this.emitters) {
			const origin = this.positionVector;
			// x summed y first
			const x = f32(f32(f32(f32(origin.y * v[3]) + f32(origin.x * v[0])) + f32(origin.z * v[6])) + v[9]);
			const y = f32(f32(f32(f32(origin.x * v[1]) + f32(origin.y * v[4])) + f32(origin.z * v[7])) + v[10]);
			const z = f32(f32(f32(f32(origin.x * v[2]) + f32(origin.y * v[5])) + f32(origin.z * v[8])) + v[11]);
			const at = { x: f32(x + particle.offsetX), y: f32(y + particle.offsetY), z: f32(z + particle.offsetZ) };
			// back to the world, every axis summed y first
			particle.position.x = f32(f32(f32(f32(at.y * w[3]) + f32(at.x * w[0])) + f32(at.z * w[6])) + w[9]);
			particle.position.y = f32(f32(f32(f32(at.y * w[4]) + f32(at.x * w[1])) + f32(at.z * w[7])) + w[10]);
			particle.position.z = f32(f32(f32(f32(at.y * w[5]) + f32(at.x * w[2])) + f32(at.z * w[8])) + w[11]);
			particle.Process(0, 0, 0);
		}
	}

	Render() {
		for (const particle of this.emitters) {
			particle.DrawScreen(view());
		}
	}

	Close() {
		for (const particle of this.emitters) {
			rt.FreeParticle(particle);
		}
		this.emitters.length = 0;
	}
}

/** the older Charging Pierce marks, in the view: two rows of five over the character */
const OLD_PIERCE_MARKS = [
	[-5, -2.5],
	[-2.5, -2.5],
	[-0, -2.5],
	[2.5, -2.5],
	[5, -2.5],
	[-5, 0],
	[-2.5, 0],
	[0, 0],
	[2.5, 0],
	[5, 0]
];

/**
 * The older Charging Pierce's charges (CChargingPierceEffect; EF_NEW_CHARGINGPIERCE 1764): a new_chargingpierce_cast.str
 * for each charge (SetCount, up to 10) in two rows of five over the character (3 units higher mounted), kept on the
 * screen where the effect's place is; when one has played its life it turns into an orb (cha_orb.bmp, a camera
 * facing quad one and a half big) there. It lasts while its character is there.
 *
 * The client creates the .str particles and the orbs without checking for an empty pool.
 */
export class ChargingPierce extends CEffect {
	constructor() {
		super(0);
		this.offsets = OLD_PIERCE_MARKS.map(([x, y]) => ({ x, y, z: 0 }));
		this.sparks = new Array(10).fill(null);
		this.emitters = new Array(10).fill(null);
	}

	ActiveCount() {
		let count = 0;
		for (let index = 0; index < 10; ++index) {
			if (this.sparks[index] || this.emitters[index]) {
				++count;
			}
		}
		return count;
	}

	SetCount(count) {
		if (count > 10) {
			return;
		}
		if (this.ActiveCount() > count) {
			this.Close();
		}
		for (let index = this.ActiveCount(); index < count; ++index) {
			if (this.sparks[index] || this.emitters[index]) {
				continue;
			}
			const particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (particle) {
				particle.Open('new_chargingpierce\\new_chargingpierce_cast\\new_chargingpierce_cast.str');
			}
			this.emitters[index] = particle;
		}
	}

	Open() {
		this.retained = 1;
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** how high the marks sit: 3 units higher on a mount */
	height(base) {
		const actor = rt.FindRenderObject(this.actor);
		return actor ? f32(base - (actor.MountType() ? 3 : 0)) : base;
	}

	OnProcess() {
		for (let index = 0; index < 10; ++index) {
			const offset = this.offsets[index];
			const spark = this.sparks[index];
			if (spark) {
				this.placeOrb(spark, offset);
			}
			const emitter = this.emitters[index];
			if (!emitter) {
				continue;
			}
			if (playing(emitter)) {
				const height = this.height(-13);
				const frame = rt.g_modeMgr.GetGameMode().camera.frame;
				const at = transformPoint(frame.view, this.positionVector);
				at.x = f32(at.x + offset.x);
				at.y = f32(at.y + f32(height + offset.y));
				const world = transformPoint(frame.inverse, at);
				emitter.position.x = world.x;
				emitter.position.y = world.y;
				emitter.position.z = world.z;
				emitter.Process(0, 0, 0);
				++emitter.elapsedFrames;
			} else {
				rt.FreeParticle(emitter);
				this.emitters[index] = null;
				if (!this.sparks[index]) {
					this.sparks[index] = this.orb();
				}
			}
		}
	}

	/** an orb where a charge played out */
	orb() {
		const orb = rt.CreateParticle(this.positionVector, 0x101);
		if (orb) {
			orb.effectId = this.id;
			orb.columnIndex = 1;
			orb.rowIndex = 0;
			orb.groupIndex = 1;
			orb.SetTexture('effect\\new_chargingpierce\\cha_orb.bmp');
			orb.scale = 1.5;
			orb.depthOffset = 0.03500000014901161;
			orb.InitParticleQuad(orb.vertices);
		}
		return orb;
	}

	/** an orb's quad: its mark turned to face the camera, 10 units over the character (13 on a mount) */
	placeOrb(spark, offset) {
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		const pitch = f32(f32(camera.pitch / 180) * PI);
		const yaw = f32(f32(camera.yaw / 180) * PI);
		const height = this.height(-10);
		const facing = new Matrix();
		facing.MakeXRotation(pitch);
		facing.AppendYRotation(yaw);
		const turned = transformPoint(facing, {
			x: f32(offset.x + 0),
			y: f32(height + offset.y),
			z: f32(offset.z + 0)
		});
		const scaling = new Matrix();
		scaling.SetScale(spark.scale, spark.scale, 1);
		const translation = new Matrix();
		translation.MakeTranslate(
			f32(turned.x + this.position[0]),
			f32(turned.y + this.position[1]),
			f32(turned.z + this.position[2])
		);
		const sized = new Matrix();
		sized.Compose(scaling, facing);
		const transform = new Matrix();
		transform.Compose(sized, translation);
		assignStruct(spark.transform, transform);
	}

	Render() {
		for (let index = 0; index < 10; ++index) {
			const spark = this.sparks[index];
			if (spark) {
				const texture = spark.texture;
				const left = f32(rt.g_textureOffsetX / texture.TextureWidth());
				const right = f32(f32(texture.Width() + rt.g_textureOffsetX) / texture.TextureWidth());
				const top = f32(rt.g_textureOffsetY / texture.TextureHeight());
				const bottom = f32(f32(texture.Height() + rt.g_textureOffsetY) / texture.TextureHeight());
				spark.Render(1, bottom, top, left, right, 0, 1);
			}
			if (this.emitters[index]) {
				this.emitters[index].DrawScreen(view());
			}
		}
	}

	Close() {
		for (let index = 0; index < 10; ++index) {
			if (this.sparks[index]) {
				rt.FreeParticle(this.sparks[index]);
				this.sparks[index] = null;
			}
			if (this.emitters[index]) {
				rt.FreeParticle(this.emitters[index]);
				this.emitters[index] = null;
			}
		}
	}
}

/**
 * Shadow Exceed (CShadowExceedNew; EF_SHC_SHADOW_EXCEED 2467): the shadow and its floor shadow (.str billboards,
 * 0.14 big) 5 units in front of the character, the back ones (drawn a little behind) while it faces away from the
 * camera and the front ones otherwise, mirrored by its facing; when either pair has played out it ends and the
 * character takes on the afterimages (EF_KAGEMUSYA), if it has not yet
 */
export class ShadowExceedNew extends CEffect {
	constructor() {
		super(0);
		this.drawBackEmitters = 0;
		this.frontEmitters = [];
		this.backEmitters = [];
	}

	Open() {
		this.retained = 1;
		this.AddEvent(0, 'effect\\SHC_SHADOW_EXCEED.wav', 0, 0);
		const folder = 'SHADOW_CROSS\\SHC_SHADOW_EXCEED\\shadow_exceed\\shadow_exceed_';
		for (const [name, height, back] of [
			['f_shadow_bottom', -12, false],
			['f_shadow', -10, false],
			['b_shadow_bottom', -12, true],
			['b_shadow', -10, true]
		]) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (!emitter) {
				continue;
			}
			emitter.Load(`${folder}${name}.str`);
			emitter.offset.x = 0;
			emitter.offset.y = height;
			emitter.offset.z = 0;
			emitter.m_scale = 0.14000000059604645;
			if (back) {
				emitter.depthOffset = 0.0003000000142492354;
				this.backEmitters.push(emitter);
			} else {
				this.frontEmitters.push(emitter);
			}
		}
	}

	IsAlive() {
		const actor = rt.FindRenderObject(this.actor);
		if (actor) {
			if (this.frontEmitters.length !== 0 && this.backEmitters.length !== 0) {
				return true;
			}
			if (!actor.HasId(EF.EF_KAGEMUSYA)) {
				actor.LaunchEffect(EF.EF_KAGEMUSYA, rt.vec3(0, 0, 0), 0);
			}
		}
		return false;
	}

	OnProcess() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		const angle = f32(f32(actor.render.angle / 180) * PI);
		const cosine = f32(Math.cos(angle));
		const sine = -f32(Math.sin(angle));
		const position = actor.render.position;
		const x = f32(f32(sine * 5) + position.x);
		const y = f32(position.y + 0);
		const z = f32(f32(cosine * 5) + position.z);
		const direction = actor.render.previousAnimation % 8;
		// facing away (2 to 5)
		this.drawBackEmitters = (direction - 2) >>> 0 <= 3 ? 1 : 0;
		this.follow(this.frontEmitters, x, y, z, direction === 0 || direction === 1);
		this.follow(this.backEmitters, x, y, z, direction === 4 || direction === 5);
	}

	/** a pair to the place, mirrored or not; one that has played out goes */
	follow(emitters, x, y, z, flip) {
		for (let index = 0; index !== emitters.length;) {
			const emitter = emitters[index];
			emitter.position.x = f32(x + emitter.offsetX);
			emitter.position.y = f32(y + emitter.offsetY);
			emitter.position.z = f32(z + emitter.offsetZ);
			emitter.m_flipX = flip ? 1 : 0;
			if (emitter.Process(0, 0, 0)) {
				++index;
			} else {
				rt.FreeParticle(emitter);
				emitters.splice(index, 1);
			}
		}
	}

	Render() {
		for (const emitter of this.drawBackEmitters ? this.backEmitters : this.frontEmitters) {
			emitter.DrawBillboards(view());
		}
	}

	Close() {
		for (const emitter of this.frontEmitters) {
			rt.FreeParticle(emitter);
		}
		this.frontEmitters.length = 0;
		for (const emitter of this.backEmitters) {
			rt.FreeParticle(emitter);
		}
		this.backEmitters.length = 0;
	}
}

/**
 * The older Shadow Exceed (CShadowExceed; EF_SHADOW_EXCEED 1867): the shadow and its floor shadow (.str) by the
 * character as it faced when the effect opened, the back ones while it faces away from the camera (mirrored facing
 * 4 or 5), the front ones otherwise (mirrored facing 0 or 1), set off on the screen by its facing and kept there;
 * when both have played their life the character's afterimages (EF_KAGEMUSYA) start again. It lasts while its
 * character is there, and takes the afterimages off when it ends.
 *
 * The client creates the .str particles without checking for an empty pool.
 */
export class ShadowExceed extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.finishSpawned = 0;
	}

	Open() {
		this.finishSpawned = 0;
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			return;
		}
		const direction = actor.render.previousAnimation % 8;
		const back = (direction - 2) >>> 0 <= 3;
		const side = back ? 'b' : 'f';
		const flags = back ? STR_FLAGS : 13;
		const shadow = rt.CreateEZ2STRParticle(this.positionVector, flags);
		if (shadow) {
			shadow.Load(`shadow_exceed\\shadow_exceed\\shadow_exceed_${side}_shadow.str`);
			if (back ? direction === 4 || direction === 5 : direction === 0 || direction === 1) {
				shadow.m_flipX = 1;
			}
		}
		this.emitters.push(shadow);
		const bottom = rt.CreateEZ2STRParticle(this.positionVector, flags);
		if (bottom) {
			bottom.Load(`shadow_exceed\\shadow_exceed\\shadow_exceed_${side}_shadow_bottom.str`);
		}
		this.emitters.push(bottom);
		const turn = toInt(actor.render.angle);
		const cosine = f32(rt.ClientCosine(turn) * -3.5);
		const offsetX = f32(0.30000001192092896 - f32(rt.ClientSine(turn) * 5));
		const offsetY = f32(cosine - 7.300000190734863);
		for (const emitter of this.emitters) {
			if (emitter) {
				emitter.offsetX = offsetX;
				emitter.offsetY = offsetY;
				emitter.offsetZ = 0;
			}
		}
		this.AddEvent(0, 'effect\\SHC_SHADOW_EXCEED.wav', 0, 0);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (let index = 0; index !== this.emitters.length;) {
			const emitter = this.emitters[index];
			if (playing(emitter)) {
				const frame = rt.g_modeMgr.GetGameMode().camera.frame;
				const at = transformPoint(frame.view, this.positionVector);
				at.x = f32(at.x + emitter.offsetX);
				at.y = f32(at.y + emitter.offsetY);
				at.z = f32(at.z + emitter.offsetZ);
				const world = transformPoint(frame.inverse, at);
				emitter.position.x = world.x;
				emitter.position.y = world.y;
				emitter.position.z = world.z;
				emitter.Process(0, 0, 0);
				++index;
			} else {
				rt.FreeParticle(emitter);
				this.emitters.splice(index, 1);
			}
		}
		if (this.emitters.length === 0 && !this.finishSpawned) {
			this.finishSpawned = 1;
			const actor = rt.FindRenderObject(this.actor);
			if (actor) {
				this.dropAfterimages(actor);
				actor.LaunchEffect(EF.EF_KAGEMUSYA, rt.vec3(0, 0, 0), 0);
			}
		}
	}

	/** the character's afterimages off (message 109), every one */
	dropAfterimages(actor) {
		while (actor.HasId(EF.EF_KAGEMUSYA) === true) {
			actor.SendMsg(null, 109, EF.EF_KAGEMUSYA, 0, 0, 0, 0, 0);
		}
	}

	Render() {
		for (const emitter of this.emitters) {
			if (emitter) {
				emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const emitter of this.emitters) {
			rt.FreeParticle(emitter);
		}
		this.emitters.length = 0;
		const actor = rt.FindRenderObject(this.actor);
		if (actor) {
			this.dropAfterimages(actor);
		}
	}
}

/** the corners the thunderbolts fall at, in turn: [x, z] */
const STORM_CORNERS = [
	[-1, 1],
	[1, 1],
	[-1, -1],
	[1, -1]
];

/**
 * Jupitel Thunderstorm (CJupitelThunderStormEffect; EF_HN_JUPITEL_THUNDER_STORM 2366): the thunder ball (a .str
 * turned along its way on the screen) flying from the effect's place to the caster over 10 frames, then held there
 * while it plays its life, and the thunderbolts (one of three .str each, every 80 ms up to 900 ms and 150 ms more
 * every two levels) falling at random about the caster's corners in turn, 15 units up; hu_jupitel_thunder_storm.wav
 * with every fourth. It lasts while any plays its life.
 */
export class JupitelThunderStorm extends CEffect {
	constructor() {
		super(0);
		this.particle = null;
		this.particles = [];
		this.step = { x: 0, y: 0, z: 0 };
		this.duration = 10;
	}

	Open() {
		const origin = this.position;
		const target = this.sourcePosition;
		const dx = f32(target[0] - origin[0]);
		const dy = f32(target[1] - origin[1]);
		const dz = f32(target[2] - origin[2]);
		const speed = f32(f32(Math.sqrt(f32(f32(f32(dy * dy) + f32(dx * dx)) + f32(dz * dz)))) / this.duration);
		const scale = f32(1 / f32(Math.sqrt(f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz)))));
		this.step = scaled(scaled({ x: dx, y: dy, z: dz }, scale), speed);
		const angle = f32(rt.ScreenAngle(origin, target));
		const ball = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		this.particle = ball;
		if (ball) {
			ball.Load(
				'HYPER_NOVICE\\HN_JUPITEL_THUNDER_STORM\\jupitel_thunder_storm_ball\\jupitel_thunder_storm_ball.str'
			);
			ball.m_angle = angle;
		}
		const half = rt.g_depthAverageHalf;
		const lastDelay = Math.imul(toInt((this.effectLevel - 1) / 2) + 6, 150);
		const rings = toInt((this.effectLevel - 1) / 4);
		for (let time = 80, index = 0; time <= lastDelay; time += 80, ++index) {
			const bolt = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (!bolt) {
				continue;
			}
			const range = toInt((Math.imul(rings, 10) + 25) / 2);
			const corner = STORM_CORNERS[index % 4];
			let offsetX = 0;
			let offsetZ;
			if (range === 0) {
				offsetZ = f32(corner[1] * half);
			} else {
				const randomZ = rt.rand() % range;
				const randomX = rt.rand() % range;
				offsetX = Math.max(randomX, 0);
				offsetZ = f32(f32(Math.max(randomZ, 0) + half) * corner[1]);
			}
			const variant = Math.max(rt.rand() % 3, 0);
			bolt.Load(
				`HYPER_NOVICE\\HN_JUPITEL_THUNDER_STORM\\jupitel_thunder_storm\\jupitel_thunder_storm_0${variant}.str`
			);
			bolt.position.x = f32(f32(corner[0] * f32(offsetX + half)) + target[0]);
			bolt.position.y = f32(target[1] - rt.g_jupitelThunderStormHeightOffset);
			bolt.position.z = f32(offsetZ + target[2]);
			bolt.m_delay = time;
			this.particles.push(bolt);
			if (index % 4 === 0) {
				this.AddEvent(0, 'effect\\HYPER_NOVICE\\hu_jupitel_thunder_storm.wav', toInt(time / 16) + 1, 0);
			}
		}
	}

	IsAlive() {
		return (this.particle !== null && playing(this.particle)) || this.particles.some(playing);
	}

	OnProcess() {
		const ball = this.particle;
		if (ball) {
			if (!playing(ball)) {
				rt.FreeParticle(ball);
				this.particle = null;
			} else {
				// on its way for its 10 frames, then at the caster
				const to =
					this.frame < this.duration
						? {
								x: f32(ball.position.x + this.step.x),
								y: f32(ball.position.y + this.step.y),
								z: f32(ball.position.z + this.step.z)
							}
						: this.sourcePositionVector;
				ball.position.x = f32(to.x);
				ball.position.y = f32(to.y);
				ball.position.z = f32(to.z);
				ball.Process(0, 0, 0);
			}
		}
		for (const bolt of this.particles) {
			bolt.Process(0, 0, 0);
		}
	}

	Render() {
		if (this.particle) {
			this.particle.DrawScreen(view());
		}
		for (const bolt of this.particles) {
			bolt.DrawScreen(view());
		}
	}

	Close() {
		if (this.particle) {
			rt.FreeParticle(this.particle);
			this.particle = null;
		}
		for (const bolt of this.particles) {
			rt.FreeParticle(bolt);
		}
		this.particles.length = 0;
	}
}

/**
 * Cart Cannon's ball (CCartCannon; EF_NEW_CART_CANNON 1357): a looping new_cart_cannon.str (or its mineffect one) from
 * 4 units off the effect's place toward the caster (both 10 units up), a tenth of the way a tick (faster when nearer
 * than 40 units, to cover 40) for 10 ticks, turned on the screen along its way; SetDelay holds it back (16 ms a tick).
 *
 * The client creates the ball without checking for an empty pool.
 */
export class CartCannon extends CEffect {
	constructor() {
		super(0);
		this.particle = null;
		this.currentStep = 0;
		this.delay = 0;
		this.speed = 0;
		this.currentPosition = { x: 0, y: 0, z: 0 };
		this.stepDelta = { x: 0, y: 0, z: 0 };
		this.startPosition = { x: 0, y: 0, z: 0 };
	}

	Open() {
		const at = this.currentPosition;
		at.x = this.position[0];
		at.y = this.position[1];
		at.z = this.position[2];
		const ball = rt.CreateEZ2STRParticle(at, STR_FLAGS);
		if (ball) {
			ball.Open(
				rt.g_serviceOptions.Get(MINIMUM_EFFECTS)
					? 'mineffect\\new_cart_cannon\\new_cart_cannon\\new_cart_cannon.str'
					: 'new_cart_cannon\\new_cart_cannon\\new_cart_cannon.str'
			);
			ball.m_loop = 1;
		}
		this.particle = ball;
		this.speed = 1;
		this.delay = 0;
		this.currentStep = 0;
		at.y = f32(at.y - 10);
		const source = this.sourcePositionVector;
		const target = { x: source.x, y: f32(source.y - 10), z: source.z };
		const dx = f32(target.x - at.x);
		const dy = f32(target.y - at.y);
		const dz = f32(target.z - at.z);
		const length = f32(Math.sqrt(f32(f32(f32(dy * dy) + f32(dx * dx)) + f32(dz * dz))));
		this.stepDelta = { x: f32(dx / 10), y: f32(dy / 10), z: f32(dz / 10) };
		if (length < 40) {
			this.speed = f32(40 / length);
			this.stepDelta = scaled(this.stepDelta, this.speed);
		}
		const inverse = f32(1 / f32(Math.sqrt(f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz)))));
		at.x = f32(f32(f32(inverse * dx) * 4) + at.x);
		at.y = f32(f32(f32(inverse * dy) * 4) + at.y);
		at.z = f32(f32(f32(inverse * dz) * 4) + at.z);
		this.startPosition = { ...at };
		this.position[0] = at.x;
		this.position[1] = at.y;
		this.position[2] = at.z;
		// its heading on the screen
		const angle = f32(Math.atan2(f32(target.z - at.z), f32(target.x - at.x)));
		let yaw = f32(rt.g_modeMgr.GetGameMode().CameraDesiredYaw() + f32(f32(angle / PI) * 180));
		if (yaw < 0) {
			yaw = f32(yaw + 360);
		}
		yaw = f32(270 - yaw);
		if (yaw < 0) {
			yaw = f32(yaw + 360);
		}
		ball.m_angle = yaw;
	}

	IsAlive() {
		return this.currentStep <= f32(10 / this.speed);
	}

	OnProcess() {
		if (this.delay > 0) {
			this.delay -= 16;
			return;
		}
		const ball = this.particle;
		if (ball) {
			const step = this.currentStep;
			const now = this.currentPosition;
			now.x = f32(f32(step * this.stepDelta.x) + this.startPosition.x);
			now.y = f32(f32(step * this.stepDelta.y) + this.startPosition.y);
			now.z = f32(f32(step * this.stepDelta.z) + this.startPosition.z);
			this.position[0] = now.x;
			this.position[1] = now.y;
			this.position[2] = now.z;
			ball.position.x = now.x;
			ball.position.y = now.y;
			ball.position.z = now.z;
			ball.Process(0, 0, 0);
		}
		++this.currentStep;
	}

	Render() {
		if (this.particle) {
			this.particle.DrawScreen(view());
		}
	}

	SetDelay(delay) {
		this.delay = delay;
	}

	Close() {
		rt.FreeParticle(this.particle);
	}
}

/** Astral Strike by level (1 to 10): the strikes' spread (tenths of a unit) and the frames between them */
const ASTRAL_RANGES = [5, 5, 5, 7, 7, 7, 9, 9, 9, 11];
const ASTRAL_INTERVALS = [11, 11, 11, 9, 9, 9, 7, 7, 7, 5];

/**
 * Astral Strike (CAstralStrikeEffect; EF_ASTRAL_STRIKE 1768): the strike and its floor (with AG_ASTRAL_STRIKE1.wav)
 * on the effect's place; once they have played their life, while its character is there, a smaller strike and its
 * floor (one of three, with AG_ASTRAL_STRIKE2.wav) at random about the place every 11 to 5 frames by the skill's
 * level. It lasts while its character is there.
 *
 * The client creates them without checking for an empty pool. At level 0 it reads past its tables; the reference
 * port (and this) spread nothing and strike none then.
 */
export class AstralStrike extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.strikes = [];
	}

	Open() {
		const bottom = rt.CreateEZ2STRParticle(this.positionVector, 13);
		if (bottom) {
			bottom.Load('astralstrike\\astralstrike_bottom\\astralstrike_bottom.str');
		}
		this.emitters.push(bottom);
		this.AddEvent(0, 'effect\\AG_ASTRAL_STRIKE1.wav', 0, 0);
		const strike = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (strike) {
			strike.Load('astralstrike\\astralstrike\\astralstrike.str');
		}
		this.emitters.push(strike);
	}

	/** the table's entry for the skill's level (capped at 10; level 0 past the table) */
	byLevel(table) {
		return table[(Math.min(this.effectLevel >>> 0, 10) - 1) >>> 0];
	}

	/** a smaller strike and its floor at random within the level's spread */
	spawnStrike() {
		const range = Math.imul(this.byLevel(ASTRAL_RANGES), 50);
		const at = this.positionVector;
		const span = range + 1;
		const half = f32(range * 0.5);
		const offsetX = Math.max(rt.rand() % span, 0);
		const x = f32(at.x + f32(f32(offsetX - half) * 0.10000000149011612));
		const offsetZ = Math.max(rt.rand() % span, 0);
		const z = f32(at.z + f32(f32(offsetZ - half) * 0.10000000149011612));
		const kind = Math.max(rt.rand() % 3, 0) + 1;
		const position = { x, y: at.y, z };
		const bottom = rt.CreateEZ2STRParticle(position, 13);
		if (bottom) {
			bottom.Load(`astralstrike\\astralstrike_sub_${kind}_bottom\\astralstrike_sub_${kind}_bottom.str`);
		}
		this.strikes.push(bottom);
		const strike = rt.CreateEZ2STRParticle(position, STR_FLAGS);
		if (strike) {
			strike.Load(`astralstrike\\astralstrike_sub_${kind}\\astralstrike_sub_${kind}.str`);
		}
		this.strikes.push(strike);
		this.AddEvent(0, 'effect\\AG_ASTRAL_STRIKE2.wav', this.frame + 1, 0);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		playOn(this.emitters);
		if (this.ActorExists() === true && this.emitters.length === 0) {
			if (this.frame % this.byLevel(ASTRAL_INTERVALS) === 0) {
				this.spawnStrike();
			}
		}
		playOn(this.strikes);
	}

	Render() {
		for (const particle of [...this.emitters, ...this.strikes]) {
			if (particle) {
				particle.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const particle of this.emitters) {
			rt.FreeParticle(particle);
		}
		this.emitters.length = 0;
		for (const particle of this.strikes) {
			rt.FreeParticle(particle);
		}
		this.strikes.length = 0;
	}
}

/** the particles of a list played on where they play their life, freed and taken out where not */
function playOn(particles) {
	for (let index = 0; index !== particles.length;) {
		const particle = particles[index];
		if (playing(particle)) {
			particle.Process(0, 0, 0);
			++index;
		} else {
			rt.FreeParticle(particle);
			particles.splice(index, 1);
		}
	}
}

/** the Acidified Zone elements' folders, by id */
const ACIDIFIED = {
	[EF.EF_ACIDIFIED_ZONE_FIRE]: 'fire',
	[EF.EF_ACIDIFIED_ZONE_WATER]: 'water',
	[EF.EF_ACIDIFIED_ZONE_WIND]: 'wind',
	[EF.EF_ACIDIFIED_ZONE_GROUND]: 'ground'
};

/**
 * Acidified Zone's throw (CAcidifiedThrow; EF_ACIDIFIED_ZONE_FIRE 2206, _WATER 2214, _WIND 2222, _GROUND 2230): the
 * element's looping bottle (.str) on a curve from the effect's character (10 up on the screen) to the thrower,
 * bowed to the side the thrower is on the screen, over 15 frames; then BO_ACIDIFIED_ZONE.wav and the element's
 * wave, and the burst, its floor and its splash 14 units up by the thrower while they play their life. It ends
 * when its character goes, or when all three have played; it does not play at all without all four particles.
 */
export class AcidifiedThrow extends CEffect {
	constructor() {
		super(0);
		this.projectileEmitter = null;
		this.impactEmitters = [null, null, null];
		this.active = 0;
		this.trajectoryTime = 0;
		this.impactPosition = { x: 0, y: 0, z: 0 };
	}

	Open() {
		const bottle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		this.projectileEmitter = bottle;
		const impacts = this.impactEmitters;
		impacts[0] = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		impacts[1] = rt.CreateEZ2STRParticle(this.positionVector, 13);
		impacts[2] = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!bottle || !impacts[0] || !impacts[1] || !impacts[2]) {
			return;
		}
		const element = ACIDIFIED[this.id];
		if (element) {
			const folder = `acidified_zone_${element}\\acidified_zone_${element}_`;
			bottle.Load(`${folder}c\\acidified_zone_${element}_c.str`);
			impacts[0].Load(`${folder}b\\acidified_zone_${element}_b.str`);
			impacts[1].Load(`${folder}b_bottom\\acidified_zone_${element}_b_bottom.str`);
			impacts[2].Load(`${folder}water\\acidified_zone_${element}_water.str`);
		}
		bottle.m_loop = 1;
		this.impactPosition = { x: 0, y: 0, z: 0 };
		this.trajectoryTime = 1;
		this.active = true;
	}

	IsAlive() {
		return this.active;
	}

	OnProcess() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor) {
			this.active = false;
			return;
		}
		const thrower = rt.FindRenderObject(this.sourceActor);
		if (thrower) {
			this.impactPosition = floats(thrower.render.position);
		}
		if (this.projectileEmitter) {
			this.fly(actor, this.projectileEmitter);
			return;
		}
		let playingCount = 0;
		for (let index = 0; index < 3; ++index) {
			const emitter = this.impactEmitters[index];
			if (!emitter) {
				continue;
			}
			if (!playing(emitter)) {
				rt.FreeParticle(emitter);
				this.impactEmitters[index] = null;
			} else {
				const at = this.impactPosition;
				emitter.position.x = f32(at.x - rt.g_projectionDepthNumerator);
				emitter.position.y = f32(at.y - 14);
				emitter.position.z = f32(at.z);
				emitter.Process(0, 0, 0);
				++playingCount;
			}
		}
		if (playingCount === 0) {
			this.active = false;
		}
	}

	/** the bottle a step along its curve; at its end the sounds, and the burst plays from the next frame */
	fly(actor, bottle) {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const v = frame.view.values;
		const from = actor.render.position;
		const impact = this.impactPosition;
		const viewX = f32(f32(f32(f32(from.x * v[0]) + f32(from.y * v[3])) + f32(from.z * v[6])) + v[9]);
		let viewY = f32(f32(f32(f32(from.x * v[1]) + f32(from.y * v[4])) + f32(from.z * v[7])) + v[10]);
		const viewZ = f32(f32(f32(f32(from.x * v[2]) + f32(from.y * v[5])) + f32(from.z * v[8])) + v[11]);
		const targetX = f32(f32(f32(f32(impact.x * v[0]) + f32(impact.y * v[3])) + f32(impact.z * v[6])) + v[9]);
		// bowed 240 degrees round toward a thrower to the right on the screen, 120 to the left
		const rotation = new Matrix();
		rotation.MakeYRotation(targetX >= viewX ? 4.188789367675781 : 2.0943946838378906);
		viewY = f32(viewY - rt.g_projectionDepthOffset);
		// back to the world: x summed y first, y and z x first
		const w = frame.inverse.values;
		const start = {
			x: f32(f32(f32(f32(viewY * w[3]) + f32(viewX * w[0])) + f32(viewZ * w[6])) + w[9]),
			y: f32(f32(f32(f32(viewX * w[1]) + f32(viewY * w[4])) + f32(viewZ * w[7])) + w[10]),
			z: f32(f32(f32(f32(viewX * w[2]) + f32(viewY * w[5])) + f32(viewZ * w[8])) + w[11])
		};
		this.trajectoryTime = f32(this.trajectoryTime - 0.07000000029802322);
		const delta = { x: f32(impact.x - start.x), y: f32(impact.y - start.y), z: f32(impact.z - start.z) };
		const squared = f32(f32(f32(delta.y * delta.y) + f32(delta.x * delta.x)) + f32(delta.z * delta.z));
		const length = f32(Math.sqrt(squared));
		const inverse = f32(1 / f32(Math.sqrt(squared)));
		const offset = {
			x: f32(f32(delta.x * inverse) * length),
			y: f32(f32(delta.y * inverse) * length),
			z: f32(f32(delta.z * inverse) * length)
		};
		const turned = transformPoint(rotation, offset);
		const control = { x: f32(impact.x + turned.x), y: f32(impact.y + turned.y), z: f32(impact.z + turned.z) };
		const at = bezier(impact, control, start, this.trajectoryTime);
		bottle.position.x = at.x;
		bottle.position.y = at.y;
		bottle.position.z = at.z;
		bottle.Process(0, 0, 0);
		if (!(this.trajectoryTime <= 0)) {
			return;
		}
		rt.FreeParticle(bottle);
		this.projectileEmitter = null;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const soundX = f32(player.x - impact.x);
		const soundZ = f32(player.z - impact.z);
		rt.g_soundMgr.PlayWave('effect\\BO_ACIDIFIED_ZONE.wav', soundX, 0, soundZ, 250, 40, 1, 0);
		const element = ACIDIFIED[this.id];
		if (element) {
			const wave = `effect\\BO_ACIDIFIED_ZONE_${element.toUpperCase()}.wav`;
			rt.g_soundMgr.PlayWave(wave, soundX, 0, soundZ, 250, 40, 1, 0);
		}
	}

	Render() {
		if (this.projectileEmitter) {
			this.projectileEmitter.DrawScreen(view());
			return;
		}
		for (const emitter of this.impactEmitters) {
			if (emitter) {
				emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		if (this.projectileEmitter) {
			rt.FreeParticle(this.projectileEmitter);
			this.projectileEmitter = null;
		}
		for (let index = 0; index < 3; ++index) {
			if (this.impactEmitters[index]) {
				rt.FreeParticle(this.impactEmitters[index]);
				this.impactEmitters[index] = null;
			}
		}
	}
}

/**
 * Dancing Knife (CDancingKnifeEffect; EF_DANCING_KNIFE 1829): the knives and their floor (.str, with
 * SHC_DANCING_KNIFE.wav) 12 units over the effect's place; once they have played their life, the second strike's
 * knives and floor loop there. It lasts while its character is there.
 *
 * The client creates them without checking for an empty pool.
 */
export class DancingKnife extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.secondStrikeEmitters = [];
		this.secondStrike = 0;
	}

	/** the knives and their floor of a strike (01 or 02) */
	knives(strike, loop) {
		const made = [];
		for (const [flags, name] of [
			[13, `dancing_knife\\dancing_knife_bottom\\dancing_knife_skill_bottom_${strike}.str`],
			[STR_FLAGS, `dancing_knife\\dancing_knife\\dancing_knife_skill_${strike}.str`]
		]) {
			const particle = rt.CreateEZ2STRParticle(this.positionVector, flags);
			if (particle) {
				particle.Load(name);
				if (loop) {
					particle.m_loop = 1;
					particle.m_actorId = this.actor;
				}
			}
			made.push(particle);
		}
		return made;
	}

	Open() {
		this.secondStrike = 0;
		this.emitters.push(...this.knives('01', false));
		this.AddEvent(0, 'effect\\SHC_DANCING_KNIFE.wav', 0, 0);
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** a particle 12 units over the effect's place, played on */
	place(particle) {
		particle.position.x = f32(this.position[0] + 0);
		particle.position.y = f32(this.position[1] - 12);
		particle.position.z = f32(this.position[2] + 0);
		particle.Process(0, 0, 0);
	}

	OnProcess() {
		for (let index = 0; index !== this.emitters.length;) {
			const emitter = this.emitters[index];
			if (playing(emitter)) {
				this.place(emitter);
				++index;
			} else {
				rt.FreeParticle(emitter);
				this.emitters.splice(index, 1);
			}
		}
		if (this.emitters.length === 0 && !this.secondStrike) {
			this.secondStrike = 1;
			this.secondStrikeEmitters.push(...this.knives('02', true));
		}
		for (const emitter of this.secondStrikeEmitters) {
			if (emitter) {
				this.place(emitter);
			}
		}
	}

	Render() {
		for (const emitter of [...this.emitters, ...this.secondStrikeEmitters]) {
			if (emitter) {
				emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const emitter of this.emitters) {
			rt.FreeParticle(emitter);
		}
		this.emitters.length = 0;
		for (const emitter of this.secondStrikeEmitters) {
			rt.FreeParticle(emitter);
		}
		this.secondStrikeEmitters.length = 0;
	}
}
registerAllocator(EF.EF_NEW_AXEBOOMERANG, AxeBoomerang);
registerAllocator(EF.EF_SHIELD_SHOOTING, AxeBoomerang);
registerAllocator(EF.EF_NEW_TRIANGLESHOT_ARROW, TriangleShotArrow);
registerAllocator(EF.EF_DK_CHARGINGPIERCE, ChargingPierceNew);
registerAllocator(EF.EF_NEW_CHARGINGPIERCE, ChargingPierce);
registerAllocator(EF.EF_SHC_SHADOW_EXCEED, ShadowExceedNew);
registerAllocator(EF.EF_SHADOW_EXCEED, ShadowExceed);
registerAllocator(EF.EF_HN_JUPITEL_THUNDER_STORM, JupitelThunderStorm);
registerAllocator(EF.EF_NEW_CART_CANNON, CartCannon);
registerAllocator(EF.EF_ASTRAL_STRIKE, AstralStrike);
registerAllocator(EF.EF_ACIDIFIED_ZONE_FIRE, AcidifiedThrow);
registerAllocator(EF.EF_ACIDIFIED_ZONE_WATER, AcidifiedThrow);
registerAllocator(EF.EF_ACIDIFIED_ZONE_WIND, AcidifiedThrow);
registerAllocator(EF.EF_ACIDIFIED_ZONE_GROUND, AcidifiedThrow);
registerAllocator(EF.EF_DANCING_KNIFE, DancingKnife);
