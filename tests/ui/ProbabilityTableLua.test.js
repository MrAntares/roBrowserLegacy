import { describe, it, expect, vi } from 'vitest';

// The client data of one server: Old Ore Box (12609) holds Oridecon 2x and is sold for cash
const DB = vi.hoisted(() => ({ generation: 1, LUA_PATH: '', getItemInfo: () => null }));
vi.mock('DB/DBManager.js', () => ({ default: DB }));
vi.mock('Core/Client.js', () => ({
	default: { loadFile: (path, callback) => callback('-- ' + path) }
}));
vi.mock('DB/Items/SelectPackageItemTable.js', () => ({ default: { has: () => false } }));
vi.mock('Vendors/liblua5.1.wasm?url', () => ({ default: '' }));
vi.mock('Vendors/wasmoon-lua5.1.js', () => ({
	default: {
		Lua: {
			create: async () => ({
				mountFile() {},
				unmountFile() {},
				async doFile() {},
				doStringSync: code =>
					code.includes('__calls, ')
						? ['12609', '0', '984', '1', 'Oridecon 2x'].join('\x02')
						: code.includes('__sold, ')
							? '12609'
							: undefined,
				global: { close() {} }
			})
		}
	}
}));

const ProbabilityTableLua = (await import('UI/Components/ProbabilityTable/ProbabilityTableLua.js')).default;

describe('ProbabilityTableLua', () => {
	it('reads the odds of the current client data', async () => {
		expect(await ProbabilityTableLua.load()).toBe(true);
		expect(ProbabilityTableLua.isLoaded()).toBe(true);
		expect(ProbabilityTableLua.isPaidItem(12609)).toBe(true);
		expect(ProbabilityTableLua.findPackage(12609).get(0).items[0].itemId).toBe(984);
	});

	it('gives nothing from the previous server once the client data is read again', () => {
		DB.generation++; // DB.lazyInit after a server switch
		expect(ProbabilityTableLua.isLoaded()).toBe(false);
		expect(ProbabilityTableLua.isPaidItem(12609)).toBe(false);
		expect(ProbabilityTableLua.findPackage(12609)).toBe(null);
	});
});
