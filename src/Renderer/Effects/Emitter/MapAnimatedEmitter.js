/**
 * Renderer/Effects/Emitter/MapAnimatedEmitter.js
 *
 * A map's animated emitter: effect id 1073 (EF_ANIMATED_EMITTER), placed by a map's .rsw and set up by
 * the map's EffectTool script like an emitter (SetEmitterInfo). Sparks and flashes on slabw01, 1@gol1
 * and the like.
 *
 * It is an emitter (MapEmitter.js) whose particles play a short animation instead of one texture:
 * - Each particle, when it starts, picks one of two animations at random: a shockwave (shockwave_a..e)
 *   or a plasma flash (plazma_a, b, c, a, b).
 * - Every tick, awake or asleep, a particle shows the animation's frame for its age: a new frame every
 *   8 ticks, the 5 frames over and over.
 * - Out of a script's hands it is a small, slow emitter: 4 particles, 1 to 3 a second, 3 to 4 seconds
 *   each, sized 10 to 20, drifting up to 3 units a second sideways and 1 up or down, with no gravity
 *   and no spread.
 *
 * Checked frame by frame against the reference port of the client's (tests/renderer/MapEmitterDiff.test.js).
 */

import { MapEmitter } from './MapEmitter.js';
import { registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';

/** the two animations, 5 frames each */
const ANIMATIONS = [
	[
		'EFFECT\\shockwave_a.bmp',
		'EFFECT\\shockwave_b.bmp',
		'EFFECT\\shockwave_c.bmp',
		'EFFECT\\shockwave_d.bmp',
		'EFFECT\\shockwave_e.bmp'
	],
	[
		'EFFECT\\plazma_a.bmp',
		'EFFECT\\plazma_b.bmp',
		'EFFECT\\plazma_c.bmp',
		'EFFECT\\plazma_a.bmp',
		'EFFECT\\plazma_b.bmp'
	]
];

/** ticks a frame shows */
const FRAME_TICKS = 8;

export class MapAnimatedEmitter extends MapEmitter {
	constructor() {
		super(EF.EF_ANIMATED_EMITTER);
		this.acceleration.x = this.acceleration.y = this.acceleration.z = 0;
		Object.assign(this.velocityMin, { x: -3, y: -1, z: -3 });
		Object.assign(this.velocityMax, { x: 3, y: 1, z: 3 });
		this.spread.x = this.spread.y = this.spread.z = 0;
		this.scaleMin = 10;
		this.scaleMax = 20;
		this.lifeMin = 3;
		this.lifeMax = 4;
		this.rateMin = 1;
		this.rateMax = 3;
		this.count = 4;
	}

	/** a particle's start: its animation first, then as any emitter's */
	place(particle) {
		particle.animation = rt.rand() % 2;
		super.place(particle);
	}

	/** a particle's tick: the frame for its age, then as any emitter's */
	move(particle) {
		const frames = ANIMATIONS[particle.animation];
		particle.texture = rt.g_texMgr.Load(frames[Math.trunc(particle.age / FRAME_TICKS) % frames.length], 0, 0, 1, 0);
		super.move(particle);
	}
}

registerAllocator(EF.EF_ANIMATED_EMITTER, MapAnimatedEmitter);

export default MapAnimatedEmitter;
