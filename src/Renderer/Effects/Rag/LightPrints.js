/**
 * Renderer/Effects/Rag/LightPrints.js
 *
 * A ring of sprites spreading out from a character: EF_SPR_LIGHTPRINT, EF_SPR_LIGHTPRINT2 and EF_SPR_LIGHTPRINT3, 3 ids
 * (CRagEffect's SpriteRing, its PP_3D_SLOT_PARTICLE primitives moved by Prim3DSlotParticle and drawn by
 * RenderSegmentSprites).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/LightPrintsDiff.test.js checks every
 * id against the reference port of its CRagEffect case, quad by quad and frame by frame with the client's sprites,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: on each of its first two ticks, four of a sprite (m_ef03, EF_SPR_LIGHTPRINT3's m_ef05) round the
 * character, 5 out and 5 up, a quarter turn apart (the second four half way between the first), which spread out by
 * 0.3 a tick and play their action once through, a frame every 4 ticks. Each layer is drawn twice, added: as it is,
 * at 85% of its alpha; and 4 larger all round, a little nearer, at half its alpha (a glow).
 * - EF_SPR_LIGHTPRINT: in the layer's own colours, the glow reddish;
 * - EF_SPR_LIGHTPRINT2: blue, glow and all;
 * - EF_SPR_LIGHTPRINT3: the client gives its quads no colour, so they show nothing.
 * The ring follows the character; the client counts no frames with no tick.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, toUint32, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's sprite folder (이펙트) */
const EFFECT = '\xc0\xcc\xc6\xd1\xc6\xae\\';

const ADDED = 5;

/** how far out the sprites start, and how far they spread each tick */
const START = 5;
const SPREAD = f(0.3);

/** how much larger all round the glow is */
const GLOW = 4;

/** each id: its sprite, and how its quads are coloured (the client's number for it) */
export const LIGHT_PRINTS = new Map([
	[EF.EF_SPR_LIGHTPRINT, { sprite: `${EFFECT}m_ef03`, colors: 0 }],
	[EF.EF_SPR_LIGHTPRINT2, { sprite: `${EFFECT}m_ef03`, colors: 1 }],
	[EF.EF_SPR_LIGHTPRINT3, { sprite: `${EFFECT}m_ef05`, colors: 4 }]
]);

/** four of a sprite on a ring */
export class PrintRing extends Primitive {
	constructor() {
		super();
		this.colors = 0;
		this.prints = [];
		this.shown = null;
	}

	/**
	 * @param {object} kind of LIGHT_PRINTS
	 * @param {number} first the master's tick (0 or 1), which sets where on the ring the four are
	 */
	start(kind, first) {
		const s = this.state;
		s.animSpeed = 4;
		this.colors = kind.colors;
		this.SetSpriteName(`${kind.sprite}.spr`);
		this.SetActionName(`${kind.sprite}.act`);
		this.prints = [0, 1, 2, 3].map(index => {
			const angle = toInt16((first * 4 + index) * 45);
			return { angle, at: vec3(f(cosine(angle) * START), -5, f(sine(angle) * START)) };
		});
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
		for (const print of this.prints) {
			print.at.x = f(print.at.x + f(SPREAD * cosine(print.angle)));
			print.at.z = f(print.at.z + f(SPREAD * sine(print.angle)));
		}
		const position = this.render.position;
		position.x = master.render.position.x;
		position.y = master.render.position.y;
		position.z = master.render.position.z;
		this.shown = { ...position };
		if (!this.animate()) {
			return false;
		}
		++s.stateCnt;
		return s.stateCnt <= s.duration;
	}

	/** the next frame every 4 ticks: false once the action has run out */
	animate() {
		const s = this.state;
		if (s.stateCnt % s.animSpeed !== 0) {
			return true;
		}
		const frames = this.GetActRes().FrameCount(toUint32(this.render.previousAnimation));
		++this.render.curMotion;
		return this.render.curMotion >>> 0 !== frames;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const view = cameraView().values;
		for (const print of this.prints) {
			this.print(print, view);
		}
	}

