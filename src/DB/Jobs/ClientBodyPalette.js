/**
 * DB/Jobs/ClientBodyPalette.js
 */

/**
 * The palette the client draws (CPc::SetBodyPalette runs the value through CSession::GetBodyStyle): 2 and up as
 * sent, and any value with a 2nd-job costume body (4332..4349); otherwise 0 and 1 both mean palette 1 for High
 * Novice to High Thief and the sprite's own palette for everyone else.
 *
 * @param {number} job
 * @param {number} pal
 * @param {number|null} styleJob the body style's job, if any
 * @returns {number} palette
 */
export function clientBodyPalette(job, pal, styleJob) {
	if (pal >= 2 || (styleJob >= 4332 && styleJob < 4350)) {
		return pal;
	}
	if (job >= 4001 && job <= 4022) {
		return job <= 4007 ? 1 : 0;
	}
	return 0;
}
