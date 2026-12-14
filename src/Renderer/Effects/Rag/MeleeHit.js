/**
 * Renderer/Effects/Rag/MeleeHit.js
 *
 * The hits of melee skills: EF_HIT1 (a blue ring and four sparks, two of them falling back), EF_HIT3 (two cones of
 * light and eight sparks), EF_HIT4 (one cone and five sparks), the dark hits (EF_HITDARK, EF_DARKATTACK: EF_HIT1's,
 * with dark sparks) and Pierce's (EF_PIERCE: a yellow ring for each level of the skill), 7 ids (CRagEffect's Hit1, Hit3,
 * Hit4, HitDark and RingBurstSparks: their PP_3DCYLINDER bands, Cylinder's, and their PP_3DPARTICLE sparks moved by
 * Prim3DParticle, and PP_3DPARTICLEGRAVITY ones by Prim3DParticleGravity, drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MeleeHitDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame with the client's
 * sprite, sounds included, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, on the effect's first tick, with its sound, where the hit is (it does not follow):
 * - cones of effect\lens2.tga thrown the way the character faces, from 10 up: they go 0.7 a tick, slowing to half
 *   that over their 15 ticks, 1.5 across where they start and 1.5 (EF_HIT3's wide one and EF_HIT4's: 4) where they
 *   end, growing 0.5 (the wide ones: 0.25) longer a tick and that 0.2 (EF_HIT4's: 0.15) more each tick, fading out
 *   over their last 5;
 * - sparks, the sprite 이펙트\particle1, set off up to 40 degrees either side of where the character faces and up to
 *   50 up or down, from 4 to 7 out that way: each flies on at 0.8 to 1.99 a tick (EF_HIT4's: 0.6 to 1.49), slowing to
 *   half that, for 6 to 29 ticks, shrinking from 0.6 to 1.59 big to nothing and fading out all its time. Each is
 *   drawn three times, where it is and where it was the two ticks before, the older ones fainter and smaller.
 * The dark hits are silent: a ring of effect\ring_blue.tga, 10 across where it starts and 5 where it ends, 3.5 long,
 * thrown the same way for 10 ticks and fading over its last 5; two dark sparks flying the same way, which do not
 * shrink; and two more set off up to 40 degrees either side of behind the character, flying level at 0.6 to 1.49 a
 * tick (slowing to half that) as they are thrown up at 0.3 to 1.19 a tick, falling back ever faster and bouncing
 * off the ground (a third as fast again, the other way). EF_HIT1's are white, and left out when the client's "fewer
 * effects" option is on.
 * EF_PIERCE is a ring of effect\ring_yellow.tga every 20 ticks, as many as the skill's level: 2.5 long, 11 across
 * where it starts and 6 where it ends (each 2 more than the last), thrown for 15 ticks and fading over its last 8;
 * with each but the first, four sparks and four falling back, white, shrinking.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices and its rand().
 * Random numbers: each spark's heading, pitch, how far out it starts, speed, time and size (a falling one: its time,
 * speed, how fast it is thrown up, and size).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';
import { Band } from './Cylinder.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the sparks' sprite (이펙트\particle1 in the client's code page) */
const SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle1';

/** how many times a spark is drawn: where it is and where it was */
const TRAIL = 3;

/** a cone of lens2, 15 ticks long, fading over its last 5 */
function lens(outer, inner, growth, faster) {
	return {
		texture: 'effect\\lens2.tga',
		duration: 15,
		fadeOutCnt: 15 - 5,
		outer,
		inner,
		height: [0, growth, faster]
	};
}

/** a ring, thrown for so many ticks and fading over the later half of them */
function ring(texture, duration, outer, inner, length) {
	return { texture, duration, fadeOutCnt: duration - toInt(duration / 2), outer, inner, height: [length, 0, 0] };
}

const BLUE_RING = ring('effect\\ring_blue.tga', 10, 10, 5, f(3.5));

const DARK = [20, 20, 20];

/** the dark hits: a blue ring, two dark sparks, and two falling back from behind */
const DARK_HIT = {
	cones: [BLUE_RING],
	sparks: [
		{ count: 2, speeds: [90, 60], color: DARK, shrinks: false },
		{ count: 2, speeds: [90, 60], color: DARK, shrinks: false, falls: true }
	]
};

