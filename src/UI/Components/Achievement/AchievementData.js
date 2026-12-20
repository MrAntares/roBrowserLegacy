/**
 * UI/Components/Achievement/AchievementData.js
 *
 * The client's achievement data (filled by achievement_list.lub's
 * main() through InsertAchieveInfo, InsertAchieveResource, InsertAchieveReward*,
 * InsertAchieveUIType and SetAchieveIDByTab), the player's records
 * and what the windows compute from them.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** The achievement window's groups and their subs, by message id */
export const ACHIEVEMENT_TABS = [
	{ msg: 2656, subs: [] },
	{ msg: 2657, subs: [2658, 2659, 2660] },
	{ msg: 2661, subs: [2662, 2663, 2664, 2665, 2666, 2667] },
	{ msg: 2668, subs: [2669, 2670] },
	{ msg: 2671, subs: [2672, 2673] },
	{ msg: 2674, subs: [2675, 2676, 2677] },
	{ msg: 2678, subs: [] }
];

/** The achievement window's tab sizes */
export const TAB = { WIDTH: 102, GROUP_HEIGHT: 40, SUB_HEIGHT: 26, VISIBLE_SUBS: 3 };

/** Achievement mode of the achievement upper window's radio buttons */
export const LIST_MODE = { ALL: 0, INCOMPLETE: 1 };

/** The achievement's progress mode (the UI type's type) */
export const PROGRESS = { CHECK: 0, COUNT: 1 };

/**
 * An achievement's info, from one achievement_tbl row
 *
 * @param {number} id
 * @param {object} row
 * @return {object}
 */
export function achievementInfo(id, row) {
	const data = row && typeof row === 'object' ? row : {};
	const content = (data.content && typeof data.content === 'object' && data.content) || {};
	const reward = (data.reward && typeof data.reward === 'object' && data.reward) || {};
	const rawResource = data.resource;
	let resources = [];
	if (rawResource && typeof rawResource === 'object') {
		resources = Object.keys(rawResource)
			.filter(key => key.trim() !== '' && Number.isFinite(Number(key)))
			.sort((a, b) => Number(a) - Number(b))
			.map((key, progressIndex) => ({ entry: rawResource[key], progressIndex }))
			.filter(({ entry }) => entry && typeof entry === 'object');
		if (resources.length === 0 && typeof rawResource.text === 'string') {
			resources = [{ entry: rawResource, progressIndex: 0 }];
		}
	}
	return {
		id: Number(id),
		title: String(data.title || ''),
		summaryText: String(content.summary || ''),
		description: String(content.details || ''),
		points: Number(data.score) || 0,
		progressMode: Number(data.UI_Type) || 0,
		iconName: String(data.group || ''),
		group: Number(data.major) || 0,
		sub: Number(data.minor) || 0,
		// A missing count is 0, a missing shortcut -1
		rewards: resources.map(({ entry: resource, progressIndex }) => ({
			text: String(resource.text || ''),
			targetCount: Number(resource.count) || 0,
			conditionId: resource.shortcut !== undefined && resource.shortcut !== null ? Number(resource.shortcut) : -1,
			progressIndex
		})),
		reward: {
			itemId: Number(reward.item) || 0,
			buffId: Number(reward.buff) || 0,
			titleId: Number(reward.title) || 0
		}
	};
}

/** Whether the achievement gives a buff, a title or an item */
export function hasReward(info) {
	return !!info && (info.reward.buffId > 0 || info.reward.titleId > 0 || info.reward.itemId > 0);
}

/**
 * The player's record, or an empty one
 *
 * @param {object} records - Session.Achievement.list
 * @param {number} id
 */
export function findRecord(records, id) {
	const record = records && records[id];
	return {
		completed: record && record.completed ? 1 : 0,
		objectives: Array.from({ length: 10 }, (_, index) =>
			record && record.objective ? Number(record.objective[index]) || 0 : 0
		),
		completedAt: (record && Number(record.completed_at)) || 0,
		rewarded: record && record.reward ? 1 : 0
	};
}

/**
 * The achievements by id and the tabs they are listed in
 */
export class AchievementTable {
	/**
	 * @param {object} rows - achievement_tbl
	 */
	constructor(rows) {
		this.achievements = new Map();
		this.groups = new Map();
		Object.keys(rows || {})
			.map(Number)
			.filter(id => id > 0 && rows[id])
			.sort((a, b) => a - b)
			.forEach(id => {
				const info = achievementInfo(id, rows[id]);
				this.achievements.set(id, info);
				// SetAchieveIDByTab(id, major, minor)
				const key = info.group + ':' + info.sub;
				if (!this.groups.has(key)) {
					this.groups.set(key, []);
				}
				this.groups.get(key).push(id);
			});
	}

	get(id) {
		return this.achievements.get(Number(id)) || null;
	}

	/**
	 * The (group, sub) keys of a tab: one sub, or all of a group's when sub is -1.
	 * A sub without achievements has no key: the client's groups[key] is then an
	 * empty list.
	 */
	_keys(group, sub) {
		if (sub !== -1) {
			const key = group + ':' + sub;
			return this.groups.has(key) ? [key] : [];
		}
		return [...this.groups.keys()].filter(key => Number(key.split(':')[0]) === group);
	}

