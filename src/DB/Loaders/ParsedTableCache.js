/**
 * DB/Loaders/ParsedTableCache.js
 *
 * IndexedDB-backed cache for parsed DB tables (e.g. itemInfo.lub, Lua/TXT/CSV tables).
 * Validates entries against the content hash of the raw source file bytes, character
 * encoding (charpage), namespace (remoteClient + cacheVersion), and parserVersion.
 *
 * Shares the `roBrowserResourceCache` IndexedDB database (v2) with `Core/ResourceCache.js`
 * using a dedicated `parsedTables` object store so large tables never compete with
 * `localStorage` preferences.
 *
 * This file is part of ROBrowser, (http://www.robrowser.com/).
 */

import Configs from 'Core/Configs.js';
import Client from 'Core/Client.js';
import LuaModuleLoader from 'Core/LuaModuleLoader.js';
import ResourceCache from 'Core/ResourceCache.js';

const TOUCH_THROTTLE_MS = 60 * 1000;
const _pendingWrites = new Map();
const _luaVmQueues = new WeakMap();

/**
 * Serialize tracked Lua parses per VM instance so concurrent DB startup loads
 * cannot overwrite or drain each other's dependency tracker or Lua globals.
 *
 * @param {object} lua - Wasmoon Lua instance
 * @param {function(): Promise<any>} task
 * @returns {Promise<any>}
 */
function runSerializedForLuaVm(lua, task) {
	if (!lua || (typeof lua !== 'object' && typeof lua !== 'function')) {
		return task();
	}
	const prev = _luaVmQueues.get(lua) || Promise.resolve();
	const run = prev.then(task, task);
	const settled = run.then(
		() => undefined,
		() => undefined
	);
	_luaVmQueues.set(lua, settled);
	settled.finally(() => {
		if (_luaVmQueues.get(lua) === settled) {
			_luaVmQueues.delete(lua);
		}
	});
	return run;
}

/**
 * Normalize an ArrayBuffer or ArrayBufferView into a Uint8Array view.
 *
 * @param {ArrayBuffer|ArrayBufferView} input
 * @returns {Uint8Array}
 */
function toUint8Array(input) {
	if (input instanceof Uint8Array) {
		return input;
	}
	if (input instanceof ArrayBuffer) {
		return new Uint8Array(input);
	}
	if (ArrayBuffer.isView(input)) {
		return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	}
	return new Uint8Array(0);
}

/**
 * Fast non-cryptographic fallback hash (64-bit split FNV-1a + byteLength)
 * used only when Web Crypto `crypto.subtle` is unavailable (e.g. plain HTTP).
 *
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function computeFallbackHash(bytes) {
	let h1 = 0x811c9dc5;
	let h2 = 0x01000193;
	for (let i = 0, len = bytes.length; i < len; ++i) {
		const b = bytes[i];
		h1 ^= b;
		h1 = Math.imul(h1, 0x01000193) >>> 0;
		h2 ^= b ^ (i & 0xff);
		h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
	}
	return 'fnv1a:' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + '-' + bytes.length;
}

/**
 * Compute SHA-256 hex digest for a single Uint8Array, falling back to FNV-1a.
 *
 * @param {Uint8Array} bytes
 * @returns {Promise<string>}
 */
