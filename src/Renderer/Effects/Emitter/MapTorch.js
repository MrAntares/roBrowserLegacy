/**
 * Renderer/Effects/Emitter/MapTorch.js
 *
 * A map's torch flames. The flame of effect ids 690 (EF_TORCH_RED), 691 (EF_TORCH_GREEN), 696 (EF_TORCH_PURPLE) and 689
 * (EF_DUST), placed by a map's .rsw (Endless Tower, the Nidhoggur's Nest and Old Glast Heim instances, the
 * battlegrounds and more).
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle
 * against the reference port of the client's effect (CRagEffect's TorchDust), frame by frame
 * (tests/renderer/MapTorchDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * How the flame behaves:
 * - It is one square, `distance` units from its centre to a corner (the record's first parameter, 20
 *   when it has none), standing 10 units above where the torch is placed and always facing the camera.
 * - It plays its textures (13 frames of effect\torch_red, torch_green or torch_violet, or 9 of
 *   effect\dust) one every 6 ticks (8 for the dust), over and over.
 * - It is drawn five times over in the same place, each time in another colour (white, light green,
 *   grey, dark grey and teal), each with the alpha 130 (100 for the dust), added onto what is behind it
 *   (source alpha / one) through the depth test. A map effect asking for other colours or another blend
 *   (the master's colour channels) gets those.
 * - It follows where its torch is, and lasts as long as the map's effects do.
 *
 * The sprite torch, effect id 47 (EF_TORCH, the Pyramids, Payon Cave, Glast Heim and many more), is the
 * sprite 이팩트	orch_01 playing its action instead:
 * - It stands 10 units above its torch, facing the camera, the record's first parameter times its size (1
 *   when it has none), and moves to its next frame every so many ticks (the record's second parameter, 1
 *   when it has none), over and over.
 * - Each cell is drawn in the colour and alpha its action gives it, alpha blended, through the depth test.
 * - It lasts 250 ticks; the map's effect maker lights a new one on its own timer.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and
 * cosine tables, and the random number it draws comes from the client's rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toInt8, toUint8, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the effect queue flags of every triangle (alpha blended, custom blend) */
export const FLAGS = 1 | 4;
/** a triangle's blend: source alpha / one, unless the master's colour channels say another destination */
const SOURCE_BLEND = 5;
const DESTINATION_BLEND = 2;
/** the flame's first corner, in degrees */
const FLAME_ANGLE = 135;
/** the colours it is drawn in, one over another */
export const COLORS = [
	[255, 255, 255],
	[125, 255, 125],
	[150, 150, 150],
	[50, 50, 50],
	[51, 153, 153]
];
/** 0.05 as the client's float holds it */
export const SWELL = 0.05000000074505806;
/** the sprite torch's sprite and action (이팩트\torch_01) */
const TORCH_SPRITE = '\xc0\xcc\xc6\xd1\xc6\xae\\torch_01.spr';
const TORCH_ACTION = '\xc0\xcc\xc6\xd1\xc6\xae\\torch_01.act';
/** the sprite torch's flame stands this far up from the torch */
const SPRITE_RISE = -10;
/** a sprite cell is drawn a little nearer than its depth */
const RHW_BIAS = 9.999999747378752e-5;
/** g_fireflyGroundOffset: the size of a flame whose record gives none */
const DEFAULT_DISTANCE = 20;

/** the kinds of flame: their textures, how many, and their alpha */
const KINDS = [
	{ name: 'effect\\dust', frames: 9, alpha: 100 },
	{ name: 'effect\\torch_red', frames: 13, alpha: 130 },
	{ name: 'effect\\torch_green', frames: 13, alpha: 130 },
	{ name: 'effect\\torch_violet', frames: 13, alpha: 130 }
];
const KIND_OF_ID = new Map([
	[EF.EF_DUST, 0],
	[EF.EF_TORCH_RED, 1],
	[EF.EF_TORCH_GREEN, 2],
	[EF.EF_TORCH_PURPLE, 3]
]);

