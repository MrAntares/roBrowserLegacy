/**
 * @module Renderer/Effects/RagEffect/EffectTool
 *
 * A map's EffectTool applier: reads the pre-loaded per-map JS tables from
 * `DB/Effects/EffectToolLoader` (no Lua VM at runtime) and configures the map's
 * emitters, animated emitters, magic floors, evil's paws, ez2str effects, wind
 * effects, and v0/v1 other effects once they are spawned.
 */

import { effectLists } from './ClientEffect.js';
import { EF } from './RagEffectData.js';
import {
	EFFECT_MSG_ID,
	mapScriptName,
	loadEffectTool,
	getEffectToolVersion,
	getEmitterInfoVersion,
	getEmitterEntries,
	getAnimatedEmitterEntries,
	getMagicFloorEntries,
	getOtherEffectEntries,
	getEvilsPawEntries,
	getEz2StrEntries,
	getWindEffectEntries
} from 'DB/Effects/EffectToolLoader.js';

export { mapScriptName, loadEffectTool };

/** the effect message ids */
const MSG = {
	INIT: EFFECT_MSG_ID.MSG_SET_INIT,
	SPAWNDIR1: EFFECT_MSG_ID.MSG_SET_SPAWNDIR1,
	SPAWNDIR2: EFFECT_MSG_ID.MSG_SET_SPAWNDIR2,
	GRAVITY: EFFECT_MSG_ID.MSG_SET_GRAVITY,
	POS: EFFECT_MSG_ID.MSG_SET_POS,
	EMITRADIUS: EFFECT_MSG_ID.MSG_SET_EMITRADIUS,
	COLOR: EFFECT_MSG_ID.MSG_SET_COLOR,
	EMITRATE: EFFECT_MSG_ID.MSG_SET_EMITRATE,
	SIZE: EFFECT_MSG_ID.MSG_SET_SIZE,
	LIFETIME: EFFECT_MSG_ID.MSG_SET_LIFETIME,
	TEXTURE: EFFECT_MSG_ID.MSG_SET_TEXTURE,
	SPEED: EFFECT_MSG_ID.MSG_SET_SPEED,
	SRCMODE: EFFECT_MSG_ID.MSG_SET_SRCMODE,
	DESTMODE: EFFECT_MSG_ID.MSG_SET_DESTMODE,
	MAXPARTICLE: EFFECT_MSG_ID.MSG_SET_MAXPARTICLE,
	TYPE: EFFECT_MSG_ID.MSG_SET_TYPE,
	AREA: EFFECT_MSG_ID.MSG_SET_AREA,
	ANGLE: EFFECT_MSG_ID.MSG_SET_ANGLE,
	RISEANGLE: EFFECT_MSG_ID.MSG_SET_RISEANGLE,
	ALPHA: EFFECT_MSG_ID.MSG_SET_ALPHA,
	FDA: EFFECT_MSG_ID.MSG_SET_FDA,
	HEIGHT0: EFFECT_MSG_ID.MSG_SET_HEIGHT0,
	HEIGHT20: EFFECT_MSG_ID.MSG_SET_HEIGHT20,
	SIZE2: EFFECT_MSG_ID.MSG_SET_SIZE2,
	ZENABLE: EFFECT_MSG_ID.MSG_SET_ZENABLE,
	OFFSET_POS: EFFECT_MSG_ID.MSG_SET_OFFSET_POS,
	BILLBOARD_OFF: EFFECT_MSG_ID.MSG_SET_BILLBOARD_OFF,
	ROTATE_ANGLE: EFFECT_MSG_ID.MSG_SET_ROTATE_ANGLE,
	STR_FILENAME: EFFECT_MSG_ID.MSG_SET_STR_FILENAME,
	RENDER_FLAG: EFFECT_MSG_ID.MSG_SET_RENDER_FLAG,
	SCALE_RATIO: EFFECT_MSG_ID.MSG_SET_SCALE_RATIO,
	ALPHA_RATIO: EFFECT_MSG_ID.MSG_SET_ALPHA_RATIO,
	ETERNITY: EFFECT_MSG_ID.MSG_SET_ETERNITY,
	SCALE: EFFECT_MSG_ID.MSG_SET_SCALE,
	NUMBER: EFFECT_MSG_ID.MSG_SET_NUMBER
};