/**
 * per id: its sound, its cones (their texture, ticks, when they fade, how wide they start and end, and how long they
 * are: [length, growth, and that faster]; or, for a hit made again and again, a function of the tick), its sparks
 * (how many, their speed: [range, least] in hundredths, their colour, whether they shrink, and whether they fall from
 * behind), whether its sparks are left out when the client's "fewer effects" option (229) is on, and for a hit made
 * again and again, the ticks between (as many times as the skill's level, the first without sparks)
 */
export const MELEE_HITS = new Map([
	[
		EF.EF_HIT1,
		{
			cones: [BLUE_RING],
			sparks: [
				{ count: 2, speeds: [90, 60], shrinks: false },
				{ count: 2, speeds: [90, 60], shrinks: false, falls: true }
			],
			fewer: true
		}
	],
	[
		EF.EF_HIT3,
		{
			sound: 'effect\\EF_hit3.wav',
			cones: [lens(f(1.5), f(1.5), f(0.5), f(0.2)), lens(4, f(1.5), f(0.25), f(0.2))],
			sparks: [{ count: 8, speeds: [120, 80] }]
		}
	],
	[
		EF.EF_HIT4,
		{
			sound: 'effect\\EF_hit4.wav',
			cones: [lens(4, f(0.5), f(0.25), f(0.15))],
			sparks: [{ count: 5, speeds: [90, 60] }]
		}
	],
	[EF.EF_HITDARK, DARK_HIT],
	[EF.EF_DARKATTACK, DARK_HIT],
	[
		EF.EF_PIERCE,
		{
			// (the client's sums are in double precision)
			cones: tick => [ring('effect\\ring_yellow.tga', 15, f(tick * 0.1 + 11), f(tick * 0.1 + 6), f(2.5))],
			sparks: [
				{ count: 4, speeds: [90, 60] },
				{ count: 4, speeds: [90, 60], falls: true }
			],
			every: 20
		}
	]
]);

/** (0, 0, z) turned by a matrix */
function forward(z, m) {
	return vec3(
		f(f(f(f(m[3] * 0) + f(m[0] * 0)) + f(z * m[6])) + m[9]),
		f(f(f(f(m[4] * 0) + f(m[1] * 0)) + f(z * m[7])) + m[10]),
		f(f(f(f(m[5] * 0) + f(m[2] * 0)) + f(z * m[8])) + m[11])
	);
}

/** a spark: a sprite flying off, drawn where it is and where it was */
export class Spark extends Primitive {
	constructor() {
		super();
		this.offset = vec3(0, 0, 0);
		this.flown = vec3(0, 0, 0);
		this.speed = 0;
		this.slowing = 0;
		this.size = 0;
		this.shrinking = 0;
		/** a falling one's speed up (negative) and how fast it falls faster */
		this.falls = false;
		this.lift = 0;
		this.pull = 0;
		this.heading = 0;
		this.rgb = 0xffffff;
		this.alpha = 254;
		this.fading = 0;
		/** the tick it starts fading out, and whether it is fading out with its master */
		this.fadeOutCnt = 0;
		this.vanishing = false;
		/** how many times it is drawn, and the ticks between its frames */
		this.segments = TRAIL;
		this.animSpeed = 4;
		/** whether it clinks as it bounces (a coin) */
		this.clinks = false;
		/** where it is and was, newest first: { position, scale, color } */
		this.trail = [];
	}

	/**
	 * point it: turned to a heading and a pitch, and put so far out that way from 10 above its master's spot
	 * @param {number} heading
	 * @param {number} pitch
	 * @param {number} out
	 */
	aim(heading, pitch, out) {
		const s = this.state;
		this.heading = heading;
		s.transform.MakeYRotation(rt.GetRadian(toInt(heading)));
		s.transform.AppendXRotation(rt.GetRadian(toInt(pitch)));
		const at = forward(out, s.transform.values);
		this.offset = vec3(f(at.x + 0), f(at.y - 10), f(at.z + 0));
	}

