/**
 * Renderer/Effects/Rag/Twilight.js
 *
 * Items scattered round the player, drifting and turning: the Twilight Alchemy pharmacies, EF_TWILIGHT1 (a red herb),
 * EF_TWILIGHT2 (white slim potions) and EF_TWILIGHT3 (fire, acid and plant bottles, one of the three per set), 3 ids
 * (CRagEffect's ScatterItemIcons, its PP_TWILIGHT primitives moved by PrimTwilight and drawn by RenderFieldPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TwilightDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: 80 sets of four of the item's picture, each a square 3 to 4 across facing the camera, added, somewhere
 * within 80 of the player (as of the start) and 5 to 70 above the ground there. Each breathes 5% in and out a degree
 * a tick, turns a degree a tick in its own plane, drifts a tenth a tick along two wandering angles (SkyCloud's), and
 * fades in by 5 a tick over 49, then out by 5 a tick over its last 50. On the Einbroch field (ecl_fild01) they are
 * dimmer.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: EF_TWILIGHT3's bottle per set, and per item its turn, place, height, wander, size and
 * breath.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, toInt16, toInt8, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { Puffs } from './SkyCloud.js';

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

/** a right angle on, wrapped */
function quarterOn(angle) {
	return angle + 90 < 360 ? angle + 90 : angle - 270;
}

const ADDED = 2;
const ECL_FIELD = 'ecl_fild01.rsw';

/** how the items drift, and look (for SkyCloud's Puffs) */
const KIND = { drift: 0.1, look: { color: [255, 255, 255], blend: ADDED } };

const ITEMS = '\xc0\xaf\xc0\xfa\xc0\xce\xc5\xcd\xc6\xe4\xc0\xcc\xbd\xba\\item\\';

/** each id: its item's pictures, one picked at random per set when there are more */
export const TWILIGHTS = new Map([
	[EF.EF_TWILIGHT1, [`${ITEMS}\xc7\xcf\xbe\xe1\xc7\xe3\xba\xea.bmp`]],
	[EF.EF_TWILIGHT2, [`${ITEMS}\xc8\xad\xc0\xcc\xc6\xae\xbd\xbd\xb8\xb2\xc6\xf7\xbc\xc7.bmp`]],
	[
		EF.EF_TWILIGHT3,
		[
			`${ITEMS}\xc8\xad\xbf\xb0\xba\xb4.bmp`,
			`${ITEMS}\xbf\xb0\xbb\xea\xba\xb4.bmp`,
			`${ITEMS}\xbe\xcb\xc4\xda\xbf\xc3.bmp`
		]
	]
]);

/** a set of four items */
export class Items extends Puffs {
	constructor() {
		super();
		this.kind = KIND;
	}

	/**
	 * @param {string[]} pictures
	 * @param {object} at where the player is
	 */
	scatter(pictures, at) {
		const picture = pictures.length > 1 ? pictures[toInt8(random(pictures.length))] : pictures[0];
		this.textures = [rt.g_texMgr.Load(picture, 0, 0, 1, 0)];
		// they fade out over the last 50 ticks of the effect (as a short)
		const fading = toInt16(this.state.duration - 50);
		const terrain = rt.g_modeMgr.GetGameMode().scene.terrain;
		this.puffs = [0, 1, 2, 3].map(() => {
			const turn = random(360);
			const x = random(160) - 80;
			const z = random(160) - 80;
			const drop = random(66);
			const ground = terrain.Height(f(x + at.x), f(z + at.z));
			const item = {
				process: 0,
				alpha: 0,
				picture: 0,
				fading,
				turn,
				at: vec3(f(at.x + x), f(f(ground - 5) - drop), f(at.z + z))
			};
			item.wander = [random(360), random(360), random(360), random(360)];
			item.size = f(f(random(11) * f(0.1)) + 3);
			item.breath = random(360);
			return item;
		});
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		({ yaw: this.yaw, pitch: this.pitch } = cameraTurn());
		for (const item of this.puffs) {
			item.process += 1;
			if (item.process < 50) {
				item.alpha = toInt16(item.alpha + 5);
			}
			if (item.process > item.fading) {
				item.alpha = toInt16(item.alpha - 5);
			}
			this.wander(item, 0);
			this.wander(item, 2);
			this.drift(item);
			item.breath = item.breath + 1 >= 360 ? item.breath + 1 - 360 : item.breath + 1;
			item.turn = item.turn + 1 >= 360 ? item.turn + 1 - 360 : item.turn + 1;
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const field = rt.g_modeMgr.GetGameMode().mapName === ECL_FIELD;
		for (const item of this.puffs) {
			if (item.alpha <= 0) {
				continue;
			}
			if (field && item.alpha > 100) {
				item.alpha = 100;
			}
			const size = f(f(f(item.size * sine(item.breath)) * f(0.05)) + item.size);
			const angles = [item.turn];
			for (let corner = 1; corner < 4; corner++) {
				angles.push(quarterOn(angles[corner - 1]));
			}
			const [one, two, three, four] = angles.map(angle => {
				const point = vec3(f(size * cosine(angle)), 0, f(size * sine(angle)));
				towardScreen(point, this.yaw, this.pitch);
				return vec3(f(item.at.x + point.x), f(item.at.y + point.y), f(item.at.z + point.z));
			});
			this.quad([two, one, four, three], item.alpha, this.textures[0], out);
		}
	}
}

/** the master: stays on the player, and scatters its 80 sets on its first tick */
export class TwilightEffect extends Effect {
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
		const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
		const position = this.render.position;
		position.x = player.x;
		position.y = player.y;
		position.z = player.z;
		if (this.state.stateCnt === 0) {
			for (let set = 0; set < 80; set++) {
				const items = this.LaunchEffectPrim(PP.PP_TWILIGHT, vec3(0, 0, 0), Items);
				this.state.currentPrimitive = items;
				items.state.renderFlag = 1 | 4;
				items.state.duration = this.state.duration;
				items.scatter(TWILIGHTS.get(this.state.type), position);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

for (const id of TWILIGHTS.keys()) {
	registerRagEffect(id, TwilightEffect);
}
