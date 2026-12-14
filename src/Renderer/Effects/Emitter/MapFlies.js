/**
 * Renderer/Effects/Emitter/MapFlies.js
 *
 * A map's fireflies: effect ids 713 (EF_YELLOWFLY1, the yellow lights drifting over the Nidhoggur's Nest,
 * the Moscovia caves and many fields), 714 (EF_YELLOWFLY2, one yellow light bobbing up and down) and 946
 * (EF_YELLOWFLY3, white lights), placed by a map's .rsw.
 *
 * Written for roBrowser to draw what the official client draws. It is checked triangle by triangle
 * against the reference port of the client's effect (CRagEffect's WhiteLightSparkle), frame by frame
 * (tests/renderer/MapFliesDiff.test.js), and against the client's own frames (tests/db/RagEffectCapture.test.js).
 *
 * How the lights behave:
 * - There are four swarms of four lights (one swarm, for EF_YELLOWFLY2), each light the texture
 *   effect\whitelight.tga on a little square facing the camera, 2.4 from its centre to a corner, added to what
 *   is behind it, in yellow (white for EF_YELLOWFLY3).
 * - A light starts unseen and brightens to its full alpha (240) over two seconds. It drifts slowly about the
 *   spot, each way at a speed that swings with a turning angle; the angles wander between random targets.
 * - Once in a while (a chance in 125 each tick, once it is bright) it blinks: it fades out over a second and
 *   a half, then back in over half a second.
 * - A light that strays 30 from the spot fades out and starts again from a random point near the spot.
 * - EF_YELLOWFLY2's light bobs up and down instead, more slowly, blinks more often (a chance in 20), and
 *   after 3000 ticks fades out and starts again at the spot. Its swarm's three other lights are never seen.
 * - They show from the first tick, follow the spot, and last as long as the map's effects do.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine tables, and
 * the random numbers they draw come from the client's rand(), in the client's order.
 */

import { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { makeStruct, toInt, toInt16, toInt8, vec3 } from '../RagEffect/CppRuntime.js';
import { FLAGS, MapTorch, drawFacingSquare, sine } from './MapTorch.js';

const f = Math.fround;

const TEXTURE = 'effect\\whitelight.tga';
/** from a light's centre to a corner of its square */
const LIGHT_SIZE = 2.4000000953674316;
/** the first corner's angle: the square's corners at 45, 135, 225 and 315 degrees */
const SQUARE_ANGLE = 135;
/** a light's alpha is twice its brightness, which goes up to this */
const FULL = 120;
/** how far a light strays before it starts again */
const REACH = 30;
/** the lights' speeds: a swarm's, and EF_YELLOWFLY2's bobbing one */
const SPEED = 0.05000000074505806;
const BOB_SPEED = 0.029999999329447746;
/** EF_YELLOWFLY2's light starts again after this many ticks */
const BOB_TICKS = 3000;
/** the lights' colours: yellow, and EF_YELLOWFLY3's white */
const YELLOW = [[250, 250, 10]];
const WHITE = [[250, 250, 250]];
/** the master never ends: the client starts it over before its tick count reaches its duration */
const RESTART_AT = 99999998;
const FOREVER = 99999999;

const KINDS = new Map([
	[EF.EF_YELLOWFLY1, 0],
	[EF.EF_YELLOWFLY2, 1],
	[EF.EF_YELLOWFLY3, 2]
]);

/** CEffectPrim's SafeRandom: a random number below range, 0 for none */
function randomBelow(range) {
	if (range === 0) {
		return 0;
	}
	const value = rt.rand() % range;
	return value >= 0 ? value : 0;
}

/** a random offset from -20 to 20 */
function scatter() {
	return randomBelow(41) - 20;
}

/** one light: where it is from the spot, how bright (0 to 120), and how far into a blink (0: not blinking) */
function makeLight() {
	return { at: vec3(), brightness: 0, blink: 0 };
}

/**
 * A swarm: its four lights, and the eight angles they drift by (two each), each wandering towards a target
 * (kept as the client keeps them: angle, target, angle, target...)
 */
function makeSwarm() {
	return {
		live: false,
		ticks: 0,
		lights: [makeLight(), makeLight(), makeLight(), makeLight()],
		angles: new Float32Array(16)
	};
}

/** the angles wander, each up (3 a tick) or down (2 a tick) to its target, which moves on when reached */
function wander(angles) {
	for (let index = 0; index < 16; index += 2) {
		if (angles[index + 1] > angles[index]) {
			angles[index] = f(angles[index] + 3);
			if (angles[index] > 359) {
				angles[index] = 359;
			}
			if (angles[index] > angles[index + 1]) {
				angles[index + 1] = randomBelow(toInt(angles[index]));
			}
		} else {
			angles[index] = f(angles[index] - 2);
			if (angles[index] < 0) {
				angles[index] = 0;
			}
			if (angles[index] <= angles[index + 1]) {
				angles[index + 1] = 359 - randomBelow(toInt(angles[index]));
			}
		}
	}
}

/** how far a light is from the spot, as the client measures it: along x, or along z when x is under 30 */
function reach(light) {
	let distance = Math.abs(toInt16(light.at.x));
	if (distance < REACH) {
		distance = Math.abs(toInt16(light.at.z));
	}
	return distance;
}

/** a light that strayed fades out, then starts again near the spot */
function fadeAway(light) {
	light.brightness = toInt8(light.brightness - 2);
	if (light.brightness <= 1) {
		light.at.x = (rt.rand() % 31) - 15;
		light.at.z = (rt.rand() % 31) - 15;
	}
}

/** a blink: out over 90 ticks (6 a tick), back in over 30 (4 a tick) */
function blink(light, chance) {
	if (chance && light.brightness > 100 && light.blink === 0) {
		light.blink = 1;
	}
	if (light.blink < 1) {
		return;
	}
	light.blink = toInt8(light.blink + 1);
	if (light.blink <= 90) {
		light.brightness = Math.max(toInt8(light.brightness - 6), 0);
	} else if (light.blink < 120) {
		light.brightness = Math.min(toInt8(light.brightness + 4), FULL);
	} else {
		light.blink = 0;
	}
}

/** the swarms of lights */
export class MapFlyLights extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = 0;
		this.colors = YELLOW;
		this.swarms = [makeSwarm(), makeSwarm(), makeSwarm(), makeSwarm()];
		/** the camera's turns the lights face (360 - yaw, and 90 - pitch), as of the last tick */
		this.aboutY = 0;
		this.aboutX = 0;
		this.triangles = Array.from({ length: 32 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * Place the lights at random about the spot (the client draws a height for each too, then sets it to the
	 * spot's)
	 *
	 * @param {number} kind 0, 1 (EF_YELLOWFLY2) or 2 (EF_YELLOWFLY3)
	 */
	light(kind) {
		this.kind = kind;
		this.colors = kind === 2 ? WHITE : YELLOW;
		this.texture = rt.g_texMgr.Load(TEXTURE, 0, 0, 1, 0);
		this.swarms.forEach((swarm, index) => {
			swarm.live = kind !== 1 || index === 0;
			swarm.lights.forEach((light, order) => {
				if (order === 0 && kind === 1) {
					light.at.x = 0;
					light.at.z = 0;
				} else {
					light.at.x = scatter();
					light.at.z = scatter();
				}
				randomBelow(100);
				for (let angle = order * 4; angle < order * 4 + 4; ++angle) {
					swarm.angles[angle] = randomBelow(360);
				}
			});
		});
	}

	/** one tick: false once over (its master gone, or its time up) */
	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		const spot = master.render.position;
		// it follows its spot even between the 60 Hz ticks
		this.render.position.x = spot.x;
		this.render.position.y = spot.y;
		this.render.position.z = spot.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		const camera = rt.g_modeMgr.GetGameMode().camera.camera;
		this.aboutY = toInt16(360 - toInt16(camera.yaw));
		this.aboutX = toInt16(360 - toInt16(camera.pitch) + 90);
		if (this.aboutX >= 360) {
			this.aboutX -= 360;
		}
		for (const swarm of this.swarms) {
			++swarm.ticks;
			if (!swarm.live) {
				continue;
			}
			if (this.kind === 1) {
				this.bob(swarm);
				// the client stops at its first swarm
				break;
			}
			this.drift(swarm);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** EF_YELLOWFLY2's light: up and down, and back to the spot after 3000 ticks */
	bob(swarm) {
		const light = swarm.lights[0];
		if (light.brightness < FULL) {
			light.brightness = toInt8(light.brightness + 1);
		}
		wander(swarm.angles);
		light.at.y = f(light.at.y + f(sine(toInt(swarm.angles[0])) * BOB_SPEED));
		if (swarm.ticks > BOB_TICKS || reach(light) >= REACH) {
			light.brightness = toInt8(light.brightness - 2);
			if (light.brightness <= 1) {
				swarm.ticks = 0;
				light.at.y = 0;
				light.at.x = 0;
				light.at.z = 0;
			}
		} else {
			blink(light, rt.rand() % 20 === 0);
		}
	}

	/** a swarm's lights, each along its own two angles, its own way */
	drift(swarm) {
		const [first, second, third, fourth] = swarm.lights;
		const angles = swarm.angles;
		for (const light of swarm.lights) {
			if (light.brightness < FULL) {
				light.brightness = toInt8(light.brightness + 1);
			}
		}
		wander(angles);
		const step = index => f(SPEED * sine(toInt(angles[index])));
		// the client's own way for each, and its own reach (at 30 for the first two, past it for the others)
		first.at.x = f(first.at.x + step(0));
		first.at.z = f(first.at.z + step(2));
		this.stray(first, reach(first) >= REACH);
		second.at.x = f(second.at.x - step(4));
		second.at.z = f(second.at.z - step(6));
		this.stray(second, reach(second) >= REACH);
		third.at.x = f(third.at.x + step(8));
		third.at.z = f(third.at.z - step(10));
		this.stray(third, reach(third) > REACH);
		fourth.at.x = f(fourth.at.x - step(12));
		fourth.at.z = f(fourth.at.z + step(14));
		this.stray(fourth, reach(fourth) > REACH);
	}

	/** a light too far fades away, else it may blink */
	stray(light, tooFar) {
		if (tooFar) {
			fadeAway(light);
		} else {
			blink(light, rt.rand() % 125 === 0);
		}
	}

	/** submit the lights' triangles for the camera's view (the unseen ones too, as the client does) */
	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const channels = this.state.master.state.colorChannels;
		let drawn = 0;
		for (const swarm of this.swarms) {
			if (!swarm.live) {
				continue;
			}
			for (const light of swarm.lights) {
				drawFacingSquare({
					size: LIGHT_SIZE,
					angle: SQUARE_ANGLE,
					aboutX: this.aboutX,
					aboutY: this.aboutY,
					offset: light.at,
					base: this.render.position,
					alpha: toInt16(Math.max(light.brightness * 2, 0)),
					texture: this.texture,
					colors: this.colors,
					channels,
					triangles: this.triangles.slice(drawn, drawn + 2)
				});
				drawn += 2;
			}
		}
	}
}

/** the lights' spot: places them, and keeps them where the spot is */
export class MapFlies extends MapTorch {
	OnProcess() {
		const spot = this.state.parent;
		if (!spot) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (spot.render.flagsResetPending === 1) {
			spot.render.flags = 0;
			spot.render.flagsResetPending = 0;
		}
		this.render.position.x = spot.render.position.x;
		this.render.position.y = spot.render.position.y;
		this.render.position.z = spot.render.position.z;
		if (this.state.stateCnt === RESTART_AT) {
			this.state.stateCnt = 0;
			this.state.duration = FOREVER;
			this.light();
		} else if (this.state.stateCnt === 0) {
			this.light();
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	light() {
		const lights = this.LaunchEffectPrim(PP.PP_DRIFTING_SQUARES, vec3(), MapFlyLights);
		lights.state.renderFlag = FLAGS;
		lights.state.duration = this.state.duration;
		lights.light(KINDS.get(this.state.type));
	}
}

for (const id of KINDS.keys()) {
	registerRagEffect(id, MapFlies);
}
