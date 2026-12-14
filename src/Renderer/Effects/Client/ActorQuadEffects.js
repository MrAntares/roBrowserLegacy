/**
 * Renderer/Effects/Client/ActorQuadEffects.js
 *
 * Marks on a character the client draws with its CEffect classes (EffectLists), each a textured quad (CParticle):
 * - the stances (CSunStanceEffect; EF_SUN_STANCE, EF_LUNAR_STANCE, EF_STAR_STANCE, EF_UNIVERSE_STANCE, 1214 to
 *   1217): three quads, 3 units, circling the character 8 units out and 10 up, a third of a turn apart, 0.02
 *   radians a tick, tilted by the camera's pitch; the universe stance shows the sun, the moon and the star;
 * - Soul Unity (CSoulUnityEffect; EF_SOUL_UNITY 1222): soul_unity.bmp, 2.5 units, facing the camera 15 units
 *   above the character (20 when riding), drawn as a billboard from its texture's image;
 * - the rotating item (CRotateItemEffect; EF_ROTATE_HUUMARANKA 984): four shuriken quads circling the character,
 *   the first leading and the others trailing it, fainter;
 * - Soul Collect (CSoulCollectEffect; EF_SOUL_COLLECT 1225): a ring of up to five souls around the character,
 *   by its level;
 * - the cherry blossom (CCherryBlossomEffect; EF_CHERRYBLOSSOM 1013): sixteen petals falling and drifting around
 *   the character;
 * - energy orbs (CEnergyOrbEffect; EF_CHOOKGI 228, the charms 735 to 738, EF_OB_GENSOU 1005): orbs circling the
 *   character, bobbing and pulsing.
 *
 * Written for roBrowser to draw what the official client draws (its SunStanceEffect.cpp, SoulUnityEffect.cpp,
 * RotateItemEffect.cpp, SoulCollectEffect.cpp, CherryBlossomEffect.cpp and EnergyOrbEffect.cpp), checked frame
 * by frame against the reference port of those classes (tests/renderer/ActorQuadEffectsDiff.test.js).
 * The numbers are single precision, rounded at each step.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt, toUint32 } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;

/** degrees of the camera to the client's float radians */
function radians(degrees) {
	return f32(f32(degrees / 180) * PI);
}

function tag(particle, id) {
	particle.effectId = id;
	particle.columnIndex = 1;
	particle.rowIndex = 0;
	particle.groupIndex = 1;
}

/** a quad's transform: scaled in x and y by its scale, then turned */
function scaledThen(particle, rotation) {
	const scale = new Matrix();
	scale.SetScale(particle.scale, particle.scale, 1);
	const transform = new Matrix();
	transform.Compose(scale, rotation);
	return transform;
}

/** v by the matrix's rotation and translation (x, then y, then z, then the translation, summed in that order) */
function transformPoint(v, m) {
	return {
		x: f32(f32(f32(f32(v.x * m[0]) + f32(v.y * m[3])) + f32(v.z * m[6])) + m[9]),
		y: f32(f32(f32(f32(v.x * m[1]) + f32(v.y * m[4])) + f32(v.z * m[7])) + m[10]),
		z: f32(f32(f32(f32(v.x * m[2]) + f32(v.y * m[5])) + f32(v.z * m[8])) + m[11])
	};
}

const STANCE_TEXTURES = {
	sun: 'effect\\sun_stance\\sun_stance.tga',
	lunar: 'effect\\sun_stance\\lunar_stance.tga',
	star: 'effect\\sun_stance\\star_stance.tga'
};

/** the texture of a stance's quad: by id, or (the universe stance) sun, moon, star in turn */
function stanceTexture(id, index) {
	switch (id) {
		case EF.EF_LUNAR_STANCE:
			return STANCE_TEXTURES.lunar;
		case EF.EF_STAR_STANCE:
			return STANCE_TEXTURES.star;
		case EF.EF_UNIVERSE_STANCE:
			return [STANCE_TEXTURES.sun, STANCE_TEXTURES.lunar, STANCE_TEXTURES.star][Math.min(index, 2)];
		default:
			return STANCE_TEXTURES.sun;
	}
}

