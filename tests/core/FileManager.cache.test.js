import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Configs from 'Core/Configs.js';
import Thread from 'Core/Thread.js';
import Client from 'Core/Client.js';
import FileManager from 'Core/FileManager.js';
import FileSystem from 'Core/FileSystem.js';
import ResourceCache from 'Core/ResourceCache.js';
import { createFakeIndexedDB, FakeIDBKeyRange } from './helpers/fakeIndexedDB.js';

function makeBuffer(text) {
	const bytes = new Uint8Array(text.length);
	for (let i = 0; i < text.length; ++i) {
		bytes[i] = text.charCodeAt(i);
	}
	return bytes.buffer;
}

function bufferToString(buffer) {
	return String.fromCharCode(...new Uint8Array(buffer));
}

function makeResponse({ status = 200, body = '', headers = {}, type = 'basic' }) {
	const normalized = new Map();
	for (const [k, v] of Object.entries(headers)) {
		normalized.set(k.toLowerCase(), v);
	}
	const buf = typeof body === 'string' ? makeBuffer(body) : body;
	return {
		status,
		type,
		ok: status >= 200 && status < 300,
		headers: {
			get: name => normalized.get(name.toLowerCase()) ?? null
		},
		arrayBuffer: async () => buf
	};
}

function getFileAsync(filename) {
	return new Promise(resolve => {
		FileManager.get(filename, (buffer, error) => resolve({ buffer, error }));
	});
}

function getHTTPAsync(filename) {
	return new Promise(resolve => {
		FileManager.getHTTP(filename, (buffer, error) => resolve({ buffer, error }));
	});
}

