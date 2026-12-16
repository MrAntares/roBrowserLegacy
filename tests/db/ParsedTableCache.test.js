import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Configs from 'Core/Configs.js';
import ResourceCache from 'Core/ResourceCache.js';
import ParsedTableCache from 'DB/Loaders/ParsedTableCache.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from '../core/helpers/fakeIndexedDB.js';

function makeBytes(str) {
	const arr = new Uint8Array(str.length);
	for (let i = 0; i < str.length; ++i) {
		arr[i] = str.charCodeAt(i);
	}
	return arr;
}

describe('DB/Loaders/ParsedTableCache', () => {
	let origIndexedDB;
	let origIDBKeyRange;

	beforeEach(() => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;
		ResourceCache.close();
		ParsedTableCache.enabled = true;
		Configs.set('parsedTableCache', true);
		Configs.set('remoteClient', 'http://localhost/remote/');
		Configs.set('cacheVersion', '');
	});

	afterEach(() => {
		ResourceCache.close();
		ParsedTableCache.enabled = true;
		Configs.set('parsedTableCache', true);
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		vi.restoreAllMocks();
	});

	it('parses on first call, persists result, and skips parser on cache hit with same bytes', async () => {
		const raw = makeBytes('tbl = { [501] = { identifiedDisplayName = "Red Potion" } }');
		const parse = vi.fn().mockResolvedValue({ 501: { identifiedDisplayName: 'Red Potion' } });

		const first = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [raw],
			charpage: 'windows-1252',
			parserVersion: 1,
			parse
		});
		await ParsedTableCache.flush();

		expect(first.fromCache).toBe(false);
		expect(first.data[501].identifiedDisplayName).toBe('Red Potion');
		expect(parse).toHaveBeenCalledTimes(1);

		const second = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'system\\ITEMINFO.LUB',
			buffers: [raw],
			charpage: 'windows-1252',
			parserVersion: 1,
			parse
		});

		expect(second.fromCache).toBe(true);
		expect(second.data[501].identifiedDisplayName).toBe('Red Potion');
		expect(second.hash).toBe(first.hash);
		expect(parse).toHaveBeenCalledTimes(1);
	});

	it('invalidates and overwrites entry in-place when source bytes change', async () => {
		const rawV1 = makeBytes('itemInfo-v1');
		const rawV2 = makeBytes('itemInfo-v2');
		const parse = vi
			.fn()
			.mockResolvedValueOnce({ 501: { name: 'Old Potion' } })
			.mockResolvedValueOnce({ 501: { name: 'New Potion' } });

		await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [rawV1],
			charpage: 'windows-1252',
			parse
		});
		await ParsedTableCache.flush();

		const second = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [rawV2],
			charpage: 'windows-1252',
			parse
		});
		await ParsedTableCache.flush();

		expect(second.fromCache).toBe(false);
		expect(second.data[501].name).toBe('New Potion');
		expect(parse).toHaveBeenCalledTimes(2);

		// Same key overwritten -> only 1 stored entry (no orphaned stale hash)
		const stats = await ParsedTableCache.getStats('itemInfo');
		expect(stats.count).toBe(1);
	});

	it('isolates entries by charpage, namespace, and parserVersion', async () => {
		const raw = makeBytes('same-bytes');
		const parse = vi
			.fn()
			.mockResolvedValueOnce({ text: 'en' })
			.mockResolvedValueOnce({ text: 'kr' })
			.mockResolvedValueOnce({ text: 'v2' });

		const rEn = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [raw],
			charpage: 'windows-1252',
			parserVersion: 1,
			parse
		});
		await ParsedTableCache.flush();

		const rKr = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [raw],
			charpage: 'windows-949',
			parserVersion: 1,
			parse
		});
		await ParsedTableCache.flush();

		const rV2 = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [raw],
			charpage: 'windows-1252',
			parserVersion: 2,
			parse
		});

		expect(rEn.fromCache).toBe(false);
		expect(rKr.fromCache).toBe(false);
		expect(rV2.fromCache).toBe(false);
		expect(parse).toHaveBeenCalledTimes(3);
	});

	it('supports composite multi-buffer hashing for two-file tables', async () => {
		const idBuf = makeBytes('ACCESSORY_IDs = { A = 1 }');
		const nameBuf1 = makeBytes('AccNameTable = { [1] = "_hat" }');
		const nameBuf2 = makeBytes('AccNameTable = { [1] = "_hat2" }');

		const parse = vi
			.fn()
			.mockResolvedValueOnce({ 1: '_hat' })
			.mockResolvedValueOnce({ 1: '_hat2' });

		await ParsedTableCache.getOrParse({
			tableId: 'luaTable:AccNameTable',
			sourceKey: ['datainfo/accessoryid.lub', 'datainfo/accname.lub'],
			buffers: [idBuf, nameBuf1],
			charpage: 'windows-1252',
			parse
		});
		await ParsedTableCache.flush();

		const hit = await ParsedTableCache.getOrParse({
			tableId: 'luaTable:AccNameTable',
			sourceKey: ['datainfo/accessoryid.lub', 'datainfo/accname.lub'],
			buffers: [idBuf, nameBuf1],
			charpage: 'windows-1252',
			parse
		});
		expect(hit.fromCache).toBe(true);
		expect(parse).toHaveBeenCalledTimes(1);

		const miss = await ParsedTableCache.getOrParse({
			tableId: 'luaTable:AccNameTable',
			sourceKey: ['datainfo/accessoryid.lub', 'datainfo/accname.lub'],
			buffers: [idBuf, nameBuf2],
			charpage: 'windows-1252',
			parse
		});
		expect(miss.fromCache).toBe(false);
		expect(miss.data[1]).toBe('_hat2');
		expect(parse).toHaveBeenCalledTimes(2);
	});

	it('clears only the targeted tableId and never deletes raw ResourceCache entries', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		await ResourceCache.set('data/test.spr', makeBytes('SPR').buffer, { etag: '"1"' }, ns);

		await ParsedTableCache.set({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			charpage: 'windows-1252',
			hash: 'h1',
			payload: { 501: {} },
			namespace: ns
		});
		await ParsedTableCache.set({
			tableId: 'msgstringtable',
			sourceKey: 'data/msgstringtable.txt',
			charpage: 'windows-1252',
			hash: 'h2',
			payload: ['hello'],
			namespace: ns
		});

		await ParsedTableCache.clear('itemInfo');

		expect(await ParsedTableCache.get('itemInfo', 'System/itemInfo.lub', 'windows-1252', ns)).toBeNull();
		expect(await ParsedTableCache.get('msgstringtable', 'data/msgstringtable.txt', 'windows-1252', ns)).not.toBeNull();

		await ParsedTableCache.clear();
		expect(await ParsedTableCache.get('msgstringtable', 'data/msgstringtable.txt', 'windows-1252', ns)).toBeNull();
		// Raw resource store remains untouched
		expect(await ResourceCache.get('data/test.spr', ns)).not.toBeNull();
	});

	it('evicts oldest parsed table on QuotaExceededError and degrades gracefully when IndexedDB is unavailable', async () => {
		let failOnce = true;
		globalThis.indexedDB = createFakeIndexedDB({
			shouldFailQuota: record => {
				if (record.tableId === 'newTable' && failOnce) {
					failOnce = false;
					return true;
				}
				return false;
			}
		});
		ResourceCache.close();

		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		await ParsedTableCache.set({
			tableId: 'oldTable',
			sourceKey: 'old.lub',
			hash: 'h-old',
			payload: { a: 1 },
			namespace: ns
		});

		const stored = await ParsedTableCache.set({
			tableId: 'newTable',
			sourceKey: 'new.lub',
			hash: 'h-new',
			payload: { b: 2 },
			namespace: ns
		});
		expect(stored).toBe(true);
		expect(await ParsedTableCache.get('oldTable', 'old.lub', 'default', ns)).toBeNull();
		expect(await ParsedTableCache.get('newTable', 'new.lub', 'default', ns)).not.toBeNull();

		// Unavailable IndexedDB falls back to direct parse
		ResourceCache.close();
		globalThis.indexedDB = undefined;
		const parse = vi.fn().mockResolvedValue({ ok: true });
		const res = await ParsedTableCache.getOrParse({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			buffers: [makeBytes('abc')],
			parse
		});
		expect(res.fromCache).toBe(false);
		expect(res.data).toEqual({ ok: true });
		expect(parse).toHaveBeenCalledTimes(1);
	});

	it('chains concurrent set() writes with different hashes so newer parsed data is preserved', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		const p1 = ParsedTableCache.set({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			charpage: 'windows-1252',
			hash: 'hash-v1',
			payload: { 501: { name: 'V1' } },
			namespace: ns
		});
		const p2 = ParsedTableCache.set({
			tableId: 'itemInfo',
			sourceKey: 'System/itemInfo.lub',
			charpage: 'windows-1252',
			hash: 'hash-v2',
			payload: { 501: { name: 'V2' } },
			namespace: ns
		});

		await Promise.all([p1, p2]);
		const entry = await ParsedTableCache.get('itemInfo', 'System/itemInfo.lub', 'windows-1252', ns);
		expect(entry.hash).toBe('hash-v2');
		expect(entry.payload[501].name).toBe('V2');
	});
});
