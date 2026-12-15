/**
 * @module Renderer/Effects/RagEffect/ClientEffect
 *
 * The client's other effect family: CEffect objects that EffectLists
 * (g_effectMgr) spawns on an actor and updates each tick, drawing CParticle
 * quads. Here the max level auras (CLevel99Effect, CLevel99Orb1Effect,
 * CLevel99Orb2Effect, CLevel150Effect, CLevel150SubEffect), the chimney smoke
 * and the map emitters the EffectTool scripts set up (CEmitterEffect,
 * CAnimatedEmitterEffect, CMagicFloorEffect, CEvilsPawEffect, CWindEffect), converted from
 * rodecomp (gen/*.gen.js); the objects, the particle pools and the effect
 * manager are written here from the client's Effect.cpp, Particle.cpp,
 * ParticlePool.cpp, EffectMemoryMgr.cpp and EffectLists.cpp.
 */

import * as rt from './CppRuntime.js';
import { Matrix, assignStruct, makeArray, makeStruct, toInt, toUint32, toUint8, vec3, vset } from './CppRuntime.js';
import { EF } from './RagEffectData.js';
import { textureLoading } from './PrimRenderQueue.js';
import { EFFECT_LISTS_CLASSES } from './gen/EffectListsIds.gen.js';
import { getSprite, getAction } from './SpriteResource.js';

/** RenderVertex::Reset */
function resetVertex(vertex) {
	vertex.x = 0;
	vertex.y = 0;
	vertex.z = 0;
	vertex.rhw = 0;
	vertex.diffuse = 0;
	vertex.specular = 0xff000000;
	vertex.u = 0;
	vertex.v = 0;
}

/** RenderPrimitive::RenderPrimitive: its own quad, a triangle strip */
function makePrimitive() {
	const primitive = rt.g_renderer.primitives.AcquireLocal();
	primitive.quad.forEach(resetVertex);
	primitive.primitiveType = 5; // D3DPT_TRIANGLESTRIP
	return primitive;
}

/**
 * CParticle (Particles/Particle.h): the unions are views of one stored member
 * (animationValues, offset)
 */
let particleSerial = 0;
/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** the longest a particle waits for its textures (CEZ2STRParticle.Process) */
const TEXTURE_WAIT_MS = 2000;

export class CParticle {
	constructor(position, flags) {
		// its place in memory: ParticlePool orders its particles by it (a std::map of pointers). The client's
		// are heap addresses; here the order they were made in.
		this.address = ++particleSerial;
		this.effectId = 0;
		this.groupIndex = 0;
		this.columnIndex = 0;
		this.rowIndex = 0;
		this.auxiliaryIndex = 0;
		this.texture = null;
		this.flags = flags;
		this.scale = 0;
		this.position = vec3(position.x, position.y, position.z);
		this.motionVelocity = vec3();
		this.red = 0;
		this.green = 0;
		this.blue = 0;
		this.alpha = 0;
		this.effectParameter = 0;
		this.phaseParameter = 0;
		this.angleParameter = 0;
		this.animationValues = new Float32Array(21);
		this.animationParameters = this.animationValues.subarray(1);
		this.animationState = 0;
		this.frameIndex = 0;
		this.speedParameter = 0;
		this.angle = 0;
		this.auxiliaryParameter = 0;
		this.life = 0;
		this.offset = vec3();
		this.originX = 0;
		this.originY = 0;
		this.originZ = 0;
		this.elapsedFrames = 0;
		this.renderOptions = 0;
		this.primitive = makePrimitive();
		this.rotation = new Matrix();
		this.transform = new Matrix();
		this.vertices = makeArray(4, () => makeStruct('RenderVertex'));
		this.vertices.forEach(resetVertex);
		this.corners = makeArray(4, () => vec3());
		this.sourceBlend = 0;
		this.destinationBlend = 0;
		this.poolIndex = 0;
		this.depthOffset = 0;
		this.Reset();
	}

	get animationParameter() {
		return this.animationValues[0];
	}
	set animationParameter(value) {
		this.animationValues[0] = value;
	}
	get offsetX() {
		return this.offset.x;
	}
	set offsetX(value) {
		this.offset.x = Math.fround(value);
	}
	get offsetY() {
		return this.offset.y;
	}
	set offsetY(value) {
		this.offset.y = Math.fround(value);
	}
	get offsetZ() {
		return this.offset.z;
	}
	set offsetZ(value) {
		this.offset.z = Math.fround(value);
	}

	/**
	 * CParticle::Render: its quad, a part of its texture (top, bottom, left, right), projected and submitted.
	 * Called with a ParticleQuad or with its fields (billboard, top, bottom, left, right, unused, depth).
	 * Not billboarded, the quad is turned to the camera's yaw and moved to the particle, after its transform;
	 * billboarded, its transform alone places it. Nothing is drawn while its corners are all at 0, or once a
	 * corner falls behind the camera (its rhw, after the particle's depth offset, under 0). Without depth its
	 * corners are drawn at depth 0.
	 */
	Render(...args) {
		if (args.length === 1) {
			const q = args[0];
			return this.Render(+q.billboard, q.top, q.bottom, q.left, q.right, +q.unused, +q.depth);
		}
		const [billboard, top, bottom, left, right, , depth] = args;
		if (!this.vertices.some(v => v.x !== 0 || v.y !== 0 || v.z !== 0)) {
			return undefined;
		}
		this.SetQuad(this.vertices, top, bottom, left, right);
		const output = this.primitive.vertices;
		for (let i = 0; i < 4; ++i) {
			assignStruct(output[i], this.vertices[i]);
		}
		const camera = rt.g_modeMgr.GetGameMode().camera;
		let local = this.transform;
		if (!billboard) {
			const translation = new Matrix();
			translation.MakeTranslate(this.position.x, this.position.y, this.position.z);
			const rotation = new Matrix();
			rotation.AppendYRotation(Math.fround(Math.fround(camera.camera.yaw / 180) * PI));
			const facing = new Matrix();
			facing.Compose(rotation, translation);
			local = new Matrix();
			local.Compose(this.transform, facing);
		}
		const world = new Matrix();
		world.Compose(local, camera.frame.view);
		for (const vertex of output) {
			rt.g_renderer.Project(vec3(vertex.x, vertex.y, vertex.z), world.values, vertex);
			const rhw = Math.fround(this.depthOffset + vertex.rhw);
			vertex.rhw = rhw;
			if (rhw < 0) {
				return undefined;
			}
			vertex.z = depth ? rt.RhwToDepth(rhw) : 0;
		}
		this.primitive.texture = this.texture;
		this.primitive.sourceBlend = toUint32(this.sourceBlend);
		this.primitive.destinationBlend = toUint32(this.destinationBlend);
		rt.g_renderer.Submit(this.primitive, this.flags);
		return undefined;
	}

	/** CParticle::SetQuad: the corners' colour (alpha, red, green, blue) and texture coordinates */
	SetQuad(vertices, top, bottom, left, right) {
		const color = toUint32((((((this.alpha << 8) | this.red) << 8) | this.green) << 8) | this.blue);
		const uv = [
			[left, top],
			[right, top],
			[left, bottom],
			[right, bottom]
		];
		for (let i = 0; i < 4; ++i) {
			vertices[i].diffuse = color;
			[vertices[i].u, vertices[i].v] = uv[i];
		}
	}

	/** CParticle::InitParticleQuad: a square two units across, facing the camera, at depth 1 */
	InitParticleQuad(vertices) {
		const corners = [
			[-1, 1],
			[1, 1],
			[-1, -1],
			[1, -1]
		];
		for (let i = 0; i < 4; ++i) {
			[vertices[i].x, vertices[i].y] = corners[i];
			vertices[i].z = 1;
		}
	}

	/** CParticle::SetColor: -1 leaves a channel as it is */
	SetColor(red, green, blue) {
		if (red !== -1) {
			this.red = red;
		}
		if (green !== -1) {
			this.green = green;
		}
		if (blue !== -1) {
			this.blue = blue;
		}
	}

	SetTexture(name) {
		this.texture = rt.g_texMgr.Load(name, 0, 0, 1, 0);
	}

	/** CParticle::SetRenderFlag: the primitive's depthFlags */
	SetRenderFlag(value) {
		this.primitive.depthFlags = value;
	}

	/** ResetParticle */
	Reset() {
		this.red = 0xff;
		this.green = 0xff;
		this.blue = 0xff;
		this.scale = 1;
		this.speedParameter = 0;
		this.texture = null;
		this.alpha = 0xff;
		this.angle = 0;
		this.life = 0;
		this.auxiliaryParameter = 0;
		this.auxiliaryIndex = 0;
		this.elapsedFrames = 0;
		this.renderOptions = 0;
		vset(this.offset, vec3());
		this.sourceBlend = 5;
		this.destinationBlend = 2;
		// primitive = RenderPrimitive(): its operator= copies the quad only
		this.primitive.quad.forEach(resetVertex);
		this.transform.Identity();
		this.depthOffset = 0;
		for (let i = 0; i < 4; ++i) {
			this.vertices[i].x = 0;
			this.vertices[i].y = 0;
			this.vertices[i].z = 0;
			vset(this.corners[i], vec3());
		}
		this.InitParticleQuad(this.vertices);
	}

	ReleaseResource() {}
}

