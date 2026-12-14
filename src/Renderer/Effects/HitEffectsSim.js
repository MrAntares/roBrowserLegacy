/**
 * Renderer/Effects/HitEffectsSim.js
 *
 * Pure, WebGL-free simulation of the official client's hit effects
 * EF_HIT1 (0) through EF_HIT6 (5), matching CRagEffect::Hit1()–Hit6()
 * and CEffectPrim (PP_3DCYLINDER, PP_3DPARTICLE, PP_3DPARTICLEGRAVITY,
 * PP_2DTEXTURE) on the 60 Hz effect clock.
 *
 * Units are the client's: world units (5 to a cell), screen pixels for 2D
 * overlays, degrees for angles, ticks (60 a second).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { PRIM_TICK_MS } from './EffectPrimSim.js';

const rad = deg => (deg * Math.PI) / 180;
const r = (random, k) => Math.min(k - 1, Math.floor(random() * k));

/** Shared constants from CRagEffect::Hit1–Hit6. */
export const HIT_EFFECT = {
	alphaMax: 254,
	sparkSegments: 3,
	ringLift: 10, // deltaPos2.y = -10 (10 units up)
	screenLift: 20, // deltaPos2.y = -20 (20 px up)
	hit1: {
		cylinderFrames: 10,
		cylinderFadeOut: 5,
		cylinderSpeed: 0.7,
		outerSize: 10,
		innerSize: 5,
		heightSize: 3.5,
		particleCount: 2,
		gravityParticleCount: 2
	},
	hit2: {
		streakCount: 8,
		stepDeg: 45,
		heightSpeed: 1.5,
		heightAccel: 0.25,
		alphaSpeed: 254 * 0.125
	},
	hit3: {
		cylinderFrames: 15,
		cylinderFadeOut: 10,
		cylinderSpeed: 0.7,
		particleCount: 8
	},
	hit4: {
		cylinderFrames: 15,
		cylinderFadeOut: 10,
		cylinderSpeed: 0.7,
		particleCount: 5
	},
	hit5: {
		frames: 17,
		fadeOut: 9,
		rollSpeed: -5,
		widthBase: 20,
		widthRange: 5,
		heightBase: 30,
		heightRange: 10,
		heightSpeed: 2.5,
		heightAccel: 0.5
	},
	hit6: {
		frames: 17,
		fadeOut: 9,
		rollSpeed: -5,
		widthBase: 10,
		widthRange: 5,
		heightBase: 15,
		heightRange: 5,
		heightSpeed: 1.7,
		heightAccel: 0.5
	}
};

/**
 * Convert an entity's 8-way direction (0=S..6=E) to the official client's
 * hit-effect facing angle: int(180 - render.angle), normalized to [0, 360).
 *
 * @param {object} [entity]
 * @return {number} degrees
 */
export function entityFacing(entity) {
	const dir = entity && typeof entity.direction === 'number' ? entity.direction : 0;
	const renderAngle = (dir % 8) * 45;
	let facing = Math.trunc(180 - renderAngle);
	if (facing < 0) {
		facing += 360;
	}
	return facing % 360;
}

/**
 * Compute Forward(distance, Ry(lon) * Rx(lat)) in client units (x, y_map, up).
 * Matches MakeYRotation(lon); AppendXRotation(lat); Forward(dist).
 *
 * @param {number} lon degrees
 * @param {number} lat degrees
 * @param {number} dist units
 * @return {object} { x, y, up }
 */
function forwardLonLat(lon, lat, dist) {
	const cosLon = Math.cos(rad(lon));
	const sinLon = Math.sin(rad(lon));
	const cosLat = Math.cos(rad(lat));
	const sinLat = Math.sin(rad(lat));
	return {
		x: dist * sinLon,
		y: dist * cosLon * cosLat,
		up: dist * cosLon * sinLat
	};
}

/**
 * EF_HIT1 (0) 3D blue ring (PP_3DCYLINDER) EffectPrimSim description.
 *
 * @param {number} facing degrees
 * @return {object} EffectPrimSim cylinder description
 */
export function hit1Cylinder(facing = 0) {
	const { cylinderFrames, cylinderFadeOut, cylinderSpeed, outerSize, innerSize, heightSize } = HIT_EFFECT.hit1;
	return {
		type: 'PRIM',
		prim: 'cylinder',
		texture: 'ring_blue',
		attachedEntity: true,
		frames: cylinderFrames,
		duration: cylinderFrames * PRIM_TICK_MS,
		longitude: facing,
		latitude: -90,
		offsetUp: HIT_EFFECT.ringLift,
		speed: cylinderSpeed,
		accel: -(cylinderSpeed / cylinderFrames) * 0.5,
		outerSize,
		innerSize,
		heightSize,
		fadeOutFrame: cylinderFadeOut
	};
}

