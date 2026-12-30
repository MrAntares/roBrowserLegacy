/**
 * Renderer/Effects/Damage.js
 *
 * Rendering damage particles
 * TODO: Create a particle class to manage the process
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 *
 * @author Vincent Thibault
 */

import WebGL from 'Utils/WebGL.js';
import Client from 'Core/Client.js';
import Configs from 'Core/Configs.js';
import PerfProbe from 'Core/PerfProbe.js';
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import MapPreferences from 'Preferences/Map.js';
import DB from 'DB/DBManager.js';
import Sound from 'Audio/SoundManager.js';
import MemoryManager from 'Core/MemoryManager.js';
import Entity from 'Renderer/Entity/Entity.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import PACKETVER from 'Network/PacketVerManager.js';
import Camera from 'Renderer/Camera.js';

// Load dependencies
const EndureSound = 'player_metal.wav';
const dpr = window.devicePixelRatio || 1;

const procCanvas = document.createElement('canvas');
const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

let _skin = 0;
const _damageSkins = {
	0: {
		// DT_Default
		BaseNumber: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/\xbc\xfd\xc0\xda.spr',
		BaseMsg: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/msg.spr',
		BaseBlue: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/bluemsg.spr'
	},
	1: {
		// DT_NewNumber
		BaseNumber: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumber.spr',
		BaseMsg: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumber_MSG.spr',
		BaseBlue: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumber_BMSG.spr'
	},
	2: {
		// DT_Han
		BaseNumber: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/Han.spr',
		BaseMsg: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/Han_MSG.spr',
		BaseBlue: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/Han_BMSG.spr'
	},
	3: {
		// DT_Invi
		BaseNumber: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumberH.spr',
		BaseMsg: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumberH_MSG.spr',
		BaseBlue: 'data/sprite/\xc0\xcc\xc6\xd1\xc6\xae/NewNumberH_BMSG.spr'
	}
};

const _loadedSkinsData = {};
let _glContext = null;

function uploadSkinTexture(gl, sourceCanvas, enableMipmap) {
	const texture = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	if (enableMipmap) {
		gl.generateMipmap(gl.TEXTURE_2D);
	}
	return texture;
}

function uploadDigitTexture(gl, source, enableMipmap) {
	const w = WebGL.toPowerOfTwo(source.width);
	const h = WebGL.toPowerOfTwo(source.height);
	if (procCanvas.width !== w || procCanvas.height !== h) {
		procCanvas.width = w;
		procCanvas.height = h;
	} else {
		procCtx.clearRect(0, 0, w, h);
	}
	procCtx.drawImage(source, (w - source.width) >> 1, (h - source.height) >> 1, source.width, source.height);
	return {
		texture: uploadSkinTexture(gl, procCanvas, enableMipmap),
		width: w,
		height: h
	};
}

const STANDARD_DIGIT_HEIGHT = 12.4;

function computeDigitMetrics(numbers) {
	const digitCount = Math.min(10, numbers.length);
	let totalWidth = 0;
	let totalHeight = 0;
	let validDigits = 0;
	let maxWidth = 0;

	for (let i = 0; i < numbers.length; ++i) {
		const frame = numbers[i];
		if (!frame || frame.width <= 0 || frame.height <= 0) {
			continue;
		}
		if (frame.width > maxWidth) {
			maxWidth = frame.width;
		}
		if (i < digitCount) {
			totalWidth += frame.width;
			totalHeight += frame.height;
			validDigits++;
		}
	}

	if (!validDigits) {
		return { pitch: DIGIT_PITCH, scale: null };
	}

	const avgWidth = totalWidth / validDigits;
	const avgHeight = totalHeight / validDigits;
	if (avgHeight <= 16 && avgWidth <= 13) {
		return { pitch: DIGIT_PITCH, scale: null };
	}

	const normScale = STANDARD_DIGIT_HEIGHT / avgHeight;
	return {
		pitch: Math.max(DIGIT_PITCH, maxWidth),
		scale: [normScale, normScale]
	};
}

