/**
 * Renderer/Effects/Rag/GroundSong.js
 *
 * The bard and dancer songs' marks on the ground: a picture facing the camera, bobbing and breathing above the
 * performer (EF_BOTTOM_HUMMING to EF_BOTTOM_POEMBRAGI), and the walls of light round the dancers (EF_BOTTOM_UGLYDANCE,
 * EF_BOTTOM_DISSONANCE, EF_BOTTOM_ASSASSINCROSS, EF_BOTTOM_DONTFORGETME, EF_BOTTOM_SERVICEFORYOU), 17 ids (CRagEffect's
 * Bottom_Music and TexturedMagicRing, their PP_BOTTOM primitive drawn by RenderFieldPanel and PP_BOTTOM2 by
 * RenderColorPlane).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GroundSongDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of the song's picture (one of a few at random for some songs), turned 45 degrees in its
 * own plane and facing the camera, 6 under the performer's origin, bobbing 3 up and down (a degree a tick) and
 * breathing 5% in and out (5 degrees a tick); the Ring of Nibelungen's turns 10 degrees a tick, and Fortune Kiss's
 * stands 4 to one side. The Battle Drum's leaves a trail: every 6 ticks its last three places move down a step,
 * each 50 fainter and half a unit wider. On ecl_fild01 none is brighter than 100.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: the picture's pick (for songs with several) and then the bob's start.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** the looks: colour and blend */
const BLUE = { color: [130, 130, 250], blend: ADDED };
const GOLD = { color: [200, 200, 100], blend: ADDED };
const LIT = { color: [255, 255, 255], blend: BLENDED };
const WHITE = { color: [255, 255, 255], blend: ADDED };

/** a place the mark is drawn at: the mark itself, then (the Battle Drum's) the trail behind it */
function place() {
	return { alpha: 0, size: 0, breath: 0, angle: 0, at: vec3(0, 0, 0) };
}

/** the mark */
export class SongMark extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.look = BLUE;
		this.places = [place()];
		this.process = 0;
		this.bob = 0;
		this.turns = false;
		this.aside = false;
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} song of GROUND_SONGS
	 */
	sing(texture, song) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.look = song.look;
		this.turns = !!song.turns;
		this.aside = !!song.aside;
		const mark = this.places[0];
		mark.alpha = 200;
		mark.size = song.size;
		mark.angle = 45;
		this.bob = toInt16(Math.max(rt.rand() % 360, 0));
		if (song.trail) {
			this.places.push(place(), place(), place());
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
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		const places = this.places;
		const mark = places[0];
		this.process += 1;
		if (this.process % 6 === 0) {
			// the trail moves down a step: each place takes the one before's, fainter and wider
			for (let index = places.length - 1; index > 0; --index) {
				const before = places[index - 1];
				const trail = places[index];
				trail.angle = before.angle;
				trail.size = f(before.size + 0.5);
				trail.breath = before.breath;
				trail.alpha = Math.max(0, toInt16(before.alpha - 50));
				trail.at.x = before.at.x;
				trail.at.y = before.at.y;
				trail.at.z = before.at.z;
			}
		}
		mark.breath = f(mark.breath + 5);
		if (mark.breath >= 360) {
			mark.breath = f(mark.breath - 360);
		}
		this.bob = this.bob + 1 >= 360 ? this.bob + 1 - 360 : this.bob + 1;
		mark.at.x = at.x;
		mark.at.z = at.z;
		mark.at.y = f(f(at.y - 6) + f(3 * sine(this.bob)));
		if (this.turns) {
			mark.angle = mark.angle + 10 >= 360 ? mark.angle + 10 - 360 : mark.angle + 10;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const field = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const spot of this.places) {
			if (spot.alpha <= 0) {
				continue;
			}
			if (field && spot.alpha > 100) {
				spot.alpha = 100;
			}
			const size = f(f(f(spot.size * sine(toInt(spot.breath))) * f(0.05)) + spot.size);
			const corner = turn => {
				const angle = spot.angle + turn >= 360 ? spot.angle + turn - 360 : spot.angle + turn;
				const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
				if (this.aside && spot === this.places[0]) {
					point.x = f(point.x + 4);
				}
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(spot.at.x + point.x), f(spot.at.y + point.y), f(spot.at.z + point.z));
			};
			const [first, second, third, fourth] = [0, 90, 180, 270].map(corner);
			this.quad([second, first, fourth, third], spot.alpha, out);
		}
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], alpha, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = this.look.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? this.look.blend : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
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

