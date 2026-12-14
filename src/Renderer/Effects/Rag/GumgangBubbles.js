/**
 * Renderer/Effects/Rag/GumgangBubbles.js
 *
 * The bubbles that float round a character under Steel Body and its kin: EF_GUMGANG, EF_STEELBODY, EF_GUMGANGNPC,
 * EF_DOUBLEGUMGANG, EF_DOUBLEGUMGANG2 and EF_DOUBLEGUMGANG3, 6 ids (CRagEffect's SuperSlashFan, its PP_GUMGANG
 * primitive drawn by RenderOrbitIcons, and SuperSlashSpread, its PP_DOUBLEGUMGANG drawn by RenderDoubleGumGang; both
 * moved by PrimFloatingBubbles).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GumgangBubblesDiff.test.js checks
 * every id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, on the character, for as long as the effect lasts:
 * - 1 to 4 rings (EF_GUMGANG 1, EF_STEELBODY 4, EF_GUMGANGNPC and the EF_DOUBLEGUMGANGs 2) of 4 bubbles each, every
 *   bubble one of super1 to super5.bmp, facing the camera, 4 out from the middle at a random heading and up to 9 up;
 * - each bubble fades in by 25 a tick for 9 ticks and out by 12 a tick after, and when nearly gone starts again at
 *   a new heading, picture and height (3 to 10 up); the four of a ring start at 70, 130, 190 and 250 (the
 *   EF_DOUBLEGUMGANGs' 40, 80, 120 and 160), already fading;
 * - EF_GUMGANG, EF_STEELBODY and EF_DOUBLEGUMGANG count frames with no tick as ticks, the others not;
 * - EF_GUMGANG's and EF_STEELBODY's are blue, EF_GUMGANGNPC's red, 7 across;
 * - the EF_DOUBLEGUMGANGs' are 4 across, drawn three times (1, 1.2 and 2 times the size: blue, red, or grey for
 *   EF_DOUBLEGUMGANG2), and none brighter than the ticks it has been going;
 * - which way round a bubble's picture lies depends on its picture and on whether it is in front of the character;
 *   all are added, drawn a little nearer than they are, and raised by the character's name offset.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint16, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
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

const SOURCE_BLEND = 5;
const ADDED = 2;

/** how far out from the middle a bubble floats */
const ORBIT = 4;

/** how much nearer than they are the bubbles are drawn */
const NEARER = 4.5000000682193786e-5;

const PICTURES = [1, 2, 3, 4, 5].map(index => `effect\\super${index}.bmp`);

const BLUE = [[100, 100, 255], 1];

/**
 * each id: its primitive, whether its master goes on in frames with no tick (counting them too), how many rings, the bubbles' half size, the four's first alphas, its layers ([colour,
 * size]), and whether none is brighter than the ticks it has been going
 */
export const BUBBLES = new Map([
	[
		EF.EF_GUMGANG,
		{ type: PP.PP_GUMGANG, everyFrame: true, rings: 1, size: 3.5, alphas: [70, 130, 190, 250], layers: [BLUE] }
	],
	[
		EF.EF_STEELBODY,
		{ type: PP.PP_GUMGANG, everyFrame: true, rings: 4, size: 3.5, alphas: [70, 130, 190, 250], layers: [BLUE] }
	],
	[
		EF.EF_GUMGANGNPC,
		{ type: PP.PP_GUMGANG, rings: 2, size: 3.5, alphas: [70, 130, 190, 250], layers: [[[255, 20, 20], 1]] }
	],
	...[
		[EF.EF_DOUBLEGUMGANG, true, [255, 100, 100], [120, 0, 0]],
		[EF.EF_DOUBLEGUMGANG2, false, [90, 90, 80], [60, 60, 50], [30, 30, 20]],
		[EF.EF_DOUBLEGUMGANG3, false, [100, 100, 255], [0, 0, 120]]
	].map(([id, everyFrame, first, second, third = second]) => [
		id,
		{
			type: PP.PP_DOUBLEGUMGANG,
			everyFrame,
			rings: 2,
			size: 2,
			alphas: [40, 80, 120, 160],
			layers: [
				[first, 1],
				[second, f(1.2)],
				[third, 2]
			],
			capped: true
		}
	])
]);

