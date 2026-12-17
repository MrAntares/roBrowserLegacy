import { describe, it, expect } from 'vitest';
import {
	TARGET,
	SEARCH,
	MSI,
	fitToSquare,
	mapCellToView,
	routeViewCells,
	routeDotPosition,
	buildNaviInfos,
	searchStates,
	buildNodePaths,
	selectNodePath,
	routeGroupRows,
	pathRows,
	mobGrade,
	targetLines,
	previewMapBox,
	routeTexts,
	fitSpriteFrame,
	ROUTE_RESULT,
	MAP_ONLY_CELL,
	naviCommand,
	naviCommandTarget,
	isMapCentreRequest,
	sameMapRouteResult,
	arrivalCell,
	isAtCell
} from 'UI/Components/Navigation/NavigationWindowModel.js';

const messages = {
	[MSI.DESTINATION]: 'Destination',
	[MSI.NUM1]: 'Very Many',
	[MSI.NUM1 + 1]: 'Many',
	[MSI.NUM1 + 2]: 'Normal',
	[MSI.NUM1 + 3]: 'Few',
	[MSI.NUM1 + 4]: 'Very Few',
	[MSI.PROPERTY1 + 2]: 'Fire %d',
	[MSI.PROPERTY0]: 'Neutral %d',
	[MSI.RACE1 + 3]: 'Insect',
	[MSI.RACE0]: 'Formless',
	[MSI.SCALE1]: 'Small',
	[MSI.BOSS]: 'Boss'
};
const getMessage = id => messages[id] || String(id);

// Navi_Map, Navi_Npc and Navi_Mob rows in the client's column order
const maps = [
	['prontera', 'Prontera', 5001, 312, 392],
	['prt_fild08', 'Prontera Field', 5001, 400, 400],
	['prt_in', 'Prontera Inn', 5002, 200, 200],
	['aldebaran', 'Al De Baran', 5001, 280, 280]
];
const npcs = [
	['prontera', 10001, 101, 117, 'Kafra Employee', 'kafra', 146, 89],
	['aldebaran', 10002, 101, 117, 'Kafra Employee', 'kafra', 140, 132],
	['prt_in', 10003, 101, 50, 'Kafra Inn Guide', '', 10, 20]
];
const mobs = [['prt_fild08', 20001, 300, 1002 | (70 << 16), 'Poring', 'PORING', 1, (3 << 16) | 0x100 | 4]];

const infos = buildNaviInfos(maps, npcs, mobs, (name, title) => title);

describe('Navigation route view', () => {
	it('fits a map in a square on its long side (FitToSquare)', () => {
		const fit = fitToSquare(312, 392, 126);
		expect(fit.scale).toBeCloseTo(126 / 392, 6);
		expect(fit.offsetX).toBe(12);
		expect(fit.offsetY).toBe(0);
		expect(fitToSquare(400, 200, 126).offsetY).toBe(31);
	});

	it('puts a cell in the square with y down (MapCellToView)', () => {
		expect(mapCellToView(0, 0, 100, 100, 100)).toEqual({ x: 0, y: 100 });
		expect(mapCellToView(50, 25, 100, 100, 266)).toEqual({ x: 133, y: 199 });
	});

	it('keeps each 126 grid cell of the route once (BuildRoute)', () => {
		const path = [
			{ x: 10, y: 10 },
			{ x: 11, y: 10 },
			{ x: 12, y: 10 },
			{ x: 100, y: 10 }
		];
		const cells = routeViewCells(path, 400, 400);
		expect(cells).toEqual([
			{ x: 3, y: 122 },
			{ x: 31, y: 122 }
		]);
		expect(routeDotPosition(cells[0])).toEqual({ x: 9, y: 299 });
	});
});

