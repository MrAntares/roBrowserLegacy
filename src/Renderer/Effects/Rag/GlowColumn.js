/**
 * Renderer/Effects/Rag/GlowColumn.js
 *
 * A glowing picture standing over a character, facing the camera: Glass Wall 4's tree (Heal.js' EF_GLASSWALL4), the
 * client's TexturedColumn of kind 30, its PP_GLOW_FOLLOW primitive moved by PrimGlowFollow and drawn by
 * RenderPolygonFrames.
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/HealDiff.test.js checks it against
 * the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a square of the picture 36 out from its middle to each corner, its bottom edge at the height the
 * character stood at the start, keeping to the character along the ground, turned to face the camera; light green
 * (205, 255, 205) and over it a copy breathing by a twentieth (a degree of its beat a tick) in green (105, 255, 105),
 * both added. Its alpha rises 3 a tick to 60 over its first 29 ticks, and stays.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: one at the start (a turn it never uses).
 */

import Primitive from '../RagEffect/Primitive.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

const sine = degrees => rt.g_angleTables[786 + degrees];
const cosine = degrees => rt.g_angleTables[1508 + degrees];

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** from its middle to each corner */
const REACH = 36;
/** its corners' angles, its first at 135 degrees, each a quarter turn back */
const CORNERS = [135, 45, 315, 225];
const BRIGHTEST = 60;

export class GlowColumn extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.alpha = 0;
		/** its beat, in degrees */
		this.beat = 0;
		/** the height it stands at */
		this.floor = 0;
		this.at = vec3(0, 0, 0);
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} spot where the character is at the start (its height is kept)
	 */
	stand(texture, spot) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.floor = spot.y;
		// (a turn, never used)
		random(360);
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
		const position = this.render.position;
		[position.x, position.y, position.z] = [
			master.render.position.x,
			master.render.position.y,
			master.render.position.z
		];
		if (++this.process < 30) {
			this.alpha = Math.min(this.alpha + 3, BRIGHTEST);
		}
		this.beat += 1;
		if (this.beat >= 360) {
			this.beat -= 360;
		}
		this.at = vec3(position.x, this.floor, position.z);
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** its square so far out, standing up from its bottom edge and facing the camera, at its place */
	square(reach) {
		const corners = CORNERS.map(angle => vec3(f(reach * cosine(angle)), 0, f(reach * sine(angle))));
		const top = Math.max(...corners.map(corner => corner.z));
		return corners.map(corner => {
			corner.z = f(corner.z - top);
			towardScreen(corner, this.yaw, this.pitch);
			return vec3(f(corner.x + this.at.x), f(corner.y + this.at.y), f(corner.z + this.at.z));
		});
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const [one, two, three, four] = this.square(REACH);
		teiRect(this, [two, one, four, three], this.alpha, [205, 255, 205], ADDED, out);
		const breathing = f(f(f(REACH * sine(toInt(this.beat))) * f(0.05)) + REACH);
		const [first, second, third, fourth] = this.square(breathing);
		teiRect(this, [second, first, fourth, third], this.alpha, [105, 255, 105], ADDED, out);
	}
}