function rebuildSkinTextures(gl, skinData, enableMipmap) {
	if (skinData.numbers) {
		skinData.digitTextures = new Array(skinData.numbers.length);
		for (let i = 0; i < skinData.numbers.length; ++i) {
			if (skinData.numbers[i]) {
				skinData.digitTextures[i] = uploadDigitTexture(gl, skinData.numbers[i], enableMipmap);
			}
		}
		const metrics = computeDigitMetrics(skinData.numbers);
		skinData.digitPitch = metrics.pitch;
		skinData.digitScale = metrics.scale;
	}
	if (skinData.msg) {
		for (const key of Object.keys(skinData.msg)) {
			const entry = skinData.msg[key];
			if (entry && entry.canvas) {
				entry.texture = uploadSkinTexture(gl, entry.canvas, enableMipmap);
			}
		}
	}
	if (skinData.msgBlue) {
		for (const key of Object.keys(skinData.msgBlue)) {
			const entry = skinData.msgBlue[key];
			if (entry && entry.canvas) {
				entry.texture = uploadSkinTexture(gl, entry.canvas, enableMipmap);
			}
		}
	}
}

// Damage suffix status
let _enableSuffix = false;

/**
 * @var {string} Sprite of the damage sprite
 */
const _msgNames = {
	0: 'miss',
	1: 'guard',
	2: 'crit',
	3: 'critbg',
	4: 'luckybg',
	5: 'lucky'
};

/**
 * @var {Damage[]} List of damages
 */
const _list = [];
const _pool = [];
const MAX_POOL = 256;

function acquireDamage() {
	return _pool.length > 0 ? _pool.pop() : new Damage();
}

function releaseDamage(obj) {
	obj.entity = null;
	obj.texture = null;
	obj.digitTextures = null;
	obj.skinScale = null;
	obj.digitPitch = DIGIT_PITCH;
	if (obj.digits) {
		obj.digits.length = 0;
	}
	obj.soundFile = null;
	obj.hasOffset = false;
	obj.isDisposable = false;
	obj.isCritBurst = false;
	obj.isBlueBurst = false;
	obj.drift = undefined;
	obj.baseZ = undefined;
	obj.scale = undefined;
	if (_pool.length < MAX_POOL) {
		_pool.push(obj);
	}
}

function renderDamageSprite() {
	SpriteRenderer.render();
}

/**
 * @var {object} frame descriptor for the RGBA damage textures (no palette)
 */
const _rgbaFrame = { type: 1 };

/**
 * @var previus combo time
 */
const prevCombo = [];

/** A frame is 24 ms */
const MSG_FRAME_MS = 24;

/** A message effect's (MET_NUMBER, MET_NUMBER_CRITICAL, MET_CRITICAL_EFFECT): gone after 70 frames */
const NUMBER_FRAMES = 70;

/** MET_NUMBER_TOTAL and MET_BLUE_EFFECT: gone after 120 frames */
const TOTAL_FRAMES = 120;

/** MET_MISS: gone after 80 frames */
const MISS_FRAMES = 80;

/** Damage digits: digit n of a number sits at spriteOffsetX (count - 2n) * 4 - 4 */
const DIGIT_PITCH = 8;

/**
 * The number's drift on the ground, in client units a frame
 * step, from the damage direction option (the equipment window's choice).
 * 0 follows the owner's facing ((direction + 4) * 45, server directions, not wrapped when a packet set
 * it); 1, 2 and 3 are turned with the camera's yaw.
 *
 * @param {Entity} entity
 * @return {Array<number>} [x, z] in client units
 */
export function numberDrift(entity) {
	const mode = GraphicsSettings.damageMotion || 0;
	if (mode === 0) {
		// roBrowser's direction is (4 - server direction) & 7. A facing from a packet is the client's
		// 45 * (server direction + 4), not wrapped: 360..495 for directions 4..7, past every quadrant test
		// (+x +z); a walk or a face change wraps it to [0, 360)
		const serverDir = (4 - (entity.direction | 0)) & 7;
		const angle = entity._facingFromPacket ? 45 * (serverDir + 4) : (45 * (serverDir + 4)) % 360;
		if (angle < 90) {
			return [-0.8, 0.8];
		}
		if (angle < 180) {
			return [-0.8, -0.8];
		}
		if (angle < 270) {
			return [0.8, -0.8];
		}
		return [0.8, 0.8];
	}
	const drift = mode === 1 ? [0.8, -0.8] : mode === 2 ? [0.01, 0.01] : [-0.8, -0.8];
	// matrix::MakeYRotation(desiredYaw), the vector times it (angle[1] is the client's -yaw)
	const yaw = (-Camera.angleFinal[1] / 180) * 3.141592;
	const cos = Math.cos(yaw);
	const sin = Math.sin(yaw);
	return [drift[0] * cos + drift[1] * sin, -drift[0] * sin + drift[1] * cos];
}