/** a ring of four bubbles */
function ring(alphas) {
	return alphas.map(alpha => {
		const y = -random(10);
		const picture = random(5);
		const angle = random(360);
		return { age: 10, alpha, picture, angle, y };
	});
}

/** the rings of bubbles, a primitive of the client's */
export class Bubbles extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.kind = BUBBLES.get(EF.EF_GUMGANG);
		this.rings = [];
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 96 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {object} kind of BUBBLES */
	start(kind) {
		this.kind = kind;
		this.textures = PICTURES.map(name => rt.g_texMgr.Load(name, 0, 0, 1, 0));
		for (let index = 0; index < kind.rings; index++) {
			this.rings.push({ process: 0, bubbles: ring(kind.alphas), raised: 0 });
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const each of this.rings) {
			each.process += 1;
			for (const bubble of each.bubbles) {
				bubble.age = f(bubble.age + 1);
				if (bubble.age < 10) {
					bubble.alpha = f(bubble.alpha + 25);
				} else {
					bubble.alpha = f(bubble.alpha - 12);
					if (bubble.alpha < 12) {
						// it starts again
						bubble.age = 0;
						bubble.alpha = 0;
						bubble.angle = random(360);
						bubble.picture = random(5);
						bubble.y = -3 - random(8);
					}
				}
			}
			if (master.state.parent) {
				each.raised = master.state.parent.GetNameOffset();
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
		for (const each of this.rings) {
			for (const [color, scale] of this.kind.layers) {
				const reach = f(this.kind.size * scale);
				const corners = [45, 135, 225, 315].map(angle => {
					const point = vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle)));
					towardScreen(point, this.yaw, this.pitch);
					return point;
				});
				for (const bubble of each.bubbles) {
					this.bubble(bubble, each, corners, color, out);
				}
			}
		}
	}

	/** a bubble: its picture one way round or the other, as it is in front of the character or behind */
	bubble(bubble, each, [one, two, three, four], color, out) {
		const difference = toInt(f(bubble.angle - this.yaw));
		const front = (difference < 70 && difference > -80) || difference < -270 || difference > 270;
		const plain = bubble.picture === 0 || bubble.picture === 2;
		const x = f(cosine(bubble.angle) * ORBIT);
		const z = f(sine(bubble.angle) * ORBIT);
		const placed = point => vec3(f(point.x + x), f(f(point.y + bubble.y) - each.raised), f(point.z + z));
		const corners = (plain === front ? [one, two, three, four] : [two, one, four, three]).map(placed);
		let alpha = toInt(bubble.alpha);
		if (this.kind.capped && alpha > each.process) {
			alpha = each.process;
		}
		this.quad(corners, toInt16(alpha), this.textures[bubble.picture], color, out);
	}

	/** two triangles of a picture (the client's RenderTeiRect), round the character */
	quad([one, two, three, four], alpha, texture, color, out) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? ADDED : channels[3]) >>> 0;
		const argb = (((((((alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const at = this.render.position;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)), out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			result.rhw = f(result.rhw + NEARER);
			result.z = rt.RhwToDepth(result.rhw);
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

/** the master: on its character, sets the bubbles going on its first tick */
export class GumgangBubblesEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const kind = BUBBLES.get(this.state.type);
		if (rt.g_updateTick === 0 && !kind.everyFrame) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt === 0) {
			const bubbles = this.LaunchEffectPrim(kind.type, vec3(0, 0, 0), Bubbles);
			this.state.currentPrimitive = bubbles;
			bubbles.state.renderFlag = 1 | 4;
			bubbles.state.duration = this.state.duration;
			bubbles.start(kind);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of BUBBLES.keys()) {
	registerRagEffect(id, GumgangBubblesEffect);
}
