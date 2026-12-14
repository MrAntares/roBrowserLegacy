/**
 * Renderer/Effects/Rag/TetraVortex.js
 *
 * Tetra Vortex (EF_TETRA, and its four elements EF_TETRA_WIND, WATER, GROUND and FIRE), 5 ids (CRagEffect's
 * TetraVortexPillar, its PP_FRAME_FADE primitive moved by PrimFrameFade and drawn by RenderTeiFacingSlots; and
 * TexturedSpread, its PP_HEIGHT_RAMP moved by PrimHeightRamp and drawn by RenderArcWalls).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TetraVortexDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and
 * shakes, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, on the target:
 * - four pillars, one every 25 ticks: the 8 frames of effect\tv-1.bmp to tv-8.bmp, 3 ticks each, on a quad facing
 *   the camera, the last frame fading; tinted by the element (two coats for water, ground and fire);
 * - at the start, 7 ring walls of effect\ring_red.tga round the target, each four little round walls scattered up to
 *   40 out, rising after 100 ticks or so, then sinking and fading: an inner ring faint red, an outer one a colour
 *   picked at random.
 * The screen shakes at ticks 0, 40 and 80.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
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

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

const QUAKE = 122;
const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;
const FRAMES = 8;

/** the pillars' coats for each id: [colour, blend] */
const COATS = new Map([
	[EF.EF_TETRA, [[[255, 255, 255], BLENDED]]],
	[EF.EF_TETRA_WIND, [[[255, 255, 255], ADDED]]],
	[
		EF.EF_TETRA_WATER,
		[
			[[5, 5, 255], ADDED],
			[[155, 155, 255], ADDED]
		]
	],
	[
		EF.EF_TETRA_GROUND,
		[
			[[5, 255, 5], ADDED],
			[[155, 255, 155], ADDED]
		]
	],
	[
		EF.EF_TETRA_FIRE,
		[
			[[255, 5, 5], ADDED],
			[[255, 155, 155], ADDED]
		]
	]
]);

/** the outer walls' colours, by the number the client picks for them (4 to 8; the flat spreads' 40 and 41 too) */
const WALL_COLORS = {
	4: [100, 100, 255],
	5: [255, 255, 255],
	6: [255, 100, 100],
	7: [100, 255, 100],
	8: [255, 255, 170],
	40: [70, 70, 255],
	41: [30, 30, 255]
};

/** two triangles of a picture (the client's RenderTeiRect), corners and their u and v given, moved by at */
function quad(primitive, corners, at, alpha, color, blend, texture, out) {
	const channels = primitive.state.master.state.colorChannels;
	const [red, green, blue] = color.map((value, channel) =>
		channels[channel] !== -1 ? toUint8(channels[channel]) : value
	);
	const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
	const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
	const vertex = index => {
		const [point, u, v] = corners[index];
		const result = makeStruct('RenderVertex', { specular: 0xff000000 });
		rt.g_renderer.Project(vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)), out.view, result);
		result.diffuse = argb;
		result.u = u;
		result.v = v;
		return result;
	};
	submit(primitive, [vertex(0), vertex(1), vertex(2)], texture, destination, out);
	submit(primitive, [vertex(3), vertex(2), vertex(0)], texture, destination, out);
}

/** the client fills its triangles in turn, moving on only past one it submits */
function submit(primitive, vertices, texture, destination, out) {
	const triangle = primitive.triangles[out.count];
	triangle.vertices = vertices;
	triangle.texture = texture;
	triangle.sourceBlend = SOURCE_BLEND;
	triangle.destinationBlend = destination;
	if (triangle.Visible()) {
		rt.g_renderer.SubmitTriangle(triangle, toUint16(primitive.state.renderFlag));
		out.count += 1;
	}
}

const NOWHERE = vec3(0, 0, 0);

