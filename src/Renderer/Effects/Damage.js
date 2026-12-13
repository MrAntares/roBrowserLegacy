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
import Sprite from 'Loaders/Sprite.js';
import Action from 'Loaders/Action.js';
import Renderer from 'Renderer/Renderer.js';
import SpriteRenderer from 'Renderer/SpriteRenderer.js';
import MapPreferences from 'Preferences/Map.js';
import DB from 'DB/DBManager.js';
import Sound from 'Audio/SoundManager.js';
import EffectManager from 'Renderer/EffectManager.js';
import MemoryManager from 'Core/MemoryManager.js';
import Entity from 'Renderer/Entity/Entity.js';
import Camera from 'Renderer/Camera.js';
import GraphicsSettings from 'Preferences/Graphics.js';
import PACKETVER from 'Network/PacketVerManager.js';

// Desktop CMsgEffect timing and world-unit conversion (MsgEffect.cpp, GameActor.cpp:1110, TerrainResource.cpp:14):
// elapsed = (now - startTime) / 24.0; 1 roBrowser cell = 5 desktop world units (WORLD_TO_CELL = 0.2).
const FRAME_MS = 24.0;
const WORLD_TO_CELL = 0.2;
const DAMAGE_LIFETIME_FRAMES = 70.0;
const MISS_LIFETIME_FRAMES = 80.0;
const HEAL_LIFETIME_FRAMES = 120.0;
const COMBO_LIFETIME_FRAMES = 120.0;
const DAMAGE_LIFETIME_MS = DAMAGE_LIFETIME_FRAMES * FRAME_MS; // 1680 ms
const MISS_LIFETIME_MS = MISS_LIFETIME_FRAMES * FRAME_MS; // 1920 ms
const HEAL_LIFETIME_MS = HEAL_LIFETIME_FRAMES * FRAME_MS; // 2880 ms
const COMBO_LIFETIME_MS = COMBO_LIFETIME_FRAMES * FRAME_MS; // 2880 ms
const DRIFT_Y_STEP = 4.0 / 3.0; // height / (height * 3.0f * 0.25f) in MsgEffectDriftHeight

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
	obj.soundFile = null;
	obj.hasOffset = false;
	obj.isDisposable = false;
	obj.isBg = false;
	obj.initialized = false;
	obj.baseZ = 0;
	obj.driftX = 0;
	obj.driftY = 0;
	obj.driftZ = 0;
	if (_pool.length < MAX_POOL) {
		_pool.push(obj);
	}
}

/**
 * Compute horizontal drift vector in desktop world units per step (MsgEffectDriftDirection, MsgEffect.cpp:133-199).
 *
 * @param {number} motionType - GraphicsSettings.damageMotion (0: owner facing, 1: left, 2: center, 3: right)
 * @param {number} entityDirection - roBrowser Entity.direction (0..7)
 * @param {number} cameraYawDeg - Camera.angleFinal[1] in degrees (desktop desiredYaw = -cameraYawDeg)
 * @param {Float32Array|number[]} [out] - optional 2-element output [driftX, driftZ]
 * @returns {Float32Array|number[]} [driftX, driftZ] in desktop world units
 */
export function computeDriftDirection(motionType, entityDirection, cameraYawDeg, out) {
	let dx = 0.0;
	let dz = 0.0;

	if (motionType === 0) {
		// Desktop DAMAGE_SKIN_DRIFT_OWNER_FACING:
		// roBrowser entity.direction -> desktop render.angle: 0(S)=0, 7(SE)=45, 6(E)=90, ..., 1(SW)=315
		const dir = (((entityDirection | 0) % 8) + 8) % 8;
		const angle = ((8 - dir) % 8) * 45;
		if (angle >= 0 && angle < 90) {
			dx = -0.8;
			dz = 0.8;
		} else if (angle >= 90 && angle < 180) {
			dx = -0.8;
			dz = -0.8;
		} else if (angle >= 180 && angle < 270) {
			dx = 0.8;
			dz = -0.8;
		} else {
			dx = 0.8;
			dz = 0.8;
		}
	} else {
		if (motionType === 1) {
			// Left (desktop DAMAGE_SKIN_DRIFT_NEGATIVE_X)
			dx = -0.8;
			dz = -0.8;
		} else if (motionType === 2) {
			// Top / Center (desktop DAMAGE_SKIN_DRIFT_CENTER)
			dx = 0.01;
			dz = 0.01;
		} else if (motionType === 3) {
			// Right (desktop DAMAGE_SKIN_DRIFT_POSITIVE_X)
			dx = 0.8;
			dz = -0.8;
		}

		// Desktop MatrixMult(v, MakeYRotation(desiredYaw)), where desiredYaw = -Camera.angleFinal[1]
		const yawRad = (-(cameraYawDeg || 0) / 180.0) * Math.PI;
		const cos = Math.cos(yawRad);
		const sin = Math.sin(yawRad);
		const rx = dx * cos + dz * sin;
		const rz = -dx * sin + dz * cos;
		dx = rx;
		dz = rz;
	}

	if (out) {
		out[0] = dx;
		out[1] = dz;
		return out;
	}
	return [dx, dz];
}

