/**
 * Renderer/Effects/Client/MaxLevelAura.js
 *
 * The auras of a character at the maximum level, which the client draws with its CEffect classes (EffectLists):
 * - level 99 (EF_LEVEL99, 200): two pulsing sparkles flat on the ground and three tilted rings of 21 blue strips,
 *   turning; with its two kinds of rising orbs, EF_LEVEL99_ORB1 (976: 16 blue lights) and EF_LEVEL99_ORB2 (977: 16
 *   frozen circles);
 * - levels 150, 160, 185 and the fourth jobs (EF_LEVEL150 978, EF_LEVEL160 1022, EF_LEVEL185 1226, EF_LEVEL4TH
 *   2275): two rings of rising bubble strips, each in four bands, and two pairs of shock waves facing the camera;
 *   with their pulses, the _SUB ids (979, 1023, 1227, 2276): four rings of two shock waves swelling up the body.
 * Each id has its colour.
 *
 * Written for roBrowser to draw what the official client draws (its Level99Effect.cpp, Level99Orb1Effect.cpp,
 * Level99Orb2Effect.cpp and Level150Effect.cpp), checked frame by frame against the reference port of those classes
 * (tests/renderer/MaxLevelAuraDiff.test.js) and against captures of the client (tests/db/ClientEffectCapture.test.js:
 * c200, c976 to c979, c1022, c1023, c1226, c1227, c2275, c2276).
 *
 * The particles are the client's (CParticle, from ClientEffect.js' pools: the order they are made in is the order
 * they are drawn in); the numbers are single precision, rounded at each step, with the client's sine and cosine
 * tables, and random numbers come from the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, makeArray, makeStruct, toInt } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** the particles' flags: 13 (most), 5 (the blue lights) */
const FLAGS = 13;
const LIGHT_FLAGS = 5;
/** a strip of a ring is one 21st of its texture */
const STRIPS = 21;

/** the client's sine and cosine tables, by whole degree (g_angleTables) */
function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}
function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** degrees to radians, as the client rounds them */
function radians(degrees) {
	return f(f(degrees / 180) * PI);
}

/** the client's Random (rand() % range, 0 for a range of 0) */
function random(range) {
	if (range === 0) {
		return 0;
	}
	return Math.max(rt.rand() % range, 0);
}

/** a whole-texture quad, as CParticle::Render draws one */
function renderWhole(particle) {
	particle.Render(0, 0, 1, 0, 1, 0, 1);
}

/** a strip of a ring's texture (a ParticleQuad), drawn with its own corners */
function renderStrip(particle, left, right) {
	const quad = makeStruct('ParticleQuad');
	Object.assign(quad, { billboard: false, unused: false, depth: true, top: 0, bottom: 1, left, right });
	particle.Render(quad);
}

/** CreateParticle, at the effect, with its ids */
function createParticle(effect, flags, column, row, group) {
	const particle = rt.CreateParticle(effect.positionVector, flags);
	if (particle) {
		particle.effectId = effect.id;
		particle.columnIndex = column;
		particle.rowIndex = row;
		particle.groupIndex = group;
	}
	return particle;
}

/** each particle of the lists follows the effect, is moved, and counts a frame */
function follow(effect, particles, move) {
	for (const particle of particles) {
		particle.position.x = effect.position[0];
		particle.position.y = effect.position[1];
		particle.position.z = effect.position[2];
		move(particle);
		++particle.elapsedFrames;
	}
}

/**
 * The strip a ring segment draws: from where the segment before it ended (its inner and outer points, kept in
 * last) to its own, around the ring's centre at its angle, leaning out by the ring's tilt
 *
 * @param {object} particle the segment (columnIndex: its place in the ring)
 * @param {object} inner its inner point (x, y, z)
 * @param {object} outer its outer point
 * @param {Array<object>} last the inner and outer points of the segment before
 */
function setStrip(particle, inner, outer, last) {
	const vertices = particle.vertices;
	Object.assign(vertices[3], inner);
	Object.assign(vertices[1], outer);
	if (particle.columnIndex !== 0) {
		Object.assign(vertices[0], { x: last[1].x, y: last[1].y, z: last[1].z });
		Object.assign(vertices[2], { x: last[0].x, y: last[0].y, z: last[0].z });
	}
	Object.assign(last[0], inner);
	Object.assign(last[1], outer);
}