/** a pillar: the frames, on a quad facing the camera */
export class Pillar extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.coats = COATS.get(EF.EF_TETRA);
		this.process = 0;
		this.frame = 0;
		this.alpha = 200;
		this.size = 30;
		this.at = vec3(0, 0, 0);
		this.shifted = false;
		this.camera = { yaw: 0, pitch: 0 };
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} type the effect's id
	 * @param {number} size its first parameter: the pillar's half width (30 if none)
	 * @param {object} target where it stands
	 */
	stand(type, size, target) {
		this.textures = Array.from({ length: FRAMES }, (_, frame) =>
			rt.g_texMgr.Load(`effect\\tv-${frame + 1}.bmp`, 0, 0, 1, 0)
		);
		this.coats = COATS.get(type);
		// the elements' pillars stand a little nearer the camera
		this.shifted = type !== EF.EF_TETRA;
		this.size = size <= 0 ? 30 : size;
		this.at = vec3(target.x, f(target.y - 35), target.z);
		// a turn the client picks and never uses
		random(360);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.camera = cameraTurn();
		this.process += 1;
		if (this.process % 3 === 0) {
			this.frame += 1;
			if (this.frame >= FRAMES) {
				this.frame = FRAMES - 1;
				this.alpha -= 15;
			}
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
		const size = f(f(f(this.size * sine(0)) * f(0.05)) + this.size);
		const corners = [120, 60, 300, 240].map(angle => {
			const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
			if (this.shifted) {
				point.z = f(point.z + 6);
			}
			towardScreen(point, this.camera.yaw, this.camera.pitch);
			return vec3(f(this.at.x + point.x), f(this.at.y + point.y), f(this.at.z + point.z));
		});
		// the elements' quads are drawn mirrored
		const [one, two, three, four] = this.shifted ? [corners[1], corners[0], corners[3], corners[2]] : corners;
		for (const [color, blend] of this.coats) {
			const texture = this.textures[this.frame];
			const placed = [
				[one, 0, 1],
				[two, 1, 1],
				[three, 1, 0],
				[four, 0, 0]
			];
			quad(this, placed, NOWHERE, this.alpha, color, blend, texture, out);
		}
	}
}

