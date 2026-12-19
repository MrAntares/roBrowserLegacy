/**
 * DB/Effects/MapSkyData.js
 *
 * The sky of each map from the client's lua (CMapSkyMgr, `Lua Files\MapSkyData\MapSkyData`):
 * background colour, background fog, stars, the new clouds (CCloud) and the old cloud effects.
 *
 * The file's functions are called once for every map it lists, in a lua engine of its own, and the
 * answers kept, so the map loader reads them without waiting on lua.
 */
import Client from 'Core/Client.js';
import WeatherTable from 'DB/Effects/WeatherEffect.js';
import { lua } from 'DB/Loaders/LuaRuntime.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';

/**
 * @type {Object<string, object>} sky by map name (`prontera.rsw`, lower case)
 */
const skies = {};

let loaded = false;

// GetCloudInfo's 17 answers, in order (CMapSkyMgr::CreateClouds)
const CLOUD_FIELDS = [
	'count',
	'range',
	'red',
	'green',
	'blue',
	'scaleBase',
	'scaleRange',
	'scaleAmplitude',
	'fadeInBase',
	'fadeInRange',
	'fadeInStep',
	'fadeOutBase',
	'fadeOutRange',
	'fadeOutStep',
	'height',
	'heightRange',
	'renderFlag'
];

// Lua that asks every function for every map, one line a map:
// name|exists|r,g,b|fog|star|cloud;cloud|old,old
const SERIALIZE_SKY_TABLE = `
	local lines = {}
	local function boolCheck(v) if v then return 1 end return 0 end
	local function call(fn, ...)
		if type(fn) ~= 'function' then return nil end
		local results = { pcall(fn, ...) }
		if not results[1] then return nil end
		return unpack(results, 2, 18)
	end
	if type(IsExistMapSkyData) ~= 'function' or type(GetBackgroundColor) ~= 'function' or type(IsBackGroundFog) ~= 'function' or type(IsDrawStar) ~= 'function' or type(GetCloudTypeNum) ~= 'function' or type(GetCloudInfo) ~= 'function' or type(GetOldCloudInfo) ~= 'function' or type(GetOldCloudTypeNum) ~= 'function' then
		error('mapskydata api missing')
	end
	for name in pairs(MapSkyData) do
		local exists = call(IsExistMapSkyData, name)
		local red, green, blue = call(GetBackgroundColor, name)
		local fog = call(IsBackGroundFog, name)
		local star = call(IsDrawStar, name)
		local clouds = {}
		for i = 1, (call(GetCloudTypeNum, name) or 0) do
			local cloudInfo = { call(GetCloudInfo, name, i) }
			for k = 1, 17 do
				if type(cloudInfo[k]) == 'boolean' then cloudInfo[k] = boolCheck(cloudInfo[k]) end
				cloudInfo[k] = tostring(cloudInfo[k] or 0)
			end
			clouds[#clouds + 1] = table.concat(cloudInfo, ',', 1, 17)
		end
		local old = {}
		for i = 1, (call(GetOldCloudTypeNum, name) or 0) do
			old[#old + 1] = tostring(call(GetOldCloudInfo, name, i) or -1)
		end
		lines[#lines + 1] = table.concat({ name, 1, tostring(red or 0) .. ',' .. tostring(green or 0) .. ',' .. tostring(blue or 0), boolCheck(fog), boolCheck(star), table.concat(clouds, ';'), table.concat(old, ',') }, '|')
	end
	return table.concat(lines, '\\n')
`;

function fetchFile(path) {
	return new Promise(resolve => {
		Client.loadFile(
			path,
			file => resolve(file instanceof ArrayBuffer ? new Uint8Array(file) : file),
			() => resolve(null)
		);
	});
}

/**
 * Read the dump made by the lua above
 *
 * @param {string} text
 * @returns {Object<string, object>}
 */
export function parseSkyData(text) {
	const result = {};

	for (const line of text.split('\n')) {
		if (!line) continue;

		const [name, exist, color, fog, star, clouds, old] = line.split('|');

		result[name.toLowerCase()] = {
			exists: exist === '1',
			backgroundColor: color.split(',').map(Number),
			backgroundFog: fog === '1',
			stars: star === '1',
			clouds: clouds
				? clouds.split(';').map(cloud => {
						const values = cloud.split(',').map(Number);
						const entry = {};
						CLOUD_FIELDS.forEach((field, i) => (entry[field] = values[i]));
						return entry;
					})
				: [],
			oldClouds: old
				? old
						.split(',')
						.map(Number)
						.filter(id => id !== -1)
				: []
		};
	}

	return result;
}