/** The stances (CSunStanceEffect): three quads circling the character while it is there */
export class SunStance extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		for (let index = 0; index < 3; ++index) {
			const quad = rt.CreateParticle(this.positionVector, 5);
			if (!quad) {
				continue;
			}
			quad.SetTexture(stanceTexture(this.id, index));
			tag(quad, this.id);
			quad.alpha = 255;
			quad.scale = 3;
			// a third of a turn apart
			quad.animationParameter = f32(index * 2.0943946838378906);
			quad.InitParticleQuad(quad.vertices);
			this.particles.push(quad);
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		for (const quad of this.particles) {
			const tilt = new Matrix();
			tilt.MakeXRotation(radians(camera.pitch));
			assignStruct(quad.transform, scaledThen(quad, tilt));
			quad.animationParameter = f32(quad.animationParameter + 0.019999999552965164);
			const angle = quad.animationParameter;
			quad.position.z = f32(f32(f32(Math.cos(angle)) * 8) + this.position[2]);
			quad.position.y = f32(this.position[1] - 10);
			quad.position.x = f32(f32(f32(Math.sin(angle)) * 8) + this.position[0]);
		}
	}

	Render() {
		for (const quad of this.particles) {
			quad.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** Soul Unity (CSoulUnityEffect): its mark above the character, facing the camera, while it is there */
export class SoulUnity extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		const quad = rt.CreateParticle(this.positionVector, 0);
		if (!quad) {
			return;
		}
		quad.SetTexture('effect\\soul_unity\\soul_unity.bmp');
		tag(quad, this.id);
		quad.scale = 2.5;
		quad.depthOffset = 0.03500000014901161;
		quad.InitParticleQuad(quad.vertices);
		this.particles.push(quad);
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** the camera's turn: its pitch about x, then its yaw about y */
	facing() {
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		const rotation = new Matrix();
		rotation.MakeXRotation(radians(camera.pitch));
		rotation.AppendYRotation(radians(camera.yaw));
		return rotation;
	}

	OnProcess() {
		const owner = rt.FindRenderObject(this.actor);
		const lift = owner && owner.isRiding ? -20 : -15;
		for (const quad of this.particles) {
			// the lift, turned with the camera, from the character's place
			const turned = transformPoint({ x: 0, y: lift, z: 0 }, this.facing().values);
			const place = new Matrix();
			place.MakeTranslate(
				f32(turned.x + this.position[0]),
				f32(turned.y + this.position[1]),
				f32(turned.z + this.position[2])
			);
			const result = new Matrix();
			result.Compose(scaledThen(quad, this.facing()), place);
			assignStruct(quad.transform, result);
		}
	}

	/** drawn as a billboard over its texture's image (half a texel in) */
	Render() {
		for (const quad of this.particles) {
			const texture = quad.texture;
			if (!texture) {
				continue;
			}
			const width = texture.TextureWidth();
			const height = texture.TextureHeight();
			const left = f32(rt.g_textureOffsetX / width);
			const right = f32(f32(texture.Width() + rt.g_textureOffsetX) / width);
			const top = f32(rt.g_textureOffsetY / height);
			const bottom = f32(f32(texture.Height() + rt.g_textureOffsetY) / height);
			quad.Render(1, bottom, top, left, right, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * The rotating item (CRotateItemEffect; EF_ROTATE_HUUMARANKA 984): four pinkish quads of a shuriken
 * (유저인터페이스\item\쿠나이_독.bmp), 2.5 units, circling the character 13 units out and 8 up, darkening what is
 * under them; from its fifth tick the first turns 18 degrees a tick and the others trail it 5 degrees apart, ever
 * fainter (150, then 25 less each). Under another id the character itself turns with the first.
 */
export class RotateItem extends CEffect {
	constructor() {
		super(0);
		this.alpha = 0;
		this.angle = 0;
		this.particles = [];
	}

	Open() {
		for (let index = 0; index < 4; ++index) {
			const quad = rt.CreateParticle(this.positionVector, 5);
			if (!quad) {
				continue;
			}
			quad.effectId = this.id;
			quad.columnIndex = index;
			quad.rowIndex = 0;
			quad.groupIndex = 1;
			quad.SetTexture(
				'\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\\xc4\xed\xb3\xaa\xc0\xcc_\xb5\xb6.bmp'
			);
			quad.scale = 2.5;
			quad.SetColor(255, 200, 255);
			quad.angle = 360;
			quad.speedParameter = 0.4000000059604645;
			quad.alpha = 255;
			quad.animationParameter = 13;
			quad.destinationBlend = 6;
			this.particles.push(quad);
		}
	}

	IsAlive() {
		return !this.IsFinished();
	}

	/** the first quad leads (and turns the character, but for Huumaranka); each other one trails the last */
	turn(quad) {
		if (quad.columnIndex === 0) {
			const step = f32(quad.speedParameter * 45);
			quad.angle = toInt(f32(step + quad.angle)) % 360;
			if (this.id !== EF.EF_ROTATE_HUUMARANKA) {
				const owner = rt.FindRenderObject(this.actor);
				if (owner) {
					owner.render.angle = toInt(f32(step + owner.render.angle)) % 360;
				}
			}
		} else {
			this.alpha -= quad.columnIndex !== 1 ? 25 : 150;
			quad.alpha = this.alpha;
			quad.angle = this.angle;
		}
	}

	OnProcess() {
		for (const quad of this.particles) {
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			if (this.frame >= 5) {
				this.turn(quad);
				const index = toInt(quad.angle);
				const radius = quad.animationParameter;
				quad.offset.x = f32(radius * rt.g_angleTables[1508 + index]);
				quad.offset.y = -8;
				quad.offset.z = f32(radius * rt.g_angleTables[786 + index]);
				// where the next one goes, and how faint
				this.angle = toInt(f32(quad.angle - 5)) % 360;
				this.alpha = quad.alpha;
				if (quad.alpha > 0) {
					const facing = new Matrix();
					facing.MakeXRotation(radians(rt.g_modeMgr.GetGameMode().camera.camera.pitch));
					facing.AppendYRotation(radians(toInt(f32(quad.angle + 45)) % 360));
					const place = new Matrix();
					place.MakeTranslate(quad.offsetX, quad.offsetY, quad.offsetZ);
					const result = new Matrix();
					result.Compose(scaledThen(quad, facing), place);
					assignStruct(quad.transform, result);
				}
			}
			++quad.elapsedFrames;
		}
	}

	Render() {
		for (const quad of this.particles) {
			quad.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** a Soul Collect group's look by the souls before it (groups of 5): scale, colour, most alpha */
const SOUL_GROUPS = [
	[2, [0, 255, 0], 150],
	[3.5, [0, 255, 0], 150],
	[3.5, [255, 0, 0], 255],
	[5.5, [255, 0, 0], 255]
];

/**
 * Soul Collect (CSoulCollectEffect; EF_SOUL_COLLECT 1225): a soul for each of its level (opened again as it
 * changes), each a pair of soul_collect.bmp quads (the colour, and a white core half its size); the last five
 * circle the character, 10 units out and 10 up, a full turn shared among them, half a degree a tick, fading in by
 * 2 a tick; every five more souls the ring grows and turns from green to red
 */
export class SoulCollect extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.rotationParameter = 0;
	}

	/** souls: one pair each */
	get pairs() {
		return Math.floor(this.particles.length / 2);
	}

	/** one soul more: its colour and its core */
	addSoul() {
		for (let layer = 0; layer < 2; ++layer) {
			const quad = rt.CreateParticle(this.positionVector, 5);
			if (!quad) {
				continue;
			}
			quad.SetTexture('effect\\soul_collect\\soul_collect.bmp');
			quad.effectId = this.id;
			quad.columnIndex = this.pairs;
			quad.rowIndex = layer;
			quad.groupIndex = 1;
			quad.alpha = 0;
			quad.depthOffset = layer === 0 ? 9.999999747378752e-6 : 1.9999999494757503e-5;
			quad.InitParticleQuad(quad.vertices);
			this.particles.push(quad);
		}
	}

	/** as many souls as its level: more added, or the last ones freed */
	Open() {
		const count = this.effectLevel;
		if (count < 0) {
			return;
		}
		const current = this.pairs;
		for (let i = current; i < count; ++i) {
			this.addSoul();
		}
		for (let i = count; i < current; ++i) {
			for (let layer = 0; layer < 2 && this.particles.length; ++layer) {
				rt.FreeParticle(this.particles.pop());
			}
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		const pitch = rt.g_modeMgr.GetGameMode().camera.camera.pitch;
		const pairs = this.pairs;
		const radius = rt.g_projectionDepthOffset;
		for (const quad of this.particles) {
			const index = quad.columnIndex;
			if (index < pairs - 5) {
				quad.alpha = 0;
				continue;
			}
			const group = toInt(index / 5);
			let maxAlpha = 255;
			if (SOUL_GROUPS[group]) {
				const [scale, color] = SOUL_GROUPS[group];
				quad.scale = scale;
				quad.SetColor(...color);
				maxAlpha = SOUL_GROUPS[group][2];
			}
			if (quad.rowIndex === 1) {
				quad.scale = f32(quad.scale * 0.5);
				quad.SetColor(255, 255, 255);
				maxAlpha = 255;
			}
			const facing = new Matrix();
			facing.MakeZRotation(PI);
			facing.AppendXRotation(radians(pitch));
			quad.alpha = Math.min(maxAlpha, quad.alpha + 2);
			assignStruct(quad.transform, scaledThen(quad, facing));
			// its place in the ring of (up to) five
			const step = toUint32(360 / Math.min(5, pairs)) | 0;
			const angle = radians(f32(Math.imul(step, index - Math.imul(group, 5)) + this.rotationParameter));
			quad.position.x = f32(f32(f32(Math.sin(angle)) * radius) + this.position[0]);
			quad.position.y = f32(this.position[1] - radius);
			quad.position.z = f32(f32(f32(Math.cos(angle)) * radius) + this.position[2]);
		}
		let next = f32(this.rotationParameter + 0.5);
		if (next > 360) {
			next = f32(next - 360);
		}
		this.rotationParameter = next;
	}

	/** the souls that show, over their texture's image (half a texel in) */
	Render() {
		for (const quad of this.particles) {
			if (quad.alpha <= 0) {
				continue;
			}
			const texture = quad.texture;
			const width = texture.TextureWidth();
			const height = texture.TextureHeight();
			const left = f32(rt.g_textureOffsetX / width);
			const right = f32(f32(texture.Width() + rt.g_textureOffsetX) / width);
			const top = f32(rt.g_textureOffsetY / height);
			const bottom = f32(f32(texture.Height() + rt.g_textureOffsetY) / height);
			quad.Render(0, top, bottom, left, right, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** the client's Random: rand() % range (0 for none), never below 0 */
function random(range) {
	if (range === 0) {
		return 0;
	}
	return Math.max(rt.rand() % range, 0);
}

/**
 * The cherry blossom (CCherryBlossomEffect; EF_CHERRYBLOSSOM 1013): sixteen petals (cherry_circle.bmp, 0.55
 * units, each drawn twice) falling from up to 100 units above the character at 0.15 units a tick; below it they
 * show and drift, x and z turning toward random headings, fade from 20 under it and start again from 30 under
 */
export class CherryBlossom extends CEffect {
	constructor() {
		super(0);
		this.offsets = Array.from({ length: 16 }, () => ({ x: 0, y: 0, z: 0 }));
		this.petals = [];
	}

	/** a petal's start: up to 100 above, with random headings (two now, two to turn toward) */
	restart(petal, offset) {
		offset.x = 0;
		offset.y = random(100);
		offset.z = 0;
		for (let i = 0; i < 4; ++i) {
			petal.animationValues[i] = random(360);
		}
	}

	Open() {
		for (let row = 0; row < 4; ++row) {
			for (let column = 0; column < 4; ++column) {
				const petal = rt.CreateParticle(this.positionVector, 5);
				if (!petal) {
					continue;
				}
				petal.SetTexture('effect\\cherry_circle.bmp');
				petal.effectId = this.id;
				petal.columnIndex = column;
				petal.rowIndex = row;
				petal.groupIndex = 2;
				petal.speedParameter = 0.15000000596046448;
				petal.scale = 0.550000011920929;
				petal.alpha = 0;
				this.restart(petal, this.offsets[row * 4 + column]);
				this.petals.push(petal);
			}
		}
	}

	/** under the character: its headings turn 3 degrees (up) or 2 (down) toward their targets, picked again when near */
	drift(petal, offset) {
		const angles = petal.animationValues;
		for (let i = 0; i < 2; ++i) {
			const current = toInt(angles[i]);
			const delta = toInt(angles[i + 2]) - current;
			angles[i] = current + (delta > 0 ? 3 : -2);
			if (Math.abs(delta) < 3) {
				angles[i + 2] = delta > 0 ? random(current) : 359 - random(current);
			}
		}
		const speed = petal.speedParameter;
		offset.x = f32(offset.x + f32(speed * rt.g_angleTables[786 + toInt(angles[0])]));
		offset.z = f32(offset.z + f32(speed * rt.g_angleTables[786 + toInt(angles[1])]));
		if (offset.y < -20) {
			petal.alpha = Math.max(petal.alpha - 4, 0);
		} else if (petal.alpha !== 255) {
			petal.alpha = 255;
		}
	}

	OnProcess() {
		const pitch = rt.g_modeMgr.GetGameMode().camera.camera.pitch;
		for (const petal of this.petals) {
			petal.position.x = this.position[0];
			petal.position.y = this.position[1];
			petal.position.z = this.position[2];
			const offset = this.offsets[petal.columnIndex + petal.rowIndex * 4];
			if (offset.y < -30) {
				this.restart(petal, offset);
				petal.alpha = 0;
			} else if (offset.y < 0) {
				this.drift(petal, offset);
			}
			offset.y = f32(offset.y - petal.speedParameter);
			const facing = new Matrix();
			facing.MakeXRotation(PI);
			facing.AppendXRotation(radians(pitch));
			const place = new Matrix();
			place.MakeTranslate(offset.x, offset.y, offset.z);
			const result = new Matrix();
			result.Compose(scaledThen(petal, facing), place);
			assignStruct(petal.transform, result);
			++petal.elapsedFrames;
		}
	}

	Render() {
		for (const petal of this.petals) {
			petal.Render(0, 0, 1, 0, 1, 0, 1);
			petal.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.petals.forEach(rt.FreeParticle);
		this.petals.length = 0;
	}
}

/** an energy orb's look on each id: texture, scale, and Gensou's slower, lower fog */
function styleOrb(orb, id) {
	switch (id) {
		case EF.EF_CHOOKGI: {
			const lit = orb.columnIndex !== 0;
			orb.SetColor(lit ? 255 : 0, lit ? 255 : 0, lit ? 0 : 255);
			break;
		}
		case EF.EF_CHOOKGI_FIRE:
			orb.SetTexture('effect\\FireOrb.bmp');
			orb.scale = 2.299999952316284;
			break;
		case EF.EF_CHOOKGI_WIND:
			orb.SetTexture('effect\\LightningOrb.bmp');
			orb.scale = 2.299999952316284;
			break;
		case EF.EF_CHOOKGI_WATER:
			orb.SetTexture('effect\\WaterOrb.bmp');
			orb.scale = 1.2999999523162842;
			break;
		case EF.EF_CHOOKGI_GROUND:
			orb.SetTexture('effect\\StoneOrb.bmp');
			orb.scale = 2.299999952316284;
			break;
		case EF.EF_OB_GENSOU:
			orb.SetTexture('effect\\fog1.tga');
			orb.scale = 6;
			orb.speedParameter = 0.05000000074505806;
			orb.animationParameter = 4;
			orb.animationParameters[0] = 0;
			orb.animationParameters[1] = -8;
			orb.destinationBlend = 6;
			break;
	}
}

/**
 * Energy orbs (CEnergyOrbEffect; EF_CHOOKGI 228, EF_CHOOKGI_FIRE to _GROUND 735 to 738, EF_OB_GENSOU 1005): count
 * orbs (SetCount, opening them again) spread round the character 8 units out and 12 up, each mode quads deep (the
 * first a darker halo), circling 0.75 degrees a tick, bobbing and pulsing with their own phase and fading in over
 * 200 ticks; the charms are coloured, textured and sized by id, Gensou is a slow fog
 */
export class EnergyOrb extends CEffect {
	constructor() {
		super(0);
		this.count = 0;
		this.mode = 2;
		this.particles = [];
	}

	Open() {
		for (let i = 0; i < this.count; ++i) {
			const phase = Math.max(rt.rand() % 360, 0);
			const step = Math.max(rt.rand() % 3, 0);
			for (let j = 0; j < this.mode; ++j) {
				const orb = rt.CreateParticle(this.positionVector, 5);
				if (!orb) {
					continue;
				}
				orb.effectId = this.id;
				orb.rowIndex = i;
				orb.columnIndex = j;
				orb.groupIndex = 1;
				orb.angle = Math.imul(toInt(360 / this.count), i);
				orb.SetTexture('effect\\thunder_center.bmp');
				orb.alpha = 0;
				orb.scale = 0.800000011920929;
				orb.speedParameter = 0.15000000596046448;
				orb.animationParameter = 8;
				orb.phaseParameter = phase;
				orb.animationParameters[0] = step;
				orb.animationParameters[1] = -12;
				if (j === 0) {
					orb.destinationBlend = 6;
				}
				styleOrb(orb, this.id);
				this.particles.push(orb);
			}
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** the orb's place on its circle, bob and pulse, facing the camera */
	update(orb) {
		if (orb.elapsedFrames <= 200) {
			++orb.alpha;
		}
		const angle = f32(f32(orb.speedParameter * 5) + orb.angle);
		orb.angle = angle > 360 ? f32(angle - 360) : angle;
		if (orb.alpha <= 0) {
			return;
		}
		const facing = new Matrix();
		facing.MakeXRotation(radians(rt.g_modeMgr.GetGameMode().camera.camera.pitch));
		facing.AppendXRotation(PI);
		const scale = orb.scale;
		orb.phaseParameter = toInt(f32(orb.phaseParameter + orb.animationParameters[0])) % 360;
		const sine = rt.g_angleTables[786 + orb.phaseParameter];
		let pulse = f32(f32(scale * 0.10000000149011612) * sine);
		if (this.mode > 1 && orb.columnIndex === 0) {
			// the halo pulses a tenth more (the client's 0.1 is a double here)
			pulse = f32(scale * 0.1 + pulse);
		}
		const size = f32(scale + pulse);
		const grow = new Matrix();
		grow.SetScale(size, size, size);
		const wave = f32(sine * 0.6000000238418579);
		const around = toInt(orb.angle);
		const radius = f32(wave + orb.animationParameter);
		const place = new Matrix();
		place.MakeTranslate(
			f32(radius * rt.g_angleTables[1508 + around]),
			f32(f32(wave * orb.animationParameters[0]) + orb.animationParameters[1]),
			f32(radius * rt.g_angleTables[786 + around])
		);
		const scaled = new Matrix();
		scaled.Compose(grow, facing);
		const result = new Matrix();
		result.Compose(scaled, place);
		assignStruct(orb.transform, result);
	}

	OnProcess() {
		for (const orb of this.particles) {
			orb.position.x = this.position[0];
			orb.position.y = this.position[1];
			orb.position.z = this.position[2];
			this.update(orb);
			++orb.elapsedFrames;
		}
	}

	Render() {
		for (const orb of this.particles) {
			orb.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	/** a new number of orbs opens them again (the old ones stay) */
	SetCount(value) {
		if (this.count !== value) {
			this.count = value;
			this.Open();
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

registerAllocator(EF.EF_ROTATE_HUUMARANKA, RotateItem);
for (const id of [
	EF.EF_CHOOKGI,
	EF.EF_CHOOKGI_FIRE,
	EF.EF_CHOOKGI_WIND,
	EF.EF_CHOOKGI_WATER,
	EF.EF_CHOOKGI_GROUND,
	EF.EF_OB_GENSOU
]) {
	registerAllocator(id, EnergyOrb);
}
registerAllocator(EF.EF_CHERRYBLOSSOM, CherryBlossom);
registerAllocator(EF.EF_SOUL_COLLECT, SoulCollect);
for (const id of [EF.EF_SUN_STANCE, EF.EF_LUNAR_STANCE, EF.EF_STAR_STANCE, EF.EF_UNIVERSE_STANCE]) {
	registerAllocator(id, SunStance);
}
registerAllocator(EF.EF_SOUL_UNITY, SoulUnity);
