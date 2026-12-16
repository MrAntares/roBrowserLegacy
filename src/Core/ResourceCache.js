/**
 * Core/ResourceCache.js
 *
 * Persistent IndexedDB-backed resource cache for remote game assets.
 * Stores raw resource bytes alongside HTTP caching metadata (ETag, Cache-Control,
 * Last-Modified) and namespaces entries by remote client URL and optional cache version.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

const DB_VERSION = 3;
const STORE_NAME = 'resources';
const PARSED_TABLES_STORE = 'parsedTables';
const META_STORE_NAME = 'metadata';
const TOTAL_SIZE_KEY = 'resourcesTotalSize';
const DEFAULT_MAX_CACHE_SIZE = 512 * 1024 * 1024; // 512 MB soft cap
const TOUCH_THROTTLE_MS = 60 * 1000; // Avoid excessive write churn on repeated reads
const BLOCKED_OPEN_TIMEOUT_MS = 3000; // Prevent hung startup if another tab blocks DB upgrade

let _db = null;
let _openPromise = null;
let _disabled = false;
const _pendingWrites = new Map();

/**
 * Convert ArrayBuffer or ArrayBufferView into a standalone ArrayBuffer.
 *
 * @param {ArrayBuffer|ArrayBufferView} data
 * @returns {ArrayBuffer|null}
 */
function toArrayBuffer(data) {
	if (data instanceof ArrayBuffer) {
		return data;
	}
	if (ArrayBuffer.isView(data)) {
		return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
	}
	return null;
}

/**
 * Check whether an error indicates IndexedDB storage quota exhaustion.
 *
 * @param {Error|DOMException} err
 * @returns {boolean}
 */
function isQuotaError(err) {
	if (!err) {
		return false;
	}
	const name = err.name || '';
	return (
		name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014
	);
}

/**
 * Compute optional SHA-256 hex digest ("sha256:...") using Web Crypto API.
 * Returns null if Web Crypto is unavailable (e.g. non-secure HTTP context).
 *
 * @param {ArrayBuffer} buffer
 * @returns {Promise<string|null>}
 */
async function computeSha256Hash(buffer) {
	try {
		if (typeof crypto === 'undefined' || !crypto || !crypto.subtle || typeof crypto.subtle.digest !== 'function') {
			return null;
		}
		const digest = await crypto.subtle.digest('SHA-256', buffer);
		const bytes = new Uint8Array(digest);
		let hex = '';
		for (let i = 0; i < bytes.length; ++i) {
			hex += bytes[i].toString(16).padStart(2, '0');
		}
		return 'sha256:' + hex;
	} catch (_e) {
		return null;
	}
}

/**
 * Wrap an IDBRequest in a Promise.
 *
 * @param {IDBRequest} request
 * @returns {Promise<any>}
 */
function promisifyRequest(request) {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
	});
}

/**
 * Wait for an IDBTransaction to complete or abort.
 * Captures request errors from bubbling `onerror` without rejecting early,
 * so IndexedDB can abort the transaction and expose `tx.error` (e.g. QuotaExceededError).
 *
 * @param {IDBTransaction} tx
 * @returns {Promise<void>}
 */
function awaitTransaction(tx) {
	return new Promise((resolve, reject) => {
		let capturedError = null;
		tx.oncomplete = () => resolve();
		tx.onerror = event => {
			capturedError = event?.target?.error || tx.error || capturedError;
		};
		tx.onabort = () => {
			reject(tx.error || capturedError || new Error('IndexedDB transaction aborted'));
		};
	});
}

class ResourceCache {
	/**
	 * IndexedDB database name.
	 * @var {string}
	 */
	static dbName = 'roBrowserResourceCache';

	/**
	 * IndexedDB schema version.
	 * @var {number}
	 */
	static dbVersion = DB_VERSION;

	/**
	 * Object store name for parsed DB tables.
	 * @var {string}
	 */
	static parsedTablesStoreName = PARSED_TABLES_STORE;

	/**
	 * Soft maximum cache size in bytes before LRU eviction is triggered.
	 * @var {number}
	 */
	static maxCacheSize = DEFAULT_MAX_CACHE_SIZE;

	/**
	 * Revalidation policy:
	 * - 'respect-headers': Trust Cache-Control max-age/immutable freshness before sending conditional requests.
	 * - 'always-validate': Always revalidate via If-None-Match when an ETag is present.
	 * @var {string}
	 */
	static revalidationMode = 'respect-headers';