/** EF_LEVEL99: the level 99 aura's sparkles and rings */
export class Level99Aura extends CEffect {
	constructor() {
		super(EF.EF_LEVEL99);
		/** the points the last ring segment ended on */
		this.previousRingPoints = makeArray(2, () => makeStruct('EffectPoint'));
		this.sparkles = [];
		this.sprites = [];
	}

	Open() {
		// two sparkles, 22 degrees apart and half a pulse apart
		for (let index = 0; index < 2; ++index) {
			const particle = rt.CreateParticle(this.positionVector, FLAGS);
			if (particle) {
				particle.SetTexture('effect\\pikapika2.bmp');
				Object.assign(particle, { effectId: this.id, columnIndex: index, rowIndex: 0, groupIndex: 1 });
				particle.alpha = 200;
				particle.angle = index * 22;
				particle.phaseParameter = index * 180;
				particle.scale = 9;
				particle.InitParticleQuad(particle.vertices);
				this.sparkles.push(particle);
			}
		}
		// three rings of 22 segments: tilted 55, 50 and 45 degrees, each a quarter turn on from the one before,
		// narrower and wider
		for (let row = 0, start = 0, tilt = 55; tilt > 40; ++row, start += 90, tilt -= 5) {
			for (let segment = 0; segment <= STRIPS; ++segment) {
				const particle = rt.CreateParticle(this.positionVector, FLAGS);
				if (!particle) {
					continue;
				}
				particle.SetTexture('effect\\ring_blue.tga');
				Object.assign(particle, { effectId: this.id, columnIndex: segment, rowIndex: row, groupIndex: 3 });
				particle.alpha = 120;
				particle.SetColor(100, 100, 255);
				particle.angle = start;
				particle.angleParameter = 315;
				particle.speedParameter = f(15 - f(row * 2));
				particle.scale = f(f(row * 0.20000000298023224) + 3.9000000953674316);
				particle.phaseParameter = tilt;
				particle.animationParameter = 0;
				particle.InitParticleQuad(particle.vertices);
				this.sprites.push(particle);
				this.placeRingSegment(particle);
			}
		}
	}

	/** a ring segment's strip: its radius swells along the ring (a sine over 9 degrees a segment) */
	placeRingSegment(particle) {
		const index = particle.columnIndex;
		const radius = f(sine(index * 9) * particle.speedParameter);
		const angle = toInt(f(Math.imul(toInt(f(particle.angleParameter / 20)), index) + particle.angle)) % 360;
		const tilt = particle.phaseParameter;
		const spread = f(radius * cosine(tilt));
		const inner = { x: f(particle.scale * cosine(angle)), y: 0, z: f(particle.scale * sine(angle)) };
		const outer = {
			x: f(inner.x + f(spread * cosine(angle))),
			y: f(0 - f(radius * sine(tilt))),
			z: f(f(spread * sine(angle)) + inner.z)
		};
		setStrip(particle, inner, outer, this.previousRingPoints);
	}

	OnProcess() {
		follow(this, this.sparkles, particle => {
			// a sparkle lies flat, turned by its angle, and pulses: 10% of its size up and down, 3 degrees a tick
			const rotation = new Matrix();
			rotation.MakeZRotation(radians(particle.angle));
			rotation.AppendXRotation(1.570796012878418);
			let phase = particle.phaseParameter + 3;
			if (phase >= 360) {
				phase -= 360;
			}
			particle.phaseParameter = phase;
			const size = f(f(f(sine(phase) + 1) * f(particle.scale * 0.10000000149011612)) + particle.scale);
			const scale = new Matrix();
			scale.SetScale(size, size, 1);
			const result = new Matrix();
			result.Compose(scale, rotation);
			particle.transform.copy(result);
		});
		follow(this, this.sprites, particle => {
			// a ring turns 3 degrees a tick, and its row's number more
			const degrees = toInt(f(f(particle.rowIndex + particle.angle) + 3));
			particle.angle = degrees;
			const rotation = new Matrix();
			rotation.MakeYRotation(radians(degrees));
			particle.transform.copy(rotation);
		});
	}

