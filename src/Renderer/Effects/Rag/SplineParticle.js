/**
 * Renderer/Effects/Rag/SplineParticle.js
 *
 * A sprite particle with a trail, flung along a curve: the client's PP_3DPARTICLESPLINE primitive, moved by
 * Prim3DParticleSpline and drawn by RenderSegmentSprites2. Its effects (SlashFan's, ...) set it off and check it
 * against the reference port in their own tests.
 *
 * How it moves: from a spot a little off where its master is (followed each tick), it goes forward along its heading at
 * its speed, less its fall, which slows as it goes; and it is lifted along an axis turned about its heading by its
 * roll, the lift itself growing ever slower. Its trail is its last places, each dimmer and smaller towards the tail,
 * all drawn with the sprite's current frame (a frame every 4 ticks, over and over), turned by its roll.
 *
 * It fades out with its master if it would outlive it, as the client's LimitAlpha has it.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices.
 */

import Primitive from '../RagEffect/Primitive.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, toUint32, toUint8, vec3 } from '../RagEffect/CppRuntime.js';
import { transform } from './StatusChange.js';

const f = Math.fround;

/** 0xAARRGGBB */
function argb(alpha, [red, green, blue]) {
	return ((toUint32(toInt(alpha)) << 24) >>> 0) + (toUint8(red) << 16) + (toUint8(green) << 8) + toUint8(blue);
}

export class SplineParticle extends Primitive {
	constructor() {
		super();
		this.alpha = 254;
		this.alphaSpeed = 0;
		this.fading = false;
		this.state.color = [255, 255, 255];
		this.state.size = 1;
		this.roll = 0;
		this.speed = 0;
		this.fall = 0;
		this.slowing = 0;
		this.lift = 0;
		this.lifting = 0;
		this.liftSlowing = 0;
		this.offset = vec3(0, 0, 0);
		this.drift = vec3(0, 0, 0);
		this.turn = new Matrix();
		this.axis = [0, 0, 0];
		this.records = [];
	}

	/**
	 * set it off; its duration must be set first
	 * @param {object} how
	 * @param {number[]} how.toward [x, z] it faces
	 * @param {number[]} how.reach [x, z] it covers the way to in half its time (where it starts if none)
	 * @param {boolean} how.whole it covers the way in its whole time instead
	 * @param {number[]} how.offset [x, y, z] from its master it starts and moves from
	 * @param {number} how.fall its fall at the start, slowing to none by its end
	 * @param {number} how.curl its lift at the start, slowing to none by its end
	 * @param {number} how.roll degrees the lift's axis is turned about its heading
	 */
	fling({ toward: [x, z], reach, whole = false, offset, fall, curl, roll }) {
		const s = this.state;
		const at = this.render.position;
		this.offset = vec3(...offset);
		// its speed: to cover the way in half its time (or its whole time)
		const dx = reach ? f(reach[0] - at.x) : 0;
		const dz = reach ? f(reach[1] - at.z) : 0;
		const radius = f(Math.sqrt(f(f(dz * dz) + f(dx * dx))));
		const speed = f(radius / s.duration);
		this.speed = whole ? speed : f(speed + speed);
		this.face(x, z);
		this.fall = fall;
		const slowing = -f(fall / s.duration);
		this.slowing = f(slowing + slowing);
		this.lifting = curl;
		const liftSlowing = -f(curl / s.duration);
		this.liftSlowing = f(liftSlowing + liftSlowing);
		this.roll = roll;
		this.turn.MakeYRotation(rt.GetRadian(toInt(-this.render.angle)));
		const ahead = transform(vec3(0, 0, 1), this.turn.values);
		this.axis = [ahead.x, ahead.y, ahead.z];
	}

	/** turns it to face a point (the client's Face: none if it is on it) */
	face(x, z) {
		const dx = f(x - this.render.position.x);
		const dz = f(z - this.render.position.z);
		if (dx === 0 && dz === 0) {
			return;
		}
		// (the client's pi, a little short)
		let angle = f(f(f(Math.atan2(dx, -dz)) / 3.141592025756836) * 180);
		if (angle < 0) {
			angle = f(angle + 360);
		}
		this.render.angle = angle;
	}

