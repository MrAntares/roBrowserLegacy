/**
 * Renderer/Effects/Client/ThrowAndGroundEffects.js
 *
 * Effects the client draws with its CEffect classes (EffectLists) out of textured quads (CParticle): things thrown
 * at a target, and what stays on the ground:
 * - the thrown items (CThrowItemEffect; EF_THROWITEM 298, EF_THROWITEM2 299, EF_THROWITEM3 308, EF_THROWITEM4 539,
 *   EF_THROWITEM5 541, EF_THROWITEM6 600, EF_THROWITEM7 to EF_THROWITEM10 613-616, EF_THROWITEM11 914,
 *   EF_THROWITEM4_1 980, EF_THROW_HAPPOKUNAI 981, EF_THROW_MULTIPLE_COIN 982, EF_THROW_BAKURETSU 983, EF_KAIHOU
 *   989): bottles, stones, kunai, coins and charms flying in an arc from the thrower to the target, spinning, with
 *   fading copies trailing them;
 * - the random option glows (CRandomOptEffect; EF_RANDOMOPT_SILVER 1187, EF_RANDOMOPT_BLUE 1188,
 *   EF_RANDOMOPT_ORANGE 1191): three turning rings of alpha_down.tga strips round an item on the ground;
 * - the new Cloud Kill (CNewCloudKillEffect; EF_NEW_CLOUD_KILL 1196): a turning circle on the ground, a hundred
 *   puffs of cloud rising off it, smoke and mist billowing and a lightning cloud flashing above;
 * - the footprints (CFootprintEffect; EF_FOOTPRINT 2411): the footprint images the hotkey script gives, left and
 *   right, laid on the ground at every stride of the character, fading.
 *
 * Written for roBrowser to draw what the official client draws (its ThrowEffects.cpp and MonsterSkillEffects.cpp),
 * checked frame by frame against the reference port of those classes
 * (tests/renderer/ThrowAndGroundEffectsDiff.test.js). The numbers are single precision, rounded at each step, with
 * the client's sine and cosine tables, and random numbers come from the client's rand() in the client's order.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt, toInt16, toUint16 } from '../RagEffect/CppRuntime.js';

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

/** the camera's pitch, in the client's float radians */
const cameraPitch = () => radians(rt.g_modeMgr.GetGameMode().camera.camera.pitch);

function setCorner(vertex, point) {
	vertex.x = point.x;
	vertex.y = point.y;
	vertex.z = point.z;
}

/** the item images' folder (유저인터페이스\item\) */
const ITEM = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\';

/** what each thrown item looks like: its image and how it starts (see ThrowItem.dress) */
const THROWN = {
	[EF.EF_THROWITEM]: ['bottle', `${ITEM}\xba\xf3\xba\xb4.bmp`],
	[EF.EF_THROWITEM2]: ['potion', `${ITEM}\xba\xf3\xc6\xf7\xbc\xc7\xba\xb4.bmp`],
	[EF.EF_THROWITEM3]: ['stone', `${ITEM}\xb5\xb9.bmp`],
	[EF.EF_THROWITEM4]: ['flame', `${ITEM}\xc8\xad\xbf\xb0\xba\xb4.bmp`, 5],
	[EF.EF_THROWITEM5]: ['potion', `${ITEM}\xb9\xf6\xbc\xad\xc5\xa9\xc6\xf7\xbc\xc7.bmp`],
	[EF.EF_THROWITEM6]: ['spin', `${ITEM}\xba\xa3\xb3\xd1\xb3\xaa\xc0\xcc\xc7\xc1.bmp`],
	[EF.EF_THROWITEM7]: ['spin', `${ITEM}\xbc\xf6\xb8\xae\xb0\xcb.bmp`],
	[EF.EF_THROWITEM8]: ['spin', `${ITEM}\xc4\xed\xb3\xaa\xc0\xcc_\xb5\xb6.bmp`],
	[EF.EF_THROWITEM9]: ['spin', `${ITEM}\xc7\xb3\xb8\xb6_\xbf\xad\xc8\xad.bmp`],
	[EF.EF_THROWITEM10]: ['spin', 'effect\\coin_a.bmp'],
	[EF.EF_THROWITEM11]: ['potion', `${ITEM}\xc6\xf8\xc5\xba\xb9\xf6\xbc\xb8\xc6\xf7\xc0\xda.bmp`],
	[EF.EF_THROWITEM4_1]: ['flame', `${ITEM}\xbf\xb0\xbb\xea\xba\xb4.bmp`, 10],
	[EF.EF_THROW_BAKURETSU]: ['kunai', `${ITEM}\xc4\xed\xb3\xaa\xc0\xcc_\xc8\xad.bmp`],
	[EF.EF_THROW_HAPPOKUNAI]: ['kunai'],
	[EF.EF_THROW_MULTIPLE_COIN]: ['coin'],
	[EF.EF_KAIHOU]: ['charm']
};