/** a scatter of four little round walls */
export class Walls extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.color = WALL_COLORS[5];
		this.walls = [];
		this.triangles = Array.from({ length: 4 * 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} offset from the character to the target */
	spread(offset) {
		this.texture = rt.g_texMgr.Load('effect\\ring_red.tga', 0, 0, 1, 0);
		this.color = WALL_COLORS[(rt.rand() % 5) + 4];
		this.walls = [0, 1, 2, 3].map(index => {
			const process = rt.rand() % 100;
			const reach = rt.rand() % 41;
			const angle = random(360);
			const at = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
			const radius = f(f((rt.rand() % 11) * f(0.015)) + f(0.15));
			return { process, turn: index * 90, alpha: 150, top: 120, height: 0, at, radius, offset };
		});
	}

	/**
	 * the client's TexturedSpreadFlat: on the spot itself
	 * @param {string} texture
	 * @param {number} kind 3 (red, 5 out), 12 (low blue ones, up to 16 out, risen sooner) or 11 (white, faint, 6 to 9 out,
	 *   60 to 120 high)
	 */
	spreadFlat(texture, kind) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		const low = kind === 12;
		const white = kind === 11;
		this.color = WALL_COLORS[low ? [4, 40, 41][toInt16(rt.rand() % 3)] : white ? 5 : 6];
		const offset = vec3(0, 0, 0);
		this.walls = [0, 1, 2, 3].map(index => {
			const process = low ? (rt.rand() % 50) + 50 : (rt.rand() % 40) + 60;
			const reach = low ? rt.rand() % 17 : white ? f(f((rt.rand() % 31) * f(0.1)) + 6) : 5;
			const angle = random(360);
			const at = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
			const radius = f(f((rt.rand() % 11) * f(0.015)) + f(0.15));
			const [alpha, top] = low ? [130, f(index * 30 + 30)] : white ? [50, f(index * 20 + 60)] : [150, 120];
			return { process, turn: index * 90, alpha, top, height: 0, at, radius, offset };
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const wall of this.walls) {
			wall.process += 1;
			wall.turn += 1;
			if (wall.turn >= 360) {
				wall.turn -= 360;
			}
			if (wall.process >= 125) {
				wall.alpha = Math.max(0, wall.alpha - 15);
				wall.top = Math.max(0, f(wall.top - 5));
			}
			// it rises over 15 ticks from its 100th
			if (wall.process < 100) {
				wall.height = 0;
			} else if (wall.process <= 115) {
				wall.height = Math.max(0, f(sine(6 * wall.process - 600) * wall.top));
			} else {
				wall.height = wall.top;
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
		const position = this.render.position;
		for (const wall of this.walls) {
			// drawn even when faded out, as the client does
			const outward = f(cosine(90) * wall.height);
			const up = f(sine(90) * wall.height);
			/** a wall's edge at an angle: its foot and its top, the outer wall's half as far out again */
			const edge = (angle, outer) => {
				const scale = value => (outer ? f(f(value * wall.radius) * 1.5) : f(value * wall.radius));
				const bottom = vec3(scale(cosine(angle)), 0, scale(sine(angle)));
				const top = vec3(f(bottom.x + f(cosine(angle) * outward)), -up, f(bottom.z + f(sine(angle) * outward)));
				for (const point of [bottom, top]) {
					point.x = f(f(point.x + wall.at.x) + wall.offset.x);
					point.y = f(f(point.y + wall.at.y) + wall.offset.y);
					point.z = f(f(point.z + wall.at.z) + wall.offset.z);
				}
				return { bottom, top };
			};
			// the inner wall, faint red
			let last = edge(wall.turn, false);
			for (let quarter = 1; quarter <= 4; quarter++) {
				const next = edge((wall.turn + quarter * 90) % 360, false);
				const corners = [
					[last.bottom, 0, 1],
					[next.bottom, 1, 1],
					[last.top, 1, 0],
					[next.top, 0, 0]
				];
				quad(this, corners, position, toInt(wall.alpha / 5), [255, 10, 10], BLENDED, this.texture, out);
				last = next;
			}
			// the outer one, turned 45 degrees on, a slice of the picture to each quarter
			last = edge((wall.turn + 45) % 360, true);
			for (let quarter = 1; quarter <= 4; quarter++) {
				// the client closes the ring at the wall's own turn, not 45 degrees on, so its last quarter is a sliver
				const next = edge(quarter === 4 ? wall.turn : (wall.turn + 45 + quarter * 90) % 360, true);
				const part = quarter - 1;
				const left = part === 0 ? 0 : f(part / 21);
				const right = f((part + 1) / 21);
				const corners = [
					[last.bottom, left, 1],
					[next.bottom, right, 1],
					[next.top, right, 0],
					[last.top, left, 0]
				];
				quad(this, corners, position, wall.alpha, this.color, ADDED, this.texture, out);
				last = next;
			}
		}
	}
}

/** the master: on its target, shakes the screen, sounds, and puts up its pillars and walls */
export class TetraVortexEffect extends Effect {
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
		const tick = this.state.stateCnt;
		if (tick === 0 || tick === 40 || tick === 80) {
			rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
		}
		if (tick === 0) {
			this.sound('effect\\wizard_meteo.wav');
			this.sound('effect\\hunter_blastmine.wav');
		} else if (tick === 10 || tick === 20 || tick === 50 || tick === 80) {
			this.sound('effect\\wl_tetravortex.wav');
		}
		if (tick <= 80 && tick % 25 === 0) {
			this.launch(PP.PP_FRAME_FADE, Pillar).stand(this.state.type, this.state.param[0], this.state.deltaPos);
		}
		if (tick === 0) {
			const target = this.state.deltaPos;
			const offset = vec3(f(target.x - position.x), f(target.y - position.y), f(target.z - position.z));
			for (let index = 0; index < 7; index++) {
				this.launch(PP.PP_HEIGHT_RAMP, Walls).spread(offset);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	sound(wave) {
		const position = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(wave, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

for (const id of COATS.keys()) {
	registerRagEffect(id, TetraVortexEffect);
}
