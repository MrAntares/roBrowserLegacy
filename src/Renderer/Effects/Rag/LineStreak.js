/**
 * Renderer/Effects/Rag/LineStreak.js
 *
 * Streaks of light racing along the ground past a caster, towards where it strikes: Acid Demonstration's
 * (EF_CHEMICAL2DASH3, EF_CHEMICAL2DASH4), Gate of Hell's (EF_NEW_GATEOFHELL), Cross Impact's (EF_NEW_CROSSIMPACT_HIT,
 * EF_ABC_CROSSIMPACT_LINE) and Chasing Break's (EF_ABC_CHASING_LINE) (CRagEffect's LineStreakTextured), and the
 * chemical ones' (EF_CHEMICAL3, EF_CHEMICAL4, EF_CHEMICAL2DASH, EF_CHEMICAL2DASH2; LineStreakLayered), EF_CHEMICAL3S
 * (LineStreakKind: dark blue, on top) and Triple Attack's (EF_NEW_TRIPLEATTACK; LineStreak: the blue ones' sizes on
 * line3y), and the Druid's swirls (EF_CRUEL_BITE_LINE, EF_QUILL_SPEAR_LINE; TexturedSwirl): 14 ids, their
 * PP_CHEMICAL3 primitive moved by PrimChemical3 and drawn by RenderGroundBar.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LineStreakDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on its first tick the effect sends out bundles of 4 streaks (8 or so bundles), each streak a strip of
 * the picture 6 above the ground, running the way from the caster to the effect's target, off to one side of the
 * caster (15 to 25 out, one side or the other by bundle). A streak is 40 to 70 long and half a unit or so wide; it
 * slides along a 200 long track centred on the caster, faster and faster, wrapping round. It brightens 20 a tick
 * for 10 ticks and from tick 21 fades 2 a tick. Acid Demonstration's and Gate of Hell's are lit (blended) in
 * yellowish whites; Cross Impact's and Chasing Break's are drawn on top of everything, flashed, in reds or purples.
 * Some of the pictures are the client's "mineffect" ones when that option is on.
 *
 * The layered streaks are of line3 (blue, 20 to 50 long, keeping their first speed, brightening 12 a tick and fading 4)
 * or line3y (yellowish as above, or green, 30 to 60 long). EF_CHEMICAL4 sounds on its 28th tick; EF_CHEMICAL2DASH
 * and EF_CHEMICAL2DASH2 shake the screen on their 44th (the first sounding then too) and light the caster yellow from
 * their 20th tick to their 100th.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers, per streak: its side offset, where on its track it starts, its width, its length, its
 * colour, its first speed (and, for the red and purple ones, their colour again).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalY >= 0 ? angle : 360 - angle;
		}
	}
	return 180;
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;
/** how high above the ground */
const HEIGHT = -6;
/** a track's half length */
const HALF = 100;

/** the colours, by the client's number for them; the lit ones (up to 22, and from 125) blended, the others drawn on top */
const COLORS = {
	0: [225, 225, 255],
	1: [205, 205, 255],
	2: [185, 185, 255],
	10: [255, 255, 225],
	11: [255, 255, 205],
	12: [255, 255, 185],
	20: [225, 255, 225],
	21: [205, 255, 205],
	22: [185, 255, 185],
	30: [105, 105, 255],
	31: [65, 65, 255],
	32: [25, 25, 255],
	33: [103, 33, 177],
	34: [66, 1, 104],
	35: [178, 136, 236],
	36: [241, 225, 178],
	37: [202, 77, 65],
	38: [148, 79, 73],
	125: [255, 255, 255],
	126: [215, 215, 215],
	127: [185, 185, 185]
};

/** a point so far along a heading from the caster, backwards for a negative length, as the client takes it */
function along(angle, length) {
	if (length < HALF) {
		const opposite = angle < 180 ? angle + 180 : angle - 180;
		const reach = f(HALF - length);
		return [f(reach * cosine(opposite)), f(reach * sine(opposite))];
	}
	const reach = f(length - HALF);
	return [f(reach * cosine(angle)), f(reach * sine(angle))];
}

