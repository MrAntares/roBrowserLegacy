/**
 * Renderer/Effects/Rag/StormKick.js
 *
 * A whirlwind round a character: the Storm Kicks (EF_STORMKICK, EF_STORMKICK1, 2, 3, 6 and 7: a spinning stack of
 * rings over two bursts of cloud), two bursts on their own (EF_PORTAL4, EF_PORTAL5) and the wind's arcs (EF_WIND), 9
 * ids (CRagEffect's TexturedMark, its PP_STORMKICK primitive moved by PrimSpinFade and drawn by RenderStackedRings;
 * and Cloud11Burst and HealCloudRings, their PP_WIND moved by PrimWind and drawn by RenderRiseArc).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/StormKickDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and
 * what it does to the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn:
 * - the rings: ten squares of effect\storm2.tga stacked from 50 up to 5 up, each a little smaller and turned 45
 *   degrees on from the one under it, all turning 3 to 5 degrees a tick; they brighten for 40 ticks and from the
 *   61st fade (EF_STORMKICK7's never do), tinted by the kick;
 * - a burst: four arcs of effect\cloud11.tga round the character, each a band of 21 strips rising outwards, at four
 *   heights, turning 5 degrees a tick and opening 3 degrees a tick (to 180 degrees; the portals' to 120) while they
 *   spread and brighten, then fade;
 * - the wind's: four arcs of it 8 up, 3 to 3.6 out and 3 to 1.5 high, 90 to 30 degrees wide, turning 5 degrees a tick
 *   and opening 3 (to 120), blue, brightening 10 a tick for 11 ticks and staying (fading only after 1400 ticks).
 * The kicks spin their character (EF_STORMKICK, EF_STORMKICK1) and the portals tint theirs.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/**
 * the rings' kinds: [alpha divided by, colour, blend] for each time they are drawn; whether they never fade; and
 * their shape, if not the stack's (SHAPE)
 */
const MARKS = {
	0: { draws: [[1, [50, 50, 255], ADDED]] },
	1: { draws: [[1, [164, 136, 55], BLENDED]] },
	2: { draws: [[1, [155, 255, 155], BLENDED]], stays: true },
	3: { draws: [[1, [130, 130, 255], BLENDED]] },
	6: { draws: [[1, [255, 255, 255], BLENDED]] },
	// (EF_CLEARTIME's, for RisingOrbs: a faint one)
	8: { draws: [[10, [225, 225, 255], BLENDED]] },
	// (GThunder.js': a tall, narrow column of 14, that fades only from its 121st tick)
	10: {
		draws: [[1, [125, 125, 255], ADDED]],
		shape: { count: 14, top: 70, radius: 14, narrowing: 0, fadesAfter: 120 }
	},
	11: {
		draws: [
			[3, [255, 255, 255], BLENDED],
			[1, [255, 55, 55], ADDED]
		]
	}
};

/**
 * the stack: so many rings, the first so far up and out, each 5 lower and narrower by (2.2 less a fifth of its place)
 * times its narrowing; fading from the tick after fadesAfter
 */
const SHAPE = { count: 10, top: 50, radius: 40, narrowing: 2, fadesAfter: 60 };

/** the bursts' kinds: each arc's height and reach, how it opens and fades (wide), and its colour */
const PORTAL_ARCS = [
	[30, 0, 9, 1.5, 1.5],
	[30, 90, 7.5, 1.5, 3.5],
	[30, 180, 6, 1.5, 5.5],
	[30, 270, 4.5, 1.5, 7.5]
];

const BURSTS = {
	0: { height: i => f(f(i * 2) + 5), reach: () => f(f(random(101) * f(0.03)) + 4.5) },
	1: { height: i => f(f(i * 2) + 3), reach: () => f(f(random(101) * f(0.01)) + 2.5), color: [255, 255, 170] },
	2: { height: i => f(48 - f(i * 5)), reach: i => f(14 - f(i * 2)), wide: true },
	3: { height: i => f(28 - f(i * 5)), reach: i => f(6 - i), wide: true },
	// the wind's: four still blue arcs 8 up, each [how wide, turned, how far out, how high]
	wind: {
		arcs: [
			[90, 0, 3, 3],
			[70, 10, 3.2, 2.5],
			[50, 20, 3.4, 2],
			[30, 30, 3.6, 1.5]
		],
		still: true,
		color: [100, 100, 255]
	},
	// the portals' (VioletRingCloud): four still arcs 30 wide a quarter turn apart, each [how wide, turned, how far
	// out, how high, how far up], blue (EF_PORTAL2) or pink (EF_PORTAL3)
	portal: { arcs: PORTAL_ARCS, still: true, color: [100, 100, 255] },
	portal3: { arcs: PORTAL_ARCS, still: true, color: [255, 89, 182] }
};

