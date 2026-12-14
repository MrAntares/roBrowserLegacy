/**
 * Renderer/Effects/Client/GroundRangeEffects.js
 *
 * Range marks on the ground the client draws with its CEffect classes (EffectLists), each a textured quad
 * (CParticle):
 * - the square range (CSquareRangeEffect; the client's list gives it EF_KG_KAGEHUMI 991): SquareRange.tga lying
 *   flat, 2.5 units a unit of size; Kagehumi's is 7 units, grey, darkening what is under it (destination blend 6),
 *   for 300 ticks;
 * - the cell range (CCellRangeEffect; EF_KO_MAKIBISHI 1007): a quad on each cell within its actor's range,
 *   5 units apart, on the ground and turned to face the camera's pitch; Makibishi's show makibishi.bmp, 2.5
 *   units, darkening (the Zenkai ids would cycle water, stone, fire or lightning frames, but the client's list
 *   gives them no class);
 * - Bind Trap (CBindTrapEffect; EF_BIND_TRAP1 to 3, 1069 to 1071): hero_011.tga flat on the ground, 9, 15 or 21
 *   units, turned with the camera;
 * - Evil Land (CEvilLandEffect; EF_EVILLAND 1555): level × level ground cells of demonground.tga, scrolling;
 * - Unlimit's floor (CCommonFloorEffect; EF_RA_UNLIMIT 1056): two turning ra_unlimit.tga quads on the ground.
 *
 * Written for roBrowser to draw what the official client draws (its SquareRangeEffect.cpp,
 * CellRangeEffect.cpp, BindTrapEffect.cpp,
 * EvilLandEffect.cpp and CommonFloorEffect.cpp), checked frame by frame against the reference port of those classes
 * (tests/renderer/GroundRangeEffectsDiff.test.js). The numbers are single precision, rounded at each step.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, assignStruct, toInt } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** a quad particle's flags: alpha blended (1), with depth (4) */
const QUAD_FLAGS = 5;
/** the textures the Zenkai cells cycle through, by id */
const ZENKAI_TEXTURES = {
	[EF.EF_KO_ZENKAI_WATER]: 'water',
	[EF.EF_KO_ZENKAI_LAND]: 'stone',
	[EF.EF_KO_ZENKAI_FIRE]: 'fire',
	[EF.EF_KO_ZENKAI_WIND]: 'lightning'
};

function identity() {
	const matrix = new Matrix();
	matrix.values.set(rt.g_identityMatrix);
	return matrix;
}

/** a quad's transform: scaled in x and y by its scale, then turned */
function scaledThen(particle, rotation) {
	const scale = identity();
	scale.SetScale(particle.scale, particle.scale, 1);
	const transform = new Matrix();
	transform.Compose(scale, rotation);
	assignStruct(particle.transform, transform);
}

/** a whole quad, textured edge to edge */
function renderQuad(particle) {
	particle.Render(0, 0, 1, 0, 1, 0, 1);
}

function tag(particle, id, column, row) {
	particle.effectId = id;
	particle.columnIndex = column;
	particle.rowIndex = row;
	particle.groupIndex = 1;
}

/**
 * The square range (CSquareRangeEffect): one quad lying flat at the effect's place, size × 2.5 units (the size
 * set again when resize is set); Kagehumi's lasts 300 ticks, the others for ever
 */
export class SquareRange extends CEffect {
	constructor() {
		super(0);
		this.size = 1;
		this.resize = 0;
		this.particles = [];
	}

	Open() {
		const kagehumi = this.id === EF.EF_KG_KAGEHUMI;
		if (kagehumi) {
			this.size = 7;
		}
		const quad = rt.CreateParticle(this.positionVector, QUAD_FLAGS);
		if (!quad) {
			return;
		}
		quad.alpha = 255;
		quad.SetColor(255, 255, 255);
		quad.SetTexture('effect\\SquareRange.tga');
		quad.scale = f32(this.size * 2.5);
		if (kagehumi) {
			this.effectLifetime = 300;
			quad.SetColor(92, 92, 92);
			quad.destinationBlend = 6;
		}
		this.particles.push(quad);
	}

	IsAlive() {
		return this.id === EF.EF_KG_KAGEHUMI ? !this.IsFinished() : true;
	}

	OnProcess() {
		for (const quad of this.particles) {
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			if (this.resize) {
				quad.scale = f32(this.size * 2.5);
				this.resize = 0;
			}
			const flat = identity();
			flat.MakeXRotation(1.570796012878418);
			scaledThen(quad, flat);
			++quad.elapsedFrames;
		}
	}

