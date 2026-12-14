/**
 * Renderer/Effects/Rag/MelodyBeam.js
 *
 * The beams of notes toward a target (EF_CHEMICAL_V, EF_CHEMICAL_V2, EF_CHEMICAL_V3, EF_NEW_METALLICSOUND_LINE), 4 ids
 * (CRagEffect's TexturedBeam, its PP_BLADE_FINS fins moved by PrimFlashFade and drawn by RenderBladeFins, and
 * TexturedForkBolt, its PP_WANDERING_FLAMES notes, NoteFlurry.js' fork).
 *
 * Written for roBrowser to draw what the official client draws. tests/renderer/MelodyBeamDiff.test.js checks every id
 * against the reference port of its CRagEffect case, triangle by triangle and frame by frame, and
 * tests/db/RagEffectCapture.test.js against the client's own frames.
 *
 * What is drawn, toward the effect's target: two fins of its texture 6 above where the effect began (it stays there),
 * each a sliver from there out to 50, 5 wide at its end, 25 degrees either side of the way to the target. They
 * brighten 13 a tick to 255 over 15 ticks and fade 3 a tick from their 21st; each is a glow at a quarter of their
 * alpha, blended, under a colour, added, both over everything: white under blue (25, 25, 255) for EF_CHEMICAL_V, pink
 * (255, 89, 182) under red (255, 25, 25) for EF_CHEMICAL_V2, white under white for the others. At ticks 0, 10 and 20
 * each of its note textures lets go a forked note (NoteFlurry.js): blue, red, or (EF_NEW_METALLICSOUND_LINE's three)
 * white; EF_CHEMICAL_V3 has none.
 *
 * The numbers are single precision, rounded at each step (Math.fround), with the client's sine and cosine tables.
 * Random numbers: each note's.
 */

import Effect, { registerRagEffect } from '../RagEffect/Effect.js';
import Primitive from '../RagEffect/Primitive.js';
import { EF, PP } from '../RagEffect/RagEffectData.js';
import * as rt from '../RagEffect/CppRuntime.js';
import { cameraView, makeStruct, toInt, toInt16, vec3 } from '../RagEffect/CppRuntime.js';
import { heading } from './Heading.js';
import { BLUE_NOTE, NoteFlurry, WHITE_NOTE } from './NoteFlurry.js';
import { ADDED, BLENDED, teiRect } from './TeiRect.js';

const f = Math.fround;

function sine(degrees) {
	return rt.g_angleTables[786 + degrees];
}

function cosine(degrees) {
	return rt.g_angleTables[1508 + degrees];
}

const WHITE = [255, 255, 255];
/** the fins' kinds: their glow's colour and their own */
const FIN_COLORS = [
	[WHITE, [25, 25, 255]],
	[
		[255, 89, 182],
		[255, 25, 25]
	],
	[WHITE, WHITE]
];
const RED_NOTE = 1;

/** the two fins */
export class Fins extends Primitive {
	constructor() {
		super();
		this.texture = null;
		this.kind = 0;
		/** the way to the target */
		this.way = 0;
		this.process = 0;
		this.alpha = 0;
		this.life = true;
		this.triangles = Array.from({ length: 8 }, () => makeStruct('RenderTriangle'));
	}

	/**
	 * @param {number} kind
	 * @param {string} texture
	 * @param {object} toward the target's place
	 */
	aim(kind, texture, toward) {
		this.texture = rt.g_texMgr.Load(texture, 0, 0, 1, 0);
		this.kind = kind;
		const at = this.render.position;
		this.way = heading(f(toward.x - at.x), f(toward.z - at.z));
	}

