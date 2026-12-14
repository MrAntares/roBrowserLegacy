/**
 * Renderer/Effects/Rag/FanBeam.js
 *
 * Beams of light bursting out from a hit or a caster: the bash bursts (EF_BASH3D to EF_BASH3D6), True Sight
 * (EF_TRUESIGHT) and the Wind Hawk's Wild Walk (EF_WH_WILD_WALK), 8 ids (CRagEffect's TexturedQuadSpin, its
 * PP_BASH3D primitive drawn by RenderFanBeam).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FanBeamDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and
 * what it does to the caster, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on the first tick, some sets (5 to 12) of four beams, each a narrow fan of effect\alpha_center.tga
 * (alpha_center_green.tga for Wild Walk) from a point 12 up at the caster, a quarter turn apart and turned a
 * further 22 degrees each set (7 for True Sight and Wild Walk), each beam's plane tipped at random; each beam is
 * two fans, a narrow one and round it a wider one, in the kind's two colours (FANS). Each beam brightens for 10
 * ticks and then fades, as it lengthens: 3 a tick (EF_BASH3D2, EF_BASH3D6, True Sight, Wild Walk), or 15% a tick
 * from a moment's wait (24 ticks) for the others. The beams follow the caster; some bursts also sound, and light
 * or tint the caster, for a while.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: one per beam (its tip), as the client draws them, set by set.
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

/** where the beams start: 12 up */
const ORIGIN = -12;
const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/**
 * Each kind: how its beams grow and fade (grow: 3 a tick, or times 1.15 after a wait; brighten, by so much a tick
 * for 10 ticks; fade, by so much a tick from the tick after fadeAfter), and its two fans: their half widths in
 * degrees, colours, blends, and whether they draw in front of everything (onTop).
 */
const KINDS = new Map([
	[
		0,
		{
			wait: true,
			brighten: 20,
			fade: 15,
			fadeAfter: 12,
			fans: [
				{ half: 2, color: [0, 250, 250], blend: ADDED },
				{ half: 5, color: [250, 0, 0], blend: ADDED }
			]
		}
	],
	[
		2,
		{
			brighten: 10,
			fade: 3,
			fadeAfter: 11,
			fans: [
				{ half: 1, color: [0, 0, 250], blend: ADDED },
				{ half: 2, color: [250, 250, 0], blend: ADDED }
			]
		}
	],
	[
		3,
		{
			brighten: 6,
			fade: 1,
			fadeAfter: 11,
			fans: [
				{ half: 2, color: [250, 250, 250], blend: ADDED },
				{ half: 5, color: [250, 250, 250], blend: BLENDED }
			]
		}
	],
	[
		4,
		{
			wait: true,
			brighten: 20,
			fade: 15,
			fadeAfter: 12,
			fans: [
				{ half: 2, color: [0, 0, 250], blend: ADDED },
				{ half: 5, color: [250, 250, 0], blend: BLENDED }
			]
		}
	],
	[
		5,
		{
			wait: true,
			brighten: 20,
			fade: 15,
			fadeAfter: 12,
			fans: [
				{ half: 2, color: [50, 50, 50], blend: ADDED },
				{ half: 5, color: [250, 250, 250], blend: BLENDED }
			]
		}
	],
	[
		6,
		{
			brighten: 10,
			fade: 3,
			fadeAfter: 11,
			fans: [
				{ half: 2, color: [0, 0, 255], blend: ADDED, onTop: true },
				{ half: 5, color: [50, 50, 255], blend: ADDED, onTop: true }
			]
		}
	]
]);

/** a set of four beams */
export class Beams extends Primitive {
	constructor() {
		super();
		this.kind = KINDS.get(0);
		this.texture = null;
		this.beams = [];
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} set which set of the burst it is
	 * @param {number} kind of KINDS
	 * @param {number} turn degrees between sets
	 */
	burst(texture, set, kind, turn) {
		this.kind = KINDS.get(kind);
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.beams = [0, 1, 2, 3].map(index => ({
			// a moment's wait for the beams that grow by 15% a tick
			process: this.kind.wait ? -24 : 0,
			length: 2,
			angle: toInt16(index * 90 + set * turn),
			tip: toInt16(Math.max(rt.rand() % 360, 0)),
			alpha: 0
		}));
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
		const kind = this.kind;
		for (const beam of this.beams) {
			beam.process += 1;
			if (beam.process <= 0) {
				continue;
			}
			if (beam.process <= 10) {
				beam.alpha = toInt16(beam.alpha + kind.brighten);
			} else if (beam.process > kind.fadeAfter) {
				beam.alpha = Math.max(0, toInt16(beam.alpha - kind.fade));
			}
			beam.length = kind.wait ? f(beam.length * f(1.15)) : f(beam.length + 3);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		for (const beam of this.beams) {
			if (beam.alpha <= 0) {
				continue;
			}
			for (const fan of this.kind.fans) {
				this.fan(beam, fan, out);
			}
		}
	}

	/** a fan of a beam: from the origin out to two edges, so many degrees either side of the beam */
	fan(beam, fan, out) {
		const half = fan.half;
		const left = beam.angle - half < 0 ? beam.angle - half + 360 : beam.angle - half;
		const right = beam.angle + half >= 360 ? beam.angle + half - 360 : beam.angle + half;
		const edge = angle => {
			const across = f(cosine(angle) * beam.length);
			return vec3(
				f(cosine(beam.tip) * across),
				f(f(sine(beam.tip) * across) + ORIGIN),
				f(sine(angle) * beam.length)
			);
		};
		const origin = vec3(0, ORIGIN, 0);
		this.quad([edge(left), edge(right), origin, origin], beam.alpha, fan, out);
	}

	/** two triangles of the texture: the client's RenderTeiRect */
	quad(corners, alpha, fan, out) {
		const at = this.render.position;
		const [first, second, third, fourth] = corners.map(point =>
			vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z))
		);
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = fan.color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? fan.blend : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const corner = (point, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, vertex);
			vertex.diffuse = argb;
			vertex.u = u;
			vertex.v = v;
			if (fan.onTop) {
				vertex.z = f(1e-9);
				vertex.rhw = 1;
			}
			return vertex;
		};
		this.submit([corner(first, 0, 1), corner(second, 1, 1), corner(third, 1, 0)], destination, out);
		this.submit([corner(fourth, 0, 0), corner(third, 1, 0), corner(first, 0, 1)], destination, out);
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