	/**
	 * let it go
	 * @param {object} motion { duration, speed, braking: what of its speed it loses over its time (as a divisor: 2,
	 *   half), lift: a falling one's speed up (negative; none for one that flies straight), falling: how much faster
	 *   it falls over its time (as a multiple of its lift), size, shrinks: to nothing over its time, fadeOutCnt: the
	 *   tick it starts fading out (to nothing at its end), color, sprite, segments: how many times it is drawn, where
	 *   it is and was, animSpeed: the ticks between its frames, clinks: as it bounces (a coin) }
	 */
	start({
		duration,
		speed,
		braking = 2,
		lift = null,
		falling = 2,
		size,
		shrinks = true,
		fadeOutCnt = 0,
		color = [255, 255, 255],
		sprite = SPRITE,
		segments = TRAIL,
		animSpeed = 4,
		clinks = false
	}) {
		const s = this.state;
		s.duration = duration;
		this.speed = speed;
		this.slowing = f(-f(speed / duration) / braking);
		this.falls = lift !== null;
		if (this.falls) {
			// it flies level, and is thrown up
			s.transform.MakeYRotation(rt.GetRadian(toInt(this.heading)));
			this.lift = lift;
			this.pull = -f(f(lift / duration) * falling);
		}
		this.size = size;
		this.shrinking = shrinks ? -f(size / duration) : 0;
		this.fadeOutCnt = fadeOutCnt;
		this.rgb = (color[0] << 16) + (color[1] << 8) + color[2];
		this.segments = segments;
		this.animSpeed = animSpeed;
		this.clinks = clinks;
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
		const at = this.render.position;
		this.trail = Array.from({ length: segments }, () => ({
			position: vec3(at.x, at.y, at.z),
			scale: this.size,
			color: this.colorOf(this.alpha)
		}));
	}

	/**
	 * set off from its master's spot
	 * @param {number} facing the way the character faces, as a heading
	 * @param {object} kind { speeds: [range, least] in hundredths, color, shrinks, falls }
	 */
	fly(facing, { speeds, color, shrinks, falls = false }) {
		this.aim(random(80) + (falls ? facing + 140 : facing - 40), random(100) - 50, random(4) + 4);
		let speed, duration, lift;
		if (falls) {
			duration = random(24) + 6;
			speed = f((random(speeds[0]) + speeds[1]) / 100);
			lift = f(-(random(90) + 30) / 100);
		} else {
			speed = f((random(speeds[0]) + speeds[1]) / 100);
			duration = random(24) + 6;
			lift = null;
		}
		const size = f((random(100) + 60) / 100);
		this.start({ duration, speed, lift, size, shrinks, color });
	}

