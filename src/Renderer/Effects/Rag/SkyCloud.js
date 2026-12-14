/**
 * Renderer/Effects/Rag/SkyCloud.js
 *
 * The map's drifting clouds, fogs and stars round the player (EF_CLOUD to EF_CLOUD10), Hammer of God's stars
 * (EF_RL_HAMMER_OF_GOD) and the Soul Linker's meteor sky (EF_SU_CN_METEOR), 12 ids (CRagEffect's SkyCloud, its
 * PP_CLOUD primitive moved by PrimFieldFireflies and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SkyCloudDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: so many sets (30 to 80, four kinds of 40 for the meteor sky) of four puffs, each a square facing
 * the camera, turned 45 degrees in its own plane, of one of three clouds (or fogs, picked per set), or of six stars
 * in turn every 14 ticks (EF_CLOUD9); each somewhere round the player at its own height (KINDS), breathing 5% in and
 * out a degree a tick, drifting with two wandering angles, and fading in, then after 300 to 500 ticks out, to come
 * back somewhere else round the player. EF_CLOUD's show only while the player is above 152 (y below -152).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: the set's picture, and per puff its life, place, angles, size and breath, as the client
 * draws them; again when a puff comes back.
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

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the same, but none at all (and 0) for no range */
function randomOrNone(range) {
	return range === 0 ? 0 : random(range);
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;
const ECL_FIELD = 'ecl_fild01.rsw';

const CLOUDS = ['effect\\cloud4.tga', 'effect\\cloud1.tga', 'effect\\cloud2.tga'];
const FOGS = ['effect\\fog1.tga', 'effect\\fog2.tga', 'effect\\fog3.tga'];
const STARS = Array.from({ length: 6 }, (_, index) => `effect\\star0${index + 1}.bmp`);

/** the looks: colour and blend, whether the corners go the other way round, and how far up they are drawn */
const LOOKS = {
	white: { color: [255, 255, 255], blend: BLENDED, ahead: true },
	dawn: { color: [252, 171, 143], blend: BLENDED },
	blood: { color: [94, 0, 0], blend: BLENDED },
	dark: { color: [0, 0, 0], blend: BLENDED },
	rose: { color: [255, 180, 180], blend: BLENDED },
	stars: { color: [255, 255, 255], blend: ADDED },
	night: { color: [63, 72, 204], blend: ADDED },
	high: { color: [255, 255, 255], blend: ADDED, lift: 110 }
};

/**
 * Each kind: its pictures, its look, how far up (high: 80, else 40) or where it starts (from: its own height),
 * how fast it fades in (by so much a tick before so many ticks) and drifts
 */
const KINDS = new Map([
	[0, { look: LOOKS.white, height: 'low', brighten: 2, until: 80, drift: 0.05 }],
	[1, { look: LOOKS.white, brighten: 3, until: 80, drift: 0.05 }],
	[2, { look: LOOKS.white, height: 'ground', brighten: 2, until: 80, drift: 0.05 }],
	[3, { look: LOOKS.dawn, height: 'fog', brighten: 1, until: 170, drift: 0.015 }],
	[4, { look: LOOKS.white, brighten: 3, until: 80, drift: 0.05, wind: true }],
	[5, { look: LOOKS.blood, height: 'fireflies', brighten: 2, until: 80, drift: 0.035 }],
	[7, { look: LOOKS.dark, brighten: 3, until: 80, drift: 0.05 }],
	[8, { look: LOOKS.rose, brighten: 3, until: 80, drift: 0.05 }],
	[9, { look: LOOKS.stars, height: 'high', brighten: 3, until: 80, drift: 0.05, twinkles: true }],
	[11, { look: LOOKS.blood, brighten: 1, until: 70, drift: 0.05 }],
	[12, { look: LOOKS.dark, brighten: 1, until: 70, drift: 0.05 }],
	[13, { look: LOOKS.rose, brighten: 1, until: 70, drift: 0.05 }],
	[14, { look: LOOKS.night, brighten: 1, until: 70, drift: 0.05 }],
	[15, { look: LOOKS.high, height: 'high', brighten: 3, until: 80, drift: 0.05 }]
]);

/** EF_CLOUD's puffs show only while the player is above this */
const CEILING = -152;

/** a set of four puffs */
export class Puffs extends Primitive {
	constructor() {
		super();
		this.kind = KINDS.get(1);
		this.number = 1;
		this.textures = [];
		this.puffs = [];
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} number of KINDS
	 * @param {object} at where the player is
	 */
	spread(number, at) {
		const kind = KINDS.get(number);
		this.kind = kind;
		this.number = number;
		if (kind.height === 'high') {
			this.textures = STARS.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		} else {
			const names = kind.height === 'fog' ? FOGS : CLOUDS;
			this.textures = [rt.g_texMgr.Load(names[toInt(random(3))], 0, 0, 1, 0)];
		}
		this.puffs = [0, 1, 2, 3].map(() => {
			const puff = { process: 0, alpha: 0, picture: 0, at: vec3(0, 0, 0), wander: [0, 0, 0, 0] };
			if (number === 0 && at.y > CEILING) {
				puff.process = 300;
			}
			puff.life = toInt16(random(200) + 300);
			const offset = puff.at;
			switch (kind.height) {
				case 'low':
					offset.y = f(random(10) - 125);
					offset.x = random(300) - 150;
					offset.z = random(300) - 150;
					break;
				case 'ground':
				case 'fireflies':
					offset.y = f(random(10) + (kind.height === 'ground' ? 0 : rt.g_fireflyGroundOffset));
					offset.x = random(300) - 150;
					offset.z = random(300) - 150;
					break;
				case 'fog':
					offset.x = random(300) - 150;
					offset.z = random(300) - 150;
					offset.y = this.onGround(offset, at);
					break;
				case 'high':
					offset.y = f(random(10) + 80);
					this.aside(offset);
					break;
				default:
					offset.y = f(random(10) + 40);
					offset.x = random(200) + 25;
					if (random(2) === 0) {
						offset.x = f(-offset.x);
					}
					offset.z = random(200) + 25;
					if (random(2) === 0) {
						offset.z = f(-offset.z);
					}
			}
			offset.x = f(at.x + offset.x);
			offset.z = f(at.z + offset.z);
			puff.wander = [random(360), random(360), random(360), random(360)];
			puff.size = f(kind.height === 'fog' ? random(10) + 35 : random(20) + 30);
			puff.breath = random(360);
			return puff;
		});
	}

	/** a fog's height: on the ground there, 20 up and up to 5 more */
	onGround(offset, at) {
		const ground = rt.g_modeMgr.GetGameMode().scene.terrain.Height(f(at.x + offset.x), f(at.z + offset.z));
		return f(f(ground - rt.g_fireflyGroundOffset) - random(5));
	}

	/** a place 25 to 225 (425 on ecl_fild01) away on both axes, either way */
	aside(offset) {
		offset.x = random(200) + 25;
		offset.z = random(200) + 25;
		if (rt.g_modeMgr.GetGameMode().MapName() === ECL_FIELD) {
			offset.x = random(400) + 25;
			offset.z = random(400) + 25;
		}
		if (random(2) === 0) {
			offset.x = f(-offset.x);
		}
		if (random(2) === 0) {
			offset.z = f(-offset.z);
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
		const kind = this.kind;
		for (const puff of this.puffs) {
			puff.process += 1;
			if (kind.twinkles && puff.process % 14 === 0) {
				puff.picture = puff.picture + 1 > 5 ? 0 : puff.picture + 1;
			}
			if (puff.process < kind.until && (this.number !== 0 || at.y < CEILING)) {
				puff.alpha = toInt16(puff.alpha + kind.brighten);
			}
			if (puff.process > puff.life && (puff.alpha = toInt16(puff.alpha - 1)) <= 0) {
				this.again(puff, at);
			}
			this.wander(puff, 0);
			this.wander(puff, 2);
			this.drift(puff);
			puff.breath = puff.breath + 1 >= 360 ? puff.breath + 1 - 360 : puff.breath + 1;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a puff faded out comes back somewhere else round the player */
	again(puff, at) {
		puff.process = 0;
		puff.alpha = 0;
		const offset = puff.at;
		switch (this.kind.height) {
			case 'low':
				if (at.y > CEILING) {
					puff.process = 300;
				}
				offset.x = random(300) - 150;
				offset.z = random(300) - 150;
				break;
			case 'ground':
			case 'fireflies':
				offset.x = random(300) - 150;
				offset.z = random(300) - 150;
				break;
			case 'fog':
				offset.x = random(300) - 150;
				offset.z = random(300) - 150;
				offset.y = this.onGround(offset, at);
				break;
			default:
				this.aside(offset);
		}
		offset.x = f(at.x + offset.x);
		offset.z = f(at.z + offset.z);
	}

	/** an angle of the drift wanders a degree a tick towards a target, which moves on when it is reached */
	wander(puff, axis) {
		const wander = puff.wander;
		if (wander[axis + 1] > wander[axis]) {
			wander[axis] = Math.min(359, wander[axis] + 1);
			if (wander[axis] > wander[axis + 1]) {
				wander[axis + 1] = randomOrNone(wander[axis]);
			}
		} else {
			wander[axis] = Math.max(0, wander[axis] - 1);
			if (wander[axis] <= wander[axis + 1]) {
				wander[axis + 1] = 359 - randomOrNone(wander[axis]);
			}
		}
	}

	/** the puff drifts along its two wandering angles (the wind kind only ever one way along x) */
	drift(puff) {
		const kind = this.kind;
		const across = sine(puff.wander[0]);
		const along = sine(puff.wander[2]);
		if (kind.wind) {
			puff.at.x = f(puff.at.x + f(Math.abs(across) * f(0.2)));
			puff.at.z = f(puff.at.z + f(along * f(0.05)));
			return;
		}
		puff.at.x = f(puff.at.x + f(across * f(kind.drift)));
		puff.at.z = f(puff.at.z + f(along * f(kind.drift)));
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const field = rt.g_modeMgr.GetGameMode().mapName === ECL_FIELD;
		const look = this.kind.look;
		for (const puff of this.puffs) {
			if (puff.alpha <= 0) {
				continue;
			}
			if (field && puff.alpha > 100) {
				puff.alpha = 100;
			}
			const size = f(f(f(puff.size * sine(puff.breath)) * f(0.05)) + puff.size);
			const lift = look.lift || 0;
			const [first, second, third, fourth] = [45, 135, 225, 315].map(angle => {
				const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(puff.at.x + point.x), f(f(puff.at.y + point.y) - lift), f(puff.at.z + point.z));
			});
			const corners = look.ahead ? [first, second, third, fourth] : [second, first, fourth, third];
			this.quad(corners, puff.alpha, this.textures[puff.picture], out);
		}
	}

	/** two triangles of the picture: the client's RenderTeiRect */
	quad([one, two, three, four], alpha, texture, out) {
		const look = this.kind.look;
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = look.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? look.blend : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		this.submit([vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)], texture, destination, out);
		this.submit([vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)], texture, destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, texture, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** Each id: its sets, each of so many sets of a kind */
export const SKY_CLOUDS = new Map([
	[EF.EF_CLOUD, [[40, 0]]],
	[EF.EF_CLOUD2, [[60, 1]]],
	[EF.EF_CLOUD3, [[40, 2]]],
	[EF.EF_CLOUD4, [[80, 3]]],
	[EF.EF_CLOUD5, [[80, 4]]],
	[EF.EF_CLOUD6, [[80, 5]]],
	[EF.EF_CLOUD7, [[80, 7]]],
	[EF.EF_CLOUD8, [[80, 8]]],
	[EF.EF_CLOUD9, [[65, 9]]],
	[EF.EF_CLOUD10, [[30, 5]]],
	[EF.EF_RL_HAMMER_OF_GOD, [[65, 15]]],
	[EF.EF_SU_CN_METEOR, [[40, 11, 12, 13, 14]]]
]);

/** the client's ticks just short of its never: at this, the sky starts again (after some 46 days) */
const AGAIN = 99999998;

/** the master: stays on the player, and spreads its sets on its first tick */
export class SkyCloudEffect extends Effect {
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
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		this.render.position.x = player.x;
		this.render.position.y = player.y;
		this.render.position.z = player.z;
		if (this.state.stateCnt === AGAIN) {
			this.state.stateCnt = 0;
			this.state.duration = AGAIN + 1;
		}
		if (this.state.stateCnt === 0) {
			for (const [sets, ...kinds] of SKY_CLOUDS.get(this.state.type)) {
				for (let set = 0; set < sets; set++) {
					for (const kind of kinds) {
						const puffs = this.LaunchEffectPrim(PP.PP_CLOUD, vec3(0, 0, 0), Puffs);
						this.state.currentPrimitive = puffs;
						puffs.state.renderFlag = 1 | 5;
						puffs.state.duration = this.state.duration;
						puffs.spread(kind, this.render.position);
					}
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SKY_CLOUDS.keys()) {
	registerRagEffect(id, SkyCloudEffect);
}
