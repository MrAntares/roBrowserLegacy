/**
 * Renderer/Effects/Client/StrAreaEffects.js
 *
 * Effects the client draws with its CEffect classes (EffectLists) about a place or a character, each played by .str
 * particles (CEZ2STRParticle):
 * - Tetra Vortex's balls (CTetraBallEffect; EF_TETRA_VORTEX_BALL_1 to 4, 1262 to 1265; TetraBallEffect.cpp);
 * - Violent Quake and All Bloom (CViolentQuakeEffect; EF_VIOLENTQUAKE 1760, EF_ALL_BLOOM_GROUND 1798;
 *   ViolentQuakeEffect.cpp);
 * - the A Machine (CAMachineEffect; EF_A_MACHINE 1839; AMachineEffect.cpp);
 * - Climax (CClimaxEffect; EF_CLIMAX 1800; ClimaxEffect.cpp);
 * - Blast Forge (CBlastForge; EF_BLAST_FORGE 2341; BlastForge.cpp);
 * - the talisman marks (CTalismanMarkEffect; EF_TALISMAN_MARK 2355; TalismanMarkEffect.cpp);
 * - the Cane of Evil Eye (CCaneOfEvilEyeEffect; EF_CANE_OF_EVIL_EYE 2307; CaneOfEvilEyeEffect.cpp);
 * - the Curse of Cube (CCurseOfCubeEffect; EF_NPC_CURSE_OF_RED_CUBE 2305, _BLUE_CUBE 2306; MonsterSkillEffects.cpp);
 * - the rains and storms (CSevereRainStorm; EF_NEW_SEVERERAINSTORM 1276, EF_RAIN_OF_CRYSTAL_PARTICLES 1752,
 *   EF_DIAMOND_STORM 2026, EF_CROSS_RAIN 2165, EF_SKE_TWINKLING_GALAXY 2348, _STAR 2349, EF_SKE_STAR_CANNON 2350,
 *   EF_NW_GRENADES_DROPPING 2351, EF_NW_MISSION_BOMBARD 2354, EF_IG_CROSS_RAIN 2462; MonsterSkillEffects.cpp).
 *
 * Where the client creates particles without checking for an empty pool, the class says so (roBrowser's skip a
 * missing one instead).
 *
 * Written for roBrowser to draw what the official client draws, checked frame by frame against the reference port
 * of those classes (tests/renderer/StrAreaEffectsDiff.test.js). The numbers are single precision, rounded at each
 * step.
 */

import { CEffect, registerAllocator } from '../RagEffect/ClientEffect.js';
import { EF } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { toInt, toInt8 } from '../RagEffect/CppRuntime.js';

const f32 = Math.fround;

/** pi as the client's float holds it */
const PI = 3.141592025756836;
/** a .str particle's flags: alpha blended (1), with depth (4) */
const STR_FLAGS = 5;
/** the "minimum effects" service option: the mineffect .str files */
const MINIMUM_EFFECTS = 229;

/** the camera's view (CGameMode's camera frame) */
const view = () => rt.g_modeMgr.GetGameMode().camera.frame.view;

/** a point through a camera matrix, each axis summed x, y, z */
function transformPoint(m, p) {
	const v = m.values;
	return {
		x: f32(f32(f32(f32(p.x * v[0]) + f32(p.y * v[3])) + f32(p.z * v[6])) + v[9]),
		y: f32(f32(f32(f32(p.x * v[1]) + f32(p.y * v[4])) + f32(p.z * v[7])) + v[10]),
		z: f32(f32(f32(f32(p.x * v[2]) + f32(p.y * v[5])) + f32(p.z * v[8])) + v[11])
	};
}

/** whether a .str particle still plays by its life (60 frames a second; a life of 0 plays on) */
const playing = particle => particle.life === 0 || f32(particle.life * 60) > particle.elapsedFrames;

/** a point through a camera matrix, each axis summed y first (y, x, z) */
function transformYFirst(m, p) {
	const v = m.values;
	return {
		x: f32(f32(f32(f32(p.y * v[3]) + f32(p.x * v[0])) + f32(p.z * v[6])) + v[9]),
		y: f32(f32(f32(f32(p.y * v[4]) + f32(p.x * v[1])) + f32(p.z * v[7])) + v[10]),
		z: f32(f32(f32(f32(p.y * v[5]) + f32(p.x * v[2])) + f32(p.z * v[8])) + v[11])
	};
}

/** the Tetra Vortex balls' .str files, by the ball's id */
const TETRA_BALLS = {
	[EF.EF_TETRA_VORTEX_BALL_1]: 'tetravortex\\tetra_ball_01_fire\\tetra_01_fire.str',
	[EF.EF_TETRA_VORTEX_BALL_3]: 'tetravortex\\tetra_ball_02_wind\\tetra_02_wind.str',
	[EF.EF_TETRA_VORTEX_BALL_4]: 'tetravortex\\tetra_ball_03_earth\\tetra_03_earth.str',
	[EF.EF_TETRA_VORTEX_BALL_2]: 'tetravortex\\tetra_ball_04_water\\tetra_04_water.str'
};

/**
 * Tetra Vortex's balls (CTetraBallEffect; EF_TETRA_VORTEX_BALL_1 to 4, 1262 to 1265): up to five looping .str
 * balls (fire, water, wind, earth) on the character, the effect's own id's first; the status that keeps them adds
 * and takes off balls (AddBall, RemoveBall, MoveFirstTo), and two or more play spread out through their animation
 * (each from its slot's share of it). It lasts while its character is there.
 *
 * The client creates the balls without checking for an empty pool.
 */
export class TetraBall extends CEffect {
	constructor() {
		super(0);
		this.balls = [null, null, null, null, null];
	}

	Open() {
		this.retained = 1;
		this.AddBall(this.id, 0);
	}

	AddBall(id, index) {
		const ball = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (ball) {
			ball.m_loop = 1;
			if (id in TETRA_BALLS) {
				ball.Open(TETRA_BALLS[id]);
			}
		}
		this.balls[index] = ball;
		this.Spread();
	}

	RemoveBall(index) {
		if (this.balls[index]) {
			rt.FreeParticle(this.balls[index]);
			this.balls[index] = null;
			this.Spread();
		}
	}

	MoveFirstTo(index) {
		if (index !== 0) {
			this.balls[index] = this.balls[0];
			this.balls[0] = null;
		}
	}

