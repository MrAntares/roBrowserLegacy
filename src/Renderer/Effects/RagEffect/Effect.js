/**
 * Renderer/Effects/RagEffect/Effect.js
 *
 * What every hand-written effect (the classes in Rag/ and Emitter/) starts from: the client's CRagEffect, an effect
 * id played on an actor or a spot, with its primitives (Primitive.js). Each subclass plays its id itself (OnProcess);
 * this gives it the client's starting state (CRagEffect's constructor and the common part of Init), its ticks with
 * its primitives' (tick), the messages the game sends it (SendMsg), its primitives' launch (LaunchEffectPrim),
 * whether it may be seen (PartyEffectVisible), the .str layers it draws (Render, RenderAniClip), and CRenderObject's
 * facing and distance (ObjectGeometry.js). It also keeps which class plays which id (registerRagEffect).
 *
 * Written for roBrowser from the client's RagEffect.cpp, EffectPrim.cpp and EffectVisibility.cpp. The generated
 * port of CRagEffect (tests/reference/RagEffect.js, tests/reference/gen/RagEffect.gen.js) stays the reference the tests compare against, and plays
 * the one id with no class here (EF_STATUS_STATE, the status icon column).
 */

import * as rt from './CppRuntime.js';
import {
	cameraView,
	makeStruct,
	registerFunctions,
	RenderObjectDefaults,
	toInt,
	toUint32,
	toUint8
} from './CppRuntime.js';
import { EF, LIFETIME } from './RagEffectData.js';
import { ObjectGeometry, transformVert } from './ObjectGeometry.js';
// the afterimages and hallucinations some effects put in the world (CBlurPC, CHalluPC...)
import './Afterimage.js';

const f = Math.fround;

/** the classes written for roBrowser that play an effect id, by id */
const CLASSES = new Map();

/**
 * @param {number} id EF_*
 * @param {Function} Class an Effect subclass
 */
export function registerRagEffect(id, Class) {
	CLASSES.set(id, Class);
}

/**
 * @param {number} id EF_*
 * @return {Function|undefined} the class written for roBrowser that plays the id
 */
export function registeredEffect(id) {
	return CLASSES.get(id);
}

/**
 * new CRagEffect for an id, of the class written for it; an id with none (EF_STATUS_STATE: roBrowser shows the status
 * icons in its own UI) gets a plain Effect, which draws nothing and ends on its first tick
 *
 * @param {object} parent EffectActor
 * @param {number} id EF_*
 * @param {object} [deltaPos] vec3
 * @return {Effect}
 */
export function createEffect(parent, id, deltaPos) {
	const Class = CLASSES.get(id) || Effect;
	return new Class(parent, id, deltaPos);
}

/**
 * The client's ActorEffectVisible (EffectVisibility.cpp): whether an actor's effects show. Anything but a character
 * shows them; the player's own, and a party member's in PvP, always (unless restricted); others as the actor says.
 *
 * @param {object} actor
 * @param {boolean} restricted
 * @return {boolean}
 */
function actorEffectVisible(actor, restricted) {
	if (!actor) {
		return false;
	}
	if (actor.render.isCharacter === 0) {
		return true;
	}
	if (!restricted) {
		if (actor.render.accountId === rt.g_session.m_aid) {
			return true;
		}
		if (rt.g_session.IsPvpMap() && rt.g_session.IsPartyMember(actor.render.accountId, 1)) {
			return true;
		}
	}
	return actor.EffectVisible();
}

/**
 * The client's SetAniClipCorners (RagEffect.cpp): a .str layer's four corners and texture coordinates, its corners
 * ordered so its quad is never turned inside out
 *
 * @param {Array} vertices the quad's four
 * @param {object} transform the layer's key: its corners (ax, ay) and texture window (u, us, v, vs)
 */
function setAniClipCorners(vertices, transform) {
	const right = f(transform.u + transform.us);
	const bottom = f(transform.v + transform.vs);
	const [ax, ay] = [transform.ax, transform.ay];
	const across = ax[0] < ax[1] ? [ax[3], ax[0], ax[2], ax[1]] : [ax[2], ax[1], ax[3], ax[0]];
	const us = ax[0] < ax[1] ? [transform.u, transform.u, right, right] : [right, right, transform.u, transform.u];
	const down = ay[1] < ay[2] ? [ay[3], ay[0], ay[2], ay[1]] : [ay[0], ay[3], ay[1], ay[2]];
	const vs = ay[1] < ay[2] ? [bottom, transform.v, bottom, transform.v] : [transform.v, bottom, transform.v, bottom];
	for (let index = 0; index < 4; index++) {
		Object.assign(vertices[index], { x: across[index], u: us[index], y: down[index], v: vs[index] });
	}
}