/** a bundle of 4 streaks */
export class Streaks extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.streaks = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} kind the client's: 10, 20 or 30 (on one side of the caster) and 11, 21 or 31 (the other)
	 * @param {number} angle their heading
	 */
	send(texture, kind, angle) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.streaks = Array.from({ length: 4 }, () => {
			const offset = kind % 10 === 0 ? f(-15 - random(11)) : f(random(11) + 15);
			const position = random(200);
			const width = f(f(random(6) * f(0.1)) + 0.5);
			const length = f(random(31) + 40);
			let color = random(3) + 10;
			const speed = f(f(random(11) * f(0.1)) + 1);
			if (kind >= 20 && kind < 30) {
				color = random(3) + 33;
			} else if (kind >= 30 && kind < 40) {
				color = random(3) + 36;
			}
			return { offset, position, width, length, color, speed, angle, process: 0, alpha: 0 };
		});
	}

	/**
	 * the layered streaks (the client's LineStreakLayered): their own sizes, speeds and colours by kind, and the
	 * picture line3 (or, from kind 10, line3y)
	 * @param {number} kind the client's: 0, 10 or 20 (on one side of the caster) and 1, 11 or 21 (the other)
	 * @param {number} angle their heading
	 * @param {object} [how] picture: another picture; shade: added to their colours' numbers (30: the dark blues
	 *   drawn on top)
	 */
	sendLayered(kind, angle, { picture, shade = 0 } = {}) {
		this.texture = rt.g_texMgr.Load(picture || (kind < 10 ? LINE : LINE_YELLOW), 0, 0, 1, 0);
		const layer = LAYERS[Math.min(2, Math.floor(kind / 10))];
		this.streaks = Array.from({ length: 4 }, () => {
			const offset = kind % 10 === 0 ? f(-15 - random(11)) : f(random(11) + 15);
			const position = random(200);
			const width = f(f(random(layer.widths) * f(0.1)) + layer.width);
			const length = f(random(31) + layer.length);
			const color = random(3) + layer.color + shade;
			const speed = f(f(random(layer.speeds) * f(0.1)) + layer.speed);
			return { offset, position, width, length, color, speed, angle, process: 0, alpha: 0 };
		});
	}

	/**
	 * the swirling streaks (the client's TexturedSwirl): white to grey, their numbers drawn in their own order
	 * @param {string} picture
	 * @param {number} clockwise 1 on one side of the caster, 0 on the other
	 * @param {number} angle their heading
	 */
	sendSwirl(picture, clockwise, angle) {
		this.texture = rt.g_texMgr.Load(picture, 0, 0, 1, 0);
		const side = clockwise * 2 - 1;
		this.streaks = Array.from({ length: 4 }, () => {
			const width = f(f(random(6) * f(0.1)) + 0.5);
			const color = random(3) + 125;
			const offset = f(f(random(11) + 15) * side);
			const position = random(200);
			const length = f(random(31) + 40);
			const speed = f(f(random(11) * f(0.1)) + 1);
			return { offset, position, width, length, color, speed, angle, process: 0, alpha: 0 };
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const streak of this.streaks) {
			// the blue ones (colours under 10) brighten and fade faster, and keep their speed
			const blue = streak.color < 10;
			streak.process += 1;
			if (streak.process <= 10) {
				streak.alpha = toInt16(streak.alpha + (blue ? 12 : 20));
			}
			if (!blue) {
				streak.speed = f(streak.speed + f(0.05));
			}
			streak.position = f(streak.position + streak.speed);
			if (streak.position >= 200) {
				streak.position = f(streak.position - 200);
			}
			if (streak.process > 20) {
				streak.alpha = Math.max(0, toInt16(streak.alpha - (blue ? 4 : 2)));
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
		for (const streak of this.streaks) {
			if (streak.alpha > 0) {
				this.strip(streak, out);
			}
		}
	}

	/** a streak: a strip so wide, across its heading, from its place on the track to so far past it */
	strip(streak, out) {
		const angle = streak.angle;
		const side = angle >= 90 ? angle - 90 : angle + 270;
		const baseX = f(streak.offset * cosine(side));
		const baseZ = f(streak.offset * sine(side));
		const back = angle - 90 < 0 ? angle + 270 : angle - 90;
		const front = angle < 270 ? angle + 90 : angle - 270;
		const farX = f(f(streak.width * cosine(back)) + baseX);
		const farZ = f(f(streak.width * sine(back)) + baseZ);
		const nearX = f(f(streak.width * cosine(front)) + baseX);
		const nearZ = f(f(streak.width * sine(front)) + baseZ);
		const [startX, startZ] = along(angle, streak.position);
		const [endX, endZ] = along(angle, f(streak.position + streak.length));
		const at = this.render.position;
		const point = (x, z) => vec3(f(x + at.x), f(HEIGHT + at.y), f(z + at.z));
		const corners = [
			point(f(nearX + endX), f(nearZ + endZ)),
			point(f(nearX + startX), f(nearZ + startZ)),
			point(f(startX + farX), f(startZ + farZ)),
			point(f(endX + farX), f(endZ + farZ))
		];
		this.quad(corners, streak, out);
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], streak, out) {
		const onTop = streak.color >= 30 && streak.color < 125;
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = COLORS[streak.color].map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? (onTop ? ADDED : BLENDED) : channels[3]) >>> 0;
		const argb = (((((((streak.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			if (onTop) {
				result.z = f(1e-9);
				result.rhw = 1;
			}
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

const LINE = 'effect\\line3.tga';
const LINE_YELLOW = 'effect\\line3y.tga';

/** the layered streaks' kinds by tens: the random width (so many tenths over), length, colour and speed */
const LAYERS = [
	{ widths: 4, width: f(0.3), length: 20, color: 0, speeds: 21, speed: f(1.5) },
	{ widths: 6, width: f(0.5), length: 40, color: 10, speeds: 11, speed: 1 },
	{ widths: 4, width: f(0.4), length: 30, color: 20, speeds: 21, speed: f(1.5) }
];

const CROSS_IMPACT = 'effect\\new_crossimpact\\new_crossimpact_line\\';
const CROSS_IMPACT_MINE = 'effect\\mineffect\\new_crossimpact\\new_crossimpact_line\\';
const CHASING = 'effect\\ABYSS_CHASER\\ABC_CHASING_BREAK\\chasing_line\\';
const CRUEL_BITE = 'effect\\DRUID\\DR_CRUEL_BITE\\';
const QUILL_SPEAR = 'effect\\DRUID\\AT_QUILL_SPEAR\\';

/** a swirl's four rounds of streaks: black and coloured, on both sides; the pictures with "mineffect" on, and off */
function swirls(folder, mine, plain, colored) {
	const black = [`${folder}${mine}\\line_black.tga`, `${folder}${plain}\\line_black.tga`];
	const line = [`${folder}${mine}\\${colored}`, `${folder}${plain}\\${colored}`];
	return [
		[1, black],
		[0, black],
		[1, line],
		[0, line]
	];
}

/**
 * Each id: how many rounds of bundles, and each round's bundles, as [kind, picture] (the pictures with the
 * "mineffect" option on, and off), or the layered kinds; and a sound on a tick, the screen's shake and the caster's
 * glow; the layered ones' picture if not their own, the shade of their colours and their render flags if not 1 | 512
 */
export const LINE_STREAKS = new Map([
	[EF.EF_CHEMICAL3, { rounds: 4, layered: [0, 1] }],
	[EF.EF_CHEMICAL3S, { rounds: 4, layered: [0, 1], shade: 30, flag: 1 | 4 }],
	[EF.EF_CHEMICAL4, { rounds: 4, layered: [20, 21], sound: [28, 'effect\\\xc7\xc7\xbe\xee\xbd\xcc\xbc\xa6.wav'] }],
	[
		EF.EF_CHEMICAL2DASH,
		{
			rounds: 4,
			layered: [10, 11],
			shakes: true,
			glows: true,
			sound: [44, 'effect\\\xbf\xac\xc1\xd6\xba\xd8\xb0\xdd.wav']
		}
	],
	[EF.EF_CHEMICAL2DASH2, { rounds: 4, layered: [10, 11], shakes: true, glows: true }],
	[
		EF.EF_CHEMICAL2DASH3,
		{
			rounds: 4,
			bundles: [
				[10, 'effect\\throw.bmp'],
				[11, 'effect\\throw.bmp']
			]
		}
	],
	[
		EF.EF_CHEMICAL2DASH4,
		{
			rounds: 4,
			bundles: [
				[10, 'effect\\throw.bmp'],
				[11, 'effect\\throw.bmp']
			]
		}
	],
	[
		EF.EF_NEW_GATEOFHELL,
		{
			rounds: 4,
			bundles: [
				[10, ['effect\\mineffect\\new_gateofhell\\line_hell.tga', 'effect\\new_gateofhell\\line_hell.tga']],
				[11, ['effect\\mineffect\\new_gateofhell\\line_hell.tga', 'effect\\new_gateofhell\\line_hell.tga']]
			]
		}
	],
	[EF.EF_NEW_CROSSIMPACT_HIT, { rounds: 2, bundles: crossImpact(10) }],
	[EF.EF_ABC_CROSSIMPACT_LINE, { rounds: 2, bundles: crossImpact(30) }],
	[
		EF.EF_ABC_CHASING_LINE,
		{
			rounds: 2,
			bundles: [
				[20, [`${CHASING}min_line_pitch2.tga`, `${CHASING}line_pitch2.tga`]],
				[21, [`${CHASING}min_line_pitch2.tga`, `${CHASING}line_pitch2.tga`]],
				[20, [`${CHASING}min_line_pur.tga`, `${CHASING}line_pur.tga`]],
				[21, [`${CHASING}min_line_pur.tga`, `${CHASING}line_pur.tga`]]
			]
		}
	],
	[EF.EF_NEW_TRIPLEATTACK, { rounds: 4, layered: [0, 1], picture: LINE_YELLOW }],
	[
		EF.EF_CRUEL_BITE_LINE,
		{ rounds: 2, swirls: swirls(CRUEL_BITE, 'min_cruel_bite_line', 'cruel_bite_line', 'line_red.tga') }
	],
	[
		EF.EF_QUILL_SPEAR_LINE,
		{ rounds: 2, swirls: swirls(QUILL_SPEAR, 'min_quill_spear_line', 'quill_spear_line', 'line_color.tga') }
	]
]);

/** Cross Impact's bundles, of kind and kind + 1 */
function crossImpact(kind) {
	return ['line_pitch.tga', 'line_red.tga'].flatMap(name => [
		[kind, [CROSS_IMPACT_MINE + name, CROSS_IMPACT + name]],
		[kind + 1, [CROSS_IMPACT_MINE + name, CROSS_IMPACT + name]]
	]);
}

/** the master: follows the caster, and sends its bundles on its first tick */
export class LineStreakEffect extends Effect {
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
		const effect = LINE_STREAKS.get(this.state.type);
		if (this.state.stateCnt === 0) {
			const angle = heading(f(this.state.deltaPos.x - position.x), f(this.state.deltaPos.z - position.z));
			for (let round = 0; round < effect.rounds; round++) {
				if (effect.layered) {
					for (const kind of effect.layered) {
						this.launch(effect.flag).sendLayered(kind, angle, effect);
					}
					continue;
				}
				const mine = rt.g_serviceOptions.Get(229);
				if (effect.swirls) {
					for (const [clockwise, pictures] of effect.swirls) {
						this.launch().sendSwirl(pictures[mine ? 0 : 1], clockwise, angle);
					}
					continue;
				}
				for (const [kind, texture] of effect.bundles) {
					this.launch().send(typeof texture === 'string' ? texture : texture[mine ? 0 : 1], kind, angle);
				}
			}
		}
		if (effect.shakes && this.state.stateCnt === 44) {
			rt.g_modeMgr.GetGameMode().SendMsg(122, 0, 0, 0, 0);
		}
		if (effect.sound && this.state.stateCnt === effect.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				effect.sound[1],
				f(position.x - player.x),
				0,
				f(position.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (effect.glows && this.state.stateCnt >= 20 && this.state.stateCnt <= 100) {
			// the caster glows yellow
			if ((actor.render.flags & 8) === 0) {
				actor.render.flags = (actor.render.flags + 8) >>> 0;
			}
			actor.SetColor(-1, 255, 255, 150);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** a bundle of streaks, set going */
	launch(flag = 1 | 512) {
		const bundle = this.LaunchEffectPrim(PP.PP_CHEMICAL3, vec3(0, 0, 0), Streaks);
		this.state.currentPrimitive = bundle;
		bundle.state.renderFlag = flag;
		bundle.state.duration = this.state.duration;
		return bundle;
	}
}

for (const id of LINE_STREAKS.keys()) {
	registerRagEffect(id, LineStreakEffect);
}
