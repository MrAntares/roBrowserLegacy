/**
 * UI/Components/Navigation/NavigationSubWindows.js
 *
 * What the navigation's three side windows show, apart from the DOM:
 * the help text (UINavigationHelpWnd), the route list (UINavigationRuideWnd)
 * and the road icon choice (UINavigationroadiconWnd).
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

/**
 * The help window's messages, in the order UINavigationHelpWnd::OnCreate
 * adds them; null is the blank line it adds between groups.
 */
export const HELP_MESSAGES = [
	2241, // MSI_NAVIGATION_HELP1
	null,
	2242,
	2243,
	2244,
	null,
	2245,
	2246,
	2247,
	null,
	2248,
	null,
	2249,
	null,
	2250,
	null,
	2251,
	null,
	2252,
	null,
	2253,
	2254,
	null,
	2255,
	2256, // MSI_NAVIGATION_HELP16
	null,
	3216, // MSI_NAVIGATION_V4_HELP01
	null,
	3217,
	3218
];

/** UM_SETTEXT's width for the help lines: 0x30 characters */
export const HELP_WRAP_WIDTH = 48;

/**
 * WrapRichText for text without colour codes or item tags: cut a line once it
 * reaches `width` characters, after the last run of spaces (which stays on
 * the line), or where it is when the line has no space. A bracketed group
 * that would reach the limit goes to the next line whole.
 *
 * @param {string} text
 * @param {number} width
 * @return {string[]}
 */
export function wrapRichText(text, width) {
	const lines = [];
	const end = text.length;
	let begin = 0;
	let current = 0;
	let limit = width;
	let breakAt = 0;

	while (current < end) {
		current++;

		while (text[current] === ' ') {
			current++;
			breakAt = current;
		}

		while (text[current] === ']') {
			current++;
			breakAt = current;
		}

		if (text[current] === '[') {
			const close = text.indexOf(']', current);
			const extent = close - current + 1;
			if (close !== -1 && current + extent >= limit && extent < width) {
				limit = current;
			}
		}

		if (current >= limit || text[current] === '\n') {
			const newline = text[current] === '\n';
			const split = newline ? ++current : breakAt;
			breakAt = split;

			if (split > begin) {
				lines.push(text.slice(begin, newline ? split - 1 : split));
				begin = split;
			} else {
				lines.push(text.slice(begin, current));
				begin = current;
			}
			limit = begin + width;
		}
	}

	if (begin < current) {
		lines.push(text.slice(begin, current));
	}

	return lines;
}

/**
 * The help window's lines: each message wrapped, a blank line where the
 * client adds " ".
 *
 * @param {function(number): string} message
 * @return {string[]}
 */
export function helpLines(message) {
	const lines = [];
	HELP_MESSAGES.forEach(id => {
		if (id === null) {
			lines.push(' ');
			return;
		}
		lines.push(...wrapRichText(message(id) || '', HELP_WRAP_WIDTH));
	});
	return lines;
}

/** The route list's icons (UIListBox_NaviSearch::Paint: 100, 200, 300) */
export const ROUTE_ICONS = {
	start: 'navigation_interface3/icon_list_start.bmp',
	route: 'navigation_interface3/icon_list_riute.bmp',
	target: 'navigation_interface3/icon_list_target.bmp'
};

/**
 * The route list's rows, as UINavigationRuideWnd::RefreshRoute writes them:
 * every link of the route as "map (x y)", the first with the start icon,
 * then the destination, with its cell when it has one. A map (or a monster's map)
 * has none: its destination cell is -1 -1 (RouteToSavedTarget), whatever point
 * the route was drawn to (route.mapOnly).
 *
 * roBrowser's route (NavigationRouteState) lists the links to take, each on
 * the map it is on, and ends with the destination.
 *
 * @param {object} route - getNavigationRoute()
 * @return {Array<{icon: string, text: string}>}
 */
export function routeRows(route) {
	const points = route && route.active && Array.isArray(route.points) ? route.points : [];
	if (points.length < 2) {
		return [];
	}

	const rows = points.slice(0, -1).map((point, index) => ({
		icon: index === 0 ? 'start' : 'route',
		text: `${point.map} (${point.x} ${point.y})`
	}));

	const destination = points[points.length - 1];
	const name = route.endMap || destination.map;
	rows.push({
		icon: 'target',
		text: destination.x > 0 && !route.mapOnly ? `${name} (${destination.x} ${destination.y})` : name
	});

	return rows;
}

/** The road icon window's slots: four columns of 30x30 on two rows */
const SLOT_COLUMNS = [11, 47, 83, 119];
const SLOT_ROWS = [
	[25, 55],
	[63, 91]
];

/**
 * UINavigationroadiconWnd::OnLBtnUp: the slot (1-8) under a point of the
 * window, or 0
 *
 * @param {number} x
 * @param {number} y
 * @return {number}
 */
export function roadIconSlotAt(x, y) {
	for (let row = 0; row < SLOT_ROWS.length; row++) {
		const [top, bottom] = SLOT_ROWS[row];
		if (y < top || y > bottom) {
			continue;
		}
		for (let column = 0; column < SLOT_COLUMNS.length; column++) {
			if (x >= SLOT_COLUMNS[column] && x <= SLOT_COLUMNS[column] + 30) {
				return row * 4 + column + 1;
			}
		}
	}
	return 0;
}

/**
 * Where the road icon window puts its selection frame over a slot
 *
 * @param {number} slot - 1 to 8
 * @return {{x: number, y: number}}
 */
export function roadIconMarker(slot) {
	const column = slot > 4 ? slot - 4 : slot;
	return {
		x: slot >= 1 && slot <= 8 ? column * 36 - 26 : 0,
		y: slot < 5 ? 24 : 60
	};
}

/** The side windows' sizes (UIWindowMgr::MakeWindow) */
export const HELP_SIZE = { width: 310, height: 200 };
export const ROAD_ICON_SIZE = { width: 158, height: 102 };
export const ROUTE_LIST_SIZE = { width: 150, height: 338 };

/**
 * Where the route list opens: right of the navigation window, at its top.
 * The client leaves it there even off the screen; it goes on the left of
 * the navigation window when the right has no room.
 *
 * @param {{left: number, top: number, width: number}} navigation
 * @param {number} screenWidth
 * @param {number} screenHeight
 * @return {{x: number, y: number}}
 */
export function routeListPosition(navigation, screenWidth, screenHeight) {
	let x = navigation.left + navigation.width;
	if (x + ROUTE_LIST_SIZE.width > screenWidth) {
		x = navigation.left - ROUTE_LIST_SIZE.width;
	}
	return {
		x: Math.max(0, Math.min(x, screenWidth - ROUTE_LIST_SIZE.width)),
		y: Math.max(0, Math.min(navigation.top, screenHeight - ROUTE_LIST_SIZE.height))
	};
}

/**
 * Where the road icon window opens: over the navigation window's bottom
 * right corner, its right edge 1px in and its bottom over the button bar,
 * as (x + 113, y + 211) puts it on the client's 272x338 window.
 *
 * @param {{left: number, top: number, width: number, height: number}} navigation
 * @return {{x: number, y: number}}
 */
export function roadIconPosition(navigation) {
	return {
		x: navigation.left + navigation.width - 1 - ROAD_ICON_SIZE.width,
		y: navigation.top + navigation.height - 25 - ROAD_ICON_SIZE.height
	};
}
