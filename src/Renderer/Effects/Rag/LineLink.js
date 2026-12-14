/**
 * Renderer/Effects/Rag/LineLink.js
 *
 * A tube of light from a character to another: EF_LINELINK, EF_LINELINK4 and EF_LINELINK5 (CRagEffect's TrackCloud),
 * EF_LINELINK2 and EF_LINELINK3 (TrackTarget and TrackTargetWide), 5 ids, its PP_LINELINK primitive moved by
 * PrimLineLink and drawn by RenderTube.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LineLinkDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with the other end the
 * player, another character, or no one, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a tube of effect\cloud11.tga, 0.4 round, from 8 below the character to 8 below the one whose
 * account id the effect was given (its deltaPos.y), reaching it over its first 15 ticks and following both after;
 * yellow, with a blue sheath twice as wide and twice as bright (EF_LINELINK4: grey, blended rather than added, at half
 * the brightness). It brightens and dims by 2 a tick, five ticks each way. EF_LINELINK2 and EF_LINELINK3 sound at
 * the start and run effect\alpha_center.tga from nothing: EF_LINELINK2 0.2 round, teal in an orange sheath, brightening
 * by 6 a tick to its 20th tick and fading by 3 a tick from its 41st; EF_LINELINK3 0.7 round, pink in pink, brightening
 * by 1 a tick to its 80th and swelling and shrinking slowly. It is gone for good the first tick the other end is not
 * there, and not drawn while it has no brightness.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint16, toUint32, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let degrees = 0; degrees <= 180; degrees++) {
		if (normalX >= rt.g_angleTables[1508 + degrees]) {
			return normalY >= 0 ? degrees : 360 - degrees;
		}
	}
	return 180;
}

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** how far below each character the tube runs */
const BELOW = 8;

/** how it brightens: up and down by 2; up by 6, then fading; up by 1, swelling and shrinking */
const PULSE = 0;
const FLASH = 2;
const SWELL = 3;

const CLOUD = { texture: 'effect\\cloud11.tga', radius: f(0.4), alpha: 45, mode: PULSE };
const TARGET = {
	texture: 'effect\\alpha_center.tga',
	alpha: 0,
	sound: 'effect\\\xbc\xd2\xbf\xef \xc3\xbc\xc0\xce\xc1\xf6.wav'
};

/**
 * each id: its picture, how round, its first brightness, how it brightens, its tube's colour and its sheath's
 * ([red, green, blue]), whether grey and blended, and its sound at the start
 */
export const LINE_LINKS = new Map([
	[EF.EF_LINELINK, { ...CLOUD, tube: [255, 255, 0], sheath: [0, 0, 255] }],
	[EF.EF_LINELINK2, { ...TARGET, radius: f(0.2), mode: FLASH, tube: [0, 100, 150], sheath: [255, 50, 0] }],
	[EF.EF_LINELINK3, { ...TARGET, radius: f(0.7), mode: SWELL, tube: [255, 89, 182], sheath: [255, 89, 182] }],
	[EF.EF_LINELINK4, { ...CLOUD, grey: true }],
	[EF.EF_LINELINK5, { ...CLOUD, tube: [255, 255, 0], sheath: [0, 0, 255] }]
]);

/** the character at the other end, by its account id */
function otherEnd(account) {
	if (!(account > 0)) {
		return null;
	}
	const mode = rt.g_modeMgr.GetGameMode();
	return account === rt.g_session.m_aid ? mode.scene.player : mode.scene.GetGameActorByAID(toUint32(account));
}

