/**
 * Renderer/Effects/Emitter/MapWind.js
 *
 * A map's wind: effect id 2343 (EF_WIND_EFFECT), placed by a map's .rsw (the Hero's Trace maps, 1@whl,
 * herosria, kindlbrk and many more) and set up by the map's EffectTool script (SetWindEffectInfo).
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against the
 * reference port of the client's wind, frame by frame (tests/renderer/MapWindDiff.test.js).
 *
 * How the wind behaves:
 * - It is `ringCount` rings (4 unless the script says otherwise) stacked `height` units high, each of 21
 *   segments: a strip of the texture (effect\cloud11 unless the script says otherwise) `width` units tall
 *   around a circle `particleScale` units across, leaning out as it rises.
 * - A ring's segments start at a random angle and lie `arcLength` / 20 degrees apart; they all go round
 *   `angleSpeed` degrees a tick.
 * - Each ring starts at a random alpha under `maxAlpha`; its segments fade in to `maxAlpha` and out to 0 by
 *   1 a tick, over and over. Its colour is the script's red, green and blue.
 * - The rings can be tilted (the script's rotation about x, then about z). The script's INIT builds them
 *   anew, with new random angles and alphas.
 * - It is drawn as placed, not turned with the camera, through the depth test, in the script's blend
 *   (source alpha / destination alpha unless it says otherwise).
 *
 * The numbers are single precision, rounded at each step (Math.fround), and random numbers come from
 * the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
const SEGMENTS = 21;
/** the effect queue flags of every quad (alpha blended, depth tested) */
const FLAGS = 5;
/** a particle's blend when the script turns the wind's off (-1): source alpha / one */
const DEFAULT_SOURCE_BLEND = 5;
const DEFAULT_DESTINATION_BLEND = 2;
/** a quad's corners before it is shaped: top left, top right, bottom left, bottom right */
const UNIT_QUAD = [
	[-1, 1, 1],
	[1, 1, 1],
	[-1, -1, 1],
	[1, -1, 1]
];

function radians(degrees) {
	return f(f(degrees / 180) * PI);
}

/** one segment of a ring */
class Segment {
	constructor(wind, ring, segment, angle, alpha) {
		this.segment = segment;
		this.angle = angle;
		this.alpha = alpha;
		this.fadingOut = false;
		/** how far up its ring is */
		this.rise = wind.ringCount > 1 ? f(f(wind.height / (wind.ringCount - 1)) * ring) : 0;
		this.radius = wind.particleScale;
		this.speed = wind.angleSpeed;
		this.color = { red: wind.red, green: wind.green, blue: wind.blue };
		this.sourceBlend = wind.sourceBlend !== -1 ? wind.sourceBlend : DEFAULT_SOURCE_BLEND;
		this.destinationBlend = wind.destinationBlend !== -1 ? wind.destinationBlend : DEFAULT_DESTINATION_BLEND;
		this.texture = rt.g_texMgr.Load(wind.textureName, 0, 0, 1, 0);
		/** its corners, in the world */
		this.corners = UNIT_QUAD.map(([x, y, z]) => ({ x, y, z }));
		/** what the quad goes to the effect queue in */
		this.primitive = makePrimitive();
	}
}

export class MapWind extends CEffect {
	constructor() {
		super(EF.EF_WIND_EFFECT);
		// what the script sets (SetWindEffectInfo)
		this.ringCount = 4;
		this.maxAlpha = 200;
		this.red = 255;
		this.green = 100;
		this.blue = 100;
		this.particleScale = 12;
		this.width = 0.5;
		this.height = 50;
		this.angleSpeed = 5;
		this.arcLength = 200;
		this.rotation = vec3();
		this.sourceBlend = 5;
		this.destinationBlend = 7;
		this.textureName = 'effect\\cloud11.tga';
		this.segments = [];
		/** the foot and the top of the segment updated last: the next one's other edge */
		this.lastFoot = vec3();
		this.lastTop = vec3();
	}

	SetTexture(name) {
		this.textureName = name;
	}

	Open() {
		this.build();
	}

	/** the rings: each at a random angle and a random alpha under the most */
	build() {
		const step = f(this.arcLength / 20);
		for (let ring = 0; ring < this.ringCount; ++ring) {
			const startAngle = Math.max(rt.rand() % 360, 0);
			const alpha = this.maxAlpha === 0 ? 0 : Math.max(rt.rand() % this.maxAlpha, 0);
			for (let segment = 0; segment < SEGMENTS; ++segment) {
				const angle = f(f(segment * step) + startAngle);
				this.segments.push(new Segment(this, ring, segment, angle, alpha));
			}
		}
	}