	/**
	 * The ids of a tab, in id order (a std::map)
	 */
	groupAchievements(group, sub) {
		const ids = [];
		this._keys(group, sub).forEach(key => ids.push(...this.groups.get(key)));
		return ids.sort((a, b) => a - b);
	}

	/** The Summary tab (group 0) counts every achievement */
	achievementCount(group, sub) {
		if (group === 0) {
			return this.achievements.size;
		}
		return this._keys(group, sub).reduce((count, key) => count + this.groups.get(key).length, 0);
	}

	/** How many achievements of the group (all for group 0) are completed */
	completedCount(group, sub, records) {
		const ids = group === 0 ? [...this.achievements.keys()] : this.groupAchievements(group, sub);
		return ids.filter(id => findRecord(records, id).completed === 1).length;
	}

	/** The group and sub group an achievement is listed under */
	findTab(id) {
		for (const [key, ids] of this.groups) {
			if (ids.includes(Number(id))) {
				const [group, sub] = key.split(':').map(Number);
				return { group, sub };
			}
		}
		return null;
	}
}

/**
 * The achievement list's contents: the completed ones by completion time, then
 * the others; with Incomplete, only the completed ones whose reward is still
 * to be claimed come first
 *
 * @param {Array<number>} ids - the tab's achievements, in id order
 * @param {AchievementTable} table
 * @param {object} records
 * @param {number} mode - LIST_MODE
 * @return {Array<number>}
 */
export function listOrder(ids, table, records, mode) {
	const first = ids.filter(id => {
		const record = findRecord(records, id);
		if (record.completed !== 1) {
			return false;
		}
		return mode === LIST_MODE.ALL || (hasReward(table.get(id)) && record.rewarded === 0);
	});
	first.sort((a, b) => findRecord(records, a).completedAt - findRecord(records, b).completedAt);
	const rest = ids.filter(id => findRecord(records, id).completed === 0);
	return first.concat(rest);
}

/**
 * The last two completed, latest first
 *
 * @param {object} records
 * @return {Array<number>} up to two ids
 */
export function latestCompleted(records) {
	const completed = Object.keys(records || {})
		.map(Number)
		.sort((a, b) => a - b)
		.filter(id => findRecord(records, id).completed === 1);
	let first = 0;
	let second = 0;
	let bestValue = -1;
	let secondValue = -1;
	completed.forEach(id => {
		const value = findRecord(records, id).completedAt;
		if (bestValue < value) {
			secondValue = bestValue;
			bestValue = value;
			second = first;
			first = id;
		} else if (secondValue < value) {
			secondValue = value;
			second = id;
		}
	});
	return [first, second].filter(id => id > 0);
}

/**
 * The client's "%4d.%2d.%2d" completion date
 */
export function completionDate(completedAt) {
	const date = new Date(completedAt * 1000);
	const pad = (value, width) => String(value).padStart(width, ' ');
	return `${pad(date.getFullYear(), 4)}.${pad(date.getMonth() + 1, 2)}.${pad(date.getDate(), 2)}`;
}

/**
 * Toggle / refresh the tracked achievement: the lines a
 * tracked achievement shows, cut at 40 characters
 *
 * @param {object} info
 * @param {object} record - findRecord
 * @return {Array<{text: string, completed: boolean}>}
 */
export function trackedObjectives(info, record) {
	return info.rewards.map((reward, index) => {
		const progressIndex = Number.isInteger(reward.progressIndex) ? reward.progressIndex : index;
		const value = record.objectives[progressIndex] || 0;
		if (info.progressMode === PROGRESS.COUNT) {
			const count = `(${value}/${reward.targetCount})`;
			const text =
				reward.text.length + count.length > 40
					? `- ${reward.text.substring(0, 40 - count.length)}...${count}`
					: `- ${reward.text} ${count}`;
			return { text, completed: value === reward.targetCount };
		}
		const text = reward.text.length > 40 ? `- ${reward.text.substring(0, 40)}...` : `- ${reward.text}`;
		return { text, completed: value > 0 };
	});
}

/**
 * The (group, sub) a click at y picks; a group row gives sub -1
 *
 * @param {number} y
 * @param {number} selectedGroup
 * @param {number} subCount - the selected group's subs
 * @param {number} scrollPos - the first sub shown
 * @return {{group: number, sub: number}|null}
 */
export function hitTestTab(y, selectedGroup, subCount, scrollPos) {
	if (y < 0) {
		return null;
	}
	const top = (selectedGroup + 1) * TAB.GROUP_HEIGHT;
	const extent = Math.min(subCount, TAB.VISIBLE_SUBS) * TAB.SUB_HEIGHT;
	if (y < top) {
		return { group: Math.trunc(y / TAB.GROUP_HEIGHT), sub: -1 };
	}
	if (y > top && y < extent + top) {
		return { group: selectedGroup, sub: Math.trunc((y - top) / TAB.SUB_HEIGHT) + scrollPos };
	}
	return { group: Math.trunc((y - extent) / TAB.GROUP_HEIGHT), sub: -1 };
}
