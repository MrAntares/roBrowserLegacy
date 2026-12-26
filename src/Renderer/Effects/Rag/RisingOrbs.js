/**
 * Renderer/Effects/Rag/RisingOrbs.js
 *
 * Bubbles rising off a character as something comes back to it: EF_HPTIME, EF_SPTIME, EF_HALLUTIME, EF_REPAIRTIME
 * and EF_CLEARTIME; Sprinkle Sand's sparks (EF_SPRINKLESAND); and the balls of light rising off a target
 * (EF_SMA3), 7 ids.
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the client's own frames.
 *
 * Every 4 ticks for its first 20, four bubbles (two for the repair kit's) start about the character's feet, each a
 * square facing the camera that turns 5 degrees a tick as it rises at its own speed; they brighten over 10 ticks,
 * then fade, each flashing for two ticks on its way up (a second picture); green for HP, blue for SP, white and
 * fainter for hallucination, the repair kit's own picture for repairs. Sprinkle Sand sets off 20 such sets of
 * yellow sparks (thunder_center.bmp) at once, from where the character stands: each waits up to 10 ticks, then
 * rises at 0.2 to 0.59 a tick, drifting up to 0.09 a tick along the direction it picks as it starts. In the Einbroch
 * field they are dimmer. EF_SMA3's are four at once about its target, thunder_ball_0002.bmp flashing to 0003.bmp, blue,
 * 1.2 to 1.92 across, rising at 0.1 to 0.29 a tick. Frost Misty's snow (FrostMisty.js, SNOW) starts up to 40 out, at
 * a random angle, 6 to 36 up, 1.5 to 2 across, rising at 0.1 to 0.29 a tick.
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
import { Rings } from './StormKick.js';

const f = Math.fround;
const _out = { view: null, count: 0 };
const _angles = [0, 0, 0, 0];
const _pointTmp = vec3(0, 0, 0);
const _corners = [vec3(0, 0, 0), vec3(0, 0, 0), vec3(0, 0, 0), vec3(0, 0, 0)];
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

/** the next corner of a square, a quarter turn on */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

const SOURCE_BLEND = 5;
const ADDED = 2;

const BUBBLE = 'effect\\pok1.tga';
const FLASH = 'effect\\pok3.tga';

/**
 * each id's bubbles: their sound at the start ([wave, height]); their picture (if not the bubble and its flash);
 * colour, how much of their alpha shows, and whether drawn the other way round; and how many there are each time,
 * how far they start from the feet, how big, and how fast at least they rise (0.2 unless given) and by how much more
 * at most (riseRange hundredths, 20 unless given); how far up they start (lift, 6 unless given); and whether they
 * never flash (steady); their two pictures if both are given (pictures); whether they come about the target, and only
 * once (comet)
 */
export const ORBS = new Map([
	[
		EF.EF_HPTIME,
		{
			sound: ['_heal_effect.wav', -40],
			color: [220, 250, 220],
			mirrored: true,
			count: 4,
			spread: 7,
			size: [10, 1.5]
		}
	],
	[
		EF.EF_SPTIME,
		{ sound: ['effect\\\xc8\xed\xb1\xe2.wav', -80], color: [150, 150, 250], count: 4, spread: 7, size: [10, 1.5] }
	],
	[
		EF.EF_CLEARTIME,
		{
			sound: ['effect\\\xc8\xed\xb1\xe2.wav', -80],
			color: [150, 150, 250],
			count: 4,
			spread: 7,
			size: [10, 1.5],
			// and a sound at its second tick, and a stack of rings
			chime: 'effect\\\xbb\xfe\xc7\xc1\xbd\xb4\xc6\xc3.wav',
			rings: 8
		}
	],
	[EF.EF_HALLUTIME, { color: [255, 255, 255], half: true, mirrored: true, count: 4, spread: 7, size: [10, 1.5] }],
	[
		EF.EF_REPAIRTIME,
		{
			picture: '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\\xbd\xba\xc6\xd0\xb3\xca.bmp',
			color: [220, 250, 220],
			mirrored: true,
			count: 2,
			spread: 19,
			size: [11, 2]
		}
	],
	[
		EF.EF_SPRINKLESAND,
		{
			picture: 'effect\\thunder_center.bmp',
			color: [250, 250, 150],
			mirrored: true,
			count: 4,
			spread: 9,
			// twenty at once, sparks that start late and drift as they rise (the client never flashes them, nor could it
			// be seen: they have the one picture)
			sparks: 20
		}
	],
	[
		EF.EF_SMA3,
		{
			pictures: ['effect\\thunder_ball_0002.bmp', 'effect\\thunder_ball_0003.bmp'],
			color: [150, 150, 250],
			count: 4,
			spread: 9,
			size: [10, f(1.2), f(0.08)],
			rise: f(0.1),
			comet: true
		}
	]
]);

