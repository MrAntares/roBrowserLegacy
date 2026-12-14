/**
 * Renderer/Effects/Rag/Mavka.js
 *
 * Mavka's wisps: copies of the mavka sprite drifting round where a character was (EF_SPR_PARTICLE, faint;
 * EF_SPR_PARTICLE2, brighter), 2 ids (CRagEffect's Mavka, its PP_WANDERING_SLOTS primitives moved by
 * PrimWanderingSlots and drawn by RenderSegmentSpriteTrail).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MavkaDiff.test.js checks every id
 * against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprite, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: one set a tick for 10 ticks, each where the character then was, 0.3 times the size, looping a frame
 * every 8 ticks. A set has four wisps of three copies each, which drift apart on the screen 2 pixels a tick along
 * six angles that wander toward random goals (2 degrees a tick); each copy is drawn in its own colours (the middle
 * one at half alpha) with a glow behind it, 2 pixels larger all round, pale green (EF_SPR_PARTICLE2's bright green).
 * The set brightens for 29 ticks (to 10, or 100: each wisp adds to it, 1 or 3 a tick) and dims over its last 30 (3 a
 * tick each); one made after the first tick also fades out over the effect's time left.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { EffectSprite } from './SpriteEffect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

export const MAVKA = '\xb8\xf3\xbd\xba\xc5\xcd\\mavka';

/** each id: whether brighter */
export const MAVKAS = new Map([
	[EF.EF_SPR_PARTICLE, false],
	[EF.EF_SPR_PARTICLE2, true]
]);

/** a copy in its own colours, and its glow (the client's render flags for each) */
const COPY = 0x101;
const GLOW = 5;

/** the glow's colours */
const PALE = 0x64ff64;
const BRIGHT = 0x0aff0a;

/** a wisp: three copies, at screen offsets, and the six angles they move by and their goals */
function wisp() {
	const angles = Array.from({ length: 6 }, () => rt.rand() % 360);
	const goals = Array.from({ length: 6 }, () => rt.rand() % 360);
	return { offsets: [vec3(0, 0, 0), vec3(0, 0, 0), vec3(0, 0, 0)], angles, goals, age: 0 };
}

/** a set of four wisps */
export class Wisps extends EffectSprite {
	/** @param {boolean} bright */
	gather(bright) {
		const s = this.state;
		this.bright = bright;
		this.wisps = [];
		for (let index = 0; index < 4; index++) {
			this.wisps.push(wisp());
		}
		s.size = f(0.3);
		s.alpha = 0;
		this.alphaSpeed = 0;
		this.fading = false;
		this.SetSpriteName(`${MAVKA}.spr`);
		this.SetActionName(`${MAVKA}.act`);
		s.animSpeed = 8;
		s.renderFlag = (s.renderFlag | 512) >>> 0;
		this.SetAction(0, 16, 1);
		this.spot = { ...this.render.position };
	}

	onProcess() {
		const s = this.state;
		const master = s.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const one of this.wisps) {
			one.age += 1;
			if (one.age < 30) {
				s.alpha = this.bright ? Math.min(100, f(s.alpha + 3)) : Math.min(10, f(s.alpha + 1));
			} else if (one.age > s.duration - 30) {
				s.alpha = Math.max(0, f(s.alpha - 3));
			}
			for (let axis = 0; axis < 6; axis++) {
				if (one.goals[axis] > one.angles[axis]) {
					one.angles[axis] = f(one.angles[axis] + 2);
					if (one.angles[axis] >= one.goals[axis]) {
						one.goals[axis] = rt.rand() % 360;
					}
					if (one.angles[axis] >= 360) {
						one.angles[axis] = f(one.angles[axis] - 360);
					}
				} else {
					one.angles[axis] = f(one.angles[axis] - 2);
					if (one.angles[axis] <= one.goals[axis]) {
						one.goals[axis] = rt.rand() % 360;
					}
					if (one.angles[axis] < 0) {
						one.angles[axis] = f(one.angles[axis] + 360);
					}
				}
			}
			const [first, middle, last] = one.offsets;
			const angle = axis => toInt(one.angles[axis]);
			first.x = f(first.x + f(2 * cosine(angle(0))));
			first.y = f(first.y + f(2 * sine(angle(1))));
			middle.x = f(middle.x - f(2 * cosine(angle(2))));
			middle.y = f(middle.y + f(2 * sine(angle(3))));
			last.x = f(last.x - f(2 * cosine(angle(4))));
			last.y = f(last.y - f(2 * sine(angle(5))));
		}
		this.fadeOut(master);
		this.animate();
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** once it would outlast its master by more than a tick, it fades out over the master's time left */
	fadeOut(master) {
		const s = this.state;
		const left = master.state.duration - master.state.stateCnt;
		if (!this.fading && s.duration - s.stateCnt > left + 1) {
			this.fading = true;
			this.alphaSpeed = -f(s.alpha / left);
		}
		s.alpha = Math.min(s.maxAlpha, Math.max(s.minAlpha, f(this.alphaSpeed + s.alpha)));
	}

