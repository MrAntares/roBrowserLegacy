/**
 * UI/Components/Achievement/AchievementTracking.js
 *
 * The tracked achievements: up to three achievements followed in the
 * tracing window, chosen from the achievement list.
 * It is emptied at login, so it lasts until the next login.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { findRecord, trackedObjectives } from './AchievementData.js';

/** toggle one: no more than three */
export const MAX_TRACKED = 3;

/** @type {Array<{id: number, completed: number, title: string, objectives: Array, expanded: boolean}>} */
const _tracked = [];

export function trackedAchievements() {
	return _tracked;
}

/** whether the achievement is tracked */
export function isTracked(id) {
	return _tracked.some(entry => entry.id === Number(id));
}

/** whether any achievement is tracked */
export function hasTracked() {
	return _tracked.length > 0;
}

/** empty the list (a new login) */
export function clearTracked() {
	_tracked.length = 0;
}

/**
 * Toggle a tracked achievement
 *
 * @param {number} id
 * @param {AchievementTable} table
 * @param {object} records
 * @return {'added'|'removed'|'full'|'missing'} what happened
 */
export function toggleTracked(id, table, records) {
	id = Number(id);
	const index = _tracked.findIndex(entry => entry.id === id);
	if (index !== -1) {
		_tracked.splice(index, 1);
		return 'removed';
	}
	if (_tracked.length >= MAX_TRACKED) {
		return 'full';
	}
	const info = table.get(id);
	if (!info) {
		return 'missing';
	}
	const record = findRecord(records, id);
	_tracked.push({
		id,
		completed: record.completed,
		title: info.title,
		objectives: trackedObjectives(info, record),
		// the record's first byte, which the tracing window reads as "expanded": 0
		expanded: false
	});
	return 'added';
}

/**
 * Refresh a tracked achievement: after ZC_ACH_UPDATE
 */
export function refreshTracked(id, table, records) {
	const entry = _tracked.find(tracked => tracked.id === Number(id));
	const info = entry && table.get(id);
	if (!info) {
		return;
	}
	const record = findRecord(records, id);
	entry.completed = record.completed;
	entry.objectives = trackedObjectives(info, record);
}

/** the tracing window's ID_TOGGLE_TRACKED_ACHIEVEMENT */
export function toggleExpanded(id) {
	const entry = _tracked.find(tracked => tracked.id === Number(id));
	if (entry) {
		entry.expanded = !entry.expanded;
	}
	return !!entry;
}
