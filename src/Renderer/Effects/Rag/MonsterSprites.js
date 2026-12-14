/**
 * Renderer/Effects/Rag/MonsterSprites.js
 *
 * Monsters springing up round a character: the plants and summons of EF_SPR_PLANT to EF_SPR_PLANT11 and the Demonic
 * Fires (EF_DEMONICFIRE to 4), 15 ids (CRagEffect's MonsterSpriteBurst, its PP_SEGMENT_SPRITE_GLOW primitives moved
 * by PrimFadeAlpha and drawn by RenderSegmentSpriteGlow).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MonsterSpritesDiff.test.js checks
 * every id against the reference port of its CRagEffect case, quad by quad and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * Each tick for its first 10 to 50 a monster's sprite stands up on the ground round the character, at a place on a
 * ring (or, for the first plant, anywhere up to 50 out), with an action of its own; it fades in to 150 over 30 ticks
 * and out over its last 50, and loops its action. Each layer of the sprite is drawn twice: as it is, and a pixel
 * larger all round behind it (a glow); the imps of Demonic Fire 4 blend rather than add.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint32, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the folder of the monsters' sprites (몬스터\) */
const MONSTER = '\xb8\xf3\xbd\xba\xc5\xcd\\';

/** a draw of the client's rand() % range */
const rand = range => rt.rand() % range;

/** a random action of 8 directions, from first */
const turned =
	(first = 0) =>
	() =>
		rand(8) + first;

/** the ring places: on a ring, a step round each tick */
const around = (step, rings) => tick => {
	const [size, radius] = rings(tick);
	return { size, angle: toInt16(tick * step), radius };
};

/** two rings, by the tick's parity, a size picked at random on each */
const randomRings = (step, near, far, scale, bases) => tick => {
	const even = tick % 2 === 0;
	const size = f(f(rand(11) * f(scale)) + f(even ? bases[0] : bases[1]));
	return { size, angle: toInt16(tick * step), radius: even ? near : far };
};

const OUTER = around(36, () => [1, 40]);

/**
 * each kind: for how many ticks it puts up monsters, where (and how big) each stands, its sprite, the ticks between
 * its frames (random: 6 to 8) and its action, and whether it is drawn blended
 */
const KINDS = new Map([
	[
		EF.EF_SPR_PLANT,
		{
			limit: 50,
			place: () => {
				const angle = toInt16(rand(360));
				return { size: f(0.7), angle, radius: rand(45) + 5 };
			},
			sprite: 'geographer',
			speed: 4,
			action: () => 0
		}
	],
	[
		EF.EF_SPR_PLANT2,
		{ limit: 10, place: around(36, () => [f(0.6), 40]), sprite: '\xbf\xf6\xb1\xd7', action: turned() }
	],
	[EF.EF_SPR_PLANT3, { limit: 10, place: OUTER, sprite: 'violy', action: turned() }],
	[
		EF.EF_SPR_PLANT4,
		{
			limit: 10,
			place: OUTER,
			sprite: 'succubus',
			// one of three actions, each in 8 directions
			action: () => [56, 48, 40][toInt16(rand(3))] + rand(8)
		}
	],
	[EF.EF_SPR_PLANT5, { limit: 10, place: OUTER, sprite: 'mineral', action: turned() }],
	[EF.EF_SPR_PLANT6, { limit: 10, place: OUTER, sprite: 'ktullanux', action: turned() }],
	[EF.EF_SPR_PLANT7, { limit: 10, place: OUTER, sprite: 'garm', action: turned() }],
	[EF.EF_SPR_PLANT8, { limit: 10, place: OUTER, sprite: 'miyabi_ningyo', action: turned(48) }],
	[
		EF.EF_SPR_PLANT9,
		{
			limit: 20,
			place: around(18, tick => (tick % 2 === 0 ? [f(0.85), 12] : [f(0.95), 24])),
			sprite: 'garden_keeper',
			speed: 4,
			action: turned(16)
		}
	],
	[
		EF.EF_SPR_PLANT10,
		{
			limit: 30,
			place: around(
				12,
				tick =>
					[
						[f(0.9), 8],
						[1, 15],
						[f(1.1), 22]
					][tick % 3]
			),
			sprite: 'ginseng_bullet',
			speed: 3,
			action: turned()
		}
	],
	[
		EF.EF_SPR_PLANT11,
		{
			limit: 30,
			place: around(
				12,
				tick =>
					[
						[0.5, 8],
						[f(0.65), 14],
						[f(0.8), 20]
					][tick % 3]
			),
			sprite: 'nepenthes2_bullet',
			speed: 4,
			action: () => 0
		}
	],
	...[EF.EF_DEMONICFIRE, EF.EF_DEMONICFIRE2, EF.EF_DEMONICFIRE3].map(id => [
		id,
		{
			limit: 20,
			place: randomRings(18, 6, 12, 0.03, [0.4, 0.5]),
			sprite: 'ifrit',
			speed: 4,
			action: turned(32)
		}
	]),
	[
		EF.EF_DEMONICFIRE4,
		{
			limit: 20,
			place: randomRings(18, 4, 10, 0.05, [1.5, 2]),
			sprite: 'imp',
			speed: 4,
			action: turned(),
			blended: true
		}
	]
]);