	ActiveCount() {
		return this.balls.filter(ball => ball).length;
	}

	/** the balls each from its slot's share of the animation, when there are two or more */
	Spread() {
		const count = this.ActiveCount();
		if (count > 1) {
			this.balls.forEach((ball, index) => {
				if (ball) {
					ball.Restart();
					ball.Advance(f32(index / count));
				}
			});
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		const at = this.positionVector;
		for (const ball of this.balls) {
			if (ball) {
				ball.position.x = f32(at.x);
				ball.position.y = f32(at.y);
				ball.position.z = f32(at.z);
				ball.Process(0, 0, 0);
				++ball.elapsedFrames;
			}
		}
	}

	Render() {
		for (const ball of this.balls) {
			if (ball) {
				ball.DrawScreen(view());
			}
		}
	}

	Close() {
		for (let index = 0; index < 5; ++index) {
			if (this.balls[index]) {
				rt.FreeParticle(this.balls[index]);
				this.balls[index] = null;
			}
		}
	}
}

/**
 * Violent Quake's quake and All Bloom's bloom (CViolentQuakeEffect; EF_VIOLENTQUAKE 1760, EF_ALL_BLOOM_GROUND 1798):
 * one of three violentquake .str (8 units up on the screen) with AG_VIOLENT_QUAKE.wav, or one of two allbloom bombs
 * and their floors with AG_ALL_BLOOM.wav, kept where the effect is on the screen; it lasts while any plays its life.
 *
 * The client creates them without checking for an empty pool.
 */
export class ViolentQuake extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
	}

	Open() {
		if (this.id === EF.EF_VIOLENTQUAKE) {
			const emitter = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			const roll = rt.rand() % 3;
			if (emitter) {
				emitter.Load(`violentquake\\violentquake\\violentquake_0${Math.max(roll, 0) + 1}.str`);
				emitter.offsetX = 0;
				emitter.offsetY = -8;
				emitter.offsetZ = 0;
			}
			this.emitters.push(emitter);
			this.AddEvent(0, 'effect\\AG_VIOLENT_QUAKE.wav', 0, 0);
		} else if (this.id === EF.EF_ALL_BLOOM_GROUND) {
			const bomb = `allbloom\\allbloom_bomb\\allbloom_bomb0${Math.max(rt.rand() % 2, 0) + 1}`;
			const bottom = rt.CreateEZ2STRParticle(this.positionVector, 13);
			if (bottom) {
				bottom.Load(`${bomb}_bottom.str`);
			}
			this.emitters.push(bottom);
			const top = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (top) {
				top.Load(`${bomb}.str`);
			}
			this.emitters.push(top);
			this.AddEvent(0, 'effect\\AG_ALL_BLOOM.wav', 0, 0);
		}
	}

	IsAlive() {
		return this.emitters.some(playing);
	}

	OnProcess() {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		for (const emitter of this.emitters) {
			if (emitter) {
				const at = transformPoint(frame.view, this.positionVector);
				at.x = f32(at.x + emitter.offsetX);
				at.y = f32(at.y + emitter.offsetY);
				at.z = f32(at.z + emitter.offsetZ);
				const world = transformYFirst(frame.inverse, at);
				emitter.position.x = world.x;
				emitter.position.y = world.y;
				emitter.position.z = world.z;
				emitter.Process(0, 0, 0);
			}
		}
	}

	Render() {
		for (const emitter of this.emitters) {
			if (emitter) {
				emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const emitter of this.emitters) {
			rt.FreeParticle(emitter);
		}
		this.emitters.length = 0;
	}
}

/** the A Machine's states: its .str files (the waiting one loops) */
const A_MACHINE = ['a_machine_attack_waiting', 'a_machine_attack', 'a_machine_waiting'];

/**
 * The A Machine (CAMachineEffect; EF_A_MACHINE 1839): the one .str of its state (waiting to attack, attacking,
 * waiting) 8 units up on the screen from the effect's place; an attack (PlayAttack) or a state set (SetState) plays
 * that one from its start, and one that has played out goes to waiting. It lasts while its character is there.
 */
export class AMachine extends CEffect {
	constructor() {
		super(0);
		/** the particles by state (missing ones null) */
		this.states = [null, null, null];
		this.state = 0;
	}

	Open() {
		this.retained = 1;
		A_MACHINE.forEach((name, state) => {
			const particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
			if (particle) {
				particle.Load(`a_machine\\a_machine\\${name}.str`);
				if (state === 2) {
					particle.m_loop = 1;
				}
				this.states[state] = particle;
			}
		});
	}

	IsAlive() {
		return this.ActorExists();
	}

	/** the particle of a state, or null */
	FindStateParticle(state) {
		return this.states[state] || null;
	}

	OnProcess() {
		const particle = this.FindStateParticle(this.state);
		if (!particle) {
			return;
		}
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const p = this.positionVector;
		const v = frame.view.values;
		// x and y summed x first, z y first; 8 units up
		const at = {
			x: f32(f32(f32(f32(p.x * v[0]) + f32(p.y * v[3])) + f32(p.z * v[6])) + v[9]),
			y: f32(f32(f32(f32(f32(p.x * v[1]) + f32(p.y * v[4])) + f32(p.z * v[7])) + v[10]) - 8),
			z: f32(f32(f32(f32(p.y * v[5]) + f32(p.x * v[2])) + f32(p.z * v[8])) + v[11])
		};
		const world = transformYFirst(frame.inverse, at);
		particle.position.x = world.x;
		particle.position.y = world.y;
		particle.position.z = world.z;
		if (!particle.Process(0, 0, 0)) {
			this.SetState(2);
		}
	}

	Render() {
		const particle = this.FindStateParticle(this.state);
		if (particle) {
			particle.DrawScreen(view());
		}
	}

	PlayAttack() {
		this.SetState(1);
	}

	SetState(state) {
		const particle = this.FindStateParticle(state);
		if (particle) {
			particle.Restart();
			this.state = state;
		}
	}

	Close() {
		for (const particle of this.states) {
			if (particle) {
				rt.FreeParticle(particle);
			}
		}
		this.states = [null, null, null];
	}
}

/**
 * Climax (CClimaxEffect; EF_CLIMAX 1800): the looping climax.str and the looping floor of the skill's level
 * (climax_bottom_1 to 5; none past 5) 10 units up on the screen from the effect's place, while its character is
 * there.
 *
 * The client creates them without checking for an empty pool.
 */