export function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a point turned about the x axis, then the y axis (to face a camera) */
function turn(point, aboutX, aboutY) {
	const { y, z } = point;
	point.z = f(f(z * cosine(aboutX)) - f(y * sine(aboutX)));
	point.y = f(f(y * cosine(aboutX)) + f(z * sine(aboutX)));
	const { x, z: turned } = point;
	point.x = f(f(x * cosine(aboutY)) - f(turned * sine(aboutY)));
	point.z = f(f(turned * cosine(aboutY)) + f(x * sine(aboutY)));
}

/** a triangle's corner, projected */
function corner(point, view, color, u, v) {
	const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
	rt.g_renderer.Project(point, view.values, vertex);
	vertex.diffuse = color;
	vertex.u = u;
	vertex.v = v;
	return vertex;
}

/**
 * A square facing the camera, drawn once for each of its colours, one over another (the client's
 * RenderTeiFacingSlots, for one slot).
 *
 * @param {object} square
 * @param {number} square.size from its centre to a corner
 * @param {number} square.angle of its first corner, in degrees; the others follow a quarter turn apart
 * @param {number} square.aboutX the camera's pitch turn it faces
 * @param {number} square.aboutY the camera's yaw turn it faces
 * @param {object} [square.offset] added to each corner before its centre (vec3)
 * @param {object} square.base its centre (vec3)
 * @param {number} square.alpha 0 to 255
 * @param {object} square.texture
 * @param {Array} square.colors [red, green, blue] each
 * @param {Array} square.channels the master's colour channels (-1: its own)
 * @param {Array} square.triangles two RenderTriangles for each colour, reused
 */
export function drawFacingSquare({
	size,
	angle,
	aboutX,
	aboutY,
	offset,
	base,
	alpha,
	texture,
	colors,
	channels,
	triangles
}) {
	const view = cameraView();
	const corners = [0, 90, 180, 270].map(step => {
		const degrees = (angle - step + 360) % 360;
		const point = vec3(f(size * cosine(degrees)), 0, f(size * sine(degrees)));
		turn(point, aboutX, aboutY);
		if (offset) {
			point.x = f(offset.x + point.x);
			point.y = f(offset.y + point.y);
			point.z = f(offset.z + point.z);
		}
		point.x = f(point.x + base.x);
		point.y = f(point.y + base.y);
		point.z = f(point.z + base.z);
		return point;
	});
	// the square's corners as a quad: top left, top right, bottom right, bottom left
	const [topLeft, topRight, bottomRight, bottomLeft] = [corners[1], corners[0], corners[3], corners[2]];
	const destinationBlend = channels[3] !== -1 ? channels[3] : DESTINATION_BLEND;
	colors.forEach((color, index) => {
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const diffuse = (alpha * 0x1000000 + red * 0x10000 + green * 0x100 + blue) >>> 0;
		const halves = [
			[
				corner(topLeft, view, diffuse, 0, 1),
				corner(topRight, view, diffuse, 1, 1),
				corner(bottomRight, view, diffuse, 1, 0)
			],
			[
				corner(bottomLeft, view, diffuse, 0, 0),
				corner(bottomRight, view, diffuse, 1, 0),
				corner(topLeft, view, diffuse, 0, 1)
			]
		];
		halves.forEach((vertices, half) => {
			const triangle = triangles[index * 2 + half];
			triangle.vertices = vertices;
			triangle.texture = texture;
			triangle.sourceBlend = SOURCE_BLEND;
			triangle.destinationBlend = destinationBlend >>> 0;
			if (triangle.Visible()) {
				rt.g_renderer.SubmitTriangle(triangle, FLAGS);
			}
		});
	});
}

