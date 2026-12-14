/**
 * Renderer/Effects/Rag/ShieldBoomerang.js
 *
 * A shield thrown at a target that comes back, leaving a short trail: EF_SHIELDBOOMERANG, EF_SHIELDBOOMERANG2 and
 * EF_SHIELDBOOMERANG4 (CRagEffect's TexturedShieldThrow, its PP_SHIELDBOOMERANG primitive moved by
 * PrimShieldBoomerang), and shields flung past the character, EF_SHIELDBOOMERANG3 (ShieldBoomerang3, its
 * PP_SHIELDBOOMERANG3 primitives moved by PrimShieldBoomerang3), and the blue ivy of Tanji: EF_TANJI (TANJI, a
 * PP_SHIELDBOOMERANG too) and EF_TANJI2 (TANJI2, its PP_TANJI2 moved by PrimTanji2), 6 ids, all drawn by
 * RenderFieldPanel; and the puff of air EF_TANJI2 leaves, EF_AIRTEXTURE (AirTexture, its PP_AIRTEXTURE drawn by
 * RenderRing).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/ShieldBoomerangDiff.test.js checks
 * every id against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sound,
 * and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: the shield's picture (EF_SHIELDBOOMERANG2 another, EF_SHIELDBOOMERANG4 an item's), a square 7 across
 * facing the camera, blended, turning 15 degrees a tick. Thrown from 8 above the character's feet, it flies 2 a tick
 * towards the target (the effect's deltaPos), drifting to its height, until it has gone as far; then it turns 5 a tick
 * until it faces the character (within 4 degrees) and flies back, sinking again and fading 12 a tick. Every third
 * tick it leaves its last place behind for a trail of three, dimmer and dimmer. EF_SHIELDBOOMERANG3 flings five
 * smaller ones (5 across), at its start and every 3 ticks after, each from 37.5 behind the character in a direction
 * of its own, 2.5 a tick straight past it, fading in by 45 a tick over 5 and out by 10 a tick from the 15th. On the
 * Einbroch field (ecl_fild01) they are dimmer. The effect sounds at the start.
 *
 * Tanji's ivy (blue_ivy.bmp, light blue, added) is as big as 2 and 0.4 for each of the effect's count, and waits 15
 * ticks (drawn faintly, at alpha 5) before it moves; then it fades in by 25 a tick over 10 and its trail moves up
 * every tick. EF_TANJI's flies to the target like a shield, then goes on past it three times as fast, up to 44 degrees
 * to one side or the other, sinking and fading 12 a tick, with its own sound; EF_TANJI2's flies straight on at its
 * height, without a sound, launching a puff of air (EF_AIRTEXTURE, on the player) where it is every fourth tick.
 *
 * The puff (emp shock.tga, blue (60, 60, 255), added) is a square standing where it was put, across the way from the
 * player to it, 5 from its middle to each corner and widening 0.1 a tick for 49 ticks; it brightens 50 a tick over 5
 * ticks, then fades 3 a tick.
 * tests/renderer/AirTextureDiff.test.js checks it against the reference port of its case.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: the direction of each of EF_SHIELDBOOMERANG3's shields, and which way EF_TANJI's veers
 * (and one the puff of air draws and never uses).
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import Primitive from '../RagEffect/Primitive.js';
import { teiRect } from './TeiRect.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { Thrown } from './ThrowItem.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's Get_Angle: the heading of (x, y), in whole degrees */
function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalY >= 0 ? angle : 360 - angle;
		}
	}
	return 180;
}

/** a right angle on, wrapped */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

/** the client's ClampedRandom: rand() % range, never below 0 */
function clampedRandom(range) {
	return Math.max(rt.rand() % range, 0);
}

const ADDED = 2;
const BLENDED = 6;
const WHITE = [255, 255, 255];
/** Tanji's, added rather than blended */
const IVY_BLUE = [150, 150, 250];

/** the outgoing flight, the turn back, and the way home */
const OUT = 0;
const TURNING = 1;
const BACK = 2;

/** a shield and its trail: Thrown's places, and its quads */
class Shield extends Thrown {
	constructor() {
		super();
		this.size = 7;
		this.speed = 2;
		/** the ticks between the trail's moves */
		this.every = 3;
		this.blend = BLENDED;
		this.color = WHITE;
	}