/** the potions' colours by the effect's argument (1 to 6) */
const POTION_COLORS = [
	null,
	[255, 135, 135],
	[255, 205, 135],
	[255, 255, 135],
	[255, 255, 255],
	[135, 135, 255],
	[255, 255, 255]
];

/** the charms' images by the thrower's kind of charm (1 to 4) */
const CHARMS = [
	null,
	'effect\\WaterOrb.bmp',
	'effect\\StoneOrb.bmp',
	'effect\\FireOrb.bmp',
	'effect\\LightningOrb.bmp'
];

/**
 * The thrown items (CThrowItemEffect): from the thrower (or 8 units off) to the target, each thrown thing (eight
 * kunai fanned round for Happo Kunai, ten coins, or one per charm) flies at its speed with an arc (30 units high
 * for bottles and potions, 10 for stones and coins, 1 for the rest), turning 45 degrees a tick, its trail of three
 * copies a tick behind and fainter; once there it fades 20 a tick. Happo Kunai spins the thrower as well.
 */
export class ThrowItem extends CEffect {
	constructor() {
		super(0);
		this.travelFrames = 0;
		this.launchDelay = 0;
		this.projectileCount = 1;
		this.trailCount = 4;
		this.heightDelta = 0;
		this.arcHeight = 0;
		this.trailAlpha = 0;
		this.trailRotation = 0;
		this.trail = { x: 0, y: 0, z: 0 };
		this.particles = [];
	}

	Open() {
		switch (this.id) {
			case EF.EF_THROW_HAPPOKUNAI:
				this.projectileCount = 8;
				break;
			case EF.EF_THROW_MULTIPLE_COIN:
				this.projectileCount = 10;
				break;
			case EF.EF_KAIHOU: {
				const owner = rt.FindRenderObject(this.actor);
				if (owner) {
					this.projectileCount = owner.charmCount;
					this.trailCount = 1;
				}
				break;
			}
		}
		for (let row = 0; row < this.projectileCount; ++row) {
			for (let column = 0; column < this.trailCount; ++column) {
				const item = rt.CreateParticle(this.positionVector, 5);
				if (!item) {
					continue;
				}
				item.effectId = this.id;
				item.columnIndex = column;
				item.rowIndex = row;
				item.groupIndex = 1;
				this.dress(item);
				this.aim(item);
				this.particles.push(item);
			}
		}
	}

	/** where it starts: at the target, so far up */
	start(item, lift) {
		item.offsetX = this.position[0];
		item.offsetY = f32(this.position[1] - lift);
		item.offsetZ = this.position[2];
	}

	/** its look, speed, arc and life (and the thrower's place for a kunai thrown by no one) */
	dress(item) {
		const [kind, texture, delay] = THROWN[this.id] || [];
		if (delay) {
			this.launchDelay = delay;
		}
		if (texture) {
			item.SetTexture(texture);
		}
		switch (kind) {
			case 'bottle':
			case 'potion':
			case 'flame': {
				this.effectLifetime = 300;
				this.arcHeight = kind === 'flame' ? 1 : 30;
				this.aim(item);
				item.scale = 1.5;
				if (kind !== 'potion') {
					item.SetColor(...(kind === 'bottle' ? [135, 255, 135] : [255, 255, 255]));
				}
				item.angle = 0;
				item.speedParameter = f32(item.animationParameter / 25);
				item.alpha = 255;
				this.start(item, 8);
				const argument = this.effectArgument === -1 ? 1 : this.effectArgument;
				if (kind !== 'potion' || argument !== 6) {
					item.destinationBlend = 6;
				}
				if (kind === 'potion' && POTION_COLORS[argument]) {
					item.SetColor(...POTION_COLORS[argument]);
				}
				break;
			}
			case 'stone':
				this.effectLifetime = 300;
				this.arcHeight = 10;
				item.scale = 1;
				item.SetColor(255, 255, 255);
				item.angle = 0;
				item.speedParameter = 2;
				item.alpha = 255;
				this.start(item, 8);
				item.destinationBlend = 6;
				break;
			case 'spin':
				this.effectLifetime = 200;
				this.arcHeight = 1;
				item.scale = 2;
				item.SetColor(255, 200, 255);
				item.angle = 330;
				item.speedParameter = 3;
				item.alpha = 255;
				this.start(item, 8);
				item.destinationBlend = 6;
				break;
			case 'kunai':
				this.effectLifetime = 200;
				this.arcHeight = 1;
				item.SetTexture(`${ITEM}\xc4\xed\xb3\xaa\xc0\xcc_\xb5\xb6.bmp`);
				item.scale = 3;
				item.SetColor(255, 200, 255);
				item.angle = 330;
				item.speedParameter = 1.5;
				item.alpha = 255;
				this.start(item, 8);
				item.destinationBlend = 6;
				if (this.sourceActor === 0) {
					this.sourcePosition[0] = f32(this.position[0] - 8);
					this.sourcePosition[1] = this.position[1];
					this.sourcePosition[2] = this.position[2];
				}
				break;
			case 'coin':
				this.effectLifetime = 200;
				this.arcHeight = 10;
				item.SetTexture('effect\\coin_a.bmp');
				item.scale = 2.5;
				item.SetColor(255, 200, 0);
				item.angle = 330;
				item.speedParameter = 2;
				item.alpha = 255;
				item.destinationBlend = 6;
				this.start(item, 8);
				break;
			case 'charm': {
				const owner = rt.FindRenderObject(this.actor);
				if (owner) {
					if (CHARMS[owner.charmType]) {
						item.SetTexture(CHARMS[owner.charmType]);
					}
					this.effectLifetime = 200;
					item.scale = 2;
					item.angle = 330;
					item.speedParameter = 1.5;
					item.alpha = 255;
					this.start(item, 15);
				}
				break;
			}
		}
	}