const f32 = Math.fround;
/** static_cast<int>(luaL_checknumber(...)) */
const int = value => {
	const num = Number(value);
	return Number.isFinite(num) ? Math.trunc(num) | 0 : 0;
};
/** static_cast<float>(luaL_checknumber(...)) */
const float = value => {
	const num = Number(value);
	return Number.isFinite(num) ? f32(num) : 0;
};
/**
 * roBrowser's binary string handling: a char per byte (as BinaryReader's readBinaryString reads
 * a .str's texture names)
 */
const text = value => {
	if (value instanceof Uint8Array) {
		let result = '';
		for (const byte of value) {
			result += String.fromCharCode(byte);
		}
		return result;
	}
	return value === undefined || value === null ? '' : String(value);
};

/**
 * The client's map point (0, 0, 0), the RSW's centre, in roBrowser's client units (toClientUnits: the
 * map's corner at 0): a point a script gives (SetWindEffectInfo's MSG_SET_POS) is moved by it
 */
const mapOrigin = { x: 0, z: 0 };

/** SetEmitterInfo / SetAnimatedEmitterInfo: the keys both read */
function setEmitterCommon(effect, key, a) {
	switch (key) {
		case MSG.INIT:
			effect.ResetParticles();
			return true;
		case MSG.SPAWNDIR1:
		case MSG.SPAWNDIR2:
		case MSG.GRAVITY:
		case MSG.POS:
		case MSG.EMITRADIUS: {
			const x = float(a[0]);
			const y = float(a[1]);
			const z = float(a[2]);
			if (key === MSG.POS) {
				effect.position[0] = x;
				effect.position[1] = y;
				effect.position[2] = z;
			} else {
				const target = {
					[MSG.SPAWNDIR1]: effect.velocityMin,
					[MSG.SPAWNDIR2]: effect.velocityMax,
					[MSG.GRAVITY]: effect.acceleration,
					[MSG.EMITRADIUS]: effect.spread
				}[key];
				target.x = x;
				target.y = y;
				target.z = z;
			}
			return true;
		}
		case MSG.COLOR:
			effect.red = Math.min(int(a[0]), 255);
			effect.green = Math.min(int(a[1]), 255);
			effect.blue = Math.min(int(a[2]), 255);
			effect.alpha = Math.min(int(a[3]), 255);
			return true;
		case MSG.EMITRATE:
		case MSG.SIZE:
		case MSG.LIFETIME: {
			const minimum = float(a[0]);
			const maximum = float(a[1]);
			const field = { [MSG.EMITRATE]: 'rate', [MSG.SIZE]: 'scale', [MSG.LIFETIME]: 'life' }[key];
			effect[field + 'Min'] = minimum;
			effect[field + 'Max'] = maximum;
			return true;
		}
		case MSG.TEXTURE:
			effect.SetTexture(text(a[0]));
			return true;
		case MSG.SPEED:
			effect.SetParticleSpeed(float(a[0]));
			return true;
		case MSG.SRCMODE:
			effect.sourceBlend = int(a[0]);
			return true;
		case MSG.DESTMODE:
			effect.destinationBlend = int(a[0]);
			return true;
		case MSG.MAXPARTICLE:
			effect.SetCount(int(a[0]));
			return true;
		case MSG.ZENABLE:
			effect.depth = int(a[0]) !== 0 ? 1 : 0;
			return true;
	}
	return false;
}

/** SetMagicFloorInfo / SetOtherEffectInfo: CEffect's members */
function setFloor(effect, key, a) {
	switch (key) {
		case MSG.INIT:
			effect.ResetParticles();
			break;
		case MSG.AREA:
			effect.areaSize = float(a[0]);
			break;
		case MSG.SIZE2:
			effect.scaleParameter = float(a[0]);
			break;
		case MSG.ANGLE:
			effect.baseAngle = int(a[0]);
			break;
		case MSG.RISEANGLE:
			effect.rotationParameter = f32(int(a[0]));
			break;
		case MSG.ALPHA:
			effect.baseAlpha = int(a[0]);
			break;
		case MSG.FDA:
			effect.fadeAlpha = int(a[0]);
			break;
		default:
			if (key >= MSG.HEIGHT0 && key <= MSG.HEIGHT20) {
				effect.heights[key - MSG.HEIGHT0] = f32(int(a[0]));
			}
	}
}

