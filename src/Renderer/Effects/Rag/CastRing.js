/**
 * Renderer/Effects/Rag/CastRing.js
 *
 * The rings the client raises round a caster or a spot: the casting circles (EF_BEGINSPELL and its colours,
 * the faith, fairy and warrior rings, the new heal, pneuma, safety wall and sanctuary casts, the couple, homunculus,
 * blue, dark and white casts, Aura Blade's and others), the swirling casts (EF_BEGINSPELL_N3 to N8, EF_BEGINSPELL_SWIRL,
 * EF_BEGINSPELL_YB, EF_NEW_EPICLESIS_CAST), the Sage's element change rings, the level 99 aura (EF_LEVEL99,
 * EF_LEVEL99_5, EF_GREEN99_5), and the spinning rings of the Sage's ground spells (Deluge, Volcano, Violent Gale, Land
 * Protector), Ganbantein, the Monk's Gumgang marks, The One Fighter Rises, and the ripples of Epiclesis' aura
 * (EF_NEW_EPICLESIS_AURA) and a portal getting ready (EF_READYPORTAL2), their
 * PP_PORTAL too, and Tetra Casting's and the white casting circle's breathing rings
 * (EF_TETRACASTING, EF_BEGINSPELL_RING_WHITE, PP_BREATHING_WAVE), the bubble rings
 * (EF_BEGINSPELL_N1, EF_BEGINSPELL_150), the swirl with twin squares (EF_BEGINSPELL_N2) and Gravitation Field's closing
 * rings (EF_GI_EXPLOSION), Severe Rainstorm's rings of notes (EF_NEW_SEVERERAINSTORM_HIT) and Black Devil's rising
 * rings (EF_BLACKDEVIL, PP_3DCASTING_5): 83 ids in all (and the rings of OrbitParticle.js' warp
 * zones, FlowerCast.js' flower cast and GrandCross.js' walls, PP_GI_3)
 * (their PP_GI_1, PP_3DCASTING, PP_3DCASTING_3, PP_WAVE_HEIGHTS, PP_GI_2, PP_GROUND_ARC_STEP, PP_GROUND_ARC,
 * PP_WAVE_HEIGHTS_SLOW and PP_GI_EXPLOSION primitives; the twin squares' PP_TWIN_SPIN, DoubleRing's Sparkles).
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the client's own frames.
 *
 * What is drawn: rings of four bands (slots), each a strip of panels round the spot leaning out from upright,
 * its texture laid once round it, tinted and blended by the ring's tint (TINTS):
 * - a casting circle (gather) is two such rings (one fainter), set 4.1 out: each band creeps outward and leans
 *   further over, a tick at a time, fading as it goes, and when faded starts again further in (3.37), until 30
 *   ticks before the end; its panels' heights ripple round the ring. It lasts at least 56 ticks;
 * - a stacked circle (rise) is three bands of 315 degrees turning at different speeds and a tall faint inner one,
 *   rising over 90 ticks (a quarter sine) to their full height and fading out over the last 40 ticks; with tint 3
 *   only the inner one moves. The wall kind's inner band, once up, breathes between 55% and 100% of its height.
 *   It lasts at least 70 ticks;
 * - a swirling cast (swirl) is four bands of animated bubbles (or fire), each panel drawn twice, the second time in
 *   the kind's glow colour and brighter; the bands lean from 75 to 40 degrees, turn 3 degrees a tick, sway in and
 *   out as they turn, fade in over 30 ticks and out over the last 46, and ripple. It lasts at least 120 ticks;
 * - a spinning ring (spin) is four bands, 1 to 4 out (or from the projection's depth numerator), a quarter turn
 *   apart, spinning 5 degrees a tick (3, slow) as they spread 0.3 a tick (0.1) and lean over to 40 degrees (30),
 *   brightening for 10 ticks and then fading at a pace set by their level; their heights ripple;
 * - a white ripple (ripple; one every 100 ticks) is three low bands (6 tall, sunk 2), 10 ticks apart, lying almost
 *   flat (leaning 2 to 4 degrees up), that spread 0.5 a tick from the middle, rising over their first 10 ticks (a
 *   quarter sine) and brightening over 9 (by 24 to 120 at most; pace 4, GroundHalo's, by 4 to 40), and past 7 fade
 *   (by 8; pace 4, 5; the portal's, pace 1, by 15 and brightening to 240) and start again from the middle, until
 *   their 121st tick. The portal's is blue and made once, and every 14 ticks it moves to the caster and sounds;
 * - the rings follow the caster, except the element changes', which stay where they began, and the ripples, where
 *   the effect was made;
 * - a bubble ring is a casting circle's two rings of the 27 bubble frames, a frame a tick (the arc's nearer in,
 *   always starting over, rippling half as much and 5 lower); EF_BEGINSPELL_N2 is a swirl of plain bubbles (glowing
 *   blue) over two blue squares 24 out, spinning, that fade over its last 25 ticks; Gravitation Field's explosion is
 *   four rings of 315 degrees at random turns, closing in 0.2 a tick from 20 out as they turn 4 a tick and rise over
 *   90 ticks; Severe Rainstorm's are four rings (two 3 out, two 8) of four bands of notes, a third of a turn each,
 *   turning a degree a tick, standing low like the bubble arc, sounding four times at the start and making its cast
 *   again every 30 ticks;
 * - a breathing circle is a casting circle whose tint goes round blue, red, green and yellow (4, 6, 7, 8), 25
 *   ticks each, set by whichever band comes to it;
 * - some Gumgang marks also light the caster: its glow phase each tick and, for the first 30 ticks, a colour;
 *   EF_GUMGANG6 flashes it between its 10th and 34th tick; Tetra Casting gives it a random colour each tick, lit
 *   two ticks in five.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: Tetra Casting's colours and the closing rings' turns.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { Sparkles } from './DoubleRing.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a band's panels' heights are sampled at 21 points round it */
const SAMPLES = 21;
/** a band this tall (a ripple's) is drawn from 2 below its spot */
const SUNK = f(6.001);
const SOURCE_BLEND = 5;

/**
 * The tints (the primitive's size): band colour and destination blend (2: added, D3DBLEND_ONE; 6: blended,
 * D3DBLEND_INVSRCALPHA). Tint 3 draws at alpha 80 whatever the band's own. Others are white, added. Tint 100 (the
 * burst of EF_ATTACKENERGY, HalfSphere.js) also squeezes the texture.
 */
const TINTS = new Map([
	[0, { blend: 6 }],
	[1, { color: [255, 175, 175] }],
	[2, { color: [195, 195, 255], blend: 6 }],
	[3, { alpha: 80, blend: 6 }],
	[4, { color: [100, 100, 255] }],
	[6, { color: [255, 100, 100] }],
	[7, { color: [100, 255, 100] }],
	[8, { color: [255, 255, 170] }],
	[9, { color: [140, 210, 140] }],
	[10, { color: [255, 89, 182] }],
	[11, { color: [170, 170, 255] }],
	[12, { color: [50, 50, 50], blend: 6 }],
	[13, { color: [255, 50, 255], blend: 6 }],
	[14, { color: [120, 120, 255], blend: 6 }],
	[15, { color: [10, 255, 10] }],
	[16, { color: [20, 255, 20] }],
	[17, { color: [0, 0, 255] }],
	[18, { color: [255, 0, 0] }],
	[19, { color: [0, 255, 0] }],
	[20, { color: [255, 255, 0] }],
	[21, { color: [255, 0, 255] }],
	[22, { color: [0, 255, 255] }],
	[23, { color: [41, 94, 188], blend: 6 }],
	[24, { color: [10, 66, 114] }],
	[25, { color: [35, 146, 185] }],
	[26, { color: [164, 205, 254] }],
	[27, { color: [84, 169, 205] }],
	[28, { color: [108, 26, 255] }],
	[29, { color: [177, 255, 58] }],
	[30, { color: [85, 30, 185] }],
	[31, { color: [244, 187, 124] }],
	[32, { color: [0, 0, 0], blend: 6 }],
	[40, { color: [70, 70, 255] }],
	[41, { color: [30, 30, 255] }],
	[42, { color: [43, 40, 46], blend: 6 }],
	[43, { color: [125, 182, 160], blend: 6 }],
	[44, { color: [180, 55, 30], blend: 6 }],
	[45, { color: [65, 141, 231] }],
	[46, { color: [164, 47, 29] }],
	[47, { color: [172, 154, 56] }],
	[48, { color: [80, 20, 20] }],
	[49, { color: [200, 130, 84] }],
	[50, { color: [255, 198, 91] }],
	// (EF_ATTACKENERGY's burst) its texture squeezed to 0.9 of its height
	[100, { color: [250, 250, 255], blend: 6, bottom: f(0.9) }]
]);
const WHITE = { color: [255, 255, 255], blend: 2 };

// Module-scoped scratchpads to avoid thousands of per-frame object/vertex allocations
const _out = { view: null, count: 0, bottom: 0 };
const _paint = { r: 255, g: 255, b: 255, alpha: undefined, blend: 2, bottom: undefined };
const _prevEdge = { foot: vec3(), head: vec3() };
const _currEdge = { foot: vec3(), head: vec3() };
const _projPoint = vec3();
const _triVerts0 = [
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 })
];
const _triVerts1 = [
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 }),
	makeStruct('RenderVertex', { specular: 0xff000000 })
];
const _scratchTriangle = makeStruct('RenderTriangle');

function projectCorner(x, y, z, view, argb, u, v, vertex) {
	_projPoint.x = x;
	_projPoint.y = y;
	_projPoint.z = z;
	rt.g_renderer.Project(_projPoint, view, vertex);
	vertex.specular = 0xff000000;
	vertex.diffuse = argb;
	vertex.u = u;
	vertex.v = v;
}

