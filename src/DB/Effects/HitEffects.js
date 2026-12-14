/**
 * DB/Effects/HitEffects.js
 *
 * Official client hit effects EF_HIT1 (0) through EF_HIT6 (5), matching
 * CRagEffect::Hit1()–Hit6(). Motion and geometry live in
 * Renderer/Effects/HitEffectsSim.js and Renderer/Effects/EffectPrimSim.js.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Preferences from 'Preferences/Map.js';
import { PRIM_TICK_MS, UNITS_PER_CELL } from 'Renderer/Effects/EffectPrimSim.js';
import {
	entityFacing,
	hit1Cylinder,
	hit3Cylinders,
	hit4Cylinder,
	planHit1Sparks,
	planHit2Streaks,
	planHit3Sparks,
	planHit4Sparks,
	planHitCross,
	sparkAt,
	hit2StreakAt,
	hitCrossAt
} from 'Renderer/Effects/HitEffectsSim.js';

/**
 * Build a 3D sprite row for one trail segment of a particle1 spark.
 *
 * @param {object} spark from planHit*Sparks
 * @param {number} seg 0 = head, 1..segments-1 = trail
 * @param {boolean} attached
 * @return {object}
 */
export function hitSparkRow(spark, seg, attached) {
	return {
		type: '3D',
		spriteName: 'particle1',
		alphaMax: 1,
		attachedEntity: attached,
		duration: spark.duration * PRIM_TICK_MS,
		zIndex: 1,
		track(age) {
			const p = sparkAt(spark, age, seg);
			if (!p) {
				return null;
			}
			return {
				x: p.x / UNITS_PER_CELL,
				y: p.y / UNITS_PER_CELL,
				z: p.up / UNITS_PER_CELL,
				size: p.scale * 100,
				alpha: p.alpha / 255
			};
		}
	};
}

/**
 * Spawn all segments of a list of particle1 sparks through EffectManager.spamEffect.
 *
 * @param {object} manager EffectManager (this inside FUNC)
 * @param {object} Params FUNC Params
 * @param {number} effectID
 * @param {Array<object>} sparks
 * @param {number} baseDuplicateID
 * @param {boolean} attached
 */
function spawnSparks(manager, Params, effectID, sparks, baseDuplicateID, attached) {
	let dup = baseDuplicateID;
	for (let s = 0; s < sparks.length; s++) {
		const spark = sparks[s];
		for (let seg = 0; seg < spark.segments; seg++) {
			manager.spamEffect({
				effect: hitSparkRow(spark, seg, attached),
				Inst: {
					effectID,
					duplicateID: dup++,
					startTick: Params.Inst.startTick
				},
				Init: Params.Init
			});
		}
	}
}

/**
 * Build a 3D overlay row for a 2D hit streak (EF_HIT2).
 *
 * @param {object} streak from planHit2Streaks
 * @param {boolean} attached
 * @return {object}
 */
export function hit2StreakRow(streak, attached) {
	return {
		type: '3D',
		file: streak.file,
		sharedTexture: true,
		overlay: true,
		alphaMax: 1,
		red: streak.color[0] / 255,
		green: streak.color[1] / 255,
		blue: streak.color[2] / 255,
		attachedEntity: attached,
		duration: streak.duration * PRIM_TICK_MS,
		zIndex: 10,
		track(age) {
			const p = hit2StreakAt(streak, age);
			if (!p) {
				return null;
			}
			return {
				x: 0,
				y: 0,
				z: 0,
				offsetX: p.offsetX,
				offsetY: p.offsetY,
				sizeX: p.sizeX,
				sizeY: p.sizeY,
				alpha: p.alpha / 255,
				angle: p.angle
			};
		}
	};
}

/**
 * Build a 3D overlay row for a 2D cross slash (EF_HIT5 / EF_HIT6).
 *
 * @param {object} slash from planHitCross
 * @param {boolean} attached
 * @return {object}
 */
export function hitCrossRow(slash, attached) {
	return {
		type: '3D',
		file: slash.file,
		sharedTexture: true,
		overlay: true,
		alphaMax: 1,
		attachedEntity: attached,
		duration: slash.duration * PRIM_TICK_MS,
		zIndex: 10,
		track(age) {
			const p = hitCrossAt(slash, age);
			if (!p) {
				return null;
			}
			return {
				x: 0,
				y: 0,
				z: 0,
				offsetX: p.offsetX,
				offsetY: p.offsetY,
				sizeX: p.sizeX,
				sizeY: p.sizeY,
				alpha: p.alpha / 255,
				angle: p.angle
			};
		}
	};
}