export default class Effect {
	/**
	 * new CRagEffect, then its Init
	 *
	 * @param {object} parent EffectActor: { render: RenderObjectState }, position in client units
	 * @param {number} id EF_*
	 * @param {object} [deltaPos] vec3
	 */
	constructor(parent, id, deltaPos = { x: 0, y: 0, z: 0 }) {
		/** @var {object} RagEffectState */
		this.state = makeStruct('RagEffectState');
		/** @var {object} RenderObjectState (CRenderObject) */
		this.render = makeStruct('RenderObjectState');
		this.Construct();
		if (parent) {
			this.Init(parent, id, deltaPos);
		}
	}

	/**
	 * One tick of the master and its primitives, in the order the client's scene processes them. Primitives outlive
	 * the master until their own end, as long as it exists; when it ends they lose it and end too.
	 *
	 * @return {boolean} false once the master and every primitive are over
	 */
	tick() {
		if (this.alive !== false) {
			this.alive = !!this.OnProcess();
			if (!this.alive) {
				// ~CRagEffect: HandleMasterMessage tells each primitive its master is gone
				for (const prim of this.state.primList) {
					prim.HandleMasterMessage(null, 0x18, 0, 0, 0, 0, 0, 0, 0);
				}
			}
		}
		const prims = this.state.primList;
		for (let i = 0; i < prims.length; ++i) {
			if (!prims[i].onProcess()) {
				prims.splice(i--, 1);
			}
		}
		return this.alive || prims.length > 0;
	}

	/** Submit every primitive's triangles, then the master's own layers (the .str clips it plays) */
	draw() {
		for (const prim of this.state.primList) {
			prim.draw();
		}
		if (this.alive !== false) {
			this.Render(cameraView());
		}
	}

	/**
	 * An id's own class plays it; a plain Effect (an id with no class) ends at once
	 *
	 * @return {boolean} whether it goes on
	 */
	OnProcess() {
		return false;
	}

	/** CRagEffect's constructor: the state every effect starts from */
	Construct() {
		const state = this.state;
		Object.assign(state, {
			visibilityFlags: 0,
			parent: null,
			count: 0,
			stateCnt: 0,
			type: 0,
			level: 1,
			flag: 0,
			defZ: 0,
			isDirection: 0,
			resource: null,
			resourceData: null,
			currentLayer: 0,
			loopCount: 0,
			loopLimit: 0,
			forceRender: 0,
			currentPrimitive: null,
			tag: 0
		});
		for (const vector of [state.deltaPos, state.deltaPos2, state.deltaPos3]) {
			Object.assign(vector, { x: 0, y: 0, z: 0 });
		}
		rt.memset(state.currentKey, 0);
		rt.memset(state.vertices, 0);
		for (let channel = 0; channel < 4; channel++) {
			state.colorChannels[channel] = -1;
		}
	}

	/**
	 * CRagEffect::Init: its id, its actor and place, its lifetime, and its offset. (The ids that play a .str have
	 * MapStrEffect's own.)
	 *
	 * @param {object} parent
	 * @param {number} id EF_*
	 * @param {object} deltaPos vec3
	 */
	Init(parent, id, deltaPos) {
		const state = this.state;
		state.type = id;
		state.parent = parent;
		const at = parent.render.position;
		Object.assign(this.render.position, { x: at.x, y: at.y, z: at.z });
		state.longitude = parent.render.angle;
		this.SetStateDuration(LIFETIME.get(id) || 0);
		Object.assign(state.deltaPos, { x: deltaPos.x, y: deltaPos.y, z: deltaPos.z });
	}

	/** @param {number} duration in ticks */
	SetStateDuration(duration) {
		this.state.duration = duration;
	}

	/**
	 * CRagEffect::LaunchEffectPrim: a primitive of its own class, set up, listed and put in the scene
	 *
	 * @param {number} type PP_*
	 * @param {object} deltaPos vec3
	 * @param {Function} Class a Primitive subclass
	 * @return {Primitive}
	 */
	LaunchEffectPrim(type, deltaPos, Class) {
		const primitive = new Class();
		primitive.Initialize(this, type, deltaPos);
		this.state.primList.push(primitive);
		rt.g_modeMgr.GetGameMode().scene.objects.push(primitive);
		return primitive;
	}

