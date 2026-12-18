import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('DB/DBManager.js', () => ({ default: { getMessage: id => `MSG${id}` } }));

const PACKET = (await import('Network/PacketStructure.js')).default;
const BinaryReader = (await import('Utils/BinaryReader.js')).default;
const {
	ACHIEVEMENT_TABS,
	AchievementTable,
	LIST_MODE,
	achievementInfo,
	completionDate,
	findRecord,
	hasReward,
	hitTestTab,
	latestCompleted,
	listOrder,
	trackedObjectives
} = await import('UI/Components/Achievement/AchievementData.js');
const Tracking = await import('UI/Components/Achievement/AchievementTracking.js');
const { achThumbLength, achThumbOffset, achScrollPart, attachSwipeScroll, ACH_SCROLL_PART } = await import(
	'UI/Components/Achievement/AchScrollBar.js'
);

// achievement_tbl rows as achievement_list.lub has them
const ROWS = {
	120001: {
		title: 'Acquire the first aura!',
		group: 'goal_aura',
		UI_Type: 0,
		score: 50,
		major: 1,
		minor: 0,
		content: { summary: 'Achieve Base Level 99!', details: 'Reach base level 99.' },
		resource: { 1: { text: 'Base Level 99' } },
		reward: { item: 6758, buff: 0, title: 1001 }
	},
	120002: {
		title: 'Master Job level!',
		group: 'goal_level',
		UI_Type: 1,
		score: 30,
		major: 1,
		minor: 0,
		content: { summary: 'Achieve Job Level 50!', details: '' },
		resource: { 1: { text: 'Job level', count: 50, shortcut: 120001 } },
		reward: {}
	},
	120100: {
		title: 'Official Adventurer',
		group: 'goal_job',
		UI_Type: 0,
		score: 10,
		major: 1,
		minor: 1,
		content: { summary: 'Job change to first class.', details: '' },
		resource: { 1: { text: 'First class' }, 2: { text: 'Second step' } },
		reward: { item: 501 }
	},
	200001: {
		title: 'Feat one',
		group: 'goal_feat',
		UI_Type: 0,
		score: 5,
		major: 6,
		minor: 0,
		content: { summary: '', details: '' },
		resource: {},
		reward: {}
	}
};

const record = (completed, completedAt = 0, reward = 0, objective = []) => ({
	completed,
	completed_at: completedAt,
	reward,
	objective: [...objective, ...Array(10 - objective.length).fill(0)]
});

describe('achievementInfo', () => {
	it('reads a row as the client inserts it', () => {
		const info = achievementInfo(120002, ROWS[120002]);
		expect(info).toMatchObject({
			id: 120002,
			title: 'Master Job level!',
			points: 30,
			progressMode: 1,
			iconName: 'goal_level',
			group: 1,
			sub: 0
		});
		expect(info.rewards).toEqual([{ text: 'Job level', targetCount: 50, conditionId: 120001, progressIndex: 0 }]);
		// no shortcut is -1, no count 0
		expect(achievementInfo(120001, ROWS[120001]).rewards).toEqual([
			{ text: 'Base Level 99', targetCount: 0, conditionId: -1, progressIndex: 0 }
		]);
	});

	it('has a reward when it gives an item, a buff or a title', () => {
		expect(hasReward(achievementInfo(120001, ROWS[120001]))).toBe(true);
		expect(hasReward(achievementInfo(120002, ROWS[120002]))).toBe(false);
	});

	it('preserves progressIndex across malformed entries and defaults standalone resources to 0', () => {
		const info = achievementInfo(1, {
			UI_Type: 1,
			resource: [false, { text: 'Defeat 5 Porings', count: 5 }]
		});
		expect(info.rewards).toEqual([
			{ text: 'Defeat 5 Porings', targetCount: 5, conditionId: -1, progressIndex: 1 }
		]);

		const mixedKeys = {
			10: { text: 'Tenth' },
			2: { text: 'Second' },
			'01': { text: 'First', shortcut: null },
			extra: 'ignored',
			'': { text: 'Empty key' },
			3: undefined,
			4: null
		};
		expect(achievementInfo(2, { resource: mixedKeys }).rewards).toEqual([
			{ text: 'First', targetCount: 0, conditionId: -1, progressIndex: 0 },
			{ text: 'Second', targetCount: 0, conditionId: -1, progressIndex: 1 },
			{ text: 'Tenth', targetCount: 0, conditionId: -1, progressIndex: 4 }
		]);

		const flat = { text: 'Direct objective', count: 5, shortcut: 120001 };
		expect(achievementInfo(3, { resource: flat }).rewards).toEqual([
			{ text: 'Direct objective', targetCount: 5, conditionId: 120001, progressIndex: 0 }
		]);

		expect(achievementInfo(4, null).rewards).toEqual([]);
		expect(achievementInfo(5, { resource: 'invalid' }).rewards).toEqual([]);
	});
});