	/**
	 * Whether to compute a SHA-256 hash when initially storing a resource.
	 * Never computed on cache reads.
	 * @var {boolean}
	 */
	static computeSha256 = true;

	/**
	 * Normalize a game resource path for consistent cache lookup while preserving path case
	 * (required for case-sensitive HTTP hosts).
	 *
	 * @param {string} filename
	 * @returns {string}
	 */
	static normalizePath(filename) {
		if (typeof filename !== 'string') {
			return '';
		}
		return filename
			.trim()
			.replace(/\\/g, '/')
			.replace(/^(\.\/|\/)+/, '')
			.replace(/\/{2,}/g, '/');
	}

	/**
	 * Build a cache namespace from the remote client URL and optional version/scope.
	 * Resolves relative asset bases against the active worker/window location so
	 * separate installations on the same origin do not share a namespace.
	 *
	 * @param {string} [remoteClient='']
	 * @param {string|number} [version='']
	 * @param {string} [baseHref]
	 * @returns {string}
	 */
	static buildNamespace(
		remoteClient = '',
		version = '',
		baseHref = typeof self !== 'undefined' && self.location ? self.location.href : undefined
	) {
		let base = typeof remoteClient === 'string' ? remoteClient.trim() : '';
		if (!base) {
			base = '/client/';
		} else if (!base.endsWith('/')) {
			base += '/';
		}

		if (baseHref && typeof URL !== 'undefined') {
			try {
				base = new URL(base, baseHref).href;
			} catch (_e) {
				// Keep normalized base when baseHref cannot resolve relative URLs (e.g. about:blank)
			}
		}

		const ver = version !== undefined && version !== null ? String(version).trim() : '';
		return ver ? `${base}|v=${ver}` : base;
	}

	/**
	 * Build the composite primary key for IndexedDB storage.
	 *
	 * @param {string} path
	 * @param {string} namespace
	 * @returns {string}
	 */
	static makeKey(path, namespace) {
		return `${namespace}::${ResourceCache.normalizePath(path)}`;
	}

	/**
	 * Parse an HTTP Cache-Control header into structured directives.
	 *
	 * @param {string|null|undefined} header
	 * @returns {{noStore: boolean, noCache: boolean, mustRevalidate: boolean, immutable: boolean, maxAge: number|null}}
	 */
	static parseCacheControl(header) {
		const result = {
			noStore: false,
			noCache: false,
			mustRevalidate: false,
			immutable: false,
			maxAge: null
		};

		if (!header || typeof header !== 'string') {
			return result;
		}

		const directives = header.toLowerCase().split(',');
		for (let i = 0; i < directives.length; ++i) {
			const part = directives[i].trim();
			if (!part) {
				continue;
			}
			if (part === 'no-store') {
				result.noStore = true;
			} else if (part === 'no-cache' || part.startsWith('no-cache=')) {
				result.noCache = true;
			} else if (part === 'must-revalidate') {
				result.mustRevalidate = true;
			} else if (part === 'immutable') {
				result.immutable = true;
			} else if (part.startsWith('max-age=')) {
				const raw = part.slice('max-age='.length).replace(/^"|"$/g, '');
				const parsed = parseInt(raw, 10);
				if (!Number.isNaN(parsed) && parsed >= 0) {
					result.maxAge = parsed;
				}
			}
		}

		return result;
	}

