/**
 * DB/Skills/SkillScale.js
 *
 * GetSkillScale (skillinfo_f.lub): a skill's warning area in cells at a level, from
 * SKILL_INFO_LIST[skill].SkillScale[level].x / .y, 0 x 0 when the skill or level has none.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The level's entry: SkillScale is a list from level 1 (contiguous levels) or an object by level
 * (SkillLoaders.js), each entry { x, y } (the client's Lua) or [x, y] (SkillInfo.js)
 *
 * @param {object} info - SkillInfo[skill]
 * @param {number} level
 * @return {?(object|Array)}
 */
function scaleEntry(info, level) {
	const scale = info && info.SkillScale;
	if (!scale) {
		return null;
	}
	return Array.isArray(scale) ? scale[level - 1] : scale[level];
}

/**
 * @param {object} skillInfo - SkillInfo (by skill id)
 * @param {number} skillId
 * @param {number} level
 * @return {Array<number>} [width, height] in cells
 */
export function getSkillScale(skillInfo, skillId, level) {
	const entry = scaleEntry(skillInfo[skillId], level);
	if (!entry) {
		return [0, 0];
	}
	const x = Array.isArray(entry) ? entry[0] : entry.x;
	const y = Array.isArray(entry) ? entry[1] : entry.y;
	return [Math.trunc(Number(x)) || 0, Math.trunc(Number(y)) || 0];
}

/**
 * SpawnSkillWarningPlanes' cells: width x height from (x - width / 2, y - height / 2), by column then row
 *
 * @param {number} x - the packet's cell
 * @param {number} y
 * @param {number} width - from getSkillScale
 * @param {number} height
 * @return {Array<Array<number>>} [column, row] cells
 */
export function skillScaleCells(x, y, width, height) {
	const cells = [];
	const left = x - Math.trunc(width / 2);
	const top = y - Math.trunc(height / 2);
	for (let column = 0; column < width; ++column) {
		for (let row = 0; row < height; ++row) {
			cells.push([left + column, top + row]);
		}
	}
	return cells;
}

export default getSkillScale;