	/** a sprite of the ring, layer by layer, and the layers' glow */
	print(print, view) {
		const sprite = this.GetSprite();
		const action = this.GetActRes();
		const position = vec3(f(this.shown.x + print.at.x), f(this.shown.y + print.at.y), f(this.shown.z + print.at.z));
		const depth = f(f(f(f(position.y * view[5]) + f(position.x * view[2])) + f(position.z * view[8])) + view[11]);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(position, view, screenX, screenY, rhw);
		const d = rt.g_renderer.ScaleDistance(rhw.v);
		const x = screenX.v;
		const y = screenY.v;
		const { width, height } = rt.g_renderer.viewport;
		const rhwAt = (edge, lift) => f(f(1 / f(f(f(edge - y) * rt.cameraTangent()) + depth)) + lift);
		const frame = action.Frame(this.render.previousAnimation, this.render.curMotion);
		for (let index = 0; index < frame.cellCount; ++index) {
			const cell = frame.Cell(index);
			if (cell.image === -1) {
				continue;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const fullWidth = Math.imul(image.doubleWidth + 1, image.width) + cell.x;
			const fullHeight = Math.imul(image.doubleHeight + 1, image.height) + cell.y;
			const top = f(cell.y * cell.scaleY * d + y);
			const bottom = f(fullHeight * cell.scaleY * d + y);
			if (top >= height || bottom <= 0) {
				continue;
			}
			const near = f(cell.x * cell.scaleX * d + x);
			const far = f(fullWidth * cell.scaleX * d + x);
			// a mirrored layer runs from its far edge back
			const [left, right] = cell.mirrored & 1 ? [far, near] : [near, far];
			if (cell.mirrored & 1 ? right >= width || left <= 0 : left >= width || right <= 0) {
				continue;
			}
			const layer = cell.colorChannels;
			const quad = makeStruct('SpriteQuad');
			Object.assign(quad, { top, left, bottom, right, image, angle: f(cell.rotation + this.state.roll) });
			quad.bottomRhw = rhwAt(bottom, rt.g_changeEpsilon);
			quad.topRhw = rhwAt(top, rt.g_changeEpsilon);
			const alpha = toInt16(f(layer.alpha * rt.g_segmentSpriteAlphaScale));
			if (this.colors === 0) {
				quad.color = toUint32((((((alpha << 8) + layer.red) << 8) + layer.green) << 8) + layer.blue);
			} else if (this.colors === 1) {
				quad.color = toUint32((alpha << 24) + 0x3737ff);
			}
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), ADDED, 0, 0, 0);
			// the glow
			quad.top = f(top - GLOW);
			quad.bottom = f(bottom + GLOW);
			quad.left = f(left - GLOW);
			quad.right = f(right + GLOW);
			quad.bottomRhw = rhwAt(bottom, rt.g_trailGlowBias);
			quad.topRhw = rhwAt(top, rt.g_trailGlowBias);
			const half = toInt16(f(layer.alpha * rt.g_depthAverageHalf));
			if (this.colors === 0) {
				quad.color = toUint32((((half << 8) + layer.red) << 16) + 0x3737);
			} else if (this.colors === 1) {
				quad.color = toUint32((half << 24) + 0x3737ff);
			}
			this.DrawQuad(quad, rt.ref(sprite, 'palette'), ADDED, 0, 0, 0);
		}
	}
}

/** the master: on its character, sets off a ring on each of its first two ticks */
export class LightPrintsEffect extends Effect {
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
		if (this.state.stateCnt <= 1) {
			const ring = this.LaunchEffectPrim(PP.PP_3D_SLOT_PARTICLE, vec3(0, 0, 0), PrintRing);
			this.state.currentPrimitive = ring;
			ring.state.duration = this.state.duration;
			ring.start(LIGHT_PRINTS.get(this.state.type), this.state.stateCnt);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** @return {Array<string>} every sprite the ids may play (no extension) */
export function lightPrintNames() {
	return [...new Set([...LIGHT_PRINTS.values()].map(kind => kind.sprite))];
}

for (const id of LIGHT_PRINTS.keys()) {
	registerRagEffect(id, LightPrintsEffect);
}