	/** @param {number} length its places, itself first, all where it is now */
	trail(length) {
		const at = this.render.position;
		this.records = Array.from({ length }, () => ({
			position: vec3(at.x, at.y, at.z),
			scale: this.state.size,
			color: argb(this.alpha, this.state.color)
		}));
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
		const home = master.render.position;
		const origin = vec3(f(home.x + this.offset.x), f(home.y + this.offset.y), f(home.z + this.offset.z));
		this.lift = f(this.lift + this.lifting);
		this.lifting = f(this.lifting + this.liftSlowing);
		this.fall = f(this.fall + this.slowing);
		const step = transform(vec3(0, 0, f(this.speed - this.fall)), this.turn.values);
		const roll = new Matrix();
		roll.MakeTransform(this.axis, rt.GetRadian(toInt(this.roll)));
		const lifted = transform(vec3(0, this.lift, 0), roll.values);
		this.drift = vec3(f(this.drift.x - step.x), f(this.drift.y - step.y), f(this.drift.z - step.z));
		const at = this.render.position;
		at.x = f(f(origin.x + this.drift.x) + lifted.x);
		at.y = f(f(origin.y + this.drift.y) + lifted.y);
		at.z = f(f(origin.z + this.drift.z) + lifted.z);
		this.fade();
		this.shift();
		if (s.stateCnt % 4 === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** one that would outlive its master fades out with it */
	fade() {
		const s = this.state;
		const master = s.master.state;
		const left = master.duration - master.stateCnt;
		if (!this.fading && s.duration - s.stateCnt > left + 1) {
			this.fading = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		this.alpha = Math.min(254, Math.max(0, f(this.alphaSpeed + this.alpha)));
	}

	/** the trail moves up a place */
	shift() {
		const records = this.records;
		const length = records.length;
		const size = this.state.size;
		for (let index = length - 1; index > 0; index--) {
			const record = records[index];
			const ahead = records[index - 1].position;
			record.position = vec3(ahead.x, ahead.y, ahead.z);
			const alpha = f(this.alpha - f(index * f(this.alpha / length)));
			record.color = argb(alpha, this.state.color);
			record.scale = f(size - f(f(index * f(size / length)) / 2));
		}
		const at = this.render.position;
		records[0].position = vec3(at.x, at.y, at.z);
		records[0].scale = size;
		records[0].color = argb(this.alpha, this.state.color);
	}

	/** the frame's layers at each place of the trail, facing the camera */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		for (const record of this.records) {
			this.drawAt(record, view);
		}
	}

	/** a layer's colour (a hook: the client's pattern 0x200 takes the layer's own) */
	colorOf(cell, color) {
		return color;
	}

	/** how far the camera finds it (a hook: the client's PP_3DPARTICLE scales it by its character's pulse) */
	distance(d) {
		return d;
	}

	drawAt({ position, scale, color }, view) {
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const depth = f(f(f(f(position.y * view[5]) + f(view[2] * position.x)) + f(view[8] * position.z)) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
		const x = screenX.v;
		const y = screenY.v;
		const d = this.distance(rt.g_renderer.ScaleDistance(rhw.v));
		const { width, height } = rt.g_renderer.viewport;
		const frame = action.Frame(this.render.previousAnimation, this.render.curMotion);
		for (let index = 0; index < frame.cellCount; ++index) {
			const cell = frame.Cell(index);
			if (cell.image === -1) {
				continue;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const fullWidth = Math.imul(image.doubleWidth + 1, image.width) + cell.x;
			const fullHeight = Math.imul(image.doubleHeight + 1, image.height) + cell.y;
			const top = f(cell.y * scale * cell.scaleY * d + y);
			const bottom = f(fullHeight * scale * cell.scaleY * d + y);
			if (top >= height || bottom <= 0) {
				continue;
			}
			const near = f(cell.x * scale * cell.scaleX * d + x);
			const far = f(fullWidth * scale * cell.scaleX * d + x);
			// a mirrored layer runs from its far edge back
			const [left, right] = cell.mirrored & 1 ? [far, near] : [near, far];
			if (cell.mirrored & 1 ? right >= width || left <= 0 : left >= width || right <= 0) {
				continue;
			}
			const quad = makeStruct('SpriteQuad');
			quad.top = top;
			quad.left = left;
			quad.bottom = bottom;
			quad.right = right;
			quad.image = image;
			quad.bottomRhw = f(f(1 / f(f(f(bottom - y) * rt.cameraTangent()) + depth)) + 9.999999747378752e-5);
			quad.topRhw = f(f(1 / f(f(f(top - y) * rt.cameraTangent()) + depth)) + 9.999999747378752e-5);
			quad.color = this.colorOf(cell, color);
			quad.angle = f(cell.rotation + this.roll);
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), this.state.renderFlag, 0, 0, 0);
		}
	}
}