/** CSpriteParticle (Particles/SpriteParticle.h): a particle drawing the cells of an .act frame */
export class CSpriteParticle extends CParticle {
	/** CSpriteParticle::Reset (CParticle's constructor calls it before this one's fields exist) */
	Reset() {
		super.Reset();
		this.velocity = this.velocity || vec3();
		this.spriteName = null;
		this.actionName = null;
		this._sprite = null;
		this._action = null;
		this.frameDelay = 0;
		this.spin = 0;
		this.acceleration = this.acceleration || 0;
		this.velocity.x = 0;
		this.velocity.y = 0;
		this.velocity.z = 0;
		this.animation = 0;
		this.frame = 0;
		this.loopMode = 0; // MT_LOOP
		this.applyActorExtent = 0;
		this.applyActorLift = 0;
		this.screenOffsetX = 0;
		this.screenOffsetY = 0;
		this.actorId = 0;
	}

	/**
	 * the CSprRes / CActRes: the client has them at once, here they load in the
	 * background and the particle draws nothing until they are in
	 */
	get sprite() {
		if (!this._sprite && this.spriteName) {
			this._sprite = getSprite(this.spriteName);
		}
		return this._sprite;
	}
	get action() {
		if (!this._action && this.actionName) {
			this._action = getAction(this.actionName, this.spriteName);
		}
		return this._action;
	}

	SetSprite(name) {
		this.spriteName = name;
		this._sprite = null;
	}

	SetAction(name) {
		this.actionName = name;
		this._action = null;
	}

	/** CSpriteParticle::ScaleByActorFadePulse: its actor's fade pulse scales it ({ v }) */
	ScaleByActorFadePulse(scale) {
		const actor = rt.FindRenderObject(this.actorId);
		if (actor) {
			actor.ScaleByFadePulse(scale);
		}
	}

	/**
	 * CSpriteParticle::UpdateFrame: the next frame of its action every frameDelay ticks (every tick for 0); at
	 * the end it starts again (loop mode 0), dies (1) or holds the last frame (2); mode 3 holds its frame
	 */
	UpdateFrame() {
		if (!this.action || this.loopMode === 3) {
			return;
		}
		const frameCount = this.action.FrameCount(this.animation) | 0;
		const delay = toInt(this.frameDelay);
		if (delay === 0 || (this.elapsedFrames >= delay && this.elapsedFrames % delay === 0)) {
			++this.frame;
		}
		if (this.frame >= frameCount) {
			if (this.loopMode === 0) {
				this.frame = 0;
			} else if (this.loopMode === 1) {
				this.life = -1;
			} else if (this.loopMode === 2) {
				this.frame = frameCount - 1;
			}
		}
	}

	/** whether it still lives: a life of 0 is forever, else life seconds of 60 ticks */
	isActive() {
		return this.life === 0 || Math.fround(this.life * 60) > this.elapsedFrames;
	}