/** the EffectTool setter callbacks, preserved for compatibility */
export const EFFECT_TOOL_FUNCTIONS = {
	SetEmitterInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_EMITTER, int(index));
		if (!effect) {
			return;
		}
		key = int(key);
		if (setEmitterCommon(effect, key, a)) {
			return;
		}
		switch (key) {
			case MSG.BILLBOARD_OFF:
				effect.billboard = int(a[0]) !== 0 ? 1 : 0;
				break;
			case MSG.ROTATE_ANGLE:
				effect.rotation[0] = float(a[0]);
				effect.rotation[1] = float(a[1]);
				effect.rotation[2] = float(a[2]);
				break;
			case MSG.ETERNITY:
				effect.fixedAlpha = int(a[0]) === 1 ? 1 : 0;
				break;
			case MSG.SCALE:
				effect.width = float(a[0]);
				effect.height = float(a[1]);
				break;
		}
	},

	SetAnimatedEmitterInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_ANIMATED_EMITTER, int(index));
		if (effect) {
			setEmitterCommon(effect, int(key), a);
		}
	},

	SetMagicFloorInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_MAGIC_FLOOR, int(index));
		if (effect) {
			setFloor(effect, int(key), a);
		}
	},

	SetOtherEffectInfo(id, index, key, ...a) {
		const effect = effectLists.At(int(id), int(index));
		if (effect) {
			setFloor(effect, int(key), a);
		}
	},

	SetEvilsPawInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_EVILS_PAW, int(index));
		if (!effect) {
			return;
		}
		switch (int(key)) {
			case MSG.INIT:
				effect.ResetParticles();
				break;
			case MSG.OFFSET_POS:
				effect.offset.x = float(a[0]);
				effect.offset.y = float(a[1]);
				effect.offset.z = float(a[2]);
				break;
			case MSG.SIZE:
				effect.size = int(float(a[0]));
				break;
			case MSG.SPEED:
				effect.frameDelay = int(float(a[0]));
				break;
		}
	},

	/** a map's EF_NEW_RANGEDATTACK (CEZ2STRScreenEffect): its .str, flags, scale and alpha (ba_bath's splashes) */
	SetEZ2STRInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_NEW_RANGEDATTACK, int(index));
		if (!effect) {
			return;
		}
		switch (int(key)) {
			case MSG.STR_FILENAME:
				effect.SetResource(text(a[0]));
				break;
			case MSG.RENDER_FLAG: {
				const num = Number(a[0]);
				effect.SetFlags(Number.isFinite(num) ? Math.trunc(num) >>> 0 : 0);
				break;
			}
			case MSG.SCALE_RATIO:
				effect.SetScale(float(a[0]));
				break;
			case MSG.ALPHA_RATIO: {
				const value = float(a[0]);
				effect.SetAlpha(value >= 1 ? 1 : Math.max(value, 0));
				break;
			}
		}
	},

	SetWindEffectInfo(index, key, ...a) {
		const effect = effectLists.At(EF.EF_WIND_EFFECT, int(index));
		if (!effect) {
			return;
		}
		switch (int(key)) {
			case MSG.INIT:
				effect.ResetParticles();
				break;
			case MSG.POS:
				effect.position[0] = f32(float(a[0]) + mapOrigin.x);
				effect.position[1] = float(a[1]);
				effect.position[2] = f32(float(a[2]) + mapOrigin.z);
				break;
			case MSG.NUMBER:
				effect.ringCount = int(a[0]) & 0xffff;
				break;
			case MSG.COLOR:
				effect.maxAlpha = int(a[0]) & 255;
				effect.red = int(a[1]) & 255;
				effect.green = int(a[2]) & 255;
				effect.blue = int(a[3]) & 255;
				break;
			case MSG.SIZE:
				effect.particleScale = float(a[0]);
				break;
			case MSG.RISEANGLE:
				effect.width = float(a[0]);
				break;
			case MSG.HEIGHT0:
				effect.height = float(a[0]);
				break;
			case MSG.SPEED:
				effect.angleSpeed = float(a[0]);
				break;
			case MSG.FDA:
				effect.arcLength = int(a[0]) & 0xffff;
				break;
			case MSG.ROTATE_ANGLE:
				effect.rotation.x = float(a[0]);
				effect.rotation.y = 0;
				effect.rotation.z = float(a[1]);
				break;
			case MSG.SRCMODE:
				effect.sourceBlend = int(a[0]);
				break;
			case MSG.DESTMODE:
				effect.destinationBlend = int(a[0]);
				break;
			case MSG.TEXTURE:
				effect.SetTexture(text(a[0]));
				break;
		}
	}
};

