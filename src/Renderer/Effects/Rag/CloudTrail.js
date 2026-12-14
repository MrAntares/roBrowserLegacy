/**
 * Renderer/Effects/Rag/CloudTrail.js
 *
 * Trails streaking from behind a character toward what it strikes: Triple Attack's clouds (EF_TRIPLEATTACK, yellow),
 * its fourth blow's (EF_TRIPLEATTACK4, blue, on top), Dark Piercing's (EF_DARKPIERCING, grey, on top, wider and much
 * longer), and the thin white and pink streaks of its second and third blows (EF_TRIPLEATTACK2, EF_TRIPLEATTACK3),
 * 5 ids (CRagEffect's CloudDrift, CloudBurst, CloudSpread, AlphaCenterTrail and AlphaCenterStream, their
 * PP_TRIPLEATTACK primitives drawn by RenderPentaRing).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/CloudTrailDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at each of the effect's first ticks (2 for the clouds, 4 and 9 for the streaks), four trails, from a
 * random spot near the character (3 to either side; Dark Piercing's 15, the streaks' 4), a little behind it (up to
 * 15; Dark Piercing's 100), some way up (8 to 12; the pink streaks' 4 to 10), running the way to the target: 20 to 40
 * long (Dark Piercing's 100 to 150; the streaks' as far as the target and up to 60 or 30 more). A trail is a thin
 * pentagon blended and a wider one added, swept along it. Each waits a while (up to 19 ticks; the white streaks' 45
 * to 64, the pink ones' 30 to 139), then brightens 8 a tick for 5 ticks and fades 4 a tick (the white streaks' 2 and
 * 1; Dark Piercing's brightens for 20 ticks, then fades 2 a tick). Hit sounds at ticks 10 and 20 (and 30 for Triple
 * Attack), the streaks' at 30.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables
 * and its rand().
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** the client's rand() % range, never below 0 */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the client's Get_Angle: the heading of (x, y), whole degrees (180 for none) */
export function heading(x, y) {
	const length = f(Math.sqrt(f(f(x * x) + f(y * y))));
	const normalY = f(y / length);
	const normalX = f(x / length);
	for (let angle = 0; angle <= 180; angle++) {
		if (normalX >= cosine(angle)) {
			return normalY >= 0 ? angle : toInt16(360 - angle);
		}
	}
	return 180;
}

const HIT2 = 'effect\\EF_hit2.wav';
const HIT4 = 'effect\\EF_hit4.wav';

const CLOUD = 'effect\\cloud11.tga';
const ALPHA = 'effect\\alpha_center.tga';

/** the clouds' common part (Triple Attack's) */
const CLOUDS = {
	texture: CLOUD,
	launches: 1,
	waits: [0, 20],
	aside: [f(0.06), 3],
	behind: null,
	thickness: f(0.25),
	up: [f(0.04), 8],
	length: [f(0.2), 20, false],
	fade: 'quick',
	wider: 'plus',
	colors: [
		[255, 255, 55],
		[255, 255, 200]
	],
	onTop: false,
	sounds: [
		[10, HIT2],
		[20, HIT4]
	]
};

/** the streaks' common part (the second blow's) */
const STREAKS = {
	texture: ALPHA,
	launches: 3,
	waits: [45, 20],
	aside: [f(0.08), 4],
	behind: null,
	thickness: f(0.05),
	up: [f(0.04), 8],
	length: [f(0.6), 0, true],
	fade: 'slow',
	wider: 'plus',
	colors: [
		[255, 255, 255],
		[255, 255, 255]
	],
	onTop: false,
	sounds: [[30, 'effect\\\xbb\xfe\xc7\xc1\xbd\xb4\xc6\xc3.wav']]
};

/**
 * each id: its texture, the last tick it sends trails, how long they wait (at least, and random more), how far to
 * either side they start (random scale and offset) and behind (none: random), how thick (or random: scale, base,
 * range), how far up (random scale and base), how long (random scale, base, and whether as far as the target), how
 * they fade, how much wider the added pentagon is (plus: by 0.25; double: twice), their colours (blended, added),
 * whether on top, and its sounds
 */
export const CLOUD_TRAILS = new Map([
	[EF.EF_TRIPLEATTACK, { ...CLOUDS, sounds: [...CLOUDS.sounds, [30, HIT2]] }],
	[
		EF.EF_TRIPLEATTACK4,
		{
			...CLOUDS,
			colors: [
				[55, 55, 255],
				[55, 55, 255]
			],
			onTop: true
		}
	],
	[
		EF.EF_DARKPIERCING,
		{
			...CLOUDS,
			aside: [f(0.3), 15],
			behind: 100,
			length: [f(0.5), 100, false],
			fade: 'lingers',
			colors: [
				[55, 55, 55],
				[55, 55, 55]
			],
			onTop: true
		}
	],
	[EF.EF_TRIPLEATTACK2, STREAKS],
	[
		EF.EF_TRIPLEATTACK3,
		{
			...STREAKS,
			launches: 8,
			waits: [30, 110],
			thickness: [f(0.008), f(0.02), 11],
			up: [f(0.06), 4],
			length: [f(0.3), 0, true],
			fade: 'quick',
			wider: 'double',
			colors: [
				[255, 89, 182],
				[255, 89, 182]
			],
			sounds: [[30, 'effect\\\xbe\xd6\xb7\xce\xbf\xec \xb9\xdf\xc4\xad.wav']]
		}
	]
]);