	/**
	 * Compute the expiration timestamp (ms since epoch) from HTTP headers,
	 * accounting for response age via HTTP `Age` and `Date` headers (RFC 9111).
	 *
	 * On CORS responses (`isCors = true`), browsers expose `Cache-Control` by default
	 * while hiding `Age` and `Date` unless listed in `Access-Control-Expose-Headers`.
	 * When both are absent on a CORS `max-age` response, the response's age is unknown,
	 * so we return `null` rather than granting a fresh full `max-age` window in IndexedDB.
	 *
	 * @param {string|null|undefined} cacheControlHeader
	 * @param {string|null|undefined} expiresHeader
	 * @param {number} [now=Date.now()]
	 * @param {string|number|null|undefined} [ageHeader=null]
	 * @param {string|null|undefined} [dateHeader=null]
	 * @param {boolean} [isCors=false]
	 * @returns {number|null}
	 */
	static computeExpiresAt(
		cacheControlHeader,
		expiresHeader,
		now = Date.now(),
		ageHeader = null,
		dateHeader = null,
		isCors = false
	) {
		const cc = ResourceCache.parseCacheControl(cacheControlHeader);
		if (cc.noStore || cc.noCache) {
			return null;
		}

		let hasValidAge = false;
		let ageSeconds = 0;
		if (ageHeader !== null && ageHeader !== undefined && ageHeader !== '') {
			const parsedAge = parseInt(String(ageHeader).trim(), 10);
			if (!Number.isNaN(parsedAge) && parsedAge >= 0) {
				ageSeconds = parsedAge;
				hasValidAge = true;
			}
		}

		let dateMs = NaN;
		if (dateHeader && typeof dateHeader === 'string') {
			dateMs = Date.parse(dateHeader);
			if (!Number.isNaN(dateMs)) {
				const apparentAgeSeconds = Math.max(0, (now - dateMs) / 1000);
				if (apparentAgeSeconds > ageSeconds) {
					ageSeconds = apparentAgeSeconds;
				}
			}
		}

		if (cc.maxAge !== null) {
			if (isCors && !hasValidAge && Number.isNaN(dateMs)) {
				return null;
			}
			const remainingMs = Math.max(0, (cc.maxAge - ageSeconds) * 1000);
			return now + remainingMs;
		}
		if (expiresHeader && typeof expiresHeader === 'string') {
			const parsedExpires = Date.parse(expiresHeader);
			if (!Number.isNaN(parsedExpires)) {
				if (!Number.isNaN(dateMs)) {
					const freshnessLifetimeMs = Math.max(0, parsedExpires - dateMs);
					const remainingMs = Math.max(0, freshnessLifetimeMs - ageSeconds * 1000);
					return now + remainingMs;
				}
				return parsedExpires;
			}
		}
		return null;
	}

	/**
	 * Determine whether a response is allowed to be persisted based on Cache-Control.
	 *
	 * @param {string|null|undefined} cacheControlHeader
	 * @returns {boolean}
	 */
	static shouldStore(cacheControlHeader) {
		return !ResourceCache.parseCacheControl(cacheControlHeader).noStore;
	}

	/**
	 * Evaluate a cached entry to decide whether it can be served directly,
	 * should be revalidated via ETag, or must be refetched.
	 *
	 * @param {object|null} entry
	 * @param {number} [now=Date.now()]
	 * @returns {'fresh'|'revalidate'|'stale'|'miss'}
	 */
	static evaluateEntry(entry, now = Date.now()) {
		if (!entry || !entry.data || !(entry.data.byteLength > 0)) {
			return 'miss';
		}

		const hasEtag = typeof entry.etag === 'string' && entry.etag.trim().length > 0;

		if (ResourceCache.revalidationMode === 'always-validate') {
			return hasEtag ? 'revalidate' : 'stale';
		}

		if (entry.noCache) {
			return hasEtag ? 'revalidate' : 'stale';
		}

		if (typeof entry.expiresAt === 'number' && now < entry.expiresAt) {
			return 'fresh';
		}

		if (hasEtag) {
			return 'revalidate';
		}

		return 'stale';
	}

	/**
	 * Check if IndexedDB is available and not disabled after an open error.
	 *
	 * @returns {boolean}
	 */
	static isAvailable() {
		return !_disabled && typeof indexedDB !== 'undefined' && indexedDB !== null;
	}