	/**
	 * CSpriteParticle::Draw: each cell of its action's frame, a quad facing the camera like a sprite on the
	 * screen. mode 1 moves the frame on first. A cell is sized to its image and scaled for the distance (and
	 * the actor's fade pulse), turned by its rotation, placed at its offset; then the particle's size, its
	 * angle, turned to the camera, moved to the particle, and its transform. On an actor (actorId) it is moved
	 * on the screen by screenOffset, the actor's extent and lift (applyActorExtent, applyActorLift), unless the
	 * actor is transformed. Each cell is a little nearer than the one before.
	 */
	Draw(mode) {
		if (mode === 1) {
			this.UpdateFrame();
		}
		const sprite = this.isActive() && this.sprite;
		const action = sprite && this.action;
		if (!action) {
			return;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera;
		const view = camera.frame.view.values;
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const distance = { v: 0 };
		rt.g_renderer.ProjectViewport(this.position, view, screenX, screenY, distance);
		const scaleDistance = { v: rt.g_renderer.ScaleDistance(distance.v) };
		this.ScaleByActorFadePulse(scaleDistance);
		const frame = action.Frame(this.animation, this.frame);
		for (let i = 0; i < frame.cellCount; ++i) {
			const cell = frame.Cell(i);
			if (cell.image === -1) {
				continue;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const [texture, record] = cellTexture(image, sprite.palette);
			if (cell.mirrored & 1) {
				this.SetQuad(this.vertices, record.v1, record.v0, record.u1, record.u0);
			} else {
				this.SetQuad(this.vertices, record.v1, record.v0, record.u0, record.u1);
			}
			const primitive = rt.g_renderer.primitives.AcquireLocal();
			rt.memcpy(primitive.vertices, this.vertices);
			primitive.texture = texture;
			if (this.renderOptions & 0x200) {
				// the cell's own colour, its alpha times the particle's
				const channels = cell.colorChannels;
				const unit = Math.fround(1 / 255);
				const a = toInt(f32(f32(f32(this.alpha * unit) * f32(channels.alpha * unit)) * 255));
				const { red, green, blue } = channels;
				const color = toUint32((((((toUint8(a) << 8) | red) << 8) | green) << 8) | blue);
				primitive.vertices.forEach(v => (v.diffuse = color));
			}
			// the cell: its image's size, scaled for the distance, turned, at its offset
			const halfWidth = f32(image.width * 0.5);
			const halfHeight = f32(image.height * 0.5);
			const viewport = rt.g_renderer.viewport;
			const scaleX = f32(f32(scaleDistance.v * cell.scaleX) / f32(distance.v * viewport.scaleX));
			const scaleY = f32(f32(scaleDistance.v * cell.scaleY) / f32(distance.v * viewport.scaleY));
			const cellMatrix = composeAll([
				scaling(f32(scaleX * halfWidth), f32(scaleY * halfHeight), 1),
				zRotation(cell.rotation),
				translate(f32(f32(cell.x + halfWidth) * scaleX), f32(f32(cell.y + halfHeight) * scaleY), 0)
			]);
			const cellCorners = primitive.vertices.slice(0, 4).map(v => transformPoint(cellMatrix, v));
			// the particle: its size, its angle, facing the camera, at its place, then its transform
			const rotation = zRotation(this.angle);
			rotation.AppendXRotation(toRadians(camera.camera.pitch));
			rotation.AppendYRotation(toRadians(camera.camera.yaw));
			const world = composeAll([
				scaling(this.scale, this.scale, 1),
				rotation,
				translate(this.position.x, this.position.y, this.position.z),
				this.transform
			]);
			for (let v = 0; v < 4; ++v) {
				rt.g_renderer.Project(transformPoint(world, cellCorners[v]), view, primitive.vertices[v]);
			}
			this.shiftOnActor(primitive, scaleDistance.v);
			const depthOffset = f32(f32(i * 9.999999747378752e-6) + this.depthOffset);
			if (depthOffset !== 0) {
				for (const v of primitive.vertices.slice(0, 4)) {
					v.rhw = f32(v.rhw + depthOffset);
					v.z = rt.RhwToDepth(v.rhw);
				}
			}
			// alpha blended: additive (flags 5) or over what is behind
			primitive.sourceBlend = 5;
			primitive.destinationBlend = this.flags !== 5 ? 6 : 2;
			rt.g_renderer.Submit(primitive, this.flags);
		}
	}

	/** a sprite on an actor moves on the screen with it: its screen offset, extent and lift, for the distance */
	shiftOnActor(primitive, scaleDistance) {
		const actor = rt.FindRenderObject(this.actorId);
		if (!actor) {
			return;
		}
		let offsetX = this.screenOffsetX;
		let offsetY = this.screenOffsetY;
		if (actor.GetMonsterTransformJob() <= 0) {
			if (this.applyActorExtent !== 0) {
				const extent = actor.GetExtent(makeArray(2, () => 0));
				offsetX = f32(offsetX + extent[0]);
				offsetY = f32(offsetY + extent[1]);
			}
			if (this.applyActorLift !== 0) {
				offsetY = f32(offsetY - f32(actor.render.hoverOffset));
			}
		}
		offsetX = f32(offsetX * scaleDistance);
		offsetY = f32(offsetY * scaleDistance);
		for (const v of primitive.vertices.slice(0, 4)) {
			v.x = f32(v.x + offsetX);
			v.y = f32(v.y + offsetY);
		}
	}
}

const f32 = Math.fround;

function toRadians(degrees) {
	return f32(f32(degrees / 180) * PI);
}

function scaling(x, y, z) {
	const m = new Matrix();
	m.SetScale(x, y, z);
	return m;
}

function zRotation(degrees) {
	const m = new Matrix();
	m.MakeZRotation(toRadians(degrees));
	return m;
}

function translate(x, y, z) {
	const m = new Matrix();
	m.MakeTranslate(x, y, z);
	return m;
}

/** the matrices one after the other (the client's row-vector order: the first applies first) */
function composeAll(matrices) {
	return matrices.reduce((result, next) => {
		const composed = new Matrix();
		composed.Compose(result, next);
		return composed;
	});
}

/** a point through a matrix, as the client rounds it */
function transformPoint(m, point) {
	const t = m.values;
	const { x, y, z } = point;
	return {
		x: f32(f32(f32(f32(y * t[3]) + f32(x * t[0])) + f32(z * t[6])) + t[9]),
		y: f32(f32(f32(f32(y * t[4]) + f32(x * t[1])) + f32(z * t[7])) + t[10]),
		z: f32(f32(f32(f32(y * t[5]) + f32(x * t[2])) + f32(z * t[8])) + t[11])
	};
}

/**
 * A sprite image's texture and the part of it the image covers (u0, v0, u1, v1): its own surface, or its
 * place in the renderer's sprite atlas (put there the first time)
 */
function cellTexture(image, palette) {
	const record = makeStruct('SpriteAtlasRecord');
	const surface = image.surface;
	if (surface) {
		record.u0 = 0;
		record.v0 = 0;
		record.u1 = f32(surface.ImageWidth() / surface.TextureWidth());
		record.v1 = f32(surface.ImageHeight() / surface.TextureHeight());
		return [surface, record];
	}
	const atlas = rt.g_renderer.atlas;
	return [atlas.Find(image, palette, record) || atlas.Insert(image, palette, record), record];
}

/**
 * CEZ2STRParticle (Particles/Particle.h): a particle playing an EZ2 .str animation (TetraBall, Nyanggrass,
 * the 4th-job classes). The client loads the .str at once; here the first Open starts the download, and
 * the particle waits for it (Process) instead of dying without its resource.
 */
export class CEZ2STRParticle extends CParticle {
	/** CParticle's constructor calls Reset before this one's fields exist: Clear's members, made here */
	Reset() {
		super.Reset();
		this.m_res = null;
		this.m_data = null;
		this.m_transforms = this.m_transforms || makeArray(128, () => makeStruct('EZeffectTransform'));
		this.m_finishedClips = 0;
		this.m_clipLimit = 0;
		this.m_active = this.m_active || new Array(128).fill(false);
		this.m_cursors = this.m_cursors || new Int32Array(128);
		this.m_screen = this.m_screen || vec3();
		this.m_frame = 0;
		this.m_loop = 0;
		this.m_hold = 0;
		this.m_name = '';
		this.m_texturePrefix = '';
		this.m_endFrame = 0;
		this.m_counting = false;
		this.m_lifeTime = 0;
		this.m_repeat = 0;
		this.m_delay = 0;
		this.m_angle = 0;
		this.m_pitch = 0;
		this.m_yaw = 0;
		this.m_scale = 1;
		this.m_alpha = 1;
		this.m_windowId = -1;
		this.m_attachToWindow = false;
		this.m_visible = true;
		this.m_windowOffset = this.m_windowOffset || vec3();
		vset(this.m_windowOffset, vec3());
		this.m_followActor = false;
		this.m_actorId = 0;
		this.m_groundHeight = -1000;
		this.m_shiftX = 0;
		this.m_shiftY = 0;
		this.m_lift = 0;
		this.m_flipX = 0;
		this.m_flipY = 0;
		this.m_repeatFrame = 0;
		this.m_followGround = 0;
		this.m_screenShiftX = 0;
		this.m_screenShiftY = 0;
		this._pending = null;
		this._resolving = null;
	}

	/** SubmitParticlePrimitive: the particle's primitive to the renderer */
	submit(primitive, flags) {
		rt.g_renderer.Submit(primitive, flags);
	}

	/**
	 * CEZ2STRParticle::ResolvePath (Particle.cpp): the min_ copy of a .str in the same folder, for the "minimum
	 * effects" option, when the GRF has it; else the name. roBrowser learns whether it has it once a load of it is
	 * back: null until then (Load waits)
	 *
	 * @param {string} name
	 * @return {string|null}
	 */
	ResolvePath(name) {
		// std::regex_match("^(.+\\\\)(\\w+\\.str)$"): a folder, then a plain file name
		const match = /^(.+\\)(\w+\.str)$/.exec(name);
		if (match) {
			const path = match[1] + 'min_' + match[2];
			const exists = rt.ResourceMgrInstance().Exists(path);
			if (exists === null) {
				return null;
			}
			if (exists) {
				return path;
			}
		}
		return name;
	}

	/** CEZ2STRParticle::Open: the .str and the directory its textures are named from (_splitpath) */
	Open(name) {
		this.m_res = rt.ResourceMgrInstance().Load(name);
		this.m_name = name;
		this._pending = this.m_res ? null : name;
		this.m_texturePrefix = name.slice(0, name.lastIndexOf('\\') + 1);
		this._texturesSince = 0;
		this._texturesReady = false;
		this.Restart();
	}

	/**
	 * Whether every texture of the .str's clips is in (asking for them starts their loads). The client
	 * loads them with the .str; roBrowser's come in the background, and a particle that ran meanwhile
	 * dropped whole layers on its first play (Shadow Hunting's slashes, Soul of Heaven and Earth's swirl).
	 */
	texturesLoaded() {
		const data = this.m_res && this.m_res.data;
		if (!data) {
			return true;
		}
		let loaded = true;
		for (const clip of data.clips) {
			for (let i = 0; i < clip.textureCount; ++i) {
				const handle = this.m_texturePrefix.length ? clip.Texture(i, this.m_texturePrefix) : clip.Texture(i);
				if (handle && textureLoading(handle.name)) {
					loaded = false;
				}
			}
		}
		return loaded;
	}

	Process(x, y, z) {
		if (this.m_delay > 0) {
			// the client's delay runs from the spawn, its files already in: roBrowser's load meanwhile, so a loop
			// that waits out its start (Ice Pillar's, Glacier Monolith's) does not start late when they are slow
			this.Prepare();
			this.m_delay -= 16;
			return true;
		}
		if (!this.Prepare()) {
			return true;
		}
		return this.playFrame(x, y, z);
	}

	/** whether the .str and its textures are in, asking for what is not (roBrowser's loads, the client's are at once) */
	Prepare() {
		if (this._resolving) {
			// whether the GRF has the min_ copy is not known yet: held at its start, as for a .str still loading
			const path = this.ResolvePath(this._resolving);
			if (path === null) {
				return false;
			}
			this._resolving = null;
			this.Open(path);
		}
		if (!this.m_res && this._pending) {
			// still downloading: the client would have had it from the start
			this.m_res = rt.ResourceMgrInstance().Load(this._pending);
			if (!this.m_res) {
				return false;
			}
			this._pending = null;
			this.Restart();
		}
		if (this.m_res && !this._texturesReady) {
			// held at its start, as for the .str, until its textures are in (at most TEXTURE_WAIT_MS: a
			// missing file never reports)
			const now = performance.now();
			if (!this._texturesSince) {
				this._texturesSince = now;
			}
			if (!this.texturesLoaded() && now - this._texturesSince < TEXTURE_WAIT_MS) {
				return false;
			}
			this._texturesReady = true;
		}
		return true;
	}

	/** CEZ2STRParticle::Load: the min_ .str with the "minimum effects" option (229) */
	Load(name) {
		if (!rt.g_serviceOptions.Get(229)) {
			this.Open(name);
			return;
		}
		const path = this.ResolvePath(name);
		if (path === null) {
			// Process opens it once ResolvePath can tell
			this.m_res = null;
			this.m_name = name;
			this._resolving = name;
			return;
		}
		this.Open(path);
	}

	/** CEZ2STRParticle::Clear: reset, and back to its defaults (no .str) */
	Clear() {
		this.Reset();
		this.m_res = null;
		this.m_data = null;
		this.m_finishedClips = 0;
		this.m_frame = 0;
		this.m_loop = 0;
		rt.memset(this.m_cursors, 0);
		rt.memset(this.m_transforms, 0);
		Object.assign(this, {
			m_endFrame: 0,
			m_counting: false,
			m_lifeTime: 0,
			m_repeat: 0,
			m_delay: 0,
			m_angle: 0,
			m_pitch: 0,
			m_yaw: 0,
			m_scale: 1,
			m_alpha: 1,
			m_windowId: -1,
			m_attachToWindow: false,
			m_visible: true
		});
		vset(this.m_windowOffset, vec3(0, 0, 0));
		Object.assign(this, {
			m_shiftX: 0,
			m_shiftY: 0,
			m_lift: 0,
			m_followActor: false,
			m_flipX: 0,
			m_flipY: 0,
			m_hold: 0,
			m_screenShiftY: 0,
			m_screenShiftX: 0,
			m_groundHeight: -1000
		});
	}

	/**
	 * CEZ2STRParticle::Restart: the .str from its first frame, every clip at its first key. A first clip with no
	 * keys is not waited for.
	 */
	Restart() {
		const resource = this.m_res;
		if (!resource) {
			return;
		}
		this.m_finishedClips = 0;
		this.m_frame = 0;
		this.m_data = resource.data;
		this.m_clipLimit = this.m_data.clipCount;
		if (this.m_data.clips[0].frameCount === 0) {
			--this.m_clipLimit;
		}
		for (let i = 0; i < this.m_data.clipCount; ++i) {
			this.m_cursors[i] = 0;
		}
		rt.memset(this.m_transforms, 0);
	}

	/** CEZ2STRParticle::HasScreenRotation */
	HasScreenRotation() {
		return this.m_angle > 0 || this.m_pitch > 0 || this.m_yaw > 0;
	}

	/** CEZ2STRParticle::GetScreenRotation: its angle, pitch and yaw (those over 0), in that order */
	GetScreenRotation(result) {
		result.Identity();
		if (this.m_angle > 0) {
			result.AppendZRotation(toRadians(this.m_angle));
		}
		if (this.m_pitch > 0) {
			result.AppendXRotation(toRadians(this.m_pitch));
		}
		if (this.m_yaw > 0) {
			result.AppendYRotation(toRadians(this.m_yaw));
		}
		return result;
	}

	/**
	 * CEZ2STRParticle::Process (once its .str is in): a frame of the .str. It waits out its delay (16 a tick);
	 * a life time (in 16ths, counted down from its first frame) ends it. Once every clip played out it holds,
	 * starts again (looping, or until its end frame and life time, then its repeats), or dies. Each clip then
	 * moves to its next key when the frame reaches it, and its transform is the key's (a key of type 0) or moves
	 * by it (the others), its texture frame by the key's animation type.
	 */
	playFrame(x, y, z) {
		if (!this.m_res) {
			return false;
		}
		if (this.m_delay > 0) {
			this.m_delay -= 16;
			return true;
		}
		const lifeTime = this.m_lifeTime;
		if (lifeTime !== 0) {
			this.m_counting = true;
		}
		if (this.m_counting && this.m_frame - lifeTime >= 0) {
			this.life = -1;
			return false;
		}
		if (this.m_finishedClips >= this.m_clipLimit) {
			if (this.m_hold) {
				this.UpdatePosition(x, y, z);
				return true;
			}
			if (!this.m_loop && this.m_frame - this.m_endFrame >= 0 && this.m_frame - lifeTime >= 0) {
				if (this.m_repeat > 0) {
					--this.m_repeat;
				} else {
					this.life = -1;
					return false;
				}
			}
			this.Restart();
		}
		this.UpdatePosition(x, y, z);
		for (let i = 0; i < this.m_data.clipCount; ++i) {
			this.m_active[i] = false;
			const clip = this.m_data.clips[i];
			if (!clip || !clip.frameCount || this.m_cursors[i] === -1) {
				continue;
			}
			let at = this.m_cursors[i];
			const elapsed = this.m_frame - clip.frames[at].frame;
			if (elapsed < 0) {
				continue;
			}
			if (this.reachedNextKey(clip, at, elapsed)) {
				this.m_cursors[i] = at + 1;
				if (at + 1 < clip.frameCount - 1) {
					++at;
				} else {
					this.m_cursors[i] = -1;
					++this.m_finishedClips;
				}
			}
			const key = clip.frames[at];
			const transform = this.m_transforms[i];
			if (key.type === 0) {
				assignStruct(transform, key.transform);
				// a key on the same frame as this one is taken at once
				const next = this.m_cursors[i] + 1;
				if (this.m_cursors[i] !== -1 && clip.frameCount > 1 && next < clip.frameCount) {
					if (clip.frames[at + 1].frame === key.frame) {
						this.m_cursors[i] = next;
					}
				}
			} else {
				moveTransform(transform, key.transform, clip, elapsed);
			}
			this.m_active[i] = true;
		}
		++this.m_frame;
		if (this.m_counting) {
			this.m_lifeTime -= 16;
		}
		return true;
	}

	/** whether a clip at key `at` moves on this frame: a single key on its frame, else the next key's frame */
	reachedNextKey(clip, at, elapsed) {
		if (clip.frameCount === 1) {
			return clip.frames[at].frame === this.m_frame;
		}
		if (at + 1 < clip.frameCount) {
			return elapsed !== 0 && clip.frames[at + 1].frame === this.m_frame;
		}
		return clip.frames[at].frame === this.m_frame;
	}

	/**
	 * CEZ2STRParticle::UpdatePosition: where it is on the screen, moved by (x, y, z). A particle on the screen
	 * (flags 1|4|512, or with 32) is at the screen's centre, a fifth up, plus its window offset; attached to a
	 * window, at that window (hidden while it is closed).
	 */
	UpdatePosition(x, y, z) {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view.values;
		const screen = makeStruct('RenderVertex', {
			x: 0,
			y: 0,
			z: 0,
			rhw: 0,
			diffuse: 0,
			specular: 0xff000000,
			u: 0,
			v: 0
		});
		rt.g_renderer.Project(this.position, view, screen);
		this.m_screen.x = f32(screen.x + x);
		this.m_screen.y = f32(screen.y + y);
		this.m_screen.z = f32(screen.z + z);
		if (this.flags !== (1 | 4 | 512) && this.flags !== (1 | 4 | 32 | 512)) {
			return;
		}
		const viewport = rt.g_renderer.viewport;
		this.m_screen.x = f32(viewport.centerX + this.m_windowOffset.x);
		const centerY = f32(viewport.centerY - f32(viewport.centerY * 0.20000000298023224));
		this.m_screen.y = f32(centerY + this.m_windowOffset.y);
		if (this.m_attachToWindow) {
			const window = rt.g_windowMgr.LookupWindow(this.m_windowId);
			this.m_visible = !!window;
			if (window) {
				this.m_screen.x = f32(window.geometry.x + this.m_windowOffset.x);
				this.m_screen.y = f32(window.geometry.y + this.m_windowOffset.y);
			}
		}
	}

	/** CEZ2STRParticle::DrawBillboards: its clips (after the first) as quads facing the camera */
	DrawBillboards(view) {
		this.drawClips(view, this.RenderBillboard);
	}

	/** CEZ2STRParticle::DrawScreen: its clips (after the first) on the screen */
	DrawScreen(view) {
		this.drawClips(view, this.RenderScreen);
	}

	/** CEZ2STRParticle::DrawGround: its clips (after the first) lying on the ground */
	DrawGround(view) {
		this.drawClips(view, this.RenderGround);
	}

	drawClips(view, render) {
		if (!this.m_data || !this.m_visible) {
			return;
		}
		for (let i = 1; i < this.m_data.clipCount; ++i) {
			if (this.m_active[i]) {
				render.call(this, this.m_data.clips[i], this.m_transforms[i], view, i);
			}
		}
	}

	/**
	 * A clip's quad in the world: its corners turned by the clip's angle, at its place (from the .str's 640x480
	 * centre), scaled (and flipped), then turned for the camera (billboards) or laid flat (ground)
	 */
	clipPlacement(transform) {
		const world = new Matrix();
		world.MakeZRotation(toRadians(f32(transform.rz / 2.8444444444444)));
		world.AppendTranslate(vec3(f32(transform.x - 320), f32(transform.y - 240), 0));
		const scaleX = this.m_flipX ? f32(this.m_scale * -1) : this.m_scale;
		const scaleY = this.m_flipY ? f32(this.m_scale * -1) : this.m_scale;
		world.AppendScale(scaleX, scaleY, 1);
		return world;
	}

	/** CEZ2STRParticle::RenderBillboard: a clip facing the camera, at the particle */
	RenderBillboard(clip, transform, view, index) {
		const primitive = rt.g_renderer.AcquirePrimitive();
		const vertices = primitive.vertices;
		setClipCorners(vertices, transform);
		const texture = this.clipTexture(clip, transform);
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		const world = this.clipPlacement(transform);
		world.AppendZRotation(toRadians(this.m_angle));
		world.AppendXRotation(toRadians(camera.pitch));
		world.AppendYRotation(toRadians(camera.yaw));
		world.AppendTranslate(this.position);
		const combined = new Matrix();
		combined.Compose(world, view);
		for (const vertex of vertices.slice(0, 4)) {
			rt.g_renderer.Project(vec3(vertex.x, vertex.y, vertex.z), combined.values, vertex);
			vertex.rhw = f32(vertex.rhw + this.depthOffset);
			vertex.z = rt.RhwToDepth(vertex.rhw);
		}
		this.submitClip(primitive, texture, transform);
	}

	/** CEZ2STRParticle::RenderGround: a clip flat on the ground, following its height (5 units up at most) */
	RenderGround(clip, transform, view, index) {
		const primitive = rt.g_renderer.AcquirePrimitive();
		const vertices = primitive.vertices;
		setClipCorners(vertices, transform);
		const texture = this.clipTexture(clip, transform);
		const mode = rt.g_modeMgr.GetGameMode();
		const world = this.clipPlacement(transform);
		world.AppendXRotation(toRadians(-90));
		world.AppendYRotation(toRadians(f32(mode.camera.camera.yaw + this.m_angle)));
		world.AppendTranslate(this.position);
		for (const vertex of vertices.slice(0, 4)) {
			const point = transformPoint(world, vertex);
			point.y = f32(mode.scene.terrain.PlaneHeight(point.x, point.z) - 2);
			if (this.m_groundHeight !== -1000 && f32(point.y - this.m_groundHeight) > 5) {
				point.y = this.m_groundHeight;
			}
			this.m_groundHeight = point.y;
			rt.g_renderer.Project(point, view.values, vertex);
			vertex.rhw = f32(vertex.rhw + this.depthOffset);
			vertex.z = rt.RhwToDepth(vertex.rhw);
		}
		this.submitClip(primitive, texture, transform);
	}

	/**
	 * CEZ2STRParticle::RenderScreen: a clip on the screen around where the particle is (m_screen), scaled for its
	 * distance (not on some windows), shaken with the screen, scaled and flipped around the particle, turned by
	 * its angle, pitch and yaw, moved by its shift, lift and screen shift; drawn at the particle's depth, each
	 * clip a little nearer
	 */
	RenderScreen(clip, transform, view, index) {
		const primitive = rt.g_renderer.AcquirePrimitive();
		const vertices = primitive.vertices.slice(0, 4);
		setClipCorners(primitive.vertices, transform);
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const rhw = { v: 0 };
		rt.g_renderer.ProjectViewport(this.position, view.values, screenX, screenY, rhw);
		const angle = toRadians(f32(transform.rz / 2.8444444444444));
		const sine = f32(Math.sin(angle));
		const cosine = f32(Math.cos(angle));
		let scale = rt.g_renderer.ScaleDistance(rhw.v);
		if (this.m_followActor) {
			const actor = rt.FindRenderObject(this.m_actorId);
			if (actor) {
				actor.ScaleByFadePulse(scale);
			}
		}
		if (this.m_attachToWindow && [361, 10022, 10023, 10026].includes(this.m_windowId)) {
			scale = 1;
		}
		const screen = this.m_screen;
		for (const v of vertices) {
			const rotated = f32(f32(v.y * cosine) + f32(v.x * sine));
			const dx = f32(f32(v.x * cosine) - f32(v.y * sine));
			v.x = f32(f32(f32(dx + f32(transform.x - 320)) * scale) + screen.x);
			const down = f32(f32(f32(transform.y - 240) + rotated) * scale);
			if (rt.g_session.IsScreenShakeActive()) {
				const shake = f32(screenY.v - screen.y);
				v.y = f32(f32(screen.y - down) + f32(shake + shake));
			} else {
				v.y = f32(down + screen.y);
			}
		}
		for (const v of vertices) {
			let x = f32(f32(v.x - screenX.v) * this.m_scale);
			let y = f32(f32(v.y - screenY.v) * this.m_scale);
			if (this.m_flipX) {
				x = f32(x * -1);
			}
			if (this.m_flipY) {
				y = f32(y * -1);
			}
			v.x = f32(x + screenX.v);
			v.y = f32(y + screenY.v);
		}
		if (this.HasScreenRotation()) {
			const rotation = this.GetScreenRotation(new Matrix());
			for (const v of vertices) {
				const point = { x: f32(v.x - screenX.v), y: f32(v.y - screenY.v), z: 0 };
				const turned = transformPointXFirst(rotation, point);
				v.x = f32(turned.x + screenX.v);
				v.y = f32(turned.y + screenY.v);
			}
		}
		for (const v of vertices) {
			v.x = f32(f32(this.m_shiftX + v.x) + this.m_screenShiftX);
			v.y = f32(f32(f32(this.m_shiftY + v.y) - this.m_lift) - this.m_screenShiftY);
		}
		const texture = this.clipTexture(clip, transform);
		const depth = f32(index * 9.999999747378752e-6);
		for (const v of vertices) {
			v.z = 3.102121991105378e-5;
			v.rhw = f32(rhw.v - depth);
		}
		this.submitClip(primitive, texture, transform);
	}

	/** ClipTexture: the clip's texture at its frame (in the .str's directory, when it has one) */
	clipTexture(clip, transform) {
		const frame = Math.max(toInt(transform.aniframe), 0);
		return this.m_texturePrefix.length === 0 ? clip.Texture(frame) : clip.Texture(frame, this.m_texturePrefix);
	}

	/**
	 * The clip's quad, its texture coordinates scaled to the image in its texture, coloured (its alpha times the
	 * particle's), blended and textured as the clip's transform says
	 */
	submitClip(primitive, texture, transform) {
		const scaleU = f32(texture.ImageWidth() / texture.TextureWidth());
		const scaleV = f32(texture.ImageHeight() / texture.TextureHeight());
		const color = clipColor(transform, this.m_alpha);
		for (const v of primitive.vertices.slice(0, 4)) {
			v.u = f32(scaleU * v.u);
			v.v = f32(scaleV * v.v);
			v.diffuse = color;
			v.specular = 0xffffffff;
		}
		primitive.texture = texture;
		primitive.sourceBlend = transform.srcalpha;
		primitive.destinationBlend = transform.destalpha;
		primitive.textureMode = transform.mtpreset;
		this.flags |= 32;
		this.submit(primitive, this.flags);
	}

	/** CEZ2STRParticle::Advance: so much of the .str played at once (its frames from 80 units up) */
	Advance(amount) {
		if (!this.m_res) {
			return;
		}
		const count = toInt(f32(this.m_data.maximumFrame * amount));
		for (let i = 0; i < count; ++i) {
			this.Process(0, -80, 0);
		}
	}
}

/**
 * SetClipCorners: a clip's quad from its transform's corners (ax, ay) and texture part (u, v, us, vs), its
 * corners in the order their x and y run
 */
function setClipCorners(vertices, transform) {
	const u1 = f32(transform.us + transform.u);
	const v1 = f32(transform.vs + transform.v);
	const [ax, ay] = [transform.ax, transform.ay];
	const { u, v } = transform;
	// which corner each vertex takes, and its texture coordinate
	const xs = ax[1] > ax[0] ? [3, 0, 2, 1] : [2, 1, 3, 0];
	const us = ax[1] > ax[0] ? [u, u, u1, u1] : [u1, u1, u, u];
	const ys = ay[2] > ay[1] ? [3, 0, 2, 1] : [0, 3, 1, 2];
	const vs = ay[2] > ay[1] ? [v1, v, v1, v] : [v, v1, v, v1];
	for (let i = 0; i < 4; ++i) {
		vertices[i].x = ax[xs[i]];
		vertices[i].u = us[i];
		vertices[i].y = ay[ys[i]];
		vertices[i].v = vs[i];
	}
}

/** ClipColor: the clip's colour, its alpha times the particle's */
function clipColor(transform, alpha) {
	const a = toInt(f32(transform.crA * alpha));
	const [red, green, blue] = [transform.crR, transform.crG, transform.crB].map(toUint8);
	return toUint32((((((a << 8) + red) << 8) + green) << 8) + blue);
}

/** MatrixMult: a point through a matrix, summed x first */
function transformPointXFirst(m, point) {
	const t = m.values;
	const { x, y, z } = point;
	return {
		x: f32(f32(f32(f32(x * t[0]) + f32(y * t[3])) + f32(z * t[6])) + t[9]),
		y: f32(f32(f32(f32(x * t[1]) + f32(y * t[4])) + f32(z * t[7])) + t[10]),
		z: f32(f32(f32(f32(x * t[2]) + f32(y * t[5])) + f32(z * t[8])) + t[11])
	};
}

/**
 * A clip's transform moved by a key (of any type but 0): its place, texture parts, corners, colour and angle
 * by the key's; its texture frame by the key's animation type: 1 by the key's frame, 2 on to the last, 3 round
 * and round, 4 round backwards, 5 back and forth (from the key's start)
 */
function moveTransform(transform, by, clip, elapsed) {
	for (const field of ['x', 'y', 'u', 'v', 'us', 'vs', 'u2', 'v2', 'us2', 'vs2']) {
		transform[field] = f32(transform[field] + by[field]);
	}
	for (let i = 0; i < 4; ++i) {
		transform.ax[i] = f32(transform.ax[i] + by.ax[i]);
	}
	for (let i = 0; i < 4; ++i) {
		transform.ay[i] = f32(transform.ay[i] + by.ay[i]);
	}
	for (const field of ['crR', 'crG', 'crB', 'crA', 'rz']) {
		transform[field] = f32(transform[field] + by[field]);
	}
	const count = clip.textureCount;
	switch (by.anitype) {
		case 1:
			transform.aniframe = f32(transform.aniframe + by.aniframe);
			break;
		case 2:
			transform.aniframe = f32(transform.aniframe + by.anidelta);
			if (transform.aniframe >= count) {
				transform.aniframe = f32(count - 1);
			}
			break;
		case 3: {
			const frame = f32(by.anidelta + transform.aniframe);
			transform.aniframe = frame >= count ? f32(frame - f32(toInt(f32(frame / count)) * count)) : frame;
			break;
		}
		case 4: {
			const frame = f32(transform.aniframe - by.anidelta);
			transform.aniframe = frame < 0 ? f32(f32(frame - f32(count * 0)) + count) : frame;
			break;
		}
		case 5: {
			const last = count - 1;
			const frame = toInt(f32(f32(elapsed * by.anidelta) + transform.aniframe));
			const bounce = toInt(frame / last);
			transform.aniframe = bounce & 1 ? Math.imul(bounce + 1, last) - frame : frame - Math.imul(bounce, last);
			break;
		}
	}
}

/**
 * CMultiTexParticle (NyanggrassEffect.cpp): a ground cell drawn with a texture times a second one
 * (CEvilLandEffect), through CRenderer::SubmitAuxiliaryPrimitive. Written out here: its Render hands
 * `&corners[0].x` to GroundGeometry::TerrainCellCorners as a float array.
 */
export class CMultiTexParticle extends CParticle {
	/** CMultiTexParticle::Reset (CParticle's constructor calls it before this one's fields exist) */
	Reset() {
		super.Reset();
		// LightmappedBuffer: a triangle strip (LightmappedCommand's constructor)
		this.command = this.command || {
			vertices: null,
			vertexCount: 0,
			indices: null,
			indexCount: 0,
			texture: null,
			lightmap: null,
			primitiveType: 5
		};
		this.uv1 = this.uv1 || makeArray(4, () => [0, 0]);
		this.uv2 = this.uv2 || makeArray(4, () => [0, 0]);
		this.texture1 = null;
		this.texture2 = null;
		this.offsetU = 0;
		this.offsetV = 0;
	}

	ReleaseResource() {}

	/** CMultiTexParticle::AllocateVertices: count MultiTexVertex (white diffuse and specular) */
	AllocateVertices(count) {
		this.command.indices = null;
		this.command.indexCount = 0;
		this.command.vertexCount = count;
		this.command.vertices = makeArray(count, () => ({
			x: 0,
			y: 0,
			z: 0,
			rhw: 0,
			diffuse: 0xffffffff,
			specular: 0xffffffff,
			u: 0,
			v: 0,
			lightU: 0,
			lightV: 0
		}));
	}

	/** CMultiTexParticle::Render: the GAT cell's four corners, projected, with both texture coordinates */
	Render(column, row) {
		const corners = new Array(12).fill(0);
		if (!rt.TerrainCellCorners(column, row, corners)) {
			return;
		}
		this.command.texture = this.texture1;
		this.command.lightmap = this.texture2;
		const cameraMatrix = rt.g_modeMgr.GetGameMode().camera.frame.view.values;
		for (let i = 0; i < 4; ++i) {
			const vertex = this.command.vertices[i];
			rt.g_renderer.Project(
				{ x: corners[i * 3], y: corners[i * 3 + 1], z: corners[i * 3 + 2] },
				cameraMatrix,
				vertex
			);
			vertex.z = Math.fround(vertex.z - 0.000030517578125);
			vertex.diffuse = 0xffffffff;
			vertex.u = Math.fround(this.uv1[i][0] + this.offsetU);
			vertex.v = Math.fround(this.uv1[i][1] + this.offsetV);
			vertex.lightU = this.uv2[i][0];
			vertex.lightV = this.uv2[i][1];
		}
		rt.g_renderer.SubmitAuxiliaryPrimitive(this.command);
	}
}

/** CEffectMemoryPool<T>: freed particles are handed out again, oldest first, after Reset */
function particlePool(Class, poolIndex) {
	const free = [];
	return {
		create(position, flags) {
			let particle;
			if (free.length) {
				particle = free.shift();
				particle.Reset();
			} else {
				particle = new Class(vec3(), -1);
			}
			particle.poolIndex = poolIndex;
			vset(particle.position, position);
			particle.flags = flags;
			return particle;
		},
		free(particle) {
			particle.ReleaseResource();
			free.push(particle);
		}
	};
}
rt.bindParticles(
	particlePool(CParticle, 0),
	particlePool(CSpriteParticle, 1),
	particlePool(CEZ2STRParticle, 2),
	particlePool(CMultiTexParticle, 3)
);

/** CEffect (Effects/Core/Effect.h): the base of the family */
export class CEffect {
	constructor(id) {
		this.id = id;
		this.position = new Float32Array(3);
		this.sourcePosition = new Float32Array(3);
		this.actor = 0;
		this.sourceActor = 0;
		this.frame = 0;
		this.effectLifetime = 60;
		this.effectArgument = 1;
		this.outsideRange = 0;
		this.range = 130;
		this.effectLevel = -1;
		// set by the map's EffectTool script (SetMagicFloorInfo, SetOtherEffectInfo): the client leaves them as
		// the heap had them until then
		this.areaSize = 0;
		this.scaleParameter = 0;
		this.baseAngle = 0;
		this.rotationParameter = 0;
		this.baseAlpha = 0;
		this.fadeAlpha = 0;
		this.heights = new Float32Array(21);
		this.events = [];
		this.retained = 0;
		this.emissionStopped = 0;
		this.forceRender = 0;
		this.instanceId = 0;
		this.headAttached = 0;
	}

	/** the union of position: a vector3d of it (read: CreateParticle copies it) */
	get positionVector() {
		return vec3(this.position[0], this.position[1], this.position[2]);
	}
	set positionVector(value) {
		this.position[0] = value.x;
		this.position[1] = value.y;
		this.position[2] = value.z;
	}
	get sourcePositionVector() {
		return vec3(this.sourcePosition[0], this.sourcePosition[1], this.sourcePosition[2]);
	}

	Open() {}
	OnProcess() {}
	Render() {}
	Close() {}
	InitEvents() {}
	ResetParticles() {}
	SetColor() {}
	SetSourceBlend() {}
	SetDestinationBlend() {}
	SetParticleTexture() {}

	SetId(id) {
		this.id = id;
	}

	SetActor(aid) {
		this.actor = aid;
	}

	/** CEffect::SetSourceActor: the source actor and where it stands, when it exists */
	SetSourceActor(aid) {
		const source = aid ? findActor(aid) : null;
		if (source) {
			this.sourceActor = aid;
			const at = source.render.position;
			this.sourcePosition[0] = at.x;
			this.sourcePosition[1] = at.y;
			this.sourcePosition[2] = at.z;
		}
	}

	/** CEffect::AddEvent: a sound (kind 0) or a screen shake (kind 1) on a frame */
	AddEvent(kind, text, frame, argument) {
		this.events.push({ kind, text: text || '', frame, argument });
	}

	/** CEffect::SetEventFrame: move the first event of the kind to the frame (a delayed effect's sound) */
	SetEventFrame(kind, frame) {
		const event = this.events.find(e => e.kind === kind);
		if (event) {
			event.frame = frame;
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	ActorExists() {
		return this.actor === 0 || !!findActor(this.actor);
	}

	IsFinished() {
		return this.frame >= this.effectLifetime;
	}

	/** CEffect::InRange: within range of the player */
	InRange() {
		const player = rt.g_modeMgr.GetGameMode().scene.player;
		const at = player && player.render ? player.render.position : vec3();
		const f = Math.fround;
		const x = f(at.x - this.position[0]);
		const y = f(at.y - this.position[1]);
		const z = f(at.z - this.position[2]);
		const distance = f(Math.sqrt(f(f(f(y * y) + f(x * x)) + f(z * z))));
		return distance < this.range;
	}

	/** CEffect::CheckRange */
	CheckRange() {
		this.outsideRange = this.InRange() ? 0 : 1;
	}

	/** CEffect::Update: follow the actor, play the frame's events, then a tick */
	Update(aid) {
		const actor = findActor(aid);
		if (actor) {
			this.positionVector = actor.render.position;
		}
		this.CheckRange();
		if (this.outsideRange) {
			return;
		}
		for (const event of this.events) {
			if (event.frame !== this.frame) {
				continue;
			}
			if (event.kind === 0) {
				if (event.text) {
					const player = rt.g_modeMgr.GetGameMode().scene.player;
					const at = player && player.render ? player.render.position : vec3();
					rt.g_soundMgr.PlayWave(
						event.text,
						Math.fround(this.position[0] - at.x),
						event.argument,
						Math.fround(this.position[2] - at.z),
						250,
						40,
						1,
						0
					);
				}
			} else if (event.kind === 1) {
				rt.quake();
			}
		}
		this.OnProcess();
		++this.frame;
	}

	/** CEffect::IsVisible: an effect on another character follows its EffectVisible (the effect options) */
	IsVisible() {
		const actor = findActor(this.actor);
		if (!actor || !actor.render || actor.render.isCharacter === 0) {
			return true;
		}
		if (!this.headAttached) {
			if (this.actor === rt.g_session.m_aid) {
				return true;
			}
			if (rt.g_session.IsPvpMap() && rt.g_session.IsPartyMember(actor.render.accountId, true)) {
				return true;
			}
		}
		return typeof actor.EffectVisible === 'function' ? !!actor.EffectVisible() : true;
	}

	/** CEffect::UpdateVisibility */
	UpdateVisibility() {
		// TT_EFFECT_ON_OFF (8), or forceRender (IsForceRenderEffect, which no Lua of this client defines)
		if ((rt.g_serviceOptions.Get(8) || this.forceRender) && this.IsVisible() && !this.outsideRange) {
			this.Render();
		}
	}
}

function findActor(aid) {
	const scene = rt.g_modeMgr.GetGameMode().scene;
	return scene.GetGameActorByAidIncludeMe(aid);
}

/**
 * ParticlePool (Particles/ParticlePool.cpp): a std::map<CParticle*, bool> of which particles are in use. A map
 * runs in key order, so Acquire hands out the free particle lowest in memory (CParticle.address here).
 */
export class ParticlePool {
	constructor() {
		/** @type {Map<CParticle, boolean>} kept sorted by address */
		this.particles = new Map();
		this.active = 0;
	}

	Acquire() {
		if (this.active >= this.particles.size) {
			return null;
		}
		for (const [particle, used] of this.particles) {
			if (!used) {
				this.particles.set(particle, true);
				++this.active;
				return particle;
			}
		}
		return null;
	}

	Clear() {
		this.particles.clear();
		this.active = 0;
	}

	Release(particle) {
		if (this.particles.get(particle) === true) {
			--this.active;
			this.particles.set(particle, false);
		}
	}

	IsActive(particle) {
		return this.particles.get(particle) === true;
	}

	ActivateAll() {
		for (const particle of this.particles.keys()) {
			this.particles.set(particle, true);
		}
		this.active = this.particles.size;
	}

	DeactivateAll() {
		for (const particle of this.particles.keys()) {
			this.particles.set(particle, false);
		}
		this.active = 0;
	}

	Add(particle) {
		if (this.particles.has(particle)) {
			return;
		}
		const entries = [...this.particles, [particle, false]];
		entries.sort((a, b) => a[0].address - b[0].address);
		this.particles = new Map(entries);
	}

	/** the particles' addresses changed (a capture's replay gives the game's): order again */
	Sort() {
		this.particles = new Map([...this.particles].sort((a, b) => a[0].address - b[0].address));
	}
}

rt.registerClass('CEffect', CEffect);

/** the classes of the hat effects (from EF_HAT_EFFECT_BASE) and of ez2streffect.bson's named effects (from 10000) */
let hatAllocator = null;
let namedAllocator = null;

/**
 * EffectLists' allocator of an id: the registered classes, then hatEffectTable's ids (CEZ2STRScreenEffect,
 * id + EF_HAT_EFFECT_BASE), then the named effects (CEZ2STREffectEx)
 */
function allocatorOf(id) {
	const registered = ALLOCATORS.get(id);
	if (registered) {
		return registered;
	}
	if (
		id >= EF.EF_HAT_EFFECT_BASE &&
		id < 10000 &&
		rt.g_session.m_hotkeyScript.HasHatEffectKey(id - EF.EF_HAT_EFFECT_BASE)
	) {
		return hatAllocator;
	}
	return id >= 10000 && rt.g_ez2strEffectMgr.FindById(id) ? namedAllocator : null;
}

/**
 * The class of the hat effects (Renderer/Effects/Client/Ez2ScreenEffect.js)
 *
 * @param {Function} Class a CEffect
 */
export function registerHatAllocator(Class) {
	hatAllocator = Class;
}

/**
 * The class of ez2streffect.bson's named effects (Renderer/Effects/Client/Ez2NamedEffect.js)
 *
 * @param {Function} Class a CEffect
 */
export function registerNamedAllocator(Class) {
	namedAllocator = Class;
}

/** CloudEffect.cpp's Random: rand() % range, 0 for a range of 0 */
function cloudRandom(range) {
	return range === 0 ? 0 : Math.max(rt.rand() % range, 0);
}

/** CloudEffect.cpp's StepDrift: an angle walks a degree a frame toward its target, which moves on when passed */
function stepDrift(angle, target) {
	let goal = target;
	if (goal > angle) {
		angle = Math.min(360, angle + 1);
		if (goal < angle) {
			goal = cloudRandom(angle);
		}
	} else {
		angle = Math.max(0, angle - 1);
		if (goal >= angle) {
			goal = 360 - cloudRandom(angle);
		}
	}
	return [angle, goal];
}

/**
 * CCloud (Effects/Skills/CloudEffect.cpp): one of a map's new clouds (EF_MAP_CLOUD), which CMapSkyMgr::CreateClouds
 * spawns from MapSkyData's GetCloudInfo. A textured quad that fades in, drifts, swells and fades out, then starts
 * again elsewhere.
 */
class CCloud extends CEffect {
	constructor() {
		super(EF.EF_MAP_CLOUD);
		this.particle = null;
		this.driftX = 0;
		this.driftTargetX = 0;
		this.driftZ = 0;
		this.driftTargetZ = 0;
		this.phase = 0;
		this.baseScale = 0;
		this.alpha = 0;
		this.fadeInEnd = 0;
		this.fadeOutStart = 0;
		this.red = 255;
		this.green = 255;
		this.blue = 255;
		this.scaleBase = 0;
		this.scaleRange = 0;
		this.scaleAmplitude = 0;
		this.fadeInStep = 0;
		this.fadeOutStep = 0;
		this.fadeInBase = 0;
		this.fadeInRange = 0;
		this.fadeOutBase = 0;
		this.fadeOutRange = 0;
		this.offsetRangeY = 0;
		this.offsetRangeX = 0;
		this.offsetRangeZ = 0;
		this.renderFlag = 1;
	}

	Close() {
		if (this.particle) {
			rt.FreeParticle(this.particle);
			this.particle = null;
		}
	}

	Open() {
		this.particle = rt.CreateParticle(this.positionVector, 1);
		if (this.particle) {
			this.particle.effectId = this.id;
			this.particle.columnIndex = 0;
			this.particle.rowIndex = 0;
			this.particle.groupIndex = 1;
			this.particle.sourceBlend = 5;
			this.particle.destinationBlend = 6;
		}
	}

	ResetParticles() {
		const f = Math.fround;
		this.driftX = cloudRandom(360);
		this.driftTargetX = cloudRandom(360);
		this.driftZ = cloudRandom(360);
		this.driftTargetZ = cloudRandom(360);
		this.phase = cloudRandom(360);
		const scaleOffset = cloudRandom(Math.trunc(this.scaleRange));
		this.alpha = 0;
		this.baseScale = f(scaleOffset + this.scaleBase);
		this.fadeInEnd = this.fadeInBase + cloudRandom(this.fadeInRange);
		this.fadeOutStart = this.fadeOutBase + cloudRandom(this.fadeOutRange);
		const particle = this.particle;
		if (!particle) {
			return;
		}
		particle.elapsedFrames = 0;
		// argument order as the client evaluates SetOffset's call: x, y, z
		const x = cloudRandom(Math.trunc(this.offsetRangeX));
		const y = cloudRandom(Math.trunc(this.offsetRangeY));
		const z = cloudRandom(Math.trunc(this.offsetRangeZ));
		particle.offsetX = x;
		particle.offsetY = y;
		particle.offsetZ = z;
		particle.SetColor(this.red, this.green, this.blue);
		particle.alpha = 0;
		particle.scale = this.baseScale;
		particle.SetTexture('effect\\cloud' + (cloudRandom(4) + 1) + '.tga');
		particle.SetRenderFlag(this.renderFlag);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		if (!this.particle) {
			return;
		}
		// a cloud that faded out starts again elsewhere, and the client goes on with it this frame
		this.UpdateAlpha();
		this.Drift();
		this.UpdateScale();
		this.UpdateTransform();
		++this.particle.elapsedFrames;
	}

	Render() {
		if (this.particle) {
			this.particle.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	/** CCloud::UpdateAlpha */
	UpdateAlpha() {
		const f = Math.fround;
		const particle = this.particle;
		const frame = particle.elapsedFrames;
		if (frame < this.fadeInEnd) {
			this.alpha = Math.min(f(this.fadeInStep + this.alpha), 255);
		} else if (frame > this.fadeOutStart) {
			this.alpha = f(this.alpha - this.fadeOutStep);
			if (this.alpha <= 0) {
				this.ResetParticles();
				return false;
			}
		}
		particle.alpha = Math.trunc(this.alpha);
		return true;
	}

	/** CCloud::Drift */
	Drift() {
		const f = Math.fround;
		[this.driftX, this.driftTargetX] = stepDrift(this.driftX, this.driftTargetX);
		[this.driftZ, this.driftTargetZ] = stepDrift(this.driftZ, this.driftTargetZ);
		const particle = this.particle;
		particle.offsetX = f(f(rt.g_sinTable[this.driftX] * f(0.05)) + particle.offsetX);
		particle.offsetZ = f(f(rt.g_sinTable[this.driftZ] * f(0.05)) + particle.offsetZ);
		vset(
			particle.position,
			vec3(
				f(this.position[0] + particle.offsetX),
				f(this.position[1] + particle.offsetY),
				f(this.position[2] + particle.offsetZ)
			)
		);
	}

	/** CCloud::UpdateScale */
	UpdateScale() {
		const f = Math.fround;
		this.phase = (this.phase + 1) % 360;
		this.particle.scale = f(
			f(f(this.baseScale * this.scaleAmplitude) * rt.g_sinTable[this.phase]) + this.baseScale
		);
	}

	/** CCloud::UpdateTransform: scaled, then turned by the camera's pitch (CParticle::Render adds its yaw) */
	UpdateTransform() {
		const scale = new Matrix();
		scale.SetScale(this.particle.scale, this.particle.scale, 1);
		const rotation = new Matrix();
		rotation.MakeXRotation(
			Math.fround(Math.fround(rt.g_modeMgr.GetGameMode().camera.camera.pitch / 180) * Math.fround(3.141592))
		);
		const transform = new Matrix();
		transform.Compose(scale, rotation);
		this.particle.transform = transform;
	}
}

/**
 * CMapSkyMgr::CreateClouds: a map's new clouds from its MapSkyData cloud types, spawned on no actor, in client
 * units with the map's centre at width·5/2, height·5/2 (roBrowser's client point, toClientUnits)
 *
 * @param {Array<object>} types MapSkyData clouds (GetCloudInfo)
 * @param {number} width GAT width in cells
 * @param {number} height GAT height in cells
 * @return {Array<CCloud>}
 */
export function createClouds(types, width, height) {
	const f = Math.fround;
	const mapWidth = width * 5;
	const mapHeight = height * 5;
	const clouds = [];
	for (const type of types) {
		const count = type.count | 0;
		const spanZ = f(mapHeight / (count + 1));
		const spanX = f(mapWidth / (count + 1));
		for (let index = 0; index < count; ++index) {
			const signX = cloudRandom(2);
			const offsetX = cloudRandom(Math.trunc(f(mapWidth * 0.5)));
			const x = (1 - 2 * signX) * offsetX;
			const signZ = cloudRandom(2);
			const offsetZ = cloudRandom(Math.trunc(f(mapHeight * 0.5)));
			const z = (1 - 2 * signZ) * offsetZ;
			const position = vec3(f(x + mapWidth / 2), f(type.height), f(z + mapHeight / 2));
			const cloud = effectLists.Spawn(0, EF.EF_MAP_CLOUD, position);
			if (!cloud) {
				continue;
			}
			cloud.range = type.range | 0;
			cloud.red = type.red & 255;
			cloud.green = type.green & 255;
			cloud.blue = type.blue & 255;
			cloud.scaleBase = f(type.scaleBase);
			cloud.scaleRange = f(type.scaleRange);
			cloud.scaleAmplitude = f(type.scaleAmplitude);
			cloud.fadeInBase = type.fadeInBase | 0;
			cloud.fadeInRange = type.fadeInRange | 0;
			cloud.fadeInStep = f(type.fadeInStep);
			cloud.fadeOutBase = type.fadeOutBase | 0;
			cloud.fadeOutRange = type.fadeOutRange | 0;
			cloud.fadeOutStep = f(type.fadeOutStep);
			cloud.offsetRangeY = f(type.heightRange);
			cloud.offsetRangeX = spanX;
			cloud.offsetRangeZ = spanZ;
			cloud.renderFlag = type.renderFlag & 255;
			cloud.ResetParticles();
			clouds.push(cloud);
		}
	}
	return clouds;
}

/** EffectLists::IndexEffect: the ids a map's EffectTool script configures by index (EffectLists::At) */
export const INDEXED_IDS = new Set([
	EF.EF_EMITTER,
	EF.EF_MAGIC_FLOOR,
	EF.EF_EVILS_PAW,
	EF.EF_ANIMATED_EMITTER,
	EF.EF_NEW_RANGEDATTACK,
	EF.EF_WIND_EFFECT
]);

/**
 * EffectLists::RegisterAllocators: the ids of the client's CEffect classes (gen/EffectListsIds.gen.js), each played
 * by the hand-written class its module registers (registerAllocator; Renderer/Effects/Client/, Emitter/)
 */
// the map's clouds (CCloud) are written here
const ALLOCATORS = new Map([[EF.EF_MAP_CLOUD, CCloud]]);

/** the ids EffectLists gives one of the client's CEffect classes (DB/Effects/EffectTable.js plays them as CEFFECT) */
export const CLIENT_EFFECT_IDS = [
	...new Set([
		EF.EF_LEVEL99,
		EF.EF_LEVEL99_ORB1,
		EF.EF_LEVEL99_ORB2,
		EF.EF_LEVEL150,
		EF.EF_LEVEL150_SUB,
		EF.EF_LEVEL160,
		EF.EF_LEVEL160_SUB,
		EF.EF_LEVEL185,
		EF.EF_LEVEL185_SUB,
		EF.EF_LEVEL4TH,
		EF.EF_LEVEL4TH_SUB,
		EF.EF_SMOKE,
		EF.EF_EMITTER,
		EF.EF_ANIMATED_EMITTER,
		EF.EF_MAGIC_FLOOR,
		EF.EF_EVILS_PAW,
		EF.EF_WIND_EFFECT,
		EF.EF_MAP_CLOUD,
		...[
			'CSunStanceEffect',
			'CSoulUnityEffect',
			'CSoulCollectEffect',
			'CEnergyOrbEffect',
			'CStarEmperorEffect',
			'CCherryBlossomEffect',
			'CCloudKillEffect',
			'CBindTrapEffect',
			'CRotateItemEffect',
			'CRotateLineEffect',
			'CScatterEffect',
			'CSquareRangeEffect',
			'CCellRangeEffect',
			'CCommonFloorEffect',
			'CFriggSongEffect',
			'CRectUpEffect',
			'CPowderingEffect',
			'CMapChainEffect',
			'CStormKickEffect',
			'CLightSphereEffect',
			'CTetraBallEffect',
			'CNyanggrassEffect',
			'CEZ2STRScreenEffect',
			'CSpriteEffect',
			'CThrowItemEffect',
			'CHealEffect',
			'CDropItemEffect',
			'CSevereRainStorm',
			'CCrimsonArrowEffect',
			'CMeteorEffect',
			'CAcidifiedThrow',
			'CRandomOptEffect',
			'CViolentQuakeEffect',
			'CRandomHitEffect',
			'CGravityControlEffect',
			'CCurseOfCubeEffect',
			'CAxeBoomerang',
			'CWarningPlaneEffect',
			'CTunaPartyEffect',
			'CStemSpearEffect',
			'CRootTwistEffect',
			'CRichsCoinEffect',
			'CSvgSpiritEffect',
			'CNewCloudKillEffect',
			'CSpriteMableEffect',
			'CStormCannonEffect',
			'CTriangleShotArrow',
			'CShadowExceedNew',
			'CServantWeaponNewEffect',
			'CServantWeaponEffect',
			'CSavageImpactEffect',
			'CPneumaticusProcellaEffect',
			'CPetitioEffect',
			'CJupitelThunderHit',
			'CHawkVumerangEffect',
			'CGaleStorm',
			'CFuumaShouakuEffect',
			'CFullScreenEffect',
			'CFloralFlareRoad',
			'CFallenAngelEffect',
			'CEternalSlashCountEffect',
			'CEternalSlashAttackEffect',
			'CDancingKnifeEffect',
			'CCylinderEffect',
			'CCresciveBolt',
			'CCompetentia',
			'CClimaxEffect',
			'CChargingPierceEffect',
			'CChangeSizeEffect',
			'CCartCannon',
			'CBlastForge',
			'CAstralStrikeEffect',
			'CThunderingOrb',
			'CWindBomb',
			'CFootprintEffect',
			'CFootprintStrEffect',
			'CTalismanMarkEffect',
			'CChargingPierceNewEffect',
			'CCaneOfEvilEyeEffect',
			'CSprArrowEffect',
			'CShadowExceed',
			'CJupitelThunderStormEffect',
			'CShowEffect',
			'CAMachineEffect',
			'CFromTheAbyssEffect',
			'CEvilLandEffect',
			'CChopChopClawMarks'
		].flatMap(name => EFFECT_LISTS_CLASSES[name])
	])
];

/**
 * A hand-written class plays an id in place of the converted one (Renderer/Effects/Emitter/MapEmitter.js)
 *
 * @param {number} id
 * @param {Function} Class a CEffect
 */
export function registerAllocator(id, Class) {
	ALLOCATORS.set(id, Class);
}

/**
 * EffectLists (g_effectMgr): effects by actor, spawned, ticked and drawn as
 * the client's. Spawn's special cases other than the 150 aura's are not
 * needed by the ids here.
 */
export const effectLists = {
	/** @type {Map<number, Array<CEffect>>} */
	active: new Map(),
	/** @type {Map<number, Array<CEffect>>} by id, in spawn order, of INDEXED_IDS (EffectLists::indexed) */
	indexed: new Map(),

	HasAllocator(id) {
		return !!allocatorOf(id);
	},

	/** EffectLists::At(id, index) */
	At(id, index) {
		const list = this.indexed.get(id);
		return (list && list[index]) || null;
	},

	/**
	 * EffectLists::Clear's part for the indexed effects: a new map. The client keeps retired effects listed
	 * there until the map changes.
	 */
	ClearIndexed() {
		this.indexed.clear();
	},

	Find(actor, id) {
		const list = this.active.get(actor);
		return (list && list.find(effect => effect.id === id)) || null;
	},

	/** EffectLists::Find(actor, instance, id) */
	FindInstance(actor, instance, id) {
		const list = this.active.get(actor);
		return (list && list.find(effect => effect.id === id && effect.instanceId === instance)) || null;
	},

	/**
	 * EffectLists::Spawn(actor, id, position, sourceActor, frame, reuse, instance): an instance (> 0: a
	 * costume's footprints, SetEffectInstance) is spawned once per actor and kept (retained)
	 */
	Spawn(actor, id, position, sourceActor = 0, frame = -1, reuse = 0, instance = 0) {
		if ((id === EF.EF_LEVEL150 || id === EF.EF_LEVEL150_SUB) && this.Find(actor, EF.EF_LEVEL99)) {
			return null;
		}
		const existing = actor ? this.FindInstance(actor, instance, id) : null;
		if (existing) {
			if (instance > 0) {
				return null;
			}
			if (existing.retained || reuse) {
				return existing;
			}
		}
		const Class = allocatorOf(id);
		if (!Class) {
			return null;
		}
		const effect = new Class();
		effect.SetActor(actor);
		effect.SetSourceActor(sourceActor);
		effect.positionVector = position;
		effect.SetId(id);
		if (frame !== -1) {
			effect.effectLevel = frame;
		}
		if (instance > 0) {
			effect.instanceId = instance;
			effect.retained = 1;
		}
		effect.Open();
		effect.InitEvents();
		this.Add(actor, effect);
		return effect;
	},

	Add(actor, effect) {
		if (!this.active.has(actor)) {
			this.active.set(actor, []);
		}
		this.active.get(actor).push(effect);
		this.Index(effect);
	},

	/** EffectLists::IndexEffect */
	Index(effect) {
		if (INDEXED_IDS.has(effect.id)) {
			if (!this.indexed.has(effect.id)) {
				this.indexed.set(effect.id, []);
			}
			this.indexed.get(effect.id).push(effect);
		}
	},

	/** EffectLists::Retire(effect): closed, its particles back to the pool */
	Retire(effect) {
		for (const [actor, list] of this.active) {
			const index = list.indexOf(effect);
			if (index !== -1) {
				list.splice(index, 1);
				if (!list.length) {
					this.active.delete(actor);
				}
			}
		}
		if (effect.retiredFromList) {
			return;
		}
		// ClearRetired: closed and gone; its particle goes back to the pool for the next effect, so the
		// renderer that ticked it must stop (ClientEffectRenderer), or it would tick the new owner's particle too
		effect.retiredFromList = true;
		effect.Close();
	},

	/** EffectLists::Update: a tick of every effect, dropping those whose actor is gone */
	Update() {
		for (const [actor, list] of [...this.active]) {
			for (const effect of [...list]) {
				if (!effect.IsAlive()) {
					this.Retire(effect);
				}
			}
			for (const effect of this.active.get(actor) || []) {
				effect.Update(actor);
			}
		}
	},

	/** EffectLists::Render */
	Render() {
		for (const list of this.active.values()) {
			for (const effect of list) {
				effect.UpdateVisibility();
			}
		}
	}
};
