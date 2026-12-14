/**
 * Renderer/Effects/Client/SwirlSkillEffects.js
 *
 * Skill effects the client draws with its CEffect classes (EffectLists) out of rings of textured strips and
 * camera-facing quads (CParticle):
 * - the heals (CHealEffect; EF_ABSORBSPIRITS 253, EF_HEAL 312, EF_HEAL2 313, EF_HEAL3 320, EF_HEAL4 325,
 *   EF_HEAL_PURPLE 1113, EF_HEAL_CYAN 1143, EF_HEAL_YELLOW 1144): two rising rings of ring_white, ring_blue or
 *   alpha_down strips waving round the character, for some a leaning cone of two more, and pok1.tga sparks floating
 *   up out of it;
 * - the light spheres (CLightSphereEffect; EF_LIGHTSPHERE_SUN 1197, EF_LIGHTSPHERE_MOON 1198, EF_LIGHTSPHERE_STAR
 *   1199): a pulsing thunder_center.bmp ball 10 units up and 640 white02.bmp rays round it, shining for 500 ticks;
 * - Thunder Plasma Blast's hit (CJupitelThunderHit; EF_THUNDER_PLAZMA_BLAST 1200): a 7.5 unit flash cycling
 *   through five thunder textures, 5 units up, while its actor lives;
 * - the storm kicks (CStormKickEffect; EF_STORMKICK 435, EF_STORMKICK8 1223): a whirl of ten storm2.tga squares
 *   spiralling in round the character and two layers of four rings of cloud11.tga strips spreading out; the
 *   character spins with it.
 *
 * Written for roBrowser to draw what the official client draws (its HealEffect.cpp, LightSphereEffect.cpp,
 * MonsterSkillEffects.cpp and StormKickEffect.cpp), checked frame by frame against the reference port of those
 * classes (tests/renderer/SwirlSkillEffectsDiff.test.js). The numbers are single precision, rounded at each step,
 * with the client's sine and cosine tables, and random numbers come from the client's rand() in the client's order.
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

/** a random whole number below the range (the client's rand() is never negative) */
const random = range => rt.rand() % range;

function setCorner(vertex, point) {
	vertex.x = point.x;
	vertex.y = point.y;
	vertex.z = point.z;
}

/** a strip of a ring (columns 1 to 20, the 0th only starting the edge): its 21st of the texture */
function renderStrip(strip) {
	const part = strip.columnIndex;
	if (part > 0) {
		strip.Render(0, 0, 1, f32((part - 1) / 21), f32(part / 21), 0, 1);
	}
}

/** the camera's pitch, in the client's float radians */
const cameraPitch = () => radians(rt.g_modeMgr.GetGameMode().camera.camera.pitch);

/**
 * What a heal's kinds of columns are: texture, height (or 'random': 40 to 59 for both rows; 'stepped': 40, then 40
 * to 59), whether its rows start at a random angle, its scale (a row's step and the base), colour and life.
 */
const HEAL_COLUMNS = [
	['ring_white', 60, false, [0.4000000059604645, 4.599999904632568], [140, 210, 140], 60],
	['ring_white', 60, false, [0.4000000059604645, 4.599999904632568], [140, 210, 140], 40],
	['alpha_down', 90, false, [0.10000000149011612, 4.199999809265137], [140, 210, 140], 40],
	['alpha_down', 'random', true, null, [255, 255, 255], 30],
	['alpha_down', 'stepped', true, [0.20000000298023224, 4.599999904632568], [140, 210, 140], 60],
	['ring_blue', 60, false, [0.4000000059604645, 4.599999904632568], [100, 100, 255], 40],
	['ring_white', 60, false, [0.4000000059604645, 4.599999904632568], [115, 25, 115], 60],
	['alpha_down', 'stepped', true, [0.20000000298023224, 4.599999904632568], [0, 255, 255], 60],
	['alpha_down', 'stepped', true, [0.20000000298023224, 4.599999904632568], [255, 255, 0], 60]
];

/** the heal's cones by kind: texture, height, scale (step, base), tilt off 50 and 48 degrees, colour and life */
const HEAL_CONES = {
	0: ['ring_white', 12, [0.20000000298023224, 5], 0, [140, 210, 140], 60],
	1: ['ring_white', 18, [0.20000000298023224, 5], 0, [140, 210, 140], 40],
	2: ['alpha_down', 10, [0.10000000149011612, 5.300000190734863], -4, [140, 210, 140], 30],
	5: ['ring_blue', 18, [0.20000000298023224, 5], 0, [100, 100, 255], 40]
};