export class Climax extends CEffect {
	constructor() {
		super(0);
		this.particles = [null, null];
	}

	Open() {
		this.retained = 1;
		const particle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (particle) {
			particle.Load('climax\\climax\\climax.str');
			particle.m_loop = 1;
		}
		this.particles[0] = particle;
		const bottom = rt.CreateEZ2STRParticle(this.positionVector, 13);
		if (bottom) {
			if (this.effectLevel >= 1 && this.effectLevel <= 5) {
				bottom.Load(`climax\\climax_bottom\\climax_bottom_${this.effectLevel}.str`);
			}
			bottom.m_loop = 1;
		}
		this.particles[1] = bottom;
		this.AddEvent(0, 'effect\\AG_CLIMAX.wav', 0, 0);
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		for (const particle of this.particles) {
			if (!particle) {
				continue;
			}
			const at = particle.position;
			at.x = this.position[0];
			at.y = this.position[1];
			at.z = this.position[2];
			if (rt.FindRenderObject(this.actor)) {
				const frame = rt.g_modeMgr.GetGameMode().camera.frame;
				// in the view summed y first, 10 up; back to the world with x summed y first, y and z x first
				const p = transformYFirst(frame.view, at);
				p.y = f32(p.y - 10);
				const w = frame.inverse.values;
				const x = f32(f32(f32(f32(p.y * w[3]) + f32(p.x * w[0])) + f32(p.z * w[6])) + w[9]);
				const y = f32(f32(f32(f32(p.x * w[1]) + f32(p.y * w[4])) + f32(p.z * w[7])) + w[10]);
				const z = f32(f32(f32(f32(p.x * w[2]) + f32(p.y * w[5])) + f32(p.z * w[8])) + w[11]);
				at.x = x;
				at.y = y;
				at.z = z;
			}
			particle.Process(0, 0, 0);
			++particle.elapsedFrames;
		}
	}

	Render() {
		for (const particle of this.particles) {
			if (particle) {
				particle.DrawScreen(view());
			}
		}
	}

	Close() {
		for (let index = 0; index < 2; ++index) {
			if (this.particles[index]) {
				rt.FreeParticle(this.particles[index]);
				this.particles[index] = null;
			}
		}
	}
}

/**
 * Blast Forge (CBlastForge; EF_BLAST_FORGE 2341): the looping forge and its floor (blast_forge_5s) and, every
 * second from its first frame, a blast and its floor played anew (the loop hidden while a blast plays its life), all
 * 8 units up on the screen from the effect's place, while its character is there.
 *
 * The client frees the loop particles without checking them, so it does not run with an empty pool.
 */
export class BlastForge extends CEffect {
	constructor() {
		super(0);
		this.loopParticle = null;
		this.loopBottomParticle = null;
		this.blastParticle = null;
		this.blastBottomParticle = null;
		this.openToggle = 0;
		this.startTime = 0;
	}

	Open() {
		this.retained = 1;
		this.openToggle = this.openToggle === 0 ? 1 : 0;
		this.loopParticle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		this.loopBottomParticle = rt.CreateEZ2STRParticle(this.positionVector, 13);
		if (this.loopParticle && this.loopBottomParticle) {
			this.loopParticle.Open('blast_forge\\blast_forge\\blast_forge_5s.str');
			this.loopBottomParticle.Open('blast_forge\\blast_forge\\blast_forge_5s_bottom.str');
			this.loopParticle.m_loop = 1;
			this.loopBottomParticle.m_loop = 1;
		}
		this.restartBlast();
	}

	/** a blast and its floor anew */
	restartBlast() {
		this.freeBlast();
		this.blastParticle = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		this.blastBottomParticle = rt.CreateEZ2STRParticle(this.positionVector, 13);
		if (this.blastParticle && this.blastBottomParticle) {
			this.blastParticle.Open('blast_forge\\blast_forge\\blast_forge.str');
			this.blastBottomParticle.Open('blast_forge\\blast_forge\\blast_forge_bottom.str');
		}
	}

	freeBlast() {
		if (this.blastParticle) {
			rt.FreeParticle(this.blastParticle);
			this.blastParticle = null;
		}
		if (this.blastBottomParticle) {
			rt.FreeParticle(this.blastBottomParticle);
			this.blastBottomParticle = null;
		}
	}

	IsAlive() {
		return this.ActorExists();
	}

	OnProcess() {
		this.place(this.loopParticle);
		this.place(this.loopBottomParticle);
		if (this.blastParticle && this.blastBottomParticle) {
			if (playing(this.blastParticle)) {
				this.place(this.blastParticle);
				this.place(this.blastBottomParticle);
			} else {
				this.freeBlast();
			}
		}
		if (toInt(rt.timeGetTime()) - this.startTime >= 1000) {
			this.startTime = toInt(rt.timeGetTime());
			this.restartBlast();
		}
	}

	/** a particle 8 units up on the screen from the effect's place (both ways summed y first), played on */
	place(particle) {
		if (!particle) {
			return;
		}
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const at = transformYFirst(frame.view, this.positionVector);
		at.y = f32(at.y - 8);
		const world = transformYFirst(frame.inverse, at);
		particle.position.x = world.x;
		particle.position.y = world.y;
		particle.position.z = world.z;
		particle.Process(0, 0, 0);
	}

	Render() {
		if (!this.blastParticle) {
			this.draw(this.loopParticle);
			this.draw(this.loopBottomParticle);
		}
		this.draw(this.blastParticle);
		this.draw(this.blastBottomParticle);
	}

	draw(particle) {
		if (particle) {
			particle.DrawScreen(view());
		}
	}

	Close() {
		rt.FreeParticle(this.loopParticle);
		rt.FreeParticle(this.loopBottomParticle);
		// (left in their fields, as the client leaves them)
		if (this.blastParticle) {
			rt.FreeParticle(this.blastParticle);
		}
		if (this.blastBottomParticle) {
			rt.FreeParticle(this.blastBottomParticle);
		}
	}
}
/** the four guardians' .str files: blue dragon, white tiger, red phoenix, black tortoise */
const TALISMAN_GODS = ['blue_dragon', 'white_tiger', 'red_phoenix', 'black_tortoise'];
/** a guardian's animation: coming, circling, going */
const COMING = 0;
const CIRCLING = 1;
const GOING = 2;

