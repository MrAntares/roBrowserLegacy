/**
 * Renderer/Effects/Rag/DigitalSpace.js
 *
 * Soul Reaper's collecting space (EF_SOUL_REAPER_COLLECT), 1 id (CRagEffect's DigitalSpace, its PP_GROUND_SPRITE
 * primitive moved by FollowMasterAndAdvance and drawn by RenderGroundSprite).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/DigitalSpaceDiff.test.js checks it
 * against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the sprite 이펙트\digital_space on the ground under the character (at the ground's height there, not
 * the character's), in its layers' own colours, a frame every 8 ticks, over and over; at full alpha, or 70 while the
 * character is see-through, raised as far as the character hovers, and shrinking with the character as it fades. It
 * never ends of itself: at its last tick it starts over.
 *
 * Unlike the client's other sprites (SpriteEffect's), it stops at a layer with no picture or off the screen, rather
 * than skipping it, and its quads reach a pixel further right and down.
 *
 * The numbers are single precision, rounded at each step (Math.fround). No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toUint8, toUint32, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** 이펙트\digital_space\digital_space */
export const DIGITAL_SPACE = '\xc0\xcc\xc6\xd1\xc6\xae\\digital_space\\digital_space';

/** the sprite on the ground */
export class GroundSpriteFrames extends Primitive {
	onProcess() {
		const s = this.state;
		const master = s.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const at = this.render.position;
		[at.x, at.y, at.z] = [master.render.position.x, master.render.position.y, master.render.position.z];
		// the next frame every animSpeed ticks, round and round
		if (s.stateCnt % s.animSpeed === 0) {
			const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
			++this.render.curMotion;
			this.render.curMotion = toUint32(this.render.curMotion % (frames | 0)) | 0;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const s = this.state;
		const view = cameraView().values;
		const master = s.master;
		if (master) {
			const from = master.render.position;
			const at = this.render.position;
			[at.x, at.y, at.z] = [from.x, from.y, from.z];
		}
		const { x, z } = this.render.position;
		const spot = vec3(x, rt.g_modeMgr.GetGameMode().scene.terrain.Height(x, z), z);
		const depth = f(f(f(f(spot.x * view[2]) + f(spot.y * view[5])) + f(z * view[8])) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(spot, view, screenX, screenY, rhw);
		const distance = { v: rt.g_renderer.ScaleDistance(rhw.v) };
		if (master && master.state.parent) {
			master.state.parent.ScaleByFadePulse(distance);
		}
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const frame = action.Frame(this.render.previousAnimation, this.render.curMotion);
		const d = distance.v;
		const { width, height } = rt.g_renderer.viewport;
		const shift = this.render.spriteOffsetX | 0;
		const alpha = f(toUint8(toInt(s.alpha)) / 255);
		for (let index = 0; index < frame.cellCount; ++index) {
			const cell = frame.Cell(index);
			if (cell.image === -1) {
				return;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const left = f(cell.x * d * cell.scaleX + screenX.v);
			const right = f((Math.imul(image.doubleWidth + 1, image.width) + cell.x) * d * cell.scaleX + screenX.v + 1);
			const top = f(f(cell.y * d * cell.scaleY + screenY.v) - s.spriteLift);
			const bottom = f(
				f((Math.imul(image.doubleHeight + 1, image.height) + cell.y) * d * cell.scaleY + screenY.v + 1) -
					s.spriteLift
			);
			if (top >= height || bottom <= 0 || left >= width || right <= 0) {
				return;
			}
			const layer = cell.colorChannels;
			const quad = makeStruct('SpriteQuad');
			quad.image = image;
			quad.top = top;
			quad.left = f(shift + left);
			quad.bottom = bottom;
			quad.right = f(shift + right);
			const across = edge =>
				f(f(1 / f(depth - f(f(edge - screenY.v) * rt.cameraCotangent()))) + 9.999999747378752e-6);
			quad.bottomRhw = across(bottom);
			quad.topRhw = across(top);
			quad.angle = cell.rotation;
			const rgb = toUint32((layer.red << 16) + (layer.green << 8) + layer.blue);
			quad.color = ((toUint32(toUint8(toInt(f(alpha * layer.alpha)))) << 24) | rgb) >>> 0;
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), s.renderFlag, 0, 0, 0);
		}
	}
}

/** the master: on its character; lays the sprite at its first tick, and starts over at its last */
export class DigitalSpaceEffect extends Effect {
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
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		if (this.state.stateCnt === 0) {
			const space = this.LaunchEffectPrim(PP.PP_GROUND_SPRITE, vec3(0, 0, 0), GroundSpriteFrames);
			this.state.currentPrimitive = space;
			space.state.duration = this.state.duration;
			space.SetSpriteName(`${DIGITAL_SPACE}.spr`);
			space.SetActionName(`${DIGITAL_SPACE}.act`);
			space.render.previousAnimation = 0;
			space.state.repeatAnim = 1;
			space.state.animSpeed = 8;
			space.state.renderFlag = 1 | 8 | 512;
			space.state.pattern = (space.state.pattern | 0x200) >>> 0;
		}
		const space = this.state.currentPrimitive;
		space.state.spriteLift = actor.render.hoverOffset;
		space.state.alpha = actor.render.translucentOther[0] ? 70 : 255;
		if (this.state.stateCnt === this.state.duration - 1) {
			this.state.stateCnt = 0;
			space.state.stateCnt = 0;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_SOUL_REAPER_COLLECT, DigitalSpaceEffect);
