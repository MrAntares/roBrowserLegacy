/**
 * Renderer/Effects/Rag/SoulBreaker.js
 *
 * Waves thrown along the ground at a target: Soul Breaker (EF_SOULBREAKER, EF_SOULBREAKER3 and 4) and Xeno Slasher
 * (EF_XENO_SLASHER), 4 ids (CRagEffect's SonicWave, its PP_SOULBREAKER primitive drawn by RenderFloorSquare); and
 * all round the character (EF_SOULBREAKER2, CRagEffect's PurpleSlash, its PP_SOULBREAKER2 primitives), 5 ids.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SoulBreakerDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound and
 * what it does to the character, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * The character flashes for its first 11 ticks; from its 28th tick four waves, a tick apart, set off from about its
 * waist towards the target, each a little off line (15 degrees either way; the sonic ones 5), a square of the slash
 * picture (the sonic ones flicking through 4 pictures) lying flat; they speed up and brighten for 10 ticks, then
 * speed up faster and fade. The sound comes at tick 20. All round: at once, the sound and eight sets of four, one
 * every 45 degrees from 0, each set waiting 28 to 33 ticks, purple slashes going straight out.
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
const BLENDED = 6;

const SOUND = 'effect\\\xb1\xe2\xb0\xf8\xc6\xf7.wav';
const SPREAD_SOUND = 'effect\\\xb8\xde\xc5\xd7\xbf\xc0 \xbe\xee\xbd\xe4\xc6\xae.wav';
const SLASH = ['effect\\purpleslash.tga'];
const SONIC = [1, 2, 3, 4].map(frame => `effect\\sonic_wave${frame}.tga`);

/** each id: the character's flash, the waves' pictures, colour, and how far off line they go either way */
export const SOUL_BREAKERS = new Map([
	[EF.EF_SOULBREAKER, { flash: [255, 0, 255], pictures: SLASH, color: [200, 200, 255], off: 15 }],
	[EF.EF_SOULBREAKER3, { flash: [205, 205, 0], pictures: SONIC, color: [205, 205, 255], off: 5 }],
	[EF.EF_SOULBREAKER4, { flash: [155, 155, 255], pictures: SONIC, color: [205, 205, 255], off: 5 }],
	[EF.EF_XENO_SLASHER, { flash: [0, 255, 0], pictures: SLASH, color: [0, 255, 0], off: 15 }],
	// eight sets of waves at once, every 45 degrees round the character, sounding at once
	[
		EF.EF_SOULBREAKER2,
		{ flash: [255, 0, 255], pictures: SLASH, color: [200, 200, 255], off: 0, spread: true, sound: SPREAD_SOUND }
	]
]);