describe('AchievementTable', () => {
	const table = new AchievementTable(ROWS);
	const records = { 120001: record(1, 200), 120100: record(1, 100, 1) };

	it('lists a tab in id order, a whole group with sub -1', () => {
		expect(table.groupAchievements(1, 0)).toEqual([120001, 120002]);
		expect(table.groupAchievements(1, -1)).toEqual([120001, 120002, 120100]);
		expect(table.groupAchievements(2, -1)).toEqual([]);
	});

	it('draws a sub without achievements as an empty list', () => {
		expect(table.groupAchievements(1, 2)).toEqual([]);
		expect(table.achievementCount(1, 2)).toBe(0);
		expect(table.completedCount(1, 2, records)).toBe(0);
	});

	it('counts the summary tab over every achievement', () => {
		expect(table.achievementCount(0, -1)).toBe(4);
		expect(table.achievementCount(1, -1)).toBe(3);
		expect(table.achievementCount(1, 1)).toBe(1);
		expect(table.completedCount(0, -1, records)).toBe(2);
		expect(table.completedCount(1, 0, records)).toBe(1);
	});

	it('finds the tab of an achievement', () => {
		expect(table.findTab(120100)).toEqual({ group: 1, sub: 1 });
		expect(table.findTab(1)).toBe(null);
	});

	it('puts the completed ones first, by completion time', () => {
		expect(listOrder([120001, 120002, 120100], table, records, LIST_MODE.ALL)).toEqual([120100, 120001, 120002]);
	});

	it('with Incomplete, only completed ones with a reward to claim come first', () => {
		// 120100's reward is claimed: it is left out
		expect(listOrder([120001, 120002, 120100], table, records, LIST_MODE.INCOMPLETE)).toEqual([120001, 120002]);
	});
});

describe('findRecord', () => {
	it('is empty for an achievement the player has no record of', () => {
		expect(findRecord({}, 5)).toEqual({ completed: 0, objectives: Array(10).fill(0), completedAt: 0, rewarded: 0 });
	});
});

describe('latestCompleted', () => {
	it('gives the last two completed, latest first', () => {
		const records = { 1: record(1, 50), 2: record(1, 300), 3: record(0), 4: record(1, 100) };
		expect(latestCompleted(records)).toEqual([2, 4]);
		expect(latestCompleted({ 1: record(1, 50) })).toEqual([1]);
		expect(latestCompleted({})).toEqual([]);
	});

	it('puts the lower id first when two were completed at the same time', () => {
		expect(latestCompleted({ 7: record(1, 100), 8: record(1, 100) })).toEqual([7, 8]);
	});
});

describe('completionDate', () => {
	it('is "%4d.%2d.%2d"', () => {
		const at = new Date(2026, 11, 4, 12).getTime() / 1000;
		expect(completionDate(at)).toBe('2026.12. 4');
	});
});