/**
 * EF_HIT3 (2) two concentric 3D cylinders (PP_3DCYLINDER) EffectPrimSim descriptions.
 *
 * @param {number} facing degrees
 * @return {Array<object>}
 */
export function hit3Cylinders(facing = 0) {
	const { cylinderFrames, cylinderFadeOut, cylinderSpeed } = HIT_EFFECT.hit3;
	const accel = -(cylinderSpeed / cylinderFrames) * 0.5;
	return [
		{
			type: 'PRIM',
			prim: 'cylinder',
			texture: 'lens2',
			attachedEntity: true,
			frames: cylinderFrames,
			duration: cylinderFrames * PRIM_TICK_MS,
			longitude: facing,
			latitude: -90,
			offsetUp: HIT_EFFECT.ringLift,
			speed: cylinderSpeed,
			accel,
			outerSize: 1.5,
			innerSize: 1.5,
			heightSize: 0,
			heightSpeed: 0.5,
			heightAccel: 0.2,
			fadeOutFrame: cylinderFadeOut
		},
		{
			type: 'PRIM',
			prim: 'cylinder',
			texture: 'lens2',
			attachedEntity: true,
			frames: cylinderFrames,
			duration: cylinderFrames * PRIM_TICK_MS,
			longitude: facing,
			latitude: -90,
			offsetUp: HIT_EFFECT.ringLift,
			speed: cylinderSpeed,
			accel,
			outerSize: 4.0,
			innerSize: 1.5,
			heightSize: 0,
			heightSpeed: 0.25,
			heightAccel: 0.2,
			fadeOutFrame: cylinderFadeOut
		}
	];
}

/**
 * EF_HIT4 (3) 3D cylinder (PP_3DCYLINDER) EffectPrimSim description.
 *
 * @param {number} facing degrees
 * @return {object}
 */
export function hit4Cylinder(facing = 0) {
	const { cylinderFrames, cylinderFadeOut, cylinderSpeed } = HIT_EFFECT.hit4;
	return {
		type: 'PRIM',
		prim: 'cylinder',
		texture: 'lens2',
		attachedEntity: true,
		frames: cylinderFrames,
		duration: cylinderFrames * PRIM_TICK_MS,
		longitude: facing,
		latitude: -90,
		offsetUp: HIT_EFFECT.ringLift,
		speed: cylinderSpeed,
		accel: -(cylinderSpeed / cylinderFrames) * 0.5,
		outerSize: 4.0,
		innerSize: 0.5,
		heightSize: 0,
		heightSpeed: 0.25,
		heightAccel: 0.15,
		fadeOutFrame: cylinderFadeOut
	};
}

/**
 * Build one 3D particle spark plan (PP_3DPARTICLE or PP_3DPARTICLEGRAVITY).
 *
 * @param {object} opts
 * @param {function} random
 * @return {object} spark plan
 */
function createSparkPlan({ lonBase, speedRange, speedBase, shrink, gravity }, random) {
	const longitude = lonBase + r(random, 80);
	const latitude = r(random, 100) - 50;
	const startDist = r(random, 4) + 4;
	const start = forwardLonLat(longitude, latitude, startDist);
	const duration = r(random, 24) + 6;
	const speed = (r(random, speedRange) + speedBase) / 100;
	const accel = -(speed / duration) * 0.5;
	const size = (r(random, 100) + 60) / 100;
	const sizeSpeed = shrink ? -(size / duration) : 0;
	const gravSpeed = gravity ? -(r(random, 90) + 30) / 100 : 0;
	const gravAccel = gravity ? -(gravSpeed / duration) * 2.0 : 0;

	return {
		gravity: !!gravity,
		longitude,
		latitude,
		startX: start.x,
		startY: start.y,
		startUp: start.up + HIT_EFFECT.ringLift,
		duration,
		speed,
		accel,
		size,
		sizeSpeed,
		gravSpeed,
		gravAccel,
		segments: HIT_EFFECT.sparkSegments
	};
}

/**
 * Plan the 4 sparks of EF_HIT1 (2 regular + 2 gravity).
 *
 * @param {number} facing degrees
 * @param {function} [random]
 * @return {Array<object>}
 */
export function planHit1Sparks(facing = 0, random = Math.random) {
	const sparks = [];
	for (let i = 0; i < HIT_EFFECT.hit1.particleCount; i++) {
		sparks.push(
			createSparkPlan(
				{ lonBase: facing - 40, speedRange: 90, speedBase: 60, shrink: false, gravity: false },
				random
			)
		);
	}
	for (let i = 0; i < HIT_EFFECT.hit1.gravityParticleCount; i++) {
		sparks.push(
			createSparkPlan(
				{ lonBase: facing + 140, speedRange: 90, speedBase: 60, shrink: false, gravity: true },
				random
			)
		);
	}
	return sparks;
}