	/** Tanji's start: a while before it moves, the size of the effect's count, fading in */
	wind(count) {
		this.size = f(f((count | 0) * 0.4000000059604645) + 2);
		this.process = -15;
		this.every = 1;
		this.places[0].alpha = 5;
		this.fades = true;
		this.blend = ADDED;
		this.color = IVY_BLUE;
	}

	/** fades in over its first 10 ticks */
	fadeIn() {
		const item = this.places[0];
		if (this.fades && this.process <= 10) {
			// (5 and 25 for each of 10 ticks: 255 at most)
			item.alpha = toInt16(item.alpha + 25);
		}
	}

	/** the trail moves up every third tick (Tanji's every tick), each place dimmer than the one before it */
	trail() {
		const places = this.places;
		if (this.process % this.every !== 0) {
			return;
		}
		// (the first time, the places behind it are still empty: alpha 0; one dimmed below 0 is never drawn)
		for (let at = 3; at > 0; at--) {
			places[at] = {
				at: vec3(places[at - 1].at.x, places[at - 1].at.y, places[at - 1].at.z),
				turn: places[at - 1].turn,
				alpha: toInt16(places[at - 1].alpha - (at === 1 ? 150 : 25))
			};
		}
	}

	/** turns, and goes its way */
	spin() {
		const item = this.places[0];
		item.turn = toInt16(item.turn - 15);
		if (item.turn < 0) {
			item.turn = toInt16(item.turn + 360);
		}
	}

	go() {
		const item = this.places[0];
		item.at.x = f(item.at.x + f(this.speed * cosine(this.way)));
		item.at.z = f(item.at.z + f(this.speed * sine(this.way)));
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const dimmed = rt.g_modeMgr.GetGameMode().mapName === 'ecl_fild01.rsw';
		for (const place of this.places) {
			if (place.alpha <= 0) {
				continue;
			}
			if (dimmed && place.alpha > 100) {
				place.alpha = 100;
			}
			const angles = [place.turn];
			for (let corner = 1; corner < 4; corner++) {
				angles.push(quarterOn(angles[corner - 1]));
			}
			const corners = angles.map(angle => {
				const point = vec3(f(this.size * cosine(angle)), 0, f(this.size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(place.at.x + point.x), f(place.at.y + point.y), f(place.at.z + point.z));
			});
			this.quad(corners, place.alpha, this.color, this.blend, out);
		}
	}
}

/** EF_SHIELDBOOMERANG's shield, there and back */
export class Boomerang extends Shield {
	constructor() {
		super();
		this.phase = OUT;
		this.reach = 0;
	}

	/**
	 * @param {string} texture
	 * @param {object} from the character
	 * @param {object} target
	 */
	throwAt(texture, from, target) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.target = vec3(target.x, target.y, target.z);
		const x = f(target.x - from.x);
		const z = f(target.z - from.z);
		this.reach = f(Math.sqrt(f(f(z * z) + f(x * x))));
		this.rise = f(f(this.speed / this.reach) * f(target.y - from.y));
		const item = this.places[0];
		item.at = vec3(from.x, f(from.y - 8), from.z);
		item.alpha = 255;
	}

	/** past the target, Tanji's goes on three times as fast, up to 44 degrees aside, without turning back */
	veer() {
		this.phase = BACK;
		this.speed = f(this.speed * 3);
		if (clampedRandom(2) === 0) {
			this.way = toInt16(this.way + clampedRandom(45));
			if (this.way >= 360) {
				this.way = toInt16(this.way - 360);
			}
		} else {
			this.way = toInt16(this.way - clampedRandom(45));
			if (this.way < 0) {
				this.way = toInt16(this.way + 360);
			}
		}
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const home = master.render.position;
		const item = this.places[0];
		this.process += 1;
		if (this.process <= 0) {
			++this.state.stateCnt;
			return this.state.stateCnt <= this.state.duration;
		}
		this.fadeIn();
		this.trail();
		this.spin();
		if (this.process === 1) {
			this.way = heading(f(this.target.x - item.at.x), f(this.target.z - item.at.z));
		}
		if (this.phase === OUT) {
			if (this.reach < f(this.speed * this.process)) {
				if (this.fades) {
					this.veer();
				} else {
					this.phase = TURNING;
				}
			}
			item.at.y = f(item.at.y + this.rise);
		} else if (this.phase === TURNING) {
			const back = heading(f(home.x - item.at.x), f(home.z - item.at.z));
			if (this.way < back - 4 || this.way > back + 4) {
				this.way = toInt16(this.way + 5);
				if (this.way >= 360) {
					this.way = toInt16(this.way - 360);
				}
			} else {
				this.phase = BACK;
			}
		} else {
			item.alpha = Math.max(0, toInt16(item.alpha - 12));
			item.at.y = f(item.at.y - this.rise);
		}
		this.go();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}
}