describe('Navigation search', () => {
	it('finds every word, skips indoor maps, and sorts by name, last first', () => {
		const states = searchStates(infos, 'kafra employee');
		expect(states.map(state => [state.type, state.object.info.name])).toEqual([
			[TARGET.NPC, 'prontera'],
			[TARGET.NPC, 'aldebaran']
		]);
		expect(searchStates(infos, 'kafra').map(state => state.name)).toEqual([
			'Kafra Inn Guide',
			'Kafra Employee',
			'Kafra Employee'
		]);
		expect(searchStates(infos, 'inn').some(state => state.type === TARGET.MAP)).toBe(false);
	});

	it("adds a map's monsters after the map (SearchMap)", () => {
		const states = searchStates(infos, 'prontera field');
		expect(states.map(state => [state.type, state.name, state.cellX])).toEqual([
			[TARGET.MAP, 'prt_fild08', 0],
			[TARGET.MOB, 'Poring', -1000]
		]);
	});

	it('groups maps first, then the same npc or mob by name (BuildNodePaths)', () => {
		const states = searchStates(infos, 'pr');
		const paths = buildNodePaths(states, SEARCH.ALL);
		const rows = routeGroupRows(paths, states);
		expect(rows[0]).toEqual({ icon: TARGET.MAP, text: '[2]prt_fild08' });
		expect(rows.map(row => row.text)).toContain('[1]prontera');
		expect(buildNodePaths(states, SEARCH.NPC).length).toBe(0);
	});

	it("lists a map's monsters under the map only, not under the Mob filter", () => {
		const states = searchStates(infos, 'prontera field');
		expect(buildNodePaths(states, SEARCH.MOB)).toEqual([]);
		const all = buildNodePaths(states, SEARCH.ALL);
		expect(all.length).toBe(1);
		expect(all[0].map(index => states[index].name)).toEqual(['prt_fild08', 'Poring']);
		// a monster found by its own name is still listed
		const poring = searchStates(infos, 'poring');
		expect(buildNodePaths(poring, SEARCH.MOB).length).toBe(1);
	});

	it('puts the group named as the search first (SelectNodePath)', () => {
		const states = searchStates(infos, 'a');
		const paths = selectNodePath(buildNodePaths(states, SEARCH.NPC), states, 'Kafra Employee');
		expect(states[paths[0][0]].name).toBe('Kafra Employee');
		expect(pathRows(paths[0], states, getMessage).map(row => row.text)).toEqual([
			'prontera [146,89]',
			'aldebaran [140,132]'
		]);
	});

	it('grades how many monsters spawn', () => {
		const grade = count => mobGrade({ index: 1002 | (count << 16) }, getMessage);
		expect(grade(100)).toBe(' (Very Many)');
		expect(grade(70)).toBe(' (Many)');
		expect(grade(20)).toBe(' (Normal)');
		expect(grade(5)).toBe(' (Few)');
		expect(grade(4)).toBe(' (Very Few)');
		expect(grade(0)).toBe('');
	});
});

describe('Navigation target text', () => {
	it("wraps the name every 11 characters and adds a monster's details", () => {
		const mob = infos.find(info => info.name === 'prt_fild08').mobs[0];
		mob.name = 'Poring Of The Field';
		mob.type = 301;
		const lines = targetLines({ type: TARGET.MOB, object: mob }, getMessage);
		expect(lines.map(line => [line.x, line.y, line.text])).toEqual([
			[141, 46, '[Poring Of '],
			[141, 60, 'The Field]'],
			[142, 77, 'Lv. 1'],
			[142, 93, 'Fire 0'],
			[142, 109, 'Insect'],
			[142, 125, 'Small'],
			[142, 149, 'Boss']
		]);
		mob.name = 'Poring';
		mob.type = 300;
	});

	it('puts the map picture beside an npc, larger for a map', () => {
		expect(previewMapBox({ type: TARGET.NPC })).toEqual({ x: 227, y: 120, size: 40 });
		expect(previewMapBox({ type: TARGET.MAP })).toEqual({ x: 155, y: 60, size: 100 });
	});

	it('writes the route texts of CNavigationManager', () => {
		const texts = routeTexts({
			node: { map: 'prontera', x: 150, y: 30 },
			target: { map: 'prt_fild08', x: 170, y: 375 },
			title: name => name.toUpperCase(),
			getMessage
		});
		expect(texts).toEqual({
			destinationTitle: 'PRONTERA',
			destinationText: 'prontera 150 30',
			routeText: '[Destination] -> prt_fild08 170 375',
			selectedNodeText: 'prontera 150 30...',
			subDestinationText: '>.prt_fild08 170 375'
		});
		const mapOnly = routeTexts({ target: { map: 'aldebaran', x: 0, y: 0 }, title: n => n, getMessage });
		expect(mapOnly.routeText).toBe('[Destination] aldebaran');
		expect(mapOnly.subDestinationText).toBe('>.aldebaran');
	});
});