/**
 * The talisman marks (CTalismanMarkEffect; EF_TALISMAN_MARK 2355): one guardian for each level up to four (blue
 * dragon, white tiger, red phoenix, black tortoise), placed round a circle 8.5 units wide 20 units up on the screen
 * from the character, a quarter round from each other; each plays its coming .str, then loops circling a degree a
 * frame, and on PlayEnd plays its going one and goes. It lasts while its character is there with any guardian.
 *
 * The client loops for ever over a guardian it could not get a particle for (an empty pool), so the test's pool
 * does not run out for it.
 */
export class TalismanMark extends CEffect {
	constructor() {
		super(0);
		this.particles = [];
	}

	Open() {
		this.retained = 1;
		const count = Math.min(this.effectLevel >>> 0, 4);
		for (let index = 0; index < count; ++index) {
			const angle = Math.imul(toInt(index / 2) + Math.imul(index % 2, 2), 90);
			const particle = this.guardian(index, 'start', angle, COMING);
			if (particle) {
				this.particles.push(particle);
			}
		}
	}

	/** a guardian's particle (its index the column) playing one of its .str files from an angle round the circle */
	guardian(index, part, angle, state) {
		const particle = rt.CreateEZ2STRParticle(this.positionVector, 13);
		if (particle) {
			particle.effectId = this.id;
			particle.columnIndex = index;
			particle.rowIndex = 0;
			particle.groupIndex = 1;
			particle.InitParticleQuad(particle.vertices);
			particle.m_actorId = this.actor;
			particle.Load(`SOUL_ASCETIC\\EFST_T_XXXX_GOD\\${TALISMAN_GODS[index]}_${part}.str`);
			particle.phaseParameter = angle;
			particle.animationState = state;
		}
		return particle;
	}

	/** a guardian's particle given up for another of its .str files */
	replace(particle, part, state) {
		const index = particle.columnIndex;
		const angle = particle.phaseParameter;
		rt.FreeParticle(particle);
		return this.guardian(index, part, angle, state);
	}

	PlayEnd() {
		this.particles.forEach((particle, index) => {
			if (particle) {
				this.particles[index] = this.replace(particle, 'end', GOING);
			}
		});
	}

	IsAlive() {
		return this.ActorExists() === true && this.particles.length !== 0;
	}

	OnProcess() {
		for (let index = 0; index !== this.particles.length;) {
			let particle = this.particles[index];
			if (particle.animationState === COMING && !playing(particle)) {
				particle = this.replace(particle, 'loop', CIRCLING);
				particle.m_loop = 1;
				this.particles[index] = particle;
			} else if (particle.animationState === GOING && !playing(particle)) {
				rt.FreeParticle(particle);
				this.particles.splice(index, 1);
				continue;
			}
			this.circle(particle);
			++index;
		}
	}

	/** a guardian to its place round the circle (a degree on a frame while circling), played on */
	circle(particle) {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const center = transformPoint(frame.view, this.positionVector);
		let angle = particle.phaseParameter;
		if (particle.animationState === CIRCLING) {
			angle = (angle + 1) % 360;
			particle.phaseParameter = angle;
		}
		const radians = f32(f32(angle / 180) * PI);
		const local = {
			x: f32(f32(f32(Math.cos(radians)) * 8.5) + center.x),
			y: f32(f32(f32(f32(Math.sin(radians)) * 8.5) - 20) + center.y),
			z: f32(center.z + 0)
		};
		const world = transformYFirst(frame.inverse, local);
		particle.position.x = world.x;
		particle.position.y = world.y;
		particle.position.z = world.z;
		particle.Process(0, 0, 0);
	}

	Render() {
		for (const particle of this.particles) {
			if (particle) {
				particle.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const particle of this.particles) {
			if (particle) {
				rt.FreeParticle(particle);
			}
		}
		this.particles.length = 0;
	}
}
/** Cane of Evil Eye's .str files: the eyes' and the lights' (their starts, loops and ends) */
const EVIL_EYE = 'NPC_CANE_OF_EVIL_EYE\\npc_cane_of_evil_eye';
const EVIL_EYES = [
	null,
	`${EVIL_EYE}\\npc_cane_of_evil_eye_start.str`,
	`${EVIL_EYE}\\npc_cane_of_evil_eye.str`,
	`${EVIL_EYE}\\npc_cane_of_evil_eye_end.str`
];
const EVIL_LIGHTS = [
	null,
	`${EVIL_EYE}_light\\npc_cane_of_evil_eye_light_03c_start.str`,
	`${EVIL_EYE}_light_loop\\npc_cane_of_evil_eye_light_03c_loop.str`,
	`${EVIL_EYE}_light\\npc_cane_of_evil_eye_light_03c_end.str`
];
/** an eye's or a light's animation: starting, looping, ending */
const STARTING = 1;
const LOOPING = 2;
const ENDING = 3;
/** where the eight eyes sit about the effect's place, 12 units up */
const EVIL_EYE_PLACES = [
	[-20, -12, -20],
	[0, -12, -20],
	[20, -12, -20],
	[-20, -12, 0],
	[20, -12, 0],
	[-20, -12, 20],
	[0, -12, 20],
	[20, -12, 20]
];

/** a point through a camera matrix and back through another, each axis summed y first both ways */
const throughView = (camera, inverse, p) => transformYFirst(inverse, transformYFirst(camera, p));

/**
 * The Cane of Evil Eye (CCaneOfEvilEyeEffect; EF_CANE_OF_EVIL_EYE 2307): eight eyes (.str) round the effect's place
 * that open, then loop; with them, and again every second, a beam (.str) from 3.5 units over each eye, stretched
 * and turned on the screen to reach the effect's place, that starts and ends. Finish closes the eyes and ends the
 * beams. It lasts while its character is there with any eye or beam.
 *
 * The client creates them without checking for an empty pool at times (a beam spawned in the frame), so the test's
 * pool does not run out for it.
 */
export class CaneOfEvilEye extends CEffect {
	constructor() {
		super(0);
		this.startTime = rt.timeGetTime();
		this.eyes = [];
		this.lights = [];
	}

	/** an eye (its animation by type) at a place about the effect's */
	CreateEye(type, place) {
		const eye = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!eye) {
			return null;
		}
		if (EVIL_EYES[type]) {
			eye.Open(EVIL_EYES[type]);
			eye.m_loop = type === LOOPING ? 1 : 0;
		}
		eye.offsetX = place[0];
		eye.offsetY = place[1];
		eye.offsetZ = place[2];
		eye.animationState = toInt8(type);
		return eye;
	}

