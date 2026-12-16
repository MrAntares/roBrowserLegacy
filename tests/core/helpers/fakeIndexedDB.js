/**
 * Minimal in-memory IndexedDB mock for Vitest unit/integration tests.
 * Supports object stores, indexes, cursors, transactions, and simulated quota errors.
 */

function makeDomStringList(arr) {
	return {
		contains: name => arr.includes(name),
		get length() {
			return arr.length;
		}
	};
}

function schedule(fn) {
	queueMicrotask(fn);
}

class FakeCursor {
	constructor(entries, storeMap, keyPath, onDone) {
		this._entries = entries;
		this._index = 0;
		this._storeMap = storeMap;
		this._keyPath = keyPath;
		this._onDone = onDone;
	}

	get value() {
		return this._entries[this._index];
	}

	delete() {
		const current = this._entries[this._index];
		if (current) {
			this._storeMap.delete(current[this._keyPath]);
		}
	}

	continue() {
		this._index++;
		this._onDone(this._index < this._entries.length ? this : null);
	}
}

class FakeIndex {
	constructor(store, fieldName) {
		this._store = store;
		this._fieldName = fieldName;
	}

	openCursor(range) {
		const req = { result: null, error: null, onsuccess: null, onerror: null };
		schedule(() => {
			let items = Array.from(this._store._data.values());
			if (range !== undefined) {
				const target = typeof range === 'object' && range !== null && 'only' in range ? range.only : range;
				items = items.filter(item => item[this._fieldName] === target);
			}
			items.sort((a, b) => {
				const va = a[this._fieldName];
				const vb = b[this._fieldName];
				if (va < vb) {
					return -1;
				}
				if (va > vb) {
					return 1;
				}
				return 0;
			});

			const emit = cursor => {
				req.result = cursor;
				if (req.onsuccess) {
					req.onsuccess({ target: req });
				}
			};

			if (items.length === 0) {
				emit(null);
			} else {
				const cursor = new FakeCursor(items, this._store._data, this._store._keyPath, emit);
				emit(cursor);
			}
		});
		return req;
	}
}

class FakeObjectStore {
	constructor(name, keyPath, options = {}) {
		this.name = name;
		this._keyPath = keyPath;
		this._data = new Map();
		this._indexes = new Map();
		this._options = options;
	}

	get indexNames() {
		return makeDomStringList(Array.from(this._indexes.keys()));
	}

	createIndex(name, fieldName) {
		this._indexes.set(name, fieldName);
		return new FakeIndex(this, fieldName);
	}

	index(name) {
		const fieldName = this._indexes.get(name);
		if (!fieldName) {
			throw new Error(`Index not found: ${name}`);
		}
		return new FakeIndex(this, fieldName);
	}

	get(key) {
		const req = { result: undefined, error: null, onsuccess: null, onerror: null };
		schedule(() => {
			req.result = this._data.get(key);
			if (req.onsuccess) {
				req.onsuccess({ target: req });
			}
		});
		return req;
	}

	put(record, tx) {
		const req = { result: undefined, error: null, onsuccess: null, onerror: null };
		if (tx && tx._txError) {
			return req;
		}
		const quotaHook = this._options.shouldFailQuota;
		if (quotaHook && quotaHook(record, this._data)) {
			const err = new DOMException('Storage quota exceeded', 'QuotaExceededError');
			req.error = err;
			if (tx) {
				tx._txError = err;
			}
			schedule(() => {
				if (req.onerror) {
					req.onerror({ target: req });
				}
			});
			return req;
		}
		this._data.set(record[this._keyPath], { ...record });
		schedule(() => {
			req.result = record[this._keyPath];
			if (req.onsuccess) {
				req.onsuccess({ target: req });
			}
		});
		return req;
	}

	delete(key) {
		const req = { result: undefined, error: null, onsuccess: null, onerror: null };
		this._data.delete(key);
		schedule(() => {
			if (req.onsuccess) {
				req.onsuccess({ target: req });
			}
		});
		return req;
	}

