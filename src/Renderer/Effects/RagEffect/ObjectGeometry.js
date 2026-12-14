/**
 * Renderer/Effects/RagEffect/ObjectGeometry.js
 *
 * What the hand-written effects (Effect.js) and their primitives (Primitive.js) need of the client's CRenderObject:
 * drawing a sprite quad (DrawQuad), turning to face a spot (Face) and the distance to one along the ground
 * (CalcDist), and what effects ask of the actors they play on (ActorGeometry: the fade pulse, the heading between two
 * spots, the eight directions, the 3D distance, a quad drawn turned over). Written for roBrowser from the client's
 * GameObject.cpp, ActorGeometry.cpp and RenderObject.cpp; the generated port's RenderObject.gen.js is the reference
 * the tests compare against.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine.
 */

import * as rt from './CppRuntime.js';
import { makeStruct, toInt, toUint32, toUint8 } from './CppRuntime.js';

const f = Math.fround;

/**
 * The client's TransformVert (EffectPrimitiveSlots.cpp): a point on the screen, as a vertex (its depth, rhw...)
 *
 * @param {object} view a camera matrix (its .values)
 * @param {object} position vec3, in client units
 * @return {object} RenderVertex
 */
export function transformVert(view, position) {
	const vertex = makeStruct('RenderVertex', {
		x: 0,
		y: 0,
		z: 0,
		rhw: 0,
		diffuse: 0,
		specular: 0xff000000,
		u: 0,
		v: 0
	});
	rt.g_renderer.Project(position, view.values, vertex);
	return vertex;
}

/** the palette of the sprites whose right edge the client pulls in a little */
const NARROW_PALETTE = 0xd77b;

export const ObjectGeometry = {
	/**
	 * CRenderObject::DrawQuad: a sprite's cell on the screen, from its atlas, turned by its angle
	 *
	 * @param {object} quad its screen rectangle, angle, depths and colour
	 * @param {{v: number}} palette
	 * @param {number} blend 5 (added) or the blend flags
	 * @param {number} offsetX
	 * @param {number} offsetY
	 * @param {number} depthOffset
	 */
	DrawQuad(quad, palette, blend, offsetX, offsetY, depthOffset) {
		const record = makeStruct('SpriteAtlasRecord');
		const image = quad.image;
		let texture = image.surface;
		if (!texture) {
			texture = rt.g_renderer.atlas.Find(image, palette.v, record);
			if (!texture) {
				texture = rt.g_renderer.atlas.Insert(image, palette.v, record);
			}
		} else {
			record.u0 = 0;
			record.v0 = 0;
			record.u1 = f(image.surface.ImageWidth() / image.surface.TextureWidth());
			record.v1 = f(image.surface.ImageHeight() / image.surface.TextureHeight());
		}
		const rhwBias = depthOffset * 0.0002;
		const bottomRhw = f(rhwBias + quad.bottomRhw);
		const depthBias = depthOffset * 0.000001;
		const topRhw = f(quad.topRhw + rhwBias);
		const bottomZ = rt.RhwToDepth(f(depthBias + quad.bottomRhw));
		const topZ = rt.RhwToDepth(f(quad.topRhw + depthBias));
		const primitive = rt.g_renderer.primitives.AcquireLocal();
		const vertices = primitive.vertices;
		primitive.texture = texture;
		if (quad.angle !== 0) {
			const cosine = rt.ClientCosine(toInt(quad.angle));
			const sine = rt.ClientSine(toInt(quad.angle));
			const halfWidth = f(f(quad.right - quad.left) * 0.5);
			const halfHeight = f(f(quad.bottom - quad.top) * 0.5);
			const centerX = f(f(quad.left + halfWidth) + offsetX);
			const centerY = f(f(quad.top + halfHeight) + offsetY);
			const corners = [
				[-halfWidth, -halfHeight],
				[halfWidth, -halfHeight],
				[-halfWidth, halfHeight],
				[halfWidth, halfHeight]
			];
			corners.forEach(([x, y], index) => {
				vertices[index].x = f(f(f(f(x * cosine) - f(y * sine)) + centerX) + 0.5);
				vertices[index].y = f(f(f(f(y * cosine) + f(x * sine)) + centerY) + 0.5);
			});
		} else {
			const corners = [
				[quad.left, quad.top],
				[quad.right, quad.top],
				[quad.left, quad.bottom],
				[quad.right, quad.bottom]
			];
			corners.forEach(([x, y], index) => {
				vertices[index].x = f(x + 0.5);
				vertices[index].y = f(y + 0.5);
			});
		}
		if (palette.v === NARROW_PALETTE) {
			record.u1 = f(record.u1 - 0.0020000000949949026);
		}
		const corners = [
			[topRhw, topZ, record.u0, record.v0],
			[topRhw, topZ, record.u1, record.v0],
			[bottomRhw, bottomZ, record.u0, record.v1],
			[bottomRhw, bottomZ, record.u1, record.v1]
		];
		corners.forEach(([rhw, z, u, v], index) => {
			Object.assign(vertices[index], { rhw, z, u, v, diffuse: quad.color });
		});
		primitive.sourceBlend = 5;
		primitive.destinationBlend = toUint32(blend !== 5 ? 6 : 2);
		const flags = ((blend | this.render.blendFlags) >>> 0) | 0;
		rt.fields(primitive, ['depthFlags', 'padding_0016']).v = toUint8(rt.g_renderer.twoPass !== 1);
		rt.g_renderer.Submit(primitive, flags);
	},

	/**
	 * CRenderObject::Face: its angle toward (x, z), in degrees, unless it is right there
	 *
	 * @param {number} x
	 * @param {number} z
	 */
	Face(x, z) {
		const deltaX = f(x - this.render.position.x);
		const deltaZ = f(z - this.render.position.z);
		if (deltaX === 0 && deltaZ === 0) {
			return;
		}
		let angle = f(f(f(Math.atan2(deltaX, -deltaZ)) / 3.141592025756836) * 180);
		this.render.angle = angle;
		if (angle >= 360) {
			angle = f(angle - 360);
			this.render.angle = angle;
		}
		if (angle < 0) {
			this.render.angle = f(angle + 360);
		}
	},

	/**
	 * CRenderObject::CalcDist: how far (x, z) is along the ground
	 *
	 * @param {number} x
	 * @param {number} z
	 * @return {number}
	 */
	CalcDist$2(x, z) {
		const deltaX = f(x - this.render.position.x);
		const deltaZ = f(z - this.render.position.z);
		return f(Math.sqrt(f(f(deltaZ * deltaZ) + f(deltaX * deltaX))));
	}
};

