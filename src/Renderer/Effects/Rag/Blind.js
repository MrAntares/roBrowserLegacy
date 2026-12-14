/**
 * Renderer/Effects/Rag/Blind.js
 *
 * The dark that closes round a blinded character (EF_BLIND) and the Devil card's darkness (EF_DEVIL1 to
 * EF_DEVIL10), 11 ids (CRagEffect's BLIND, its PP_BLIND primitive drawn by RenderBlind).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/BlindDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square hole of effect\fullb.tga (dark round its edges) and round it a frame of
 * effect\white02.bmp 100 wide, all facing the camera (as it stood at the last tick), in near black (10, 10, 10;
 * 30, 30, 30 for the Devil card), blended over what is behind; it fades in a step a tick, to 255. The hole is 65
 * across each way for EF_BLIND, and 130 down to 40 for EF_DEVIL1 to EF_DEVIL10. It follows the character, 9 lower
 * on its first tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';

const f = Math.fround;

const SOURCE_BLEND = 5;
/** D3DBLEND_INVSRCALPHA: blended over what is behind */
const BLENDED = 6;
/** the frame's width round the hole */
const FRAME = 100;
const HOLE = 0;
const EDGE = 1;

/** the darkness */
export class Darkness extends Primitive {
	constructor() {
		super();
		this.textures = [null, null];
		this.size = 65;
		this.shade = 10;
		this.alpha = 0;
		this.turn = { yaw: 0, pitch: 0 };
		this.triangles = Array.from({ length: 16 }, () => makeStruct('RenderTriangle'));
	}

	/** @param {number} devil 0 for EF_BLIND, else the Devil card's 1 to 10 */
	close(devil) {
		this.textures = [
			rt.g_texMgr.Load('effect\\fullb.tga', 0, 0, 1, 0),
			rt.g_texMgr.Load('effect\\white02.bmp', 0, 0, 1, 0)
		];
		this.size = devil === 0 ? 65 : f(140 - devil * 10);
		this.shade = devil === 0 ? 10 : 30;
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		this.turn = cameraTurn();
		this.render.position.x = master.render.position.x;
		this.render.position.y = master.render.position.y;
		this.render.position.z = master.render.position.z;
		if (this.alpha < 255) {
			this.alpha = toInt16(this.alpha + 1);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		if (this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const near = this.size;
		const far = f(near + FRAME);
		// the hole: four quarters from the middle out
		for (const [x, z] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1]
		]) {
			const across = x * near;
			const down = z * near;
			this.quad([vec3(0, 0, 0), vec3(0, 0, down), vec3(across, 0, down), vec3(across, 0, 0)], HOLE, out);
		}
		// the frame: four strips round it
		this.quad([vec3(near, 0, -near), vec3(far, 0, -near), vec3(far, 0, far), vec3(near, 0, far)], EDGE, out);
		this.quad([vec3(near, 0, near), vec3(near, 0, far), vec3(-far, 0, far), vec3(-far, 0, near)], EDGE, out);
		this.quad([vec3(-near, 0, near), vec3(-far, 0, near), vec3(-far, 0, -far), vec3(-near, 0, -far)], EDGE, out);
		this.quad([vec3(-near, 0, -near), vec3(-near, 0, -far), vec3(far, 0, -far), vec3(far, 0, -near)], EDGE, out);
	}

	/** a quad of a texture, its four corners in turn, faced to the camera */
	quad(corners, texture, out) {
		const at = this.render.position;
		const [first, second, third, fourth] = corners.map(point => {
			towardScreen(point, this.turn.yaw, this.turn.pitch);
			return vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		});
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = [0, 1, 2].map(channel =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : this.shade
		);
		const destination = (channels[3] === -1 ? BLENDED : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const corner = (point, u, v) => {
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, vertex);
			vertex.diffuse = argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		this.submit([corner(first, 0, 1), corner(second, 1, 1), corner(third, 1, 0)], texture, destination, out);
		this.submit([corner(fourth, 0, 0), corner(third, 1, 0), corner(first, 0, 1)], texture, destination, out);
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, texture, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.textures[texture];
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

/** each id: 0 for EF_BLIND, else the Devil card's darkness 1 to 10 */
export const BLIND_EFFECTS = new Map([
	[EF.EF_BLIND, 0],
	[EF.EF_DEVIL1, 1],
	[EF.EF_DEVIL2, 2],
	[EF.EF_DEVIL3, 3],
	[EF.EF_DEVIL4, 4],
	[EF.EF_DEVIL5, 5],
	[EF.EF_DEVIL6, 6],
	[EF.EF_DEVIL7, 7],
	[EF.EF_DEVIL8, 8],
	[EF.EF_DEVIL9, 9],
	[EF.EF_DEVIL10, 10]
]);

/** the master: follows the character, and on its first tick (9 lower then) lets the dark in */
export class BlindEffect extends Effect {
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
			const dark = this.LaunchEffectPrim(PP.PP_BLIND, vec3(0, 0, 0), Darkness);
			this.state.currentPrimitive = dark;
			dark.state.renderFlag = (dark.state.renderFlag | 0x200) >>> 0;
			dark.state.duration = this.state.duration;
			dark.close(BLIND_EFFECTS.get(this.state.type));
			this.render.position.y = f(this.render.position.y - 9);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of BLIND_EFFECTS.keys()) {
	registerRagEffect(id, BlindEffect);
}