/**
 * Plan the 8 sparks of EF_HIT3.
 *
 * @param {number} facing degrees
 * @param {function} [random]
 * @return {Array<object>}
 */
export function planHit3Sparks(facing = 0, random = Math.random) {
	const sparks = [];
	for (let i = 0; i < HIT_EFFECT.hit3.particleCount; i++) {
		sparks.push(
			createSparkPlan(
				{ lonBase: facing - 40, speedRange: 120, speedBase: 80, shrink: true, gravity: false },
				random
			)
		);
	}
	return sparks;
}

/**
 * Plan the 5 sparks of EF_HIT4.
 *
 * @param {number} facing degrees
 * @param {function} [random]
 * @return {Array<object>}
 */
export function planHit4Sparks(facing = 0, random = Math.random) {
	const sparks = [];
	for (let i = 0; i < HIT_EFFECT.hit4.particleCount; i++) {
		sparks.push(
			createSparkPlan(
				{ lonBase: facing - 40, speedRange: 90, speedBase: 60, shrink: true, gravity: false },
				random
			)
		);
	}
	return sparks;
}

/**
 * Position of a spark after `n` updates (0 = initial position), in client units.
 *
 * @param {object} spark from planHit*Sparks
 * @param {number} n updates (0..duration)
 * @return {object} { x, y, up }
 */
function sparkPositionAt(spark, n) {
	let x = spark.startX;
	let y = spark.startY;
	let up = spark.startUp;

	if (n <= 0) {
		return { x, y, up };
	}

	if (!spark.gravity) {
		// Sum of (speed + accel * step) for step = 1..n
		const dist = spark.speed * n + (spark.accel * n * (n + 1)) / 2;
		const delta = forwardLonLat(spark.longitude, spark.latitude, dist);
		return { x: x + delta.x, y: y + delta.y, up: up + delta.up };
	}

	const sinLon = Math.sin(rad(spark.longitude));
	const cosLon = Math.cos(rad(spark.longitude));
	let speed = spark.speed;
	let gravSpeed = spark.gravSpeed;

	for (let step = 0; step < n; step++) {
		speed = Math.max(0, speed + spark.accel);
		gravSpeed += spark.gravAccel;
		x += sinLon * speed;
		y += cosLon * speed;
		up -= gravSpeed;
		if (gravSpeed > 0 && up < 0) {
			gravSpeed /= -1.5;
		}
	}

	return { x, y, up };
}

/**
 * Sample segment `seg` (0 = head, 1..segments-1 = trail) of a spark at `age` ticks,
 * or null outside its life.
 *
 * @param {object} spark
 * @param {number} age ticks
 * @param {number} [seg=0]
 * @return {?object} { x, y, up, scale, alpha }
 */
export function sparkAt(spark, age, seg = 0) {
	const k = Math.floor(age);
	if (k < 0 || k >= spark.duration) {
		return null;
	}
	// Client runs OnProcess (updating + ShiftSegment) before Render.
	const updates = k + 1;
	const posUpdates = Math.max(0, updates - seg);
	const pos = sparkPositionAt(spark, posUpdates);

	const alphaHead = Math.max(0, HIT_EFFECT.alphaMax * (1 - updates / spark.duration));
	const scaleHead = Math.max(0, spark.size + spark.sizeSpeed * updates);

	const alpha = alphaHead - (alphaHead / spark.segments) * seg;
	const scale = scaleHead - ((scaleHead / spark.segments) * seg) / 2;

	return {
		x: pos.x,
		y: pos.y,
		up: pos.up,
		scale,
		alpha
	};
}

/**
 * Plan the 8 radial 2D starburst streaks of EF_HIT2 (1).
 *
 * @param {number} [option=0] non-zero tints blue (120, 120, 255)
 * @param {function} [random]
 * @return {Array<object>}
 */
export function planHit2Streaks(option = 0, random = Math.random) {
	const streaks = [];
	const color = option ? [120, 120, 255] : [255, 255, 255];

	for (let index = 0; index < HIT_EFFECT.hit2.streakCount; index++) {
		const degree = index * HIT_EFFECT.hit2.stepDeg;
		const duration = r(random, 20) + 10;
		const heading = degree - 15 + r(random, 30);
		const speed = (r(random, 45) + 5) / 10;
		const accel = -(speed / duration) * 0.5;
		const widthSize = r(random, 15) + 5;
		const heightSize = r(random, 20) + 20;
		const spread = r(random, 5);

		streaks.push({
			index,
			file: (index & 1) === 0 ? 'effect/lens1.tga' : 'effect/lens2.tga',
			duration,
			heading,
			speed,
			accel,
			widthSize,
			widthSpeed: -(widthSize / duration),
			heightSize,
			heightSpeed: HIT_EFFECT.hit2.heightSpeed,
			heightAccel: HIT_EFFECT.hit2.heightAccel,
			startOffsetX: Math.sin(rad(degree)) * spread,
			startOffsetY: -Math.cos(rad(degree)) * spread - HIT_EFFECT.screenLift,
			color
		});
	}

	return streaks;
}

