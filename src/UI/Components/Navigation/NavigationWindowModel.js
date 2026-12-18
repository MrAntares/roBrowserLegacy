/**
 * UI/Components/Navigation/NavigationWindowModel.js
 *
 * What the navigation window (UINavigationV4Wnd) shows, apart from the DOM:
 * the search and its grouped lists (CNaviData::Search, CNavigationManager::
 * BuildNodePaths, UINavigationV4Wnd::FillRouteGroups / SelectRoute), the
 * selected target's lines (BuildTargetRouteLines), the texts above and below
 * the map (DestinationTitle, DestinationText, RouteText, SelectedNodeText,
 * SubDestinationText) and the map projection (FitToSquare, BuildRoute,
 * MapCellToView).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/** NAVIGATION_TARGET_*: also the list icon (1 map, 2 npc, 3 mob) */
export const TARGET = {
	CELL: 0,
	MAP: 1,
	NPC: 2,
	MOB: 3
};

/** NAVIGATION_SEARCH_*: the combo's order (All, Map, NPC, Mob) */
export const SEARCH = {
	ALL: 0,
	MAP: 1,
	NPC: 2,
	MOB: 3
};

/** NAVIGATION_OBJECT_BOSS_MOB: Navi_Mob's type column for a boss */
export const BOSS_MOB_TYPE = 301;

export const MSI = {
	NAVI: 2221,
	BOSS: 2230,
	GOEXIT: 2239,
	ALL: 2206,
	MAP: 2207,
	NPC: 2208,
	MOB: 2209,
	PROPERTY1: 2263, // water ... PROPERTY9 2271 undead, PROPERTY0 2272 neutral
	PROPERTY0: 2272,
	SCALE1: 2273, // 2274 medium, 2275 large
	RACE1: 2276, // undead ... RACE9 2284 dragon, RACE0 2285 formless
	RACE0: 2285,
	NUM1: 2449, // NUM1..NUM5: how many spawn, most first
	SEARCH_01: 3207,
	SEARCH_02: 3210,
	DESTINATION: 3585
};

/** NAVIGATION_RESULT_*: the MSI_NAVIGATION_* line ShowRouteResult prints */
export const ROUTE_RESULT = {
	FAIL_TARGET: 2297,
	FAIL_ROUTE: 2298,
	MAP_TO_MAP_SUCCESS: 2309,
	NPC_TO_MAP_SUCCESS: 2310,
	MOB_TO_MAP_SUCCESS: 2311,
	ROUTE_SUCCESS: 2308,
	SAME_TARGET: 2313,
	HERE: 2314
};

/**
 * The cell a navigation link gives for "the map, no cell": InsertNavigationLink
 * turns a missing cell into 1000, and SetDestinationMap reads x == 1000 as the map
 */
export const MAP_ONLY_CELL = 1000;

/** The cell grid the route is fitted into (BuildRoute: 126) and its scale to the 266px map */
export const ROUTE_GRID = 126;
export const ROUTE_SCALE = 2.078125;
export const MAP_X = 3;
export const MAP_Y = 46;
export const MAP_SIZE = 266;

/**
 * FitToSquare: the scale and offsets that fit a width x height map in a
 * square of `size`, centred on its short side.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} size
 * @return {{scale: number, offsetX: number, offsetY: number}}
 */
export function fitToSquare(width, height, size) {
	const f = Math.fround;
	let scale;
	let offsetX = 0;
	let offsetY = 0;
	if (width > height) {
		scale = f(size / width);
		offsetY = Math.trunc(f(f((width - height) * 0.5) * scale));
	} else if (width < height) {
		scale = f(size / height);
		offsetX = Math.trunc(f(f((height - width) * 0.5) * scale));
	} else {
		scale = f(size / width);
	}
	return { scale, offsetX, offsetY };
}

/**
 * MapCellToView: a map cell in a square of `size` (y down).
 *
 * @return {{x: number, y: number}}
 */
export function mapCellToView(cellX, cellY, width, height, size) {
	const f = Math.fround;
	const { scale, offsetX, offsetY } = fitToSquare(width, height, size);
	return {
		x: Math.trunc(f(f(cellX * scale) + offsetX)),
		y: Math.trunc(f(size) - f(f(cellY * scale) + offsetY))
	};
}