	/**
	 * CRagEffect::SendMsg: what the game (or another effect) tells it
	 * - 14: a place (deltaPos), and a second (deltaPos2);
	 * - 24: its actor is gone; 25: a primitive is done with (or, with first set, all of them);
	 * - 44: its count, at most 50 (Tanji's size...), or, with 65535 / 65534, a body effect's colour or place;
	 * - 46: its four parameters; 80: its lifetime; 127: its colour; 143: its primitive's change.
	 */
	SendMsg(sender, messageLow, messageHigh, first, secondLow, secondHigh, thirdLow) {
		const state = this.state;
		const message = rt.joinInt64(messageHigh, messageLow);
		const second = rt.joinInt64(secondHigh, secondLow);
		const place = (vector, value) => {
			const position = rt.floatView(value);
			[vector.x, vector.y, vector.z] = [position[0], position[1], position[2]];
		};
		const at = (x, y, z) => Object.assign(this.render.position, { x, y, z });
		switch (message) {
			case 25:
				if (first === 0) {
					if (sender !== null) {
						const index = state.primList.indexOf(sender);
						if (index !== -1) {
							state.primList.splice(index, 1);
						}
					}
				} else {
					for (const prim of state.primList) {
						prim.HandleMasterMessage(null, 24, 0, 0, 0, 0, 0, 0, 0);
					}
					state.primList.splice(0, state.primList.length);
				}
				break;
			case 46: {
				const param = rt.floatView(first);
				for (let index = 0; index < 4; index++) {
					state.param[index] = param[index];
				}
				break;
			}
			case 24:
				state.parent = null;
				break;
			case 143:
				if (first === 735 || first === 736 || first === 737 || first === 738) {
					state.currentPrimitive.state.isChangeProcessed = toUint32(second);
				}
				break;
			case 44:
				if (first === 65535) {
					if (second === EF.EF_TWOHANDQUICKEN || second === EF.EF_SPEARQUICKEN) {
						at(200, 200, 0);
					} else if (second === EF.EF_OVERTHRUST) {
						at(250, 150, 150);
					} else if (second === EF.EF_ENERGYCOAT) {
						at(180, 180, 250);
					} else if (second === EF.EF_FASTMOVE) {
						at(250, 250, 250);
						state.duration = thirdLow;
					} else if (
						second === EF.EF_MAKEHALLU ||
						second === EF.EF_MAKEHALLU2 ||
						second === EF.EF_MAKEFEINT
					) {
						at(250, 250, 250);
					} else if (second === EF.EF_SC_ESCAPE) {
						place(state.deltaPos, thirdLow);
						state.duration = 20;
					}
				} else if (first === 65534) {
					if (second === EF.EF_OVERTHRUST) {
						at(-1, -1, -1);
					} else if (second === EF.EF_TWOHANDQUICKEN) {
						at(-2, -2, -2);
					}
				} else {
					state.count = toUint32(first);
					if ((state.count | 0) > 50) {
						state.count = 50;
					}
				}
				break;
			case 14:
				if (first !== 0) {
					place(state.deltaPos, first);
				}
				if (second !== 0) {
					place(state.deltaPos2, second);
				}
				break;
			case 80:
				this.SetStateDuration(first | 0);
				break;
			case 127:
				state.colorChannels[0] = first | 0;
				state.colorChannels[1] = second | 0;
				state.colorChannels[2] = thirdLow;
				break;
		}
	}

	/**
	 * The client's CRagEffect::PartyEffectVisible: whether its effects show (the game's option for others' effects,
	 * unless it is forced; a line link's other end; its actor)
	 *
	 * @return {boolean}
	 */
	PartyEffectVisible() {
		const state = this.state;
		if (rt.g_serviceOptions.Get(8) == 0 && state.forceRender === 0) {
			return false;
		}
		if (state.type === EF.EF_LINELINK) {
			const target = rt.g_modeMgr.GetGameMode().scene.GetGameActorByAidIncludeMe(toUint32(state.deltaPos.y));
			if (!actorEffectVisible(target, false)) {
				return false;
			}
		}
		return actorEffectVisible(state.parent, state.visibilityFlags !== 0);
	}