/**
 * Compute desktop normal/crit damage height in roBrowser Z-up cells (MsgEffectDriftHeight, MsgEffect.cpp:202-211).
 *
 * @param {number} baseZ - entity.position[2] at impact time (cells)
 * @param {number} elapsed - elapsed 24ms frames since impact
 * @param {number} driftY - desktop m_drift.y accumulator (0 on first frame, 4/3 thereafter)
 * @returns {number} world Z in roBrowser cells
 */
export function computeDamageHeight(baseZ, elapsed, driftY) {
	// Desktop m_baseY = owner.y - 12.0, where owner.y = -baseZ * 5.0
	const baseYDesktop = -baseZ * 5.0 - 12.0;
	const heightDesktop = baseYDesktop + 8.0 - (2.0 - elapsed / 30.0) * elapsed + driftY;
	return -heightDesktop * WORLD_TO_CELL;
}

const _driftScratch = new Float32Array(2);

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

/**
 * Damage Namespace
 */
class Damage {
	constructor() {
		this.entity = null;
		this.startTick = 0;
		this.type = 0;
		this.color = new Float32Array(4);
		this.delay = DAMAGE_LIFETIME_MS;
		this.texture = null;
		this.width = 0;
		this.height = 0;
		this.offset = new Float32Array(2);
		this.hasOffset = false;
		this.soundFile = null;
		this.isDisposable = false;
		this.isBg = false;
		this.initialized = false;
		this.baseZ = 0;
		this.driftX = 0;
		this.driftY = 0;
		this.driftZ = 0;
	}

	/**
	 * Convert sprite to image Data
	 * @param {object} gl - WebGL context
	 */
	static init(gl) {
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
					let sprNumbers, sprMsg, sprBlue, actNumbers;
					const enableMipmap = Configs.get('enableMipmap');

					// Load it properly later using webgl
					MemoryManager.remove(gl, msg);

					try {
						sprNumbers = new Sprite(numbers);
						sprMsg = new Sprite(msg);
						sprBlue = new Sprite(bluemsg);
						actNumbers = new Action(numbersAct);
					} catch (e) {
						console.error('Damage::init() - ' + e.message);
						return;
					}

					skinData.Scale = [1.0, 1.0];
					skinData.Offset = [0, 0];
					if (
						actNumbers.actions &&
						actNumbers.actions[0] &&
						actNumbers.actions[0].animations &&
						actNumbers.actions[0].animations[0] &&
						actNumbers.actions[0].animations[0].layers &&
						actNumbers.actions[0].animations[0].layers[0]
					) {
						const layer0 = actNumbers.actions[0].animations[0].layers[0];
						skinData.Scale = layer0.scale || [1.0, 1.0];
						skinData.Offset = layer0.pos || [0, 0];
					}

					// Create SpriteSheet
					for (let i = 0; i < skinData.numbers.length; ++i) {
						skinData.numbers[i] = sprNumbers.getCanvasFromFrame(i);
					}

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
							texture: gl.createTexture(),
							canvas: canvas
						};

