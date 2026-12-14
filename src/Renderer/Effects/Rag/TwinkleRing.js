/**
 * Renderer/Effects/Rag/TwinkleRing.js
 *
 * Circle Power's twinkles round a character (EF_CIRCLEPOWER, EF_CIRCLEPOWER2 to EF_CIRCLEPOWER8, EF_SU_SOUL_ATTACK),
 * 9 ids (CRagEffect's TexturedTwinkleRing and EmpShockBurst, their PP_COLOR_PANEL primitive drawn by
 * RenderColorPanel).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/TwinkleRingDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: at the effect's first tick and again at its tenth, four panels of effect\\freeze_a.bmp standing up
 * round the character, one coming in every 20 ticks; each faces its own random way and is as wide as it is tall,
 * from 10 up to past 20 (2% more a tick, wavering 10% as it turns a degree a tick), its foot 10 above the
 * character's less half its width; past 20 it fades 3 a tick from 100, and once gone starts again small, facing a
 * new way, until its 300th tick. They are added in the level's colour (two channels full, the third by the panel:
 * 105, 5, 55 or 155; level 8 grey to white) and drawn over everything. The effect follows its character, ticking
 * when the game does not too (the panels change only on its ticks).
 *
 * EF_CIRCLEPOWER and EF_SU_SOUL_ATTACK are its first level, in effect\\emp shock.tga: blue panels fading from 200
 * that start again (from 200) for as long as the effect lasts, drawn at their own depth; the effect starts again at
 * its 99999998th tick.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: for each panel, the way it starts turned and the way it faces; and the way it faces each time it
 * starts again.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { ADDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

/** a random number below range, as the client's rand() % range (never below 0) */
function random(range) {
	return Math.max(rt.rand() % range, 0);
}

/** the third channel of each panel, by its number */
const SHADES = [105, 5, 55, 155];

/**
 * a panel's colour: by the level (the channels full, and the one the panel's shade goes in, by the level), the
 * client's switch; level 8 is grey, its last panel white
 */
function colour(level, index) {
	const shade = SHADES[index];
	switch (level) {
		case 2:
			return [shade, 255, shade];
		case 4:
			return [255, 255, shade];
		case 5:
			return [255, shade, shade];
		case 6:
			return [255, shade, 255];
		case 7:
			return [shade, 255, 255];
		case 8:
			return index === 3 ? [255, 255, 255] : [shade, shade, shade];
		default:
			return [shade, shade, 255];
	}
}

/** four panels standing round the master */
export class TwinklePanels extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.panels = [];
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} level its colours
	 */
	stand(texture, level, alpha) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.level = level;
		this.panels = [0, 1, 2, 3].map(index => ({
			index,
			alive: true,
			process: index * -20,
			// the way it turns as it wavers, and the way it faces
			phase: toInt16(random(360)),
			height: 10,
			facing: toInt16(random(360)),
			alpha,
			size: 0
		}));
	}

	onProcess() {
		const master = this.state.master;
		if (!master) {
			return false;
		}
		// it follows its master even when the game does not tick
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		if (rt.g_updateTick === 0) {
			return true;
		}
		for (const panel of this.panels) {
			if (!panel.alive || ++panel.process <= 0) {
				continue;
			}
			panel.phase = toInt16(panel.phase + 1);
			if (panel.phase > 359) {
				panel.phase = toInt16(panel.phase - 360);
			}
			panel.height = f(panel.height * f(1.02));
			if (panel.height > 20) {
				panel.alpha = toInt16(panel.alpha - 3);
				if (panel.alpha < 1) {
					if (this.level < 2) {
						this.again(panel, 200);
					} else if (panel.process > 300) {
						panel.alpha = 0;
						panel.alive = false;
					} else {
						this.again(panel, 100);
					}
				}
			}
			panel.size = f(f(f(panel.height * sine(panel.phase)) * f(0.1)) + f(panel.height * f(0.9)));
			if (panel.size < 0) {
				panel.size = 0;
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	/** starts a panel again, small, facing a new way */
	again(panel, alpha) {
		panel.height = 10;
		panel.facing = toInt16(random(360));
		panel.alpha = alpha;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		for (const panel of this.panels) {
			if (!panel.alive || panel.alpha <= 0 || panel.process <= 0 || panel.size <= 0) {
				continue;
			}
			const { facing, size } = panel;
			const half = f(size * rt.g_depthAverageHalf);
			const back = facing >= 180 ? facing - 180 : facing + 180;
			// its foot 10 above the master's less half its width, each side half its width out
			const foot = f(half - 10);
			const side = angle => vec3(f(half * cosine(angle)), foot, f(half * sine(angle)));
			const near = side(facing);
			const far = side(back);
			const top = corner => vec3(corner.x, f(corner.y - size), corner.z);
			const placed = [near, far, top(far), top(near)].map(corner =>
				vec3(f(corner.x + at.x), f(corner.y + at.y), f(corner.z + at.z))
			);
			// over everything from the second level on (the first at its own depth)
			teiRect(this, placed, panel.alpha, colour(this.level, panel.index), ADDED, out, this.level >= 2);
		}
	}
}

/** the master: it follows its character, ticking when the game does not too; the panels at its first and tenth ticks */
export class TwinkleRingEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const ring = TWINKLE_RINGS.get(this.state.type);
		const position = this.render.position;
		position.x = actor.render.position.x;
		position.y = actor.render.position.y;
		position.z = actor.render.position.z;
		// (Soul Attack's case starts it again at its lifetime's last tick too: the same, its lifetime being 99999999)
		if (ring.burst && this.state.stateCnt >= 99999998) {
			this.state.stateCnt = 0;
			this.state.duration = 99999999;
		}
		if (this.state.stateCnt === 0 || this.state.stateCnt === 10) {
			const panels = this.LaunchEffectPrim(PP.PP_COLOR_PANEL, vec3(0, 0, 0), TwinklePanels);
			this.state.currentPrimitive = panels;
			panels.state.renderFlag = 1 | 5;
			panels.state.duration = this.state.duration;
			panels.stand(ring.texture, ring.level, ring.alpha);
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

/** a TexturedTwinkleRing's panels, of a level */
function twinkles(level) {
	return { texture: 'effect\\freeze_a.bmp', level, alpha: 100 };
}

/** EmpShockBurst's: from 200, starting again at the effect's 99999998th tick */
const SHOCKS = { texture: 'effect\\emp shock.tga', level: 0, alpha: 200, burst: true };

/** each id's panels */
export const TWINKLE_RINGS = new Map([
	[EF.EF_CIRCLEPOWER, SHOCKS],
	[EF.EF_CIRCLEPOWER2, twinkles(2)],
	[EF.EF_CIRCLEPOWER3, twinkles(3)],
	[EF.EF_CIRCLEPOWER4, twinkles(4)],
	[EF.EF_CIRCLEPOWER5, twinkles(5)],
	[EF.EF_CIRCLEPOWER6, twinkles(6)],
	[EF.EF_CIRCLEPOWER7, twinkles(7)],
	[EF.EF_CIRCLEPOWER8, twinkles(8)],
	[EF.EF_SU_SOUL_ATTACK, SHOCKS]
]);

for (const id of TWINKLE_RINGS.keys()) {
	registerRagEffect(id, TwinkleRingEffect);
}