/** the sparks' kinds: their scale (a random step of up to 10 or 40 tenths, and the base), rise, colour if not white */
const HEAL_SPARKS = {
	0: [10, 2, 0.4000000059604645],
	1: [10, 2, 0.6000000238418579],
	2: [40, 0.4000000059604645, 0.4000000059604645],
	3: [10, 2, 0.4000000059604645],
	4: [10, 2, 0.30000001192092896],
	6: [10, 2, 0.4000000059604645],
	7: [10, 2, 0.4000000059604645, [0, 255, 255]],
	8: [10, 2, 0.4000000059604645, [255, 255, 0]]
};

/**
 * What each heal adds: its columns and cones on the first tick (and Heal4's second ones on the next), its sparks
 * every few ticks until a tick ([kind, last tick, every, on]).
 */
const HEAL_SPAWNS = {
	[EF.EF_HEAL]: { columns: [4], sparks: [[4, 50, 6, 0]] },
	[EF.EF_HEAL2]: { columns: [0], cones: [0], sparks: [[0, 50, 6, 0]] },
	[EF.EF_HEAL3]: { columns: [3], sparks: [[3, 25, 6, 0]] },
	[EF.EF_ABSORBSPIRITS]: { columns: [5], cones: [5] },
	[EF.EF_HEAL4]: {
		columns: [1],
		cones: [1],
		next: [2],
		sparks: [
			[1, 50, 6, 0],
			[2, 50, 9, 2]
		]
	},
	[EF.EF_HEAL_PURPLE]: { columns: [6], sparks: [[6, 50, 6, 0]] },
	[EF.EF_HEAL_CYAN]: { columns: [7], sparks: [[7, 50, 6, 0]] },
	[EF.EF_HEAL_YELLOW]: { columns: [8], sparks: [[8, 50, 6, 0]] }
};

/**
 * The heals (CHealEffect), 100 ticks: two rows of 21 strips round the character (the column), waving up and down
 * as they rise over the first 90 ticks, fading in to 180 over 16 ticks and out 2 a tick once their life is over;
 * for some a leaning cone of two rows more; and four pok1.tga sparks at a time drifting up, turning to the camera
 * (twinkling to pok3.tga on their way, but for EF_HEAL's).
 */
export class Heal extends CEffect {
	constructor() {
		super(0);
		this.columnEdge = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.coneEdge = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.columnLifetime = 0;
		this.coneLifetime = 0;
		this.spawnTick = 0;
		this.columnParticles = [];
		this.coneParticles = [];
		this.sparkParticles = [];
	}

	Open() {
		this.effectLifetime = 100;
	}

