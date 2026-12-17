/**
 * UI/Components/EquipmentProperties/PropertyLine.js
 *
 * CUIEquipmentPropertiesWnd::BindLine: how a description line reads
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * "label#value" fills both columns; a label "x{~}label" is drawn in red
 * instead of blue; a line without "#" is all value
 *
 * @param {string} text
 * @return {{label: string, value: string, special: boolean}}
 */
export function parseLine(text) {
	const parts = text.split('#');
	if (parts.length > 1) {
		const title = parts[0].split('{~}');
		if (title.length > 1) {
			return { label: title[1], value: parts[1], special: true };
		}
		return { label: parts[0], value: parts[1], special: false };
	}
	return { label: '', value: parts[0], special: false };
}

/** The window's height: 308 to 470, in 18px steps (UIResizer) */
export const MIN_HEIGHT = 308;
export const MAX_HEIGHT = 470;
export const STEP = 18;

/**
 * UIResizer's height for a drag: whole steps from the minimum, kept in range
 *
 * @param {number} height
 * @return {number}
 */
export function snapHeight(height) {
	const steps = Math.round((height - MIN_HEIGHT) / STEP);
	return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, MIN_HEIGHT + steps * STEP));
}
