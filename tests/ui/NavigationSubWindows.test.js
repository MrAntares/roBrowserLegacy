import { describe, it, expect } from 'vitest';

const {
	HELP_MESSAGES,
	helpLines,
	wrapRichText,
	routeRows,
	roadIconSlotAt,
	roadIconMarker,
	roadIconPosition,
	routeListPosition
} = await import('UI/Components/Navigation/NavigationSubWindows.js');

// The English msgstringtable lines the help window shows
const MESSAGES = {
	2241: '------------------- Instruction --------------------',
	2242: '1) /Navigation or /navi',
	2243: "ex) /navi prontera 100 100 -> /navi 'MAPNAME', 100, 100",
	2244: '2) /Navigation2 or /navi2 ',
	2245: 'ex) /navi2 prontera 100 111',
	2246: '-> MAPNAME location (100 90), Scroll | Zeny | Plane (1: Enable or 0: Disable)',
	2247: '-> /navi2 goes with the case with location coordinates. They must be no less than 3 characters ',
	2248: '3) $$all Output all the items (Can take a while...) ',
	2249: '4) $$lv30 monsters are placed in the output ',
	2250: '5) $$lv20~30 monsters in that level range are placed in the output ',
	2251: '-------------------  Description  --------------------',
	2252: '1) One can search for monsters, npcs, maps, or all at once',
	2253: '2) You can press the search button to get results. It will out put the results depending on what rule you choose',
	2254: "ex) Drop down box -> Select 'Npc', then type in the box 'Kafra'. Results will now be displayed",
	2255: '3) When you select an item from a list, information about it are displayed.',
	2256: '-> When button is clicked, it will point you towards your destination if available',
	3216: '4. Select Service project, Contains use of zeny and airship',
	3217: '5. [<-]ID : navigation mode<->swap search mode',
	3218: 'Share mode -> use it when searching'
};

const route = points => ({ active: true, endMap: points[points.length - 1].map, points });

describe('Navigation help', () => {
	it('adds the messages of UINavigationHelpWnd::OnCreate in its order', () => {
		expect(HELP_MESSAGES.filter(id => id !== null)).toEqual([
			2241, 2242, 2243, 2244, 2245, 2246, 2247, 2248, 2249, 2250, 2251, 2252, 2253, 2254, 2255, 2256, 3216, 3217,
			3218
		]);
	});

	it('wraps the lines as Ragexe 2026-02-19 shows them', () => {
		const lines = helpLines(id => MESSAGES[id]).map(line => line.trimEnd());
		expect(lines).toHaveLength(45);
		expect(lines.slice(0, 9)).toEqual([
			'------------------- Instruction',
			'--------------------',
			'',
			'1) /Navigation or /navi',
			"ex) /navi prontera 100 100 -> /navi 'MAPNAME',",
			'100, 100',
			'2) /Navigation2 or /navi2',
			'',
			'ex) /navi2 prontera 100 111'
		]);
		expect(lines.slice(9, 17)).toEqual([
			'-> MAPNAME location (100 90), Scroll | Zeny |',
			'Plane (1: Enable or 0: Disable)',
			'-> /navi2 goes with the case with location',
			'coordinates. They must be no less than 3',
			'characters',
			'',
			'3) $$all Output all the items (Can take a',
			'while...)'
		]);
		expect(lines.slice(29, 34)).toEqual([
			'2) You can press the search button to get',
			'results. It will out put the results depending',
			'on what rule you choose',
			"ex) Drop down box -> Select 'Npc', then type in",
			"the box 'Kafra'. Results will now be displayed"
		]);
		expect(lines.slice(40)).toEqual([
			'4. Select Service project, Contains use of zeny',
			'and airship',
			'',
			'5. [<-]ID : navigation mode<->swap search mode',
			'Share mode -> use it when searching'
		]);
	});

	it('keeps the spaces before a cut on the line', () => {
		expect(wrapRichText('aaaa bbbb cccc', 8)).toEqual(['aaaa ', 'bbbb ', 'cccc']);
	});

	it('cuts a word longer than the line where the line ends', () => {
		expect(wrapRichText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
	});

	it('moves a bracketed group that would reach the end to the next line', () => {
		expect(wrapRichText('one two [three four]', 14)).toEqual(['one two ', '[three four]']);
	});
});

describe('Navigation route list', () => {
	it('lists each link as "map (x y)" and the destination last', () => {
		const rows = routeRows(
			route([
				{ map: 'prontera', x: 156, y: 22 },
				{ map: 'prt_fild08', x: 371, y: 212 },
				{ map: 'izlude', x: 128, y: 146 }
			])
		);
		expect(rows).toEqual([
			{ icon: 'start', text: 'prontera (156 22)' },
			{ icon: 'route', text: 'prt_fild08 (371 212)' },
			{ icon: 'target', text: 'izlude (128 146)' }
		]);
	});

	it('names the destination alone when it has no cell', () => {
		const rows = routeRows(
			route([
				{ map: 'prontera', x: 156, y: 22 },
				{ map: 'prt_fild08', x: -1, y: -1 }
			])
		);
		expect(rows[1]).toEqual({ icon: 'target', text: 'prt_fild08' });
	});

	it('names a map guide\'s destination alone, though it was drawn to the map\'s point', () => {
		const rows = routeRows({
			...route([
				{ map: 'prontera', x: 156, y: 22 },
				{ map: 'izlude', x: 128, y: 114 }
			]),
			mapOnly: true
		});
		expect(rows[1]).toEqual({ icon: 'target', text: 'izlude' });
	});

	it('has nothing to show without links to take', () => {
		expect(routeRows(null)).toEqual([]);
		expect(routeRows({ active: false, points: [{}, {}] })).toEqual([]);
		expect(routeRows(route([{ map: 'prontera', x: 150, y: 150 }]))).toEqual([]);
	});

	it('opens right of the navigation window, or left of it when the right has no room', () => {
		expect(routeListPosition({ left: 200, top: 200, width: 300 }, 1024, 768)).toEqual({ x: 500, y: 200 });
		expect(routeListPosition({ left: 752, top: 430, width: 272 }, 1024, 768)).toEqual({ x: 602, y: 430 });
		expect(routeListPosition({ left: 0, top: 600, width: 1000 }, 1024, 768)).toEqual({ x: 0, y: 430 });
	});
});

describe('Navigation road icons', () => {
	it('finds the slot under the pointer as OnLBtnUp does', () => {
		expect(roadIconSlotAt(11, 25)).toBe(1);
		expect(roadIconSlotAt(41, 55)).toBe(1);
		expect(roadIconSlotAt(119, 40)).toBe(4);
		expect(roadIconSlotAt(60, 75)).toBe(6);
		expect(roadIconSlotAt(149, 91)).toBe(8);
		expect(roadIconSlotAt(44, 40)).toBe(0);
		expect(roadIconSlotAt(20, 59)).toBe(0);
		expect(roadIconSlotAt(20, 10)).toBe(0);
	});

	it('frames a slot where OnCreate puts the selection bitmap', () => {
		expect(roadIconMarker(1)).toEqual({ x: 10, y: 24 });
		expect(roadIconMarker(4)).toEqual({ x: 118, y: 24 });
		expect(roadIconMarker(6)).toEqual({ x: 46, y: 60 });
	});

	it('opens over the bottom right of the navigation window', () => {
		// (x + 113, y + 211) on the client's 272x338 window
		expect(roadIconPosition({ left: 752, top: 430, width: 272, height: 338 })).toEqual({ x: 865, y: 641 });
	});
});