/** a casting circle's kind → its tint (the kinds not here: tint 5, white) */
const GATHER_TINTS = new Map([
	[1, 8],
	[3, 10],
	[4, 11],
	[5, 4],
	[6, 12],
	[15, 7],
	[20, 24],
	[21, 25],
	[22, 26],
	[23, 27],
	[31, 31],
	[42, 42],
	[43, 43],
	[44, 44],
	[45, 45],
	[46, 46],
	[47, 47],
	[48, 48],
	[49, 49],
	[50, 50]
]);

/** the primitives that take their master's place before they skip a tick the game does not make */
const FOLLOW_IDLE = new Set([
	PP.PP_GI_1,
	PP.PP_3DCASTING,
	PP.PP_WAVE_HEIGHTS,
	PP.PP_HEAL,
	PP.PP_BREATHING_WAVE,
	PP.PP_GROUND_ARC_STEP,
	PP.PP_GROUND_ARC,
	PP.PP_FLOWERCAST
]);

/** a breathing circle's tints, at each quarter of its bands' 100-tick cycle */
const BREATHS = new Map([
	[0, 4],
	[25, 6],
	[50, 7],
	[75, 8]
]);

/** how the bands move */
const GATHER = 'gather';
/** Severe Rainstorm's slow notes (PP_WAVE_HEIGHTS_SLOW): turning a degree a tick, standing low like a bubble arc */
const SLOW = 'slow';
/** Gravitation Field's explosion's closing rings (PP_GI_EXPLOSION) */
const CLOSE = 'close';
/** the bubble rings' other gathering: nearer in, always starting over, its heights rippling half as much */
const ARC = 'arc';
const RISE = 'rise';
const WALL = 'wall';
const SPIN = 'spin';
const SWIRL = 'swirl';
const RIPPLE = 'ripple';
const PULSE = 'pulse';
const DRIFT = 'drift';
/** the warp zones' rings (PP_3DCASTING_4) */
const INWARD = 'inward';
/** Black Devil's rings (PP_3DCASTING_5) */
const OUTWARD = 'outward';
/** Grand Cross's walls (PP_GI_3, GrandCross.js) */
const CROSS = 'cross';
/** where Grand Cross's walls stand: each band's turn, and its offset from the middle [x, z] */
const CROSS_WALLS = [
	[180, 23, 23],
	[90, 23, -23],
	[0, -23, -23],
	[270, -23, 23]
];
/** which way each of Grand Cross's walls leans out, less its edge's angle */
const CROSS_LEANS = [450, 270, 90, 630];
/** the flower cast's rings (PP_FLOWERCAST, FlowerCast.js) */
const FLOWER = 'flower';
/** Acid Demon's wall (PP_ACIDDEMON) */
const ACID = 'acid';
/** Providence's pillar (PP_MAPPILLAR) */
const PILLAR = 'pillar';

/** the flower cast's two rings (by phase): each band's distance, lean, height and turn */
const FLOWER_BANDS = [
	[
		[4.5, 85, 27, 0],
		[5, 80, 28, 90],
		[5.5, 70, 29, 180],
		[5, 75, 30, 270]
	],
	[
		[5.5, 50, 30, 90],
		[6, 55, 29, 180],
		[6.5, 65, 28, 270],
		[6, 60, 27, 0]
	]
];

/**
 * a swirl's kind → the tint of its glow (drawn over its bubbles) and how much brighter than the band it is
 * (OPTION: as bright as the band with service option 229 on, else twice)
 */
const OPTION = 'option';
const SWIRL_GLOWS = new Map([
	[0, [17, 3]],
	[3, [18, 3]],
	[4, [19, 2]],
	[5, [20, 2]],
	[6, [5, 2]],
	[7, [21, 2]],
	[8, [22, 2]],
	[9, [30, OPTION]],
	[10, [6, 3]],
	[11, [32, OPTION]]
]);

/** a spinning ring's level → how fast it fades (others: 2 a tick) */
const FADES = new Map([
	[2, 8],
	[3, 5],
	[4, 5],
	[5, 4]
]);

/**
 * a casting circle's or ground ring's heights, rippling round the band: the inner two bands' ripples run at a tick a
 * tick, a quarter turn apart, the outer two at two
 */
function rippleHeights(ring, index, depth = f(0.3)) {
	const phase = index < 2 ? ring.process + index * 90 : (ring.process + index * 45) * 2;
	for (let sample = 0; sample < SAMPLES; ++sample) {
		const wave = f(f(f(sine(sample * 9) * ring.maxHeight) * depth) * sine(phase % 360));
		ring.height[sample] = f(wave + ring.maxHeight);
	}
}

/** a band of a ring */
function band(values) {
	return {
		life: 1,
		process: 0,
		fullDisplayAngle: 360,
		maxHeight: 0,
		rotStart: 0,
		alphaB: 0,
		alphaT: 0,
		distance: 0,
		riseAngle: 0,
		height: new Array(SAMPLES).fill(0),
		...values
	};
}

/** a ring of four bands round its master's spot */
export class CastRings extends Primitive {
	constructor() {
		super();
		this.motion = GATHER;
		/** it stays where it was launched (Grand Cross's walls), not following its master */
		this.stays = false;
		this.tint = 0;
		this.textures = [];
		this.bands = [];
	}

	/**
	 * a casting circle's ring
	 * @param {number} baseAlpha its faintest band's alpha (the others are 45, 90 and 135 more)
	 * @param {string} texture
	 * @param {number} kind
	 * @param {boolean} breathing its tint goes round (BREATHS), from blue
	 */
	gather(baseAlpha, texture, kind, breathing = false) {
		this.motion = GATHER;
		this.breathing = breathing;
		this.tint = breathing ? 4 : GATHER_TINTS.has(kind) ? GATHER_TINTS.get(kind) : 5;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		// the tallest band for kind 2 is 25, for kind 22 15, else 20; each next one a unit lower
		const top = kind === 2 ? 25 : kind === 22 ? 15 : 20;
		const short = this.state.duration <= 60;
		this.bands = [180, 270, 0, 90].map((rotStart, index) =>
			band({
				maxHeight: top - index,
				rotStart,
				alphaB: short ? 0 : toInt16(baseAlpha + 45 * (3 - index)),
				alphaT: kind,
				distance: f(4.1),
				riseAngle: 80,
				// a short cast starts its bands 5 ticks apart
				process: short ? index * -5 : 0
			})
		);
	}

	/**
	 * Severe Rainstorm's notes: four bands of a third of a turn, a quarter turn apart, 20
	 * tall, leaning 55 to 70 degrees, of its 9 frames (a frame a tick), white and blended
	 * @param {string} texture the frames' names, numbered from 1
	 * @param {number} distance how far out
	 */
	notes(texture, distance) {
		this.motion = SLOW;
		this.tint = 0;
		this.frames = true;
		this.textures = Array.from({ length: 9 }, (_, index) =>
			rt.g_texMgr.Load(rt.formatString(texture, index + 1), 0, 0, 1, 0)
		);
		this.bands = [
			[0, 60],
			[90, 55],
			[180, 65],
			[270, 70]
		].map(([rotStart, riseAngle]) =>
			band({ fullDisplayAngle: 120, maxHeight: 20, rotStart, distance, riseAngle, alphaT: 3 })
		);
	}

	/**
	 * Gravitation Field's explosion: four rings of three quarters and more (315 degrees) at random
	 * turns, pale blue and added, 20 out to 18.5, closing in
	 * @param {string} texture
	 */
	closing(texture) {
		this.motion = CLOSE;
		this.tint = 4;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [0, 1, 2, 3].map(index =>
			band({
				fullDisplayAngle: 315,
				maxHeight: 15,
				rotStart: toInt16(Math.max(rt.rand() % 360, 0)),
				distance: f(20 - f(index * 0.5)),
				riseAngle: 50
			})
		);
	}

	/**
	 * a bubble ring (PP_GROUND_ARC_STEP; the arc's PP_GROUND_ARC): a casting circle's
	 * bands, of the 27 frames of effect\W_bubble01 to 27.tga, a frame a tick; kind 1 pale blue and added, 0 blended.
	 * The arc's bands stand nearer in (3.5), start over whenever they fade out, ripple half as much and stand 5 lower,
	 * (the client would start them apart in casts of up to 60 ticks, but makes each cast at least 100)
	 * @param {number} baseAlpha its faintest band's alpha (the others are 45, 90 and 135 more)
	 * @param {number} kind
	 * @param {boolean} arc
	 */
	bubbles(baseAlpha, kind, arc) {
		this.motion = arc ? ARC : GATHER;
		this.tint = kind === 1 ? 4 : 0;
		this.frames = true;
		this.textures = Array.from({ length: 27 }, (_, index) =>
			rt.g_texMgr.Load(`effect\\W_bubble${String(index + 1).padStart(2, '0')}.tga`, 0, 0, 1, 0)
		);
		this.bands = [180, 270, 0, 90].map((rotStart, index) =>
			band({
				maxHeight: 30 - index,
				rotStart,
				alphaB: toInt16(baseAlpha + 45 * (3 - index)),
				alphaT: kind,
				distance: arc ? f(3.5) : f(4.1),
				riseAngle: 80
			})
		);
	}

	/**
	 * a stacked circle's ring
	 * @param {string} texture
	 * @param {number} kind its tint (33: the wall kind, tint 0)
	 */
	stack(texture, kind) {
		this.motion = kind === 33 ? WALL : RISE;
		this.tint = kind === 33 ? 0 : kind;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [
			band({ fullDisplayAngle: 315, maxHeight: 25, rotStart: 0, alphaB: 180, distance: 4.5, riseAngle: 70 }),
			band({ fullDisplayAngle: 315, maxHeight: 22, rotStart: 90, alphaB: 180, distance: 5, riseAngle: 57 }),
			band({ fullDisplayAngle: 315, maxHeight: 19, rotStart: 180, alphaB: 180, distance: 5.5, riseAngle: 45 }),
			band({ fullDisplayAngle: 360, maxHeight: 250, rotStart: 0, alphaB: 70, distance: 4, riseAngle: 89 })
		];
	}

