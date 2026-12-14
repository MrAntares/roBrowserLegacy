/**
 * Renderer/Effects/Emitter/MapSmoke.js
 *
 * A map's chimney smoke: effect id 44 (EF_SMOKE), placed by a map's .rsw (152 on Prontera alone).
 *
 * Written for roBrowser to draw what the official client draws. It is checked quad by quad against a
 * capture of the client (tests/db/ClientEffectCapture.test.js, c44) and against the reference port of the
 * client's smoke, frame by frame (tests/renderer/MapSmokeDiff.test.js).
 *
 * How the smoke behaves:
 * - It has 4 puffs, each the sprite 이팩트\굴뚝연기 (chimney smoke) playing its action. A puff draws nothing
 *   until its first start, 50 ticks in.
 * - Every 50 ticks each puff starts again from the chimney: 1.5 times its size, alpha 255, spinning 0.75
 *   degrees a tick, rising at 0.3 to 0.5 units a tick (a random speed) along a random direction leaning
 *   75 to 104 degrees from straight down, turned a random 0 to 359 degrees around. A start also picks how
 *   many puffs show, 1 to 3 (the first ones).
 * - Each tick a puff's drift grows by its speed along that direction, it spins, and in its last 15 ticks
 *   its alpha falls by 15 a tick.
 * - A puff is drawn facing the camera, 9 units under its drifted place. Its frame moves on every time it
 *   is drawn (its frame delay is under 1), the action's frames over and over.
 *
 * The numbers are single precision, rounded at each step (Math.fround), and random numbers come from
 * the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';
import { getAction, getSprite } from '../RagEffect/SpriteResource.js';

const f = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
const PUFFS = 4;
/** ticks a puff lasts before it starts again */
const PUFF_TICKS = 50;
/** a puff fades over the ticks after this one */
const FADE_FROM = 34;
const FADE_STEP = 15;
/** a puff hangs this far under its drifted place */
const HANG = 9;
const SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb1\xbc\xb6\xd2\xbf\xac\xb1\xe2.spr';
const ACTION = '\xc0\xcc\xc6\xd1\xc6\xae\\\xb1\xbc\xb6\xd2\xbf\xac\xb1\xe2.act';
/** the effect queue flags of a puff (alpha blended), and its blend: source alpha, inverse source alpha */
const PUFF_FLAGS = 1;
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 6;
/** each cell of a frame is drawn a little nearer than the one before it */
const CELL_DEPTH_STEP = 9.999999747378752e-6;
/** a quad's corners, in its own space: top left, top right, bottom left, bottom right */
const CORNERS = [
	[-1, 1, 1],
	[1, 1, 1],
	[-1, -1, 1],
	[1, -1, 1]
];

function degreesToRadians(degrees) {
	return f(f(degrees / 180) * PI);
}

/** a point through a matrix (the client's row-vector order) */
function transformPoint(m, x, y, z, out) {
	const v = m.values;
	out.x = f(f(f(f(y * v[3]) + f(x * v[0])) + f(z * v[6])) + v[9]);
	out.y = f(f(f(f(y * v[4]) + f(x * v[1])) + f(z * v[7])) + v[10]);
	out.z = f(f(f(f(y * v[5]) + f(x * v[2])) + f(z * v[8])) + v[11]);
	return out;
}

/** One puff of smoke */
class Puff {
	constructor(index, at) {
		/** puffs with an index under the smoke's visible count show */
		this.index = index;
		this.position = vec3(at.x, at.y, at.z);
		/** how far it has drifted from the chimney */
		this.drift = vec3();
		/** its direction: the third row is the way it rises */
		this.direction = new Matrix();
		/** the drift and the hang, applied after it faces the camera */
		this.transform = new Matrix();
		/** units a tick */
		this.speed = 0;
		/** degrees */
		this.angle = 0;
		this.spin = 0;
		this.scale = 1;
		this.alpha = 255;
		/** ticks since it started */
		this.age = 0;
		/** the action's frame it shows */
		this.frame = 0;
		this.started = false;
	}

