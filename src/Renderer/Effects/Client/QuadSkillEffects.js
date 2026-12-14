/**
 * Renderer/Effects/Client/QuadSkillEffects.js
 *
 * Skill and status effects the client draws with its CEffect classes (EffectLists) out of a few textured quads
 * (CParticle):
 * - the warning plane (CWarningPlaneEffect; EF_WARNING_PLANE 1114): red warning_plane.tga squares, 2.5 units, flat
 *   on the ground where the client adds them, breathing between alpha 50 and 250 until the effect expires;
 * - Niflheim's casting cylinder (CCylinderEffect; EF_NIFLHEIM_CAST_CYLINDER 2077): nip_cast.tga wrapped round a
 *   cylinder of 21 columns, 4.5 units across, leaning 70 degrees out to 25 units, turning 3 degrees a tick;
 * - the frostbite screen (CFullScreenEffect; EF_FROSTBITE_SCREEN 2272): frostbite_screen.tga over the whole
 *   screen, mirrored into its four quarters;
 * - Rich's coins (CRichsCoinEffect; EF_RL_B_TRAP 1135): up to five spinning coins (rcoin1 to rcoin5.bmp, the frame
 *   facing the camera) circling the character 7 units out and 10 up, and a light (light.bmp) for each coin past
 *   five;
 * - the map's chains (CMapChainEffect; EF_MAPCHAIN 1024): five tilted bands of hero_005.tga rings, each six
 *   rings of 21 segments twice over (the second brightening the first, fading out and in every 600 ticks),
 *   turning a degree a tick.
 *
 * Written for roBrowser to draw what the official client draws (its MonsterSkillEffects.cpp and MapChainEffect.cpp),
 * checked frame by frame against the reference port of those classes (tests/renderer/QuadSkillEffectsDiff.test.js).
 * The numbers are single precision, rounded at each step, with the client's sine and cosine tables where it uses
 * them.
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

/** the camera's yaw turned back, in the client's float radians */
const facingCamera = () => f32(f32(rt.g_modeMgr.GetGameMode().camera.camera.yaw / -180) * PI);

function setCorner(vertex, x, y, z) {
	vertex.x = x;
	vertex.y = y;
	vertex.z = z;
}

/**
 * The warning plane (CWarningPlaneEffect): red squares of warning_plane.tga (2.5 units, alpha 150 at first) laid
 * flat on the ground where the client adds them (AddPlane), all breathing together between alpha 50 and 250, 2 a
 * tick; drawn only once the effect has an expiry time, and gone after it (or with its actor).
 */
