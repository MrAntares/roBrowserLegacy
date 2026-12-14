/**
 * Renderer/Effects/Emitter/MapStrEffect.js
 *
 * A map's .str animations played on the screen over a spot: effect ids 109 (EF_BUBBLE, the bubbles of
 * Izlude's undersea dungeon), 110 (EF_GASPUSH, the gas of the Ant Hell) and 199 (EF_PONG, the drips of
 * Moscovia's, Niflheim's and Umbala's interiors), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against the
 * reference port of the client's effect (CRagEffect's EZ2 .str player: Init's .str name, ProcessEZ2STR,
 * Render and RenderAniClip), frame by frame (tests/renderer/MapStrEffectDiff.test.js), and against the
 * client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * What is played:
 * - one .str of data\texture\effect\: Bubble1 to Bubble4.str (one of the four at random), GasPush.str, or
 *   Pong1 to Pong3.str (one of the three at random);
 * - its layers (clips) play their key frames a tick at a time: a plain key sets the layer's quad, a delta
 *   key adds to it each tick until the next key; the texture frame steps as the key says (on, clamped,
 *   wrapping, backwards or back and forth);
 * - each layer but the first is drawn as a quad on the screen, in the .str's 640x480 space around the
 *   spot's point on the screen 80 pixels up, scaled with its distance, turned by its angle, in its
 *   colour and with its own blend;
 * - once every layer has played its keys the animation is over, and the effect with it (the map's effect
 *   maker lights a new one on its own timer).
 *
 * The numbers are single precision, rounded at each step (Math.fround), as the client's are, and the random
 * number it draws comes from the client's rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { memcpy, toInt, toUint8 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the animations, by id: the name, and how many it picks one from at random (%d: 1 to that) */
const ANIMATIONS = new Map([
	[EF.EF_BUBBLE, { name: 'Bubble%d.str', choices: 4 }],
	[EF.EF_GASPUSH, { name: 'GasPush.str', choices: 0 }],
	[EF.EF_PONG, { name: 'Pong%d.str', choices: 3 }]
]);

/** where the animation stands from the spot's point on the screen, in pixels */
const OFFSET_X = 0;
const OFFSET_Y = -80;
const OFFSET_Z = 0;
/** the centre of the .str's own 640x480 screen */
const STR_CENTER_X = 320;
const STR_CENTER_Y = 240;
/** a .str angle (1024ths of a turn) to degrees, and pi as the client's float holds it */
const ANGLE_UNITS_PER_DEGREE = 2.8444444444444;
const PI = 3.141592025756836;
/** the depth every quad is drawn at (just in front of everything) */
const SCREEN_DEPTH = 3.102121991105378e-5;
/** the effect queue flags of every quad (alpha blended, custom blend) */
const FLAGS = 1 | 4;
/** a layer whose keys are all played */
const DONE = -1;

/** the key types of a .str */
const SET_KEY = 0;
/** how a delta key moves the texture frame */
const TEXTURE_STILL = 0;
const TEXTURE_ADD = 1;
const TEXTURE_CLAMP = 2;
const TEXTURE_WRAP = 3;
const TEXTURE_BACKWARDS = 4;
const TEXTURE_PING_PONG = 5;

/** the float fields a delta key adds to a layer's quad each tick */
const DELTA_FIELDS = ['x', 'y', 'u', 'v', 'us', 'vs', 'u2', 'v2', 'us2', 'vs2'];
const DELTA_COLORS = ['crR', 'crG', 'crB', 'crA', 'rz'];

export class MapStrEffect extends Effect {
	/** where it is, how long it may last, and the .str it plays (picked at random for some ids) */
	Init(parent, id, deltaPos) {
		this.state.type = id;
		this.state.parent = parent;
		Object.assign(this.render.position, {
			x: parent.render.position.x,
			y: parent.render.position.y,
			z: parent.render.position.z
		});
		this.state.longitude = parent.render.angle;
		this.state.duration = rt.EffectLifetime(id);
		Object.assign(this.state.deltaPos, { x: deltaPos.x, y: deltaPos.y, z: deltaPos.z });
		const file = this.animationFile(id);
		// null while it loads (the engine plays the effect again once it is in)
		this.state.resource = rt.ResourceMgrInstance().Load(file);
		if (this.state.resource) {
			this.state.resource.Lock();
			this.state.resourceData = this.state.resource.data;
			this.state.endLayer = this.layersToPlay();
		}
	}

