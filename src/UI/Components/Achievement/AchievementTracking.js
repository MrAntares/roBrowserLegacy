/**
 * UI/Components/Achievement/AchievementTracking.js
 *
 * CSession::trackedAchievements: up to three achievements followed in the
 * tracing window (UIAchTracingWnd), chosen from the achievement list.
 * CSession::Init empties it, so it lasts until the next login.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import { findRecord, trackedObjectives } from './AchievementData.js';

/** CSession::ToggleTrackedAchievement: no more than three */
export const MAX_TRACKED = 3;

/** @type {Array<{id: number, completed: number, title: string, objectives: Array, expanded: boolean}>} */
const _tracked = [];

export function trackedAchievements() {
	return _tracked;
}

/** CSession::HasTrackedAchievement */
export function isTracked(id) {
	return _tracked.some(entry => entry.id === Number(id));
}

/** CSession::HasTrackedAchievements */
export function hasTracked() {
	return _tracked.length > 0;
}

/** CSession::Init */
export function clearTracked() {
	_tracked.length = 0;
}

/**
 * CSession::ToggleTrackedAchievement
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
		// SessionRecord6178's first byte, which UIAchTracingWnd reads as "expanded": 0
		expanded: false
	});
	return 'added';
}

/**
 * CSession::RefreshTrackedAchievement: after ZC_ACH_UPDATE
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

/** UIAchTracingWnd: ID_TOGGLE_TRACKED_ACHIEVEMENT */
export function toggleExpanded(id) {
	const entry = _tracked.find(tracked => tracked.id === Number(id));
	if (entry) {
		entry.expanded = !entry.expanded;
	}
	return !!entry;
}
