/**
 * Renderer/Effects/Rag/Heal.js
 *
 * Heal (EF_HEAL), its stronger kind (EF_HEAL3), the ring heals (EF_HEAL2, EF_HEAL4) and their blue rings
 * (EF_HEAL_BLUE_2, Absorb Spirits' EF_ABSORBSPIRITS), the teleport's spiral (EF_EXIT2), the portal's rings
 * (EF_ENTRY2), the green beam (EF_GRADIUS_LASER), the glass walls (EF_GLASSWALL3, EF_GLASSWALL4), Heart Casting
 * (EF_HEARTCASTING) and a ground ring (EF_BOTTOM_DE2), 13 ids (CRagEffect's HealBurst, HealRingSparkle, TeleportSpiral,
 * PortalRings,
 * TexturedTripleOrbit, TexturedRisingRingStages with WhiteRingWave, RingRedPulse and TexturedGroundRing: PP_HEAL and
 * PP_HEAL_LOW primitives moved by PrimPulsingColumns and drawn by Render3DCasting and Render3DCasting_LowPolygon,
 * here a CastRing's pulse, and PP_GROUND_RING ones, a CastRing's drift; PP_PORTAL
 * ripples, a CastRing's ripple; PP_PARTICLE_UP bubbles, RisingOrbs; and TexturedColumn's PP_GLOW_FOLLOW, GlowColumn).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HealDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * Bands of light stand round the character, their heights pulsing round them as they rise over 90 ticks; they
 * brighten over 15 ticks and fade from a set tick. Heal's two (alpha_down.tga) are green and 40 tall (the stronger
 * kind's white, 40 to 59 tall and a little wider); the ring heals' four (ring_white.tga) are two tall ones and two
 * short ones leaning out, the stronger adding four more of alpha_down.tga a tick later, two of them 90 tall; the blue
 * rings are the ring heal's, blue and silent, with no bubbles; the teleport's four (ring_purple.tga, tinted blue)
 * step from 20 to 180 tall, each narrower and straighter than the last; the beam is three narrow green columns
 * (white02.bmp) that brighten and stay; the portal's four blue bands, two standing and two lying nearly flat, turn as
 * they shoot up and are gone at their 46th tick; the glass wall rises in three steps, 30 ticks apart, of three green
 * bands, the first low and leaning out, the last the beam's, under white ripples every 100 ticks (the fourth glass
 * wall in two steps, its second 24 to 30 tall, under a glowing tree, ef_epitree.tga: GlowColumn); Heart Casting's 20
 * pink pairs of bands, of 10 panels each, outline a heart that turns to face the camera, staying where the caster
 * began and fading over the last 25 ticks; the ground ring's four sets of blue bands, one a tick, drift outward,
 * leaning, brightening and fading again and again. Every few ticks for 50 (25) ticks four
 * bubbles rise off the ground about the character. Everything follows the character; the heals (not the rings
 * of the others) run on frames with no tick of the game's clock too, the bands then only following it.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';
import { Orbs } from './RisingOrbs.js';
import { GlowColumn } from './GlowColumn.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

const ALPHA_DOWN = 'effect\\alpha_down.tga';
const RING_WHITE = 'effect\\ring_white.tga';
const RING_BLUE = 'effect\\ring_blue.tga';
const RING_PURPLE = 'effect\\ring_purple.tga';
const RING_RED = 'effect\\ring_red.tga';

/** Heart Casting's 20 rings, about the heart's outline (in 0.27 steps) */
const CELL = f(0.27);
const HEART = [
	[0, 37],
	[-13, 44],
	[-29, 48],
	[-46, 42],
	[-56, 26],
	[-57, 6],
	[-51, -12],
	[-40, -26],
	[-25, -38],
	[-10, -47],
	[0, -60],
	[11, -47],
	[26, -38],
	[41, -26],
	[52, -12],
	[58, 6],
	[57, 26],
	[47, 42],
	[30, 48],
	[14, 44]
].map(([x, z]) => [f(x * CELL), f(z * CELL)]);
const HEAL_SOUND = ['_heal_effect.wav', 0];