	/**
	 * Open (or return the already open) IndexedDB database.
	 * Resolves to null if IndexedDB is unavailable or fails to open.
	 *
	 * @returns {Promise<IDBDatabase|null>}
	 */
	static open() {
		if (!ResourceCache.isAvailable()) {
			return Promise.resolve(null);
		}

		if (_db) {
			return Promise.resolve(_db);
		}

		if (_openPromise) {
			return _openPromise;
		}

		_openPromise = new Promise(resolve => {
			let settled = false;
			let blockedTimer = null;
			const finish = db => {
				if (settled) {
					return;
				}
				settled = true;
				if (blockedTimer) {
					clearTimeout(blockedTimer);
					blockedTimer = null;
				}
				resolve(db);
			};

			let request;
			try {
				request = indexedDB.open(ResourceCache.dbName, ResourceCache.dbVersion);
			} catch (err) {
				console.warn('[ResourceCache] IndexedDB unavailable:', err?.message || err);
				_disabled = true;
				_openPromise = null;
				finish(null);
				return;
			}

			request.onupgradeneeded = event => {
				const db = event.target.result;
				let store;
				if (!db.objectStoreNames.contains(STORE_NAME)) {
					store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
				} else {
					store = event.target.transaction.objectStore(STORE_NAME);
				}

				if (!store.indexNames.contains('byNamespace')) {
					store.createIndex('byNamespace', 'namespace', { unique: false });
				}
				if (!store.indexNames.contains('byCachedAt')) {
					store.createIndex('byCachedAt', 'cachedAt', { unique: false });
				}
				if (!store.indexNames.contains('byLastAccessed')) {
					store.createIndex('byLastAccessed', 'lastAccessed', { unique: false });
				}

				let parsedStore;
				if (!db.objectStoreNames.contains(PARSED_TABLES_STORE)) {
					parsedStore = db.createObjectStore(PARSED_TABLES_STORE, { keyPath: 'key' });
				} else {
					parsedStore = event.target.transaction.objectStore(PARSED_TABLES_STORE);
				}

				if (!parsedStore.indexNames.contains('byTableId')) {
					parsedStore.createIndex('byTableId', 'tableId', { unique: false });
				}
				if (!parsedStore.indexNames.contains('byNamespace')) {
					parsedStore.createIndex('byNamespace', 'namespace', { unique: false });
				}
				if (!parsedStore.indexNames.contains('byLastAccessed')) {
					parsedStore.createIndex('byLastAccessed', 'lastAccessed', { unique: false });
				}

				if (!db.objectStoreNames.contains(META_STORE_NAME)) {
					db.createObjectStore(META_STORE_NAME, { keyPath: 'key' });
				}
			};

			request.onsuccess = event => {
				const openedDb = event.target.result;
				if (settled) {
					// Open completed after blocked timeout; close cleanly so we don't leak a handle
					try {
						openedDb.close();
					} catch (_e) {
						// Ignore close errors
					}
					return;
				}
				_db = openedDb;
				_db.onversionchange = () => {
					if (_db) {
						_db.close();
						_db = null;
						_openPromise = null;
					}
				};
				_db.onclose = () => {
					_db = null;
					_openPromise = null;
				};
				finish(_db);
			};

			request.onerror = () => {
				console.warn('[ResourceCache] Failed to open IndexedDB:', request.error?.message || request.error);
				_disabled = true;
				_openPromise = null;
				finish(null);
			};

			request.onblocked = () => {
				console.warn('[ResourceCache] IndexedDB open blocked by another connection');
				if (!blockedTimer && !settled) {
					blockedTimer = setTimeout(() => {
						if (!settled) {
							_openPromise = null;
							finish(null);
						}
					}, BLOCKED_OPEN_TIMEOUT_MS);
				}
			};
		});

		return _openPromise;
	}

	/**
	 * Retrieve a cached record by normalized path and namespace.
	 *
	 * @param {string} path
	 * @param {string} [namespace='/client/']
	 * @returns {Promise<object|null>}
	 */
	static async get(path, namespace = '/client/') {
		const db = await ResourceCache.open();
		if (!db) {
			return null;
		}

		const key = ResourceCache.makeKey(path, namespace);
		try {
			const tx = db.transaction(STORE_NAME, 'readonly');
			const store = tx.objectStore(STORE_NAME);
			const entry = await promisifyRequest(store.get(key));
			return entry || null;
		} catch (err) {
			console.warn('[ResourceCache] Read failed for', path, err?.message || err);
			return null;
		}
	}