	/**
	 * InitTrajectory: its heading (fanned out round the circle for Happo Kunai) and distance to the thrower, and
	 * the ticks it takes there at its speed
	 */
	aim(item) {
		const deltaX = f32(this.sourcePosition[0] - this.position[0]);
		const deltaZ = f32(this.sourcePosition[2] - this.position[2]);
		this.heightDelta = f32(this.sourcePosition[1] - this.position[1]);
		const heading = toUint16(toInt(rt.DirectionAngle(deltaX, deltaZ)));
		const fan =
			this.id === EF.EF_THROW_HAPPOKUNAI
				? toUint16(Math.imul(toInt16(toInt(360 / this.projectileCount)), toInt16(item.rowIndex)))
				: 0;
		item.phaseParameter = toInt16(heading + fan) % 360;
		const distance = f32(Math.sqrt(f32(f32(deltaZ * deltaZ) + f32(deltaX * deltaX))));
		item.animationParameter = distance;
		for (let step = 0; step < 100; ++step) {
			if (f32(step * item.speedParameter) > distance) {
				this.travelFrames = step;
				return;
			}
		}
	}

	InitEvents() {
		switch (this.id) {
			case EF.EF_THROWITEM7:
			case EF.EF_THROWITEM8:
			case EF.EF_THROWITEM9:
			case EF.EF_THROWITEM10:
				this.AddEvent(0, 'effect\\\xb4\xd1\xc0\xda_\xb4\xf8\xc1\xf6\xb1\xe2.wav', 0, 0);
				break;
			case EF.EF_THROWITEM:
				this.AddEvent(0, '_heal_effect.wav', 0, 0);
				break;
			case EF.EF_THROWITEM11:
				this.AddEvent(0, 'effect\\G\xbd\xba\xc6\xf7\xbe\xee\xc0\xcd\xbd\xba\xc7\xc3\xb7\xce\xc1\xaf.wav', 0, 0);
				break;
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	OnProcess() {
		for (const item of this.particles) {
			item.position.x = this.position[0];
			item.position.y = this.position[1];
			item.position.z = this.position[2];
			if (this.launchDelay <= this.frame) {
				this.fly(item);
			}
			++item.elapsedFrames;
		}
	}

	/** a tick of its flight: the thing itself turns and moves on; a trail copy takes the place the one before had */
	fly(item) {
		if (item.columnIndex === 0) {
			item.angle = toInt(f32(item.angle + 45)) % 360;
		} else {
			this.trailAlpha -= item.columnIndex !== 1 ? 25 : 150;
			item.alpha = this.trailAlpha;
			item.offsetX = this.trail.x;
			item.offsetY = this.trail.y;
			item.offsetZ = this.trail.z;
			item.angle = this.trailRotation;
		}
		const progress = f32(this.frame / this.travelFrames);
		let height = 0;
		if (progress > 1.0499999523162842) {
			item.alpha = Math.max(item.alpha - 20, 0);
		} else {
			const heading = item.phaseParameter;
			const rise = f32(f32(item.speedParameter / item.animationParameter) * this.heightDelta);
			item.offsetX = f32(f32(item.speedParameter * cos(heading)) + item.offsetX);
			item.offsetY = f32(rise + item.offsetY);
			item.offsetZ = f32(f32(item.speedParameter * sin(heading)) + item.offsetZ);
			height = f32(sin(-toInt(f32(progress * -180))) * this.arcHeight);
		}
		this.trail = { x: item.offsetX, y: item.offsetY, z: item.offsetZ };
		this.trailRotation = item.angle;
		this.trailAlpha = item.alpha;
		if (item.alpha <= 0) {
			return;
		}
		// facing the camera's pitch, turned by its angle, scaled, at its place up its arc
		const view = new Matrix();
		view.MakeXRotation(cameraPitch());
		view.AppendYRotation(radians(item.angle));
		const scale = new Matrix();
		scale.SetScale(item.scale, item.scale, 1);
		const place = new Matrix();
		place.MakeTranslate(item.offsetX, f32(item.offsetY - height), item.offsetZ);
		const turned = new Matrix();
		turned.Compose(scale, view);
		const transform = new Matrix();
		transform.Compose(turned, place);
		assignStruct(item.transform, transform);
		if (this.id === EF.EF_THROW_HAPPOKUNAI && item.rowIndex === 0 && item.columnIndex === 0) {
			const thrower = rt.FindRenderObject(this.actor);
			if (thrower !== null) {
				thrower.render.angle = toInt(f32(thrower.render.angle + 45)) % 360;
			}
		}
	}

	Render() {
		for (const item of this.particles) {
			item.Render(1, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** the random option glows' colours by id (and the drop glows', which share the class) */
const OPTION_COLORS = {
	[EF.EF_DROPITEM_PINK]: [255, 200, 255],
	[EF.EF_RANDOMOPT_SILVER]: [192, 192, 192],
	[EF.EF_RANDOMOPT_BLUE]: [0, 100, 150],
	[EF.EF_DROPITEM_YELLOW]: [255, 255, 128],
	[EF.EF_DROPITEM_PURPLE]: [128, 0, 255],
	[EF.EF_RANDOMOPT_ORANGE]: [255, 128, 0]
};

/**
 * The random option glows (CRandomOptEffect): three rings of 22 alpha_down.tga strips round an item on the ground
 * (alpha 50, 40 and 30, starting 120 degrees apart), each a wave of strips rising to 100, 90 and 80 units and
 * leaning out, turning 3, 4 and 5 degrees a tick; while the item is on the ground.
 */
export class RandomOpt extends CEffect {
	constructor() {
		super(0);
		this.offsets = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.particles = [];
	}

	Open() {
		for (let ring = 0; ring < 3; ++ring) {
			for (let column = 0; column <= 21; ++column) {
				const strip = rt.CreateParticle(this.positionVector, 5);
				if (!strip) {
					continue;
				}
				strip.SetTexture('effect\\alpha_down.tga');
				strip.effectId = this.id;
				strip.columnIndex = column;
				strip.rowIndex = ring;
				strip.groupIndex = 3;
				strip.sourceBlend = 5;
				strip.destinationBlend = 6;
				strip.alpha = 50 - ring * 10;
				strip.SetColor(...(OPTION_COLORS[this.id] || [100, 100, 255]));
				strip.angle = ring * 120;
				strip.angleParameter = 360;
				if (this.id === EF.EF_DROPITEM_PINK) {
					strip.speedParameter = f32(120 - f32(ring * 12));
					strip.scale = f32(f32(ring * 0.23999999463558197) + 0.6000000238418579);
				} else {
					strip.speedParameter = f32(100 - f32(ring * 10));
					strip.scale = f32(f32(ring * 0.20000000298023224) + 0.5);
				}
				strip.phaseParameter = toInt(f32(f32(ring * 0.5) + 90));
				strip.animationParameter = 0;
				strip.InitParticleQuad(strip.vertices);
				this.particles.push(strip);
				// its corners, set once: its foot on the ring, its top up the wave (its height a sine along the ring)
				const height = f32(sin(column * 9) * strip.speedParameter);
				const angle = toInt(f32(Math.imul(toInt(f32(strip.angleParameter / 20)), column) + strip.angle)) % 360;
				const reach = f32(height * cos(strip.phaseParameter));
				const foot = { x: f32(strip.scale * cos(angle)), y: 0, z: f32(strip.scale * sin(angle)) };
				const top = {
					x: f32(foot.x + f32(reach * cos(angle))),
					y: f32(0 - f32(height * sin(strip.phaseParameter))),
					z: f32(foot.z + f32(reach * sin(angle)))
				};
				setCorner(strip.vertices[3], foot);
				setCorner(strip.vertices[1], top);
				if (column !== 0) {
					setCorner(strip.vertices[0], this.offsets[1]);
					setCorner(strip.vertices[2], this.offsets[0]);
				}
				this.offsets = [foot, top];
			}
		}
	}

	/** what the effect tool sets on all its strips */
	SetColor(red, green, blue) {
		this.particles.forEach(strip => strip.SetColor(red, green, blue));
	}

	SetParticleTexture(name) {
		this.particles.forEach(strip => strip.SetTexture(name));
	}

	IsAlive() {
		return this.actor !== 0 && !!rt.g_modeMgr.GetGameMode().scene.GetItemByAID(this.actor);
	}

	OnProcess() {
		for (const strip of this.particles) {
			strip.position.x = this.position[0];
			strip.position.y = this.position[1];
			strip.position.z = this.position[2];
			const angle = toInt(f32(f32(strip.rowIndex + strip.angle) + 3));
			strip.angle = angle;
			const turn = new Matrix();
			turn.MakeYRotation(radians(angle));
			assignStruct(strip.transform, turn);
			++strip.elapsedFrames;
		}
	}

	Render() {
		for (const strip of this.particles) {
			const part = strip.columnIndex;
			if (part > 0) {
				strip.Render(0, 0, 1, f32((part - 1) / 21), f32(part / 21), 0, 1);
			}
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

const CLOUD_KILL = 'effect\\new_cloud_kill\\';

/**
 * The new Cloud Kill (CNewCloudKillEffect), while its actor lives, every 5 seconds over again: a circle
 * (ef_cloud_circle.tga, 20 units) flat on the ground turning a degree a tick and fading over 60 ticks; a hundred
 * puffs (ef_cloud_kill.tga's third row) on a circle 18 units out, rising and shrinking as they fade; 30 smoke
 * clouds (its first row) and 30 wisps of mist (its third row, first frame) billowing up from near the middle,
 * each fading in to its own alpha and out again, then starting over; and a lightning cloud
 * (ef_comm_lightning_cloud.tga's four frames) 10 units up flashing at random.
 */
export class NewCloudKill extends CEffect {
	constructor() {
		super(0);
		this.circleEmitters = [];
		this.cloudEmitters = [];
		this.smokeEmitters = [];
		this.lightningEmitters = [];
		this.mistEmitters = [];
		this.circleResetTime = 0;
		this.cloudResetTime = 0;
	}

	/** a quad of the cloud */
	quad(column, texture) {
		const quad = rt.CreateParticle(this.positionVector, 5);
		if (quad) {
			quad.effectId = this.id;
			quad.columnIndex = column;
			quad.rowIndex = 0;
			quad.groupIndex = 1;
			quad.SetTexture(CLOUD_KILL + texture);
		}
		return quad;
	}

	Open() {
		this.circleResetTime = rt.timeGetTime() | 0;
		this.cloudResetTime = rt.timeGetTime() | 0;
		const circle = this.quad(1, 'ef_cloud_circle.tga');
		if (circle) {
			circle.scale = 20;
			this.resetCircle(circle);
			this.circleEmitters.push(circle);
		}
		for (let index = 0; index < 100; ++index) {
			const puff = this.quad(index, 'ef_cloud_kill.tga');
			if (puff) {
				this.resetPuff(puff);
				this.cloudEmitters.push(puff);
			}
		}
		for (let index = 0; index < 30; ++index) {
			const smoke = this.quad(index, 'ef_cloud_kill.tga');
			if (smoke) {
				this.resetSmoke(smoke);
				smoke.elapsedFrames = -random(71);
				this.smokeEmitters.push(smoke);
			}
		}
		const lightning = this.quad(1, 'ef_comm_lightning_cloud.tga');
		if (lightning) {
			lightning.alpha = 0xff;
			lightning.depthOffset = 0.03500000014901161;
			this.resetLightning(lightning);
			lightning.phaseParameter = 50;
			this.lightningEmitters.push(lightning);
		}
		for (let index = 0; index < 30; ++index) {
			const mist = this.quad(index, 'ef_cloud_kill.tga');
			if (mist) {
				this.resetMist(mist);
				mist.elapsedFrames = -random(80);
				this.mistEmitters.push(mist);
			}
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	resetCircle(circle) {
		circle.alpha = 0xff;
		circle.angle = 0;
		circle.elapsedFrames = 60;
		circle.animationState = 0;
		circle.InitParticleQuad(circle.vertices);
	}

	/** a puff: one of two frames, somewhere on the circle, 2 to 5 units, rising 0.05 to 0.35 a tick */
	resetPuff(puff) {
		puff.frameIndex = random(2);
		const angle = random(360);
		puff.offsetY = 0;
		puff.alpha = 0xff;
		puff.offsetX = f32(cos(angle) * 18);
		puff.offsetZ = f32(sin(angle) * 18);
		puff.scale = f32(f32(random(31) * 0.10000000149011612) + 2);
		puff.speedParameter = f32(f32(random(31) * 0.009999999776482582) + 0.05000000074505806);
		puff.animationState = 0;
		puff.InitParticleQuad(puff.vertices);
	}

	/** smoke: 7 to 12 units, 2 to 14 out, as deep as half its size, one of four frames, to alpha 50 to 200 */
	resetSmoke(smoke) {
		smoke.alpha = 0;
		smoke.animationState = 0;
		smoke.elapsedFrames = 0;
		smoke.InitParticleQuad(smoke.vertices);
		smoke.scale = f32(f32(random(51) * 0.10000000149011612) + 7);
		const spread = random(13) + 2;
		const angle = random(360);
		smoke.offsetY = f32(smoke.scale * -0.5);
		smoke.offsetZ = f32(spread * sin(angle));
		smoke.offsetX = f32(spread * cos(angle));
		smoke.frameIndex = random(4);
		smoke.effectParameter = random(151) + 50;
		smoke.speedParameter = f32(f32(random(10) * 0.009999999776482582) + 0.05000000074505806);
	}

	/** the lightning: 10 to 14 units, a frame, for 10 to 59 ticks, at an angle, near the middle 10 up */
	resetLightning(lightning) {
		lightning.scale = f32(random(5) + 10);
		lightning.animationState = 10;
		lightning.frameIndex = random(4);
		lightning.phaseParameter = random(50) + 10;
		lightning.angle = random(360);
		const z = random(10);
		const x = random(10);
		lightning.offsetX = f32(x - 5);
		lightning.offsetY = -10;
		lightning.offsetZ = f32(z - 5);
		lightning.elapsedFrames = 0;
		lightning.InitParticleQuad(lightning.vertices);
	}

	/** mist: to alpha 150 to 199, 2 to 16 out, 0.5 to 1.4 units, rising 0.05 to 0.34 a tick */
	resetMist(mist) {
		mist.alpha = 0;
		mist.effectParameter = random(50) + 150;
		mist.animationState = 0;
		mist.elapsedFrames = 0;
		mist.InitParticleQuad(mist.vertices);
		const spread = random(15) + 2;
		const angle = random(360);
		mist.offsetZ = f32(spread * sin(angle));
		mist.offsetX = f32(spread * cos(angle));
		mist.offsetY = 0;
		mist.scale = f32(f32(random(10) * 0.10000000149011612) + 0.5);
		mist.speedParameter = f32(f32(random(30) * 0.009999999776482582) + 0.05000000074505806);
	}

	/** rising by its speed, at its offset from the cloud */
	rise(quad) {
		quad.offsetY = f32(quad.offsetY - quad.speedParameter);
		quad.position.z = f32(quad.offsetZ + this.position[2]);
		quad.position.x = f32(quad.offsetX + this.position[0]);
		quad.position.y = f32(quad.offsetY + this.position[1]);
	}

	/** scaled, then turned (about z) and pitched */
	turn(quad, spin, pitch) {
		const rotation = new Matrix();
		if (spin === null) {
			rotation.MakeXRotation(pitch);
		} else {
			rotation.MakeZRotation(radians(spin));
			rotation.AppendXRotation(pitch);
		}
		const scale = new Matrix();
		scale.SetScale(quad.scale, quad.scale, 1);
		const transform = new Matrix();
		transform.Compose(scale, rotation);
		assignStruct(quad.transform, transform);
	}

	/**
	 * a smoke cloud or a wisp of mist: after its wait, fading in to its alpha (by the step in), then out (by the
	 * step out, shrinking) and starting over, rising
	 */
	billow(quad, stepIn, stepOut, shrink, reset) {
		if (++quad.elapsedFrames <= 0) {
			return;
		}
		const maximum = quad.effectParameter;
		if (quad.animationState === 0) {
			quad.alpha = Math.min(quad.alpha + stepIn, maximum);
			if (quad.alpha === maximum) {
				quad.animationState = 1;
			}
		} else if (quad.animationState === 1) {
			quad.alpha = Math.max(quad.alpha - stepOut, 0);
			if (quad.alpha === 0) {
				reset.call(this, quad);
				return;
			}
			quad.scale = shrink(quad, maximum);
		}
		this.rise(quad);
		this.turn(quad, null, cameraPitch());
	}

	OnProcess() {
		const now = rt.timeGetTime();
		const circlesOver = (now - (this.circleResetTime >>> 0)) >>> 0 > 5000;
		for (const circle of this.circleEmitters) {
			if (circlesOver) {
				this.resetCircle(circle);
			}
			if (circle.elapsedFrames !== 0) {
				const angle = toInt(f32(circle.angle + 1)) % 360;
				circle.alpha = toInt(f32(circle.elapsedFrames * 4.25));
				circle.angle = angle;
				this.turn(circle, angle, 1.570796012878418);
				circle.position.x = this.position[0];
				circle.position.y = this.position[1];
				circle.position.z = this.position[2];
			} else {
				circle.animationState = 1;
			}
			--circle.elapsedFrames;
		}
		if (circlesOver) {
			this.circleResetTime = rt.timeGetTime() | 0;
		}
		const puffsOver = (now - (this.cloudResetTime >>> 0)) >>> 0 > 5000;
		for (const puff of this.cloudEmitters) {
			if (puffsOver) {
				this.resetPuff(puff);
			}
			puff.alpha = Math.max(puff.alpha - 3, 0);
			if (puff.alpha === 0) {
				puff.animationState = 1;
				continue;
			}
			puff.scale = f32(puff.scale - f32(puff.scale / puff.alpha));
			this.rise(puff);
			puff.angle = toInt(f32(puff.angle + 1)) % 360;
			this.turn(puff, puff.angle, cameraPitch());
		}
		if (puffsOver) {
			this.cloudResetTime = rt.timeGetTime() | 0;
		}
		for (const smoke of this.smokeEmitters) {
			this.billow(smoke, 2, 1, quad => f32(quad.scale - f32(quad.scale / quad.alpha)), this.resetSmoke);
		}
		for (const lightning of this.lightningEmitters) {
			if (lightning.elapsedFrames >= lightning.phaseParameter) {
				this.resetLightning(lightning);
			} else {
				// flashing out over 10 ticks, at its offset turned with the camera
				const state = Math.max(lightning.animationState - 1, 0);
				lightning.animationState = state;
				lightning.alpha = state * 25;
				this.turn(lightning, lightning.angle, cameraPitch());
				const yaw = new Matrix();
				yaw.MakeYRotation(radians(rt.g_modeMgr.GetGameMode().camera.camera.yaw));
				const m = yaw.values;
				const { x, y, z } = lightning.offset;
				lightning.position.x = f32(
					f32(f32(f32(f32(m[0] * x) + f32(m[3] * y)) + f32(m[6] * z)) + m[9]) + this.position[0]
				);
				lightning.position.y = f32(
					f32(f32(f32(f32(m[1] * x) + f32(m[4] * y)) + f32(m[7] * z)) + m[10]) + this.position[1]
				);
				lightning.position.z = f32(
					f32(f32(f32(f32(m[2] * x) + f32(m[5] * y)) + f32(m[8] * z)) + m[11]) + this.position[2]
				);
			}
			++lightning.elapsedFrames;
		}
		for (const mist of this.mistEmitters) {
			this.billow(mist, 5, 2, (quad, maximum) => f32(f32(quad.scale / maximum) * quad.alpha), this.resetMist);
		}
	}

	Render() {
		for (const circle of this.circleEmitters) {
			if (circle.animationState === 0) {
				circle.Render(0, 0, 1, 0, 1, 0, 1);
			}
		}
		for (const puff of this.cloudEmitters) {
			if (puff.animationState === 0) {
				const frame = puff.frameIndex;
				puff.Render(0, 0.5, 0.75, f32((frame + 1) * 0.25), f32((frame + 2) * 0.25), 0, 1);
			}
		}
		for (const smoke of this.smokeEmitters) {
			if (smoke.elapsedFrames > 0) {
				const frame = smoke.frameIndex;
				smoke.Render(0, 0, 0.25, f32(frame * 0.25), f32((frame + 1) * 0.25), 0, 1);
			}
		}
		for (const lightning of this.lightningEmitters) {
			if (lightning.animationState > 0) {
				const column = lightning.frameIndex % 2;
				const row = toInt(lightning.frameIndex / 2);
				lightning.Render(
					0,
					f32(row * 0.5),
					f32((row + 1) * 0.5),
					f32(column * 0.5),
					f32((column + 1) * 0.5),
					0,
					1
				);
			}
		}
		for (const mist of this.mistEmitters) {
			if (mist.elapsedFrames > 0) {
				mist.Render(0, 0.5, 0.75, 0, 0.25, 0, 1);
			}
		}
	}

	Close() {
		for (const list of [
			this.circleEmitters,
			this.cloudEmitters,
			this.smokeEmitters,
			this.lightningEmitters,
			this.mistEmitters
		]) {
			list.forEach(rt.FreeParticle);
			list.length = 0;
		}
	}
}

/**
 * The footprints (CFootprintEffect): the images, size, alpha, how long they last and the stride the hotkey script
 * gives for the instance (GetFootprintPngFile, GetFootprintPngScale, GetFootprintPngAplha, GetFootprintPngDuration,
 * GetFootprintStride); at every stride the character walks, a print, left then right, laid flat along the way it
 * walked on the ground (no more than 5 units above the last print), fading to nothing over its life. Hidden on
 * other characters when the option to hide their effects is on.
 */
export class Footprint extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.textures = { first: '', second: '' };
		this.stepDistance = 50;
		this.leftFoot = 1;
		this.lastPosition = { x: 0, y: 0, z: 0 };
		this.lastGroundHeight = 0;
	}

	Open() {
		const script = rt.g_session.m_hotkeyScript;
		const left = { v: null };
		const right = { v: null };
		script.Call('GetFootprintPngFile', 'd>ss', this.instanceId, left, right);
		if (!left.v || !right.v) {
			return;
		}
		this.textures = { first: left.v, second: right.v };
		const scale = { v: 5 };
		script.Call('GetFootprintPngScale', 'd>l', this.instanceId, scale);
		this.scaleParameter = f32(scale.v);
		const alpha = { v: 250 };
		script.Call('GetFootprintPngAplha', 'd>d', this.instanceId, alpha);
		this.baseAlpha = alpha.v;
		const duration = { v: 10 };
		script.Call('GetFootprintPngDuration', 'd>d', this.instanceId, duration);
		this.effectLifetime = duration.v;
		script.Call('GetFootprintStride', 'd>l', this.instanceId, rt.ref(this, 'stepDistance'));
		this.lastGroundHeight = 0;
	}

	IsAlive() {
		return this.ActorExists();
	}

	IsVisible() {
		const actor = rt.FindRenderObject(this.actor);
		if (!actor || actor.render.isCharacter === 0) {
			return true;
		}
		if (rt.g_serviceOptions.Get(269) && this.actor !== rt.g_session.m_aid) {
			return false;
		}
		return actor.EffectVisible();
	}

	/** a print of the foot whose turn it is, along the way from the last print, on the ground */
	step() {
		const texture = this.leftFoot ? this.textures.first : this.textures.second;
		if (texture.length === 0) {
			return null;
		}
		const print = rt.CreateParticle(this.positionVector, 1);
		if (!print) {
			return null;
		}
		print.alpha = this.baseAlpha;
		print.life = this.effectLifetime;
		print.speedParameter = f32(this.baseAlpha / Math.imul(this.effectLifetime, 60));
		print.sourceBlend = 5;
		print.destinationBlend = 6;
		print.SetTexture(texture);
		const corners = print.vertices;
		print.InitParticleQuad(corners);
		const mode = rt.g_modeMgr.GetGameMode();
		const angle = f32(rt.ScreenAngle(this.lastPosition, this.positionVector, mode.camera.frame.view.values) + 90);
		// flat (a quarter turn about x), along the way, at the character
		const world = new Matrix();
		world.SetScale(this.scaleParameter, this.scaleParameter, 0);
		world.AppendXRotation(1.570796012878418);
		world.AppendYRotation(radians(f32(angle + mode.camera.camera.yaw)));
		world.AppendTranslate(this.positionVector);
		const m = world.values;
		for (const corner of corners) {
			const x = f32(f32(f32(f32(corner.x * m[0]) + f32(corner.y * m[3])) + f32(0 * m[6])) + m[9]);
			const z = f32(f32(f32(f32(corner.x * m[2]) + f32(corner.y * m[5])) + f32(0 * m[8])) + m[11]);
			let y = f32(mode.scene.terrain.PlaneHeight(x, z) - 2);
			if (this.lastGroundHeight !== -1000 && f32(y - this.lastGroundHeight) > 5) {
				y = this.lastGroundHeight;
			}
			this.lastGroundHeight = y;
			corner.x = x;
			corner.y = y;
			corner.z = z;
		}
		this.leftFoot = this.leftFoot === 0 ? 1 : 0;
		this.lastPosition.x = this.position[0];
		this.lastPosition.y = this.position[1];
		this.lastPosition.z = this.position[2];
		return print;
	}

	OnProcess() {
		const dx = f32(this.position[0] - this.lastPosition.x);
		const dy = f32(this.position[1] - this.lastPosition.y);
		const dz = f32(this.position[2] - this.lastPosition.z);
		if (f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz)) > this.stepDistance) {
			const print = this.step();
			if (print) {
				this.emitters.push(print);
			}
		}
		this.emitters = this.emitters.filter(print => {
			if (print.life !== 0 && !(f32(print.life * 60) > print.elapsedFrames)) {
				rt.FreeParticle(print);
				return false;
			}
			print.alpha = toInt(Math.max(f32(print.alpha - print.speedParameter), 0));
			++print.elapsedFrames;
			return true;
		});
	}

	Render() {
		for (const print of this.emitters) {
			print.Render(1, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

for (const id of [
	EF.EF_THROWITEM,
	EF.EF_THROWITEM2,
	EF.EF_THROWITEM3,
	EF.EF_THROWITEM4,
	EF.EF_THROWITEM5,
	EF.EF_THROWITEM6,
	EF.EF_THROWITEM7,
	EF.EF_THROWITEM8,
	EF.EF_THROWITEM9,
	EF.EF_THROWITEM10,
	EF.EF_THROWITEM11,
	EF.EF_THROWITEM4_1,
	EF.EF_THROW_HAPPOKUNAI,
	EF.EF_THROW_MULTIPLE_COIN,
	EF.EF_THROW_BAKURETSU,
	EF.EF_KAIHOU
]) {
	registerAllocator(id, ThrowItem);
}
for (const id of [EF.EF_RANDOMOPT_SILVER, EF.EF_RANDOMOPT_BLUE, EF.EF_RANDOMOPT_ORANGE]) {
	registerAllocator(id, RandomOpt);
}
registerAllocator(EF.EF_NEW_CLOUD_KILL, NewCloudKill);
registerAllocator(EF.EF_FOOTPRINT, Footprint);