/** bubbles (RisingOrbs' kinds) from up to 6 off the feet, at ground level, rising at least rise, flashing unless steady */
const bubbles = (rise, steady = false, size = 2) => ({
	color: [220, 250, 220],
	mirrored: true,
	count: 4,
	spread: 13,
	size: [10, size],
	lift: 0,
	rise,
	riseRange: 40,
	steady
});

/** a band standing straight up */
const column = (rotStart, maxHeight, distance, alphaT) => ({ rotStart, maxHeight, distance, riseAngle: 90, alphaT });

/** the ring heals' four bands (the short ones at random turns), their fade from tick alphaT */
const ringBands = (short, alphaT) => () => [
	column(0, 60, f(4.6), alphaT),
	column(180, 60, 5, alphaT),
	{ rotStart: random(360), maxHeight: short, distance: 5, riseAngle: 50, alphaT },
	{ rotStart: random(360), maxHeight: short, distance: f(5.2), riseAngle: 48, alphaT }
];

/**
 * a ground ring's four bands, 15 to 18 tall, starting 0.5 to 2 (and twice the tick) out, the first and third up to
 * 2 nearer, the others up to 2 farther, at random turns and brightness
 */
const groundBands = tick => () =>
	[
		[15, 0.5, -1],
		[16, 1, 1],
		[17, 1.5, -1],
		[18, 2, 1]
	].map(([maxHeight, from, side]) => {
		const rotStart = random(360);
		const alphaB = random(100);
		const start = f(tick * 2 + from);
		const off = f((rt.rand() % 21) * f(0.1));
		return { rotStart, alphaB, start, distance: f(side < 0 ? start - off : start + off), maxHeight };
	});

/** Glass Wall's three bands at random turns, of these heights and distances, leaning so, that brighten and stay */
const glassWall = (heights, riseAngle, distances) => () =>
	heights.map((maxHeight, index) => ({
		rotStart: random(360),
		maxHeight,
		distance: distances[index],
		riseAngle,
		alphaT: 3080
	}));

/**
 * each id: whether it stays where its character was at the start (still); its sound ([wave, height, tick], at the
 * start unless told); its ripples (CastRings' white ripple: [tint, pace, texture]) every 100 ticks; its rings (at:
 * the tick each starts, its tint, texture and a function of the effect giving its bands, which takes the client's
 * random numbers in turn; low: of 10 panels; drift: a ground ring's); its waves of bubbles (each tick past the first
 * up to until whose remainder by every is at); whether it runs on frames with no clock tick (idle); and the picture
 * of its glowing column, standing from its start (column)
 */