const ALPHA_CENTER = 'effect\\alpha_center.tga';

/**
 * Each id: its sets of beams and their kind and texture; its sound (and the tick it plays, from the caster);
 * what it does to the caster from tick to tick: its flag 1 or 8, and a colour
 */
export const FAN_BEAMS = new Map([
	[
		EF.EF_BASH3D,
		{
			sets: 5,
			kind: 0,
			sound: [22, 'effect\\\xbc\xbc\xc5\xa9\xb8\xae\xc6\xc4\xc0\xcc\xbd\xba.wav'],
			mark: { from: 20, to: 40, flag: 8, color: [255, 200, 200] }
		}
	],
	[
		EF.EF_BASH3D2,
		{
			sets: 8,
			kind: 2,
			sound: [5, 'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav'],
			mark: { from: 5, to: 35, flag: 1 }
		}
	],
	[
		EF.EF_BASH3D3,
		{
			sets: 6,
			kind: 4,
			sound: [0, 'effect\\\xc7\xec\xb5\xe5 \xc5\xa9\xb7\xaf\xbd\xac.wav'],
			mark: { from: 20, to: 50, flag: 8, color: [255, 255, 200] }
		}
	],
	[
		EF.EF_BASH3D4,
		{
			sets: 6,
			kind: 5,
			sound: [22, 'effect\\\xba\xf1\xc6\xae \xc1\xb6\xc0\xce\xc6\xae.wav'],
			mark: { from: 20, to: 50, flag: 8, color: [255, 255, 255] }
		}
	],
	[EF.EF_BASH3D5, { sets: 6, kind: 5, sound: [0, 'effect\\\xb4\xf5\xbd\xba\xc6\xae\xbc\xa6.wav'] }],
	[EF.EF_BASH3D6, { sets: 8, kind: 6, sound: [5, 'effect\\mon_\xb8\xcd\xb7\xe6\xb0\xfa\xb0\xad.wav'] }],
	[EF.EF_TRUESIGHT, { sets: 12, kind: 3, sound: [0, 'effect\\hunter_detecting.wav'] }],
	[EF.EF_WH_WILD_WALK, { sets: 12, kind: 3, texture: 'effect\\WINDHAWK\\WH_WILD_WALK\\alpha_center_green.tga' }]
]);

/** the master: follows the caster, bursts on its first tick, and sounds and marks the caster in time */
export class FanBeamEffect extends Effect {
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
		const effect = FAN_BEAMS.get(this.state.type);
		const count = this.state.stateCnt;
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		if (effect.sound && count === effect.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(this.render.position.x - player.x);
			const z = f(this.render.position.z - player.z);
			rt.g_soundMgr.PlayWave(effect.sound[1], x, 0, z, 250, 40, 1.0, 0);
		}
		if (count === 0) {
			// the sets turn 7 degrees apart for the slow kind, else 22
			const turn = effect.kind === 3 ? 7 : 22;
			for (let set = 0; set < effect.sets; set++) {
				const beams = this.LaunchEffectPrim(PP.PP_BASH3D, vec3(0, 0, 0), Beams);
				this.state.currentPrimitive = beams;
				beams.state.renderFlag = 1 | 4;
				beams.state.duration = this.state.duration;
				beams.burst(effect.texture || ALPHA_CENTER, set, effect.kind, turn);
			}
		}
		const mark = effect.mark;
		if (mark && count >= mark.from && count <= mark.to) {
			if ((actor.render.flags & mark.flag) === 0) {
				actor.render.flags = (actor.render.flags + mark.flag) >>> 0;
			}
			if (mark.color) {
				actor.SetColor(-1, ...mark.color);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of FAN_BEAMS.keys()) {
	registerRagEffect(id, FanBeamEffect);
}