/**
 * JS translation of the .lub accessors (IsExistMapSkyData, GetBackgroundColor,
 * IsBackGroundFog, IsDrawStar, GetCloudTypeNum/GetCloudInfo,
 * GetOldCloudTypeNum/GetOldCloudInfo), reading a plain MapSkyData-shaped table.
 *
 * Used as fallback when mapskydata.lub is missing or fails to run — the built-in
 * table in WeatherEffect.js is the same data converted from the official file.
 *
 * Note: the official GetCloudInfo returns Alpha_Dec_Time_Extra in the
 * fadeInRange slot (kRO bug). Reading the table directly we use the correct
 * Alpha_Inc_Time_Extra, matching what SkySim consumes.
 *
 * @param {Object<string, object>} table
 * @returns {Object<string, object>} same shape as parseSkyData()
 */
function readSkyTable(table) {
	const out = {};
	for (const [name, data] of Object.entries(table)) {
		if (!data || typeof data !== 'object') {
			continue;
		}
		const bg = Array.isArray(data.BG_Color) ? data.BG_Color : [0, 0, 0];
		const clouds = (data.Cloud_Effect || []).map(c => ({
			count: Number(c.Num) || 0, // Num
			range: Number(c.CullDist) || 0, // CullDist
			red: Number(c.Color && c.Color[0]) || 0, // Color[1]
			green: Number(c.Color && c.Color[1]) || 0, // Color[2]
			blue: Number(c.Color && c.Color[2]) || 0, // Color[3]
			scaleBase: Number(c.Size) || 0, // Size
			scaleRange: Number(c.Size_Extra) || 0, // Size_Extra
			scaleAmplitude: Number(c.Expand_Rate) || 0, // Expand_Rate
			fadeInBase: Number(c.Alpha_Inc_Time) || 0, // Alpha_Inc_Time
			fadeInRange: Number(c.Alpha_Inc_Time_Extra) || 0, // Alpha_Inc_Time_Extra (ver nota)
			fadeInStep: Number(c.Alpha_Inc_Speed) || 0, // Alpha_Inc_Speed
			fadeOutBase: Number(c.Alpha_Dec_Time) || 0, // Alpha_Dec_Time
			fadeOutRange: Number(c.Alpha_Dec_Time_Extra) || 0, // Alpha_Dec_Time_Extra
			fadeOutStep: Number(c.Alpha_Dec_Speed) || 0, // Alpha_Dec_Speed
			height: Number(c.Height) || 0, // Height
			heightRange: Number(c.Height_Extra) || 0, // Height_Extra
			renderFlag: Number(c.Render_Flag) || 0 // Render_Flag (ausente no lub → 0)
		}));
		out[name.toLowerCase()] = {
			exists: true, // IsExistMapSkyData
			backgroundColor: bg.map(Number), // GetBackgroundColor
			backgroundFog: Boolean(data.BG_Fog), // IsBackGroundFog
			stars: Boolean(data.Star_Effect), // IsDrawStar
			clouds,
			oldClouds: (data.Old_Cloud_Effect || []) // GetOldCloudInfo
				.map(Number)
				.filter(id => !Number.isNaN(id))
		};
	}
	return out;
}

/**
 * Load the sky table
 *
 * @param {string} luaPath - DB.LUA_PATH
 */
export async function load(luaPath) {
	const path = luaPath + 'mapskydata/mapskydata.lub';
	const data = await fetchFile(path);
	if (!data) {
		// Fallback: built-in table converted from the official lub
		Object.assign(skies, readSkyTable(WeatherTable.sky));
		loaded = true;
		return true;
	}
	await ParsedTableCache.runSerializedForLuaVm(lua, async () => {
		lua.mountFile(path, data);
		try {
			await lua.doFile(path);
			let text = await lua.doString(SERIALIZE_SKY_TABLE);
			if (text instanceof Uint8Array) {
				text = new TextDecoder().decode(text);
			}
			Object.assign(skies, parseSkyData(String(text)));
			loaded = true;
		} catch (error) {
			console.warn('[MapSkyData] lua failed, using built-in table: ', error);
			Object.assign(skies, readSkyTable(WeatherTable.sky));
			loaded = true;
		} finally {
			try {
				lua.unmountFile(path);
			} catch (_err) {
				// Ignore cleanup errors
			}
		}
	});
	return loaded;
}

/**
 * The sky of a map, as CMapSkyMgr::Apply reads it
 *
 * @param {string} mapname - `prontera.rsw` or `prontera.gat`
 * @returns {object|null} null without the lua (roBrowser's own table is used instead); a map
 * the lua does not list gets `{ exists: false }`: a black background and nothing else
 */
export function get(mapname) {
	if (!loaded) {
		return null;
	}
	const key = String(mapname)
		.toLowerCase()
		.replace(/\.gat$/, '.rsw');
	return skies[key] || { exists: false };
}

/**
 * @returns {Array<string>} the maps the lua lists
 */
export function names() {
	return Object.keys(skies);
}

export default { load, get, parseSkyData, names };