	/** a beam (its animation by type) from a place about the effect's */
	CreateLight(type, place) {
		const light = rt.CreateEZ2STRParticle(this.positionVector, STR_FLAGS);
		if (!light) {
			return null;
		}
		if (EVIL_LIGHTS[type]) {
			light.Open(EVIL_LIGHTS[type]);
		}
		light.originX = place[0];
		light.originY = place[1];
		light.originZ = place[2];
		light.animationState = toInt8(type);
		return light;
	}

	/** a beam from over each eye */
	SpawnLights() {
		for (const eye of this.eyes) {
			if (eye) {
				const place = [f32(eye.offsetX + 0), f32(eye.offsetY + 3.5), f32(eye.offsetZ + 0)];
				this.lights.push(this.CreateLight(STARTING, place));
			}
		}
	}

	Open() {
		this.retained = 1;
		for (const place of EVIL_EYE_PLACES) {
			this.eyes.push(this.CreateEye(STARTING, place));
		}
		this.SpawnLights();
	}

	IsAlive() {
		return !!(this.ActorExists() && (this.eyes.length !== 0 || this.lights.length !== 0));
	}

	Finish() {
		this.eyes.forEach((eye, index) => {
			if (eye) {
				this.eyes[index] = this.CreateEye(ENDING, [eye.offsetX, eye.offsetY, eye.offsetZ]);
				rt.FreeParticle(eye);
			}
		});
		this.lights.forEach((light, index) => {
			if (light && light.animationState !== ENDING) {
				this.lights[index] = this.CreateLight(ENDING, [light.originX, light.originY, light.originZ]);
				rt.FreeParticle(light);
			}
		});
	}

	OnProcess() {
		this.eyes = this.eyes.filter(eye => eye !== null);
		this.lights = this.lights.filter(light => light !== null);
		this.updateEyes();
		if ((this.startTime + 1000) >>> 0 <= rt.timeGetTime()) {
			this.SpawnLights();
			this.startTime = (this.startTime + 1000) >>> 0;
		}
		this.updateLights();
	}

	/** an opened eye loops, a closed one goes; the eyes kept where the effect is */
	updateEyes() {
		this.eyes.forEach((eye, index) => {
			if (!playing(eye)) {
				this.eyes[index] =
					eye.animationState === STARTING
						? this.CreateEye(LOOPING, [eye.offsetX, eye.offsetY, eye.offsetZ])
						: null;
				rt.FreeParticle(eye);
			}
		});
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		for (const eye of this.eyes) {
			if (eye) {
				const at = this.positionVector;
				const world = throughView(frame.view, frame.inverse, {
					x: f32(eye.offset.x + at.x),
					y: f32(eye.offset.y + at.y),
					z: f32(eye.offset.z + at.z)
				});
				eye.position.x = world.x;
				eye.position.y = world.y;
				eye.position.z = world.z;
				eye.Process(0, 0, 0);
			}
		}
	}

	/** a started or looping beam ends, an ended one goes; the beams turned and stretched to the effect's place */
	updateLights() {
		this.lights.forEach((light, index) => {
			if (!playing(light)) {
				const state = light.animationState;
				this.lights[index] =
					state === STARTING || state === LOOPING
						? this.CreateLight(ENDING, [light.originX, light.originY, light.originZ])
						: null;
				rt.FreeParticle(light);
			}
		});
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const position = this.position;
		for (const light of this.lights) {
			if (!light) {
				continue;
			}
			const from = {
				x: f32(position[0] + light.originX),
				y: f32(light.originY + position[1]),
				z: f32(light.originZ + position[2])
			};
			const fromX = { v: 0 };
			const fromY = { v: 0 };
			const toX = { v: 0 };
			const toY = { v: 0 };
			rt.g_renderer.ProjectViewport(from, frame.view.values, fromX, fromY, { v: 0 });
			rt.g_renderer.ProjectViewport(position, frame.view.values, toX, toY, { v: 0 });
			const dx = f32(toX.v - fromX.v);
			const dy = f32(toY.v - fromY.v);
			const distance = f32(f32(dy * dy) + f32(dx * dx));
			let angle = f32(f32(f32(Math.acos(f32(dx / f32(Math.sqrt(distance))))) / PI) * 180);
			if (fromY.v > toY.v) {
				angle = 360 - angle;
			}
			light.m_angle = f32(angle);
			light.m_scale = f32(f32(Math.sqrt(distance)) * 0.004399999976158142);
			const world = throughView(frame.view, frame.inverse, {
				x: f32(position[0] + light.offset.x),
				y: f32(position[1] + light.offset.y),
				z: f32(position[2] + light.offset.z)
			});
			light.position.x = world.x;
			light.position.y = world.y;
			light.position.z = world.z;
			light.Process(0, 0, 0);
		}
	}

