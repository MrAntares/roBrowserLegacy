/**
 * Renderer/Effects/Rag/Spike.js
 *
 * Spikes of ice and stone: Frost Diver's trail (EF_FROSTDIVER, and EF_FROSTDIVER3's flickering one), Earth Spike
 * (EF_EARTHSPIKE) and its ice kind (EF_HYOUSENSOU), Heaven's Drive (EF_HEAVENSDRIVE, EF_NEW_HEAVENS_DRIVE), the frozen
 * one's burst (EF_FROSTDIVER2), Ice Wall and Earth Wall (EF_ICEWALL, EF_EARTHWALL), and Grimtooth (EF_GRIMTOOTH,
 * EF_GRIMTOOTHATK), and Gravitation Field's (EF_GRAVITATION), 12 ids (CRagEffect's FrostDiver, EarthSpike, StoneSpike,
 * FrostDiver2, IceWall, StoneWall, GrimTooth, GrimToothAtk and Gravitation, their PP_3DQUADHORN primitives moved by
 * AdvanceEffectPrimitive, Gravitation's PP_3DQUADHORN2 in CEffectPrim's Process, all drawn by RenderPyramid).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/SpikeDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds and what
 * it sends the game, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * A spike is a four-sided pyramid, tilted at random, that shoots out along its own axis, slowing; it stops at a set
 * tick, and then either fades out (over its last 10 ticks, or with its master) or, the stone ones, sinks back into
 * the ground over its last 30. Frost Diver lays one a tick, 2 apart, from 5 short of the caster on toward the target
 * until within 2.5 of it, each a little to the side and 30 down; Earth Spike thrusts one big spike up and six that
 * lean out round it; Heaven's Drive raises 25 in a 5 by 5 grid round the character. With service option 229 on, Frost
 * Diver draws none. Gravitation Field shakes the screen and raises 100 in a 5 by 5 grid where it is put, four to a
 * point (two stone, two ice), faint (alpha 20), throbbing: out at 1.19 a tick, then back at 1.2, every 6 ticks, for
 * their 250 ticks, fading over their last 10.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { Matrix, cameraView, makeStruct, toInt, vec3 } from '../RagEffect/CppRuntime.js';

const f = Math.fround;

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** a point through a matrix's rotation and translation (the client's MatrixMult) */
function transform(point, m) {
	return vec3(
		f(f(f(f(point.x * m[0]) + f(point.y * m[3])) + f(point.z * m[6])) + m[9]),
		f(f(f(f(point.x * m[1]) + f(point.y * m[4])) + f(point.z * m[7])) + m[10]),
		f(f(f(f(point.x * m[2]) + f(point.y * m[5])) + f(point.z * m[8])) + m[11])
	);
}

/** a step along a matrix's z axis (the client's Forward) */
function forward(distance, m) {
	return vec3(f(f(distance * m[6]) + m[9]), f(f(distance * m[7]) + m[10]), f(f(distance * m[8]) + m[11]));
}

const QUAKE = 122;
const FLASH = 135;
const ICE = 'effect\\ice.tga';
const STONE = 'effect\\stone.bmp';
const EARTH_SPIKE_SOUND = 'effect\\wizard_earthspike.wav';