/**
 * BuildRoute: the route's cells in the 126 grid, each once, in route order.
 *
 * @param {Array<{x:number,y:number}>} path
 * @param {number} width
 * @param {number} height
 * @return {Array<{x:number,y:number}>}
 */
export function routeViewCells(path, width, height) {
	const cells = [];
	if (!path || !path.length || !(width > 0) || !(height > 0)) {
		return cells;
	}
	const seen = new Set();
	for (const point of path) {
		const cell = mapCellToView(point.x, point.y, width, height, ROUTE_GRID);
		const key = cell.x + ',' + cell.y;
		if (!seen.has(key)) {
			seen.add(key);
			cells.push(cell);
		}
	}
	return cells;
}

/**
 * Paint: where a route cell's 2x2 dot goes in the window.
 *
 * @return {{x: number, y: number}}
 */
export function routeDotPosition(cell) {
	const f = Math.fround;
	return {
		x: Math.trunc(f(f(cell.x * ROUTE_SCALE) + 3)),
		y: Math.trunc(f(f(cell.y * ROUTE_SCALE) + 46))
	};
}

/**
 * Case-blind "contains" for every keyword (StrStrIW).
 */
function matchesAll(text, keywords) {
	const lower = String(text || '').toLowerCase();
	return keywords.every(keyword => lower.indexOf(keyword) !== -1);
}

/**
 * CNaviData::Search's tokens: the query cut at spaces.
 *
 * @param {string} query
 * @return {string[]}
 */
export function searchKeywords(query) {
	return String(query || '')
		.split(' ')
		.filter(Boolean)
		.map(token => token.toLowerCase());
}

/**
 * Index the Navi_* rows by map, in the order the client loads them
 * (CNavigationManager::LoadScript: one CNaviInfo per Navi_Map row, then its
 * mobs and npcs in table order).
 *
 * Navi_Map: [name, title, type, width, height]
 * Navi_Npc: [map, id, type, sprite, name, title, x, y]
 * Navi_Mob: [map, id, type, sprite | count << 16, name, title, level, attributes]
 *
 * @param {Array} maps
 * @param {Array} npcs
 * @param {Array} mobs
 * @param {function(string): string} [titleOf] the map's title when the row has none readable
 * @return {Array<Object>} infos
 */
export function buildNaviInfos(maps, npcs, mobs, titleOf) {
	const infos = [];
	const byName = new Map();
	for (const row of maps || []) {
		if (!row || !row[0]) continue;
		const name = String(row[0])
			.replace(/\.gat$/i, '')
			.toLowerCase();
		if (byName.has(name)) continue;
		const info = {
			name,
			title: titleOf ? titleOf(name, row[1]) : String(row[1] || name),
			type: Number(row[2]) || 0,
			width: Number(row[3]) || 0,
			height: Number(row[4]) || 0,
			npcs: [],
			mobs: []
		};
		byName.set(name, info);
		infos.push(info);
	}
	const objectOf = (row, list, kind) => {
		if (!row || !row[0]) return;
		const info = byName.get(
			String(row[0])
				.replace(/\.gat$/i, '')
				.toLowerCase()
		);
		if (!info) return;
		const index = Number(row[3]) || 0;
		const object = {
			kind,
			id: row[1],
			type: Number(row[2]) || 0,
			index,
			name: String(row[4] || ''),
			title: String(row[5] || ''),
			x: Number(row[6]) || 0,
			y: Number(row[7]) || 0,
			info
		};
		info[list].push(object);
	};
	for (const row of npcs || []) objectOf(row, 'npcs', TARGET.NPC);
	for (const row of mobs || []) objectOf(row, 'mobs', TARGET.MOB);
	return infos;
}

/**
 * CNavi_Object::GetFlag for a mob: how many spawn (the high 16 bits).
 */
export function mobCount(mob) {
	return (mob.index >>> 16) & 0xffff;
}

/**
 * CNavi_Object::GetIndex for a mob: its sprite's job id (the low 16 bits).
 */
export function mobJob(mob) {
	return mob.index & 0xffff;
}

/**
 * CNaviInfo::IsSearchable: indoor maps ("_in") are left out, but gl_in01.
 */