	Render() {
		for (const particle of [...this.eyes, ...this.lights]) {
			if (particle) {
				particle.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const particle of [...this.eyes, ...this.lights]) {
			if (particle) {
				rt.FreeParticle(particle);
			}
		}
		this.eyes.length = 0;
		this.lights.length = 0;
	}
}

/**
 * The Curse of Cube (CCurseOfCubeEffect; EF_NPC_CURSE_OF_RED_CUBE 2305, _BLUE_CUBE 2306): the red or blue cube and its
 * floor (.str) 10 units up on the screen from the effect's place: starting, then looping once the start has played
 * out; Restart sets off the shock instead. It lasts while its character is there with any of them playing.
 */
export class CurseOfCube extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.spawnPhase = 0;
		this.viewOffsetX = 0;
		this.viewOffsetY = -10;
		this.viewOffsetZ = 0;
	}

	/** the cube's folder and letter by colour, or null for another id */
	get colour() {
		if (this.id === EF.EF_NPC_CURSE_OF_RED_CUBE) {
			return ['NPC_CURSE_OF_RED_CUBE', 'r'];
		}
		return this.id === EF.EF_NPC_CURSE_OF_BLUE_CUBE ? ['NPC_CURSE_OF_BLUE_CUBE', 'b'] : null;
	}

	/** a .str of the cube's (looping or not), kept if the pool had one */
	spawn(flags, name, loop) {
		const particle = rt.CreateEZ2STRParticle(this.positionVector, flags);
		if (particle) {
			particle.Open(name);
			if (loop) {
				particle.m_loop = 1;
			}
			this.emitters.push(particle);
		}
	}

	/** the cube and its floor, starting or looping */
	spawnCube(part, loop) {
		const colour = this.colour;
		if (colour) {
			const [folder, letter] = colour;
			this.spawn(13, `${folder}\\npc_cur_${letter}_cube\\npc_cur_${letter}_cube_bottom_${part}.str`, loop);
			this.spawn(STR_FLAGS, `${folder}\\npc_cur_${letter}_cube\\npc_cur_${letter}_cube_${part}.str`, loop);
		}
	}

	Open() {
		this.retained = 1;
		this.spawnCube('start', false);
		if (this.emitters.length !== 0) {
			this.spawnPhase = 1;
		}
	}

	Restart() {
		this.Close();
		const colour = this.colour;
		if (colour) {
			const [folder, letter] = colour;
			this.spawn(STR_FLAGS, `${folder}\\npc_cur_${letter}_shock\\npc_cur_${letter}_shock.str`, false);
		}
		this.spawnPhase = 3;
	}

	IsAlive() {
		return !(!this.ActorExists() || this.emitters.length === 0);
	}

	OnProcess() {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		for (let index = 0; index !== this.emitters.length;) {
			const emitter = this.emitters[index];
			if (playing(emitter)) {
				const at = transformPoint(frame.view, this.positionVector);
				at.x = f32(at.x + this.viewOffsetX);
				at.y = f32(at.y + this.viewOffsetY);
				at.z = f32(at.z + this.viewOffsetZ);
				const world = transformYFirst(frame.inverse, at);
				emitter.position.x = world.x;
				emitter.position.y = world.y;
				emitter.position.z = world.z;
				emitter.Process(0, 0, 0);
				++index;
			} else {
				rt.FreeParticle(emitter);
				this.emitters.splice(index, 1);
			}
		}
		if (this.spawnPhase === 1 && this.emitters.length === 0) {
			this.spawnCube('loop', true);
			if (this.emitters.length !== 0) {
				this.spawnPhase = 2;
			}
		}
	}

	Render() {
		for (const emitter of this.emitters) {
			emitter.DrawScreen(view());
		}
	}

	Close() {
		for (const emitter of this.emitters) {
			rt.FreeParticle(emitter);
		}
		this.emitters.length = 0;
	}
}

/** rand() % range, never below 0 */
const randomBelow = range => Math.max(rt.rand() % range, 0);

/** a spread table's entry by the skill's level (capped at the table's size; level 0 past the table) */
const byLevel = (table, level) => table[(Math.min(level >>> 0, table.length) - 1) >>> 0];

/** a place about another at random within a spread (in tenths of a unit), x then z drawn; half the given one */
function scatter(base, spread, half) {
	const range = (spread | 0) + 1;
	const x = f32(f32(f32(randomBelow(range) - half) * 0.10000000149011612) + base.x);
	const z = f32(f32(f32(randomBelow(range) - half) * 0.10000000149011612) + base.z);
	return { x, y: base.y, z };
}

/** the twinkling galaxy and star's .str files */
const GALAXY = 'SKY_EMPEROR\\SKE_TWINKLING_GALAXY\\twinkling_galaxy';

/**
 * The rains and storms (CSevereRainStorm): .str drops at random about the effect's place on a beat while it lasts:
 * - Severe Rainstorm (EF_NEW_SEVERERAINSTORM 1276): a drop within 25 units every 3 frames, for 240;
 * - Rain of Crystal (EF_RAIN_OF_CRYSTAL_PARTICLES 1752): a crystal and its floor within 27 to 47 units by level, more
 *   often by level, AG_RAIN_OF_CRYSTAL.wav now and then; while its character is there;
 * - Diamond Storm (EF_DIAMOND_STORM 2026): a diamond within 22.5 units every 5 frames, for the effect's lifetime;
 * - Cross Rain (EF_CROSS_RAIN 2165, EF_IG_CROSS_RAIN 2462): a cross within 7.5 to 22.5 units by level, more often by
 *   level, while its character is there (the Imperial Guard's 10 units up);
 * - Twinkling Galaxy (EF_SKE_TWINKLING_GALAXY 2348): every 15 frames while its character is there, the galaxy (one of
 *   four in turn) and its floor, kept 13.5 units up on the screen from the character;
 * - its stars and Star Cannon (EF_SKE_TWINKLING_GALAXY_STAR 2349, EF_SKE_STAR_CANNON 2350): a star and its floor
 *   within 22.5 to 32.5 units by level, 15 up, every 18 frames while its character is there;
 * - Grenades Dropping (EF_NW_GRENADES_DROPPING 2351): one to three grenades and their floors within 22.5 to 27.5 units
 *   by level, 15 up, every 15 frames while its character is there;
 * - Mission Bombard (EF_NW_MISSION_BOMBARD 2354): three hits, a half to a whole big, within 22.5 units, 15 up, every
 *   15 frames while its character is there.
 * Each drop plays its .str once. The galaxies and the grenades and hits end with their last drop.
 *
 * The client creates several without checking for an empty pool, so the test's pool does not run out for them.
 * Its Imperial Guard's Cross Rain spreads by a ten-level table the reference port lost (it spreads none there).
 */
export class SevereRainStorm extends CEffect {
	constructor() {
		super(0);
		this.emitters = [];
		this.elapsedFrames = 0;
	}

	Open() {
		this.elapsedFrames = 0;
		if (this.id === EF.EF_SKE_TWINKLING_GALAXY) {
			this.retained = 1;
		}
	}

	IsAlive() {
		switch (this.id) {
			case EF.EF_RAIN_OF_CRYSTAL_PARTICLES:
			case EF.EF_CROSS_RAIN:
			case EF.EF_IG_CROSS_RAIN:
				return this.ActorExists();
			case EF.EF_NEW_SEVERERAINSTORM:
				return !(this.elapsedFrames > 240);
			case EF.EF_DIAMOND_STORM:
				return !(rt.EffectLifetime(EF.EF_DIAMOND_STORM) < this.elapsedFrames);
			case EF.EF_SKE_TWINKLING_GALAXY:
			case EF.EF_SKE_TWINKLING_GALAXY_STAR:
			case EF.EF_SKE_STAR_CANNON:
			case EF.EF_NW_GRENADES_DROPPING:
			case EF.EF_NW_MISSION_BOMBARD:
				return !(this.ActorExists() !== true && this.emitters.length === 0);
		}
		return true;
	}

