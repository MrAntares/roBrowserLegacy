/**
 * @module Renderer/Effects/RagEffect/EffectTool
 *
 * A map's EffectTool script (Lua Files\EffectTool\<map>): the client's own Lua configures the map's
 * emitters, magic floors and evil's paws once they are spawned (EffectLists::LoadMapEffectScript, after
 * CWorld::LoadMapEffects). The client's scripts run as they are (effectmsgid, effectfunc,
 * EffectToolUtil_ver_2, then the map's): they call back SetEmitterInfo and the others, written here from
 * LuaScript.cpp, which set the members of the effect EffectLists::At(id, index) finds.
 */

import { effectLists } from './ClientEffect.js';
import { EF } from './RagEffectData.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';

/** Contents/Effects/Core/EffectMessageId.h */
const MSG = {
	INIT: 0,
	SPAWNDIR1: 1,
	SPAWNDIR2: 2,
	GRAVITY: 3,
	POS: 4,
	EMITRADIUS: 5,
	COLOR: 6,
	EMITRATE: 7,
	SIZE: 8,
	LIFETIME: 9,
	TEXTURE: 10,
	SPEED: 11,
	SRCMODE: 12,
	DESTMODE: 13,
	MAXPARTICLE: 14,
	AREA: 16,
	ANGLE: 17,
	RISEANGLE: 18,
	ALPHA: 19,
	FDA: 20,
	HEIGHT0: 21,
	HEIGHT20: 41,
	SIZE2: 42,
	ZENABLE: 43,
	OFFSET_POS: 44,
	BILLBOARD_OFF: 45,
	ROTATE_ANGLE: 46,
	STR_FILENAME: 47,
	RENDER_FLAG: 48,
	SCALE_RATIO: 49,
	ALPHA_RATIO: 50,
	ETERNITY: 51,
	SCALE: 52,
	NUMBER: 53
};

const f32 = Math.fround;
/** static_cast<int>(luaL_checknumber(...)) */
const int = value => Math.trunc(Number(value)) | 0;
/** static_cast<float>(luaL_checknumber(...)) */
const float = value => f32(Number(value));
/**
 * luaL_checkstring: roBrowser's Lua hands strings over as their bytes; the effects name files as the
 * client does, a char a byte (as BinaryReader's readBinaryString reads a .str's texture names)
 */
const text = value => {
	if (value instanceof Uint8Array) {
		let result = '';
		for (const byte of value) {
			result += String.fromCharCode(byte);
		}
		return result;
	}
	return String(value);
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

/** the C functions LuaScript registers for the EffectTool scripts */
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
			case MSG.RENDER_FLAG:
				effect.SetFlags(Math.trunc(Number(a[0])) >>> 0);
				break;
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

const SCRIPT_DIR = 'data/luafiles514/lua files/effecttool/';
/** CSession's hotkey script loads these at the start (Session.cpp) */
const BASE_SCRIPTS = ['effectmsgid', 'effectfunc', 'EffectToolUtil_ver_2'];

/** CurrentMapScriptName: the RSW's name, its instance number taken out, without extension */
export function mapScriptName(rswName) {
	let name = rswName.replace(/^.*[\\/]/, '');
	const at = name.lastIndexOf('@');
	if (at !== -1 && at >= 4) {
		name = name.slice(0, at - 4) + name.slice(at - 1);
	}
	const dot = name.indexOf('.');
	return dot === -1 ? name : name.slice(0, dot);
}

/** EmitterKey: "_<map>_<table>" without its '@' */
function emitterKey(name, table) {
	return ('_' + name + '_' + table).replace('@', '');
}

/**
 * The Lua the scripts run in, with the C functions registered.
 *
 * @param {() => Promise<object>} createLua a new wasmoon Lua 5.1 engine
 * @param {(path: string) => Promise<Uint8Array|null>} readFile
 */
export async function createEffectToolScript(readFile) {
	for (const [name, fn] of Object.entries(EFFECT_TOOL_FUNCTIONS)) {
		lua.global.set(name, fn);
	}
	const run = async name => {
		const data = await readFile(SCRIPT_DIR + name + '.lub');
		if (!data) {
			return false;
		}
		const file = name.replace(/[^\w]/g, '_') + '.lub';
		lua.mountFile(file, data instanceof Uint8Array ? data : new Uint8Array(data));
		try {
			await lua.doFile(file);
		} finally {
			lua.unmountFile(file);
		}
		return true;
	};
	for (const name of BASE_SCRIPTS) {
		await run(name);
	}
	const call = (fn, ...args) => {
		const f = lua.global.get(fn);
		return typeof f === 'function' ? f(...args) : undefined;
	};
	const loaded = new Map();
	return {
		/** fetches a map's script (once): resolves once it can run */
		load(name) {
			if (!loaded.has(name)) {
				loaded.set(
					name,
					(call('IsExistValue', emitterKey(name, 'effect_version')) ||
					call('IsExistValue', emitterKey(name, 'emitterInfo'))
						? Promise.resolve(true)
						: run(name)
					).catch(error => {
						console.error('[EffectTool] cannot run the script of', name, error);
						return false;
					})
				);
			}
			return loaded.get(name);
		},

		/**
		 * EffectLists::LoadMapEffectScript, once load(name) resolved
		 *
		 * @param {string} name
		 * @param {{x: number, z: number}} [origin] the map's centre in roBrowser's client units
		 */
		run(name, origin) {
			if (!effectLists.indexed.size) {
				return;
			}
			mapOrigin.x = origin ? origin.x : 0;
			mapOrigin.z = origin ? origin.z : 0;
			const version = call('GetValue', emitterKey(name, 'effect_version')) || 0;
			if (version === 2) {
				call('ReadEmitterInfoz', emitterKey(name, 'emitterInfo'));
				call('ReadMagicFloorInfoz', emitterKey(name, 'magicfloorInfo'));
				call('ReadEvilsPawInfoz', emitterKey(name, 'evilsPawInfo'));
				call('ReadAnimatedEmitterInfoz', emitterKey(name, 'animatedEmitterInfo'));
				call('ReadEZ2STRInfoz', emitterKey(name, 'ez2strInfo'));
				call('ReadWindEffectInfoz', emitterKey(name, 'windEffectInfo'));
			} else if (version === 0 || version === 1) {
				call('ReadEmitterInfoz_ver_1_0', emitterKey(name, 'emitterInfo'));
				call('ReadEffectInfoz', ('_' + name + '_Effect').replace('@', ''));
			}
		}
	};
}
