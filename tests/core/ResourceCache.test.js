import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import ResourceCache from 'Core/ResourceCache.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from './helpers/fakeIndexedDB.js';

function bytesFromString(str) {
	const arr = new Uint8Array(str.length);
	for (let i = 0; i < str.length; ++i) {
		arr[i] = str.charCodeAt(i);
	}
	return arr.buffer;
}

describe('Core/ResourceCache', () => {
	let origIndexedDB;
	let origIDBKeyRange;

	beforeEach(() => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;
		ResourceCache.close();
		ResourceCache.revalidationMode = 'respect-headers';
		ResourceCache.computeSha256 = true;
	});

	afterEach(() => {
		ResourceCache.close();
		ResourceCache.maxCacheSize = 512 * 1024 * 1024;
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
	});

	it('normalizes resource paths across slashes and whitespace while preserving path case', () => {
		expect(ResourceCache.normalizePath('  data\\Sprite\\Monster.SPR ')).toBe('data/Sprite/Monster.SPR');
		expect(ResourceCache.normalizePath('./data//texture/ui.bmp')).toBe('data/texture/ui.bmp');
		expect(ResourceCache.normalizePath('/data/clientinfo.xml')).toBe('data/clientinfo.xml');
	});

	it('keeps case-distinct asset paths isolated in storage', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		await ResourceCache.set('data/texture/effect/Magic_Green.tga', bytesFromString('UPPER'), { etag: '"u"' }, ns);
		await ResourceCache.set('data/texture/effect/magic_green.tga', bytesFromString('LOWER'), { etag: '"l"' }, ns);

		const upper = await ResourceCache.get('data/texture/effect/Magic_Green.tga', ns);
		const lower = await ResourceCache.get('data/texture/effect/magic_green.tga', ns);
		expect(new Uint8Array(upper.data)).toEqual(new Uint8Array(bytesFromString('UPPER')));
		expect(new Uint8Array(lower.data)).toEqual(new Uint8Array(bytesFromString('LOWER')));
	});

	it('builds isolated namespaces for different remote URLs and cache versions', () => {
		const ns1 = ResourceCache.buildNamespace('http://localhost/remote', '');
		const ns2 = ResourceCache.buildNamespace('http://localhost/remote/', '');
		const ns3 = ResourceCache.buildNamespace('http://other.example/remote/', '');
		const ns4 = ResourceCache.buildNamespace('http://localhost/remote/', '20250101');

		expect(ns1).toBe('http://localhost/remote/');
		expect(ns1).toBe(ns2);
		expect(ns1).not.toBe(ns3);
		expect(ns1).not.toBe(ns4);
	});

	it('resolves relative asset bases against worker/window location so separate installations on one origin stay isolated', async () => {
		const classicNs = ResourceCache.buildNamespace('assets/', '', 'https://example.com/classic/ThreadEventHandler.js');
		const renewalNs = ResourceCache.buildNamespace('assets/', '', 'https://example.com/renewal/ThreadEventHandler.js');

		expect(classicNs).toBe('https://example.com/classic/assets/');
		expect(renewalNs).toBe('https://example.com/renewal/assets/');
		expect(classicNs).not.toBe(renewalNs);

		await ResourceCache.set('data/prontera.gat', bytesFromString('CLASSIC'), { etag: '"c1"' }, classicNs);
		await ResourceCache.set('data/prontera.gat', bytesFromString('RENEWAL'), { etag: '"r1"' }, renewalNs);

		expect((await ResourceCache.get('data/prontera.gat', classicNs)).etag).toBe('"c1"');
		expect((await ResourceCache.get('data/prontera.gat', renewalNs)).etag).toBe('"r1"');

		// Namespace-scoped stats and clear operate independently on resolved namespaces
		expect((await ResourceCache.getStats(classicNs)).count).toBe(1);
		await ResourceCache.clear(classicNs);
		expect(await ResourceCache.get('data/prontera.gat', classicNs)).toBeNull();
		expect((await ResourceCache.get('data/prontera.gat', renewalNs)).etag).toBe('"r1"');
	});

	it('parses Cache-Control directives accurately', () => {
		expect(ResourceCache.parseCacheControl('public, max-age=31536000, immutable')).toEqual({
			noStore: false,
			noCache: false,
			mustRevalidate: false,
			immutable: true,
			maxAge: 31536000
		});

		expect(ResourceCache.parseCacheControl('no-store, no-cache, must-revalidate')).toEqual({
			noStore: true,
			noCache: true,
			mustRevalidate: true,
			immutable: false,
			maxAge: null
		});
	});

	it('stores raw bytes and metadata and retrieves them by normalized path', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		const payload = bytesFromString('SPR-BINARY-DATA');

		const stored = await ResourceCache.set(
			'data\\sprite\\monster.spr',
			payload,
			{
				etag: '"abcdef123456-f"',
				cacheControl: 'public, max-age=31536000, immutable',
				lastModified: 'Tue, 15 Dec 2026 00:00:00 GMT'
			},
			ns
		);

		expect(stored).toBe(true);

		const entry = await ResourceCache.get('data/sprite/monster.spr', ns);
		expect(entry).not.toBeNull();
		expect(entry.path).toBe('data/sprite/monster.spr');
		expect(entry.etag).toBe('"abcdef123456-f"');
		expect(entry.size).toBe(payload.byteLength);
		expect(entry.source).toBe('remote');
		expect(entry.immutable).toBe(true);
		expect(new Uint8Array(entry.data)).toEqual(new Uint8Array(payload));
		expect(ResourceCache.evaluateEntry(entry)).toBe('fresh');
	});

	it('does not persist resources marked Cache-Control: no-store', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		const payload = bytesFromString('secret-ini');

		const stored = await ResourceCache.set(
			'data/config.ini',
			payload,
			{
				etag: '"1234-a"',
				cacheControl: 'no-store, no-cache, must-revalidate'
			},
			ns
		);

		expect(stored).toBe(false);
		expect(await ResourceCache.get('data/config.ini', ns)).toBeNull();
	});

	it('evaluates expired or no-cache entries with ETag as revalidate, and without ETag as stale', () => {
		const data = bytesFromString('test');
		const now = 2000000;

		expect(
			ResourceCache.evaluateEntry({ data, etag: '"abc"', expiresAt: now - 1000, noCache: false }, now)
		).toBe('revalidate');

		expect(
			ResourceCache.evaluateEntry({ data, etag: '"abc"', expiresAt: now + 60000, noCache: true }, now)
		).toBe('revalidate');

		expect(
			ResourceCache.evaluateEntry({ data, etag: null, expiresAt: now - 1000, noCache: false }, now)
		).toBe('stale');

		expect(
			ResourceCache.evaluateEntry({ data, etag: null, expiresAt: null, noCache: false }, now)
		).toBe('stale');
	});

	it('refreshes metadata on 304 without overwriting stored binary data', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		const payload = bytesFromString('ORIGINAL-BYTES');

		await ResourceCache.set(
			'data/clientinfo.xml',
			payload,
			{
				etag: '"etag-v1"',
				cacheControl: 'public, max-age=1',
				cachedAt: 1000
			},
			ns
		);

		const refreshed = await ResourceCache.refreshMetadata(
			'data/clientinfo.xml',
			{
				etag: '"etag-v1"',
				cacheControl: 'public, max-age=3600',
				cachedAt: 50000
			},
			ns
		);

		expect(refreshed).toBe(true);
		const entry = await ResourceCache.get('data/clientinfo.xml', ns);
		expect(new Uint8Array(entry.data)).toEqual(new Uint8Array(payload));
		expect(entry.cachedAt).toBe(50000);
		expect(entry.expiresAt).toBe(50000 + 3600 * 1000);
	});

	it('clears a single namespace without deleting other namespaces', async () => {
		const nsA = ResourceCache.buildNamespace('http://server-a/remote/');
		const nsB = ResourceCache.buildNamespace('http://server-b/remote/');

		await ResourceCache.set('data/a.spr', bytesFromString('AAA'), { etag: '"a"' }, nsA);
		await ResourceCache.set('data/a.spr', bytesFromString('BBB'), { etag: '"b"' }, nsB);

		await ResourceCache.clear(nsA);

		expect(await ResourceCache.get('data/a.spr', nsA)).toBeNull();
		const entryB = await ResourceCache.get('data/a.spr', nsB);
		expect(entryB).not.toBeNull();
		expect(entryB.etag).toBe('"b"');
	});

	it('evicts oldest entries and retries when QuotaExceededError occurs', async () => {
		let failOnce = true;
		globalThis.indexedDB = createFakeIndexedDB({
			shouldFailQuota: record => {
				if (record.path === 'data/new.spr' && failOnce) {
					failOnce = false;
					return true;
				}
				return false;
			}
		});
		ResourceCache.close();

		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		await ResourceCache.set('data/old.spr', bytesFromString('OLD-DATA'), { etag: '"old"', cachedAt: 1000 }, ns);

		const ok = await ResourceCache.set(
			'data/new.spr',
			bytesFromString('NEW-DATA'),
			{ etag: '"new"', cachedAt: 2000 },
			ns
		);

		expect(ok).toBe(true);
		expect(await ResourceCache.get('data/old.spr', ns)).toBeNull();
		expect(await ResourceCache.get('data/new.spr', ns)).not.toBeNull();
	});

	it('reports accurate cache stats and degrades gracefully when IndexedDB is unavailable', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		await ResourceCache.set('data/one.spr', bytesFromString('12345'), { etag: '"1"' }, ns);
		await ResourceCache.set('data/two.spr', bytesFromString('1234567'), { etag: '"2"' }, ns);

		const stats = await ResourceCache.getStats(ns);
		expect(stats.available).toBe(true);
		expect(stats.count).toBe(2);
		expect(stats.totalSize).toBe(12);

		// Simulate unavailable IndexedDB
		ResourceCache.close();
		globalThis.indexedDB = createFakeIndexedDB({ failOpen: true });

		expect(await ResourceCache.get('data/one.spr', ns)).toBeNull();
		expect(await ResourceCache.set('data/three.spr', bytesFromString('123'), {}, ns)).toBe(false);
		const unavailableStats = await ResourceCache.getStats(ns);
		expect(unavailableStats.available).toBe(false);
	});

	it('chains concurrent writes with different ETags so newer data is never dropped', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');

		const p1 = ResourceCache.set('data/race.spr', bytesFromString('VERSION-1'), { etag: '"v1"' }, ns);
		const p2 = ResourceCache.set('data/race.spr', bytesFromString('VERSION-2'), { etag: '"v2"' }, ns);

		await Promise.all([p1, p2]);
		const entry = await ResourceCache.get('data/race.spr', ns);
		expect(entry.etag).toBe('"v2"');
		expect(new Uint8Array(entry.data)).toEqual(new Uint8Array(bytesFromString('VERSION-2')));
	});

	it('accounts for HTTP Age and Date headers when computing freshness expiration', () => {
		const now = Date.UTC(2026, 11, 15, 12, 0, 0);

		// Aged CDN response: max-age=3600, Age=3540 -> only 60s remaining
		const cdnExpires = ResourceCache.computeExpiresAt('public, max-age=3600', null, now, '3540', null);
		expect(cdnExpires).toBe(now + 60 * 1000);

		// Browser-cached response with Date 30 minutes ago and max-age=3600 -> 30 minutes remaining
		const olderDate = new Date(now - 1800 * 1000).toUTCString();
		const dateExpires = ResourceCache.computeExpiresAt('public, max-age=3600', null, now, null, olderDate);
		expect(dateExpires).toBe(now + 1800 * 1000);

		// Fully aged response: Age >= max-age -> expires immediately (not fresh)
		const expiredCdn = ResourceCache.computeExpiresAt('public, max-age=3600', null, now, '3600', null);
		expect(expiredCdn).toBe(now);
	});

	it('enforces maxCacheSize soft cap via LRU eviction without requiring a browser quota error', async () => {
		ResourceCache.maxCacheSize = 20;
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');

		await ResourceCache.set('data/a.spr', bytesFromString('1234567890'), { etag: '"a"', cachedAt: 1000 }, ns);
		await ResourceCache.set('data/b.spr', bytesFromString('1234567890'), { etag: '"b"', cachedAt: 2000 }, ns);
		// Total is now 20 bytes (at cap). Writing a 10-byte file must evict oldest ('data/a.spr').
		await ResourceCache.set('data/c.spr', bytesFromString('1234567890'), { etag: '"c"', cachedAt: 3000 }, ns);

		expect(await ResourceCache.get('data/a.spr', ns)).toBeNull();
		expect(await ResourceCache.get('data/b.spr', ns)).not.toBeNull();
		expect(await ResourceCache.get('data/c.spr', ns)).not.toBeNull();

		const stats = await ResourceCache.getStats(ns);
		expect(stats.totalSize).toBeLessThanOrEqual(20);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(stats.totalSize);
	});

	it('keeps shared byte accounting accurate across two independent connections with interleaved writes, replacements, deletes, and evictions', async () => {
		const sharedIdb = globalThis.indexedDB;
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		ResourceCache.maxCacheSize = 25;

		// Helper simulating Tab B opening its own independent IDB connection to the same database
		const openSecondConnection = () =>
			new Promise((resolve, reject) => {
				const req = sharedIdb.open(ResourceCache.dbName, ResourceCache.dbVersion);
				req.onsuccess = e => resolve(e.target.result);
				req.onerror = () => reject(req.error);
			});

		// Tab A writes 10 bytes (total = 10)
		await ResourceCache.set('data/a.spr', bytesFromString('1234567890'), { etag: '"a"', cachedAt: 1000 }, ns);

		// Tab B opens an independent connection and writes 10 bytes (total = 20)
		const dbTabB = await openSecondConnection();
		await ResourceCache._writeWithAccounting(
			dbTabB,
			{
				key: ResourceCache.makeKey('data/b.spr', ns),
				namespace: ns,
				path: 'data/b.spr',
				data: bytesFromString('1234567890'),
				etag: '"b"',
				hash: null,
				size: 10,
				source: 'remote',
				lastModified: null,
				cacheControl: null,
				expiresAt: null,
				immutable: false,
				noCache: false,
				mustRevalidate: false,
				cachedAt: 2000,
				lastAccessed: 2000
			},
			ResourceCache.maxCacheSize
		);

		// Tab A writes 10 more bytes (projected = 30 > 25): MUST see Tab B's 10 bytes and evict oldest ('data/a.spr')
		await ResourceCache.set('data/c.spr', bytesFromString('1234567890'), { etag: '"c"', cachedAt: 3000 }, ns);

		expect(await ResourceCache.get('data/a.spr', ns)).toBeNull();
		expect(await ResourceCache.get('data/b.spr', ns)).not.toBeNull();
		expect(await ResourceCache.get('data/c.spr', ns)).not.toBeNull();

		let stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(20);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(stats.totalSize);

		// Tab B replaces 'data/b.spr' with a 15-byte payload (projected = 20 - 10 + 15 = 25, fits without eviction)
		await ResourceCache._writeWithAccounting(
			dbTabB,
			{
				key: ResourceCache.makeKey('data/b.spr', ns),
				namespace: ns,
				path: 'data/b.spr',
				data: bytesFromString('123456789012345'),
				etag: '"b2"',
				hash: null,
				size: 15,
				source: 'remote',
				lastModified: null,
				cacheControl: null,
				expiresAt: null,
				immutable: false,
				noCache: false,
				mustRevalidate: false,
				cachedAt: 4000,
				lastAccessed: 4000
			},
			ResourceCache.maxCacheSize
		);

		stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(25);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(stats.totalSize);

		// Tab A deletes 'data/c.spr' (10 bytes) -> shared total drops to 15
		await ResourceCache.delete('data/c.spr', ns);
		stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(15);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(stats.totalSize);

		// Full clear resets shared total to 0
		await ResourceCache.clear();
		stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(0);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(0);
	});

	it('does not resurrect evicted records or drift accounting during refreshMetadata, and validates expectedEtag and no-store atomically', async () => {
		const ns = ResourceCache.buildNamespace('http://localhost/remote/');
		ResourceCache.maxCacheSize = 20;

		// Fill cache to 20 bytes
		await ResourceCache.set('data/old.spr', bytesFromString('1234567890'), { etag: '"old-v1"', cachedAt: 1000 }, ns);
		await ResourceCache.set('data/mid.spr', bytesFromString('1234567890'), { etag: '"mid-v1"', cachedAt: 2000 }, ns);

		// Parallel download evicts 'data/old.spr' while a 304 for 'data/old.spr' is in flight
		await ResourceCache.set('data/new.spr', bytesFromString('1234567890'), { etag: '"new-v1"', cachedAt: 3000 }, ns);
		expect(await ResourceCache.get('data/old.spr', ns)).toBeNull();

		// 304 refresh arrives late for the evicted 'data/old.spr' -> must NOT resurrect it or drift total
		const refreshedEvicted = await ResourceCache.refreshMetadata(
			'data/old.spr',
			{ expectedEtag: '"old-v1"', cacheControl: 'public, max-age=3600' },
			ns
		);
		expect(refreshedEvicted).toBe(false);
		expect(await ResourceCache.get('data/old.spr', ns)).toBeNull();
		let stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(20);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(20);

		// Validator mismatch: 'data/mid.spr' has '"mid-v1"', refresh with wrong expectedEtag must be skipped
		const refreshedMismatch = await ResourceCache.refreshMetadata(
			'data/mid.spr',
			{ expectedEtag: '"stale-etag"', cacheControl: 'public, max-age=9999' },
			ns
		);
		expect(refreshedMismatch).toBe(false);
		expect((await ResourceCache.get('data/mid.spr', ns)).cacheControl).toBeNull();

		// 304 with Cache-Control: no-store deletes record and decrements shared total atomically
		const refreshedNoStore = await ResourceCache.refreshMetadata(
			'data/mid.spr',
			{ expectedEtag: '"mid-v1"', cacheControl: 'no-store' },
			ns
		);
		expect(refreshedNoStore).toBe(false);
		expect(await ResourceCache.get('data/mid.spr', ns)).toBeNull();
		stats = await ResourceCache.getStats();
		expect(stats.totalSize).toBe(10);
		expect(await ResourceCache.getTrackedTotalSize()).toBe(10);
	});

	it('does not grant a fresh max-age window on CORS responses when Age and Date are hidden', () => {
		const now = 1_700_000_000_000;

		// CORS response with visible Cache-Control: max-age=3600 but hidden Age and Date -> unknown age -> null
		expect(ResourceCache.computeExpiresAt('public, max-age=3600', null, now, null, null, true)).toBeNull();
		expect(ResourceCache.computeExpiresAt('public, max-age=3600, immutable', null, now, null, null, true)).toBeNull();

		// Same-origin response without Age/Date still receives the full max-age window
		expect(ResourceCache.computeExpiresAt('public, max-age=3600', null, now, null, null, false)).toBe(
			now + 3600 * 1000
		);

		// CORS response with exposed Age header uses the remaining freshness lifetime
		expect(ResourceCache.computeExpiresAt('public, max-age=3600', null, now, '3500', null, true)).toBe(
			now + 100 * 1000
		);
		expect(ResourceCache.computeExpiresAt('public, max-age=3600', null, now, '0', null, true)).toBe(
			now + 3600 * 1000
		);

		// CORS response with exposed Date header computes apparent age from Date
		const date3500sAgo = new Date(now - 3500 * 1000).toUTCString();
		expect(ResourceCache.computeExpiresAt('public, max-age=3600', null, now, null, date3500sAgo, true)).toBe(
			now + 100 * 1000
		);
	});
});