/**
 * Sample an EF_HIT2 streak at `age` ticks, or null outside its life.
 * Matches Move2DPrimitive + Render2DPrimitive (pattern = 1: base-anchored).
 *
 * @param {object} streak from planHit2Streaks
 * @param {number} age ticks
 * @return {?object} { offsetX, offsetY, sizeX, sizeY, alpha, angle }
 */
export function hit2StreakAt(streak, age) {
	const k = Math.floor(age);
	if (k < 0 || k >= streak.duration) {
		return null;
	}
	const n = k + 1;
	const dist = streak.speed * n + (streak.accel * n * (n + 1)) / 2;
	const width = Math.max(0, streak.widthSize + streak.widthSpeed * n);
	const height = Math.max(0, streak.heightSize + streak.heightSpeed * n + (streak.heightAccel * n * (n + 1)) / 2);
	const alpha = Math.min(HIT_EFFECT.alphaMax, HIT_EFFECT.hit2.alphaSpeed * n);

	const sinH = Math.sin(rad(streak.heading));
	const cosH = Math.cos(rad(streak.heading));

	// Pivot position + pattern 1 center shift (+sin(roll)*height, -cos(roll)*height)
	const offsetX = streak.startOffsetX + sinH * (dist + height);
	const offsetY = streak.startOffsetY - cosH * (dist + height);

	return {
		offsetX,
		offsetY,
		sizeX: width * 2,
		sizeY: height * 2,
		alpha,
		angle: streak.heading
	};
}

/**
 * Plan the 2 perpendicular rotating 2D slash flashes of EF_HIT5 (4) or EF_HIT6 (5).
 *
 * @param {'hit5'|'hit6'} kind
 * @param {function} [random]
 * @return {Array<object>}
 */
export function planHitCross(kind = 'hit5', random = Math.random) {
	const cfg = kind === 'hit6' ? HIT_EFFECT.hit6 : HIT_EFFECT.hit5;
	const baseAngle = r(random, 360);
	const angles = [baseAngle, baseAngle + 90];

	return angles.map((angle, index) => {
		const widthSize = r(random, cfg.widthRange) + cfg.widthBase;
		const heightSize = r(random, cfg.heightRange) + cfg.heightBase;
		return {
			index,
			file: 'effect/lens2.tga',
			duration: cfg.frames,
			fadeOut: cfg.fadeOut,
			roll: angle,
			rollSpeed: cfg.rollSpeed,
			rollAccel: -(cfg.rollSpeed / cfg.frames) / 1.5,
			widthSize,
			widthSpeed: -(widthSize / cfg.frames),
			heightSize,
			heightSpeed: cfg.heightSpeed,
			heightAccel: cfg.heightAccel
		};
	});
}

/**
 * Sample an EF_HIT5 / EF_HIT6 slash at `age` ticks, or null outside its life.
 * Matches Move2DPrimitive + Render2DPrimitive (pattern = 0: centered quad at y = -20).
 *
 * @param {object} slash from planHitCross
 * @param {number} age ticks
 * @return {?object} { offsetX, offsetY, sizeX, sizeY, alpha, angle }
 */
export function hitCrossAt(slash, age) {
	const k = Math.floor(age);
	if (k < 0 || k >= slash.duration) {
		return null;
	}
	const n = k + 1;
	const roll = slash.roll + slash.rollSpeed * n + (slash.rollAccel * n * (n + 1)) / 2;
	const width = Math.max(0, slash.widthSize + slash.widthSpeed * n);
	const height = Math.max(0, slash.heightSize + slash.heightSpeed * n + (slash.heightAccel * n * (n + 1)) / 2);

	let alpha = HIT_EFFECT.alphaMax;
	if (k >= slash.fadeOut) {
		const fadeTicks = slash.duration - slash.fadeOut;
		const fadeStep = k - slash.fadeOut + 1;
		alpha = Math.max(0, HIT_EFFECT.alphaMax * (1 - fadeStep / fadeTicks));
	}

	return {
		offsetX: 0,
		offsetY: -HIT_EFFECT.screenLift,
		sizeX: width * 2,
		sizeY: height * 2,
		alpha,
		angle: roll
	};
}