	/** 0xAARRGGBB */
	colorOf(alpha) {
		return ((toUint32(toInt(alpha)) << 24) >>> 0) + this.rgb;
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
		const at = master.render.position;
		const from = vec3(f(at.x + this.offset.x), f(at.y + this.offset.y), f(at.z + this.offset.z));
		this.speed = f(this.speed + this.slowing);
		if (this.falls) {
			this.lift = f(this.lift + this.pull);
		}
		const step = forward(this.speed, s.transform.values);
		const rise = this.falls ? this.lift : step.y;
		this.flown = vec3(f(this.flown.x + step.x), f(this.flown.y + rise), f(this.flown.z + step.z));
		this.size = f(this.size + this.shrinking);
		const position = this.render.position;
		position.x = f(from.x + this.flown.x);
		position.y = f(from.y + this.flown.y);
		position.z = f(from.z + this.flown.z);
		// a falling one bounces off the ground (down is +y), a third as fast again
		if (this.falls && this.lift > 0) {
			const ground = rt.g_modeMgr.GetGameMode().scene.terrain.Height(position.x, position.z);
			if (position.y > ground) {
				this.lift = f(this.lift / -1.5);
				if (this.clinks) {
					const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
					const clink = `effect\\EF_Coin${random(3) + 1}.wav`;
					rt.g_soundMgr.PlayWave(
						clink,
						f(position.x - player.x),
						0,
						f(position.z - player.z),
						250,
						40,
						1.0,
						0
					);
				}
			}
		}

		// one that would outlive its master fades out with it, unless its own fade comes later
		const left = master.state.duration - master.state.stateCnt;
		if (!this.vanishing && s.duration - s.stateCnt > left + 1) {
			this.vanishing = true;
			this.fading = -f(this.alpha / left);
		}
		if (s.stateCnt === this.fadeOutCnt) {
			this.fading = -f(this.alpha / (s.duration - s.stateCnt));
		}
		this.alpha = Math.max(0, f(this.fading + this.alpha));

		// the older ones: each fainter and smaller (with three: a third fainter, and a sixth smaller)
		const fainter = f(this.alpha / this.segments);
		const smaller = f(this.size / this.segments);
		for (let index = this.segments - 1; index > 0; --index) {
			this.trail[index] = {
				position: this.trail[index - 1].position,
				scale: f(this.size - f(f(index * smaller) / 2)),
				color: this.colorOf(f(this.alpha - f(index * fainter)))
			};
		}
		this.trail[0] = {
			position: vec3(position.x, position.y, position.z),
			scale: this.size,
			color: this.colorOf(this.alpha)
		};

		if (s.stateCnt % this.animSpeed === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the frame's layers, facing the camera, at each place of its trail */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const actor = this.state.master && this.state.master.state.parent;
		const { width, height } = rt.g_renderer.viewport;
		for (const { position, scale, color } of this.trail) {
			const depth = f(
				f(f(f(position.y * view[5]) + f(view[2] * position.x)) + f(view[8] * position.z)) + view[11]
			);
			const screenX = { v: 0 };
			const screenY = { v: 0 };
			const rhw = { v: 0 };
			rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
			const distance = { v: rt.g_renderer.ScaleDistance(rhw.v) };
			if (actor) {
				actor.ScaleByFadePulse(distance);
			}
			const x = screenX.v;
			const y = screenY.v;
			const d = distance.v;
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
				quad.color = color;
				quad.angle = f(cell.rotation + 0);
				this.DrawQuad(quad, rt.ref(sprite, 'palette'), this.state.renderFlag, 0, 0, 0);
			}
		}
	}
}

/** the master: the cones and sparks, on its first tick */
export class MeleeHitEffect extends Effect {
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
		const kind = MELEE_HITS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (kind.every ? tick % kind.every === 0 && tick < this.state.level * kind.every : tick === 0) {
			this.hit(kind, actor, tick);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	hit({ sound, cones, sparks, fewer, every }, actor, tick) {
		if (sound) {
			const at = this.render.position;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(sound, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
		}
		// (the client keeps it from 0 to 360; the turns are the same)
		const facing = toInt(f(180 - actor.render.angle));
		for (const { texture, duration, fadeOutCnt, outer, inner, height } of every ? cones(tick) : cones) {
			const band = this.LaunchEffectPrim(PP.PP_3DCYLINDER, vec3(0, 0, 0), Band);
			this.state.currentPrimitive = band;
			band.set({
				texture,
				duration,
				longitude: [facing, 0],
				latitude: -90,
				lift: vec3(0, -10, 0),
				rise: [f(0.7), f(-f(f(0.7) / duration) * 0.5)],
				outer: [outer, 0, 0],
				inner: [inner, 0, 0],
				// (its own: a band grows its sizes in place)
				height: [...height],
				fadeOutCnt
			});
		}
		if ((fewer && rt.g_serviceOptions.Get(229) != 0) || (every && tick === 0)) {
			return;
		}
		for (const kind of sparks) {
			for (let count = 0; count < kind.count; count++) {
				const type = kind.falls ? PP.PP_3DPARTICLEGRAVITY : PP.PP_3DPARTICLE;
				const spark = this.LaunchEffectPrim(type, vec3(0, 0, 0), Spark);
				this.state.currentPrimitive = spark;
				spark.fly(facing, kind);
			}
		}
	}
}

for (const id of MELEE_HITS.keys()) {
	registerRagEffect(id, MeleeHitEffect);
}

/** @return {Array<string>} the sparks' sprite and action */
export function spriteNames() {
	return [`${SPRITE}.spr`, `${SPRITE}.act`];
}
