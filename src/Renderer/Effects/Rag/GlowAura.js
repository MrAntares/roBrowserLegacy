/**
 * Renderer/Effects/Rag/GlowAura.js
 *
 * A picture facing the camera on a caster or a spot: the map glows (EF_GLOW1, EF_GLOW2, EF_GLOW11, EF_GLOW12), the
 * map spheres (EF_MAPSPHERE, EF_MAPSPHERE2), a frozen hit (EF_HITTEXTURE), the success and failure marks
 * (EF_TEMP_OK, EF_TEMP_FAIL), a slow cast's clock (EF_NPC_SLOWCAST), White Imprison (EF_WHITEIMPRISON_STATE), a magic
 * circle (EF_MAGIC_CIRCLE_1), Oratio's circle (EF_ORATIO), Analyze's target (EF_NC_ANAL, with a skill aura) and a
 * test picture (EF_PNG_TEST), 15 ids (CRagEffect's TexturedAura, its
 * PP_EFFECTTEXTURE primitive moved by PrimAuraGlow and drawn by RenderTeiFacingSlots).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/GlowAuraDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, with its sounds, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn: a quad facing the camera (a square, or for a few a kite) turned in its own plane, some way below
 * the caster's origin, breathing 5% in and out (2 degrees a tick) for most. How it shows (KINDS): the marks fade in
 * 10 a tick to 220 and out from tick 200; the frozen hit swells from tick 40 and is gone by tick 82; the glows and
 * spheres show at once, and turn half a degree a tick, one way or the other. Some draw again over themselves in
 * further colours: the client's cases fall through (PASSES).
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine
 * tables. Random numbers: for most, the turn the picture starts at; and for all, one more the client draws.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, toUint8, toUint16, vec3 } from '../RagEffect/CppRuntime.js';
import { cameraTurn, towardScreen } from './RisingFan.js';
import { spreadAura } from './SkillAura.js';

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

const SOURCE_BLEND = 5;
const ADDED = 2;
const BLENDED = 6;

/** the quad's corners: the turns from one to the next (a square, a kite, a dart) */
const SQUARE = [90, 90, 90];
const KITE = [60, 120, 60];
const DART = [130, 50, 130];

/** the colours drawn over each other, the client's switch falling through from one case to the next */
const FALL_THROUGH = [
	[130, 130, 250],
	[255, 255, 255],
	[125, 255, 125],
	[150, 150, 150],
	[50, 50, 50],
	[51, 153, 153]
];

/** the looks: lit (blended) white with the corners one way round, or added colours the other way */
const LIT = { lit: true, colors: [[255, 255, 255]] };
const MARK = { lit: true, colors: [[255, 255, 255]], nudge: true };
const PASSES = from => ({ colors: FALL_THROUGH.slice(from) });
const RED = { colors: [[255, 5, 5]] };
/**
 * lit white with its corners the other way round, then put flat on the screen: as wide as its top edge looks, centred
 * on the character's point, raised 30 pixels (at 480 high), and over everything
 */
const OVERHEAD = { lit: true, swapped: true, colors: [[255, 255, 255]], overhead: true };

/** how a glow shows: fades in and out, swells, or shows at once (at so much alpha) and turns (1 or -1) */
const FADES = 'fades';
const SWELLS = 'swells';
/** 1 a tick brighter to tick 300, then 1 a tick fainter */
const BRIGHTENS = 'brightens';
/** 10 a tick brighter to 220 until tick 300, and so on */
const RISES = 'rises';

/**
 * Each kind: its size (or, for the spot glows, how many times the effect's size, else what), how far below the
 * origin, its quad and look, its start (a turn, or random), how it shows, and whether it breathes
 */
const KINDS = new Map([
	[0, { size: 5, below: 10, corners: SQUARE, look: PASSES(0), angle: 135, shows: BRIGHTENS }],
	[1, { size: 8, below: 30, corners: KITE, look: LIT, angle: 120, shows: FADES }],
	[2, { size: 10, below: 10, corners: SQUARE, look: PASSES(0), angle: 135, shows: SWELLS }],
	[3, { size: 8, below: 30, corners: DART, look: MARK, angle: 155, shows: FADES }],
	[4, { size: 6, below: 30, corners: SQUARE, look: LIT, angle: 135, shows: FADES }],
	[10, { spot: [0.7, 70], corners: SQUARE, look: PASSES(3), alpha: 150, turns: 1 }],
	[11, { spot: [0.7, 70], corners: SQUARE, look: PASSES(3), alpha: 150, turns: -1 }],
	[12, { spot: [1.2, 120], corners: SQUARE, look: PASSES(4), alpha: 150, turns: -1 }],
	[13, { spot: [3, 300], corners: SQUARE, look: PASSES(4), alpha: 250, turns: 1 }],
	[14, { spot: [1, 30], corners: SQUARE, look: PASSES(1), alpha: 50, turns: 1 }],
	[15, { spot: [1, 30], corners: SQUARE, look: PASSES(5), alpha: 250, turns: 1 }],
	[21, { size: 24, below: 10, corners: SQUARE, look: PASSES(1), angle: 90, alpha: 250 }],
	[22, { size: 4, overhead: true, corners: SQUARE, look: OVERHEAD, angle: 135, shows: RISES }],
	[19, { size: 8, below: 30, corners: SQUARE, look: PASSES(5), alpha: 250, turns: 1 }],
	[31, { size: 2, below: 30, corners: SQUARE, look: LIT, angle: 135, alpha: 250, still: true }],
	[32, { size: 8, below: 30, corners: SQUARE, look: RED, alpha: 250, still: true }]
]);