	Render() {
		this.sparkles.forEach(renderWhole);
		for (const particle of this.sprites) {
			// the first segment only starts the ring
			const strip = particle.columnIndex;
			if (strip > 0) {
				renderStrip(particle, f((strip - 1) / STRIPS), f(strip / STRIPS));
			}
		}
	}

	SetColor(red, green, blue) {
		for (const particle of [...this.sparkles, ...this.sprites]) {
			particle.SetColor(red, green, blue);
		}
	}

	SetParticleTexture(name) {
		for (const particle of [...this.sparkles, ...this.sprites]) {
			particle.SetTexture(name);
		}
	}

	Close() {
		for (const list of [this.sparkles, this.sprites]) {
			list.forEach(rt.FreeParticle);
			list.length = 0;
		}
	}
}

/**
 * The level 99 aura's orbs: 16 of them, each rising from a random height under the character (0 to 99 units),
 * wandering, fading below 20 units and starting again below 30
 */
const ORBS = {
	// EF_LEVEL99_ORB1: blue lights, facing the camera
	[EF.EF_LEVEL99_ORB1]: {
		texture: 'effect\\whitelight.tga',
		flags: LIGHT_FLAGS,
		scale: 1.7999999523162842,
		color: [80, 80, 255],
		flipped: false,
		keepsList: false
	},
	// EF_LEVEL99_ORB2: frozen circles, upside down
	[EF.EF_LEVEL99_ORB2]: {
		texture: 'effect\\freezing_circle.bmp',
		flags: FLAGS,
		scale: 0.550000011920929,
		color: null,
		flipped: true,
		// its Close frees its particles but keeps them listed
		keepsList: true
	}
};

/** EF_LEVEL99_ORB1, EF_LEVEL99_ORB2 */
export class Level99Orbs extends CEffect {
	constructor() {
		super(0);
		/** each orb's offset from the character */
		this.offsets = makeArray(16, () => makeStruct('EffectPoint'));
		this.particles = [];
	}

	get kind() {
		return ORBS[this.id];
	}

	Open() {
		const kind = this.kind;
		for (let row = 0; row < 4; ++row) {
			for (let column = 0; column < 4; ++column) {
				const particle = rt.CreateParticle(this.positionVector, kind.flags);
				if (!particle) {
					continue;
				}
				particle.SetTexture(kind.texture);
				Object.assign(particle, { effectId: this.id, columnIndex: column, rowIndex: row, groupIndex: 2 });
				particle.speedParameter = 0.15000000596046448;
				particle.scale = kind.scale;
				if (kind.color) {
					particle.SetColor(...kind.color);
				}
				particle.alpha = 0;
				Object.assign(this.offsets[row * 4 + column], { x: 0, y: random(100), z: 0 });
				this.wander(particle);
				this.particles.push(particle);
			}
		}
	}

	/** four random directions: where its two headings are, and where they turn to */
	wander(particle) {
		for (let i = 0; i < 4; ++i) {
			particle.animationValues[i] = random(360);
		}
	}

	OnProcess() {
		const pitch = rt.g_modeMgr.GetGameMode().camera.camera.pitch;
		follow(this, this.particles, particle => {
			const offset = this.offsets[particle.columnIndex + particle.rowIndex * 4];
			const speed = particle.speedParameter;
			if (offset.y < 0) {
				if (offset.y < -30) {
					// high enough: it starts again, unseen
					Object.assign(offset, { x: 0, y: random(100), z: 0 });
					this.wander(particle);
					particle.alpha = 0;
				} else {
					// each heading turns toward its target, 3 degrees up or 2 down a tick, and picks another there
					for (let i = 0; i < 2; ++i) {
						const current = toInt(particle.animationValues[i]);
						const delta = toInt(particle.animationValues[i + 2]) - current;
						particle.animationValues[i] = current + (delta > 0 ? 3 : -2);
						if (Math.abs(delta) < 3) {
							particle.animationValues[i + 2] = delta > 0 ? random(current) : 359 - random(current);
						}
					}
					offset.x = f(offset.x + f(speed * sine(toInt(particle.animationValues[0]))));
					offset.z = f(offset.z + f(speed * sine(toInt(particle.animationValues[1]))));
					if (offset.y < -20) {
						particle.alpha = Math.max(particle.alpha - 4, 0);
					} else if (particle.alpha !== 255) {
						particle.alpha = 255;
					}
				}
			}
			offset.y = f(offset.y - speed);
			// facing the camera's pitch (upside down first, for the circles), sized, at its offset
			const rotation = new Matrix();
			if (this.kind.flipped) {
				rotation.MakeXRotation(PI);
				rotation.AppendXRotation(radians(pitch));
			} else {
				rotation.MakeXRotation(radians(pitch));
			}
			const translation = new Matrix();
			translation.MakeTranslate(offset.x, offset.y, offset.z);
			const scale = new Matrix();
			scale.SetScale(particle.scale, particle.scale, 1);
			const scaled = new Matrix();
			scaled.Compose(scale, rotation);
			const result = new Matrix();
			result.Compose(scaled, translation);
			particle.transform.copy(result);
		});
	}