/** one spike */
export class Spike extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.size = 0;
		this.height = 0;
		// where it stands off its master, and how far it has gone from there
		this.lift = vec3(0, 0, 0);
		this.moved = vec3(0, 0, 0);
		this.speed = 0;
		this.accel = 0;
		// a tick at which its speed and acceleration change (-1: never)
		this.changeAt = -1;
		this.changeSpeed = 0;
		this.changeAccel = 0;
		this.stopAt = -1;
		// stone spikes sink 30 ticks before their end; others fade
		this.sinks = false;
		this.sinkSpeed = 0;
		this.sinkAccel = 0;
		this.alpha = 254;
		this.alphaSpeed = 0;
		this.fadeAt = -1;
		this.disappearing = false;
		this.argb = 0xffffffff;
		// Frost Diver's flickering kind: a random dark red each frame, added
		this.flickers = false;
		// Gravitation's: out at 1.18 (and 0.01 more a tick) at its 5th tick of every 6, back at its change speed at
		// its 2nd (the client's stop at the 550th tick comes long after its 250)
		this.throbs = false;
		this.triangles = Array.from({ length: 4 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * points it: tilted latitude degrees from up, turned longitude about it
	 * @param {number} latitude
	 * @param {number} longitude
	 */
	tilt(latitude, longitude) {
		this.state.transform.MakeXRotation(rt.GetRadian(toInt(latitude)));
		this.state.transform.AppendYRotation(rt.GetRadian(toInt(longitude)));
		this.state.rotTransform = new Matrix();
		this.state.rotTransform.values.set(this.state.transform.values);
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const tick = this.state.stateCnt;
		const at = master.render.position;
		const origin = vec3(f(at.x + this.lift.x), f(at.y + this.lift.y), f(at.z + this.lift.z));
		if (this.throbs) {
			if (tick % 6 === 2) {
				this.speed = this.changeSpeed;
				this.accel = this.changeAccel;
			} else if (tick % 6 === 5) {
				this.speed = f(1.18);
				this.accel = f(0.01);
			}
		} else if (tick === this.changeAt) {
			this.speed = this.changeSpeed;
			this.accel = this.changeAccel;
		}
		this.speed = f(this.accel + this.speed);
		const step = forward(this.speed, this.state.transform.values);
		this.moved = vec3(f(this.moved.x + step.x), f(this.moved.y + step.y), f(this.moved.z + step.z));
		const position = this.render.position;
		position.x = f(this.moved.x + origin.x);
		position.y = f(this.moved.y + origin.y);
		position.z = f(this.moved.z + origin.z);
		if (tick === this.stopAt) {
			this.accel = 0;
			this.speed = 0;
		}
		if (this.sinks) {
			if (tick === this.state.duration - 30) {
				this.speed = this.sinkSpeed;
				this.accel = this.sinkAccel;
			}
		} else {
			this.fade(master, tick);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** fades out over its last ticks, or with its master should it end first */
	fade(master, tick) {
		const left = master.state.duration - master.state.stateCnt;
		if (!this.disappearing && this.state.duration - tick > left + 1) {
			this.disappearing = true;
			this.alphaSpeed = -f(this.alpha / left);
		}
		if (tick === this.fadeAt) {
			this.alphaSpeed = -f(this.alpha / (this.state.duration - tick));
		}
		this.alpha = Math.min(254, Math.max(0, f(this.alphaSpeed + this.alpha)));
		this.argb = ((toInt(this.alpha) * 0x1000000) >>> 0) + 0xffffff;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const s = this.size;
		const apex = vec3(0, 0, this.height);
		const faces = [
			[vec3(-s, -s, 0), vec3(s, -s, 0)],
			[vec3(-s, -s, 0), vec3(-s, s, 0)],
			[vec3(-s, s, 0), vec3(s, s, 0)],
			[vec3(s, s, 0), vec3(s, -s, 0)]
		];
		if (this.flickers) {
			const red = rt.rand() % 11;
			const green = rt.rand() % 11;
			this.argb = ((((red << 8) + green) << 8) - 0xd7d701) >>> 0;
		}
		const m = this.state.rotTransform.values;
		const view = cameraView().values;
		const at = this.render.position;
		const corner = (point, u, v) => {
			const turned = transform(point, m);
			const vertex = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(vec3(f(turned.x + at.x), f(turned.y + at.y), f(turned.z + at.z)), view, vertex);
			vertex.diffuse = this.argb;
			vertex.u = u;
			vertex.v = v;
			return vertex;
		};
		let count = 0;
		let u = 0;
		for (const [from, to] of faces) {
			const left = u;
			u = f(u + f(0.2));
			const triangle = this.triangles[count];
			triangle.vertices = [corner(from, left, 1), corner(apex, left, 0), corner(to, u, 1)];
			triangle.texture = this.texture;
			if (!triangle.Visible()) {
				continue;
			}
			// the flickering kind adds; the others draw as they are
			triangle.sourceBlend = this.flickers ? 5 : 0;
			triangle.destinationBlend = this.flickers ? 2 : 0;
			rt.g_renderer.SubmitTriangle(triangle, this.flickers ? 5 : 1);
			count += 1;
		}
	}
}

/** a spike launched by an effect, lasting so many ticks */
function launchSpike(effect, duration, texture, kind = PP.PP_3DQUADHORN) {
	const spike = effect.LaunchEffectPrim(kind, vec3(0, 0, 0), Spike);
	effect.state.currentPrimitive = spike;
	spike.state.duration = duration;
	spike.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
	return spike;
}

/**
 * Storm Gust's ice (its .str is StrEffect's): every 29th tick from the 58th to the 145th, two big spikes leaning out
 * somewhere in it, all ending at its 215th tick; none with service option 229 on
 * @param {RagEffect} effect
 */
export function stormSpikes(effect) {
	const tick = effect.state.stateCnt;
	if (rt.g_serviceOptions.Get(229) != 0 || tick % 29 !== 0 || tick <= 30 || tick > 150) {
		return;
	}
	for (let count = 0; count < 2; count++) {
		const degree = random(360);
		const radius = random(25) + 3;
		const spike = launchSpike(effect, 215 - tick, ICE);
		const angle = random(360);
		spike.lift = vec3(f(radius * rt.ClientSine(angle)), 20, f(-radius * rt.ClientCosine(angle)));
		spike.size = f((random(100) + 400) / 100);
		spike.height = 20;
		spike.tilt(100, degree);
		spike.speed = f(1.5);
		spike.alpha = 250;
		spike.stopAt = 3;
		spike.fadeAt = 205 - tick;
	}
}

/** the master */
export class SpikeEffect extends Effect {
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
		const type = this.state.type;
		if (type === EF.EF_FROSTDIVER || type === EF.EF_FROSTDIVER3) {
			if (rt.g_serviceOptions.Get(229) == 0) {
				this.iceTrail(type === EF.EF_FROSTDIVER3);
			}
		} else if (type === EF.EF_EARTHSPIKE || type === EF.EF_HYOUSENSOU) {
			if (this.state.stateCnt === 0) {
				this.earthSpike(type === EF.EF_HYOUSENSOU);
			}
		} else if (type === EF.EF_FROSTDIVER2) {
			if (this.state.stateCnt === 0) {
				this.iceBurst();
			}
		} else if (type === EF.EF_ICEWALL || type === EF.EF_EARTHWALL) {
			if (this.state.stateCnt === 0) {
				this.wall(type === EF.EF_ICEWALL ? ICE : STONE);
			}
		} else if (type === EF.EF_GRIMTOOTH) {
			this.stoneTrail();
		} else if (type === EF.EF_GRIMTOOTHATK) {
			if (this.state.stateCnt === 0) {
				this.claws();
			}
		} else if (type === EF.EF_GRAVITATION) {
			if (this.state.stateCnt === 0) {
				this.gravitation();
			}
		} else {
			this.heavensDrive(actor);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** Frost Diver: a spike a tick, stepping toward the target (deltaPos) until within 2.5 of it */
	iceTrail(flickers) {
		const state = this.state;
		if (state.stateCnt === 0) {
			this.Face(state.deltaPos.x, state.deltaPos.z);
			const rotation = new Matrix();
			rotation.MakeYRotation(rt.GetRadian(toInt(-this.render.angle)));
			const back = transform(vec3(0, 0, 5), rotation.values);
			state.deltaPos3.x = f(state.deltaPos3.x - back.x);
			state.deltaPos3.y = f(state.deltaPos3.y - back.y);
			state.deltaPos3.z = f(state.deltaPos3.z - back.z);
			const step = transform(vec3(0, 0, 2), rotation.values);
			state.deltaPos2.x = step.x;
			state.deltaPos2.y = step.y;
			state.deltaPos2.z = step.z;
		}
		if (state.flag !== 0) {
			return;
		}
		// the last one is within 2.5 of the target
		const position = this.render.position;
		const saved = vec3(position.x, position.y, position.z);
		position.x = f(state.deltaPos3.x + position.x);
		position.y = f(state.deltaPos3.y + position.y);
		position.z = f(state.deltaPos3.z + position.z);
		if (this.CalcDist$2(state.deltaPos.x, state.deltaPos.z) <= 2.5) {
			state.flag = 1;
		}
		position.x = saved.x;
		position.y = saved.y;
		position.z = saved.z;
		const spike = this.launch(40, ICE);
		spike.flickers = flickers;
		const angle = random(360);
		const off = f((random(10) + 5) / rt.g_projectionDepthOffset);
		spike.lift = vec3(
			f(f(rt.ClientSine(angle) * off) + state.deltaPos3.x),
			f(30 + state.deltaPos3.y),
			f(f(-off * rt.ClientCosine(angle)) + state.deltaPos3.z)
		);
		spike.size = f((random(40) + 60) / 100);
		spike.height = f((random(30) + 150) / rt.g_projectionDepthOffset);
		const longitude = random(360);
		spike.tilt(random(30) + 75, longitude);
		spike.speed = 3;
		// it slows to nothing over its life, twice over
		const slowing = -f(3 / 40);
		spike.accel = f(slowing + slowing);
		spike.stopAt = 20;
		spike.fadeAt = 30;
		state.deltaPos3.x = f(state.deltaPos3.x - state.deltaPos2.x);
		state.deltaPos3.y = f(state.deltaPos3.y - state.deltaPos2.y);
		state.deltaPos3.z = f(state.deltaPos3.z - state.deltaPos2.z);
	}

	/** Earth Spike: a big spike thrust up, and six leaning out round it */
	earthSpike(ice) {
		if (ice) {
			this.sound(`effect\\EF_IceArrow${random(3) + 1}.wav`);
		} else {
			this.sound(EARTH_SPIKE_SOUND);
		}
		const texture = ice ? ICE : STONE;
		const mode = rt.g_modeMgr.GetGameMode();
		mode.SendMsg(QUAKE, 1, 0, 0, 0);
		// a red flash of the screen (the client sends its colour's address)
		mode.SendMsg(FLASH, 1, f(0.24), f(0.2), 0);
		const big = this.launch(240, texture);
		// a heading the client draws and does not use
		random(360);
		rt.rand();
		big.lift = vec3(0, 10, 0);
		big.size = f((random(50) + 300) / 100);
		big.height = 18;
		const longitude = random(360);
		big.tilt(random(20) + 80, longitude);
		big.speed = 1;
		big.accel = f(0.01);
		big.stopAt = 15;
		big.changeAt = 12;
		big.changeSpeed = f(-1.2);
		big.changeAccel = 0;
		big.sinks = true;
		for (let step = 60; step < 420; step += 60) {
			const offset = random(step);
			const spike = this.launch(240, texture);
			const angle = random(360);
			rt.rand();
			spike.lift = vec3(f(rt.ClientSine(angle) * 3.5), 20, f(rt.ClientCosine(angle) * -3.5));
			spike.size = f((random(100) + 400) / 100);
			spike.height = 20;
			// each leans out a sixth of a turn on from the last, give or take
			spike.tilt(100, Math.min(offset + step - 60, 360));
			spike.speed = f(1.5);
			spike.alpha = 250;
			spike.stopAt = 2;
			spike.fadeAt = 230;
		}
	}

	/** the frozen one's eight spikes, bursting out of it */
	iceBurst() {
		this.sound('effect\\EF_FrostDiver2.wav');
		for (let index = 0; index < 8; index++) {
			const spike = this.launch(40, ICE);
			const angle = random(360);
			const off = f((random(4) + 1) / 10);
			spike.lift = vec3(f(rt.ClientSine(angle) * off), 30, f(-off * rt.ClientCosine(angle)));
			spike.size = f((random(250) + 100) / 100);
			spike.height = f((random(100) + 200) / 10);
			const longitude = random(360);
			spike.tilt(random(20) + 80, longitude);
			spike.speed = 3;
			const slowing = -f(3 / 40);
			spike.accel = f(slowing + slowing);
			spike.stopAt = 20;
			spike.alpha = 200;
			spike.fadeAt = 30;
		}
	}

	/** Ice Wall and Earth Wall: three tall spikes in a row, standing until the wall goes */
	wall(texture) {
		this.sound('effect\\wizard_icewall.wav');
		this.state.duration = 9999;
		for (let offset = -2; offset < 4; offset += 2) {
			const spike = this.launch(9999, texture);
			const angle = random(360);
			spike.lift = vec3(f(rt.ClientSine(angle) * 0), 30, f(-offset * rt.ClientCosine(angle)));
			// a size of 2.5 and a fraction the client drops
			random(40);
			spike.size = 2.5;
			spike.height = f((random(100) + 300) / 10);
			const longitude = random(360);
			const latitude = random(6) + 87;
			spike.stopAt = 20;
			spike.alpha = 200;
			spike.tilt(latitude, longitude);
			spike.speed = 3;
			const slowing = -f(3 / 40);
			spike.accel = f(slowing + slowing);
			spike.fadeAt = 9989;
		}
	}

	/** Grimtooth: a small stone spike every third tick, stepping 2 a tick toward the target */
	stoneTrail() {
		const state = this.state;
		if (state.stateCnt === 0) {
			this.sound('effect\\EF_FrostDiver.wav');
			this.Face(state.deltaPos.x, state.deltaPos.z);
			const rotation = new Matrix();
			rotation.MakeYRotation(rt.GetRadian(toInt(-this.render.angle)));
			const step = transform(vec3(0, 0, 2), rotation.values);
			state.deltaPos2.x = step.x;
			state.deltaPos2.y = step.y;
			state.deltaPos2.z = step.z;
			this.back();
		}
		if (state.flag !== 0) {
			return;
		}
		if (state.stateCnt % 3 === 0) {
			// it stops once the caster (not the trail) is within 2.5 of the target
			if (this.CalcDist$2(state.deltaPos.x, state.deltaPos.z) <= 2.5) {
				state.flag = 1;
			}
			const spike = this.launch(40, STONE);
			// a heading the client draws and does not use
			random(360);
			rt.rand();
			spike.lift = vec3(state.deltaPos3.x, f(state.deltaPos3.y + 20), state.deltaPos3.z);
			spike.size = f((random(40) + 60) / 100);
			spike.height = 10;
			const longitude = random(360);
			spike.tilt(random(30) + 75, longitude);
			spike.speed = 3;
			const slowing = -f(3 / 40);
			spike.accel = f(slowing + slowing);
			spike.stopAt = 6;
			spike.fadeAt = 30;
		}
		this.back();
	}

	/** steps deltaPos3 on by deltaPos2 (backward: the client subtracts it) */
	back() {
		const state = this.state;
		state.deltaPos3.x = f(state.deltaPos3.x - state.deltaPos2.x);
		state.deltaPos3.y = f(state.deltaPos3.y - state.deltaPos2.y);
		state.deltaPos3.z = f(state.deltaPos3.z - state.deltaPos2.z);
	}

	/** Grimtooth's hit: three stone claws closing in from round the target */
	claws() {
		const corners = [
			[0, -12],
			[12, 6],
			[-12, 6]
		];
		corners.forEach(([x, z], index) => {
			const spike = this.launch(1000, STONE);
			this.state.duration = 1000;
			spike.lift = vec3(x, 40, z);
			spike.size = f(0.9);
			spike.height = 25;
			spike.tilt(75, (6 - index) * 120);
			spike.speed = f(3.5);
			spike.accel = f(0.001);
			spike.stopAt = 10;
			spike.fadeAt = 990;
			this.back();
		});
	}

	/** Heaven's Drive: 25 stone spikes in a grid, rising, then sinking back */
	heavensDrive(actor) {
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		if (this.state.stateCnt !== 0) {
			return;
		}
		this.sound(EARTH_SPIKE_SOUND);
		rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
		// it lasts 50 ticks longer than told
		this.state.duration += 50;
		for (let z = -10; z < 15; z += 5) {
			for (let x = -10; x < 15; x += 5) {
				const spike = this.launch(random(30) + this.state.duration - 10, STONE);
				// a heading the client draws and does not use
				random(360);
				rt.rand();
				const tall = random(60);
				spike.lift = vec3(x, 10, z);
				spike.size = f((random(50) + 300) / 100);
				spike.height = f(f((tall + 1) / 10) + 9);
				const longitude = random(360);
				spike.tilt(random(20) + 80, longitude);
				spike.sinks = true;
				spike.sinkSpeed = -1;
				spike.sinkAccel = f(-0.01);
				spike.speed = 1;
				spike.accel = f(0.01);
				spike.changeAt = 11;
				spike.changeSpeed = f(-1.2);
				spike.changeAccel = 0;
				spike.stopAt = 14;
			}
		}
	}

	/** Gravitation Field: 100 faint stones and ice throbbing in a grid */
	gravitation() {
		rt.g_modeMgr.GetGameMode().SendMsg(QUAKE, 0, 0, 0, 0);
		for (let z = -10; z < 15; z += 5) {
			for (let x = -10; x < 15; x += 5) {
				for (let index = 0; index < 4; index++) {
					const spike = launchSpike(this, 250, index < 2 ? STONE : ICE, PP.PP_3DQUADHORN2);
					// a heading the client draws and does not use
					random(360);
					rt.rand();
					spike.lift = vec3(x, 10, z);
					spike.size = f((random(50) + 300) / 100);
					spike.height = 18;
					const longitude = random(360);
					spike.tilt(random(40) + 60, longitude);
					spike.throbs = true;
					spike.speed = 1;
					spike.accel = f(0.01);
					spike.changeSpeed = f(-1.2);
					spike.changeAccel = 0;
					spike.alpha = 20;
					spike.fadeAt = 250 - 10;
				}
			}
		}
	}

	launch(duration, texture) {
		return launchSpike(this, duration, texture);
	}

	sound(wave) {
		const at = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	}
}

export const SPIKES = [
	EF.EF_FROSTDIVER,
	EF.EF_FROSTDIVER3,
	EF.EF_EARTHSPIKE,
	EF.EF_HYOUSENSOU,
	EF.EF_HEAVENSDRIVE,
	EF.EF_NEW_HEAVENS_DRIVE,
	EF.EF_FROSTDIVER2,
	EF.EF_ICEWALL,
	EF.EF_EARTHWALL,
	EF.EF_GRIMTOOTH,
	EF.EF_GRIMTOOTHATK,
	EF.EF_GRAVITATION
];

for (const id of SPIKES) {
	registerRagEffect(id, SpikeEffect);
}