	/**
	 * CRagEffect::Render: the layers of its .str drawn this tick, each a quad on the screen
	 *
	 * @param {object} view the camera's
	 */
	Render(view) {
		const state = this.state;
		if (!rt.g_session.IsEffectRenderEnabled() || !this.PartyEffectVisible()) {
			return;
		}
		if (!state.resourceData || !state.parent) {
			return;
		}
		let index = 0;
		for (let layer = 1; layer < state.resourceData.clipCount; ++layer) {
			if (state.layerDrawn[layer]) {
				this.RenderAniClip(state.resourceData.clips[layer], state.transforms[layer], index, view);
				index += 2;
			}
		}
	}

	/**
	 * CRagEffect::RenderAniClip: a .str layer's quad, in the 640 by 480 frame of the .str, scaled by how far the actor
	 * is and placed on the screen at it, turned, coloured and blended as the layer's key says
	 *
	 * @param {object} clip the layer
	 * @param {object} transform its key this tick
	 * @param {number} index (unused)
	 * @param {object} view the camera's
	 */
	RenderAniClip(clip, transform, index, view) {
		const [screenX, screenY, rhw] = [{ v: 0 }, { v: 0 }, { v: 0 }];
		rt.g_renderer.ProjectViewport(this.state.parent.render.position, view.values, screenX, screenY, rhw);
		const scale = rt.g_renderer.ScaleDistance(rhw.v);
		const primitive = rt.g_renderer.primitives.AcquireLocal();
		const vertices = primitive.vertices;
		// its quad's four corners
		const corners = [vertices[0], vertices[1], vertices[2], vertices[3]];
		setAniClipCorners(vertices, transform);
		const frame = toInt(transform.aniframe);
		const texture = clip.Texture(frame < 0 ? 0 : frame);
		const scaleU = f(texture.ImageWidth() / texture.TextureWidth());
		const scaleV = f(texture.ImageHeight() / texture.TextureHeight());
		for (const vertex of corners) {
			vertex.u = f(vertex.u * scaleU);
			vertex.v = f(vertex.v * scaleV);
		}
		const radians = f(f(f(transform.rz / 2.8444444444444) / 180) * 3.141592025756836);
		const sine = f(Math.sin(radians));
		const cosine = f(Math.cos(radians));
		const { tlvertX, tlvertY } = this.state;
		for (const vertex of corners) {
			const [x, y] = [vertex.x, vertex.y];
			const turnedX = f(f(x * cosine) - f(y * sine));
			const turnedY = f(f(x * sine) + f(y * cosine));
			vertex.x = f(f(f(f(transform.x - 320) + turnedX) * scale) + tlvertX);
			if (rt.g_session.IsScreenShakeActive()) {
				const shake = f(screenY.v - tlvertY);
				vertex.y = f(f(tlvertY - f(f(f(transform.y - 240) + turnedY) * scale)) + f(shake + shake));
			} else {
				vertex.y = f(f(f(f(transform.y - 240) + turnedY) * scale) + tlvertY);
			}
		}
		const color = toUint32(
			(((((toInt(transform.crA) << 8) + toUint8(toInt(transform.crR))) << 8) + toUint8(toInt(transform.crG))) <<
				8) +
				toUint8(toInt(transform.crB))
		);
		for (const vertex of corners) {
			vertex.diffuse = color;
			vertex.specular = 0xffffffff;
			vertex.z = 3.102121991105378e-5;
			vertex.rhw = rhw.v;
		}
		primitive.texture = texture;
		primitive.sourceBlend = transform.srcalpha;
		primitive.destinationBlend = transform.destalpha;
		primitive.textureMode = transform.mtpreset;
		rt.g_renderer.Submit(primitive, 1 | 4);
	}
}

// CRagEffect : CRenderObject: its defaults, under what the class itself defines (RenderObjectDefaults has stubs
// such as SendMsg)
for (const [key, value] of Object.entries({ ...RenderObjectDefaults, ...ObjectGeometry })) {
	if (!Object.prototype.hasOwnProperty.call(Effect.prototype, key)) {
		Effect.prototype[key] = value;
	}
}

// what the converted modules still in the game (ClientEffect.js) and the effects call through CppRuntime
registerFunctions({
	TransformVert: transformVert,
	/** EffectLifetime (EffectTypes.cpp) */
	EffectLifetime: id => LIFETIME.get(id) || 0
});
