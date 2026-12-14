/**
 * Renderer/Effects/Client/RingEffects.js
 *
 * Rings and walls the client draws with its CEffect classes (EffectLists) out of textured quads (CParticle) whose
 * corners it sets itself:
 * - Frigg's Song (CFriggSongEffect; EF_WM_FRIGG_SONG 1059): a wall of ring_blue.tga, 20 segments round the
 *   character 2.5 units out, leaning out to 120 units tall; it rises over 20 ticks, swells and falls back with a
 *   sine over the next 120, then sinks away, turning a degree a tick;
 * - Power of Gaia's walls (CRectUpEffect; EF_POWER_OF_GAIA 1088): nine little squares of ring_yellow.tga walls
 *   breathing up and down;
 * - the rotating lines (CRotateLineEffect; EF_ROTATE_LINE_GRAY 986, EF_ROTATE_LINE_BLUE 1000): four rings of
 *   cloud11.tga swirling open round the character;
 * - Nova Explosing and Star Emperor's blasts (CStarEmperorEffect; EF_NOVAEXPLOSING 1202, EF_STAR_EMPEROR 1203): a
 *   growing, turning sphere of boom.tga and a flat ring widening out.
 *
 * Written for roBrowser to draw what the official client draws (its FriggSongEffect.cpp, RectUpEffect.cpp,
 * RotateLineEffect.cpp and StarEmperorEffect.cpp), checked frame by frame against the reference port of those
 * classes (tests/renderer/RingEffectsDiff.test.js). The numbers are single precision, rounded at each step.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;

/** cosine and sine of whole degrees, from the client's tables */
const cos = degrees => rt.g_angleTables[1508 + degrees];
const sin = degrees => rt.g_angleTables[786 + degrees];

/** degrees to the client's float radians */
const radians = degrees => f32(f32(degrees / 180) * PI);

function setCorner(vertex, point) {
	vertex.x = point.x;
	vertex.y = point.y;
	vertex.z = point.z;
}

/**
 * Frigg's Song (CFriggSongEffect): 22 segments (0 and 21 only carry the edge on), each a quad from the last
 * segment's edge to its own, with its 21st of the texture
 */
export class FriggSong extends CEffect {
	constructor() {
		super(0);
		this.lastInner = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.particles = [];
		this.effectLifetime = rt.EffectLifetime(EF.EF_WM_FRIGG_SONG);
	}

	Open() {
		for (let column = 0; column <= 21; ++column) {
			const segment = rt.CreateParticle(this.positionVector, 5);
			if (!segment) {
				continue;
			}
			segment.SetTexture('effect\\ring_blue.tga');
			segment.effectId = this.id;
			segment.columnIndex = column;
			segment.rowIndex = 0;
			segment.groupIndex = 1;
			segment.alpha = 50;
			segment.SetColor(50, 200, 50);
			segment.angleParameter = 360;
			segment.speedParameter = 120;
			segment.phaseParameter = 90;
			segment.angle = 0;
			segment.scale = 2.5;
			// the client clears animationParameter here ((&animationParameter)[row]); each tick sets it before use
			segment.animationParameter = 0;
			segment.elapsedFrames = 0;
			this.shape(segment);
			this.particles.push(segment);
		}
	}

	/** the segment's corners: its foot on the ring (scale out), its top leaning out by its tilt and height */
	shape(segment) {
		const step = toInt(f32(segment.angleParameter / 20));
		const angle =
			segment.columnIndex === 20
				? toInt(segment.angle)
				: toInt(f32(Math.imul(step, segment.columnIndex) + segment.angle)) % 360;
		const tilt = segment.phaseParameter;
		const spread = f32(segment.speedParameter * cos(tilt));
		const height = f32(segment.speedParameter * sin(tilt));
		const foot = { x: f32(segment.scale * cos(angle)), y: 0, z: f32(segment.scale * sin(angle)) };
		const top = {
			x: f32(foot.x + f32(spread * cos(angle))),
			y: f32(foot.y - height),
			z: f32(foot.z + f32(spread * sin(angle)))
		};
		if (segment.columnIndex >= 1 && segment.columnIndex <= 20) {
			setCorner(segment.vertices[1], top);
			setCorner(segment.vertices[3], foot);
			setCorner(segment.vertices[0], this.lastInner[1]);
			setCorner(segment.vertices[2], this.lastInner[0]);
		}
		this.lastInner = [{ ...foot }, { ...top }];
	}