/** the sprites the kinds use (their names, without .spr or .act) */
export function spriteNames() {
	return [...new Set([...KINDS.values()].map(kind => MONSTER + kind.sprite))];
}

/** a monster: its sprite standing on the ground, fading in and out */
export class MonsterSprite extends Primitive {
	constructor() {
		super();
		this.process = 0;
		this.blended = false;
	}

	/**
	 * @param {object} kind of KINDS
	 * @param {object} place its size, and the angle and radius of its place round the character
	 */
	standUp(kind, place) {
		const s = this.state;
		s.size = place.size;
		const at = s.master.render.position;
		const position = this.render.position;
		position.x = f(f(place.radius * sine(place.angle)) + at.x);
		position.z = f(f(place.radius * cosine(place.angle)) + at.z);
		position.y = rt.g_modeMgr.GetGameMode().scene.terrain.Height(position.x, position.z);
		this.blended = !!kind.blended;
		s.alpha = 0;
		// a number the client picks and never uses
		rand(3);
		this.SetSpriteName(`${MONSTER}${kind.sprite}.spr`);
		this.SetActionName(`${MONSTER}${kind.sprite}.act`);
		s.animSpeed = kind.speed || rand(3) + 6;
		this.SetAction(kind.action(), 16, 1);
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
		this.process += 1;
		if (this.process < 50) {
			s.alpha = Math.min(150, f(s.alpha + 5));
		} else if (this.process > s.duration - 50) {
			s.alpha = Math.max(0, f(s.alpha - 5));
		}
		// (the client would fade one that outlives its master, but each is given just the time its master has left)
		this.animate();
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the next frame every animSpeed ticks, round and round */
	animate() {
		const s = this.state;
		if (s.stateCnt % s.animSpeed !== 0) {
			return;
		}
		const render = this.render;
		const frames = this.GetActRes().FrameCount(toUint32(render.previousAnimation));
		render.curMotion = toUint32((render.curMotion + 1) % (frames | 0)) | 0;
	}

	draw() {
		const s = this.state;
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || !(s.alpha > 0)) {
			return;
		}
		const view = cameraView().values;
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const alpha = toInt16(toInt(s.alpha));
		const position = this.render.position;
		const depth = f(f(f(f(position.y * view[5]) + f(position.x * view[2])) + f(position.z * view[8])) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
		const d = rt.g_renderer.ScaleDistance(rhw.v);
		const x = screenX.v;
		const y = screenY.v;
		const { width, height } = rt.g_renderer.viewport;
		const scale = s.size;
		const rhwAt = (edge, lift) => f(f(1 / f(f(f(edge - y) * rt.cameraTangent()) + depth)) + lift);
		const channels = s.master.state.colorChannels;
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
			const [red, green, blue] = ['red', 'green', 'blue'].map((name, channel) =>
				channels[channel] !== -1 ? toUint8(channels[channel]) : cell.colorChannels[name]
			);
			const color = ((((((toUint32(alpha) << 8) >>> 0) + red) << 8) >>> 0) + green) * 256 + blue;
			const angle = f(cell.rotation + s.roll);
			const quad = makeStruct('SpriteQuad');
			Object.assign(quad, { top, bottom, left, right, image, color: color >>> 0, angle });
			quad.bottomRhw = rhwAt(bottom, 0);
			quad.topRhw = rhwAt(top, 0);
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), this.blended ? 5 : 0x101, 0, 0, 0);
			// the glow: a pixel larger all round, a little nearer
			const glow = makeStruct('SpriteQuad');
			Object.assign(glow, {
				top: f(top - 1),
				bottom: f(bottom + 1),
				left: f(left - 1),
				right: f(right + 1),
				image,
				color: color >>> 0,
				angle
			});
			glow.bottomRhw = rhwAt(bottom, 9.999999747378752e-5);
			glow.topRhw = rhwAt(top, 9.999999747378752e-5);
			this.DrawQuad(glow, rt.ref(sprite, 'palette'), 5, 0, 0, 0);
		}
	}
}

/** the master: on its character, puts up a monster each tick for its first few */
export class MonsterSpritesEffect extends Effect {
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
		const kind = KINDS.get(this.state.type);
		const tick = this.state.stateCnt;
		if (tick < kind.limit) {
			const monster = this.LaunchEffectPrim(PP.PP_SEGMENT_SPRITE_GLOW, vec3(0, 0, 0), MonsterSprite);
			this.state.currentPrimitive = monster;
			monster.state.duration = this.state.duration - tick;
			monster.standUp(kind, kind.place(tick));
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MonsterSpritesEffect);
}