function applyEmitterEntry(effect, entry, includeEmitterExtras) {
	if (entry.maxcount !== undefined) {
		effect.SetCount(entry.maxcount);
	}
	if (entry.dir1) {
		effect.velocityMin.x = entry.dir1[0];
		effect.velocityMin.y = entry.dir1[1];
		effect.velocityMin.z = entry.dir1[2];
	}
	if (entry.dir2) {
		effect.velocityMax.x = entry.dir2[0];
		effect.velocityMax.y = entry.dir2[1];
		effect.velocityMax.z = entry.dir2[2];
	}
	if (entry.gravity) {
		effect.acceleration.x = entry.gravity[0];
		effect.acceleration.y = entry.gravity[1];
		effect.acceleration.z = entry.gravity[2];
	}
	if (entry.radius) {
		effect.spread.x = entry.radius[0];
		effect.spread.y = entry.radius[1];
		effect.spread.z = entry.radius[2];
	}
	if (entry.color) {
		effect.red = Math.min(entry.color[0], 255);
		effect.green = Math.min(entry.color[1], 255);
		effect.blue = Math.min(entry.color[2], 255);
		effect.alpha = Math.min(entry.color[3], 255);
	}
	if (entry.rate) {
		effect.rateMin = entry.rate[0];
		effect.rateMax = entry.rate[1];
	}
	if (entry.size) {
		effect.scaleMin = entry.size[0];
		effect.scaleMax = entry.size[1];
	}
	if (entry.life) {
		effect.lifeMin = entry.life[0];
		effect.lifeMax = entry.life[1];
	}
	if (entry.texture !== undefined) {
		effect.SetTexture(entry.texture);
	}
	if (entry.speed !== undefined) {
		effect.SetParticleSpeed(entry.speed);
	}
	if (entry.srcmode !== undefined) {
		effect.sourceBlend = entry.srcmode;
	}
	if (entry.destmode !== undefined) {
		effect.destinationBlend = entry.destmode;
	}
	if (entry.zenable !== undefined) {
		effect.depth = entry.zenable !== 0 ? 1 : 0;
	}
	if (includeEmitterExtras) {
		if (entry.billboardOff !== undefined) {
			effect.billboard = entry.billboardOff !== 0 ? 1 : 0;
		}
		if (entry.rotateAngle) {
			effect.rotation[0] = entry.rotateAngle[0];
			effect.rotation[1] = entry.rotateAngle[1];
			effect.rotation[2] = entry.rotateAngle[2];
		}
		if (entry.eternity !== undefined) {
			effect.fixedAlpha = entry.eternity === 1 ? 1 : 0;
		}
		if (entry.scale) {
			effect.width = entry.scale[0];
			effect.height = entry.scale[1];
		}
	}
	effect.ResetParticles();
}

function applyFloorEntry(effect, entry) {
	if (entry.area !== undefined) {
		effect.areaSize = entry.area;
	}
	if (entry.size2 !== undefined) {
		effect.scaleParameter = entry.size2;
	}
	if (entry.angle !== undefined) {
		effect.baseAngle = entry.angle;
	}
	if (entry.riseAngle !== undefined) {
		effect.rotationParameter = f32(entry.riseAngle);
	}
	if (entry.alpha !== undefined) {
		effect.baseAlpha = entry.alpha;
	}
	if (entry.fda !== undefined) {
		effect.fadeAlpha = entry.fda;
	}
	if (entry.heights) {
		for (let i = 0; i <= 20; ++i) {
			if (entry.heights[i] !== undefined) {
				effect.heights[i] = entry.heights[i];
			}
		}
	}
	effect.ResetParticles();
}

function applyEvilsPawEntry(effect, entry) {
	if (entry.offsetPos) {
		effect.offset.x = entry.offsetPos[0];
		effect.offset.y = entry.offsetPos[1];
		effect.offset.z = entry.offsetPos[2];
	}
	if (entry.size !== undefined) {
		effect.size = int(entry.size);
	}
	if (entry.speed !== undefined) {
		effect.frameDelay = int(entry.speed);
	}
	effect.ResetParticles();
}

function applyEz2StrEntry(effect, entry) {
	if (entry.str !== undefined) {
		effect.SetResource(entry.str);
	}
	if (entry.renderFlag !== undefined) {
		effect.SetFlags(entry.renderFlag);
	}
	if (entry.scaleRatio !== undefined) {
		effect.SetScale(entry.scaleRatio);
	}
	if (entry.alphaRatio !== undefined) {
		effect.SetAlpha(entry.alphaRatio >= 1 ? 1 : Math.max(entry.alphaRatio, 0));
	}
}