/**
 * Where a damage number (or its critical burst) is,
 * `frames` frames after it appeared, in roBrowser units (a cell is 5 client units)
 *
 * @param {Damage} damage
 * @param {number} frames
 * @param {Float32Array} out position
 */
export function numberPosition(damage, frames, out) {
	const step = frames / 3 + 3;
	out[0] = damage.entity.position[0] + (damage.drift[0] * step) / 5;
	out[1] = damage.entity.position[1] + (damage.drift[1] * step) / 5;
	// y = baseY + 8 - (2 - frames / 30) * frames + 4 / 3, baseY 12 above the owner (y grows downward)
	out[2] = damage.baseZ + (8 / 3 + (2 - frames / 30) * frames) / 5;
}

/**
 * Damage Namespace
 */
class Damage {
	constructor() {
		this.entity = null;
		this.startTick = 0;
		this.type = 0;
		this.color = new Float32Array(4);
		this.delay = 1500;
		this.texture = null;
		this.digits = [];
		this.digitTextures = null;
		this.skinScale = null;
		this.digitPitch = DIGIT_PITCH;
		this.width = 0;
		this.height = 0;
		this.offset = new Float32Array(2);
		this.hasOffset = false;
		this.soundFile = null;
		this.isDisposable = false;
	}

	/**
	 * Convert sprite to image Data
	 * @param {object} gl - WebGL context
	 */
	static init(gl) {
		if (!gl || (gl.isContextLost && gl.isContextLost())) {
			return;
		}
		if (_glContext !== gl && Object.keys(_loadedSkinsData).length > 0) {
			Damage.reset(gl);
		}
		_glContext = gl;

		const confChange = !(_enableSuffix === Configs.get('enableDmgSuffix'));

		_enableSuffix = Configs.get('enableDmgSuffix');

		const totalSkins = Object.keys(_damageSkins).length;

		const num_count = _enableSuffix ? 12 : 10;

		if (PACKETVER.value < 20220821 && Object.keys(_loadedSkinsData).length > 0 && !confChange) {
			return;
		}

		if (Object.keys(_loadedSkinsData).length === totalSkins && !confChange) {
			return;
		}

		Object.keys(_damageSkins).forEach(skinIdStr => {
			const skinId = parseInt(skinIdStr, 10);
			const currentSkin = _damageSkins[skinId];

			if (_loadedSkinsData[skinId] && !confChange) {
				return;
			}

			if (PACKETVER.value < 20220821 && Object.keys(_loadedSkinsData).length > 0) {
				return;
			}

			_loadedSkinsData[skinId] = {
				numbers: new Array(num_count),
				msg: {},
				msgBlue: {}
			};

			const skinData = _loadedSkinsData[skinId];

			Client.getFiles(
				[
					currentSkin.BaseNumber,
					currentSkin.BaseMsg,
					currentSkin.BaseBlue,
					currentSkin.BaseNumber.replace('.spr', '.act')
				],
				(numbers, msg, bluemsg, numbersAct) => {
					const targetGl = _glContext || gl;
					if (!targetGl || (targetGl.isContextLost && targetGl.isContextLost())) {
						delete _loadedSkinsData[skinId];
						return;
					}
					let sprNumbers, sprMsg, sprBlue, actNumbers;
					const enableMipmap = Configs.get('enableMipmap');

					// Load it properly later using webgl
					MemoryManager.remove(targetGl, msg);

					try {
						sprNumbers = new Sprite(numbers);
						sprMsg = new Sprite(msg);
						sprBlue = new Sprite(bluemsg);
						actNumbers = new Action(numbersAct);
					} catch (e) {
						console.error('Damage::init() - ' + e.message);
						delete _loadedSkinsData[skinId];
						return;
					}

					skinData.Scale = [];
					if (
						actNumbers.actions &&
						actNumbers.actions[0] &&
						actNumbers.actions[0].animations &&
						actNumbers.actions[0].animations[0] &&
						actNumbers.actions[0].animations[0].layers &&
						actNumbers.actions[0].animations[0].layers[0]
					) {
						skinData.Scale = actNumbers.actions[0].animations[0].layers[0].scale || [1.0, 1.0];
					}

					if (_loadedSkinsData[skinId]?.digitTextures) {
						for (let i = 0; i < _loadedSkinsData[skinId].digitTextures.length; ++i) {
							const dt = _loadedSkinsData[skinId].digitTextures[i];
							if (dt && dt.texture && targetGl.isTexture(dt.texture)) {
								targetGl.deleteTexture(dt.texture);
							}
						}
					}

					// Create SpriteSheet + pre-upload one shared WebGLTexture per digit
					skinData.digitTextures = new Array(skinData.numbers.length);
					for (let i = 0; i < skinData.numbers.length; ++i) {
						const source = sprNumbers.getCanvasFromFrame(i);
						skinData.numbers[i] = source;
						skinData.digitTextures[i] = uploadDigitTexture(targetGl, source, enableMipmap);
					}
					const metrics = computeDigitMetrics(skinData.numbers);
					skinData.digitPitch = metrics.pitch;
					skinData.digitScale = metrics.scale;

					for (let i = 0; i < 6; i++) {
						//msg.spr miss crit lucky...

						const source = sprMsg.getCanvasFromFrame(i);
						const canvas = document.createElement('canvas');
						const ctx = canvas.getContext('2d');

						canvas.width = WebGL.toPowerOfTwo(source.width) * dpr;
						canvas.height = WebGL.toPowerOfTwo(source.height) * dpr;
						ctx.drawImage(
							source,
							(canvas.width - source.width) / 2,
							(canvas.height - source.height) / 2,
							source.width,
							source.height
						);

						skinData.msg[_msgNames[i]] = {
							texture: uploadSkinTexture(targetGl, canvas, enableMipmap),
							canvas: canvas
						};
					}

					for (let i = 0; i < 6; i++) {
						//bluemsg.spr miss crit lucky...

						const source = sprBlue.getCanvasFromFrame(i);
						const canvas = document.createElement('canvas');
						const ctx = canvas.getContext('2d');

						canvas.width = WebGL.toPowerOfTwo(source.width) * dpr;
						canvas.height = WebGL.toPowerOfTwo(source.height) * dpr;
						ctx.drawImage(
							source,
							(canvas.width - source.width) / 2,
							(canvas.height - source.height) / 2,
							source.width,
							source.height
						);

						skinData.msgBlue[_msgNames[i]] = {
							texture: uploadSkinTexture(targetGl, canvas, enableMipmap),
							canvas: canvas
						};
					}
				}
			);
		});
	}

