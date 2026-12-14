/**
 * Renderer/Effects/Emitter/MapEvilsPaw.js
 *
 * A map's evil's paw: effect id 1039 (EF_EVILS_PAW), placed by a map's .rsw (76 of them on 1@eom) and set
 * up by the map's EffectTool script (SetEvilsPawInfo).
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against a
 * capture of the client on 1@eom (tests/db/EmitterCapture.test.js, e6) and against the reference port of
 * the client's evil's paw, frame by frame (tests/renderer/MapEvilsPawDiff.test.js).
 *
 * How the paw behaves:
 * - It is one quad, `offset` from the effect's place (40 units up unless the script says otherwise),
 *   `size` units each way from its centre, upside down, tilted with the camera's pitch and turned with its
 *   heading, so it stands facing the camera.
 * - It plays 20 textures, effect\1-1 to 1-10 then 2-1 to 2-10, over and over, moving on every
 *   `frameDelay` + 1 ticks (5 unless the script says otherwise).
 * - The script's INIT starts the textures again and gives the quad the script's size; a size set without
 *   an INIT does not change it.
 * - It is blended source alpha / inverse source alpha, through the depth test.
 *
 * The numbers are single precision, rounded at each step (Math.fround).
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
const TEXTURES = [];
for (let set = 1; set <= 2; ++set) {
	for (let frame = 1; frame <= 10; ++frame) {
		TEXTURES.push(`effect\\${set}-${frame}.tga`);
	}
}
/** the effect queue flags (alpha blended, depth tested) and the blend: source alpha, inverse source alpha */
const FLAGS = 5;
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 6;
const COLOR = 0xffffffff;
/** the quad's corners in its own space: top left, top right, bottom left, bottom right, and their UVs */
const CORNERS = [
	[-1, 1, 1],
	[1, 1, 1],
	[-1, -1, 1],
	[1, -1, 1]
];
const UV = [
	[0, 0],
	[1, 0],
	[0, 1],
	[1, 1]
];

function degreesToRadians(degrees) {
	return f(f(degrees / 180) * PI);
}

export class MapEvilsPaw extends CEffect {
	constructor() {
		super(EF.EF_EVILS_PAW);
		// what the script sets (SetEvilsPawInfo)
		this.frameDelay = 5;
		this.size = 50;
		this.offset = vec3(0, -40, 0);
		/** ticks left before the next texture */
		this.delayCounter = 5;
		this.textureIndex = 0;
		this.quad = null;
	}

	Open() {
		const at = this.positionVector;
		this.quad = {
			position: vec3(at.x, at.y, at.z),
			/** the size it was given: at its start and at each INIT */
			scale: f(this.size),
			texture: null,
			/** its size, turn and tilt, applied before it is placed */
			transform: new Matrix(),
			/** what the quad goes to the effect queue in */
			primitive: makePrimitive()
		};
	}

	Close() {
		this.quad = null;
	}

	IsAlive() {
		return true;
	}

	/** the script's INIT: the textures start again, and the quad takes the script's size */
	ResetParticles() {
		this.textureIndex = 0;
		this.delayCounter = this.frameDelay;
		if (this.quad) {
			this.quad.scale = f(this.size);
		}
	}

	OnProcess() {
		const quad = this.quad;
		if (quad) {
			quad.texture = rt.g_texMgr.Load(TEXTURES[this.textureIndex], 0, 0, 1, 0);
			// upside down, then tilted with the camera
			const pitch = rt.g_modeMgr.GetGameMode().camera.camera.pitch;
			const rotation = new Matrix().MakeZRotation(PI).AppendXRotation(degreesToRadians(pitch));
			quad.transform.Compose(new Matrix().SetScale(quad.scale, quad.scale, 1), rotation);
			quad.position.x = f(this.position[0] + this.offset.x);
			quad.position.y = f(this.position[1] + this.offset.y);
			quad.position.z = f(this.position[2] + this.offset.z);
		}
		if (--this.delayCounter < 0) {
			if (++this.textureIndex > TEXTURES.length - 1) {
				this.textureIndex = 0;
			}
			this.delayCounter = this.frameDelay;
		}
	}

	/** the quad, turned with the camera's heading and projected, to the effect queue */
	Render() {
		const quad = this.quad;
		if (!quad) {
			return;
		}
		const gameCamera = rt.g_modeMgr.GetGameMode().camera;
		const facing = new Matrix().Compose(
			new Matrix().AppendYRotation(degreesToRadians(gameCamera.camera.yaw)),
			new Matrix().MakeTranslate(quad.position.x, quad.position.y, quad.position.z)
		);
		const world = new Matrix().Compose(new Matrix().Compose(quad.transform, facing), gameCamera.frame.view);
		const primitive = quad.primitive;
		for (let i = 0; i < 4; ++i) {
			const vertex = primitive.vertices[i];
			vertex.diffuse = COLOR;
			vertex.specular = 0xff000000;
			vertex.u = UV[i][0];
			vertex.v = UV[i][1];
			const [x, y, z] = CORNERS[i];
			rt.g_renderer.Project({ x, y, z }, world.values, vertex);
			// a corner behind the camera: nothing is drawn
			if (vertex.rhw < 0) {
				return;
			}
			vertex.z = rt.RhwToDepth(vertex.rhw);
		}
		primitive.texture = quad.texture;
		primitive.sourceBlend = SOURCE_BLEND;
		primitive.destinationBlend = DESTINATION_BLEND;
		rt.g_renderer.Submit(primitive, FLAGS);
	}
}

/** RenderPrimitive::RenderPrimitive: its own quad, a triangle strip */
function makePrimitive() {
	const primitive = rt.g_renderer.primitives.AcquireLocal();
	primitive.primitiveType = 5;
	for (const vertex of primitive.quad) {
		vertex.x = 0;
		vertex.y = 0;
		vertex.z = 0;
		vertex.rhw = 0;
		vertex.diffuse = 0;
		vertex.specular = 0xff000000;
		vertex.u = 0;
		vertex.v = 0;
	}
	return primitive;
}

registerAllocator(EF.EF_EVILS_PAW, MapEvilsPaw);

export default MapEvilsPaw;
