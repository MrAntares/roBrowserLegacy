/**
 * UI/Components/ProbabilityTable/ProbabilityTableLua.js
 *
 * The probability table's data: ProbabilityInfo/PackageItem.lub, whose main()
 * calls InsertPackage for every item of every package box
 * (CNeoPackageItemMgr::LoadScript), and SimpleCashShopScript.lub, whose
 * LoadItemSoldTbl() calls C_AddItemSold for the items sold for cash
 * (CPaidPackageItemMgr::LoadScript). The client runs both at start-up; they
 * are run here the first time an item's description is shown.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Client from 'Core/Client.js';
import DB from 'DB/DBManager.js';
import TextEncoding from 'Utils/CodepageManager.js';
import SelectPackageItemTable from 'DB/Items/SelectPackageItemTable.js';
import { buildPackages, paidItems, resolvePackageId } from './ProbabilityTableData.js';

const PACKAGE_FILE = 'ProbabilityInfo/PackageItem.lub';
const SOLD_FILE = 'ProbabilityInfo/SimpleCashShopScript.lub';

/** The calls, flattened in lua so the names keep their bytes: fields split by \2, calls by \1 */
const COLLECT = `
__calls = {}
function InsertPackage(packageId, groupId, itemId, name, probability)
	__calls[#__calls + 1] = table.concat({ math.floor(tonumber(packageId) or 0), math.floor(tonumber(groupId) or 0),
		math.floor(tonumber(itemId) or 0), math.floor(tonumber(probability) or 0), tostring(name) }, "\\2")
	return true, "good"
end
__sold = {}
function C_AddItemSold(itemId)
	__sold[#__sold + 1] = math.floor(tonumber(itemId) or 0)
end
`;

let _packages = new Map();
let _paid = new Set();
let _loading = null;
let _generation = -1; // DB.generation being read
let _dataGeneration = -1; // DB.generation _packages and _paid were read from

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
 * Run a file, then call its function
 *
 * @return {Promise<boolean>}
 */
async function runFile(vm, file, entry) {
	const path = DB.LUA_PATH + file;
	const data = await fetchFile(path);
	if (!data) {
		console.warn(`[ProbabilityTable] ${path} not found`);
		return false;
	}
	vm.mountFile(path, data);
	try {
		await vm.doFile(path);
		vm.doStringSync(`${entry}()`);
		return true;
	} catch (error) {
		console.warn(`[ProbabilityTable] ${path}: `, error);
		return false;
	} finally {
		vm.unmountFile(path);
	}
}

function text(value) {
	return value instanceof Uint8Array ? TextEncoding.decode(value) : String(value || '');
}

/**
 * GetPackageId: the iteminfo's PackageID, or 0
 *
 * @param {number} itemId
 * @return {number}
 */
function packageIdOf(itemId) {
	const info = DB.getItemInfo(itemId);
	return (info && Number(info.PackageID)) || 0;
}

/**
 * FindPackage
 *
 * @param {number} itemId
 * @return {?Map} the package's groups
 */
export function findPackage(itemId) {
	if (_dataGeneration !== DB.generation) {
		return null; // read from the previous server's client data
	}
	return _packages.get(resolvePackageId(itemId, packageIdOf)) || null;
}

/**
 * IsPaidItem: the help button is shown for it
 *
 * @param {number} itemId
 * @return {boolean}
 */
export function isPaidItem(itemId) {
	return _paid.has(itemId) && !!findPackage(itemId);
}

/**
 * Whether the data is read for the current client files
 *
 * @return {boolean}
 */
export function isLoaded() {
	return !!_loading && _generation === DB.generation && _loading.done === true;
}

/**
 * Read both files once per client data
 *
 * @return {Promise<boolean>}
 */
export function load() {
	if (_loading && _generation === DB.generation) {
		return _loading;
	}
	const generation = DB.generation;
	_generation = generation;
	const loading = (async () => {
		const vm = await createVm();
		try {
			vm.doStringSync(COLLECT);
			// main() returns its own (ok, message); the calls are what counts
			await runFile(vm, PACKAGE_FILE, 'main');
			await runFile(vm, SOLD_FILE, 'LoadItemSoldTbl');
			const calls = text(vm.doStringSync('return table.concat(__calls, "\\1")'));
			const sold = text(vm.doStringSync('return table.concat(__sold, ",")'));
			if (generation !== _generation) {
				return false;
			}
			_packages = buildPackages(
				calls
					.split('\x01')
					.filter(Boolean)
					.map(call => {
						const [packageId, group, itemId, probability, ...name] = call.split('\x02');
						return {
							packageId: Number(packageId),
							group: Number(group),
							itemId: Number(itemId),
							probability: Number(probability),
							name: name.join('\x02')
						};
					})
			);
			_dataGeneration = generation;
			const selectItems = itemId =>
				SelectPackageItemTable.has(itemId)
					? SelectPackageItemTable.get(itemId).map(tab => tab.items.map(item => item.ITID))
					: null;
			_paid = paidItems(sold.split(',').filter(Boolean).map(Number), findPackage, selectItems);
			return true;
		} finally {
			vm.global.close();
			loading.done = true;
		}
	})();
	_loading = loading;
	return loading;
}

export default { load, isLoaded, findPackage, isPaidItem };
