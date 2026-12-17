import { describe, expect, it } from 'vitest';

const { createNavigationSystem, fillNaviTable, fillNaviData, NaviNpcTable, NaviDataTable } = await import(
	'DB/Map/NavigationSystem.js'
);

describe('navigation tables revision', () => {
	it('changes when a table is filled again with as many rows, so the search index is rebuilt', () => {
		const NavigationSystem = createNavigationSystem({});
		fillNaviTable(NaviNpcTable, [['prontera', 1, 1, 1, 'Old NPC', '', 150, 150]]);
		const first = NavigationSystem.getNaviTables();

		// another server's archive: the same number of rows, other contents
		fillNaviTable(NaviNpcTable, [['prontera', 1, 1, 1, 'New NPC', '', 160, 170]]);
		const second = NavigationSystem.getNaviTables();
		expect(second.npcs.length).toBe(first.npcs.length);
		expect(second.revision).not.toBe(first.revision);

		fillNaviData({ npc: {}, map: {}, mob: {}, link: {} });
		expect(NavigationSystem.getNaviTables().revision).not.toBe(second.revision);
		expect(NavigationSystem.getNaviTables().names).toBe(NaviDataTable);
	});
});
