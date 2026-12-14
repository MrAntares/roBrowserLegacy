/**
 * Renderer/Effects/Emitter/MapMagicZone.js
 *
 * A map's magic circles: effect ids 650 (EF_MAP_MAGICZONE), 651 (EF_MAP_MAGICZONE2), 687 (EF_MAP_MAGICZONE3),
 * 688 (EF_MAP_MAGICZONE4), 695 (EF_GLOW4) and EF_GLOW_BLACK, placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle against
 * the reference port of the client's effect (CRagEffect's Map_MagicZone, Map_Pika, WideTripleRingStack and
 * TexturedOrbitDust, their PP_MAPMAGICZONE, PP_3DAURA, PP_3DCASTING and PP_MAPPARTICLE primitives), frame by
 * frame (tests/renderer/MapMagicZoneDiff.test.js), and against the client's own frames
 * (tests/db/RagEffectCapture.test.js).
 *
 * What is drawn:
 * - Circles: a texture on a square lying on the ground, turning a degree a tick. EF_MAP_MAGICZONE and
 *   EF_MAP_MAGICZONE2 lay two over each other, effect\mjin2.tga at alpha 200 and effect\mjin.tga at alpha 50
 *   turning from 358, both over what is behind them (source alpha, inverse source alpha), 30 across (40 for
 *   EF_MAP_MAGICZONE2). EF_MAP_MAGICZONE3 and 4 lay three (effect\마법진1-1, 1-2, 1-3.bmp, or 2-1, 2-2, 2-3),
 *   the middle one turning back, in blue (55, 55, 255) at alpha 250, added to what is behind them, as big as
 *   the record's first parameter says (40 when it has none). EF_GLOW4 lays one, effect\glow04.bmp, 30 across,
 *   in green (105, 225, 105) at alpha 250, added. EF_GLOW_BLACK is EF_GLOW4 with effect\glow04_bk.bmp, all of it
 *   in orange (255, 115, 0): the colour its CRagEffect case gives its own colour channels each tick.
 * - EF_MAP_MAGICZONE's sparkle: two squares of effect\pikapika2.bmp lying on the ground, 23 degrees apart, at
 *   alpha 25, swelling and shrinking by a tenth of their size, half a round apart, once every 120 ticks.
 * - EF_MAP_MAGICZONE's rings: three rings of effect\ring_blue.tga (seven eighths of a circle, 21 panels
 *   each), 13 across, leaning out, rising to 15, 13 and 11 high over their first 90 ticks and turning 3, 4 and
 *   5 degrees a tick, over what is behind them at alpha 50, fading out over their last 40 ticks.
 * - EF_MAP_MAGICZONE2's and EF_GLOW4's dust: ten groups of four times four motes of effect\mpa3.tga (white,
 *   squares facing the camera, at alpha 130; light green at 150 for EF_GLOW4), circling 20 out from the
 *   spot at 4 to 40 high, each wandering on angles that drift on their own. Motes high above the ground fade.
 * - Everything follows its spot and lasts as long as the map's effects do; the master's colour channels,
 *   when it has them, replace the colours and the blend.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables, and the random numbers come from the client's rand(), in the client's order.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, sine } from './MapTorch.js';

const f = Math.fround;

/** every triangle's source blend (D3DBLEND_SRCALPHA); its destination adds (one) or covers (inverse source alpha) */
const SOURCE_BLEND = 5;
const ADD = 2;
const COVER = 6;
/** the most triangles the client's primitive keeps */
const MOST_TRIANGLES = 510;

/** the circles' textures (마법진 is written in the client's code page) */
const MJIN = 'effect\\mjin.tga';
const MJIN2 = 'effect\\mjin2.tga';
const GLOW = 'effect\\glow04.bmp';
const GLOW_BLACK = 'effect\\glow04_bk.bmp';
const circleTexture = (set, layer) => `effect\\\xb8\xb6\xb9\xfd\xc1\xf8${set}-${layer}.bmp`;
const SPARKLE = 'effect\\pikapika2.bmp';
const RING = 'effect\\ring_blue.tga';
const DUST = 'effect\\mpa3.tga';