function applyWindEffectEntry(effect, entry) {
	if (entry.pos) {
		effect.position[0] = f32(entry.pos[0] + mapOrigin.x);
		effect.position[1] = entry.pos[1];
		effect.position[2] = f32(entry.pos[2] + mapOrigin.z);
	}
	if (entry.particleNum !== undefined) {
		effect.ringCount = entry.particleNum & 0xffff;
	}
	if (entry.color) {
		effect.maxAlpha = entry.color[0] & 255;
		effect.red = entry.color[1] & 255;
		effect.green = entry.color[2] & 255;
		effect.blue = entry.color[3] & 255;
	}
	if (entry.radius !== undefined) {
		effect.particleScale = entry.radius;
	}
	if (entry.thickness !== undefined) {
		effect.width = entry.thickness;
	}
	if (entry.height !== undefined) {
		effect.height = entry.height;
	}
	if (entry.speed !== undefined) {
		effect.angleSpeed = entry.speed;
	}
	if (entry.fullAngle !== undefined) {
		effect.arcLength = entry.fullAngle & 0xffff;
	}
	if (entry.rotateVector) {
		effect.rotation.x = entry.rotateVector[0];
		effect.rotation.y = 0;
		effect.rotation.z = entry.rotateVector[1];
	}
	if (entry.srcMode !== undefined) {
		effect.sourceBlend = entry.srcMode;
	}
	if (entry.destMode !== undefined) {
		effect.destinationBlend = entry.destMode;
	}
	if (entry.texture !== undefined) {
		effect.SetTexture(entry.texture);
	}
	effect.ResetParticles();
}

/**
 * Apply the pre-loaded JS EffectTool tables for a map to its indexed effects.
 * Pure JS runtime execution — never touches the Lua VM.
 *
 * @param {string} name map script name (from `mapScriptName`)
 * @param {{x: number, z: number}} [origin] the map's centre in roBrowser's client units
 */
export function runEffectTool(name, origin) {
	if (!effectLists.indexed.size || !name) {
		return;
	}
	mapOrigin.x = origin ? origin.x : 0;
	mapOrigin.z = origin ? origin.z : 0;

	const version = getEffectToolVersion(name);
	const configuredEmitterIndices = new Set();
	if (version === 2) {
		for (const entry of getEmitterEntries(name)) {
			const effect = effectLists.At(EF.EF_EMITTER, entry.index);
			if (effect) {
				configuredEmitterIndices.add(entry.index);
				applyEmitterEntry(effect, entry, true);
			}
		}
		for (const entry of getMagicFloorEntries(name)) {
			const effect = effectLists.At(EF.EF_MAGIC_FLOOR, entry.index);
			if (effect) {
				applyFloorEntry(effect, entry);
			}
		}
		for (const entry of getEvilsPawEntries(name)) {
			const effect = effectLists.At(EF.EF_EVILS_PAW, entry.index);
			if (effect) {
				applyEvilsPawEntry(effect, entry);
			}
		}
		for (const entry of getAnimatedEmitterEntries(name)) {
			const effect = effectLists.At(EF.EF_ANIMATED_EMITTER, entry.index);
			if (effect) {
				applyEmitterEntry(effect, entry, false);
			}
		}
		for (const entry of getEz2StrEntries(name)) {
			const effect = effectLists.At(EF.EF_NEW_RANGEDATTACK, entry.index);
			if (effect) {
				applyEz2StrEntry(effect, entry);
			}
		}
		for (const entry of getWindEffectEntries(name)) {
			const effect = effectLists.At(EF.EF_WIND_EFFECT, entry.index);
			if (effect) {
				applyWindEffectEntry(effect, entry);
			}
		}
	} else if (version === 0 || version === 1) {
		const emitterVersion = getEmitterInfoVersion(name);
		for (const entry of getEmitterEntries(name, { legacy: true, emitterVersion })) {
			const effect = effectLists.At(EF.EF_EMITTER, entry.index);
			if (effect) {
				configuredEmitterIndices.add(entry.index);
				applyEmitterEntry(effect, entry, false);
			}
		}
		for (const entry of getOtherEffectEntries(name)) {
			const effect = effectLists.At(entry.type, entry.id);
			if (effect) {
				applyFloorEntry(effect, entry);
			}
		}
	}
	const emitters = effectLists.indexed.get(EF.EF_EMITTER) || [];
	for (let i = 0; i < emitters.length; ++i) {
		if (!configuredEmitterIndices.has(i)) {
			const unconfigured = emitters[i];
			// Avoid drawing CEmitterEffect's default smoke2.bmp placeholder when the map's
			// EffectTool script is missing or has fewer entries than the RSW (mismatched GRFs).
			unconfigured.rateMin = 0;
			unconfigured.rateMax = 0;
			unconfigured.SetCount(0);
		}
	}
}