	/**
	 * a .str drop: created at a place, loaded, moved to another (when given), kept. Loaded is Load (the min_ copy with
	 * "minimum effects"); `open` is Open, the file as named, where the client opens it
	 */
	drop(at, flags, name, place, open = false) {
		const particle = rt.CreateEZ2STRParticle(at, flags);
		if (particle) {
			if (open) {
				particle.Open(name);
			} else {
				particle.Load(name);
			}
			if (place) {
				particle.position.x = place.x;
				particle.position.y = place.y;
				particle.position.z = place.z;
			}
			this.emitters.push(particle);
		}
		return particle;
	}

	/** whether a drop falls this frame: every few frames (and while its character is there, where asked) */
	beat(every, needsActor) {
		return (!needsActor || this.ActorExists()) && this.elapsedFrames % every === 0;
	}

	spawn() {
		const level = this.effectLevel;
		switch (this.id) {
			case EF.EF_RAIN_OF_CRYSTAL_PARTICLES:
				if (this.beat(4 - toInt((level + 1) / 2))) {
					this.crystal(level);
				}
				break;
			case EF.EF_NEW_SEVERERAINSTORM:
				if (this.beat(3)) {
					this.severeRain();
				}
				break;
			case EF.EF_DIAMOND_STORM:
				if (this.beat(5)) {
					this.drop(
						scatter(this.positionVector, 450, 225),
						STR_FLAGS,
						'diamond_storm\\diamond_storm\\diamond_storm.str',
						null,
						// MonsterSkillEffects.cpp:3751 opens it: no min_ copy
						true
					);
				}
				break;
			case EF.EF_CROSS_RAIN:
				if (this.beat(9 - toInt(level / 3))) {
					const spread = Math.imul(byLevel([3, 3, 3, 5, 5, 5, 7, 7, 7, 9], level), 50);
					const at = scatter(this.positionVector, spread, f32(spread * rt.g_depthAverageHalf));
					this.drop(at, STR_FLAGS, 'crossrain\\cross_rain\\cross_rain.str');
				}
				break;
			case EF.EF_SKE_TWINKLING_GALAXY:
				if (this.beat(15, true)) {
					this.galaxy(toInt(this.elapsedFrames / 15) % 4);
				}
				break;
			case EF.EF_IG_CROSS_RAIN:
				if (this.beat(9 - toInt(level / 3))) {
					this.imperialCross(level);
				}
				break;
			case EF.EF_SKE_TWINKLING_GALAXY_STAR:
				if (this.beat(18, true)) {
					this.star(
						`${GALAXY}_bottom\\ske_twinkling_galaxy_bottom.str`,
						`${GALAXY}\\ske_twinkling_galaxy03.str`
					);
				}
				break;
			case EF.EF_SKE_STAR_CANNON:
				if (this.beat(18, true)) {
					const folder = 'SKY_EMPEROR\\SKE_STAR_CANNON\\star_cannon';
					this.star(`${folder}_bottom\\ske_star_cannon_bottom.str`, `${folder}\\ske_star_cannon.str`);
				}
				break;
			case EF.EF_NW_GRENADES_DROPPING:
				if (this.beat(15, true)) {
					this.grenades(level);
				}
				break;
			case EF.EF_NW_MISSION_BOMBARD:
				if (this.beat(15, true)) {
					this.bombard();
				}
				break;
		}
	}

	/** Rain of Crystal: a crystal and its floor, and now and then its sound */
	crystal(level) {
		const spread = Math.imul(byLevel([11, 13, 15, 17, 19], level), 50);
		const at = scatter(this.positionVector, spread, f32(spread * 0.5));
		this.drop(at, 13, 'rain_of_crystal\\rain_of_crystal_attack_bottom\\rain_of_crystal_attack_bottom.str');
		this.drop(at, STR_FLAGS, 'rain_of_crystal\\rain_of_crystal_attack\\rain_of_crystal_attack.str');
		if (rt.rand() % 7 === 0) {
			this.AddEvent(0, 'effect\\AG_RAIN_OF_CRYSTAL.wav', this.frame + 1, 0);
		}
	}

	/** Severe Rainstorm: a drop 10 units on in z, up to 25 units either way on each axis */
	severeRain() {
		const at = { ...this.positionVector };
		at.z = f32(at.z + 10);
		at.x =
			randomBelow(10) >= 5
				? f32(f32(randomBelow(251) * 0.10000000149011612) + at.x)
				: f32(at.x - f32(randomBelow(251) * 0.10000000149011612));
		at.z =
			randomBelow(10) >= 5
				? f32(f32(randomBelow(251) * 0.10000000149011612) + at.z)
				: f32(at.z - f32(randomBelow(251) * 0.10000000149011612));
		const particle = rt.CreateEZ2STRParticle(at, 1);
		if (particle) {
			particle.Open(
				rt.g_serviceOptions.Get(MINIMUM_EFFECTS)
					? 'mineffect\\new_severerainstorm\\new_severerainstorm\\new_severerainstorm.str'
					: 'new_severerainstorm\\new_severerainstorm\\new_severerainstorm.str'
			);
			particle.flags = STR_FLAGS;
		}
		this.emitters.push(particle);
	}

	/** the Imperial Guard's Cross Rain: a cross 10 units up */
	imperialCross(level) {
		const spread = Math.imul([3, 3, 3, 5, 5, 5, 7, 7, 7, 9][Math.max(0, Math.min(level - 1, 9))], 50);
		const at = scatter(this.positionVector, spread, f32(spread * rt.g_depthAverageHalf));
		at.y = f32(at.y - rt.g_projectionDepthOffset);
		this.drop(at, STR_FLAGS, 'IMPERIAL_GUARD\\IG_CROSS_RAIN\\new_crossrain\\new_cross_rain\\new_cross_rain.str');
	}

	/** Twinkling Galaxy: one of its galaxies and the floor, 13.5 up on the screen */
	galaxy(index) {
		for (const name of [
			`${GALAXY}_bottom\\ske_twinkling_galaxy_bottom.str`,
			`${GALAXY}\\ske_twinkling_galaxy0${index}.str`
		]) {
			const particle = this.drop(this.positionVector, name.includes('_bottom') ? 13 : STR_FLAGS, name);
			if (particle) {
				particle.offset.x = 0.20000000298023224;
				particle.offset.y = -13.5;
				particle.offset.z = 0;
			}
		}
		this.AddEvent(0, 'effect\\SKY_EMPEROR\\ske_star_cannon.wav', this.frame + 1, 0);
	}