	/**
	 * Rebuild cached damage skin GPU textures after WebGL context loss/restoration.
	 *
	 * @param {object} [gl] restored WebGL context
	 */
	static reset(gl) {
		for (let i = 0; i < _list.length; ++i) {
			releaseDamage(_list[i]);
		}
		_list.length = 0;

		if (!gl || (gl.isContextLost && gl.isContextLost())) {
			_glContext = null;
			for (const skinIdStr of Object.keys(_loadedSkinsData)) {
				const skinData = _loadedSkinsData[skinIdStr];
				if (skinData) {
					skinData.digitTextures = null;
				}
			}
			return;
		}

		_glContext = gl;
		const enableMipmap = Configs.get('enableMipmap');
		for (const skinIdStr of Object.keys(_loadedSkinsData)) {
			const skinData = _loadedSkinsData[skinIdStr];
			if (!skinData || !skinData.numbers || !skinData.numbers[0]) {
				delete _loadedSkinsData[skinIdStr];
				continue;
			}
			rebuildSkinTextures(gl, skinData, enableMipmap);
		}

		Damage.init(gl);
	}

	/**
	 * Add Damage to the scene
	 *
	 * @param {number} damage
	 * @param {Entity} entity to receive the damage
	 * @param {number} tick
	 * @param {number} type - Damage|Heal
	 */
	static add(damage, entity, tick, weapon, type, color) {
		const perfOn = PerfProbe.enabled;
		const dmgT0 = perfOn ? performance.now() : 0;
		_skin = GraphicsSettings.damageSkin || 0;

		if (_skin == 3) {
			return;
		}

		if (PACKETVER.value < 20220821) {
			_skin = 0;
		}

		let skinData = _loadedSkinsData[_skin];
		let numbersData, msgData, msgBlueData;
		if (skinData) {
			numbersData = skinData.numbers;
			msgData = skinData.msg;
			msgBlueData = skinData.msgBlue;
		} else {
			if (_loadedSkinsData[0]) {
				skinData = _loadedSkinsData[0];
				numbersData = skinData.numbers;
				msgData = skinData.msg;
				msgBlueData = skinData.msgBlue;
			} else {
				console.warn('Damage::add() - No Damage Skin Loaded.');
				return;
			}
		}

		// Can not display negative damages.
		// Need to wait the client to load damage sprite
		if (damage < 0 || !numbersData[0] || !msgData.miss || !msgBlueData.miss) {
			return;
		}

		// Can't render floating points
		damage = Math.floor(damage);

		let i, count;
		let suffix = null;

		if (_enableSuffix) {
			// Check for large numbers and convert accordingly
			if (damage >= 100000000) {
				damage = Math.floor(damage / 1000000);
				suffix = 11; // 'M'
			} else if (damage >= 1000000) {
				damage = Math.floor(damage / 1000);
				suffix = 10; // 'K'
			}
		}

		const numbers = damage.toString().split('');

		// Add suffix to numbers if it exists
		if (suffix !== null) {
			numbers.push(suffix);
		}

		const obj = acquireDamage();

		obj.type = type || (damage ? Damage.TYPE.DAMAGE : Damage.TYPE.MISS);
		if (entity.objecttype === entity.constructor.TYPE_PC) {
			obj.type |= Damage.TYPE.ENEMY;
		}

		obj.color[0] = 1.0;
		obj.color[1] = 1.0;
		obj.color[2] = 1.0;
		obj.color[3] = 1.0;
		obj.hasOffset = false;
		obj.soundFile = null;
		obj.delay = 1500;
		obj.startTick = tick;
		obj.entity = entity;

		if (obj.type & Damage.TYPE.SP) {
			// MET_NUMBER_HEAL, blue (0xFF0000FF, ZC_PAR_CHANGE SP / MG_SRECOVERY)
			obj.color[0] = 0.0;
			obj.color[1] = 0.0;
			obj.color[2] = 1.0;
			obj.delay = TOTAL_FRAMES * MSG_FRAME_MS;
		} else if (obj.type & Damage.TYPE.HEAL) {
			// MET_NUMBER_HEAL, green (0xFF00FF00)
			obj.color[0] = 0.0;
			obj.color[1] = 1.0;
			obj.color[2] = 0.0;
			obj.delay = TOTAL_FRAMES * MSG_FRAME_MS;
		} else if (obj.type & Damage.TYPE.ENEMY && !(obj.type & Damage.TYPE.CRIT)) {
			// red (0xFFFF0000); a critical stays yellow on any target (AM_ATTACKED_CRITICAL)
			obj.color[0] = 1.0;
			obj.color[1] = 0.0;
			obj.color[2] = 0.0;
		} else if (obj.type & Damage.TYPE.COMBO) {
			// MET_NUMBER_TOTAL, yellow (0xFFFFFF00)
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 0.0;
			obj.delay = TOTAL_FRAMES * MSG_FRAME_MS;
		} else if (obj.type & Damage.TYPE.CRIT) {
			// yellow (0xFFFFFF00)
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 0.0;

			// AM_MAKE_CRITICAL_EFFECT: the burst behind the number (MET_CRITICAL_EFFECT, 0xFFAAAAAA)
			const bgObj = acquireDamage();
			bgObj.type = Damage.TYPE.CRIT;
			bgObj.isCritBurst = true;
			bgObj.color[0] = 0xaa / 255;
			bgObj.color[1] = 0xaa / 255;
			bgObj.color[2] = 0xaa / 255;
			bgObj.color[3] = 1.0;
			bgObj.delay = NUMBER_FRAMES * MSG_FRAME_MS;
			bgObj.startTick = tick;
			bgObj.entity = entity;
			bgObj.drift = numberDrift(entity);
			bgObj.baseZ = entity.position[2];
			bgObj.texture = msgData.critbg.texture;
			bgObj.width = msgData.critbg.canvas.width;
			bgObj.height = msgData.critbg.canvas.height;
			bgObj.hasOffset = false;
			bgObj.soundFile = null;
			bgObj.isDisposable = false;
			_list.push(bgObj);
		} else if (obj.type & Damage.TYPE.COMBO_B) {
			// white
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 1.0;

			obj.delay = TOTAL_FRAMES * MSG_FRAME_MS;

			// AM_MAKE_BLUE_EFFECT (MET_BLUE_EFFECT): the blue burst behind the total
			const bgObj = acquireDamage();
			bgObj.type = obj.type;
			bgObj.isBlueBurst = true;
			bgObj.color[0] = 150 / 255;
			bgObj.color[1] = 150 / 255;
			bgObj.color[2] = 1.0;
			bgObj.color[3] = 1.0;
			bgObj.delay = TOTAL_FRAMES * MSG_FRAME_MS;
			bgObj.startTick = tick;
			bgObj.entity = entity;
			bgObj.texture = msgBlueData.critbg.texture;
			bgObj.width = msgBlueData.critbg.canvas.width;
			bgObj.height = msgBlueData.critbg.canvas.height;
			bgObj.hasOffset = false;
			bgObj.soundFile = null;
			bgObj.isDisposable = false;
			_list.push(bgObj);
		} else {
			// white
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 1.0;
		}

		// a number in a colour of its own (ZC_NOTIFY_EFFECT3's EF_*_NUMBER: 0xAARRGGBB)
		if (color !== undefined) {
			obj.color[0] = ((color >>> 16) & 0xff) / 255;
			obj.color[1] = ((color >>> 8) & 0xff) / 255;
			obj.color[2] = (color & 0xff) / 255;
		}

		// Miss
		if (!damage) {
			if (MapPreferences.miss) {
				obj.texture = msgData.miss.texture;
				obj.width = msgData.miss.canvas.width;
				obj.height = msgData.miss.canvas.height;
				obj.isDisposable = false;
				obj.delay = MISS_FRAMES * MSG_FRAME_MS;
				_list.push(obj);
			} else {
				releaseDamage(obj);
			}
			return;
		}

		// Use pre-uploaded per-digit textures from Damage.init() — zero per-hit canvas/GL uploads.
		obj.texture = null;
		obj.digitTextures = skinData.digitTextures;
		obj.skinScale = skinData.digitScale || skinData.Scale;
		obj.digitPitch = skinData.digitPitch || DIGIT_PITCH;
		if (!obj.digits) {
			obj.digits = [];
		}
		obj.digits.length = numbers.length;
		for (i = 0, count = numbers.length; i < count; ++i) {
			obj.digits[i] = Number(numbers[i]);
		}
		obj.width = 0;
		obj.height = 0;
		obj.isDisposable = false;
		if (!(obj.type & (Damage.TYPE.COMBO | Damage.TYPE.COMBO_B | Damage.TYPE.HEAL | Damage.TYPE.SP))) {
			obj.delay = NUMBER_FRAMES * MSG_FRAME_MS;
			obj.drift = numberDrift(entity);
			obj.baseZ = entity.position[2];
		}

		let hitSound;
		if (entity.objecttype === Entity.TYPE_PC) {
			hitSound = DB.getJobHitSound(entity._job);
		} else {
			if (weapon || weapon === 0) {
				hitSound = DB.getWeaponHitSound(weapon);
			}
		}

		if (hitSound) {
			obj.soundFile = hitSound;
		}

		_list.push(obj);

		if (perfOn) {
			PerfProbe.endPhase(PerfProbe.PHASE.DAMAGE_ADD, dmgT0);
			PerfProbe.inc(PerfProbe.COUNTER.DAMAGE_ADDED);
		}
	}