export function isSearchableMap(name) {
	return name === 'gl_in01' || name.indexOf('_in') === -1;
}

/**
 * CNaviData::Search over every map, with CNaviInfo::Search:
 * SearchMap (the map, then all its mobs as map monsters with cell -1000),
 * SearchMobs and SearchNpcs (by name). Sorted by name, last first
 * (std::sort with std::greater: strcmp).
 *
 * @param {Array<Object>} infos from buildNaviInfos
 * @param {string} query
 * @return {Array<Object>} states: {type, name, object, cellX, cellY}
 */
export function searchStates(infos, query) {
	const keywords = searchKeywords(query);
	const states = [];
	if (!keywords.length) {
		return states;
	}
	for (const info of infos) {
		// SearchMap
		if (isSearchableMap(info.name) && matchesAll(info.name + ' ' + info.title + ' ', keywords)) {
			states.push({ type: TARGET.MAP, name: info.name, object: info, cellX: 0, cellY: 0 });
			for (const mob of info.mobs) {
				states.push({ type: TARGET.MOB, name: mob.name, object: mob, cellX: -1000, cellY: -1000 });
			}
		}
		for (const mob of info.mobs) {
			if (matchesAll(mob.name, keywords)) {
				states.push({ type: TARGET.MOB, name: mob.name, object: mob, cellX: mob.x, cellY: mob.y });
			}
		}
		for (const npc of info.npcs) {
			if (matchesAll(npc.name, keywords)) {
				states.push({ type: TARGET.NPC, name: npc.name, object: npc, cellX: npc.x, cellY: npc.y });
			}
		}
	}
	// Stable here; the client's std::sort may order equal names otherwise.
	return states
		.map((state, order) => ({ state, order }))
		.sort((a, b) => compareBytes(b.state.name, a.state.name) || a.order - b.order)
		.map(entry => entry.state);
}