	/**
	 * the level 99 aura's ring: three fainter, lower bands, tint 4 (7 when large)
	 * @param {string} texture
	 * @param {number} large 1 for the large one
	 */
	triple(texture, large) {
		this.motion = RISE;
		this.tint = large === 1 ? 7 : 4;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [
			band({ fullDisplayAngle: 315, maxHeight: 15, rotStart: 0, alphaB: 120, distance: f(3.9), riseAngle: 55 }),
			band({ fullDisplayAngle: 315, maxHeight: 13, rotStart: 90, alphaB: 120, distance: f(4.1), riseAngle: 50 }),
			band({ fullDisplayAngle: 315, maxHeight: 11, rotStart: 180, alphaB: 120, distance: f(4.3), riseAngle: 45 }),
			band({ life: 0 })
		];
	}

	/**
	 * a spinning ring (the slow kind too)
	 * @param {string} texture
	 * @param {number} level 3: blue; 2: lower and less leaning; it also sets the fading's pace
	 * @param {boolean} slow
	 */
	cross(texture, level, slow) {
		this.spinning(texture, slow, level === 3 ? 17 : 0);
		this.bands = [0, 1, 2, 3].map(index =>
			band({
				maxHeight: level === 2 ? 15 : 25,
				riseAngle: level === 2 ? 70 : 80,
				rotStart: index * 90,
				distance: index + 1,
				alphaT: level
			})
		);
	}

	/** The One Fighter Rises' ring: slow, from the projection's depth numerator out */
	spiral(texture) {
		this.spinning(texture, true, 0);
		this.bands = [0, 1, 2, 3].map(index =>
			band({
				maxHeight: 25,
				riseAngle: 80,
				rotStart: index * 90,
				distance: f(index + rt.g_projectionDepthNumerator),
				alphaT: 5
			})
		);
	}

	spinning(texture, slow, tint) {
		this.motion = SPIN;
		this.slow = slow;
		this.tint = tint;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
	}

	/**
	 * a swirling cast's ring: four bands of animated bubbles (fire for kind 10), each with a
	 * tinted glow over it, leaning from 75 to 40 degrees
	 * @param {number} kind
	 */
	swirl(kind) {
		this.motion = SWIRL;
		const [name, frames] = kind === 10 ? ['effect\\YBfire_%02d.bmp', 4] : ['effect\\W_bubble%02d.tga', 27];
		this.textures = Array.from({ length: frames }, (_, index) =>
			rt.g_texMgr.Load(rt.formatString(name, index + 1), 0, 0, 1, 0)
		);
		this.bands = [
			[180, 75],
			[270, 63],
			[0, 52],
			[90, 40]
		].map(([rotStart, riseAngle]) => band({ maxHeight: 23, rotStart, distance: f(4.3), riseAngle, alphaT: kind }));
	}

	/**
	 * a white ripple's rings: three low bands, 10 ticks apart, spreading from
	 * the middle and fading, again and again
	 * @param {number} tint
	 * @param {number} pace how fast they fade (4: slowest and faintest; 5; else fastest), and so when they stop
	 * @param {string} texture
	 */
	/**
	 * Heal's columns (PP_HEAL): bands standing straight up whose heights pulse round them, rising
	 * as they start; each brightens 5 a tick to 180 over its first 15 ticks and fades 2 a tick from its alphaT'th
	 * @param {number} tint
	 * @param {string} texture
	 * @param {Array<object>} bands each { rotStart, maxHeight, distance, alphaT, riseAngle (90 unless given), kind (0
	 *   unless given), heart (its place in Heart Casting's heart, [x, z]) }, the rest not there
	 */
	pulse(tint, texture, bands) {
		this.motion = PULSE;
		this.low = this.state.count === PP.PP_HEAL_LOW;
		this.heartTurn = 0;
		this.tint = tint;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [0, 1, 2, 3].map(index =>
			index < bands.length ? band({ riseAngle: 90, kind: 0, ...bands[index] }) : band({ life: 0 })
		);
	}

	/**
	 * a ground ring's bands (PP_GROUND_RING): low, leaning bands of 10 panels that drift outward
	 * 0.04 a tick, straightening a degree a tick; each brightens 10 a tick (to 200) for its first unit out, then fades
	 * 2 a tick and starts again from where it began, leaning 74 degrees; their heights wave round them
	 * @param {number} tint
	 * @param {string} texture
	 * @param {Array<object>} bands each { rotStart, alphaB, distance, start (where it starts again), maxHeight }
	 */
	drift(tint, texture, bands) {
		this.motion = DRIFT;
		this.low = true;
		this.tint = tint;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = bands.map(values => band({ riseAngle: 80, ...values }));
	}

	/**
	 * a ripple's three bands
	 * @param {number} tint
	 * @param {number} pace how it fades and brightens (the client's slot 3 alphaT): 1, 4 and 5 end past 120 ticks,
	 *   0 never; 3 closes in from 14 out instead of spreading
	 * @param {string} texture
	 * @param {number} lag the ticks between its bands
	 */
	/**
	 * a warp zone's rings (PP_3DCASTING_4): four bands a quarter turn apart, 2.5, 5, 7.5 and 10 out
	 * (and growth further), closing in (closeIn)
	 * @param {number} tint
	 * @param {string} texture
	 * @param {number} turn degrees the bands are turned
	 * @param {number} growth
	 */
	inward(tint, texture, turn, growth) {
		this.motion = INWARD;
		this.tint = tint;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		// (the client also leans them 53, 60, 55 and 50 degrees, less the turn, which closeIn sets anew before they are
		// drawn)
		this.bands = [
			[270, f(2.5)],
			[0, 5],
			[90, f(7.5)],
			[180, 10]
		].map(([rotStart, distance]) => {
			const out = f(distance + growth);
			return band({ rotStart: toInt16(rotStart + turn), distance: out, maxHeight: out });
		});
	}

	/**
	 * Grand Cross's walls (PP_GI_3): four bands a quarter round each, 19.9 out from four points 23 off
	 * the middle (CROSS_WALLS), upright, standing up and down (stand), staying where they began
	 * @param {string} texture
	 * @param {number} tint
	 */
	grandCross(texture, tint) {
		this.motion = CROSS;
		this.tint = tint;
		this.stays = true;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = CROSS_WALLS.map(([rotStart, x, z], side) =>
			band({
				fullDisplayAngle: 90,
				maxHeight: 120,
				distance: f(19.9),
				riseAngle: 90,
				rotStart,
				side,
				shift: [x, z]
			})
		);
	}

	/**
	 * Black Devil's rings (PP_3DCASTING_5): the warp zone's four bands, dark grey (tint 12), spreading
	 * out (spreadOut)
	 * @param {string} texture
	 * @param {number} turn degrees the bands are turned
	 * @param {number} growth
	 */
	outward(texture, turn, growth) {
		this.inward(12, texture, turn, growth);
		this.motion = OUTWARD;
	}

	/**
	 * the flower cast's rings: four bands of 315 degrees a quarter turn apart (FLOWER_BANDS), pale
	 * blue (tint 4), blooming (bloom)
	 * @param {string} texture
	 * @param {number} phase which of its two rings
	 */
	flower(texture, phase) {
		this.motion = FLOWER;
		this.tint = 4;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = FLOWER_BANDS[phase].map(([distance, riseAngle, height, rotStart]) =>
			band({
				fullDisplayAngle: 315,
				distance: f(distance),
				riseAngle,
				// (its height, maxHeight, bloom sets before it is drawn)
				standing: height,
				rotStart
			})
		);
	}

	/**
	 * Acid Demon's wall: four bands, three of 315 degrees a quarter turn apart and a whole one
	 * inside, tint 13
	 * @param {string} texture
	 */
	acid(texture) {
		this.motion = ACID;
		this.tint = 13;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [
			band({ fullDisplayAngle: 315, maxHeight: 25, rotStart: 0, distance: f(2.4), riseAngle: 70 }),
			band({ fullDisplayAngle: 315, maxHeight: 22, rotStart: 90, distance: f(2.7), riseAngle: 57 }),
			band({ fullDisplayAngle: 315, maxHeight: 19, rotStart: 180, distance: 3, riseAngle: 45 }),
			band({ fullDisplayAngle: 360, maxHeight: 30, rotStart: 0, distance: f(2.2), riseAngle: 90 })
		];
	}

	/**
	 * Providence's pillar: four whole bands a quarter turn apart, 6 to 7.5 out, leaning 83 to 80
	 * degrees, 120 tall, faint (40), already at their 200th tick
	 * @param {string} texture
	 */
	pillar(texture) {
		this.motion = PILLAR;
		this.tint = 5;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [0, 1, 2, 3].map(index =>
			band({
				process: 200,
				maxHeight: 120,
				rotStart: index * 90,
				alphaB: 40,
				distance: f(f(index * f(0.5)) + 6),
				riseAngle: 83 - index
			})
		);
	}

