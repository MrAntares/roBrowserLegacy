/**
 * Renderer/Effects/Rag/FloorSlash.js
 *
 * Slashes laid over the ground through a character, the way of its target (EF_CHEMICAL2), 1 id (CRagEffect's
 * SlashFan, its PP_CHEMICAL2 primitives moved by PrimChemical2 and drawn by RenderFloorRect).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/FloorSlashDiff.test.js checks it
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound, the
 * screen's shake and the character's colour, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at the effect's 40th tick, eight strips of effect\\slash01.tga flat on the ground, 2 wide and 200
 * long, centred on the character and running toward the target; four to its one side, 15 to 22.5 out, four to the
 * other. They follow the character, blended in white, brightening 4 a tick for 20 ticks and from the 51st fading 2
 * a tick. At the 44th tick the screen shakes and a sound plays; from the 20th to the 120th the character is tinted
 * yellow.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { heading } from './CloudTrail.js';
import { BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

/** the game mode's message that shakes the screen */
const QUAKE = 122;

/** the tick the slashes are laid */
const LAID = 40;

/** half a strip's length, and its width either side of its line */
const REACH = 100;
const BACK = 1;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a point out along a heading, and moved by an offset */
function along(angle, length, offset) {
	return vec3(f(f(length * cosine(angle)) + offset.x), 0, f(f(length * sine(angle)) + offset.z));
}

/** four strips to one side of the character */
export class Slashes extends Primitive {
	constructor() {
		super();
		this.texture = rt.g_texMgr.Load('effect\\slash01.tga', 0, 0, 1, 0);
		this.slashes = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} side 1 for the left of the way to the target, -1 for the right
	 * @param {object} at vec3, the master's position
	 * @param {object} target vec3
	 */
	lay(side, at, target) {
		for (let index = 0; index < 4; index++) {
			const out = side < 0 ? f(-15 - f(index * 2.5)) : f(f(index * 2.5) + 15);
			const way = heading(f(target.x - at.x), f(target.z - at.z)) % 360;
			this.slashes.push({ process: 0, alpha: 0, out, way });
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
		for (const slash of this.slashes) {
			++slash.process;
			if (slash.process <= 20) {
				slash.alpha = toInt16(slash.alpha + 4);
			} else if (slash.process > 50) {
				slash.alpha = Math.max(toInt16(slash.alpha - 2), 0);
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
		const at = this.render.position;
		for (const slash of this.slashes) {
			if (slash.alpha <= 0) {
				continue;
			}
			const way = slash.way;
			const right = (way + 270) % 360;
			const left = (way + 90) % 360;
			const back = (way + 180) % 360;
			const shift = { x: f(slash.out * cosine(right)), z: f(slash.out * sine(right)) };
			const near = { x: f(f(BACK * cosine(right)) + shift.x), z: f(f(BACK * sine(right)) + shift.z) };
			const far = { x: f(f(BACK * cosine(left)) + shift.x), z: f(f(BACK * sine(left)) + shift.z) };
			const corners = [
				along(way, REACH, far),
				along(back, REACH, far),
				along(back, REACH, near),
				along(way, REACH, near)
			];
			const placed = corners.map(point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z)));
			teiRect(this, placed, slash.alpha, [255, 255, 255], BLENDED, out);
		}
	}
}

/** the master: it follows its character; the slashes, the shake, the sound and the tint */
export class FloorSlashEffect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		const tick = this.state.stateCnt;
		if (tick === LAID) {
			for (const side of [-1, 1]) {
				const slashes = this.LaunchEffectPrim(PP.PP_CHEMICAL2, vec3(0, 0, 0), Slashes);
				this.state.currentPrimitive = slashes;
				slashes.state.renderFlag = (slashes.state.renderFlag | 0x200) >>> 0;
				slashes.state.duration = this.state.duration;
				slashes.lay(side, at, this.state.deltaPos);
			}
			at.y = f(at.y - 9);
		}
		if (tick === 44) {
			rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
			at.x = actor.render.position.x;
			at.y = actor.render.position.y;
			at.z = actor.render.position.z;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const wave = 'effect\\\xbf\xac\xc1\xd6\xba\xd8\xb0\xdd.wav';
			rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		if (tick >= 20 && tick <= 120) {
			if ((actor.render.flags & 8) === 0) {
				actor.render.flags = (actor.render.flags + 8) >>> 0;
			}
			actor.SetColor(-1, 255, 255, 150);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_CHEMICAL2, FloorSlashEffect);