/** four bubbles (or two) */
export class Orbs extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.kind = ORBS.get(EF.EF_HPTIME);
		this.bubbles = [];
		this.yaw = 0;
		this.pitch = 0;
	}

	/** @param {object} kind of ORBS */
	start(kind) {
		this.kind = kind;
		const pictures = kind.pictures ?? (kind.picture ? [kind.picture, kind.picture] : [BUBBLE, FLASH]);
		this.textures = pictures.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		const at = kind.comet ? this.state.master.state.deltaPos : this.render.position;
		if (kind.sparks) {
			this.bubbles = [0, 1, 2, 3].map(() => {
				const process = random(10) - 10;
				const size = f(f(random(16) * f(0.03)) + f(0.1));
				const x = f(f(random(9) + at.x) - 4);
				const z = f(f(random(9) + at.z) - 4);
				const drift = f(random(10) * f(0.01));
				const rise = f(f(random(40) * f(0.01)) + f(0.2));
				return {
					there: true,
					process,
					alpha: 0,
					turn: 0,
					size,
					at: vec3(x, at.y, z),
					rise,
					drift,
					heading: 0,
					flash: 0
				};
			});
			return;
		}
		if (kind.snow) {
			this.bubbles = [0, 1, 2, 3].map(() => {
				const size = f(f(random(6) * f(0.1)) + f(1.5));
				const out = random(41);
				const angle = toInt16(random(360));
				const x = f(at.x + f(out * cosine(angle)));
				const z = f(at.z + f(out * sine(angle)));
				const y = f(f(at.y - 6) - random(31));
				const rise = f(f(random(20) * f(0.01)) + f(0.1));
				return { there: true, process: 0, alpha: 0, turn: 0, size, at: vec3(x, y, z), rise, flash: 0 };
			});
			return;
		}
		const middle = (kind.spread - 1) / 2;
		this.bubbles = [0, 1, 2, 3].map(index => {
			// a bubble the kind lacks still takes its place and speed (and the client's numbers for them)
			const there = index < kind.count;
			const size = there ? f(f(random(kind.size[0]) * f(kind.size[2] ?? 0.1)) + kind.size[1]) : 0;
			const x = f(f(random(kind.spread) + at.x) - middle);
			const z = f(f(random(kind.spread) + at.z) - middle);
			const rise = f(f(random(kind.riseRange || 20) * f(0.01)) + f(kind.rise || 0.2));
			const lift = kind.lift ?? 6;
			return { there, process: 0, alpha: 0, turn: 0, size, at: vec3(x, f(at.y - lift), z), rise, flash: 0 };
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		this.bubbles.forEach((bubble, index) => {
			if (!bubble.there) {
				return;
			}
			bubble.process += 1;
			if (bubble.process <= 0) {
				return;
			}
			bubble.turn -= 5;
			if (bubble.turn < 0) {
				bubble.turn += 360;
			}
			if (bubble.process === 1) {
				// a direction the client picks, and moves only sparks in
				bubble.heading = random(360);
			} else if (bubble.process <= 10) {
				bubble.alpha += 15;
			} else {
				// each flashes at its own two ticks: the first at 35 and 36, the next 7 sooner, and so on
				if (!this.kind.steady) {
					const flash = 36 - 7 * index;
					bubble.flash = bubble.process === flash - 1 || bubble.process === flash ? 1 : 0;
				}
				bubble.alpha -= 3;
				if (bubble.alpha < 0) {
					bubble.alpha = 0;
					bubble.there = false;
				}
			}
			bubble.at.y = f(bubble.at.y - bubble.rise);
			if (this.kind.sparks) {
				bubble.at.x = f(bubble.at.x + f(bubble.drift * cosine(bubble.heading)));
				bubble.at.z = f(bubble.at.z + f(bubble.drift * sine(bubble.heading)));
			}
		});
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		_out.view = cameraView().values;
		_out.count = 0;
		const dimmed = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const bubble of this.bubbles) {
			if (!bubble.there || bubble.alpha <= 0) {
				continue;
			}
			if (dimmed && bubble.alpha > 100) {
				bubble.alpha = 100;
			}
			// the client's breathing size, which stays still
			const reach = f(f(f(bubble.size * sine(0)) * f(0.05)) + bubble.size);
			_angles[0] = bubble.turn;
			for (let corner = 1; corner < 4; corner++) {
				_angles[corner] = quarterOn(_angles[corner - 1]);
			}
			for (let corner = 0; corner < 4; corner++) {
				const angle = _angles[corner];
				_pointTmp.x = f(reach * cosine(angle));
				_pointTmp.y = 0;
				_pointTmp.z = f(reach * sine(angle));
				towardScreen(_pointTmp, this.yaw, this.pitch);
				const dest = _corners[corner];
				dest.x = f(bubble.at.x + _pointTmp.x);
				dest.y = f(bubble.at.y + _pointTmp.y);
				dest.z = f(bubble.at.z + _pointTmp.z);
			}
			const one = this.kind.mirrored ? _corners[1] : _corners[0];
			const two = this.kind.mirrored ? _corners[0] : _corners[1];
			const three = this.kind.mirrored ? _corners[3] : _corners[2];
			const four = this.kind.mirrored ? _corners[2] : _corners[3];
			const alpha = this.kind.half ? toInt(bubble.alpha / 2) : bubble.alpha;
			this.quad(one, two, three, four, alpha, this.textures[bubble.flash], _out);
		}
	}

	/** two triangles of a picture (the client's picture quad) */
	quad(one, two, three, four, alpha, texture, out) {
		const channels = this.state.master.state.colorChannels;
		const red = channels[0] !== -1 ? toUint8(channels[0]) : this.kind.color[0];
		const green = channels[1] !== -1 ? toUint8(channels[1]) : this.kind.color[1];
		const blue = channels[2] !== -1 ? toUint8(channels[2]) : this.kind.color[2];
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;

		const fillVertex = (result, point, u, v) => {
			result.specular = 0xff000000;
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
		};

		fillVertex(_triVerts0[0], one, 0, 1);
		fillVertex(_triVerts0[1], two, 1, 1);
		fillVertex(_triVerts0[2], three, 1, 0);
		this.submit(_triVerts0, texture, destination, out);

		fillVertex(_triVerts1[0], four, 0, 0);
		fillVertex(_triVerts1[1], three, 1, 0);
		fillVertex(_triVerts1[2], one, 0, 1);
		this.submit(_triVerts1, texture, destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, texture, destination, out) {
		_scratchTriangle.vertices = vertices;
		_scratchTriangle.texture = texture;
		_scratchTriangle.sourceBlend = SOURCE_BLEND;
		_scratchTriangle.destinationBlend = destination;
		if (_scratchTriangle.Visible()) {
			rt.g_renderer.SubmitTriangle(_scratchTriangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** the master: on its character, sounds, and starts bubbles every 4 ticks for its first 20 */
export class RisingOrbsEffect extends Effect {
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
		const kind = ORBS.get(this.state.type);
		const tick = this.state.stateCnt;
		// Clear Time's chime sounds where it was last tick
		if (kind.chime && tick === 1) {
			this.sound(kind.chime, 0);
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (kind.sound && tick === 0) {
			this.sound(...kind.sound);
		}
		if (kind.sparks) {
			if (tick === 0) {
				for (let index = 0; index < kind.sparks; index++) {
					const sparks = this.launch(PP.PP_PARTICLE_UP, Orbs);
					sparks.render.position.x = position.x;
					sparks.render.position.y = position.y;
					sparks.render.position.z = position.z;
					sparks.start(kind);
				}
			}
		} else if (kind.comet ? tick === 0 : tick <= 20 && tick % 4 === 0) {
			const orbs = this.launch(PP.PP_PARTICLE_UP, Orbs);
			orbs.render.position.x = position.x;
			orbs.render.position.y = position.y;
			orbs.render.position.z = position.z;
			orbs.start(kind);
		}
		if (kind.rings !== undefined && tick === 0) {
			this.launch(PP.PP_STORMKICK, Rings).mark(kind.rings);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	sound(wave, height) {
		const position = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(wave, f(position.x - player.x), height, f(position.z - player.z), 250, 40, 1.0, 0);
	}

	launch(type, Class) {
		const primitive = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

for (const id of ORBS.keys()) {
	registerRagEffect(id, RisingOrbsEffect);
}