/** a wall of light standing on the ground between two points, its height breathing between 10 and 30 */
function wall(kind, alpha, from, to) {
	return { kind, alpha, from, to, angle: 0, height: 0, lit: true };
}

/** the walls' looks by kind: Ugly Dance's and Dissonance's white (0), Assassin Cross's red and Don't Forget Me's
 * green, blended (1, 2), Service for You's pink (4) */
const WALL_LOOKS = [
	{ color: [255, 255, 255], blend: ADDED },
	{ color: [255, 155, 155], blend: BLENDED },
	{ color: [155, 255, 155], blend: BLENDED },
	{ color: [255, 255, 100], blend: ADDED },
	{ color: [255, 150, 150], blend: ADDED }
];

/**
 * the walls of light some songs raise round the performer (PP_BOTTOM2): four faint ones from its feet out to
 * random points (kind 0), four crossing it at random slants (1, 2), or a cross of two (3, 4)
 */
export class SongWalls extends SongMark {
	constructor() {
		super();
		this.walls = [];
	}

	/**
	 * @param {string} texture
	 * @param {number} kind
	 */
	raise(texture, kind) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		const random = range => Math.max(rt.rand() % range, 0);
		for (let index = 0; index < 4; index++) {
			let one;
			if (kind === 0) {
				const angle = toInt16(random(360));
				const x = random(40) - 20;
				const z = random(40) - 20;
				one = wall(kind, 15, vec3(0, 0, 0), vec3(x, 0, z));
				one.angle = angle;
			} else if (kind === 1 || kind === 2) {
				const angle = toInt16(random(360));
				const slant = f(random(7) - 3);
				one =
					index < 2
						? wall(kind, 50, vec3(-slant, 0, 3), vec3(slant, 0, -3))
						: wall(kind, 50, vec3(3, 0, -slant), vec3(-3, 0, slant));
				one.angle = angle;
			} else {
				const angle = toInt16(random(360));
				one =
					index < 1
						? wall(kind, 100, vec3(-6, 0, 0), vec3(6, 0, 0))
						: wall(kind, 100, vec3(0, 0, 6), vec3(0, 0, -6));
				one.angle = angle;
				// only the first two stand
				one.lit = index < 2;
			}
			this.walls.push(one);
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		for (const one of this.walls) {
			if (!one.lit) {
				continue;
			}
			// Assassin Cross's breathe twice as fast
			one.angle = toInt16(one.angle + (one.kind === 1 ? 4 : 2));
			if (one.angle >= 360) {
				one.angle = toInt16(one.angle - 360);
			}
			one.height = f(20 + f(10 * sine(one.angle)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const point = (x, y, z) => vec3(f(x + at.x), f(y + at.y), f(z + at.z));
		for (const one of this.walls) {
			if (!one.lit || one.alpha <= 0) {
				continue;
			}
			const { from, to, height } = one;
			this.look = WALL_LOOKS[one.kind];
			this.quad(
				[
					point(from.x, 0, from.z),
					point(to.x, 0, to.z),
					point(to.x, -height, to.z),
					point(from.x, -height, from.z)
				],
				one.alpha,
				out
			);
		}
	}
}

/**
 * Each id: its picture (or pictures, one picked at random), its size and look; whether it turns, stands aside or
 * leaves a trail
 */
export const GROUND_SONGS = new Map([
	[EF.EF_BOTTOM_HUMMING, { textures: ['effect\\melody_a.bmp'], size: 3, look: BLUE }],
	[EF.EF_BOTTOM_WHISTLE, { textures: ['effect\\melody_b.bmp'], size: 3, look: BLUE }],
	[EF.EF_BOTTOM_LULLABY, { textures: ['effect\\zz.bmp'], size: 5, look: BLUE }],
	[
		EF.EF_BOTTOM_DRUMBATTLEFIELD,
		{ textures: ['effect\\melody_a.bmp', 'effect\\melody_b.bmp'], size: 3, look: BLUE, trail: true }
	],
	[EF.EF_BOTTOM_RICHMANKIM, { textures: ['effect\\pocket.bmp'], size: 3, look: GOLD }],
	[EF.EF_BOTTOM_FORTUNEKISS, { textures: ['effect\\kiss.bmp'], size: 15, look: BLUE, aside: true }],
	[
		EF.EF_BOTTOM_INTOABYSS,
		{
			textures: [
				'effect\\\xb7\xb9\xb5\xe5\xc1\xaa\xbd\xba\xc5\xe6.bmp',
				'effect\\\xba\xed\xb7\xe7\xc1\xaa\xbd\xba\xc5\xe6.bmp',
				'effect\\\xbf\xbb\xb7\xce\xbf\xec\xc1\xaa\xbd\xba\xc5\xe6.bmp'
			],
			size: 3,
			look: LIT
		}
	],
	[EF.EF_BOTTOM_APPLEIDUN, { textures: ['effect\\idun_apple.bmp'], size: 8, look: LIT }],
	[EF.EF_BOTTOM_EVILLAND, { textures: ['effect\\curse.bmp'], size: 8, look: LIT }],
	[EF.EF_BOTTOM_RINGNIBELUNGEN, { textures: ['effect\\twirl.bmp'], size: 3, look: WHITE, turns: true }],
	[
		EF.EF_BOTTOM_POEMBRAGI,
		{
			textures: Array.from({ length: 8 }, (_, index) => `effect\\spell_0${index + 1}.bmp`),
			size: 3,
			look: BLUE
		}
	],
	[EF.EF_BOTTOM_GOSPEL, { textures: ['effect\\cross_old.bmp'], size: 1.5, look: WHITE }],
	// the walls of light
	[EF.EF_BOTTOM_UGLYDANCE, { walls: ['effect\\ring_red.tga', 0] }],
	[EF.EF_BOTTOM_DISSONANCE, { walls: ['effect\\ring_blue.tga', 0] }],
	[EF.EF_BOTTOM_ASSASSINCROSS, { walls: ['effect\\ring_red.tga', 1] }],
	[EF.EF_BOTTOM_DONTFORGETME, { walls: ['effect\\magic_green.tga', 2] }],
	[EF.EF_BOTTOM_SERVICEFORYOU, { walls: ['effect\\safeline.bmp', 4] }]
]);

/** the master: stays on the performer, and puts its mark down on its first tick */
export class GroundSongEffect extends Effect {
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
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const song = GROUND_SONGS.get(this.state.type);
			if (song.walls) {
				const walls = this.LaunchEffectPrim(PP.PP_BOTTOM2, vec3(0, 0, 0), SongWalls);
				this.state.currentPrimitive = walls;
				walls.state.renderFlag = 1 | 4;
				walls.state.duration = this.state.duration;
				walls.raise(...song.walls);
				++this.state.stateCnt;
				return this.state.stateCnt < this.state.duration;
			}
			const mark = this.LaunchEffectPrim(PP.PP_BOTTOM, vec3(0, 0, 0), SongMark);
			this.state.currentPrimitive = mark;
			mark.state.renderFlag = 1 | 4;
			mark.state.duration = this.state.duration;
			const pick = song.textures.length > 1 ? Math.max(rt.rand() % song.textures.length, 0) : 0;
			mark.sing(song.textures[pick], song);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of GROUND_SONGS.keys()) {
	registerRagEffect(id, GroundSongEffect);
}
