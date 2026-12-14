/**
 * DB/Monsters/ShadowFactor.js
 *
 * An actor's shadow size as the client takes it from its lua (CSession::GetNpcLocationRadius,
 * CSession::InitNpcLocationRadius; `DataInfo\ShadowTable`, `DataInfo\NpcLocationRadius`):
 *
 * - GetNpcLocationRadius(job) not 0: the shadow is radius × 2 + 1 (the large NPCs);
 * - else ReqshadowFactor(job), asked once for every job under 32003 and kept when it is 0 or more;
 * - else 1.
 *
 * The riding job is the key while riding (CSession::GetRidingJob); roBrowser keeps it as the costume.
 * The lua runs in an engine of its own once, at load. Without it, roBrowser's own ShadowTable is used.
 */
import Client from 'Core/Client.js';
import ShadowTable from 'DB/Monsters/ShadowTable.js';

// NPCIdentity and JobIdentity define jobtbl, which the other two read
const FILES = [
	'datainfo/npcidentity.lub',
	'datainfo/jobidentity.lub',
	'datainfo/npclocationradius.lub',
	'datainfo/npclocationradius_f.lub',
	'datainfo/shadowtable.lub',
	'datainfo/shadowtable_f.lub'
];

// Lua asking both functions for every job: "job=factor,..." then "|job=radius,..."
const DUMP = `
local f, r = {}, {}
for j = 0, 32002 do
	local ok, v = pcall(ReqshadowFactor, j)
	if ok and type(v) == 'number' and v >= 0 then f[#f + 1] = j .. '=' .. tostring(v) end
	ok, v = pcall(GetNpcLocationRadius, j)
	if ok and type(v) == 'number' and v ~= 0 then r[#r + 1] = j .. '=' .. tostring(v) end
end
return table.concat(f, ',') .. '|' .. table.concat(r, ',')
`;

const factors = {};
const radii = {};
let loaded = false;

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

function parsePairs(text, out) {
	for (const pair of text.split(',')) {
		const at = pair.indexOf('=');
		if (at > 0) {
			out[+pair.slice(0, at)] = +pair.slice(at + 1);
		}
	}
}

/**
 * Read the dump made by the lua above
 *
 * @param {string} text
 * @returns {{factors: Object<number, number>, radii: Object<number, number>}}
 */
export function parseDump(text) {
	const [f = '', r = ''] = String(text).split('|');
	const out = { factors: {}, radii: {} };
	parsePairs(f, out.factors);
	parsePairs(r, out.radii);
	return out;
}

/**
 * Use a parsed dump (the lua's answers)
 *
 * @param {{factors: object, radii: object}} dump
 */
export function apply(dump) {
	Object.assign(factors, dump.factors);
	Object.assign(radii, dump.radii);
	loaded = true;
}

/**
 * Forget the last server's tables: back to the built-in ShadowTable
 */
export function reset() {
	for (const job in factors) {
		delete factors[job];
	}
	for (const job in radii) {
		delete radii[job];
	}
	loaded = false;
}

/**
 * Load the tables
 *
 * @param {string} luaPath - DB.LUA_PATH
 * @param {object} [vm] - lua engine, a new one by default
 */
export async function load(luaPath, vm) {
	reset();
	const files = await Promise.all(FILES.map(name => fetchFile(luaPath + name)));
	// the shadow table itself is needed; the radius files may be missing
	if (!files[4] || !files[5]) {
		return false;
	}
	vm = vm || (await createVm());
	const mounted = [];
	try {
		for (let i = 0; i < FILES.length; i++) {
			if (!files[i]) {
				continue;
			}
			const path = luaPath + FILES[i];
			vm.mountFile(path, files[i]);
			mounted.push(path);
			try {
				await vm.doFile(path);
			} catch (error) {
				console.warn('[ShadowFactor] ' + FILES[i], error);
			}
		}
		let text = await vm.doString(DUMP);
		if (text instanceof Uint8Array) {
			text = new TextDecoder().decode(text);
		}
		apply(parseDump(text));
	} catch (error) {
		console.warn('[ShadowFactor] ', error);
	} finally {
		mounted.forEach(path => vm.unmountFile(path));
	}
	return loaded;
}

/**
 * The shadow size of a job (CSession::GetNpcLocationRadius)
 *
 * @param {number} job - the riding job while riding
 * @returns {number}
 */
export function get(job) {
	if (!loaded) {
		return job in ShadowTable ? ShadowTable[job] : 1.0;
	}
	if (radii[job]) {
		return radii[job] * 2 + 1;
	}
	return job in factors ? factors[job] : 1.0;
}

export default { load, reset, get, parseDump, apply };