	/** a star (a galaxy's or the cannon's) and its floor within the level's spread, 15 units up */
	star(bottom, top) {
		const spread = Math.imul(byLevel([13, 13, 11, 11, 9], this.effectLevel), 50);
		const base = { x: f32(this.position[0] + 0), y: f32(this.position[1] - 15), z: f32(this.position[2] + 0) };
		const at = scatter(base, spread, f32(spread * rt.g_depthAverageHalf));
		this.drop(this.positionVector, 13, bottom, at);
		this.drop(this.positionVector, STR_FLAGS, top, at);
		this.AddEvent(0, 'effect\\SKY_EMPEROR\\ske_star_cannon.wav', this.frame + 1, 0);
	}

	/** Grenades Dropping: a grenade and its floor for every two levels, 15 units up */
	grenades(level) {
		const spread = Math.imul(byLevel([11, 11, 11, 9, 9], level), 50);
		const folder = 'NIGHT_WATCH\\NW_GRENADES_DROPPING\\grenades_dropping';
		for (let count = 0; count < toInt((level + 1) / 2); ++count) {
			const base = { x: f32(this.position[0] + 0), y: f32(this.position[1] - 15), z: f32(this.position[2] + 0) };
			const at = scatter(base, spread, f32(spread * 0.5));
			this.drop(this.positionVector, 13, `${folder}_bottom\\grenades_dropping_bottom.str`, at);
			this.drop(this.positionVector, STR_FLAGS, `${folder}\\grenades_dropping.str`, at);
		}
	}

	/** Mission Bombard: three hits 15 units up, each a half to a whole big */
	bombard() {
		for (let count = 0; count < 3; ++count) {
			const base = this.positionVector;
			const at = scatter({ x: f32(base.x + 0), y: f32(base.y - 15), z: f32(base.z + 0) }, 450, 225);
			const hit = this.drop(
				this.positionVector,
				STR_FLAGS,
				'NIGHT_WATCH\\NW_MISSION_BOMBARD\\mission_bombard\\mission_bombard_hit.str',
				at
			);
			if (hit) {
				hit.m_scale = f32((randomBelow(51) + 50) * 0.009999999776482582);
			}
		}
	}

	OnProcess() {
		this.spawn();
		for (let index = 0; index !== this.emitters.length;) {
			const emitter = this.emitters[index];
			if (emitter.life >= 0) {
				if (this.id === EF.EF_SKE_TWINKLING_GALAXY) {
					this.followOwner(emitter);
				}
				emitter.Process(0, 0, 0);
				++index;
			} else {
				rt.FreeParticle(emitter);
				this.emitters.splice(index, 1);
			}
		}
		++this.elapsedFrames;
	}

	/** a galaxy kept at its offset on the screen from the character, played on (once more than the others) */
	followOwner(emitter) {
		const frame = rt.g_modeMgr.GetGameMode().camera.frame;
		const at = this.positionVector;
		const v = frame.view.values;
		const viewAt = {
			x: f32(f32(f32(f32(f32(at.y * v[3]) + f32(at.x * v[0])) + f32(at.z * v[6])) + v[9]) + emitter.offset.x),
			y: f32(f32(f32(f32(f32(at.x * v[1]) + f32(at.y * v[4])) + f32(at.z * v[7])) + v[10]) + emitter.offset.y),
			z: f32(f32(f32(f32(f32(at.x * v[2]) + f32(at.y * v[5])) + f32(at.z * v[8])) + v[11]) + emitter.offset.z)
		};
		const w = frame.inverse.values;
		emitter.position.x = f32(f32(f32(f32(viewAt.y * w[3]) + f32(viewAt.x * w[0])) + f32(viewAt.z * w[6])) + w[9]);
		emitter.position.y = f32(f32(f32(f32(viewAt.y * w[4]) + f32(viewAt.x * w[1])) + f32(viewAt.z * w[7])) + w[10]);
		emitter.position.z = f32(f32(f32(f32(viewAt.x * w[2]) + f32(viewAt.y * w[5])) + f32(viewAt.z * w[8])) + w[11]);
		emitter.Process(0, 0, 0);
	}

	Render() {
		for (const emitter of this.emitters) {
			if (emitter) {
				emitter.DrawScreen(view());
			}
		}
	}

	Close() {
		for (const emitter of this.emitters) {
			rt.FreeParticle(emitter);
		}
		this.emitters.length = 0;
	}
}

registerAllocator(EF.EF_TETRA_VORTEX_BALL_1, TetraBall);
registerAllocator(EF.EF_TETRA_VORTEX_BALL_2, TetraBall);
registerAllocator(EF.EF_TETRA_VORTEX_BALL_3, TetraBall);
registerAllocator(EF.EF_TETRA_VORTEX_BALL_4, TetraBall);
registerAllocator(EF.EF_VIOLENTQUAKE, ViolentQuake);
registerAllocator(EF.EF_ALL_BLOOM_GROUND, ViolentQuake);
registerAllocator(EF.EF_A_MACHINE, AMachine);
registerAllocator(EF.EF_CLIMAX, Climax);
registerAllocator(EF.EF_BLAST_FORGE, BlastForge);
registerAllocator(EF.EF_TALISMAN_MARK, TalismanMark);
registerAllocator(EF.EF_CANE_OF_EVIL_EYE, CaneOfEvilEye);
registerAllocator(EF.EF_NPC_CURSE_OF_RED_CUBE, CurseOfCube);
registerAllocator(EF.EF_NPC_CURSE_OF_BLUE_CUBE, CurseOfCube);
for (const id of [
	EF.EF_NEW_SEVERERAINSTORM,
	EF.EF_RAIN_OF_CRYSTAL_PARTICLES,
	EF.EF_DIAMOND_STORM,
	EF.EF_CROSS_RAIN,
	EF.EF_SKE_TWINKLING_GALAXY,
	EF.EF_SKE_TWINKLING_GALAXY_STAR,
	EF.EF_SKE_STAR_CANNON,
	EF.EF_NW_GRENADES_DROPPING,
	EF.EF_NW_MISSION_BOMBARD,
	EF.EF_IG_CROSS_RAIN
]) {
	registerAllocator(id, SevereRainStorm);
}
