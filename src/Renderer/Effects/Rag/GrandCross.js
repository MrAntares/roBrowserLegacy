/**
 * Renderer/Effects/Rag/GrandCross.js
 *
 * Grand Cross (EF_GRANDCROSS) and its dark kind (EF_GRANDCROSS2), 2 ids (CRagEffect's GrandCrossRings, whose PP_GI_3
 * walls are CastRing.js' grandCross, moved by PrimGI3 and drawn by Render3DCasting2, and GRANDCROSS2, whose PP_GRANDCROSS2
 * cross on the ground is moved in CEffectPrim's Process and drawn by RenderGrandCross2).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GrandCrossDiff.test.js checks both
 * ids against the reference port of their CRagEffect cases, triangle by triangle and frame by frame, with their
 * sound, and tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, where the caster was at the effect's first tick, with the Grand Cross sound: four walls a quarter
 * round each, 19.9 out from four points 23 off the middle (CastRing's grandCross), white tinted pink (dark grey,
 * blended, for EF_GRANDCROSS2); and a cross of two bars, 48 by 6.4 and growing 0.005 a tick each way, of
 * effect\ring_yellow.tga (effect\ring_black.tga), its four walls standing up by the sine of its age (to 60 at its
 * 90th tick), blended, and its face, added, at half their alpha; it brightens 9 a tick over 9 ticks and dims 1 a tick,
 * gone by its 90th.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * No random numbers are drawn.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { CastRings } from './CastRing.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const WHITE = [255, 255, 255];

/** the cross on the ground: two bars, a quarter turn apart */
export class GroundCross extends Primitive {
	constructor() {
		super();
		this.texture = null;
		/** each bar: half its length and width, how far its walls stand up, its alpha */
		this.bars = [0, 90].map(turn => ({ life: true, process: 0, alpha: 0, turn, long: 24, wide: f(3.2), up: 0 }));
		this.triangles = Array.from({ length: 24 }, () => makeStruct('RenderTriangle'));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const bar of this.bars) {
			if (!bar.life) {
				continue;
			}
			const process = ++bar.process;
			if (process < 10) {
				bar.alpha = toInt16(bar.alpha + 9);
			} else {
				bar.alpha = toInt16(bar.alpha - 1);
				// it dims out at its 90th tick (the client also checks it is past its 30th, and would hold it at 0)
				if (bar.alpha < 1) {
					bar.life = false;
				}
			}
			bar.wide = f(bar.wide + f(0.005));
			bar.long = f(bar.long + f(0.005));
			bar.up = f(sine(process) * 60);
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const place = point => vec3(f(point.x + at.x), f(point.y + at.y), f(point.z + at.z));
		for (const bar of this.bars) {
			if (!bar.life) {
				continue;
			}
			const [cs, sn] = [cosine(bar.turn), sine(bar.turn)];
			const corner = (x, z) => vec3(f(f(cs * x) - f(sn * z)), -1, f(f(sn * x) + f(cs * z)));
			const ends = [
				corner(bar.long, -bar.wide),
				corner(-bar.long, -bar.wide),
				corner(bar.long, bar.wide),
				corner(-bar.long, bar.wide)
			];
			const [one, two, three, four] = ends;
			const [upOne, upTwo, upThree, upFour] = ends.map(end => vec3(end.x, f(end.y - bar.up), end.z));
			const quad = (corners, alpha, blend) => teiRect(this, corners.map(place), alpha, WHITE, blend, out);
			quad([three, one, upOne, upThree], bar.alpha, BLENDED);
			quad([one, two, upTwo, upOne], bar.alpha, BLENDED);
			quad([two, four, upFour, upTwo], bar.alpha, BLENDED);
			quad([four, three, upThree, upFour], bar.alpha, BLENDED);
			const half = toInt16(toInt(bar.alpha / 2));
			quad([three, one, two, four], half, ADDED);
			quad([four, two, one, three], half, ADDED);
		}
	}
}

/** the master: keeps to the caster; its sound, walls and cross at its first tick */
export class GrandCrossEffect extends Effect {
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
		[at.x, at.y, at.z] = [actor.render.position.x, actor.render.position.y, actor.render.position.z];
		if (this.state.stateCnt === 0) {
			const dark = this.state.type === EF.EF_GRANDCROSS2;
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const wave = 'effect\\cru_grand cross.wav';
			rt.g_soundMgr.PlayWave(wave, f(at.x - player.x), 0, f(at.z - player.z), 250, 40, 1.0, 0);
			const walls = this.launch(PP.PP_GI_3, CastRings);
			walls.grandCross(dark ? 'effect\\ring_black.tga' : 'effect\\ring_white.tga', dark ? 12 : 1);
			const cross = this.launch(PP.PP_GRANDCROSS2, GroundCross);
			cross.texture = rt.g_texMgr.Load(dark ? 'effect\\ring_black.tga' : 'effect\\ring_yellow.tga', 0, 0, 1, 0);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	launch(kind, Class) {
		const primitive = this.LaunchEffectPrim(kind, vec3(0, 0, 0), Class);
		this.state.currentPrimitive = primitive;
		primitive.state.renderFlag = 1 | 4;
		primitive.state.duration = this.state.duration;
		return primitive;
	}
}

export const GRAND_CROSSES = [EF.EF_GRANDCROSS, EF.EF_GRANDCROSS2];

for (const id of GRAND_CROSSES) {
	registerRagEffect(id, GrandCrossEffect);
}