async function hashSingleBuffer(bytes) {
	try {
		if (typeof crypto !== 'undefined' && crypto && crypto.subtle && typeof crypto.subtle.digest === 'function') {
			const digest = await crypto.subtle.digest('SHA-256', bytes);
			const out = new Uint8Array(digest);
			let hex = '';
			for (let i = 0; i < out.length; ++i) {
				hex += out[i].toString(16).padStart(2, '0');
			}
			return 'sha256:' + hex;
		}
	} catch (_err) {
		// Fall through to deterministic non-crypto hash
	}
	return computeFallbackHash(bytes);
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

class ParsedTableCache {
	/**
	 * Whether parsed table caching is enabled.
	 * Also respects `ROConfig.parsedTableCache` (default: true).
	 * @var {boolean}
	 */
	static enabled = true;

	/**
	 * Check if caching is active and IndexedDB is available.
	 *
	 * @returns {boolean}
	 */
	static isEnabled() {
		if (!ParsedTableCache.enabled) {
			return false;
		}
		if (Configs.get('parsedTableCache', true) === false) {
			return false;
		}
		return ResourceCache.isAvailable();
	}

	/**
	 * Resolve the active namespace from runtime Configs.
	 *
	 * @returns {string}
	 */
	static getDefaultNamespace() {
		return ResourceCache.buildNamespace(Configs.get('remoteClient', ''), Configs.get('cacheVersion', ''));
	}

	/**
	 * Normalize a source key (single filename or array of filenames).
	 *
	 * @param {string|string[]} sourceKey
	 * @returns {string}
	 */
	static normalizeSourceKey(sourceKey) {
		if (Array.isArray(sourceKey)) {
			return sourceKey.map(p => ResourceCache.normalizePath(p).toLowerCase()).join('|');
		}
		return ResourceCache.normalizePath(sourceKey).toLowerCase();
	}

	/**
	 * Build the primary IndexedDB key for a parsed table entry.
	 * Overwriting the same key when file content changes prevents orphaned stale entries.
	 *
	 * @param {string} tableId
	 * @param {string} namespace
	 * @param {string|string[]} sourceKey
	 * @param {string} [charpage='default']
	 * @returns {string}
	 */
	static makeKey(tableId, namespace, sourceKey, charpage = 'default') {
		const normalizedSource = ParsedTableCache.normalizeSourceKey(sourceKey);
		const cp = charpage ? String(charpage).toLowerCase() : 'default';
		return `${tableId}::${namespace}::${normalizedSource}::${cp}`;
	}

	/**
	 * Compute a deterministic content hash for one or more raw file buffers.
	 *
	 * @param {ArrayBuffer|ArrayBufferView|Array<ArrayBuffer|ArrayBufferView>} buffers
	 * @returns {Promise<string>}
	 */
	static async computeBytesHash(buffers) {
		const list = Array.isArray(buffers) ? buffers : [buffers];
		const parts = new Array(list.length);
		for (let i = 0; i < list.length; ++i) {
			parts[i] = await hashSingleBuffer(toUint8Array(list[i]));
		}
		return parts.join('+');
	}

	/**
	 * Retrieve a cached parsed table record.
	 *
	 * @param {string} tableId
	 * @param {string|string[]} sourceKey
	 * @param {string} [charpage='default']
	 * @param {string} [namespace]
	 * @returns {Promise<object|null>}
	 */
	static async get(tableId, sourceKey, charpage = 'default', namespace = ParsedTableCache.getDefaultNamespace()) {
		const db = await ResourceCache.open();
		if (!db) {
			return null;
		}

		const storeName = ResourceCache.parsedTablesStoreName;
		if (!db.objectStoreNames.contains(storeName)) {
			return null;
		}

		const key = ParsedTableCache.makeKey(tableId, namespace, sourceKey, charpage);
		try {
			const tx = db.transaction(storeName, 'readonly');
			const store = tx.objectStore(storeName);
			const entry = await promisifyRequest(store.get(key));
			return entry || null;
		} catch (err) {
			console.warn('[ParsedTableCache] Read failed for', tableId, err?.message || err);
			return null;
		}
	}

	/**
	 * Store a parsed table payload with its source content hash and parser version.
	 *
	 * @param {object} options
	 * @param {string} options.tableId
	 * @param {string|string[]} options.sourceKey
	 * @param {string} [options.charpage='default']
	 * @param {string} options.hash
	 * @param {any} options.payload
	 * @param {number} [options.parserVersion=1]
	 * @param {string} [options.namespace]
	 * @param {Array<{path: string, hash: string}>} [options.dependencies=[]]
	 * @returns {Promise<boolean>}
	 */
	static set({
		tableId,
		sourceKey,
		charpage = 'default',
		hash,
		payload,
		parserVersion = 1,
		namespace = ParsedTableCache.getDefaultNamespace(),
		dependencies = []
	}) {
		if (!tableId || !hash || payload === undefined) {
			return Promise.resolve(false);
		}

		const normalizedSource = ParsedTableCache.normalizeSourceKey(sourceKey);
		const cp = charpage ? String(charpage).toLowerCase() : 'default';
		const key = ParsedTableCache.makeKey(tableId, namespace, sourceKey, cp);

		const existingPending = _pendingWrites.get(key);
		if (existingPending && existingPending.hash === hash) {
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

			const storeName = ResourceCache.parsedTablesStoreName;
			if (!db.objectStoreNames.contains(storeName)) {
				return false;
			}

			const now = Date.now();
			const record = {
				key,
				tableId,
				namespace,
				sourceKey: normalizedSource,
				charpage: cp,
				parserVersion,
				hash,
				dependencies: Array.isArray(dependencies) ? dependencies : [],
				cachedAt: now,
				lastAccessed: now,
				payload
			};

			try {
				await ParsedTableCache._putRecord(db, storeName, record);
				return true;
			} catch (err) {
				if (isQuotaError(err)) {
					const evicted = await ParsedTableCache._evictOldest(db, storeName, 5);
					if (evicted > 0) {
						try {
							await ParsedTableCache._putRecord(db, storeName, record);
							return true;
						} catch (retryErr) {
							console.warn(
								'[ParsedTableCache] Quota exceeded even after eviction for',
								tableId,
								retryErr?.message || retryErr
							);
							return false;
						}
					}
					console.warn('[ParsedTableCache] Quota exceeded for', tableId);
					return false;
				}
				console.warn('[ParsedTableCache] Write failed for', tableId, err?.message || err);
				return false;
			}
		})();

		const pendingEntry = { promise: writePromise, hash };
		_pendingWrites.set(key, pendingEntry);
		writePromise.finally(() => {
			if (_pendingWrites.get(key) === pendingEntry) {
				_pendingWrites.delete(key);
			}
		});

		return writePromise;
	}

	/**
	 * Declarative cache-or-parse helper designed for any DB table loader.
	 *
	 * @param {object} options
	 * @param {string} options.tableId - Logical table identifier (e.g. 'itemInfo')
	 * @param {string|string[]} options.sourceKey - Source file path(s)
	 * @param {ArrayBuffer|ArrayBufferView|Array<ArrayBuffer|ArrayBufferView>} options.buffers - Raw file bytes
	 * @param {string} [options.charpage='default'] - Encoding used while parsing
	 * @param {number} [options.parserVersion=1] - Bump when parser output schema changes
	 * @param {string} [options.namespace] - Cache namespace (defaults to remoteClient + cacheVersion)
	 * @param {function(): Promise<any>|any} options.parse - Parser callback invoked on cache miss
	 * @param {function(any): boolean} [options.shouldCache] - Optional predicate; returning false skips caching and removes any stale entry
	 * @param {function(): Promise<Array<{path: string, hash: string}>>|Array<{path: string, hash: string}>} [options.getDependencies] - Optional resolver returning tracked dependency hashes after parse
	 * @param {function(Array<{path: string, hash: string}>): Promise<boolean>|boolean} [options.validateDependencies] - Optional validator checked before serving a cached entry that has dependencies
	 * @returns {Promise<{data: any, fromCache: boolean, hash: string|null}>}
	 */
	static async getOrParse({
		tableId,
		sourceKey,
		buffers,
		charpage = 'default',
		parserVersion = 1,
		namespace = ParsedTableCache.getDefaultNamespace(),
		parse,
		shouldCache,
		getDependencies,
		validateDependencies
	}) {
		if (!ParsedTableCache.isEnabled()) {
			const data = await parse();
			return { data, fromCache: false, hash: null };
		}

		let hash = null;
		try {
			hash = await ParsedTableCache.computeBytesHash(buffers);
			const cached = await ParsedTableCache.get(tableId, sourceKey, charpage, namespace);

			if (
				cached &&
				cached.hash === hash &&
				cached.parserVersion === parserVersion &&
				cached.payload !== undefined
			) {
				let depsValid = true;
				if (Array.isArray(cached.dependencies) && cached.dependencies.length > 0) {
					if (typeof validateDependencies !== 'function') {
						depsValid = false;
					} else {
						depsValid = Boolean(await validateDependencies(cached.dependencies));
					}
				}
				if (depsValid) {
					ParsedTableCache._touch(cached);
					return { data: cached.payload, fromCache: true, hash };
				}
			}
		} catch (err) {
			console.warn('[ParsedTableCache] Lookup failed, falling back to parser:', err?.message || err);
		}

		const data = await parse();
		const allowCache = typeof shouldCache === 'function' ? !!shouldCache(data) : true;

		if (!allowCache) {
			ParsedTableCache.delete(tableId, sourceKey, charpage, namespace);
		} else if (hash && data !== null && data !== undefined) {
			let dependencies = [];
			if (typeof getDependencies === 'function') {
				try {
					const resolvedDeps = await getDependencies();
					if (Array.isArray(resolvedDeps)) {
						dependencies = resolvedDeps;
					}
				} catch (_err) {
					dependencies = [];
				}
			}
			ParsedTableCache.set({
				tableId,
				sourceKey,
				charpage,
				hash,
				payload: data,
				parserVersion,
				namespace,
				dependencies
			});
		}

		return { data, fromCache: false, hash };
	}

	/**
	 * Load raw bytes for a tracked Lua dependency path (VFS or remote URL).
	 *
	 * @param {string} depPath
	 * @returns {Promise<Uint8Array|null>}
	 */
	static async loadLuaDependencyBytes(depPath) {
		if (!depPath) {
			return null;
		}
		if (LuaModuleLoader.isRemoteUrl(depPath)) {
			try {
				return await LuaModuleLoader.loadCandidateData(depPath);
			} catch (_err) {
				return null;
			}
		}
		return new Promise(resolve => {
			Client.loadFile(
				depPath,
				file => {
					if (!file) {
						resolve(null);
						return;
					}
					const bytes = file instanceof ArrayBuffer ? new Uint8Array(file) : file;
					resolve(bytes && bytes.byteLength > 0 ? bytes : null);
				},
				() => resolve(null)
			);
		});
	}

	/**
	 * Build a fingerprint of the active LuaModuleLoader search configuration.
	 *
	 * @returns {string}
	 */
	static getLuaSearchConfigFingerprint() {
		const paths = LuaModuleLoader.getSearchPaths();
		const remoteBase = Configs.get('luaRemoteBaseUrl', '') || '';
		return `${paths.join(';')}|${remoteBase}`;
	}

	static runSerializedForLuaVm(lua, task) {
		return runSerializedForLuaVm(lua, task);
	}

	/**
	 * Convenience wrapper around `getOrParse` for Lua `.lub`/`.lua` table loaders.
	 * Automatically tracks resolved and missing Lua module/file lookups via `LuaModuleLoader`
	 * during `parse()`, and revalidates search configuration, candidate priority order,
	 * and winning-file hashes on subsequent cache lookups.
	 *
	 * @param {object} options
	 * @param {object} options.lua - Wasmoon Lua instance
	 * @param {string} options.tableId
	 * @param {string|string[]} options.sourceKey
	 * @param {ArrayBuffer|ArrayBufferView|Array<ArrayBuffer|ArrayBufferView>} options.buffers
	 * @param {string} [options.charpage='default']
	 * @param {number} [options.parserVersion=1]
	 * @param {string} [options.namespace]
	 * @param {function(): Promise<any>|any} options.parse
	 * @param {function(any): boolean} [options.shouldCache]
	 * @returns {Promise<{data: any, fromCache: boolean, hash: string|null}>}
	 */
	static async getOrParseLua({
		lua,
		tableId,
		sourceKey,
		buffers,
		charpage = 'default',
		parserVersion = 1,
		namespace = ParsedTableCache.getDefaultNamespace(),
		parse,
		shouldCache
	}) {
		let trackedDependencies = [];
		let hasUntrackedDeps = false;

		return ParsedTableCache.getOrParse({
			tableId,
			sourceKey,
			buffers,
			charpage,
			parserVersion,
			namespace,
			shouldCache: data => {
				if (hasUntrackedDeps) {
					return false;
				}
				return typeof shouldCache === 'function' ? !!shouldCache(data) : true;
			},
			getDependencies: () => trackedDependencies,
			validateDependencies: async deps => {
				const currentSearchConfig = ParsedTableCache.getLuaSearchConfigFingerprint();
				for (let i = 0; i < deps.length; ++i) {
					const dep = deps[i];
					if (!dep || !dep.target) {
						return false;
					}
					if (dep.searchConfig !== undefined && dep.searchConfig !== currentSearchConfig) {
						return false;
					}

					const searchPathOverride = dep.searchPath ?? undefined;
					const candidates =
						dep.kind === 'file'
							? LuaModuleLoader.resolveFileCandidates(dep.target, searchPathOverride)
							: LuaModuleLoader.resolveCandidates(dep.target, searchPathOverride);

					let currentWinner = null;
					let currentBytes = null;
					for (let c = 0; c < candidates.length; ++c) {
						const bytes = await ParsedTableCache.loadLuaDependencyBytes(candidates[c]);
						if (bytes) {
							currentWinner = candidates[c];
							currentBytes = bytes;
							break;
						}
					}

					if (currentWinner !== dep.resolvedPath) {
						return false;
					}

					if (currentWinner !== null) {
						if (!dep.hash || !currentBytes) {
							return false;
						}
						const currentHash = await ParsedTableCache.computeBytesHash(currentBytes);
						if (currentHash !== dep.hash) {
							return false;
						}
					}
				}
				return true;
			},
			parse: () =>
				runSerializedForLuaVm(lua, async () => {
					const searchConfig = ParsedTableCache.getLuaSearchConfigFingerprint();
					hasUntrackedDeps = false;
					LuaModuleLoader.startDependencyTracking(lua);
					try {
						return await parse();
					} finally {
						const { lookups, untracked } = LuaModuleLoader.stopDependencyTracking(lua);
						hasUntrackedDeps = untracked;
						if (!untracked && lookups.length > 0) {
							const recorded = [];
							for (let i = 0; i < lookups.length; ++i) {
								const dep = lookups[i];
								const depHash =
									dep.resolvedPath && dep.bytes
										? await ParsedTableCache.computeBytesHash(dep.bytes)
										: null;
								recorded.push({
									kind: dep.kind || 'module',
									target: dep.target,
									searchPath: dep.searchPath ?? null,
									resolvedPath: dep.resolvedPath || null,
									hash: depHash,
									searchConfig
								});
							}
							trackedDependencies = recorded;
						} else {
							trackedDependencies = [];
						}
					}
				})
		});
	}

	/**
	 * Wait for all in-flight background writes to complete (useful for tests/diagnostics).
	 *
	 * @returns {Promise<void>}
	 */
	static async flush() {
		if (_pendingWrites.size === 0) {
			return;
		}
		await Promise.allSettled(Array.from(_pendingWrites.values(), entry => entry.promise));
	}

	/**
	 * Delete a single cached parsed table entry.
	 *
	 * @param {string} tableId
	 * @param {string|string[]} sourceKey
	 * @param {string} [charpage='default']
	 * @param {string} [namespace]
	 * @returns {Promise<boolean>}
	 */
	static async delete(tableId, sourceKey, charpage = 'default', namespace = ParsedTableCache.getDefaultNamespace()) {
		const db = await ResourceCache.open();
		if (!db) {
			return false;
		}

		const storeName = ResourceCache.parsedTablesStoreName;
		if (!db.objectStoreNames.contains(storeName)) {
			return false;
		}

		const key = ParsedTableCache.makeKey(tableId, namespace, sourceKey, charpage);
		try {
			const tx = db.transaction(storeName, 'readwrite');
			const store = tx.objectStore(storeName);
			store.delete(key);
			await awaitTransaction(tx);
			return true;
		} catch (err) {
			console.warn('[ParsedTableCache] Delete failed for', tableId, err?.message || err);
			return false;
		}
	}

	/**
	 * Clear cached parsed tables for a specific tableId, or all parsed tables if omitted.
	 * Never touches the raw `resources` store.
	 *
	 * @param {string|null} [tableId=null]
	 * @returns {Promise<boolean>}
	 */
	static async clear(tableId = null) {
		const db = await ResourceCache.open();
		if (!db) {
			return false;
		}

		const storeName = ResourceCache.parsedTablesStoreName;
		if (!db.objectStoreNames.contains(storeName)) {
			return false;
		}

		try {
			const tx = db.transaction(storeName, 'readwrite');
			const store = tx.objectStore(storeName);

			if (!tableId) {
				store.clear();
				await awaitTransaction(tx);
				return true;
			}

			const index = store.index('byTableId');
			const range = typeof IDBKeyRange !== 'undefined' && IDBKeyRange.only ? IDBKeyRange.only(tableId) : tableId;
			await new Promise((resolve, reject) => {
				const cursorReq = index.openCursor(range);
				cursorReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor) {
						cursor.delete();
						cursor.continue();
					} else {
						resolve();
					}
				};
				cursorReq.onerror = () => reject(cursorReq.error || new Error('Cursor failed'));
			});

			await awaitTransaction(tx);
			return true;
		} catch (err) {
			console.warn('[ParsedTableCache] Clear failed:', err?.message || err);
			return false;
		}
	}

	/**
	 * Retrieve parsed table cache statistics.
	 *
	 * @param {string|null} [tableId=null]
	 * @returns {Promise<{available: boolean, count: number, tableId: string|null}>}
	 */
	static async getStats(tableId = null) {
		const db = await ResourceCache.open();
		if (!db) {
			return { available: false, count: 0, tableId };
		}

		const storeName = ResourceCache.parsedTablesStoreName;
		if (!db.objectStoreNames.contains(storeName)) {
			return { available: false, count: 0, tableId };
		}

		try {
			const tx = db.transaction(storeName, 'readonly');
			const store = tx.objectStore(storeName);
			const source = tableId ? store.index('byTableId') : store;
			const range =
				tableId && typeof IDBKeyRange !== 'undefined' && IDBKeyRange.only
					? IDBKeyRange.only(tableId)
					: tableId || undefined;

			let count = 0;
			await new Promise((resolve, reject) => {
				const cursorReq = range !== undefined ? source.openCursor(range) : source.openCursor();
				cursorReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor) {
						count++;
						cursor.continue();
					} else {
						resolve();
					}
				};
				cursorReq.onerror = () => reject(cursorReq.error || new Error('Cursor failed'));
			});

			return { available: true, count, tableId };
		} catch (err) {
			console.warn('[ParsedTableCache] getStats failed:', err?.message || err);
			return { available: false, count: 0, tableId };
		}
	}

	/**
	 * Lazily update lastAccessed timestamp for LRU eviction.
	 *
	 * @param {object} entry
	 * @param {number} [now=Date.now()]
	 * @returns {Promise<void>}
	 */
	static async _touch(entry, now = Date.now()) {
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
		const storeName = ResourceCache.parsedTablesStoreName;
		if (!db.objectStoreNames.contains(storeName)) {
			return;
		}
		try {
			const tx = db.transaction(storeName, 'readwrite');
			const store = tx.objectStore(storeName);
			const current = await promisifyRequest(store.get(entry.key));
			if (current && current.hash === entry.hash) {
				store.put({ ...current, lastAccessed: now });
			}
			await awaitTransaction(tx);
		} catch (_err) {
			// Best-effort LRU update
		}
	}

	static async _putRecord(db, storeName, record) {
		const tx = db.transaction(storeName, 'readwrite');
		const store = tx.objectStore(storeName);
		store.put(record);
		await awaitTransaction(tx);
	}

	static async _evictOldest(db, storeName, maxEntries) {
		let evicted = 0;
		try {
			const tx = db.transaction(storeName, 'readwrite');
			const store = tx.objectStore(storeName);
			const index = store.index('byLastAccessed');

			await new Promise((resolve, reject) => {
				const cursorReq = index.openCursor();
				cursorReq.onsuccess = event => {
					const cursor = event.target.result;
					if (cursor && evicted < maxEntries) {
						cursor.delete();
						evicted++;
						cursor.continue();
					} else {
						resolve();
					}
				};
				cursorReq.onerror = () => reject(cursorReq.error || new Error('Eviction cursor failed'));
			});

			await awaitTransaction(tx);
		} catch (_err) {
			// Best-effort eviction
		}
		return evicted;
	}
}

export default ParsedTableCache;