	Render() {
		this.particles.forEach(renderQuad);
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * The cell range (CCellRangeEffect): a quad on every cell within its actor's range (none without its actor),
 * cellSize apart, 1.2 units into the ground there, tilted by the camera's pitch and turned over; 8 units, with
 * the effect's texture (re-picked as it draws)
 */
export class CellRange extends CEffect {
	constructor() {
		super(0);
		this.cellSize = 5;
		this.particles = [];
	}

	Open() {
		const owner = rt.FindRenderObject(this.actor);
		if (!owner) {
			return;
		}
		const range = owner.range;
		for (let row = -range; row <= range; ++row) {
			for (let column = -range; column <= range; ++column) {
				const quad = rt.CreateParticle(this.positionVector, QUAD_FLAGS);
				if (quad) {
					tag(quad, this.id, column, row);
					quad.alpha = 255;
					quad.SetColor(255, 255, 255);
					quad.SetTexture('effect\\torch_violet08.bmp');
					quad.scale = 8;
					this.particles.push(quad);
				}
			}
		}
	}

	OnProcess() {
		const mode = rt.g_modeMgr.GetGameMode();
		for (const quad of this.particles) {
			const x = f32(f32(quad.columnIndex * this.cellSize) + this.position[0]);
			const z = f32(f32(quad.rowIndex * this.cellSize) + this.position[2]);
			quad.position.x = x;
			quad.position.y = f32(mode.scene.terrain.Height(x, z) - 1.2000000476837158);
			quad.position.z = z;
			const facing = identity();
			facing.MakeXRotation(f32(f32(mode.camera.camera.pitch / 180) * PI));
			facing.AppendXRotation(PI);
			scaledThen(quad, facing);
			++quad.elapsedFrames;
		}
	}

	/** the cell's texture: Zenkai's frames 1 to 3, 10 ticks each (offset by the column); Makibishi's spikes */
	cellTexture(quad) {
		if (this.id === EF.EF_KO_MAKIBISHI) {
			quad.scale = 2.5;
			quad.destinationBlend = 6;
			quad.SetTexture('effect\\makibishi.bmp');
			return;
		}
		const name = ZENKAI_TEXTURES[this.id];
		if (name) {
			const frame = (toInt((quad.elapsedFrames + quad.columnIndex) / 10) % 3) + 1;
			quad.SetTexture(`effect\\${name}-${frame}.bmp`);
		}
	}

	Render() {
		for (const quad of this.particles) {
			this.cellTexture(quad);
			renderQuad(quad);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** the size step of each Bind Trap id (9, 15 or 21 units) */
const BIND_TRAP_STEPS = { [EF.EF_BIND_TRAP1]: 0, [EF.EF_BIND_TRAP2]: 1, [EF.EF_BIND_TRAP3]: 2 };

/**
 * Bind Trap (CBindTrapEffect): hero_011.tga flat on the ground at the trap, 9, 15 or 21 units by id, turned with
 * the camera's yaw; it lasts while its actor is there
 */
export class BindTrap extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
		this.effectLifetime = 8000;
	}

	Open() {
		const step = BIND_TRAP_STEPS[this.id];
		if (step === undefined) {
			return;
		}
		const quad = rt.CreateParticle(this.positionVector, QUAD_FLAGS);
		if (!quad) {
			return;
		}
		quad.SetTexture('effect\\hero_011.tga');
		tag(quad, this.id, 0, 0);
		quad.alpha = 255;
		quad.angle = 0;
		quad.phaseParameter = 0;
		quad.scale = f32(f32(step * 6) + 9);
		quad.InitParticleQuad(quad.vertices);
		this.particles.push(quad);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		const yaw = rt.g_modeMgr.GetGameMode().camera.camera.yaw;
		for (const quad of this.particles) {
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			const flat = identity();
			flat.MakeXRotation(1.570796012878418);
			flat.AppendYRotation(f32(f32(yaw / -180) * PI));
			scaledThen(quad, flat);
			++quad.elapsedFrames;
		}
	}

	Render() {
		this.particles.forEach(renderQuad);
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/** a texture's image over its texture's size, split in `parts` (u, v) */
function imageSteps(texture, parts) {
	return [
		f32(f32(texture.ImageWidth() / texture.TextureWidth()) / parts),
		f32(f32(texture.ImageHeight() / texture.TextureHeight()) / parts)
	];
}

/**
 * Evil Land (CEvilLandEffect; EF_EVILLAND 1555): a square of level × level ground cells centred on the effect's
 * cell, each drawn on the cell's own corners (CMultiTexParticle) with its share of demonground.tga and of its
 * alpha (demonground_alpha_translucent.tga); the ground texture scrolls down 0.001 a tick
 */
export class EvilLand extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		const ground = rt.g_texMgr.Load('effect\\EVILLAND\\demonground.tga', 0, 0, 1, 0);
		const [groundU, groundV] = imageSteps(ground, this.effectLevel);
		const alpha = rt.g_texMgr.Load('effect\\EVILLAND\\demonground_alpha_translucent.tga', 0, 0, 1, 0);
		const [alphaU, alphaV] = imageSteps(alpha, this.effectLevel);
		const size = this.effectLevel;
		for (let row = 0; row < size; ++row) {
			for (let column = 0; column < size; ++column) {
				const cell = rt.CreateMultiTexParticle(this.positionVector, -1);
				if (!cell) {
					continue;
				}
				cell.effectId = this.id;
				cell.rowIndex = row;
				cell.columnIndex = column;
				cell.groupIndex = 1;
				cell.texture1 = ground;
				cell.texture2 = alpha;
				// corners: top left, top right, bottom left, bottom right
				[
					[column, row],
					[column + 1, row],
					[column, row + 1],
					[column + 1, row + 1]
				].forEach(([u, v], i) => {
					cell.uv1[i][0] = f32(u * groundU);
					cell.uv1[i][1] = f32(v * groundV);
					cell.uv2[i][0] = f32(u * alphaU);
					cell.uv2[i][1] = f32(v * alphaV);
				});
				cell.AllocateVertices(4);
				this.particles.push(cell);
			}
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const cell of this.particles) {
			cell.offsetV = f32(cell.offsetV + 0.0010000000474974513);
		}
	}

	Render() {
		const mode = rt.g_modeMgr.GetGameMode();
		if (!mode) {
			return;
		}
		const column = { v: 0 };
		const row = { v: 0 };
		mode.WorldCell(this.position[0], this.position[2], column, row);
		const half = toInt(this.effectLevel / 2);
		for (const cell of this.particles) {
			cell.Render(cell.columnIndex - half + column.v, cell.rowIndex - half + row.v);
		}
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

/**
 * Unlimit's floor (CCommonFloorEffect; EF_RA_UNLIMIT 1056): two ra_unlimit.tga quads, 15 units, flat on the ground,
 * faint (alpha 90), half a turn apart and turning 6 degrees a tick, while its actor is there. A map's script may
 * colour it, give it another texture or set it up again (ResetParticles: its scale, angle, alpha, blend 5 / 7).
 */
export class CommonFloor extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		for (let i = 0; i < 2; ++i) {
			const quad = rt.CreateParticle(this.positionVector, QUAD_FLAGS);
			if (!quad) {
				continue;
			}
			quad.SetTexture('effect\\ra_unlimit.tga');
			tag(quad, this.id, i, 0);
			quad.alpha = 90;
			quad.angle = i * 180;
			quad.phaseParameter = i * 180;
			quad.speedParameter = 6;
			quad.scale = 15;
			quad.InitParticleQuad(quad.vertices);
			this.particles.push(quad);
		}
	}

	SetColor(red, green, blue) {
		for (const quad of this.particles) {
			quad.SetColor(red, green, blue);
		}
	}

	SetParticleTexture(name) {
		for (const quad of this.particles) {
			quad.SetTexture(name);
		}
	}

	/** set up again from the effect's script settings */
	ResetParticles() {
		for (const quad of this.particles) {
			quad.flags = QUAD_FLAGS;
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			quad.scale = this.scaleParameter;
			quad.angle = this.baseAngle;
			quad.phaseParameter = toInt(f32(quad.rowIndex * this.rotationParameter));
			quad.alpha = this.baseAlpha;
			quad.sourceBlend = 5;
			quad.destinationBlend = 7;
			quad.InitParticleQuad(quad.vertices);
			quad.elapsedFrames = 0;
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const quad of this.particles) {
			quad.position.x = this.position[0];
			quad.position.y = this.position[1];
			quad.position.z = this.position[2];
			let angle = toInt(f32(quad.speedParameter + quad.angle));
			if (angle >= 360) {
				angle -= 360;
			} else if (angle < 0) {
				angle += 360;
			}
			quad.angle = angle;
			const flat = identity();
			flat.MakeZRotation(f32(f32(angle / 180) * PI));
			flat.AppendXRotation(1.570796012878418);
			scaledThen(quad, flat);
			++quad.elapsedFrames;
		}
	}

	Render() {
		this.particles.forEach(renderQuad);
	}

	Close() {
		this.particles.forEach(rt.FreeParticle);
		this.particles.length = 0;
	}
}

registerAllocator(EF.EF_KG_KAGEHUMI, SquareRange);
registerAllocator(EF.EF_RA_UNLIMIT, CommonFloor);
registerAllocator(EF.EF_EVILLAND, EvilLand);
for (const id of Object.keys(BIND_TRAP_STEPS)) {
	registerAllocator(Number(id), BindTrap);
}
registerAllocator(EF.EF_KO_MAKIBISHI, CellRange);