	draw() {
		const s = this.state;
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || !(s.alpha > 0)) {
			return;
		}
		const view = cameraView().values;
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const alpha = toUint16(toInt(s.alpha));
		const position = this.spot;
		const scale = s.size;
		const glow = (((toUint32(alpha) << 24) >>> 0) + (this.bright ? BRIGHT : PALE)) >>> 0;
		for (const one of this.wisps) {
			const depth = f(
				f(f(f(position.y * view[5]) + f(position.x * view[2])) + f(position.z * view[8])) + view[11]
			);
			const screenX = { v: 0 };
			const screenY = { v: 0 };
			const rhw = { v: 0 };
			rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
			const d = rt.g_renderer.ScaleDistance(rhw.v);
			const x = screenX.v;
			const y = screenY.v;
			const { width, height } = rt.g_renderer.viewport;
			const frame = action.Frame(this.render.previousAnimation, this.render.curMotion);
			for (let index = 0; index < frame.cellCount; ++index) {
				const cell = frame.Cell(index);
				if (cell.image === -1) {
					continue;
				}
				const image = sprite.images[cell.imageType][cell.image];
				const bottom = f(
					(Math.imul(image.doubleHeight + 1, image.height) + cell.y) * scale * cell.scaleY * d + y
				);
				const top = f(cell.y * scale * cell.scaleY * d + y);
				if (top >= height || bottom <= 0) {
					continue;
				}
				const near = f(cell.x * scale * cell.scaleX * d + x);
				const far = f((Math.imul(image.doubleWidth + 1, image.width) + cell.x) * scale * cell.scaleX * d + x);
				// a mirrored layer runs from its far edge back
				const [left, right] = cell.mirrored & 1 ? [far, near] : [near, far];
				if (cell.mirrored & 1 ? right >= width || left <= 0 : left >= width || right <= 0) {
					continue;
				}
				const { red, green, blue } = cell.colorChannels;
				const rgb = (((red << 8) >>> 0) + green) * 256 + blue;
				const color = (((toUint8(alpha) << 24) >>> 0) + rgb) >>> 0;
				const half = (((toUint32(toInt(toInt16(alpha) / 2)) << 24) >>> 0) + rgb) >>> 0;
				const angle = f(cell.rotation + s.roll);
				const edges = {
					top,
					left,
					bottom,
					right,
					y,
					depth,
					angle,
					image,
					glow,
					palette: rt.ref(sprite, 'palette')
				};
				const [first, middle, last] = one.offsets;
				this.copy(first, edges, color);
				this.copy(middle, edges, half);
				this.copy(last, edges, color);
			}
		}
	}

	/** a copy at a screen offset, and its glow */
	copy(offset, edges, color) {
		this.quad(offset, edges, 0, f(1e-4), color, COPY);
		this.quad(offset, edges, 2, f(2e-4), edges.glow, GLOW);
	}

	/** the client's DrawTrailSpriteQuad */
	quad(offset, edges, border, bias, color, flags) {
		const { top, left, bottom, right, y, depth, angle, image, palette } = edges;
		const quad = makeStruct('SpriteQuad');
		quad.image = image;
		quad.top = f(offset.y + f(top - border));
		quad.bottom = f(offset.y + f(bottom + border));
		quad.left = f(offset.x + f(left - border));
		quad.right = f(offset.x + f(right + border));
		quad.color = color;
		quad.bottomRhw = f(f(1 / f(f(f(bottom - y) * rt.cameraTangent()) + depth)) + bias);
		quad.topRhw = f(f(1 / f(f(f(top - y) * rt.cameraTangent()) + depth)) + bias);
		quad.angle = angle;
		this.DrawQuad(quad, palette, flags, 0, 0, 0);
	}
}

/** the master: on its character; a set of wisps a tick for its first 10 */
export class MavkaEffect extends Effect {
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
		if (this.state.stateCnt < 10) {
			const wisps = this.LaunchEffectPrim(PP.PP_WANDERING_SLOTS, vec3(0, 0, 0), Wisps);
			this.state.currentPrimitive = wisps;
			wisps.state.duration = this.state.duration;
			wisps.gather(MAVKAS.get(this.state.type));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of MAVKAS.keys()) {
	registerRagEffect(id, MavkaEffect);
}