	/**
	 * @param {number} id EF_*
	 * @return {string} the .str it plays (one picked at random for some ids)
	 */
	animationFile(id) {
		return pickAnimation(ANIMATIONS.get(id));
	}

	/** every layer, less the first when it has no keys */
	layersToPlay() {
		const data = this.state.resourceData;
		return data.clips[0].frameCount === 0 ? data.clipCount - 1 : data.clipCount;
	}

	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		if (!this.play()) {
			return false;
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** the animation from its start (its layers' quads are kept) */
	restart() {
		this.state.currentLayer = 0;
		this.state.stateCnt = 0;
		this.state.endLayer = this.layersToPlay();
		this.state.currentKey.fill(0, 0, this.state.resourceData.clipCount);
	}

	/**
	 * A tick of the animation: each layer's quad at this tick
	 *
	 * @param {number} [x] the animation's offset from the spot's point on the screen
	 * @param {number} [y] (80 pixels up, unless another is given)
	 * @param {number} [z]
	 * @return {boolean} false when there is nothing to play, or it is over (and played as often as it may)
	 */
	play(x = OFFSET_X, y = OFFSET_Y, z = OFFSET_Z) {
		const state = this.state;
		if (state.resource === null) {
			return false;
		}
		if (state.currentLayer >= state.endLayer) {
			if (++state.loopCount > state.loopLimit) {
				return false;
			}
			this.restart();
		}
		// the spot's point on the screen, then the animation's offset from it
		const point = rt.TransformVert(rt.g_modeMgr.GetGameMode().camera.frame.view, state.parent.render.position);
		state.tlvertX = f(point.x + x);
		state.tlvertY = f(point.y + y);
		state.tlvertZ = f(point.z + z);
		// the client notes an offset other than the usual one (nothing reads it)
		state.defZ = x === OFFSET_X && y === OFFSET_Y && z === OFFSET_Z ? 0 : 1;
		// the wraps a backwards texture frame takes off: kept from one layer to the next within a tick
		const wraps = { count: 0 };
		const data = state.resourceData;
		for (let layer = 0; layer < data.clipCount; ++layer) {
			state.layerDrawn[layer] = false;
			const clip = data.clips[layer];
			if (clip === null || clip.frameCount === 0 || state.currentKey[layer] === DONE) {
				continue;
			}
			let index = state.currentKey[layer];
			const elapsed = state.stateCnt - clip.frames[index].frame;
			if (elapsed < 0) {
				continue;
			}
			// on to the next key when its tick has come
			if (elapsed !== 0 && clip.frames[index + 1]?.frame === state.stateCnt) {
				if (++state.currentKey[layer] >= clip.frameCount - 1) {
					state.currentKey[layer] = DONE;
					++state.currentLayer;
				}
				++index;
			}
			const key = clip.frames[index];
			const quad = state.transforms[layer];
			if (key.type === SET_KEY) {
				memcpy(quad, key.transform);
				// a key at the same tick as this one follows it at once
				if (state.currentKey[layer] !== DONE && clip.frames[index + 1]?.frame === key.frame) {
					++state.currentKey[layer];
				}
			} else {
				this.step(quad, key.transform, clip, elapsed, wraps);
			}
			state.layerDrawn[layer] = true;
		}
		return true;
	}

	/** a delta key's tick: its changes added to the layer's quad, and the texture frame moved */
	step(quad, delta, clip, elapsed, wraps) {
		for (const field of DELTA_FIELDS) {
			quad[field] = f(quad[field] + delta[field]);
		}
		for (let corner = 0; corner < 4; ++corner) {
			quad.ax[corner] = f(quad.ax[corner] + delta.ax[corner]);
		}
		for (let corner = 0; corner < 4; ++corner) {
			quad.ay[corner] = f(quad.ay[corner] + delta.ay[corner]);
		}
		for (const field of DELTA_COLORS) {
			quad[field] = f(quad[field] + delta[field]);
		}
		const textures = clip.textureCount;
		switch (delta.anitype) {
			case TEXTURE_STILL:
				break;
			case TEXTURE_ADD:
				quad.aniframe = f(quad.aniframe + delta.aniframe);
				break;
			case TEXTURE_CLAMP:
				quad.aniframe = f(quad.aniframe + delta.anidelta);
				if (quad.aniframe >= textures) {
					quad.aniframe = f(textures - 1);
				}
				break;
			case TEXTURE_PING_PONG: {
				// from the key's frame, so many ticks on, back and forth over the textures
				let frame = toInt(f(quad.aniframe + f(delta.anidelta * elapsed)));
				const last = textures - 1;
				const turns = toInt(frame / last);
				frame = turns & 1 ? last - (frame - Math.imul(turns, last)) : frame - Math.imul(turns, last);
				quad.aniframe = frame;
				break;
			}
			case TEXTURE_WRAP: {
				const frame = (quad.aniframe = f(quad.aniframe + delta.anidelta));
				if (quad.aniframe >= textures) {
					wraps.count = toInt(f(frame / textures));
					quad.aniframe = f(frame - f(wraps.count * textures));
				}
				break;
			}
			case TEXTURE_BACKWARDS: {
				let frame = (quad.aniframe = f(quad.aniframe - delta.anidelta));
				if (frame < 0) {
					// the client takes off the wraps counted before (by this layer's last wrap, or another's)
					frame = f(frame - f(wraps.count * textures));
					wraps.count = toInt(f(frame / textures));
					if (frame < 0) {
						frame = f(frame + textures);
					}
					quad.aniframe = frame;
				}
				break;
			}
		}
	}

	/** each layer the tick played, but the first, as a quad on the screen */
	Render(view) {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.PartyEffectVisible()) {
			return;
		}
		const data = this.state.resourceData;
		if (!data || !this.state.parent) {
			return;
		}
		for (let layer = 1; layer < data.clipCount; ++layer) {
			if (this.state.layerDrawn[layer]) {
				this.drawLayer(data.clips[layer], this.state.transforms[layer], view);
			}
		}
	}

	/** a layer's quad: placed in the .str's screen around the spot, scaled with its distance, turned, coloured */
	drawLayer(clip, quad, view) {
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const reciprocalDepth = { v: 0 };
		rt.g_renderer.ProjectViewport(
			this.state.parent.render.position,
			view.values,
			screenX,
			screenY,
			reciprocalDepth
		);
		const scale = rt.g_renderer.ScaleDistance(reciprocalDepth.v);
		const primitive = rt.g_renderer.primitives.AcquireLocal();
		const vertices = primitive.vertices;
		setCorners(vertices, quad);

		// the texture's frame, its image only a part of the texture (rounded up to powers of two)
		const frame = toInt(quad.aniframe);
		const texture = clip.Texture(frame < 0 ? 0 : frame);
		const scaleU = f(texture.ImageWidth() / texture.TextureWidth());
		const scaleV = f(texture.ImageHeight() / texture.TextureHeight());
		for (const vertex of vertices) {
			vertex.u = f(vertex.u * scaleU);
			vertex.v = f(vertex.v * scaleV);
		}

		const radians = f(f(f(quad.rz / ANGLE_UNITS_PER_DEGREE) / 180) * PI);
		const sin = f(Math.sin(radians));
		const cos = f(Math.cos(radians));
		const centerX = f(quad.x - STR_CENTER_X);
		const centerY = f(quad.y - STR_CENTER_Y);
		const { tlvertX, tlvertY } = this.state;
		for (const vertex of vertices) {
			const turnedX = f(f(vertex.x * cos) - f(vertex.y * sin));
			const turnedY = f(f(vertex.x * sin) + f(vertex.y * cos));
			vertex.x = f(f(f(centerX + turnedX) * scale) + tlvertX);
			if (rt.g_session.IsScreenShakeActive()) {
				// shaking: mirrored about the spot's point, pushed by its distance from where it stands
				const shake = f(screenY.v - tlvertY);
				vertex.y = f(f(tlvertY - f(f(centerY + turnedY) * scale)) + f(shake + shake));
			} else {
				vertex.y = f(f(f(centerY + turnedY) * scale) + tlvertY);
			}
		}

		const red = toUint8(toInt(quad.crR));
		const green = toUint8(toInt(quad.crG));
		const blue = toUint8(toInt(quad.crB));
		const color = ((((((toInt(quad.crA) << 8) + red) << 8) + green) << 8) + blue) >>> 0;
		for (const vertex of vertices) {
			vertex.diffuse = color;
			vertex.specular = 0xffffffff;
			vertex.z = SCREEN_DEPTH;
			vertex.rhw = reciprocalDepth.v;
		}
		primitive.texture = texture;
		primitive.sourceBlend = quad.srcalpha;
		primitive.destinationBlend = quad.destalpha;
		primitive.textureMode = quad.mtpreset;
		rt.g_renderer.Submit(primitive, FLAGS);
	}
}

/**
 * A layer's quad corners and their texture coordinates, from its four x and y: the corners 1 (top left),
 * 3 (top right), 0 (bottom left) and 2 (bottom right), mirrored when the .str's x or y run backwards
 */
function setCorners(vertices, quad) {
	const right = f(quad.u + quad.us);
	const bottom = f(quad.v + quad.vs);
	const [topLeft, topRight, bottomLeft, bottomRight] = [vertices[1], vertices[3], vertices[0], vertices[2]];
	if (quad.ax[0] < quad.ax[1]) {
		Object.assign(topLeft, { x: quad.ax[0], u: quad.u });
		Object.assign(topRight, { x: quad.ax[1], u: right });
		Object.assign(bottomLeft, { x: quad.ax[3], u: quad.u });
		Object.assign(bottomRight, { x: quad.ax[2], u: right });
	} else {
		Object.assign(topLeft, { x: quad.ax[1], u: right });
		Object.assign(topRight, { x: quad.ax[0], u: quad.u });
		Object.assign(bottomLeft, { x: quad.ax[2], u: right });
		Object.assign(bottomRight, { x: quad.ax[3], u: quad.u });
	}
	if (quad.ay[1] < quad.ay[2]) {
		Object.assign(topRight, { y: quad.ay[1], v: quad.v });
		Object.assign(bottomRight, { y: quad.ay[2], v: bottom });
		Object.assign(topLeft, { y: quad.ay[0], v: quad.v });
		Object.assign(bottomLeft, { y: quad.ay[3], v: bottom });
	} else {
		Object.assign(topRight, { y: quad.ay[2], v: bottom });
		Object.assign(bottomRight, { y: quad.ay[1], v: quad.v });
		Object.assign(topLeft, { y: quad.ay[3], v: bottom });
		Object.assign(bottomLeft, { y: quad.ay[0], v: quad.v });
	}
}

/**
 * @param {object} animation { name, choices }: a name with %d is one of 1 to choices, picked with the client's rand()
 * @return {string}
 */
export function pickAnimation({ name, choices }) {
	return choices ? name.replace('%d', String(Math.max(rt.rand() % choices, 0) + 1)) : name;
}

/**
 * @param {object} animation { name, choices }
 * @return {Array<string>} every .str it may play
 */
export function animationChoices({ name, choices }) {
	return choices ? Array.from({ length: choices }, (_, index) => name.replace('%d', String(index + 1))) : [name];
}

/** the .str files the ids may play, for loading them before they are played */
export function animationNames(id) {
	return animationChoices(ANIMATIONS.get(id));
}

for (const id of ANIMATIONS.keys()) {
	registerRagEffect(id, MapStrEffect);
}