	Render() {
		// each orb twice, for its glow
		for (const particle of this.particles) {
			renderWhole(particle);
			renderWhole(particle);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		if (!this.kind.keepsList) {
			this.particles.length = 0;
		}
	}
}

/** each id's colours: the bubbles, the wide shock waves (emp shock), the narrow ones (cir0002) */
const LEVEL150_COLORS = {
	[EF.EF_LEVEL150]: { bubbles: [100, 100, 255], wide: [105, 105, 255], narrow: [35, 35, 255] },
	[EF.EF_LEVEL160]: { bubbles: [255, 255, 100], wide: [255, 255, 105], narrow: [255, 255, 35] },
	[EF.EF_LEVEL185]: { bubbles: [255, 155, 155], wide: [255, 155, 155], narrow: [255, 55, 55] },
	[EF.EF_LEVEL4TH]: { bubbles: [255, 155, 0], wide: [255, 155, 0], narrow: [255, 155, 0] }
};

/** a bubble strip's texture: one of the 27 frames of the bubbles */
function bubbleTexture(frame) {
	return `effect\\W_bubble${String(frame).padStart(2, '0')}.tga`;
}

/** EF_LEVEL150, EF_LEVEL160, EF_LEVEL185, EF_LEVEL4TH: the bubbles and shock waves */
export class Level150Aura extends CEffect {
	constructor() {
		super(0);
		/** the points the last bubble segment ended on */
		this.lastPoints = makeArray(2, () => makeStruct('EffectPoint'));
		this.bubbles = [];
		this.shocks = [];
	}

	Open() {
		this.addBubbles(45);
		this.addBubbles(25);
		this.addShocks(false);
		this.addShocks(true);
	}

	/** a ring of bubble strips in four bands, the inner ones brighter (alpha from 135 over the offset down to 0) */
	addBubbles(alphaOffset) {
		const colors = LEVEL150_COLORS[this.id];
		for (let ring = 0; ring < 4; ++ring) {
			for (let segment = 0; segment <= STRIPS; ++segment) {
				const particle = rt.CreateParticle(this.positionVector, FLAGS);
				if (!particle) {
					continue;
				}
				particle.SetTexture(bubbleTexture(segment + 1));
				Object.assign(particle, { effectId: this.id, rowIndex: ring, columnIndex: segment, groupIndex: 4 });
				particle.alpha = alphaOffset + (3 - ring) * 45;
				if (colors) {
					particle.SetColor(...colors.bubbles);
				}
				particle.angle = ((ring + 2) * 90) % 360;
				particle.angleParameter = 360;
				particle.speedParameter = f(30 - ring);
				particle.scale = 3.5;
				particle.phaseParameter = 80;
				particle.animationParameter = 0;
				particle.elapsedFrames = 0;
				this.placeBubbleSegment(particle);
				this.bubbles.push(particle);
			}
		}
	}

	/** a bubble segment's strip, 5 units up: its radius swells by 15% along the ring */
	placeBubbleSegment(particle) {
		const index = particle.columnIndex;
		const speed = particle.speedParameter;
		const radius = f(f(f(speed * sine(index * 9)) * 0.15000000596046448) + speed);
		const direction = toInt(f(Math.imul(toInt(f(particle.angleParameter / 20)), index) + particle.angle)) % 360;
		const tilt = particle.phaseParameter;
		const spread = f(radius * cosine(tilt));
		const inner = { x: f(cosine(direction) * particle.scale), y: 5, z: f(sine(direction) * particle.scale) };
		const outer = {
			x: f(inner.x + f(spread * cosine(direction))),
			y: f(5 - f(radius * sine(tilt))),
			z: f(inner.z + f(spread * sine(direction)))
		};
		setStrip(particle, inner, outer, this.lastPoints);
	}