	/**
	 * Update lastAccessed timestamp lazily to support LRU eviction without write thrashing.
	 *
	 * @param {object} entry
	 * @param {number} [now=Date.now()]
	 * @returns {Promise<void>}
	 */
	static async touch(entry, now = Date.now()) {
		if (!entry || !entry.key) {
			return;
		}
		if (typeof entry.lastAccessed === 'number' && now - entry.lastAccessed < TOUCH_THROTTLE_MS) {
			return;
		}
		if (_pendingWrites.has(entry.key)) {
			return;
		}

		const db = await ResourceCache.open();
		if (!db) {
			return;
		}

		try {
			const tx = db.transaction(STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const current = await promisifyRequest(store.get(entry.key));
			if (current && current.cachedAt === entry.cachedAt) {
				store.put({ ...current, lastAccessed: now });
			}
			await awaitTransaction(tx);
		} catch (_err) {
			// Best-effort LRU timestamp update; never fail resource reads
		}
	}

	/**
	 * Store a resource and its HTTP metadata in IndexedDB.
	 * Deduplicates concurrent writes for the same key and handles quota errors via LRU eviction.
	 *
	 * @param {string} path
	 * @param {ArrayBuffer|ArrayBufferView} data
	 * @param {object} [metadata={}]
	 * @param {string} [namespace='/client/']
	 * @returns {Promise<boolean>}
	 */
	static set(path, data, metadata = {}, namespace = '/client/') {
		const normalizedPath = ResourceCache.normalizePath(path);
		if (!normalizedPath) {
			return Promise.resolve(false);
		}

		const buffer = toArrayBuffer(data);
		if (!buffer || buffer.byteLength === 0) {
			return Promise.resolve(false);
		}

		if (!ResourceCache.shouldStore(metadata.cacheControl)) {
			return Promise.resolve(false);
		}

		const key = ResourceCache.makeKey(normalizedPath, namespace);
		const normalizedEtag = typeof metadata.etag === 'string' && metadata.etag.trim() ? metadata.etag.trim() : null;

		// Deduplicate identical concurrent writes; chain newer writes so updated data is never dropped
		const existingPending = _pendingWrites.get(key);
		if (existingPending && normalizedEtag && existingPending.etag === normalizedEtag) {
			return existingPending.promise;
		}

		const writePromise = (async () => {
			if (existingPending) {
				await existingPending.promise.catch(() => {});
			}

			const db = await ResourceCache.open();
			if (!db) {
				return false;
			}

			const now = typeof metadata.cachedAt === 'number' ? metadata.cachedAt : Date.now();
			const cc = ResourceCache.parseCacheControl(metadata.cacheControl);
			const expiresAt =
				typeof metadata.expiresAt === 'number'
					? metadata.expiresAt
					: ResourceCache.computeExpiresAt(
							metadata.cacheControl,
							metadata.expires,
							now,
							metadata.age,
							metadata.date,
							Boolean(metadata.isCors)
						);

			let hash = typeof metadata.hash === 'string' ? metadata.hash : null;
			if (!hash && ResourceCache.computeSha256) {
				hash = await computeSha256Hash(buffer);
			}

			const record = {
				key,
				namespace,
				path: normalizedPath,
				data: buffer,
				etag: normalizedEtag,
				hash,
				size: buffer.byteLength,
				source: metadata.source || 'remote',
				lastModified: metadata.lastModified || null,
				cacheControl: metadata.cacheControl || null,
				expiresAt,
				immutable: cc.immutable,
				noCache: cc.noCache,
				mustRevalidate: cc.mustRevalidate,
				cachedAt: now,
				lastAccessed: now
			};

			try {
				await ResourceCache._writeWithAccounting(db, record, ResourceCache.maxCacheSize);
				return true;
			} catch (err) {
				if (isQuotaError(err)) {
					const targetBytes = Math.max(record.size * 2, 1024 * 1024);
					const evicted = await ResourceCache._evictOldest(db, targetBytes, key);
					if (evicted > 0) {
						try {
							await ResourceCache._writeWithAccounting(db, record, ResourceCache.maxCacheSize);
							return true;
						} catch (retryErr) {
							console.warn(
								'[ResourceCache] Quota exceeded even after eviction for',
								normalizedPath,
								retryErr?.message || retryErr
							);
							return false;
						}
					}
					console.warn('[ResourceCache] Quota exceeded for', normalizedPath);
					return false;
				}

				console.warn('[ResourceCache] Write failed for', normalizedPath, err?.message || err);
				return false;
			}
		})();

		const pendingEntry = { promise: writePromise, etag: normalizedEtag };
		_pendingWrites.set(key, pendingEntry);
		writePromise.finally(() => {
			if (_pendingWrites.get(key) === pendingEntry) {
				_pendingWrites.delete(key);
			}
		});

		return writePromise;
	}

	/**
	 * Refresh HTTP metadata for an existing cached resource after an HTTP 304 Not Modified response.
	 * Reads, validates, and updates (or deletes on `no-store` with byte accounting) in a single
	 * atomic readwrite transaction so evicted or replaced entries are never resurrected.
	 *
	 * @param {string} path
	 * @param {object} [metadata={}]
	 * @param {string} [namespace='/client/']
	 * @returns {Promise<boolean>}
	 */
	static async refreshMetadata(path, metadata = {}, namespace = '/client/') {
		const db = await ResourceCache.open();
		if (!db) {
			return false;
		}

		const normalizedPath = ResourceCache.normalizePath(path);
		if (!normalizedPath) {
			return false;
		}

		const key = ResourceCache.makeKey(normalizedPath, namespace);
		const expectedEtag =
			typeof metadata.expectedEtag === 'string' && metadata.expectedEtag.trim()
				? metadata.expectedEtag.trim()
				: null;

		try {
			const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
			const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const metaStore = hasMeta ? tx.objectStore(META_STORE_NAME) : null;
			let updatedOk = false;

			const getReq = store.get(key);
			getReq.onsuccess = () => {
				const existing = getReq.result;
				if (!existing) {
					return;
				}
				if (expectedEtag && existing.etag !== expectedEtag) {
					return;
				}

				const now = typeof metadata.cachedAt === 'number' ? metadata.cachedAt : Date.now();
				const cacheControl =
					metadata.cacheControl !== undefined && metadata.cacheControl !== null
						? metadata.cacheControl
						: existing.cacheControl;
				const cc = ResourceCache.parseCacheControl(cacheControl);

				if (cc.noStore) {
					const removedSize =
						typeof existing.size === 'number' ? existing.size : existing.data?.byteLength || 0;
					store.delete(key);
					if (metaStore && removedSize > 0) {
						const metaReq = metaStore.get(TOTAL_SIZE_KEY);
						metaReq.onsuccess = () => {
							const meta = metaReq.result;
							if (meta && typeof meta.totalSize === 'number') {
								metaStore.put({
									key: TOTAL_SIZE_KEY,
									totalSize: Math.max(0, meta.totalSize - removedSize)
								});
							}
						};
					}
					return;
				}

				const expiresAt =
					typeof metadata.expiresAt === 'number'
						? metadata.expiresAt
						: ResourceCache.computeExpiresAt(
								cacheControl,
								metadata.expires,
								now,
								metadata.age,
								metadata.date,
								Boolean(metadata.isCors)
							);

				const updated = {
					...existing,
					etag:
						typeof metadata.etag === 'string' && metadata.etag.trim()
							? metadata.etag.trim()
							: existing.etag,
					lastModified: metadata.lastModified || existing.lastModified,
					cacheControl: cacheControl || null,
					expiresAt,
					immutable: cc.immutable,
					noCache: cc.noCache,
					mustRevalidate: cc.mustRevalidate,
					cachedAt: now,
					lastAccessed: now
				};

				store.put(updated);
				updatedOk = true;
			};

			await awaitTransaction(tx);
			return updatedOk;
		} catch (err) {
			console.warn('[ResourceCache] Failed to refresh metadata for', normalizedPath, err?.message || err);
			return false;
		}
	}

	/**
	 * Delete a single cached resource.
	 *
	 * @param {string} path
	 * @param {string} [namespace='/client/']
	 * @returns {Promise<boolean>}
	 */
	static async delete(path, namespace = '/client/') {
		const db = await ResourceCache.open();
		if (!db) {
			return false;
		}

		const key = ResourceCache.makeKey(path, namespace);
		try {
			const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
			const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const metaStore = hasMeta ? tx.objectStore(META_STORE_NAME) : null;

			const getReq = store.get(key);
			getReq.onsuccess = () => {
				const existing = getReq.result;
				if (!existing) {
					return;
				}
				const removedSize = typeof existing.size === 'number' ? existing.size : existing.data?.byteLength || 0;
				store.delete(key);
				if (metaStore && removedSize > 0) {
					const metaReq = metaStore.get(TOTAL_SIZE_KEY);
					metaReq.onsuccess = () => {
						const meta = metaReq.result;
						if (meta && typeof meta.totalSize === 'number') {
							metaStore.put({
								key: TOTAL_SIZE_KEY,
								totalSize: Math.max(0, meta.totalSize - removedSize)
							});
						}
					};
				}
			};

			await awaitTransaction(tx);
			return true;
		} catch (err) {
			console.warn('[ResourceCache] Delete failed for', path, err?.message || err);
			return false;
		}
	}

	/**
	 * Clear cached resources for a specific namespace, or all namespaces if omitted.
	 *
	 * @param {string|null} [namespace=null]
	 * @returns {Promise<boolean>}
	 */
	static async clear(namespace = null) {
		const db = await ResourceCache.open();
		if (!db) {
			return false;
		}

		try {
			const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
			const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const metaStore = hasMeta ? tx.objectStore(META_STORE_NAME) : null;

			if (!namespace) {
				store.clear();
				if (metaStore) {
					metaStore.put({ key: TOTAL_SIZE_KEY, totalSize: 0 });
				}
				await awaitTransaction(tx);
				return true;
			}

			let removedBytes = 0;
			const index = store.index('byNamespace');
			const range =
				typeof IDBKeyRange !== 'undefined' && IDBKeyRange.only ? IDBKeyRange.only(namespace) : namespace;
			const cursorReq = index.openCursor(range);
			cursorReq.onsuccess = event => {
				const cursor = event.target.result;
				if (cursor) {
					const val = cursor.value;
					removedBytes += typeof val.size === 'number' ? val.size : val.data?.byteLength || 0;
					cursor.delete();
					cursor.continue();
				} else if (metaStore && removedBytes > 0) {
					const metaReq = metaStore.get(TOTAL_SIZE_KEY);
					metaReq.onsuccess = () => {
						const meta = metaReq.result;
						if (meta && typeof meta.totalSize === 'number') {
							metaStore.put({
								key: TOTAL_SIZE_KEY,
								totalSize: Math.max(0, meta.totalSize - removedBytes)
							});
						}
					};
				}
			};

			await awaitTransaction(tx);
			return true;
		} catch (err) {
			console.warn('[ResourceCache] Clear failed:', err?.message || err);
			return false;
		}
	}

	/**
	 * Gather cache usage statistics (item count and total size in bytes).
	 *
	 * @param {string|null} [namespace=null]
	 * @returns {Promise<{available: boolean, count: number, totalSize: number, namespace: string|null}>}
	 */
	static async getStats(namespace = null) {
		const db = await ResourceCache.open();
		if (!db) {
			return {
				available: false,
				count: 0,
				totalSize: 0,
				namespace
			};
		}

		try {
			const tx = db.transaction(STORE_NAME, 'readonly');
			const store = tx.objectStore(STORE_NAME);
			const source = namespace ? store.index('byNamespace') : store;
			const range =
				namespace && typeof IDBKeyRange !== 'undefined' && IDBKeyRange.only
					? IDBKeyRange.only(namespace)
					: namespace || undefined;

			let count = 0;
			let totalSize = 0;

			await new Promise((resolve, reject) => {
				const cursorReq = range !== undefined ? source.openCursor(range) : source.openCursor();
				cursorReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor) {
						count++;
						const val = cursor.value;
						totalSize += typeof val.size === 'number' ? val.size : val.data?.byteLength || 0;
						cursor.continue();
					} else {
						resolve();
					}
				};
				cursorReq.onerror = () => reject(cursorReq.error || new Error('Cursor failed'));
			});

			return {
				available: true,
				count,
				totalSize,
				namespace
			};
		} catch (err) {
			console.warn('[ResourceCache] getStats failed:', err?.message || err);
			return {
				available: false,
				count: 0,
				totalSize: 0,
				namespace
			};
		}
	}

	/**
	 * Read the shared tracked total byte size from IndexedDB metadata.
	 *
	 * @returns {Promise<number|null>}
	 */
	static async getTrackedTotalSize() {
		const db = await ResourceCache.open();
		if (!db || !db.objectStoreNames.contains(META_STORE_NAME)) {
			return null;
		}
		try {
			const tx = db.transaction(META_STORE_NAME, 'readonly');
			const store = tx.objectStore(META_STORE_NAME);
			const meta = await promisifyRequest(store.get(TOTAL_SIZE_KEY));
			return meta && typeof meta.totalSize === 'number' ? meta.totalSize : null;
		} catch (_err) {
			return null;
		}
	}

	/**
	 * Close the IndexedDB connection and reset internal state.
	 */
	static close() {
		if (_db) {
			try {
				_db.close();
			} catch (_e) {
				// Ignore close errors
			}
			_db = null;
		}
		_openPromise = null;
		_disabled = false;
		_pendingWrites.clear();
	}

	/**
	 * Atomically look up any existing record, read (or initialize) the shared byte total,
	 * evict least-recently-accessed records if `maxCacheSize` would be exceeded,
	 * write the new record, and persist the updated byte total — all in one readwrite transaction.
	 *
	 * @param {IDBDatabase} db
	 * @param {object} record
	 * @param {number} maxCacheSize
	 * @returns {Promise<void>}
	 */
	static async _writeWithAccounting(db, record, maxCacheSize) {
		const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
		const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : STORE_NAME, 'readwrite');
		const store = tx.objectStore(STORE_NAME);
		const metaStore = hasMeta ? tx.objectStore(META_STORE_NAME) : null;

		const finishWrite = (currentTotal, prevSize) => {
			const projected = Math.max(0, currentTotal - prevSize) + record.size;

			const commitRecord = finalTotal => {
				store.put(record);
				if (metaStore) {
					metaStore.put({ key: TOTAL_SIZE_KEY, totalSize: Math.max(0, finalTotal) });
				}
			};

			if (maxCacheSize > 0 && projected > maxCacheSize) {
				const excess = projected - maxCacheSize;
				let freed = 0;
				const evictReq = store.index('byLastAccessed').openCursor();
				evictReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor && freed < excess) {
						const val = cursor.value;
						if (val.key === record.key) {
							cursor.continue();
							return;
						}
						freed += typeof val.size === 'number' ? val.size : val.data?.byteLength || 0;
						cursor.delete();
						cursor.continue();
					} else {
						commitRecord(projected - freed);
					}
				};
			} else {
				commitRecord(projected);
			}
		};

		const existingReq = store.get(record.key);
		existingReq.onsuccess = () => {
			const existing = existingReq.result;
			const prevSize = existing
				? typeof existing.size === 'number'
					? existing.size
					: existing.data?.byteLength || 0
				: 0;

			if (!metaStore) {
				finishWrite(prevSize, prevSize);
				return;
			}

			const metaReq = metaStore.get(TOTAL_SIZE_KEY);
			metaReq.onsuccess = () => {
				const meta = metaReq.result;
				if (meta && typeof meta.totalSize === 'number') {
					finishWrite(meta.totalSize, prevSize);
					return;
				}

				// Initialize shared total from existing records inside the same transaction
				let scannedTotal = 0;
				const scanReq = store.openCursor();
				scanReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor) {
						const val = cursor.value;
						scannedTotal += typeof val.size === 'number' ? val.size : val.data?.byteLength || 0;
						cursor.continue();
					} else {
						finishWrite(scannedTotal, prevSize);
					}
				};
			};
		};

		await awaitTransaction(tx);
	}

	/**
	 * Evict least-recently-accessed records until at least targetBytes are freed.
	 *
	 * @param {IDBDatabase} db
	 * @param {number} targetBytes
	 * @param {string|null} [excludeKey=null]
	 * @returns {Promise<number>} number of evicted bytes
	 */
	static async _evictOldest(db, targetBytes, excludeKey = null) {
		let freed = 0;
		try {
			const hasMeta = db.objectStoreNames.contains(META_STORE_NAME);
			const tx = db.transaction(hasMeta ? [STORE_NAME, META_STORE_NAME] : STORE_NAME, 'readwrite');
			const store = tx.objectStore(STORE_NAME);
			const metaStore = hasMeta ? tx.objectStore(META_STORE_NAME) : null;
			const index = store.index('byLastAccessed');

			const cursorReq = index.openCursor();
			cursorReq.onsuccess = event => {
				const cursor = event.target.result;
				if (cursor && freed < targetBytes) {
					const val = cursor.value;
					if (excludeKey && val.key === excludeKey) {
						cursor.continue();
						return;
					}
					freed += typeof val.size === 'number' ? val.size : val.data?.byteLength || 0;
					cursor.delete();
					cursor.continue();
				} else if (metaStore && freed > 0) {
					const metaReq = metaStore.get(TOTAL_SIZE_KEY);
					metaReq.onsuccess = () => {
						const meta = metaReq.result;
						if (meta && typeof meta.totalSize === 'number') {
							metaStore.put({
								key: TOTAL_SIZE_KEY,
								totalSize: Math.max(0, meta.totalSize - freed)
							});
						}
					};
				}
			};

			await awaitTransaction(tx);
		} catch (_err) {
			// Best-effort eviction
		}
		return freed;
	}
}

export default ResourceCache;
