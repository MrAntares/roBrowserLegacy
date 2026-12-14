/**
 * Renderer/Effects/Emitter/MapMagicFloor.js
 *
 * A map's magic floor: effect id 1025 (EF_MAGIC_FLOOR), placed by a map's .rsw (ba_pw02, 1@pop1, 1@pdb,
 * 1@sthb, 1@eom) and set up by the map's EffectTool script (SetMagicFloorInfo).
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against a
 * capture of the client on 1@pop1 (tests/db/EmitterCapture.test.js, e4) and against the reference port of
 * the client's magic floor, frame by frame (tests/renderer/MapMagicFloorDiff.test.js).
 *
 * How the floor behaves:
 * - Six flat discs lie on the ground at the effect's place (effect\hero_011, 001, 021, 002, 031, 003), each
 *   turning a whole degree or two a tick: the first two by +1, the next two by +2, the last two by -1. Until
 *   the script's INIT they are 30 units wide, opaque, blended source alpha / one; INIT gives them the
 *   script's size, angle and alpha and a source alpha / destination alpha blend.
 * - Around them stand two layers of 4 rings of red tinted cloud (effect\cloud11), each ring 21 segments, a
 *   strip of the texture around a circle the floor's size across. A ring starts at a random angle and
 *   turns 5 degrees a tick; its segments spread out over the first ticks, up to 9 degrees apart. Each
 *   segment leans out by its own random tilt, the lower layer from 48 units down, the upper from 28, each
 *   ring 5 units nearer the ground than the one before.
 * - A segment's alpha starts at 200, every 300 ticks drops to 50, grows over 12 ticks, holds until tick
 *   100 of the cycle, then fades by 1 a tick.
 * - Everything is drawn turned with the camera's heading, through the depth test.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and random numbers come from
 * the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, toInt, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** the cosine and sine tables, a whole degree a step */
const COSINE = 1508;
const SINE = 786;
const FLOOR_TEXTURES = [
	'effect\\hero_011.tga',
	'effect\\hero_001.tga',
	'effect\\hero_021.tga',
	'effect\\hero_002.tga',
	'effect\\hero_031.tga',
	'effect\\hero_003.tga'
];
/** degrees a tick each floor disc turns */
const FLOOR_TURN = [1, 1, 2, 2, -1, -1];
const CLOUD_TEXTURE = 'effect\\cloud11.tga';
const RINGS = 4;
const SEGMENTS = 21;
/** the effect queue flags of every quad (alpha blended, depth tested), and the blends */
const FLAGS = 5;
const SOURCE_ALPHA = 5;
const ONE = 2;
const DESTINATION_ALPHA = 7;
/** a quad's corners before it is shaped: top left, top right, bottom left, bottom right */
const UNIT_QUAD = [
	[-1, 1, 1],
	[1, 1, 1],
	[-1, -1, 1],
	[1, -1, 1]
];

function degreesToRadians(degrees) {
	return f(f(degrees / 180) * PI);
}

/** a quad of the floor: a disc or a cloud segment */
class Piece {
	constructor(at, texture) {
		this.position = vec3(at.x, at.y, at.z);
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		/** its corners in its own space */
		this.corners = UNIT_QUAD.map(([x, y, z]) => ({ x, y, z }));
		this.red = 255;
		this.green = 255;
		this.blue = 255;
		this.alpha = 255;
		/** degrees */
		this.angle = 0;
		this.scale = 1;
		this.sourceBlend = SOURCE_ALPHA;
		this.destinationBlend = ONE;
		this.ticks = 0;
		/** what the quad goes to the effect queue in */
		this.primitive = rt.g_renderer.primitives.AcquireLocal();
		this.primitive.primitiveType = 5; // a triangle strip
		for (const vertex of this.primitive.quad) {
			resetVertex(vertex);
		}
	}
}

/** one of the six discs */
class Disc extends Piece {
	constructor(at, index) {
		super(at, FLOOR_TEXTURES[index]);
		this.index = index;
		this.scale = 30;
		/** its size and turn, applied before it is placed */
		this.transform = new Matrix();
	}
}

/** one segment of a ring of cloud */
class Segment extends Piece {
	constructor(at, segment, angle, tilt, height, scale) {
		super(at, CLOUD_TEXTURE);
		this.segment = segment;
		this.alpha = 200;
		this.angle = angle;
		/** degrees between the segments, times 20 */
		this.spread = 30;
		/** degrees it leans out */
		this.tilt = tilt;
		/** how far under the effect's place its foot is */
		this.height = height;
		this.scale = scale;
		this.red = 255;
		this.green = 100;
		this.blue = 100;
	}
}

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

export class MapMagicFloor extends CEffect {
	constructor() {
		super(EF.EF_MAGIC_FLOOR);
		this.discs = [];
		/** both layers of rings, the lower first, each ring's segments in order */
		this.segments = [];
		/** the foot and the top of the segment updated last: the next one's other edge */
		this.lastFoot = vec3();
		this.lastTop = vec3();
	}

	Open() {
		const at = this.positionVector;
		for (let i = 0; i < FLOOR_TEXTURES.length; ++i) {
			this.discs.push(new Disc(at, i));
		}
		this.addRings(at, 48, 11);
		this.addRings(at, 28, 22);
	}

	/** a layer of 4 rings: each starts at a random angle, each segment leans by a random tilt */
	addRings(at, top, scale) {
		for (let ring = 0; ring < RINGS; ++ring) {
			const angle = Math.max(rt.rand() % 360, 0);
			for (let segment = 0; segment < SEGMENTS; ++segment) {
				const tilt = Math.max(rt.rand() % 21, 0) + 80;
				this.segments.push(new Segment(at, segment, angle, tilt, f(top - f(ring * 5)), scale));
			}
		}
	}