	/**
	 * Remove damages from map, clean up memory
	 *
	 * @param {object} gl context
	 */
	static free(gl) {
		_list.forEach(item => {
			if (item.isDisposable) {
				gl.deleteTexture(item.texture);
			}
		});

		_list.length = 0;
	}

	/**
	 * Rendering damages on maps
	 *
	 * @param {object} gl context
	 * @param {mat4} modelView
	 * @param {mat4} projection
	 * @param {object} fog structure
	 * @param {number} tick - game tick
	 */
	// Render all damages.
	static render(gl, modelView, projection, fog, tick) {
		// Nothing to render exiting
		if (!_list.length) {
			return;
		}

		// Init program
		SpriteRenderer.bind3DContext(gl, modelView, projection, fog);

		// Base parameters
		SpriteRenderer.shadow = 1.0;
		SpriteRenderer.angle = 0;
		SpriteRenderer.image.palette = null;
		SpriteRenderer.sprite = _rgbaFrame;

		let i, count, perc;
		let damage;
		let size;

		const skinData = _loadedSkinsData[_skin];

		// Render all list
		for (i = 0, count = _list.length; i < count; ++i) {
			damage = _list[i];

			// Not now.
			if (damage.startTick > tick) {
				continue;
			}

			// Remove it from list, time passed.
			if (damage.startTick + damage.delay < tick) {
				if (damage.isDisposable) {
					gl.deleteTexture(damage.texture);
				}
				releaseDamage(damage);
				_list.splice(i, 1);
				count--;
				i--;
				continue;
			}

			perc = (tick - damage.startTick) / damage.delay;

			// Combo total: MET_NUMBER_TOTAL (and its blue burst, MET_BLUE_EFFECT)
			if (damage.type & Damage.TYPE.COMBO || damage.type & Damage.TYPE.COMBO_B) {
				// the client removes an actor's total when the next one comes
				if (damage.startTick < prevCombo[damage.entity.GID]) {
					continue;
				}
				prevCombo[damage.entity.GID] = damage.startTick;

				const frames = (tick - damage.startTick) / MSG_FRAME_MS;
				const fade = frames > 90 ? (frames - 90) * 8 : 0;
				if (damage.scale === undefined) {
					damage.scale = damage.isBlueBurst ? 3.0 : 0.5;
				}
				let up;
				if (damage.isBlueBurst) {
					// from scale 3 held to 2; alpha 210 then fading; 15 above the total
					damage.scale = Math.min(damage.scale + frames * 0.15, 2.0);
					perc = 1 - Math.max(210 - fade, 0) / 255;
					up = 12 + 15 + frames * 0.1;
				} else {
					// scale 0.5 growing by frames * 0.18 each update to 3; alpha 250 then fading 8 a frame
					damage.scale = Math.min(damage.scale + frames * 0.18, 3.0);
					perc = 1 - Math.max(250 - fade, 0) / 255;
					up = 15 + 12 + frames * 0.1;
				}
				size = damage.scale;

				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.entity.position[2] + up / 5;
			}

			// Damage: MET_NUMBER / MET_NUMBER_CRITICAL, and the critical burst (MET_CRITICAL_EFFECT)
			else if (damage.type & Damage.TYPE.DAMAGE || damage.type & Damage.TYPE.CRIT) {
				const frames = (tick - damage.startTick) / MSG_FRAME_MS;
				if (damage.drift) {
					numberPosition(damage, frames, SpriteRenderer.position);
				} else {
					SpriteRenderer.position[0] = damage.entity.position[0];
					SpriteRenderer.position[1] = damage.entity.position[1];
					SpriteRenderer.position[2] = damage.entity.position[2] + 2;
				}
				if (damage.isCritBurst) {
					// scale 3 shrinking 0.144 a frame to 1; alpha 255 - 3.45 a frame
					size = Math.max(3 - frames * 0.24 * 0.6, 1);
					perc = 1 - Math.max(255 - frames * 3.45, 0) / 255;
				} else {
					// scale 5 shrinking 0.24 a frame to 1.2 (1.3 critical); alpha 250 - 3.4 a frame
					size = Math.max(5 - frames * 0.24, damage.type & Damage.TYPE.CRIT ? 1.3 : 1.2);
					perc = 1 - Math.max(250 - frames * 3.4, 0) / 255;
				}

				if (damage.soundFile) {
					if (damage.type & Damage.TYPE.ENDURE) {
						Sound.playPosition(EndureSound, damage.entity.position);
					}

					Sound.playPosition(damage.soundFile, damage.entity.position);
					delete damage.soundFile;
				}
			}

			// Heal
			else if (damage.type & (Damage.TYPE.HEAL | Damage.TYPE.SP)) {
				// MET_NUMBER_HEAL: on the owner, 12 above its feet rising 0.18 a frame; scale 5 shrinking 0.24
				// a frame to 1; alpha 250 - 2 a frame; 120 frames
				const frames = (tick - damage.startTick) / MSG_FRAME_MS;
				size = Math.max(5 - frames * 0.24, 1);
				perc = 1 - Math.max(250 - frames * 2, 0) / 255;
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.entity.position[2] + (12 + frames * 0.18) / 5;
			}

			// MET_MISS: on the owner, 12 above its feet rising 0.54 a frame; alpha 250 - 3 a frame; 80 frames
			else if (damage.type & Damage.TYPE.MISS) {
				const frames = (tick - damage.startTick) / MSG_FRAME_MS;
				perc = 1 - Math.max(250 - frames * 3, 0) / 255;
				size = 0.5;
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.entity.position[2] + (12 + frames * 0.54) / 5;
			}

			// Miss
			else if (damage.type & Damage.TYPE.LUCKY) {
				perc = (tick - damage.startTick) / 800;
				size = 0.5;
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.entity.position[2] + 3.5 + perc * 7;
			}

			damage.color[3] = 1.0 - perc;

			// msg.act action 2 (the critical and blue bursts) draws frame 3 at scale 1, 3 pixels up
			if (damage.isCritBurst || damage.isBlueBurst) {
				damage.offset[0] = 0;
				damage.offset[1] = -3 * size;
				damage.hasOffset = true;
			}

			SpriteRenderer.xSize = 5;
			SpriteRenderer.ySize = 5;
			SpriteRenderer.color.set(damage.color);

			if (damage.digits && damage.digits.length && damage.digitTextures) {
				const scaleX = damage.skinScale && damage.skinScale[0] ? damage.skinScale[0] : 1;
				const scaleY = damage.skinScale && damage.skinScale[1] ? damage.skinScale[1] : 1;
				const baseOffsetX = damage.hasOffset ? damage.offset[0] : 0;
				const baseOffsetY = damage.hasOffset ? damage.offset[1] : 0;
				const digitCount = damage.digits.length;
				const pitch = damage.digitPitch || DIGIT_PITCH;

				for (let d = 0; d < digitCount; ++d) {
					const dt = damage.digitTextures[damage.digits[d]];
					if (!dt) {
						continue;
					}
					SpriteRenderer.size[0] = dt.width * size * scaleX;
					SpriteRenderer.size[1] = dt.height * size * scaleY;
					SpriteRenderer.offset[0] = baseOffsetX + (d - (digitCount - 1) * 0.5) * pitch * size * scaleX;
					SpriteRenderer.offset[1] = baseOffsetY;
					SpriteRenderer.depth = i + d * 0.001;
					SpriteRenderer.image.texture = dt.texture;
					SpriteRenderer.runWithDepth(false, false, true, renderDamageSprite);
				}
			} else {
				SpriteRenderer.size[0] = damage.width * size;
				SpriteRenderer.size[1] = damage.height * size;

				if (skinData && skinData.Scale) {
					SpriteRenderer.size[0] *= skinData.Scale[0];
					SpriteRenderer.size[1] *= skinData.Scale[1];
				}

				if (damage.hasOffset) {
					SpriteRenderer.offset[0] = damage.offset[0];
					SpriteRenderer.offset[1] = damage.offset[1];
				} else {
					SpriteRenderer.offset[0] = 0;
					SpriteRenderer.offset[1] = 0;
				}

				SpriteRenderer.depth = i;
				SpriteRenderer.image.texture = damage.texture;
				SpriteRenderer.runWithDepth(false, false, true, renderDamageSprite);
			}
		}

		// Restore GL state
		SpriteRenderer.unbind(gl);
	}
}
/**
 * Damage type constant
 */
Damage.TYPE = {
	HEAL: 1 << 0,
	MISS: 1 << 1,
	DAMAGE: 1 << 2,
	ENEMY: 1 << 3,
	COMBO: 1 << 4,
	COMBO_FINAL: 1 << 5,
	SP: 1 << 6,
	CRIT: 1 << 7,
	LUCKY: 1 << 8,
	ENDURE: 1 << 9,
	COMBO_B: 1 << 10
};

/**
 * Export
 */
export default Damage;