	get sprite() {
		return this.started ? getSprite(SPRITE) : null;
	}

	get action() {
		return this.started ? getAction(ACTION, SPRITE) : null;
	}
}

export class MapSmoke extends CEffect {
	constructor() {
		super(EF.EF_SMOKE);
		/** how many puffs show */
		this.visibleCount = 1;
		this.puffs = [];
	}

	Open() {
		for (let i = 0; i < PUFFS; ++i) {
			this.puffs.push(new Puff(i, this.positionVector));
		}
	}

	Close() {
		this.puffs = [];
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** a tick: every puff follows the chimney, drifts, or starts again */
	OnProcess() {
		for (const puff of this.puffs) {
			puff.position.x = this.position[0];
			puff.position.y = this.position[1];
			puff.position.z = this.position[2];
			if (puff.age < PUFF_TICKS) {
				this.rise(puff);
			} else {
				this.restart(puff);
			}
			puff.transform.MakeTranslate(puff.drift.x, f(puff.drift.y - HANG), puff.drift.z);
			++puff.age;
		}
	}

	rise(puff) {
		const v = puff.direction.values;
		const speed = puff.speed;
		const drift = puff.drift;
		drift.x = f(f(f(f(f(v[3] * 0) + f(v[0] * 0)) + f(speed * v[6])) + v[9]) + drift.x);
		drift.y = f(f(f(f(f(v[4] * 0) + f(v[1] * 0)) + f(speed * v[7])) + v[10]) + drift.y);
		drift.z = f(f(f(f(f(v[5] * 0) + f(v[2] * 0)) + f(speed * v[8])) + v[11]) + drift.z);
		puff.angle = f(puff.angle + puff.spin);
		if (puff.age > FADE_FROM) {
			puff.alpha = Math.max(puff.alpha - FADE_STEP, 0);
		}
	}

	/** a new puff: its speed, its direction, and how many puffs show */
	restart(puff) {
		puff.started = true;
		puff.scale = 1.5;
		puff.spin = 0.75;
		puff.speed = f((Math.max(rt.rand() % 3, 0) + 3) / 10);
		puff.age = 0;
		puff.drift.x = 0;
		puff.drift.y = 0;
		puff.drift.z = 0;
		puff.alpha = 255;
		puff.direction.MakeXRotation(f(f((Math.max(rt.rand() % 30, 0) + 75) / 180) * PI));
		puff.direction.AppendYRotation(f(f(Math.max(rt.rand() % 360, 0) / 180) * PI));
		this.visibleCount = toInt(rt.RandomRange(1, this.puffs.length));
	}

	Render() {
		for (const puff of this.puffs) {
			if (puff.index < this.visibleCount) {
				this.draw(puff);
			}
		}
	}

	/** the puff's next frame, then each cell of it to the effect queue */
	draw(puff) {
		const sprite = puff.sprite;
		const action = puff.action;
		if (action) {
			// a frame delay under 1 moves the frame on at every draw
			if (++puff.frame >= action.FrameCount(0)) {
				puff.frame = 0;
			}
		}
		if (!sprite || !action) {
			return;
		}
		const gameCamera = rt.g_modeMgr.GetGameMode().camera;
		const view = gameCamera.frame.view.values;
		const screenX = { v: 0 };
		const screenY = { v: 0 };
		const distance = { v: 0 };
		rt.g_renderer.ProjectViewport(puff.position, view, screenX, screenY, distance);
		const scaleDistance = rt.g_renderer.ScaleDistance(distance.v);

		// the puff facing the camera, at its place, then drifted and hung
		const world = new Matrix().Compose(
			new Matrix().SetScale(puff.scale, puff.scale, 1),
			new Matrix()
				.MakeZRotation(degreesToRadians(puff.angle))
				.AppendXRotation(degreesToRadians(gameCamera.camera.pitch))
				.AppendYRotation(degreesToRadians(gameCamera.camera.yaw))
		);
		const placed = new Matrix().Compose(
			world,
			new Matrix().MakeTranslate(puff.position.x, puff.position.y, puff.position.z)
		);
		const toWorld = new Matrix().Compose(placed, puff.transform);

		const color = ((puff.alpha << 24) | 0xffffff) >>> 0;
		const frame = action.Frame(0, puff.frame);
		for (let i = 0; i < frame.cellCount; ++i) {
			const cell = frame.Cell(i);
			if (cell.image === -1) {
				continue;
			}
			const image = sprite.images[cell.imageType][cell.image];
			const { texture, u0, v0, u1, v1 } = this.imageTexture(image, sprite);
			// the sprite's rows run bottom up: the quad's top takes v1
			const [left, right] = cell.mirrored & 1 ? [u1, u0] : [u0, u1];
			const uv = [
				[left, v1],
				[right, v1],
				[left, v0],
				[right, v0]
			];

			// the cell: its size on screen at this distance, turned and offset within the frame
			const halfWidth = f(image.width * rt.g_depthAverageHalf);
			const halfHeight = f(image.height * rt.g_depthAverageHalf);
			const cellScaleX = f(f(scaleDistance * cell.scaleX) / f(distance.v * rt.g_renderer.viewport.scaleX));
			const cellScaleY = f(f(scaleDistance * cell.scaleY) / f(distance.v * rt.g_renderer.viewport.scaleY));
			const cellMatrix = new Matrix().Compose(
				new Matrix().Compose(
					new Matrix().SetScale(f(cellScaleX * halfWidth), f(cellScaleY * halfHeight), 1),
					new Matrix().MakeZRotation(degreesToRadians(cell.rotation))
				),
				new Matrix().MakeTranslate(
					f(f(cell.x + halfWidth) * cellScaleX),
					f(f(cell.y + halfHeight) * cellScaleY),
					0
				)
			);

			const primitive = rt.g_renderer.primitives.AcquireLocal();
			const depthOffset = f(i * CELL_DEPTH_STEP);
			for (let v = 0; v < 4; ++v) {
				const vertex = primitive.vertices[v];
				vertex.x = 0;
				vertex.y = 0;
				vertex.z = 0;
				vertex.rhw = 0;
				vertex.diffuse = color;
				vertex.specular = 0xff000000;
				vertex.u = uv[v][0];
				vertex.v = uv[v][1];
				const inCell = transformPoint(
					cellMatrix,
					CORNERS[v][0],
					CORNERS[v][1],
					CORNERS[v][2],
					makeStruct('QuadPoint')
				);
				const inWorld = transformPoint(toWorld, inCell.x, inCell.y, inCell.z, makeStruct('QuadPoint'));
				rt.g_renderer.Project(inWorld, view, vertex);
				if (depthOffset !== 0) {
					vertex.rhw = f(vertex.rhw + depthOffset);
					vertex.z = rt.RhwToDepth(vertex.rhw);
				}
			}
			primitive.texture = texture;
			primitive.sourceBlend = SOURCE_BLEND;
			primitive.destinationBlend = DESTINATION_BLEND;
			rt.g_renderer.Submit(primitive, PUFF_FLAGS);
		}
	}

	/** an image's texture and the part of it the image covers (its own, or a place in the sprite atlas) */
	imageTexture(image, sprite) {
		if (image.surface) {
			const surface = image.surface;
			return {
				texture: surface,
				u0: 0,
				v0: 0,
				u1: f(surface.ImageWidth() / surface.TextureWidth()),
				v1: f(surface.ImageHeight() / surface.TextureHeight())
			};
		}
		const record = makeStruct('SpriteAtlasRecord');
		const atlas = rt.g_renderer.atlas;
		const texture = atlas.Find(image, sprite.palette, record) || atlas.Insert(image, sprite.palette, record);
		return { texture, u0: record.u0, v0: record.v0, u1: record.u1, v1: record.v1 };
	}
}

registerAllocator(EF.EF_SMOKE, MapSmoke);

export default MapSmoke;