/** EffectTable rows for 0 (EF_HIT1): blue 3D ring + 4 particle1 sparks (sparks skipped in /mineffect). */
export const hit1Effect = [
	{
		// EF_HIT1: Regular hit (CRagEffect::Hit1, no built-in wav)
		type: 'FUNC',
		attachedEntity: false,
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			const facing = entityFacing(Params.Init.ownerEntity);
			this.spamEffect({
				effect: { ...hit1Cylinder(facing), attachedEntity: attached },
				Inst: {
					effectID: 0,
					duplicateID: 0,
					startTick: Params.Inst.startTick
				},
				Init: Params.Init
			});

			if (Preferences.mineffect) {
				return;
			}

			spawnSparks(this, Params, 0, planHit1Sparks(facing), 1, attached);
		}
	}
];

/** EffectTable rows for 1 (EF_HIT2): EF_hit2.wav + 8 radial 2D starburst streaks. */
export const hit2Effect = [
	{
		// EF_HIT2: Critical hit / skill hit burst (CRagEffect::Hit2)
		type: 'FUNC',
		attachedEntity: false,
		wav: 'effect/ef_hit2',
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			const option = Params.Init.hitOption || 0;
			planHit2Streaks(option).forEach((streak, i) => {
				this.spamEffect({
					effect: hit2StreakRow(streak, attached),
					Inst: {
						effectID: 1,
						duplicateID: i,
						startTick: Params.Inst.startTick
					},
					Init: Params.Init
				});
			});
		}
	}
];

/** EffectTable rows for 2 (EF_HIT3): EF_hit3.wav + 2 concentric 3D cylinders + 8 particle1 sparks. */
export const hit3Effect = [
	{
		// EF_HIT3: MO_BALKYOUNG follow-up hit / server effect 2 (CRagEffect::Hit3)
		type: 'FUNC',
		attachedEntity: false,
		wav: 'effect/ef_hit3',
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			const facing = entityFacing(Params.Init.ownerEntity);
			const cylinders = hit3Cylinders(facing);
			cylinders.forEach((cyl, i) => {
				this.spamEffect({
					effect: { ...cyl, attachedEntity: attached },
					Inst: {
						effectID: 2,
						duplicateID: i,
						startTick: Params.Inst.startTick
					},
					Init: Params.Init
				});
			});
			spawnSparks(this, Params, 2, planHit3Sparks(facing), cylinders.length, attached);
		}
	}
];

/** EffectTable rows for 3 (EF_HIT4): EF_hit4.wav + 1 3D cylinder + 5 particle1 sparks. */
export const hit4Effect = [
	{
		// EF_HIT4: KN_SPEARBOOMERANG follow-up hit / server effect 3 (CRagEffect::Hit4)
		type: 'FUNC',
		attachedEntity: false,
		wav: 'effect/ef_hit4',
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			const facing = entityFacing(Params.Init.ownerEntity);
			this.spamEffect({
				effect: { ...hit4Cylinder(facing), attachedEntity: attached },
				Inst: {
					effectID: 3,
					duplicateID: 0,
					startTick: Params.Inst.startTick
				},
				Init: Params.Init
			});
			spawnSparks(this, Params, 3, planHit4Sparks(facing), 1, attached);
		}
	}
];

/** EffectTable rows for 4 (EF_HIT5): EF_hit5.wav + 2 perpendicular rotating 2D slash flashes. */
export const hit5Effect = [
	{
		// EF_HIT5: Server-triggered effect 4 (CRagEffect::Hit5)
		type: 'FUNC',
		attachedEntity: false,
		wav: 'effect/ef_hit5',
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			planHitCross('hit5').forEach((slash, i) => {
				this.spamEffect({
					effect: hitCrossRow(slash, attached),
					Inst: {
						effectID: 4,
						duplicateID: i,
						startTick: Params.Inst.startTick
					},
					Init: Params.Init
				});
			});
		}
	}
];

/** EffectTable rows for 5 (EF_HIT6): EF_hit6.wav + smaller/slower perpendicular 2D cross flash. */
export const hit6Effect = [
	{
		// EF_HIT6: Server-triggered effect 5 (CRagEffect::Hit6)
		type: 'FUNC',
		attachedEntity: false,
		wav: 'effect/ef_hit6',
		func: function (Params) {
			const attached = Boolean(Params.Init.ownerEntity);
			planHitCross('hit6').forEach((slash, i) => {
				this.spamEffect({
					effect: hitCrossRow(slash, attached),
					Inst: {
						effectID: 5,
						duplicateID: i,
						startTick: Params.Inst.startTick
					},
					Init: Params.Init
				});
			});
		}
	}
];