	InitEvents() {
		this.AddEvent(0, 'effect\\wm_frigg_song.wav', 0, 0);
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** its height this tick: rising (1), a sine wave of its height, then sinking as its height falls */
	height(segment) {
		const age = segment.elapsedFrames;
		if (age < 20) {
			return 1;
		}
		if (age <= 140) {
			return Math.max(f32(sin(age - 20) * segment.speedParameter), 0);
		}
		const speed = f32(f32(segment.speedParameter - 0.5) - f32(segment.speedParameter * 0.009999999776482582));
		segment.speedParameter = Math.max(speed, 0);
		return segment.speedParameter;
	}

	OnProcess() {
		const at = this.positionVector;
		for (const segment of this.particles) {
			segment.position.x = at.x;
			segment.position.y = at.y;
			segment.position.z = at.z;
			const angle = toInt(f32(segment.angle - segment.elapsedFrames));
			segment.animationParameter = this.height(segment);
			const turn = new Matrix();
			turn.MakeYRotation(f32(f32(angle / 180) * PI));
			const stretch = new Matrix();
			stretch.SetScale(1, f32(f32(segment.animationParameter / 100) * 1.100000023841858), 1);
			const result = new Matrix();
			result.Compose(turn, stretch);
			assignStruct(segment.transform, result);
			++segment.elapsedFrames;
		}
	}

	Render() {
		for (const segment of this.particles) {
			const part = segment.columnIndex;
			segment.Render(0, 0, 1, f32((part - 1) / 21), f32(part / 21), 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** the client's ClampedRandom: rand() % range, never below 0 */
const random = range => Math.max(rt.rand() % range, 0);

/**
 * Power of Gaia's walls (CRectUpEffect): nine small squares of ring_yellow.tga walls (3 by 3, 5 units apart), each
 * four quads from corner to corner 3.5 units out, 16 tall and breathing with a sine (65% to 100%), rising over 90
 * ticks and fading after 1880; their blue comes and goes. Only Power of Gaia opens any.
 */
export class RectUp extends CEffect {
	constructor() {
		super(0);
		this.previousEdge = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.particleLifetime = 0;
		this.particles = [];
	}

	InitEvents() {
		if (this.id === EF.EF_POWER_OF_GAIA) {
			this.AddEvent(0, 'effect\\EF_FireWall.wav', 0, 0);
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	Open() {
		if (this.id !== EF.EF_POWER_OF_GAIA) {
			return;
		}
		this.particleLifetime = 1880;
		for (let z = -5; z < 10; z += 5) {
			for (let x = -5; x < 10; x += 5) {
				// a square's four sides, the first (index 0) only carrying its corner on
				for (let index = 0; index < 5; ++index) {
					const side = rt.CreateParticle(this.positionVector, 5);
					if (!side) {
						continue;
					}
					side.offset.x = x;
					side.offset.y = 0;
					side.offset.z = z;
					side.effectId = this.id;
					side.columnIndex = index;
					side.rowIndex = 0;
					side.groupIndex = 1;
					side.angleParameter = random(360);
					side.angle = 45 + index * 90;
					side.animationParameter = 0;
					side.speedParameter = 16;
					side.alpha = 120;
					side.scale = 3.5;
					side.effectParameter = random(50) + 100;
					side.phaseParameter = 0;
					side.SetTexture('effect\\ring_yellow.tga');
					side.InitParticleQuad(side.vertices);
					this.particles.push(side);
				}
			}
		}
	}

	OnProcess() {
		const yaw = rt.g_modeMgr.GetGameMode().camera.camera.yaw;
		for (const side of this.particles) {
			side.position.x = f32(this.position[0] + side.offset.x);
			side.position.y = f32(this.position[1] + side.offset.y);
			side.position.z = f32(this.position[2] + side.offset.z);
			side.angleParameter = side.angleParameter + 1 < 360 ? side.angleParameter + 1 : side.angleParameter - 359;
			if (side.elapsedFrames > this.particleLifetime) {
				side.alpha = Math.max(side.alpha - 2, 0);
			}
			const speed = side.speedParameter;
			let height = f32(
				f32(f32(speed * sin(side.angleParameter)) * 0.3499999940395355) + f32(speed * 0.6499999761581421)
			);
			if (side.elapsedFrames < 90) {
				height = f32(height * sin(side.elapsedFrames));
			}
			side.animationParameter = height;
			if (this.id === EF.EF_POWER_OF_GAIA) {
				side.phaseParameter =
					side.phaseParameter + 1 < 360 ? side.phaseParameter + 1 : side.phaseParameter - 359;
				const blue = f32(f32(sin(side.phaseParameter) * 100) + side.effectParameter);
				side.SetColor(255, 255, (toInt(blue) << 16) >> 16);
			}
			const turn = new Matrix();
			turn.AppendYRotation(f32(f32(yaw / -180) * PI));
			++side.elapsedFrames;
			assignStruct(side.transform, turn);
		}
	}

	/** each side from the last one's edge to its own; the first of a square only sets the edge */
	Render() {
		for (const side of this.particles) {
			const angle = toInt(side.angle) % 360;
			const x = f32(side.scale * cos(angle));
			const z = f32(side.scale * sin(angle));
			const foot = { x, y: 0, z };
			const top = { x, y: -side.animationParameter, z };
			setCorner(side.vertices[1], top);
			setCorner(side.vertices[3], foot);
			if (side.columnIndex) {
				setCorner(side.vertices[0], this.previousEdge[1]);
				setCorner(side.vertices[2], this.previousEdge[0]);
			}
			this.previousEdge = [foot, top];
			if (side.columnIndex) {
				side.Render(0, 0, 1, 0, 1, 0, 1);
			}
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * The rotating lines (CRotateLineEffect; EF_ROTATE_LINE_GRAY 986, EF_ROTATE_LINE_BLUE 1000): four rings of
 * cloud11.tga, 21 segments each, 7 to 4 units out and 28 to 13 units up, leaning out at 80 to 100 degrees; each
 * ring's first segment leads the rest round 5 degrees a segment, opening to half a circle, brightening for 12 ticks,
 * then widening and, after 50, fading. Gray is darkened (50, 50, 50; blend 6), blue is (100, 100, 255) and 3 units
 * wider.
 */
export class RotateLine extends CEffect {
	constructor() {
		super(0);
		// the ring being walked: its lead segment's angle, spread, alpha and scale
		this.scale = 0;
		this.angle = 0;
		this.spread = 0;
		this.alpha = 0;
		this.started = false;
		this.previous = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.particles = [];
	}

	Open() {
		for (let ring = 0; ring < 4; ++ring) {
			const tilt = Math.max(rt.rand() % 21, 0) + 80;
			for (let i = 0; i < 21; ++i) {
				const segment = rt.CreateParticle(this.positionVector, 5);
				if (!segment) {
					continue;
				}
				segment.effectId = this.id;
				segment.columnIndex = i;
				segment.rowIndex = ring;
				segment.groupIndex = 1;
				segment.SetTexture('effect\\cloud11.tga');
				segment.angleParameter = 30;
				segment.angle = ring * 90;
				segment.alpha = 50;
				segment.phaseParameter = tilt;
				segment.scale = f32(7 - ring);
				segment.animationParameter = f32(28 - f32(ring * 5));
				segment.animationParameters[0] = 3;
				if (this.id === EF.EF_ROTATE_LINE_GRAY) {
					segment.SetColor(50, 50, 50);
					segment.destinationBlend = 6;
				} else if (this.id === EF.EF_ROTATE_LINE_BLUE) {
					segment.SetColor(100, 100, 255);
					segment.scale = f32(segment.scale + 3);
				}
				this.particles.push(segment);
			}
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** a segment's corners: its foot on the ring at its height, its top leaning out by its tilt */
	shape(segment) {
		const column = segment.columnIndex;
		const angle =
			segment.angleParameter === 360 && column === 20
				? toInt(segment.angle)
				: toInt(f32(Math.imul(toInt(f32(segment.angleParameter / 21)), column) + segment.angle)) % 360;
		const tilt = segment.phaseParameter;
		const foot = {
			x: f32(cos(angle) * segment.scale),
			y: -segment.animationParameter,
			z: f32(sin(angle) * segment.scale)
		};
		const top = {
			x: f32(foot.x + f32(cos(tilt) * cos(angle))),
			y: f32(f32(segment.animationParameters[0] - sin(tilt)) + foot.y),
			z: f32(foot.z + f32(cos(tilt) * sin(angle)))
		};
		setCorner(segment.vertices[3], foot);
		setCorner(segment.vertices[1], top);
		if (column !== 0) {
			setCorner(segment.vertices[0], this.previous[1]);
			setCorner(segment.vertices[2], this.previous[0]);
		}
		this.previous = [foot, top];
	}

	/** the lead segment (column 0) sets the ring's state; the rest follow it, each 5 degrees on */
	update(segment) {
		if (segment.columnIndex === 0) {
			this.angle = toInt(segment.angle);
			this.spread = segment.angleParameter;
			this.alpha = segment.alpha;
			this.scale = segment.scale;
			this.started = true;
		} else if (!this.started) {
			return;
		}
		this.angle += 5;
		segment.angle = this.angle % 360;
		this.spread = Math.min(this.spread + 3, 180);
		segment.angleParameter = this.spread;
		if (segment.elapsedFrames <= 12) {
			segment.alpha = ++this.alpha;
		} else {
			this.scale = f32(this.scale + 0.10000000149011612);
			segment.scale = this.scale;
			if (segment.elapsedFrames > 50) {
				this.alpha = Math.max(this.alpha - 1, 0);
				segment.alpha = this.alpha;
			}
		}
		this.shape(segment);
	}

	OnProcess() {
		for (const segment of this.particles) {
			segment.position.x = this.position[0];
			segment.position.y = this.position[1];
			segment.position.z = this.position[2];
			this.update(segment);
			++segment.elapsedFrames;
		}
	}

	Render() {
		for (const segment of this.particles) {
			const column = segment.columnIndex;
			segment.Render(0, 0, 1, f32((column - 1) / 21), f32(column / 21), 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** a texture coordinate held to 0 to 1 */
const unit = value => Math.min(Math.max(value, 0), 1);

/** v by the matrix's rotation and translation (x, then y, then z, then the translation, summed in that order) */
function transformPoint(v, m) {
	return {
		x: f32(f32(f32(f32(v.x * m[0]) + f32(v.y * m[3])) + f32(v.z * m[6])) + m[9]),
		y: f32(f32(f32(f32(v.x * m[1]) + f32(v.y * m[4])) + f32(v.z * m[7])) + m[10]),
		z: f32(f32(f32(f32(v.x * m[2]) + f32(v.y * m[5])) + f32(v.z * m[8])) + m[11])
	};
}

/**
 * Nova Explosing and Star Emperor's blasts (CStarEmperorEffect; EF_NOVAEXPLOSING 1202, EF_STAR_EMPEROR 1203): a
 * sphere of boom.tga (6 bands of 12 quads) growing to about 17 units and turning, and a flat ring of ten
 * ring_white.tga quads widening out to 13 units (12 wide); Nova grows over 30 ticks, fading in and out, Star
 * Emperor over 60, shrinking back in its second half, with two fire pillar sounds.
 */
export class StarEmperor extends CEffect {
	constructor() {
		super(0);
		this.sphere = [];
		this.rings = [];
	}

	Open() {
		this.effectLifetime = this.id !== EF.EF_STAR_EMPEROR ? 30 : 60;
		// the sphere: each quad's corners on a unit sphere, its band 30 degrees of pitch, its column 30 of yaw
		for (let row = 0; row < 6; ++row) {
			const top = f32(row * 0.1666666716337204);
			const bottom = f32((row + 1) * 0.1666666716337204);
			const topPitch = radians(f32(f32(row * 30) - rt.g_cameraYawOffset));
			const bottomPitch = radians(f32(f32((row + 1) * 30) - rt.g_cameraYawOffset));
			for (let column = 0; column < 12; ++column) {
				// the client does not check for an empty pool here; roBrowser skips the quad
				const quad = rt.CreateParticle(this.positionVector, 1);
				if (!quad) {
					continue;
				}
				quad.SetTexture('effect\\star_emperor\\boom.tga');
				const left = unit(f32(column * 0.0833333358168602));
				const right = unit(f32((column + 1) * 0.0833333358168602));
				const leftYaw = radians(f32(column * -30));
				const rightYaw = radians(f32((column + 1) * -30));
				const corners = [
					[left, unit(top), topPitch, leftYaw],
					[right, unit(top), topPitch, rightYaw],
					[left, unit(bottom), bottomPitch, leftYaw],
					[right, unit(bottom), bottomPitch, rightYaw]
				];
				corners.forEach(([u, v, pitch, yaw], i) => {
					const turn = new Matrix();
					turn.MakeXRotation(pitch);
					turn.AppendYRotation(yaw);
					const point = transformPoint({ x: 0, y: 0, z: -1 }, turn.values);
					Object.assign(quad.vertices[i], { u, v, x: point.x, y: point.y, z: point.z });
				});
				this.sphere.push(quad);
			}
		}
		// the ring: ten 36-degree pieces
		for (let i = 0; i < 10; ++i) {
			const piece = rt.CreateParticle(this.positionVector, 0x201);
			if (!piece) {
				continue;
			}
			piece.effectId = this.id;
			piece.columnIndex = i;
			piece.rowIndex = 0;
			piece.groupIndex = 1;
			piece.SetTexture('effect\\star_emperor\\ring_white.tga');
			piece.phaseParameter = 36;
			this.rings.push(piece);
		}
	}

	InitEvents() {
		if (this.id === EF.EF_STAR_EMPEROR) {
			this.AddEvent(0, 'effect\\wizard_fire_pillar_a.wav', 1, 0);
			this.AddEvent(0, 'effect\\wizard_fire_pillar_b.wav', 31, 0);
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** how far into the blast the quad is: its age, or for Star Emperor, how far from the middle */
	step(quad) {
		if (this.id !== EF.EF_STAR_EMPEROR) {
			return quad.elapsedFrames + 1;
		}
		const half = toInt(this.effectLifetime / 2);
		return half > quad.elapsedFrames ? half - quad.elapsedFrames : quad.elapsedFrames - half;
	}

	/** growing by rate a tick, slowing to a stop at the end of the effect's life */
	grown(step, rate) {
		const slowing = -f32(rate / this.effectLifetime);
		return f32(f32(f32(slowing * 0.5) * toInt(Math.imul(step + 1, step) / 2)) + f32(step * rate));
	}

	/** fading in and out: by quarters for Star Emperor, halves for Nova */
	fade(quad, step) {
		const life = this.effectLifetime;
		if (this.id === EF.EF_STAR_EMPEROR) {
			const quarter = toInt(life / 4);
			quad.alpha = Math.imul(quarter > step ? step : life - step, toInt(255 / quarter));
		} else {
			const half = toInt(life / 2);
			quad.alpha = Math.imul(half > quad.elapsedFrames ? step : life - step, toInt(255 / half));
		}
	}

	place(quad) {
		quad.position.x = this.position[0];
		quad.position.y = this.position[1];
		quad.position.z = this.position[2];
	}

	OnProcess() {
		for (const quad of this.sphere) {
			const step = this.step(quad);
			const size = this.grown(step, 1.149999976158142);
			const scale = new Matrix();
			scale.SetScale(size, size, size);
			const turn = new Matrix();
			turn.MakeYRotation(radians(f32(step * 3)));
			const result = new Matrix();
			result.Compose(scale, turn);
			assignStruct(quad.transform, result);
			this.fade(quad, step);
			this.place(quad);
			++quad.elapsedFrames;
		}
		for (const piece of this.rings) {
			const step = this.step(piece);
			const start = Math.imul(piece.phaseParameter, piece.columnIndex);
			const end = Math.imul(piece.columnIndex + 1, piece.phaseParameter);
			const outer = this.grown(step, 1.75);
			const inner = outer > 12 ? f32(outer - 12) : 0;
			const corners = [
				[start, outer],
				[end, outer],
				[start, inner],
				[end, inner]
			];
			corners.forEach(([angle, radius], i) => {
				const vertex = piece.vertices[i];
				vertex.x = f32(cos(angle) * radius);
				vertex.y = f32(sin(angle) * radius);
				vertex.z = 0;
			});
			const flat = new Matrix();
			flat.MakeXRotation(1.570796012878418);
			assignStruct(piece.transform, flat);
			this.fade(piece, step);
			this.place(piece);
			++piece.elapsedFrames;
		}
	}

	Render() {
		for (const quad of this.sphere) {
			const v = quad.vertices;
			quad.Render(0, v[0].v, v[3].v, v[0].u, v[3].u, 0, 1);
		}
		for (const piece of this.rings) {
			piece.Render(0, 0, 1, 0, 0.25, 0, 1);
		}
	}

	Close() {
		this.sphere.forEach(rt.FreeParticle);
		this.sphere.length = 0;
		this.rings.forEach(rt.FreeParticle);
		this.rings.length = 0;
	}
}

registerAllocator(EF.EF_WM_FRIGG_SONG, FriggSong);
registerAllocator(EF.EF_POWER_OF_GAIA, RectUp);
registerAllocator(EF.EF_ROTATE_LINE_GRAY, RotateLine);
registerAllocator(EF.EF_ROTATE_LINE_BLUE, RotateLine);
registerAllocator(EF.EF_NOVAEXPLOSING, StarEmperor);
registerAllocator(EF.EF_STAR_EMPEROR, StarEmperor);
