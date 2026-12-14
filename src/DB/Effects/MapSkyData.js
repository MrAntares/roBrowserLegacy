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
const DUMP = `
local lines = {}
local function b(v) if v then return 1 end return 0 end
for name in pairs(MapSkyData) do
	local exists = IsExistMapSkyData(name)
	local r, g, bl = GetBackgroundColor(name)
	local fog = IsBackGroundFog(name)
	local star = IsDrawStar(name)
	local clouds = {}
	for i = 1, (GetCloudTypeNum(name) or 0) do
		local v = { GetCloudInfo(name, i) }
		for k = 1, 17 do
			if type(v[k]) == 'boolean' then v[k] = b(v[k]) end
			v[k] = tostring(v[k] or 0)
		end
		clouds[#clouds + 1] = table.concat(v, ',', 1, 17)
	end
	local old = {}
	for i = 1, (GetOldCloudTypeNum(name) or 0) do
		old[#old + 1] = tostring(GetOldCloudInfo(name, i) or -1)
	end
	lines[#lines + 1] = table.concat({ name, b(exists), tostring(r or 0) .. ',' .. tostring(g or 0) .. ',' .. tostring(bl or 0),
		b(fog), b(star), table.concat(clouds, ';'), table.concat(old, ',') }, '|')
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

async function createVm() {
	const wasmUrl = (await import('Vendors/liblua5.1.wasm?url')).default;
	const CLua = (await import('Vendors/wasmoon-lua5.1.js')).default;
	return CLua.Lua.create({ customWasmUri: wasmUrl });
}

/**
 * Read the dump made by the lua above
 *
 * @param {string} text
 * @returns {Object<string, object>}
 */
export function parseDump(text) {
	const out = {};
	for (const line of text.split('\n')) {
		if (!line) {
			continue;
		}
		const [name, exists, color, fog, star, clouds, old] = line.split('|');
		out[name.toLowerCase()] = {
			exists: exists === '1',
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
	return out;
}

/**
 * Load the sky table
 *
 * @param {string} luaPath - DB.LUA_PATH
 * @param {object} [vm] - lua engine, a new one by default
 */
export async function load(luaPath, vm) {
	const path = luaPath + 'mapskydata/mapskydata.lub';
	const data = await fetchFile(path);
	if (!data) {
		return false;
	}
	vm = vm || (await createVm());
	vm.mountFile(path, data);
	try {
		await vm.doFile(path);
		let text = await vm.doString(DUMP);
		if (text instanceof Uint8Array) {
			text = new TextDecoder().decode(text);
		}
		Object.assign(skies, parseDump(String(text)));
		loaded = true;
	} catch (error) {
		console.warn('[MapSkyData] ', error);
	} finally {
		vm.unmountFile(path);
	}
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

export default { load, get, parseDump, names };