export class WarningPlane extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.fadingIn = 0;
		this.expireTime = 0;
	}

	/** a square at the place */
	AddPlane(position) {
		const plane = rt.CreateParticle(this.positionVector, 5);
		if (!plane) {
			return;
		}
		plane.SetTexture('warning_plane.tga');
		plane.effectId = this.id;
		plane.groupIndex = 1;
		plane.columnIndex = 0;
		plane.rowIndex = 0;
		plane.scale = 2.5;
		plane.alpha = 150;
		plane.SetColor(255, 0, 0);
		plane.position.x = f32(position.x);
		plane.position.y = f32(position.y);
		plane.position.z = f32(position.z);
		plane.InitParticleQuad(plane.vertices);
		this.emitters.push(plane);
	}

	IsAlive() {
		if (this.expireTime !== 0 && this.expireTime < rt.timeGetTime()) {
			return false;
		}
		return this.ActorExists();
	}

	OnProcess() {
		for (const plane of this.emitters) {
			if (this.expireTime !== 0) {
				// flat (turned a quarter about x), turned back from the camera, scaled in its plane
				const rotation = new Matrix();
				rotation.MakeXRotation(1.570796012878418);
				rotation.AppendYRotation(facingCamera());
				const scale = new Matrix();
				scale.SetScale(plane.scale, plane.scale, 1);
				const transform = new Matrix();
				transform.Compose(scale, rotation);
				assignStruct(plane.transform, transform);
				// the effect's one fading flag turns at whichever square reaches 250 or 50 first
				if (this.fadingIn === 1) {
					plane.alpha += 2;
					if (plane.alpha >= 250) {
						this.fadingIn = 0;
					}
				} else {
					plane.alpha -= 2;
					if (plane.alpha <= 50) {
						this.fadingIn = 1;
					}
				}
			}
			++plane.elapsedFrames;
		}
	}

	Render() {
		if (this.expireTime === 0) {
			return;
		}
		for (const plane of this.emitters) {
			plane.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** a column edge of the cylinder at the angle (CylinderSlice::ComputePoints): its foot on the circle, its top */
function cylinderEdge(angle, radius, pitch, height) {
	const s = f32(Math.sin(f32(angle)));
	const c = f32(Math.cos(f32(angle)));
	const pitchSin = f32(Math.sin(pitch));
	const pitchCos = f32(Math.cos(pitch));
	const footX = f32(c * radius);
	const footZ = f32(s * radius);
	return {
		footX,
		footZ,
		topX: f32(f32(pitchCos * height * c) + footX),
		topY: f32(height * -pitchSin),
		topZ: f32(f32(s * (height * pitchCos)) + footZ)
	};
}

/**
 * Niflheim's casting cylinder (CCylinderEffect): 21 columns, each a 21st of nip_cast.tga, round a circle 4.5 units
 * out at the character's feet, leaning out 70 degrees to 25 units; it turns 3 degrees (0.0524 radians) a tick and
 * lasts 60 milliseconds. Under another id the columns keep a particle's defaults and have no texture.
 */
export class Cylinder extends CEffect {
	constructor() {
		super(0);
		this.startTime = 0;
		this.emitters = [];
	}

	IsAlive() {
		return (this.startTime + this.effectLifetime) >>> 0 >= rt.timeGetTime();
	}

	Open() {
		this.startTime = rt.timeGetTime();
		for (let column = 0; column < 21; ++column) {
			const quad = rt.CreateParticle(this.positionVector, 5);
			if (!quad) {
				continue;
			}
			quad.effectId = this.id;
			quad.columnIndex = column;
			quad.rowIndex = 0;
			quad.groupIndex = 1;
			quad.InitParticleQuad(quad.vertices);
			quad.angle = 0;
			if (this.id === EF.EF_NIFLHEIM_CAST_CYLINDER) {
				quad.SetTexture('effect\\nipelheim\\nipelheim_cast\\nip_cast.tga');
				quad.scale = 4.5;
				quad.phaseParameter = 70;
				quad.animationParameter = 25;
				quad.speedParameter = 0.052359871566295624;
				quad.sourceBlend = 5;
				quad.destinationBlend = 6;
			}
			this.emitters.push(quad);
		}
	}

	OnProcess() {
		for (const quad of this.emitters) {
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			const turned = quad.angle;
			const pitch = f32(f32(quad.phaseParameter / 180) * PI);
			// the column's two edges, 2 pi / 21 apart (the client adds in double before its float sine)
			const start = quad.columnIndex * 0.29919925332069397 + turned;
			const front = cylinderEdge(start, quad.scale, pitch, quad.animationParameter);
			const back = cylinderEdge(start + 0.29919925332069397, quad.scale, pitch, quad.animationParameter);
			setCorner(quad.vertices[0], front.topX, front.topY, front.topZ);
			setCorner(quad.vertices[2], front.footX, 0, front.footZ);
			setCorner(quad.vertices[1], back.topX, back.topY, back.topZ);
			setCorner(quad.vertices[3], back.footX, 0, back.footZ);
			quad.angle = f32(quad.speedParameter + turned);
		}
	}

	Render() {
		for (const quad of this.emitters) {
			const part = quad.columnIndex;
			quad.Render(0, 0, 1, f32(part / 21), f32((part + 1) / 21), 0, 1);
		}
	}

	Close() {
		this.emitters.forEach(rt.FreeParticle);
		this.emitters.length = 0;
	}
}

/** a screen-space vertex (SetScreenVertex): in front of everything, opaque black specular */
function screenVertex(vertex, x, y, color, u, v) {
	vertex.x = x;
	vertex.y = y;
	vertex.z = 9.999999974752427e-7;
	vertex.rhw = 0.9999989867210388;
	vertex.diffuse = color;
	vertex.specular = 0xff000000;
	vertex.u = u;
	vertex.v = v;
}

/**
 * The frostbite screen (CFullScreenEffect): frostbite_screen.tga in each quarter of the screen, mirrored about
 * the screen's centre lines (the image's left edge along the middle, its top along the screen's top and bottom); kept (retained, one per
 * actor) while its actor exists. Another id, or a pool run out, leaves it unloaded and gone.
 */
export class FullScreen extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.loaded = 1;
	}

	Open() {
		if (this.id !== EF.EF_FROSTBITE_SCREEN) {
			this.loaded = 0;
			return;
		}
		this.retained = 1;
		for (let quarter = 0; quarter < 4; ++quarter) {
			const quad = rt.CreateParticle(this.positionVector, 0x201);
			if (!quad) {
				this.loaded = 0;
				return;
			}
			quad.effectId = this.id;
			quad.columnIndex = quarter;
			quad.rowIndex = 0;
			quad.groupIndex = 1;
			quad.SetTexture('effect\\state_effect\\frostbite\\frostbite_screen\\frostbite_screen.tga');
			quad.sourceBlend = 5;
			quad.destinationBlend = 6;
			quad.alpha = 0xff;
			this.particles.push(quad);
		}
	}

	IsAlive() {
		return this.loaded === 1 && this.ActorExists();
	}

	Render() {
		const view = rt.g_renderer.viewport;
		for (const quad of this.particles) {
			const primitive = quad.primitive;
			const texture = quad.texture;
			primitive.texture = texture;
			const left = f32(rt.g_textureOffsetX / texture.TextureWidth());
			const right = f32(f32(texture.Width() + rt.g_textureOffsetX) / texture.TextureWidth());
			const top = f32(rt.g_textureOffsetY / texture.TextureHeight());
			const bottom = f32(f32(texture.Height() + rt.g_textureOffsetY) / texture.TextureHeight());
			const color = ((quad.alpha << 24) | (quad.red << 16) | (quad.green << 8) | quad.blue) >>> 0;
			// the quarter's left or right half (x0 to x1), top or bottom (y0 to y1); the image's corner at the centre
			const right1 = quad.columnIndex & 1;
			const lower = quad.columnIndex >> 1;
			const x0 = right1 ? view.centerX : 0;
			const x1 = right1 ? view.width : view.centerX;
			const y0 = lower ? view.centerY : 0;
			const y1 = lower ? view.height : view.centerY;
			const u0 = right1 ? left : right;
			const u1 = right1 ? right : left;
			const v0 = lower ? bottom : top;
			const v1 = lower ? top : bottom;
			const vertices = primitive.quad;
			screenVertex(vertices[0], x0, y0, color, u0, v0);
			screenVertex(vertices[1], x1, y0, color, u1, v0);
			screenVertex(vertices[2], x0, y1, color, u0, v1);
			screenVertex(vertices[3], x1, y1, color, u1, v1);
			primitive.sourceBlend = quad.sourceBlend >>> 0;
			primitive.destinationBlend = quad.destinationBlend >>> 0;
			rt.g_renderer.Submit(primitive, quad.flags);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * Rich's coins (CRichsCoinEffect): the coins the client counts (coinCount, set before it opens the effect again):
 * up to five coins spread round a circle 7 units out and 10 up, turning 0.015 radians a tick, each showing the
 * frame of rcoin1 to rcoin5.bmp for its angle to the camera; past five, a light.bmp (1.5 times, alpha 70) for each
 * more, 72 degrees apart.
 */
export class RichsCoin extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.coins = [];
		this.coinCount = 0;
	}

	Open() {
		const count = Math.min(this.coinCount, 5);
		for (let index = 0; index < count; ++index) {
			const coin = rt.CreateParticle(this.positionVector, 5);
			if (coin) {
				coin.SetTexture('effect\\rl_richs_coin_b\\rcoin1.bmp');
				coin.animationParameter = f32(f32(f32(Math.imul(toInt(360 / count), index) / 180) * PI) - 10);
				coin.animationParameters[0] = 0;
				coin.InitParticleQuad(coin.vertices);
				this.particles.push(coin);
			}
		}
		for (let index = 0; index < this.coinCount - 5; ++index) {
			const light = rt.CreateParticle(this.positionVector, 5);
			if (light) {
				light.SetTexture('effect\\rl_richs_coin_b\\light.bmp');
				light.animationParameter = f32(f32(f32((index * 72) / 180) * PI) - 10);
				light.animationParameters[0] = 0;
				light.scale = 1.5;
				const scale = new Matrix();
				scale.SetScale(1.5, 1.5, 1);
				assignStruct(light.transform, scale);
				light.alpha = 70;
				light.InitParticleQuad(light.vertices);
				this.coins.push(light);
			}
		}
	}

	/** the next step round the circle: its angle */
	circle(quad) {
		const angle = f32(quad.animationParameter + 0.014999999664723873);
		quad.animationParameter = angle;
		quad.position.x = f32(f32(f32(Math.sin(angle)) * 7) + this.position[0]);
		quad.position.y = f32(this.position[1] - 10);
		quad.position.z = f32(f32(f32(Math.cos(angle)) * 7) + this.position[2]);
		return angle;
	}

	OnProcess() {
		for (const coin of this.particles) {
			const angle = this.circle(coin);
			let degrees = f32(f32(f32(angle / PI) * 180) - rt.g_modeMgr.GetGameMode().camera.camera.yaw);
			if (degrees > 360) {
				degrees = toInt(degrees) % 360;
			}
			while (degrees < 0) {
				degrees = f32(degrees + 360);
			}
			const frame = toInt(f32(degrees / 36));
			coin.SetTexture(`effect\\rl_richs_coin_b\\rcoin${(frame % 5) + 1}.bmp`);
			++coin.elapsedFrames;
		}
		for (const light of this.coins) {
			this.circle(light);
			++light.elapsedFrames;
		}
	}

	Render() {
		for (const quad of this.particles) {
			quad.Render(0, 0, 1, 0, 1, 0, 1);
		}
		for (const quad of this.coins) {
			quad.Render(0, 0, 1, 0, 1, 0, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
		this.coins.forEach(rt.FreeParticle);
		this.coins.length = 0;
	}
}

/** the tilts (degrees from the ground) of the map chain's five bands */
const CHAIN_TILTS = [25, 50, 95, 120, 165];

/**
 * The map's chains (CMapChainEffect): five bands (tilted 25, 50, 95, 120 and 165 degrees) of six rings each,
 * 60 degrees apart, 14 units out and 14 up, of 21 segments of hero_005.tga 20 units wide (the first only starts
 * the edge), each band drawn twice: once darkening, then brightening at alpha 255 that fades out 3 a tick from
 * the 251st tick of every 600 and back in after. Every ring turns a degree a tick.
 */
export class MapChain extends CEffect {
	constructor() {
		super(0);
		this.corners = [
			{ x: 0, y: 0, z: 0 },
			{ x: 0, y: 0, z: 0 }
		];
		this.particles = [];
	}

	Open() {
		for (const tilt of CHAIN_TILTS) {
			for (let bright = 0; bright < 2; ++bright) {
				for (let ring = 0; ring < 6; ++ring) {
					for (let column = 0; column < 21; ++column) {
						const segment = rt.CreateParticle(this.positionVector, 5);
						if (!segment) {
							continue;
						}
						segment.rowIndex = bright * 6 + ring;
						segment.effectId = this.id;
						segment.columnIndex = column;
						segment.groupIndex = 1;
						segment.speedParameter = 10;
						segment.scale = 14;
						segment.angle = ring * 60;
						segment.phaseParameter = tilt;
						segment.alpha = 255;
						segment.angleParameter = 60;
						segment.animationParameter = -14;
						segment.animationParameters[0] = 1;
						if (bright) {
							segment.sourceBlend = 5;
							segment.destinationBlend = 7;
						} else {
							segment.destinationBlend = 6;
						}
						segment.InitParticleQuad(segment.vertices);
						segment.SetTexture('effect\\hero_005.tga');
						this.particles.push(segment);
					}
				}
			}
		}
	}

	/** what the map's EffectTool sets (its area, scale, alpha and heights), on every segment */
	ResetParticles() {
		for (const segment of this.particles) {
			segment.flags = 5;
			segment.position.x = this.position[0];
			segment.position.y = this.position[1];
			segment.position.z = this.position[2];
			segment.speedParameter = this.areaSize;
			segment.scale = this.scaleParameter;
			segment.alpha = this.baseAlpha;
			segment.animationParameter = this.heights[0];
			segment.animationParameters[0] = this.heights[1];
			segment.sourceBlend = 5;
			segment.destinationBlend = 7;
			segment.InitParticleQuad(segment.vertices);
			segment.elapsedFrames = 0;
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const segment of this.particles) {
			segment.position.x = this.position[0];
			segment.position.y = this.position[1];
			segment.position.z = this.position[2];
			let angle = f32(segment.animationParameters[0] + segment.angle);
			if (angle >= 360) {
				angle = f32(angle - 360);
			}
			segment.angle = angle;
			if (segment.rowIndex > 5) {
				const alpha = segment.alpha + (segment.elapsedFrames % 600 <= 250 ? 3 : -3);
				segment.alpha = Math.max(Math.min(alpha, 255), 0);
			}
			const rotation = new Matrix();
			rotation.MakeYRotation(facingCamera());
			assignStruct(segment.transform, rotation);
			// the segment's edge: round its ring (step degrees a segment), tilted out of the ground by its band's tilt
			const column = segment.columnIndex;
			const at = toInt(f32(Math.imul(toInt(f32(segment.angleParameter / 20)), column) + segment.angle)) % 360;
			const tilt = segment.phaseParameter;
			const centerX = f32(f32(sin(tilt) * segment.scale) * cos(at));
			const centerZ = f32(f32(segment.scale * cos(tilt)) * cos(at));
			const centerY = f32(segment.scale * sin(at));
			const sideX = f32(segment.speedParameter * cos(tilt));
			const sideZ = f32(-sin(tilt) * segment.speedParameter);
			const inner = {
				x: f32(centerX - sideX),
				y: f32(centerY + segment.animationParameter),
				z: f32(centerZ - sideZ)
			};
			const outer = {
				x: f32(sideX + centerX),
				y: f32(centerY + segment.animationParameter),
				z: f32(sideZ + centerZ)
			};
			setCorner(segment.vertices[1], inner.x, inner.y, inner.z);
			setCorner(segment.vertices[3], outer.x, outer.y, outer.z);
			if (column !== 0) {
				const [lastOuter, lastInner] = this.corners;
				setCorner(segment.vertices[0], lastInner.x, lastInner.y, lastInner.z);
				setCorner(segment.vertices[2], lastOuter.x, lastOuter.y, lastOuter.z);
			}
			this.corners = [outer, inner];
			++segment.elapsedFrames;
		}
	}

	Render() {
		for (const segment of this.particles) {
			const column = segment.columnIndex;
			if (column <= 0) {
				continue;
			}
			if (segment.rowIndex < 6) {
				segment.destinationBlend = 6;
			}
			segment.Render(0, 0, 1, f32((column - 1) / 21), f32(column / 21), 1, 1);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

registerAllocator(EF.EF_WARNING_PLANE, WarningPlane);
registerAllocator(EF.EF_NIFLHEIM_CAST_CYLINDER, Cylinder);
registerAllocator(EF.EF_FROSTBITE_SCREEN, FullScreen);
registerAllocator(EF.EF_RL_B_TRAP, RichsCoin);
registerAllocator(EF.EF_MAPCHAIN, MapChain);