/**
 * The kinds of circle the client's Map_MagicZone knows: 0 and 1 (the two of EF_MAP_MAGICZONE), 2 and 3 (of
 * EF_MAP_MAGICZONE2), 4 and 14 (EF_MAP_MAGICZONE3 and 4, 14 turning back), and 5 (EF_GLOW4)
 */
const BACKWARD = 14;

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a point turned about the x axis, then the y axis (to face a camera) */
function turn(point, aboutX, aboutY) {
	const { y, z } = point;
	point.z = f(f(z * cosine(aboutX)) - f(y * sine(aboutX)));
	point.y = f(f(y * cosine(aboutX)) + f(z * sine(aboutX)));
	const { x, z: turned } = point;
	point.x = f(f(x * cosine(aboutY)) - f(turned * sine(aboutY)));
	point.z = f(f(turned * cosine(aboutY)) + f(x * sine(aboutY)));
}

/** the client's ClampedRandom: a random number below range */
function randomBelow(range) {
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** the client's SafeRandom: none drawn for a range of 0 */
function safeRandom(range) {
	return range === 0 ? 0 : randomBelow(range);
}

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/** a camera's turns a square faces (360 - yaw, and 90 - pitch) */
function facing() {
	const camera = rt.g_modeMgr.GetGameMode().camera.camera;
	const aboutY = toInt16(360 - toInt16(camera.yaw));
	let aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
	if (aboutX >= 360) {
		aboutX = toInt16(aboutX - 360);
	}
	return { aboutX, aboutY };
}

/** a primitive that submits quads: two triangles each, from triangles it keeps for the frame */
class QuadPrimitive extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.triangles = Array.from({ length: MOST_TRIANGLES + 1 }, () => makeStruct('RenderTriangle'));
		this.submitted = 0;
	}

	/** whether it draws this frame (and starts its frame's triangles) */
	shows() {
		this.submitted = 0;
		return rt.g_session.IsEffectRenderEnabled() && this.IsPartyVisible();
	}

	/**
	 * A quad around the primitive, its corners going round (the first two at the bottom of the texture), in
	 * a colour the master's colour channels may replace, as is its destination blend
	 *
	 * @param {Array} corners four vec3, from the primitive
	 * @param {number} alpha
	 * @param {Array} rgb its own colour
	 * @param {number} destinationBlend its own
	 * @param {number} left of the texture (u)
	 * @param {number} right of the texture (u)
	 * @param {number} bottom of the texture (v; its top is 0)
	 */
	quad(corners, alpha, rgb, destinationBlend, left = 0, right = 1, bottom = 1) {
		if (this.submitted >= MOST_TRIANGLES) {
			return;
		}
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = rgb.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const color = (alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const blend = (channels[3] !== -1 ? channels[3] : destinationBlend) >>> 0;
		const view = cameraView();
		const position = this.render.position;
		const [p1, p2, p3, p4] = corners.map(point =>
			vec3(f(point.x + position.x), f(point.y + position.y), f(point.z + position.z))
		);
		this.submit(
			[
				corner(p1, view, color, left, bottom),
				corner(p2, view, color, right, bottom),
				corner(p3, view, color, right, 0)
			],
			blend
		);
		this.submit(
			[
				corner(p4, view, color, left, 0),
				corner(p3, view, color, right, 0),
				corner(p1, view, color, left, bottom)
			],
			blend
		);
	}

	submit(vertices, destinationBlend) {
		const triangle = this.triangles[this.submitted];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destinationBlend;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, FLAGS);
			this.submitted += 1;
		}
	}
}

/**
 * A square lying on the ground, centred on the spot (the client's RenderSizedSquare, for one slot): its
 * corners a quarter turn apart from an angle, swollen by its swell (the sine of an angle, plus one, a tenth
 * of its size)
 */
function lyingSquare(distance, angle, swell, height) {
	const rx = f(f(distance * 0.10000000149011612) * f(sine(swell) + 1));
	// in double precision, as the client's
	const radius = distance * 0.8 + rx;
	const corners = [];
	for (let step = 0; step < 4; step++) {
		if (step) {
			angle += 90;
			if (angle >= 360) {
				angle -= 360;
			}
		}
		corners.push(vec3(f(cosine(angle) * radius), height, f(sine(angle) * radius)));
	}
	return corners;
}