/** two triangles of a picture (the client's RenderTeiRect), corners and their u and v given */
function quad(primitive, corners, alpha, color, blend, out) {
	const channels = primitive.state.master.state.colorChannels;
	const [red, green, blue] = color.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
	const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
	const at = primitive.render.position;
	const vertex = index => {
		const [point, u, v] = corners[index];
		const result = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)), out.view, result);
		result.diffuse = argb;
		result.u = u;
		result.v = v;
		return result;
	};
	submit(primitive, [vertex(0), vertex(1), vertex(2)], destination, out);
	submit(primitive, [vertex(3), vertex(2), vertex(0)], destination, out);
}

/** the client fills its triangles in turn, moving on only past one it submits */
function submit(primitive, vertices, destination, out) {
	const triangle = primitive.triangles[out.count];
	triangle.vertices = vertices;
	triangle.texture = primitive.texture;
	triangle.sourceBlend = SOURCE_BLEND;
	triangle.destinationBlend = destination;
	if (triangle.Visible()) {
		rt.g_renderer.SubmitTriangle(triangle, toUint16(primitive.state.renderFlag));
		out.count += 1;
	}
}

/** the stack of rings */
export class Rings extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = MARKS[0];
		this.process = 0;
		this.alpha = 0;
		this.turn = 0;
		this.triangles = Array.from({ length: 40 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} number its kind, of MARKS */
	mark(number) {
		this.texture = rt.g_texMgr.Load('effect\\storm2.tga', 0, 0, 1, 0);
		this.kind = MARKS[number];
		this.turn = random(360);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.process += 1;
		this.turn += random(3) + 3;
		if (this.turn >= 360) {
			this.turn -= 360;
		}
		if (!this.kind.stays && this.process > (this.kind.shape || SHAPE).fadesAfter) {
			this.alpha -= 1;
		}
		if (this.process <= 40) {
			this.alpha += 1;
		}
		this.alpha = Math.max(0, this.alpha);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const shape = this.kind.shape || SHAPE;
		let y = -shape.top;
		let radius = shape.radius;
		for (let ring = 0; ring < shape.count; ring++) {
			if (ring > 0) {
				y = f(y + 5);
				radius = f(radius - f(f(f(2.2) - f(ring * f(0.2))) * shape.narrowing));
			}
			let angle = this.turn + 45 * ring;
			while (angle >= 360) {
				angle -= 360;
			}
			// a square, its first edge a little lower
			const corners = [0, 1, 2, 3].map(quarter => {
				const at = (angle + 90 * quarter) % 360;
				return vec3(f(radius * cosine(at)), quarter < 2 ? f(y - 1) : y, f(radius * sine(at)));
			});
			const [one, two, three, four] = corners;
			for (const [divisor, color, blend] of this.kind.draws) {
				const alpha = divisor === 1 ? this.alpha : toInt(this.alpha / divisor);
				quad(
					this,
					[
						[one, 0, 1],
						[two, 1, 1],
						[three, 1, 0],
						[four, 0, 0]
					],
					alpha,
					color,
					blend,
					out
				);
			}
		}
	}
}