/** four trails */
export class Trails extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.trails = [];
		this.triangles = Array.from({ length: 80 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {object} kind of CLOUD_TRAILS
	 * @param {object} at where the character is
	 * @param {object} target where the effect strikes
	 */
	streak(kind, at, target) {
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(kind.texture, 0, 0, 1, 0);
		const toward = [f(target.x - at.x), f(target.z - at.z)];
		const reach = f(Math.sqrt(f(f(toward[1] * toward[1]) + f(toward[0] * toward[0]))));
		const [scale, aside] = kind.aside;
		for (let index = 0; index < 4; index++) {
			const process = -kind.waits[0] - random(kind.waits[1]);
			const way = heading(...toward);
			const x = f(f(f(random(100) * scale) - aside) + at.x);
			const z = f(f(f(random(100) * scale) - aside) + at.z);
			const behind = kind.behind ?? f(random(100) * f(0.15));
			const from = vec3(f(x - f(cosine(way) * behind)), at.y, f(z - f(sine(way) * behind)));
			const thickness = Array.isArray(kind.thickness)
				? f(f(random(kind.thickness[2]) * kind.thickness[0]) + kind.thickness[1])
				: kind.thickness;
			const up = f(f(random(100) * kind.up[0]) + kind.up[1]);
			const length = f(f(random(100) * kind.length[0]) + (kind.length[2] ? reach : kind.length[1]));
			const to = vec3(from.x, at.y, from.z);
			this.trails.push({ process, way, from, to, thickness, up, length, alpha: 0 });
		}
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		const fade = this.kind.fade;
		for (const trail of this.trails) {
			if (++trail.process <= 0) {
				continue;
			}
			if (fade === 'lingers') {
				trail.alpha = trail.process > 20 ? Math.max(0, toInt16(trail.alpha - 2)) : toInt16(trail.alpha + 8);
			} else if (trail.process < 6) {
				trail.alpha = toInt16(trail.alpha + (fade === 'slow' ? 2 : 8));
			} else {
				trail.alpha = Math.max(0, toInt16(trail.alpha - (fade === 'slow' ? 1 : 4)));
			}
			trail.to.x = f(f(trail.length * cosine(trail.way)) + trail.from.x);
			trail.to.z = f(f(trail.length * sine(trail.way)) + trail.from.z);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const kind = this.kind;
		for (const trail of this.trails) {
			if (trail.alpha <= 0) {
				continue;
			}
			const across = toInt16((trail.way + 90) % 360);
			const thick = trail.thickness;
			const wide = kind.wider === 'double' ? f(thick + thick) : f(thick + f(0.25));
			[thick, wide].forEach((radius, pass) => {
				let previous = null;
				for (let angle = 0; angle <= 360; angle += 72) {
					const side = f(radius * cosine(angle));
					const x = f(side * cosine(across));
					const z = f(side * sine(across));
					const y = f(f(radius * sine(angle)) - trail.up);
					const base = vec3(f(x + trail.from.x), f(y + trail.from.y), f(z + trail.from.z));
					const tip = vec3(f(x + trail.to.x), f(y + trail.to.y), f(z + trail.to.z));
					if (previous) {
						const blend = pass === 0 ? BLENDED : ADDED;
						const corners = [previous.base, base, tip, previous.tip];
						teiRect(this, corners, trail.alpha, kind.colors[pass], blend, out, kind.onTop);
					}
					previous = { base, tip };
				}
			});
		}
	}
}

/** the master: it follows its character; the trails at its first ticks, and the sounds */
export class CloudTrailEffect extends Effect {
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
		const at = this.render.position;
		at.x = actor.render.position.x;
		at.y = actor.render.position.y;
		at.z = actor.render.position.z;
		const kind = CLOUD_TRAILS.get(this.state.type);
		if (this.state.stateCnt <= kind.launches) {
			const trails = this.LaunchEffectPrim(PP.PP_TRIPLEATTACK, vec3(0, 0, 0), Trails);
			this.state.currentPrimitive = trails;
			trails.state.renderFlag = 1 | 4;
			trails.state.duration = this.state.duration;
			trails.streak(kind, at, this.state.deltaPos);
		}
		for (const [tick, sound] of kind.sounds) {
			if (this.state.stateCnt === tick) {
				this.sound(sound);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** @param {string} name a wave, played where the effect is */
	sound(name) {
		const at = this.render.position;
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		rt.g_soundMgr.PlayWave(name, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
	}
}

for (const id of CLOUD_TRAILS.keys()) {
	registerRagEffect(id, CloudTrailEffect);
}