						gl.bindTexture(gl.TEXTURE_2D, skinData.msg[_msgNames[i]].texture);
						gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
						if (enableMipmap) {
							gl.generateMipmap(gl.TEXTURE_2D);
						}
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
							texture: gl.createTexture(),
							canvas: canvas
						};

						gl.bindTexture(gl.TEXTURE_2D, skinData.msgBlue[_msgNames[i]].texture);
						gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
						gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
						if (enableMipmap) {
							gl.generateMipmap(gl.TEXTURE_2D);
						}
					}
				}
			);
		});
	}

	/**
	 * Add Damage to the scene
	 *
	 * @param {number} damage
	 * @param {Entity} entity to receive the damage
	 * @param {number} tick
	 * @param {number} type - Damage|Heal
	 */
	static add(damage, entity, tick, weapon, type) {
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

		const PADDING = 2;
		let i, count;
		let frame;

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

		let width = 0;
		let height = 0;
		const gl = Renderer.gl;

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
		obj.isBg = false;
		obj.initialized = false;
		obj.baseZ = 0;
		obj.driftX = 0;
		obj.driftY = 0;
		obj.driftZ = 0;
		obj.delay = DAMAGE_LIFETIME_MS;
		if (obj.type & Damage.TYPE.COMBO || obj.type & Damage.TYPE.COMBO_B) {
			obj.delay = COMBO_LIFETIME_MS;
		} else if (obj.type & Damage.TYPE.HEAL) {
			obj.delay = HEAL_LIFETIME_MS;
		} else if (obj.type & Damage.TYPE.MISS || obj.type & Damage.TYPE.LUCKY) {
			obj.delay = MISS_LIFETIME_MS;
		}
		obj.startTick = tick;
		obj.entity = entity;

		if (obj.type & Damage.TYPE.SP) {
			// blue
			obj.color[0] = 0.13;
			obj.color[1] = 0.19;
			obj.color[2] = 0.75;
		} else if (obj.type & Damage.TYPE.HEAL) {
			// green
			obj.color[0] = 0.0;
			obj.color[1] = 1.0;
			obj.color[2] = 0.0;
		} else if (obj.type & Damage.TYPE.ENEMY) {
			// red
			obj.color[0] = 1.0;
			obj.color[1] = 0.0;
			obj.color[2] = 0.0;
		} else if (obj.type & Damage.TYPE.COMBO) {
			// yellow
			obj.color[0] = 0.9;
			obj.color[1] = 0.9;
			obj.color[2] = 0.15;
		} else if (obj.type & Damage.TYPE.CRIT) {
			// yellow
			obj.color[0] = 0.9;
			obj.color[1] = 0.9;
			obj.color[2] = 0.15;

			// Add CRIT background (MET_CRITICAL_EFFECT, MsgEffect.cpp:403-422, 1850-1859)
			const bgObj = acquireDamage();
			bgObj.type = Damage.TYPE.CRIT;
			bgObj.color[0] = 0xaa / 255;
			bgObj.color[1] = 0xaa / 255;
			bgObj.color[2] = 0xaa / 255;
			bgObj.color[3] = 1.0;
			bgObj.delay = DAMAGE_LIFETIME_MS;
			bgObj.startTick = tick;
			bgObj.entity = entity;
			bgObj.texture = msgData.critbg.texture;
			bgObj.width = msgData.critbg.canvas.width;
			bgObj.height = msgData.critbg.canvas.height;
			bgObj.offset[0] = 0.0;
			bgObj.offset[1] = -3.0;
			bgObj.hasOffset = true;
			bgObj.soundFile = null;
			bgObj.isDisposable = false;
			bgObj.isBg = true;
			bgObj.initialized = false;
			bgObj.baseZ = 0;
			bgObj.driftX = 0;
			bgObj.driftY = 0;
			bgObj.driftZ = 0;
			_list.push(bgObj);

			// Add hit effect
			const EF_Init_Par = {
				effectId: 1,
				ownerAID: entity.GID,
				position: entity.position,
				startTick: tick
			};
			EffectManager.spam(EF_Init_Par);
		} else if (obj.type & Damage.TYPE.COMBO_B) {
			// white
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 1.0;

			// Add Blue CRIT background (MET_BLUE_EFFECT, MsgEffect.cpp:379-401, 1851-1859)
			const bgObj = acquireDamage();
			bgObj.type = obj.type;
			bgObj.color[0] = 0xaa / 255;
			bgObj.color[1] = 0xaa / 255;
			bgObj.color[2] = 0xaa / 255;
			bgObj.color[3] = 1.0;
			bgObj.delay = COMBO_LIFETIME_MS;
			bgObj.startTick = tick;
			bgObj.entity = entity;
			bgObj.texture = msgBlueData.critbg.texture;
			bgObj.width = msgBlueData.critbg.canvas.width;
			bgObj.height = msgBlueData.critbg.canvas.height;
			bgObj.offset[0] = 0.0;
			bgObj.offset[1] = -3.0;
			bgObj.hasOffset = true;
			bgObj.soundFile = null;
			bgObj.isDisposable = false;
			bgObj.isBg = true;
			bgObj.initialized = false;
			bgObj.baseZ = 0;
			bgObj.driftX = 0;
			bgObj.driftY = 0;
			bgObj.driftZ = 0;
			_list.push(bgObj);
		} else {
			// white
			obj.color[0] = 1.0;
			obj.color[1] = 1.0;
			obj.color[2] = 1.0;
		}

		// Miss
		if (!damage) {
			if (MapPreferences.miss) {
				obj.delay = MISS_LIFETIME_MS;
				obj.texture = msgData.miss.texture;
				obj.width = msgData.miss.canvas.width;
				obj.height = msgData.miss.canvas.height;
				obj.isDisposable = false;
				_list.push(obj);
			} else {
				releaseDamage(obj);
			}
			return;
		}

		// Calculate canvas width and height
		for (i = 0, count = numbers.length; i < count; ++i) {
			frame = numbersData[numbers[i]];
			width += frame.width + PADDING;
			height = Math.max(height, frame.height);
		}

		// Set canvas size (pow of 2 for webgl).
		const finalWidth = WebGL.toPowerOfTwo(width) * dpr;
		const finalHeight = WebGL.toPowerOfTwo(height) * dpr;

		if (procCanvas.width !== finalWidth || procCanvas.height !== finalHeight) {
			procCanvas.width = finalWidth;
			procCanvas.height = finalHeight;
		} else {
			procCtx.clearRect(0, 0, finalWidth, finalHeight);
		}

		// find where to start to get the image at the center
		const start_x = (finalWidth - width) >> 1;
		const start_y = (finalHeight - height) >> 1;

		// build texture
		width = 0;
		for (i = 0, count = numbers.length; i < count; ++i) {
			frame = numbersData[numbers[i]];
			procCtx.drawImage(frame, start_x + width, start_y + ((height - frame.height) >> 1));
			width += frame.width + PADDING;
		}

		const texture = gl.createTexture();

		const enableMipmap = Configs.get('enableMipmap');
		gl.bindTexture(gl.TEXTURE_2D, texture);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, procCanvas);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		if (enableMipmap) {
			gl.generateMipmap(gl.TEXTURE_2D);
		}

		obj.texture = texture;
		obj.width = finalWidth;
		obj.height = finalHeight;
		obj.isDisposable = true;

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

		let i, count, elapsed;
		let damage;
		let size = 1.0;
		let alpha = 1.0;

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

			elapsed = (tick - damage.startTick) / FRAME_MS;

			// Capture impact terrain height (m_baseY) and drift direction on first active tick
			if (!damage.initialized) {
				damage.baseZ = damage.entity.position[2];
				damage.driftY = 0;
				const motionType = GraphicsSettings.damageMotion || 0;
				const yawDeg = Camera.angleFinal ? Camera.angleFinal[1] : 0;
				computeDriftDirection(motionType, damage.entity.direction || 0, yawDeg, _driftScratch);
				damage.driftX = _driftScratch[0];
				damage.driftZ = _driftScratch[1];
				damage.initialized = true;
			}

			// Combo title (MET_NUMBER_TOTAL / MET_BLUE_EFFECT, MsgEffect.cpp:359-401, 1752-1763)
			if (damage.type & Damage.TYPE.COMBO || damage.type & Damage.TYPE.COMBO_B) {
				//Combo title need to remove if new one come up
				if (damage.startTick < prevCombo[damage.entity.GID]) {
					continue;
				}
				prevCombo[damage.entity.GID] = damage.startTick;

				// TODO: fix it
				// Remove intermediate combo hit once it has been superseded / timed out
				if (!(damage.type & Damage.TYPE.COMBO_FINAL) && elapsed > 18.0) {
					damage.startTick = 0;
				}

				const fade = elapsed > 90.0 ? (elapsed - 90.0) * 8.0 : 0.0;
				if (damage.isBg) {
					// MET_BLUE_EFFECT: scale clamps to 2.0, alpha 210 - fade
					size = 2.0;
					alpha = fade > 210.0 ? 0.0 : (210.0 - fade) / 255.0;
				} else {
					// MET_NUMBER_TOTAL: starts at 0.5, grows rapidly to 3.0, alpha 250 - fade
					size = Math.min(3.0, 0.5 + 0.135 * elapsed * elapsed);
					alpha = Math.max(0.0, (250.0 - fade) / 255.0);
				}

				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.baseZ + (27.0 + elapsed * 0.1) * WORLD_TO_CELL;
			}

			// Damage / Critical (MET_NUMBER, MET_NUMBER_HALF, MET_NUMBER_CRITICAL, MET_CRITICAL_EFFECT)
			else if (damage.type & Damage.TYPE.DAMAGE || damage.type & Damage.TYPE.CRIT) {
				if (damage.isBg) {
					// MET_CRITICAL_EFFECT (MsgEffect.cpp:403-422)
					size = Math.max(1.0, 3.0 - elapsed * 0.24 * 0.6);
					alpha = Math.max(0.0, (255.0 - elapsed * 3.45) / 255.0);
				} else if (damage.type & Damage.TYPE.CRIT) {
					// MET_NUMBER_CRITICAL (MsgEffect.cpp:272-285)
					size = Math.max(1.3, 5.0 - elapsed * 0.24);
					alpha = Math.max(0.0, (250.0 - elapsed * 3.4) / 255.0);
				} else {
					// MET_NUMBER / MET_NUMBER_HALF (MsgEffect.cpp:310-324)
					size = Math.max(1.2, 5.0 - elapsed * 0.24);
					alpha = Math.max(0.0, (250.0 - elapsed * 3.4) / 255.0);
				}

				// MsgEffectDrift / MsgEffectDriftStepped (MsgEffect.cpp:214-228)
				const step = elapsed / 3.0 + 3.0;
				SpriteRenderer.position[0] = damage.entity.position[0] + damage.driftX * step * WORLD_TO_CELL;
				SpriteRenderer.position[1] = damage.entity.position[1] + damage.driftZ * step * WORLD_TO_CELL;

				// MsgEffectDriftHeight (MsgEffect.cpp:202-211)
				const z = computeDamageHeight(damage.baseZ, elapsed, damage.driftY);
				if (z !== 0.0) {
					damage.driftY = DRIFT_Y_STEP;
				}
				SpriteRenderer.position[2] = z;

				if (damage.soundFile) {
					if (damage.type & Damage.TYPE.ENDURE) {
						Sound.playPosition(EndureSound, damage.entity.position);
					}

					Sound.playPosition(damage.soundFile, damage.entity.position);
					damage.soundFile = null;
				}
			}

			// Heal (MET_NUMBER_HEAL, MsgEffect.cpp:562-578, 1780-1798)
			else if (damage.type & Damage.TYPE.HEAL) {
				size = Math.max(1.0, 5.0 - elapsed * 0.24);
				alpha = Math.max(0.0, (250.0 - elapsed * 2.0) / 255.0);
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.baseZ + (12.0 + elapsed * 0.18) * WORLD_TO_CELL;
			}

			// Miss (MET_MISS, MsgEffect.cpp:347-357, 1840-1848)
			else if (damage.type & Damage.TYPE.MISS) {
				size = 0.6;
				alpha = Math.max(0.0, (250.0 - elapsed * 3.0) / 255.0);
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.baseZ + (12.0 + elapsed * 0.54) * WORLD_TO_CELL;
			}

			// Lucky
			else if (damage.type & Damage.TYPE.LUCKY) {
				size = 0.6;
				alpha = Math.max(0.0, (250.0 - elapsed * 3.0) / 255.0);
				SpriteRenderer.position[0] = damage.entity.position[0];
				SpriteRenderer.position[1] = damage.entity.position[1];
				SpriteRenderer.position[2] = damage.baseZ + (12.0 + elapsed * 0.54) * WORLD_TO_CELL;
			}

			const scaleX = skinData && skinData.Scale && skinData.Scale.length ? skinData.Scale[0] : 1.0;
			const scaleY = skinData && skinData.Scale && skinData.Scale.length ? skinData.Scale[1] : 1.0;

			SpriteRenderer.size[0] = damage.width * size * scaleX;
			SpriteRenderer.size[1] = damage.height * size * scaleY;

			damage.color[3] = alpha;

			if (damage.hasOffset) {
				SpriteRenderer.offset[0] = damage.offset[0] * size * scaleX;
				SpriteRenderer.offset[1] = damage.offset[1] * size * scaleY;
			} else if (damage.isDisposable && skinData && skinData.Offset) {
				SpriteRenderer.offset[0] = skinData.Offset[0] * size * scaleX;
				SpriteRenderer.offset[1] = skinData.Offset[1] * size * scaleY;
			} else {
				SpriteRenderer.offset[0] = 0;
				SpriteRenderer.offset[1] = 0;
			}

			SpriteRenderer.depth = i;

			SpriteRenderer.color.set(damage.color);
			SpriteRenderer.image.texture = damage.texture;
			SpriteRenderer.runWithDepth(false, false, true, renderDamageSprite);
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