describe('Navigation sprite fitting (FitSpriteFrame)', () => {
	it('centres a sprite that fits', () => {
		// 40x80 sprite, origin at its bottom centre
		expect(fitSpriteFrame({ left: -20, top: -80, right: 20, bottom: 0 }, 116, 116)).toEqual({
			x: 58,
			y: 98,
			scale: 1
		});
	});

	it('scales a tall sprite down to the box and centres it across', () => {
		const fit = fitSpriteFrame({ left: -30, top: -232, right: 30, bottom: 0 }, 116, 116);
		expect(fit.scale).toBeCloseTo(0.5, 6);
		expect(fit).toMatchObject({ x: 15 + 43, y: 116 });
	});
});

describe('Navigation /navi command and Share', () => {
	it('shares a map or a monster as the map only, as the client shares one', () => {
		expect(naviCommand({ map: 'izlude', x: 128, y: 114, mapOnly: true })).toBe('/navi izlude 1000 1000');
		expect(naviCommand({ map: 'prontera', x: 150, y: 30 })).toBe('/navi prontera 150 30');
	});

	it('reads a shared map back as a map-only guide, which ends on the map', () => {
		const [, map, x, y] = naviCommand({ map: 'izlude', x: 128, y: 114, mapOnly: true }).split(' ');
		expect(map).toBe('izlude');
		expect(naviCommandTarget(Number(x), Number(y))).toEqual({ x: MAP_ONLY_CELL, y: MAP_ONLY_CELL, mapOnly: true });
	});

	it('keeps -1 -1 as the map centre and a cell as that cell', () => {
		expect(naviCommandTarget(-1, -1)).toEqual({ x: -1, y: -1, mapOnly: false });
		expect(naviCommandTarget(150, 30)).toEqual({ x: 150, y: 30, mapOnly: false });
		expect(naviCommandTarget(0, 0)).toEqual({ x: 0, y: 0, mapOnly: false });
	});

	it('refuses other negative cells', () => {
		expect(naviCommandTarget(-1, 5)).toBeNull();
		expect(naviCommandTarget(5, -2)).toBeNull();
	});

	it('takes only -1 -1 for the centre, so it is not checked as a cell', () => {
		expect(isMapCentreRequest(-1, -1)).toBe(true);
		expect(isMapCentreRequest(-1, 0)).toBe(false);
		expect(isMapCentreRequest(0, 0)).toBe(false);
	});
});

describe('Navigation result on the player map', () => {
	it('fails when the path finder finds no walk', () => {
		expect(sameMapRouteResult([], false)).toBe(ROUTE_RESULT.FAIL_ROUTE);
		expect(sameMapRouteResult(null, true)).toBe(ROUTE_RESULT.FAIL_ROUTE);
	});

	it('succeeds once there is a walk', () => {
		const path = [{ x: 1, y: 1 }];
		expect(sameMapRouteResult(path, false)).toBe(ROUTE_RESULT.SAME_TARGET);
		expect(sameMapRouteResult(path, true)).toBe(ROUTE_RESULT.NPC_TO_MAP_SUCCESS);
	});
});

describe('Navigation arrival', () => {
	it('arrives at a cell guide its cell', () => {
		expect(arrivalCell({ x: 150, y: 30 })).toEqual({ x: 150, y: 30 });
	});

	it('arrives at a centre guide the centre cell found on the map, not at -1 -1', () => {
		expect(arrivalCell({ x: -1, y: -1 })).toBeNull();
		const target = { x: -1, y: -1, centreCell: { x: 100, y: 100 } };
		expect(isAtCell({ x: 100, y: 101 }, arrivalCell(target))).toBe(true);
		expect(isAtCell({ x: -1, y: -1 }, arrivalCell(target))).toBe(false);
	});

	it('takes the cell and its neighbours as there', () => {
		expect(isAtCell({ x: 9, y: 11 }, { x: 10, y: 10 })).toBe(true);
		expect(isAtCell({ x: 8, y: 10 }, { x: 10, y: 10 })).toBe(false);
		expect(isAtCell({ x: 0, y: 0 }, null)).toBe(false);
	});
});
