/**
 * DB/Map/ViewPointTable.js
 *
 * The client's per-map camera (`data\viewpointtable.txt`, CSession::LoadMapViewParameters): for a listed map the
 * camera's distance, yaw and pitch are held to the map's own ranges and set to its own values on entry.
 *
 * A record is the map name and nine values, each closed by '#':
 * range (min distance), scope (distance span over it), range_IN (distance on entry),
 * rotationFrom, rotationTo, rotation_IN (yaw), altitudeFrom (highest pitch), altitudeTo (lowest), altitude_IN.
 */
import Client from 'Core/Client.js';

/**
 * @type {Map<string, number[]>} values by map name, as written (`ecl_hub01.rsw`)
 */
const table = new Map();

/**
 * Read the table as the client does: a line's text up to its first '#' is the name, and each later '#' closes
 * one value; the ninth commits the record. Values go through atof and a 16-bit integer.
 *
 * @param {string} text
 * @returns {Map<string, number[]>}
 */
export function parse(text) {
	const out = new Map();
	let name = '';
	let values = [];
	let start = 0;
	for (let cursor = 0; cursor < text.length; ++cursor) {
		const c = text[cursor];
		if (c === '\n' || c === '\r') {
			start = cursor + 1;
			continue;
		}
		if (c !== '#') {
			continue;
		}
		const piece = text.slice(start, cursor);
		if (!name) {
			name = piece;
		} else {
			values.push(toInt16(atof(piece)));
			if (values.length === 9) {
				out.set(name, values);
				name = '';
				values = [];
			}
		}
		start = cursor + 1;
	}
	return out;
}

// atof: leading space, then the longest number there is (0 when none)
function atof(text) {
	const match = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(text);
	return match ? parseFloat(match[0]) : 0;
}

function toInt16(value) {
	return ((Math.trunc(value) + 0x8000) & 0xffff) - 0x8000;
}

/**
 * The key the client looks a map up by (CSession::GetMapViewParameters): an instance copy `xxxx1@name` loses the
 * three characters four before its '@'
 *
 * @param {string} mapname `prontera.rsw` or `prontera.gat`
 * @returns {string}
 */
export function key(mapname) {
	let name = String(mapname).replace(/\.gat$/i, '.rsw');
	const at = name.lastIndexOf('@');
	if (at >= 4) {
		name = name.slice(0, at - 4) + name.slice(at - 1);
	}
	return name;
}

/**
 * @param {string} mapname
 * @returns {{minDistance: number, maxDistance: number, distance: number, minYaw: number, maxYaw: number,
 *   yaw: number, maxPitch: number, minPitch: number, pitch: number}|null} the map's camera, in the client's units
 */
export function get(mapname) {
	const v = table.get(key(mapname));
	if (!v) {
		return null;
	}
	return {
		minDistance: v[0],
		maxDistance: v[0] + v[1],
		distance: v[2],
		minYaw: v[3],
		maxYaw: v[4],
		yaw: v[5],
		maxPitch: v[6],
		minPitch: v[7],
		pitch: v[8]
	};
}

/**
 * Load the table
 *
 * @returns {Promise<boolean>}
 */
export function load() {
	// the client empties it first: a server without the file keeps no other server's maps
	table.clear();
	return new Promise(resolve => {
		Client.loadFile(
			'data/viewpointtable.txt',
			data => {
				const text =
					typeof data === 'string'
						? data
						: new TextDecoder('euc-kr').decode(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
				for (const [name, values] of parse(text)) {
					table.set(name, values);
				}
				resolve(true);
			},
			() => resolve(false)
		);
	});
}

export default { parse, key, get, load };