/** a burst of four rising arcs */
export class Burst extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = BURSTS[0];
		this.arcs = [];
		this.triangles = Array.from({ length: 4 * 41 * 2 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number|string} number its kind, of BURSTS */
	burst(number) {
		this.texture = rt.g_texMgr.Load('effect\\cloud11.tga', 0, 0, 1, 0);
		const kind = BURSTS[number];
		this.kind = kind;
		if (kind.arcs) {
			this.arcs = kind.arcs.map(([open, turn, reach, length, height = 8]) => ({
				process: 0,
				open,
				height,
				turn,
				alpha: 0,
				reach: f(reach),
				rise: 90,
				length: f(length)
			}));
			return;
		}
		this.arcs = [0, 1, 2, 3].map(index => {
			const reach = kind.reach(index);
			return {
				process: 0,
				open: 30,
				height: kind.height(index),
				turn: index * 90,
				alpha: 0,
				reach,
				rise: random(21) + 80,
				length: 1
			};
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const wide = this.kind.wide;
		for (const arc of this.arcs) {
			arc.process += 1;
			arc.turn += 5;
			if (arc.turn >= 360) {
				arc.turn -= 360;
			}
			arc.open = Math.min(arc.open + 3, wide ? 180 : 120);
			if (wide) {
				if (arc.process > 50) {
					arc.alpha = Math.max(0, arc.alpha - 1);
				}
				if (arc.process > 12) {
					arc.reach = f(arc.reach + f(0.1));
				}
			} else if (!this.kind.still && arc.process > 20) {
				arc.alpha = Math.max(0, arc.alpha - 2);
				arc.reach = f(arc.reach + f(0.1));
			}
			if (arc.process > 1400) {
				arc.alpha = Math.max(0, arc.alpha - 3);
			}
			if (arc.process < 12) {
				arc.alpha = wide ? arc.alpha + 1 : Math.min(250, arc.alpha + 10);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const color = this.kind.color || [255, 255, 255];
		for (const arc of this.arcs) {
			// drawn even before it shows (at an alpha of 0), as the client does
			const step = toInt(arc.open / 21);
			const outX = f(cosine(arc.rise) * arc.length);
			const up = f(sine(arc.rise) * arc.length);
			let last = null;
			let strip = 0;
			for (let offset = 0; offset < arc.open; offset += step) {
				const angle = (arc.turn + offset) % 360;
				const low = vec3(f(cosine(angle) * arc.reach), -arc.height, f(sine(angle) * arc.reach));
				const high = vec3(
					f(low.x + f(cosine(angle) * outX)),
					-f(up + arc.height),
					f(low.z + f(sine(angle) * outX))
				);
				if (strip > 0) {
					// the strip's slice of the picture (the last one stretched over the rest of the arc)
					const part = strip - 1;
					const left = part === 0 ? 0 : f(part / 21);
					const right = f((part + 1) / 21);
					quad(
						this,
						[
							[last.low, left, 1],
							[low, right, 1],
							[high, right, 0],
							[last.high, left, 0]
						],
						arc.alpha,
						color,
						ADDED,
						out
					);
				}
				strip = Math.min(strip + 1, 20);
				last = { low, high };
			}
		}
	}
}

/**
 * Each id: its sound ([tick, wave]), its rings' kind, its bursts' kinds, how its character spins ([degrees a tick, up
 * to which tick]) and is tinted ([from, to, colour])
 */
export const STORM_KICKS = new Map([
	[
		EF.EF_STORMKICK,
		{
			sound: [5, 'effect\\T_\xc8\xb8\xbf\xc0\xb8\xae\xc2\xf7\xb1\xe2.wav'],
			mark: 0,
			bursts: [2, 3],
			spin: [30, 47]
		}
	],
	[EF.EF_STORMKICK1, { mark: 1, bursts: [2, 3], spin: [14, 50] }],
	[EF.EF_STORMKICK2, { sound: [5, 'ice_titan_attack.wav'], mark: 6, bursts: [2, 3] }],
	[EF.EF_STORMKICK3, { mark: 3, bursts: [2, 3] }],
	[EF.EF_STORMKICK6, { sound: [0, 'effect\\REVERBERATION.wav'], mark: 11, bursts: [2, 3] }],
	[EF.EF_STORMKICK7, { mark: 2, bursts: [2, 3] }],
	[
		EF.EF_PORTAL4,
		{ bursts: [0], sound: [0, 'effect\\\xc0\xa9\xb5\xe5\xbf\xf6\xc5\xa9.wav'], tint: [5, 25, [220, 250, 220]] }
	],
	[EF.EF_PORTAL5, { bursts: [1], tint: [5, 65, [250, 250, 200]] }],
	[EF.EF_WIND, { bursts: ['wind'], sound: [0, '_heal_effect.wav'] }]
]);

/** the master: follows its character, puts its rings and bursts on at its start, sounds, spins and tints */
export class StormKickEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		const kick = STORM_KICKS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (tick === 0) {
			if (kick.mark !== undefined) {
				this.launch(PP.PP_STORMKICK, Rings).mark(kick.mark);
			}
			for (const number of kick.bursts) {
				this.launch(PP.PP_WIND, Burst).burst(number);
			}
		}
		if (kick.sound && tick === kick.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const wave = kick.sound[1];
			rt.g_soundMgr.PlayWave(wave, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (kick.spin && tick <= kick.spin[1]) {
			actor.render.angle = f(actor.render.angle + kick.spin[0]);
			if (actor.render.angle > 360) {
				actor.render.angle = f(actor.render.angle - 360);
			}
		}
		if (kick.tint && tick >= kick.tint[0] && tick <= kick.tint[1]) {
			if ((actor.render.flags & 1) === 0) {
				actor.render.flags = (actor.render.flags + 1) >>> 0;
			}
			actor.SetColor(-1, ...kick.tint[2]);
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

for (const id of STORM_KICKS.keys()) {
	registerRagEffect(id, StormKickEffect);
}