/** where g_sinTable starts in the client's angle tables (ClientMath's g_angleTables) */
const SIN_TABLE = 786;

/** CRenderObject's members only the actors need (RagEffectRenderer.js' stand-in actor) */
export const ActorGeometry = {
	/**
	 * CRenderObject::ScaleByFadePulse (RenderObject.cpp): while the actor fades in and out (render flag 0x10), what is
	 * drawn on it shrinks with it: by half once the pulse passes 270, else by the pulse's sine
	 *
	 * @param {{v: number}} scale changed in place (a float&)
	 */
	ScaleByFadePulse(scale) {
		if ((this.render.flags & 0x10) === 0) {
			return;
		}
		const index = Math.imul(this.render.shrinkPhase, 4) + 90;
		if (index > 270) {
			scale.v = f(scale.v * rt.g_depthAverageHalf);
			return;
		}
		const sine = rt.g_angleTables[SIN_TABLE + Math.max(index, 90)];
		scale.v = f(f(f(f(sine + 1) * 0.25) + rt.g_depthAverageHalf) * scale.v);
	},

	/**
	 * CRenderObject::Heading (ActorGeometry.cpp): the direction from (x, z) to (targetX, targetZ), 0 to 360
	 *
	 * @return {number}
	 */
	Heading(x, z, targetX, targetZ) {
		const deltaX = f(targetX - x);
		const deltaZ = f(targetZ - z);
		let angle = f(f(f(Math.atan2(deltaX, -deltaZ)) / 3.141592025756836) * 180);
		if (angle >= 360) {
			angle = f(angle - 360);
		}
		if (angle < 0) {
			angle = f(angle + 360);
		}
		return angle;
	},

	/**
	 * CGameObject::Get8Dir2 (GameObject.cpp): which of the eight sprite directions a turn shows as, seen from the
	 * camera; with flag set, the nearest one (down around 0), else the one it is in
	 *
	 * @param {number} rot
	 * @param {number} flag
	 * @return {number}
	 */
	Get8Dir2(rot, flag) {
		const gameMode = rt.g_modeMgr.GetGameMode();
		if (!gameMode) {
			return 0;
		}
		let relative = f(-gameMode.camera.camera.yaw - rot);
		while (relative < 0) {
			relative = f(relative + 360);
		}
		while (relative >= 360) {
			relative = f(relative - 360);
		}
		if (flag === 0) {
			return toInt(f(relative / 45));
		}
		if (relative < 22.5 || relative > 337.5) {
			return 0;
		}
		// in double, as the client widens it
		return toInt((relative + 22.5) / 45);
	},

	/**
	 * CRenderObject::CalcDist (ActorGeometry.cpp): how far (x, y, z) is, the ground distance first
	 *
	 * @return {number}
	 */
	CalcDist$3(x, y, z) {
		const deltaX = f(x - this.render.position.x);
		const deltaZ = f(z - this.render.position.z);
		const deltaY = f(y - this.render.position.y);
		const ground = f(Math.sqrt(f(f(deltaZ * deltaZ) + f(deltaX * deltaX))));
		return f(Math.sqrt(f(f(ground * ground) + f(deltaY * deltaY))));
	},

	/** CRenderObject::DrawFlippedQuad (GameObject.cpp): the quad turned half round, mirrored about (x, y) */
	DrawFlippedQuad(quad, palette, blend, x, y, depthOffset) {
		quad.angle = 180;
		const offsetX = f(f(x - quad.right) + f(x - quad.left));
		const offsetY = f(f(y - quad.bottom) + f(y - quad.top));
		this.DrawQuad(quad, palette, blend, offsetX, offsetY, depthOffset);
	}
};