/** the glow */
export class Glow extends Primitive {
	constructor() {
		super();
		this.kind = KINDS.get(1);
		this.texture = null;
		this.process = 0;
		this.alpha = 0;
		this.size = 0;
		this.angle = 0;
		this.breath = 0;
		/** how far below the origin, as the client works it out */
		this.drop = 0;
		this.at = vec3(0, 0, 0);
		/** the camera's turn at the last tick */
		this.yaw = 0;
		this.pitch = 0;
		this.triangles = Array.from({ length: 12 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {string} texture
	 * @param {number} number of KINDS
	 * @param {object} at where the caster is
	 * @param {number} distance the effect's size (its param[0]), for the spot glows
	 * @param {object} actor the caster, whose sprite sets how high an overhead glow is
	 */
	show(texture, number, at, distance, actor) {
		const kind = KINDS.get(number);
		this.kind = kind;
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		if (kind.spot) {
			const [times, otherwise] = kind.spot;
			this.size = distance <= 0 ? otherwise : times === 1 ? distance : f(distance * f(times));
		} else {
			this.size = kind.size;
		}
		const lowered = kind.overhead ? f(at.y + overheadLift(actor)) : kind.below ? f(at.y - kind.below) : at.y;
		this.drop = f(at.y - lowered);
		this.angle = kind.angle !== undefined ? kind.angle : toInt16(random(360));
		// the client draws one more random number here, for a start it never uses
		rt.rand();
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
		const at = this.render.position;
		at.x = master.render.position.x;
		at.y = master.render.position.y;
		at.z = master.render.position.z;
		const kind = this.kind;
		this.process += 1;
		const process = this.process;
		if (kind.shows === FADES) {
			if (process < 200) {
				this.alpha = Math.min(220, toInt16(this.alpha + 10));
			} else {
				this.alpha = Math.max(0, toInt16(this.alpha - 5));
			}
		} else if (kind.shows === SWELLS) {
			// (the client's 1 a tick fainter after tick 300 finds them long gone)
			if (process > 40) {
				this.alpha = toInt16(this.alpha + (process >= 62 ? -8 : 8));
				if (this.alpha > 0) {
					this.size = f(this.size + f(0.7));
				}
			}
		} else if (kind.shows === RISES) {
			if (process < 300) {
				this.alpha = Math.min(220, toInt16(this.alpha + 10));
			}
		} else if (kind.shows === BRIGHTENS) {
			if (process < 300) {
				this.alpha = toInt16(this.alpha + 1);
			} else if (process > 300 && this.alpha > 0) {
				this.alpha = toInt16(this.alpha - 1);
			}
		} else {
			this.alpha = kind.alpha;
		}
		if (kind.turns && process % 2 === 0) {
			this.angle = (this.angle + kind.turns + 360) % 360;
		}
		this.alpha = Math.max(0, Math.min(255, this.alpha));
		if (!kind.still) {
			this.breath = this.breath + 2 >= 360 ? this.breath + 2 - 360 : this.breath + 2;
		}
		this.at.x = at.x;
		this.at.y = f(at.y - this.drop);
		this.at.z = at.z;
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible() || this.alpha <= 0) {
			return;
		}
		const camera = cameraView();
		const out = { camera, view: camera.values, count: 0 };
		const kind = this.kind;
		const look = kind.look;
		const size = f(f(f(this.size * sine(toInt(this.breath))) * f(0.05)) + this.size);
		let angle = this.angle;
		const angles = [angle];
		for (const turn of kind.corners) {
			angle = angle - turn < 0 ? angle - turn + 360 : angle - turn;
			angles.push(angle);
		}
		const [first, second, third, fourth] = angles.map(corner => {
			const point = vec3(f(size * cosine(corner)), 0, f(size * sine(corner)));
			if (look.nudge) {
				point.x = f(point.x + f(3.1));
				point.z = f(point.z + 6);
			}
			towardScreen(point, this.yaw, this.pitch);
			return vec3(f(point.x + this.at.x), f(point.y + this.at.y), f(point.z + this.at.z));
		});
		const corners = look.lit && !look.swapped ? [first, second, third, fourth] : [second, first, fourth, third];
		for (const color of look.colors) {
			this.quad(corners, color, look.lit ? BLENDED : ADDED, out, look.overhead);
		}
	}

	/** two triangles of the picture: the client's RenderTeiRect (overhead: its extra 3) */
	quad([one, two, three, four], color, blend, out, overhead) {
		const channels = this.state.master.state.colorChannels;
		const [red, green, blue] = color.map((value, channel) =>
			channels[channel] !== -1 ? toUint8(channels[channel]) : value
		);
		const destination = (channels[3] === -1 ? blend : channels[3]) >>> 0;
		const argb = (((((((this.alpha << 8) + red) << 8) + green) << 8) >>> 0) + blue) >>> 0;
		const vertex = (point, u, v) => {
			const result = makeStruct('RenderVertex', { specular: 0xff000000 });
			rt.g_renderer.Project(point, out.view, result);
			result.diffuse = argb;
			result.u = u;
			result.v = v;
			return result;
		};
		const first = [vertex(one, 0, 1), vertex(two, 1, 1), vertex(three, 1, 0)];
		const second = [vertex(four, 0, 0), vertex(three, 1, 0), vertex(one, 0, 1)];
		if (overhead) {
			this.flatten(first, [1, -1, -1], out.camera);
			this.flatten(second, [1, -1, 1], out.camera);
		}
		this.submit(first, destination, out);
		this.submit(second, destination, out);
	}

	/**
	 * puts a triangle flat on the screen over the character's point: its corners each side of it (sides) by half
	 * the width between its first two, raised 30 pixels at 480 high
	 */
	flatten(vertices, sides, camera) {
		const centre = rt.TransformVert(camera, this.render.position);
		const half = f(Math.abs(f(vertices[0].x - vertices[1].x)) * rt.g_depthAverageHalf);
		const raise = f(toInt((-30 * rt.g_renderer.viewport.height) / 480) * this.render.distanceScale);
		vertices.forEach((vertex, index) => {
			vertex.x = f(centre.x + sides[index] * half);
			vertex.y = f(vertex.y + raise);
			vertex.z = 9.999999717180685e-10;
			vertex.rhw = 1;
		});
	}

	/** the client fills its triangles in turn, moving on only past one it submits */
	submit(vertices, destination, out) {
		const triangle = this.triangles[out.count];
		triangle.vertices = vertices;
		triangle.texture = this.texture;
		triangle.sourceBlend = SOURCE_BLEND;
		triangle.destinationBlend = destination;
		if (triangle.Visible()) {
			rt.g_renderer.SubmitTriangle(triangle, toUint16(this.state.renderFlag));
			out.count += 1;
		}
	}
}

const SPHERE = 'effect\\\xb1\xb8\xc3\xbc';

/**
 * how far up an overhead glow is from the caster: 0.29 of how far its sprite's first cell is drawn from its origin,
 * less 4, or 30 if that is nothing (no sprite)
 */
function overheadLift(actor) {
	const cell = actor?.GetActRes()?.Frame(0, 0)?.Cell(0);
	const lift = cell ? f(cell.y * f(0.29)) : 0;
	return lift === 0 ? -30 : f(lift - 4);
}

/** a status shown over the character (venom, frost, cold, burning: 상태 pictures) */
const STATUS = name => [[`effect\\${name}`, 22]];
/** a tarot card, 1 to 14 */
const TAROT = number => [[`effect\\Tarot${String(number).padStart(2, '0')}.tga`, 1]];

/**
 * Each id: its glows (picture and kind), its sound (the tick it plays, from the caster), and whether its master ticks
 * on frames with no tick of the client's clock too (the client's idle list; the glows still move only on ticks); the
 * skill aura (SkillAura) it spreads first, and the ticks it flashes the character over (lit, near white on even ticks)
 */
export const GLOW_AURAS = new Map([
	[EF.EF_BURNING, { glows: STATUS('\xb9\xdf\xc8\xad_\xbb\xf3\xc5\xc2.bmp'), everyFrame: true }],
	[EF.EF_COLDSTATUS, { glows: STATUS('\xbe\xf3\xc0\xbd\xb0\xe1\xc1\xa4\xc3\xbc1.tga'), everyFrame: true }],
	[EF.EF_FROSTMISTY, { glows: STATUS('\xba\xf9\xb0\xe1_\xbb\xf3\xc5\xc2.bmp'), everyFrame: true }],
	[EF.EF_GLOW1, { glows: [['effect\\glow01.bmp', 14]] }],
	[EF.EF_GLOW2, { glows: [['effect\\glow02.bmp', 14]] }],
	[EF.EF_GLOW11, { glows: [['effect\\glow11.bmp', 15]] }],
	[EF.EF_GLOW12, { glows: [['effect\\glow12b .bmp', 14]] }],
	[EF.EF_HITTEXTURE, { glows: [['effect\\freeze_a.bmp', 2]] }],
	[EF.EF_MAGIC_CIRCLE_1, { glows: [['effect\\\xb8\xb6\xb9\xfd\xc1\xf81-3.bmp', 32]] }],
	[
		EF.EF_MAPSPHERE,
		{
			glows: [
				[`${SPHERE}2.bmp`, 12],
				[`${SPHERE}3.bmp`, 13],
				[`${SPHERE}4.bmp`, 11],
				[`${SPHERE}5.bmp`, 10]
			]
		}
	],
	[
		EF.EF_MAPSPHERE2,
		{
			glows: [
				[`${SPHERE}12.bmp`, 12],
				[`${SPHERE}3.bmp`, 13],
				[`${SPHERE}14.bmp`, 11],
				[`${SPHERE}15.bmp`, 10]
			]
		}
	],
	[EF.EF_NPC_SLOWCAST, { glows: [['effect\\blast_mine##clock.bmp', 4]], sound: [10, 'effect\\EF_DecAgility.wav'] }],
	[EF.EF_NC_ANAL, { glows: [['effect\\target3.bmp', 21]], aura: 5, flash: [10, 90] }],
	[EF.EF_ORATIO, { glows: [['effect\\\xb8\xb6\xb9\xfd\xc1\xf81-3.bmp', 19]], everyFrame: true }],
	[EF.EF_PNG_TEST, { glows: [['pe_fur1_01.bmp', 1]] }],
	...Array.from({ length: 14 }, (_, index) => [
		EF[`EF_TAROTCARD${index + 1}`],
		{ glows: TAROT(index + 1), everyFrame: true }
	]),
	[EF.EF_TEMP_FAIL, { glows: [['effect\\failed.bmp', 3]], sound: [0, 'caramel_die.wav'] }],
	[EF.EF_TEMP_OK, { glows: [['effect\\success.bmp', 3]], sound: [0, '_heal_effect.wav'] }],
	[EF.EF_VENOMIMPRESS, { glows: STATUS('\xba\xa3\xb3\xf0_\xbb\xf3\xc5\xc2.bmp'), everyFrame: true }],
	[EF.EF_WHITEIMPRISON_STATE, { glows: [['effect\\Buff_Prison.bmp', 31]] }]
]);

/** the master: follows the caster, shows its glows on its first tick, and sounds in time */
export class GlowAuraEffect extends Effect {
	OnProcess() {
		const actor = this.state.parent;
		if (!actor) {
			return false;
		}
		const effect = GLOW_AURAS.get(this.state.type);
		if (rt.g_updateTick === 0 && !effect.everyFrame) {
			return true;
		}
		if (rt.g_updateTick > 0 && actor.render.flagsResetPending === 1) {
			actor.render.flags = 0;
			actor.render.flagsResetPending = 0;
		}
		const count = this.state.stateCnt;
		if (effect.flash) {
			this.flash(actor, ...effect.flash);
		}
		if (effect.aura !== undefined && count === 0) {
			spreadAura(this, effect.aura);
		}
		this.render.position.x = actor.render.position.x;
		this.render.position.y = actor.render.position.y;
		this.render.position.z = actor.render.position.z;
		if (effect.sound && count === effect.sound[0]) {
			const player = rt.g_modeMgr.GetGameMode().scene.player.render.position;
			const x = f(this.render.position.x - player.x);
			const z = f(this.render.position.z - player.z);
			rt.g_soundMgr.PlayWave(effect.sound[1], x, 0, z, 250, 40, 1.0, 0);
		}
		if (count === 0) {
			for (const [texture, kind] of effect.glows) {
				const glow = this.LaunchEffectPrim(PP.PP_EFFECTTEXTURE, vec3(0, 0, 0), Glow);
				this.state.currentPrimitive = glow;
				glow.state.renderFlag = 1 | 4;
				glow.state.duration = this.state.duration;
				glow.show(texture, kind, this.render.position, this.state.param[0], actor);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}

	/** from one tick to another, lights the character (its flag 1) on even ticks, near white, and white on odd ones */
	flash(actor, from, to) {
		const tick = this.state.stateCnt;
		if (tick < from || tick > to) {
			return;
		}
		if (tick % 2 === 0) {
			if ((actor.render.flags & 1) === 0) {
				actor.render.flags = (actor.render.flags + 1) >>> 0;
			}
			actor.SetColor(-1, 250, 250, 250);
		} else {
			actor.SetColor(-1, 255, 255, 255);
		}
	}
}

for (const id of GLOW_AURAS.keys()) {
	registerRagEffect(id, GlowAuraEffect);
}
