/**
 * Renderer/Effects/Rag/PoisonSmoke.js
 *
 * Green puffs rising round a character: Enchant Poison and the poison attack (EF_ENCHANTPOISON, EF_PATTACK), and
 * the poison smoke (EF_POISONSMOKE, EF_POISONSMOKE2), Detoxify's white ones (EF_DETOXICATION) and Enchant Deadly
 * Poison's (EF_EDP): 6 ids (CRagEffect's PoisonAttack, Detoxication and EnchantPoison2, their PP_3DPARTICLE primitives
 * moved by Prim3DParticle and drawn by RenderSegmentSprites2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/PoisonSmokeDiff.test.js checks every
 * id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, sounds included,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, where the character was when it began (it does not follow):
 * - every 5 ticks (the smoke: every 9) a puff, the sprite 이펙트\particle3 playing its action over and over (a frame
 *   every 4 ticks), set 2 to 7 out in a random direction; it rises at 0.3 to 0.59 a tick, slowing to a stop over
 *   its 40 ticks, spinning 3 degrees a tick, fading in over 10 ticks and out over its last 8; it is 0.4 to 0.89 big
 *   (the smoke's smaller: a 170th instead of a 100th), and EF_POISONSMOKE's is drawn without the depth test;
 * - a puff that would outlive its effect never shows (the client fades it out with its effect from its first tick,
 *   while it is still unseen);
 * - the attack plays its two sounds as it starts;
 * - Detoxify's puffs are the sprite 이펙트\particle2, every 5 ticks (with the "mineffect" option on, every 15),
 *   with its sound as it starts;
 * - Enchant Deadly Poison's puffs come every 3 ticks, rising at 0.3 to 0.79 a tick and 0.2 to 0.39 big, with its
 *   sound on ticks 0, 5, 11, 18, 26 and 40; it flashes its character purple every other tick until its 81st.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's matrices and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint32, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the puffs' sprites (이펙트\particle3 and particle2 in the client's code page) */
const SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\particle3';
const SPRITE_DETOX = '\xc0\xcc\xc6\xd1\xc6\xae\\particle2';

/** a puff's ticks */
const LIFE = 40;

/**
 * each id: how often it puffs (mine: with the "mineffect" option on), the puffs' size divisor, their render flag and
 * sprite, and its sounds
 */
export const POISON_SMOKES = new Map([
	[
		EF.EF_ENCHANTPOISON,
		{ every: 5, sizes: 100, sounds: ['effect\\assasin_enchantpoison.wav', 'effect\\EF_PoisonAttack.wav'] }
	],
	[
		EF.EF_PATTACK,
		{ every: 5, sizes: 100, sounds: ['effect\\assasin_enchantpoison.wav', 'effect\\EF_PoisonAttack.wav'] }
	],
	[EF.EF_POISONSMOKE, { every: 9, sizes: 170, renderFlag: 1 | 512 }],
	[EF.EF_POISONSMOKE2, { every: 9, sizes: 170 }],
	[
		EF.EF_EDP,
		{
			every: 3,
			sizes: 100,
			speeds: [50, 30],
			sizesOf: [20, 20],
			cues: [0, 5, 11, 18, 26, 40],
			sound: 'effect\\assasin_enchantpoison.wav',
			flashes: 81
		}
	],
	[
		EF.EF_DETOXICATION,
		{ every: 5, mine: 15, sizes: 100, sprite: SPRITE_DETOX, sounds: ['effect\\EF_Detoxication.wav'] }
	]
]);

/** (0, 0, z) turned by a rotation matrix */
function turned(z, m) {
	return vec3(
		f(f(f(f(0 * m[0]) + f(0 * m[3])) + f(z * m[6]))),
		f(f(f(0 * m[1]) + f(0 * m[4])) + f(z * m[7])),
		f(f(f(0 * m[2]) + f(0 * m[5])) + f(z * m[8]))
	);
}