export const HEALS = new Map([
	[
		EF.EF_HEAL,
		{
			idle: true,
			sound: HEAL_SOUND,
			rings: [
				{
					at: 0,
					tint: 9,
					texture: ALPHA_DOWN,
					bands: () => [
						{ ...column(random(360), 40, f(4.6), 60) },
						{ ...column(random(360), 40, f(4.8), 60) }
					]
				}
			],
			waves: [{ every: 6, at: 0, until: 50, orbs: bubbles(0.3, true) }]
		}
	],
	[
		EF.EF_HEAL3,
		{
			idle: true,
			sound: HEAL_SOUND,
			rings: [
				{
					at: 0,
					tint: 5,
					texture: ALPHA_DOWN,
					bands: () => {
						const rotStart = random(360);
						const maxHeight = f(random(20) + 40);
						const distance = f(f(4.5) + f(random(100) * f(0.005)));
						return [
							column(rotStart, maxHeight, distance, 30),
							column(random(360), maxHeight, f(distance + f(0.2)), 30)
						];
					}
				}
			],
			waves: [{ every: 6, at: 0, until: 25, orbs: bubbles(0.4) }]
		}
	],
	[
		EF.EF_HEAL2,
		{
			idle: true,
			sound: HEAL_SOUND,
			rings: [{ at: 0, tint: 9, texture: RING_WHITE, bands: ringBands(12, 60) }],
			waves: [{ every: 6, at: 0, until: 50, orbs: bubbles(0.4) }]
		}
	],
	[
		EF.EF_HEAL4,
		{
			idle: true,
			sound: HEAL_SOUND,
			rings: [
				{ at: 0, tint: 9, texture: RING_WHITE, bands: ringBands(18, 40) },
				{
					at: 1,
					tint: 9,
					texture: ALPHA_DOWN,
					bands: () => [
						column(0, 90, f(4.2), 40),
						column(90, 90, f(4.3), 40),
						{ rotStart: random(360), maxHeight: 10, distance: f(5.3), riseAngle: 46, alphaT: 30 },
						{ rotStart: random(360), maxHeight: 10, distance: f(5.4), riseAngle: 44, alphaT: 30 }
					]
				}
			],
			waves: [
				{ every: 6, at: 0, until: 50, orbs: bubbles(0.6) },
				{ every: 9, at: 2, until: 50, orbs: bubbles(0.4, false, f(2.4)) }
			]
		}
	],
	[
		EF.EF_EXIT2,
		{
			sound: ['effect\\EF_Teleportation.wav', 0],
			rings: [
				{
					at: 0,
					tint: 4,
					texture: RING_PURPLE,
					bands: () => [
						{ rotStart: 270, maxHeight: 180, distance: f(1.8), riseAngle: 90, alphaT: 58 },
						{ rotStart: 180, maxHeight: 70, distance: 2, riseAngle: 88, alphaT: 60 },
						{ rotStart: 90, maxHeight: 45, distance: f(2.2), riseAngle: 86, alphaT: 60 },
						{ rotStart: 0, maxHeight: 20, distance: f(2.4), riseAngle: 84, alphaT: 60 }
					]
				}
			],
			waves: []
		}
	],
	[
		EF.EF_GRADIUS_LASER,
		{
			rings: [
				{
					at: 0,
					tint: 16,
					texture: 'effect\\white02.bmp',
					bands: () => [
						column(random(360), 74, f(1.3), 3080),
						column(random(360), 77, 1, 3080),
						column(random(360), 80, f(0.7), 3080)
					]
				}
			],
			waves: []
		}
	],
	[
		EF.EF_ENTRY2,
		{
			sound: ['effect\\EF_Portal.wav', -150],
			rings: [
				{
					at: 0,
					tint: 4,
					texture: RING_BLUE,
					bands: () =>
						[
							[30, f(3.7), 90],
							[30, f(3.4), 90],
							[4, f(3.6), 10],
							[4, f(3.7), 5]
						].map(([maxHeight, distance, riseAngle]) => ({
							rotStart: random(360),
							maxHeight,
							distance,
							riseAngle,
							alphaT: 1400,
							kind: 2
						}))
				}
			],
			waves: []
		}
	],
	[
		EF.EF_GLASSWALL3,
		{
			sound: ['effect\\EF_GlassWall.wav', 0, 30],
			ripples: [16, 1, RING_WHITE],
			rings: [
				{ at: 0, tint: 16, texture: ALPHA_DOWN, bands: glassWall([13, 14, 15], 25, [f(3.6), f(3.3), 3]) },
				{ at: 30, tint: 16, texture: ALPHA_DOWN, bands: glassWall([34, 37, 40], 90, [f(3.6), f(3.3), 3]) },
				{ at: 60, tint: 16, texture: ALPHA_DOWN, bands: glassWall([74, 77, 80], 90, [f(1.3), 1, f(0.7)]) }
			],
			waves: []
		}
	],
	[
		EF.EF_GLASSWALL4,
		{
			column: 'effect\\ef_epitree.tga',
			sound: ['effect\\EF_GlassWall.wav', 0, 30],
			ripples: [16, 1, RING_WHITE],
			rings: [
				{ at: 0, tint: 16, texture: ALPHA_DOWN, bands: glassWall([13, 14, 15], 25, [f(3.6), f(3.3), 3]) },
				{ at: 30, tint: 16, texture: ALPHA_DOWN, bands: glassWall([24, 27, 30], 90, [f(3.6), f(3.3), 3]) }
			],
			waves: []
		}
	],
	[
		EF.EF_HEARTCASTING,
		{
			still: true,
			sound: ['effect\\EF_BeginSpell.wav', 0],
			rings: HEART.map(heart => ({
				at: 0,
				low: true,
				tint: 10,
				texture: RING_RED,
				// they fade over the last 25 ticks
				bands: effect => {
					const alphaT = toInt16(toInt16(effect.state.duration) - 25);
					return [
						{
							rotStart: random(360),
							maxHeight: 12,
							distance: f(2.3),
							riseAngle: 86,
							alphaT,
							kind: 33,
							heart
						},
						{ rotStart: random(360), maxHeight: 25, distance: 2, riseAngle: 90, alphaT, kind: 33, heart }
					];
				}
			})),
			waves: []
		}
	],
	[
		EF.EF_BOTTOM_DE2,
		{
			// a set of rings on each of the first four ticks, each a little wider
			rings: [0, 1, 2, 3].map(at => ({ at, drift: true, tint: 0, texture: RING_BLUE, bands: groundBands(at) })),
			waves: []
		}
	],
	[EF.EF_HEAL_BLUE_2, { rings: [{ at: 0, tint: 4, texture: RING_BLUE, bands: ringBands(18, 40) }], waves: [] }],
	[
		EF.EF_ABSORBSPIRITS,
		{
			sound: ['effect\\\xc8\xed\xb1\xe2.wav', -80],
			rings: [{ at: 0, tint: 4, texture: RING_BLUE, bands: ringBands(18, 40) }],
			waves: []
		}
	]
]);