	Close() {
		this.discs = [];
		this.segments = [];
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** the script's INIT: the discs take its size, angle and alpha */
	ResetParticles() {
		for (const disc of this.discs) {
			disc.position.x = this.position[0];
			disc.position.y = this.position[1];
			disc.position.z = this.position[2];
			disc.scale = this.scaleParameter;
			disc.angle = this.baseAngle;
			disc.alpha = this.baseAlpha;
			disc.sourceBlend = SOURCE_ALPHA;
			disc.destinationBlend = DESTINATION_ALPHA;
			disc.corners = UNIT_QUAD.map(([x, y, z]) => ({ x, y, z }));
			disc.ticks = 0;
		}
	}

	OnProcess() {
		for (const disc of this.discs) {
			this.follow(disc);
			this.turn(disc);
			++disc.ticks;
		}
		for (const segment of this.segments) {
			this.follow(segment);
			this.shape(segment);
			++segment.ticks;
		}
	}

	follow(piece) {
		piece.position.x = this.position[0];
		piece.position.y = this.position[1];
		piece.position.z = this.position[2];
	}

	/** a disc turns, lying flat */
	turn(disc) {
		let angle = toInt(f(disc.angle + FLOOR_TURN[disc.index]));
		if (angle >= 360) {
			angle -= 360;
		} else if (angle < 0) {
			angle += 360;
		}
		disc.angle = angle;
		const rotation = new Matrix().MakeZRotation(degreesToRadians(angle)).AppendXRotation(degreesToRadians(90));
		disc.transform.Compose(new Matrix().SetScale(disc.scale, disc.scale, 1), rotation);
	}

	/** a segment's ring turns and spreads, its alpha follows its cycle, and it is stretched to the last one */
	shape(segment) {
		segment.angle = toInt(f(segment.angle + 5)) % 360;
		segment.spread = Math.min(segment.spread + 3, 180);
		const phase = segment.ticks % 300;
		let alpha = segment.alpha;
		if (phase === 0) {
			alpha = 50;
		} else if (phase > 100) {
			alpha = Math.max(alpha - 1, 0);
		}
		if (phase < 12) {
			++alpha;
		}
		segment.alpha = alpha;

		const tables = rt.g_angleTables;
		const angle = toInt(f(Math.imul(toInt(f(segment.spread / 20)), segment.segment) + segment.angle)) % 360;
		// the segment's lean: its length is 1
		const out = tables[COSINE + segment.tilt];
		const up = tables[SINE + segment.tilt];
		const cosine = tables[COSINE + angle];
		const sine = tables[SINE + angle];
		const radius = this.scaleParameter;
		const foot = { x: f(radius * cosine), y: -segment.height, z: f(radius * sine) };
		const top = { x: f(foot.x + f(cosine * out)), y: f(foot.y - up), z: f(foot.z + f(sine * out)) };

		const corners = segment.corners;
		Object.assign(corners[3], foot);
		Object.assign(corners[1], top);
		if (segment.segment !== 0) {
			Object.assign(corners[0], this.lastTop);
			Object.assign(corners[2], this.lastFoot);
		}
		Object.assign(this.lastFoot, foot);
		Object.assign(this.lastTop, top);
	}

	Render() {
		const gameCamera = rt.g_modeMgr.GetGameMode().camera;
		const view = gameCamera.frame.view;
		const heading = new Matrix().AppendYRotation(degreesToRadians(gameCamera.camera.yaw));
		for (const disc of this.discs) {
			const facing = new Matrix().Compose(heading, translation(disc.position));
			const world = new Matrix().Compose(new Matrix().Compose(disc.transform, facing), view);
			this.draw(disc, world, 0, 1);
		}
		// the segments are not resized or turned: all of them take the same matrix
		let world = null;
		for (const segment of this.segments) {
			if (segment.segment === 0) {
				// the first segment of a ring only gives the second its other edge
				continue;
			}
			world = world || new Matrix().Compose(new Matrix().Compose(heading, translation(segment.position)), view);
			this.draw(segment, world, f((segment.segment - 1) / SEGMENTS), f(segment.segment / SEGMENTS));
		}
	}

	/** a piece's quad, projected, to the effect queue (nothing when a corner is behind the camera) */
	draw(piece, world, left, right) {
		const corners = piece.corners;
		if (corners.every(c => c.x === 0 && c.y === 0 && c.z === 0)) {
			return;
		}
		const color = ((piece.alpha << 24) | (piece.red << 16) | (piece.green << 8) | piece.blue) >>> 0;
		const uv = [
			[left, 0],
			[right, 0],
			[left, 1],
			[right, 1]
		];
		const primitive = piece.primitive;
		for (let i = 0; i < 4; ++i) {
			const vertex = primitive.vertices[i];
			vertex.diffuse = color;
			vertex.specular = 0xff000000;
			vertex.u = uv[i][0];
			vertex.v = uv[i][1];
			rt.g_renderer.Project(corners[i], world.values, vertex);
			if (vertex.rhw < 0) {
				return;
			}
			vertex.z = rt.RhwToDepth(vertex.rhw);
		}
		primitive.texture = piece.texture;
		primitive.sourceBlend = piece.sourceBlend;
		primitive.destinationBlend = piece.destinationBlend;
		rt.g_renderer.Submit(primitive, FLAGS);
	}
}

function translation(position) {
	return new Matrix().MakeTranslate(position.x, position.y, position.z);
}

registerAllocator(EF.EF_MAGIC_FLOOR, MapMagicFloor);

export default MapMagicFloor;