	/**
	 * a pillar band: it turns a degree a tick; it rises over 90 ticks (a quarter sine) and stands whole; from its
	 * 251st tick it dims 1 a tick, and from its 800th it sinks 1 a tick
	 */
	raise(ring) {
		const process = ++ring.process;
		ring.rotStart = toInt16(ring.rotStart + 1);
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		if (process > 250) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 1));
		}
		if (process >= 800) {
			ring.maxHeight = Math.max(0, f(ring.maxHeight - 1));
		}
		const height = process < 200 ? 0 : process <= 290 ? f(sine(process - 200) * ring.maxHeight) : ring.maxHeight;
		ring.height.fill(height < 0 ? 0 : height);
	}

	/**
	 * an Acid Demon band: it turns 4 to 6 degrees a tick (the inner one 2 or 3), brightens 5 a tick to 80 for 20
	 * ticks and dims 15 a tick from its 40th; it grows half a percent a tick (the inner one 2.5); its heights a half
	 * sine round it, rising over 90 ticks (a quarter sine), then held
	 */
	corrode(ring, index) {
		const process = ++ring.process;
		const inner = index === 3;
		ring.rotStart = toInt16(
			ring.rotStart + (inner ? 2 + Math.max(rt.rand() % 2, 0) : 4 + Math.max(rt.rand() % 3, 0))
		);
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		if (process >= 40) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 15));
		} else if (process < 20) {
			ring.alphaB = Math.min(80, toInt16(ring.alphaB + 5));
		}
		ring.maxHeight = f(ring.maxHeight * (inner ? f(1.025) : f(1.005)));
		if (process > 90) {
			return;
		}
		for (let sample = 0; sample < SAMPLES; ++sample) {
			const height = f(f(sine(90 + (sample - 10) * 9) * ring.maxHeight) * sine(process));
			ring.height[sample] = height < 0 ? 0 : height;
		}
	}

	/**
	 * a flower band: its height swaying 2.5 about its own every 90 ticks, its heights a half sine round it, rising over
	 * 90 ticks (a quarter sine); it brightens 5 a tick to 180 for 20 ticks and fades 1 a tick from its 111th
	 */
	bloom(ring) {
		const process = ++ring.process;
		ring.maxHeight = f(ring.standing + f(sine((process % 90) * 4) * f(2.5)));
		if (process > 110) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 1));
		} else if (process < 20) {
			ring.alphaB = Math.min(180, toInt16(ring.alphaB + 5));
		}
		for (let sample = 0; sample < SAMPLES; ++sample) {
			const full = f(ring.maxHeight * sine(90 + (sample - 10) * 9));
			const height = process <= 90 ? f(full * sine(process)) : full;
			// (the client also holds a height once over its full one, which it never is, and keeps none below 0)
			ring.height[sample] = height < 0 ? 0 : height;
		}
	}

	ripple(tint, pace, texture, lag = 10) {
		this.motion = RIPPLE;
		this.tint = tint;
		this.pace = pace;
		// counted on the first band's ticks
		this.clock = 0;
		this.textures = [rt.g_texMgr.Load(texture, 0, 0, 1, 0)];
		this.bands = [
			[0, 0, 2],
			[-lag, 25, 3],
			[-2 * lag, 50, 4]
		].map(([process, rotStart, riseAngle]) => band({ process, maxHeight: SUNK, rotStart, riseAngle }));
		this.bands.push(band({ life: 0 }));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// most of these follow their master even when the game does not tick (the level 99 aura's moves then)
		const early = FOLLOW_IDLE.has(this.state.count);
		if (early) {
			this.follow();
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (!early && !this.stays) {
			this.follow();
		}
		if (this.motion === GATHER) {
			this.bands.forEach((ring, index) => this.creep(ring, index));
		} else if (this.motion === SLOW) {
			this.bands.forEach((ring, index) => this.note(ring, index));
		} else if (this.motion === CLOSE) {
			this.bands.forEach(ring => this.close(ring));
		} else if (this.motion === ARC) {
			this.bands.forEach((ring, index) => this.arc(ring, index));
		} else if (this.motion === SPIN) {
			this.bands.forEach((ring, index) => this.spin(ring, index));
		} else if (this.motion === SWIRL) {
			this.bands.forEach((ring, index) => this.wave(ring, index));
		} else if (this.motion === RIPPLE) {
			this.bands.forEach((ring, index) => this.spread(ring, index));
		} else if (this.motion === PULSE) {
			this.bands.forEach((ring, index) => this.throb(ring, index));
		} else if (this.motion === DRIFT) {
			this.bands.forEach((ring, index) => this.drifting(ring, index));
		} else if (this.motion === INWARD) {
			this.bands.forEach(ring => this.closeIn(ring));
		} else if (this.motion === OUTWARD) {
			this.bands.forEach(ring => this.spreadOut(ring));
		} else if (this.motion === CROSS) {
			this.bands.forEach(ring => this.stand(ring));
		} else if (this.motion === FLOWER) {
			this.bands.forEach(ring => this.bloom(ring));
		} else if (this.motion === ACID) {
			this.bands.forEach((ring, index) => this.corrode(ring, index));
		} else if (this.motion === PILLAR) {
			this.bands.forEach(ring => this.raise(ring));
		} else {
			// with tint 3 only the inner band moves
			const first = this.tint === 3 ? 3 : 0;
			for (let index = first; index < 4; index++) {
				this.rise(this.bands[index], index);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/**
	 * a column's band. Kind 0 (as a rule): its heights swing between half and all of its height round it, the first
	 * band's wave running 4 degrees a tick, the second's 3, the others' 2 (and twice as tightly); for 90 ticks they
	 * rise from nothing; it brightens 5 a tick for 15 ticks. Kind 2 (the portal's): it turns 4, 6, 4 and 5 degrees a
	 * tick (by band), brightens 3 a tick for 15 ticks, and stands whole, shooting up over 22 ticks and gone from its
	 * 46th. Kind 1 (the portal ring clouds') turns 8 to 11 degrees a tick, brightens 5 a tick for 15 ticks
	 * and stands whole, rising over 90 ticks. Kind 33 (Heart Casting's) is kind 0, its bands placed about a heart
	 * that faces the camera. (None reaches the client's cap of 180 alpha.)
	 */
	throb(ring, index) {
		if (ring.life !== 1) {
			return;
		}
		ring.process += 1;
		const process = ring.process;
		const portal = ring.kind === 2;
		if (index === 0 && ring.kind === 33) {
			// the heart faces the camera as it turns
			this.heartTurn = toInt16(360 - toInt(rt.g_modeMgr.GetGameMode().camera.camera.yaw));
		}
		// kinds 1 and 2 turn, each band at its own pace
		const turn = { 1: index + 8, 2: index < 2 ? index + 4 : index + 2 }[ring.kind];
		if (turn !== undefined) {
			ring.rotStart = toInt16(ring.rotStart + turn);
			if (ring.rotStart >= 360) {
				ring.rotStart -= 360;
			}
		}
		// (a fade tick below 0, a short Heart Casting's, never fades)
		if (process < ring.alphaT || ring.alphaT < 0) {
			if (process < 16) {
				ring.alphaB = toInt16(ring.alphaB + (portal ? 3 : 5));
			}
		} else {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 2));
		}
		if (portal) {
			ring.height.fill(process <= 45 ? f(ring.maxHeight * sine(process * 4)) : 0);
			return;
		}
		// kind 1 stands whole, rising over 90 ticks
		if (ring.kind === 1) {
			ring.height.fill(process <= 90 ? f(ring.maxHeight * sine(process)) : ring.maxHeight);
			return;
		}
		const swing = f(ring.maxHeight * 0.25);
		const middle = f(ring.maxHeight * 0.75);
		for (let column = 0; column < SAMPLES; column++) {
			const phase = index < 2 ? column * 34 + process * (index === 0 ? 4 : 3) : (process + column * 17) * 2;
			let height = f(f(swing * sine(phase % 360)) + middle);
			if (process <= 90) {
				height = f(height * sine(process));
			}
			ring.height[column] = height;
		}
	}

	/** a ground ring's band, a tick on */
	drifting(ring, index) {
		if (ring.life !== 1) {
			return;
		}
		ring.process += 1;
		ring.distance = f(ring.distance + f(0.04));
		ring.riseAngle = toInt16(ring.riseAngle - 1);
		if (ring.riseAngle < 10) {
			ring.riseAngle = 10;
			ring.alphaB = 0;
		}
		if (ring.distance < f(ring.start + 1)) {
			ring.alphaB = Math.min(200, toInt16(ring.alphaB + 10));
		} else {
			ring.alphaB = toInt16(ring.alphaB - 2);
			if (ring.alphaB < 1) {
				ring.alphaB = 0;
				ring.distance = ring.start;
				ring.riseAngle = 74;
			}
		}
		rippleHeights(ring, index);
	}

	/** a closing ripple's band comes in 0.25 a tick; within 7 it fades, and faded starts again 14 out */
	close3(ring) {
		ring.distance = f(ring.distance - 0.25);
		if (ring.distance < 7) {
			if (ring.distance < 0) {
				ring.distance = 0;
			}
			ring.alphaB = toInt16(ring.alphaB - 7);
			if (ring.alphaB < 0) {
				ring.alphaB = 0;
				if (this.clock > 1400) {
					ring.life = 0;
				} else {
					ring.process = 0;
					ring.distance = 14;
				}
			}
		}
		if (ring.process < 20) {
			ring.alphaB = Math.min(240, toInt16(ring.alphaB + 12));
		}
		this.heights(ring);
	}

	/** a ripple's band rises over its first 10 ticks, a quarter sine */
	heights(ring) {
		for (let sample = 0; sample < SAMPLES; sample++) {
			ring.height[sample] = ring.process <= 10 ? f(ring.maxHeight * sine(ring.process * 9)) : ring.maxHeight;
		}
	}

	/**
	 * a warp zone's band closes in 0.05 a tick, starting again from 10 out (unlit) at the middle; it stands as tall as
	 * it is far out, leaning out the less the nearer in (90 degrees less 9 a unit); it brightens 1 a tick to 70 and
	 * fades 3 a tick over the master's last 40 ticks
	 */
	closeIn(ring) {
		ring.process += 1;
		ring.distance = f(ring.distance - f(0.05));
		if (ring.distance <= 0) {
			ring.distance = 10;
			ring.alphaB = 0;
		}
		ring.riseAngle = toInt16(f(90 - f(ring.distance * 9)));
		ring.maxHeight = ring.distance;
		if (ring.process >= this.state.duration - 40) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 3));
		} else if (ring.alphaB < 70) {
			ring.alphaB = toInt16(ring.alphaB + 1);
		}
		ring.height.fill(ring.maxHeight);
	}

	/**
	 * Black Devil's band spreads 0.1 a tick from 3 out to 13 (starting again at 3, and over after its 50th tick),
	 * standing up to its height of 10 halfway, leaning out further as it goes, brightening 2 a tick on the way out to
	 * 8 and dimming 2 a tick beyond
	 */
	spreadOut(ring) {
		if (ring.life !== 1) {
			return;
		}
		ring.process += 1;
		ring.distance = f(ring.distance + f(0.1));
		if (ring.distance >= 13) {
			ring.distance = 3;
			ring.alphaB = 0;
			if (ring.process > 50) {
				ring.life = 0;
			}
		}
		let height = f(ring.distance - 3);
		if (height > 5) {
			height = f(10 - height);
			if (ring.alphaB > 0) {
				ring.alphaB = toInt16(ring.alphaB - 2);
			}
		} else {
			ring.alphaB = toInt16(ring.alphaB + 2);
		}
		ring.maxHeight = f(height * 2);
		ring.riseAngle = toInt16(f(90 - f(f(ring.distance - 3) * 5)));
		ring.height.fill(ring.maxHeight < 0 ? 0 : ring.maxHeight);
	}

	/**
	 * a wall of Grand Cross's: brightening 10 a tick over 9 ticks, then dimming 1 a tick, drawing in 0.01 a tick; its
	 * height the sine of its age times 120 (so up and back down over 180 ticks); it dims out at its 99th tick, and is
	 * over (the client also checks it is past its 30th, and would start it again 20 out, upright)
	 */
	stand(ring) {
		if (ring.life !== 1) {
			return;
		}
		ring.process += 1;
		ring.distance = f(ring.distance - f(0.01));
		if (ring.process >= 10) {
			ring.alphaB = toInt16(ring.alphaB - 1);
			if (ring.alphaB <= 0) {
				ring.life = 0;
			}
		} else {
			ring.alphaB = toInt16(ring.alphaB + 10);
		}
		ring.height.fill(f(ring.maxHeight * sine(ring.process)));
	}

	/** a ripple's band spreads 0.5 a tick and, past 7, fades; faded, it starts again from the middle */
	spread(ring, index) {
		if (ring.life !== 1) {
			return;
		}
		ring.process += 1;
		if (index === 0) {
			this.clock += 1;
		}
		if (ring.process <= 0) {
			return;
		}
		const pace = this.pace;
		if (pace === 3) {
			this.close3(ring);
			return;
		}
		ring.distance = f(ring.distance + 0.5);
		if (ring.distance > 7) {
			ring.alphaB = toInt16(ring.alphaB - (pace === 4 ? 5 : pace === 5 ? 8 : 15));
			if (ring.alphaB < 0) {
				ring.alphaB = 0;
				if (this.clock > 120 && (pace === 1 || pace === 4 || pace === 5)) {
					ring.life = 0;
				} else {
					ring.process = 0;
					ring.distance = 0;
				}
			}
		}
		// it brightens over its first 9 ticks, to 40 (pace 4), 120 (5) or 240
		if (ring.process < 10) {
			const [step, most] = pace === 4 ? [4, 40] : [24, pace === 5 ? 120 : 240];
			ring.alphaB = Math.min(most, toInt16(ring.alphaB + step));
		}
		this.heights(ring);
	}

	follow() {
		const at = this.state.master.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
	}

	/** a swirl's band: turning 3 degrees a tick, fading in over 30 ticks and out over the last 46; heights ripple */
	wave(ring, index) {
		++ring.process;
		ring.rotStart = toInt16(ring.rotStart + 3);
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		if (ring.process < 30) {
			ring.alphaB = Math.min(100, toInt16(ring.alphaB + 3));
		}
		if (ring.process > this.state.duration - 46) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 2));
		}
		// the inner two bands' ripples run at a tick a tick, the outer two at two
		const phase = ((index < 2 ? ring.process : ring.process * 2) + index * 90) % 360;
		for (let sample = 0; sample < SAMPLES; ++sample) {
			const ripple = f(f(f(sine(sample * 9) * ring.maxHeight) * f(0.3)) * sine(phase));
			ring.height[sample] = f(ring.maxHeight + ripple);
		}
	}

	/** a spinning ring's band: round, out and over, brightening and then fading */
	spin(ring, index) {
		++ring.process;
		ring.rotStart = toInt16(ring.rotStart + (this.slow ? 3 : 5));
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		ring.distance = f(ring.distance + f(this.slow ? 0.1 : 0.3));
		ring.riseAngle = Math.max(this.slow ? 30 : 40, toInt16(ring.riseAngle - 1));
		if (ring.process > 10) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - (FADES.get(ring.alphaT) ?? 2)));
		} else {
			ring.alphaB = toInt16(ring.alphaB + (ring.alphaT === 1 ? 10 : 20));
		}
		const phase = (index * 90 + ring.process) % 360;
		for (let sample = 0; sample < SAMPLES; ++sample) {
			const full = f(sine(sample * 9) * ring.maxHeight);
			ring.height[sample] = f(f(f(full * f(0.15)) * sine(phase)) + full);
		}
	}

	/** a casting circle's band: out and over, fading, and back in to start again */
	creep(ring, index) {
		++ring.process;
		if (this.breathing && BREATHS.has(ring.process % 100)) {
			this.tint = BREATHS.get(ring.process % 100);
		}
		if (ring.process <= 0) {
			return;
		}
		ring.distance = f(ring.distance + f(0.07));
		ring.riseAngle = toInt16(ring.riseAngle - 1);
		if (ring.riseAngle < 10) {
			ring.riseAngle = 10;
			ring.alphaB = 0;
		}
		if (ring.distance < 4) {
			ring.alphaB = toInt16(ring.alphaB + (ring.alphaT === 22 ? 5 : 10));
		} else {
			ring.alphaB = toInt16(ring.alphaB - 3);
			if (ring.alphaB < 1) {
				ring.alphaB = 0;
				if (ring.process < this.state.duration - 30) {
					ring.distance = f(3.37);
					ring.riseAngle = ring.alphaT === 22 ? 64 : 74;
				}
			}
		}
		rippleHeights(ring, index);
	}

	/**
	 * a closing ring's band: turning 4 degrees a tick and closing in 0.2, brightening 8 a tick (to 160) for 30 ticks;
	 * its heights, a half sine along it, rise over 90 ticks
	 */
	close(ring) {
		++ring.process;
		ring.rotStart = toInt16(ring.rotStart + 4);
		if (ring.rotStart > 359) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		if (ring.process < 31) {
			ring.alphaB = Math.min(160, toInt16(ring.alphaB + 8));
		}
		ring.distance = f(ring.distance - f(0.2));
		if (ring.process < 91) {
			for (let sample = 0; sample < SAMPLES; ++sample) {
				ring.height[sample] = f(f(sine(sample * 9) * ring.maxHeight) * sine(ring.process));
			}
		}
	}

	/**
	 * a band of notes: turning a degree a tick, brightening 5 a tick for 29 ticks (to 150, or 80 with service option
	 * 229 on) and fading 4 a tick over the last 46 of its effect; its heights ripple
	 */
	note(ring, index) {
		++ring.process;
		if (ring.process <= 0) {
			return;
		}
		ring.rotStart = toInt16(ring.rotStart + 1);
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		if (ring.process < 30) {
			ring.alphaB = Math.min(rt.g_serviceOptions.Get(229) ? 80 : 150, toInt16(ring.alphaB + 5));
		}
		if (ring.process > this.state.duration - 46) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - 4));
		}
		rippleHeights(ring, index);
	}

	/** a bubble arc's band: creep's, nearer in, always starting over, and rippling half as much */
	arc(ring, index) {
		++ring.process;
		if (ring.process <= 0) {
			return;
		}
		ring.distance = f(ring.distance + f(0.07));
		ring.riseAngle = toInt16(ring.riseAngle - 1);
		if (ring.riseAngle < 10) {
			ring.riseAngle = 10;
			ring.alphaB = 0;
		}
		if (ring.distance < 3.5) {
			ring.alphaB = toInt16(ring.alphaB + 10);
		} else {
			ring.alphaB = toInt16(ring.alphaB - 3);
			if (ring.alphaB <= 0) {
				ring.alphaB = 0;
				ring.distance = f(3.5 - f(0.63));
				ring.riseAngle = 74;
			}
		}
		rippleHeights(ring, index, f(0.15));
	}

	/** a stacked circle's band: turning, rising over 90 ticks, fading in and (40 ticks before the end) out */
	rise(ring, index) {
		++ring.process;
		const inner = index === 3;
		if (!inner) {
			ring.rotStart = toInt16(ring.rotStart + index + 3);
		}
		if (ring.rotStart >= 360) {
			ring.rotStart = toInt16(ring.rotStart - 360);
		}
		const wall = this.motion === WALL;
		if (ring.process >= this.state.duration - 40) {
			ring.alphaB = Math.max(0, toInt16(ring.alphaB - (!inner ? 5 : wall ? 3 : 2)));
		} else if (ring.process < 20 && (wall || ring.alphaT !== 1)) {
			ring.alphaB = inner
				? Math.min(wall ? 100 : 60, toInt16(ring.alphaB + 8))
				: Math.min(180, toInt16(ring.alphaB + 10));
		}
		// the wall kind's inner band, once up (and a tick at its height), breathes between 55% and 100% of it
		const breathing = wall && inner && ring.process > 91;
		if (ring.process > 90 && !breathing) {
			return;
		}
		for (let sample = 0; sample < SAMPLES; ++sample) {
			const full = f(ring.maxHeight * sine(sample * 9));
			ring.height[sample] = breathing
				? f(f(f(full * f(0.45)) * sine(ring.process % 360)) + f(full * f(0.55)))
				: f(full * sine(ring.process));
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		_out.view = cameraView().values;
		_out.count = 0;
		_out.bottom = rt.g_projectionDepthNumerator;
		for (const ring of this.bands) {
			if (ring.life === 1) {
				if (this.motion === CROSS) {
					this.drawWall(ring, _out);
				} else {
					this.drawBand(ring, _out);
				}
			}
		}
	}

	/** a tint's colour, alpha (if it has its own) and destination blend, or the master's where it sets them */
	paint(number) {
		const tint = TINTS.get(number) || WHITE;
		const src = tint.color || WHITE.color;
		const channels = this.state.master.state.colorChannels;
		_paint.r = channels[0] !== -1 ? toUint8(channels[0]) : src[0];
		_paint.g = channels[1] !== -1 ? toUint8(channels[1]) : src[1];
		_paint.b = channels[2] !== -1 ? toUint8(channels[2]) : src[2];
		_paint.alpha = tint.alpha;
		_paint.blend = (channels[3] === -1 ? (tint.blend ?? WHITE.blend) : channels[3]) >>> 0;
		_paint.bottom = tint.bottom;
		return _paint;
	}

	/** a band's panels, edge to edge round it (a swirl's are drawn another way) */
	drawBand(ring, out) {
		// Heart Casting's (PP_HEAL_LOW) have 10 panels, not 20
		const pieces = this.low ? 10 : 20;
		const step = toInt(ring.fullDisplayAngle / pieces);
		// a swirl's bands sway in and out as they turn
		const distance = this.motion === SWIRL ? f(sine(ring.rotStart) + ring.distance) : ring.distance;
		const low = this.motion === ARC || this.motion === SLOW;
		const sink = ring.maxHeight === SUNK ? 2 : 0;
		const fixedPaint = this.motion !== SWIRL ? this.paint(this.tint) : null;
		let order = 0;
		let hasPrev = false;
		for (let count = 0; count <= ring.fullDisplayAngle; count += step) {
			// a whole ring's last edge (360 on) closes it where it began
			const angle = (count + ring.rotStart) % 360;
			const cs = cosine(angle);
			const sn = sine(angle);
			const footX = f(cs * distance);
			const footY = low ? 5 : -sink;
			const footZ = f(sn * distance);
			const outward = f(cosine(ring.riseAngle) * ring.height[order]);
			const up = f(sine(ring.riseAngle) * ring.height[order]);
			_currEdge.foot.x = footX;
			_currEdge.foot.y = footY;
			_currEdge.foot.z = footZ;
			_currEdge.head.x = f(footX + f(cs * outward));
			_currEdge.head.y = low ? f(5 - up) : -f(sink + up);
			_currEdge.head.z = f(footZ + f(sn * outward));
			if (ring.heart) {
				this.shift(_currEdge.foot, _currEdge.head, ring.heart);
			}
			if (order > 0 && hasPrev) {
				this.panels(order - 1, ring, _prevEdge, _currEdge, out, fixedPaint);
			}
			order = Math.min(order + 1, pieces);
			_prevEdge.foot.x = _currEdge.foot.x;
			_prevEdge.foot.y = _currEdge.foot.y;
			_prevEdge.foot.z = _currEdge.foot.z;
			_prevEdge.head.x = _currEdge.head.x;
			_prevEdge.head.y = _currEdge.head.y;
			_prevEdge.head.z = _currEdge.head.z;
			hasPrev = true;
		}
	}

	/**
	 * a wall of Grand Cross's: nine edges 10 degrees apart round its quarter, each leaning out its
	 * own way (CROSS_LEANS), the wall moved by its offset
	 */
	drawWall(ring, out) {
		const step = toInt(ring.fullDisplayAngle / 9);
		const [x, z] = ring.shift;
		const fixedPaint = this.paint(this.tint);
		let order = 0;
		let hasPrev = false;
		for (let count = 0; count < ring.fullDisplayAngle; count += step) {
			const angle = (ring.rotStart + count) % 360;
			const footX = f(cosine(angle) * ring.distance);
			const footZ = f(sine(angle) * ring.distance);
			const outward = f(cosine(ring.riseAngle) * ring.height[order]);
			const up = f(sine(ring.riseAngle) * ring.height[order]);
			let lean = CROSS_LEANS[ring.side] - angle;
			if (lean >= 360) {
				lean -= 360;
			}
			_currEdge.foot.x = f(footX + x);
			_currEdge.foot.y = 0;
			_currEdge.foot.z = f(footZ + z);
			_currEdge.head.x = f(f(footX + f(cosine(lean) * outward)) + x);
			_currEdge.head.y = -up;
			_currEdge.head.z = f(f(footZ + f(sine(lean) * outward)) + z);
			if (order > 0 && hasPrev) {
				this.panel(order - 1, ring.alphaB, _prevEdge, _currEdge, fixedPaint, this.textures[0], out);
			}
			order = Math.min(order + 1, 20);
			_prevEdge.foot.x = _currEdge.foot.x;
			_prevEdge.foot.y = _currEdge.foot.y;
			_prevEdge.foot.z = _currEdge.foot.z;
			_prevEdge.head.x = _currEdge.head.x;
			_prevEdge.head.y = _currEdge.head.y;
			_prevEdge.head.z = _currEdge.head.z;
			hasPrev = true;
		}
	}

	/** moves a heart ring's edge to its place in the heart ([x, z]), the heart turned to face the camera */
	shift(foot, head, [x, z]) {
		const turn = this.heartTurn;
		const across = f(f(cosine(turn) * x) - f(sine(turn) * z));
		const along = f(f(sine(turn) * x) + f(cosine(turn) * z));
		foot.x = f(foot.x + across);
		head.x = f(head.x + across);
		foot.z = f(foot.z + along);
		head.z = f(head.z + along);
	}

	/** what is drawn between two edges: the panel, or a swirl's bubbles (not with fire) and glow */
	panels(part, ring, from, to, out, fixedPaint) {
		if (this.motion !== SWIRL) {
			// a bubble ring shows a frame a tick
			const texture = this.frames ? this.textures[ring.process % this.textures.length] : this.textures[0];
			this.panel(part, ring.alphaB, from, to, fixedPaint || this.paint(this.tint), texture, out);
			return;
		}
		const kind = ring.alphaT;
		const frames = this.textures.length;
		const texture = this.textures[kind === 10 ? toInt(ring.process / 3) % frames : ring.process % frames];
		if (kind !== 10) {
			this.panel(part, ring.alphaB, from, to, this.paint(0), texture, out);
		}
		const [tint, times] = SWIRL_GLOWS.get(kind);
		const brighter = times === OPTION ? (rt.g_serviceOptions.Get(229) ? 1 : 2) : times;
		const alpha = Math.min(255, toInt16(ring.alphaB * brighter));
		this.panel(part, alpha, from, to, this.paint(tint), texture, out);
	}

	/** a panel between two edges: its slice of the texture, as two triangles */
	panel(part, alpha, from, to, paint, texture, out) {
		const color = (((((((paint.alpha ?? alpha) >>> 0) << 8) >>> 0) + paint.r) << 8) >>> 0) + paint.g;
		const argb = (((color << 8) >>> 0) + paint.b) >>> 0;
		const left = part === 0 ? 0 : f(part / 21);
		const right = f((part + 1) / 21);
		const at = this.render.position;
		const ax = at.x;
		const ay = at.y;
		const az = at.z;
		const ffx = f(from.foot.x + ax);
		const ffy = f(from.foot.y + ay);
		const ffz = f(from.foot.z + az);
		const fhx = f(from.head.x + ax);
		const fhy = f(from.head.y + ay);
		const fhz = f(from.head.z + az);
		const tfx = f(to.foot.x + ax);
		const tfy = f(to.foot.y + ay);
		const tfz = f(to.foot.z + az);
		const thx = f(to.head.x + ax);
		const thy = f(to.head.y + ay);
		const thz = f(to.head.z + az);
		const bottom = paint.bottom ?? out.bottom;
		const blend = paint.blend;
		const view = out.view;

		projectCorner(ffx, ffy, ffz, view, argb, left, bottom, _triVerts0[0]);
		projectCorner(tfx, tfy, tfz, view, argb, right, bottom, _triVerts0[1]);
		projectCorner(thx, thy, thz, view, argb, right, 0, _triVerts0[2]);
		this.submit(_triVerts0, texture, blend, out);

		projectCorner(fhx, fhy, fhz, view, argb, left, 0, _triVerts1[0]);
		projectCorner(thx, thy, thz, view, argb, right, 0, _triVerts1[1]);
		projectCorner(ffx, ffy, ffz, view, argb, left, bottom, _triVerts1[2]);
		this.submit(_triVerts1, texture, blend, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, texture, destinationBlend, out) {
		_scratchTriangle.vertices = vertices;
		_scratchTriangle.texture = texture;
		_scratchTriangle.sourceBlend = SOURCE_BLEND;
		_scratchTriangle.destinationBlend = destinationBlend;
		if (_scratchTriangle.Visible()) {
			rt.g_renderer.SubmitTriangle(_scratchTriangle, this.state.renderFlag);
			out.count += 1;
		}
	}
}

const BEGIN_SPELL = 'effect\\EF_BeginSpell.wav';
const RING_WHITE = 'effect\\ring_white.tga';
/** the casting circles' sound: from the caster, level with the player; LOW: 100 units up */
const LEVEL = 0;
const LOW = -100;
/** the casting sound (EF_BeginSpell.wav) at the player */
const AT_PLAYER = 'player';

/** a casting circle of two rings (alpha 45 and 25) of a texture and kind */
/** a breathing circle's two rings: the fainter (25) first */
const twice = texture => [
	[25, texture, 0],
	[45, texture, 0]
];
const pair = (texture, kind, second = kind) => [
	[45, texture, kind],
	[25, texture, second]
];

/**
 * Each id: gather (rings: [base alpha, texture, kind]), stack ([texture, kind], or a function of nothing that
 * picks one), cross ([texture, level], slow if so) or spiral (texture); sound: the casting sound's height; idle: it
 * ticks on frames with no tick of the client's clock too
 * (none: silent; AT_PLAYER: where the player is); glow: the caster's colour for 30 ticks; flash: the caster flashes;
 * breathe: its rings breathe; party: the caster's random colours; bubbles (rings: [base alpha, kind]), arc if they
 * form the lower arc; notes: Severe Rainstorm's four rings of notes (their frames' names), spawns: the cast it makes
 * every 30 ticks (with service option 229 on, and off); closing: the texture of Gravitation Field's closing rings;
 * twin: the texture of two squares spinning under a swirl; soundTick: the tick of its sound, if not the first;
 * rising: the texture of Black Devil's rings, at its second and third ticks
 */
export const CAST_RINGS = new Map([
	[EF.EF_ABR_INFINITY_RING, { gather: pair('effect\\new_abr_infinity\\ring_infinty.tga', 0), sound: LEVEL }],
	[EF.EF_ABR_MOTHER, { gather: pair('effect\\new_abr_mother\\abr_mother.tga', 0), sound: LEVEL }],
	[
		EF.EF_AURABLADE,
		{
			gather: [
				[45, 'effect\\ring_white.tga', 22],
				[25, 'effect\\ring_yellow.tga', 22]
			]
		}
	],
	[EF.EF_BEGINSPELL, { gather: pair('effect\\ring_yellow.tga', 1), sound: LEVEL }],
	[EF.EF_BEGINSPELL2, { stack: ['effect\\ring_blue.tga', 2], sound: LEVEL }],
	[EF.EF_BEGINSPELL3, { stack: ['effect\\ring_yellow.tga', 1], sound: LEVEL }],
	[EF.EF_BEGINSPELL4, { stack: ['effect\\Magic_Green.tga', 33], sound: LEVEL }],
	[EF.EF_BEGINSPELL5, { stack: ['effect\\ring_yellow.tga', 0], sound: LEVEL }],
	[EF.EF_BEGINSPELL6, { gather: pair('effect\\ring_white.tga', 0), sound: LEVEL }],
	[EF.EF_BEGINSPELL7, { stack: ['effect\\Magic_Violet.tga', 33], sound: LEVEL }],
	// the bubble rings, the first pale blue
	[
		EF.EF_BEGINSPELL_N1,
		{
			bubbles: [
				[45, 1],
				[25, 0]
			],
			sound: AT_PLAYER,
			soundTick: 1
		}
	],
	[
		EF.EF_BEGINSPELL_150,
		{
			bubbles: [
				[45, 1],
				[25, 1]
			],
			arc: true
		}
	],
	[EF.EF_BEGINSPELL_N2, { swirl: 0, twin: 'effect\\cir0002.bmp', sound: LOW }],
	[EF.EF_BEGINSPELL_N3, { swirl: 3, sound: LOW }],
	[
		EF.EF_NEW_SEVERERAINSTORM_HIT,
		{
			notes: 'effect\\new_severerainstorm\\new_severerainstorm_cylinder\\music_%02d.tga',
			spawns: [EF.EF_MINEFFECT_SEVERERAINSTORM_CAST, EF.EF_NEW_SEVERERAINSTORM_CAST],
			sound: LOW
		}
	],
	[EF.EF_GI_EXPLOSION, { closing: 'effect\\ring_blue.tga' }],
	[EF.EF_BLACKDEVIL, { rising: 'effect\\ring_black.tga' }],
	[EF.EF_BEGINSPELL_N4, { swirl: 4, sound: LOW }],
	[EF.EF_BEGINSPELL_N5, { swirl: 5, sound: LOW }],
	[EF.EF_BEGINSPELL_N6, { swirl: 6, sound: LOW }],
	[EF.EF_BEGINSPELL_N7, { swirl: 7, sound: LOW }],
	[EF.EF_BEGINSPELL_N8, { swirl: 8, sound: LOW }],
	[EF.EF_BEGINSPELL_RING_WHITE, { gather: twice(RING_WHITE), breathe: true, sound: AT_PLAYER }],
	[EF.EF_BEGINSPELL_RING_YELLOW, { gather: pair('effect\\ring_yellow.tga', 0), sound: LEVEL }],
	[EF.EF_BEGINSPELL_SWIRL, { swirl: 11, sound: LOW }],
	[EF.EF_BEGINSPELL_YB, { swirl: 10, sound: LOW }],
	[EF.EF_BLUECASTING, { gather: pair('effect\\ring_blue.tga', 5), sound: LOW, idle: true }],
	[EF.EF_GREENCASTING, { gather: pair('effect\\ring_white.tga', 15), sound: LOW, idle: true }],
	[EF.EF_CHAINGEHOLY, { stack: ['effect\\ring_white.tga', 3] }],
	[EF.EF_CHANGECOLD, { stack: ['effect\\ring_blue.tga', 3] }],
	[EF.EF_CHANGEDARK, { stack: ['effect\\ring_black.tga', 3] }],
	[EF.EF_CHANGEEARTH, { stack: ['effect\\ring_brown.tga', 3] }],
	[EF.EF_CHANGEFIRE, { stack: ['effect\\ring_red.tga', 3] }],
	[EF.EF_CHANGEFLAME, { stack: ['effect\\ring_jadu.tga', 3] }],
	[EF.EF_CHANGEPOISON, { stack: ['effect\\ring_purple.tga', 3] }],
	[EF.EF_CHANGEWIND, { stack: ['effect\\ring_yellow.tga', 3] }],
	[EF.EF_COUPLECASTING, { gather: pair('effect\\ring_red.tga', 3), sound: LEVEL }],
	[EF.EF_DARKCASTING, { gather: pair('effect\\ring_black.tga', 6), sound: LEVEL, idle: true }],
	[EF.EF_DARKCASTING2, { gather: pair('effect\\ring_black.tga', 6), idle: true }],
	[EF.EF_DELUGE, { cross: ['effect\\ring_blue.tga', 0] }],
	[EF.EF_FIRM_FAITH_RING, { gather: pair('effect\\ring_white.tga', 47), sound: LEVEL }],
	[EF.EF_FLAME_TRAP_RING, { gather: pair('effect\\ring_red.tga', 44), sound: LOW }],
	[EF.EF_GANBANTEIN, { cross: ['effect\\ring_white.tga', 2] }],
	[EF.EF_GUMGANG2, { cross: ['effect\\ring_yellow.tga', 0], slow: true }],
	[EF.EF_GUMGANG3, { cross: ['effect\\ring_yellow.tga', 1] }],
	[EF.EF_GUMGANG4, { cross: ['effect\\ring_purple.tga', 1] }],
	[EF.EF_GUMGANG5, { cross: ['effect\\ring_blue.tga', 3], glow: [0, 0, 255] }],
	[EF.EF_GUMGANG6, { cross: ['effect\\ring_white.tga', 4], flash: true }],
	[EF.EF_GUMGANG7, { cross: ['effect\\ring_red.tga', 4], glow: [255, 0, 0] }],
	[EF.EF_GUMGANG8, { cross: ['effect\\ring_yellow.tga', 4], glow: [255, 255, 0] }],
	[EF.EF_GUMGANG9, { cross: ['effect\\ring_brown.tga', 4], glow: [80, 40, 0] }],
	[EF.EF_HOMUNCASTING, { gather: pair('effect\\ring_red.tga', 3), sound: LEVEL }],
	[EF.EF_LANDPROTECTOR, { cross: ['effect\\ring_white.tga', 0] }],
	[EF.EF_LEVEL99, { triple: ['effect\\ring_blue.tga', 0], idle: true }],
	[EF.EF_LEVEL99_5, { triple: ['effect\\ring_blue.tga', 0], idle: true }],
	[EF.EF_GREEN99_5, { triple: ['effect\\ring_white.tga', 1], idle: true }],
	[EF.EF_NEW_BATTLE_W_ENTITY, { gather: pair('effect\\new_battle_w\\ABR_BATTLE_WARIOR.tga', 0), sound: LEVEL }],
	[EF.EF_NEW_D_CANNON_ENTITY, { gather: pair('effect\\new_d_cannon\\ABR_DUAL_CANNON.tga', 0), sound: LEVEL }],
	[
		EF.EF_NEW_EARTHDRIVE_CAST,
		{
			stack: () => [
				rt.g_serviceOptions.Get(229)
					? 'effect\\mineffect\\new_earthdrive\\ring_brown.tga'
					: 'effect\\new_earthdrive\\ring_brown.tga',
				33
			],
			sound: LEVEL
		}
	],
	[EF.EF_NEW_EPICLESIS_AURA, { ripple: [29, 5] }],
	[EF.EF_NEW_EPICLESIS_CAST, { swirl: 9, sound: LOW }],
	[EF.EF_NEW_FROSTMISTY, { stack: ['effect\\new_jackfrost\\ring_ice.tga', 2], sound: LEVEL }],
	[EF.EF_NEW_HEAL_BLUE, { gather: pair('effect\\ring_blue.tga', 20, 21), sound: LOW }],
	[EF.EF_NEW_HEAL_WHITE, { gather: pair('effect\\ring_white.tga', 22), sound: LEVEL }],
	[EF.EF_NEW_HEAL_YELLOW, { gather: pair('effect\\ring_yellow.tga', 23), sound: LEVEL }],
	[
		EF.EF_NEW_MOON_SLASH,
		{ gather: [[45, 'effect\\new_comet\\new_comet_cast_ring\\ring_rainbow.tga', 20]], sound: LEVEL }
	],
	[EF.EF_NEW_PNEUMA, { gather: pair('effect\\ring_white.tga', 42), sound: LEVEL }],
	[EF.EF_NEW_PRAMEN_RING, { gather: [[90, 'effect\\new_pramen\\ring_blue.tga', 5]], sound: LOW }],
	[EF.EF_NEW_SAFETYWALL, { gather: pair('effect\\ring_white.tga', 31), sound: LOW }],
	[EF.EF_NEW_SANCTUARY, { stack: ['effect\\ring_yellow.tga', 33], sound: LEVEL }],
	[EF.EF_NEW_SW_CAST, { gather: pair('effect\\ring_white.tga', 43), sound: LEVEL }],
	[
		EF.EF_PNEUMATICUS_PROCELLA_RING,
		{ gather: pair('effect\\pneumaticusprocella\\pneumaticusprocella_cast\\ring_yellow.tga', 0), sound: LEVEL }
	],
	[EF.EF_POWERFUL_FAITH_RING, { gather: pair('effect\\ring_white.tga', 46), sound: LEVEL }],
	[EF.EF_READYPORTAL2, { ripple: [5, 1, 'effect\\ring_blue.tga'], calls: 'effect\\EF_ReadyPortal.wav' }],
	[EF.EF_RESEARCH_REPORT_RING, { gather: pair('effect\\ring_white.tga', 48), sound: LEVEL }],
	[EF.EF_SINCERE_FAITH_RING, { gather: pair('effect\\ring_white.tga', 45), sound: LEVEL }],
	[EF.EF_TETRACASTING, { gather: twice(RING_WHITE), breathe: true, sound: AT_PLAYER, party: true }],
	[EF.EF_THE_ONE_FIGHTER_RISES, { spiral: 'effect\\the_one_fighter_rises\\the_one_fighter_rises\\the_ring_00.tga' }],
	[EF.EF_VIOLENTGALE, { cross: ['effect\\magic_green.tga', 0] }],
	[EF.EF_VOLCANO, { cross: ['effect\\ring_red.tga', 0] }],
	[EF.EF_VOLCANO_BLACK, { cross: ['effect\\ring_black.tga', 4], glow: [255, 0, 0] }],
	[EF.EF_WOODEN_FAIRY_RING, { gather: pair('effect\\ring_white.tga', 50), sound: LEVEL }],
	[EF.EF_WOODEN_WARRIOR_RING, { gather: pair('effect\\ring_white.tga', 49), sound: LEVEL }]
]);

/** the master: on its first tick, raises its rings (and plays the casting sound) */
export class CastRingEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const effect = CAST_RINGS.get(this.state.type);
		// some go on ticking when the game does not
		if (rt.g_updateTick === 0 && !effect.idle) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		// the element changes stay where they began, and the ripples where the effect was made; the others follow
		// the caster
		if (!effect.ripple && (!effect.stack || 'sound' in effect || this.state.stateCnt === 0)) {
			this.follow();
		}
		if (effect.glow) {
			actor.render.flags = (actor.render.flags | 0x1000) >>> 0;
			actor.render.effectPhase = toInt16(this.state.stateCnt);
		}
		// the level 99 aura starts again (and for good) on its 99999998th tick
		if (effect.triple && this.state.stateCnt === 99999998) {
			this.state.stateCnt = 0;
			this.state.duration = 99999999;
		}
		// Severe Rainstorm's cast, again every 30 ticks
		if (effect.spawns && this.state.stateCnt % 30 === 0) {
			const [fewer, normal] = effect.spawns;
			const id = rt.g_serviceOptions.Get(229) ? fewer : normal;
			rt.g_effectMgr.Spawn(0, id, actor.render.position, 0, -1, 0, 0);
		}
		if (effect.ripple) {
			const [tint, pace, texture = RING_WHITE] = effect.ripple;
			// the portal's ripple moves to the caster, sounding, every 14 ticks
			if (effect.calls && this.state.stateCnt % 14 === 0) {
				this.follow();
				this.playWave(effect.calls, 0);
			}
			// a new ripple every 100 ticks (the portal's, once)
			if (effect.calls ? this.state.stateCnt === 0 : this.state.stateCnt % 100 === 0) {
				this.launch(PP.PP_PORTAL).ripple(tint, pace, texture);
			}
		} else {
			// (Severe Rainstorm's four times, once for each ring)
			if (this.state.stateCnt === (effect.soundTick ?? 0) && 'sound' in effect) {
				for (let time = 0; time < (effect.notes ? 4 : 1); time++) {
					this.playSound(effect.sound);
				}
			}
			if (effect.party) {
				this.party(actor);
			}
			if (this.state.stateCnt === 0) {
				this.raise(effect);
			}
			// Black Devil's: a ring at its second tick, and one a degree round and 0.2 further out at its third
			if (effect.rising && (this.state.stateCnt === 1 || this.state.stateCnt === 2)) {
				const second = this.state.stateCnt === 2;
				this.launch(PP.PP_3DCASTING_5).outward(effect.rising, second ? 1 : 0, second ? f(0.2) : 0);
			}
		}
		const count = this.state.stateCnt;
		if ((effect.glow && count <= 30) || (effect.flash && count >= 10 && count <= 34 && count % 4 < 2)) {
			this.light(actor, effect.glow);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	follow() {
		const at = this.state.parent.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
	}

	/** lights the caster (its flags 1 and 8), in a colour if there is one */
	light(actor, color) {
		if ((actor.render.flags & 1) === 0) {
			actor.render.flags = (actor.render.flags + 1) >>> 0;
		}
		if ((actor.render.flags & 8) === 0) {
			actor.render.flags = (actor.render.flags + 8) >>> 0;
		}
		if (color) {
			actor.SetColor(-1, ...color);
		}
	}

	/** the casting sound from the caster, relative to the player, so far up */
	playSound(height) {
		if (height === AT_PLAYER) {
			rt.g_soundMgr.PlayWave(BEGIN_SPELL, 0, 0, 0, 250, 40, 1.0, 0);
			return;
		}
		this.playWave(BEGIN_SPELL, height);
	}

	/** Tetra Casting's: a random colour each tick (blue drawn first), the caster lit two ticks in five */
	party(actor) {
		if (this.state.stateCnt % 5 <= 1 && (actor.render.flags & 1) === 0) {
			actor.render.flags = (actor.render.flags + 1) >>> 0;
		}
		const blue = rt.rand() % 256;
		const green = rt.rand() % 256;
		const red = rt.rand() % 256;
		actor.SetColor(-1, red, green, blue);
	}

	/** a sound from the effect's spot, relative to the player, so far up */
	playWave(sound, height) {
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const x = f(this.render.position.x - player.x);
		const z = f(this.render.position.z - player.z);
		rt.g_soundMgr.PlayWave(sound, x, height, z, 250, 40, 1.0, 0);
	}

	/** the id's rings, each a primitive living as long as the effect (a cast's made at least 56 or 70 ticks) */
	raise(effect) {
		if (effect.rising) {
			return;
		}
		if (effect.bubbles) {
			for (const [baseAlpha, kind] of effect.bubbles) {
				this.state.duration = Math.max(this.state.duration, 100);
				this.launch(effect.arc ? PP.PP_GROUND_ARC : PP.PP_GROUND_ARC_STEP).bubbles(baseAlpha, kind, effect.arc);
			}
			return;
		}
		if (effect.notes) {
			for (const distance of [3, 3, 8, 8]) {
				this.state.duration = Math.max(this.state.duration, 120);
				this.launch(PP.PP_WAVE_HEIGHTS_SLOW).notes(effect.notes, distance);
			}
			return;
		}
		if (effect.closing) {
			this.launch(PP.PP_GI_EXPLOSION).closing(effect.closing);
			return;
		}
		if (effect.swirl !== undefined) {
			this.state.duration = Math.max(this.state.duration, 120);
			this.launch(PP.PP_WAVE_HEIGHTS).swirl(effect.swirl);
			// with two blue squares spinning under it, 24 out
			if (effect.twin) {
				const twin = this.LaunchEffectPrim(PP.PP_TWIN_SPIN, vec3(0, 0, 0), Sparkles);
				this.state.currentPrimitive = twin;
				twin.state.renderFlag = 1 | 4;
				twin.state.duration = this.state.duration;
				twin.lay(effect.twin, { distance: 24, color: [35, 35, 255], fades: true });
			}
			return;
		}
		if (effect.triple) {
			this.launch(PP.PP_3DCASTING).triple(...effect.triple);
			return;
		}
		if (effect.cross) {
			this.launch(PP.PP_GI_2).cross(...effect.cross, Boolean(effect.slow));
			return;
		}
		if (effect.spiral) {
			this.launch(PP.PP_GI_2).spiral(effect.spiral);
			return;
		}
		if (effect.gather) {
			for (const [baseAlpha, texture, kind] of effect.gather) {
				this.state.duration = Math.max(this.state.duration, 56);
				this.launch(effect.breathe ? PP.PP_BREATHING_WAVE : PP.PP_GI_1).gather(
					baseAlpha,
					texture,
					kind,
					Boolean(effect.breathe)
				);
			}
			return;
		}
		this.state.duration = Math.max(this.state.duration, 70);
		const [texture, kind] = typeof effect.stack === 'function' ? effect.stack() : effect.stack;
		this.launch(kind === 33 ? PP.PP_3DCASTING_3 : PP.PP_3DCASTING).stack(texture, kind);
	}

	launch(type = PP.PP_GI_1) {
		const rings = this.LaunchEffectPrim(type, vec3(0, 0, 0), CastRings);
		this.state.currentPrimitive = rings;
		rings.state.renderFlag = 1 | 4;
		rings.state.duration = this.state.duration;
		return rings;
	}
}

for (const id of CAST_RINGS.keys()) {
	registerRagEffect(id, CastRingEffect);
}

/**
 * Providence's pillar on the character: the effect keeps to the character, and at its first tick
 * raises the pillar of effect\ring_yellow.tga
 * @param {RagEffect} effect
 * @param {object} actor
 */
export function providencePillar(effect, actor) {
	const at = effect.render.position;
	[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
	if (effect.state.stateCnt !== 0) {
		return;
	}
	const pillar = effect.LaunchEffectPrim(PP.PP_MAPPILLAR, vec3(0, 0, 0), CastRings);
	effect.state.currentPrimitive = pillar;
	pillar.state.renderFlag = 1 | 4;
	pillar.state.duration = effect.state.duration;
	pillar.pillar('effect\\ring_yellow.tga');
}