describe('Core/FileManager persistent resource cache integration', () => {
	let origIndexedDB;
	let origIDBKeyRange;
	let origFetch;

	beforeEach(() => {
		origIndexedDB = globalThis.indexedDB;
		origIDBKeyRange = globalThis.IDBKeyRange;
		origFetch = globalThis.fetch;

		globalThis.indexedDB = createFakeIndexedDB();
		globalThis.IDBKeyRange = FakeIDBKeyRange;

		ResourceCache.close();
		ResourceCache.revalidationMode = 'respect-headers';
		FileManager.clean();
		FileManager.remoteClient = 'http://localhost/remote/';
		FileManager.cacheVersion = '';
		FileManager.enableResourceCache = true;
	});

	afterEach(() => {
		ResourceCache.close();
		FileManager.clean();
		FileManager.remoteClient = '';
		FileManager.cacheVersion = '';
		FileManager.enableResourceCache = true;
		globalThis.indexedDB = origIndexedDB;
		globalThis.IDBKeyRange = origIDBKeyRange;
		globalThis.fetch = origFetch;
		vi.restoreAllMocks();
	});

	it('1. downloads and persists a remote resource on first request', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: 'GAT-CONTENT-V1',
				headers: {
					ETag: '"abcdef123456-e"',
					'Cache-Control': 'public, max-age=31536000, immutable',
					'Content-Type': 'application/x-ro-gat'
				}
			})
		);
		globalThis.fetch = fetchMock;

		const { buffer, error } = await getHTTPAsync('data/te_prt_gld.gat');
		expect(error).toBeUndefined();
		expect(bufferToString(buffer)).toBe('GAT-CONTENT-V1');
		expect(fetchMock).toHaveBeenCalledTimes(1);

		// Allow background cache write to complete
		await new Promise(r => setTimeout(r, 20));

		const ns = FileManager.getCacheNamespace();
		const cached = await ResourceCache.get('data/te_prt_gld.gat', ns);
		expect(cached).not.toBeNull();
		expect(cached.etag).toBe('"abcdef123456-e"');
		expect(bufferToString(cached.data)).toBe('GAT-CONTENT-V1');
	});

	it('2. reuses fresh persistent cached resource on subsequent requests without network access', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: 'SPR-PAYLOAD',
				headers: {
					ETag: '"spr-etag-1"',
					'Cache-Control': 'public, max-age=31536000, immutable',
					'Content-Type': 'application/x-ro-spr'
				}
			})
		);
		globalThis.fetch = fetchMock;

		await getHTTPAsync('data/sprite/monster.spr');
		await new Promise(r => setTimeout(r, 20));

		const second = await getHTTPAsync('data\\sprite\\monster.spr');
		expect(second.error).toBeUndefined();
		expect(bufferToString(second.buffer)).toBe('SPR-PAYLOAD');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('3. sends If-None-Match when revalidation is required and reuses cached bytes on HTTP 304', async () => {
		const ns = FileManager.getCacheNamespace();
		await ResourceCache.set(
			'data/clientinfo.xml',
			makeBuffer('<clientinfo>cached</clientinfo>'),
			{
				etag: '"xml-etag-1"',
				cacheControl: 'public, max-age=1',
				cachedAt: Date.now() - 10000 // expired
			},
			ns
		);

		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 304,
				body: '',
				headers: {
					ETag: '"xml-etag-1"',
					'Cache-Control': 'public, max-age=2592000'
				}
			})
		);
		globalThis.fetch = fetchMock;

		const { buffer, error } = await getHTTPAsync('data/clientinfo.xml');
		expect(error).toBeUndefined();
		expect(bufferToString(buffer)).toBe('<clientinfo>cached</clientinfo>');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith('http://localhost/remote/data/clientinfo.xml', {
			headers: { 'If-None-Match': '"xml-etag-1"' }
		});
	});

	it('4. replaces cached resource and metadata when conditional request receives HTTP 200', async () => {
		const ns = FileManager.getCacheNamespace();
		await ResourceCache.set(
			'data/clientinfo.xml',
			makeBuffer('<clientinfo>old</clientinfo>'),
			{
				etag: '"xml-etag-old"',
				cacheControl: 'public, max-age=1',
				cachedAt: Date.now() - 10000
			},
			ns
		);

		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: '<clientinfo>new</clientinfo>',
				headers: {
					ETag: '"xml-etag-new"',
					'Cache-Control': 'public, max-age=2592000',
					'Content-Type': 'application/xml'
				}
			})
		);
		globalThis.fetch = fetchMock;

		const { buffer, error } = await getHTTPAsync('data/clientinfo.xml');
		expect(error).toBeUndefined();
		expect(bufferToString(buffer)).toBe('<clientinfo>new</clientinfo>');

		await new Promise(r => setTimeout(r, 20));
		const updated = await ResourceCache.get('data/clientinfo.xml', ns);
		expect(updated.etag).toBe('"xml-etag-new"');
		expect(bufferToString(updated.data)).toBe('<clientinfo>new</clientinfo>');
	});

	it('5. does not assume cached entry without ETag is valid once freshness is absent/expired', async () => {
		const ns = FileManager.getCacheNamespace();
		await ResourceCache.set(
			'data/noetag.txt',
			makeBuffer('STALE-NO-ETAG'),
			{
				etag: null,
				cacheControl: null,
				cachedAt: Date.now() - 10000
			},
			ns
		);

		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: 'FRESH-FROM-SERVER',
				headers: {
					'Content-Type': 'text/plain'
				}
			})
		);
		globalThis.fetch = fetchMock;

		const { buffer, error } = await getHTTPAsync('data/noetag.txt');
		expect(error).toBeUndefined();
		expect(bufferToString(buffer)).toBe('FRESH-FROM-SERVER');
		expect(fetchMock).toHaveBeenCalledWith('http://localhost/remote/data/noetag.txt', undefined);
	});

	it('6. preserves existing cached entry when revalidation fails with a network error', async () => {
		const ns = FileManager.getCacheNamespace();
		await ResourceCache.set(
			'data/map.gat',
			makeBuffer('SAFE-CACHED-BYTES'),
			{
				etag: '"gat-etag-1"',
				cacheControl: 'public, max-age=1',
				cachedAt: Date.now() - 10000
			},
			ns
		);

		globalThis.fetch = vi.fn().mockRejectedValue(new Error('Offline'));

		const { buffer, error } = await getHTTPAsync('data/map.gat');
		expect(buffer).toBeNull();
		expect(error).toBe("Can't get file");

		const stillCached = await ResourceCache.get('data/map.gat', ns);
		expect(stillCached).not.toBeNull();
		expect(stillCached.etag).toBe('"gat-etag-1"');
		expect(bufferToString(stillCached.data)).toBe('SAFE-CACHED-BYTES');
	});

	it('7. deduplicates concurrent requests for the same uncached remote resource', async () => {
		let resolveFetch;
		const fetchMock = vi.fn(
			() =>
				new Promise(resolve => {
					resolveFetch = resolve;
				})
		);
		globalThis.fetch = fetchMock;

		const p1 = getHTTPAsync('data/sprite/shared.spr');
		const p2 = getHTTPAsync('data\\sprite\\shared.spr');
		const p3 = getHTTPAsync('data/sprite/shared.spr');

		// Wait for cache lookup microtask before resolving fetch
		await new Promise(r => setTimeout(r, 10));
		expect(fetchMock).toHaveBeenCalledTimes(1);

		resolveFetch(
			makeResponse({
				status: 200,
				body: 'SHARED-SPRITE',
				headers: {
					ETag: '"shared-1"',
					'Cache-Control': 'public, max-age=31536000, immutable'
				}
			})
		);

		const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
		expect(bufferToString(r1.buffer)).toBe('SHARED-SPRITE');
		expect(bufferToString(r2.buffer)).toBe('SHARED-SPRITE');
		expect(bufferToString(r3.buffer)).toBe('SHARED-SPRITE');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('8. isolates cache entries when remoteClient URL or cacheVersion changes', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					body: 'SERVER-A-DATA',
					headers: {
						ETag: '"a-1"',
						'Cache-Control': 'public, max-age=31536000, immutable'
					}
				})
			)
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					body: 'SERVER-B-DATA',
					headers: {
						ETag: '"b-1"',
						'Cache-Control': 'public, max-age=31536000, immutable'
					}
				})
			)
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					body: 'SERVER-B-V2-DATA',
					headers: {
						ETag: '"b-2"',
						'Cache-Control': 'public, max-age=31536000, immutable'
					}
				})
			);
		globalThis.fetch = fetchMock;

		FileManager.remoteClient = 'http://server-a/remote/';
		const resA = await getHTTPAsync('data/test.spr');
		await new Promise(r => setTimeout(r, 20));
		expect(bufferToString(resA.buffer)).toBe('SERVER-A-DATA');

		FileManager.remoteClient = 'http://server-b/remote/';
		const resB = await getHTTPAsync('data/test.spr');
		await new Promise(r => setTimeout(r, 20));
		expect(bufferToString(resB.buffer)).toBe('SERVER-B-DATA');

		FileManager.cacheVersion = 'v2';
		const resBV2 = await getHTTPAsync('data/test.spr');
		expect(bufferToString(resBV2.buffer)).toBe('SERVER-B-V2-DATA');

		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it('9. preserves local GRF and FileSystem precedence over cached remote resources', async () => {
		const ns = FileManager.getCacheNamespace();
		await ResourceCache.set(
			'data/priority.spr',
			makeBuffer('REMOTE-CACHED-BYTES'),
			{
				etag: '"remote-1"',
				cacheControl: 'public, max-age=31536000, immutable'
			},
			ns
		);

		// Local GRF must win over cached remote resource
		const localGrfBuf = makeBuffer('LOCAL-GRF-BYTES');
		FileManager.gameFiles.push({
			getFile: (path, cb) => {
				if (path === 'data\\priority.spr') {
					cb(localGrfBuf);
					return true;
				}
				return false;
			}
		});

		const grfResult = await getFileAsync('data/priority.spr');
		expect(bufferToString(grfResult.buffer)).toBe('LOCAL-GRF-BYTES');

		// Local FileSystem must win over both GRF and cached remote resource
		const localFsBlob = new Blob([makeBuffer('LOCAL-FS-BYTES')]);
		vi.spyOn(FileSystem, 'getFile').mockImplementation((_filename, onFound) => {
			onFound(localFsBlob);
		});

		const fsResult = await getFileAsync('data/priority.spr');
		expect(bufferToString(fsResult.buffer)).toBe('LOCAL-FS-BYTES');
	});

	it('10. continues loading resources seamlessly when IndexedDB is unavailable', async () => {
		ResourceCache.close();
		globalThis.indexedDB = undefined;

		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: 'NO-IDB-DATA',
				headers: {
					ETag: '"no-idb"',
					'Cache-Control': 'public, max-age=3600'
				}
			})
		);
		globalThis.fetch = fetchMock;

		const { buffer, error } = await getHTTPAsync('data/fallback.gat');
		expect(error).toBeUndefined();
		expect(bufferToString(buffer)).toBe('NO-IDB-DATA');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('11. preserves direct URL shortcut for mp3/wav audio files', async () => {
		const fetchMock = vi.fn();
		globalThis.fetch = fetchMock;

		const { buffer } = await getHTTPAsync('BGM/01.mp3');
		expect(buffer).toBe('http://localhost/remote/BGM/01.mp3');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('12. delivers resource to all deduplicated waiters even if one callback throws', async () => {
		let resolveFetch;
		globalThis.fetch = vi.fn(
			() =>
				new Promise(resolve => {
					resolveFetch = resolve;
				})
		);

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const secondResult = new Promise(resolve => {
			FileManager.getHTTP('data/sprite/throws.spr', () => {
				throw new Error('Consumer crash');
			});
			FileManager.getHTTP('data/sprite/throws.spr', buf => {
				resolve(buf);
			});
		});

		await new Promise(r => setTimeout(r, 10));
		resolveFetch(
			makeResponse({
				status: 200,
				body: 'RESILIENT-DATA',
				headers: { ETag: '"r-1"', 'Cache-Control': 'public, max-age=3600' }
			})
		);

		const buf = await secondResult;
		expect(bufferToString(buf)).toBe('RESILIENT-DATA');
		expect(errorSpy).toHaveBeenCalled();
	});

	it('13. revalidates an aged CDN response whose Age header exhausts max-age', async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					body: 'AGED-CDN-SPR',
					headers: {
						ETag: '"cdn-etag-1"',
						'Cache-Control': 'public, max-age=3600',
						Age: '3600'
					}
				})
			)
			.mockResolvedValueOnce(
				makeResponse({
					status: 304,
					body: '',
					headers: {
						ETag: '"cdn-etag-1"',
						'Cache-Control': 'public, max-age=3600',
						Age: '0'
					}
				})
			);
		globalThis.fetch = fetchMock;

		const first = await getHTTPAsync('data/sprite/aged.spr');
		expect(bufferToString(first.buffer)).toBe('AGED-CDN-SPR');
		await new Promise(r => setTimeout(r, 20));

		// Because Age == max-age, entry must immediately revalidate with If-None-Match
		const second = await getHTTPAsync('data/sprite/aged.spr');
		expect(bufferToString(second.buffer)).toBe('AGED-CDN-SPR');
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock).toHaveBeenNthCalledWith(2, 'http://localhost/remote/data/sprite/aged.spr', {
			headers: { 'If-None-Match': '"cdn-etag-1"' }
		});
	});

	it('14. preserves numeric cacheVersion 0 as distinct from unversioned in Client.init, Client.setCacheVersion, and FileManager', () => {
		// Verify FileManager / ResourceCache isolates numeric 0 from unversioned ''
		FileManager.remoteClient = 'http://localhost/remote/';
		FileManager.cacheVersion = '';
		const unversionedNs = FileManager.getCacheNamespace();
		FileManager.cacheVersion = 0;
		const zeroNs = FileManager.getCacheNamespace();
		expect(zeroNs).toBe('http://localhost/remote/|v=0');
		expect(zeroNs).not.toBe(unversionedNs);

		// Verify Client.setCacheVersion(0) forwards numeric 0 rather than ''
		const sendSpy = vi.spyOn(Thread, 'send').mockImplementation(() => 0);
		Client.setCacheVersion(0);
		expect(sendSpy).toHaveBeenCalledWith('SET_CACHE_VERSION', 0);

		// Verify Client.init forwards cacheVersion: 0 in CLIENT_INIT
		const prevVersion = Configs.get('cacheVersion');
		Configs.set('cacheVersion', 0);
		sendSpy.mockClear();
		Client.init([]);
		const initCall = sendSpy.mock.calls.find(call => call[0] === 'CLIENT_INIT');
		expect(initCall).toBeDefined();
		expect(initCall[1].cacheVersion).toBe(0);
		Configs.set('cacheVersion', prevVersion);
	});

	it('15. keeps case-distinct URLs separate in both IndexedDB cache and in-flight deduplication', async () => {
		const fetchMock = vi.fn(url => {
			if (url.endsWith('Magic_Green.tga')) {
				return Promise.resolve(
					makeResponse({
						status: 200,
						body: 'CAST-RING-GREEN',
						headers: { ETag: '"upper"', 'Cache-Control': 'public, max-age=31536000, immutable' }
					})
				);
			}
			return Promise.resolve(
				makeResponse({
					status: 200,
					body: 'VIOLENT-GALE-GREEN',
					headers: { ETag: '"lower"', 'Cache-Control': 'public, max-age=31536000, immutable' }
				})
			);
		});
		globalThis.fetch = fetchMock;

		const [upper, lower] = await Promise.all([
			getHTTPAsync('data/texture/effect/Magic_Green.tga'),
			getHTTPAsync('data/texture/effect/magic_green.tga')
		]);
		await new Promise(r => setTimeout(r, 20));

		expect(bufferToString(upper.buffer)).toBe('CAST-RING-GREEN');
		expect(bufferToString(lower.buffer)).toBe('VIOLENT-GALE-GREEN');
		expect(fetchMock).toHaveBeenCalledTimes(2);

		// Subsequent cached reads must return each case's own bytes
		const cachedUpper = await getHTTPAsync('data/texture/effect/Magic_Green.tga');
		const cachedLower = await getHTTPAsync('data/texture/effect/magic_green.tga');
		expect(bufferToString(cachedUpper.buffer)).toBe('CAST-RING-GREEN');
		expect(bufferToString(cachedLower.buffer)).toBe('VIOLENT-GALE-GREEN');
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('16. preserves saved loose client files without marker/GRF while skipping HTTP fallback cache when IndexedDB is enabled', async () => {
		const savedLooseClientInfo = new Blob([makeBuffer('<clientinfo>saved-loose-upload</clientinfo>')]);
		const getFileSpy = vi.spyOn(FileSystem, 'getFile');
		const saveFileSpy = vi.spyOn(FileSystem, 'saveFile').mockImplementation(() => {});
		vi.spyOn(FileSystem, 'hasFullClient').mockReturnValue(false); // no marker, no loaded GRF

		const fetchMock = vi.fn().mockResolvedValue(
			makeResponse({
				status: 200,
				body: 'FRESH-REMOTE-V2',
				headers: { ETag: '"v2"', 'Cache-Control': 'public, max-age=3600' }
			})
		);
		globalThis.fetch = fetchMock;

		// 1. Relaunch with saved loose client file (no marker, no GRF, IndexedDB enabled):
		// FileSystem.getFile is queried with skipHttpCache: true and returns the saved loose file
		getFileSpy.mockImplementationOnce((_filename, onFound) => onFound(savedLooseClientInfo));
		const resLoose = await getFileAsync('data/clientinfo.xml');
		expect(bufferToString(resLoose.buffer)).toBe('<clientinfo>saved-loose-upload</clientinfo>');
		expect(getFileSpy).toHaveBeenLastCalledWith(
			'data/clientinfo.xml',
			expect.any(Function),
			expect.any(Function),
			{ skipHttpCache: true }
		);
		expect(fetchMock).not.toHaveBeenCalled();

		// 2. When not in uploaded/legacy storage (HTTP fallback dir skipped), loads from remote/IDB without writing to FileSystem
		getFileSpy.mockImplementationOnce((_filename, _onFound, onNotFound) => onNotFound());
		const resRemote = await getFileAsync('System/itemInfo.lub');
		expect(bufferToString(resRemote.buffer)).toBe('FRESH-REMOTE-V2');
		expect(saveFileSpy).not.toHaveBeenCalled();

		// 3. When IndexedDB is disabled, FileSystem checks HTTP fallback dir (skipHttpCache: false) and persists via saveFile
		FileManager.enableResourceCache = false;
		getFileSpy.mockImplementationOnce((_filename, _onFound, onNotFound) => onNotFound());
		const resDisabled = await getFileAsync('System/itemInfo.lub');
		expect(bufferToString(resDisabled.buffer)).toBe('FRESH-REMOTE-V2');
		expect(getFileSpy).toHaveBeenLastCalledWith(
			'System/itemInfo.lub',
			expect.any(Function),
			expect.any(Function),
			{ skipHttpCache: false }
		);
		expect(saveFileSpy).toHaveBeenCalledTimes(1);
	});

	it('17. does not grant a fresh IndexedDB window for CORS max-age responses with hidden Age and Date', async () => {
		FileManager.remoteClient = 'https://cdn.example.com/remote/';

		const fetchMock = vi
			.fn()
			// First load: CORS response with visible Cache-Control: max-age=3600 and ETag, but Age & Date hidden by CORS
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					type: 'cors',
					body: 'CDN-ASSET-V1',
					headers: {
						ETag: '"cdn-etag-1"',
						'Cache-Control': 'public, max-age=3600',
						'Content-Type': 'application/x-ro-spr'
					}
				})
			)
			// Second load: must revalidate via If-None-Match rather than serving fresh from IDB; 304 also hides Age & Date
			.mockResolvedValueOnce(
				makeResponse({
					status: 304,
					type: 'cors',
					headers: {
						ETag: '"cdn-etag-1"',
						'Cache-Control': 'public, max-age=3600'
					}
				})
			)
			// Third load: still must revalidate because 304 also had unknown CORS age
			.mockResolvedValueOnce(
				makeResponse({
					status: 200,
					type: 'cors',
					body: 'CDN-ASSET-V2',
					headers: {
						ETag: '"cdn-etag-2"',
						'Cache-Control': 'public, max-age=3600',
						Age: '3500',
						'Content-Type': 'application/x-ro-spr'
					}
				})
			);
		globalThis.fetch = fetchMock;

		const first = await getHTTPAsync('data/sprite/cdn_asset.spr');
		expect(bufferToString(first.buffer)).toBe('CDN-ASSET-V1');
		await new Promise(r => setTimeout(r, 20));

		const ns = FileManager.getCacheNamespace();
		const cached1 = await ResourceCache.get('data/sprite/cdn_asset.spr', ns);
		expect(cached1).not.toBeNull();
		expect(cached1.expiresAt).toBeNull();

		// Second request revalidates with If-None-Match and receives 304
		const second = await getHTTPAsync('data/sprite/cdn_asset.spr');
		expect(bufferToString(second.buffer)).toBe('CDN-ASSET-V1');
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(fetchMock.mock.calls[1][1]).toEqual({ headers: { 'If-None-Match': '"cdn-etag-1"' } });
		await new Promise(r => setTimeout(r, 20));

		const cached2 = await ResourceCache.get('data/sprite/cdn_asset.spr', ns);
		expect(cached2.expiresAt).toBeNull();

		// Third request revalidates again and receives updated 200 with exposed Age: 3500 (100s remaining)
		const third = await getHTTPAsync('data/sprite/cdn_asset.spr');
		expect(bufferToString(third.buffer)).toBe('CDN-ASSET-V2');
		expect(fetchMock).toHaveBeenCalledTimes(3);
		await new Promise(r => setTimeout(r, 20));

		// Fourth request can now use the remaining 100s fresh window without hitting network
		const fourth = await getHTTPAsync('data/sprite/cdn_asset.spr');
		expect(bufferToString(fourth.buffer)).toBe('CDN-ASSET-V2');
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});
});
