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

export const SONG_EFFECT_MODES = ['auto', 'new', 'old', 'both'];

/** the server config that sent a song unit (null: none yet) */
let songUnitServer = null;

/** the song glows drawn, by actor (weakly held) and effect id, each with what ends it */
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
			if (glow.actor.deref()) {
				glow.end();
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

/**
 * A song status (one whose song has a ground mark) on or off on an actor: its glow ends, and starts again
 * while on if the glow is drawn.
 *
 * @param {object} actor
 * @param {number} effectId the glow
 * @param {boolean} on
 * @param {function} start draws the glow
 * @param {function} end ends it
 */
export function setSongGlow(actor, effectId, on, start, end) {
	end();
	for (const glow of glows) {
		if (glow.effectId === effectId && glow.actor.deref() === actor) {
			glows.delete(glow);
		}
	}
	if (on && drawsSongGlow()) {
		start();
		glows.add({ actor: new WeakRef(actor), effectId, end });
	}
}

/** forget the server's song units and the glows drawn (tests) */
export function resetSongEffects() {
	songUnitServer = null;
	glows.clear();
}