describe('trackedObjectives', () => {
	it('cuts a check objective at 40 characters', () => {
		const info = achievementInfo(1, { ...ROWS[120001], resource: { 1: { text: 'x'.repeat(45) }, 2: { text: 'y' } } });
		const lines = trackedObjectives(info, findRecord({ 1: record(0, 0, 0, [0, 1]) }, 1));
		expect(lines).toEqual([
			{ text: `- ${'x'.repeat(40)}...`, completed: false },
			{ text: '- y', completed: true }
		]);
	});

	it('adds the count to a count objective, done only at the target', () => {
		const info = achievementInfo(120002, ROWS[120002]);
		expect(trackedObjectives(info, findRecord({ 120002: record(0, 0, 0, [12]) }, 120002))).toEqual([
			{ text: '- Job level (12/50)', completed: false }
		]);
		expect(trackedObjectives(info, findRecord({ 120002: record(1, 0, 0, [50]) }, 120002))[0].completed).toBe(true);
		const long = achievementInfo(3, {
			...ROWS[120002],
			resource: { 1: { text: 'z'.repeat(40), count: 5 } }
		});
		// "(0/5)" is 5 characters: 35 of the text are kept
		expect(trackedObjectives(long, findRecord({}, 3))[0].text).toBe(`- ${'z'.repeat(35)}...(0/5)`);
	});

	it('reads progress from progressIndex when an earlier objective is malformed', () => {
		const info = achievementInfo(4, {
			...ROWS[120002],
			UI_Type: 1,
			resource: [false, { text: 'Defeat 5 Porings', count: 5 }]
		});
		expect(trackedObjectives(info, findRecord({ 4: record(0, 0, 0, [0, 5]) }, 4))).toEqual([
			{ text: '- Defeat 5 Porings (5/5)', completed: true }
		]);
	});
});

describe('tracking', () => {
	const table = new AchievementTable(ROWS);
	beforeEach(() => Tracking.clearTracked());

	it('follows up to three achievements', () => {
		expect(Tracking.toggleTracked(120001, table, {})).toBe('added');
		expect(Tracking.toggleTracked(120002, table, {})).toBe('added');
		expect(Tracking.toggleTracked(120100, table, {})).toBe('added');
		expect(Tracking.toggleTracked(200001, table, {})).toBe('full');
		expect(Tracking.trackedAchievements().map(entry => entry.id)).toEqual([120001, 120002, 120100]);
		expect(Tracking.toggleTracked(120002, table, {})).toBe('removed');
		expect(Tracking.isTracked(120002)).toBe(false);
	});

	it('starts collapsed and refreshes after an update', () => {
		Tracking.toggleTracked(120002, table, {});
		const [entry] = Tracking.trackedAchievements();
		expect(entry).toMatchObject({ id: 120002, completed: 0, title: 'Master Job level!', expanded: false });
		Tracking.toggleExpanded(120002);
		expect(entry.expanded).toBe(true);
		Tracking.refreshTracked(120002, table, { 120002: record(1, 10, 0, [50]) });
		expect(entry.completed).toBe(1);
		expect(entry.objectives).toEqual([{ text: '- Job level (50/50)', completed: true }]);
	});

	it('is emptied at a new login', () => {
		Tracking.toggleTracked(120001, table, {});
		Tracking.clearTracked();
		expect(Tracking.hasTracked()).toBe(false);
	});
});

describe('hitTestTab', () => {
	it('picks a group above the selected one and its subs below it', () => {
		// General (1) selected: its three subs sit from y 80 to 158
		expect(hitTestTab(10, 1, 3, 0)).toEqual({ group: 0, sub: -1 });
		expect(hitTestTab(60, 1, 3, 0)).toEqual({ group: 1, sub: -1 });
		expect(hitTestTab(81, 1, 3, 0)).toEqual({ group: 1, sub: 0 });
		expect(hitTestTab(140, 1, 3, 0)).toEqual({ group: 1, sub: 2 });
		expect(hitTestTab(170, 1, 3, 0)).toEqual({ group: 2, sub: -1 });
	});

	it('adds the scroll to a sub', () => {
		// Adventure (2) has six subs, three shown
		expect(hitTestTab(121, 2, 6, 3)).toEqual({ group: 2, sub: 3 });
	});

	it('knows the seven tabs and their subs', () => {
		expect(ACHIEVEMENT_TABS.map(tab => tab.subs.length)).toEqual([0, 3, 6, 2, 2, 3, 0]);
	});
});