	/** two shock waves half a pulse apart: the narrow (cir0002, 18 across) or the wide (emp shock, 11) */
	addShocks(narrow) {
		const colors = LEVEL150_COLORS[this.id];
		for (let index = 0; index < 2; ++index) {
			const particle = createParticle(this, FLAGS, index, 0, 1);
			if (!particle) {
				continue;
			}
			particle.phaseParameter = index * 180;
			particle.alpha = 200;
			particle.animationParameter = -1;
			particle.elapsedFrames = 0;
			particle.SetTexture(narrow ? 'effect\\cir0002.tga' : 'effect\\emp shock.tga');
			particle.animationParameters[0] = narrow ? 18 : 11;
			this.shocks.push(particle);
			if (colors) {
				particle.SetColor(...(narrow ? colors.narrow : colors.wide));
			}
		}
	}

	OnProcess() {
		const yaw = toInt(rt.g_modeMgr.GetGameMode().camera.camera.yaw);
		follow(this, this.bubbles, particle => {
			// a strip rises (its tilt falls a degree a tick) and grows, fading in; past full size it fades out and
			// starts again lower
			let tilt = particle.phaseParameter - 1;
			let scale = f(particle.scale + 0.07000000029802322);
			let alpha = particle.alpha;
			if (tilt < 10) {
				tilt = 10;
				alpha = 0;
			}
			if (scale >= 3.5) {
				alpha -= 3;
				if (alpha <= 0) {
					tilt = 74;
					scale = 2.869999885559082;
				}
				alpha = Math.max(0, alpha);
			} else {
				alpha += 10;
			}
			particle.alpha = alpha;
			particle.scale = scale;
			particle.phaseParameter = tilt;
			// its height against the one it was built with (tilt 80)
			const radius = particle.speedParameter;
			const built = f(f(f(radius * sine(particle.columnIndex * 9)) * 0.15000000596046448) + radius);
			const transform = new Matrix();
			transform.SetScale(f(scale * 0.5), f(f(radius * sine(tilt)) / built), f(scale * 0.5));
			particle.transform.copy(transform);
		});
		follow(this, this.shocks, particle => {
			// a shock wave stands up, turned 23 degrees from the other, against the camera's yaw, and pulses
			let tilt = particle.phaseParameter + 3;
			if (tilt >= 360) {
				tilt -= 360;
			}
			particle.phaseParameter = tilt;
			const size = particle.animationParameters[0];
			const scale = f(f(f(f(size * 0.10000000149011612) * sine(tilt)) + 1) + f(size * 0.800000011920929));
			const rotation = new Matrix();
			rotation.MakeXRotation(radians(90));
			rotation.AppendYRotation(f(f(radians(particle.columnIndex * 23) - radians(160)) - radians(yaw)));
			const scaling = new Matrix();
			scaling.SetScale(scale, scale, 1);
			const result = new Matrix();
			result.Compose(scaling, rotation);
			particle.transform.copy(result);
		});
	}

	Render() {
		for (const particle of this.bubbles) {
			// the first segment only starts the ring; the bubbles play their 27 frames
			const segment = particle.columnIndex;
			if (segment > 0) {
				particle.SetTexture(bubbleTexture((particle.elapsedFrames % 27) + 1));
				renderStrip(particle, f(segment / STRIPS), f((segment + 1) / STRIPS));
			}
		}
		this.shocks.forEach(renderWhole);
	}

	/** CLevel150Effect::IsFourthJobEffect */
	IsFourthJobEffect() {
		return this.id === EF.EF_LEVEL4TH;
	}

	SetColor(red, green, blue) {
		for (const particle of [...this.bubbles, ...this.shocks]) {
			particle.SetColor(red, green, blue);
		}
	}

	SetDestinationBlend(blend) {
		if (blend !== -1) {
			for (const particle of [...this.bubbles, ...this.shocks]) {
				particle.destinationBlend = blend;
			}
		}
	}