/** a circle: a texture lying on the ground, turning */
export class MagicCircle extends QuadPrimitive {
	constructor() {
		super();
		this.kind = 0;
		this.distance = 30;
		this.angle = 0;
		this.alpha = 200;
		this.height = -0.5;
		this.color = [255, 255, 255];
		this.destinationBlend = COVER;
	}

	/**
	 * @param {string} name its texture
	 * @param {number} kind of circle (see BACKWARD)
	 * @param {number} size the record's first parameter
	 */
	light(name, kind, size) {
		this.texture = rt.g_texMgr.Load(name, 0, 0, 1, 0);
		this.kind = kind;
		const blue = kind === 4 || kind === BACKWARD;
		if (kind === 2 || kind === 3) {
			this.distance = 40;
		} else if (blue) {
			this.distance = size <= 0 ? 40 : size;
		} else {
			this.distance = 30;
		}
		if (blue || kind === 5) {
			this.alpha = 250;
		} else if (kind === 0 || kind === 2) {
			this.alpha = 200;
		} else {
			// the faint one, turning from just short of a round
			this.angle = 358;
			this.alpha = 50;
			this.height = -0.4000000059604645;
		}
		if (blue) {
			this.color = [55, 55, 255];
			this.destinationBlend = ADD;
		} else if (kind === 5) {
			this.color = [105, 225, 105];
			this.destinationBlend = ADD;
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (this.kind === BACKWARD) {
			this.angle = toInt16(this.angle - 1);
			if (this.angle < 0) {
				this.angle = toInt16(this.angle + 360);
			}
		} else {
			this.angle = toInt16(this.angle + 1);
			if (this.angle >= 360) {
				this.angle = toInt16(this.angle - 360);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!this.shows()) {
			return;
		}
		const corners = lyingSquare(this.distance, this.angle, 0, this.height);
		this.quad(corners, this.alpha, this.color, this.destinationBlend);
	}
}

/** the sparkle of EF_MAP_MAGICZONE: two swelling squares lying on the ground */
export class MagicSparkle extends QuadPrimitive {
	constructor() {
		super();
		/** where each square is in its swell, in degrees */
		this.swells = [0, 180];
	}

	light() {
		this.texture = rt.g_texMgr.Load(SPARKLE, 0, 0, 1, 0);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.swells = this.swells.map(swell => {
			const next = toInt16(swell + 3);
			return next >= 360 ? toInt16(next - 360) : next;
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!this.shows()) {
			return;
		}
		this.swells.forEach((swell, index) => {
			this.quad(lyingSquare(46, index * 23, swell, -1), 25, [255, 255, 255], ADD);
		});
	}
}

/** the rings of EF_MAP_MAGICZONE: their size, how high they rise, how they lean and where they start */
const RINGS = [
	{ distance: 12.899999618530273, rise: 15, lean: 55, angle: 0 },
	{ distance: 13.100000381469727, rise: 13, lean: 50, angle: 90 },
	{ distance: 13.300000190734863, rise: 11, lean: 45, angle: 180 }
];
const RING_ALPHA = 50;
/** a ring is seven eighths of a circle, in 21 panels */
const RING_ARC = 315;
const PANELS = 21;
const RING_STEP = toInt(RING_ARC / 20);
/** the ticks a ring takes to rise, and the ticks it fades out over */
const RISING = 90;
const FADING = 40;
const FADE = 5;

/** the rings */
export class MagicRings extends QuadPrimitive {
	constructor() {
		super();
		this.rings = [];
	}

	light() {
		this.texture = rt.g_texMgr.Load(RING, 0, 0, 1, 0);
		this.rings = RINGS.map(ring => ({
			...ring,
			ticks: 0,
			alpha: RING_ALPHA,
			heights: new Array(PANELS).fill(0),
			risen: new Array(PANELS).fill(false)
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.rings.forEach((ring, index) => {
			ring.ticks += 1;
			ring.angle = toInt16(ring.angle + index + 3);
			if (ring.angle >= 360) {
				ring.angle = toInt16(ring.angle - 360);
			}
			if (ring.ticks >= this.state.duration - FADING) {
				ring.alpha = Math.max(0, toInt16(ring.alpha - FADE));
			}
			// each edge rises along a sine over the ring, to its height over the first ticks
			for (let edge = 0; edge < PANELS; edge++) {
				if (ring.risen[edge]) {
					continue;
				}
				const highest = f(ring.rise * sine(edge * 9));
				if (ring.ticks <= RISING) {
					ring.heights[edge] = f(highest * sine(ring.ticks));
				}
				if (ring.heights[edge] > highest) {
					ring.heights[edge] = highest;
					ring.risen[edge] = true;
				}
				if (ring.heights[edge] < 0) {
					ring.heights[edge] = 0;
				}
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!this.shows()) {
			return;
		}
		for (const ring of this.rings) {
			let lastBottom = null;
			let lastTop = null;
			let edge = 0;
			for (let along = 0; along <= RING_ARC; along += RING_STEP) {
				const angle = (along + ring.angle) % 360;
				const cs = cosine(angle);
				const sn = sine(angle);
				const bottom = vec3(f(cs * ring.distance), 0, f(sn * ring.distance));
				const out = f(cosine(ring.lean) * ring.heights[edge]);
				const up = f(sine(ring.lean) * ring.heights[edge]);
				const top = vec3(f(bottom.x + f(cs * out)), -up, f(bottom.z + f(sn * out)));
				if (edge > 0) {
					const panel = edge - 1;
					const left = panel === 0 ? 0 : f(panel / 21);
					const right = f((panel + 1) / 21);
					this.quad([lastBottom, bottom, top, lastTop], ring.alpha, [255, 255, 255], COVER, left, right, 1);
				}
				edge = Math.min(edge + 1, PANELS - 1);
				lastBottom = bottom;
				lastTop = top;
			}
		}
	}
}

/**
 * A group's four motes, in the client's order (its vectors 2, 0, 3 and 1): whether each wanders back along x
 * and along z
 */
const MOTES = [
	{ backX: false, backZ: false },
	{ backX: true, backZ: true },
	{ backX: false, backZ: true },
	{ backX: true, backZ: false }
];
const ORBIT = 20;
const WANDER = 2.5;
const MOTE_ALPHA = 130;
const GREEN_MOTE_ALPHA = 150;
const GREEN = [155, 255, 155];
/** below this the motes fade, four steps of alpha for each unit up */
const FADE_FROM = -1;
const FADE_PER_UNIT = 4;

/** the dust: four groups of four motes circling the spot */
export class MagicDust extends QuadPrimitive {
	constructor() {
		super();
		this.groups = [];
		this.green = false;
		this.aboutX = 0;
		this.aboutY = 0;
	}

	/**
	 * @param {number} rise the motes' height, half of it
	 * @param {boolean} green EF_GLOW4's
	 */
	light(rise, green) {
		this.texture = rt.g_texMgr.Load(DUST, 0, 0, 1, 0);
		this.green = green;
		const height = -Math.imul(rise, 2);
		this.groups = [0, 1, 2, 3].map(() => {
			// two pairs of wandering angles (each drifting toward the next), then each mote's place on its orbit
			const angles = Array.from({ length: 8 }, () => randomBelow(360));
			return { angles, motes: MOTES.map(() => vec3(0, height, 0)) };
		});
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ aboutX: this.aboutX, aboutY: this.aboutY } = facing());
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		for (const { angles, motes } of this.groups) {
			for (let axis = 0; axis < 4; axis += 2) {
				if (angles[axis + 1] > angles[axis]) {
					angles[axis] = f(angles[axis] + 1);
					if (angles[axis] > 359) {
						angles[axis] = 359;
					}
					if (angles[axis] > angles[axis + 1]) {
						angles[axis + 1] = safeRandom(toInt(angles[axis]));
					}
				} else {
					angles[axis] = f(angles[axis] - 1);
					if (angles[axis] < 0) {
						angles[axis] = 0;
					}
					if (angles[axis] <= angles[axis + 1]) {
						angles[axis + 1] = 359 - safeRandom(toInt(angles[axis]));
					}
				}
			}
			for (let index = 4; index < 8; index++) {
				angles[index] = f(angles[index] - 1);
				if (angles[index] < 0) {
					angles[index] = f(angles[index] + 360);
				}
			}
			motes.forEach((mote, index) => {
				const around = toInt(angles[4 + index]);
				mote.x = f(sine(around) * ORBIT);
				mote.z = f(cosine(around) * ORBIT);
			});
			const wanderX = f(WANDER * sine(toInt(angles[0])));
			const wanderZ = f(WANDER * sine(toInt(angles[2])));
			motes.forEach((mote, index) => {
				if (mote.y < 0) {
					mote.x = MOTES[index].backX ? f(mote.x - wanderX) : f(mote.x + wanderX);
					mote.z = MOTES[index].backZ ? f(mote.z - wanderZ) : f(mote.z + wanderZ);
				}
			});
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!this.shows()) {
			return;
		}
		const color = this.green ? GREEN : [255, 255, 255];
		for (const { motes } of this.groups) {
			// a square one across from its centre to a corner, facing the camera
			const square = [45, 135, 225, 315].map(degrees => {
				const point = vec3(f(cosine(degrees)), 0, f(sine(degrees)));
				turn(point, this.aboutX, this.aboutY);
				return point;
			});
			for (const mote of motes) {
				const corners = square.map(point =>
					vec3(f(point.x + mote.x), f(point.y + mote.y), f(point.z + mote.z))
				);
				const y = corners[0].y;
				let alpha = this.green ? GREEN_MOTE_ALPHA : MOTE_ALPHA;
				if (FADE_FROM > y) {
					alpha = toInt(f(f(f(y + 1) * FADE_PER_UNIT) + MOTE_ALPHA));
				}
				if (alpha < 0) {
					alpha = 0;
				}
				if (y <= 0) {
					this.quad(corners, toInt16(alpha), color, ADD);
				}
			}
		}
	}
}

/** the circles each id lays, and what else it has */
const ZONES = new Map([
	[
		EF.EF_MAP_MAGICZONE,
		{
			circles: [
				[MJIN2, 0],
				[MJIN, 1]
			],
			sparkle: true,
			rings: true
		}
	],
	[
		EF.EF_MAP_MAGICZONE2,
		{
			circles: [
				[MJIN2, 2],
				[MJIN, 3]
			],
			dust: false
		}
	],
	[
		EF.EF_MAP_MAGICZONE3,
		{
			circles: [
				[circleTexture(1, 1), 4],
				[circleTexture(1, 2), BACKWARD],
				[circleTexture(1, 3), 4]
			]
		}
	],
	[
		EF.EF_MAP_MAGICZONE4,
		{
			circles: [
				[circleTexture(2, 1), 4],
				[circleTexture(2, 2), BACKWARD],
				[circleTexture(2, 3), 4]
			]
		}
	],
	[EF.EF_GLOW4, { circles: [[GLOW, 5]], dust: true }],
	// (its colour channels, from the message it sends itself)
	[EF.EF_GLOW_BLACK, { circles: [[GLOW_BLACK, 5]], dust: true, channels: [255, 115, 0] }]
]);

/** the spot: lays its circles and the rest on its first tick, and keeps them where the spot is */
export class MapMagicZone extends MapTorch {
	light() {
		const zone = ZONES.get(this.state.type);
		const launch = (type, Class) => {
			const primitive = this.LaunchEffectPrim(type, vec3(), Class);
			primitive.state.renderFlag = FLAGS;
			primitive.state.duration = this.state.duration;
			return primitive;
		};
		if (zone.channels) {
			this.state.colorChannels.splice(0, 3, ...zone.channels);
		}
		for (const [name, kind] of zone.circles) {
			launch(PP.PP_MAPMAGICZONE, MagicCircle).light(name, kind, this.state.param[0]);
		}
		if (zone.sparkle) {
			launch(PP.PP_3DAURA, MagicSparkle).light();
		}
		if (zone.rings) {
			launch(PP.PP_3DCASTING, MagicRings).light();
		}
		if (zone.dust !== undefined) {
			// ten heights, from 4 up to 40
			for (let rise = 2; rise < 21; rise += 2) {
				launch(PP.PP_MAPPARTICLE, MagicDust).light(rise, zone.dust);
			}
		}
	}
}

for (const id of ZONES.keys()) {
	registerRagEffect(id, MapMagicZone);
}