	onProcess() {
		if (!this.state.master) {
			return false;
		}
		if (rt.g_updateTick === 0) {
			return true;
		}
		if (this.life) {
			const process = ++this.process;
			if (process <= 15) {
				this.alpha = Math.min(255, toInt16(this.alpha + 13));
			} else if (process > 20) {
				this.alpha = toInt16(this.alpha - 3);
				if (this.alpha < 0) {
					this.life = false;
					this.alpha = 0;
				}
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt <= this.state.duration;
	}

	draw() {
		if (!rt.g_session.IsEffectRenderEnabled() || !this.IsPartyVisible()) {
			return;
		}
		if (!this.life || this.alpha <= 0) {
			return;
		}
		const out = { view: cameraView().values, count: 0 };
		const at = this.render.position;
		const place = (x, z) => vec3(f(x + at.x), f(-6 + at.y), f(z + at.z));
		const base = place(0, 0);
		const [glow, color] = FIN_COLORS[this.kind];
		const way = this.way;
		for (const side of [way < 25 ? way + 335 : way - 25, way + 25 >= 360 ? way + 25 - 360 : way + 25]) {
			const innerX = f(50 * cosine(side));
			const innerZ = f(50 * sine(side));
			const across = side - 90 < 0 ? side - 90 + 360 : side - 90;
			const outer = place(f(f(5 * cosine(across)) + innerX), f(f(5 * sine(across)) + innerZ));
			const corners = [base, outer, place(innerX, innerZ), base];
			teiRect(this, corners, toInt(this.alpha / 4), glow, BLENDED, out, true);
			teiRect(this, corners, this.alpha, color, ADDED, out, true);
		}
	}
}

const MELODIES = ['effect\\melody_a.bmp', 'effect\\melody_b.bmp'];
const METALLIC = 'effect\\new_metalicsound\\';
const METALLIC_MINE = 'effect\\mineffect\\new_metalicsound\\';
const metallicNotes = folder => [1, 2, 3].map(n => `${folder}new_metalicsound_icon\\met_particle_${n}.tga`);

/** per id: the fins' kind and texture, and the notes' kind and textures */
function looks(id) {
	if (id === EF.EF_NEW_METALLICSOUND_LINE) {
		const folder = rt.g_serviceOptions.Get(229) ? METALLIC_MINE : METALLIC;
		const fins = `${folder}new_metalicsound_line\\met_damege_line_1.tga`;
		return { fins: [2, fins], notes: [WHITE_NOTE, metallicNotes(folder)] };
	}
	if (id === EF.EF_CHEMICAL_V3) {
		return { fins: [2, 'effect\\line3.tga'], notes: [WHITE_NOTE, []] };
	}
	const kind = id === EF.EF_CHEMICAL_V ? BLUE_NOTE : RED_NOTE;
	return { fins: [kind, 'effect\\line3.tga'], notes: [kind, MELODIES] };
}

/** the master: keeps to the caster; the fins at its first tick, the notes at ticks 0, 10 and 20 */
export class MelodyBeamEffect extends Effect {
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
		const tick = this.state.stateCnt;
		const { fins, notes } = looks(this.state.type);
		if (tick === 0) {
			const primitive = this.LaunchEffectPrim(PP.PP_BLADE_FINS, vec3(0, 0, 0), Fins);
			this.state.currentPrimitive = primitive;
			primitive.state.renderFlag = 1 | 4;
			primitive.state.duration = this.state.duration;
			primitive.aim(fins[0], fins[1], this.state.deltaPos);
		}
		if (tick < 30 && tick % 10 === 0) {
			for (const texture of notes[1]) {
				const note = this.LaunchEffectPrim(PP.PP_WANDERING_FLAMES, vec3(0, 0, 0), NoteFlurry);
				this.state.currentPrimitive = note;
				note.state.renderFlag = 1 | 4;
				note.state.duration = this.state.duration;
				note.fork(texture, notes[0], at, this.state.deltaPos);
			}
		}
		++this.state.stateCnt;
		return this.state.stateCnt < this.state.duration;
	}
}

export const MELODY_BEAMS = [EF.EF_CHEMICAL_V, EF.EF_CHEMICAL_V2, EF.EF_CHEMICAL_V3, EF.EF_NEW_METALLICSOUND_LINE];

for (const id of MELODY_BEAMS) {
	registerRagEffect(id, MelodyBeamEffect);
}