	clear() {
		const req = { result: undefined, error: null, onsuccess: null, onerror: null };
		this._data.clear();
		schedule(() => {
			if (req.onsuccess) {
				req.onsuccess({ target: req });
			}
		});
		return req;
	}

	openCursor() {
		const req = { result: null, error: null, onsuccess: null, onerror: null };
		schedule(() => {
			const items = Array.from(this._data.values());
			const emit = cursor => {
				req.result = cursor;
				if (req.onsuccess) {
					req.onsuccess({ target: req });
				}
			};
			if (items.length === 0) {
				emit(null);
			} else {
				const cursor = new FakeCursor(items, this._data, this._keyPath, emit);
				emit(cursor);
			}
		});
		return req;
	}
}

class FakeTransaction {
	constructor(db, storeNames) {
		this._db = db;
		this._storeNames = Array.isArray(storeNames) ? storeNames : [storeNames];
		this.oncomplete = null;
		this.onerror = null;
		this.onabort = null;
		this.error = null;
		this._txError = null;

		// Finish after microtasks triggered by store operations
		// Mirrors real IndexedDB: bubbling tx.onerror fires with tx.error still null,
		// followed by tx.error assignment and tx.onabort.
		setTimeout(() => {
			if (this._txError) {
				const err = this._txError;
				this._txError = null;
				if (this.onerror) {
					this.onerror({ target: { error: err } });
				}
				this.error = err;
				if (this.onabort) {
					this.onabort({ target: this });
				}
				return;
			}
			if (this.oncomplete) {
				this.oncomplete({ target: this });
			}
		}, 0);
	}

	objectStore(name) {
		if (!this._storeNames.includes(name)) {
			throw new DOMException(`Object store "${name}" not in transaction scope`, 'NotFoundError');
		}
		const store = this._db._stores.get(name);
		if (!store) {
			return store;
		}
		const tx = this;
		return {
			get name() {
				return store.name;
			},
			get indexNames() {
				return store.indexNames;
			},
			createIndex: (...args) => store.createIndex(...args),
			index: (...args) => store.index(...args),
			get: (...args) => store.get(...args),
			put: record => store.put(record, tx),
			delete: (...args) => store.delete(...args),
			clear: (...args) => store.clear(...args),
			openCursor: (...args) => store.openCursor(...args)
		};
	}
}

class FakeDatabase {
	constructor(name, version, options = {}) {
		this.name = name;
		this.version = version;
		this._stores = new Map();
		this._options = options;
		this.onversionchange = null;
	}

	get objectStoreNames() {
		return makeDomStringList(Array.from(this._stores.keys()));
	}

	createObjectStore(name, opts = {}) {
		const store = new FakeObjectStore(name, opts.keyPath || 'key', this._options);
		this._stores.set(name, store);
		return store;
	}

	transaction(storeName) {
		return new FakeTransaction(this, storeName);
	}

	close() {
		// no-op
	}
}

export function createFakeIndexedDB(options = {}) {
	const databases = new Map();

	return {
		_databases: databases,
		open(name, version = 1) {
			const req = {
				result: null,
				error: null,
				transaction: null,
				onupgradeneeded: null,
				onsuccess: null,
				onerror: null,
				onblocked: null
			};

			if (options.failOpen) {
				schedule(() => {
					req.error = new DOMException('IndexedDB disabled', 'SecurityError');
					if (req.onerror) {
						req.onerror({ target: req });
					}
				});
				return req;
			}

			schedule(() => {
				let db = databases.get(name);
				const needsUpgrade = !db || db.version < version;
				if (!db) {
					db = new FakeDatabase(name, version, options);
					databases.set(name, db);
				} else {
					db.version = version;
				}
				req.result = db;

				if (needsUpgrade && req.onupgradeneeded) {
					req.onupgradeneeded({ target: req });
				}
				if (req.onsuccess) {
					req.onsuccess({ target: req });
				}
			});

			return req;
		}
	};
}

export const FakeIDBKeyRange = {
	only: value => ({ only: value })
};