/** the flame: a square facing the camera that plays the textures */
export class TorchFlame extends Primitive {
	constructor() {
		super();
		this.textures = [];
		this.distance = 0;
		this.alpha = 0;
		this.frame = 0;
		this.ticks = 0;
		this.ticksPerFrame = 6;
		/** where the flame stands: the torch's x and z, until it first moves its height too */
		this.base = vec3();
		this.height = 0;
		/** the camera's turns the flame faces (360 - yaw, and 90 - pitch), as of its last tick */
		this.aboutY = 0;
		this.aboutX = 0;
		this.triangles = Array.from({ length: COLORS.length * 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} kind of KINDS
	 * @param {number} distance from the centre to a corner
	 * @param {object} position the torch's (vec3)
	 */
	light(kind, distance, position) {
		const { name, frames, alpha } = KINDS[kind];
		for (let i = 1; i <= frames; ++i) {
			this.textures.push(rt.g_texMgr.Load(`${name}${String(i).padStart(2, '0')}.bmp`, 0, 0, 1, 0));
		}
		this.distance = distance;
		this.alpha = alpha;
		this.ticksPerFrame = kind === 0 ? 8 : 6;
		this.base.x = position.x;
		this.base.z = position.z;
		this.height = f(position.y - 10);
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		this.aboutY = toInt16(360 - toInt16(camera.yaw));
		this.aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
		if (this.aboutX >= 360) {
			this.aboutX -= 360;
		}
		const torch = this.state.master.render.position;
		this.render.position.x = torch.x;
		this.render.position.y = torch.y;
		this.render.position.z = torch.z;
		++this.ticks;
		if (this.ticks % this.ticksPerFrame === 0) {
			this.frame = toInt8(this.frame + 1);
			if (this.frame >= this.textures.length) {
				this.frame = 0;
			}
		}
		this.base.x = torch.x;
		this.base.y = this.height;
		this.base.z = torch.z;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** submit the flame's triangles for the camera's view */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		drawFacingSquare({
			size: f(f(f(this.distance * sine(0)) * SWELL) + this.distance),
			angle: FLAME_ANGLE,
			aboutX: this.aboutX,
			aboutY: this.aboutY,
			base: this.base,
			alpha: this.alpha,
			texture: this.textures[this.frame],
			colors: COLORS,
			channels: this.state.master.state.colorChannels,
			triangles: this.triangles
		});
	}
}

/** the torch: places its flame, and keeps it where the torch is */
export class MapTorch extends Effect {
	OnProcess() {
		const torch = this.state.parent;
		if (!torch) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (torch.render.flagsResetPending === 1) {
			torch.render.flags = 0;
			torch.render.flagsResetPending = 0;
		}
		this.render.position.x = torch.render.position.x;
		this.render.position.y = torch.render.position.y;
		this.render.position.z = torch.render.position.z;
		if (this.state.stateCnt === 0) {
			this.light();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** its flame, on its first tick */
	light() {
		const flame = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE_ANI, vec3(), TorchFlame);
		flame.state.renderFlag = FLAGS;
		flame.state.duration = this.state.duration;
		const distance = this.state.param[0];
		flame.light(KIND_OF_ID.get(this.state.type), distance <= 0 ? DEFAULT_DISTANCE : distance, this.render.position);
		// the client turns the flame by a random angle it never uses
		rt.rand();
	}
}

/**
 * Submit a sprite's cells for the camera's view, standing at a point and facing the camera (the client's
 * RenderSegmentSprites2, for one segment)
 *
 * @param {object} primitive the sprite's (its sprite, action, frame and render flag)
 * @param {object} at where it stands (vec3)
 * @param {number} scale of the sprite
 * @param {function} colorOf a cell's colour (ARGB)
 * @param {number} [roll] added to each cell's rotation
 */
export function drawSpriteCells(primitive, at, scale, colorOf, roll = 0) {
	const view = cameraView().values;
	const sprite = primitive.GetSprite();
	const action = primitive.GetActRes();
	const depth = f(f(f(f(at.y * view[5]) + f(view[2] * at.x)) + f(view[8] * at.z)) + view[11]);
	const screenX = { v: 0 };
	const screenY = { v: 0 };
	const reciprocalDepth = { v: 0 };
	rt.g_renderer.ProjectViewport(at, view, screenX, screenY, reciprocalDepth);
	const distanceScale = { v: rt.g_renderer.ScaleDistance(reciprocalDepth.v) };
	// the master's actor's fade (a map's spot never fades)
	const master = primitive.state.master;
	if (master && master.state.parent) {
		master.state.parent.ScaleByFadePulse(distanceScale);
	}
	const ds = distanceScale.v;
	const { width: viewWidth, height: viewHeight } = rt.g_renderer.viewport;
	const frame = action.Frame(primitive.render.previousAnimation, primitive.render.curMotion);
	for (let index = 0; index < frame.cellCount; ++index) {
		const cell = frame.Cell(index);
		if (cell.image === -1) {
			continue;
		}
		const image = sprite.images[cell.imageType][cell.image];
		const width = Math.imul(image.doubleWidth + 1, image.width);
		const height = Math.imul(image.doubleHeight + 1, image.height);
		const top = f(cell.y * scale * cell.scaleY * ds + screenY.v);
		const bottom = f((height + cell.y) * scale * cell.scaleY * ds + screenY.v);
		if (top >= viewHeight || bottom <= 0) {
			continue;
		}
		const near = f(cell.x * scale * cell.scaleX * ds + screenX.v);
		const far = f((width + cell.x) * scale * cell.scaleX * ds + screenX.v);
		// a mirrored cell runs right to left
		const [left, right] = cell.mirrored & 1 ? [far, near] : [near, far];
		if (cell.mirrored & 1 ? right >= viewWidth || left <= 0 : left >= viewWidth || right <= 0) {
			continue;
		}
		const quad = makeStruct('SpriteQuad');
		quad.top = top;
		quad.left = left;
		quad.bottom = bottom;
		quad.right = right;
		quad.image = image;
		quad.bottomRhw = f(f(1 / f(f(f(bottom - screenY.v) * rt.cameraTangent()) + depth)) + RHW_BIAS);
		quad.topRhw = f(f(1 / f(f(f(top - screenY.v) * rt.cameraTangent()) + depth)) + RHW_BIAS);
		quad.color = colorOf(cell);
		quad.angle = f(cell.rotation + roll);
		primitive.DrawQuad(quad, rt.ref(sprite, 'palette'), primitive.state.renderFlag, 0, 0, 0);
	}
}

/** the sprite torch's flame: the sprite 이팩트	orch_01 playing its action, facing the camera */
export class TorchSpriteFlame extends Primitive {
	constructor() {
		super();
		/** where it is drawn: where the torch was when it was lit, until its first tick */
		this.drawnAt = vec3();
		this.scale = 1;
		this.ticksPerFrame = 1;
	}

	/**
	 * @param {number} scale of the sprite
	 * @param {number} ticksPerFrame between its frames
	 * @param {string} [sprite] its sprite
	 * @param {string} [action] its action
	 */
	light(scale, ticksPerFrame, sprite = TORCH_SPRITE, action = TORCH_ACTION) {
		this.scale = scale;
		this.ticksPerFrame = ticksPerFrame;
		this.drawnAt.x = this.render.position.x;
		this.drawnAt.y = this.render.position.y;
		this.drawnAt.z = this.render.position.z;
		this.SetSpriteName(sprite);
		this.SetActionName(action);
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const torch = this.state.master.render.position;
		this.drawnAt.x = f(torch.x + 0);
		this.drawnAt.y = f(f(torch.y + SPRITE_RISE) + 0);
		this.drawnAt.z = f(torch.z + 0);
		this.render.position.x = this.drawnAt.x;
		this.render.position.y = this.drawnAt.y;
		this.render.position.z = this.drawnAt.z;
		const action = this.GetActRes();
		if (this.state.stateCnt % this.ticksPerFrame === 0) {
			const frames = action.FrameCount(this.render.previousAnimation) | 0;
			this.render.curMotion = frames ? (this.render.curMotion + 1) % frames : 0;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** submit the sprite's cells for the camera's view, in the colours its action gives them */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		drawSpriteCells(this, this.drawnAt, this.scale, cell => {
			const { alpha, red, green, blue } = cell.colorChannels;
			return ((alpha << 24) + (red << 16) + (green << 8) + blue) >>> 0;
		});
	}
}

/** the sprite torch (EF_TORCH): its flame, as big and as fast as the record says */
export class MapSpriteTorch extends MapTorch {
	light() {
		const flame = this.LaunchEffectPrim(PP.PP_3DPARTICLE, vec3(), TorchSpriteFlame);
		flame.state.duration = this.state.duration;
		const param = this.state.param;
		if (param[0] <= 0) {
			param[0] = 1;
		}
		if (param[1] < 1) {
			param[1] = 1;
		}
		flame.light(param[0], toInt(param[1]));
	}
}

for (const id of KIND_OF_ID.keys()) {
	registerRagEffect(id, MapTorch);
}
registerRagEffect(EF.EF_TORCH, MapSpriteTorch);