	InitEvents() {
		switch (this.id) {
			case EF.EF_HEAL:
			case EF.EF_HEAL2:
			case EF.EF_HEAL3:
			case EF.EF_HEAL4:
				this.AddEvent(0, '_heal_effect.wav', 0, 0);
				break;
			case EF.EF_ABSORBSPIRITS:
				this.AddEvent(0, 'effect\\\xc8\xed\xb1\xe2.wav', 0, 0);
				break;
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** a strip of a heal's ring, transparent at first */
	strip(segment, row) {
		const strip = rt.CreateParticle(this.positionVector, 5);
		if (strip) {
			strip.columnIndex = segment;
			strip.rowIndex = row;
			strip.effectId = this.id;
			strip.groupIndex = 1;
			strip.angleParameter = 360;
			strip.alpha = 0;
			strip.animationParameter = 0;
		}
		return strip;
	}

	addColumn(kind) {
		const [texture, height, randomAngle, scale, color, lifetime] = HEAL_COLUMNS[kind];
		const randomHeight = f32(random(20) + 40);
		for (let row = 0; row < 2; ++row) {
			const rowAngle = random(360);
			for (let segment = 0; segment < 21; ++segment) {
				const strip = this.strip(segment, row);
				if (!strip) {
					continue;
				}
				strip.phaseParameter = 90;
				strip.SetTexture(`effect\\${texture}.tga`);
				if (height === 'random') {
					strip.speedParameter = randomHeight;
				} else if (height === 'stepped') {
					strip.speedParameter = f32(random(20) * row + 40);
				} else {
					strip.speedParameter = height;
				}
				strip.angle = randomAngle ? rowAngle : row * 180;
				strip.scale = scale
					? f32(f32(row * scale[0]) + scale[1])
					: f32(f32(f32(random(100) * 0.004999999888241291) + 4.5) + f32(row * 0.20000000298023224));
				strip.SetColor(...color);
				this.columnLifetime = lifetime;
				strip.InitParticleQuad(strip.vertices);
				this.columnParticles.push(strip);
			}
		}
	}

	addCone(kind) {
		const [texture, height, scale, tilt, color, lifetime] = HEAL_CONES[kind];
		for (let row = 0; row < 2; ++row) {
			const rowAngle = random(360);
			for (let segment = 0; segment < 21; ++segment) {
				const strip = this.strip(segment, row);
				if (!strip) {
					continue;
				}
				strip.SetTexture(`effect\\${texture}.tga`);
				strip.angle = rowAngle;
				strip.speedParameter = height;
				strip.scale = f32(f32(row * scale[0]) + scale[1]);
				strip.phaseParameter = 50 - row * 2 + tilt;
				strip.SetColor(...color);
				this.coneLifetime = lifetime;
				strip.InitParticleQuad(strip.vertices);
				this.coneParticles.push(strip);
			}
		}
	}

	addSparks(kind) {
		const [step, base, rise, color] = HEAL_SPARKS[kind];
		for (let index = 0; index < 4; ++index) {
			const spark = rt.CreateParticle(this.positionVector, 5);
			if (!spark) {
				continue;
			}
			spark.effectId = this.id;
			spark.columnIndex = index;
			spark.rowIndex = 0;
			spark.groupIndex = 1;
			spark.SetTexture('effect\\pok1.tga');
			spark.alpha = 0;
			spark.angle = 0;
			spark.angleParameter = 0;
			const driftZ = random(13);
			const driftX = random(13);
			spark.offsetX = driftX - 6;
			spark.offsetY = 0;
			spark.offsetZ = driftZ - 6;
			spark.SetColor(220, 250, 220);
			spark.InitParticleQuad(spark.vertices);
			this.sparkParticles.push(spark);
			spark.scale = f32(f32(random(step) * 0.10000000149011612) + base);
			spark.animationParameter = f32(f32(random(40) * 0.009999999776482582) + rise);
			if (color) {
				spark.SetColor(...color);
			}
		}
	}

	spawn() {
		const spawns = HEAL_SPAWNS[this.id];
		const tick = this.spawnTick;
		if (spawns) {
			if (tick === 0) {
				spawns.columns.forEach(kind => this.addColumn(kind));
				(spawns.cones || []).forEach(kind => this.addCone(kind));
			}
			if (tick === 1 && spawns.next) {
				this.addColumn(spawns.next[0]);
				this.addCone(spawns.next[0]);
			}
			for (const [kind, last, every, on] of spawns.sparks || []) {
				if (tick <= last && tick % every === on) {
					this.addSparks(kind);
				}
			}
		}
		++this.spawnTick;
	}

	/**
	 * a strip's alpha and corners: its height waves (the wave's step through the sine table given), grows with the
	 * sine of its age to 90 ticks; its foot on the ring (scale out), its top leaning out by its tilt
	 */
	shape(strip, lifetime, wave, edge) {
		const age = strip.elapsedFrames;
		if (lifetime < 0 || lifetime > age) {
			if (age < 16) {
				strip.alpha = Math.min(strip.alpha + 5, 180);
			}
		} else {
			strip.alpha = Math.max(strip.alpha - 2, 0);
		}
		const segment = strip.columnIndex;
		let height = f32(f32(f32(strip.speedParameter * 0.25) * sin(wave)) + f32(strip.speedParameter * 0.75));
		if (age <= 90) {
			height = f32(height * sin(age));
		}
		height = Math.max(height, 0);
		const angle = toInt(f32(Math.imul(toInt(f32(strip.angleParameter / 20)), segment) + strip.angle)) % 360;
		const tilt = strip.phaseParameter;
		const reach = f32(height * cos(tilt));
		const foot = { x: f32(strip.scale * cos(angle)), y: 0, z: f32(strip.scale * sin(angle)) };
		const top = {
			x: f32(foot.x + f32(reach * cos(angle))),
			y: f32(0 - f32(height * sin(tilt))),
			z: f32(foot.z + f32(reach * sin(angle)))
		};
		setCorner(strip.vertices[3], foot);
		setCorner(strip.vertices[1], top);
		if (segment !== 0) {
			setCorner(strip.vertices[0], edge[1]);
			setCorner(strip.vertices[2], edge[0]);
		}
		edge[0] = foot;
		edge[1] = top;
	}

	/** a spark: turning, fading in then out, rising; its square faced to the camera round its drift */
	spark(spark) {
		spark.angleParameter += spark.angleParameter - 5 >= 0 ? -5 : 355;
		let alpha = spark.alpha;
		const age = spark.elapsedFrames;
		if (age <= 10) {
			alpha += 15;
		} else if (this.id !== EF.EF_HEAL) {
			const segment = spark.columnIndex;
			const twinkle = (5 - segment) * 7 === age || 36 - segment * 7 === age;
			spark.SetTexture(twinkle ? 'effect\\pok3.tga' : 'effect\\pok1.tga');
		}
		spark.alpha = Math.max(alpha - 3, 0);
		spark.offsetY = f32(spark.offsetY - spark.animationParameter);
		if (rt.g_modeMgr.GetGameMode().MapName() === 'ecl_fild01.rsw' && spark.alpha > 100) {
			spark.alpha = 100;
		}
		// its corners round the drift, turned by its angle, then to the camera (pitch about x, then yaw about y)
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		const yaw = 360 - toInt(camera.yaw);
		const pitch = (450 - toInt(camera.pitch)) % 360;
		const corners = [];
		for (let i = 0; i < 4; ++i) {
			const at = (spark.angleParameter + i * 90) % 360;
			const x = f32(spark.scale * cos(at));
			const z = f32(spark.scale * sin(at));
			const pitchedZ = f32(f32(z * cos(pitch)) - f32(0 * sin(pitch)));
			const pitchedY = f32(f32(0 * cos(pitch)) + f32(z * sin(pitch)));
			corners.push({
				x: f32(spark.offsetX + f32(f32(x * cos(yaw)) - f32(pitchedZ * sin(yaw)))),
				y: f32(spark.offsetY + pitchedY),
				z: f32(spark.offsetZ + f32(f32(pitchedZ * cos(yaw)) + f32(x * sin(yaw))))
			});
		}
		setCorner(spark.vertices[0], corners[3]);
		setCorner(spark.vertices[1], corners[0]);
		setCorner(spark.vertices[2], corners[2]);
		setCorner(spark.vertices[3], corners[1]);
	}

	follow(quad) {
		quad.position.x = this.position[0];
		quad.position.y = this.position[1];
		quad.position.z = this.position[2];
	}

	OnProcess() {
		this.spawn();
		for (const strip of this.columnParticles) {
			this.follow(strip);
			const wave = ((4 - strip.rowIndex) * strip.elapsedFrames + strip.columnIndex * 34) % 360;
			this.shape(strip, this.columnLifetime, wave, this.columnEdge);
			++strip.elapsedFrames;
		}
		for (const strip of this.coneParticles) {
			this.follow(strip);
			const wave = ((strip.columnIndex * 17 + strip.elapsedFrames) * 2) % 360;
			this.shape(strip, this.coneLifetime, wave, this.coneEdge);
			++strip.elapsedFrames;
		}
		for (const spark of this.sparkParticles) {
			this.follow(spark);
			this.spark(spark);
			++spark.elapsedFrames;
		}
	}

	Render() {
		this.columnParticles.forEach(renderStrip);
		this.coneParticles.forEach(renderStrip);
		for (const spark of this.sparkParticles) {
			spark.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		for (const list of [this.columnParticles, this.coneParticles, this.sparkParticles]) {
			list.forEach(rt.FreeParticle);
			list.length = 0;
		}
	}
}

/** the light spheres' colours by id: the ball's, and the rays' two (either at random) */
const SPHERE_COLORS = {
	[EF.EF_LIGHTSPHERE_SUN]: [
		[0xff, 0x7c, 0x80],
		[0xff, 0x7c, 0x80],
		[0xff, 0x4a, 0x4e]
	],
	[EF.EF_LIGHTSPHERE_MOON]: [
		[0xff, 0xff, 0x37],
		[0xff, 0xff, 0x9b],
		[0xff, 0xff, 0x37]
	],
	[EF.EF_LIGHTSPHERE_STAR]: [
		[0x3b, 0xcc, 0xff],
		[0x3b, 0xcc, 0xff],
		[0x6d, 0x9a, 0xff]
	]
};
const SPHERE_DEFAULT_RAYS = [null, [0x69, 0x69, 0xff], [0x37, 0x37, 0xff]];

/**
 * The light spheres (CLightSphereEffect): four thunder_center.bmp balls (3.5 units, 10 up) pulsing 5% bigger and
 * smaller, fading in a step a tick for 300 ticks and out after; and 640 thin white02.bmp rays (alpha 40) from the
 * ball's middle, each at its own random angle and pitch, two crossed sets, growing 2% a tick to 10 units and
 * waving in and out, fading from tick 500. It lasts while any of them shows.
 */
export class LightSphere extends CEffect {
	constructor() {
		super(0);
		this.spheres = [];
		this.rays = [];
	}

	Open() {
		const colors = SPHERE_COLORS[this.id] || SPHERE_DEFAULT_RAYS;
		for (let index = 0; index < 4; ++index) {
			const ball = rt.CreateParticle(this.positionVector, 5);
			if (!ball) {
				continue;
			}
			ball.SetTexture('effect\\thunder_center.bmp');
			ball.effectId = this.id;
			ball.columnIndex = index;
			ball.rowIndex = 0;
			ball.groupIndex = 1;
			ball.scale = 3.5;
			ball.alpha = 1;
			ball.animationParameter = -10;
			ball.animationParameters[0] = 0;
			if (colors[0]) {
				ball.SetColor(...colors[0]);
			}
			ball.InitParticleQuad(ball.vertices);
			this.spheres.push(ball);
		}
		for (let crossed = 0; crossed < 2; ++crossed) {
			for (let row = 0; row < 4; ++row) {
				for (let column = 0; column < 80; ++column) {
					const ray = rt.CreateParticle(this.positionVector, 5);
					if (!ray) {
						continue;
					}
					ray.SetTexture('effect\\white02.bmp');
					ray.effectId = this.id;
					ray.columnIndex = column;
					ray.rowIndex = row;
					ray.groupIndex = 1;
					ray.alpha = 40;
					ray.scale = 1;
					ray.phaseParameter = random(360);
					ray.angle = random(360);
					ray.angleParameter = random(360);
					ray.animationParameter = 10;
					ray.animationParameters[0] = crossed;
					ray.SetColor(...colors[1 + random(2)]);
					ray.InitParticleQuad(ray.vertices);
					this.rays.push(ray);
				}
			}
		}
	}

	IsAlive() {
		return this.spheres.some(ball => ball.alpha > 0) || this.rays.some(ray => ray.alpha > 0);
	}

	OnProcess() {
		for (const ball of this.spheres) {
			ball.position.x = this.position[0];
			ball.position.y = this.position[1];
			ball.position.z = this.position[2];
			ball.alpha = ball.elapsedFrames < 300 ? Math.min(ball.alpha + 1, 255) : Math.max(ball.alpha - 1, 0);
			const spin = (toInt(ball.animationParameters[0]) + 2) % 360;
			ball.animationParameters[0] = spin;
			const scale = f32(f32(f32(ball.scale * sin(spin)) * 0.05000000074505806) + ball.scale);
			// pitched to the camera, scaled by its pulse, lifted to its height
			const rotation = new Matrix();
			rotation.MakeXRotation(cameraPitch());
			const scaling = new Matrix();
			scaling.SetScale(scale, scale, 1);
			const billboard = new Matrix();
			billboard.Compose(scaling, rotation);
			const lift = new Matrix();
			lift.MakeTranslate(0, ball.animationParameter, 0);
			const transform = new Matrix();
			transform.Compose(billboard, lift);
			assignStruct(ball.transform, transform);
			++ball.elapsedFrames;
		}
		for (const ray of this.rays) {
			ray.position.x = this.position[0];
			ray.position.y = this.position[1];
			ray.position.z = this.position[2];
			if (ray.scale < 10) {
				ray.scale = f32(ray.scale * 1.0199999809265137);
			}
			if (ray.elapsedFrames > 500) {
				ray.alpha = Math.max(ray.alpha - 1, 0);
			}
			const phase = (ray.angleParameter + 1 + random(2)) % 360;
			ray.angleParameter = phase;
			// from its tip (its length waving with its phase, at its pitch and angle) to a unit-wide base at the middle
			const pitch = ray.phaseParameter;
			const length = f32(f32(ray.scale * sin(phase)) + ray.scale);
			const yaw = toInt(ray.angle);
			const flat = f32(length * cos(pitch));
			const tip = {
				x: f32(flat * cos(yaw)),
				y: f32(f32(length * sin(pitch)) - ray.animationParameter),
				z: f32(flat * sin(yaw))
			};
			const base = -ray.animationParameter;
			const across = ray.animationParameters[0] === 0;
			setCorner(ray.vertices[0], tip);
			setCorner(ray.vertices[1], tip);
			setCorner(ray.vertices[2], across ? { x: -0.5, y: base, z: 0 } : { x: 0, y: base, z: -0.5 });
			setCorner(ray.vertices[3], across ? { x: 0.5, y: base, z: 0 } : { x: 0, y: base, z: 0.5 });
			++ray.elapsedFrames;
		}
	}

	Render() {
		for (const quad of [...this.spheres, ...this.rays]) {
			quad.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.spheres.forEach(rt.FreeParticle);
		this.spheres.length = 0;
		this.rays.forEach(rt.FreeParticle);
		this.rays.length = 0;
	}
}

/** the hit's textures by id (Jupitel Thunder's hit, Thunder Plasma Blast's; Jupitel Thunder level 2's) */
const PLASMA_HIT = [
	'thunder_plazma_blast_a',
	'thunder_plazma_blast_b',
	'thunder_ball_d',
	'thunder_ball_e',
	'thunder_ball_f'
];
const THUNDER_HITS = {
	[EF.EF_YUFITELHIT]: PLASMA_HIT,
	[EF.EF_THUNDER_PLAZMA_BLAST]: PLASMA_HIT,
	[EF.EF_YUFITEL2]: ['twirl_soft', 'thunder_ball_b', 'twirl_soft', 'thunder_ball_c', 'twirl_soft']
};

/**
 * Thunder Plasma Blast's hit (CJupitelThunderHit): after 10 ticks, a 7.5 unit flash 5 units up, facing the camera's
 * pitch, a texture a tick through thunder_plazma_blast_a and _b and thunder_ball_d to _f, for as long as its actor
 * is there. Under the other ids, a spark (thunder_pang.bmp, or pokjuk_d.bmp) growing 2.5 units a tick for 10 ticks
 * then waiting 10, too, for 250 ticks. The client's pool is not checked: both are always made.
 */
export class JupitelThunderHit extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.hitEmitters = [];
		this.textures = [];
		this.effectLifetime = 250;
	}

	Open() {
		if (this.id !== EF.EF_THUNDER_PLAZMA_BLAST) {
			const spark = rt.CreateParticle(this.positionVector, 0x203);
			spark.SetTexture(this.id === EF.EF_YUFITEL2 ? 'effect\\pokjuk_d.bmp' : 'effect\\thunder_pang.bmp');
			spark.speedParameter = 2.5;
			this.emitters.push(spark);
		}
		this.textures.push(...(THUNDER_HITS[this.id] || []).map(name => `effect\\${name}.bmp`));
		const hit = rt.CreateParticle(this.positionVector, 0x203);
		hit.elapsedFrames = -10;
		hit.scale = 7.5;
		hit.animationState = 0;
		hit.SetTexture('effect\\thunder_plazma_blast_a.bmp');
		this.hitEmitters.push(hit);
	}

	IsAlive() {
		if (this.id !== EF.EF_THUNDER_PLAZMA_BLAST) {
			return this.actor === 0 || !this.IsFinished();
		}
		return this.ActorExists();
	}

	/** facing the camera's pitch at its scale, 5 units up */
	face(quad, scale) {
		const rotation = new Matrix();
		rotation.MakeXRotation(cameraPitch());
		const scaling = new Matrix();
		scaling.SetScale(scale, scale, 1);
		const transform = new Matrix();
		transform.Compose(scaling, rotation);
		assignStruct(quad.transform, transform);
		quad.position.x = this.position[0];
		quad.position.y = f32(this.position[1] - 5);
		quad.position.z = this.position[2];
	}

	OnProcess() {
		for (const spark of this.emitters) {
			if (++spark.elapsedFrames < 0) {
				continue;
			}
			if (spark.elapsedFrames === 10) {
				spark.elapsedFrames = -10;
			} else {
				const scale = f32(spark.elapsedFrames * spark.speedParameter);
				this.face(spark, scale);
				spark.scale = scale;
			}
		}
		for (const hit of this.hitEmitters) {
			if (++hit.elapsedFrames < 0) {
				continue;
			}
			const index = hit.animationState + 1 < this.textures.length ? hit.animationState + 1 : 0;
			hit.SetTexture(this.textures[index]);
			hit.animationState = index;
			this.face(hit, hit.scale);
		}
	}

	Render() {
		for (const quad of [...this.emitters, ...this.hitEmitters]) {
			if (quad.elapsedFrames >= 0) {
				quad.Render(0, 0, 1, 0, 1, 0, 1);
			}
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
		this.hitEmitters.forEach(rt.FreeParticle);
		this.hitEmitters.length = 0;
	}
}

/** the storm kicks' storm colours by id (EF_STORMKICK6's by layer) */
const STORM_COLORS = {
	[EF.EF_STORMKICK]: [50, 50, 255],
	[EF.EF_STORMKICK1]: [164, 136, 55],
	[EF.EF_STORMKICK2]: [255, 255, 255],
	[EF.EF_STORMKICK3]: [130, 130, 255],
	[EF.EF_STORMKICK7]: [155, 255, 155],
	[EF.EF_STORMKICK8]: [255, 255, 50]
};

/** how long each lasts, and how the character turns with it (degrees a tick, until a tick) */
const STORM_LIFETIMES = {
	[EF.EF_STORMKICK]: 100,
	[EF.EF_STORMKICK1]: 100,
	[EF.EF_STORMKICK2]: 100,
	[EF.EF_STORMKICK3]: 100,
	[EF.EF_STORMKICK6]: 100,
	[EF.EF_STORMKICK7]: 1000,
	[EF.EF_STORMKICK8]: 60
};
const STORM_TURNS = {
	[EF.EF_STORMKICK]: [30, 47],
	[EF.EF_STORMKICK8]: [30, 47],
	[EF.EF_STORMKICK1]: [14, 50]
};

/**
 * The storm kicks (CStormKickEffect): ten storm2.tga squares (but for EF_STORMKICK8) in a whirl, each lower ring
 * 45 degrees on and tighter, turning 3 to 5 degrees a tick (fading in 40 ticks, out after 60); and two layers of
 * four rings of 21 cloud11.tga strips, 90 degrees apart, turning 5 degrees a tick and opening out, fading in and
 * out, growing after 12 ticks. EF_STORMKICK and EF_STORMKICK8 spin the character 30 degrees a tick for 48 ticks.
 */
export class StormKick extends CEffect {
	constructor() {
		super(0);
		this.lastPoints = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.storms = [];
		this.clouds = [];
	}

	Open() {
		switch (this.id) {
			case EF.EF_STORMKICK6:
				this.createStorms(0);
				this.createStorms(1);
				this.createClouds(0);
				this.createClouds(1);
				break;
			case EF.EF_STORMKICK:
			case EF.EF_STORMKICK1:
			case EF.EF_STORMKICK2:
			case EF.EF_STORMKICK3:
			case EF.EF_STORMKICK7:
				this.createStorms(0);
				this.createClouds(0);
				this.createClouds(1);
				break;
			case EF.EF_STORMKICK8:
				this.createClouds(0);
				this.createClouds(1);
				break;
		}
		if (STORM_LIFETIMES[this.id]) {
			this.effectLifetime = STORM_LIFETIMES[this.id];
		}
	}

	InitEvents() {
		switch (this.id) {
			case EF.EF_STORMKICK:
				this.AddEvent(0, 'effect\\T_\xc8\xb8\xbf\xc0\xb8\xae\xc2\xf7\xb1\xe2.wav', 5, 0);
				break;
			case EF.EF_STORMKICK2:
				this.AddEvent(0, 'ice_titan_attack.wav', 5, 0);
				break;
			case EF.EF_STORMKICK6:
				this.AddEvent(0, 'effect\\REVERBERATION.wav', 0, 0);
				break;
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** the whirl's squares: each one's corners set once, from its ring down and in (it turns by its transform) */
	createStorms(layer) {
		for (let index = 0; index < 10; ++index) {
			const storm = rt.CreateParticle(this.positionVector, 5);
			if (!storm) {
				continue;
			}
			storm.SetTexture('effect\\storm2.tga');
			storm.effectId = this.id;
			storm.columnIndex = index;
			storm.rowIndex = 0;
			storm.groupIndex = 1;
			storm.speedParameter = 40;
			storm.alpha = 0;
			storm.angle = random(360);
			storm.scale = 2;
			storm.animationParameter = 50;
			storm.animationParameters[0] = 5;
			storm.animationParameters[1] = layer;
			if (this.id === EF.EF_STORMKICK6) {
				storm.SetColor(...(layer === 0 ? [255, 255, 255] : [255, 55, 55]));
			} else if (STORM_COLORS[this.id]) {
				storm.SetColor(...STORM_COLORS[this.id]);
			}
			storm.InitParticleQuad(storm.vertices);
			this.storms.push(storm);
			const height = f32(f32(index * storm.animationParameters[0]) - storm.animationParameter);
			let radius = storm.speedParameter;
			for (let step = 1; step <= index; ++step) {
				radius = f32(radius - f32(f32(2.200000047683716 - f32(step * 0.20000000298023224)) * storm.scale));
			}
			const start = toInt(f32(index * 45 + storm.angle)) % 360;
			const corners = [1, 2, 3, 4].map(quarter => {
				const at = (start + quarter * 90) % 360;
				return { x: f32(radius * cos(at)), y: f32(height - 1), z: f32(radius * sin(at)) };
			});
			setCorner(storm.vertices[0], corners[2]);
			setCorner(storm.vertices[1], corners[1]);
			setCorner(storm.vertices[2], corners[3]);
			setCorner(storm.vertices[3], corners[0]);
		}
	}

	/** the clouds' rings: from 48 (or 28) units below, 14 (or 6) units out, each ring lower and tighter */
	createClouds(layer) {
		for (let ring = 0; ring < 4; ++ring) {
			for (let segment = 0; segment < 21; ++segment) {
				const cloud = rt.CreateParticle(this.positionVector, 5);
				if (!cloud) {
					continue;
				}
				cloud.SetTexture('effect\\cloud11.tga');
				cloud.effectId = this.id;
				cloud.columnIndex = segment;
				cloud.rowIndex = ring;
				cloud.groupIndex = 1;
				cloud.alpha = 0;
				cloud.angleParameter = 30;
				cloud.angle = ring * 90;
				cloud.phaseParameter = random(21) + 80;
				cloud.animationParameter = 1;
				const small = this.id === EF.EF_STORMKICK8;
				const depth = layer === 0 ? (small ? 28 : 48) : small ? 18 : 28;
				cloud.speedParameter = f32(depth - f32(ring * 5));
				cloud.scale = layer === 0 ? f32((small ? 10 : 14) - f32(ring * 2)) : (small ? 5 : 6) - ring;
				cloud.InitParticleQuad(cloud.vertices);
				this.clouds.push(cloud);
			}
		}
	}

	advanceStorm(storm) {
		let alpha = storm.alpha;
		if (storm.elapsedFrames > 60 && this.id !== EF.EF_STORMKICK7) {
			alpha = Math.max(alpha - 1, 0);
		}
		if (storm.elapsedFrames <= 40) {
			++alpha;
		}
		storm.alpha = alpha;
		storm.angle = toInt(f32(storm.angle - (random(3) + 3))) % 360;
		const turn = new Matrix();
		turn.MakeYRotation(radians(storm.angle));
		assignStruct(storm.transform, turn);
	}

	advanceCloud(cloud) {
		const turned = toInt(f32(cloud.angle + 5)) % 360;
		const spread = Math.min(cloud.angleParameter + 3, 180);
		cloud.angleParameter = spread;
		const age = cloud.elapsedFrames;
		cloud.angle = turned;
		if (this.id === EF.EF_STORMKICK8) {
			cloud.alpha = age > 30 ? Math.max(cloud.alpha - 3, 0) : cloud.alpha + 3;
		} else if (age > 50) {
			cloud.alpha = Math.max(cloud.alpha - 1, 0);
		} else if (age < 12) {
			++cloud.alpha;
		}
		if (age > 12) {
			cloud.scale = f32(cloud.scale + 0.10000000149011612);
		}
		// from the ring (scale out, speed down) out along its tilt
		const segment = cloud.columnIndex;
		const angle = toInt(f32(Math.imul(toInt(f32(spread / 20)), segment) + turned)) % 360;
		const tilt = cloud.phaseParameter;
		const horizontal = f32(cloud.animationParameter * cos(tilt));
		const inner = { x: f32(cos(angle) * cloud.scale), y: -cloud.speedParameter, z: f32(sin(angle) * cloud.scale) };
		const outer = {
			x: f32(inner.x + f32(horizontal * cos(angle))),
			y: f32(inner.y - f32(cloud.animationParameter * sin(tilt))),
			z: f32(f32(horizontal * sin(angle)) + inner.z)
		};
		setCorner(cloud.vertices[3], inner);
		setCorner(cloud.vertices[1], outer);
		if (segment !== 0) {
			setCorner(cloud.vertices[0], this.lastPoints[1]);
			setCorner(cloud.vertices[2], this.lastPoints[0]);
		}
		this.lastPoints = [inner, outer];
	}

	OnProcess() {
		for (const storm of this.storms) {
			storm.position.x = this.position[0];
			storm.position.y = this.position[1];
			storm.position.z = this.position[2];
			this.advanceStorm(storm);
			++storm.elapsedFrames;
		}
		for (const cloud of this.clouds) {
			cloud.position.x = this.position[0];
			cloud.position.y = this.position[1];
			cloud.position.z = this.position[2];
			this.advanceCloud(cloud);
			++cloud.elapsedFrames;
		}
		// the character spins with it
		const actor = rt.FindRenderObject(this.actor);
		const turn = STORM_TURNS[this.id];
		if (actor && turn && this.frame <= turn[1]) {
			const angle = f32(actor.render.angle + turn[0]);
			actor.render.angle = angle > 360 ? f32(angle - 360) : angle;
		}
	}

	Render() {
		for (const storm of this.storms) {
			switch (this.id) {
				case EF.EF_STORMKICK1:
				case EF.EF_STORMKICK2:
				case EF.EF_STORMKICK3:
				case EF.EF_STORMKICK7:
					storm.destinationBlend = 6;
					storm.Render(0, 0, 1, 0, 1, 0, 1);
					break;
				case EF.EF_STORMKICK6:
					if (storm.animationParameters[1] === 0) {
						// the lower layer a third as bright
						const alpha = storm.alpha;
						storm.destinationBlend = 6;
						storm.alpha = toInt(alpha / 3);
						storm.Render(0, 0, 1, 0, 1, 0, 1);
						storm.alpha = alpha;
					} else {
						storm.destinationBlend = 2;
						storm.Render(0, 0, 1, 0, 1, 0, 1);
					}
					break;
				default:
					storm.destinationBlend = 2;
					storm.Render(0, 0, 1, 0, 1, 0, 1);
					break;
			}
		}
		this.clouds.forEach(renderStrip);
	}

	Close() {
		this.storms.forEach(rt.FreeParticle);
		this.storms.length = 0;
		this.clouds.forEach(rt.FreeParticle);
		this.clouds.length = 0;
	}
}

for (const id of [
	EF.EF_ABSORBSPIRITS,
	EF.EF_HEAL,
	EF.EF_HEAL2,
	EF.EF_HEAL3,
	EF.EF_HEAL4,
	EF.EF_HEAL_PURPLE,
	EF.EF_HEAL_CYAN,
	EF.EF_HEAL_YELLOW
]) {
	registerAllocator(id, Heal);
}
for (const id of [EF.EF_LIGHTSPHERE_SUN, EF.EF_LIGHTSPHERE_MOON, EF.EF_LIGHTSPHERE_STAR]) {
	registerAllocator(id, LightSphere);
}
registerAllocator(EF.EF_THUNDER_PLAZMA_BLAST, JupitelThunderHit);
registerAllocator(EF.EF_STORMKICK, StormKick);
registerAllocator(EF.EF_STORMKICK8, StormKick);