function compareBytes(a, b) {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * CNavigationManager::FindNodePath: the group a state joins: a map's monster
 * joins its map; an npc or mob joins the first group of the same type and name.
 */
function findNodePath(paths, states, index) {
	const target = states[index];
	if (target.type === TARGET.MAP || target.type === TARGET.CELL) {
		return -1;
	}
	for (let i = 0; i < paths.length; i++) {
		const first = states[paths[i][0]];
		if (target.type === TARGET.MOB && target.cellX === -1000 && target.cellY === -1000) {
			if (first.type !== TARGET.MAP) {
				continue;
			}
			if (first.object.name === target.object.info.name) {
				return i;
			}
		}
		if (first.type === target.type && first.object.name === target.object.name) {
			return i;
		}
	}
	return -1;
}

/**
 * CNavigationManager::BuildNodePaths: maps first, one group each (All/Map),
 * then the other states of the chosen type, grouped.
 *
 * @param {Array<Object>} states
 * @param {number} searchType SEARCH.*
 * @return {Array<Array<number>>}
 */
export function buildNodePaths(states, searchType) {
	const paths = [];
	if (searchType === SEARCH.ALL || searchType === SEARCH.MAP) {
		states.forEach((state, index) => {
			if (state.type === TARGET.MAP) {
				paths.push([index]);
			}
		});
	}
	states.forEach((state, index) => {
		if (searchType !== SEARCH.ALL && state.type !== searchType) {
			return;
		}
		if (state.type === TARGET.MAP) {
			return;
		}
		const path = findNodePath(paths, states, index);
		// A monster listed only because its map matched belongs under that map.
		// With no map group (the Mob filter) the client lists it alone, though
		// its name matches nothing searched; it is left out here.
		if (path === -1 && state.type === TARGET.MOB && state.cellX === -1000 && state.cellY === -1000) {
			return;
		}
		if (path === -1) {
			paths.push([index]);
		} else {
			paths[path].push(index);
		}
	});
	return paths;
}

/**
 * CNavigationManager::SelectNodePath: the group named exactly as the search
 * goes first.
 */
export function selectNodePath(paths, states, query) {
	if (!query || paths.length < 2) {
		return paths;
	}
	const index = paths.findIndex(path => states[path[0]].name === query);
	if (index > 0) {
		const first = paths[0];
		paths[0] = paths[index];
		paths[index] = first;
	}
	return paths;
}

/**
 * UINavigationV4Wnd::ObjectName
 */
function objectName(state) {
	return state.object ? state.object.name : '';
}

/**
 * MobName / ObjectLabel's spawn grade: " (<NUM1..5>)" by how many spawn.
 *
 * @param {Object} mob
 * @param {function(number): string} getMessage
 * @return {string}
 */
export function mobGrade(mob, getMessage) {
	const count = mobCount(mob);
	if (count <= 0) {
		return '';
	}
	let message = MSI.NUM1 + 4;
	if (count > 99) {
		message = MSI.NUM1;
	} else if (count > 49) {
		message = MSI.NUM1 + 1;
	} else if (count >= 20) {
		message = MSI.NUM1 + 2;
	} else if (count >= 5) {
		message = MSI.NUM1 + 3;
	}
	return ' (' + getMessage(message) + ')';
}

/**
 * FillRouteGroups: the left list, "[count]name", and the summary label.
 *
 * @return {Array<{icon: number, text: string}>}
 */
export function routeGroupRows(paths, states) {
	return paths.map(path => {
		const state = states[path[0]];
		return { icon: state.type, text: '[' + path.length + ']' + objectName(state) };
	});
}

/**
 * SelectRoute: the right list, one row per state of the chosen group.
 *
 * @return {Array<{icon: number, text: string}>}
 */
export function pathRows(path, states, getMessage) {
	return (path || []).map(index => {
		const state = states[index];
		let text;
		if (state.cellX === -1000 && state.cellY === -1000) {
			text = state.object.name + mobGrade(state.object, getMessage);
		} else if (state.type === TARGET.NPC) {
			text = state.object.info.name + ' [' + state.object.x + ',' + state.object.y + ']';
		} else if (state.type === TARGET.MOB) {
			text = state.object.info.name + mobGrade(state.object, getMessage);
		} else {
			text = state.object.title;
		}
		return { icon: state.type, text };
	});
}

/**
 * AddWrappedRouteLines: "[text]" cut every 11 characters, a line every 14px.
 */
function wrappedLines(x, y, text) {
	const bracketed = '[' + text;
	const chars = Array.from(bracketed);
	const lines = [];
	const count = Math.floor(chars.length / 12);
	for (let i = 0; i <= count; i++) {
		lines.push({ x, y: y + 14 * i, text: chars.slice(11 * i, Math.min(chars.length, 11 * (i + 1))).join('') });
	}
	lines[lines.length - 1].text += ']';
	return lines;
}

/** Navi_Mob attributes' element (CNavi_Object cell y >> 16 % 10) to its message */
const ELEMENT_MESSAGE = {
	1: MSI.PROPERTY1, // water
	2: MSI.PROPERTY1 + 1, // earth
	3: MSI.PROPERTY1 + 2, // fire
	4: MSI.PROPERTY1 + 3, // wind
	5: MSI.PROPERTY1 + 4, // poison
	6: MSI.PROPERTY1 + 5, // holy
	7: MSI.PROPERTY1 + 6, // dark
	8: MSI.PROPERTY1 + 7, // ghost
	9: MSI.PROPERTY1 + 8 // undead
};

/** race (attributes & 0xff) to its message */
const RACE_MESSAGE = {
	1: MSI.RACE1, // undead
	2: MSI.RACE1 + 1, // brute
	3: MSI.RACE1 + 2, // plant
	4: MSI.RACE1 + 3, // insect
	5: MSI.RACE1 + 4, // fish
	6: MSI.RACE1 + 5, // demon
	7: MSI.RACE1 + 6, // demi-human
	8: MSI.RACE1 + 7, // angel
	9: MSI.RACE1 + 8 // dragon
};

/**
 * A mob's element and its level, race and size, and "boss" for a boss
 * (CNavigationManager::GetMobInfo's attributes: element << 16, size << 8, race)
 *
 * @param {Object} mob - a Navi_Mob object
 * @param {function(number): string} getMessage
 * @return {Array<{text: string, boss?: boolean}>}
 */
export function mobAttributeLines(mob, getMessage) {
	const attributes = mob.y;
	const property = (attributes >>> 16) & 0xff;
	const element = property % 10;
	const lines = [
		{ text: formatNumber(getMessage(ELEMENT_MESSAGE[element] || MSI.PROPERTY0), Math.floor(property / 20)) },
		{ text: getMessage(RACE_MESSAGE[attributes & 0xff] || MSI.RACE0) }
	];
	const size = attributes & 0xff00;
	lines.push({ text: getMessage(size === 0x100 ? MSI.SCALE1 : size === 0x200 ? MSI.SCALE1 + 1 : MSI.SCALE1 + 2) });
	if (mob.type === BOSS_MOB_TYPE) {
		lines.push({ text: getMessage(MSI.BOSS), boss: true });
	}
	return lines;
}

/**
 * BuildTargetRouteLines: the selected target's text beside its picture.
 *
 * @param {Object} state
 * @param {function(number): string} getMessage
 * @return {Array<{x: number, y: number, text: string}>}
 */
export function targetLines(state, getMessage) {
	if (!state || !state.object) {
		return [];
	}
	if (state.type === TARGET.MAP) {
		return wrappedLines(141, 46, state.object.title);
	}
	if (state.type === TARGET.NPC) {
		const lines = wrappedLines(141, 46, state.object.name);
		lines.push({ x: 142, y: 149, text: '( ' + state.object.x + ' ' + state.object.y + ' )' });
		return lines;
	}
	if (state.type === TARGET.MOB) {
		const mob = state.object;
		const lines = wrappedLines(141, 46, mob.name);
		lines.push({ x: 142, y: 77, text: 'Lv. ' + mob.x });

		const [property, race, size, boss] = mobAttributeLines(mob, getMessage);
		lines.push({ x: 142, y: 93, text: property.text });
		lines.push({ x: 142, y: 109, text: race.text });
		lines.push({ x: 142, y: 125, text: size.text });
		if (boss) {
			lines.push({ x: 142, y: 149, text: boss.text, boss: true });
		}
		return lines;
	}
	if (state.type === TARGET.CELL) {
		const lines = wrappedLines(141, 46, state.object.name);
		lines.push({ x: 142, y: 149, text: '( ' + state.cellX + ' ' + state.cellY + ' )' });
		return lines;
	}
	return [];
}

/**
 * sprintf with one %d.
 */
export function formatNumber(format, value) {
	return String(format || '').replace(/%d/, String(value));
}

/**
 * Where the selected target's map picture goes, and its size (Paint):
 * 100px at (155,60), or 40px at (227,120) under an npc's or mob's sprite.
 */
export function previewMapBox(state) {
	if (state && (state.type === TARGET.NPC || state.type === TARGET.MOB)) {
		return { x: 0xe3, y: 0x78, size: 0x28 };
	}
	return { x: 0x9b, y: 0x3c, size: 0x64 };
}

/**
 * The route's texts (CNavigationManager): `node` is the route's next link on
 * this map ({map, x, y}) or null when the target is on this map; `target` is
 * the final target ({map, x, y}); x <= 0 means the map only.
 *
 * @param {{node: Object, target: Object, title: function(string): string, getMessage: function(number): string}} route
 * @return {{destinationTitle: string, destinationText: string, routeText: string, selectedNodeText: string, subDestinationText: string}}
 */
export function routeTexts(route) {
	const { node, target, title, getMessage } = route;
	if (!target || !target.map) {
		return {
			destinationTitle: '',
			destinationText: '',
			routeText: '',
			selectedNodeText: '',
			subDestinationText: ''
		};
	}
	const shown = node || target;
	const cellText = (where, separator) => where.map + separator + where.x + ' ' + where.y;
	const hasCell = target.x > 0;
	return {
		destinationTitle: title(shown.map),
		destinationText: cellText(shown, ' '),
		routeText: hasCell
			? '[' + getMessage(MSI.DESTINATION) + '] -> ' + cellText(target, ' ')
			: '[' + getMessage(MSI.DESTINATION) + '] ' + target.map,
		selectedNodeText: cellText(shown, ' ') + '...',
		subDestinationText: hasCell ? '>.' + cellText(target, ' ') : '>.' + target.map
	};
}

/**
 * FitSpriteFrame: given the ink box of frame 0 against the sprite origin
 * ({left, top, right, bottom}), where the sprite's origin goes in the box, and the scale
 */
export function fitSpriteFrame(box, width, height) {
	const f = Math.fround;
	const originX = -box.left;
	const originY = -box.top;
	const spanX = Math.abs(box.left - box.right);
	const spanY = Math.abs(box.top - box.bottom);
	let horizontal = true;
	let fit;
	if (spanX < spanY) {
		horizontal = false;
		fit = height < spanY ? f(height / spanY) : 1;
	} else {
		fit = width < spanX ? f(width / spanX) : 1;
	}
	if (fit === 1) {
		return {
			x: originX - Math.trunc(f((width - spanX) * -0.5)),
			y: originY - Math.trunc(f((height - spanY) * -0.5)),
			scale: 1
		};
	}
	let x = Math.trunc(f(originX * fit));
	let y = Math.trunc(f(originY * fit));
	if (horizontal) {
		y -= Math.trunc(f(f(height - f(spanY * fit)) * -0.5));
	} else {
		x += Math.trunc(f(f(width - f(spanX * fit)) * 0.5));
	}
	return { x, y, scale: fit };
}

/**
 * Share: the /navi command for the shown entry. A map or a monster has no cell:
 * it is shared as the client shares one (MAP_ONLY_CELL), so the guide it starts
 * ends on the map as Find's does.
 *
 * @param {{map: string, x: number, y: number, mapOnly?: boolean}} destination
 * @return {string}
 */
export function naviCommand(destination) {
	if (destination.mapOnly) {
		return `/navi ${destination.map} ${MAP_ONLY_CELL} ${MAP_ONLY_CELL}`;
	}
	return `/navi ${destination.map} ${destination.x} ${destination.y}`;
}

/**
 * /navi map x y: what it guides to. x MAP_ONLY_CELL is the map only (as a
 * navigation link's), -1 -1 the map's centre, any other cell that cell; a
 * negative cell is refused (null).
 *
 * @param {number} x
 * @param {number} y
 * @return {?{x: number, y: number, mapOnly: boolean}}
 */
export function naviCommandTarget(x, y) {
	if (x === MAP_ONLY_CELL) {
		return { x, y, mapOnly: true };
	}
	if (isMapCentreRequest(x, y) || (x >= 0 && y >= 0)) {
		return { x, y, mapOnly: false };
	}
	return null;
}

/**
 * /navi map -1 -1: the map's centre, not a cell to check
 *
 * @param {number} x
 * @param {number} y
 * @return {boolean}
 */
export function isMapCentreRequest(x, y) {
	return x === -1 && y === -1;
}

/**
 * A guide on the player's map, once its walk is known (RequestRoute's BuildRoute,
 * then RouteFromPlayer): no walk is NAVIGATION_RESULT_FAIL_ROUTE
 *
 * @param {?Array} path - the walk the path finder returned
 * @param {boolean} isNpc
 * @return {number} ROUTE_RESULT.*
 */
export function sameMapRouteResult(path, isNpc) {
	if (!path || !path.length) {
		return ROUTE_RESULT.FAIL_ROUTE;
	}
	return isNpc ? ROUTE_RESULT.NPC_TO_MAP_SUCCESS : ROUTE_RESULT.SAME_TARGET;
}

/**
 * The cell a guide arrives at: /navi map -1 -1 arrives at the centre cell found
 * on the map once it is loaded (none before)
 *
 * @param {{x: number, y: number, centreCell?: {x: number, y: number}}} target
 * @return {?{x: number, y: number}}
 */
export function arrivalCell(target) {
	if (isMapCentreRequest(target.x, target.y)) {
		return target.centreCell || null;
	}
	return { x: target.x, y: target.y };
}

/**
 * Whether a cell is the arrival cell or next to it (the client's
 * NAVIGATION_RESULT_HERE test)
 *
 * @param {{x: number, y: number}} position
 * @param {?{x: number, y: number}} cell
 * @return {boolean}
 */
export function isAtCell(position, cell) {
	return !!cell && Math.abs(position.x - cell.x) <= 1 && Math.abs(position.y - cell.y) <= 1;
}