	Close() {
		this.segments = [];
	}

	/** the script's INIT: the rings are built anew */
	ResetParticles() {
		this.Close();
		this.build();
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const segment of this.segments) {
			this.fade(segment);
			this.turn(segment);
		}
	}

	/** in to the most, out to nothing, 1 a tick */
	fade(segment) {
		if (!segment.fadingOut) {
			segment.alpha += 1;
			if (this.maxAlpha <= segment.alpha) {
				segment.alpha = this.maxAlpha;
				segment.fadingOut = true;
			}
		} else {
			segment.alpha -= 1;
			if (segment.alpha <= 0) {
				segment.alpha = 0;
				segment.fadingOut = false;
			}
		}
	}

	/** the segment goes round, and is stretched from the last one's edge to its own */
	turn(segment) {
		let angle = f(segment.speed + segment.angle);
		if (angle > 360) {
			angle = f(angle - 360);
		}
		segment.angle = angle;
		const cosine = f(Math.cos(radians(angle)));
		const sine = f(Math.sin(radians(angle)));
		const radius = segment.radius;
		const foot = { x: f(radius * cosine), y: f(f(radius * 0) - segment.rise), z: f(radius * sine) };
		const top = {
			x: f(f(f(cosine + 0) * this.width) + foot.x),
			y: f(this.width + foot.y),
			z: f(f(f(sine + 0) * this.width) + foot.z)
		};

		// tilted, then placed
		const transform = new Matrix()
			.MakeXRotation(radians(this.rotation.x))
			.AppendZRotation(radians(this.rotation.z))
			.AppendTranslate(this.position);
		const bottom = transformPoint(transform, foot);
		const upper = transformPoint(transform, top);

		const corners = segment.corners;
		Object.assign(corners[3], bottom);
		Object.assign(corners[1], upper);
		if (segment.segment !== 0) {
			Object.assign(corners[0], this.lastTop);
			Object.assign(corners[2], this.lastFoot);
		}
		Object.assign(this.lastFoot, bottom);
		Object.assign(this.lastTop, upper);
	}

	Render() {
		const view = rt.g_modeMgr.GetGameMode().camera.frame.view;
		for (const segment of this.segments) {
			// the first segment of a ring only gives the second its other edge
			if (segment.segment > 0) {
				this.draw(segment, view, f((segment.segment - 1) / SEGMENTS), f(segment.segment / SEGMENTS));
			}
		}
	}

	/** a segment's quad, projected, to the effect queue (nothing when a corner is behind the camera) */
	draw(segment, view, left, right) {
		const corners = segment.corners;
		if (corners.every(c => c.x === 0 && c.y === 0 && c.z === 0)) {
			return;
		}
		const { red, green, blue } = segment.color;
		const color = ((segment.alpha << 24) | (red << 16) | (green << 8) | blue) >>> 0;
		const uv = [
			[left, 0],
			[right, 0],
			[left, 1],
			[right, 1]
		];
		const primitive = segment.primitive;
		for (let i = 0; i < 4; ++i) {
			const vertex = primitive.vertices[i];
			vertex.diffuse = color;
			vertex.specular = 0xff000000;
			vertex.u = uv[i][0];
			vertex.v = uv[i][1];
			rt.g_renderer.Project(corners[i], view.values, vertex);
			if (vertex.rhw < 0) {
				return;
			}
			vertex.z = rt.RhwToDepth(vertex.rhw);
		}
		primitive.texture = segment.texture;
		primitive.sourceBlend = segment.sourceBlend;
		primitive.destinationBlend = segment.destinationBlend;
		rt.g_renderer.Submit(primitive, FLAGS);
	}
}

/** a point through a matrix (the client's row-vector order) */
function transformPoint(m, point) {
	const v = m.values;
	const { x, y, z } = point;
	return {
		x: f(f(f(f(y * v[3]) + f(x * v[0])) + f(z * v[6])) + v[9]),
		y: f(f(f(f(y * v[4]) + f(x * v[1])) + f(z * v[7])) + v[10]),
		z: f(f(f(f(y * v[5]) + f(x * v[2])) + f(z * v[8])) + v[11])
	};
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

registerAllocator(EF.EF_WIND_EFFECT, MapWind);

export default MapWind;