/** the four waves */
export class Waves extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.kind = SOUL_BREAKERS.get(EF.EF_SOULBREAKER);
		this.waves = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind of SOUL_BREAKERS
	 * @param {object} target where they go
	 */
	send(kind, target) {
		this.kind = kind;
		this.textures = kind.pictures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.target = vec3(target.x, target.y, target.z);
		const at = this.render.position;
		this.waves = [0, 1, 2, 3].map(index => ({
			there: true,
			// they wait 28 ticks, a tick apart
			process: index - 28,
			alpha: 0,
			at: vec3(at.x, f(random(5) + f(at.y - 10)), at.z),
			turn: 0,
			speed: f(0.8)
		}));
	}

	/**
	 * the waves of one way, set off together after a while
	 *
	 * @param {object} kind of SOUL_BREAKERS
	 * @param {number} turn their heading
	 * @param {object} from where they start
	 */
	spread(kind, turn, from) {
		this.kind = kind;
		this.textures = kind.pictures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		this.target = null;
		const wait = random(6);
		this.waves = [0, 1, 2, 3].map(index => ({
			there: true,
			process: index - 28 - wait,
			alpha: 0,
			at: vec3(from.x, f(random(5) + f(from.y - 10)), from.z),
			turn,
			speed: f(0.8)
		}));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		for (const wave of this.waves) {
			if (!wave.there) {
				continue;
			}
			const process = wave.process++;
			if (wave.process <= 0) {
				continue;
			}
			if (process === 0 && !this.target) {
				// (a spread one keeps its heading)
			} else if (process === 0) {
				// it sets off at the target, a little off line
				wave.turn = heading(f(this.target.x - at.x), f(this.target.z - at.z));
				const off = this.kind.off;
				wave.turn += random(2 * off + 1) - off;
				if (wave.turn >= 360) {
					wave.turn -= 360;
				}
				if (wave.turn < 0) {
					wave.turn += 360;
				}
			} else if (process < 10) {
				wave.alpha += 10;
				wave.speed = f(wave.speed * f(1.02));
			} else {
				wave.alpha -= 5;
				wave.speed = f(wave.speed * f(1.04));
				if (wave.alpha < 0) {
					wave.alpha = 0;
					wave.there = false;
				}
			}
			wave.at.x = f(wave.at.x + f(wave.speed * cosine(wave.turn)));
			wave.at.z = f(wave.at.z + f(wave.speed * sine(wave.turn)));
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const sonic = this.textures.length > 1;
		for (const wave of this.waves) {
			if (!wave.there || wave.alpha <= 0) {
				continue;
			}
			const center = wave.at;
			const y = f(center.y + 0);
			let angle = wave.turn + 45;
			if (angle >= 360) {
				angle -= 360;
			}
			const corners = [];
			for (let corner = 0; corner < 4; corner++) {
				corners.push(vec3(f(f(20 * cosine(angle)) + center.x), y, f(f(20 * sine(angle)) + center.z)));
				angle += 90;
				if (angle >= 360) {
					angle -= 360;
				}
			}
			// the sonic waves' pictures change every 6 ticks
			const frame = sonic && wave.process > 0 ? toInt(wave.process / 6) % 4 : 0;
			this.quad(corners, wave.alpha, this.textures[frame], out);
		}
	}

	/** two triangles of a picture (the client's RenderTeiRect) */
	quad([one, two, three, four], alpha, texture, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = this.kind.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? BLENDED : channels[3]) >>> 0;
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

/** the master: on its character, flashes it, sounds, and sends its waves */
export class SoulBreakerEffect extends Effect {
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
		const kind = SOUL_BREAKERS.get(this.state.type);
		const tick = this.state.stateCnt;
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (tick === (kind.spread ? 0 : 20)) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(
				kind.sound ?? SOUND,
				f(position.x - player.x),
				0,
				f(position.z - player.z),
				250,
				40,
				1.0,
				0
			);
		}
		if (tick <= 10) {
			if ((actor.render.flags & 1) === 0) {
				actor.render.flags = (actor.render.flags + 1) >>> 0;
			}
			actor.SetColor(-1, ...kind.flash);
		}
		if (tick === 0 && kind.spread) {
			for (let turn = 0; turn < 360; turn += 45) {
				const waves = this.LaunchEffectPrim(PP.PP_SOULBREAKER2, vec3(0, 0, 0), Waves);
				this.state.currentPrimitive = waves;
				waves.state.renderFlag = 1 | 4;
				waves.state.duration = this.state.duration;
				waves.spread(kind, turn, position);
			}
		} else if (tick === 0) {
			const waves = this.LaunchEffectPrim(PP.PP_SOULBREAKER, vec3(0, 0, 0), Waves);
			this.state.currentPrimitive = waves;
			waves.state.renderFlag = 1 | 4;
			waves.state.duration = this.state.duration;
			waves.render.position.x = position.x;
			waves.render.position.y = position.y;
			waves.render.position.z = position.z;
			waves.send(kind, this.state.deltaPos);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SOUL_BREAKERS.keys()) {
	registerRagEffect(id, SoulBreakerEffect);
}