/** EF_SHIELDBOOMERANG3's shields, flung straight past the character */
export class Flung extends Shield {
	/**
	 * @param {string} texture
	 * @param {object} from the character
	 */
	fling(texture, from) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.size = 5;
		this.speed = 2.5;
		this.way = toInt16(Math.max(rt.rand() % 360, 0));
		const behind = f(this.speed * 15);
		const item = this.places[0];
		item.at = vec3(f(from.x - f(behind * cosine(this.way))), f(from.y - 8), f(from.z - f(behind * sine(this.way))));
		item.alpha = 25;
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const item = this.places[0];
		this.process += 1;
		this.trail();
		this.spin();
		if (this.process <= 5) {
			// (250 at most)
			item.alpha = toInt16(item.alpha + 45);
		}
		if (this.process >= 15) {
			item.alpha = Math.max(0, toInt16(item.alpha - 10));
		}
		this.go();
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}
}

/** EF_TANJI2's: straight on at its height, leaving a puff of air (EF_AIRTEXTURE) every fourth tick */
export class Glide extends Shield {
	/**
	 * @param {string} texture
	 * @param {object} from the character
	 * @param {object} target
	 * @param {number} count the effect's
	 */
	glide(texture, from, target, count) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.target = vec3(target.x, target.y, target.z);
		this.places[0].at = vec3(from.x, f(from.y - 8), from.z);
		this.wind(count);
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		const item = this.places[0];
		this.process += 1;
		if (this.process > 0) {
			this.fadeIn();
			this.trail();
			this.spin();
			if (this.process === 1) {
				this.way = heading(f(this.target.x - item.at.x), f(this.target.z - item.at.z));
			}
			this.go();
			if (this.process % 4 === 0) {
				const air = rt.g_modeMgr.GetGameMode().scene.player.LaunchEffect(EF.EF_AIRTEXTURE, vec3(0, 0, 0), 0);
				if (air) {
					air.SendMsg(null, 14, 0, vec3(item.at.x, item.at.y, item.at.z), 0, 0, 0, 0);
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}
}

const SHIELD = 'effect\\shield_boomerang.bmp';
const IVY = 'effect\\blue_ivy.bmp';

/** how each id's shield goes: thrown there and back, flung past, Tanji's (veering past the target) or Tanji2's */
const THROWN = 0;
const FLUNG = 1;
const VEERS = 2;
const GLIDES = 3;

const SOUND = 'effect\\cru_shield boomerang.wav';

/** each id: the shield's picture, how it goes, and its sound (none for EF_TANJI2) */
export const SHIELD_BOOMERANGS = new Map([
	[EF.EF_SHIELDBOOMERANG, { texture: SHIELD, kind: THROWN, sound: SOUND }],
	[EF.EF_SHIELDBOOMERANG2, { texture: 'effect\\\xc5\xe4\xb8\xb6.bmp', kind: THROWN, sound: SOUND }],
	[EF.EF_SHIELDBOOMERANG3, { texture: SHIELD, kind: FLUNG, sound: SOUND }],
	[
		EF.EF_SHIELDBOOMERANG4,
		{
			texture:
				'\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\\xb9\xe8\xc6\xb2\xbe\xd7\xbd\xba.bmp',
			kind: THROWN,
			sound: SOUND
		}
	],
	[EF.EF_TANJI, { texture: IVY, kind: VEERS, sound: 'effect\\mon_\xc5\xba\xc1\xf6\xbd\xc5\xc5\xeb.wav' }],
	[EF.EF_TANJI2, { texture: IVY, kind: GLIDES, sound: null }]
]);

/** the ticks EF_SHIELDBOOMERANG3 flings a shield on */
const FLINGS = [0, 3, 6, 9, 12];

/** the master: follows the character, sounds at the start, and throws (or flings) its shields */
export class ShieldBoomerangEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const { texture, kind, sound } = SHIELD_BOOMERANGS.get(this.state.type);
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		const tick = this.state.stateCnt;
		if (tick === 0 && sound) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			rt.g_soundMgr.PlayWave(sound, f(position.x - player.x), 0, f(position.z - player.z), 250, 40, 1.0, 0);
		}
		if (kind === FLUNG ? FLINGS.includes(tick) : tick === 0) {
			const [type, Class] = [
				[PP.PP_SHIELDBOOMERANG, Boomerang],
				[PP.PP_SHIELDBOOMERANG3, Flung],
				[PP.PP_SHIELDBOOMERANG, Boomerang],
				[PP.PP_TANJI2, Glide]
			][kind];
			const shield = this.LaunchEffectPrim(type, vec3(0, 0, 0), Class);
			this.state.currentPrimitive = shield;
			shield.state.renderFlag = 1 | 4;
			shield.state.duration = this.state.duration;
			if (kind === FLUNG) {
				shield.fling(texture, position);
			} else if (kind === GLIDES) {
				shield.glide(texture, position, this.state.deltaPos, this.state.count);
			} else {
				shield.throwAt(texture, position, this.state.deltaPos);
				if (kind === VEERS) {
					shield.wind(this.state.count);
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of SHIELD_BOOMERANGS.keys()) {
	registerRagEffect(id, ShieldBoomerangEffect);
}

/** the puff's corners, in degrees round its middle */
const PUFF_CORNERS = [90, 180, 270, 0];

/** EF_AIRTEXTURE's puff of air (PP_AIRTEXTURE): a square across the way from the player, widening and fading */
export class Puff extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.process = 0;
		this.alpha = 0;
		/** from its middle to each corner */
		this.reach = 5;
		/** where it stands */
		this.at = vec3(0, 0, 0);
		/** the way it faces, a right angle on from the player's way to it */
		this.across = 0;
		this.triangles = Array.from({ length: 2 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {object} at where it stands
	 * @param {object} from where the player is
	 */
	put(texture, at, from) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.at = vec3(at.x, at.y, at.z);
		// (a turn, never used)
		Math.max(rt.rand() % 360, 0);
		this.across = quarterOn(heading(f(at.x - from.x), f(at.z - from.z)));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const process = ++this.process;
		if (process < 50) {
			this.reach = f(this.reach + f(0.1));
		}
		if (process <= 5) {
			this.alpha += 50;
		} else {
			this.alpha = Math.max(0, this.alpha - 3);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const corners = PUFF_CORNERS.map(angle => {
			const out = f(this.reach * cosine(angle));
			return vec3(
				f(f(cosine(this.across) * out) + this.at.x),
				f(f(this.reach * sine(angle)) + this.at.y),
				f(f(sine(this.across) * out) + this.at.z)
			);
		});
		teiRect(this, corners, this.alpha, [60, 60, 255], ADDED, { view: cameraView().values, count: 0 });
	}
}

/** EF_AIRTEXTURE (CRagEffect's AirTexture): a puff of air where it was put, launched on the player */
export class AirTextureEffect extends Effect {
	OnProcess() {
		const player = this.state.parent;
		if (!player) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (player.render.flagsResetPending === 1) {
			player.render.flags = 0;
			player.render.flagsResetPending = 0;
		}
		const at = this.render.position;
		[at.x, at.y, at.z] = [player.render.position.x, player.render.position.y, player.render.position.z];
		if (this.state.stateCnt === 0) {
			const puff = this.LaunchEffectPrim(PP.PP_AIRTEXTURE, vec3(0, 0, 0), Puff);
			this.state.currentPrimitive = puff;
			puff.state.renderFlag = 1 | 4;
			puff.state.duration = this.state.duration;
			puff.put('effect\\emp shock.tga', this.state.deltaPos, at);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

registerRagEffect(EF.EF_AIRTEXTURE, AirTextureEffect);
