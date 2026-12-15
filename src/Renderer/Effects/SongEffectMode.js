/**
 * Renderer/Effects/SongEffectMode.js
 *
 * Which bard and dancer song effects are drawn: config songEffects, read when used, so a server's own config
 * can set it.
 *
 * - 'auto' (the default): follow the server. A pre-renewal server places each song on the ground as a skill
 *   unit (158..175, UNT_LULLABY..UNT_SERVICEFORYOU); once one comes, the song units draw their pre-renewal
 *   ground marks (EF_BOTTOM_DISSONANCE..EF_BOTTOM_SERVICEFORYOU, Songs.js) and those songs' statuses no longer
 *   glow, the glows already drawn ending then. A renewal server sends no song unit: the songs' statuses draw
 *   their glow on the players they buff, as the current official client does (its skill units, SkillUnitId.h,
 *   have no song units, so it draws nothing for one).
 * - 'new': always the glow, never the ground marks (the current client, whatever the server).
 * - 'old': always the ground marks, never the glow.
 * - 'both': the ground marks and the glow.
 */

import Configs from 'Core/Configs.js';
import SU from 'DB/Skills/SkillUnitConst.js';

/** CRagEffect's message that its master is gone, which ends it (RagEffectRenderer's AM_MASTER_DEAD) */
const AM_MASTER_DEAD = 24;

export const SONG_EFFECT_MODES = ['auto', 'new', 'old', 'both'];

/** the server config that sent a song unit (null: none yet) */
let songUnitServer = null;

/**
 * The song glows drawn: { actor (weakly held), effectId, effect (the instance launched) }. An entry goes once its
 * actor no longer lists the effect (it ended, or the actor was released: releaseActor) and on a map change.
 */
const glows = new Set();

/** @return {string} 'auto', 'new', 'old' or 'both' (anything else reads as 'auto') */
export function songEffectMode() {
	const mode = Configs.get('songEffects', 'auto');
	return SONG_EFFECT_MODES.includes(mode) ? mode : 'auto';
}

/**
 * @param {number} unitId a skill unit's id (ZC_SKILL_ENTRY)
 * @return {boolean} it is a bard or dancer song's unit
 */
export function isSongUnit(unitId) {
	return unitId >= SU.UNT_LULLABY && unitId <= SU.UNT_SERVICEFORYOU;
}

/** @return {boolean} this server has sent a song unit: it is a pre-renewal one */
export function serverSendsSongUnits() {
	return songUnitServer !== null && songUnitServer === Configs.getServer();
}

/**
 * A skill unit came from the server. The first song unit marks the server as one that places songs on the
 * ground; in 'auto' the song glows already drawn end.
 *
 * @param {number} unitId
 */
export function noteSkillUnit(unitId) {
	if (!isSongUnit(unitId) || serverSendsSongUnits()) {
		return;
	}
	songUnitServer = Configs.getServer();
	if (!drawsSongGlow()) {
		for (const glow of glows) {
			const actor = glow.actor.deref();
			if (actor && lists(actor, glow.effect)) {
				endInstance(actor, glow.effect);
			}
		}
		glows.clear();
	}
}

/**
 * @param {number} unitId
 * @return {boolean} the unit draws: every unit but a song's, which draws its ground mark unless the mode is 'new'
 */
export function drawsSkillUnit(unitId) {
	return !isSongUnit(unitId) || songEffectMode() !== 'new';
}

/** @return {boolean} the songs with a ground mark draw their status glow */
export function drawsSongGlow() {
	switch (songEffectMode()) {
		case 'old':
			return false;
		case 'auto':
			return !serverSendsSongUnits();
		default:
			return true;
	}
}

/** CGameActor's effect list holds that very instance (RagEffectRenderer: effectList, one renderer an effect) */
function lists(actor, effect) {
	return (actor.effectList || []).some(renderer => renderer.effect === effect);
}

/** that very instance ends, not the first of its id: AM_MASTER_DEAD to it, out of the actor's list */
function endInstance(actor, effect) {
	const list = actor.effectList || [];
	const index = list.findIndex(renderer => renderer.effect === effect);
	if (index !== -1) {
		list[index].effect.SendMsg(actor, AM_MASTER_DEAD, 0, 0, 0, 0, 0, 0);
		list.splice(index, 1);
	}
}

/** the glows whose effect has gone from their actor, or whose actor has gone */
function prune() {
	for (const glow of glows) {
		const actor = glow.actor.deref();
		if (!actor || !lists(actor, glow.effect)) {
			glows.delete(glow);
		}
	}
}

/**
 * A song status (one whose song has a ground mark) on or off on an actor.
 *
 * While the glow is drawn this is the client's case: one delete of the id if there, launched again while on.
 * While it isn't, only the glow this song launched ends: never another of the same id (EF_CIRCLEPOWER3 is also
 * Song of Mana's, which keeps its glow).
 *
 * @param {object} actor
 * @param {number} effectId the glow
 * @param {boolean} on
 * @param {function} launch draws the glow, returns the instance
 * @param {function} deleteOne the client's delete of the first effect of the id
 */
export function setSongGlow(actor, effectId, on, launch, deleteOne) {
	prune();
	let own = null;
	for (const glow of glows) {
		if (glow.effectId === effectId && glow.actor.deref() === actor) {
			own = glow;
		}
	}
	if (!drawsSongGlow()) {
		if (own) {
			endInstance(actor, own.effect);
			glows.delete(own);
		}
		return;
	}
	deleteOne();
	if (own && !lists(actor, own.effect)) {
		glows.delete(own);
	}
	if (on) {
		const effect = launch();
		if (effect) {
			glows.add({ actor: new WeakRef(actor), effectId, effect });
		}
	}
}

/** a map change: the actors and their effects are gone */
export function forgetSongGlows() {
	glows.clear();
}

/** the song glows tracked (tests) */
export function songGlowCount() {
	prune();
	return glows.size;
}

/** forget the server's song units and the glows drawn (tests) */
export function resetSongEffects() {
	songUnitServer = null;
	glows.clear();
}