/**
 * Glass Wall's rising columns (GlassWallRising, with its .str): bands standing straight up, each at a random turn
 * @param {RagEffect} effect
 * @param {{ tint: number, texture: string, bands: Array<[number, number, number]> }} columns each band's height,
 *   distance and the tick it starts to fade
 */
export function raiseColumns(effect, { tint, texture, bands }) {
	const primitive = effect.LaunchEffectPrim(PP.PP_HEAL, vec3(0, 0, 0), CastRings);
	effect.state.currentPrimitive = primitive;
	primitive.state.renderFlag = 1 | 4;
	primitive.state.duration = effect.state.duration;
	primitive.pulse(
		tint,
		texture,
		bands.map(([maxHeight, distance, alphaT]) => column(random(360), maxHeight, distance, alphaT))
	);
}

/** the master: on its character, it raises the rings and sends the bubbles */
export class HealEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const heal = HEALS.get(this.state.type);
		if (!heal.idle && rt.g_updateTick === 0) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		const tick = this.state.stateCnt;
		// most keep to the character; Heart Casting stays where it began
		if (!heal.still || tick === 0) {
			position.x = actor.render.position.x;
			position.y = actor.render.position.y;
			position.z = actor.render.position.z;
		}
		if (heal.column && tick === 0) {
			this.launch(PP.PP_GLOW_FOLLOW, GlowColumn).stand(heal.column, position);
		}
		if (heal.sound && tick === (heal.sound[2] ?? 0)) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const [wave, height] = heal.sound;
			rt.g_soundMgr.PlayWave(wave, f(position.x - player.x), height, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (heal.ripples && tick % 100 === 0) {
			this.launch(PP.PP_PORTAL, CastRings).ripple(...heal.ripples);
		}
		for (const ring of heal.rings) {
			if (ring.at !== tick) {
				continue;
			}
			if (ring.drift) {
				this.launch(PP.PP_GROUND_RING, CastRings).drift(ring.tint, ring.texture, ring.bands(this));
			} else {
				const type = ring.low ? PP.PP_HEAL_LOW : PP.PP_HEAL;
				this.launch(type, CastRings).pulse(ring.tint, ring.texture, ring.bands(this));
			}
		}
		for (const wave of heal.waves) {
			if (tick > 0 && tick <= wave.until && tick % wave.every === wave.at) {
				const orbs = this.launch(PP.PP_PARTICLE_UP, Orbs);
				orbs.render.position.x = position.x;
				orbs.render.position.y = position.y;
				orbs.render.position.z = position.z;
				orbs.start(wave.orbs);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

for (const id of HEALS.keys()) {
	registerRagEffect(id, HealEffect);
}