describe('AchScrollBar', () => {
	const range = { maximum: 10, visible: 5, total: 15 };

	it('sizes and places the thumb as UIScrollBar does', () => {
		// (405 - 22) * 5 / 15
		expect(achThumbLength(405, range)).toBe(127);
		expect(achThumbOffset(405, range, 0)).toBe(0);
		expect(achThumbOffset(405, range, 10)).toBe(405 - 22 - 127);
	});

	it('tells the parts apart', () => {
		expect(achScrollPart(405, range, 0, 5)).toBe(ACH_SCROLL_PART.UP);
		expect(achScrollPart(405, range, 0, 20)).toBe(ACH_SCROLL_PART.THUMB);
		expect(achScrollPart(405, range, 0, 300)).toBe(ACH_SCROLL_PART.DOWN_PAGE);
		expect(achScrollPart(405, range, 0, 400)).toBe(ACH_SCROLL_PART.DOWN);
		expect(achScrollPart(405, range, 10, 20)).toBe(ACH_SCROLL_PART.UP_PAGE);
		expect(achScrollPart(405, { maximum: 0, visible: 5, total: 3 }, 0, 20)).toBe(-1);
	});

	const touchTarget = (closest = null) => {
		const listeners = {};
		return {
			listeners,
			closest: () => closest,
			addEventListener: (type, fn) => (listeners[type] = fn),
			removeEventListener: (type, fn) => listeners[type] === fn && delete listeners[type]
		};
	};
	const touch = (y, target) => ({ target, touches: [{ clientY: y }], preventDefault() {} });

	it('scrolls a row per row height a finger swipes, on the touched element', () => {
		const list = touchTarget();
		const icon = touchTarget();
		const moved = [];
		attachSwipeScroll(list, 81, rows => moved.push(rows));
		list.listeners.touchstart(touch(300, icon));
		// the icon may be gone from the page by now: its own events still count
		icon.listeners.touchmove(touch(250, icon));
		icon.listeners.touchmove(touch(200, icon));
		icon.listeners.touchmove(touch(400, icon));
		icon.listeners.touchend();
		expect(icon.listeners.touchmove).toBe(undefined);
		// 100 px up: one row down; then 200 px down: two rows up (19 - 200 = -181)
		expect(moved).toEqual([1, -2]);
	});

	it('leaves a touch on a scroll bar to the thumb', () => {
		const list = touchTarget();
		const bar = touchTarget({});
		const moved = [];
		attachSwipeScroll(list, 81, rows => moved.push(rows));
		list.listeners.touchstart(touch(300, bar));
		expect(bar.listeners.touchmove).toBe(undefined);
		expect(moved).toEqual([]);
	});
});

describe('achievement table version', () => {
	it('changes when the table is loaded or cleared in place', async () => {
		const { createSystemDatabase, mergeAchievements, resetSystemData } = await import('DB/System/SystemDatabase.js');
		const { SystemDatabase } = createSystemDatabase({}, () => 0);
		const start = SystemDatabase.getAchievementTableVersion();
		mergeAchievements({ 1: { title: 'a' } });
		const loaded = SystemDatabase.getAchievementTableVersion();
		resetSystemData();
		mergeAchievements({ 2: { title: 'b' } });
		expect(loaded).not.toBe(start);
		expect(SystemDatabase.getAchievementTableVersion()).not.toBe(loaded);
		expect(Object.keys(SystemDatabase.getAchievementTable())).toEqual(['2']);
	});
});

describe('ZC_ACH_UPDATE', () => {
	it('keeps every objective in its place, zeros included', () => {
		const buffer = new ArrayBuffer(64);
		const view = new DataView(buffer);
		view.setUint32(0, 860, true);
		view.setUint16(4, 8, true);
		view.setUint32(6, 132, true);
		view.setUint32(10, 214, true);
		view.setUint32(14, 120100, true);
		view.setUint8(18, 0);
		view.setUint32(19, 0, true);
		view.setUint32(23, 1, true);
		view.setUint32(59, 0, true);
		view.setUint8(63, 0);
		const pkt = new PACKET.ZC.ACH_UPDATE(new BinaryReader(buffer), 64);
		expect(pkt.ach_list[0].objective).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
		expect(pkt).toMatchObject({ total_points: 860, rank: 8, current_rank_points: 132, next_rank_points: 214 });
	});
});