/** the tube, a primitive of the client's */
export class Tube extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = CLOUD;
		this.account = 0;
		this.there = true;
		this.process = 0;
		this.alpha = 45;
		this.radius = CLOUD.radius;
		this.from = vec3(0, 0, 0);
		this.to = vec3(0, 0, 0);
		this.triangles = Array.from({ length: 40 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind of LINE_LINKS
	 * @param {number} account the other end's account id
	 */
	start(kind, account) {
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		this.kind = kind;
		this.alpha = kind.alpha;
		this.radius = kind.radius;
		this.account = account;
		const at = this.state.master.render.position;
		this.from = vec3(at.x, at.y, at.z);
		const other = otherEnd(this.account);
		if (other) {
			const there = other.render.position;
			this.to = vec3(there.x, there.y, there.z);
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
		const at = master.render.position;
		this.render.position.x = at.x;
		this.render.position.y = at.y;
		this.render.position.z = at.z;
		this.process += 1;
		this.from = vec3(at.x, f(at.y - BELOW), at.z);
		this.brighten();
		const other = otherEnd(this.account);
		if (other) {
			const there = other.render.position;
			this.to = vec3(there.x, f(there.y - BELOW), there.z);
		} else {
			// once gone, it is never drawn again
			this.there = false;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** a tick's change of brightness (and EF_LINELINK3's of size) */
	brighten() {
		const process = this.process;
		if (this.kind.mode === FLASH) {
			if (process > 40) {
				this.alpha = Math.max(0, toInt16(this.alpha - 3));
			} else if (process < 20) {
				this.alpha = toInt16(this.alpha + 6);
			}
		} else if (this.kind.mode === SWELL) {
			if (process <= 80) {
				this.alpha = toInt16(this.alpha + 1);
			}
			this.radius = f(this.radius + f(sine(process % 360) * f(0.005)));
		} else {
			this.alpha = toInt16(this.alpha + (process % 10 < 5 ? 2 : -2));
		}
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || !this.there || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const { from, to } = this;
		let side = heading(f(from.x - to.x), f(from.z - to.z)) + 90;
		if (side >= 360) {
			side -= 360;
		}
		// it reaches the other end over its first 15 ticks
		let end = to;
		if (this.process < 15) {
			const t = sine(6 * this.process);
			end = vec3(
				f(f(f(to.x - from.x) * t) + from.x),
				f(f(f(to.y - from.y) * t) + from.y),
				f(f(f(to.z - from.z) * t) + from.z)
			);
		}
		const grey = [50, 50, 50];
		const half = toInt(this.alpha / 2);
		const round = this.radius;
		const { tube, sheath } = this.kind;
		const passes = this.kind.grey
			? [
					[round, half, grey, BLENDED],
					[f(round + round), half, grey, BLENDED]
				]
			: [
					[round, this.alpha, tube, ADDED],
					[f(round + round), 2 * this.alpha, sheath, ADDED]
				];
		for (const [radius, alpha, color, blend] of passes) {
			let last = null;
			for (let step = 0; step <= 10; step++) {
				const angle = step * 36;
				const across = f(radius * cosine(angle));
				const up = f(radius * sine(angle));
				const x = f(across * cosine(side));
				const z = f(across * sine(side));
				const start = vec3(f(x + from.x), f(up + from.y), f(z + from.z));
				const finish = vec3(f(end.x + x), f(end.y + up), f(end.z + z));
				if (last) {
					this.quad([last.start, start, finish, last.finish], toInt16(alpha), color, blend, out);
				}
				last = { start, finish };
			}
		}
	}

	/** two triangles of the picture (the client's RenderTeiRect), where they are */
	quad([one, two, three, four], alpha, color, blend, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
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

/** the master: on its character, sets the tube going on its first tick */
export class LineLinkEffect extends Effect {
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
		if (this.state.stateCnt === 0) {
			const kind = LINE_LINKS.get(this.state.type);
			if (kind.sound) {
				const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
				rt.g_soundMgr.PlayWave(
					kind.sound,
					f(position.x - player.x),
					0,
					f(position.z - player.z),
					250,
					40,
					1.0,
					0
				);
			}
			const tube = this.LaunchEffectPrim(PP.PP_LINELINK, vec3(0, 0, 0), Tube);
			this.state.currentPrimitive = tube;
			tube.state.renderFlag = 1 | 4;
			tube.state.duration = this.state.duration;
			tube.start(kind, this.state.deltaPos.y);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of LINE_LINKS.keys()) {
	registerRagEffect(id, LineLinkEffect);
}