	Close() {
		for (const list of [this.bubbles, this.shocks]) {
			list.forEach(rt.FreeParticle);
			list.length = 0;
		}
	}
}

/** each _SUB id's colours, by ring */
const PULSE_COLORS = {
	[EF.EF_LEVEL150_SUB]: [
		[105, 105, 255],
		[5, 5, 255],
		[55, 55, 255],
		[155, 155, 255]
	],
	[EF.EF_LEVEL160_SUB]: [
		[255, 255, 105],
		[255, 255, 5],
		[255, 255, 55],
		[255, 255, 155]
	],
	[EF.EF_LEVEL185_SUB]: [
		[255, 105, 105],
		[255, 5, 5],
		[255, 55, 55],
		[255, 155, 155]
	],
	[EF.EF_LEVEL4TH_SUB]: Array.from({ length: 4 }, () => [255, 155, 0])
};

/** EF_LEVEL150_SUB, EF_LEVEL160_SUB, EF_LEVEL185_SUB, EF_LEVEL4TH_SUB: the pulses */
export class Level150Pulses extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	/** four rings of two shock waves, each ring starting 20 ticks after the one before */
	Open() {
		const colors = PULSE_COLORS[this.id];
		for (let ring = 0; ring < 4; ++ring) {
			for (let index = 0; index < 2; ++index) {
				const particle = rt.CreateParticle(this.positionVector, FLAGS);
				if (!particle) {
					continue;
				}
				particle.SetTexture('effect\\emp shock.tga');
				particle.angle = random(360);
				particle.alpha = 200;
				// its size, and how high it is
				particle.animationParameter = 10;
				particle.animationParameters[0] = 10;
				Object.assign(particle, { effectId: this.id, columnIndex: index, rowIndex: ring, groupIndex: 1 });
				particle.elapsedFrames = -20 * ring;
				this.particles.push(particle);
				if (colors) {
					particle.SetColor(...colors[ring]);
				}
			}
		}
	}

	OnProcess() {
		const yaw = toInt(rt.g_modeMgr.GetGameMode().camera.camera.yaw);
		follow(this, this.particles, particle => {
			if (particle.elapsedFrames <= 0) {
				return;
			}
			// it swells by 2% a tick; past 20 it fades by 3, and once gone starts again at 10, turned anew
			let size = f(particle.animationParameter * 1.02);
			if (size > 20) {
				let alpha = particle.alpha - 3;
				if (alpha <= 0) {
					alpha = 200;
					size = 10;
					particle.angle = random(360);
				}
				particle.alpha = alpha;
			}
			particle.animationParameter = size;
			// lying flat, turned by its angle against the camera's yaw, at its height
			const rotation = new Matrix();
			rotation.MakeYRotation(f(radians(toInt(particle.angle)) - radians(yaw)));
			const scaling = new Matrix();
			scaling.SetScale(f(size * 0.5), f(size * 0.5), 1);
			const translate = new Matrix();
			translate.MakeTranslate(0, -particle.animationParameters[0], 0);
			const first = new Matrix();
			first.Compose(scaling, rotation);
			const result = new Matrix();
			result.Compose(first, translate);
			particle.transform.copy(result);
		});
	}

	Render() {
		this.particles.forEach(renderWhole);
	}

	SetColor(red, green, blue) {
		for (const particle of this.particles) {
			particle.SetColor(red, green, blue);
		}
	}

	SetDestinationBlend(blend) {
		if (blend !== -1) {
			for (const particle of this.particles) {
				particle.destinationBlend = blend;
			}
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

registerAllocator(EF.EF_LEVEL99, Level99Aura);
registerAllocator(EF.EF_LEVEL99_ORB1, Level99Orbs);
registerAllocator(EF.EF_LEVEL99_ORB2, Level99Orbs);
for (const id of [EF.EF_LEVEL150, EF.EF_LEVEL160, EF.EF_LEVEL185, EF.EF_LEVEL4TH]) {
	registerAllocator(id, Level150Aura);
}
for (const id of [EF.EF_LEVEL150_SUB, EF.EF_LEVEL160_SUB, EF.EF_LEVEL185_SUB, EF.EF_LEVEL4TH_SUB]) {
	registerAllocator(id, Level150Pulses);
}