/** a puff */
export class Puff extends Primitive {
	/**
	 * set off from its master's spot
	 * @param {number} sizes the size divisor
	 * @param {string} [sprite] its sprite, without the extension
	 * @param {Array<number>} [speeds] its speed: [range, least], in hundredths
	 * @param {Array<number>} [sizesOf] its size: [range, least], over sizes
	 */
	start(sizes, sprite = SPRITE, speeds = [30, 30], sizesOf = [50, 40]) {
		const s = this.state;
		s.duration = LIFE;
		s.transform.MakeYRotation(rt.GetRadian(random(360)));
		// where it is set, out from its master: (0, 0, 2 to 7) turned
		this.offset = turned(random(6) + 2, s.transform.values);
		// it rises: its forward turned to point up
		s.transform.MakeXRotation(rt.GetRadian(90));
		this.speed = f((random(speeds[0]) + speeds[1]) / 100);
		this.slowing = f(-f(this.speed / LIFE) * rt.g_depthAverageHalf);
		this.size = f((random(sizesOf[0]) + sizesOf[1]) / sizes);
		this.drift = vec3(0, 0, 0);
		this.roll = 0;
		this.alpha = 0;
		this.fading = f(254 / 10);
		this.SetSpriteName(`${sprite}.spr`);
		this.SetActionName(`${sprite}.act`);
		// drawn where its master was, unseen, until its first tick
		const at = this.render.position;
		this.shown = { position: vec3(at.x, at.y, at.z), scale: this.size, roll: 0, color: this.colorOf(0) };
	}

	/** 0xAARRGGBB, white */
	colorOf(alpha) {
		return ((toUint32(toInt(alpha)) << 24) >>> 0) + 0xffffff;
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
		const step = turned(this.speed, s.transform.values);
		this.drift = vec3(f(this.drift.x + step.x), f(this.drift.y + step.y), f(this.drift.z + step.z));
		this.roll = f(this.roll + 3);
		const position = this.render.position;
		position.x = f(from.x + this.drift.x);
		position.y = f(from.y + this.drift.y);
		position.z = f(from.z + this.drift.z);

		// one that would outlive its master is to fade out with it: it is told so on its first tick, before it shows,
		// so it never does
		if (s.stateCnt === 0 && s.duration > master.state.duration - master.state.stateCnt + 1) {
			this.fading = 0;
		}
		if (s.stateCnt === LIFE - LIFE / 5) {
			this.fading = -f(this.alpha / (s.duration - s.stateCnt));
		}
		this.alpha = Math.min(254, Math.max(0, f(this.fading + this.alpha)));
		this.shown = { position: vec3(position.x, position.y, position.z), scale: this.size, roll: this.roll };
		this.shown.color = this.colorOf(this.alpha);

		if (s.stateCnt % 4 === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			this.render.curMotion = toUint32((this.render.curMotion + 1) % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the frame's layers, facing the camera at the puff */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const { position, scale, roll, color } = this.shown;
		const depth = f(f(f(f(position.y * view[5]) + f(view[2] * position.x)) + f(view[8] * position.z)) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
		const distance = { v: rt.g_renderer.ScaleDistance(rhw.v) };
		const actor = this.state.master && this.state.master.state.parent;
		if (actor) {
			actor.ScaleByFadePulse(distance);
		}
		const x = screenX.v;
		const y = screenY.v;
		const d = distance.v;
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
			quad.color = color;
			quad.angle = f(cell.rotation + roll);
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), this.state.renderFlag, 0, 0, 0);
		}
	}
}

/** the master: puffing where its character was */
export class PoisonSmokeEffect extends Effect {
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
		// it stays where it began: the client never moves it on to its character
		const position = this.render.position;
		const kind = POISON_SMOKES.get(this.state.type);
		if (kind.cues && kind.cues.includes(this.state.stateCnt)) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(kind.sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (this.state.stateCnt === 0 && kind.sounds) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			for (const sound of kind.sounds) {
				rt.g_soundMgr.PlayWave(sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
			}
		}
		const every = kind.mine && rt.g_serviceOptions.Get(229) !== 0 ? kind.mine : kind.every;
		if (this.state.stateCnt % every === 0) {
			const puff = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(0, 0, 0), Puff);
			this.state.currentPrimitive = puff;
			puff.start(kind.sizes, kind.sprite, kind.speeds, kind.sizesOf);
			if (kind.renderFlag) {
				puff.state.renderFlag = kind.renderFlag;
			}
		}
		if (kind.flashes && this.state.stateCnt < kind.flashes) {
			this.flash(actor);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** purple on even ticks, white on odd ones */
	flash(actor) {
		if (this.state.stateCnt % 2 === 0) {
			if ((actor.render.flags & 1) === 0) {
				actor.render.flags = (actor.render.flags + 1) >>> 0;
			}
			actor.SetColor(-1, 255, 0, 255);
		} else {
			actor.SetColor(-1, 255, 255, 255);
		}
	}
}

for (const id of POISON_SMOKES.keys()) {
	registerRagEffect(id, PoisonSmokeEffect);
}

export function spriteNames() {
	return [SPRITE, SPRITE_DETOX].flatMap(sprite => [`${sprite}.spr`, `${sprite}.act`]);
}
